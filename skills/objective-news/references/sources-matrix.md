# sources-matrix —— 12 语 × 国家 × 信源矩阵（2026-12-21 本机实测）

**口径**：每条信源均在本机逐条实测通过——HTTP 200 + 返回体是合法 RSS/Atom（含 item/entry、标题、链接、日期）+ 最新条目落在 2026-12。信源以「该国国内媒体 / 该语种出版」为准；聚合源（Google News 本地化 RSS）只在本土 feed 缺失或不可达的国家兜底，版面带「聚合跳转」标注。

- 语种顺序：one-page-poster §Conventions 规范序去掉中文、末尾追加意大利语。
- 立场枚举：private=私营，public=公共（公营广播/大学媒体），state=国营（国家所有/国家通讯社/俄国营分支），exile=流亡媒体（注册地不在覆盖国），aggregator=聚合源（Google News 本地化 RSS，条目链接为 Google 跳转地址）。
- 星号 `*` 表示该源本次实测最新条目可能偏旧，24h 窗内可能无条目。

## 英语（en · English · en-US · 5 国）

### 美国（US）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| The New York Times | https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml | 私营 | 1 |  |
| NPR | https://feeds.npr.org/1001/rss.xml | 公共 | 0.9 |  |
| The Washington Post | https://feeds.washingtonpost.com/rss/national | 私营 | 0.95 |  |

### 英国（GB）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| The Telegraph | https://www.telegraph.co.uk/rss.xml | 私营 | 0.95 |  |
| Sky News | https://feeds.skynews.com/feeds/rss/uk.xml | 私营 | 0.9 |  |

### 加拿大（CA）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Global News | https://globalnews.ca/feed/ | 私营 | 0.9 |  |
| National Post | https://nationalpost.com/feed | 私营 | 0.9 |  |

### 澳大利亚（AU）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Google News 澳大利亚版 | https://news.google.com/rss?hl=en-AU&gl=AU&ceid=AU:en | 聚合源 | 0.7 | 聚合跳转 |

### 爱尔兰（IE）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| RTÉ | https://www.rte.ie/feeds/rss/?index=/news/ | 公共 | 0.9 |  |
| The Irish Times | https://www.irishtimes.com/arc/outboundfeeds/rss/?outputType=xml | 私营 | 0.9 |  |
| TheJournal.ie | https://www.thejournal.ie/feed/ | 私营 | 0.85 |  |

## 德语（de · Deutsch · de-DE · 5 国）

### 德国（DE）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Deutschlandfunk | https://www.deutschlandfunk.de/nachrichten-100.rss | 公共 | 0.95 |  |
| Die Zeit | https://newsfeed.zeit.de/index | 私营 | 0.95 |  |
| Deutsche Welle | https://rss.dw.com/rdf/rss-de-all | 公共 | 0.9 |  |

### 奥地利（AT）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Der Standard | https://www.derstandard.at/rss | 私营 | 0.9 |  |
| Die Presse | https://www.diepresse.com/rss | 私营 | 0.9 |  |

### 瑞士（CH）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Blick | https://www.blick.ch/news/rss.xml | 私营 | 0.85 |  |
| 20 Minuten | https://partner-feeds.20min.ch/rss/20minuten | 私营 | 0.85 |  |

### 卢森堡（LU）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Luxemburger Wort | https://www.wort.lu/de/rss | 私营 | 0.8 |  |

### 比利时（BE）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Google News 比利时德语版 | https://news.google.com/rss?hl=de&gl=BE&ceid=BE:de | 聚合源 | 0.7 | 聚合跳转 |

## 法语（fr · Français · fr-FR · 5 国）

### 法国（FR）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| franceinfo | https://www.franceinfo.fr/titres.rss | 公共 | 0.95 |  |
| Le Figaro | https://www.lefigaro.fr/rss/figaro_actualites.xml | 私营 | 0.95 |  |
| BFM TV | https://www.bfmtv.com/rss/news-24-7/ | 私营 | 0.9 |  |
| 20 Minutes | https://www.20minutes.fr/feeds/rss-une.xml | 私营 | 0.85 |  |

