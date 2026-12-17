#!/usr/bin/env python3
"""resolve_week.py — 「截至基准日，每支注册队的**最近一场已完赛**是哪一场」的解析器。

口径（2026-12-05 改）：**最近一场已完赛，不按自然周截断**。原来的「本周 = asof 所在
自然周」在周初/国际比赛周会拿不全——周二出报时本周一场没踢、周一才踢完的那场又被
周界切掉，五队里常常两三队只能留白。现在的窗口是**滚动窗口**：

    回溯窗口 = [asof - lookback_days, asof]     （默认 120 天）
    前瞻窗口 = [asof, asof + forward_days]      （默认 14 天，只用于底部赛程卡）

- 头条 = 窗口内 `finished` 且日期 ≤ asof 的**最晚一场**（跨周、跨赛事：联赛 / 欧冠 / 欧联 / 杯赛）；
- `recent` = 同一批已完赛里**最近的 N 场**（默认 3），供版面「近期赛果」逐场列；
- `alternatives` = 比头条更早的场次（最多留 5 条），写明为什么没选它；
- 前瞻窗口里的未赛场次只进底部赛程卡，**不充数当已完赛**。

数据面（三条，按可靠性排序）：

1. **UEFA 官方接口**（跨赛事：欧冠 / 欧联的事实源是赛事组织者）：
   `https://match.uefa.com/v5/matches?competitionId=1&fromDate=…&toDate=…&limit=100&offset=0`
   —— 实测只有 `competitionId=1`（欧冠）返回数据；欧联（UEL）的比赛 id 在本环境
   **无法通过列表接口发现**（见 assets/leagues.json 的 `uel` 条目），欧联场次只能
   靠俱乐部官网赛程面 / 官方赛报页反查——本脚本把这写成缺口，不假装能列全。
2. **各队既有联赛适配器**（复用 resolve_match 的赛程面解析器，不重写一套）。
3. **俱乐部官网赛程面兜底**（teams.json 的 `club_site.fixtures_url`）：
   psg.fr 的月度赛程页（`parse_psg_fixtures`）与 acmilan.com 的「Next Games」块
   （`parse_next_games_block`）。**这一面只列未赛场次**——能回答「接下来有没有比赛」，
   答不了「上一场踢完没有」。

**「没比赛」与「没取到」是两件事**：`no_finished` = 窗口内确实没有已完赛（例如赛季
间歇），`data_gap` = 数据面答不出来。两者在版面是两套措辞，不许混写。

用法：
    python3 scripts/resolve_week.py --asof 2026-12-05                 # 默认阵容 5 队
    python3 scripts/resolve_week.py --asof 2026-12-05 --recent 5      # 近期赛果列 5 场
    python3 scripts/resolve_week.py --asof 2026-12-05 --lookback-days 60
    python3 scripts/resolve_week.py --asof 2026-12-05 --out week.json
    python3 scripts/resolve_week.py --selftest                        # 离线回归（不联网）

退出码：0 = 报告产出，且每支目标队都有结论（有已完赛候选 / 明确「近期无已完赛」）；
        1 = 报告产出，但有队伍**无法判定**（数据面缺口，例如欧联 id 发现路径缺失）——
            报告仍然产出并写明缺口来源，退出码只是提醒人手动补；
        2 = 参数 / 环境坏了。
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
FIXTURES = ROOT / "assets" / "fixtures"

sys.path.insert(0, str(HERE))
from resolve_match import (  # noqa: E402 —— 复用既有赛程面解析器，不重写一套
    ResolveError,
    _fixtures_urls,
    _norm_name,
    load_registry,
    norm_date,
    parse_fixtures,
    parse_psg_fixtures,
    scrape,
)
from uefa_facts import (  # noqa: E402 —— 复用既有解析器，不重写一套
    UEFA_BASE,
    UefaError,
    clean_placeholder,
    fetch_json,
)


def load_registry_full() -> tuple[dict, dict, dict]:
    """读注册表全量：teams.json 的「顶层 + teams 子表」+ leagues.json 的 leagues 子表。

    `resolve_match.load_registry()` 只返回 teams 子表（那是解析器要的形状，**不改**），
    默认阵容在 teams.json 的顶层，所以这里自己读一次。"""
    with (ROOT / "assets" / "teams.json").open(encoding="utf-8") as fh:
        raw = json.load(fh)
    with (ROOT / "assets" / "leagues.json").open(encoding="utf-8") as fh:
        leagues = json.load(fh)
    return raw.get("teams", {}), raw.get("default_lineup", {}), leagues.get("leagues", {})

# ---------------------------------------------------------------- 滚动窗口

LOOKBACK_DAYS = 120      # 回溯窗口：覆盖整个赛季中段，又不会把上赛季末的比赛拉回来
FORWARD_DAYS = 14        # 前瞻窗口：底部赛程卡要的两三场未赛
RECENT_LIMIT = 3         # 版面「近期赛果」逐场列的场次数
WD_ZH = ("周一", "周二", "周三", "周四", "周五", "周六", "周日")


def report_window(asof: date, lookback_days: int = LOOKBACK_DAYS,
                  forward_days: int = FORWARD_DAYS) -> tuple[date, date]:
    """报告窗口：**回溯 lookback_days 到基准日，再前瞻 forward_days**。

    与旧的 `week_window`（周一~周日）的区别是本函数**不按自然周对齐**——周几出报
    都一样，周三出报也能拿到周一踢完的那场。"""
    return asof - timedelta(days=lookback_days), asof + timedelta(days=forward_days)


def iso_week_label(day: date) -> str:
    year, week, _ = day.isocalendar()
    return f"{year}-W{week:02d}"


def cn_date_label(day: date) -> str:
    """「2026年12月5日 · 周五」——顶部日期行与要素（不用 `strftime('%A')`，它跟 locale 走）。"""
    return f"{day.year}年{day.month}月{day.day}日 · {WD_ZH[day.weekday()]}"


# ---------------------------------------------------------------- 队名匹配


def team_aliases(team: dict) -> set[str]:
    """这支队在各数据源里可能出现的**拉丁写法**（归一后）。

    `name_aliases` 是注册表里显式登记的官方名变体（如 UEFA 侧的 "B. Dortmund"）——
    跨源匹配靠它，不靠猜。中文名不走归一（归一只保留字母数字，中文会被抹掉），
    中文按**原样相等**匹配，见 side_for。"""
    names = [team.get("en"), team.get("club_slug")]
    names += list(team.get("name_aliases") or [])
    return {_norm_name(n) for n in names if n}


def _same_name(a: str | None, b: str | None) -> bool:
    na, nb = _norm_name(a), _norm_name(b)
    return bool(na) and na == nb


def side_for(candidate: dict, team: dict) -> str | None:
    """这支队在候选里是主队还是客队；认不出来返回 None（不猜）。

    三条判据（任一命中即可）：注册表里的 UEFA 队伍 id / 拉丁名归一后相等 /
    中文名原样相等。"""
    tid = team.get("uefa_team_id")
    if tid and candidate.get("home_id") and tid == candidate["home_id"]:
        return "home"
    if tid and candidate.get("away_id") and tid == candidate["away_id"]:
        return "away"
    aliases = team_aliases(team)
    zh = team.get("zh")
    for side in ("home", "away"):
        if _norm_name(candidate.get(side)) in aliases:
            return side
        if zh and candidate.get(f"{side}_zh") and candidate[f"{side}_zh"] == zh:
            return side
    return None


def filter_team_candidates(cands: list[dict], team: dict) -> list[dict]:
    """候选里属于这支队的那几场（认不出主客的不进——fail-closed）。"""
    return [c for c in cands if side_for(c, team)]


def complete_match(cand: dict) -> bool:
    """一场比赛要**主客两方都在**才算完整。

    赛程面的解析常常只捞到一方（俱乐部页的结果行只出队名不出对手）——
    这种候选进版面会渲染成「某某 — 空」，比分也挂不到人头上。
    宁可丢掉并记进 gaps，不把半条场次当事实。
    """
    return bool((cand.get("home") or "").strip()) and bool((cand.get("away") or "").strip())


def split_complete(cands: list[dict]) -> tuple[list[dict], list[dict]]:
    """分出「主客齐全的完整场次」与「缺一方的残缺场次」。"""
    ok = [c for c in cands if complete_match(c)]
    bad = [c for c in cands if not complete_match(c)]
    return ok, bad


def _dedupe_key(cand: dict) -> tuple:
    return (cand.get("date") or "",
            _norm_name(cand.get("home")),
            _norm_name(cand.get("away")),
            cand.get("score") or "")


CLUB_NOISE = {"as", "fc", "cf", "sc", "ac", "ss", "ssc", "us", "ud", "cd", "rcd",
              "rc", "club", "calcio", "de", "the", "if", "sv", "vfl", "vfb"}


def canon_club(name: str | None) -> str:
    """队名粗归一：去变音符、去冠词词、去单字母缩写。

    实踩：同一场比赛在 UEFA 侧叫「Paris - Roma」，在联赛侧叫
    「Paris Saint-Germain - AS Roma」——原始队名不一样，按名字并不掉，
    「近期已完赛 N 场」会多算一场。
    """
    if not name:
        return ""
    import unicodedata
    low = unicodedata.normalize("NFD", name.lower())
    stripped = "".join(ch for ch in low if not unicodedata.combining(ch))
    cleaned = re.sub(r"[^a-z0-9\s]", " ", stripped)
    tokens = [t for t in cleaned.split()
              if t and t not in CLUB_NOISE and len(t) > 1]
    return "".join(tokens)


def _self_names(team: dict | None) -> set[str]:
    if not team:
        return set()
    names = [team.get("en"), team.get("club_slug")]
    names += list(team.get("name_aliases") or [])
    out = {canon_club(n) for n in names if n}
    out.discard("")
    return out


def dedupe_candidates(cands: list[dict], team: dict | None = None) -> list[dict]:
    """同一场比赛从**多个面**拿到时合并成一条。

    ⚠️ 不去重，「近期已完赛 N 场」会把同一场数两遍——那是**假数字**，
    而且会印在版面上（实踩：西甲的俱乐部页 + 联赛总表是同一场，
    巴萨那周因此报 3 场、巴黎报 5 场，实际各只有 2 场）。

    **归并键 =（日期，我方主客）**：一支队一天只打一场，同一天同一侧就是同一场。
    不用队名做键，是因为同一个对手在不同源上写法不同（`Roma` / `AS Roma`），
    而日期 + 主客是跨源稳定的。

    合并时**补齐信息**：后到的候选把先到的缺的字段（开球时间 / 赛事 / 轮次 / 场地）补上，
    已有值的字段不覆盖（先到的通常更权威——UEFA 列表带开球时间，联赛面不带）。
    """
    self_names = _self_names(team)
    merged: dict[tuple, dict] = {}
    order: list[tuple] = []
    for c in cands:
        side = None
        if self_names:
            home = canon_club(c.get("home"))
            away = canon_club(c.get("away"))
            if home and home in self_names:
                side = "home"
            elif away and away in self_names:
                side = "away"
        if side:
            key = (c.get("date") or f"?{c.get('score')}", side)
        else:
            key = (c.get("date") or "", _norm_name(c.get("home")),
                   _norm_name(c.get("away")), c.get("score") or "")
        if key not in merged:
            merged[key] = dict(c)
            order.append(key)
            continue
        base = merged[key]
        for field in ("kickoff", "competition", "competition_code", "round",
                      "venue", "home_zh", "away_zh", "home_id", "away_id",
                      "url", "source_url"):
            if not base.get(field) and c.get(field):
                base[field] = c[field]
    return [merged[k] for k in order]


# ---------------------------------------------------------------- UEFA 适配器


UEFA_PAGE = 100   # 列表接口单页上限（服务端固定）


def uefa_list_url(start: date, end: date, competition_id: str = "1",
                  offset: int = 0) -> str:
    return (f"{UEFA_BASE}?competitionId={competition_id}"
            f"&fromDate={start.isoformat()}&toDate={end.isoformat()}"
            f"&limit={UEFA_PAGE}&offset={offset}")


def uefa_matches_to_candidates(matches: list[dict], source_url: str) -> list[dict]:
    """UEFA 列表响应 → 统一候选形状。"""
    out: list[dict] = []
    for m in matches:
        if not isinstance(m, dict):
            continue
        score = (m.get("score") or {}).get("total") or {}
        comp = m.get("competition") or {}
        md = m.get("matchday") or {}
        kick = m.get("kickOffTime") or {}
        status = str(m.get("status") or "")
        home = m.get("homeTeam") or {}
        away = m.get("awayTeam") or {}
        out.append({
            "date": kick.get("date"),
            "kickoff": kick.get("dateTime"),
            "home": home.get("internationalName"),
            "home_zh": ((home.get("translations") or {}).get("displayName") or {}).get("ZH"),
            "home_id": home.get("id"),
            "away": away.get("internationalName"),
            "away_zh": ((away.get("translations") or {}).get("displayName") or {}).get("ZH"),
            "away_id": away.get("id"),
            "score": (f"{score.get('home')}-{score.get('away')}"
                      if score.get("home") is not None and score.get("away") is not None
                      else None),
            "competition": (comp.get("metaData") or {}).get("name") or comp.get("code"),
            "competition_code": comp.get("code"),
            "round": md.get("name"),
            "finished": status.startswith("FINISHED"),
            "status": status,
            "match_id": m.get("id"),
            "url": f"https://www.uefa.com/uefachampionsleague/match/{m.get('id')}/",
            "venue": clean_placeholder(
                ((m.get("stadium") or {}).get("translations") or {})
                .get("sponsorName", {}).get("EN")),
            "source_kind": "uefa_list",
            "source_url": source_url,
        })
    return out


def gather_uefa_candidates(start: date, end: date,
                           max_pages: int = 6) -> tuple[list[dict], list[dict]]:
    """欧冠列表接口（每个 run 只抓一次，全队共用）。

    **要翻页**：滚动窗口默认 120 天，欧冠一周 8 场上下，一页 100 条装不下——
    不翻页就会在窗口后段静默截断（截断了看不出来：页面照样 200、条数照样是整数），
    于是「最近一场」可能指向更早的一场。翻到某页不满 `UEFA_PAGE` 条为止。"""
    first_url = uefa_list_url(start, end)
    report = {"kind": "uefa_list", "url": first_url, "pages": 0}
    all_rows: list[dict] = []
    seen: set = set()
    try:
        for page in range(max_pages):
            data = fetch_json(uefa_list_url(start, end, offset=page * UEFA_PAGE))
            if not isinstance(data, list):
                if page == 0:
                    report.update({"ok": False, "error": "UEFA 列表接口返回的不是数组"})
                    return [], [report]
                break
            report["pages"] = page + 1
            for m in data:
                mid = str(m.get("id") or m.get("matchId") or "")
                if mid and mid in seen:
                    continue
                seen.add(mid)
                all_rows.append(m)
            if len(data) < UEFA_PAGE:
                break
    except UefaError as exc:
        report.update({"ok": False, "error": str(exc)})
        return [], [report]
    cands = uefa_matches_to_candidates(all_rows, first_url)
    report.update({"ok": True, "candidates": len(cands),
                   "note": "接口只对 competitionId=1（欧冠）有数据；欧联场次不在这里"})
    return cands, [report]


# ---------------------------------------------------------------- 联赛适配器


def _league_candidates(raw: list[dict], source_url: str) -> list[dict]:
    """resolve_match 的赛程候选 → 统一候选形状。"""
    out: list[dict] = []
    for c in raw:
        out.append({
            "date": c.get("date"),
            "kickoff": None,
            "home": c.get("home"),
            "home_zh": None,
            "away": c.get("away"),
            "away_zh": None,
            "score": c.get("score"),
            "competition": c.get("competition"),
            "competition_code": None,
            "round": c.get("round"),
            "finished": bool(c.get("score")),
            "status": None,
            "match_id": c.get("match_id"),
            "url": c.get("url"),
            "venue": None,
            "source_kind": "league_fixtures",
            "source_url": source_url,
        })
    return out


def gather_league_candidates(lg_key: str, lg: dict, team: dict,
                             asof: date) -> tuple[list[dict], list[dict]]:
    """本队联赛的既有赛程面（复用 resolve_match 的面与解析器）。"""
    cands: list[dict] = []
    reports: list[dict] = []
    for url in _fixtures_urls(lg_key, lg, team, asof):
        report = {"kind": "league_fixtures", "url": url}
        try:
            md = scrape(url, Path(tempfile_dir()) / "fixtures.md")
        except ResolveError as exc:
            report.update({"ok": False, "error": str(exc)})
            reports.append(report)
            continue
        if "psg.fr" in url:
            raw = parse_psg_fixtures(md, asof)
        else:
            span = 80
            if lg_key == "premierleague":
                span = 25 if "/matches/premier-league/" in url else 8
            raw = parse_fixtures(md, lg_key, asof, date_span=span)
        if not raw:
            report.update({"ok": False, "error": "这个面没解析出任何候选场次（页面结构可能变了）"})
        else:
            got = _league_candidates(raw, url)
            cands.extend(got)
            report.update({"ok": True, "candidates": len(got)})
        reports.append(report)
    return cands, reports


def tempfile_dir() -> str:
    import tempfile
    return tempfile.mkdtemp(prefix="resolve-week-")


# ---------------------------------------------------------------- 俱乐部官网兜底

SHORT_DATE = re.compile(
    r"^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?\s+"
    r"(?:([A-Za-z]{3,9})\.?\s+)?(\d{1,2})(?:st|nd|rd|th)?"
    r"(?:\s+(\d{4}))?$", re.I)
VS_LINE = re.compile(r"^(?P<home>[^|/]+?)\s+vs\.?\s+(?P<away>[^|/]+?)$", re.I)
KICKOFF = re.compile(r"^\d{1,2}:\d{2}$")
MONTH_ABBR = {"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
              "jul": 7, "aug": 8, "sep": 9, "sept": 9, "oct": 10, "nov": 11,
              "dec": 12}


def parse_short_date(text: str, asof: date) -> str | None:
    """「Sun. Nov 8th」/「8th November 2026」→ YYYY-MM-DD。认不出就 None。"""
    m = SHORT_DATE.match(text.strip())
    if not m:
        return norm_date(text, asof)
    month_raw, day_raw, year_raw = m.group(1), m.group(2), m.group(3)
    if not month_raw:
        return None
    month = MONTH_ABBR.get(month_raw[:3].lower())
    if not month:
        return None
    year = int(year_raw) if year_raw else None
    if year is None:
        # 年份从 asof 推：取离 asof 最近的同月（跨年时天然正确）
        best, best_gap = asof.year, None
        for y in (asof.year - 1, asof.year, asof.year + 1):
            gap = abs((date(y, month, 1) - asof).days)
            if best_gap is None or gap < best_gap:
                best, best_gap = y, gap
        year = best
    try:
        return date(year, month, int(day_raw)).isoformat()
    except ValueError:
        return None


def parse_next_games_block(markdown: str, asof: date) -> list[dict]:
    """俱乐部官网「Next Games」块 → 候选（**未赛场次**，finished=False）。

    口径：一条「A vs B」行是一场；它上下的邻近行里找日期 / 场地 / 赛事 / 开球时间。
    这是**赛程面**：只列未赛场次——已完赛不归它管（写进 gaps，不冒充）。
    """
    markdown = re.sub(r"<!--.*?-->", " ", markdown, flags=re.S)
    lines = [l.strip() for l in markdown.splitlines()]
    cands: list[dict] = []
    for i, line in enumerate(lines):
        if not line or line.startswith("<!--"):
            continue
        m = VS_LINE.match(line)
        if not m:
            continue
        home, away = m.group("home").strip(), m.group("away").strip()
        before = [l for l in lines[max(0, i - 8):i] if l and not l.startswith("<!--")]
        after = [l for l in lines[i + 1:i + 7] if l and not l.startswith("<!--")]
        dt = None
        venue = None
        comp = None
        side = None
        for l in before + after:
            if dt is None:
                cand_date = parse_short_date(l, asof)
                if cand_date:
                    dt = cand_date
                    continue
            if l in ("HOME", "AWAY"):
                side = l
            elif venue is None and re.search(r"\b(Stadio|Stadium|Arena|Arenas)\b", l):
                venue = l
            elif comp is None and (re.search(r"Matchday\s*\d+", l) or re.search(r"\bMD\s*\d+", l)):
                comp = l
        kickoff = next((l for l in after if KICKOFF.match(l)), None)
        cands.append({
            "date": dt,
            "kickoff": kickoff,
            "home": home,
            "home_zh": None,
            "away": away,
            "away_zh": None,
            "score": None,
            "competition": comp,
            "competition_code": None,
            "round": comp,
            "finished": False,
            "status": "SCHEDULED",
            "match_id": None,
            "url": None,
            "venue": venue,
            "source_kind": "club_site",
            "source_url": None,
            "subject_side": side,
        })
    return cands


def gather_club_site_candidates(team: dict, asof: date) -> tuple[list[dict], list[dict]]:
    """俱乐部官网赛程面兜底（teams.json 的 club_site）。"""
    site = team.get("club_site") or {}
    tpl = site.get("fixtures_url")
    if not tpl:
        return [], []
    reports: list[dict] = []
    cands: list[dict] = []
    if site.get("parser") == "psg_monthly":
        from resolve_match import _recent_month_tags
        lang = site.get("lang", "en")
        for tag in _recent_month_tags(asof):
            url = tpl.format(lang=lang, period=tag)
            report = {"kind": "club_site", "url": url}
            try:
                md = scrape(url, Path(tempfile_dir()) / "club.md")
            except ResolveError as exc:
                report.update({"ok": False, "error": str(exc)})
                reports.append(report)
                continue
            raw = parse_psg_fixtures(md, asof)
            got = _league_candidates(raw, url)
            got = [dict(c, source_kind="club_site") for c in got]
            cands.extend(got)
            report.update({"ok": bool(raw), "candidates": len(got)})
            reports.append(report)
        return cands, reports

    url = tpl.format(lang=site.get("lang", "en"))
    report = {"kind": "club_site", "url": url}
    try:
        md = scrape(url, Path(tempfile_dir()) / "club.md")
    except ResolveError as exc:
        report.update({"ok": False, "error": str(exc)})
        return [], [report]
    raw = parse_next_games_block(md, asof)
    for c in raw:
        c["source_url"] = url
    cands.extend(raw)
    report.update({"ok": bool(raw), "candidates": len(raw),
                   "note": "赛程面：只列未赛场次，已完赛不归它管"})
    reports.append(report)
    return cands, reports


# ---------------------------------------------------------------- 组装报告


def _in_window(cand: dict, start: date, end: date) -> bool:
    d = cand.get("date")
    if not d:
        return False
    return start.isoformat() <= d <= end.isoformat()


def _sort_key(cand: dict) -> tuple:
    return (cand.get("kickoff") or cand.get("date") or "", cand.get("match_id") or "")


def assemble_report(asof: date, start: date, end: date, per_team: dict,
                     teams: dict, leagues: dict, default_lineup: dict,
                     recent_limit: int = RECENT_LIMIT,
                     lookback_days: int = LOOKBACK_DAYS,
                     forward_days: int = FORWARD_DAYS) -> dict:
    """把各队候选装成报告（**纯函数**：不联网，可离线自检）。

    选取口径：**截至 asof 的最近一场已完赛**（跨周、跨赛事，不按自然周截断）。
    日期晚于 asof 的候选即便标了 finished 也不进头条——那是「还没发生的比赛」，
    只有赛程面错标才会出现（反向验证见 selftest）。"""
    report: dict = {
        "asof": asof.isoformat(),
        "window": {
            "asof": asof.isoformat(),
            "start": start.isoformat(),
            "end": end.isoformat(),
            "lookback_days": lookback_days,
            "forward_days": forward_days,
            "iso_week": iso_week_label(asof),
            "label": f"截至 {asof.month:02d}.{asof.day:02d}",
            "issue_date": cn_date_label(asof),
        },
        "scope": "latest_finished_match",
        "default_lineup": default_lineup,
        "teams": {},
    }
    for key, raw in per_team.items():
        team = teams.get(key, {})
        cands = [c for c in raw.get("candidates", []) if _in_window(c, start, end)]
        finished = [c for c in cands
                    if c.get("finished") and (c.get("date") or "") <= asof.isoformat()]
        scheduled = [c for c in cands
                     if not c.get("finished") and (c.get("date") or "") >= asof.isoformat()]
        selection = None
        recent: list[dict] = []
        alternatives: list[dict] = []
        if finished:
            ordered = sorted(finished, key=_sort_key)
            selection = ordered[-1]
            recent = list(reversed(ordered))[:max(1, recent_limit)]
            alternatives = [
                {"match_id": c.get("match_id"), "date": c.get("date"),
                 "kickoff": c.get("kickoff"), "score": c.get("score"),
                 "competition": c.get("competition"),
                 "why_not": "比头条更早开球"}
                for c in list(reversed(ordered[:-1]))[:5]
            ]
        # 赛程面上「日期已过、却没有比分」的候选 = 这个面没刷新（实踩：英超的赛季
        # 赛程面把今天/上周的场次仍列为未赛）。它不改变头条（我们不猜比分），但必须
        # 记成缺口——否则版面会拿十天前的比赛冒充「最近一场」而看不出来。
        stale = [c for c in cands
                 if not c.get("finished") and (c.get("date") or "") < asof.isoformat()]
        gaps_out = list(raw.get("gaps") or [])
        if stale:
            gaps_out.append(
                f"{team.get('zh')}：{len(stale)} 场已过日期的候选没有比分"
                f"（赛程面未刷新，最早 {stale[0].get('date')}）——"
                "最近一场可能更晚，需人工核对或走 --supplement")
        basis = _selection_basis(selection, finished, scheduled, gaps_out)
        status = "found" if selection else (
            "no_finished" if (cands or raw.get("surfaces")) else "data_gap")
        if not selection and gaps_out:
            status = "data_gap"
        report["teams"][key] = {
            "team_zh": team.get("zh"),
            "league": team.get("league"),
            "status": status,
            "finished_count": len(finished),
            "scheduled_count": len(scheduled),
            "candidates": cands,
            "selection": selection,
            "recent": recent,
            "selection_basis": basis,
            "alternatives": alternatives,
            "surfaces": raw.get("surfaces", []),
            "gaps": gaps_out,
        }
    report["notes"] = [
        "口径 = 截至 asof 的最近一场已完赛（滚动窗口，不按自然周截断）："
        "头条第 1 场取窗口内最晚的一场，recent 取最近 N 场，"
        "赛程卡只吃 asof 之后的未赛场次。",
        "回溯窗口由 --lookback-days 决定（默认 120 天）——它的作用只是**限制抓取范围**，"
        "不是「这支队必须在这个窗口里有比赛」；窗口内没有已完赛就如实报 no_finished。",
        "俱乐部官网赛程面只列未赛场次——它能回答「接下来有没有比赛」，答不了「上一场踢完没有」。",
        "补录（--supplement）只收官方源事实且必须带 source_url："
        "意甲联赛面抓不动 / 欧联 id 无法发现时用它补漏，不补数字。",
        "欧联（UEL）比赛 id 在本环境无法通过 UEFA 列表接口发现（competitionId≠1 无数据），"
        "欧联场次只能靠俱乐部官网赛程面 / 官方赛报页反查——本报告不假装能列全。",
    ]
    return report


def _selection_basis(selection: dict | None, finished: list[dict],
                     scheduled: list[dict], gaps: list[str]) -> str:
    if selection:
        base = (f"窗口内已完赛 {len(finished)} 场，取最晚的一场："
                f"{selection.get('date')} {selection.get('competition') or ''} "
                f"{selection.get('score') or ''}（{selection.get('match_id') or selection.get('url') or ''}）")
        return base.strip()
    if finished:
        return "窗口内有已完赛场次但没有可排序的（缺日期）——需要人工核对。"
    if scheduled:
        return (f"窗口内候选 {len(scheduled)} 场**均未完赛**（赛程面只列未赛场次）；"
                "近期无已完赛比赛。")
    if gaps:
        return "窗口内无结论：数据面缺口（见 gaps）——不冒充「近期无已完赛」。"
    return "窗口内无已完赛比赛，且没有候选场次可供核对。"


# ---------------------------------------------------------------- 主流程


def load_supplement(path: Path | None, keys: list[str]) -> dict[str, list[dict]]:
    """人工补录的**官方事实**（`--supplement`）：只在数据面答不出来时补漏。

    为什么允许补：意甲联赛面在本环境抓不动、欧联比赛 id 又无法通过 UEFA 列表接口发现，
    这两块缺口靠自动路径永远填不上；而俱乐部官网赛报是**官方源**，事实就在上面。
    补录不是「编」——每个候选必须带 `source_url`，落进报告里可逐条回查。

    形状（两种都收）：
        {"teams": {"milan": {"candidates": [...]}}}   或   {"milan": [...]}
    每个候选必须有 home / away / date / source_url / finished，缺一个就是**输入错误**
    （退出码 2），不静默补半条。
    """
    if path is None:
        return {}
    if not path.exists():
        raise ResolveInputError(f"补录文件不存在：{path}")
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ResolveInputError(f"补录文件不是 JSON：{exc}") from exc
    table = raw.get("teams") if isinstance(raw, dict) and "teams" in raw else raw
    if not isinstance(table, dict):
        raise ResolveInputError("补录文件顶层必须是球队→候选的对象")
    out: dict[str, list[dict]] = {}
    for key, entry in table.items():
        if key not in keys:
            continue
        cands = entry.get("candidates") if isinstance(entry, dict) else entry
        if not isinstance(cands, list):
            raise ResolveInputError(f"补录 {key}：候选必须是数组")
        cleaned = []
        for c in cands:
            missing = [f for f in ("home", "away", "date", "source_url", "finished")
                       if not c.get(f)]
            if missing:
                raise ResolveInputError(
                    f"补录 {key} 的候选缺 {missing}——补录只收完整事实，不补半条")
            c = dict(c)
            c.setdefault("source_kind", "manual_official")
            c.setdefault("competition_code", None)
            c.setdefault("home_zh", None)
            c.setdefault("away_zh", None)
            c.setdefault("round", None)
            c.setdefault("venue", None)
            c.setdefault("kickoff", None)
            c.setdefault("match_id", None)
            c.setdefault("url", c.get("source_url"))
            cleaned.append(c)
        if cleaned:
            out[key] = cleaned
    return out


class ResolveInputError(Exception):
    """补录文件 / 参数不合法 → 退出码 2（输入错误，不是数据缺口）。"""


def collect(asof: date, keys: list[str], teams: dict, leagues: dict,
            start: date | None = None, end: date | None = None,
            supplement: dict[str, list[dict]] | None = None) -> dict:
    """真抓：各队候选 + 数据面报告。"""
    if start is None or end is None:
        start, end = report_window(asof)
    uefa_cands, uefa_reports = gather_uefa_candidates(start, end)
    per_team: dict = {}
    for key in keys:
        team = teams[key]
        cands: list[dict] = []
        surfaces: list[dict] = []
        gaps: list[str] = []
        incomplete: list[dict] = []
        # 1) UEFA 列表（跨赛事）
        mine = [c for c in uefa_cands if side_for(c, team)]
        cands.extend(mine)
        surfaces.extend(uefa_reports)
        # 2) 本队联赛的既有适配器
        lg_key = team.get("league")
        lg = leagues.get(lg_key) or {}
        if lg.get("fact_source"):
            lg_cands, lg_reports = gather_league_candidates(lg_key, lg, team, asof)
            # ⚠️ **必须按队过滤**：联赛适配器的 URL 有时是**整联赛**的结果面
            #（如 laliga.com/laliga-easports/results），不过滤会把别队的比赛
            # 当成这支队近期的赛程——版面直接写错事实。
            lg_cands = filter_team_candidates(lg_cands, team)
            lg_cands, dropped = split_complete(lg_cands)
            incomplete.extend(dropped)
            cands.extend(lg_cands)
            surfaces.extend(lg_reports)
            limit = lg.get("fixture_surface_limitation")
            if limit:
                gaps.append(f"{lg.get('zh')} 联赛面限制：{limit}")
        # 3) 俱乐部官网兜底
        club_cands, club_reports = gather_club_site_candidates(team, asof)
        club_cands = filter_team_candidates(club_cands, team)
        club_cands, dropped = split_complete(club_cands)
        incomplete.extend(dropped)
        cands.extend(club_cands)
        surfaces.extend(club_reports)
        if club_cands and not any(c.get("finished") for c in club_cands):
            gaps.append("俱乐部官网赛程面只列未赛场次：近期的场次是否已完赛，"
                        "要以联赛 / UEFA 官方接口或官方赛报页为准。")
        if incomplete:
            gaps.append(
                f"{team.get('zh')}：{len(incomplete)} 条赛程候选缺对手名或主队名"
                f"（页面只捞到一方），已剔除、不入版面——"
                + "；".join(f"{c.get('url') or c.get('source_url') or '未知来源'}"
                            for c in incomplete[:3]))
        if not mine and not any(c.get("finished") for c in cands):
            gaps.append("UEFA 列表接口本环境只对 competitionId=1（欧冠）有数据；"
                        "该队近期若有欧联（UEL）场次，此处无法发现——"
                        "欧联 id 需另寻发现路径（俱乐部官网赛程面 / 官方频道视频标题反查）。")
        sup = (supplement or {}).get(key) or []
        if sup:
            cands.extend(sup)
            surfaces.append({
                "kind": "manual_official",
                "url": sup[0].get("source_url"),
                "ok": True,
                "candidates": len(sup),
                "note": "人工补录的官方事实（联赛面 / 欧联发现路径缺失时用）",
            })
            gaps = [g for g in gaps if "UEFA 列表接口" not in g]
        per_team[key] = {"candidates": dedupe_candidates(cands, team),
                         "surfaces": surfaces, "gaps": gaps}
    return per_team


def selftest() -> int:
    """离线回归：读本地夹具（不联网），验周窗口 / 队名匹配 / 选取依据 / 缺口口径。"""
    checks: list[tuple[str, bool, str]] = []

    def check(label: str, ok: bool, detail: str = "") -> None:
        checks.append((label, bool(ok), detail))
        print(f"{'PASS' if ok else 'FAIL'}  {label}{('  ' + detail) if detail else ''}")

    teams, default_lineup, leagues = load_registry_full()

    # 1) 滚动窗口 = asof-120 ~ asof+14（不按自然周对齐）
    asof = date(2026, 11, 7)
    start, end = report_window(asof)
    check("滚动窗口：2026-11-07 → 07-10 ~ 11-21（回溯 120 / 前瞻 14）",
          start == date(2026, 7, 10) and end == date(2026, 11, 21),
          f"{start}~{end}")
    check("ISO 周编号按基准日算", iso_week_label(asof) == "2026-W45", iso_week_label(asof))
    s2, e2 = report_window(date(2026, 11, 2))
    check("换一天出报窗口跟着平移（不对齐周一）",
          s2 == date(2026, 7, 5) and e2 == date(2026, 11, 16), f"{s2}~{e2}")
    check("日期行中文（不用 locale）", cn_date_label(date(2026, 12, 5)) == "2026年12月5日 · 周六",
          cn_date_label(date(2026, 12, 5)))

    # 2) UEFA 列表夹具
    list_fix = FIXTURES / "pages" / "uefa-ucl-md4-list.json"
    if not list_fix.exists():
        check("UEFA 列表夹具存在", False, str(list_fix))
        print()
        print("自检：0/1 通过")
        return 1
    matches = json.loads(list_fix.read_text(encoding="utf-8"))
    cands = uefa_matches_to_candidates(matches, "https://match.uefa.com/v5/matches?...")
    check("列表夹具解析出 18 场", len(cands) == 18, f"{len(cands)} 场")
    barca = next((c for c in cands if c["match_id"] == "2049607"), None)
    check("巴萨那场读数正确（3-0 / 11-03 / MD4）",
          bool(barca) and barca["score"] == "3-0" and barca["date"] == "2026-11-03"
          and barca["round"] == "MD4" and barca["finished"],
          str(barca)[:200])
    check("UEFA 候选带官方比赛页 URL",
          bool(barca) and barca["url"] == "https://www.uefa.com/uefachampionsleague/match/2049607/",
          barca["url"] if barca else "")

    # 3) 队名 / id 匹配
    check("巴萨按 uefa_team_id 认得出（主队）", side_for(barca, teams["barcelona"]) == "home",
          str(side_for(barca, teams["barcelona"])))
    check("利物浦按 id 认得出（客队）",
          side_for(next(c for c in cands if c["match_id"] == "2049620"), teams["liverpool"]) == "away")
    check("多特蒙德按 id 认得出（主队）",
          side_for(next(c for c in cands if c["match_id"] == "2049616"), teams["dortmund"]) == "home")
    check("巴黎按 id 认得出（客队）",
          side_for(next(c for c in cands if c["match_id"] == "2049612"), teams["psg"]) == "away")
    check("AC米兰在欧冠这一周没有场次（认不出 = None，不猜）",
          side_for(barca, teams["milan"]) is None)

    # 3b) 联赛赛程面必须按队过滤——整联赛结果面混进来是真实踩过的坑
    # （laliga 适配器有一面是整联赛 results 面，不过滤就把别队的比赛
    #   当成这支队近期的赛程，版面直接写错事实）。
    league_raw = [
        {"date": "2026-11-29", "home": "RC Deportivo", "away": "FC Barcelona",
         "score": "1-5", "finished": True, "match_id": "14"},
        {"date": "2026-11-29", "home": "Real Sociedad", "away": "Sevilla FC",
         "score": "2-4", "finished": True, "match_id": "14"},
        {"date": "2026-11-28", "home": "Levante UD", "away": "R. Racing Club",
         "score": "1-3", "finished": True, "match_id": "14"},
    ]
    kept = filter_team_candidates(league_raw, teams["barcelona"])
    check("好数据放行：整联赛结果面里本队那场留下",
          len(kept) == 1 and kept[0]["away"] == "FC Barcelona", str(len(kept)))
    check("坏数据必抓：别队的比赛不得混进本队候选",
          all("Barcelona" in (c["home"] + c["away"]) for c in kept)
          and not any("Sevilla" in (c["home"] + c["away"]) for c in kept),
          str([f"{c['home']}—{c['away']}" for c in kept]))
    ok2, bad2 = split_complete(kept)
    check("主客齐全的候选照常入册", len(ok2) == 1 and len(bad2) == 0,
          f"ok={len(ok2)} bad={len(bad2)}")
    ok3, bad3 = split_complete([
        {"home": "FC Barcelona", "away": None, "score": "1-4"},
        {"home": None, "away": "Real Sociedad", "score": "0-1"},
    ])
    check("缺一方的候选一律进残缺桶、不入版面",
          len(ok3) == 0 and len(bad3) == 2, f"ok={len(ok3)} bad={len(bad3)}")

    # 3c) 同一场从两个面拿到 → 合并成一条（不然「近期已完赛 N 场」是假数字）
    two_faces = [
        {"date": "2026-11-29", "home": "RC Deportivo", "away": "FC Barcelona",
         "score": "1-5", "finished": True, "match_id": "14",
         "competition": None, "source_kind": "league_fixtures"},
        {"date": "2026-11-29", "home": "RC Deportivo", "away": "FC Barcelona",
         "score": "1-5", "finished": True, "match_id": "14",
         "competition": "LALIGA EA SPORTS", "kickoff": "2026-11-29T20:00:00Z",
         "source_kind": "club_site"},
        {"date": "2026-11-25", "home": "Sabah", "away": "Barcelona",
         "score": "1-4", "finished": True, "match_id": "2049642",
         "competition": "UEFA Champions League", "source_kind": "uefa_list"},
    ]
    merged = dedupe_candidates(two_faces)
    check("好数据放行：同一场从两面拿到只算一场",
          len(merged) == 2, str(len(merged)))
    check("合并后补齐缺失字段（赛事 / 开球时间）",
          any(m.get("competition") == "LALIGA EA SPORTS"
              and m.get("kickoff") == "2026-11-29T20:00:00Z" for m in merged),
          str(merged))
    check("不同场次不被误并",
          len({(m["date"], m["home"], m["away"]) for m in merged}) == 2,
          str([(m["date"], m["home"], m["away"]) for m in merged]))

    # 3d) 同一场在不同源上**队名写法不同**（实踩：UEFA 侧「Paris - Roma」，
    #     联赛侧「Paris Saint-Germain - AS Roma」）→ 归并键不能是原始队名
    psg = teams["psg"]
    two_spellings = [
        {"date": "2026-11-25", "home": "Paris", "away": "Roma",
         "score": "2-2", "finished": True, "source_kind": "uefa_list"},
        {"date": "2026-11-25", "home": "Paris Saint-Germain", "away": "AS Roma",
         "score": "2-2", "finished": True, "source_kind": "league_fixtures"},
    ]
    m2 = dedupe_candidates(two_spellings, psg)
    check("同场不同写法也算一场（不按原始队名归并）", len(m2) == 1, str(len(m2)))
    check("canon_club：AS Roma 与 Roma 归一后相同",
          canon_club("AS Roma") == canon_club("Roma"),
          f"{canon_club('AS Roma')} vs {canon_club('Roma')}")
    check("canon_club：FC Barcelona 与 Barcelona 归一后相同",
          canon_club("FC Barcelona") == canon_club("Barcelona"),
          f"{canon_club('FC Barcelona')} vs {canon_club('Barcelona')}")

    # 4) 报告组装（纯函数）
    per_team = {
        "barcelona": {"candidates": filter_team_candidates(cands, teams["barcelona"]),
                      "surfaces": [{"kind": "uefa_list", "ok": True}], "gaps": []},
        "liverpool": {"candidates": filter_team_candidates(cands, teams["liverpool"]),
                      "surfaces": [], "gaps": []},
        "milan": {"candidates": [], "surfaces": [{"kind": "uefa_list", "ok": True}],
                  "gaps": ["欧联 id 发现路径缺失"]},
    }
    rep = assemble_report(date(2026, 11, 7), start, end, per_team, teams, leagues,
                          default_lineup)
    check("报告给出窗口起止 + ISO 周 + 日期行",
          rep["window"]["start"] == "2026-07-10" and rep["window"]["end"] == "2026-11-21"
          and rep["window"]["iso_week"] == "2026-W45"
          and rep["window"]["issue_date"] == "2026年11月7日 · 周六",
          str(rep["window"]))
    check("巴萨窗口内 1 场已完赛（欧冠 MD4）",
          rep["teams"]["barcelona"]["finished_count"] == 1
          and rep["teams"]["barcelona"]["selection"]["match_id"] == "2049607",
          str(rep["teams"]["barcelona"]["selection_basis"]))
    check("利物浦窗口内 1 场已完赛（客负 2-3）",
          rep["teams"]["liverpool"]["finished_count"] == 1
          and rep["teams"]["liverpool"]["selection"]["score"] == "3-2")
    check("选取依据写明「窗口内已完赛 N 场 + 取最晚一场」",
          "窗口内已完赛 1 场" in rep["teams"]["barcelona"]["selection_basis"]
          and "最晚" in rep["teams"]["barcelona"]["selection_basis"],
          rep["teams"]["barcelona"]["selection_basis"])
    check("无数据的队伍报 data_gap，不冒充「近期无已完赛」",
          rep["teams"]["milan"]["status"] == "data_gap"
          and "缺口" in rep["teams"]["milan"]["selection_basis"],
          rep["teams"]["milan"]["selection_basis"])
    check("报告默认阵容 = 5 大联赛各 1 队",
          set(default_lineup) == {"seriea", "laliga", "premierleague", "bundesliga", "ligue1"}
          and "inter" not in default_lineup.values(),
          str(default_lineup))

    # 5) 多场 → 取最晚一场，其余进 alternatives
    multi = {
        "barcelona": {
            "candidates": filter_team_candidates([
                dict(barca, match_id="A", kickoff="2026-11-02T20:00:00Z"),
                dict(barca, match_id="B", kickoff="2026-11-06T20:00:00Z"),
            ], teams["barcelona"]),
            "surfaces": [], "gaps": [],
        }
    }
    rep2 = assemble_report(date(2026, 11, 7), start, end, multi, teams, leagues, default_lineup)
    check("多场：取最晚开球的一场",
          rep2["teams"]["barcelona"]["selection"]["match_id"] == "B",
          str(rep2["teams"]["barcelona"]["selection"]["match_id"]))
    check("更早开球的那场进 alternatives 并写明原因",
          len(rep2["teams"]["barcelona"]["alternatives"]) == 1
          and rep2["teams"]["barcelona"]["alternatives"][0]["why_not"] == "比头条更早开球")

    # 5b) **跨周不截断**（本次改动的核心理由）：周一/周二出报时，上一周踢完的那场
    #     在旧口径里会被自然周切掉——现在必须照常选出来。
    across = {
        "barcelona": {
            "candidates": filter_team_candidates([
                dict(barca, match_id="OLD", date="2026-10-28", kickoff=None),
                dict(barca, match_id="PREV", date="2026-11-06", kickoff=None),
            ], teams["barcelona"]),
            "surfaces": [], "gaps": [],
        }
    }
    rep_across = assemble_report(date(2026, 11, 9), *report_window(date(2026, 11, 9)),
                                 across, teams, leagues, default_lineup)
    check("跨周：上周五（11-06）那场照常当头条，不被周一截断",
          rep_across["teams"]["barcelona"]["selection"]["match_id"] == "PREV",
          str(rep_across["teams"]["barcelona"]["selection"]["match_id"]))
    check("跨周：recent 按时间倒序，最老的排最后",
          [m["match_id"] for m in rep_across["teams"]["barcelona"]["recent"]]
          == ["PREV", "OLD"],
          str([m["match_id"] for m in rep_across["teams"]["barcelona"]["recent"]]))

    # 5c) 反向验证：日期晚于 asof 的「已完赛」不许当头条（赛程面错标 / 未来场次）
    future = {
        "barcelona": {
            "candidates": filter_team_candidates([
                dict(barca, match_id="PAST", date="2026-11-03", kickoff=None),
                dict(barca, match_id="FUTURE", date="2026-11-10", kickoff=None),
            ], teams["barcelona"]),
            "surfaces": [], "gaps": [],
        }
    }
    rep_future = assemble_report(date(2026, 11, 7), *report_window(date(2026, 11, 7)),
                                 future, teams, leagues, default_lineup)
    check("asof 之后标成已完赛的场次不进头条（头条仍是 11-03）",
          rep_future["teams"]["barcelona"]["selection"]["match_id"] == "PAST",
          str(rep_future["teams"]["barcelona"]["selection"]["match_id"]))

    # 5d) 反向验证：早于回溯窗口的候选被剔除（窗口是抓取范围，不是无限回溯）
    old_one = {
        "barcelona": {
            "candidates": filter_team_candidates([
                dict(barca, match_id="TOO_OLD", date="2026-07-01", kickoff=None),
            ], teams["barcelona"]),
            # surfaces 给了东西 = 数据面答过话，所以结论是「窗口内没有」而不是「没取到」
            "surfaces": [{"kind": "uefa_list", "ok": True}], "gaps": [],
        }
    }
    rep_old = assemble_report(date(2026, 11, 7), *report_window(date(2026, 11, 7)),
                              old_one, teams, leagues, default_lineup)
    check("早于回溯窗口的场次不算（no_finished，不冒充已选）",
          rep_old["teams"]["barcelona"]["status"] == "no_finished"
          and rep_old["teams"]["barcelona"]["selection"] is None,
          rep_old["teams"]["barcelona"]["status"])

    # 5d2) 赛程面没刷新：日期已过却没比分的候选 → 记缺口，但不冒充已完赛
    stale_one = {
        "barcelona": {
            "candidates": filter_team_candidates([
                dict(barca, match_id="DONE", date="2026-11-03", kickoff=None),
                {"date": "2026-11-05", "home": "Barcelona", "away": "Sevilla",
                 "score": None, "finished": False, "competition": "LaLiga"},
            ], teams["barcelona"]),
            "surfaces": [{"kind": "league_fixtures", "ok": True}], "gaps": [],
        }
    }
    rep_stale = assemble_report(date(2026, 11, 7), *report_window(date(2026, 11, 7)),
                                stale_one, teams, leagues, default_lineup)
    st_team = rep_stale["teams"]["barcelona"]
    check("过期未赛候选：头条仍是已完赛那场（不拿未赛充数）",
          st_team["selection"]["match_id"] == "DONE",
          str(st_team["selection"] and st_team["selection"].get("match_id")))
    check("过期未赛候选：记进 gaps（赛程面没刷新，需人工核对）",
          any("已过日期" in g for g in st_team["gaps"]), str(st_team["gaps"]))

    # 5e) recent 上限可配
    many = {
        "barcelona": {
            "candidates": filter_team_candidates([
                dict(barca, match_id=f"M{i}", date=f"2026-11-0{i}", kickoff=None)
                for i in range(1, 6)
            ], teams["barcelona"]),
            "surfaces": [], "gaps": [],
        }
    }
    rep_many = assemble_report(date(2026, 11, 7), *report_window(date(2026, 11, 7)),
                               many, teams, leagues, default_lineup, recent_limit=2)
    check("recent 条数按 --recent 截断（要 2 条给 2 条）",
          len(rep_many["teams"]["barcelona"]["recent"]) == 2,
          str(len(rep_many["teams"]["barcelona"]["recent"])))
    check("recent 第 1 条 = 头条",
          rep_many["teams"]["barcelona"]["recent"][0]["match_id"]
          == rep_many["teams"]["barcelona"]["selection"]["match_id"])

    # 6) 俱乐部官网兜底：Next Games 块
    club_fix = FIXTURES / "pages" / "acmilan-schedule-next-games.md"
    if not club_fix.exists():
        # 缺夹具必须算 FAIL，不许静默不跑——否则少跑 4 条，末行仍报「自检：N/N 通过」，
        # 覆盖度丢了却看不出来。
        check("俱乐部赛程夹具存在", False, str(club_fix))
    else:
        club = parse_next_games_block(club_fix.read_text(encoding="utf-8"), date(2026, 11, 7))
        check("俱乐部官网赛程块解析出一场", len(club) == 1, str(len(club)))
        if club:
            c = club[0]
            check("俱乐部赛程：日期 2026-11-08 / 对阵 Genoa vs AC Milan / 15:00 / MD11",
                  c["date"] == "2026-11-08" and c["home"] == "Genoa" and c["away"] == "AC Milan"
                  and c["kickoff"] == "15:00" and "Matchday 11" in (c["competition"] or ""),
                  str(c)[:220])
            check("俱乐部赛程块 = 未赛场次（finished=False）", c["finished"] is False)
            check("俱乐部赛程场次能挂到 AC米兰（按名匹配）",
                  side_for(c, teams["milan"]) in ("home", "away"),
                  str(side_for(c, teams["milan"])))

    # 6b) 补录（--supplement）：只收带 source_url 的完整事实，缺一个就是输入错误
    import tempfile as _tf
    with _tf.TemporaryDirectory() as td:
        ok_file = Path(td) / "ok.json"
        ok_file.write_text(json.dumps({"teams": {"milan": {"candidates": [{
            "date": "2026-11-30", "home": "Cagliari", "away": "AC Milan",
            "score": "0-2", "competition": "Serie A", "round": "Matchday 13",
            "finished": True,
            "source_url": "https://www.acmilan.com/en/news/articles/x"}]}}},
            ensure_ascii=False), encoding="utf-8")
        sup = load_supplement(ok_file, ["milan"])
        check("补录：好数据放行（1 条 / 默认 source_kind=manual_official）",
              len(sup.get("milan", [])) == 1
              and sup["milan"][0]["source_kind"] == "manual_official",
              str(sup)[:160])

        bad_file = Path(td) / "bad.json"
        bad_file.write_text(json.dumps({"milan": [{
            "date": "2026-11-30", "home": "Cagliari", "away": "AC Milan",
            "score": "0-2", "finished": True}]}, ensure_ascii=False), encoding="utf-8")
        try:
            load_supplement(bad_file, ["milan"])
            check("补录缺 source_url 必须报输入错误", False, "没抛异常")
        except ResolveInputError:
            check("补录缺 source_url 必须报输入错误", True)

        other = load_supplement(ok_file, ["psg"])
        check("补录只认目标队（别的队的条目忽略）", other == {}, str(other))

    # 7) 短日期解析
    check("短日期 'Sun. Nov 8th' → 2026-11-08",
          parse_short_date("Sun. Nov 8th", date(2026, 11, 7)) == "2026-11-08",
          str(parse_short_date("Sun. Nov 8th", date(2026, 11, 7))))

    bad = sum(1 for _, ok, _ in checks if not ok)
    print()
    print(f"自检：{len(checks) - bad}/{len(checks)} 通过")
    return 1 if bad else 0


# ---------------------------------------------------------------- CLI


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(
        description="league-weekly-report「最近一场已完赛」解析器（滚动窗口，不按自然周截断）")
    ap.add_argument("--asof", help="基准日 YYYY-MM-DD（默认今天）")
    ap.add_argument("--teams", help="逗号分隔的球队 key（默认 = teams.json 的 default_lineup）")
    ap.add_argument("--recent", type=int, default=RECENT_LIMIT,
                    help=f"近期赛果列几场（默认 {RECENT_LIMIT}）")
    ap.add_argument("--lookback-days", type=int, default=LOOKBACK_DAYS,
                    help=f"回溯窗口天数（默认 {LOOKBACK_DAYS}）")
    ap.add_argument("--forward-days", type=int, default=FORWARD_DAYS,
                    help=f"前瞻窗口天数，只用于赛程卡（默认 {FORWARD_DAYS}）")
    ap.add_argument("--supplement",
                    help="人工补录的官方事实 JSON（意甲面 / 欧联发现路径缺失时用）")
    ap.add_argument("--out", help="报告输出路径（默认打到 stdout）")
    ap.add_argument("--selftest", action="store_true", help="离线跑夹具（不联网）")
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    teams, default_lineup, leagues = load_registry_full()
    asof = date.fromisoformat(args.asof) if args.asof else date.today()

    if args.teams:
        keys = [k.strip() for k in args.teams.split(",") if k.strip()]
        unknown = [k for k in keys if k not in teams]
        if unknown:
            print(json.dumps({"error": f"未知球队 {unknown}；可选：{', '.join(sorted(teams))}"},
                             ensure_ascii=False, indent=2))
            return 2
    else:
        keys = sorted(set(default_lineup.values()))

    if args.recent < 1 or args.lookback_days < 1 or args.forward_days < 0:
        print("--recent ≥ 1、--lookback-days ≥ 1、--forward-days ≥ 0", file=sys.stderr)
        return 2

    try:
        supplement = load_supplement(Path(args.supplement) if args.supplement else None, keys)
    except ResolveInputError as exc:
        print(f"补录文件不合法：{exc}", file=sys.stderr)
        return 2

    start, end = report_window(asof, args.lookback_days, args.forward_days)
    per_team = collect(asof, keys, teams, leagues, start, end, supplement)
    report = assemble_report(asof, start, end, per_team, teams, leagues, default_lineup,
                             recent_limit=args.recent,
                             lookback_days=args.lookback_days,
                             forward_days=args.forward_days)
    text = json.dumps(report, ensure_ascii=False, indent=2)
    if args.out:
        Path(args.out).write_text(text + "\n", encoding="utf-8")
        print(f"报告 → {args.out}")
    else:
        print(text)
    return 1 if any(t["status"] == "data_gap" for t in report["teams"].values()) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
