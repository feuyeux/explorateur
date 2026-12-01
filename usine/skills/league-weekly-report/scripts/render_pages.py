#!/usr/bin/env python3
"""render_pages.py — 周报 HTML → 1080×1440 PNG。

渲染走 **`feuille poster render-page render`**（@feuille/poster 包），
不自造渲染器：那条路已经处理了 Windows 视口亏空补偿、绝对路径截图、
渲后裁回等一串坑；自造等于把那些坑重踩一遍。

跨平台：Windows 走 `render-page render`，macOS / Linux 走 `poster render`
（render_page.ts 只在 Windows 提供；render_poster 是另一条实现）。

用法：
    python3 scripts/render_pages.py --pages pages/ --out build/png/
    python3 scripts/render_pages.py --selftest
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
USINE = ROOT.parent          # usine/ —— pnpm workspace 根

PAGE_W = 1080
PAGE_H = 1440
SCALE = 1


class RenderError(Exception):
    """渲染失败 → 退出码 1。"""


def run_cli(args: list[str]) -> subprocess.CompletedProcess:
    """跑 `pnpm exec feuille …`。

    Windows 上 pnpm 可能是 `.cmd` / `.bat`——那种**不能直接 CreateProcess**，
    得经 `cmd.exe /c`。这是踩过的坑：直接跑 `.cmd` 会 WindowsError 193。
    """
    exe = shutil.which("pnpm") or shutil.which("pnpm.cmd")
    if exe is None:
        raise RenderError("PATH 上找不到 pnpm——渲染要走 `pnpm exec feuille poster render-page render`")
    cmd = [exe, "exec", "feuille", *args]
    if exe.lower().endswith((".cmd", ".bat")):
        cmd = [os.environ.get("COMSPEC", "cmd.exe"), "/c", *cmd]
    return subprocess.run(cmd, cwd=str(USINE), capture_output=True, text=True)


def png_size(path: Path) -> tuple[int, int]:
    """读 PNG 尺寸（不依赖 Pillow——按 IHDR 头解析）。"""
    with path.open("rb") as fh:
        head = fh.read(24)
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n":
        raise RenderError(f"不是 PNG 文件：{path}")
    w = int.from_bytes(head[16:20], "big")
    h = int.from_bytes(head[20:24], "big")
    return w, h


def render_one(html: Path, png: Path) -> None:
    """渲一页 HTML → PNG。

    ⚠️ **两个路径都必须绝对**：Edge/Chrome 的 `--screenshot=` 传相对路径会
    **静默失败**（退出码 0、stderr 说 screenshot not written、文件不存在）——
    这坑在 @feuille/poster 的 render_page.ts 里也踩过（它内部 `resolve(out)`
    就是为了这个）。所以这里自己先 resolve 一遍，不依赖下游救。
    """
    png.parent.mkdir(parents=True, exist_ok=True)
    if not html.exists():
        raise RenderError(f"HTML 不存在：{html}")
    html_abs = html.resolve()
    png_abs = png.resolve()
    if sys.platform == "win32":
        args = ["poster", "render-page", "render", str(html_abs), "-", str(png_abs),
                str(PAGE_W), str(PAGE_H), str(SCALE)]
    else:
        args = ["poster", "render", f"{html_abs}?", str(png_abs),
                str(PAGE_W), str(PAGE_H), str(SCALE)]
    proc = run_cli(args)
    if proc.returncode != 0 or not png_abs.exists():
        raise RenderError(
            f"渲染失败（{html.name}）：{(proc.stderr or proc.stdout or '').strip()[:600]}")
    w, h = png_size(png_abs)
    if (w, h) != (PAGE_W * SCALE, PAGE_H * SCALE):
        raise RenderError(f"{png.name} 尺寸 {w}×{h}，应为 {PAGE_W * SCALE}×{PAGE_H * SCALE}")


def render_all(pages_dir: Path, out_dir: Path) -> list[Path]:
    """渲目录下全部 HTML。"""
    htmls = sorted(pages_dir.glob("*.html"))
    if not htmls:
        raise RenderError(f"{pages_dir} 里没有 HTML")
    written: list[Path] = []
    for html in htmls:
        png = out_dir / (html.stem + ".png")
        render_one(html, png)
        written.append(png)
        print(f"rendered {png.name}")
    return written


# ---------------------------------------------------------------- 自检


def selftest() -> int:
    failures: list[str] = []

    def check(label: str, ok: bool, detail: str = "") -> None:
        if ok:
            print(f"  ok   {label}")
        else:
            print(f"  FAIL {label}" + (f" —— {detail}" if detail else ""))
            failures.append(label)

    print("== render_pages 离线回归")

    # --- PNG 尺寸解析 ---
    import struct
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "x.png"
        # 最小合法 PNG：IHDR + 最小 IDAT/IEND（只验头解析够用）
        ihdr = struct.pack(">II", 1080, 1440) + bytes([8, 6, 0, 0, 0])
        raw = b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + ihdr
        raw += struct.pack(">I", 0)
        p.write_bytes(raw)
        check("PNG 尺寸解析正确", png_size(p) == (1080, 1440), str(png_size(p)))

        bad = Path(tmp) / "bad.png"
        bad.write_bytes(b"not a png")
        try:
            png_size(bad)
            check("非 PNG 必须报错", False, "没抛异常")
        except RenderError:
            check("非 PNG 必须报错", True)

    # --- 目标尺寸常量 ---
    check("目标尺寸 1080×1440", (PAGE_W, PAGE_H) == (1080, 1440))
    check("缩放为 1（原生像素）", SCALE == 1)

    # --- 渲染缺 HTML 必须报错 ---
    with tempfile.TemporaryDirectory() as tmp:
        try:
            render_one(Path(tmp) / "nope.html", Path(tmp) / "o.png")
            check("缺 HTML 必须报错", False, "没抛异常")
        except RenderError:
            check("缺 HTML 必须报错", True)

    # --- 空目录必须报错（不静默产 0 页）---
    with tempfile.TemporaryDirectory() as tmp:
        empty = Path(tmp) / "pages"
        empty.mkdir()
        try:
            render_all(empty, Path(tmp) / "out")
            check("空目录必须报错", False, "没抛异常")
        except RenderError:
            check("空目录必须报错", True)

    # --- CLI 调用形状：Windows 的 .cmd 必须经 cmd.exe ---
    exe = shutil.which("pnpm") or shutil.which("pnpm.cmd")
    check("PATH 上能找到 pnpm", exe is not None, str(exe))

    print()
    if failures:
        print(f"selftest：**未过** —— {len(failures)} 条：")
        for f in failures:
            print(f"  - {f}")
        return 1
    print("selftest：全过")
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="周报 HTML → PNG")
    ap.add_argument("--pages", help="HTML 目录")
    ap.add_argument("--out", help="PNG 输出目录")
    ap.add_argument("--selftest", action="store_true", help="离线回归（不联网、不渲染）")
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    if not args.pages or not args.out:
        print("需要 --pages 与 --out（或跑 --selftest）", file=sys.stderr)
        return 2
    written = render_all(Path(args.pages), Path(args.out))
    print(f"\n共渲出 {len(written)} 页 → {args.out}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except RenderError as exc:
        print(f"render_pages 失败：{exc}", file=sys.stderr)
        sys.exit(1)
