import { useState, useEffect, useMemo } from "react";
import { Input, Select, Pagination } from "antd";
import type { Row, Batch, Props, Go, Doc, Location } from "./MemoryHubMarket";
import "./MemoryHubEvidence.less";
import { RelationMap } from "./MemoryHubLinks";

type Fact = { name: string; value: number; ref: string };
export type Profile = {
  area: string;
  channel: string;
  date: string;
  doc: string;
  sales: Fact[];
  visits: Fact[];
  products: Fact[];
  ranking: Fact[];
  minutes: Fact[];
};
export type Project = {
  area: string;
  customer: string;
  stage: string;
  level: string;
  name: string;
  model: string;
  industry: string;
  created: string;
  ref: string;
};
export type Region = {
  area: string;
  customer: string;
  series: string;
  model: string;
  amounts: string[];
  ref: string;
  asof: string;
};
type Open = (d: Doc) => void;
export const missingDetail = "未匹配到明细";
export const multipleDetails = "匹配到多条明细";
export const unknownDetails = "明细数量待核实";
export function detailLabel(r: Row) {
  if (r.seen) return "";
  if (r.windowMatchCount === 0) return missingDetail;
  if ((r.windowMatchCount ?? 0) > 1) return multipleDetails;
  return unknownDetails;
}
export function channelLabel(r: Row) {
  return !r.seen
    ? detailLabel(r)
    : r.moved
    ? "跨代表处"
    : r.seen === r.channel
    ? "同一渠道"
    : "渠道名不同";
}
export function periodOf(b: Batch) {
  const days = [...new Set(b.pool.map((v) => v.date))].sort();
  const p = b.period;
  const dates = p?.dates || days;
  const display = (d?: string) =>
    d?.replace(/^(....)(..)(..)$/, "$1/$2/$3") || "日期待核实";
  return {
    days: dates.map((d) => display(d).slice(5)),
    assigned: display(p?.assigned),
    end: display(dates[dates.length - 1]),
    window: p?.window || "统计期未提供",
  };
}
export function detailText(r: Row) {
  return detailLabel(r) === multipleDetails
    ? multipleDetails + "（" + r.windowMatchCount + " 条）"
    : detailLabel(r);
}
const norm = (v?: string | null) =>
  (v || "")
    .replace(/\s+/g, "")
    .replace(/（/g, "(")
    .replace(/）/g, ")")
    .toLowerCase();
