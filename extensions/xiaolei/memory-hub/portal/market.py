"""Read-only business extracts. Output stays in the authenticated worker process."""

import csv
import datetime
import hashlib
import io
import json
import math
import os
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import boto3
import openpyxl
from botocore.config import Config
from relations import amount, channel_report, structured
from relations import ref as version_ref

BUCKET = os.environ.get("GRAPH_BUCKET", "example-reports")

POOL = "公海池与成交分析"
ASSIGN = "公海池客户分配"
CHANNEL = "单渠道分析"


def normalize(value):
    return re.sub(r"\s+", "", str(value or "")).replace("（", "(").replace("）", ")").lower()


def storage():
    return boto3.client(
        "s3",
        endpoint_url=os.environ["GRAPH_S3_ENDPOINT"],
        region_name=os.environ.get("AWS_DEFAULT_REGION", "us-east-1"),
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
            read_timeout=15,
            retries={"max_attempts": 2},
        ),
    )


def file_day(key):
    hits = re.findall(r"20[0-9]{6}", key)
    if hits:
        try:
            return datetime.datetime.strptime(hits[-1], "%Y%m%d").strftime("%Y%m%d")
        except ValueError:
            pass
    return ""


def choose_period(sets, snapshots, windows):
    # An office must have both formats. Partial pilots cannot replace a full run.
    offices = set().union(*(v[".xlsx"] & v[".csv"] for v in sets.values()))
    if not offices:
        raise ValueError("no paired allocations")
    candidates = sorted(
        (d for d, v in sets.items() if v[".csv"] & v[".xlsx"] == offices), reverse=True
    )
    complete = sorted(d for d, coverage in snapshots.items() if offices <= coverage)
    for day in candidates:
        prior = [d for d in complete if d < day][-3:]
        if len(prior) < 3:
            continue
        for end in reversed(complete):
            if end <= day:
                break
            matches = [
                w
                for w, coverage in windows.items()
                if w[1].replace("-", "") == end and coverage == offices
            ]
            if len(matches) != 1:
                continue
            pending = (
                max(sets) > day
                or max(snapshots) > end
                or any(w[1].replace("-", "") > end for w in windows)
            )
            return day, prior + [end], matches[0], pending
    raise ValueError("no complete period")


