# 收尾：素材交付与发布词口径

> 收尾这一步只做两件事：**交付 6 张版面 PNG**（含发布词的事实源表）。
> **发布执行不在这条线上**——写文案归 `publish-copy`，投递归 `multilingual-video-publishing`。
> 本文件写的是**赛事周报域的接缝**：哪些事实能上文案、交付物是什么、门怎么过。

## 产物形态

| 产物 | 形态 | 尺寸 | 归属 |
|---|---|---|---|
| 队页 | 静态版面 PNG | 1080×1440（3:4） | `build/png/page-0N-<team>.png` |
| 排名页 | 静态版面 PNG | 1080×1440（3:4） | `build/png/page-06-standings.png` |
| 数字溯源表 | JSON | — | `publish/facts.json` |

**没有成片、没有音频、没有 BGM。** 周报是静态版面，别给它配上音乐床或旁白——那不是这条线的东西。

**多图笔记发布器未实现**：仓库里的 `packages/publish` 只支持视频投稿 + 换封面，**没有小红书多图笔记的上传能力**。所以本 skill 的交付终点是「素材 + 发布词」——真要发，得由发布执行那侧另想办法（或者把 6 页拼成一条视频，那是另一条线的事）。

## 数字溯源表

`build_publish_facts.py` 产出 `publish/facts.json`，里面每个数都有出处：

- 本周比赛的比分 / 日期 / 轮次 ← `resolve_week.py`；
- 联赛名次 / 积分 / 场次 / 胜平负 / 进失球 ← `standings.py`；
- 页数 / 周区间 ← `build_report.py`。

**发布词里出现的每个数字都要能在这张表里找到**，否则 `feuille copy check --facts` 报「编造规格」。不给 `--facts` 时这道门是 SKIP——**SKIP 不是 PASS**。

**不能进文案的数**：工艺参数（页边距、缩放、字号）、页码、以及**周报页面上没出现过的任何数字**。表里没有就是没有出处。

### 降级数据怎么写进文案

法甲积分榜走的是降级源（维基）。文案里引用法甲名次时，**应当照实说明来源**（「据维基百科统计」这类），或者干脆不引用法甲的名次。**把降级源的数当官方数写进标题**是编造规格的变体——机检抓不到，但读者会被误导。

## 交付清单

一批周报交付时给这几样：

1. **6 张 PNG**（`build/png/`）；
2. **版面数据模型**（`build/report.json`）——每个数带来源，可复核；
3. **数字溯源表**（`publish/facts.json`）；
4. **缺口清单**——`report.json` 的 `gaps`：哪些数据没取到、为什么、页面怎么标的；
5. **人眼复核记录**——看图看到什么（底色对不对、留白是否得体、字体有没有缺字）。

第 4 与第 5 项**不许省**。第 4 项是诚实问题（哪些是编的——答案是没有，但要说清哪些是空的）；第 5 项是正确性问题（机检判不出版面好不好看）。

## 发布词怎么接

```bash
# 1) 事实源表（本 skill 出）
python3 <skill>/scripts/build_publish_facts.py --week build/week.json \
    --standings build/standings.json --report build/report.json \
    --out publish/facts.json

# 2) 写文案（publish-copy skill 的活）
#    —— 平台规格、标题字数、话题标签、互动钩子都按 publish-copy 的 SKILL.md

# 3) 机检（publish-copy skill 的活）
feuille copy check publish/ --platform xiaohongshu --facts publish/facts.json
```

小红书标题 ≤ **20 字**、末话题后留一个尾随空格——那是 `publish-copy` 的判据，本 skill 不重复定义。

## 已知缺口

| 缺口 | 现状 | 影响 |
|---|---|---|
| 多图笔记发布器 | `packages/publish` 只支持视频投稿 | 交付终点是「素材 + 发布词」，不代发 |
| 引语自动抽取 | 本 skill 只在官方页已有叙述时才刊出，**不做自动摘取** | 头条引语目前由人工按官方原文填入版面模型；自动抽取是下一段的活 |
| 比赛配图 | 不抓官方照片 | 版面不放实拍图；参考图那种右侧配图位本版留白 |
| 场外 / 颁奖 / 人物栏目 | 目录位保留，内容取决于官方页是否有对应叙述 | 取不到就留白，不编 |