const same = (f: Fact, s?: string) => !!s && norm(f.name) === norm(s);
const distinct = (a: string[]) =>
  [...new Set(a.filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh"));
const profileFor = (b: Batch, c?: string | null) =>
  b.profiles?.find((p) => p.channel === c);
const hit = (p: Profile | undefined, s: string) =>
  p && [...p.ranking, ...p.minutes].some((f) => same(f, s));
const client = (data: Props, name: string, area: string) => {
  const candidates = data.clients.filter(
    (c) => c.area === area && norm(c.name) === norm(name),
  );
  return candidates.length === 1 ? candidates[0] : undefined;
};
function Source({ data, p, open }: { data: Props; p: Profile; open: Open }) {
  const doc = data.market.docs.find((d) => d.id === p.doc);
  return (
    <button
      className="xe-link"
      disabled={!doc}
      onClick={() => doc && open(doc)}
    >
      渠道原文 · 截至 {p.date}
    </button>
  );
}
function Options({
  values,
  value,
  label,
  set,
}: {
  values: string[];
  value: string;
  label: string;
  set: (v: string) => void;
}) {
  return (
    <Select
      showSearch
      aria-label={label}
      value={value}
      style={{ width: 164, maxWidth: "100%" }}
      onChange={set}
      options={["", ...values].map((v) => ({ label: v || label, value: v }))}
    />
  );
}
type Context = { data: Props; go: Go; open: Open };
function funnel(
  start: Row[],
  profiles: Map<string, Profile>,
  clients: Map<string, Props["clients"][number]>,
  risk: boolean,
  product: string,
  limit = 500,
  baseline = 2,
  cross = "",
  gate = "",
) {
  const levels: Row[][] = [];
  const evidence = (r: Row) => !!hit(profiles.get(r.seen || ""), r.name);
  if (risk) {
    levels.push(
      start.filter(
        (r) =>
          r.states[baseline] === "0" &&
          r.states[3] === "1" &&
          (!cross || channelLabel(r) === cross) &&
          (!gate ||
            (gate === "达标"
              ? r.threshold
              : gate === "待核实"
              ? !r.seen
              : r.seen && !r.threshold)),
      ),
    );
    levels.push(levels[0].filter((r) => channelLabel(r) === "渠道名不同"));
    levels.push(levels[1].filter(evidence));
    levels.push(levels[2].filter((r) => r.threshold));
  } else {
    levels.push(
      start.filter((r) => r.states === "0000" && (r.capacity || 0) >= limit),
    );
    levels.push(
      levels[0].filter((r) => {
        const p = profiles.get(r.channel);
        return (
          p &&
          [p.visits, p.sales].every((l) =>
            l.some((f) => same(f, r.industry) && f.value > 0),
          )
        );
      }),
    );
    levels.push(
      levels[1].filter(
        (r) =>
          profiles
            .get(r.channel)
            ?.products.some((f) => same(f, product) && f.value > 0),
      ),
    );
    levels.push(
      levels[2].filter((r) => {
        const c = clients.get(r.candidate || "");
        return c?.owner && c.date;
      }),
    );
  }

  return { levels, evidence };
}
export function Focus({
  data,
  go,
  rows,
  loc,
}: {
  data: Props;
  go: Go;
  rows: Row[];
  loc: Location;
}) {
  const profiles = useMemo(
    () => new Map(data.market.batch!.profiles!.map((p) => [p.channel, p])),
    [data.market.batch],
  );
  const clients = useMemo(
    () => new Map(data.clients.map((c) => [c.id, c])),
    [data.clients],
  );
  const products = distinct(
    [...profiles.values()].flatMap((p) =>
      p.products.filter((f) => f.value > 0).map((f) => f.name),
    ),
  );
  const [chosen, select] = useSaved(loc, "focusProduct", "小型PLC");
  const product = products.includes(chosen) ? chosen : products[0] || "";
  const risk = funnel(rows, profiles, clients, true, "").levels;
  const leads = funnel(rows, profiles, clients, false, product).levels;
  const counts = new Map<string, number>();
  for (const r of leads[1]) {
    const c = clients.get(r.candidate || "");
    if (!c?.owner || !c.date) continue;
    const items = profiles.get(r.channel)?.products || [];
    for (const p of new Set(
      items.filter((f) => f.value > 0).map((f) => norm(f.name)),
    ))
      counts.set(p, (counts.get(p) || 0) + 1);
  }
  const ranked = products
    .map((value) => ({ value, n: counts.get(norm(value)) || 0 }))
    .sort((a, b) => b.n - a.n);
  const area = loc.area;
  const tasks: [string, number, string, Location][] = [
    [
      "渠道重点核查",
      risk[3].length,
      "渠道名不同 · 报告有记录 · 交货 ≥ 6 万",
      { tab: 8, step: 3 },
    ],
    [
      "未匹配到明细",
      risk[0].filter((r) => channelLabel(r) === missingDetail).length,
      "转为已报备 · 缺少交货依据",
      { tab: 3, status: "01", diff: missingDetail },
    ],
    [
      "可跟进线索",
      leads[3].length,
      product + " · 有负责人及画像，需确认需求",
      { tab: 8, product, leads: true, step: 3 },
    ],
    [
      "资料待补充",
      leads[2].length - leads[3].length,
      product + " · 待匹配客户、负责人或画像",
      { tab: 8, product, leads: true, gaps: true, step: 2 },
    ],
  ];
  return (
    <section className="xf">
      <div className="xe-line">
        <b>优先关注</b>
        <span>按可跟进数量排序 · 年电控容量 ≥ 500 万元</span>
        <Select
          showSearch
          aria-label="关注产品"
          value={product}
          onChange={select}
          options={ranked.map(({ value, n }) => ({
            value,
            label: value + " · " + n + " 条可跟进",
          }))}
          style={{ width: 239, maxWidth: "100%" }}
        />
      </div>
      <div className="xf-cards">
        {tasks.map(([name, n, hint, to]) => (
          <button key={name} onClick={() => go({ ...to, area })}>
            <span>{name} ↗</span>
            <strong>{n.toLocaleString("zh-CN")}</strong>
            <small>{hint}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
export function Trail({ data, go, open, loc }: { loc: Location } & Context) {
  const batch = data.market.batch!;
  const [risk, choose] = useSaved(loc, "risk", !loc.product && !loc.leads);
  const [baseline, compare] = useSaved(loc, "baseline", 2),
    [gaps, showGaps] = useSaved(loc, "gaps", !!loc.gaps),
    [limit, cap] = useSaved(loc, "limit", 500),
    [product, select] = useSaved(loc, "product", loc.product || "小型PLC");
  const [step, setStep] = useSaved(
      loc,
      "step",
      loc.step ?? (loc.leads || loc.product ? 2 : 0),
    ),
    [industry, setIndustry] = useSaved(loc, "industry", loc.industry || ""),
    [keyword, search] = useSaved(loc, "keyword", ""),
    [idx, pick] = useSaved(loc, "idx", 0);
  const [office, change] = useSaved(loc, "office", ""),
    [cross, mark] = useSaved(loc, "cross", ""),
    [gate, gateSet] = useSaved(loc, "gate", "");
  const profiles = useMemo(
    () => new Map(batch.profiles?.map((p) => [p.channel, p])),
    [batch],
  );
  const clients = useMemo(
    () => new Map(data.clients.map((c) => [c.id, c])),
    [data.clients],
  );
  const rows = batch.allocations.filter(
    (r) =>
      (!loc.area || loc.area === r.area) &&
      (!loc.channel || loc.channel === r.channel),
  );
  const start = rows.filter(
    (r) =>
      (!office || office === r.office) &&
      (!industry || industry === r.industry) &&
      norm([r.name, r.channel, r.seen, r.sub].join(" ")).includes(
        norm(keyword),
      ),
  );
  const { levels, evidence } = funnel(
    start,
    profiles,
    clients,
    risk,
    product,
    limit,
    baseline,
    cross,
    gate,
  );
  const ready = new Set(levels[3]);
  const { days, assigned, window: range } = periodOf(batch);
  const gap = !risk && gaps && step === 2;
  const shown = gap ? levels[2].filter((r) => !ready.has(r)) : levels[step],
    pos = idx < shown.length ? idx : 0,
    page = Math.floor(pos / 7),
    sel = shown[pos];
  const titles = risk
    ? [
        "未报备转已报备",
        "同代表处 · 渠道名不同",
        "渠道报告也出现",
        "窗口交货 ≥ 6 万",
      ]
    : [
        "四期均未报备",
        "同行业交货及拜访",
        "渠道有该产品记录",
        "有负责人和画像",
      ];
  function reset() {
    pick(0);
  }
  const toggle = (v: boolean) => {
    choose(v);
    reset();
    showGaps(false);
    setStep(0);
  };
  return (
    <div className="xr">
      <div className="xe-line xe-tools">
        <button aria-pressed={risk} onClick={() => toggle(true)}>
          报备变化核查
        </button>
        <button aria-pressed={!risk} onClick={() => toggle(false)}>
          按产品找线索
        </button>
        <small>
          {assigned} · {loc.area || "全部战区"} ·{" "}
          {loc.channel || "全部分配渠道"} · {rows.length} 条
        </small>
      </div>
      <div className="xe-line xe-tools">
        {risk ? (
          <>
            <button
              onClick={() => {
                compare(baseline === 2 ? 1 : 2);
                reset();
              }}
              aria-label="切换对比日"
            >
              {days[baseline]} → {days[3]} ⇄
            </button>
            <Select
              aria-label="选择对比快照"
              value={baseline}
              onChange={(v) => {
                compare(v);
                reset();
                setStep(0);
              }}
              options={days.slice(0, 3).map((day, value) => ({
                value,
                label: day + (value === 2 ? " 分配前" : " 快照"),
              }))}
            />
            <Options
              values={[
                "同一渠道",
                "渠道名不同",
                "跨代表处",
                missingDetail,
                multipleDetails,
                ...(rows.some((r) => detailLabel(r) === unknownDetails)
                  ? [unknownDetails]
                  : []),
              ]}
              label="全部渠道关系"
              value={cross}
              set={(v) => {
                mark(v);
                setStep(0);
                reset();
              }}
            />
            <Options
              values={["达标", "低于门槛", "待核实"]}
              label="窗口交货 · 全部"
              value={gate}
              set={(v) => {
                gateSet(v);
                setStep(0);
                reset();
              }}
            />
          </>
        ) : (
          <>
            <Select
              aria-label="容量下限"
              value={limit}
              onChange={(v) => {
                cap(v);
                reset();
              }}
              options={[0, 100, 300, 500, 1000].map((v) => ({
                value: v,
                label: v ? "年电控容量 ≥ " + v + " 万元" : "不限容量",
              }))}
            />
            <Select
              showSearch
              aria-label="产品线"
              style={{ width: 170 }}
              value={product}
              onChange={(v) => {
                select(v);
                showGaps(false);
                reset();
                setStep(2);
              }}
              options={distinct(
                (batch.profiles || []).flatMap((p) =>
                  p.products.map((f) => f.name),
                ),
              ).map((value) => ({ value }))}
            />
          </>
        )}
        <Options
          values={distinct(rows.map((r) => r.office))}
          label="全部代表处"
          value={office}
          set={(v) => {
            change(v);
            reset();
          }}
        />
        <Options
          values={distinct(rows.map((r) => r.industry || ""))}
          label="全部行业"
          value={industry}
          set={(v) => {
            setIndustry(v);
            reset();
          }}
        />
        <Input
          allowClear
          value={keyword}
          placeholder="客户、渠道或二级行业"
          style={{ width: 195 }}
          onChange={(e) => {
            search(e.target.value);
            reset();
          }}
        />
      </div>
      <div className="xr-path">
        {titles.map((s, i) => (
          <button
            className="xr-node"
            key={i}
            aria-pressed={step === i}
            onClick={() => {
              setStep(i);
              showGaps(false);
              reset();
            }}
          >
            <span>{s}</span>
            <strong>{levels[i].length.toLocaleString("zh-CN")}</strong>
            <small>
              {i === 0
                ? "符合条件的分配记录"
                : risk
                ? ["", "排除跨代表处", "同客户名与窗口渠道", range][i]
                : ["", "两项均为正", product, "同战区同名候选"][i]}
            </small>
          </button>
        ))}
      </div>
      <p>
        {risk
          ? "每一步在前一步的记录中筛选。窗口渠道来自交货统计，不能认定实际报备归属。交货统计期可能包含分配前的业务。"
          : "按分配渠道的行业经验和产品记录找线索。电控容量为估计值，渠道的产品记录不能代表客户需求或采购。"}
      </p>
      <div className="xe-split">
        <div className="xe-panel">
          {!risk && step === 2 && (
            <button
              className="xe-link"
              aria-pressed={gap}
              onClick={() => {
                showGaps(!gap);
                reset();
              }}
            >
              {gap ? "查看全部产品候选" : "仅看资料待补充"} ·{" "}
              {gap ? levels[2].length : levels[2].length - levels[3].length}
            </button>
          )}
          <b>
            {gap ? "资料待补充" : titles[step]} · {shown.length} 条
          </b>
          {shown.slice(page * 7, page * 7 + 7).map((r, i) => (
            <button
              key={r.area + r.name}
              className="xm-row"
              aria-pressed={sel === r}
              onClick={() => pick(page * 7 + i)}
            >
              <span>
                {r.name}
                <small>
                  {r.office} · {r.level}级
                </small>
              </span>
              <span>
                {r.channel}
                <small>分配渠道</small>
              </span>
              <span>
                {risk ? r.seen || detailText(r) : r.industry}
                <small>
                  {risk
                    ? evidence(r)
                      ? "渠道报告有记录"
                      : "窗口渠道"
                    : r.capacity
                    ? r.capacity + " 万元/年"
                    : "容量待核实"}
                </small>
              </span>
            </button>
          ))}
          {!shown.length && (
            <small>没有匹配记录。可点前一步查看更大范围。</small>
          )}
          {shown.length > 7 && (
            <Pagination
              simple
              current={page + 1}
              total={shown.length}
              pageSize={7}
              showSizeChanger={false}
              onChange={(p) => pick((p - 1) * 7)}
            />
          )}
        </div>
        <div className="xe-panel">
          {sel ? (
            <>
              <div className="xr-tree">
                <button
                  className="xr-person"
                  onClick={() => go({ tab: 3, row: sel })}
                >
                  {sel.name}
                </button>
                <div className="xr-branches">
                  <button onClick={() => go({ tab: 2, channel: sel.channel })}>
                    <small>分配渠道</small>
                    {sel.channel}
                  </button>
                  <button
                    disabled={!sel.seen}
                    onClick={() => go({ tab: 2, channel: sel.seen! })}
                  >
                    <small>窗口渠道</small>
                    {sel.seen || detailText(sel)}
                  </button>
                </div>
              </div>
              <small>
                {sel.area} · {sel.industry} · {sel.sub || "二级行业未标注"}
              </small>
              <Timeline row={sel} batch={batch} />
              {!risk && (
                <small>
                  {product} ·{" "}
                  {!sel.candidate
                    ? "未找到唯一同战区客户主档"
                    : [
                        !clients.get(sel.candidate)?.owner && "缺负责人",
                        !clients.get(sel.candidate)?.date && "缺画像",
                      ]
                        .filter(Boolean)
                        .join(" · ") || "已有负责人和画像"}
                </small>
              )}
              <RowFacts
                row={sel}
                data={data}
                go={go}
                open={open}
                product={risk ? "" : product}
              />
              <button
                className="xe-link"
                onClick={() => go({ tab: 3, row: sel })}
              >
                查看分配名单与四期来源行号 →
              </button>
              {sel.candidate && (
                <button
                  className="xe-link"
                  onClick={() => go({ tab: 1, id: sel.candidate! })}
                >
                  同战区客户候选 ·{" "}
                  {clients.get(sel.candidate)?.owner || "负责人待核实"} →
                </button>
              )}
            </>
          ) : (
            <small>请选择有记录的范围</small>
          )}
        </div>
      </div>
    </div>
  );
}
export function Timeline({ row, batch }: { row: Row; batch: Batch }) {
  const { days } = periodOf(batch);
  return (
    <div className="xe-timeline">
      {days.map((d, i) => (
        <span key={d}>
          <small>{d}</small>
          <b>
            {
              ["未报备", "已报备", "缺失或未知", "同名多行"][
                Number(row.states[i])
              ]
            }
          </b>
        </span>
      ))}
    </div>
  );
}
export function RowFacts({
  row: r,
  data,
  go,
  open,
  product,
}: { row: Row; product?: string } & Context) {
  const b = data.market.batch!;
  return (
    <div className="xr-proof">
      <small>
        {channelLabel(r)} ·{" "}
        {r.seen
          ? r.threshold
            ? "窗口交货达到 6 万元"
            : "窗口交货低于 6 万元"
          : "交货待核实"}
      </small>
      <div className="xf-amount">
        <b>
          {r.seen && r.windowAmount != null
            ? r.windowAmount.toLocaleString("zh-CN", {
                maximumFractionDigits: 2,
              }) + " 元"
            : "金额待核实"}
        </b>
        <small>交货统计期 · {periodOf(b).window}</small>
        <small>
          实际报备渠道未提供。缺少逐笔交货日期，无法拆分分配前后金额。
        </small>
        {r.windowRef && (
          <small>
            交货明细 · {r.seen} · {r.windowRef}
          </small>
        )}
      </div>
      <RelationMap data={data} row={r} go={go} />
      {distinct([r.channel, r.seen || ""]).map((k) => {
        const p = profileFor(b, k);
        return (
          <div key={k}>
            <button
              className="xe-link"
              onClick={() => go({ tab: 2, channel: k })}
            >
              {k === r.channel ? "分配" : "窗口"}
              {k === r.channel && r.seen === k ? "及窗口" : ""}渠道 · {k} →
            </button>
            {p && (
              <>
                <small>目录归属 · {p.area}</small>
                {[
                  ["客户排名", p.ranking, r.name],
                  ["客户纪要", p.minutes, r.name],
                  ["行业交货", p.sales, r.industry],
                  ["行业拜访", p.visits, r.industry],
                  ["渠道产品", p.products, product],
                ].map(([label, list, key]) =>
                  (list as Fact[])
                    .filter((f) => same(f, key as string))
                    .map((f) => (
                      <small key={f.ref}>
                        {String(label)} · {f.name} · {f.value}
                        {String(label).includes("行业交货") ||
                        label === "客户排名"
                          ? " 万元"
                          : label === "渠道产品"
                          ? "（原表值）"
                          : " 次"}{" "}
                        · {f.ref}
                      </small>
                    )),
                )}
                <Source data={data} p={p} open={open} />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ProfileLinks({
  data,
  go,
  open,
  name,
}: { name: string } & Context) {
  const p = profileFor(data.market.batch!, name);
  if (!p) return null;
  const groups = [
    ["行业交货 · 万元", p.sales],
    ["行业拜访 · 次", p.visits],
    ["产品线 · 原表值", p.products],
    ["客户排名 · 交货万元", p.ranking],
    ["客户纪要 · 次", p.minutes],
  ] as const;
  return (
    <div className="xr-proof">
      <Source p={p} data={data} open={open} />
      {groups.map(([label, items], i) => (
        <details key={label} className="xe-evidence">
          <summary>
            {label} · {items.length}
          </summary>
          {items.map((f) => {
            const c = i >= 3 ? client(data, f.name, p.area) : undefined;
            return (
              <div className="xe-field" key={f.ref}>
                <small>{f.ref}</small>
                <button
                  disabled={i >= 3 && !c}
                  onClick={() =>
                    go(
                      c
                        ? { tab: 1, id: c.id }
                        : i === 2
                        ? { tab: 9, product: f.name }
                        : {
                            tab: 8,
                            channel: name,
                            industry: f.name,
                            leads: true,
                          },
                    )
                  }
                >
                  {f.name} · {f.value}
                  {c ? " · 客户候选 →" : i < 3 ? " →" : ""}
                </button>
              </div>
            );
          })}
        </details>
      ))}
    </div>
  );
}
export function Backlinks({
  data,
  name,
  go,
}: {
  data: Props;
  name: string;
  go: Go;
}) {
  const b = data.market.batch;
  const links = b?.profiles?.filter((p) => hit(p, name)) || [];
  const projects =
    b?.projects?.filter((p) => norm(p.customer) === norm(name)) || [];
  const series =
    b?.regional?.filter((p) => norm(p.customer) === norm(name)) || [];
  return (
    <div className="xr-proof">
      {links.map((p) => (
        <button
          key={p.channel}
          className="xe-link"
          onClick={() => go({ tab: 2, channel: p.channel })}
        >
          渠道报告出现同名客户 · {p.channel} · {p.date} →
        </button>
      ))}
      {projects.length > 0 && (
        <button
          className="xe-link"
          onClick={() => go({ tab: 6, keyword: name })}
        >
          同名项目记录 · {projects.length} →
        </button>
      )}
      {series.length > 0 && (
        <button
          className="xe-link"
          onClick={() => go({ tab: 5, keyword: name })}
        >
          同名区域产品明细 · {series.length} →
        </button>
      )}
    </div>
  );
}
export function Catalog({ data, loc, go, open }: { loc: Location } & Context) {
  const b = data.market.batch!;
  const [q, search] = useSaved(loc, "q", loc.keyword || ""),
    [page, turn] = useSaved(loc, "page", 1),
    [stage, set] = useSaved(loc, "stage", ""),
    [product, select] = useSaved(loc, "product", loc.product || "小型PLC");
  const inArea = (r: { area: string }) => !loc.area || loc.area === r.area;
  const matches = (...args: string[]) => norm(args.join(" ")).includes(norm(q));
  const cards: {
    key: string;
    title: string;
    detail: string;
    source: string;
    customer?: string;
    area: string;
    channel?: string;
    p?: Profile;
  }[] = [];
  const projects = (b.projects || []).filter(inArea);
  if (loc.tab === 6)
    projects.forEach((r) => {
      if (
        (!stage || r.stage === stage) &&
        matches(r.customer, r.name, r.model, r.industry)
      )
        cards.push({
          key: r.ref,
          title: r.name,
          detail: [r.stage, r.level, r.model, r.industry, r.created]
            .filter(Boolean)
            .join(" · "),
          source: r.ref,
          customer: r.customer,
          area: r.area,
        });
    });
  if (loc.tab === 5)
    (b.regional || []).filter(inArea).forEach((r) => {
      if (matches(r.customer, r.series, r.model))
        cards.push({
          key: r.ref,
          title: r.series + " / " + r.model,
          detail:
            "年度总发货 " +
            r.amounts[0] +
            " · " +
            r.amounts
              .slice(1)
              .map((v, i) => "Q" + (i + 1) + " " + v)
              .join("　"),
          source: r.asof + " · " + r.ref,
          customer: r.customer,
          area: r.area,
        });
    });
  if (loc.tab === 9)
    (b.profiles || []).filter(inArea).forEach((p) => {
      const f = p.products.find((x) => same(x, product));
      if (f && matches(p.channel, ...p.sales.map((s) => s.name)))
        cards.push({
          key: p.channel,
          title: p.channel,
          detail:
            "本期原表值 " +
            f.value +
            " · " +
            p.sales.map((s) => s.name).join("、"),
          source: f.ref,
          channel: p.channel,
          p,
          area: p.area,
        });
    });
  const pageNow = page > Math.ceil(cards.length / 6) ? 1 : page;
  const direct =
    loc.tab === 9
      ? data.clients.filter(
          (c) =>
            inArea(c) &&
            c.products?.some((s) => norm(s) === norm(product)) &&
            matches(c.name, c.industry || "", c.owner || ""),
        )
      : [];
  return (
    <div className="xe-panel xr-records">
      <div className="xe-line">
        <b>
          {loc.tab === 6
            ? "历史项目清单"
            : loc.tab === 5
            ? "区域产品明细"
            : "产品关联渠道"}{" "}
          · {cards.length}
        </b>
        {loc.tab === 9 && (
          <>
            <Options
              values={distinct([
                ...(b.profiles || []).flatMap((p) =>
                  p.products.map((f) => f.name),
                ),
                ...data.clients.flatMap((c) => c.products || []),
              ])}
              value={product}
              set={(v) => {
                select(v || "小型PLC");
                turn(1);
              }}
              label="选择产品线"
            />
            <button
              className="xe-link"
              onClick={() => go({ tab: 8, product, area: loc.area })}
            >
              按此产品找分配线索 →
            </button>
          </>
        )}
        {loc.tab === 6 && (
          <Options
            values={distinct(projects.map((p) => p.stage))}
            label="全部阶段"
            value={stage}
            set={(v) => {
              set(v);
              turn(1);
            }}
          />
        )}
        <Input
          allowClear
          placeholder={loc.tab === 9 ? "渠道、行业或客户" : "客户、机型或名称"}
          value={q}
          style={{ maxWidth: 220 }}
          onChange={(e) => {
            search(e.target.value);
            turn(1);
          }}
        />
      </div>
      <small>
        {loc.tab === 6
          ? "来源于历史项目清单，创建日期不代表最新阶段。"
          : loc.tab === 5
          ? "仅显示有完整明细的来源，按原表分组还原客户与系列。"
          : "按渠道报告和客户历史产品标签分别查找，渠道产品不代表客户采购。"}
      </small>
      {loc.tab === 9 && (
        <details className="xe-evidence">
          <summary>历史产品标签命中的客户 · {direct.length}</summary>
          <div className="xe-line">
            {direct.map((c) => (
              <button key={c.id} onClick={() => go({ tab: 1, id: c.id })}>
                {c.name}
              </button>
            ))}
          </div>
        </details>
      )}
      {cards.slice((pageNow - 1) * 6, pageNow * 6).map((r) => {
        const c = r.customer && client(data, r.customer, r.area);
        return (
          <div className="xr-record" key={r.key}>
            <b>{r.title}</b>
            <small>
              {r.area} · {r.detail}
            </small>
            <div className="xe-line">
              <small>{r.source}</small>
              {r.customer &&
                (c ? (
                  <button
                    className="xe-link"
                    onClick={() => go({ tab: 1, id: c.id })}
                  >
                    {r.customer} · 同名候选 →
                  </button>
                ) : (
                  <span>{r.customer} · 无唯一主档</span>
                ))}
              {r.p && (
                <>
                  <button
                    className="xe-link"
                    onClick={() => go({ tab: 2, channel: r.channel })}
                  >
                    查看渠道 →
                  </button>
                  <Source data={data} p={r.p} open={open} />
                </>
              )}
            </div>
          </div>
        );
      })}
      {cards.length > 6 && (
        <Pagination
          simple
          current={pageNow}
          total={cards.length}
          pageSize={6}
          showSizeChanger={false}
          onChange={turn}
        />
      )}
    </div>
  );
}

// Entries live only while their corresponding in-memory navigation entries exist.
const positions = new WeakMap<Location, Map<string, unknown>>();
export function useSaved<T>(loc: Location, key: string, initial: T) {
  const [value, set] = useState<T>(
    () => (positions.get(loc)?.get(key) as T | undefined) ?? initial,
  );
  useEffect(() => {
    const state = positions.get(loc) ?? new Map();
    state.set(key, value);
    positions.set(loc, state);
  }, [loc, key, value]);
  return [value, set] as const;
}
