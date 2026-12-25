// sources.mjs —— 12 语客观新闻的信源注册表（唯一事实源）
//
// **信源表本身也是一份判断**：收谁、不收谁、各国国界怎么划，都写在下面，
// 每一条都是 2026-12-21 在本机逐条实测通过的（HTTP 200 + 有效 feed + 最新条目在
// 2026-12）、且以该国国内媒体 / 该语种出版为准。被淘汰的候选（403 / 超时 / 返回
// HTML 不是 feed / 陈旧）记在 references/sources-matrix.md，不在本表。
//
// **语种顺序**：one-page-poster §Conventions 的 12 语种规范序去掉 zh（中文是对照语），
// 末尾追加 it-IT。规范序的唯一事实源在 one-page-poster——本文件不重述整条清单，
// 只在下面按该顺序排列 LANGUAGE_ORDER。
//
// **「前 5 国」口实**：每个语种按人口 / 媒体影响力取使用该语种的前 5 国；不足 5 国
// 的语种如实少列（希腊语 2 国、印地语 1 国、希伯来语 1 国、日语 1 国、韩语 1 国、
// 意大利语 3 国），不拿侨民媒体或机器翻译凑数。
//
// **聚合源（kind:'gnews'）**：本土媒体没有公开 RSS（或在本机不可达）的国家，用
// Google News 的本地化 RSS 兜底（2026-12-21 实测全部可用）。立场标 aggregator，
// 版面与台账都要显示「聚合源」；条目链接是 Google 跳转地址，如实收录并标注。

/** 语种顺序（one-page-poster §Conventions 规范序去 zh + 末尾 it-IT）。 */
export const LANGUAGE_ORDER = ['en', 'de', 'fr', 'es', 'ru', 'el', 'hi', 'ar', 'he', 'ja', 'ko', 'it']

/** 语种元数据：locale（对应 languages/ 目录）+ 该语种自己的名字。中文名读 languages manifest。 */
export const LANGUAGES = {
  en: { locale: 'en-US', nativeName: 'English' },
  de: { locale: 'de-DE', nativeName: 'Deutsch' },
  fr: { locale: 'fr-FR', nativeName: 'Français' },
  es: { locale: 'es-ES', nativeName: 'Español' },
  ru: { locale: 'ru-RU', nativeName: 'Русский' },
  el: { locale: 'el-GR', nativeName: 'Ελληνικά' },
  hi: { locale: 'hi-IN', nativeName: 'हिन्दी' },
  ar: { locale: 'ar-SA', nativeName: 'العربية' },
  he: { locale: 'he-IL', nativeName: 'עברית' },
  ja: { locale: 'ja-JP', nativeName: '日本語' },
  ko: { locale: 'ko-KR', nativeName: '한국어' },
  it: { locale: 'it-IT', nativeName: 'Italiano' },
}

/** Google News 本地化 RSS（实测可达；hl/gl/ceid 三个参数缺一不可）。 */
function gnews(lang, cc) {
  const hl = lang === 'en' ? (cc === 'US' ? 'en-US' : `en-${cc}`) : lang
  return `https://news.google.com/rss?hl=${hl}&gl=${cc}&ceid=${cc}:${lang}`
}

/** 立场枚举（版面标注 + 客观性判据用）。 */
export const STANCE_LABEL = {
  private: '私营',
  public: '公共',
  state: '国营',
  exile: '流亡媒体',
  aggregator: '聚合源',
}

/**
 * 源记录工厂：stance 必填（客观性判据要它），weight 是信源先验权重（0.6–1.0）。
 * kind: 'rss' | 'gnews'
 */
function s(lang, cc, id, name, url, stance, weight = 0.85, extra = {}) {
  return { id, name, lang, cc, url, stance, weight, kind: extra.kind ?? 'rss', note: extra.note ?? '' }
}

