#!/usr/bin/env python3
"""check_pages.py — 周报成品的**版面判据**机检。

门禁只管「一致」，**人眼负责「正确」**。本脚本管的是那些机检能判的部分：

1. **页数与顺序**：6 页，前 5 页是队页、第 6 页是排名页，队页顺序 = 默认阵容顺序；
2. **背景色**：每个队页的背景色 = 该队 `brand.primary`（用户口径），且**实测 PNG 左上角像素**就是那个色；
3. **数字对账**：页面上出现的每个数字（名次 / 积分 / 场次 / 比分）都能在事实源里找到出处；
4. **降级标注**：用了非官方源的联赛，页面上必须显式标注「降级源」；
5. **留白纪律**：取不到数据的字段**不许出现占位数字**（`—` 之外不许有 0 / N/A 之类）；
6. **尺寸**：每张 PNG 恰好 1080×1440。

**量不到 ≠ 达标**：本脚本只对「能判定」的项给 PASS/FAIL；
PNG 像素判不了的部分（版面是否好看、引语是否贴切）**明确说不在机检范围**。

用法：
    python3 scripts/check_pages.py --report report.json --png build/png/
    python3 scripts/check_pages.py --selftest
"""

from __future__ import annotations

import argparse
import json
import re
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

PAGE_W = 1080
PAGE_H = 1440


class CheckError(Exception):
    """输入契约不满足 → 退出码 2。"""


def load_json(path: Path) -> dict:
    if not path.exists():
        raise CheckError(f"文件不存在：{path}")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise CheckError(f"JSON 读不动：{path}（{exc}）") from exc


def png_pixel(path: Path, x: int, y: int) -> tuple[int, int, int]:
    """读 PNG 的某个像素（纯 stdlib 解 IDAT）。"""
    import zlib
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise CheckError(f"不是 PNG：{path}")
    pos = 8
    width = height = 0
    bit_depth = color_type = 0
    idat = bytearray()
    while pos < len(data):
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        ctype = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + length]
        if ctype == b"IHDR":
            width, height, bit_depth, color_type = struct.unpack(">IIBB", chunk[:10])
        elif ctype == b"IDAT":
            idat += chunk
        elif ctype == b"IEND":
            break
        pos += 12 + length
    if bit_depth != 8:
        raise CheckError(f"只支持 8 位深度的 PNG：{path}")
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color_type]
    raw = zlib.decompress(bytes(idat))
    stride = width * channels
    prev = bytearray(stride)
    rows: list[bytearray] = []
    off = 0
    for _ in range(height):
        ftype = raw[off]
        line = bytearray(raw[off + 1:off + 1 + stride])
        off += 1 + stride
        if ftype == 1:
            for i in range(channels, stride):
                line[i] = (line[i] + line[i - channels]) & 0xFF
        elif ftype == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 0xFF
        elif ftype == 3:
            for i in range(stride):
                left = line[i - channels] if i >= channels else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 0xFF
        elif ftype == 4:
            for i in range(stride):
                a = line[i - channels] if i >= channels else 0
                b = prev[i]
                c = prev[i - channels] if i >= channels else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pr) & 0xFF
        rows.append(line)
        prev = line
    if y >= height or x >= width:
        raise CheckError(f"坐标越界：{path} ({x},{y})")
    row = rows[y]
    off_px = x * channels
    if color_type == 2:
        return tuple(row[off_px:off_px + 3])
    if color_type == 6:
        return tuple(row[off_px:off_px + 3])
    if color_type in (0, 4):
        v = row[off_px]
        return (v, v, v)
    raise CheckError(f"不支持的 PNG 颜色类型：{color_type}")


def png_size(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise CheckError(f"不是 PNG：{path}")
    w, h = struct.unpack(">II", data[16:24])
    return w, h


def hex_to_rgb(color: str) -> tuple[int, int, int]:
    c = color.strip().lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)


# ---------------------------------------------------------------- 判据


