"""Octop release checks and immutable handoff. No service changes or credentials."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import tomllib
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PRODUCTION = HERE / "production.json"
ARCHIVE = HERE / ".releases"
DASH = ROOT / "dashboard"

BACKEND = [
    "tests/unit/api/test_update_router.py",
    "tests/unit/auth/test_wecom_adapter.py",
    "tests/integration/test_auth_oauth.py",
    "tests/unit/usage/test_usage_analytics.py",
    "tests/integration/test_usage_api.py",
    "tests/unit/cron/test_cron_delivery.py",
    "tests/unit/cron/test_cron_lease.py",
    "tests/unit/cron/test_maintenance_reply.py",
    "tests/unit/users/test_group_access.py",
]
FRONTEND = [
    "src/pages/Login/Login.wecom.test.tsx",
    "src/pages/Control/TokenUsage/components/SessionsView.test.tsx",
    "src/sw-register.test.ts",
    "src/hooks/useUpdateStatus.test.ts",
    "src/layouts/Header.test.tsx",
    "src/components/AvatarDropdown.displayName.test.tsx",
    "src/components/CurrentVersionBadge/index.test.tsx",
]
MARKERS = {
    "octop/infra/gateway/process/processor.py": b"SENDER_ID_KEY",
    "octop/api/app.py": b"JsonGZipMiddleware",
    "octop/api/middleware/json_gzip.py": b"async def __call__",
    "octop/infra/cron/delivery.py": b"CronReplyFailed",
    "octop/api/routers/auth_oauth.py": b"wecom_in_app",
    "octop/api/routers/update.py": b"local_only",
    "octop/infra/usage/analytics.py": b"_attach_requesters",
}


# The public branding branch uses the b9 layout. Keep newer release checks intact.
B9 = (
    tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf8"))["project"]["version"]
    == "1.0.3b9"
)
if B9:
    BACKEND.remove("tests/unit/cron/test_maintenance_reply.py")
    FRONTEND = [
        "src/pages/Login/Login.passkey.test.tsx",
        "src/pages/Login/Login.remember.test.tsx",
        "src/sw-register.test.ts",
        "src/hooks/useUpdateStatus.test.ts",
        "src/layouts/Header.test.tsx",
        "src/layouts/SidebarCollapsedIconNav.test.tsx",
        "src/components/AvatarDropdown.displayName.test.tsx",
    ]
    MARKERS = {
        "octop/infra/gateway/process/processor.py": b"def _inbound_thread_id",
        "octop/api/app.py": b"def dashboard_cache_control",
        "octop/infra/cron/delivery.py": b"class CronDeliveryService",
        "octop/api/routers/auth_oauth.py": b"class OauthExchangeBody",
        "octop/api/routers/update.py": b"class UpdateSettingsBody",
        "octop/infra/usage/analytics.py": b"def _split_model",
    }
ENTRY = b"index." if B9 else b"app-entry."


def require(ok: bool, reason: str) -> None:
    if not ok:
        raise ValueError(reason)


def git(*args: str) -> str:
    return subprocess.check_output(["git", *args], cwd=ROOT, encoding="utf8").rstrip("\n")


def read(path: Path) -> dict[str, Any]:
    result = json.loads(path.read_text(encoding="utf8"))
    if not isinstance(result, dict):
        raise ValueError(f"invalid JSON object in {path}")
    return result


def save(path: Path, obj: dict[str, Any]) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
    tmp.replace(path)


def sha(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def changes(a: str, b: str) -> set[str]:
    # Count both sides of renames, including deletions outside the allowlist.
    return set(git("diff", "--name-only", "--no-renames", "-z", a, b, "--").split("\0")) - {""}


HUB = "extensions/xiaolei/memory-hub/"
READER = {"market.py", "relations.py", "market.cjs", "source.cjs", "access.cjs", "worker.cjs"}
THEME_BASE = HERE / "graph-production.json"


def scope() -> dict[str, Any]:
    """Report independent release units. Do not change the wheel's 206 policy."""
    p = plan()
    if THEME_BASE.exists() or (ROOT / HUB).is_dir():
        base = read(THEME_BASE)
    else:
        base = {"commit": p["base"], "dashboard": p["base"], "reader_commit": p["base"]}
    graph = base["commit"]
    require(git("merge-base", graph, "HEAD") == graph, "reconcile graph production history")
    untracked = set(git("ls-files", "--others", "--exclude-standard", "-z").split("\0")) - {""}

    def pending(ref: str) -> set[str]:
        return set(git("diff", "--name-only", "--no-renames", "-z", ref, "--").split("\0")) - {""}

    app = [
        f
        for f in pending(p["base"]) | untracked
        if not f.startswith(("extensions/xiaolei/", "deploy/99/", "tests/", "docs/"))
        and f not in {"HANDOFF.md", "README.md", "AGENTS.md"}
    ]
    paths = pending(graph) | untracked
    reader = base["reader_commit"]
    require(git("merge-base", reader, "HEAD") == reader, "reconcile reader history")
    reader_files = {HUB + "portal/" + name for name in READER}
    paths = (paths - reader_files) | ((pending(reader) | untracked) & reader_files)
    groups: dict[str, list[str]] = {"theme": [], "reader76": [], "other": []}
    for f in sorted(paths):
        if not f.startswith(HUB):
            continue
        name = f[len(HUB) :]
        if name.startswith("MemoryHub") or name in {"theme.json", "build-theme.ps1"}:
            groups["theme"].append(f)
        elif name.startswith("portal/") and name[7:] in READER:
            groups["reader76"].append(f)
        elif not (name.endswith(".md") or name.startswith("test_") or name == "portal/test.cjs"):
            groups["other"].append(f)
    # A host-only change can keep the theme. Dashboard/catalog changes require revalidation.
    frontend = ("dashboard/", "src/octop/infra/gateway/channels/catalog.json")
    rebuild = (THEME_BASE.exists() or (ROOT / HUB).is_dir()) and any(
        f.startswith(frontend) for f in pending(base["dashboard"]) | untracked
    )
    history = bool(p["merges"] or p["tags"] or p["upstream_commits"])
    return {
        "head": p["commit"],
        "app_base": p["base"],
        "graph_base": graph,
        "reader_base": reader,
        "build_app": bool(app or history),
        "app_files": sorted(app),
        "build_theme": bool(groups["theme"] or rebuild),
        **groups,
        "dashboard_changed": rebuild,
        "review": sorted(f for f in paths if f.startswith("extensions/") and not f.startswith(HUB)),
        "dirty": git("status", "--porcelain", "--untracked-files=normal").splitlines(),
    }