### 加拿大（CA）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Le Devoir | https://www.ledevoir.com/rss/manchettes.xml | 私营 | 0.9 |  |
| Noovo Info | https://www.noovo.info/arc/outboundfeeds/rss/category/nouvelles/politique | 私营 | 0.8 |  |

### 比利时（BE）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| La Libre Belgique | https://www.lalibre.be/arc/outboundfeeds/rss/?outputType=xml | 私营 | 0.9 |  |

### 瑞士（CH）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Google News 瑞士法语版 | https://news.google.com/rss?hl=fr&gl=CH&ceid=CH:fr | 聚合源 | 0.7 | 聚合跳转 |

### 科特迪瓦（CI）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Fraternité Matin | https://www.fratmat.info/rssFeed/0 | 国营 | 0.8 |  |
| Abidjan.net | https://news.abidjan.net/rss/societe.xml | 私营 | 0.8 |  |
| AIP 国家通讯社 | https://aip.ci/feed/ | 国营 | 0.75 |  |

## 西班牙语（es · Español · es-ES · 5 国）

### 墨西哥（MX）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| El Financiero | https://www.elfinanciero.com.mx/arc/outboundfeeds/rss/?outputType=xml | 私营 | 0.9 |  |
| Excélsior | https://www.excelsior.com.mx/rss | 私营 | 0.9 |  |

### 西班牙（ES）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| El Mundo | https://www.elmundo.es/rss/portada.xml | 私营 | 0.95 |  |
| La Vanguardia | https://www.lavanguardia.com/rss/home.xml | 私营 | 0.9 |  |
| 20minutos | https://www.20minutos.es/rss/ | 私营 | 0.85 |  |

### 哥伦比亚（CO）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| La Silla Vacía | https://www.lasillavacia.com/feed/ | 私营 | 0.85 |  |
| Portafolio | https://www.portafolio.co/rss/economia.xml | 私营 | 0.85 |  |

### 阿根廷（AR）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| La Nación | https://www.lanacion.com.ar/arc/outboundfeeds/rss/?outputType=xml | 私营 | 0.95 |  |
| Infobae | https://www.infobae.com/arc/outboundfeeds/rss/ | 私营 | 0.9 |  |
| TN | https://tn.com.ar/arc/outboundfeeds/rss/?outputType=xml | 私营 | 0.9 |  |

### 智利（CL）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| The Clinic | https://www.theclinic.cl/feed/ | 私营 | 0.85 |  |
| Radio Universidad de Chile | https://radio.uchile.cl/feed/ | 公共 | 0.8 |  |
| CIPER Chile | https://www.ciperchile.cl/feed/ | 私营 | 0.85 |  |

## 俄语（ru · Русский · ru-RU · 5 国）

### 俄罗斯（RU）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| РБК | https://rssexport.rbc.ru/rbcnews/news/30/full.rss | 私营 | 0.95 |  |
| Коммерсантъ | https://kommersant.ru/RSS/news.xml | 私营 | 0.95 |  |
| Лента.ру | https://lenta.ru/rss/news | 私营 | 0.85 |  |
| Интерфакс | https://www.interfax.ru/rss.asp | 私营 | 0.95 |  |
| ТАСС | https://tass.ru/rss/v2.xml | 国营 | 0.9 |  |
| РИА Новости | https://ria.ru/export/rss2/archive/index.xml | 国营 | 0.9 |  |
| Meduza | https://meduza.io/rss/all | 流亡媒体 | 0.7 | 流亡媒体，拉脱维亚注册 |

### 白俄罗斯（BY）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| БелТА | https://www.belta.by/rss | 国营 | 0.85 |  |
| Минск-Новости | https://minsknews.by/feed/ | 国营 | 0.75 |  |
| Sputnik Беларусь | https://sputnik.by/export/rss2/archive/index.xml | 国营 | 0.6 | 俄罗斯国营分支 |