/** 语种 → 国家（按「使用该语种的前 5 国」排序，不足 5 国如实少列）。 */
export const COUNTRIES = {
  en: [
    { cc: 'US', name: '美国' },
    { cc: 'GB', name: '英国' },
    { cc: 'CA', name: '加拿大' },
    { cc: 'AU', name: '澳大利亚' },
    { cc: 'IE', name: '爱尔兰' },
  ],
  de: [
    { cc: 'DE', name: '德国' },
    { cc: 'AT', name: '奥地利' },
    { cc: 'CH', name: '瑞士' },
    { cc: 'LU', name: '卢森堡' },
    { cc: 'BE', name: '比利时' },
  ],
  fr: [
    { cc: 'FR', name: '法国' },
    { cc: 'CA', name: '加拿大' },
    { cc: 'BE', name: '比利时' },
    { cc: 'CH', name: '瑞士' },
    { cc: 'CI', name: '科特迪瓦' },
  ],
  es: [
    { cc: 'MX', name: '墨西哥' },
    { cc: 'ES', name: '西班牙' },
    { cc: 'CO', name: '哥伦比亚' },
    { cc: 'AR', name: '阿根廷' },
    { cc: 'CL', name: '智利' },
  ],
  ru: [
    { cc: 'RU', name: '俄罗斯' },
    { cc: 'BY', name: '白俄罗斯' },
    { cc: 'KZ', name: '哈萨克斯坦' },
    { cc: 'KG', name: '吉尔吉斯斯坦' },
    { cc: 'UZ', name: '乌兹别克斯坦' },
  ],
  el: [
    { cc: 'GR', name: '希腊' },
    { cc: 'CY', name: '塞浦路斯' },
  ],
  hi: [{ cc: 'IN', name: '印度' }],
  ar: [
    { cc: 'EG', name: '埃及' },
    { cc: 'SA', name: '沙特阿拉伯' },
    { cc: 'AE', name: '阿联酋' },
    { cc: 'QA', name: '卡塔尔' },
    { cc: 'MA', name: '摩洛哥' },
  ],
  he: [{ cc: 'IL', name: '以色列' }],
  ja: [{ cc: 'JP', name: '日本' }],
  ko: [{ cc: 'KR', name: '韩国' }],
  it: [
    { cc: 'IT', name: '意大利' },
    { cc: 'SM', name: '圣马力诺' },
    { cc: 'CH', name: '瑞士' },
  ],
}