def theme_key(version: str) -> str:
    hub = ROOT / HUB
    files = [hub / "build-theme.ps1", hub / "theme.json", *sorted(hub.glob("MemoryHub*"))]
    files += [DASH / "package-lock.json", DASH / "node_modules/.package-lock.json"]
    inputs = [(str(f.relative_to(ROOT)), sha(f)) for f in files]
    node = subprocess.check_output([tool("node"), "--version"], text=True).strip()
    return hashlib.sha256(json.dumps([version, node, inputs]).encode()).hexdigest()


def prepare_theme(version: str, fresh: bool = False) -> None:
    """Cache only immutable production bytes. Re-run UI tests even on cache hits."""
    hub = ROOT / HUB
    key = theme_key(version)
    folder = ARCHIVE / "themes" / key
    package = folder / "xl-memory-theme.tar.gz"
    record = folder / "manifest.json"
    if not fresh and record.is_file():
        m = read(record)
        require(
            m["key"] == key and m["sha256"] == sha(package), "theme cache mismatch, use --fresh"
        )
        print("Verified cached theme", key)
    else:
        command = [
            "pwsh",
            "-NoProfile",
            "-File",
            str(hub / "build-theme.ps1"),
            "-Version",
            version,
            "-Production",
        ]
        result = subprocess.check_output(command, cwd=ROOT, encoding="utf8")
        source = Path(result.splitlines()[0].strip()) / package.name
        require(key == theme_key(version), "theme inputs changed during build")
        folder.mkdir(parents=True, exist_ok=True)
        tmp = folder / "incoming.tar.gz"
        shutil.copyfile(source, tmp)
        tmp.replace(package)
        save(record, {"key": key, "dashboard": version, "sha256": sha(package)})
    # The tests operate on the exact extracted archive, never on stale temp output.
    with tempfile.TemporaryDirectory() as work:
        with tarfile.open(package) as archive:
            archive.extractall(Path(work) / "theme", filter="data")
        subprocess.run(
            [
                sys.executable,
                "-X",
                "utf8",
                "-B",
                "test_live_ui.py",
                work,
                "--chrome",
                "--prod",
                "--restore",
            ],
            cwd=hub,
            check=True,
        )
    require(key == theme_key(version) and sha(package) == read(record)["sha256"], "theme changed")
    print("Local theme verified", package, sha(package))


