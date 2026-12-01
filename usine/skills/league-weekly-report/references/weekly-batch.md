# 周产线：一次做完「本周五队」的周报

「本周五支球队各出一版周报」是这条产线的**周期性需求**，不是一次性的：默认阵容五队（意甲 AC米兰 / 西甲 巴塞罗那 / 英超 利物浦 / 德甲 多特蒙德 / 法甲 巴黎圣日耳曼），一个自然周里五队各出一页 + 一页五联赛排名。

**单页的作业细节（口径 / 事实源 / 版面 / 机检）以 SKILL.md 与 [page-layout.md](page-layout.md) 为准**，本文件只写「整批周报」特有的东西。

## 口径先定：本周 = asof 所在自然周

- 「本周」用 `scripts/resolve_week.py --asof <日期>` 解析，**不要手翻赛程页**：它给每队的本周候选、按开球时间取最晚、把数据缺口写进 `gaps`；
- **基准日选哪一天有讲究**：周一到周日的周里，周一才开赛、到周三时本周的比赛还没踢完，`resolve_week.py` 会如实报「本周无已完赛」。**要出「上周回顾」用上周的周一**（如 2026-11-30 那期周报，基准日取 2026-11-29）；
- 事实先集中落一份 `build/week.json`（每队带选取依据与 `gaps`），五队并行作业都只读它——**禁止各 worker 各自抓页、各编各的**；
- **积分榜单独抓一次**（`standings.py`）：五个联赛的排名是同一批数据，五页队页与第 6 页排名页共用同一份 `build/standings.json`。**一个联赛只抓一次**——五个 worker 各抓一遍既慢，又可能出现「同一联赛两页显示不同名次」。

## 并发分工

周报线**不需要并发**——三步脚本各跑一次就完事（抓事实 → 抓积分榜 → 组装 → 出版面 → 渲图），没有「一支队一条产线」那种工作量。

真要并行（比如同时出多个周的），按**周**分目录，不要按队分：

```
<项目根>/
  week-2026-11-29/
    build/week.json          # 事实先集中在这
    build/standings.json
    build/report.json
    build/pages/*.html
    build/png/*.png
    publish/facts.json
```

**事实集中、页面各写**——每个 worker 只写自己的 `week-*` 目录，共享目录只读。

## 整批的流水线命令

```bash
cd <项目根>/week-2026-11-29/
SKILL=../../../skills/league-weekly-report/scripts

# ① 事实
python3 $SKILL/resolve_week.py --asof 2026-11-29 --out build/week.json
python3 $SKILL/standings.py --out build/standings.json

# ② 组装 + 出版面 + 渲图
python3 $SKILL/build_report.py --week build/week.json \
    --standings build/standings.json --out build/report.json
python3 $SKILL/build_pages.py --report build/report.json --out build/pages/
python3 $SKILL/render_pages.py --pages build/pages/ --out build/png/

# ③ 判据 + 发布词事实表
python3 $SKILL/check_pages.py --report build/report.json --png build/png/
python3 $SKILL/build_publish_facts.py --week build/week.json \
    --standings build/standings.json --report build/report.json \
    --out publish/facts.json
```

**产物落位**：内容项目产物落 `<项目根>/week-<日期>/`（`usine/examples/` 下），**不在仓库根、不在 skill 目录**。skill 目录只放资产与脚本。

## 失败处置：分三种，别混

| 情形 | 现象 | 怎么办 |
|---|---|---|
| **环境抖动** | 抓取返回半截页面 / 退出码非零 | 重跑该步。`standings.py` 内部已带 3 次重试；仍失败再查是不是页面真改版 |
| **事实源缺口** | 某队 `status=data_gap`（如意甲赛程面抓不动） | **页面留白 + 记进 `gaps`**，不许拿别的数据源悄悄补。收口时在交付说明里点名这一项 |
| **事实源改版** | 重试 3 次仍解析不出表格 | 改 `assets/leagues.json` 的适配器（不是改解析器的猜），改完重跑 `standings.py --selftest` |

⚠️ **「量不到」不等于「没有」。** `resolve_week.py` 的 `data_gap` 意思是「这个数据面答不出来」，不是「本周没比赛」。两者的区别在周报里是实质性的：前者页面留白并说明原因，后者页面写「本周无已完赛」。

## 收口：机检过了还要人眼

`check_pages.py` 全绿只说明**一致**（页数、顺序、底色、数字对账、降级标注、尺寸）。收口人必须**自己打开 6 张 PNG 看一遍**：

- 底色对不对、字看不看得清（多特黄底那页尤其要看）；
- 留白的地方是不是该留白（不该是「忘了填」）；
- 引语段有没有官方来源支撑；
- 黑色信息条上的名次与第 6 页排名页**是不是同一个数**（同一份 `standings.json`，但人眼要确认渲染没串页）。

**抽帧 / 看图这一步不许省。** 渲染链的错（页序串了、底色没生效、字体缺字变方框）**机检全都判不出来**——它判的是数据，不是像素长什么样。
