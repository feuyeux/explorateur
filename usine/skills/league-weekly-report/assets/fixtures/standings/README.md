# 积分榜解析夹具

这五份是**官方站实抓样本的裁剪版**，用途是给 `scripts/standings.py` 做离线回归（`--selftest`）。

| 文件 | 来源 | 形态 |
|---|---|---|
| `premierleague.md` | `premierleague.com/en/tables/premier-league/2026-27` | markdown 表，队名列是「徽章图片 + 队名」的复合单元格，Pos 列带 `<br>` 与 aria 文本 |
| `bundesliga.md` | `bundesliga.com/en/bundesliga/table` | markdown 表，队名列是「徽章图片 + 缩写 + 全名」的复合单元格，胜平负挤在一列 `7-3-1` |
| `laliga.md` | `laliga.com/en-GB/laliga-easports/standing` | **不是 markdown 表**：表头与每个数值各占一行，扁平序列 |
| `seriea.md` | `en.legaseriea.it/serie-a/standings` | markdown 表，POS 与 CLUB 挤在同一列 |
| `ligue1-wiki.md` | `en.wikipedia.org/wiki/2026–27_Ligue_1` | **降级源**：维基的 `## League table` 段（法甲官方站抓不到表格数据） |

裁剪规则：只保留表头行与数据行（外加来源注释头），丢掉导航、页脚与广告段——**解析器只该依赖表格本身的形态**，导航段的增删不该影响判定。

⚠️ **法甲那一份是降级源，不是官方源。** `ligue1.com` 的表格页在实抓中只返回俱乐部 logo 列表、没有表格数据（见 `references/league-fact-sources.md`）。`standings.py` 必须把这件事写进产物的 `source_kind` / `degraded` 字段，让版面显式标注降级——**不许把维基的数当官方数**。
