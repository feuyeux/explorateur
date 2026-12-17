import { roles, type Atlas, type Token } from './schema.js'

const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;')

function tokenHtml(t: Token): string {
  if (t.role === 'punct') return escape(t.text)
  const surface = t.rubyParts?.map(p => p.r
    ? `<ruby>${escape(p.t)}<rt>${escape(p.r)}</rt></ruby>` : escape(p.t)).join('') ?? escape(t.text)
  const label = `<b>${surface}</b>`
    + (t.pron ? `<small dir="auto">${escape(t.pron)}</small>` : '')
    + (t.gloss ? `<small lang="zh-CN" dir="ltr">${escape(t.gloss)}</small>` : '')
  const role = `<small class="role" lang="zh-CN">${roles[t.role]}</small>`
  if (t.pair === null) return `<span class="token">${label}${role}</span>`
  const hue = (t.pair % 360) * 137.5 % 360
  return `<button type="button" class="token ${t.role}" style="--tone:hsl(${hue} 64% 30%)"
    data-pair="${t.pair}" aria-pressed="false"><sup>${t.pair}</sup>${label}${role}</button>`
}

// join 控制组内换行。连续原句另给一行，保留语素的真实连接和 RTL 顺序。
function tokensHtml(tokens: Token[], locale: string): string {
  const compact = /^(ja|zh)-/.test(locale)
  const groups: string[] = []
  let sentence = ''
  for (const t of tokens) {
    const join = t.join || t.role === 'punct'
    sentence += (sentence && !compact && !join ? ' ' : '') + t.text
    if (join && groups.length) groups[groups.length - 1] += tokenHtml(t)
    else groups.push(tokenHtml(t))
  }
  return `<p>${escape(sentence)}</p><div class="row">${groups.map(g => '<span class="group">' + g + '</span>').join('')}</div>`
}

const css = `
*{box-sizing:border-box}
body{margin:0;background:#f4f3ed;color:#163337;font:16px/1.6 system-ui,sans-serif}
main{width:min(960px,94%);margin:3rem auto}
h1{font-size:clamp(1.8rem,5vw,3.1rem);line-height:1.2;letter-spacing:-.03em}
h2{font-size:1.5rem;margin-top:2rem}h3{margin:0;color:#176052;font-size:1rem}
header{border-top:5px solid #176052;padding-top:1rem}
header p{color:#496164}label{font-weight:600}input{accent-color:#176052}
article{margin:1rem 0;padding:clamp(14px,3vw,32px);background:white;border:1px solid #d5dfd9;border-radius:14px}
p{margin:.6rem 0;overflow-wrap:anywhere}
.native p{font-size:1.55rem;font-weight:600}
.zh{margin-top:1.2rem;padding-top:.6rem;border-top:1px dashed #c6d3ca}
.row,.group{display:flex;flex-wrap:wrap;gap:.45rem;align-items:stretch}
.group{gap:2px;max-width:100%;align-items:baseline}
.token{font:inherit;display:inline-grid;align-self:stretch;align-content:start;overflow-wrap:anywhere;
  background:#f6f8f7;color:var(--tone,#395357);border:0;border-bottom:3px solid;border-radius:6px;padding:.4rem .65rem}
button{cursor:pointer}b{font-size:1.15rem}small{color:#41525c;font:14px/1.5 system-ui,sans-serif}
sup{font:600 12px/1.2 system-ui,sans-serif;text-align:start}
button:focus-visible{outline:3px solid #213d7a;outline-offset:3px}
button.active{background:#fff2bf;box-shadow:inset 0 0 0 2px currentColor}
.role{display:none}
main:has(input:checked) .role{display:block}
main:has(input:checked) button{color:#475569}
main:has(input:checked) .tense{color:#ab3035}
main:has(input:checked) .verb{color:#176052}
main:has(input:checked) .time{color:#304fa5}
`

const client = `
for (const article of document.querySelectorAll('article')) {
  const keys = article.querySelectorAll('button[data-pair]')
  let pinned = null
  function highlight(pair) {
    for (const key of keys) {
      key.classList.toggle('active', key.dataset.pair === pair)
      key.setAttribute('aria-pressed', String(key.dataset.pair === pinned))
    }
  }
  for (const key of keys) {
    const pair = key.dataset.pair
    for (const event of ['mouseenter','focus']) key.addEventListener(event, () => highlight(pair))
    for (const event of ['mouseleave','blur']) key.addEventListener(event, () => highlight(pinned))
    key.addEventListener('click', () => {
      pinned = pinned === pair ? null : pair
      highlight(pinned)
    })
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      pinned = null
      highlight(null)
    }
  })
}
`

export function renderAtlas(atlas: Atlas): string {
  const sections = atlas.sections.map(section => {
    const heading = section.heading ? `<h2>${escape(section.heading)}</h2>` : ''
    const intro = section.intro ? `<p>${escape(section.intro)}</p>` : ''
    return heading + intro + section.items.map(({ language, label, native, zh }) => `
      <article>
        <h3>${escape(label)}</h3>
        <div class="native" lang="${escape(language.locale)}" dir="${language.dir}" style="font-family:${escape(language.font)}">
          ${tokensHtml(native, language.locale)}
        </div>
        <div class="zh">${tokensHtml(zh, 'zh-CN')}</div>
      </article>`).join('')
  }).join('\n')
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(atlas.title)}</title><style>${css}</style></head>
<body><main><header>语法对照 · 逐词阅读
<h1>${escape(atlas.title)}</h1>
<p>同号表示意义对应。悬停或用 Tab 浏览，点击或按 Enter 固定，Esc 取消。</p>
<label><input type="checkbox"> 按语法角色着色</label>
</header>${sections}</main><script>${client}</script></body></html>\n`
}
