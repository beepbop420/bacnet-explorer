/* The symbol palette of the little Niagara: what a page can have, as the module draws it. The common things stand in
   groups, and a search goes through every symbol the module has. A click puts it in the middle of the page, a drag puts
   it where it is let go. A symbol that is not connected can be connected to something in the plant afterwards, and is
   then drawn by the include that shows its values. */
'use strict';

function nnPalettHtml() {
  const gr = BOG.svar.palett || [], sok = (NN.palSok || '').toLowerCase(), modul = gr[0] ? gr[0].ting[0].bilde.split('/symbols/')[0] : '';
  if (!gr.length) return '';
  // A long compound is split where its parts meet, not wherever the tile ends.
  const delt = (n) => esc(n).replace(/([a-zæøå]{6,})(tank|kar|ventil|veksler|pumpe|måler|føler)(?![a-zæøå])/gi, '$1&shy;$2');
  const k = (id, bilde, navn) => `<button type="button" draggable="true" data-symbol="${esc(id)}" title="${esc(navn)}"><img data-sym="${esc(bilde)}" alt=""><span>${delt(navn)}</span></button>`;
  let inn;
  if (sok) {
    const t = gr.flatMap(g => g.ting).filter(x => (x.navn + ' ' + x.en).toLowerCase().includes(sok)).map(x => k(x.id, x.bilde, T(x.navn, x.en)));
    const s = (BOG.svar.symboler || []).filter(x => x.toLowerCase().replace(/[_/]/g, ' ').includes(sok)).slice(0, 60).map(x => k('symbols/' + x, `${modul}/symbols/${x}`, x.replace(/\.svg$/, '').replace(/[_/]/g, ' ')));
    inn = t.length + s.length ? `<div class="nn-pal">${t.join('')}${s.join('')}</div>` : `<p class="nn-tomt">${T('Ingen symboler med det navnet.', 'No symbols by that name.')}</p>`;
  } else inn = gr.map((g, i) => `<details${(NN.palApen ?? 0) === i ? ' open' : ''} data-pal="${i}"><summary>${esc(T(g.navn, g.en))}</summary><div class="nn-pal">${g.ting.map(x => k(x.id, x.bilde, T(x.navn, x.en))).join('')}</div></details>`).join('');
  return `<section class="nn-palett"><h4>${T('Symboler', 'Symbols')}</h4><div class="nn-sok nn-sok2">${nnIk('lupe')}<input type="search" data-palsok="1" value="${esc(NN.palSok || '')}" placeholder="${T('Søk i hele modulen', 'Search the whole module')}"></div>${inn}</section>`;
}
/* The pictures come from the module on this PC, asked for once and kept. */
async function nnPalettBilder(rot) {
  const l = [...rot.querySelectorAll('img[data-sym]:not([src])')]; if (!l.length) return;
  await PX.forbered(PX.parse(`<x>${[...new Set(l.map(i => i.dataset.sym))].map(o => `<Picture image="${esc(o)}"/>`).join('')}</x>`), BOG.svar.filer, nnHent);
  if (!BOG.svar) return;
  for (const i of l) { const b = PX.bildeFor(i.dataset.sym, BOG.svar.filer); if (b) i.src = b.img; }
}
async function nnNyttSymbol(slag, plass, sti, erstatt) {
  const [x, y] = plass || nnMidtILerret();
  const side = NN.side, skift = BOG.skift, d = await bogSpor('del', {side, slag, sti: sti || '', x, y});
  if (d.status !== 'done') { if (d.error !== 'laast') toast(T('Fikk ikke laget symbolet', 'Could not make the symbol'), true); return; }
  if (nnBladd(side, skift)) return;
  nnHusk();
  const bort = erstatt || [], l = nnEndr(NN.side).filter(q => !q.ny || !bort.includes('ny:' + q.ny)), nye = [];
  for (const k of bort) if (!k.startsWith('ny:')) l.push({k, slett: true});
  for (const xml of d.deler) { const id = nnNyId(); nye.push('ny:' + id); l.push({ny: id, lerret: 'tegning', xml, slag}); }
  nnSettEndr(NN.side, l); NN.velgEtter = nye; nnHentSide();
}
/* Which kind of thing a bare symbol is, so it can be connected. */
function nnSlagFor(d) {
  const e = d && d.nxEl, m = e && e.tagName === 'Picture' && /\/symbols\/(.+)$/.exec(PX.dek(e.getAttribute('image') || '')); if (!m) return '';
  for (const g of BOG.svar.palett || []) for (const x of g.ting) if (x.bilde.endsWith('/symbols/' + m[1])) return x.id;
  return '';
}
/* The bare symbol and the name beside it make way for the one that shows the values. */
function nnKoblTil(slag, gml, sted, sti) {
  const navn = nnEndr(NN.side).filter(q => q.slag === slag && q.ny).map(q => 'ny:' + q.ny).filter(q => {
    const x = [...NN.px.querySelectorAll('.nx-del')].find(y => y.nxKey === q); if (!x) return false;
    const b = nnBoks(x); return Math.abs(b[0] - sted[0]) < 80 && Math.abs(b[1] - sted[1]) < 120;
  });
  return nnNyttSymbol(slag, [sted[0] + sted[2] / 2, sted[1] + sted[3] / 2], sti, [...new Set([...gml, ...navn])]);
}
function nnKoblPalett(el) {
  el.addEventListener('input', (e) => {
    if (!e.target.dataset.palsok) return;
    NN.palSok = e.target.value.trim();
    const p = el.querySelector('.nn-palett'), x = document.createElement('div'); x.innerHTML = nnPalettHtml();
    [...p.children].slice(2).forEach(c => c.remove()); [...x.firstChild.children].slice(2).forEach(c => p.appendChild(c)); nnPalettBilder(p);
  });
  el.addEventListener('toggle', (e) => {
    const d = e.target; if (!d.dataset || d.dataset.pal === undefined || !d.open) return;
    NN.palApen = Number(d.dataset.pal); el.querySelectorAll('details[data-pal]').forEach(q => { if (q !== d) q.open = false; }); nnPalettBilder(d);
  }, true);
  el.addEventListener('dragstart', (e) => {
    const k = e.target.closest?.('[data-symbol]'); if (!k) return;
    e.dataTransfer.setData('text/nabu-symbol', k.dataset.symbol); e.dataTransfer.effectAllowed = 'copy';
    const i = k.querySelector('img'); if (i && i.src) e.dataTransfer.setDragImage(i, 16, 16);
  });
  const sc = el.closest('.nn').querySelector('.nn-scene');
  sc.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('text/nabu-symbol')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  sc.addEventListener('drop', (e) => {
    const s = e.dataTransfer.getData('text/nabu-symbol'); if (!s) return; e.preventDefault();
    const f = nnFlate(); if (!f) return;
    const r = f.getBoundingClientRect(), z = nnSkala();
    nnNyttSymbol(s, [nnRund((e.clientX - r.left) / z), nnRund((e.clientY - r.top) / z)]);
  });
}
