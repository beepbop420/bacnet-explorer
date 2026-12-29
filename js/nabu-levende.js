/* NABU - the pages live.

   What NABE reads goes on being read while NABU is open. Before, a page said what the plant was when the page was drawn, and stood there. Now the
   same page is drawn once more beside the one on the screen when something it shows has become another, and only what differs is put over. Nothing is
   taken out from under a hand: not while something is being moved, built or typed.

   The charts are the station's own, made out of its histories, and it has none before it has run a while. Here they are drawn with what NABE has seen
   of the same points, and with the controller's own log where it keeps one. */
'use strict';

/* Draws, and notes which points the drawing asked about: those are what it is to follow. `lag` makes the drawing, and makes it again later. */
function nnVis(lag) {
  const pl = nnPlante(), spurt = pl.spurt = new Set(); let d;
  try { d = lag(pl); } finally { pl.spurt = null; }
  d.nnFra = {lag, spurt, sig: nnSignatur(pl, spurt)};
  return d;
}
/* What the points say now, in one line. A schedule goes by the clock. */
function nnSignatur(pl, spurt) {
  let s = '';
  for (const abs of spurt) { const p = pl.kilde(abs); s += p ? `${p.value}${p.unread ? '?' : ''};` : pl.ur(abs) ? `${Math.floor(Date.now() / 60000)};` : ';'; }
  return s;
}
/* A chart has a way of its own to follow, and is left alone as long as it is of the same points. */
const nnSammeGraf = (a, b) => a.nxSer && b.nxSer && a.nxSer.length === b.nxSer.length && a.nxSer.every((s, i) => s.abs === b.nxSer[i].abs);
function nnLapp(gml, ny) {
  if (gml.nodeType !== 1) { if (gml.nodeValue !== ny.nodeValue) gml.nodeValue = ny.nodeValue; return; }
  if (nnSammeGraf(gml, ny)) return;
  for (const k of ['nxKlikk', 'nxEl', 'nxKey', 'nxSer']) if (gml[k] !== ny[k]) gml[k] = ny[k];
  for (const a of [...gml.attributes]) if (!ny.hasAttribute(a.name)) gml.removeAttribute(a.name);
  for (const a of ny.attributes) if (gml.getAttribute(a.name) !== a.value) gml.setAttribute(a.name, a.value);
  nnLappBarn(gml, ny);
}
function nnLappBarn(gml, ny) {
  const a = [...gml.childNodes], b = [...ny.childNodes];
  if (a.length !== b.length || a.some((x, i) => x.nodeName !== b[i].nodeName)) { gml.replaceChildren(...b); return; }
  a.forEach((x, i) => nnLapp(x, b[i]));
}
function nnFolgEn(d, tving) {
  const f = d && d.isConnected && d.nnFra; if (!f) return;
  if (!tving && nnSignatur(nnPlante(), f.spurt) === f.sig) return;
  const ny = nnVis(f.lag);
  nnLappBarn(d, ny); d.nnFra = ny.nnFra;                   // the frame itself keeps its size and its zoom
  nnKurver(d, true);
}
const nnSiden = () => (NN.sted ? NN.el.querySelector('.ns-ark') : NN.px);
function nnFolg(tving) {
  if (!BOG.svar || !NN.el) return;
  nnFolgEn(nnSiden(), tving);
  for (const p of NN.popup) nnFolgEn(p.querySelector('.nn-popinn').firstElementChild, tving);
}
setInterval(() => {
  if (!nnPaa() || document.hidden || !BOG.svar || NN.rediger || BY.paa || NS.sett || !NN.el || NN.el.querySelector('.nn-drar')) return;
  nnFolg();
}, 1000);

/* For Live: what is looked at here, controller by controller. Of a long table only the rows in view. */
function nnIBruk() {
  if (!nnPaa() || !BOG.svar || !NN.el) return null;
  const pl = nnPlante(), ut = new Map(), r = NN.el.querySelector('.nn-scene').getBoundingClientRect(); let n = 0;
  const ta = (abs) => { const h = n < 240 && pl.hvor(abs); if (!h) return; const l = ut.get(h.adr) || ut.set(h.adr, new Set()).get(h.adr); if (!l.has(h.objid)) { l.add(h.objid); n++; } };
  for (const p of NN.popup) { const d = p.querySelector('.nn-popinn').firstElementChild; if (d && d.nnFra) d.nnFra.spurt.forEach(ta); }
  for (const e of NN.el.querySelectorAll('.nn-ark [data-ord], .nn-ark [data-pkt]')) { const b = e.getBoundingClientRect(); if (b.width && b.bottom > r.top && b.top < r.bottom && b.right > r.left && b.left < r.right) ta(e.dataset.ord || e.dataset.pkt); }
  for (const g of NN.el.querySelectorAll('.nn-ark .nx-graf')) { const b = g.getBoundingClientRect(); if (b.width && b.bottom > r.top && b.top < r.bottom) for (const s of g.nxSer || []) ta(s.abs); }
  return Object.fromEntries([...ut].map(([a, l]) => [a, [...l]]));
}