def prepare(ref: str, fresh: bool) -> None:
    s = scope()
    print(json.dumps(s, indent=2, ensure_ascii=False), flush=True)
    if s["other"] or s["review"]:
        print("Separate review required for other extensions. No deployment is performed.")
    if s["build_app"] or s["build_theme"] or s["reader76"]:
        require(
            not git(
                "status", "--porcelain", "--", HUB, "dashboard", "src", "uv.lock", "pyproject.toml"
            ),
            "commit runtime inputs before release preparation",
        )
    if s["build_app"]:
        build(ref)  # Includes plan, regress and the existing clean-tree checks.
    elif s["build_theme"] or s["reader76"]:
        regress()
    else:
        print("No Octop wheel, graph theme or reader changes to prepare.")
        return
    if s["reader76"]:
        hub = ROOT / HUB
        subprocess.run(
            [sys.executable, "-B", "-m", "unittest", "test_business", "test_relations"],
            cwd=hub,
            check=True,
        )
        subprocess.run([tool("node"), "portal/test.cjs"], cwd=hub, check=True)
        print("Reader changes require 206 acceptance and separate 76 rollout", s["reader76"])
    if s["build_theme"]:
        version = s["head"] if s["dashboard_changed"] else read(THEME_BASE)["dashboard"]
        prepare_theme(version, fresh)
    require(scope() == s, "release scope changed during preparation")


def display_only(path: str) -> bool:
    return path in {
        "HANDOFF.md",
        "deploy/99/production.json",
        "dashboard/src/locales/en.json",
        "dashboard/src/locales/zh.json",
    } or (path.startswith("dashboard/src/") and path.endswith((".css", ".less")))


def plan() -> dict[str, Any]:
    prod = read(PRODUCTION)
    base = prod["commit"]
    head = git("rev-parse", "HEAD")
    require(git("rev-parse", base + "^{commit}") == base, "invalid production commit")
    require(git("merge-base", base, head) == base, "production diverged, reconcile history first")
    files = changes(base, head)
    reasons = sorted(p for p in files if not display_only(p))
    merges = git("rev-list", "--merges", f"{base}..{head}").splitlines()
    tags = git("tag", "--merged", head, "--no-merged", base, "--list", "v[0-9]*").splitlines()
    # A fast-forward can bring in untagged upstream commits without a merge commit.
    incoming = set(
        git("rev-list", "--remotes=upsteam", "--remotes=upstream", "--not", base).splitlines()
    )
    shared = sorted(incoming.intersection(git("rev-list", f"{base}..{head}").splitlines()))
    return {
        "base": base,
        "previous_sha256": prod["sha256"],
        "commit": head,
        "files": sorted(files),
        "review": reasons,
        "merges": merges,
        "tags": tags,
        "upstream_commits": shared,
        "needs_206": bool(merges or tags or shared or reasons),
    }


def upstream(ref: str) -> tuple[str, str]:
    prod = read(PRODUCTION)
    ref = ref or prod["tag"]
    require(
        bool(re.fullmatch(r"v[0-9][a-zA-Z0-9.-]*|[0-9a-f]{40}", ref)), "use a v-tag or full SHA"
    )
    name = "refs/tags/" + ref if ref.startswith("v") else ref
    commit = git("rev-parse", "--verify", name + "^{commit}")
    old = prod["upstream"]
    require(git("merge-base", old, commit) == old, "upstream rollback or fork")
    if ref == prod["tag"]:
        require(commit == old, "production tag moved")
    return ref, commit