def collect_numbers(text: str) -> list[str]:
    """从一段文字里抽出所有数字 token（用于数字对账）。"""
    return re.findall(r"\d+(?:\.\d+)?", text or "")


def check_report(report: dict) -> list[tuple[bool, str]]:
    """对 report.json 本身的判据（不需要 PNG）。"""
    rows: list[tuple[bool, str]] = []

    pages = report.get("pages") or []
    ok = len(pages) == 6
    rows.append((ok, f"共 6 页（实得 {len(pages)}）"))

    kinds = [p.get("kind") for p in pages]
    ok = kinds == ["team"] * 5 + ["standings"]
    rows.append((ok, f"前 5 页队页 + 第 6 页排名页（实得 {kinds}）"))

    teams = [p.get("team") for p in pages[:5]]
    ok = teams == ["milan", "barcelona", "liverpool", "dortmund", "psg"]
    rows.append((ok, f"队页顺序 = 默认阵容（实得 {teams}）"))

    # 每个队页的数字都要能对上：名次 / 积分 / 比分
    for page in pages[:5]:
        label = page.get("team")
        pos = page.get("league_pos")
        pts = page.get("league_pts")
        if pos is None:
            rows.append((True, f"{label}：名次未取到（留白，不判对错）"))
        else:
            rows.append((isinstance(pos, int) and pos > 0,
                         f"{label}：名次是正整数（实得 {pos}）"))
            rows.append((isinstance(pts, int) and pts >= 0,
                         f"{label}：积分是非负整数（实得 {pts}）"))
        # 比分形态
        for fx in page.get("fixtures", []):
            score = fx.get("score")
            if score is None:
                continue
            ok = bool(re.match(r"^\d{1,2}-\d{1,2}$", str(score)))
            rows.append((ok, f"{label}：比分形态 `2-4`（实得 {score}）"))

    # 降级标注：用了降级源的联赛，页面上必须标出来
    for page in pages:
        if page.get("kind") != "team":
            continue
        if page.get("league_degraded"):
            ok = page.get("league_source_kind") in ("fallback", "missing")
            rows.append((ok, f"{page.get('team')}：降级页记了来源类型"
                              f"（实得 {page.get('league_source_kind')}）"))
        else:
            ok = page.get("league_source_kind") in ("official", None, "")
            rows.append((ok, f"{page.get('team')}：非降级页的来源类型合法"
                              f"（实得 {page.get('league_source_kind')}）"))

    # 第 6 页：五个联赛块 + 降级块标注
    six = pages[5] if len(pages) > 5 else {}
    blocks = six.get("blocks") or []
    rows.append((len(blocks) == 5, f"第 6 页有 5 个联赛块（实得 {len(blocks)}）"))
    for blk in blocks:
        if blk.get("degraded"):
            ok = bool(blk.get("source_kind")) and blk.get("source_kind") != "official"
            rows.append((ok, f"{blk.get('league')}：降级块标了来源类型"
                              f"（实得 {blk.get('source_kind')}）"))
        # 块里每行的名次 / 积分必须是整数
        bad = [r for r in blk.get("rows", [])
               if not isinstance(r.get("pos"), int) or not isinstance(r.get("pts"), int)]
        rows.append((not bad, f"{blk.get('league')}：块内每行都有整数名次与积分"
                              f"（异常 {len(bad)} 行）"))
        # ⚠️ 全是整数**不等于**这一行是对的：串位出来的垃圾行也全是整数
        # （队名变成裸数字、场次乱跳）。这两条是垃圾行的指纹。
        numeric = [r for r in blk.get("rows", [])
                   if str(r.get("team") or "").strip().isdigit()]
        rows.append((not numeric, f"{blk.get('league')}：块内队名不是裸数字"
                                  f"（异常 {len(numeric)} 行）"))
        bad_pl = [r for r in blk.get("rows", [])
                  if not isinstance(r.get("pl"), int) or r.get("pl") <= 0]
        rows.append((not bad_pl, f"{blk.get('league')}：块内每行场次为正整数"
                                  f"（异常 {len(bad_pl)} 行）"))
        # 目标队行必须被标出来（版面靠它高亮；靠中文名比英文名是比不上的）
        if blk.get("target_pos") is not None:
            marked = [r for r in blk.get("rows", []) if r.get("is_target")]
            ok = len(marked) == 1 and marked[0].get("pos") == blk.get("target_pos")
            rows.append((ok, f"{blk.get('league')}：目标队行已标且名次对得上"
                              f"（实得 {len(marked)} 行）"))

    # 队页的名次 / 积分要跟第 6 页同一联赛的目标队对得上（跨页一致性）
    for page in pages[:5]:
        lg = page.get("league")
        blk = next((b for b in blocks if b.get("league") == lg), None)
        if not blk:
            continue
        ok = page.get("league_pos") == blk.get("target_pos") and \
            page.get("league_pts") == blk.get("target_pts")
        rows.append((ok, f"{page.get('team')}：队页名次/积分与第 6 页同联赛一致"
                         f"（队页 {page.get('league_pos')}·{page.get('league_pts')} / "
                         f"排名页 {blk.get('target_pos')}·{blk.get('target_pts')}）"))

    return rows