### 哈萨克斯坦（KZ）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Total.kz | https://www.total.kz/rss/ | 私营 | 0.85 |  |
| Kazakhstan Today | https://www.kt.kz/rus/rss | 私营 | 0.85 |  |
| Sputnik Казахстан | https://ru.sputnik.kz/export/rss2/archive/index.xml | 国营 | 0.6 | 俄罗斯国营分支 |

### 吉尔吉斯斯坦（KG）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| 24.kg | https://24.kg/rss/ | 私营 | 0.85 |  |
| Kloop | https://kloop.kg/feed/ | 私营 | 0.85 |  |
| Sputnik Кыргызстан | https://ru.sputnik.kg/export/rss2/archive/index.xml | 国营 | 0.6 | 俄罗斯国营分支 |

### 乌兹别克斯坦（UZ）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Podrobno.uz | https://podrobno.uz/rss/ | 私营 | 0.85 |  |
| Daryo.uz | https://daryo.uz/ru/rss | 私营 | 0.85 |  |
| Vesti.uz | https://www.vesti.uz/feed | 私营 | 0.8 |  |
| Gazeta.uz | https://www.gazeta.uz/ru/rss/ | 私营 | 0.85 |  |

## 希腊语（el · Ελληνικά · el-GR · 2 国）

### 希腊（GR）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Ναυτεμπορική | https://www.naftemporiki.gr/feed/ | 私营 | 0.9 |  |
| ΕΡΤ | https://www.ertnews.gr/feed/ | 公共 | 0.9 |  |
| Πρώτο Θέμα | https://www.protothema.gr/rss/ | 私营 | 0.85 |  |
| Το Βήμα | https://www.tovima.gr/feed/ | 私营 | 0.9 |  |
| Τα Νέα | https://www.tanea.gr/feed/ | 私营 | 0.85 |  |
| NewsIT | https://www.newsit.gr/feed/ | 私营 | 0.8 |  |
| Documento | https://www.documentonews.gr/feed/ | 私营 | 0.8 |  |

### 塞浦路斯（CY）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Φιλελεύθερος | https://www.philenews.com/feed/ | 私营 | 0.85 |  |
| SigmaLive | https://www.sigmalive.com/rss | 私营 | 0.8 |  |
| Διάλογος | https://dialogos.com.cy/feed/ | 私营 | 0.8 |  |
| 24h | https://www.24h.com.cy/feed/ | 私营 | 0.75 |  |

## 印地语（hi · हिन्दी · hi-IN · 1 国）

### 印度（IN）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| अमर उजाला | https://www.amarujala.com/rss/india-news.xml | 私营 | 0.9 |  |
| पंजाब केसरी | https://www.punjabkesari.com/rss | 私营 | 0.85 |  |
| Google News 印度印地语版 | https://news.google.com/rss?hl=hi&gl=IN&ceid=IN:hi | 聚合源 | 0.7 | 聚合跳转 |

## 阿拉伯语（ar · العربية · ar-SA · 5 国）

### 埃及（EG）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Google News 埃及阿语版 | https://news.google.com/rss?hl=ar&gl=EG&ceid=EG:ar | 聚合源 | 0.7 | 聚合跳转 |

### 沙特阿拉伯（SA）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| عاجل | https://www.ajel.sa/rss | 私营 | 0.85 |  |
| Google News 沙特阿语版 | https://news.google.com/rss?hl=ar&gl=SA&ceid=SA:ar | 聚合源 | 0.7 | 聚合跳转 |

### 阿联酋（AE）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Google News 阿联酋阿语版 | https://news.google.com/rss?hl=ar&gl=AE&ceid=AE:ar | 聚合源 | 0.7 | 聚合跳转 |