def review(ref: str) -> None:
    old = read(PRODUCTION)["upstream"]
    name, new = upstream(ref)
    local = changes(old, "HEAD")
    incoming = changes(old, new)
    print(name, new, "upstream files", len(incoming), "local files", len(local))
    print("Overlap (run before merging):", *sorted(local & incoming), sep="\n")


def tool(name: str) -> str:
    exe = shutil.which(name)
    if exe:
        return exe
    home = Path.home()
    fallback = {
        "uv": home / ".local/bin/uv.exe",
        "node": home / ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe",
    }[name]
    require(fallback.is_file(), f"missing {name}")
    return str(fallback)


def regress() -> None:
    # Vitest treats its arguments as substring filters. Fail on any missing file.
    for path in FRONTEND:
        require((DASH / path).is_file(), f"missing regression suite: {path}")
    with ThreadPoolExecutor(max_workers=2) as pool:
        backend = pool.submit(_regress_backend)
        frontend = pool.submit(_regress_frontend)
        backend.result()
        frontend.result()


def _regress_backend() -> None:
    subprocess.run(
        [
            tool("uv"),
            "run",
            "--no-sync",
            "pytest",
            "-p",
            "no:cacheprovider",
            "-q",
            "-m",
            "not live",
            *BACKEND,
            "deploy/99/test_deploy.py",
        ],
        cwd=ROOT,
        check=True,
    )


def _regress_frontend() -> None:
    subprocess.run(
        [
            tool("node"),
            "node_modules/vitest/vitest.mjs",
            "run",
            "--maxWorkers=2",
            "--minWorkers=1",
            "--hookTimeout=45000",
            *FRONTEND,
        ],
        cwd=DASH,
        check=True,
    )


def check_wheel(wheel: Path) -> None:
    with zipfile.ZipFile(wheel) as z:
        for name, marker in MARKERS.items():
            require(marker in z.read(name), f"missing custom behavior marker in {name}")
        require(ENTRY in z.read("octop/dashboard/index.html"), "missing dashboard bundle")


def clean() -> None:
    require(not git("status", "--porcelain"), "commit changes first")


def build(ref: str) -> None:
    clean()
    p = plan()
    require(p["commit"] != p["base"], "already in production")
    require(
        bool(ref) or not (p["merges"] or p["tags"] or p["upstream_commits"]),
        "confirm upstream tag/SHA via --upstream",
    )
    name, commit = upstream(ref)
    require(git("merge-base", commit, "HEAD") == commit, "upstream not in candidate")
    unaccounted = set(p["upstream_commits"]) - set(
        git("rev-list", commit, "--not", p["base"]).splitlines()
    )
    require(not unaccounted, "selected upstream does not cover all new upstream commits")
    for tag in p["tags"]:
        tip = git("rev-parse", f"refs/tags/{tag}^{{commit}}")
        require(git("merge-base", tip, commit) == tip, "newer tag in candidate, review upstream")
    regress()
    for cmd in [["typescript/bin/tsc", "-b"], ["vite/bin/vite.js", "build"]]:
        subprocess.run([tool("node"), "node_modules/" + cmd[0], *cmd[1:]], cwd=DASH, check=True)
    folder = ARCHIVE / p["commit"] / datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    folder.mkdir(parents=True)
    subprocess.run([tool("uv"), "build", "--wheel", "--out-dir", str(folder)], cwd=ROOT, check=True)
    (wheel,) = folder.glob("octop-*.whl")
    check_wheel(wheel)
    clean()
    require(plan() == p, "source changed during build")
    p.update(
        needs_206=p["needs_206"] or commit != read(PRODUCTION)["upstream"],
        upstream=commit,
        tag=name,
        wheel=wheel.name,
        sha256=sha(wheel),
        locks={f: sha(ROOT / f) for f in ("uv.lock", "dashboard/package-lock.json")},
        dependencies={
            pkg["name"]: pkg["version"]
            for pkg in tomllib.loads((ROOT / "uv.lock").read_text(encoding="utf8"))["package"]
            if pkg["name"].startswith("octop")
        },
    )
    save(folder / "manifest.json", p)
    print("Release ID", folder.relative_to(ARCHIVE).as_posix(), "SHA256", p["sha256"])