/** 信源全集（2026-12-21 本机实测通过）。 */
export const SOURCES = [
  // ── en 英语 ──
  s('en', 'US', 'nyt', 'The New York Times', 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml', 'private', 1.0),
  s('en', 'US', 'npr', 'NPR', 'https://feeds.npr.org/1001/rss.xml', 'public', 0.9),
  s('en', 'US', 'wapo', 'The Washington Post', 'https://feeds.washingtonpost.com/rss/national', 'private', 0.95),
  s('en', 'GB', 'telegraph', 'The Telegraph', 'https://www.telegraph.co.uk/rss.xml', 'private', 0.95),
  s('en', 'GB', 'sky-uk', 'Sky News', 'https://feeds.skynews.com/feeds/rss/uk.xml', 'private', 0.9),
  s('en', 'CA', 'globalnews', 'Global News', 'https://globalnews.ca/feed/', 'private', 0.9),
  s('en', 'CA', 'nationalpost', 'National Post', 'https://nationalpost.com/feed', 'private', 0.9),
  s('en', 'AU', 'gnews-au', 'Google News 澳大利亚版', gnews('en', 'AU'), 'aggregator', 0.7, { kind: 'gnews' }),
  s('en', 'IE', 'rte', 'RTÉ', 'https://www.rte.ie/feeds/rss/?index=/news/', 'public', 0.9),
  s('en', 'IE', 'irishtimes', 'The Irish Times', 'https://www.irishtimes.com/arc/outboundfeeds/rss/?outputType=xml', 'private', 0.9),
  s('en', 'IE', 'journal-ie', 'TheJournal.ie', 'https://www.thejournal.ie/feed/', 'private', 0.85),

  // ── de 德语 ──
  s('de', 'DE', 'dlf', 'Deutschlandfunk', 'https://www.deutschlandfunk.de/nachrichten-100.rss', 'public', 0.95),
  s('de', 'DE', 'zeit', 'Die Zeit', 'https://newsfeed.zeit.de/index', 'private', 0.95),
  s('de', 'DE', 'dw-de', 'Deutsche Welle', 'https://rss.dw.com/rdf/rss-de-all', 'public', 0.9),
  s('de', 'AT', 'standard-at', 'Der Standard', 'https://www.derstandard.at/rss', 'private', 0.9),
  s('de', 'AT', 'diepresse', 'Die Presse', 'https://www.diepresse.com/rss', 'private', 0.9),
  s('de', 'CH', 'blick', 'Blick', 'https://www.blick.ch/news/rss.xml', 'private', 0.85),
  s('de', 'CH', '20min-ch-de', '20 Minuten', 'https://partner-feeds.20min.ch/rss/20minuten', 'private', 0.85),
  s('de', 'LU', 'wortlu', 'Luxemburger Wort', 'https://www.wort.lu/de/rss', 'private', 0.8),
  s('de', 'BE', 'gnews-be-de', 'Google News 比利时德语版', gnews('de', 'BE'), 'aggregator', 0.7, { kind: 'gnews' }),

  // ── fr 法语 ──
  s('fr', 'FR', 'franceinfo', 'franceinfo', 'https://www.franceinfo.fr/titres.rss', 'public', 0.95),
  s('fr', 'FR', 'lefigaro', 'Le Figaro', 'https://www.lefigaro.fr/rss/figaro_actualites.xml', 'private', 0.95),
  s('fr', 'FR', 'bfmtv', 'BFM TV', 'https://www.bfmtv.com/rss/news-24-7/', 'private', 0.9),
  s('fr', 'FR', '20minutes-fr', '20 Minutes', 'https://www.20minutes.fr/feeds/rss-une.xml', 'private', 0.85),
  s('fr', 'CA', 'ledevoir', 'Le Devoir', 'https://www.ledevoir.com/rss/manchettes.xml', 'private', 0.9),
  s('fr', 'CA', 'noovo', 'Noovo Info', 'https://www.noovo.info/arc/outboundfeeds/rss/category/nouvelles/politique', 'private', 0.8),
  s('fr', 'BE', 'lalibre', 'La Libre Belgique', 'https://www.lalibre.be/arc/outboundfeeds/rss/?outputType=xml', 'private', 0.9),
  s('fr', 'CH', 'gnews-ch-fr', 'Google News 瑞士法语版', gnews('fr', 'CH'), 'aggregator', 0.7, { kind: 'gnews' }),
  s('fr', 'CI', 'fratmat', 'Fraternité Matin', 'https://www.fratmat.info/rssFeed/0', 'state', 0.8),
  s('fr', 'CI', 'abidjan', 'Abidjan.net', 'https://news.abidjan.net/rss/societe.xml', 'private', 0.8),
  s('fr', 'CI', 'aip', 'AIP 国家通讯社', 'https://aip.ci/feed/', 'state', 0.75),

  // ── es 西班牙语 ──
  s('es', 'MX', 'elfinanciero', 'El Financiero', 'https://www.elfinanciero.com.mx/arc/outboundfeeds/rss/?outputType=xml', 'private', 0.9),
  s('es', 'MX', 'excelsior', 'Excélsior', 'https://www.excelsior.com.mx/rss', 'private', 0.9),
  s('es', 'ES', 'elmundo', 'El Mundo', 'https://www.elmundo.es/rss/portada.xml', 'private', 0.95),
  s('es', 'ES', 'lavanguardia', 'La Vanguardia', 'https://www.lavanguardia.com/rss/home.xml', 'private', 0.9),
  s('es', 'ES', '20minutos', '20minutos', 'https://www.20minutos.es/rss/', 'private', 0.85),
  s('es', 'CO', 'lasillavacia', 'La Silla Vacía', 'https://www.lasillavacia.com/feed/', 'private', 0.85),
  s('es', 'CO', 'portafolio', 'Portafolio', 'https://www.portafolio.co/rss/economia.xml', 'private', 0.85),
  s('es', 'AR', 'lanacion', 'La Nación', 'https://www.lanacion.com.ar/arc/outboundfeeds/rss/?outputType=xml', 'private', 0.95),
  s('es', 'AR', 'infobae', 'Infobae', 'https://www.infobae.com/arc/outboundfeeds/rss/', 'private', 0.9),
  s('es', 'AR', 'tn', 'TN', 'https://tn.com.ar/arc/outboundfeeds/rss/?outputType=xml', 'private', 0.9),
  s('es', 'CL', 'theclinic', 'The Clinic', 'https://www.theclinic.cl/feed/', 'private', 0.85),
  s('es', 'CL', 'radiouchile', 'Radio Universidad de Chile', 'https://radio.uchile.cl/feed/', 'public', 0.8),
  s('es', 'CL', 'ciper', 'CIPER Chile', 'https://www.ciperchile.cl/feed/', 'private', 0.85),

  // ── ru 俄语 ──
  s('ru', 'RU', 'rbc', 'РБК', 'https://rssexport.rbc.ru/rbcnews/news/30/full.rss', 'private', 0.95),
  s('ru', 'RU', 'kommersant', 'Коммерсантъ', 'https://kommersant.ru/RSS/news.xml', 'private', 0.95),
  s('ru', 'RU', 'lenta', 'Лента.ру', 'https://lenta.ru/rss/news', 'private', 0.85),
  s('ru', 'RU', 'interfax', 'Интерфакс', 'https://www.interfax.ru/rss.asp', 'private', 0.95),
  s('ru', 'RU', 'tass', 'ТАСС', 'https://tass.ru/rss/v2.xml', 'state', 0.9),
  s('ru', 'RU', 'ria', 'РИА Новости', 'https://ria.ru/export/rss2/archive/index.xml', 'state', 0.9),
  s('ru', 'RU', 'meduza', 'Meduza', 'https://meduza.io/rss/all', 'exile', 0.7, { note: '流亡媒体，拉脱维亚注册' }),
  s('ru', 'BY', 'belta', 'БелТА', 'https://www.belta.by/rss', 'state', 0.85),
  s('ru', 'BY', 'minsknews', 'Минск-Новости', 'https://minsknews.by/feed/', 'state', 0.75),
  s('ru', 'BY', 'sputnik-by', 'Sputnik Беларусь', 'https://sputnik.by/export/rss2/archive/index.xml', 'state', 0.6, { note: '俄罗斯国营分支' }),
  s('ru', 'KZ', 'totalkz', 'Total.kz', 'https://www.total.kz/rss/', 'private', 0.85),
  s('ru', 'KZ', 'ktkz', 'Kazakhstan Today', 'https://www.kt.kz/rus/rss', 'private', 0.85),
  s('ru', 'KZ', 'sputnik-kz', 'Sputnik Казахстан', 'https://ru.sputnik.kz/export/rss2/archive/index.xml', 'state', 0.6, { note: '俄罗斯国营分支' }),
  s('ru', 'KG', '24kg', '24.kg', 'https://24.kg/rss/', 'private', 0.85),
  s('ru', 'KG', 'kloop', 'Kloop', 'https://kloop.kg/feed/', 'private', 0.85),
  s('ru', 'KG', 'sputnik-kg', 'Sputnik Кыргызстан', 'https://ru.sputnik.kg/export/rss2/archive/index.xml', 'state', 0.6, { note: '俄罗斯国营分支' }),
  s('ru', 'UZ', 'podrobno', 'Podrobno.uz', 'https://podrobno.uz/rss/', 'private', 0.85),
  s('ru', 'UZ', 'daryo', 'Daryo.uz', 'https://daryo.uz/ru/rss', 'private', 0.85),
  s('ru', 'UZ', 'vesti-uz', 'Vesti.uz', 'https://www.vesti.uz/feed', 'private', 0.8),
  s('ru', 'UZ', 'gazetauz', 'Gazeta.uz', 'https://www.gazeta.uz/ru/rss/', 'private', 0.85),

  // ── el 希腊语 ──
  s('el', 'GR', 'naftemporiki', 'Ναυτεμπορική', 'https://www.naftemporiki.gr/feed/', 'private', 0.9),
  s('el', 'GR', 'ert', 'ΕΡΤ', 'https://www.ertnews.gr/feed/', 'public', 0.9),
  s('el', 'GR', 'protothema', 'Πρώτο Θέμα', 'https://www.protothema.gr/rss/', 'private', 0.85),
  s('el', 'GR', 'tovima', 'Το Βήμα', 'https://www.tovima.gr/feed/', 'private', 0.9),
  s('el', 'GR', 'tanea', 'Τα Νέα', 'https://www.tanea.gr/feed/', 'private', 0.85),
  s('el', 'GR', 'newsit', 'NewsIT', 'https://www.newsit.gr/feed/', 'private', 0.8),
  s('el', 'GR', 'documento', 'Documento', 'https://www.documentonews.gr/feed/', 'private', 0.8),
  s('el', 'CY', 'philenews', 'Φιλελεύθερος', 'https://www.philenews.com/feed/', 'private', 0.85),
  s('el', 'CY', 'sigmalive', 'SigmaLive', 'https://www.sigmalive.com/rss', 'private', 0.8),
  s('el', 'CY', 'dialogos', 'Διάλογος', 'https://dialogos.com.cy/feed/', 'private', 0.8),
  s('el', 'CY', '24hcy', '24h', 'https://www.24h.com.cy/feed/', 'private', 0.75),

  // ── hi 印地语 ──
  s('hi', 'IN', 'amarujala', 'अमर उजाला', 'https://www.amarujala.com/rss/india-news.xml', 'private', 0.9),
  s('hi', 'IN', 'punjabkesari', 'पंजाब केसरी', 'https://www.punjabkesari.com/rss', 'private', 0.85),
  s('hi', 'IN', 'gnews-hi', 'Google News 印度印地语版', gnews('hi', 'IN'), 'aggregator', 0.7, { kind: 'gnews' }),

  // ── ar 阿拉伯语 ──
  s('ar', 'EG', 'gnews-eg-ar', 'Google News 埃及阿语版', gnews('ar', 'EG'), 'aggregator', 0.7, { kind: 'gnews' }),
  s('ar', 'SA', 'ajel', 'عاجل', 'https://www.ajel.sa/rss', 'private', 0.85),
  s('ar', 'SA', 'gnews-sa-ar', 'Google News 沙特阿语版', gnews('ar', 'SA'), 'aggregator', 0.7, { kind: 'gnews' }),
  s('ar', 'AE', 'gnews-ae-ar', 'Google News 阿联酋阿语版', gnews('ar', 'AE'), 'aggregator', 0.7, { kind: 'gnews' }),
  s('ar', 'QA', 'gnews-qa-ar', 'Google News 卡塔尔阿语版', gnews('ar', 'QA'), 'aggregator', 0.7, { kind: 'gnews' }),
  s('ar', 'MA', 'hespress', 'هسبريس', 'https://www.hespress.com/feed', 'private', 0.85),
  s('ar', 'MA', 'gnews-ma-ar', 'Google News 摩洛哥阿语版', gnews('ar', 'MA'), 'aggregator', 0.7, { kind: 'gnews' }),

  // ── he 希伯来语 ──
  s('he', 'IL', 'walla', 'וואלה', 'https://www.walla.co.il/rss/feed/news/israel', 'private', 0.85),
  s('he', 'IL', 'ynet', 'ynet', 'https://www.ynet.co.il/Integration/StoryRss2.xml', 'private', 0.9),
  s('he', 'IL', 'n12', 'N12', 'https://www.mako.co.il/rss/news-israel.xml', 'private', 0.85),
  s('he', 'IL', 'gnews-he', 'Google News 以色列希语版', gnews('he', 'IL'), 'aggregator', 0.7, { kind: 'gnews' }),

  // ── ja 日语 ──
  s('ja', 'JP', 'nhk', 'NHK', 'https://news.web.nhk/n-data/conf/na/rss/cat0.xml', 'public', 0.95),
  s('ja', 'JP', 'asahi', '朝日新聞', 'https://www.asahi.com/rss/asahi/newsheadlines.rdf', 'private', 0.9),
  s('ja', 'JP', 'yahoo-jp', 'Yahoo!ニュース', 'https://news.yahoo.co.jp/rss/topics/top-picks.xml', 'aggregator', 0.8),
  s('ja', 'JP', 'itmedia', 'ITmedia', 'https://rss.itmedia.co.jp/rss/2.0/news_bursts.xml', 'private', 0.7),

  // ── ko 韩语 ──
  s('ko', 'KR', 'yonhap', '연합뉴스', 'https://www.yna.co.kr/rss/news.xml', 'public', 0.95),
  s('ko', 'KR', 'chosun', '조선일보', 'https://www.chosun.com/arc/outboundfeeds/rss/?outputType=xml', 'private', 0.9),
  s('ko', 'KR', 'khan', '경향신문', 'https://www.khan.co.kr/rss/rssdata/total_news.xml', 'private', 0.85),
  s('ko', 'KR', 'mk', '매일경제', 'https://www.mk.co.kr/rss/30000001/', 'private', 0.85),

  // ── it 意大利语 ──
  s('it', 'IT', 'ansa', 'ANSA', 'https://www.ansa.it/sito/ansait_rss.xml', 'private', 0.95),
  s('it', 'IT', 'repubblica', 'la Repubblica', 'https://www.repubblica.it/rss/homepage/rss2.0.xml', 'private', 0.95),
  s('it', 'IT', 'ilsole', 'Il Sole 24 Ore', 'https://www.ilsole24ore.com/rss/italia.xml', 'private', 0.9),
  s('it', 'SM', 'sanmarinortv', 'San Marino RTV', 'https://www.sanmarinortv.sm/rss.xml', 'public', 0.8),
  s('it', 'SM', 'libertas', 'Libertas.sm', 'https://www.libertas.sm/feed/', 'private', 0.75),
  s('it', 'CH', 'gnews-ch-it', 'Google News 瑞士意语版', gnews('it', 'CH'), 'aggregator', 0.7, { kind: 'gnews' }),
]

/** id → source 索引。 */
export const SOURCE_BY_ID = Object.fromEntries(SOURCES.map((x) => [x.id, x]))

/** 某语种的信源列表。 */
export function sourcesOf(lang) {
  return SOURCES.filter((x) => x.lang === lang)
}

/** 某语种的国家列表（含各国信源）。 */
export function countriesOf(lang) {
  return (COUNTRIES[lang] ?? []).map((c) => ({
    ...c,
    sources: SOURCES.filter((x) => x.lang === lang && x.cc === c.cc),
  }))
}

/** 全部语种（按 LANGUAGE_ORDER 排序），带 locale / nativeName / 国家。 */
export function languageEditions() {
  return LANGUAGE_ORDER.map((lang) => ({
    lang,
    ...LANGUAGES[lang],
    countries: countriesOf(lang),
  }))
}