def extract():
    channel_insights = []
    file_versions = []
    names = {}
    channel_areas = {}
    profiles = {}
    projects = []
    regional = []
    attrs = {}
    offices = defaultdict(set)
    windows = set()
    pairs = defaultdict(lambda: defaultdict(set))
    snapshots = defaultdict(set)
    coverage = defaultdict(set)
    objects = []
    summaries = []
    channels = {}
    s3 = storage()

    assignments = {}
    compare = set()
    pool = defaultdict(list)
    total = defaultdict(Counter)
    deals = defaultdict(list)
    sources = Counter()

    def read(o):
        if o["Size"] > 4 * 1024**2:
            raise ValueError("unexpected file size")
        data = s3.get_object(Bucket=BUCKET, Key=o["Key"], IfMatch=o["ETag"])["Body"].read()
        time.sleep(0.02)
        return data

    def rows(data, sheet):
        fingerprint = hashlib.sha256(data).hexdigest()[:12]
        wb = openpyxl.load_workbook(
            io.BytesIO(data), read_only=True, data_only=True, keep_links=False
        )
        try:
            if not sheet:
                options = [n for n in ("公海客户清单", "Sheet") if n in wb.sheetnames]
                if len(options) != 1:
                    return
                sheet = options[0]
            if sheet not in wb.sheetnames:
                return
            ws = wb[sheet]
            if (ws.max_row or 0) > 50000 or (ws.max_column or 0) > 200:
                raise ValueError("sheet size")
            it = ws.iter_rows(values_only=True)
            header = [str(v).strip() for v in next(it)]
            for line, r in enumerate(it, 2):
                row = dict(zip(header, r, strict=False))
                if row.get("客户名称"):
                    yield row, f"{fingerprint}/{line}", sheet
        finally:
            wb.close()

    for page in s3.get_paginator("list_objects_v2").paginate(Bucket=BUCKET, Prefix="区域/"):
        for o in page.get("Contents", []):
            key = o["Key"]
            parts = key.split("/")
            if not o["Size"] or key.endswith("/") or len(parts) < 4 or chr(92) in key:
                continue
            area, topic, office = parts[1:4]
            if topic not in (CHANNEL, POOL, ASSIGN, "区域市场分析", "销售团队分析"):
                continue
            if any(
                not x or x.startswith(".") or re.search("敏感|回收站|渠道版|经销商版", x)
                for x in parts
            ):
                continue
            suffix = Path(key).suffix.lower()
            day = file_day(key)
            if (
                not day
                and re.search(r"20[0-9]{6}", key)
                and (
                    (topic == ASSIGN and suffix in (".xlsx", ".csv"))
                    or (topic == POOL and suffix == ".xlsx")
                )
            ):
                # Match the Node manifest even when the date in a file name is invalid.
                file_versions.append([key, o["ETag"].strip(chr(34))])
                continue
            if topic == ASSIGN and suffix in (".xlsx", ".csv") and day:
                pairs[day][suffix].add((area, office))
            elif topic == POOL and suffix == ".xlsx" and day:
                snapshots[day].add((area, office))
            elif topic == POOL and suffix == ".json":
                j = json.loads(read(o).decode("utf-8-sig"))
                w = tuple(j.get("window", "").split("~"))
                if len(w) == 2 and j.get("dealers"):
                    start, end = map(datetime.date.fromisoformat, w)
                    if start > end:
                        raise ValueError("invalid window")
                    coverage[w].add((area, office))
                    summaries.append((w, area, office, o, j))
            elif not (
                (topic in ("区域市场分析", "销售团队分析") and suffix == ".json")
                or (
                    topic == CHANNEL
                    and len(parts) > 4
                    and suffix in (".json", ".html")
                    and o["Size"] <= 4 * 1024**2
                )
            ):
                continue
            file_versions.append([key, o["ETag"].strip(chr(34))])
            objects.append((o, area, topic, office, suffix, day))

    assigned, dates, window, pending = choose_period(pairs, snapshots, coverage)
    for o, area, topic, office, suffix, day in objects:
        if topic in ("区域市场分析", "销售团队分析") and suffix == ".json":
            structured(
                json.loads(read(o).decode("utf-8-sig")),
                area,
                topic,
                version_ref(o)[:12],
                projects,
                regional,
            )
        if topic == CHANNEL and len(parts) > 4:
            key_name = normalize(office)
            if key_name in channel_areas and (channel_areas[key_name], channels[key_name]) != (
                area,
                office,
            ):
                raise ValueError("ambiguous channel")
            channels[key_name] = office
            channel_areas[key_name] = area
            if suffix == ".html" and 0 < o["Size"] <= 4 * 1024**2:
                report = channel_report(o, read(o))
                if report:
                    current = profiles.get(key_name)
                    if current and report["date"] == current["date"]:
                        raise ValueError("duplicate channel report period")
                    if not current or report["date"] > current["date"]:
                        profiles[key_name] = dict(report, channel=office, area=area)
            if suffix == ".json" and o["Size"] <= 4 * 1024**2:
                j = json.loads(read(o).decode("utf-8-sig"))
                if (
                    isinstance(j, dict)
                    and j.get("渠道") == office
                    and isinstance(j.get("区域分析接口字段"), dict)
                ):
                    notes = j["区域分析接口字段"]
                    fields = {
                        k: notes[k][:550]
                        for k in ["行业构成", "渠道布局", "市场开拓", "渠道发展", "团队投入"]
                        if isinstance(notes.get(k), str) and notes[k].strip()
                    }
                    if fields:
                        channel_insights.append({"area": area, "channel": office, "fields": fields})
        if topic == ASSIGN and day == assigned:
            if suffix == ".csv":
                data = read(o)
                try:
                    text = data.decode("utf-8-sig")
                except UnicodeDecodeError:
                    text = data.decode("gb18030")
                for row in csv.DictReader(io.StringIO(text)):
                    if row.get("分配渠道"):
                        ident = (
                            area,
                            office,
                            normalize(row["客户名称"]),
                            normalize(row["分配渠道"]),
                        )
                        if ident in compare:
                            raise ValueError("duplicate csv")
                        compare.add(ident)
            if suffix == ".xlsx":
                for row, ref, _ in rows(read(o), "分配名单"):
                    if not row.get("分配渠道"):
                        continue
                    name = normalize(row["客户名称"])
                    if (area, name) in assignments:
                        raise ValueError("ambiguous allocation")
                    names[area, name] = str(row["客户名称"]).strip()
                    attrs[area, name] = {
                        "industry": row["一级行业"],
                        "sub": row["二级行业"],
                        "level": row["客户级别"],
                        "capacity": amount(row["电控总容量(万/年)"]),
                    }
                    assignments[area, name] = (office, normalize(row["分配渠道"]), ref)
        if topic == POOL and suffix == ".xlsx" and day in dates:
            for row, ref, sheet in rows(read(o), None):
                offices[day].add((area, office))
                status = {"未报备": "0", "已报备": "1"}.get(row.get("报备客户状态"), "2")
                pool[day, area, normalize(row["客户名称"])].append((office, status, ref, sheet))
                total[day, area][status] += 1
    for w, area, office, o, j in summaries:
        if w != window:
            continue
        if j["criteria"].get("单位") != "元" or j["criteria"].get("有效成交") != "窗口内交货>=6万":
            raise ValueError("unexpected measure")
        sources["monthly"] += 1
        windows.add((area, office))
        for ch, v in j["dealers"].items():
            for idx, r in enumerate(v["customers"]):
                amt = r["amt"]
                if type(amt) not in (int, float) or not math.isfinite(amt):
                    raise ValueError("invalid amount")
                deals[area, normalize(r["name"])].append(
                    (
                        office,
                        normalize(ch),
                        amt,
                        version_ref(o)[:12] + "/customers[" + str(idx) + "]",
                    )
                )

    if not assignments or compare != {(a, o, n, c) for (a, n), (o, c, _) in assignments.items()}:
        raise ValueError("allocation sources differ")
    required = {(area, o) for (area, n), (o, _, _) in assignments.items()}
    if (
        sources["monthly"] != len(required)
        or required != windows
        or any(not required <= offices[d] for d in dates)
    ):
        raise ValueError("missing data")
    allocations = []
    for k, (office, ch, reference) in assignments.items():
        past = [pool[(d, *k)] for d in dates]
        states = "".join(v[0][1] if len(v) == 1 else "3" if v else "2" for v in past)
        links = deals.get(k, [])
        link = links[0] if len(links) == 1 else None
        moved = bool(
            (link and link[0] != office) or any(len(v) == 1 and v[0][0] != office for v in past[1:])
        )
        allocations.append(
            dict(
                name=names[k],
                area=k[0],
                channel=channels[ch],
                office=office,
                states=states,
                **attrs[k],
                windowMatchCount=len(links),
                windowRef=link[3] if link else None,
                references=[[reference]] + [[v[2] for v in entries] for entries in past],
                seen=channels[link[1]] if link else None,
                moved=moved,
                threshold=bool(link and link[2] >= 60000),
                windowAmount=link[2] if link else None,
            )
        )
    return {
        "period": {
            "assigned": assigned,
            "dates": dates,
            "window": " ~ ".join(window),
            "pending": pending,
            "sheets": [
                sorted({v[3] for (d, _, _), entries in pool.items() if d == day for v in entries})
                for day in dates
            ],
        },
        "profiles": list(profiles.values()),
        "projects": projects,
        "regional": regional,
        "at": int(time.time()),
        "allocations": allocations,
        "insights": channel_insights,
        "versions": file_versions,
        "pool": [
            {"area": a, "date": d, "total": sum(c.values()), "yes": c["1"], "no": c["0"]}
            for (d, a), c in total.items()
        ],
    }


if __name__ == "__main__":
    result = extract()
    if "--counts" in sys.argv:
        print(
            len(result["allocations"]),
            len(result["insights"]),
            len(result["versions"]),
            sum(r["total"] for r in result["pool"]),
            Counter(r["states"][-2:] for r in result["allocations"]),
        )
    else:
        print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