def candidate(release: str, *, production: bool) -> tuple[Path, dict[str, Any]]:
    require(bool(re.fullmatch(r"[a-f0-9]{40}/[0-9]{8}T[0-9]{6}Z", release)), "invalid release ID")
    clean()
    folder = ARCHIVE / release
    m = read(folder / "manifest.json")
    p = plan()
    p["needs_206"] = p["needs_206"] or m["upstream"] != read(PRODUCTION)["upstream"]
    require(
        folder.parent.name == p["commit"] and all(m[k] == v for k, v in p.items()),
        "production, history or candidate changed, rebuild",
    )
    require(upstream(m["tag"])[1] == m["upstream"], "upstream changed")
    (wheel,) = folder.glob("octop-*.whl")
    require(wheel.name == m["wheel"] and sha(wheel) == m["sha256"], "wheel digest mismatch")
    check_wheel(wheel)
    if production and p["needs_206"]:
        receipt = read(folder / "accepted-206.json")
        require(receipt["manifest"] == sha(folder / "manifest.json"), "206 approval mismatch")
    return wheel, m


def stage(release: str, target: str, config: Path, *, stream: bool = False) -> None:
    wheel, m = candidate(release, production=target == "99")
    site = read(HERE / "deploy.local.json")[target]
    alias, host, user = site["alias"], site["host"], site["user"]
    for value in (alias, host, user):
        require(bool(re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9._-]*", value)), "invalid SSH target")
    opts = ["-F", str(config), "-o", "StrictHostKeyChecking=yes"]
    settings = subprocess.check_output(["ssh", "-G", *opts, alias], text=True).splitlines()
    require(
        f"hostname {host}" in settings and f"user {user}" in settings and "port 22" in settings,
        "SSH target mismatch",
    )
    require(bool(re.fullmatch(r"octop-[a-zA-Z0-9.+_-]+\.whl", wheel.name)), "unexpected wheel name")
    folder = "octop-releases/" + release
    remote = f"{folder}/{wheel.name}"
    # Exclusive directory per attempt. Upload never installs, escalates, or restarts.
    check = f'set -eu; hostname; whoami; date -Is; test "$(id -un)" = {user}; '
    create = check + f"umask 077; mkdir -p {folder.rsplit('/', 1)[0]}; mkdir {folder}; "
    if stream:
        # Read binary stdin without PTY conversion. SSH handles authentication separately.
        receive = (
            create + f"cat > {remote}.part; "
            f"echo '{m['sha256']}  {remote}.part' | sha256sum -c -; "
            f"mv -T {remote}.part {remote}"
        )
        with wheel.open("rb") as data:
            subprocess.run(["ssh", "-T", *opts, alias, receive], stdin=data, check=True)
    else:
        subprocess.run(["ssh", *opts, alias, create], check=True)
        subprocess.run(["scp", *opts, str(wheel), f"{alias}:{remote}"], check=True)
        subprocess.run(
            ["ssh", *opts, alias, check + f"echo '{m['sha256']}  {remote}' | sha256sum -c -"],
            check=True,
        )
    save(wheel.parent / f"staged-{target}.json", {"sha256": m["sha256"], "path": remote})
    print("Staged only:", alias, remote)


def probe(target: str, wheel: Path) -> None:
    """Check the actual entry point, including cached HTML and its main asset."""
    base = read(HERE / "deploy.local.json")[target]["url"].rstrip("/")
    require(
        base.startswith("https://" if target == "99" else ("http://", "https://")),
        "invalid service URL",
    )
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def get(path: str) -> bytes:
        with opener.open(base + path, timeout=12) as res:
            require(res.url == base + path, f"unexpected redirect for {path}")
            return bytes(res.read())

    health = json.loads(get("/api/health"))
    require(health.get("ok") is True and health.get("db") is True, "health or database failed")
    providers = json.loads(get("/api/auth/oauth/status"))["providers"]
    require(
        any(p.get("kind") == "wecom" and p.get("enabled") is True for p in providers),
        "WeCom login is disabled",
    )
    try:
        get("/api/agents")
    except urllib.error.HTTPError as error:
        require(error.code == 401, "unexpected anonymous status")
    else:
        raise ValueError("anonymous access not rejected")
    html = get("/")
    with zipfile.ZipFile(wheel) as z:
        match = re.search(
            rb"/assets/" + re.escape(ENTRY) + rb"[\w-]+\.js", z.read("octop/dashboard/index.html")
        )
        if not match or match[0] not in html:
            raise ValueError("incorrect dashboard entry")
        path = match[0].decode("ascii")
        require(get(path) == z.read("octop/dashboard" + path), "dashboard asset mismatch")
    print(target, "health, DB, WeCom provider, anonymous rejection and dashboard OK", path)


def confirm(release: str, target: str, digest: str, rollback: str) -> None:
    wheel, m = candidate(release, production=target == "99")
    folder = wheel.parent
    require(
        read(folder / f"staged-{target}.json")["sha256"] == digest == m["sha256"],
        "deployed SHA256 must match staged artifact",
    )
    probe(target, wheel)
    receipt = {
        "manifest": sha(folder / "manifest.json"),
        "sha256": digest,
        "checked_at": datetime.now(UTC).isoformat(),
    }
    if target == "206":
        save(folder / "accepted-206.json", receipt)
    else:
        require(
            rollback.startswith("/var/backups/octop/") and ".." not in rollback,
            "supply the verified rollback directory",
        )
        save(folder / "previous-99.json", read(PRODUCTION))
        save(folder / "accepted-99.json", receipt)
        save(
            PRODUCTION,
            {
                "commit": m["commit"],
                "tag": m["tag"],
                "upstream": m["upstream"],
                "sha256": digest,
                "rollback": rollback,
            },
        )
    print("Recorded", target, m["commit"], digest)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("plan")
    sub.add_parser("scope")
    prepare_cmd = sub.add_parser("prepare")
    prepare_cmd.add_argument("--upstream", default="")
    prepare_cmd.add_argument("--fresh", action="store_true")
    sub.add_parser("theme-check").add_argument("--fresh", action="store_true")
    sub.add_parser("regress")
    live = sub.add_parser("probe")
    live.add_argument("target", choices=["206", "99"])
    live.add_argument("wheel", type=Path)
    sub.add_parser("review").add_argument("ref")
    sub.add_parser("build").add_argument("--upstream", default="")
    for name in ("stage", "confirm"):
        command = sub.add_parser(name)
        command.add_argument("target", choices=["206", "99"])
        command.add_argument("release")
        if name == "stage":
            command.add_argument(
                "--stream", action="store_true", help="upload and verify in one SSH session"
            )
            command.add_argument("--ssh-config", type=Path, default=Path("ssh_config"))
        else:
            command.add_argument("--verified-sha", required=True)
            command.add_argument("--rollback", default="")
            command.add_argument(
                "--checks-passed",
                action="store_true",
                required=True,
                help="operator verified deployed files, health and business checks",
            )
    args = parser.parse_args()
    if args.action == "plan":
        print(json.dumps(plan(), indent=2, ensure_ascii=False))
        if git("status", "--porcelain"):
            print("Uncommitted changes excluded. Build and staging blocked.")
    elif args.action == "scope":
        print(json.dumps(scope(), indent=2, ensure_ascii=False))
    elif args.action == "prepare":
        prepare(args.upstream, args.fresh)
    elif args.action == "theme-check":
        prepare_theme(read(THEME_BASE)["dashboard"], args.fresh)
    elif args.action == "regress":
        regress()
    elif args.action == "probe":
        probe(args.target, args.wheel)
    elif args.action == "review":
        review(args.ref)
    elif args.action == "build":
        build(args.upstream)
    elif args.action == "stage":
        stage(args.release, args.target, args.ssh_config, stream=args.stream)
    elif args.action == "confirm":
        confirm(args.release, args.target, args.verified_sha, args.rollback)


if __name__ == "__main__":
    try:
        main()
    except (
        ValueError,
        KeyError,
        OSError,
        subprocess.CalledProcessError,
        zipfile.BadZipFile,
    ) as exc:
        sys.exit(f"release blocked: {exc}")
