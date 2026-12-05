#!/usr/bin/env python3
"""build_publish_facts.py — 周报发布词的**数字溯源表**（facts.json）。

**为什么要有这张表**：`feuille copy check --facts facts.json` 的「数字可溯源」
判据——发布词（标题 / 正文）里出现的**每一个数字**都要在这张表里找到出处，
否则报「编造规格」。不给 `--facts` 时这道门是 SKIP，**SKIP 不是 PASS**。

**表里的数从哪来**（每一项都有出处，不许手填）：

- 最近一场 + 近期赛果（`resolve_week.py` 的产出）：比分、日期、赛事名、轮次、场次；
- 联赛积分榜（`standings.py` 的产出）：名次、积分、场次、胜平负、进失球；
- 周报版面数据模型（`build_report.py` 的产出）：页数、周区间、每队的主色。

**不能出现在发布词里的数**（表里没有就是没有出处）：工艺参数、页边距、
渲染缩放之类；**任何在周报页面上没出现过的数字**也不许进文案。

用法：
    python3 scripts/build_publish_facts.py --week week.json \\
        --standings standings.json --report report.json --out publish/facts.json
    python3 scripts/build_publish_facts.py --selftest
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

DATE_RE = re.compile(r"(\d{4})-(\d{2})-(\d{2})")
SCORE_RE = re.compile(r"^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$")


class ContractError(Exception):
    """输入契约不满足 → 退出码 2。"""


def load_json(path: Path) -> dict:
    if not path.exists():
        raise ContractError(f"文件不存在：{path}")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ContractError(f"JSON 读不动：{path}（{exc}）") from exc


def _norm(text: str) -> str:
    return re.sub(r"[^0-9a-zA-Z一-鿿]+", "", text or "").lower()


def _match_team(name: str, team: dict) -> bool:
    target = _norm(name)
    if not target:
        return False
    if team.get("zh") and name == team["zh"]:
        return True
    cands = [team.get("en"), team.get("club_slug")]
    cands += list(team.get("name_aliases") or [])
    return any(c and _norm(c) == target for c in cands)


def build_facts(week: dict, standings: dict, report: dict,
                teams: dict) -> dict:
    """事实表：键 → 可核对的数。"""
    facts: dict[str, object] = {}

    # --- 最近一场 + 日期 / 轮次 ---
    for key, wt in (week.get("teams") or {}).items():
        sel = wt.get("selection") or {}
        if not sel:
            continue
        team = teams.get(key, {})
        zh = team.get("zh") or key
        score = sel.get("score")
        if score and SCORE_RE.match(str(score)):
            h, a = SCORE_RE.match(str(score)).groups()  # type: ignore[union-attr]
            facts[f"{key}_score_home"] = int(h)
            facts[f"{key}_score_away"] = int(a)
        date_text = sel.get("date")
        if date_text:
            m = DATE_RE.search(str(date_text))
            if m:
                facts[f"{key}_date_year"] = int(m.group(1))
                facts[f"{key}_date_month"] = int(m.group(2))
                facts[f"{key}_date_day"] = int(m.group(3))
        rnd = sel.get("round")
        if rnd is not None:
            m = re.search(r"(\d{1,3})", str(rnd))
            if m:
                facts[f"{key}_round"] = int(m.group(1))

    # --- 联赛积分榜 ---
    for lg_key, data in (standings.get("leagues") or {}).items():
        target = next((t for t in teams.values() if t.get("league") == lg_key), None)
        if not target:
            continue
        key = next((k for k, t in teams.items() if t.get("league") == lg_key), lg_key)
        for row in data.get("rows", []):
            if not _match_team(row.get("team", ""), target):
                continue
            for field in ("pos", "pts", "pl", "w", "d", "l", "gf", "ga", "gd"):
                val = row.get(field)
                if isinstance(val, int):
                    facts[f"{key}_league_{field}"] = val
            break

    # --- 版面级 ---
    # 口径是「截至基准日的最近一场」，所以进事实表的是**基准日**，不是周起止。
    facts["page_count"] = report.get("page_count")
    win = report.get("window") or {}
    m = DATE_RE.search(str(win.get("asof") or ""))
    if m:
        facts["asof_year"] = int(m.group(1))
        facts["asof_month"] = int(m.group(2))
        facts["asof_day"] = int(m.group(3))
    # 每队「近期赛果」列了几场——发布词写「近 3 场」时的出处
    for page in report.get("pages") or []:
        if page.get("kind") != "team":
            continue
        n = len(page.get("recent_matches") or [])
        if n:
            facts[f"{page.get('team')}_recent_count"] = n

    # 去掉 None（量不到 ≠ 达标：没有就是没有，不许留 null 冒充）
    facts = {k: v for k, v in facts.items() if v is not None}

    return {
        "scope": "weekly_report_publish_facts",
        "facts": facts,
        "sources": report.get("sources", []),
        "notes": [
            "每个数都有出处：比赛数来自 resolve_week，积分榜数来自 standings，"
            "版面数来自 build_report。",
            "发布词里的每个数字都要能在这张表里找到——找不到就是编造规格。",
            "降级源（法甲积分榜）的数字带了 source_kind=fallback，发布词引用它们时"
            "应当照实说明数据来源。",
        ],
    }


# ---------------------------------------------------------------- 自检


def selftest() -> int:
    failures: list[str] = []

    def check(label: str, ok: bool, detail: str = "") -> None:
        if ok:
            print(f"  ok   {label}")
        else:
            print(f"  FAIL {label}" + (f" —— {detail}" if detail else ""))
            failures.append(label)

    print("== build_publish_facts 离线回归")

    with (ROOT / "assets" / "teams.json").open(encoding="utf-8") as fh:
        raw = json.load(fh)
    teams = raw["teams"]

    week = {"teams": {"milan": {"selection": {
        "date": "2026-11-26", "score": "2-4", "round": "Matchday 5",
        "home": "Olympiacos", "away": "Milan"}}}}
    standings = {"leagues": {"seriea": {"source_kind": "official", "degraded": False,
        "rows": [{"pos": 4, "team": "Milan", "pl": 13, "pts": 30,
                   "w": 9, "d": 3, "l": 1, "gf": 29, "ga": 14, "gd": 15}]}}}
    report = {"page_count": 6,
              "window": {"asof": "2026-12-05", "start": "2026-08-07",
                         "end": "2026-12-19"},
              "pages": [{"kind": "team", "team": "milan",
                         "recent_matches": [{}, {}, {}]}],
              "sources": []}

    out = build_facts(week, standings, report, teams)
    f = out["facts"]
    check("比分进表", f.get("milan_score_home") == 2 and f.get("milan_score_away") == 4,
          str(f))
    check("日期进表", f.get("milan_date_month") == 11 and f.get("milan_date_day") == 26)
    check("轮次进表", f.get("milan_round") == 5)
    check("名次进表", f.get("milan_league_pos") == 4)
    check("积分进表", f.get("milan_league_pts") == 30)
    check("页数进表", f.get("page_count") == 6)
    check("基准日进表", f.get("asof_year") == 2026 and f.get("asof_month") == 12
          and f.get("asof_day") == 5)
    check("近期赛果场次进表", f.get("milan_recent_count") == 3)
    check("表里没有 null", all(v is not None for v in f.values()))
    check("表里只有数字", all(isinstance(v, int) for v in f.values()),
          str([k for k, v in f.items() if not isinstance(v, int)]))

    # --- 反例 1：近期无已完赛 → 不产比赛数 ---
    out2 = build_facts({"teams": {"milan": {"selection": None}}}, standings, report, teams)
    check("无已完赛 → 不产比分",
          "milan_score_home" not in out2["facts"], str(out2["facts"]))

    # --- 反例 2：比分形态非法 → 不产比分（不硬拆）---
    out3 = build_facts({"teams": {"milan": {"selection": {"score": "v"}}}},
                        standings, report, teams)
    check("非法比分 → 不产比分", "milan_score_home" not in out3["facts"])

    # --- 反例 3：积分榜里没这支队 → 不产名次 ---
    out4 = build_facts(week, {"leagues": {"seriea": {"rows": []}}}, report, teams)
    check("积分榜无该队 → 不产名次", "milan_league_pos" not in out4["facts"])

    print()
    if failures:
        print(f"selftest：**未过** —— {len(failures)} 条：")
        for f_ in failures:
            print(f"  - {f_}")
        return 1
    print("selftest：全过")
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="周报发布词数字溯源表")
    ap.add_argument("--week", help="resolve_week.py 的产出 JSON")
    ap.add_argument("--standings", help="standings.py 的产出 JSON")
    ap.add_argument("--report", help="build_report.py 的产出 JSON")
    ap.add_argument("--out", help="facts.json 落盘路径")
    ap.add_argument("--selftest", action="store_true", help="离线回归")
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    if not (args.week and args.standings and args.report):
        print("需要 --week --standings --report（或跑 --selftest）", file=sys.stderr)
        return 2
    week = load_json(Path(args.week))
    standings = load_json(Path(args.standings))
    report = load_json(Path(args.report))
    with (ROOT / "assets" / "teams.json").open(encoding="utf-8") as fh:
        teams = json.load(fh)["teams"]
    out = build_facts(week, standings, report, teams)
    if args.out:
        target = Path(args.out)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {target}（{len(out['facts'])} 个数）")
    else:
        print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except ContractError as exc:
        print(f"build_publish_facts 失败：{exc}", file=sys.stderr)
        sys.exit(2)