/* ------------------------------------------------------------ the charts */
async function nnKurver(rot, bareNye) {
  const pl = nnPlante(), l = [...rot.querySelectorAll('.nx-graf')].filter(g => g.nxSer && g.nxSer.length && !(bareNye && g.nnSpurt)), per = new Map();
  if (!l.length || !window.nabeTing) return;
  for (const g of l) g.nnSpurt = true;
  for (const g of l) for (const s of g.nxSer) { s.hvor = pl.hvor(s.abs); if (s.hvor) (per.get(s.hvor.adr) || per.set(s.hvor.adr, new Set()).get(s.hvor.adr)).add(s.hvor.objid); }
  await Promise.all([...per].flatMap(([adr, o]) => { const a = [...o]; return Array.from({length: Math.ceil(a.length / 12)}, (_, i) => nabeTing.hent(adr, a.slice(i * 12, i * 12 + 12)).catch(() => {})); }));
  for (const g of l) nnKurve(g);
}
setInterval(() => { if (nnPaa() && !document.hidden && BOG.svar && !NN.rediger && NN.el) for (const d of [NN.px, ...NN.popup.map(p => p.querySelector('.nn-popinn').firstElementChild)]) if (d && d.isConnected) nnKurver(d); }, 30000);

/* Five steps that end on whole numbers: 18, 19, 20 and not 18.3, 19.1, 19.9. */
function nnSkalaFor(lav, hoy) {
  let spenn = hoy - lav; if (spenn < 1e-6) { const m = Math.max(1, Math.abs(hoy) * .04); lav -= m; hoy += m; spenn = 2 * m; }
  const e = Math.pow(10, Math.floor(Math.log10(spenn / 5)));
  for (const f of [1, 2, 2.5, 5, 10, 20]) { const s = f * e, a = Math.floor(lav / s + 1e-9) * s; if (a + 5 * s >= hoy - 1e-9) return {fra: a, trinn: s, til: a + 5 * s}; }
  return {fra: lav, trinn: spenn / 5, til: hoy};
}
const nnKlokke = (t) => new Date(t * 1000).toLocaleTimeString(T('nb-NO', 'en-GB'), {hour: '2-digit', minute: '2-digit'});
function nnKurve(g) {
  const naa = Date.now() / 1000, dogn = naa - 86400, tk = window.nabeTolk, svgns = 'http://www.w3.org/2000/svg', svg = g.querySelector('svg'), felt = g.querySelector('.nx-graf-felt');
  const ser = g.nxSer.map((s, nr) => {
    const p = s.hvor && window.nabeFolg.punktet(s.hvor.adr, s.hvor.objid); if (!p) return null;
    const l = nabeTing.linjer(s.hvor.adr, p).map(x => x.filter(([t, v]) => t >= dogn && typeof v === 'number' && isFinite(v))).filter(x => x.length > 1);
    return l.length ? {...s, nr, p, l, art: /^(binary|multi)/.test(p.type || '') ? 'trinn' : (p.unit_symbol || '')} : null;
  }).filter(Boolean);
  if (!ser.length || !felt) return;
  // It begins where there is a line to see. One reading from this morning and then nothing would leave the rest of the frame empty, and is no curve yet.
  const biter = ser.flatMap(s => s.l.map(x => [x[0][0], x[x.length - 1][0]])), lange = biter.filter(([a, b]) => b - a > 60), start = Math.min(...lange.map(x => x[0])), fra = Math.min(start, naa - 600), X = (t) => (t - fra) / (naa - fra) * 100, akser = new Map();
  if (!lange.length) return;
  for (const s of ser) s.l = s.l.filter(x => x[x.length - 1][0] >= start);
  for (const a of new Set(ser.map(s => s.art))) {
    const v = ser.filter(s => s.art === a).flatMap(s => s.l.flatMap(x => x.map(q => q[1]))), lav = v.reduce((m, x) => Math.min(m, x), Infinity), hoy = v.reduce((m, x) => Math.max(m, x), -Infinity);
    akser.set(a, a === 'trinn' ? {fra: -.15, til: Math.max(1, hoy) + .15} : nnSkalaFor(lav, hoy));
  }
  svg.querySelectorAll('path').forEach(x => x.remove()); felt.querySelectorAll('.nx-graf-y').forEach(x => x.remove());
  for (const s of ser) {
    const a = akser.get(s.art), Y = (v) => 100 - (v - a.fra) / (a.til - a.fra) * 100; let d = '';
    for (const x of s.l) { let fx = -9, fy = -9; x.forEach(([t, v], i) => { const q = X(t), y = Y(v); if (i && i < x.length - 1 && q - fx < .06 && Math.abs(y - fy) < .4) return; d += `${i ? 'L' : 'M'}${q.toFixed(2)} ${y.toFixed(2)}`; fx = q; fy = y; }); }
    const b = document.createElementNS(svgns, 'path'); b.setAttribute('d', d); b.setAttribute('stroke', s.farge); svg.appendChild(b);
  }
  // the first two units have their numbers at the sides, the others are read by pointing
  [...akser].filter(([a]) => a !== 'trinn').slice(0, 2).forEach(([e, a], i) => {
    const y = document.createElement('div'); y.className = 'nx-graf-y' + (i ? ' h' : ''); const des = a.trinn >= 1 && Number.isInteger(a.trinn) ? 0 : a.trinn >= .1 ? 1 : 2;
    y.innerHTML = `<b>${esc(e)}</b>` + Array.from({length: 6}, (_, n) => `<span>${(a.til - n * a.trinn).toFixed(des).replace(/^-(0(\.0+)?)$/, '$1')}</span>`).join(''); felt.appendChild(y);
  });
  const antY = Math.min(2, [...akser.keys()].filter(a => a !== 'trinn').length);
  felt.className = 'nx-graf-felt y' + antY;
  const tid = g.querySelector('.nx-graf-x') || g.insertBefore(document.createElement('div'), g.querySelector('.nx-graf-navn')); tid.className = 'nx-graf-x y' + antY;
  tid.innerHTML = [fra, (fra + naa) / 2, naa].map(t => `<span>${nnKlokke(t)}</span>`).join('');
  const linje = g.querySelector('.nx-merknad'), sier = T(`Det NABE har sett siden ${nnKlokke(start)}. Stasjonen tegner dem av loggene sine.`, `What NABE has seen since ${nnKlokke(start)}. The station draws them from its histories.`);
  if (!g.nnPeker) linje.textContent = sier;
  // Pointing at a time: what each of them was then.
  const peker = svg.querySelector('.pek') || svg.appendChild(document.createElementNS(svgns, 'line')); peker.setAttribute('class', 'pek'); peker.setAttribute('y1', 0); peker.setAttribute('y2', 100); peker.style.display = 'none'; const navn = [...g.querySelectorAll('.nx-graf-navn span')];
  const bort = () => { g.nnPeker = false; peker.style.display = 'none'; linje.textContent = sier; navn.forEach(x => x.querySelector('em')?.remove()); };
  svg.onpointermove = (e) => {
    const r = svg.getBoundingClientRect(), t = fra + (e.clientX - r.left) / (r.width || 1) * (naa - fra); g.nnPeker = true;
    peker.style.display = ''; peker.setAttribute('x1', X(t)); peker.setAttribute('x2', X(t)); linje.textContent = nnKlokke(t);
    for (const s of ser) {
      const x = s.l.find(q => q[0][0] <= t && q[q.length - 1][0] >= t), el = navn[s.nr]; let em = el.querySelector('em'); if (!em) el.appendChild(em = document.createElement('em'));
      const v = x && x.reduce((m, q) => (q[0] <= t ? q[1] : m), x[0][1]);
      em.textContent = !x ? '–' : s.art === 'trinn' ? tk.verdi({...s.p, value: /^binary/.test(s.p.type) ? (v ? 'active' : 'inactive') : v, status: [], reliability: null, unread: undefined}) : `${nnTall(v, s.p, (nnPlante().punkt[s.abs] || {}).des)} ${s.art}`.trim();
    }
  };
  svg.onpointerleave = bort;
}
