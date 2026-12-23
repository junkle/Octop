"""Local-only release regression tests. No servers or personal Git config needed."""

import importlib.util
import re
import subprocess
import zipfile
from pathlib import Path
from types import ModuleType

import pytest


@pytest.fixture
def release(tmp_path: Path) -> ModuleType:
    spec = importlib.util.spec_from_file_location("release", Path(__file__).with_name("deploy.py"))
    assert spec and spec.loader
    d = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(d)
    vars(d).update(ROOT=tmp_path, PRODUCTION=tmp_path / "prod.json", ARCHIVE=tmp_path / "artifacts")
    subprocess.run(["git", "init", "-q", "-b", "branding"], cwd=tmp_path, check=True)
    d.git("config", "user.name", "Release Test")
    d.git("config", "user.email", "tests@example.invalid")
    d.git("config", "commit.gpgsign", "false")
    d.git("config", "core.hooksPath", str(tmp_path / "no-hooks"))
    (tmp_path / ".gitignore").write_text("artifacts/\nprod.json\n")
    commit(d, "dashboard/src/base.less")
    base = d.git("rev-parse", "HEAD")
    d.git("tag", "v1", base)
    d.save(d.PRODUCTION, {"commit": base, "sha256": "a" * 64, "upstream": base, "tag": "v1"})
    return d


def commit(d: ModuleType, name: str) -> None:
    path = d.ROOT / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("test", encoding="utf8")
    d.git("add", "-A")
    d.git("commit", "-qm", "test")


def test_low_risk_only(release: ModuleType) -> None:
    commit(release, "dashboard/src/new.less")
    assert release.plan()["needs_206"] is False


def test_pending_backend_change_survives_last_style_commit(release: ModuleType) -> None:
    commit(release, "src/octop/auth.py")
    commit(release, "dashboard/src/new.css")
    assert release.plan()["review"] == ["src/octop/auth.py"]
    assert release.plan()["needs_206"]


@pytest.mark.parametrize("kind", ["tag", "merge"])
def test_upstream_then_style_change(release: ModuleType, kind: str) -> None:
    d = release
    d.git("checkout", "-qb", "incoming")
    commit(d, "dashboard/src/theme.less")
    if kind == "tag":
        d.git("tag", "v2")
    d.git("checkout", "-q", "branding")
    d.git("merge", "--ff-only" if kind == "tag" else "--no-ff", "-qm", "sync", "incoming")
    commit(d, "dashboard/src/new.css")
    p = d.plan()
    assert not p["review"] and p["needs_206"]
    assert p["merges"] if kind == "merge" else p["tags"] == ["v2"]


def test_untagged_upstream_fast_forward(release: ModuleType) -> None:
    commit(release, "dashboard/src/new.less")
    release.git("update-ref", "refs/remotes/upsteam/main", "HEAD")
    assert release.plan()["needs_206"]


