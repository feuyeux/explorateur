#!/usr/bin/env python3
"""build_pages.py — 版面数据模型 → 6 页 HTML（报纸版面）。

参照的版面是「RO﻿SSONERI Weekly」那一版：顶部日期行 + 大报头 + 黑色信息条
+ 本期头条 + 比赛图注 + 翻页看点目录 + 底部赛程卡（栏数按卡数）。

**队页背景色 = 该队 `brand.primary`**（用户口径：每队页用本队主色调）。
所以版面不能是「白底黑字」的固定模板——文字色必须随底色走（深色底配浅字、
亮色底配深字），否则多特的黄底上白字会看不见。

字号与间距是**版面契约**（见 references/page-layout.md），不是随手调的：
本脚本只把数据填进契约定的格子，不自己发明排版。

用法：
    python3 scripts/build_pages.py --report report.json --out pages/
    python3 scripts/build_pages.py --selftest
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
from pathlib import Path
from string import Template

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

PAGE_W = 1080
PAGE_H = 1440

# 字体栈：**Windows 字体在首位**，再依次 macOS / Linux。
# 三套系统都要能渲染中文，缺字时落到 serif/sans-serif。
FONT_SERIF = ("'Songti SC','SimSun','STSong','Noto Serif CJK SC',"
               "'Source Han Serif SC','Microsoft YaHei',serif")
FONT_SANS = ("'Microsoft YaHei','PingFang SC','Hiragino Sans GB',"
              "'Noto Sans CJK SC','Source Han Sans SC','SimHei',sans-serif")


class PageError(Exception):
    """输入契约不满足 → 退出码 2。"""


# ---------------------------------------------------------------- 颜色


def _hex_to_rgb(color: str) -> tuple[int, int, int]:
    c = color.strip().lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    if not re.fullmatch(r"[0-9a-fA-F]{6}", c):
        raise PageError(f"颜色不是 #RRGGBB：{color}")
    return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)


def relative_luminance(color: str) -> float:
    """WCAG 相对亮度。用来决定底色上的文字取深还是取浅。"""
    r, g, b = _hex_to_rgb(color)
    def chan(v: int) -> float:
        s = v / 255.0
        return s / 12.92 if s <= 0.03928 else ((s + 0.055) / 1.055) ** 2.4
    return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)


def contrast_ratio(a: str, b: str) -> float:
    la, lb = relative_luminance(a), relative_luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def pick_ink(bg: str, dark: str = "#141210", light: str = "#FFFFFF") -> str:
    """在给定底色上选文字色——**按对比度算，不按颜色名猜**。

    多特的黄底 (#FDE100) 上白字对比度只有 1.2:1（几乎看不见），
    深字是 15:1。所以这一条是机检项，不是审美偏好。
    """
    return dark if contrast_ratio(bg, dark) >= contrast_ratio(bg, light) else light


def mix(bg: str, ink: str, ratio: float) -> str:
    """把 ink 按 ratio 混进 bg（0 = 纯 bg，1 = 纯 ink）。"""
    br, bg_, bb = _hex_to_rgb(bg)
    ir, ig, ib = _hex_to_rgb(ink)
    f = lambda b, i: round(b + (i - b) * ratio)
    return "#{:02X}{:02X}{:02X}".format(f(br, ir), f(bg_, ig), f(bb, ib))


# ---------------------------------------------------------------- 排版


def esc(text) -> str:
    return html.escape(str(text if text is not None else ""))


def masthead_big_name(masthead_en: str | None) -> str:
    """masthead_en 去掉结尾的 ' Weekly' 后缀，剩下整段都是大字。

    之前这里用 `.split(' ')[0]` 只取第一个词——对 'ROSSONERI Weekly' 这种
    单词名没问题，但 teams.json 里 `BVB 09 Weekly`／`PARIS SAINT-GERMAIN
    Weekly` 的大名本身带空格：`split(' ')[0]` 会把 '09' 和 'SAINT-GERMAIN'
    吞掉，报头只剩 'BVB' / 'PARIS'。改成去掉结尾的 'Weekly' 后缀，保留
    前面完整的大名，不管它有几个词。
    """
    name = (masthead_en or "").strip()
    if name.lower().endswith(" weekly"):
        name = name[: -len(" weekly")].rstrip()
    return name


def fixture_card(fx: dict, ink: str, dim: str, rule: str) -> str:
    """底部赛程卡：日期行 / 对阵 / 比分（或开球时间）+ 结果徽章 / 一行小注。

    徽章**没有内容就不渲染**——留一个空框出来，在 PNG 上看着像个「=」字。

    未赛场次**不画破折号**：破折号看着像占位数字，而纪律是「不写占位」——
    没拿到开球时间就留白（只留徽章与「未开赛」）。

    卡内用 `flex-wrap` 而不是写死方向：**栏宽随实际卡数变**（1 张占满整行、
    2 张各半、3 张各三分之一），窄的时候比分自然换行到下一行，宽的时候
    比分跟在对阵同一行右侧。这样栏位永远排满，不留「半个卡」。
    """
    src_host = ""
    u = str(fx.get("source") or "")
    if u:
        src_host = u.split("//")[-1].split("/")[0]
    if fx.get("kind") == "upcoming":
        when = fx.get("date_label") or fx.get("date") or ""
        comp = fx.get("competition") or ""
        when_line = f"{esc(when)} · {esc(comp)}" if comp else esc(when)
        matchup = f"{esc(fx.get('home'))} — {esc(fx.get('away'))}"
        score = esc(fx["kickoff"]) if fx.get("kickoff") else ""
        badge = "主" if fx.get("side") == "home" else "客"
        note = "未开赛" + (f" · {esc(src_host)}" if src_host else "")
    else:
        when_line = esc(fx.get("date_label") or fx.get("date") or "")
        comp = fx.get("competition") or ""
        if comp:
            when_line += f" · {esc(comp)}"
        matchup = f"{esc(fx.get('home'))} — {esc(fx.get('away'))}"
        score = esc(fx.get("score") or "")
        badge = esc(fx.get("result") or "")
        note = src_host
    badge_html = ""
    if badge:
        badge_html = (f'<span class="fx-badge" style="color:{ink};'
                      f'border-color:{ink}">{badge}</span>')
    return f"""
    <div class="fx">
      <div class="fx-when">{when_line}</div>
      <div class="fx-match">{matchup}</div>
      <div class="fx-score">{score}{badge_html}</div>
      <div class="fx-note" style="color:{dim}">{esc(note)}</div>
    </div>"""


def team_css(bg: str, ink: str, dim: str, faint: str, rule: str, panel: str) -> str:
    """队页的 CSS。

    **刻意不用 f-string、也不用 .format()**：CSS 里满是 `{` `}`，f-string 要求写成
    `{{` `}}`、`.format()` 要求写成 `{{` `}}` 且**单花括号会被当字段名**
    （实测 KeyError: ' margin'）。所以这里用 `string.Template` 的 `$name` 占位——
    **CSS 花括号一个都不用转义**。
    """
    return Template("""  * { margin:0; padding:0; box-sizing:border-box; }
  html, body { width:${w}px; height:${h}px; }
  body {
    background:$bg; color:$ink;
    font-family:$sans;
    padding:24px 34px 20px;
    display:flex; flex-direction:column;
    -webkit-font-smoothing:antialiased;
  }
  .topline {
    display:flex; justify-content:space-between; align-items:baseline;
    font-size:19px; color:$dim; letter-spacing:.5px;
    border-bottom:3px solid $ink; padding-bottom:8px;
  }
  .topline .mid { font-family:$serif; font-style:italic; color:$ink; font-size:22px; }
  .masthead { display:flex; justify-content:space-between; align-items:flex-end;
    padding:12px 0 10px; border-bottom:3px solid $ink; }
  .masthead .zh { font-family:$serif; font-weight:900; font-size:92px;
    line-height:1.02; letter-spacing:2px; }
  .masthead .en { text-align:right; }
  .masthead .en .name { font-family:$serif; font-weight:700; font-size:29px; letter-spacing:3px; }
  .masthead .en .sub { font-family:$serif; font-style:italic; font-size:25px; color:$dim; letter-spacing:2px; }
  .bar { background:#111111; color:#F6F3EC; display:flex; justify-content:space-between;
    align-items:center; padding:10px 20px; margin:11px 0 14px; font-size:19px; }
  .bar .seg { display:flex; gap:26px; }
  .bar .seg span { white-space:nowrap; }
  .bar .degraded { color:#F0A202; }

  /* 头条区吃掉页面里剩下的高度：空白收进栏内（两栏底部对齐），
     而不是留一条横空白夹在「翻页看点」和底部赛程卡之间。 */
  .lead { display:flex; gap:24px; align-items:stretch; min-height:0; flex:1 1 auto; }
  .lead-main { flex:1 1 56%; min-width:0; display:flex; flex-direction:column; }
  .lead-side { flex:0 0 39%; border:2px solid $ink; padding:14px 16px 12px;
    display:flex; flex-direction:column; }
  .headline .tag { display:inline-block; background:$ink; color:$bg;
    font-size:18px; font-weight:700; padding:5px 12px; letter-spacing:2px; }
  .headline .ctx { margin-left:13px; color:$dim; font-size:18px; }
  .headline .score { font-family:$serif; font-weight:700; font-size:104px;
    line-height:1.02; margin:14px 0 4px; letter-spacing:2px; }
  .headline .score.empty { font-size:34px; color:$dim; margin:22px 0 16px; }
  .headline .matchup { font-size:28px; font-weight:700; letter-spacing:.5px; }
  .headline .body { font-size:21px; line-height:1.72; margin-top:14px; text-align:justify; }
  .weeklist { margin-top:10px; }
  .weeklist .wl-title { font-family:$serif; font-weight:700; font-size:18px;
    letter-spacing:2px; border-bottom:2px solid $rule; padding-bottom:6px; margin-bottom:4px; }
  .weeklist .wl { padding:6px 0; border-bottom:1px solid $rule; }
  .weeklist .wl-h { display:flex; gap:12px; font-size:15px; color:$dim; }
  .weeklist .wl-b { display:flex; align-items:baseline; gap:14px; margin-top:3px; }
  .weeklist .wl .m { flex:1; font-weight:700; font-size:19px; }
  .weeklist .wl .s { font-family:$serif; font-weight:700; font-size:24px;
    white-space:nowrap; }
  .quotebar { border-top:2px solid $rule; border-bottom:2px solid $rule;
    padding:12px 0; margin-top:16px; }
  .quotebar .q { font-family:$serif; font-style:italic; font-weight:700;
    font-size:28px; letter-spacing:.5px; }
  .quotebar .src { font-size:16px; color:$dim; margin-top:6px; line-height:1.5; }
  /* 金句带沉到左栏底部，与右栏的积分榜切片底部对齐 */
  .quotebar.push { margin-top:auto; }

  .lead-side .side-title { font-family:$serif; font-weight:700; font-size:21px;
    letter-spacing:2px; border-bottom:2px solid $ink; padding-bottom:6px; margin-bottom:8px; }
  .lead-side .side-sub { font-size:15px; color:$dim; letter-spacing:1px; margin:11px 0 3px; }
  .lead-side table { width:100%; border-collapse:collapse; }
  .lead-side td { padding:5px 0; border-bottom:1px solid $rule; font-size:17px; }
  .lead-side .k { color:$dim; width:74px; }
  .lead-side .pos { width:28px; padding-right:7px; font-family:$serif; font-weight:700; }
  .lead-side .pl { width:42px; text-align:right; color:$dim; }
  .lead-side .pts { width:42px; text-align:right; font-weight:700; }
  .lead-side tr.me td { background:$panel; font-weight:700; }
  .lead-side .cap { font-size:14px; color:$dim; margin-top:8px; line-height:1.45; }
  /* 积分榜切片沉到右栏底部，与左栏金句带底部对齐 */
  .lead-side .side-slice { margin-top:auto; }

  .toc { margin-top:16px; }
  .toc-head { display:flex; justify-content:space-between; align-items:baseline;
    border-bottom:2px solid $ink; padding-bottom:6px; }
  .toc-head .t { font-size:22px; font-weight:700; letter-spacing:2px; }
  .toc-head .more { font-size:15px; color:$dim; }
  .toc table { width:100%; border-collapse:collapse; }
  .toc td { padding:10px 0; border-bottom:1px solid $rule; font-size:18px;
    vertical-align:baseline; }
  .toc .toc-no { width:38px; font-family:$serif; font-weight:700; font-size:19px; }
  .toc .toc-title { width:120px; font-weight:700; letter-spacing:1px; }

  .gapnote { font-size:15px; border:1px solid; padding:7px 10px; margin-top:11px; line-height:1.5; }

  /* 赛程卡：栏数 = 实际卡数（1 张占满整行 / 2 张各半 / 3 张各三分之一），
     所以永远排满，不会出现「三栏只填一栏、旁边两块空着」的残版。 */
  .fxrow { margin-top:auto; display:grid; gap:12px; border-top:3px solid $ink;
    padding-top:12px; }
  .fx { border:1px solid $rule; padding:9px 12px; display:flex; flex-wrap:wrap;
    align-items:baseline; column-gap:16px; }
  .fx-when { flex:0 0 100%; font-size:15px; color:$dim; letter-spacing:.3px; }
  .fx-match { flex:1 1 auto; font-size:19px; font-weight:700; }
  .fx-score { flex:0 0 auto; font-family:$serif; font-size:40px; font-weight:700;
    line-height:1.05; display:flex; align-items:center; gap:9px; white-space:nowrap; }
  .fx-badge { font-family:$sans; font-size:16px; font-weight:700;
    border:2px solid; padding:1px 7px; }
  .fx-note { flex:0 0 100%; font-size:14px; margin-top:5px; }
  .fx-empty { font-size:17px; padding:14px 0; }""").substitute(
        w=PAGE_W, h=PAGE_H, bg=bg, ink=ink, dim=dim, faint=faint, rule=rule,
        panel=panel, serif=FONT_SERIF, sans=FONT_SANS)


def team_page_html(page: dict) -> str:
    """一个队页的 HTML。

    版面对齐参考图那一版：顶栏 + 大报头 + 黑色信息条 + **左文右档**的头条区
    + 翻页看点 + 底部赛程卡（栏数 = 实际卡数）。

    口径：头条是**截至基准日的最近一场已完赛**（可跨周），左栏「近期赛果」列最近
    N 场；页面文字里不出现「本周」——本版不按自然周截断。

    右栏那一块在参考图里是官方比赛照；本版**不抓官方照片**（版权 + 可复现性），
    换成「官方赛果存档 + 官方积分榜切片」——同样是事实，且可 diff。
    """
    bg = page["bg"]
    ink = pick_ink(bg)
    dim = mix(bg, ink, 0.62)
    faint = mix(bg, ink, 0.34)
    rule = mix(bg, ink, 0.45)
    panel = mix(bg, ink, 0.10)

    league_pos = page.get("league_pos")
    league_pts = page.get("league_pts")
    if league_pos is not None:
        pos_txt = f"{esc(page.get('league_zh'))}第 {league_pos} · {league_pts} 分"
    else:
        pos_txt = f"{esc(page.get('league_zh'))}名次未取到"
    if page.get("league_degraded"):
        pos_txt += "（降级源）"

    # 黑色信息条中段：近期战绩（事实，不抄参考图那一版的栏目名）。
    # 口径 = 页面「近期赛果」列出的那几场：`近 3 场 2 胜 1 平 · 未赛 1 场`。
    # 不写「本周」——本版取的是**最近一场**，可以跨周。
    sch = page.get("scheduled_count")
    recent_n = len(page.get("recent_matches") or [])
    rec = page.get("recent_record") or ""
    if recent_n:
        recent_seg = f"近 {recent_n} 场 {rec}".strip()
        if isinstance(sch, int) and sch > 0:
            recent_seg += f" · 未赛 {sch} 场"
    elif (page.get("headline") or {}).get("unavailable"):
        recent_seg = "赛果未取到"
    else:
        recent_seg = "近期无已完赛"

    hl = page.get("headline") or {}
    headline_bits = [b for b in (hl.get("competition"), hl.get("round")) if b]
    if hl.get("unavailable"):
        # 数据缺口与「近期没比赛」是两回事，措辞必须分开
        headline_line = "最近一场未取到"
    elif headline_bits:
        headline_line = " · ".join(esc(b) for b in headline_bits)
    elif hl.get("has_match"):
        headline_line = "最近一场已完赛"
    else:
        headline_line = "近期无已完赛"

    # 大字中心：比分（事实）。没有比分就写「近期无已完赛」，不编。
    if hl.get("score"):
        score_html = f'<div class="score">{esc(hl["score"])}</div>'
        matchup_html = f'<div class="matchup">{esc(hl.get("matchup"))}</div>'
    elif hl.get("unavailable"):
        score_html = '<div class="score empty">最近一场未取到</div>'
        matchup_html = ""
    else:
        score_html = '<div class="score empty">近期无已完赛</div>'
        matchup_html = ""

    # 右栏：官方赛果存档
    finished = next((f for f in (page.get("fixtures") or [])
                     if f.get("kind") == "finished"), None)
    facts: list[tuple[str, str]] = []
    if finished:
        for label, key in (("赛事", "competition"), ("轮次", "round")):
            if finished.get(key):
                facts.append((label, str(finished[key])))
        if finished.get("date_label"):
            facts.append(("日期", str(finished["date_label"])))
        if finished.get("score"):
            facts.append(("比分", str(finished["score"])))
        if hl.get("result_phrase"):
            facts.append(("结果", str(hl["result_phrase"])))
        if finished.get("venue"):
            facts.append(("场地", str(finished["venue"])))
    else:
        facts.append(("近期赛果", "未取到——见下方缺口栏"))
    facts_html = "".join(
        f'<tr><td class="k">{esc(k)}</td><td>{esc(v)}</td></tr>' for k, v in facts)

    # 右栏：官方积分榜切片（目标队高亮）
    slice_rows = page.get("standings_slice") or []
    if slice_rows:
        rows_html = ""
        for r in slice_rows:
            cls = "me" if r.get("is_target") else ""
            rows_html += (f'<tr class="{cls}">'
                          f'<td class="pos">{esc(r.get("pos"))}</td>'
                          f'<td>{esc(r.get("team"))}</td>'
                          f'<td class="pl">{esc(r.get("pl"))}</td>'
                          f'<td class="pts">{esc(r.get("pts"))}</td></tr>')
        slice_html = (f'<div class="side-slice">'
                      f'<div class="side-sub">官方积分榜 · {esc(page.get("league_zh"))}</div>'
                      f'<table>{rows_html}</table></div>')
    else:
        slice_html = (f'<div class="side-slice">'
                      f'<div class="side-sub">官方积分榜 · {esc(page.get("league_zh"))}</div>'
                      f'<div class="cap">积分榜未取到——留白，不填占位数字。</div></div>')

    caption = page.get("caption") or ""
    caption_html = f'<div class="cap">{esc(caption)}</div>' if caption else ""

    # 近期赛果：该队**最近 N 场**已完赛（跨周；不是自然周内的全部场次）
    week_rows = page.get("recent_matches") or []
    if week_rows:
        wl_html = "".join(
            f'<div class="wl">'
            f'<div class="wl-h"><span>{esc(r.get("date_label"))}</span>'
            f'<span>{esc(r.get("competition"))}</span></div>'
            f'<div class="wl-b"><span class="m">{esc(r.get("matchup"))}</span>'
            f'<span class="s">{esc(r.get("score") or "—")}'
            f'{(" " + esc(r["result_phrase"])) if r.get("result_phrase") else ""}</span>'
            f'</div></div>'
            for r in week_rows)
        weeklist_html = (f'<div class="weeklist"><div class="wl-title">近期赛果</div>'
                         f'{wl_html}</div>')
    else:
        weeklist_html = ""

    # 引语带：选取说明 + 来源
    hosts: list[str] = []
    for s in page.get("sources") or []:
        u = str(s.get("url") or "")
        h = u.split("//")[-1].split("/")[0]
        if h and h not in hosts:
            hosts.append(h)
    src_txt = ("来源：" + " · ".join(hosts)) if hosts else "来源：官方站（见页脚来源栏）"

    # 翻页看点：列**其余 5 页**的真实摘要（数字全部派生自已建好的页）
    refs = page.get("cross_refs") or []
    if refs:
        toc_html = "".join(
            f'<tr><td class="toc-no" style="color:{faint}">{esc(r.get("no"))}</td>'
            f'<td class="toc-title">{esc(r.get("title"))}</td>'
            f'<td style="color:{dim}">{esc(r.get("desc"))}</td></tr>'
            for r in refs)
    else:
        toc_html = (f'<tr><td class="toc-no" style="color:{faint}">—</td>'
                    f'<td class="toc-title">翻页看点</td>'
                    f'<td style="color:{dim}">其余各版摘要未取到。</td></tr>')

    # 赛程卡（参考图底部三栏）：**栏数按实际卡数**——只有一场就占满整行，
    # 不留「三栏只填一栏、旁边两块空着」的残版。
    fixtures = page.get("fixtures") or []
    fx_html = "".join(fixture_card(fx, ink, dim, rule) for fx in fixtures)
    ncols = len(fixtures) if fixtures else 1
    if not fx_html:
        fx_html = ('<div class="fx fx-empty" style="color:%s">'
                   '没有可排的赛程卡——数据缺口，不填占位</div>' % dim)

    degraded_note = ""
    if page.get("gaps"):
        degraded_note = (
            f'<div class="gapnote" style="color:{dim};border-color:{rule}">'
            + "；".join(esc(g) for g in page["gaps"]) + "</div>")

    week_iso = page.get("asof_iso") or ""
    right_top = (f"{esc(week_iso)} · 本期 6 版" if week_iso else "本期 6 版")

    return f"""<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>{esc(page.get('masthead_zh'))}</title>
<style>
{team_css(bg, ink, dim, faint, rule, panel)}
</style></head>
<body>
  <div class="topline">
    <span>{esc(page.get('issue_date'))}</span>
    <span class="mid">{esc(page.get('city_line'))}</span>
    <span>{right_top}</span>
  </div>

  <div class="masthead">
    <div class="zh">{esc(page.get('masthead_zh'))}</div>
    <div class="en">
      <div class="name">{esc(masthead_big_name(page.get('masthead_en', '')))}</div>
      <div class="sub">Weekly</div>
    </div>
  </div>

  <div class="bar">
    <div class="seg">
      <span>{esc(page.get('window_label'))}</span>
      <span>{esc(recent_seg)}</span>
    </div>
    <div class="seg">
      <span>{pos_txt}</span>
      {('<span class="degraded">积分榜为降级源</span>') if page.get('league_degraded') else ''}
    </div>
  </div>

  <div class="lead">
    <div class="lead-main">
      <div class="headline">
        <span class="tag">本期头条</span>
        <span class="ctx">{headline_line}</span>
        {score_html}
        {matchup_html}
        <div class="body">{esc(page.get('body'))}</div>
        {weeklist_html}
      </div>
      <div class="quotebar push">
        <div class="q">{esc(page.get('selection_note'))}</div>
        <div class="src">{esc(src_txt)}</div>
      </div>
    </div>
    <aside class="lead-side">
      <div class="side-title">官方赛果存档</div>
      <table>{facts_html}</table>
      {slice_html}
      {caption_html}
    </aside>
  </div>

  <div class="toc">
    <div class="toc-head">
      <span class="t">翻页看点</span>
      <span class="more">左滑查看全部 6 版</span>
    </div>
    <table>{toc_html}</table>
  </div>

  {degraded_note}

  <div class="fxrow" style="grid-template-columns:repeat({ncols},1fr)">{fx_html}</div>
</body></html>
"""


def standings_css(bg: str, ink: str, dim: str, rule: str, accent: str) -> str:
    """排名页的 CSS（同样用 string.Template，理由见 team_css）。"""
    return Template("""  * { margin:0; padding:0; box-sizing:border-box; }
  html, body { width:${w}px; height:${h}px; }
  body { background:$bg; color:$ink; font-family:$sans;
    padding:24px 34px 20px; display:flex; flex-direction:column; }
  .topline { display:flex; justify-content:space-between; align-items:baseline;
    font-size:19px; color:$dim; border-bottom:3px solid $ink; padding-bottom:8px; }
  .topline .mid { font-family:$serif; font-style:italic; color:$ink; font-size:22px; }
  .masthead { display:flex; justify-content:space-between; align-items:flex-end;
    border-bottom:3px solid $ink; padding:10px 0 9px; }
  .masthead .zh { font-family:$serif; font-weight:900; font-size:68px; line-height:1.02; }
  .masthead .en { font-family:$serif; font-style:italic; font-size:24px; color:$dim; }
  .lead { display:flex; gap:24px; align-items:flex-start; margin-top:10px; }
  .lead-main { flex:1 1 63%; min-width:0; }
  .lead-side { flex:0 0 33%; border:2px solid $ink; padding:12px 15px 11px; }
  .sum { width:100%; border-collapse:collapse; }
  .sum td { padding:6px 0; border-bottom:1px solid $rule; font-size:18px; }
  .sum .lg { font-family:$serif; font-weight:700; font-size:20px; width:66px; }
  .sum .tm { width:128px; font-weight:700; }
  .sum .pp { width:128px; color:$dim; }
  .side-title { font-family:$serif; font-weight:700; font-size:20px; letter-spacing:2px;
    border-bottom:2px solid $ink; padding-bottom:6px; margin-bottom:8px; }
  .side-note { font-size:15px; line-height:1.55; color:$dim; }
  .side-note .warn { color:#F0A202; }
  .grid { display:grid; grid-template-columns:repeat(5,1fr); gap:11px; margin-top:10px; }
  .blk { border:1px solid $rule; padding:8px 9px 6px; }
  .blk-head { display:flex; flex-direction:column; gap:3px;
    border-bottom:2px solid $ink; padding-bottom:7px; margin-bottom:6px; }
  .blk-name { font-family:$serif; font-weight:700; font-size:22px; letter-spacing:1px; }
  .blk-target { font-size:12px; }
  .tag-deg { font-size:11px; color:#F0A202; }
  .blk table { width:100%; border-collapse:collapse; }
  .blk td { padding:8px 0; border-bottom:1px solid $rule; font-size:14px;
    line-height:1.3; }
  .blk .pos { width:19px; padding-right:4px; }
  .blk .num { width:26px; text-align:right; padding-left:4px; }
  .blk .empty { font-size:13px; text-align:center; padding:12px 0; }
  .foot { margin-top:auto; padding-top:10px; border-top:1px solid $rule;
    font-size:13px; color:$dim; }""").substitute(
        w=PAGE_W, h=PAGE_H, bg=bg, ink=ink, dim=dim, rule=rule, accent=accent,
        serif=FONT_SERIF, sans=FONT_SANS)


def standings_page_html(page: dict) -> str:
    """第 6 页：五联赛周排名。

    版式 = 顶栏 + 报头 + **摘要头**（五队一行一个联赛）+ 五列完整积分榜 + 页脚来源行。
    摘要头那五行是**从各队页派生**的一句话摘要（名次 / 积分 / 最近一场比分），
    不是另写的一套文案。
    """
    bg = page.get("bg") or "#1A1A1A"
    ink = page.get("fg") or "#F6F3EC"
    dim = mix(bg, ink, 0.55)
    rule = mix(bg, ink, 0.25)
    accent = page.get("accent") or "#C8102E"

    # --- 摘要头：五队一行 ---
    sum_html = ""
    for item in page.get("summary") or []:
        pos_txt = (f"第 {item['pos']} · {item['pts']} 分"
                   if item.get("pos") is not None else "名次未取到")
        teaser = item.get("teaser") or ""
        # teaser 形如「意甲第 4 名｜30 分｜…」，摘要行里名次已单独一列，去掉重复段
        extra = teaser.split("｜")[2] if teaser.count("｜") >= 2 else ""
        mark = (' <span class="warn">（降级源）</span>'
                if item.get("degraded") else "")
        sum_html += (
            f'<tr><td class="lg">{esc(item.get("league_zh"))}</td>'
            f'<td class="tm">{esc(item.get("team") or "")}{mark}</td>'
            f'<td class="pp">{esc(pos_txt)}</td>'
            f'<td style="color:{dim}">{esc(extra)}</td></tr>')

    # --- 右档：来源与降级说明 ---
    notes = []
    for blk in page.get("blocks", []):
        kind = blk.get("source_kind") or ""
        if blk.get("degraded"):
            reason = blk.get("degraded_reason") or ""
            notes.append(f'<div><span class="warn">{esc(blk.get("league_zh"))}</span>'
                         f'：{esc(kind)} 源{("——" + esc(reason)) if reason else ""}</div>')
        else:
            notes.append(f'<div>{esc(blk.get("league_zh"))}：{esc(kind)} 源</div>')
    side_note = "".join(notes)

    blocks_html = ""
    for blk in page.get("blocks", []):
        rows_html = ""
        for row in blk.get("rows", []):
            is_target = bool(row.get("is_target"))
            style = f"color:{accent};font-weight:700;" if is_target else ""
            rows_html += (
                f'<tr><td class="pos" style="{style}">{row.get("pos")}</td>'
                f'<td class="tm" style="{style}">{esc(row.get("team"))}</td>'
                f'<td class="num">{row.get("pl") if row.get("pl") is not None else "—"}</td>'
                f'<td class="num">{row.get("pts") if row.get("pts") is not None else "—"}</td></tr>')
        if not rows_html:
            rows_html = (f'<tr><td colspan="4" class="empty" style="color:{dim}">'
                         '本轮未取到——留白，不填占位数字</td></tr>')
        tag = ""
        if blk.get("degraded"):
            kind = blk.get("source_kind")
            tag = (f'<span class="tag-deg">降级源 · {esc(kind)}</span>'
                   if kind and kind != "official" else '<span class="tag-deg">未取到</span>')
        blocks_html += f"""
    <div class="blk">
      <div class="blk-head">
        <span class="blk-name">{esc(blk.get('league_zh'))}</span>
        <span class="blk-target" style="color:{dim}">{esc(blk.get('target_team') or '')}
          {('第 ' + str(blk['target_pos']) + ' · ' + str(blk['target_pts']) + ' 分') if blk.get('target_pos') else ''}</span>
        {tag}
      </div>
      <table>{rows_html}</table>
    </div>"""

    week_iso = page.get("asof_iso") or ""
    right_top = (f"{esc(week_iso)} · 本期 6 版" if week_iso else "本期 6 版")

    return f"""<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>{esc(page.get('masthead_zh'))}</title>
<style>
{standings_css(bg, ink, dim, rule, accent)}
</style></head>
<body>
  <div class="topline">
    <span>{esc(page.get('issue_date'))}</span>
    <span class="mid">Five Leagues · Weekly Table</span>
    <span>{right_top}</span>
  </div>

  <div class="masthead">
    <div class="zh">{esc(page.get('masthead_zh'))}</div>
    <div class="en">{esc(page.get('masthead_en'))}</div>
  </div>

  <div class="lead">
    <div class="lead-main">
      <table class="sum">{sum_html}</table>
    </div>
    <aside class="lead-side">
      <div class="side-title">数据来源</div>
      <div class="side-note">{side_note}</div>
    </aside>
  </div>

  <div class="grid">{blocks_html}</div>
  <div class="foot">名次 / 场次 / 积分来自各联赛官方站；标「降级源」的联赛用的是非官方数据源，数字仅供参照。目标队那一行用强调色标出。</div>
</body></html>
"""


def render_page(page: dict) -> str:
    if page.get("kind") == "team":
        return team_page_html(page)
    if page.get("kind") == "standings":
        return standings_page_html(page)
    raise PageError(f"未知页类型：{page.get('kind')}")


def page_filename(page: dict) -> str:
    if page.get("kind") == "team":
        return f"page-{page['page_no']:02d}-{page['team']}.html"
    return f"page-{page['page_no']:02d}-standings.html"


def build(report: dict, out_dir: Path) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    for page in report.get("pages", []):
        target = out_dir / page_filename(page)
        target.write_text(render_page(page), encoding="utf-8")
        written.append(target)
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

    print("== build_pages 离线回归")

    # --- 颜色：亮底必须配深字 ---
    check("黄底（多特）选深字", pick_ink("#FDE100") == "#141210", pick_ink("#FDE100"))
    check("红底（米兰）对比度足够",
          contrast_ratio("#FB090B", pick_ink("#FB090B")) >= 4.5,
          f"{contrast_ratio('#FB090B', pick_ink('#FB090B')):.2f}")
    check("深蓝底（巴黎）选浅字", pick_ink("#004170") == "#FFFFFF", pick_ink("#004170"))
    check("非法颜色报错", _bad_color())
    check("混色在两端之间", mix("#FFFFFF", "#000000", 0.5) == "#808080",
          mix("#FFFFFF", "#000000", 0.5))

    # --- 一个最小队页 ---
    page = {
        "kind": "team", "page_no": 1, "team": "milan", "team_zh": "AC米兰",
        "team_en": "AC Milan", "league_zh": "意甲", "bg": "#FB090B", "fg": "#FFFFFF",
        "accent": "#000000", "masthead_zh": "米兰周报", "masthead_en": "ROSSONERI Weekly",
        "city_line": "Milano · Italia", "window_label": "截至 11.30",
        "asof_iso": "2026-11-30", "issue_date": "2026年11月30日 · 星期一",
        "headline": {"competition": "UEFA Europa League", "round": "Matchday 5",
                     "score": "2-4", "result": "胜", "result_phrase": "客胜",
                     "matchup": "Olympiacos — Milan", "date_label": "11.26 周四",
                     "has_match": True},
        "caption": "11.26 周四｜UEFA Europa League｜Olympiacos 2-4 Milan",
        "body": "截至 11.30，20 队参赛的意甲中，AC米兰 暂列意甲第 4 名，30 分（13 场）。"
                "近 2 场 1 胜 1 平；最近一场 11.26 周四 Olympiacos 2-4 Milan。",
        "selection_note": "最近一场已完赛（11.26 周四）· 更早 1 场见「近期赛果」",
        "sources": [{"kind": "match", "url": "https://example.invalid/milan"},
                    {"kind": "standings", "url": "https://example.invalid/seriea"}],
        "standings_slice": [{"pos": 3, "team": "Napoli", "pl": 13, "pts": 33},
                            {"pos": 4, "team": "Milan", "pl": 13, "pts": 30,
                             "is_target": True},
                            {"pos": 5, "team": "Roma", "pl": 13, "pts": 27}],
        "cross_refs": [{"no": "02", "title": "巴萨周报",
                        "desc": "西甲第 1 名｜39 分｜Barcelona 3-1 Atletico"},
                       {"no": "06", "title": "五联赛周排名",
                        "desc": "五联赛最新积分榜"}],
        "league_pos": 4, "league_pts": 30, "league_pl": 13,
        "finished_count": 4, "scheduled_count": 1, "recent_record": "1 胜 1 平",
        "recent_matches": [
            {"date": "2026-11-26", "date_label": "11.26 周四",
             "competition": "UEFA Europa League", "matchup": "Olympiacos — Milan",
             "score": "2-4", "result": "胜", "result_phrase": "客胜"},
            {"date": "2026-11-22", "date_label": "11.22 周日",
             "competition": "Serie A", "matchup": "Milan — Frosinone",
             "score": "1-1", "result": "平", "result_phrase": "主平"},
        ],
        "league_degraded": False,
        "league_source_kind": "official",
        "fixtures": [{"kind": "finished", "date_label": "11.26 周四",
                      "competition": "UEFA Europa League", "home": "Olympiacos",
                      "away": "Milan", "score": "2-4", "result": "胜", "side": "away"},
                     {"kind": "upcoming", "date": "2026-11-30", "competition": "Serie A",
                      "home": "Cagliari", "away": "Milan", "kickoff": "20:45",
                      "side": "away"}],
        "degraded": False, "gaps": [],
    }
    out = team_page_html(page)
    check("队页含报头", "米兰周报" in out)
    check("报头大名跨多个单词时不被截断（BVB 09／PARIS SAINT-GERMAIN 不丢字）",
          masthead_big_name("BVB 09 Weekly") == "BVB 09"
          and masthead_big_name("PARIS SAINT-GERMAIN Weekly") == "PARIS SAINT-GERMAIN"
          and masthead_big_name("ROSSONERI Weekly") == "ROSSONERI")
    check("队页背景色写进 CSS", "background:#FB090B" in out)
    check("队页含城市行", "Milano · Italia" in out)
    check("队页含名次条", "意甲第 4 · 30 分" in out)
    check("队页含比分卡", "2-4" in out and "胜" in out)
    check("队页含未赛卡与开球时间", "20:45" in out)
    check("队页不含占位符", "TODO" not in out and "None" not in out and "undefined" not in out)

    # --- CSS 里的长度必须带单位（`width:1080 px` 是**非法** CSS，页面高度会失效）---
    check("页面尺寸写进 CSS 时不带空格（否则 body 高度失效、底部赛程卡被顶上来）",
          "width:1080px" in out and "height:1440px" in out
          and "1080 px" not in out and "1440 px" not in out,
          out[out.find("html, body"):out.find("html, body") + 60])

    # --- 新版面结构：左文右档 + 翻页看点 + 三列赛程卡 ---
    check("右栏有「官方赛果存档」", "官方赛果存档" in out)
    check("右栏有官方积分榜切片且目标队高亮",
          "官方积分榜" in out and 'class="me"' in out, out.count('class="me"'))
    check("翻页看点列的是**别页**摘要",
          "巴萨周报" in out and "39 分" in out and "五联赛周排名" in out)
    check("正文段写进版面", "截至 11.30" in out and "暂列" in out)
    check("正文写近期战绩与最近一场", "近 2 场 1 胜 1 平" in out and "最近一场" in out)
    check("选取说明写进版面", "最近一场已完赛" in out)
    check("来源主机写进版面", "example.invalid" in out)
    check("信息条中段写的是近期口径（近 N 场 + 战绩 + 未赛）",
          "近 2 场 1 胜 1 平 · 未赛 1 场" in out,
          out[out.find('class="bar"'):out.find('class="bar"') + 260])
    check("页面文案不再出现「本周」", "本周" not in out,
          str([ln for ln in out.splitlines() if "本周" in ln][:3]))
    check("左栏列出近期赛果（两场都在）",
          "近期赛果" in out and "Olympiacos — Milan" in out
          and "Milan — Frosinone" in out)
    check("顶栏右段写基准日与版数", "2026-11-30 · 本期 6 版" in out)
    check("底部赛程卡是分栏结构", out.count('class="fx"') == 2, str(out.count('class="fx"')))

    # --- 结果为空 → 不渲染空徽章框（PNG 上看着像个「=」字）---
    no_res = dict(page, fixtures=[dict(page["fixtures"][0], result="")])
    out_nores = team_page_html(no_res)
    check("结果为空时不渲染徽章框", '<span class="fx-badge"' not in out_nores,
          out_nores.count('<span class="fx-badge"'))

    # --- 三列赛程卡 ---
    three = dict(page, fixtures=list(page["fixtures"]) + [
        {"kind": "upcoming", "date": "2026-12-06", "competition": "Serie A",
         "home": "Milan", "away": "Parma", "kickoff": "20:45", "side": "home"}])
    out3c = team_page_html(three)
    check("三列赛程卡都渲出来", out3c.count('class="fx"') == 3,
          str(out3c.count('class="fx"')))

    # --- 降级页必须显式标注 ---
    deg = dict(page, league_degraded=True, gaps=["AC米兰：积分榜未取到"])
    out2 = team_page_html(deg)
    check("降级页标注「降级源」", "降级源" in out2)
    check("降级页写明缺口", "积分榜未取到" in out2)

    # --- 无数据页：留白不编 ---
    empty = dict(page, fixtures=[], headline={}, league_pos=None, league_pts=None)
    out3 = team_page_html(empty)
    check("无数据页留白（不编比赛）", "数据缺口，不填占位" in out3)
    check("无数据页名次写「未取到」", "名次未取到" in out3)

    # --- 排名页 ---
    sp = {"kind": "standings", "page_no": 6, "masthead_zh": "五联赛周排名",
          "masthead_en": "Five Leagues Weekly Table", "bg": "#1A1A1A",
          "fg": "#F6F3EC", "accent": "#C8102E",
          "asof_iso": "2026-11-30", "issue_date": "2026年11月30日 · 星期一",
          "summary": [
              {"league": "seriea", "league_zh": "意甲", "team": "AC米兰",
               "pos": 4, "pts": 30, "teaser": "意甲第 4 名｜30 分｜Olympiacos 2-4 Milan",
               "degraded": False},
              {"league": "ligue1", "league_zh": "法甲", "team": "巴黎圣日耳曼",
               "pos": 1, "pts": 29, "teaser": "法甲第 1 名｜29 分",
               "degraded": True},
          ],
          "blocks": [
              {"league": "seriea", "league_zh": "意甲", "rows": [
                  {"pos": 4, "team": "Milan", "pl": 13, "pts": 30}],
               "target_team": "AC米兰", "target_pos": 4, "target_pts": 30,
               "degraded": False, "source_kind": "official"},
              {"league": "ligue1", "league_zh": "法甲", "rows": [],
               "target_team": "巴黎圣日耳曼", "degraded": True, "source_kind": "fallback",
               "degraded_reason": "官方站抓不到表格数据"},
          ]}
    out4 = standings_page_html(sp)
    check("排名页含 5 联赛标题位", "意甲" in out4 and "法甲" in out4)
    check("排名页标出降级源", "降级源" in out4)
    check("排名页空块留白", "留白，不填占位数字" in out4)
    check("排名页含目标队名次", "第 4 · 30 分" in out4)
    check("排名页目标队那一行有高亮标记",
          'class="pos" style="color:' in out4 or "font-weight:700" in out4,
          out4.count("font-weight:700"))
    check("排名页有摘要头（五队一行）",
          "AC米兰" in out4 and "巴黎圣日耳曼" in out4 and "意甲" in out4)
    check("排名页摘要头带最近一场比分", "Olympiacos 2-4 Milan" in out4, out4[:200])
    check("排名页数据来源档写明降级原因", "官方站抓不到表格数据" in out4)
    check("排名页顶栏有基准日", "2026-11-30 · 本期 6 版" in out4)

    # --- 未知页类型必须报错 ---
    try:
        render_page({"kind": "bogus"})
        check("未知页类型必须报错", False, "没抛异常")
    except PageError:
        check("未知页类型必须报错", True)

    # --- 页面尺寸写死 1080×1440（小红书 3:4 原生）---
    check("页面尺寸 1080×1440", PAGE_W == 1080 and PAGE_H == 1440)

    print()
    if failures:
        print(f"selftest：**未过** —— {len(failures)} 条：")
        for f in failures:
            print(f"  - {f}")
        return 1
    print("selftest：全过")
    return 0


def _bad_color() -> bool:
    try:
        _hex_to_rgb("not-a-color")
        return False
    except PageError:
        return True


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="周报版面数据模型 → HTML")
    ap.add_argument("--report", help="build_report.py 的产出 JSON")
    ap.add_argument("--out", help="HTML 输出目录")
    ap.add_argument("--selftest", action="store_true", help="离线回归（不联网）")
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    if not args.report or not args.out:
        print("需要 --report 与 --out（或跑 --selftest）", file=sys.stderr)
        return 2
    report = json.loads(Path(args.report).read_text(encoding="utf-8"))
    written = build(report, Path(args.out))
    for p in written:
        print(f"wrote {p}")
    print(f"共 {len(written)} 页")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except PageError as exc:
        print(f"build_pages 失败：{exc}", file=sys.stderr)
        sys.exit(2)