### 卡塔尔（QA）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Google News 卡塔尔阿语版 | https://news.google.com/rss?hl=ar&gl=QA&ceid=QA:ar | 聚合源 | 0.7 | 聚合跳转 |

### 摩洛哥（MA）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| هسبريس | https://www.hespress.com/feed | 私营 | 0.85 |  |
| Google News 摩洛哥阿语版 | https://news.google.com/rss?hl=ar&gl=MA&ceid=MA:ar | 聚合源 | 0.7 | 聚合跳转 |

## 希伯来语（he · עברית · he-IL · 1 国）

### 以色列（IL）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| וואלה | https://www.walla.co.il/rss/feed/news/israel | 私营 | 0.85 |  |
| ynet | https://www.ynet.co.il/Integration/StoryRss2.xml | 私营 | 0.9 |  |
| N12 | https://www.mako.co.il/rss/news-israel.xml | 私营 | 0.85 | 最新条目偏旧* |
| Google News 以色列希语版 | https://news.google.com/rss?hl=he&gl=IL&ceid=IL:he | 聚合源 | 0.7 | 聚合跳转 |

## 日语（ja · 日本語 · ja-JP · 1 国）

### 日本（JP）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| NHK | https://news.web.nhk/n-data/conf/na/rss/cat0.xml | 公共 | 0.95 |  |
| 朝日新聞 | https://www.asahi.com/rss/asahi/newsheadlines.rdf | 私营 | 0.9 |  |
| Yahoo!ニュース | https://news.yahoo.co.jp/rss/topics/top-picks.xml | 聚合源 | 0.8 |  |
| ITmedia | https://rss.itmedia.co.jp/rss/2.0/news_bursts.xml | 私营 | 0.7 |  |

## 韩语（ko · 한국어 · ko-KR · 1 国）

### 韩国（KR）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| 연합뉴스 | https://www.yna.co.kr/rss/news.xml | 公共 | 0.95 |  |
| 조선일보 | https://www.chosun.com/arc/outboundfeeds/rss/?outputType=xml | 私营 | 0.9 |  |
| 경향신문 | https://www.khan.co.kr/rss/rssdata/total_news.xml | 私营 | 0.85 |  |
| 매일경제 | https://www.mk.co.kr/rss/30000001/ | 私营 | 0.85 |  |

## 意大利语（it · Italiano · it-IT · 3 国）

### 意大利（IT）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| ANSA | https://www.ansa.it/sito/ansait_rss.xml | 私营 | 0.95 |  |
| la Repubblica | https://www.repubblica.it/rss/homepage/rss2.0.xml | 私营 | 0.95 |  |
| Il Sole 24 Ore | https://www.ilsole24ore.com/rss/italia.xml | 私营 | 0.9 |  |

### 圣马力诺（SM）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| San Marino RTV | https://www.sanmarinortv.sm/rss.xml | 公共 | 0.8 |  |
| Libertas.sm | https://www.libertas.sm/feed/ | 私营 | 0.75 |  |

### 瑞士（CH）

| 媒体（当地语种名） | RSS / Atom URL | 立场 | 权重 | 备注 |
|---|---|---|---|---|
| Google News 瑞士意语版 | https://news.google.com/rss?hl=it&gl=CH&ceid=CH:it | 聚合源 | 0.7 | 聚合跳转 |

## 缺口与兜底