def test_approval_binds_production_to_the_exact_tested_package(
    release: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    d = release
    monkeypatch.setattr(d, "probe", lambda target, wheel: None)
    commit(d, "server.py")
    m = d.plan()
    rid = m["commit"] + "/20261218T000000Z"
    folder = d.ARCHIVE / rid
    folder.mkdir(parents=True)
    wheel = folder / "octop-1-py3-none-any.whl"
    with zipfile.ZipFile(wheel, "w") as z:
        for name, marker in d.MARKERS.items():
            z.writestr(name, marker)
        z.writestr("octop/dashboard/index.html", d.ENTRY + b"js")
    digest = d.sha(wheel)
    m.update(tag="v1", upstream=m["base"], wheel=wheel.name, sha256=digest)
    d.save(folder / "manifest.json", m)
    with pytest.raises(FileNotFoundError):
        d.candidate(rid, production=True)
    d.save(folder / "staged-206.json", {"sha256": digest})
    with pytest.raises(ValueError, match="deployed SHA"):
        d.confirm(rid, "206", "0" * 64, "")
    d.confirm(rid, "206", digest, "")
    assert d.candidate(rid, production=True)[0] == wheel
    original = wheel.read_bytes()
    wheel.write_bytes(original + b"changed")
    with pytest.raises(ValueError, match="digest mismatch"):
        d.candidate(rid, production=True)
    wheel.write_bytes(original)
    d.save(folder / "staged-99.json", {"sha256": digest})
    d.confirm(rid, "99", digest, "/var/backups/octop/verified/")
    assert d.plan()["base"] == m["commit"]
    with pytest.raises(ValueError, match="changed"):
        d.candidate(rid, production=True)


def test_build_and_stage_without_remote_side_effects(
    release: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    d = release
    monkeypatch.setattr(d, "HERE", d.ROOT)
    d.save(
        d.ROOT / "deploy.local.json",
        {"206": {"alias": "test", "host": "test.example.org", "user": "tester"}},
    )
    (d.ROOT / "dashboard/package-lock.json").write_text("{}")
    (d.ROOT / "uv.lock").write_text('[[package]]\nname="octop"\nversion="1"\n')
    commit(d, "server.py")
    calls = []
    original_run = subprocess.run

    def fake_run(cmd: list[str], **kwargs: object) -> object:
        if cmd[0] == "git":
            return original_run(cmd, **kwargs)  # type: ignore[call-overload]
        if "-T" in cmd:
            assert "sha256sum -c -" in cmd[-1] and "mv -T" in cmd[-1]
            assert kwargs["stdin"].read(2) == b"PK"
        calls.append(cmd[0])
        if "build" in cmd and "--wheel" in cmd:
            with zipfile.ZipFile(Path(cmd[-1]) / "octop-1-py3-none-any.whl", "w") as z:
                for name, marker in d.MARKERS.items():
                    z.writestr(name, marker)
                z.writestr("octop/dashboard/index.html", d.ENTRY + b"js")
        if "-G" in cmd:
            return subprocess.CompletedProcess(
                cmd, 0, "hostname test.example.org\nuser tester\nport 22\n"
            )
        return subprocess.CompletedProcess(cmd, 0)

    monkeypatch.setattr(d, "tool", lambda name: name)
    monkeypatch.setattr(d, "regress", lambda: calls.append("regress"))
    monkeypatch.setattr(subprocess, "run", fake_run)
    d.build("")
    manifest = next(d.ARCHIVE.rglob("manifest.json"))
    rid = manifest.parent.relative_to(d.ARCHIVE).as_posix()
    assert calls == ["regress", "node", "node", "uv"]
    with pytest.raises(FileNotFoundError):
        d.stage(rid, "99", Path("ssh_config"))
    assert "ssh" not in calls
    d.stage(rid, "206", Path("ssh_config"))
    assert calls[-4:] == ["ssh", "ssh", "scp", "ssh"]
    before = len(calls)
    d.stage(rid, "206", Path("ssh_config"), stream=True)
    assert calls[before:] == ["ssh", "ssh"]  # One offline -G check, one upload.

    assert d.read(manifest.parent / "staged-206.json")["sha256"] == d.read(manifest)["sha256"]


def test_dashboard_layout_matches_version(release: ModuleType) -> None:
    if release.B9:
        config = Path(__file__).resolve().parents[2] / "dashboard/vite.config.ts"
        assert "assets/index.[hash].js" in config.read_text(encoding="utf8")
        return
    src = Path(__file__).resolve().parents[2] / "dashboard/src"
    shell = [
        src / "App.tsx",
        src / "pages/Settings/AdvancedSettings/index.tsx",
        src / "routes/index.tsx",
        src / "layouts/Header.tsx",
        src / "layouts/Sidebar.tsx",
        src / "layouts/SidebarCollapsedIconNav.tsx",
        src / "components/AvatarDropdown.tsx",
        src / "sw-register.ts",
    ]
    for path in shell:
        assert not re.search(
            r"\b(PwaUpdatePrompt|AppVersionBadge|UpdateConfig|useUpdateStatus|triggerUpgrade)\b",
            path.read_text(encoding="utf8"),
        ), path


@pytest.fixture
def scoped(release: ModuleType, monkeypatch: pytest.MonkeyPatch) -> ModuleType:
    d = release
    base = d.git("rev-parse", "HEAD")
    path = d.ROOT / "deploy/99/graph-production.json"
    path.parent.mkdir(parents=True)
    d.save(path, {"commit": base, "dashboard": base, "reader_commit": base})
    monkeypatch.setattr(d, "THEME_BASE", path)
    commit(d, "deploy/99/DEPLOY.md")
    return d


@pytest.mark.parametrize(
    ("name", "app", "theme", "reader"),
    [
        ("HANDOFF.md", False, False, False),
        ("extensions/xiaolei/memory-hub/MemoryHubMarket.tsx", False, True, False),
        ("extensions/xiaolei/memory-hub/portal/market.py", False, False, True),
        ("src/octop/api/app.py", True, False, False),
        ("dashboard/src/main.tsx", True, True, False),
        ("uv.lock", True, False, False),
    ],
)
def test_scope(scoped: ModuleType, name: str, app: bool, theme: bool, reader: bool) -> None:
    path = scoped.ROOT / name
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text("new")
    s = scoped.scope()
    assert (s["build_app"], s["build_theme"], bool(s["reader76"])) == (app, theme, reader)


def test_scope_dirty_and_deleted(scoped: ModuleType) -> None:
    d = scoped
    (d.ROOT / "dashboard/src/base.less").unlink()
    assert d.scope()["build_app"] and d.scope()["dashboard_changed"]
    with pytest.raises(ValueError, match="commit runtime"):
        d.prepare("", False)


def test_prepare_combined_once(scoped: ModuleType, monkeypatch: pytest.MonkeyPatch) -> None:
    d = scoped
    calls: list[str] = []
    monkeypatch.setattr(d, "regress", lambda: calls.append("regress"))
    monkeypatch.setattr(d, "build", lambda ref: calls.append("build"))
    monkeypatch.setattr(d, "prepare_theme", lambda version, fresh: calls.append("theme"))
    d.prepare("", False)
    assert not calls
    commit(d, d.HUB + "MemoryHubMarket.tsx")
    d.prepare("", False)
    assert calls == ["regress", "theme"]
    calls.clear()
    commit(d, "src/octop/api/app.py")
    d.prepare("", False)
    assert calls == ["build", "theme"]


def test_cache_rejects_altered_theme(scoped: ModuleType, monkeypatch: pytest.MonkeyPatch) -> None:
    d = scoped
    monkeypatch.setattr(d, "theme_key", lambda version: "test")
    folder = d.ARCHIVE / "themes/test"
    folder.mkdir(parents=True)
    d.save(folder / "manifest.json", {"key": "test", "sha256": "a" * 64})
    (folder / "xl-memory-theme.tar.gz").write_bytes(b"tampered")
    with pytest.raises(ValueError, match="cache mismatch"):
        d.prepare_theme("v1")


def test_theme_key_tracks_content(scoped: ModuleType, monkeypatch: pytest.MonkeyPatch) -> None:
    d = scoped
    monkeypatch.setattr(d, "DASH", d.ROOT / "dashboard")
    monkeypatch.setattr(d, "tool", lambda name: "git")
    for name in [
        "dashboard/package-lock.json",
        "dashboard/node_modules/.package-lock.json",
        d.HUB + "theme.json",
        d.HUB + "build-theme.ps1",
        d.HUB + "MemoryHub.tsx",
    ]:
        path = d.ROOT / name
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_text("input")
    original = d.theme_key("base")
    assert original != d.theme_key("new")
    for name in ["dashboard/package-lock.json", d.HUB + "MemoryHub.tsx", d.HUB + "build-theme.ps1"]:
        path = d.ROOT / name
        path.write_text("changed")
        assert original != d.theme_key("base")
        path.write_text("input")
        assert original == d.theme_key("base")


def test_theme_release_does_not_hide_reader(scoped: ModuleType) -> None:
    d = scoped
    commit(d, d.HUB + "portal/market.py")
    commit(d, d.HUB + "MemoryHubLive.tsx")
    base = d.read(d.THEME_BASE)
    d.save(d.THEME_BASE, {**base, "commit": d.git("rev-parse", "HEAD")})
    s = d.scope()
    assert not s["build_theme"]
    assert s["reader76"] == [d.HUB + "portal/market.py"]


def test_regress_propagates_failures(release: ModuleType, monkeypatch: pytest.MonkeyPatch) -> None:
    d = release
    monkeypatch.setattr(d, "FRONTEND", [])
    monkeypatch.setattr(d, "_regress_backend", lambda: None)

    def fail() -> None:
        raise ValueError("frontend failed")

    monkeypatch.setattr(d, "_regress_frontend", fail)
    with pytest.raises(ValueError, match="frontend failed"):
        d.regress()
