#!/usr/bin/env python3
"""standings.py — 五大联赛积分榜的**抓取 + 解析**（周报第 6 页与各队页的名次条用它）。

一条命令给出每个目标联赛的完整积分榜：名次 / 队名 / 场次 / 胜平负 / 进失球 / 积分。

**形态不同，解析器就不同**（这是本脚本存在的主要理由）：

| 联赛 | 形态 | 队名怎么取 |
|---|---|---|
| 英超 / 德甲 / 意甲 / 法甲(维基) | markdown 表 | 队名列是复合单元格（徽章 + 缩写 + 全名），取链接文字 |
| 西甲 | **扁平序列**（表头与每个值各占一行） | 每组 11 个值：名次 / 缩写 / 队名 / 积分 / 场 / 胜 / 平 / 负 / 进 / 失 / 净 |

**降级是事实，不是兜底**：法甲官方站（ligue1.com）实测抓不到表格数据，
所以退到维基并在产物里写 `degraded: true` + `degraded_reason` + `source_kind`。
版面必须把降级显式标出来——**不许把维基的数当官方数印出去**。

用法：
    python3 scripts/standings.py                        # 五个联赛全抓（联网）
    python3 scripts/standings.py --leagues premierleague # 只抓一个
    python3 scripts/standings.py --out standings.json    # 落盘
    python3 scripts/standings.py --selftest              # 离线回归（不联网）

退出码：0 = 全部目标联赛都出了结论（有表格 / 明确报降级）；
        1 = 有联赛**完全取不到**（官方源与降级源都没出表格）；
        2 = 参数 / 环境坏了。
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
FIXTURES = ROOT / "assets" / "fixtures" / "standings"


class StandingsError(Exception):
    """抓取或解析失败 → 退出码 1（取不到）与 2（环境坏了）区分开。"""


# ---------------------------------------------------------------- 抓取


def _firecrawl_cmd() -> list[str] | None:
    """解析 firecrawl 可执行入口（Windows 上 npm 装的是 sh 脚本，得用 .cmd）。"""
    exe = shutil.which("firecrawl")
    if exe is None:
        return None
    if sys.platform == "win32" and not exe.lower().endswith((".cmd", ".exe", ".bat")):
        cmd_exe = Path(exe + ".cmd")
        if cmd_exe.exists():
            exe = str(cmd_exe)
    return [exe, "scrape"]


def fetch_markdown(url: str, *, scroll: bool = False, attempts: int = 3,
                   accept=None) -> str:
    """把 URL 抓成 markdown。优先 firecrawl（页面多为 JS 渲染），退到 urllib。

    **重试是必需的，不是保险**：实抓发现 firecrawl 偶尔返回**渲染未完成**的
    半截页面（同一 URL 连续抓，前一次 38 KB 带表格、后一次 11 KB 没有表格）。
    这类失败**不会报错**——退出码 0、文件在、就是没有表。半截页面必须重抓，
    重试后仍没有才报「结构变了」。

    ⚠️ 重试**不许**把「抓到了页面但没表」当成成功——量不到就是量不到。

    ⚠️⚠️ **「够长」不等于「有表」**（2026-12-01 实踩）：意甲那页带导航就有 11.7 KB，
    表格渲染出来也是 11.7 KB——长度闸门分不出两者。所以闸门得是**语义**的：
    传 `accept(text) -> (ok, why)`，由调用方用**解析结果**判合格与否，
    不合格就重抓（`accept` 为 None 时退回长度闸门）。
    """
    cmd = _firecrawl_cmd()
    last_err = ""
    for attempt in range(attempts):
        if cmd is not None:
            with tempfile.TemporaryDirectory() as tmp:
                out = Path(tmp) / "page.md"
                args = [*cmd, url, "-o", str(out), "--max-age", "0"]
                if scroll:
                    args += ["--actions", json.dumps([
                        {"type": "wait", "milliseconds": 2000},
                        {"type": "scroll", "direction": "down", "amount": 3000},
                    ])]
                proc = subprocess.run(args, capture_output=True, text=True)
                if proc.returncode == 0 and out.exists():
                    text = out.read_text(encoding="utf-8", errors="replace")
                    if len(text) <= 2000:     # 明显过短 = 半截页面
                        last_err = f"返回内容过短（{len(text)} 字节）"
                    elif accept is not None:
                        ok, why = accept(text)
                        if ok:
                            return text
                        last_err = f"抓到了页面但内容不合格（{why}）——多半是半渲染页面，重抓"
                    else:
                        return text
                else:
                    last_err = (f"firecrawl 抓取失败：{url}\n"
                                f"stdout={(proc.stdout or '')[-300:]}\n"
                                f"stderr={(proc.stderr or '')[-300:]}")
        else:
            import urllib.request
            try:
                with urllib.request.urlopen(url, timeout=45) as resp:
                    return resp.read().decode("utf-8", errors="replace")
            except Exception as exc:  # noqa: BLE001 —— 失败必须带原因往外抛
                last_err = (f"直连抓取失败：{url}（{exc}）。"
                            "积分榜页多为 JS 渲染，建议装 firecrawl。")
        if attempt < attempts - 1:
            time.sleep(2.0 + attempt)
    raise StandingsError(last_err or f"抓取失败：{url}")


# ---------------------------------------------------------------- 表格解析


def split_md_row(line: str) -> list[str]:
    """拆一行 markdown 表格。**不按 `|` 裸切**——单元格里有链接与转义竖线。

    ⚠️ 反斜杠只有**紧跟 `|`** 时才算转义（`\\|` 是转义竖线）；
    `\\<br>`（英超徽章单元格里的换行标记）里的反斜杠**不是**转义，
    不能吞掉后面的字符——吞了会把整行的列数拆错。
    """
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    cells: list[str] = []
    buf: list[str] = []
    i = 0
    while i < len(s):
        ch = s[i]
        if ch == "\\" and i + 1 < len(s) and s[i + 1] == "|":
            buf.append("|")       # 转义竖线：还原成真竖线
            i += 2
            continue
        if ch == "|":
            cells.append("".join(buf).strip())
            buf = []
            i += 1
            continue
        buf.append(ch)
        i += 1
    cells.append("".join(buf).strip())
    return cells


def is_separator_row(cells: list[str]) -> bool:
    return bool(cells) and all(re.fullmatch(r":?-{2,}:?", c.strip()) for c in cells if c.strip())


def _unwrap_repeat(text: str) -> str:
    """把 `LiverpoolLiverpool` 这种**重复拼接**还原成 `Liverpool`。

    英超的队名单元格是「徽章 alt + 简称 + 全名」三段拼在一个链接文字里，
    实测取到的是 `LiverpoolLiverpool`。两段完全相同时取一段。
    """
    t = text.replace("\\", "").strip()
    if len(t) % 2 == 0 and t:
        half = len(t) // 2
        if t[:half] == t[half:]:
            return t[:half]
    return t


def extract_link_text(cell: str) -> str:
    """从一个复合单元格里取队名。

    四种站的形态：
    - 英超：`[![Liverpool](img)<br><br>LiverpoolLiverpool](url)` → 图片 alt
    - 德甲：`[![Borussia Dortmund](img)](url "Borussia Dortmund")` → 图片 alt
    - 意甲/西甲：`[![](logo)](url) <br>[Milan](url "Milan")` → 链接文字
    - 维基：`[Paris Saint-Germain](url "Paris Saint-Germain FC")` → 链接文字

    优先级：**图片 alt → 链接文字 → 链接 title**。

    为什么 alt 优先：英超的链接文字是三段拼接（`LiverpoolLiverpool`），
    alt 才是干净的队名。为什么 title 垫底：维基的 title 常带法律后缀
    （`Paris Saint-Germain FC`），队名事实源认的是 `Paris Saint-Germain`。
    """
    # 先把图片语法摘掉，剩下的才是真链接文字
    alts: list[str] = []
    stripped = re.sub(
        r"!\[([^\]]*)\]\([^)]*\)",
        lambda m: (alts.append(m.group(1).strip()) or ""),
        cell,
    )
    alts = [a for a in alts if a]
    if alts:
        return _unwrap_repeat(alts[-1])
    # 链接文字（此时已无图片语法残留）
    texts = [t.strip() for t in re.findall(r"\[([^\]]+)\]\([^)]*\)", stripped) if t.strip()]
    if texts:
        return _unwrap_repeat(texts[-1])
    # 兜底：链接 title 属性
    titled = re.findall(r'\]\(\s*[^)\s]+\s+"([^"]+)"\s*\)', cell)
    if titled:
        return titled[0].strip()
    return ""


def parse_int(text: str) -> int | None:
    m = re.search(r"-?\d+", text.replace("−", "-"))
    return int(m.group(0)) if m else None


def parse_gd(text: str) -> int | None:
    """净胜球：`+9` / `-14` / `+40` / `−3`（维基用 U+2212 减号）。"""
    t = text.replace("−", "-").replace("+", "")
    m = re.search(r"-?\d+", t)
    return int(m.group(0)) if m else None


def parse_score_pair(text: str) -> tuple[int | None, int | None]:
    """德甲的 `18:9`（进:失）。"""
    m = re.search(r"(\d+)\s*:\s*(\d+)", text)
    if not m:
        return None, None
    return int(m.group(1)), int(m.group(2))


def parse_wdl(text: str) -> tuple[int | None, int | None, int | None]:
    """德甲的 `7-3-1`（胜-平-负）。"""
    m = re.search(r"(\d+)\s*-\s*(\d+)\s*-\s*(\d+)", text)
    if not m:
        return None, None, None
    return int(m.group(1)), int(m.group(2)), int(m.group(3))


def find_markdown_table(markdown: str, header_contains: list[str]) -> list[list[str]]:
    """在 markdown 里找第一张表头含给定关键词的表，返回其数据行。

    **不写死行号**——页面改版会让行号漂；靠表头内容认表。
    """
    lines = markdown.split("\n")
    for i, ln in enumerate(lines):
        if not ln.strip().startswith("|"):
            continue
        cells = split_md_row(ln)
        joined = " ".join(cells).lower()
        if not all(k.lower() in joined for k in header_contains):
            continue
        rows: list[list[str]] = []
        j = i + 1
        while j < len(lines) and lines[j].strip().startswith("|"):
            row = split_md_row(lines[j])
            if not is_separator_row(row):
                rows.append(row)
            j += 1
        if rows:
            return rows
    return []


# ---------------------------------------------------------------- 各联赛解析器


def parse_premierleague(markdown: str) -> list[dict]:
    """英超：`| Pos | Team | Pl | W | D | L | GF | GA | GD | Pts | Form | Next |`。

    Pos 单元格是 `1<br>01<br>aria.label...` → 取首行数字。
    Form / Next 两列是长链接串，忽略。
    """
    rows = find_markdown_table(markdown, ["pos", "team", "pts"])
    out: list[dict] = []
    for row in rows:
        if len(row) < 10:
            continue
        pos = parse_int(row[0].split("<br>")[0])
        team = extract_link_text(row[1])
        nums = [parse_int(c) for c in row[2:10]]
        if pos is None or not team or nums[0] is None:
            continue
        pl, w, d, l, gf, ga, gd, pts = nums
        out.append({"pos": pos, "team": team, "pl": pl, "w": w, "d": d, "l": l,
                    "gf": gf, "ga": ga, "gd": gd, "pts": pts})
    return out


def parse_bundesliga(markdown: str) -> list[dict]:
    """德甲：`| | | Club | | P | Won-Draw-LostW-D-L | G | +/- | Pts |`。

    队名列在第 3 格（徽章 + 缩写 + 全名复合）；胜平负挤一列 `7-3-1`；
    进失球挤一列 `18:9`；净胜球自带正负号。
    """
    rows = find_markdown_table(markdown, ["club", "pts"])
    out: list[dict] = []
    for row in rows:
        if len(row) < 9:
            continue
        pos = parse_int(row[1])
        team = extract_link_text(row[2])
        pl = parse_int(row[4])
        w, d, l = parse_wdl(row[5])
        gf, ga = parse_score_pair(row[6])
        gd = parse_gd(row[7])
        pts = parse_int(row[8])
        if pos is None or not team or pl is None:
            continue
        out.append({"pos": pos, "team": team, "pl": pl, "w": w, "d": d, "l": l,
                    "gf": gf, "ga": ga, "gd": gd, "pts": pts})
    return out


def parse_seriea(markdown: str) -> list[dict]:
    """意甲：`| POSCLUB | PTS | P | W | D | L | GF | GA | GD | TREND |`。

    POS 与 CLUB 挤在第 1 格（`1<br>[![](logo)](url) <br>[Lazio](url "Lazio")`）。
    """
    rows = find_markdown_table(markdown, ["pts", "posclub"])
    out: list[dict] = []
    for row in rows:
        if len(row) < 9:
            continue
        first = row[0]
        pos = parse_int(first.split("<br>")[0])
        team = extract_link_text(first)
        pts = parse_int(row[1])
        pl = parse_int(row[2])
        w = parse_int(row[3])
        d = parse_int(row[4])
        l = parse_int(row[5])
        gf = parse_int(row[6])
        ga = parse_int(row[7])
        gd = parse_int(row[8])
        if pos is None or not team or pts is None:
            continue
        out.append({"pos": pos, "team": team, "pl": pl, "w": w, "d": d, "l": l,
                    "gf": gf, "ga": ga, "gd": gd, "pts": pts})
    return out


def parse_ligue1(markdown: str) -> list[dict]:
    """法甲（维基降级源）：`| Pos | Team | Pld | W | D | L | GF | GA | GD | Pts | ... |`。

    最后一列是升降级说明，忽略。
    """
    rows = find_markdown_table(markdown, ["pos", "pld", "pts"])
    out: list[dict] = []
    for row in rows:
        if len(row) < 10:
            continue
        pos = parse_int(row[0])
        team = extract_link_text(row[1])
        nums = [parse_int(c) for c in row[2:10]]
        if pos is None or not team or nums[0] is None:
            continue
        pl, w, d, l, gf, ga, gd, pts = nums
        out.append({"pos": pos, "team": team, "pl": pl, "w": w, "d": d, "l": l,
                    "gf": gf, "ga": ga, "gd": gd, "pts": pts})
    return out


def parse_laliga(markdown: str) -> list[dict]:
    """西甲：**扁平序列**。

    表头 `POSITION TEAM POINTS Pld W D L GF GA GD` 各占一行，随后每队
    11 个值各占一行：名次 / 缩写 / 队名 / 积分 / 场 / 胜 / 平 / 负 / 进 / 失 / 净。

    ⚠️ **抓下来的页面每个值之间还夹着空行**——所以先滤掉空行再按位置数，
    不按行号（行号会随空行数漂）。

    ⚠️⚠️ **这一页上不止一张表**（西甲 / 西乙 / …，实抓 987 个非空行 → 60 个「行」）。
    后面的表列数不同，按同样的 11 值步长解析出来全是垃圾（队名变成裸数字）。
    所以只留**名次从 1 连续递增**的那一段——那才是目标联赛的表。
    """
    lines = [ln.strip() for ln in markdown.split("\n") if ln.strip() and not ln.strip().startswith("#")]
    try:
        start = lines.index("POSITION")
    except ValueError:
        return []
    values = lines[start + 10:]      # 跳过 10 个表头标签
    out: list[dict] = []
    stride = 11
    for i in range(0, len(values) - stride + 1, stride):
        chunk = values[i:i + stride]
        pos = parse_int(chunk[0])
        team = chunk[2].strip()
        pts = parse_int(chunk[3])
        pl = parse_int(chunk[4])
        w = parse_int(chunk[5])
        d = parse_int(chunk[6])
        l = parse_int(chunk[7])
        gf = parse_int(chunk[8])
        ga = parse_int(chunk[9])
        gd = parse_gd(chunk[10])
        if pos is None or not team or pts is None:
            continue
        out.append({"pos": pos, "team": team, "abbr": chunk[1].strip(),
                    "pl": pl, "w": w, "d": d, "l": l,
                    "gf": gf, "ga": ga, "gd": gd, "pts": pts})
    return first_sequence(out)


def first_sequence(rows: list[dict]) -> list[dict]:
    """只留**名次从 1 连续递增**的那一段。

    同一个页面上有多张表时，后面的表列数不同，按同样的步长解析出来全是垃圾
    （队名变成裸数字、场次乱跳）。名次断了就停——那不是目标联赛的表。
    """
    out: list[dict] = []
    for i, r in enumerate(rows):
        if r.get("pos") != i + 1:
            break
        out.append(r)
    return out


def validate_rows(rows: list[dict]) -> tuple[bool, str]:
    """积分榜行**长得像数字不等于对**——串位出来的垃圾也全是整数。

    判据：名次连续 1..N；队名不是裸数字；场次 > 0；积分 ≥ 0。

    ⚠️ 这条是抓取重试的闸门：解析器「出了行」不代表「行是对的」，
    半渲染页面照样能出一堆整数——那种必须重抓，不能当成功。
    """
    if not rows:
        return False, "没有行"
    for i, r in enumerate(rows):
        if r.get("pos") != i + 1:
            return False, f"第 {i + 1} 行名次 = {r.get('pos')}（应为 {i + 1}）"
        team = str(r.get("team") or "").strip()
        if not team:
            return False, f"第 {i + 1} 行没有队名"
        if team.isdigit():
            return False, f"第 {i + 1} 行队名是裸数字「{team}」（列串位了）"
        pl = r.get("pl")
        if not isinstance(pl, int) or pl <= 0:
            return False, f"第 {i + 1} 行场次异常：{pl}"
        pts = r.get("pts")
        if not isinstance(pts, int) or pts < 0:
            return False, f"第 {i + 1} 行积分异常：{pts}"
    return True, f"{len(rows)} 行，名次 1..{len(rows)} 连续"


PARSERS = {
    "premierleague": parse_premierleague,
    "bundesliga": parse_bundesliga,
    "seriea": parse_seriea,
    "ligue1": parse_ligue1,
    "laliga": parse_laliga,
}


# ---------------------------------------------------------------- 编排


def load_leagues() -> dict:
    with (ROOT / "assets" / "leagues.json").open(encoding="utf-8") as fh:
        return json.load(fh)


def league_targets(leagues: dict) -> dict[str, dict]:
    """五个目标联赛的积分榜适配器（只取有 standings 段的）。"""
    out: dict[str, dict] = {}
    for key, lg in leagues.get("leagues", {}).items():
        ad = lg.get("standings")
        if ad:
            out[key] = ad
    return out


def fetch_html(url: str, timeout: int = 60) -> str:
    """直连抓 HTML（给维基这类**静态页**用）。

    维基赛季页是静态 HTML：表格就在文档里，不需要渲染器。
    实抓发现 firecrawl 对它只抓回导航壳（205 行、一个表格行都没有），
    直连则能拿到 614 KB 全文——**渲染器对静态页是负资产**。
    """
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": "weekly-report-skill/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read().decode("utf-8", errors="replace")
    except Exception as exc:  # noqa: BLE001 —— 失败必须带原因往外抛
        raise StandingsError(f"直连抓取失败：{url}（{exc}）") from exc


def parse_wikipedia_table(html: str, anchor: str = "League_table") -> list[dict]:
    """从维基赛季页的 HTML 里抠出积分榜表。

    锚点 `id="League_table"` 标记的是**标题**，表格在标题**之后**；
    但维基的真实 HTML 里标题 id 与 `<table>` 的先后**不固定**
    （实测 `<table>` 出现在锚点之前 47 字节处）。所以**锚点前后都找**，
    取离锚点最近的那张表——只往后找会漏掉真表（实测解析出 0 行）。

    表头行含 Pos / Pld / Pts；数据行是名次 / 队名 / 场 / 胜 / 平 / 负 /
    进 / 失 / 净 / 积分（末列升降级说明可有可无，忽略）。
    """
    i = html.find(f'id="{anchor}"')
    if i < 0:
        return []
    seg = html[i:]
    candidates: list[tuple[int, str]] = []
    # 锚点前（取最后一张）与锚点后（取第一张），谁更近用谁
    before = html[:i]
    ts_before = before.rfind("<table")
    te_before = before.rfind("</table>")
    if ts_before >= 0 and te_before > ts_before:
        candidates.append((i - ts_before, before[ts_before:te_before]))
    ts_after = seg.find("<table")
    te_after = seg.find("</table>", ts_after)
    if ts_after >= 0 and te_after > ts_after:
        candidates.append((ts_after, seg[ts_after:te_after]))
    if not candidates:
        return []
    tbl = min(candidates, key=lambda c: c[0])[1]
    out: list[dict] = []
    for raw_row in re.findall(r"<tr[^>]*>(.*?)</tr>", tbl, re.S):
        cells = re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", raw_row, re.S)
        texts = [re.sub(r"<[^>]+>", " ", c).replace("\xa0", " ").strip() for c in cells]
        texts = [re.sub(r"\s+", " ", t) for t in texts]
        # 表头行的第一格是 "Pos"（不是数字）→ 靠 pos 解析失败把它滤掉。
        # ⚠️ 数据行的格数**不固定**（末列「升降级说明」有时缺席），
        # 所以只要求前 10 格（名次…积分）齐，不按总格数筛行。
        if len(texts) < 10:
            continue
        pos = parse_int(texts[0])
        if pos is None:
            continue          # 表头行
        team = texts[1].strip()
        nums = [parse_int(t) for t in texts[2:10]]
        if not team or nums[0] is None:
            continue
        pl, w, d, l, gf, ga, gd, pts = nums
        out.append({"pos": pos, "team": team, "pl": pl, "w": w, "d": d, "l": l,
                    "gf": gf, "ga": ga, "gd": gd, "pts": pts})
    return out


def fill_url(url: str, league: dict, adapter: dict) -> str:
    """把适配器 URL 里的占位符填成真地址。

    **占位符没填 = 抓了一个不存在的页面**，而那个页面往往返回 200 + 一个
    没有表格的壳——错误信息会指向「页面结构变了」，而真相是 URL 错了。
    实抓踩过：`{season_arg}` 没填，抓 `.../tables/premier-league/{season_arg}`。
    """
    try:
        filled = url.format(
            season_arg=adapter.get("season_arg") or league.get("season_arg") or "",
            season_label=league.get("season_label") or "",
            base=league.get("fact_source", {}).get("base", ""),
            lang=league.get("fact_source", {}).get("lang", ""),
        )
    except KeyError as exc:
        raise StandingsError(f"URL 里有填不掉的占位符 {exc}：{url}") from exc
    if "{" in filled:
        raise StandingsError(f"URL 里有没填的占位符：{filled}")
    return filled


def fetch_league(key: str, adapter: dict, league: dict | None = None,
                 attempts: int = 3) -> dict:
    """抓一个联赛的积分榜，返回带来源标注的结果。

    **抓与解析都要重试**：firecrawl 偶尔返回渲染未完成的半截页面（退出码 0、
    文件在、没有表）。那种失败重抓一次就好——**不许把半截页面当「页面结构变了」**
    报出去，那会把环境抖动说成事实源改版。
    """
    league = league or {}
    url = fill_url(adapter["url"], league, adapter)
    parser = PARSERS[adapter["parser"]]
    fetch_kind = adapter.get("fetch", "rendered")
    last_err = ""
    rows: list[dict] = []
    for attempt in range(attempts):
        try:
            if fetch_kind == "html":
                # 静态页（维基赛季页）：直连拿 HTML，渲染器对它只抓回导航壳
                html = fetch_html(url)
                rows = parse_wikipedia_table(html, adapter.get("anchor", "League_table"))
            else:
                # 抓取闸门 = **解析结果**，不是内容长度：半渲染页照样有 11 KB
                markdown = fetch_markdown(url, scroll=bool(adapter.get("scroll")),
                                         accept=lambda md: validate_rows(parser(md)))
                rows = parser(markdown)
        except StandingsError as exc:
            last_err = str(exc)
            if attempt < attempts - 1:
                time.sleep(2.0 + attempt)
                continue
            raise
        if rows:
            # ⚠️ **「出了行」不等于「行是对的」**：半渲染页面照样能解析出一堆整数，
            # 而那些整数是串位的垃圾（队名变成裸数字、名次全 1）。必须过校验闸门，
            # 不合格就当这一轮失败、重抓。
            ok, why = validate_rows(rows)
            if ok:
                break
            last_err = f"解析出了行但**不合格**（{why}）——多半是半渲染页面，重抓"
            rows = []
        else:
            last_err = "抓到了页面但没解析出表格行（页面结构可能变了）"
        if attempt < attempts - 1:
            time.sleep(2.0 + attempt)
    if not rows:
        raise StandingsError(f"{key}：{last_err}")
    rows.sort(key=lambda r: r["pos"])
    degraded = bool(adapter.get("degraded"))
    return {
        "league": key,
        "official": bool(adapter.get("official")),
        "source_kind": "official" if not degraded else "fallback",
        "source_url": url,
        "degraded": degraded,
        "degraded_reason": adapter.get("degraded_reason"),
        "captured_rows": len(rows),
        "rows": rows,
    }


def build(leagues: dict, keys: list[str]) -> dict:
    """抓取 + 解析（每个联赛独立成败：一个取不到不拖垮别的）。"""
    targets = league_targets(leagues)
    all_leagues = leagues.get("leagues", {})
    out: dict = {
        "scope": "league_standings",
        "leagues": {},
        "failed": [],
        "notes": [
            "official=false 的联赛走的是降级源（法甲：ligue1.com 抓不到表格数据），"
            "版面必须显式标注降级，不许把降级源的数当官方数。",
            "每条记录都带 source_url 与 source_kind；名次 / 积分 / 场次一律来自抓到的表格，不手抄。",
        ],
    }
    for key in keys:
        adapter = targets.get(key)
        if adapter is None:
            out["failed"].append({"league": key, "reason": "leagues.json 里没有该联赛的 standings 适配器"})
            continue
        try:
            out["leagues"][key] = fetch_league(key, adapter, all_leagues.get(key, {}))
        except StandingsError as exc:
            out["failed"].append({"league": key, "reason": str(exc)})
    return out


# ---------------------------------------------------------------- 自检


def selftest() -> int:
    """离线回归：好夹具全过 + 坏输入必抓。"""
    failures: list[str] = []

    def check(label: str, ok: bool, detail: str = "") -> None:
        if ok:
            print(f"  ok   {label}")
        else:
            print(f"  FAIL {label}" + (f" —— {detail}" if detail else ""))
            failures.append(label)

    print("== standings 离线回归")

    leagues = load_leagues()
    targets = league_targets(leagues)

    # --- 好例：五个联赛的夹具都必须解析出目标队 ---
    expect = {
        "premierleague": ("Liverpool", 4, 22),
        "bundesliga": ("Borussia Dortmund", 1, 24),
        "laliga": ("FC Barcelona", 1, 39),
        "seriea": ("Milan", 4, 30),
        "ligue1": ("Paris Saint-Germain", 1, 29),
    }
    for key, (team, pos, pts) in expect.items():
        md = (FIXTURES / f"{key if key != 'ligue1' else 'ligue1-wiki'}.md")
        if key == "premierleague":
            md = FIXTURES / "premierleague.md"
        elif key == "bundesliga":
            md = FIXTURES / "bundesliga.md"
        elif key == "laliga":
            md = FIXTURES / "laliga.md"
        elif key == "seriea":
            md = FIXTURES / "seriea.md"
        text = md.read_text(encoding="utf-8")
        rows = PARSERS[key](text)
        hit = next((r for r in rows if r["team"] == team), None)
        check(f"{key}：解析出 {len(rows)} 行且含 {team}",
              hit is not None and len(rows) > 0,
              f"rows={len(rows)}")
        if hit:
            check(f"{key}：{team} 名次={pos} 积分={pts}",
                  hit["pos"] == pos and hit["pts"] == pts,
                  f"实得 pos={hit['pos']} pts={hit['pts']}")

    # --- 每行字段完整（缺字段 = 量不到，不是达标）---
    for key in expect:
        md_name = {"premierleague": "premierleague.md", "bundesliga": "bundesliga.md",
                   "laliga": "laliga.md", "seriea": "seriea.md",
                   "ligue1": "ligue1-wiki.md"}[key]
        rows = PARSERS[key]((FIXTURES / md_name).read_text(encoding="utf-8"))
        bad = [r for r in rows if any(r.get(f) is None for f in ("pos", "pl", "pts", "gf", "ga", "gd"))]
        check(f"{key}：每行都有完整字段（无 null）", not bad, f"缺字段行数={len(bad)}")

    # --- 好数据放行：五个联赛的夹具都必须过校验闸门 ---
    for key in expect:
        md_name = {"premierleague": "premierleague.md", "bundesliga": "bundesliga.md",
                   "laliga": "laliga.md", "seriea": "seriea.md",
                   "ligue1": "ligue1-wiki.md"}[key]
        rows = PARSERS[key]((FIXTURES / md_name).read_text(encoding="utf-8"))
        ok, why = validate_rows(rows)
        check(f"{key}：夹具过校验闸门", ok, why)

    # --- 坏数据必抓 1：同一页上不止一张表 → 只留名次连续的那一段 ---
    multi = (FIXTURES / "laliga-multitable.md")
    if not multi.exists():
        check("多表夹具存在", False, str(multi))
    else:
        mrows = PARSERS["laliga"](multi.read_text(encoding="utf-8"))
        check("西甲多表页只留第一张表（名次连续的那段）",
              len(mrows) == 2 and [r["team"] for r in mrows]
              == ["FC Barcelona", "Atlético de Madrid"],
              str([(r["pos"], r["team"]) for r in mrows]))
        ok, why = validate_rows(mrows)
        check("西甲多表页裁完后仍过校验", ok, why)

    # --- 坏数据必抓 2：串位出来的垃圾行（全整数）必须被判不合格 ---
    garbage = [
        {"pos": 1, "team": "FC Barcelona", "pl": 14, "pts": 39},
        {"pos": 1, "team": "9", "pl": 2, "pts": 18},          # 队名成了裸数字
        {"pos": 1, "team": "6", "pl": 3, "pts": 14},
    ]
    ok, why = validate_rows(garbage)
    check("串位的垃圾行必被判不合格", not ok, why)
    check("垃圾行的不合格理由说得清（队名是裸数字 / 名次不连续）",
          "裸数字" in why or "名次" in why, why)

    # --- 坏数据必抓 3：场次为 0 / 积分为负 ---
    check("场次为 0 必须判不合格",
          not validate_rows([{"pos": 1, "team": "X", "pl": 0, "pts": 3}])[0])
    check("积分为负必须判不合格",
          not validate_rows([{"pos": 1, "team": "X", "pl": 3, "pts": -1}])[0])

    # --- 反例 1：空页面必须解析出 0 行（不许凭空造表）---
    for key in expect:
        check(f"{key}：空输入解析出 0 行", PARSERS[key]("") == [])

    # --- 反例 2：页脚噪声不该被当成表 ---
    noise = "Navigating\n\nSome footer text\n\n| x | y |\n"
    for key in expect:
        check(f"{key}：无表噪声页解析出 0 行", PARSERS[key](noise) == [])

    # --- 反例 3：队名列的徽章 alt 与链接 title 两种形态都要取对 ---
    pl_cell = "[![Arsenal](https://x/badge.svg)](https://x/clubs/3)"
    check("extract_link_text：图片 alt", extract_link_text(pl_cell) == "Arsenal",
              extract_link_text(pl_cell))
    bl_cell = '[![BVB](https://x/b.svg)](https://x/c "Borussia Dortmund")'
    check("extract_link_text：图片 alt 优先于 title",
          extract_link_text(bl_cell) == "BVB", extract_link_text(bl_cell))
    sa_cell = '[![](https://x/l.webp)](https://x/team/lazio) <br>[Lazio](https://x/team/lazio "Lazio")'
    check("extract_link_text：链接文字", extract_link_text(sa_cell) == "Lazio",
              extract_link_text(sa_cell))
    wiki_cell = '[Paris Saint-Germain](https://en.wikipedia.org/wiki/Paris_Saint-Germain_FC "Paris Saint-Germain FC")'
    check("extract_link_text：维基不取带 FC 后缀的 title",
          extract_link_text(wiki_cell) == "Paris Saint-Germain",
          extract_link_text(wiki_cell))
    pl_real = ("[![Liverpool](https://x/badges/14.svg)\\<br>\\<br>"
               "![Liverpool](https://x/badges/14.svg)\\<br>\\<br>"
               "LiverpoolLiverpool](https://x/clubs/14/liverpool/overview)")
    check("extract_link_text：重复拼接还原", extract_link_text(pl_real) == "Liverpool",
          extract_link_text(pl_real))

    # --- 反例 4：表头认表不认行号（改版不炸）---
    shifted = "\n\n\n" + (FIXTURES / "seriea.md").read_text(encoding="utf-8")
    check("seriea：前面加噪声仍能认表", len(PARSERS["seriea"](shifted)) > 0)

    # --- 维基 HTML 路径：法甲走的就是它 ---
    wiki_html = (FIXTURES / "ligue1-wiki.html").read_text(encoding="utf-8")
    wrows = parse_wikipedia_table(wiki_html)
    check("维基 HTML：解析出 18 行", len(wrows) == 18, f"实得 {len(wrows)}")
    whit = next((r for r in wrows if r["team"] == "Paris Saint-Germain"), None)
    check("维基 HTML：Paris Saint-Germain 名次=1 积分=29",
          whit is not None and whit["pos"] == 1 and whit["pts"] == 29,
          f"实得 {whit}")
    check("维基 HTML：缺锚点返回空", parse_wikipedia_table("<html></html>") == [])
    check("维基 HTML：表头行不算数据行",
          all(isinstance(r["pos"], int) for r in wrows))

    # --- 降级源必须走 HTML 直连，不是渲染器 ---
    check("法甲适配器走 html 直连", targets["ligue1"].get("fetch") == "html")
    check("法甲适配器带锚点", bool(targets["ligue1"].get("anchor")))

    # --- URL 占位符必须被填掉（填不掉就是抓了个不存在的页面）---
    try:
        filled = fill_url("https://x/{season_arg}", {"season_arg": "2026-27"}, {})
        check("fill_url：占位符被替换", filled == "https://x/2026-27", filled)
    except StandingsError as exc:
        check("fill_url：占位符被替换", False, str(exc))
    try:
        fill_url("https://x/{unknown_ph}", {}, {})
        check("fill_url：填不掉的占位符必须报错", False, "没抛异常")
    except StandingsError:
        check("fill_url：填不掉的占位符必须报错", True)

    # --- 降级标注：法甲必须是非官方源 ---
    check("法甲适配器标了降级", targets["ligue1"].get("degraded") is True
          and targets["ligue1"].get("official") is False)
    check("法甲写了降级原因", bool(targets["ligue1"].get("degraded_reason")))
    for key in ("premierleague", "bundesliga", "laliga", "seriea"):
        check(f"{key} 适配器是官方源", targets[key].get("official") is True)

    # --- 目标联赛集合 = 五个 ---
    check("适配器覆盖五个联赛", set(targets) == {
        "premierleague", "bundesliga", "laliga", "seriea", "ligue1"},
        str(sorted(targets)))

    print()
    if failures:
        print(f"selftest：**未过** —— {len(failures)} 条：")
        for f in failures:
            print(f"  - {f}")
        return 1
    print("selftest：全过")
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="五大联赛积分榜抓取与解析")
    ap.add_argument("--leagues", help="逗号分隔的联赛 key（默认 = 有 standings 适配器的全部）")
    ap.add_argument("--out", help="结果 JSON 落盘路径")
    ap.add_argument("--selftest", action="store_true", help="离线回归（不联网）")
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    leagues = load_leagues()
    targets = league_targets(leagues)
    keys = [k.strip() for k in args.leagues.split(",") if k.strip()] if args.leagues else sorted(targets)
    report = build(leagues, keys)
    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {out}")
    else:
        print(json.dumps(report, ensure_ascii=False, indent=2))

    if report["failed"]:
        print(f"\n有 {len(report['failed'])} 个联赛取不到积分榜：", file=sys.stderr)
        for f in report["failed"]:
            print(f"  - {f['league']}：{f['reason']}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except StandingsError as exc:
        print(f"standings 失败：{exc}", file=sys.stderr)
        sys.exit(1)