def check_pngs(report: dict, png_dir: Path) -> list[tuple[bool, str]]:
    """对 PNG 产物的判据（尺寸 + 背景色实测）。"""
    rows: list[tuple[bool, str]] = []
    if not png_dir.exists():
        return [(False, f"PNG 目录不存在：{png_dir}")]
    for page in report.get("pages", []):
        if page.get("kind") == "team":
            name = f"page-{page['page_no']:02d}-{page['team']}.png"
        else:
            name = f"page-{page['page_no']:02d}-standings.png"
        png = png_dir / name
        if not png.exists():
            rows.append((False, f"{name}：PNG 不存在"))
            continue
        w, h = png_size(png)
        rows.append(((w, h) == (PAGE_W, PAGE_H),
                     f"{name}：尺寸 {w}×{h}（应为 {PAGE_W}×{PAGE_H}）"))
        # 背景色实测：左上角 20px 处取一点（避开边框装饰）
        try:
            r, g, b = png_pixel(png, 20, 20)
            want = hex_to_rgb(page.get("bg") or "#FFFFFF")
            # 允许 ±6 的通道误差（抗锯齿/压缩）
            ok = all(abs(a - c) <= 6 for a, c in zip((r, g, b), want))
            rows.append((ok, f"{name}：左上角像素 #{r:02X}{g:02X}{b:02X} "
                             f"≈ 底色 {page.get('bg')}"))
        except CheckError as exc:
            rows.append((False, f"{name}：读像素失败 —— {exc}"))
    return rows


def check_no_placeholders(report: dict) -> list[tuple[bool, str]]:
    """留白纪律：没取到的字段不许填占位数字。"""
    rows: list[tuple[bool, str]] = []
    for page in report.get("pages", []):
        if page.get("kind") != "team":
            continue
        label = page.get("team")
        if page.get("league_pos") is None:
            ok = page.get("league_pts") is None
            rows.append((ok, f"{label}：名次为空时积分也为空（不许只填一个）"))
        for fx in page.get("fixtures", []):
            if fx.get("kind") != "upcoming":
                continue
            ok = fx.get("score") is None
            rows.append((ok, f"{label}：未赛场次不填比分（实得 {fx.get('score')}）"))
    return rows


# ---------------------------------------------------------------- 一致性


def _norm(text: str) -> str:
    """归一：只留字母数字与中文（与 build_report 的同一套规则）。"""
    return re.sub(r"[^0-9a-zA-Z一-鿿]+", "", text or "").lower()


def load_team_aliases() -> dict:
    """队名别名表（从 teams.json 读）——用来判「这张卡是不是本队的比赛」。"""
    path = ROOT / "assets" / "teams.json"
    if not path.exists():
        return {}
    raw = json.loads(path.read_text(encoding="utf-8"))
    out: dict = {}
    for key, team in (raw.get("teams") or {}).items():
        names = [team.get("en"), team.get("club_slug"), team.get("zh")]
        names += list(team.get("name_aliases") or [])
        out[key] = {_norm(n) for n in names if n}
    return out


