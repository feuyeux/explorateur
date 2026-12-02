<script>
// per-cell auto-fit (expression series): 一格 6 行短语，统一字号 = 6 行都装得下的最大字号。
// ⚠️ 首行注释「per-cell auto-fit」是 make-covers 的注入锚点，本系列自包含封面不走它，
// 但保留这行，免得以后换回 make-covers 时静默失效。
// 约束两条：① 每行宽 ≤ 格宽减序号列；② 6 行总高 ≤ 词区高（.rows 的 scrollHeight
// 不超 clientHeight）——只约束单行宽会让 6 行在矮格里互相叠字。
function fitCell(cell) {
  const rows = [...cell.querySelectorAll('.phrase[data-fit]')];
  if (!rows.length) return;
  const rowsBox = cell.querySelector('.rows');
  const cellRect = cell.getBoundingClientRect();
  const availW = cellRect.width - 58;

  // ⚠️ 量墨迹用 Range，不用元素盒：.phrase 是 flex 子项（min-width:0），盒子会被
  // 容器夹到「可用宽」，getBoundingClientRect 永远「刚好装得下」——长句于是
  // 一路放大到被 .cell 的 overflow:hidden 裁掉（ep01 首版实测：德语/西语/希腊语/
  // 印地语四行右边缘被切）。Range 量的是字形盒，不受父级夹取影响。
  const inkW = (el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().width;
  };
  // 同一格内 6 行同字号（one-page-poster §Conventions：格内各项同字号），
  // 取「6 行都装得下」的最大值；上下两约束：每行宽 ≤ 可用宽，6 行总高 ≤ 词区高。
  const fits = (fs) => {
    rows.forEach(r => r.style.fontSize = fs + 'px');
    if (rowsBox.scrollHeight > rowsBox.clientHeight + 1) return false;
    return rows.every(r => inkW(r) <= availW);
  };
  let lo = 8, hi = 92;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid; else hi = mid;
  }
  fits(lo);
}
function fitAll() {
  document.querySelectorAll('.cell').forEach(fitCell);
  document.querySelectorAll('.coverfr .li span').forEach(el => {
    const box = el.closest('.coverfr');
    if (!box) return;
    const availW = box.getBoundingClientRect().width - 60;
    let lo = 12, hi = 90;
    while (hi - lo > 0.5) {
      const mid = (lo + hi) / 2;
      el.style.fontSize = mid + 'px';
      if (el.getBoundingClientRect().width <= availW) lo = mid; else hi = mid;
    }
    el.style.fontSize = lo + 'px';
  });
}
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(fitAll);
} else {
  window.addEventListener('load', fitAll);
}

// ?verify=1 → dump diagnostics as JSON into the <title>
if (/verify=1/.test(location.search + location.hash)) {
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve())
    .then(() => setTimeout(() => {
      const diag = [];
      document.querySelectorAll('.cell').forEach(cell => {
        const rows = [...cell.querySelectorAll('.row .phrase')].map(w => {
          const r = w.getBoundingClientRect();
          return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
        });
        const cr = cell.getBoundingClientRect();
        const rowsBox = cell.querySelector('.rows');
        diag.push({
          lang: cell.querySelector('.lang').firstChild.textContent.trim(),
          fs: parseFloat(cell.querySelector('.row .phrase').style.fontSize) || null,
          overflowX: rows.some(r => r[0] < cr.left - 0.5 || r[0] + r[2] > cr.right + 0.5),
          overflowY: rowsBox.scrollHeight > rowsBox.clientHeight + 1,
          rows
        });
      });
      const fonts = [...document.fonts].map(f => f.family + ':' + f.status).join(',');
      document.title = 'DIAG ' + JSON.stringify({ fonts: fonts, cells: diag });
      const pre = document.createElement('pre'); pre.id = 'diag';
      pre.textContent = document.title; document.body.appendChild(pre);
    }, 300));
}
window.addEventListener('load', fitAll);
</script>
