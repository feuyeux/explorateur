import re
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent / "ligue1-wiki.html"
url = "https://en.wikipedia.org/wiki/2026%E2%80%9327_Ligue_1"
req = urllib.request.Request(url, headers={"User-Agent": "weekly-report-skill/1.0"})
with urllib.request.urlopen(req, timeout=60) as resp:
    raw = resp.read().decode("utf-8", errors="replace")

i = raw.find('id="League_table"')
seg = raw[i:]
ts = seg.find("<table")
te = seg.find("</table>", ts)
if ts < 0 or te < 0:
    raise SystemExit("没找到完整的 <table>…</table>")
tbl = seg[ts:te + len("</table>")]
print("table bytes", len(tbl), "closed:", tbl.endswith("</table>"))

head = (
    "<!-- 抓取自 https://en.wikipedia.org/wiki/2026%E2%80%9327_Ligue_1 -->\n"
    "<!-- 抓取日 2026-12-01。降级源：法甲官方站抓不到机器可读的积分榜表格。 -->\n"
    "<!-- 只保留 League table 锚点后的第一个 <table>，供 scripts/standings.py 离线回归。 -->\n"
    '<span id="League_table"></span>\n'
)
OUT.write_text(head + tbl, encoding="utf-8")
print("wrote", OUT, OUT.stat().st_size)
