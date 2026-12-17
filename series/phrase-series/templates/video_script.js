<script>
// ?lang=zh-CN&state=-1|0..K-1|K   -1 = pre-roll（全暗）, K = done（全亮）
// 表达式系列：一语言一幕，幕内 6 行（法语原句 + 本语种说法）；token 是所有行里
// 的 .tok 按 DOM 顺序铺开，state = 念到第几个 token。行级同步：当前 token 所在行
// 提亮（.cur + 竖条），其前的行 .sung，其后的行 .dim（不低于 0.45）。
const q = new URLSearchParams(location.search);
const lang = q.get("lang");
const state = parseInt(q.get("state") ?? "-1", 10);
const vert = q.get("fmt") === "v";
if (vert) { document.body.classList.add("vert"); document.documentElement.classList.add("vert"); }

function layout() {
  for (const sc of document.querySelectorAll(".scene")) {
    if (sc.dataset.lang !== lang) continue;
    sc.classList.add("on");

    // 每行说法拟合到自己的行框（同一行一个字号；行高足够时能到很大）
    sc.querySelectorAll(".row").forEach((row) => {
      const loc = row.querySelector(".loc");
      const fr = row.querySelector(".fr");
      if (!loc) return;
      const rtext = row.querySelector(".rtext");
      const availW = rtext.clientWidth - 2;
      const availH = row.clientHeight - (fr ? fr.getBoundingClientRect().height : 0) - 20;
      // 墨迹宽用 Range 量（同 poster_fit.js 的教训：flex 子项的盒子会被夹到可用宽，
      // 拿盒子宽度做判据等于恒真，长句会一路放大到出画）。
      const inkW = (el) => { const rg = document.createRange(); rg.selectNodeContents(el); return rg.getBoundingClientRect().width; };
      let lo = 12, hi = 150;
      for (let i = 0; i < 26; i++) {
        const mid = (lo + hi) / 2;
        loc.style.fontSize = mid + "px";
        const rr = loc.getBoundingClientRect();
        if (inkW(loc) <= availW && rr.height <= availH) lo = mid; else hi = mid;
      }
      loc.style.fontSize = lo + "px";
    });

    const toks = [...sc.querySelectorAll(".tok")];
    const curTok = state >= 0 && state < toks.length ? toks[state] : null;

    toks.forEach((t, i) => {
      t.classList.remove("dim", "sung", "cur");
      if (state < 0) t.classList.add("dim");
      else if (state >= toks.length) t.classList.add("sung");
      else if (i < state) t.classList.add("sung");
      else if (i === state) t.classList.add("cur");
      else t.classList.add("dim");
    });

    const curRow = curTok ? Number(curTok.closest(".row").dataset.row) : -1;
    sc.querySelectorAll(".row").forEach((row) => {
      const j = Number(row.dataset.row);
      row.classList.remove("cur", "sung", "dim");
      if (state < 0) row.classList.add("dim");
      else if (state >= toks.length) row.classList.add("sung");
      else if (j < curRow) row.classList.add("sung");
      else if (j === curRow) row.classList.add("cur");
      else row.classList.add("dim");
    });
  }
}
// ?diag=1 → 把每行的实测几何写进 <title>（拟合出问题时先看这个，别靠肉眼猜）
function diag() {
  const sc = [...document.querySelectorAll(".scene")].find((s) => s.dataset.lang === lang);
  if (!sc) return;
  const info = [...sc.querySelectorAll(".row")].map((row) => {
    const loc = row.querySelector(".loc");
    const fr = row.querySelector(".fr");
    const rr = loc.getBoundingClientRect();
    return {
      t: loc.textContent.trim().slice(0, 10),
      fs: Math.round((parseFloat(loc.style.fontSize) || 0) * 10) / 10,
      rowH: Math.round(row.clientHeight),
      locH: Math.round(rr.height),
      locW: Math.round(rr.width),
      frH: fr ? Math.round(fr.getBoundingClientRect().height) : 0,
      rtextW: Math.round(row.querySelector(".rtext").clientWidth),
    };
  });
  document.title = "DIAG " + JSON.stringify(info);
}
if (q.get("diag")) setTimeout(diag, 1500);
// ⚠️ 必须在**字体加载完成之后**再拟合：字体未就绪时行高是按回退字体算的，
// 拟出来的字号会偏大，真实字形落下来就压到下一行（ep01 实测：整幕 6 行互相叠字）。
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setTimeout(layout, 0));
window.addEventListener('load', layout);
layout();
// ⚠️ 再排几次：headless 的截图时机早于 fonts.ready 时，第一次拟合用的是回退字体
// 的度量（字号偏大、行会被压穿）。截图器只看「虚拟时间预算到点」这一刻的 DOM，
// 所以必须在几个明确的时间点把版面重排一遍（幂等，多次调用无副作用）。
setTimeout(layout, 120);
setTimeout(layout, 600);
setTimeout(layout, 1500);
</script>
