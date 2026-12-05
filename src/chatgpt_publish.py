#!/usr/bin/env python3
"""Publish the generated read-only mirror with the machine's secure credential store.

The token is read from macOS Keychain (service: ashare-chatgpt-export) or from an
externally supplied ASHARE_GITHUB_TOKEN environment variable. It is never written
to the repository, to a log, or to a generated JSON file.
"""
from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import time
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "site" / "data" / "chatgpt"
REPO = "lyflb-wq/a-share-research"
API = f"https://api.github.com/repos/{REPO}"
KEYCHAIN_SERVICE = "ashare-chatgpt-export"
FORBIDDEN = re.compile(
    r"/Users/|\.ts\.net|gh[pousr]_[A-Za-z0-9]{16,}|"
    r"github_pat_[A-Za-z0-9_]{16,}|127\.0\.0\.1|localhost|ASHARE_BACKEND_TOKEN",
    re.I,
)


def _token() -> str:
    env_token = os.environ.get("ASHARE_GITHUB_TOKEN", "").strip()
    if env_token:
        return env_token
    try:
        result = subprocess.run(
            ["security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"],
            capture_output=True, text=True, timeout=20, check=True,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise RuntimeError("无法从 macOS 钥匙串读取 GitHub 发布凭据") from exc
    token = result.stdout.strip()
    if not token:
        raise RuntimeError("钥匙串中的 GitHub 发布凭据为空")
    return token


def _files() -> list[Path]:
    if not OUT_DIR.is_dir():
        raise RuntimeError("公开镜像目录不存在，拒绝发布空提交")
    files = sorted(p for p in OUT_DIR.rglob("*") if p.is_file() and p.suffix == ".json")
    if not files:
        raise RuntimeError("公开镜像没有 JSON 文件，拒绝发布")
    return files


def _guard(files: list[Path]) -> None:
    """Fail closed if any private marker survives into a public file."""
    for path in files:
        text = path.read_text(encoding="utf-8")
        match = FORBIDDEN.search(text)
        if match:
            raise RuntimeError(f"公开文件 {path.name} 含私有标记，已中止发布")


def _call(token: str, method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "ashare-chatgpt-export",
    }
    last: Exception | None = None
    for attempt in range(6):
        try:
            request = Request(API + path, data=data, method=method, headers=headers)
            with urlopen(request, timeout=90) as response:
                return json.loads(response.read().decode("utf-8"))
        except (URLError, HTTPError, TimeoutError) as exc:
            last = exc
            if attempt < 5:
                time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"GitHub API {method} {path} 连续失败: {type(last).__name__}")


def _extra_files() -> list[Path]:
    """Optional one-time code paths supplied by the operator, never by generated JSON."""
    raw = os.environ.get("ASHARE_PUBLISH_EXTRA", "").strip()
    result: list[Path] = []
    for entry in raw.split(","):
        entry = entry.strip()
        if not entry:
            continue
        path = (ROOT / entry).resolve()
        if ROOT not in path.parents or not path.is_file():
            raise RuntimeError(f"额外发布路径无效: {entry}")
        result.append(path)
    return result


def publish() -> dict[str, Any]:
    files = _files()
    _guard(files)
    all_files = files + _extra_files()

    token = _token()
    ref = _call(token, "GET", "/git/ref/heads/main")
    base = str(ref["object"]["sha"])
    base_tree = str(_call(token, "GET", f"/git/commits/{base}")["tree"]["sha"])

    tree: list[dict[str, str]] = []
    total_bytes = 0
    for path in all_files:
        raw = path.read_bytes()
        total_bytes += len(raw)
        blob = _call(token, "POST", "/git/blobs", {
            "content": base64.b64encode(raw).decode("ascii"),
            "encoding": "base64",
        })
        tree.append({
            "path": path.relative_to(ROOT).as_posix(),
            "mode": "100644",
            "type": "blob",
            "sha": str(blob["sha"]),
        })

    new_tree = _call(token, "POST", "/git/trees", {"base_tree": base_tree, "tree": tree})
    manifest_path = OUT_DIR / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    message = (
        f"Refresh ChatGPT read-only mirror "
        f"(source {manifest.get('source_trade_date')}, "
        f"generated {manifest.get('generated_at')})"
    )
    commit = _call(token, "POST", "/git/commits", {
        "message": message,
        "tree": str(new_tree["sha"]),
        "parents": [base],
    })
    _call(token, "PATCH", "/git/refs/heads/main", {"sha": commit["sha"], "force": False})
    return {
        "status": "published",
        "commit": str(commit["sha"]),
        "file_count": len(all_files),
        "total_bytes": total_bytes,
        "source_trade_date": manifest.get("source_trade_date"),
        "generated_at": manifest.get("generated_at"),
    }


def main() -> None:
    print(json.dumps(publish(), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
