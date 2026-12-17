#!/usr/bin/env python3
"""build_report.py — 把三类事实源组装成**6 页版面数据模型**（report.json）。

一份周报 = 5 个队页 + 1 个联赛排名页。本脚本是**纯组装**：读事实、拼结构、
标缺口，**不联网、不编内容**。

三份输入：

| 输入 | 来自 | 供给什么 |
|---|---|---|
| `week.json` | `resolve_week.py` | 截至基准日的**最近一场已完赛** + 近期 N 场（日期 / 对阵 / 比分 / 赛事 / 来源） |
| `standings.json` | `standings.py` | 五联赛积分榜（名次 / 积分 / 场次 / 来源 / 降级标记） |
| `teams.json` + `leagues.json` | 注册表 | 队名 / 队色 / 报头 / 联赛标签 |

产出的 `report.json` 形状：

```
{
  "window": {"asof": "...", "start": "...", "end": "...", "label": "截至 12.05", "issue_date": "..."},
  "pages": [
    {"kind": "team", "page_no": 1, "team": "milan", "bg": "#FB090B", ...},
    ...
    {"kind": "standings", "page_no": 6, "leagues": [...]}
  ],
  "gaps": [...],
  "sources": [...]
}
```

**缺口是数据，不是失败**：某队近期无已完赛、某联赛积分榜降级——都写进
`gaps` 与页面的 `degraded` 标记，**不许用占位数字假装有**。

用法：
    python3 scripts/build_report.py --week week.json --standings standings.json \\
        --out report.json
    python3 scripts/build_report.py --selftest
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

sys.path.insert(0, str(HERE))
from uefa_facts import clean_placeholder  # noqa: E402 —— 占位串不进版面


class ReportError(Exception):
    """输入契约不满足 → 退出码 2。"""


# ---------------------------------------------------------------- 输入


def load_json(path: Path) -> dict:
    if not path.exists():
        raise ReportError(f"文件不存在：{path}")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ReportError(f"JSON 读不动：{path}（{exc}）") from exc


def load_registry() -> tuple[dict, dict, dict]:
    with (ROOT / "assets" / "teams.json").open(encoding="utf-8") as fh:
        raw = json.load(fh)
    with (ROOT / "assets" / "leagues.json").open(encoding="utf-8") as fh:
        leagues = json.load(fh)
    return raw, raw.get("teams", {}), leagues.get("leagues", {})


# ---------------------------------------------------------------- 队名匹配


def _norm(text: str) -> str:
    """归一：只留字母数字与中文。"""
    return re.sub(r"[^0-9a-zA-Z一-鿿]+", "", text or "").lower()


def match_team(name: str, team: dict) -> bool:
    """这个名字是不是这支队。

    认三种写法：注册表的 `en` / `club_slug` / `name_aliases`（归一后相等），
    以及 `zh` 原样相等。**认不出就不认**——不猜。
    """
    target = _norm(name)
    if not target:
        return False
    if team.get("zh") and name == team["zh"]:
        return True
    candidates = [team.get("en"), team.get("club_slug")]
    candidates += list(team.get("name_aliases") or [])
    for cand in candidates:
        if cand and _norm(cand) == target:
            return True
    return False


def find_team_row(rows: list[dict], team: dict) -> dict | None:
    """在积分榜里找到这支队的那一行。"""
    for row in rows:
        if match_team(row.get("team", ""), team):
            return row
    return None


# ---------------------------------------------------------------- 文字


WEEKDAY_ZH = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]


def parse_iso_date(text: str) -> date | None:
    try:
        return date.fromisoformat(text[:10])
    except (ValueError, TypeError):
        return None


def fmt_md(d: date) -> str:
    """`11.26`（参考图的写法：月.日）。"""
    return f"{d.month}.{d.day}"


def fmt_md_range(start: date, end: date) -> str:
    """`11.23 — 11.30`（参考图黑色信息条左段）。"""
    return f"{fmt_md(start)} — {fmt_md(end)}"


def fmt_weekday(d: date) -> str:
    return WEEKDAY_ZH[d.weekday()]


def fmt_issue_date(d: date) -> str:
    """`2026年11月30日 · 星期一`（参考图顶栏左段）。"""
    return f"{d.year}年{d.month}月{d.day}日 · {fmt_weekday(d)}"


def fmt_kickoff(raw) -> str | None:
    """开球时间统一成 `20:45`：UEFA 侧给的是 ISO 时刻（`2026-12-09T20:00:00Z`），
    直接印进 40px 的比分位会变成一串日期——赛程卡那一格要的是钟点。"""
    if not raw:
        return None
    text = str(raw).strip()
    m = re.search(r"T(\d{2}:\d{2})", text)
    if m:
        return m.group(1)
    m = re.match(r"^(\d{1,2}:\d{2})", text)
    return m.group(1) if m else None


def score_of(match: dict) -> tuple[int | None, int | None]:
    """从 `2-4` 形态的比分里拆出两数。"""
    raw = (match.get("score") or "").strip()
    m = re.match(r"^(\d{1,2})\s*-\s*(\d{1,2})$", raw)
    if not m:
        return None, None
    return int(m.group(1)), int(m.group(2))


def team_side(match: dict, team: dict) -> str | None:
    """这支队在这场里是主还是客。认不出返回 None。"""
    if match_team(match.get("home", ""), team):
        return "home"
    if match_team(match.get("away", ""), team):
        return "away"
    return None


def result_label(match: dict, team: dict) -> str | None:
    """结果标签：`胜` / `平` / `负`。认不出比分或主客就返回 None。"""
    side = team_side(match, team)
    if side is None:
        return None
    hg, ag = score_of(match)
    if hg is None or ag is None:
        return None
    mine, theirs = (hg, ag) if side == "home" else (ag, hg)
    if mine > theirs:
        return "胜"
    if mine == theirs:
        return "平"
    return "负"


def result_phrase(match: dict, team: dict) -> str | None:
    """`主胜` / `客负` / `主平`——从这支队角度看。"""
    side = team_side(match, team)
    res = result_label(match, team)
    if side is None or res is None:
        return None
    return {"home": "主", "away": "客"}[side] + res


def _record(recent: list[dict]) -> str:
    """`2 胜 1 平` / `1 胜 2 负`——按**已列出的**近期场次统计。

    没有比分或认不出主客的场次不计入（宁可少算一场，也不把未知当平局）。"""
    w = sum(1 for m in recent if m.get("result") == "胜")
    d = sum(1 for m in recent if m.get("result") == "平")
    l = sum(1 for m in recent if m.get("result") == "负")
    parts = []
    if w:
        parts.append(f"{w} 胜")
    if d:
        parts.append(f"{d} 平")
    if l:
        parts.append(f"{l} 负")
    return " ".join(parts) if parts else "赛果待核"


def neighborhood(rows: list[dict], target_row: dict | None, span: int = 5) -> list[dict]:
    """目标队名次**附近**的几行（默认 5 行：上一行 + 自己 + 下面几行）。

    参考图右侧是一整块官方比赛照；本版不抓官方照片（版权 + 可复现性），
    那一块改成「官方积分榜切片」——目标队高亮，前后各带几行，全是事实。

    取不满 5 行时往前挪（榜首就取前 5 名），保证右档高度稳定。
    """
    if not target_row:
        return []
    try:
        pos = int(target_row.get("pos"))
    except (TypeError, ValueError):
        return []
    ordered = []
    for row in rows:
        try:
            ordered.append((int(row.get("pos")), row))
        except (TypeError, ValueError):
            continue
    ordered.sort(key=lambda t: t[0])
    idx = next((i for i, (_p, row) in enumerate(ordered) if row is target_row), None)
    if idx is None:
        return []
    total = len(ordered)
    lo = max(0, idx - 2)
    hi = min(total - 1, lo + span - 1)
    lo = max(0, hi - span + 1)
    return [row for _p, row in ordered[lo:hi + 1]]


# ---------------------------------------------------------------- 队页组装


def build_team_page(page_no: int, key: str, team: dict, league: dict,
                    week_team: dict, standings_league: dict | None,
                    window: dict) -> tuple[dict, list[str]]:
    """组装一个队页。返回 (页面数据, 缺口列表)。"""
    gaps: list[str] = []
    page_meta = team.get("page") or {}
    brand = team.get("brand") or {}
    # ⚠️ 真实踩过的坑：这一行必须在下面的 recent_matches 循环之前赋值。
    # 该循环里 `c.get("competition") or league_zh` 只要某场 competition 字段
    # 为空就会求值到 league_zh——Python 一旦在函数体里任何位置给某个名字赋值，
    # 它整个函数内都是局部变量；原来 league_zh 的赋值语句写在循环后面几十行，
    # 这种情况下会直接 UnboundLocalError，而不是什么都不做或留白。
    league_zh = league.get("zh") or ""

    # --- 最近一场（头条）---
    selection = week_team.get("selection")
    matches: list[dict] = []
    # ⚠️ 「近期没比赛」与「最近一场没取到」是**两件事**，版面不能混写：
    #   前者是事实（这周确实没踢），后者是缺口（官方面抓不动）。
    # 混写的后果很具体：大字写「近期无已完赛」、正文写「最近一场赛果未取到」，
    # 同一页自相矛盾——读者会以为这周真没比赛，而真相是数据没拿到。
    unavailable = (week_team.get("status") == "data_gap")
    if selection:
        matches = [selection]
    else:
        # 版面上写**人话**，不写机器状态码（`status=data_gap` 是给机器看的）
        if unavailable:
            gaps.append(f"{team.get('zh')}：最近一场赛果未取到——官方赛程面本轮抓不动，"
                        "本页留白，不填占位数字")
        else:
            gaps.append(f"{team.get('zh')}：近期没有已完赛比赛")

    # 赛程面没刷新（日期已过却没比分）——补录/核对提示要上页面，不能只留在数据包里
    for g in (week_team.get("gaps") or []):
        if "已过日期" in g:
            gaps.append(g)

    # --- 联赛名次 ---
    league_row = None
    degraded = False
    source_note = ""
    slice_rows: list[dict] = []
    if standings_league:
        rows = standings_league.get("rows", [])
        league_row = find_team_row(rows, team)
        degraded = bool(standings_league.get("degraded"))
        source_note = standings_league.get("source_kind", "")
        if not league_row:
            gaps.append(f"{team.get('zh')}：积分榜里没找到这支队")
        slice_rows = neighborhood(rows, league_row)
        slice_rows = [dict(r, is_target=(r is league_row)) for r in slice_rows]
    else:
        gaps.append(f"{team.get('zh')}：该联赛积分榜未取到")

    # --- 赛程卡（参考图底部三列：一张已完赛 + 两张未赛）---
    # ⚠️ 这里**再按队过滤一次**：resolve_week 已经滤过，但版面是最终事实出口，
    # 手上这份 week.json 可能是手工拼的——别队的比赛不许进本页。
    fixtures: list[dict] = []
    upcoming: list[dict] = []
    for cand in week_team.get("candidates", []):
        if team_side(cand, team) is None:
            continue                       # 不是本队的比赛 → 不入版面
        if cand.get("finished"):
            continue
        if not ((cand.get("home") or "").strip() and (cand.get("away") or "").strip()):
            continue                       # 缺一方的残缺场次 → 不入版面
        du = parse_iso_date(cand.get("date") or "")
        upcoming.append({
            "kind": "upcoming",
            "date": cand.get("date"),
            # 与已完赛卡同一个日期写法（11.29 周日），不许一边 ISO 一边中文
            "date_label": (f"{fmt_md(du)} {fmt_weekday(du)}" if du
                           else (cand.get("date") or "")),
            "competition": cand.get("competition"),
            "round": cand.get("round"),
            "home": cand.get("home"),
            "away": cand.get("away"),
            "kickoff": fmt_kickoff(cand.get("kickoff")),
            "result": None,
            "side": team_side(cand, team),
            "venue": cand.get("venue"),
        })
    upcoming = upcoming[:2]

    finished_cards = []
    for m in matches:
        d = parse_iso_date(m.get("date") or "")
        finished_cards.append({
            "kind": "finished",
            "date": m.get("date"),
            "date_label": (f"{fmt_md(d)} {fmt_weekday(d)}" if d else (m.get("date") or "")),
            "competition": m.get("competition"),
            "round": m.get("round"),
            "home": m.get("home"),
            "away": m.get("away"),
            "score": m.get("score"),
            "result": result_label(m, team),
            "side": team_side(m, team),
            "venue": clean_placeholder(m.get("venue")),
            "source": m.get("source_url") or m.get("source"),
        })

    # --- 近期赛果（版面左侧「近期赛果」逐场列）---
    # 口径：最近 N 场已完赛（`resolve_week.py` 的 recent），**不是**自然周内的全部场次。
    # 包是手工拼的（没有 recent 字段）时，从候选里按日期倒序兜底，仍然只取 N 场。
    recent_src = week_team.get("recent")
    if not isinstance(recent_src, list) or not recent_src:
        recent_src = sorted(
            [c for c in week_team.get("candidates", [])
             if c.get("finished") and team_side(c, team)],
            key=lambda c: (c.get("date") or "", c.get("kickoff") or ""),
            reverse=True)[:3]
    recent_matches: list[dict] = []
    for c in recent_src:
        if not c.get("finished"):
            continue
        if team_side(c, team) is None:
            continue
        if not ((c.get("home") or "").strip() and (c.get("away") or "").strip()):
            continue
        d = parse_iso_date(c.get("date") or "")
        recent_matches.append({
            "date": c.get("date"),
            "date_label": (f"{fmt_md(d)} {fmt_weekday(d)}" if d else (c.get("date") or "")),
            "competition": (c.get("competition") or league_zh),
            "matchup": f"{c.get('home')} — {c.get('away')}",
            "score": c.get("score"),
            "venue": clean_placeholder(c.get("venue")),
            "result": result_label(c, team),
            "result_phrase": result_phrase(c, team),
        })
    record = _record(recent_matches)

    # --- 名次条（参考图黑色信息条右两段）---
    league_pos = None
    league_pts = None
    league_pl = None
    if league_row:
        league_pos = league_row.get("pos")
        league_pts = league_row.get("pts")
        league_pl = league_row.get("pl")

    m0 = matches[0] if matches else None
    matchup = ""
    if m0:
        matchup = f"{m0.get('home')} — {m0.get('away')}"
    date_label = finished_cards[0]["date_label"] if finished_cards else ""
    phrase = result_phrase(m0, team) if m0 else None
    # 赛事名：赛程面没给赛事列时（西甲联赛总表那一列是主裁姓名），退到联赛中文名——
    # **这是事实**（这场比赛来自该联赛的官方面），不是编的赛事名。
    competition = ((m0.get("competition") if m0 else None) or league_zh)
    if finished_cards and not finished_cards[0].get("competition"):
        finished_cards[0]["competition"] = competition

    # --- 头条三件套：比分 / 对阵 / 图注 ---
    # 参考图的大字是引语；本版没有官方原话（不编），用**比分**当大字中心，
    # 下面跟一行图注——每个字都是事实。
    headline = {
        "competition": competition,
        "round": (m0.get("round") if m0 else None),
        "score": (m0.get("score") if m0 else None),
        "result": (finished_cards[0]["result"] if finished_cards else None),
        "result_phrase": phrase,
        "matchup": matchup,
        "date_label": date_label,
        "has_match": bool(m0),
        # 数据缺口（不是「这周没比赛」）——版面大字与正文据此分两套措辞
        "unavailable": unavailable,
    }
    caption = ""
    if m0:
        bits = [b for b in (date_label, competition, m0.get("venue")) if b]
        caption = "｜".join(bits)
        if matchup and m0.get("score"):
            caption += f"｜{m0.get('home')} {m0.get('score')} {m0.get('away')}"

    # --- 正文段（事实陈述，不写评论）---
    pos_txt = (f"{league_zh}第 {league_pos} 名" if league_pos is not None
               else f"{league_zh}名次未取到")
    pos_short = (f"暂列第 {league_pos} 名" if league_pos is not None
                  else "名次未取到")
    pts_txt = f"，{league_pts} 分（{league_pl} 场）" if league_pts is not None else ""
    total = (standings_league or {}).get("rows") or []
    total_txt = f"{len(total)} 队参赛的" if total else ""
    asof_txt = window.get("label") or "截至本期"
    if m0:
        body = (f"{asof_txt}，{total_txt}{league_zh}中，{team.get('zh')}{pos_short}"
                f"{pts_txt}。近 {len(recent_matches)} 场 {record}；最近一场 {date_label} "
                f"{m0.get('home')} {m0.get('score')} {m0.get('away')}。")
    elif unavailable:
        body = (f"{asof_txt}，{total_txt}{league_zh}中，{team.get('zh')}{pos_short}"
                f"{pts_txt}。最近一场赛果未取到——版面留白，不填占位数字。")
    else:
        body = (f"{asof_txt}，{total_txt}{league_zh}中，{team.get('zh')}{pos_short}"
                f"{pts_txt}。近期没有已完赛比赛。")

    # --- 一句话摘要（供别的队页「翻页看点」引用）---
    teaser_bits = [pos_txt]
    if league_pts is not None:
        teaser_bits.append(f"{league_pts} 分")
    if m0 and m0.get("score"):
        teaser_bits.append(f"{m0.get('home')} {m0.get('score')} {m0.get('away')}")
    teaser = "｜".join(teaser_bits)

    # --- 选取说明 + 来源清单（版面底部的引语带与来源栏）---
    finished_count = week_team.get("finished_count")
    if m0:
        # 只报「取的是哪一场」。不要再挂「更早 N 场见近期赛果」——那句话在窄栏里
        # 会把金句条撑成两行，底部赛程卡再把整栏顶上去，最后压住「翻页看点」。
        selection_note = f"最近一场已完赛（{date_label}）"
    elif unavailable:
        selection_note = "最近一场无可刊的官方赛果——数据缺口见下方缺口栏"
    else:
        selection_note = "近期没有已完赛比赛"
    sources: list[dict] = []
    if m0:
        u = m0.get("source_url") or m0.get("source")
        if u:
            sources.append({"kind": "match", "url": u})
    if standings_league and standings_league.get("source_url"):
        sources.append({"kind": "standings", "url": standings_league["source_url"]})

    page = {
        "kind": "team",
        "page_no": page_no,
        "team": key,
        "team_zh": team.get("zh"),
        "team_en": team.get("en"),
        "league": team.get("league"),
        "league_zh": league_zh,
        "bg": brand.get("primary") or "#FFFFFF",
        "fg": brand.get("accent") or "#FFFFFF",
        "accent": brand.get("secondary") or "#000000",
        "masthead_zh": page_meta.get("masthead_zh") or f"{team.get('zh')}周报",
        "masthead_en": page_meta.get("masthead_en") or f"{team.get('en')} Weekly",
        "city_line": page_meta.get("city_line") or "",
        "badge_note": page_meta.get("badge_note") or "",
        "window_label": window["label"],
        "asof_iso": window.get("asof") or "",
        "issue_date": window["issue_date"],
        "headline": headline,
        "caption": caption,
        "body": body,
        "teaser": teaser,
        "selection_note": selection_note,
        "sources": sources,
        "league_pos": league_pos,
        "league_pts": league_pts,
        "league_pl": league_pl,
        "finished_count": week_team.get("finished_count"),
        "scheduled_count": week_team.get("scheduled_count"),
        "recent_record": record,
        "league_degraded": degraded,
        "league_source_kind": source_note,
        "standings_slice": slice_rows,
        "recent_matches": recent_matches,
        "fixtures": finished_cards + upcoming,
        "degraded": bool(degraded) or not league_row or not selection,
        "gaps": list(gaps),
    }
    return page, gaps


def build_standings_page(page_no: int, standings: dict, leagues: dict,
                          teams: dict, default_lineup: dict,
                          team_pages: list[dict] | None = None) -> tuple[dict, list[str]]:
    """第 6 页：五联赛周排名。

    **列全表**（不是只留前 5 名）：这一页就是「五联赛排名表」——留 20 行才填得满
    版面，也才是能拿去用的排名表。目标队那一行高亮。
    """
    gaps: list[str] = []
    blocks: list[dict] = []
    order = ["seriea", "laliga", "premierleague", "bundesliga", "ligue1"]
    teaser_by_league = {p.get("league"): p for p in (team_pages or [])}
    for lg_key in order:
        lg = leagues.get(lg_key, {})
        data = standings.get("leagues", {}).get(lg_key)
        target_key = default_lineup.get(lg_key)
        target = teams.get(target_key, {}) if target_key else {}
        if not data:
            gaps.append(f"{lg.get('zh', lg_key)}：积分榜未取到")
            blocks.append({
                "league": lg_key,
                "league_zh": lg.get("zh") or lg_key,
                "rows": [],
                "target_team": target.get("zh"),
                "degraded": True,
                "source_kind": "missing",
                "source_url": None,
                "note": "该联赛积分榜本轮未取到——本页留白，不填占位数字。",
            })
            continue
        rows = data.get("rows", [])
        target_row = find_team_row(rows, target)
        # 目标队**显式标记**——版面拿它高亮。别拿中文队名去比英文行名：比不上，
        # 高亮就悄悄丢了（2026-12-01 实踩：第 6 页五列一个都没高亮）。
        rows = [dict(r, is_target=(r is target_row)) for r in rows]
        tp = teaser_by_league.get(lg_key, {})
        blocks.append({
            "league": lg_key,
            "league_zh": lg.get("zh") or lg_key,
            "rows": rows,
            "target_team": target.get("zh"),
            "target_pos": (target_row or {}).get("pos"),
            "target_pts": (target_row or {}).get("pts"),
            "target_teaser": tp.get("teaser"),
            "degraded": bool(data.get("degraded")),
            "source_kind": data.get("source_kind"),
            "source_url": data.get("source_url"),
            "degraded_reason": data.get("degraded_reason"),
        })
    summary = [{
        "league": b["league"],
        "league_zh": b["league_zh"],
        "team": b.get("target_team"),
        "pos": b.get("target_pos"),
        "pts": b.get("target_pts"),
        "teaser": b.get("target_teaser"),
        "degraded": bool(b.get("degraded")),
    } for b in blocks]
    deg_leagues = [b["league_zh"] for b in blocks if b.get("degraded")]
    teaser = "五联赛最新积分榜"
    if deg_leagues:
        teaser += "｜" + "、".join(deg_leagues) + "为降级源"
    return {
        "kind": "standings",
        "page_no": page_no,
        "masthead_zh": "五联赛周排名",
        "masthead_en": "Five Leagues Weekly Table",
        "bg": "#1A1A1A",
        "fg": "#F6F3EC",
        "accent": "#C8102E",
        "window_label": None,
        "blocks": blocks,
        "summary": summary,
        "teaser": teaser,
        "degraded": any(b["degraded"] for b in blocks),
        "gaps": list(gaps),
    }, gaps


# ---------------------------------------------------------------- 主流程


def build(week: dict, standings: dict, raw_teams: dict, teams: dict,
          leagues: dict) -> dict:
    """组装整份周报（**纯函数**：不联网，可离线自检）。"""
    default_lineup = raw_teams.get("default_lineup", {})
    win = week.get("window") or {}
    start = parse_iso_date(win.get("start") or "")
    end = parse_iso_date(win.get("end") or "")
    asof = parse_iso_date(win.get("asof") or "")
    if start is None or end is None or asof is None:
        raise ReportError(
            "事实包缺 window.asof / window.start / window.end"
            "（旧的「自然周」格式已废弃，重新跑 resolve_week.py）")
    window_meta = {
        "asof": asof.isoformat(),
        "start": start.isoformat(),
        "end": end.isoformat(),
        "label": win.get("label") or f"截至 {asof.month:02d}.{asof.day:02d}",
        "issue_date": win.get("issue_date") or fmt_issue_date(asof),
        "iso_week": win.get("iso_week") or "",
        "lookback_days": win.get("lookback_days"),
        "forward_days": win.get("forward_days"),
    }

    # 队页顺序 = 默认阵容的联赛顺序（意甲 → 西甲 → 英超 → 德甲 → 法甲）
    order = [k for k in ("seriea", "laliga", "premierleague", "bundesliga", "ligue1")
             if k in default_lineup]
    pages: list[dict] = []
    all_gaps: list[str] = []
    sources: list[dict] = []
    for i, lg_key in enumerate(order, start=1):
        team_key = default_lineup[lg_key]
        team = teams.get(team_key, {})
        if not team:
            all_gaps.append(f"默认阵容指向的队伍 key 不存在：{team_key}")
            continue
        week_team = (week.get("teams") or {}).get(team_key, {})
        st = standings.get("leagues", {}).get(lg_key)
        page, gaps = build_team_page(i, team_key, team, leagues.get(lg_key, {}),
                                     week_team, st, window_meta)
        pages.append(page)
        all_gaps.extend(gaps)
        # 数据面缺口的具体原因（为什么抓不到）也进总表——版面上只留一句人话，
        # 细节在数据包里，别丢。
        for g in (week_team.get("gaps") or []):
            note = g if g.startswith(f"{team.get('zh')}：") else f"{team.get('zh')}：{g}"
            # 页面缺口（build_team_page 已收）与数据面缺口可能同一条，别记两遍
            if note not in all_gaps:
                all_gaps.append(note)
        if st:
            sources.append({
                "page_no": i, "kind": "standings", "league": lg_key,
                "source_url": st.get("source_url"),
                "source_kind": st.get("source_kind"),
                "degraded": st.get("degraded"),
            })
        sel = week_team.get("selection") or {}
        if sel.get("source_url") or sel.get("source"):
            sources.append({
                "page_no": i, "kind": "match", "league": lg_key,
                "source_url": sel.get("source_url") or sel.get("source"),
                "source_kind": "official",
                "degraded": False,
            })

    sp, gaps6 = build_standings_page(len(pages) + 1, standings, leagues, teams,
                                      default_lineup, team_pages=pages)
    sp["window_label"] = window_meta["label"]
    sp["asof_iso"] = window_meta["asof"]
    sp["issue_date"] = window_meta["issue_date"]
    pages.append(sp)
    all_gaps.extend(gaps6)

    # --- 跨页摘要（「翻页看点」）---
    # 参考图那一栏列的是**其它版**的看点摘要；本版 6 页 = 5 个队页 + 1 个排名页，
    # 所以每一页的「翻页看点」列**其余 5 页**的一句话摘要——数字全部派生自已建好的页。
    # 不许在这里另编一套文案。
    for page in pages:
        refs = []
        for other in pages:
            if other["page_no"] == page["page_no"]:
                continue
            title = (other.get("masthead_zh")
                     if other["kind"] == "team" else other.get("masthead_zh"))
            refs.append({
                "no": f"{other['page_no']:02d}",
                "title": title,
                "desc": other.get("teaser") or "",
            })
        refs.sort(key=lambda r: r["no"])
        page["cross_refs"] = refs

    return {
        "scope": "weekly_report_pages",
        "window": window_meta,
        "page_count": len(pages),
        "pages": pages,
        "gaps": all_gaps,
        "sources": sources,
        "notes": [
            "版面数据模型：**一切数字都来自事实源**（resolve_week 的比赛 / standings 的积分榜），"
            "本脚本只组装，不编内容。",
            "取不到的写进 gaps 并在页面上标 degraded——**留白好过假数字**。",
            "第 6 页是五联赛排名；法甲走降级源（维基），页面上显式标注来源类型。",
        ],
    }


# ---------------------------------------------------------------- 自检


def selftest() -> int:
    """离线回归：好数据全过 + 坏数据必抓。"""
    failures: list[str] = []

    def check(label: str, ok: bool, detail: str = "") -> None:
        if ok:
            print(f"  ok   {label}")
        else:
            print(f"  FAIL {label}" + (f" —— {detail}" if detail else ""))
            failures.append(label)

    print("== build_report 离线回归")

    raw, teams, leagues = load_registry()

    # --- 夹具：3 队有最近一场、1 队没有；积分榜含法甲降级 ---
    week = {
        "window": {"asof": "2026-11-30", "start": "2026-08-02", "end": "2026-12-14",
                   "iso_week": "2026-W49", "label": "截至 11.30",
                   "issue_date": "2026年11月30日 · 周一"},
        "teams": {
            "milan": {
                "status": "found",
                "finished_count": 2,
                "selection": {
                    "date": "2026-11-26", "home": "Olympiacos", "away": "Milan",
                    "score": "2-4", "competition": "UEFA Europa League",
                    "round": "Matchday 5", "finished": True,
                    "source_url": "https://example.invalid/milan",
                },
                "recent": [
                    {"date": "2026-11-26", "home": "Olympiacos", "away": "Milan",
                     "score": "2-4", "competition": "UEFA Europa League", "finished": True},
                    {"date": "2026-11-22", "home": "Milan", "away": "Frosinone",
                     "score": "1-1", "competition": "Serie A", "finished": True},
                ],
                "candidates": [
                    {"date": "2026-12-06", "home": "Milan", "away": "Parma",
                     "score": None, "competition": "Serie A", "finished": False,
                     "kickoff": "20:45"},
                ],
            },
            "barcelona": {
                "status": "found",
                "selection": {
                    "date": "2026-11-28", "home": "Barcelona", "away": "Atletico",
                    "score": "3-1", "competition": "LaLiga", "finished": True,
                },
                "candidates": [],
            },
            "liverpool": {
                "status": "found",
                "selection": {
                    "date": "2026-11-28", "home": "Liverpool", "away": "Arsenal",
                    "score": "0-1", "competition": "Premier League", "finished": True,
                },
                "candidates": [],
            },
            "dortmund": {"status": "no_finished", "selection": None, "candidates": []},
            "psg": {"status": "found",
                    "selection": {"date": "2026-11-27", "home": "PSG", "away": "Lyon",
                                  "score": "2-0", "competition": "Ligue 1", "finished": True},
                    "candidates": []},
        },
    }
    standings = {
        "leagues": {
            "seriea": {"source_kind": "official", "degraded": False,
                       "source_url": "https://example.invalid/seriea",
                       "rows": [{"pos": 4, "team": "Milan", "pl": 13, "pts": 30}]},
            "laliga": {"source_kind": "official", "degraded": False,
                       "source_url": "https://example.invalid/laliga",
                       "rows": [{"pos": 1, "team": "FC Barcelona", "pl": 14, "pts": 39}]},
            "premierleague": {"source_kind": "official", "degraded": False,
                               "source_url": "https://example.invalid/pl",
                               "rows": [{"pos": 4, "team": "Liverpool", "pl": 12, "pts": 22}]},
            "bundesliga": {"source_kind": "official", "degraded": False,
                           "source_url": "https://example.invalid/bl",
                           "rows": [{"pos": 1, "team": "Borussia Dortmund", "pl": 11, "pts": 24}]},
            "ligue1": {"source_kind": "fallback", "degraded": True,
                       "source_url": "https://example.invalid/wiki",
                       "degraded_reason": "官方站抓不到表格数据",
                       "rows": [{"pos": 1, "team": "Paris Saint-Germain", "pl": 12, "pts": 29}]},
        },
    }

    rep = build(week, standings, raw, teams, leagues)

    # --- 好例 ---
    check("产出 6 页", rep["page_count"] == 6, str(rep["page_count"]))
    kinds = [p["kind"] for p in rep["pages"]]
    check("前 5 页是队页、第 6 页是排名页",
          kinds == ["team"] * 5 + ["standings"], str(kinds))
    check("队页顺序按默认阵容（意甲→西甲→英超→德甲→法甲）",
          [p["team"] for p in rep["pages"][:5]]
          == ["milan", "barcelona", "liverpool", "dortmund", "psg"],
          str([p["team"] for p in rep["pages"][:5]]))

    milan = rep["pages"][0]
    check("米兰页背景色 = 本队主色调 #FB090B", milan["bg"] == "#FB090B", milan["bg"])
    check("米兰页名次=4 积分=30", milan["league_pos"] == 4 and milan["league_pts"] == 30,
          f"pos={milan['league_pos']} pts={milan['league_pts']}")
    check("米兰页赛程卡：一张已完赛 + 未赛（最多两张）", len(milan["fixtures"]) == 2,
          str(len(milan["fixtures"])))
    check("米兰已完赛卡标「胜」（客队 4 > 2）",
          milan["fixtures"][0]["result"] == "胜",
          str(milan["fixtures"][0]["result"]))
    check("米兰未赛卡有开球时间", milan["fixtures"][1].get("kickoff") == "20:45")

    barca = rep["pages"][1]
    check("巴萨主队胜（3-1）", barca["fixtures"][0]["result"] == "胜",
          str(barca["fixtures"][0]["result"]))
    liver = rep["pages"][2]
    check("利物浦主队负（0-1）", liver["fixtures"][0]["result"] == "负",
          str(liver["fixtures"][0]["result"]))
    dort = rep["pages"][3]
    check("多特近期无已完赛 → 显式降级 + 记缺口",
          dort["degraded"] is True and any("多特" in g for g in dort["gaps"]),
          str(dort["gaps"]))
    check("多特页不编比赛（fixtures 为空）", dort["fixtures"] == [])

    psg = rep["pages"][4]
    check("法甲页标了降级", psg["league_degraded"] is True)
    check("法甲页记了降级来源类型", psg["league_source_kind"] == "fallback")

    six = rep["pages"][5]
    check("第 6 页有 5 个联赛块", len(six["blocks"]) == 5, str(len(six["blocks"])))
    check("第 6 页法甲块标降级",
          next(b for b in six["blocks"] if b["league"] == "ligue1")["degraded"] is True)
    check("第 6 页意甲块有目标队名次",
          next(b for b in six["blocks"] if b["league"] == "seriea")["target_pos"] == 4)

    # --- 头条一致性：有比分就不许写「近期无已完赛」---
    check("巴萨页头条写明赛事", barca["headline"]["competition"] == "LaLiga",
          str(barca["headline"]))
    check("巴萨页写明主客与结果", barca["headline"]["result_phrase"] == "主胜",
          str(barca["headline"]["result_phrase"]))
    check("头条 matchup = 主队 — 客队",
          barca["headline"]["matchup"] == "Barcelona — Atletico",
          str(barca["headline"]["matchup"]))
    check("无已完赛的队：has_match=False 且不编比分",
          dort["headline"]["has_match"] is False and dort["headline"]["score"] is None,
          str(dort["headline"]))
    check("正文段是事实陈述（带名次与积分）",
          "暂列第 4 名" in milan["body"] and "30 分" in milan["body"], milan["body"])
    check("正文写「截至 11.30」+ 近期战绩 + 最近一场比分",
          "截至 11.30" in milan["body"] and "近 2 场 1 胜 1 平" in milan["body"]
          and "最近一场" in milan["body"], milan["body"])
    check("近期赛果列 2 场、顺序是最近在前",
          [m["score"] for m in milan["recent_matches"]] == ["2-4", "1-1"],
          str([m["score"] for m in milan["recent_matches"]]))
    check("金句条写「最近一场已完赛（日期）」，不再挂长句",
          "最近一场已完赛" in milan["selection_note"]
          and "更早" not in milan["selection_note"], milan["selection_note"])

    # --- 「这周没比赛」与「比赛没取到」必须分两套措辞 ---
    check("真无已完赛的队标 unavailable=False",
          dort["headline"]["unavailable"] is False, str(dort["headline"]))
    check("真无已完赛的队正文写「近期没有已完赛比赛」（不写「未取到」）",
          "近期没有已完赛比赛" in dort["body"] and "未取到" not in dort["body"],
          dort["body"])
    week_gap = json.loads(json.dumps(week))
    week_gap["teams"]["dortmund"] = {"status": "data_gap", "selection": None,
                                      "candidates": []}
    dgap = build(week_gap, standings, raw, teams, leagues)["pages"][3]
    check("数据缺口队标 unavailable=True",
          dgap["headline"]["unavailable"] is True, str(dgap["headline"]))
    check("数据缺口队正文写「未取到」且不写「近期没有已完赛比赛」",
          "未取到" in dgap["body"] and "近期没有已完赛比赛" not in dgap["body"],
          dgap["body"])
    check("数据缺口队选取说明写「数据缺口」",
          "数据缺口" in dgap["selection_note"], dgap["selection_note"])

    # --- 翻页看点：每页列**其余 5 页**的真实摘要 ---
    check("每页的翻页看点有 5 行",
          all(len(p["cross_refs"]) == 5 for p in rep["pages"]),
          str([len(p["cross_refs"]) for p in rep["pages"]]))
    check("翻页看点不指向自己",
          all(r["no"] != f"{p['page_no']:02d}"
              for p in rep["pages"] for r in p["cross_refs"]))
    check("翻页看点摘要带真实数字（巴萨那行含 39 分）",
          any("39 分" in r["desc"] for r in milan["cross_refs"]),
          str([r["desc"] for r in milan["cross_refs"]]))
    check("翻页看点覆盖到第 6 页排名",
          any(r["no"] == "06" for r in milan["cross_refs"]),
          str([r["no"] for r in milan["cross_refs"]]))

    # --- 队页带官方积分榜切片（目标队高亮那一块）---
    check("队页带官方积分榜切片（含目标队）",
          any(r.get("team") == "Milan" for r in milan["standings_slice"]),
          str(milan["standings_slice"]))

    # --- 反例 7：week.json 里混进别队的比赛 → 不得进本队版面 ---
    week_bad = json.loads(json.dumps(week))
    week_bad["teams"]["milan"]["candidates"].append(
        {"date": "2026-11-28", "home": "Real Sociedad", "away": "Sevilla FC",
         "score": "2-4", "competition": "LaLiga", "finished": False})
    rep_bad = build(week_bad, standings, raw, teams, leagues)
    check("别队的比赛不得混进本队赛程卡",
          all("Sevilla" not in (f.get("away") or "")
              for f in rep_bad["pages"][0]["fixtures"]),
          str(rep_bad["pages"][0]["fixtures"]))

    # --- 反例 8：残缺场次（缺对手名）不得进版面 ---
    week_bad2 = json.loads(json.dumps(week))
    week_bad2["teams"]["milan"]["candidates"].append(
        {"date": "2026-11-29", "home": "Cagliari", "away": None,
         "score": None, "competition": "Serie A", "finished": False})
    rep_bad2 = build(week_bad2, standings, raw, teams, leagues)
    check("缺对手名的残缺场次不得进版面",
          all((f.get("away") or "").strip() for f in rep_bad2["pages"][0]["fixtures"]),
          str(rep_bad2["pages"][0]["fixtures"]))

    # --- 反例 1：近期无已完赛不许编比赛 ---
    check("无已完赛的队不产生比赛卡", dort["fixtures"] == [])

    # --- 反例 2：积分榜缺该队 → 记缺口，不编名次 ---
    st2 = json.loads(json.dumps(standings))
    st2["leagues"]["seriea"]["rows"] = [{"pos": 1, "team": "Lazio", "pl": 13, "pts": 35}]
    rep2 = build(week, st2, raw, teams, leagues)
    check("积分榜里没这支队 → 名次为 null 且记缺口",
          rep2["pages"][0]["league_pos"] is None
          and any("积分榜里没找到" in g for g in rep2["gaps"]),
          str(rep2["pages"][0]["league_pos"]))

    # --- 反例 3：积分榜整个缺失 → 该联赛块留白 ---
    st3 = json.loads(json.dumps(standings))
    del st3["leagues"]["bundesliga"]
    rep3 = build(week, st3, raw, teams, leagues)
    bl = next(b for b in rep3["pages"][5]["blocks"] if b["league"] == "bundesliga")
    check("积分榜缺失 → 该块留白且标 missing",
          bl["rows"] == [] and bl["source_kind"] == "missing", str(bl["source_kind"]))
    check("积分榜缺失 → 记缺口", any("多特" in g for g in rep3["gaps"]))

    # --- 反例 4：事实包缺 window → 契约错误（旧的 week.* 格式必须被拒，不许猜）---
    try:
        build({"week": {"start": "2026-11-23", "end": "2026-11-29"}},
              standings, raw, teams, leagues)
        check("事实包缺 window 必须报错", False, "没抛异常")
    except ReportError:
        check("事实包缺 window 必须报错", True)

    # --- 反例 5：队名匹配不许瞎认 ---
    check("队名认不出就不是这支队", not match_team("Real Madrid", teams["milan"]))
    check("队名别名能认（AC Milan）", match_team("AC Milan", teams["milan"]))
    check("中文名能认", match_team("AC米兰", teams["milan"]))

    # --- 回归：近期赛果里某场缺 competition 字段不许崩 ---
    # 这条锁住的是真实踩过的坑：recent_matches 循环里
    # `c.get("competition") or league_zh` 一旦求值到 league_zh，
    # 必须是函数一开始就赋好的那个局部变量，不能等到循环后面才赋值
    # （那样会是 UnboundLocalError，不是漏填或留白）。
    week_no_comp = json.loads(json.dumps(week))
    week_no_comp["teams"]["milan"]["selection"] = {
        "date": "2026-11-26", "home": "Olympiacos", "away": "Milan",
        "score": "2-4", "competition": None, "finished": True,
    }
    week_no_comp["teams"]["milan"]["candidates"] = [
        {"date": "2026-11-26", "home": "Olympiacos", "away": "Milan",
         "score": "2-4", "competition": None, "finished": True},
    ]
    week_no_comp["teams"]["milan"]["recent"] = [
        {"date": "2026-11-26", "home": "Olympiacos", "away": "Milan",
         "score": "2-4", "competition": None, "finished": True},
    ]
    try:
        rep_noc = build(week_no_comp, standings, raw, teams, leagues)
        milan_noc = rep_noc["pages"][0]
        check("近期赛果里 competition 为空时退到联赛中文名，不崩",
              milan_noc["recent_matches"][0]["competition"] == "意甲",
              str(milan_noc["recent_matches"]))
    except UnboundLocalError as exc:
        check("近期赛果里 competition 为空时退到联赛中文名，不崩", False, repr(exc))

    # --- 反例 6：比分拆解 ---
    check("开球时间归一：ISO 时刻 → 钟点", fmt_kickoff("2026-12-09T20:00:00Z") == "20:00",
          str(fmt_kickoff("2026-12-09T20:00:00Z")))
    check("开球时间归一：已是钟点就照抄", fmt_kickoff("20:45") == "20:45")
    check("开球时间归一：认不出就留空（不印一串日期）", fmt_kickoff("TBD") is None)

    check("比分拆解", score_of({"score": "2-4"}) == (2, 4))
    check("非比分不硬拆", score_of({"score": "v"}) == (None, None))

    print()
    if failures:
        print(f"selftest：**未过** —— {len(failures)} 条：")
        for f in failures:
            print(f"  - {f}")
        return 1
    print("selftest：全过")
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="周报版面数据模型组装")
    ap.add_argument("--week", help="resolve_week.py 的产出 JSON")
    ap.add_argument("--standings", help="standings.py 的产出 JSON")
    ap.add_argument("--out", help="report.json 落盘路径")
    ap.add_argument("--selftest", action="store_true", help="离线回归（不联网）")
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    if not args.week or not args.standings:
        print("需要 --week 与 --standings 两个输入（或跑 --selftest）", file=sys.stderr)
        return 2
    week = load_json(Path(args.week))
    standings = load_json(Path(args.standings))
    raw, teams, leagues = load_registry()
    report = build(week, standings, raw, teams, leagues)
    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {out}（{report['page_count']} 页）")
    else:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    if report["gaps"]:
        print(f"\n有 {len(report['gaps'])} 处缺口（页面已标 degraded / 留白）：", file=sys.stderr)
        for g in report["gaps"]:
            print(f"  - {g}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except ReportError as exc:
        print(f"build_report 失败：{exc}", file=sys.stderr)
        sys.exit(2)
