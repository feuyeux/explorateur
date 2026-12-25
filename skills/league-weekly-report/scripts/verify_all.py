#!/usr/bin/env python3
"""verify_all.py — league-weekly-report 的一条命令全验收。

SKILL.md 的「每一步的验收判据」有多行，能离线机检的是一组 selftest；验收靠
agent 逐条记得跑，缺一环就是静默半成品。本脚本把全部 selftest 聚合成一个
退出码（任何一环非零 = 整体非零）。

用法：
    python3 scripts/verify_all.py                     # 全部 selftest（全离线，不联网）
    python3 scripts/verify_all.py --report report.json # 加判一份版面数据模型
    python3 scripts/verify_all.py --png build/png/     # 加判成品 PNG

各 selftest 都是纯函数回归，**不碰浏览器、不联网**——真渲染走
`render_pages.py` 的实跑路径。跑批机检不该依赖网络：那会让「环境抖动」
冒充「判据坏了」。
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKILL_DIR = HERE.parent

# (名字, 命令) —— 全部离线；名字只进报告，不进判定
SELFTESTS: list[tuple[str, list[str]]] = [
    ("resolve_match（解析夹具 + 判别逻辑负例）",
     [sys.executable, str(HERE / "resolve_match.py"), "selftest"]),
    ("resolve_week（最近一场判定 + 滚动窗口 + 默认阵容 + 俱乐部赛程兜底）",
     [sys.executable, str(HERE / "resolve_week.py"), "--selftest"]),
    ("uefa_facts（欧战接口事件归一 + 未识别子键不静默丢弃）",
     [sys.executable, str(HERE / "uefa_facts.py"), "--selftest"]),
    ("standings（五联赛积分榜解析 + 降级标注 + URL 占位符）",
     [sys.executable, str(HERE / "standings.py"), "--selftest"]),
    ("build_report（版面数据模型 + 留白纪律 + 队名匹配）",
     [sys.executable, str(HERE / "build_report.py"), "--selftest"]),
    ("build_pages（版面 HTML + 底色对比度 + 降级标注）",
     [sys.executable, str(HERE / "build_pages.py"), "--selftest"]),
    ("render_pages（PNG 尺寸解析 + CLI 形状 + 空目录必报错）",
     [sys.executable, str(HERE / "render_pages.py"), "--selftest"]),
    ("check_pages（成品判据：页数/顺序/数字对账/降级/留白）",
     [sys.executable, str(HERE / "check_pages.py"), "--selftest"]),
    ("check_roster（球员称呼口径 + 缺字段/重名反例）",
     [sys.executable, str(HERE / "check_roster.py"), "selftest"]),
    ("build_publish_facts（发布词数字溯源表派生与自检）",
     [sys.executable, str(HERE / "build_publish_facts.py"), "--selftest"]),
]


def run(name: str, cmd: list[str]) -> int:
    print(f"== {name}")
    proc = subprocess.run(cmd, cwd=str(SKILL_DIR))
    print()
    return proc.returncode


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(
        description="league-weekly-report 全验收聚合（selftest + 可选成品判据）")
    ap.add_argument("--report", help="report.json 路径；给了就连版面判据一起跑")
    ap.add_argument("--png", help="PNG 目录；给了就连成品像素判据一起跑")
    args = ap.parse_args(argv)

    jobs: list[tuple[str, list[str]]] = list(SELFTESTS)
    if args.report:
        cmd = [sys.executable, str(HERE / "check_pages.py"), "--report", args.report]
        if args.png:
            cmd += ["--png", args.png]
        jobs.append(("check_pages 成品判据", cmd))

    failed: list[str] = []
    for name, cmd in jobs:
        if run(name, cmd) != 0:
            failed.append(name)

    if failed:
        print(f"全验收：**未过** —— {len(failed)}/{len(jobs)} 环失败：")
        for name in failed:
            print(f"  - {name}")
        return 1
    print(f"全验收：{len(jobs)}/{len(jobs)} 环通过")
    print("⚠️ 机检只管「一致」：版面是否好看、留白是否得体，仍要人眼过一遍 PNG。")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