- **澳大利亚 / 比利时德语区 / 瑞士法语区 / 瑞士意大利语区**：本机实测本土媒体 feed 全部不可达或已停用 → 用 Google News 本地化 RSS 兜底（聚合源）。
- **阿拉伯语**：埃及、阿联酋、卡塔尔本土媒体无可用公开 feed（403/404/返回 HTML）→ 仅聚合源；沙特本土只有 عاجل (Ajel)，摩洛哥本土只有 هسبريس (Hespress)，均与聚合源并用。
- **希伯来语**：以色列本土 Walla / ynet 通过；N12(Mako) 最新条目 2026-12-13 偏旧；Haaretz/Israel Hayom/Srugim/Kan/Maariv 返回 HTML 或 403；Ynet 的可用地址是 `Integration/StoryRss2.xml`（旧路径全 404）。
- **印地语**：Dainik Bhaskar / Dainik Jagran / Aaj Tak / NDTV India 等公开 RSS 已停用或不可达；通过的是 अमर उजाला（india-news.xml）与 पंजाब केसरी，另加 Google News HI 兜底。
- **朝鲜**：无独立媒体（KCNA 为国家宣传机构，按客观性判据排除），韩语只覆盖韩国。
- **乌兹别克斯坦 / 吉尔吉斯斯坦 / 哈萨克斯坦 / 白俄罗斯**：Sputnik 各分支是俄罗斯国营 Rossiya Segodnya 的当地分支，标注国营；Meduza 是拉脱维亚注册的流亡媒体，标注流亡媒体。

## 淘汰清单（主要候选；本机 2026-12-21 复验失败）

### 返回 HTML 不是 feed（HTTP 200 假阳性，已戳破）
- 阿语：Youm7、Al-Shorouk、Dot Masr、Al-Ittihad、WAM、Lusail、Al-Arab、Anfa Press、24.ae、ALROEYA、Al-Sharq 等
- 希语：Haaretz(cmlink)、Israel Hayom（Challenge Validation 页）、Srugim
- 印地语：Jansatta、Prabhat Khabar、Live Hindustan·Rai News、WDR、The Australian 等

### 404（公开 RSS 已停用 / 路径失效）
- 印地语：Dainik Bhaskar(`/rss/news.xml`)、Dainik Jagran(`/rss/news.xml`)、Aaj Tak(`/rss/khabar`)、NDTV India、News18 Hindi
- 韩语：KBS(`/rss/rss.xml`)、JoongAng、OhmyNews、YTN
- 日语：日経(`/rss/news.xml`)、中日新聞
- 其他：RTL Info、La Stampa、Sky TG24、RSI、Le360、Globes(403)、Calcalist、QNA、Al-Bayan、Gazeta.ru 等

### 403 / 403 间歇（WAF 拦截或地区限制）
- 阿语：Sabq、Al-Masry Al-Youm、Okaz、Al Jazirah、Hibapress、Alyaoum24、Al-Ahram、Masrawy、Cairo24、Elbalad 等
- 希伯来语：Kan、Maariv；希腊语：Kathimerini、Liberal、Avgi、Efsyn；印地语：ABP/Zee 超时；韩语：Hankyung(本机 403)；西语：Clarín、El Tiempo、Milenio 等；意语：Il Post；日语：読売（超时）

### 超时 / TLS 失败（本机网络不可达，非确定不可用）
- BBC、Guardian、CBC、ABC(AU)、SMH、9News、tagesschau、Spiegel、FAZ、ZDF、SZ、SRF、NZZ、Le Monde、Libération、Radio-Canada、RTBF、Le Soir、RTS、Le Temps、El País、ABC(ES)、El Confidencial、La Tercera、RTVE、読売、毎日、産経、時事、KBS、Al Jazeera(阿语)、半岛多国本地源等
- 这些站点在别的出口网络可能可用；换网络环境复验通过后可加入 `scripts/sources.mjs`。

### 陈旧 feed（有效 XML 但最新条目不在 2026-12）
- SBS(AU) 2026-08-26、taz(DE) 2026-11-20、El Espectador(CO) 0 条、Cooperativa(CL) 2012-07-17、Corriere(IT) 2024-05-13、Alithia(CY) 0 条

### 复验方法

```bash
# 逐条抓取候选 feed：判 XML 合法性、条目数、最新条目日期（见 examples/objective-news/_scratch/ 的 verify*.mjs 草稿）
node verify.mjs --json verify-result.json
```

判定：HTTP 200 + 解析出 item/entry + 最新日期 ≥ 当月在2026-12 才 PASS；否则 FAIL/WEAK 并记录原因。
