#!/usr/bin/env python3
"""裁剪积分榜实抓样本 → 离线夹具（一次性工具，不进产线）。

把 .scratch/standings-probe/ 里的整页抓取裁成「表头 + 数据行」的精简版，
让离线回归不依赖 66 万字节的维基整页。

用法：
    python3 assets/fixtures/standings/_trim_samples.py
"""

from __future__ import annotations

import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKILL = HERE.parent.parent.parent
PROBE = SKILL / ".scratch" / "standings-probe"

HEADER = {
    "premierleague.md": (
        "https://www.premierleague.com/en/tables/premier-league/2026-27",
        "抓取日 2026-12-01（实抓样本裁剪版）。",
    ),
    "bundesliga.md": (
        "https://www.bundesliga.com/en/bundesliga/table",
        "抓取日 2026-12-01（实抓样本裁剪版）。",
    ),
    "laliga.md": (
        "https://www.laliga.com/en-GB/laliga-easports/standing",
        "抓取日 2026-12-01（实抓样本裁剪版）。注意本站是扁平序列，不是 markdown 表。",
    ),
    "seriea.md": (
        "https://en.legaseriea.it/serie-a/standings",
        "抓取日 2026-12-01（实抓样本裁剪版）。",
    ),
}


def trim_markdown_table(src: Path, dst: Path, url: str, note: str, keep: int) -> None:
    """保留表头行 + 前 keep 行数据行。"""
    lines = src.read_text(encoding="utf-8", errors="replace").split("\n")
    out: list[str] = [f"# 抓取自 {url}", f"# {note}", ""]
    kept = 0
    for ln in lines:
        if not ln.strip().startswith("|"):
            continue
        out.append(ln)
        kept += 1
        if kept > keep:
            break
    dst.write_text("\n".join(out) + "\n", encoding="utf-8")


def trim_flat(src: Path, dst: Path, url: str, note: str, keep: int) -> None:
    """西甲：从 POSITION 表头开始，保留表头 + keep 组（每组 11 个值）。"""
    lines = src.read_text(encoding="utf-8", errors="replace").split("\n")
    start = None
    for i, ln in enumerate(lines):
        if ln.strip() == "POSITION":
            start = i
            break
    if start is None:
        raise SystemExit(f"{src.name}：找不到 POSITION 表头")
    out: list[str] = [f"# 抓取自 {url}", f"# {note}", ""]
    out.extend(lines[start:start + 11])          # 表头 10 个 + GD
    out.append("")
    out.extend(lines[start + 11:start + 11 + keep * 11])
    dst.write_text("\n".join(out) + "\n", encoding="utf-8")


def trim_wiki(src: Path, dst: Path, url: str) -> None:
    """维基法甲：只留 ## League table 到 Notes 之间的表格。"""
    lines = src.read_text(encoding="utf-8", errors="replace").split("\n")
    start = end = None
    for i, ln in enumerate(lines):
        if start is None and re.match(r"^##\s*League table\s*$", ln):
            start = i
        elif start is not None and ln.startswith("Updated to match(es)"):
            end = i
            break
    if start is None or end is None:
        raise SystemExit(f"{src.name}：找不到 League table 段")
    body = lines[start:end]
    keep = [ln for ln in body if ln.strip().startswith("|")]
    out = [f"# 抓取自 {url}", "# 抓取日 2026-12-01（实抓样本裁剪版）。降级源：法甲官方站抓不到表格数据。", ""]
    out.extend(keep)
    dst.write_text("\n".join(out) + "\n", encoding="utf-8")


def main() -> int:
    for name, (url, note) in HEADER.items():
        src_name = {"premierleague.md": "premierleague.md",
                    "bundesliga.md": "bundesliga-table.md",
                    "laliga.md": "laliga-standing.md",
                    "seriea.md": "seriea-slug.md"}[name]
        src = PROBE / src_name
        if not src.exists():
            print(f"!! 缺样本 {src}")
            continue
        if name == "laliga.md":
            trim_flat(src, HERE / name, url, note, keep=6)
        else:
            trim_markdown_table(src, HERE / name, url, note, keep=9)
        print(f"wrote {name}")

    wiki = PROBE / "ligue1-wiki.md"
    if wiki.exists():
        trim_wiki(wiki, HERE / "ligue1-wiki.md",
                  "https://en.wikipedia.org/wiki/2026%E2%80%9327_Ligue_1")
        print("wrote ligue1-wiki.md")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
