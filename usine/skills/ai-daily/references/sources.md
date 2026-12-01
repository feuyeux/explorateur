# 信源矩阵 —— 29 家

信源清单的**唯一事实源是 `scripts/sources.mjs`**（每家带 `weight` / `focus` / `windowHours` / `maxItems` / `notes`）。本文件是它的**人读版**，改名单只改 `sources.mjs`。

## 按栏目

| 栏目 | 信源 |
|---|---|
| 一手发布（model） | OpenAI News / OpenAI Blog / Google AI / Apple ML / OpenRouter Models |
| 论文研究（paper） | Google DeepMind / Google Research / Microsoft Research / arXiv cs.AI / arXiv cs.CL / HuggingFace Daily Papers |
| 开源生态（oss） | HuggingFace Blog / HuggingFace Trending / GitHub 新仓库 / Show HN |
| 工具应用（tool） | Google Developers / AWS Machine Learning / TechCrunch AI / The Verge AI / MarkTechPost / Hacker News 首页 / InfoQ 中文 |
| 算力基建（infra） | NVIDIA Blog / SemiAnalysis / 雷峰网 |
| 政策安全（policy） | Ars Technica AI / MIT Tech Review |

**六栏每栏至少一家**——空栏目 = 漏抓，不是「今天没有」（有单测盯着）。

## 相关性档位（`focus`）

| 档位 | 含义 | 判定 |
|---|---|---|
| `ai` | 这家本身就是 AI 专题 | 默认收录，只过滤明确的垃圾（路由别名、SEO 农场仓库） |
| `general` | 泛科技媒体 | **必须命中 AI 词表**才收，否则判 `not-ai` |

**为什么必须分档**：泛科技源今天送来的是车展、电池、基因、谜题日历。2026-12-01 实测 224 条里 71 条与 AI 无关——不设这道闸，三成版面被挤掉。

⚠️ **AI 词表刻意不含 crypto / privacy / security / robotics / cloud / automation**：它们各有大量非 AI 用法（币圈、安全新闻、工业机器人、天气），放进去会把泛科技新闻全放进来。

## 时间窗覆盖（`windowHours`）

只有**日期系统性滞后**的源才给宽窗：

| 源 | 窗 | 原因 |
|---|---|---|
| arXiv cs.AI / cs.CL | 72h | 公布延迟一天；且必须按 `lastUpdatedDate` 排序（`submittedDate` 落后一天，实测按它排序最新一条是 11-28） |
| HuggingFace Daily Papers | 168h | 条目带的是**论文自身发表日**（`date=2026-12-01` 的列表里论文是 11-26） |
| 其余 | 全局 48h | — |

**低频源不给宽窗**：NVIDIA / Apple ML / DeepMind / SemiAnalysis 一周更一篇，用宽窗捞旧闻才是真的不实时。它们某期为 0 条是**诚实**的。

## 抓取坑（实测踩过的，别重试）

| 信源 | 坑 | 解法 |
|---|---|---|
| TechCrunch | 默认 UA 被 403 | 自定义 UA `ai-daily/1.0` |
| Anthropic RSS | 404 | 不在名单里 |
| 机器之心 | 返回 HTML 不是 feed | 不在名单里 |
| 36kr | feed 里没有 item | 不在名单里 |
| VentureBeat | 429 | 不在名单里 |
| hnrss.org | 超时 | 改用 Algolia API |
| arXiv | 排序字段选错就一条不剩 | `sortBy=lastUpdatedDate` |
| HuggingFace Daily Papers | 默认列表是「今天浏览最多的」不是「今天的」 | `?date={YYYY-MM-DD}` |
| Show HN | `search` 端点按热度排，最新一条是上月 | `search_by_date` + `numericFilters=created_at_i>{SINCE_UNIX}` |
| InfoQ 中文 | RSS description 无正文（只有导流链接，且双重转义） | 摘要留白，不硬编 |
| 全局 | 并发抓取会饿死 | 每源独立超时 + try/catch，单源失败不拖垮整批 |

## 抓取层的三条硬纪律

1. **单源失败不拖垮整批**——每源独立 try/catch，失败记「失败 + 原因」，其余照常入册。
2. **失败不是 0 条**——失败在产物里显示为「失败」，`count` 写 `null` 而不是 `0`。
3. **无 XML 依赖**——RSS/Atom 用 `fetch.mjs` 里的容错解析器（标签扫描 + 实体解码）。只解 5 个字段，引 XML 库反而多一份依赖漂移。

## 归一化后的条目形状

```js
{ id, title, url, sourceId, sourceName, section, lang, weight,
  publishedAt /* ISO | null */, summary /* 纯文本 */, meta }
```

- `summary` 数据层上限 **800 字符**（中文媒体的 description 常是整篇正文）。
- `meta` 装**站点热度指标**（HN 分数与评论数、模型下载数与点赞数）——它们是元数据，不是正文，绝不进摘要。
- 弯引号在数据层统一成 ASCII（U+2019 在中文衬线字体里是全角字形，英文专名里会渲染成 `Anthropic’ s`）。