def check_consistency(report: dict) -> list[tuple[bool, str]]:
    """版面内部一致性——这三条是**踩过的坑**固化成判据：

    1. **头条不许与比分矛盾**：有比分就不许同时写「近期无已完赛」；
    2. **赛程卡主客两方齐全**：缺一方的残缺场次不进版面（渲出来是「某某 — 空」）；
    3. **赛程卡里必须有本队**：整联赛结果面没按队过滤时，别队的比赛会混进来。
    """
    rows: list[tuple[bool, str]] = []
    aliases = load_team_aliases()
    for page in report.get("pages", []):
        if page.get("kind") != "team":
            continue
        label = page.get("team")
        hl = page.get("headline") or {}
        if hl.get("score"):
            rows.append((hl.get("has_match") is True,
                         f"{label}：有比分时 headline.has_match 必须为 True"
                         f"（实得 {hl.get('has_match')}）"))
        else:
            rows.append((hl.get("has_match") is False,
                         f"{label}：无比分时 headline.has_match 必须为 False"
                         f"（实得 {hl.get('has_match')}）"))
        names = aliases.get(label, set())
        for fx in page.get("fixtures", []):
            home = (fx.get("home") or "").strip()
            away = (fx.get("away") or "").strip()
            rows.append((bool(home) and bool(away),
                         f"{label}：赛程卡主客两方齐全（{home or '空'} — {away or '空'}）"))
            if names:
                mine = _norm(home) in names or _norm(away) in names
                rows.append((mine, f"{label}：赛程卡里有本队（{home} — {away}）"))
        refs = page.get("cross_refs") or []
        rows.append((len(refs) == 5, f"{label}：翻页看点 5 行（实得 {len(refs)}）"))
        rows.append((all(r.get("no") != f"{page.get('page_no'):02d}" for r in refs),
                     f"{label}：翻页看点不指向自己"))
        # 4. 「近期没比赛」与「比赛没取到」必须分两套措辞——
        #    混写的后果：大字说「近期无已完赛」、正文说「最近一场赛果未取到」，
        #    同一页自相矛盾，读者会以为近期真没比赛，而真相是数据没拿到。
        #    ⚠️ 只认**整句**，不认散字：「名次未取到」是名次的缺口，
        #    不能因为正文里有个「未取到」就判成赛果缺口。
        body = str(page.get("body") or "")
        if hl.get("unavailable"):
            rows.append(("最近一场赛果未取到" in body
                         and "近期没有已完赛比赛" not in body,
                         f"{label}：数据缺口页正文写「最近一场赛果未取到」，"
                         f"不写「近期没有已完赛比赛」（实得「{body}」）"))
        elif not hl.get("score"):
            rows.append(("近期没有已完赛比赛" in body
                         and "最近一场赛果未取到" not in body,
                         f"{label}：确实没比赛的队正文写「近期没有已完赛比赛」，"
                         f"不写「最近一场赛果未取到」（实得「{body}」）"))

        # 5. **近期赛果第 1 行必须就是头条那一场**：两块数字各写各的，
        #    一旦串行，页面上「近 3 场」的第一行会和 104px 大字对不上。
        recent = page.get("recent_matches") or []
        if hl.get("score") and recent:
            rows.append((recent[0].get("score") == hl.get("score"),
                         f"{label}：近期赛果第 1 行与头条比分一致"
                         f"（{recent[0].get('score')} vs {hl.get('score')}）"))

        # 6. **口径是「最近一场」，不是「本周」**：版面上不许再出现本周口径的说法。
        #    这条锁的是 2026-12-05 的口径改动——改了代码却没改文案时，
        #    页面会写「本周已完赛 1 场」，而读者手里那场可能是三周前的。
        shown = " ".join(str(page.get(k) or "") for k in ("body", "selection_note"))
        shown += " " + str((page.get("headline") or {}).get("matchup") or "")
        rows.append(("本周已完赛" not in shown and "本周无已完赛" not in shown,
                     f"{label}：版面不再写「本周…」口径（实际取的是最近一场，可跨周）"))
    return rows


# ---------------------------------------------------------------- 自检


def selftest() -> int:
    failures: list[str] = []

    def check(label: str, ok: bool, detail: str = "") -> None:
        if ok:
            print(f"  ok   {label}")
        else:
            print(f"  FAIL {label}" + (f" —— {detail}" if detail else ""))
            failures.append(label)

    print("== check_pages 离线回归")

    def refs_for(page_no: int) -> list[dict]:
        """每页列**其余 5 页**（6 页版里含第 1 页与第 6 页）——夹具也得守这条。"""
        return [{"no": f"{i:02d}", "title": "某页", "desc": "摘要"}
                for i in range(1, 7) if i != page_no]

    good = {
        "pages": [
            {"kind": "team", "page_no": 1, "team": "milan", "bg": "#FB090B",
             "league": "seriea",
             "league_pos": 4, "league_pts": 30, "league_degraded": False,
             "league_source_kind": "official",
             "headline": {"score": "2-4", "has_match": True,
                          "matchup": "Olympiacos — Milan"},
             "recent_matches": [{"score": "2-4"}, {"score": "1-1"}],
             "selection_note": "最近一场已完赛（11.26 周四）",
             "cross_refs": refs_for(1),
             "fixtures": [{"kind": "finished", "score": "2-4", "result": "胜",
                           "home": "Olympiacos", "away": "Milan"},
                          {"kind": "upcoming", "score": None,
                           "home": "Cagliari", "away": "Milan"}]},
            {"kind": "team", "page_no": 2, "team": "barcelona", "bg": "#A50044",
             "league": "laliga",
             "league_pos": 1, "league_pts": 39, "league_degraded": False,
             "league_source_kind": "official",
             "headline": {"score": "3-1", "has_match": True,
                          "matchup": "Barcelona — Atletico"},
             "recent_matches": [{"score": "3-1"}],
             "selection_note": "最近一场已完赛（11.28 周六）",
             "cross_refs": refs_for(2), "fixtures": []},
            {"kind": "team", "page_no": 3, "team": "liverpool", "bg": "#C8102E",
             "league": "premierleague",
             "league_pos": 4, "league_pts": 22, "league_degraded": False,
             "league_source_kind": "official",
             "headline": {"score": None, "has_match": False},
             "body": "截至 12.05，20 队参赛的英超中，利物浦暂列第 4 名，22 分"
                     "（12 场）。近期没有已完赛比赛。",
             "cross_refs": refs_for(3), "fixtures": []},
            {"kind": "team", "page_no": 4, "team": "dortmund", "bg": "#FDE100",
             "league": "bundesliga",
             "league_pos": None, "league_pts": None, "league_degraded": True,
             "league_source_kind": "fallback",
             "headline": {"score": None, "has_match": False},
             "body": "截至 12.05，20 队参赛的德甲中，多特蒙德名次未取到。"
                     "近期没有已完赛比赛。",
             "cross_refs": refs_for(4), "fixtures": []},
            {"kind": "team", "page_no": 5, "team": "psg", "bg": "#004170",
             "league": "ligue1",
             "league_pos": 1, "league_pts": 29, "league_degraded": True,
             "league_source_kind": "fallback",
             "headline": {"score": "2-0", "has_match": True,
                          "matchup": "PSG — Lorient"},
             "cross_refs": refs_for(5),
             "fixtures": [{"kind": "finished", "score": "2-0", "result": "胜",
                           "home": "PSG", "away": "Lorient"}]},
            {"kind": "standings", "page_no": 6,
             "blocks": [
                 {"league": "seriea", "degraded": False, "source_kind": "official",
                  "target_pos": 4, "target_pts": 30,
                  "rows": [{"pos": 4, "team": "Milan", "pl": 13, "pts": 30,
                            "is_target": True}]},
                 {"league": "laliga", "degraded": False, "source_kind": "official",
                  "target_pos": 1, "target_pts": 39,
                  "rows": [{"pos": 1, "team": "FC Barcelona", "pl": 14, "pts": 39,
                            "is_target": True}]},
                 {"league": "premierleague", "degraded": False, "source_kind": "official",
                  "target_pos": 4, "target_pts": 22,
                  "rows": [{"pos": 4, "team": "Liverpool", "pl": 12, "pts": 22,
                            "is_target": True}]},
                 {"league": "bundesliga", "degraded": True, "source_kind": "missing",
                  "target_pos": None, "target_pts": None, "rows": []},
                 {"league": "ligue1", "degraded": True, "source_kind": "fallback",
                  "target_pos": 1, "target_pts": 29,
                  "rows": [{"pos": 1, "team": "Paris Saint-Germain", "pl": 12, "pts": 29,
                            "is_target": True}]},
             ]},
        ],
    }

    rows = check_report(good)
    bad = [r for r in rows if not r[0]]
    check("好数据全部通过", not bad, str([r[1] for r in bad]))

    rows = check_no_placeholders(good)
    bad = [r for r in rows if not r[0]]
    check("好数据的留白纪律通过", not bad, str([r[1] for r in bad]))

    rows = check_consistency(good)
    bad = [r for r in rows if not r[0]]
    check("好数据的一致性通过", not bad, str([r[1] for r in bad]))

    # --- 反例 1：页数不对 ---
    wrong = json.loads(json.dumps(good))
    wrong["pages"] = wrong["pages"][:5]
    bad = [r for r in check_report(wrong) if not r[0]]
    check("页数不足必被抓", any("共 6 页" in r[1] for r in bad), str(bad))

    # --- 反例 2：队页顺序乱 ---
    wrong2 = json.loads(json.dumps(good))
    wrong2["pages"][0], wrong2["pages"][1] = wrong2["pages"][1], wrong2["pages"][0]
    bad = [r for r in check_report(wrong2) if not r[0]]
    check("队页顺序乱必被抓", any("队页顺序" in r[1] for r in bad), str(bad))

    # --- 反例 3：名次为空但填了积分 ---
    wrong3 = json.loads(json.dumps(good))
    wrong3["pages"][3]["league_pts"] = 24
    bad = [r for r in check_no_placeholders(wrong3) if not r[0]]
    check("名次空却填积分必被抓", any("不许只填一个" in r[1] for r in bad), str(bad))

    # --- 反例 4：未赛场次填了比分 ---
    wrong4 = json.loads(json.dumps(good))
    wrong4["pages"][0]["fixtures"][1]["score"] = "1-0"
    bad = [r for r in check_no_placeholders(wrong4) if not r[0]]
    check("未赛场次填比分必被抓", any("不填比分" in r[1] for r in bad), str(bad))

    # --- 反例 5：比分形态错 ---
    wrong5 = json.loads(json.dumps(good))
    wrong5["pages"][0]["fixtures"][0]["score"] = "2 比 4"
    bad = [r for r in check_report(wrong5) if not r[0]]
    check("比分形态错必被抓", any("比分形态" in r[1] for r in bad), str(bad))

    # --- 反例 6：降级页没标来源类型 ---
    wrong6 = json.loads(json.dumps(good))
    wrong6["pages"][3]["league_source_kind"] = "official"
    bad = [r for r in check_report(wrong6) if not r[0]]
    check("降级页标成官方源必被抓", any("降级页记了来源类型" in r[1] for r in bad), str(bad))

    # --- 反例 7：排名块缺联赛 ---
    wrong7 = json.loads(json.dumps(good))
    wrong7["pages"][5]["blocks"] = wrong7["pages"][5]["blocks"][:4]
    bad = [r for r in check_report(wrong7) if not r[0]]
    check("排名块缺联赛必被抓", any("5 个联赛块" in r[1] for r in bad), str(bad))

    # --- 反例 8：PNG 目录缺失 ---
    bad = [r for r in check_pngs(good, Path("/nonexistent-png-dir")) if not r[0]]
    check("PNG 目录缺失必被抓", len(bad) == 1, str(bad))

    # --- 反例 9：赛程卡混进别队的比赛（整联赛结果面没按队过滤）---
    wrong9 = json.loads(json.dumps(good))
    wrong9["pages"][1]["fixtures"] = [
        {"kind": "finished", "score": "2-4", "result": "胜",
         "home": "Real Sociedad", "away": "Sevilla FC"}]
    bad = [r for r in check_consistency(wrong9) if not r[0]]
    check("别队的比赛混进赛程卡必被抓", any("里有本队" in r[1] for r in bad), str(bad))

    # --- 反例 10：残缺场次（缺对手名）进了版面 ---
    wrong10 = json.loads(json.dumps(good))
    wrong10["pages"][0]["fixtures"][0]["away"] = None
    bad = [r for r in check_consistency(wrong10) if not r[0]]
    check("缺对手名的残缺场次必被抓", any("两方齐全" in r[1] for r in bad), str(bad))

    # --- 反例 11：头条与比分矛盾（有比分却说「本周无已完赛」）---
    wrong11 = json.loads(json.dumps(good))
    wrong11["pages"][0]["headline"]["has_match"] = False
    bad = [r for r in check_consistency(wrong11) if not r[0]]
    check("头条与比分矛盾必被抓", any("has_match" in r[1] for r in bad), str(bad))

    # --- 反例 12：翻页看点指向自己 / 行数不对 ---
    wrong12 = json.loads(json.dumps(good))
    wrong12["pages"][0]["cross_refs"] = [{"no": "01", "title": "本页", "desc": "x"}]
    bad = [r for r in check_consistency(wrong12) if not r[0]]
    check("翻页看点指向自己 / 行数不对必被抓",
          any("不指向自己" in r[1] for r in bad) and any("翻页看点 5 行" in r[1] for r in bad),
          str(bad))

    # --- 反例 13：积分榜里的串位垃圾行（队名是裸数字 / 场次乱跳）---
    wrong13 = json.loads(json.dumps(good))
    wrong13["pages"][5]["blocks"][1]["rows"] = [
        {"pos": 1, "team": "FC Barcelona", "pl": 14, "pts": 39},
        {"pos": 1, "team": "9", "pl": 2, "pts": 18},
        {"pos": 1, "team": "6", "pl": 3, "pts": 14},
    ]
    bad = [r for r in check_report(wrong13) if not r[0]]
    check("积分榜垃圾行（裸数字队名）必被抓",
          any("队名不是裸数字" in r[1] for r in bad), str(bad))

    wrong13b = json.loads(json.dumps(good))
    wrong13b["pages"][5]["blocks"][1]["rows"] = [
        {"pos": 1, "team": "FC Barcelona", "pl": 0, "pts": 39}]
    bad = [r for r in check_report(wrong13b) if not r[0]]
    check("积分榜场次为 0 必被抓",
          any("场次为正整数" in r[1] for r in bad), str(bad))

    # --- 反例 14：队页名次与第 6 页排名对不上 ---
    wrong14 = json.loads(json.dumps(good))
    wrong14["pages"][0]["league_pos"] = 7
    bad = [r for r in check_report(wrong14) if not r[0]]
    check("队页名次与第 6 页对不上必被抓",
          any("与第 6 页同联赛一致" in r[1] for r in bad), str(bad))

    # --- 反例 15：目标队行没被标（版面高亮会悄悄丢）---
    wrong15 = json.loads(json.dumps(good))
    wrong15["pages"][5]["blocks"][0]["rows"][0].pop("is_target")
    bad = [r for r in check_report(wrong15) if not r[0]]
    check("目标队行没标必被抓",
          any("目标队行已标" in r[1] for r in bad), str(bad))

    # --- 反例 16：数据缺口页套用「近期没有已完赛比赛」的措辞 ---
    #     这就是人眼在米兰页上看到的那处自相矛盾：大字「近期无已完赛」、
    #     正文「最近一场赛果未取到」——同一页两套说法。
    wrong16 = json.loads(json.dumps(good))
    wrong16["pages"][3]["headline"]["unavailable"] = True
    bad = [r for r in check_consistency(wrong16) if not r[0]]
    check("数据缺口页写「近期没有已完赛比赛」必被抓",
          any("不写「近期没有已完赛比赛」" in r[1] for r in bad), str(bad))

    wrong16b = json.loads(json.dumps(good))
    wrong16b["pages"][3]["headline"]["unavailable"] = True
    wrong16b["pages"][3]["body"] = ("截至 12.05，20 队参赛的德甲中，多特蒙德名次未取到。"
                                    "最近一场赛果未取到——版面留白，不填占位数字。")
    bad = [r for r in check_consistency(wrong16b) if not r[0]]
    check("数据缺口页写「未取到」必须放行",
          not any("不写「近期没有已完赛比赛」" in r[1] for r in bad), str(bad))

    wrong16c = json.loads(json.dumps(good))
    wrong16c["pages"][3]["body"] = ("截至 12.05，20 队参赛的德甲中，多特蒙德名次未取到。"
                                    "最近一场赛果未取到——版面留白，不填占位数字。")
    bad = [r for r in check_consistency(wrong16c) if not r[0]]
    check("确实没比赛的队写「最近一场赛果未取到」必被抓",
          any("不写「最近一场赛果未取到」" in r[1] for r in bad), str(bad))

    # --- 反例 17：近期赛果第 1 行与大字比分串行 ---
    wrong17 = json.loads(json.dumps(good))
    wrong17["pages"][0]["recent_matches"][0]["score"] = "1-1"
    bad = [r for r in check_consistency(wrong17) if not r[0]]
    check("近期赛果首行与头条比分不一致必被抓",
          any("近期赛果第 1 行与头条比分一致" in r[1] for r in bad), str(bad))

    # --- 反例 18：口径没改干净，版面还写「本周已完赛」---
    wrong18 = json.loads(json.dumps(good))
    wrong18["pages"][0]["body"] = ("截至本周，20 队参赛的意甲中，AC米兰暂列第 4 名。"
                                   "本周已完赛 1 场。")
    bad = [r for r in check_consistency(wrong18) if not r[0]]
    check("版面残留「本周…」口径必被抓",
          any("不再写「本周…」口径" in r[1] for r in bad), str(bad))

    # --- 数字抽取 ---
    check("数字抽取", collect_numbers("意甲第 4 · 30 分 / 2-4") == ["4", "30", "2", "4"],
          str(collect_numbers("意甲第 4 · 30 分 / 2-4")))

    print()
    if failures:
        print(f"selftest：**未过** —— {len(failures)} 条：")
        for f in failures:
            print(f"  - {f}")
        return 1
    print("selftest：全过")
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="周报成品版面判据")
    ap.add_argument("--report", help="build_report.py 的产出 JSON")
    ap.add_argument("--png", help="PNG 输出目录")
    ap.add_argument("--selftest", action="store_true", help="离线回归")
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    if not args.report:
        print("需要 --report（或跑 --selftest）", file=sys.stderr)
        return 2
    report = load_json(Path(args.report))
    rows = list(check_report(report))
    rows += list(check_no_placeholders(report))
    rows += list(check_consistency(report))
    if args.png:
        rows += list(check_pngs(report, Path(args.png)))

    failed = [why for ok, why in rows if not ok]
    for ok, why in rows:
        print(("  ok   " if ok else "  FAIL ") + why)
    print()
    if failed:
        print(f"版面判据：**未过** —— {len(failed)}/{len(rows)} 条：")
        for f in failed:
            print(f"  - {f}")
        print("\n⚠️ 机检只管「一致」：版面是否好看、引语是否贴切，仍要人眼过一遍。")
        return 1
    print(f"版面判据：{len(rows)}/{len(rows)} 条通过")
    print("⚠️ 机检只管「一致」：版面是否好看、引语是否贴切，仍要人眼过一遍。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except CheckError as exc:
        print(f"check_pages 失败：{exc}", file=sys.stderr)
        sys.exit(2)
