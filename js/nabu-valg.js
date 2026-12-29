/* The right side of the little Niagara: what is taken hold of and what may be changed on it, the choices a page was
   made from, and the questions NABU has when the plant itself does not say. The colours offered are the ones the
   design guide has, each with what it means, so a page made here cannot leave the standard by accident. */
'use strict';

const NN_TEKSTFARGER = [['#404040', 'Tekst og målt verdi', 'Text and measured value'], ['darkOrange', 'Settpunkt som kan endres', 'Setpoint that can be changed'],
  ['dodgerBlue', 'Beregnet settpunkt', 'Calculated setpoint'], ['silver', 'Tilleggsinformasjon', 'Extra information']];
const NN_ROR = [['orangeRed', 'Varme tur', 'Heating supply'], ['salmon', 'Varme retur', 'Heating return'], ['dodgerBlue', 'Kjøling tur', 'Cooling supply'],
  ['lightSkyBlue', 'Kjøling retur', 'Cooling return'], ['#ce4e37', 'Tilluft', 'Supply air'], ['#378bce', 'Uteluft', 'Outdoor air'], ['#cea537', 'Avtrekk', 'Extract air'], ['silver', 'Ramme', 'Frame']];
const NN_DEL = [[/\/pump\/.*duo/, 'Tvillingpumpe', 'Twin pump'], [/\/pump\//, 'Pumpe', 'Pump'], [/\/valve\/(analog\/)?(inc_)?3/, 'Treveisventil', 'Three-way valve'], [/\/valve\//, 'Ventil', 'Valve'],
  [/sensor\/.*(delta)/, 'Trykkføler', 'Pressure sensor'], [/vegg|wall_out/, 'Uteføler', 'Outdoor sensor'], [/\/sensor\//, 'Føler', 'Sensor'], [/\/fan\//, 'Vifte', 'Fan'], [/vgv_|heat_recovery/, 'Varmegjenvinner', 'Heat recovery'],
  [/coil\/.*(kb|cool)/, 'Kjølebatteri', 'Cooling coil'], [/coil\//, 'Varmebatteri', 'Heating coil'], [/damper/, 'Spjeld', 'Damper'], [/digital/, 'Digital føler', 'Digital sensor'], [/value_sp_utek/, 'Kurve', 'Curve'],
  [/beckhoff_cx|device_bacnet/, 'Kontroller', 'Controller'], [/compressor/, 'Kompressor', 'Compressor'], [/\/room\//, 'Rom', 'Room'],
  [/value_spk/, 'Beregnet verdi', 'Calculated value'], [/value_sp/, 'Settpunkt', 'Setpoint'], [/value/, 'Verdi', 'Value'], [/energy/, 'Energimåler', 'Energy meter'], [/water/, 'Vannmåler', 'Water meter']];
const nnT = (x, i) => T(x[i], x[i + 1]);

/* A part that is fitted to the plant is a copy of one of the module's, and says in its first line which one. */
function nnOpphav(o) {
  const d = /^file:\^/.test(o) && PX.dok(o, BOG.svar.filer);
  for (const c of d ? d.childNodes : []) { const m = c.nodeType === 8 && /kopi av (module:\S+?\.px)\./.exec(c.data); if (m) return m[1]; }
  return o;
}
function nnHva(d) {
  const e = d.nxEl, o = nnOpphav(PX.dek(e.getAttribute('ord') || '')), t = e.tagName;
  if (t === 'PxInclude') { const x = NN_DEL.find(([r]) => r.test(o)); return o ? (x ? nnT(x, 1) : T('Del fra modulen', 'Part from the module')) : T('Klikkflate', 'Click area'); }
  if (t === 'WebWidget') { const j = e.getAttribute('js') || ''; return /Chart/.test(j) ? T('Kurver', 'Curves') : /shadow/i.test(j) ? T('Skygge', 'Shadow') : /Weather/.test(j) ? T('Vær', 'Weather') : T('Skript', 'Script'); }
  return {Label: T('Tekst', 'Text'), BoundLabel: T('Tekst', 'Text'), Line: PX.tall(e.getAttribute('pen') || '3')[0] >= 10 ? T('Kanal', 'Duct') : T('Rør', 'Pipe'), Picture: T('Symbol', 'Symbol'), Rect: T('Ramme', 'Frame'), GridPane: T('Gruppe', 'Group'), ImageButton: T('Knapp', 'Button'),
    Polygon: T('Flate', 'Shape'), Ellipse: T('Sirkel', 'Circle'), Bargraph: T('Søyle', 'Bar'), CurrentDaySummary: T('Dagsplan', 'Day plan')}[t] || T('Gruppe', 'Group');
}
function nnSti(d) { const a = d.dataset && d.dataset.ord; return a ? a.split('/').filter(Boolean).map(PX.dek) : []; }

/* ------------------------------------------------------------ the panel */
function nnInsp() {
  const el = NN.el.querySelector('.nn-insp');
  const fokus = document.activeElement;
  if (fokus && el.contains(fokus) && /^(INPUT|SELECT)$/.test(fokus.tagName) && fokus.type !== 'range' && !NN.velgEtter) return;      // never redraw under a hand that types
  if (NN.velgEtter) {
    const vil = [].concat(NN.velgEtter); NN.velgEtter = null;
    NN.valgt = [...NN.px.querySelectorAll('.nx-del')].filter(x => vil.includes(x.nxKey)); nnVisValg();
    const nei = vil.filter(q => q.startsWith('ny:') && !NN.valgt.some(x => x.nxKey === q));          // what the file cannot take is not kept as if it had
    if (nei.length) { nnSettEndr(NN.side, nnEndr(NN.side).filter(x => !x.ny || !nei.includes('ny:' + x.ny))); toast(nei.length === vil.length ? T('Det lar seg ikke legge på dette bildet', 'That cannot be put on this page') : T(`${nei.length} av ${vil.length} deler lot seg ikke legge på bildet`, `${nei.length} of ${vil.length} parts could not be put on the page`), true); }
  }
  el.innerHTML = NN.rediger && NN.valgt.length ? (NN.valgt.length === 1 ? nnInspEn(NN.valgt[0]) : nnInspFlere()) : nnInspSide();
  el.querySelectorAll('[data-variant]').forEach(nnVariantBilde);
  const pal = el.querySelector('.nn-palett details[open], .nn-palett > .nn-pal'); if (pal) nnPalettBilder(pal);
}
const nnFelt = (navn, verdi, k, ekstra = '') => `<label class="nn-f"><span>${navn}</span><input data-felt="${k}" value="${esc(verdi)}" ${ekstra}></label>`;
function nnFargevalg(liste, valgt, k) {
  return `<div class="nn-farger" role="radiogroup">${liste.map(x => `<button type="button" role="radio" aria-checked="${x[0].toLowerCase() === String(valgt || '').toLowerCase()}" data-farge="${x[0]}" data-felt="${k}"><i style="background:${x[0]}"></i><span>${nnT(x, 1)}</span></button>`).join('')}</div>`;
}
function nnInspEn(d) {
  const e = d.nxEl, t = e.tagName, b = nnBoks(d), sti = nnSti(d), punkt = nnPlante().punkt[d.dataset.ord], navn = sti.slice(-1)[0] || '';
  let h = `<div class="nn-hode"><small>${esc(nnHva(d))}</small><b>${esc(navn || e.getAttribute('text') || '')}</b>${punkt && punkt.b ? `<p>${esc(punkt.b)}</p>` : ''}${sti.length ? `<code>${esc(sti.slice(-4).join('/'))}</code>` : ''}</div>`;
  const skrift = e.getAttribute('font') || '12.0pt Tahoma', st = PX.tall(skrift)[0] || 12;
  if (/Label$/.test(t) && !d.querySelector('.nx-ukjent') && !e.querySelector('ObjectToString')) h += `<section>${nnFelt(T('Tekst', 'Text'), e.getAttribute('text') || '', 'text')}</section>`;
  if (/Label$/.test(t)) h += `<section><h4>${T('Skrift', 'Font')}</h4><div class="nn-seg">${[[12, T('Vanlig', 'Normal')], [14, T('Korttittel', 'Card title')], [20, T('Seksjon', 'Section')], [30, T('Sidetittel', 'Page title')]].map(([n, x]) => `<button type="button" data-skrift="${n}" aria-pressed="${st === n}" title="${n} pt">${x}</button>`).join('')}</div>
    <div class="nn-seg"><button type="button" data-fet="1" aria-pressed="${/bold/.test(skrift)}"><b>${T('Fet', 'Bold')}</b></button>${['left', 'center', 'right'].map((a, i) => `<button type="button" data-hal="${a}" aria-pressed="${(e.getAttribute('halign') || 'center') === a}">${[T('Venstre', 'Left'), T('Midt', 'Centre'), T('Høyre', 'Right')][i]}</button>`).join('')}</div>
    <h4>${T('Farge', 'Colour')}</h4>${nnFargevalg(NN_TEKSTFARGER, e.getAttribute('foreground'), 'foreground')}</section>`;
  if (t === 'Line' || t === 'Rect') {
    const pen = e.getAttribute('pen') || '3.0 capRound joinRound', br = PX.tall(pen)[0] || 3;
    h += `<section><h4>${T('Hva går i det', 'What runs in it')}</h4>${nnFargevalg(NN_ROR, e.getAttribute('stroke'), 'stroke')}
      <div class="nn-seg">${[[3, T('Rør', 'Pipe')], [20, T('Kanal', 'Duct')]].map(([n, x]) => `<button type="button" data-pen="${n}" aria-pressed="${br === n}">${x}</button>`).join('')}<button type="button" data-stiplet="1" aria-pressed="${/dash\(/.test(pen)}">${T('Stiplet', 'Dashed')}</button></div></section>`;
  }
  const slag = nnSlagFor(d);
  if (slag) h += `<section class="nn-knapper"><button type="button" class="nn-kobl" data-kobl="${esc(slag)}">${T('Koble til anlegget', 'Connect to the plant')}</button></section>`;
  const v = t === 'PxInclude' ? nnVarianter(e) : [];
  if (v.length > 1) h += `<section><h4>${T('Retning', 'Direction')}</h4><div class="nn-varianter">${v.map(o => `<button type="button" data-variant="${esc(o)}" aria-pressed="${o === nnOpphav(PX.dek(e.getAttribute('ord')))}" title="${esc(o.split('/').pop().replace(/^inc_|\.px$/g, '').replace(/_/g, ' '))}"></button>`).join('')}</div></section>`;
  const str = [...e.children].filter(c => c.tagName === 'String');
  if (str.length) h += `<section><h4>${T('Merking', 'Marking')}</h4>${str.map(s => nnFelt(esc(s.getAttribute('name')), s.getAttribute('value') || '', 'p:' + s.getAttribute('name'))).join('')}</section>`;
  if (t !== 'Line') h += `<section><h4>${T('Plass', 'Place')}</h4><div class="nn-fire">${['X', 'Y', T('B', 'W'), 'H'].map((n, i) => nnFelt(n, String(Math.round(b[i] * 10) / 10), 'boks' + i, 'inputmode="decimal"')).join('')}</div></section>`;
  return h + nnInspKnapper();
}
const nnInspKnapper = () => `<section class="nn-knapper"><button type="button" data-gjor="foran">${T('Legg foran', 'Bring to front')}</button><button type="button" data-gjor="bak">${T('Legg bak', 'Send to back')}</button>
  <button type="button" data-gjor="kopi">${T('Kopier', 'Copy')}</button><button type="button" data-gjor="slett">${T('Ta bort', 'Remove')}</button></section>
  ${NN.rediger && (BOG.svar.palett || []).length ? `<section class="nn-knapper"><button type="button" data-gjor="flere" title="Esc">${T('Flere symboler', 'More symbols')}</button></section>` : ''}`;
function nnInspFlere() {
  // A symbol out of the palette comes with its name beside it, and both are chosen then. It is to be connected all the same.
  const sy = NN.valgt.filter(d => nnSlagFor(d)), slag = sy.length === 1 && NN.valgt.length < 4 ? nnSlagFor(sy[0]) : '';
  return `<div class="nn-hode"><small>${T('Valgt', 'Chosen')}</small><b>${slag ? esc(nnHva(sy[0])) : T(`${NN.valgt.length} deler`, `${NN.valgt.length} parts`)}</b></div>
    ${slag ? `<section class="nn-knapper"><button type="button" class="nn-kobl" data-kobl="${esc(slag)}">${T('Koble til anlegget', 'Connect to the plant')}</button></section>` : ''}
    <section><h4>${T('Rett inn', 'Align')}</h4><div class="nn-seg nn-seg3">${[['v', T('Venstre', 'Left')], ['m', T('Midt', 'Centre')], ['h', T('Høyre', 'Right')], ['t', T('Topp', 'Top')], ['s', T('Senter', 'Middle')], ['b', T('Bunn', 'Bottom')]].map(([k, x]) => `<button type="button" data-rett="${k}">${x}</button>`).join('')}</div>
    <div class="nn-seg"><button type="button" data-rett="fx">${T('Fordel bortover', 'Spread across')}</button><button type="button" data-rett="fy">${T('Fordel nedover', 'Spread down')}</button></div></section>${nnInspKnapper()}`;
}

/* ------------------------------------------------------------ variants of a part */
const nnAnkerLager = new Map();
function nnAnker(o) {
  if (nnAnkerLager.has(o)) return nnAnkerLager.get(o);
  const d = PX.lager.xml.get(o), c = d && d.querySelector('content > CanvasPane'); if (!c) return null;
  const vs = PX.tall(c.getAttribute('viewSize')); let r = [vs[0], vs[1], vs[0] / 2, vs[1] / 2];
  for (const p of c.getElementsByTagName('Picture')) {
    const s = [p.getAttribute('image'), ...[...p.getElementsByTagName('Image')].map(i => i.getAttribute('value')), ...[...p.querySelectorAll('[map]')].map(i => i.getAttribute('map'))].join(' ');
    if (/\/symbols\/(pump|valve|fan|sensors|damper|compressor|coil|heat_recovery)\//.test(s)) { const l = PX.tall(p.getAttribute('layout')); if (l.length > 3) { r = [vs[0], vs[1], l[0] + l[2] / 2, l[1] + l[3] / 2]; break; } }
  }
  nnAnkerLager.set(o, r); return r;
}
function nnVarianter(e) {
  const o = nnOpphav(PX.dek(e.getAttribute('ord') || '')), alle = (BOG.svar.varianter || {});
  const m = /^(module:\/\/[^/]+)\/(px\/.+)$/.exec(o); if (!m) return [];
  for (const g of alle.grupper || []) if (g.includes(m[2])) return g.map(x => m[1] + '/' + x);
  return [];
}
async function nnVariantBilde(k) {
  const o = k.dataset.variant, e = NN.valgt[0] && NN.valgt[0].nxEl; if (!e) return;
  await PX.forbered(PX.parse(`<x><PxInclude ord="${esc(o)}"/></x>`), BOG.svar.filer, nnHent);
  const a = nnAnker(o); if (!a || !k.isConnected || !BOG.svar || !BOG.svar.bilder[NN.side]) return;
  const x = PX.parse(`<px><content><CanvasPane viewSize="${a[0]},${a[1]}"><PxInclude layout="0,0,${a[0]},${a[1]}" ord="${esc(o)}" variables="${esc(e.getAttribute('variables') || '')}"/></CanvasPane></content></px>`);
  const b = BOG.svar.bilder[NN.side], v = PX.vis({doc: x, base: NN.base || b.base, filer: BOG.svar.filer}, nnPlante());
  const s = Math.min(64 / a[0], 48 / a[1], 1); v.style.cssText = `width:${a[0]}px;height:${a[1]}px;transform:scale(${s});transform-origin:center;flex:none;background:none`;
  k.replaceChildren(v);
}

/* Turned round where it stands: the symbol stays, and what is written beside it goes with the new one. */
async function nnRetning(til) {
  const d = NN.valgt[0], x = d && d.nxEl; if (!x) return;
  const fra = nnOpphav(PX.dek(x.getAttribute('ord')));
  await PX.forbered(PX.parse(`<x><PxInclude ord="${esc(fra)}"/><PxInclude ord="${esc(til)}"/></x>`), BOG.svar.filer, nnHent);
  const a = nnAnker(fra), b = nnAnker(til), n = PX.tall(x.getAttribute('layout')); if (!a || !b || NN.valgt[0] !== d) return;
  nnSett({ord: til, layout: [n[0] + a[2] - b[2], n[1] + a[3] - b[3], b[0], b[1]].map(nnTall1).join(',')});
}

/* ------------------------------------------------------------ changing what is chosen */
function nnSett(a, p) {
  const d = NN.valgt[0]; if (!d) return;
  nnHusk();
  for (const [k, v] of Object.entries(a)) d.nxEl.setAttribute(k, v);
  if (p) {
    for (const [k, v] of Object.entries(p)) { const s = [...d.nxEl.children].find(c => c.tagName === 'String' && c.getAttribute('name') === k); if (s) s.setAttribute('value', v); }
    const l = nnEndr(NN.side).map(x => ({...x})), ny = d.nxKey.startsWith('ny:') && l.find(y => y.ny === d.nxKey.slice(3)); let x = l.find(y => y.k === d.nxKey && !y.slett);
    if (ny) ny.xml = new XMLSerializer().serializeToString(d.nxEl);          // one that was added carries its own texts
    else { if (!x) l.push(x = {k: d.nxKey, a: {}}); x.p = Object.assign({}, x.p, p); }
    nnSettEndr(NN.side, l);
  }
  if (Object.keys(a).length) nnEndre(d.nxKey, a);
  nnOmtegn([d.nxKey]);
  if (a.ord) { clearTimeout(nnBakTid); NN.velgEtter = d.nxKey; nnHentSide(); }          // another part: the server fits it to the names the component has here
}
function nnKoblInsp(el) {
  el.addEventListener('click', (e) => {
    const k = e.target.closest('button'); if (!k) return;
    const d = NN.valgt[0], x = d && d.nxEl;
    if (k.dataset.farge) { nnSett({[k.dataset.felt]: k.dataset.farge}); return; }
    if (k.dataset.skrift || k.dataset.fet) {
      const f = x.getAttribute('font') || '12.0pt Tahoma', st = k.dataset.skrift ? Number(k.dataset.skrift) : PX.tall(f)[0] || 12;
      const fet = k.dataset.fet ? !/bold/.test(f) : st > 12 || /bold/.test(f);
      nnSett({font: `${fet ? 'bold ' : ''}${st.toFixed(1)}pt Tahoma`}); return;
    }
    if (k.dataset.hal) { nnSett({halign: k.dataset.hal}); return; }
    if (k.dataset.pen) { nnSett({pen: k.dataset.pen === '3' ? '3.0 capRound joinRound' : '20.0'}); return; }
    if (k.dataset.stiplet) { const p = x.getAttribute('pen') || '3.0', w = PX.tall(p)[0] || 3; nnSett({pen: /dash\(/.test(p) ? (w < 10 ? `${w.toFixed(1)} capRound joinRound` : w.toFixed(1)) : `${w.toFixed(1)} dash(${Math.max(8, w).toFixed(1)},${Math.max(4, w / 2).toFixed(1)})`}); return; }          // as wide as it was
    if (k.dataset.variant) { nnRetning(k.dataset.variant); return; }
    if (k.dataset.rett) { nnRettInn(k.dataset.rett); return; }
    if (k.dataset.gjor === 'slett') { nnTaBort(); return; }
    if (k.dataset.gjor === 'kopi') { nnKopier(); return; }
    if (k.dataset.gjor === 'flere') { NN.valgt = []; nnVisValg(); nnInsp(); el.querySelector('.nn-palett')?.scrollIntoView({block: 'start'}); return; }      // the chosen part makes way for the palette
    if (k.dataset.gjor === 'foran' || k.dataset.gjor === 'bak') {
      // They are laid out in the order they stand in the list, so the one that is to lie in front of the others comes last there too.
      nnHusk(); const l = nnEndr(NN.side).map(y => ({...y}));
      for (const q of k.dataset.gjor === 'foran' ? NN.valgt : [...NN.valgt].reverse()) { const i = l.findIndex(z => (z.ny ? 'ny:' + z.ny : z.k) === q.nxKey && !z.slett), y = i < 0 ? {k: q.nxKey, a: {}} : l.splice(i, 1)[0]; y.lag = k.dataset.gjor === 'foran' ? 'for' : 'bak'; l.push(y); }
      const vil = NN.valgt.map(q => q.nxKey); nnSettEndr(NN.side, l); NN.velgEtter = vil; nnHentSide(); return;
    }
    if (k.dataset.nullstill) { nnHusk(); nnSettEndr(NN.side, []); nnHentSide(); return; }
    if (k.dataset.leggtil) { nnNyDel(k.dataset.leggtil); return; }
    if (k.dataset.symbol) { nnNyttSymbol(k.dataset.symbol); return; }
    if (k.dataset.kobl) { nnVelgPunkt(k.dataset.kobl); return; }
    nnValgKlikk(k);
  });
  el.addEventListener('change', (e) => {
    const f = e.target.dataset.felt; if (!f) { nnValgEndre(e.target); return; }
    const d = NN.valgt[0]; if (!d) return;
    if (f === 'text') nnSett({text: e.target.value});
    else if (f.startsWith('p:')) nnSett({}, {[f.slice(2)]: e.target.value});
    else if (f.startsWith('boks')) {
      const b = nnBoks(d), i = Number(f.slice(4)), v = parseFloat(e.target.value.replace(',', '.')); if (isNaN(v)) return;
      b[i] = v; nnSett(d.nxEl.hasAttribute('layout') ? {layout: b.map(nnTall1).join(',')} : {geom: b.map(nnTall1).join(',')});
    }
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.felt) e.target.blur(); });
  el.addEventListener('paste', nnLimRomnavn);
  nnDraKurs(el); nnKoblPalett(el);
}
function nnRettInn(k) {
  const v = NN.valgt, b = v.map(nnBoks), x0 = Math.min(...b.map(q => q[0])), y0 = Math.min(...b.map(q => q[1])), x1 = Math.max(...b.map(q => q[0] + q[2])), y1 = Math.max(...b.map(q => q[1] + q[3]));
  nnHusk();
  const gjor = (i, dx, dy) => { const a = nnFlyttet(v[i].nxEl, dx, dy); for (const [n, w] of Object.entries(a)) v[i].nxEl.setAttribute(n, w); nnEndre(v[i].nxKey, a); };
  if (k === 'fx' || k === 'fy') {
    const a = k === 'fx' ? 0 : 1, r = b.map((q, i) => [q[a] + q[a + 2] / 2, i]).sort((p, q) => p[0] - q[0]), f = r[0][0], t = r[r.length - 1][0];
    r.forEach(([m, i], n) => { const d = f + (t - f) * n / Math.max(1, r.length - 1) - m; gjor(i, a ? 0 : d, a ? d : 0); });
  } else b.forEach((q, i) => gjor(i, k === 'v' ? x0 - q[0] : k === 'h' ? x1 - q[0] - q[2] : k === 'm' ? (x0 + x1 - q[2]) / 2 - q[0] : 0, k === 't' ? y0 - q[1] : k === 'b' ? y1 - q[1] - q[3] : k === 's' ? (y0 + y1 - q[3]) / 2 - q[1] : 0));
  nnOmtegn(v.map(d => d.nxKey));
}

/* ------------------------------------------------------------ the page's own choices */
const NN_ROLLER = [['', 'Kurs', 'Circuit'], ['hoved', 'Hovedstokk', 'Main line'], ['primar', 'Før veksler', 'Before the exchanger'], ['bereder', 'Beredere', 'Tap water tanks']];
function nnInspSide() {
  if (NN.sted) return nsInspHtml();
  const b = BOG.svar.bilder[NN.side], s = b.styring || {}, [h, u] = nnSideNavn(NN.side), n = nnEndr(NN.side).length;
  if (BY.paa) return byPanel();
  let ut = nnSporsmalHtml() + `<div class="nn-hode"><small>${T('Bildet', 'The page')}</small><b>${esc(h)}</b>${u ? `<p>${esc(u)}</p>` : ''}</div>`;
  if (s.type === 'sb' || s.sb) ut += koPanel(s);
  else if (s.type === 'varme') ut += nnVarmeValg(s);
  else if (s.type === 'luft') ut += nnLuftValg(s);
  else if (s.type === 'topologi') ut += nnTopoValg(s);
  else if (s.type === 'rom' || s.type === 'maaler') ut += nnRomValg(s);
  if (NN.rediger) ut += nsDeler() + nnPalettHtml();
  if (NN.rediger) ut += `<section><h4>${T('Legg til', 'Add')}</h4><div class="nn-leggtil">${[['tekst', T('Tekst', 'Text')], ['ror', T('Rør', 'Pipe')], ['ramme', T('Ramme', 'Frame')], ['punkt', T('Fra anlegget', 'From the plant')]].map(([k, t]) => `<button type="button" data-leggtil="${k}">${t}</button>`).join('')}</div></section>`;
  if (n) ut += `<section class="nn-knapper"><button type="button" data-nullstill="1">${T('Fjern mine endringer på dette bildet', 'Drop my changes on this page')}</button></section>`;
  if (!s.type && !NN.rediger) ut += `<p class="nn-tips">${T('Slå på Rediger for å flytte, skrive om og legge til. Det du gjør her, blir gjort i fila.', 'Turn on Edit to move, rewrite and add. What you do here is done in the file.')}</p>`;
  return ut;
}
const nnSys = (id) => (BOG.valg.sys || {})[id] || {};
function nnSettSys(id, a) {
  BOG.valg.sys = Object.assign({}, BOG.valg.sys);
  const x = Object.assign({}, BOG.valg.sys[id], a);
  for (const k of Object.keys(x)) if (x[k] === '' || x[k] === null || x[k] === undefined) delete x[k];
  if (Object.keys(x).length) BOG.valg.sys[id] = x; else delete BOG.valg.sys[id];
  bogLagreValg(); bogForhand(naboResultatVist(), true);
}
/* What hangs on what on the energy centre is put together on the board (nabu-bygg.js). Here stands the way in. */
function nnKoblingHtml(l) {
  const gjettet = l.filter(k => !k.sikker && k.typ !== '350' && !k.valgt).length;
  return `<section class="nn-kobling"><h4>${T('Oppbygging', 'How it is put together')}</h4>
    <p class="nn-tips">${T('Linja går gjennom det som henger sammen. Hva som henger på hva, hva som er en gren, rekkefølgen og kursene kan du flytte på selv.', 'The line runs through what hangs together. What hangs on what, what is a branch, the order and the circuits are yours to move.')}${gjettet ? ' ' + T(`${gjettet} ${gjettet === 1 ? 'kobling er gjettet' : 'koblinger er gjettet'}.`, `${gjettet} ${gjettet === 1 ? 'connection is a guess' : 'connections are guesses'}.`) : ''}</p>
    <button type="button" class="nn-stor" data-byaapne="1">${T('Bygg opp', 'Build')}</button></section>`;
}
function nnSettHenger(ider, v) {
  const n = Object.assign({}, BOG.valg.henger);
  for (const id of ider) { if (v) n[id] = v; else delete n[id]; }
  byHusk(); BOG.valg.henger = n; bogLagreValg(); bogForhand(naboResultatVist(), true);
}
function nnVarmeValg(s) {
  if (s.koblinger) return nnKoblingHtml(s.koblinger);
  return s.deler.map((d, i) => `<section class="nn-kurser" data-del="${i}"><h4>${esc(T(d.navn, d.navn.replace('Varme', 'Heating').replace('Kjøling', 'Cooling').replace('Tappevann', 'Tap water')))}</h4>
    <ol>${d.systemer.map(k => nnKursRad(k)).join('')}</ol></section>`).join('');
}
/* One circuit in a list: its place, name, part, valve and room, and on the energy centre the system it belongs to. */
function nnKursRad(k, node) {
  return `<li class="nn-kurs${k.rolle === 'skjult' ? ' skjult' : ''}" data-kurs="${esc(k.id)}" data-rolle="${esc(k.rolle)}">
      <button type="button" class="nn-drag" title="${T('Dra for å endre rekkefølgen', 'Drag to change the order')}" aria-label="${T('Flytt', 'Move')} ${esc(k.nr)}"${k.rolle && k.rolle !== 'bereder' ? ' disabled' : ''}><i></i><i></i><i></i></button>
      <span class="nn-kursnr">${esc(k.nr)}</span><input data-sysnavn="${esc(k.id)}" value="${esc(k.navn)}" placeholder="${esc(k.auto || T('Navn', 'Name'))}" aria-label="${T('Navn på', 'Name of')} ${esc(k.nr)}">
      <button type="button" class="nn-vis" data-visk="${esc(k.id)}" aria-pressed="${k.rolle !== 'skjult'}" title="${k.rolle === 'skjult' ? T('Vis i bildet', 'Show on the page') : T('Ta ut av bildet', 'Leave out of the page')}">${k.rolle === 'skjult' ? '+' : '−'}</button>
      <div class="nn-kursmer"><select class="field" data-rolle-for="${esc(k.id)}"${node ? ' hidden' : ''} aria-label="${T('Rolle', 'Part')}">${NN_ROLLER.map(r => `<option value="${r[0] || 'kurs'}"${(k.rolle || 'kurs') === (r[0] || 'kurs') ? ' selected' : ''}>${nnT(r, 1)}</option>`).join('')}</select>
      ${k.ventil && !k.rolle ? (o => `<div class="ko-ipanel">${koTegn(o, koTekst(o))}<div class="ko-valg">${koValg(o)}</div></div>`)({id: k.id, slag: 'kurs', ventil: k.ventil, side: k.side, pumpe: k.pumpested, kald: node ? node.kald : /^3[357]/.test(k.nr)}) : ''}
      ${node && !k.pumpe ? `<select class="field" data-til-for="${esc(k.id)}" aria-label="${T('Hører til', 'Belongs to')}"><option value="">${T('Hører til', 'Belongs to')} ${esc(node.nr)}</option>${node.kan.map(m => `<option value="${esc(m)}">${T('Flytt til', 'Move to')} ${esc(m)}</option>`).join('')}</select>` : ''}
      ${k.rom ? `<label><input type="checkbox" data-boks-for="${esc(k.id)}"${k.boks ? ' checked' : ''}> ${T('Vis rommet', 'Show the room')}</label>` : ''}</div></li>`;
}
function nnLuftValg(s) {
  const seg = (navn, k, valg, naa) => `<section><h4>${navn}</h4><div class="nn-bildevalg">${valg.map(([v, t, sym]) => `<button type="button" data-luft="${k}" data-v="${v}" aria-pressed="${naa === v}">${sym ? `<img data-sym="${esc(sym)}" alt="">` : ''}<span>${t}</span></button>`).join('')}</div></section>`;
  const tegning = s.tegning ? `<section><h4>${T('Tegningen', 'The drawing')}</h4><div class="nn-bildevalg">${[['egen', T('Som dere har tegnet før', 'As you have drawn it before')], ['nabu', T('NABUs tegning', 'NABU\'s drawing')]].map(([v, t]) => `<button type="button" data-luft="tegning" data-v="${v}" aria-pressed="${s.tegning === v}"><span>${t}</span></button>`).join('')}</div>
    ${s.tegning === 'egen' ? `<p class="nn-tips">${T(`Laget etter ${esc(s.tegnet)}, koblet til dette aggregatet. Romnavnene er byttet med sonene.`, `Made after ${esc(s.tegnet)}, bound to this unit. The room names are replaced by the zones.`)}</p>` : ''}</section>` : '';
  if (s.tegning === 'egen') return tegning + `<section><h4>${T('Navn', 'Name')}</h4><label class="nn-f"><span>${T('Navn', 'Name')}</span><input data-sysfelt="navn" data-sysid="${esc(s.id)}" value="${esc(nnSys(s.id).navn || '')}" placeholder="${T('Ventilasjonsaggregat', 'Ventilation unit')}"></label></section>`;
  return tegning + seg(T('Varmegjenvinner', 'Heat recovery'), 'gjenvinner', [['rotary', T('Roterende', 'Rotary')], ['cross', T('Kryssveksler', 'Cross flow')], ['glycol', T('Batteri', 'Run-around')], ['ingen', T('Ingen', 'None')]], s.gjenvinner)
    + seg(T('Varmebatteri', 'Heating coil'), 'varme', [['3v', T('Vann, 3-veis', 'Water, 3-way')], ['2b', T('Vann, 2-veis med bløder', 'Water, 2-way with bleed')], ['2v', T('Vann, 2-veis', 'Water, 2-way')], ['el', T('Elektrisk', 'Electric')], ['ingen', T('Ingen', 'None')]], s.varme)
    + koBatteri(s, 'varme') + seg(T('Kjølebatteri', 'Cooling coil'), 'kjol', [['3v', T('Vann, 3-veis', 'Water, 3-way')], ['2b', T('Vann, 2-veis med bløder', 'Water, 2-way with bleed')], ['2v', T('Vann, 2-veis', 'Water, 2-way')], ['dx', 'DX'], ['ingen', T('Ingen', 'None')]], s.kjol)
    + koBatteri(s, 'kjol') + seg(T('Tilluftsvifte', 'Supply fan'), 'vifte', [['etter', T('Etter batteriene', 'After the coils')], ['foer', T('Før batteriene', 'Before the coils')]], s.vifte)
    + `<section><h4>${T('Navn og sted', 'Name and place')}</h4>${[['navn', T('Navn', 'Name'), T('Ventilasjonsaggregat', 'Ventilation unit')], ['betjener', T('Betjener', 'Serves'), T('Plan 1 og 2', 'Floors 1 and 2')], ...(s.kapasitet ? [['kapasitet', T('Kapasitet', 'Capacity'), '25 000 m³/h']] : [])].map(([k, t, p]) => `<label class="nn-f"><span>${t}</span><input data-sysfelt="${k}" data-sysid="${esc(s.id)}" value="${esc(nnSys(s.id)[k] || '')}" placeholder="${p}"></label>`).join('')}${[['plassering', T('Plassering', 'Place'), T('Teknisk rom, plan 3', 'Plant room, floor 3')], ['tavle', T('Tavle', 'Panel'), '434.001']].map(([k, t, p]) => s.enhet ? `<label class="nn-f"><span>${t}</span><input data-enhetfelt="${k}" data-enhet="${esc(s.enhet)}" value="${esc(((BOG.valg.enhet || {})[s.enhet] || {})[k] || '')}" placeholder="${p}"></label>` : '').join('')}</section>`;
}
function nnTopoValg(s) {
  return `<section class="nn-enheter"><h4>${T('Enhetene', 'The devices')}</h4>${s.enheter.map(e => `<label class="nn-f"><span title="${esc(e.navn)}">${esc(e.navn)}</span><select class="field" data-enhetslag="${esc(e.navn)}">${[['cx', 'Beckhoff CX'], ['cp', 'Beckhoff CP'], ['hawk', 'Honeywell'], ['bacnet', T('Annen BACnet', 'Other BACnet')]].map(([v, t]) => `<option value="${v}"${v === e.slag ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</section>`;
}
/* What the rooms are used for: the column Beskrivelse in the room list. A list from Excel can be pasted in any of the
   fields: names alone go downwards from there, room number and name find their own room. */
function nnRomValg(s) {
  const gr = new Map(); for (const r of s.rom) { if (!gr.has(r.gruppe)) gr.set(r.gruppe, []); gr.get(r.gruppe).push(r); }
  const uten = s.rom.filter(r => !r.navn && !r.auto).length, maaler = s.type === 'maaler';
  return `<section class="nn-romnavn${maaler ? ' bred' : ''}"><h4>${maaler ? T('Hva målerne måler', 'What the meters measure') : T('Hva rommene brukes til', 'What the rooms are used for')}</h4>
    <p class="nn-tips">${maaler ? T('Står i kolonnen Beskrivelse. En liste fra Excel kan limes inn, med eller uten nummer.', 'Stands in the column Beskrivelse. A list from Excel can be pasted, with or without numbers.') : uten === s.rom.length ? T('Skriv inn ett rom, så kommer kolonnen Beskrivelse i tabellen. En liste fra Excel kan limes inn, med eller uten romnummer.', 'Write one room, and the column Beskrivelse comes into the table. A list from Excel can be pasted, with or without room numbers.')
      : T('Står i kolonnen Beskrivelse. En liste fra Excel kan limes inn, med eller uten romnummer.', 'Stands in the column Beskrivelse. A list from Excel can be pasted, with or without room numbers.')}</p>
    ${[...gr].map(([g, l]) => `${gr.size > 1 ? `<h5>${esc(g)}</h5>` : ''}${l.map(r => `<label class="nn-f"><span>${esc(r.kode)}</span><input data-romnavn="${esc(r.id)}" data-kode="${esc(r.kode)}" value="${esc(r.navn)}" placeholder="${esc(r.auto || '')}"></label>`).join('')}`).join('')}</section>`;
}
function nnSettRomnavn(par) {
  const n = Object.assign({}, BOG.valg.romnavn);
  for (const [id, t] of par) { if (t) n[id] = t.slice(0, 80); else delete n[id]; }
  BOG.valg.romnavn = n; bogLagreValg(); bogForhand(naboResultatVist(), true);
}
function nnLimRomnavn(e) {
  const f = e.target.closest && e.target.closest('[data-romnavn]'), t = e.clipboardData && e.clipboardData.getData('text/plain');
  if (!f || !t || !/[\t\n]/.test(t.trim())) return;
  e.preventDefault();
  const felt = [...NN.el.querySelectorAll('[data-romnavn]')], norm = (x) => String(x || '').toUpperCase().replace(/^ROM\s*/, '').replace(/[^A-ZÆØÅ0-9]/g, '');
  const kart = new Map(felt.map(x => [norm(x.dataset.kode), x])), par = [], rader = t.replace(/\r/g, '').split('\n').filter(x => x.trim()).map(x => x.split('\t').map(y => y.trim()));
  if (rader.some(r => r.length > 1)) for (const r of rader) { const i = r.findIndex(c => kart.has(norm(c))), navn = i < 0 ? '' : r.slice(i + 1).find(Boolean); if (navn) par.push([kart.get(norm(r[i])), navn]); }
  else { const fra = felt.indexOf(f); rader.forEach((r, i) => { if (felt[fra + i]) par.push([felt[fra + i], r[0]]); }); }
  for (const [x, v] of par) x.value = v;
  toast(par.length ? T(`${par.length} fikk navn.`, `${par.length} got a name.`) : T('Fant ingen av numrene i lista.', 'None of the numbers in the list were found.'), !par.length);
  if (par.length) { f.blur(); nnSettRomnavn(par.map(([x, v]) => [x.dataset.romnavn, v])); }
}
function nnValgKlikk(k) {
  if (koKlikk(k)) return;
  if (byPanelKlikk(k)) return;
  if (k.dataset.visk) { const id = k.dataset.visk; nnSettSys(id, {rolle: nnSys(id).rolle === 'skjult' || k.getAttribute('aria-pressed') === 'false' ? '' : 'skjult'}); return; }
  if (k.dataset.luft) { const s = BOG.svar.bilder[NN.side].styring; nnSettSys(s.id, {[k.dataset.luft]: k.dataset.v}); return; }
  if (k.dataset.svar !== undefined) { nnSvar(k.dataset.sp, k.dataset.svar); return; }
  if (k.dataset.spmbla) { NN.spm = (NN.spm || 0) + Number(k.dataset.spmbla); nnInsp(); }
}
function nnValgEndre(t) {
  if (byPanelEndre(t)) return;
  if (t.dataset.romnavn !== undefined) { nnSettRomnavn([[t.dataset.romnavn, t.value.trim()]]); return; }
  if (t.dataset.sysfelt) { nnSettSys(t.dataset.sysid, {[t.dataset.sysfelt]: t.value.trim()}); return; }
  if (t.dataset.enhetfelt) { const e = BOG.valg.enhet || {}, n = t.dataset.enhet; BOG.valg.enhet = Object.assign({}, e, {[n]: Object.assign({}, e[n], {[t.dataset.enhetfelt]: t.value.trim()})}); bogLagreValg(); bogForhand(naboResultatVist(), true); return; }
  if (t.dataset.enhetslag) { const e = BOG.valg.enhet || {}, n = t.dataset.enhetslag; BOG.valg.enhet = Object.assign({}, e, {[n]: Object.assign({}, e[n], {type: t.value})}); bogLagreValg(); bogForhand(naboResultatVist(), true); return; }
  if (t.dataset.sysnavn) nnSettSys(t.dataset.sysnavn, {navn: t.value.trim()});
  else if (t.dataset.rolleFor) nnSettSys(t.dataset.rolleFor, {rolle: t.value === 'kurs' && !nnSys(t.dataset.rolleFor).rolle ? 'kurs' : t.value});
  else if (t.dataset.henger) nnSettHenger(t.dataset.henger.split('|'), t.value);
  else if (t.dataset.boksFor) nnSettSys(t.dataset.boksFor, {boks: t.checked});
}
/* The circuits in the order they stand on the page: drag, or arrow keys on the handle. */
function nnDraKurs(el) {
  const ordne = (ol) => { if (BY.paa) byHusk(); const ids = [...ol.children].filter(li => !li.dataset.rolle || li.dataset.rolle === 'bereder' || li.dataset.rolle === 'kurs').map(li => li.dataset.kurs);
    BOG.valg.sys = Object.assign({}, BOG.valg.sys); ids.forEach((id, i) => { BOG.valg.sys[id] = Object.assign({}, BOG.valg.sys[id], {rekke: i + 1}); }); bogLagreValg(); bogForhand(naboResultatVist(), true); };
  el.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.nn-drag'); if (!h || h.disabled) return;
    e.preventDefault();
    const li = h.closest('li'), ol = li.parentNode, y0 = e.clientY; let flyttet = false;
    li.classList.add('dras');
    const f = (v) => {
      li.style.translate = `0 ${v.clientY - y0 - (li.nnOff || 0)}px`;
      for (const o of ol.children) {
        if (o === li || o.querySelector('.nn-drag')?.disabled) continue;
        const r = o.getBoundingClientRect(), m = r.top + r.height / 2, foer = li.compareDocumentPosition(o) & Node.DOCUMENT_POSITION_PRECEDING;
        const p = li.getBoundingClientRect(), pm = p.top + p.height / 2;
        if ((foer && pm < m) || (!foer && pm > m)) {
          const t0 = li.offsetTop, o0 = o.offsetTop; foer ? ol.insertBefore(li, o) : ol.insertBefore(li, o.nextSibling);
          li.nnOff = (li.nnOff || 0) + li.offsetTop - t0; flyttet = true;
          li.style.translate = `0 ${v.clientY - y0 - li.nnOff}px`;
          if (!bevegelseAv()) o.animate([{transform: `translateY(${o0 - o.offsetTop}px)`}, {transform: 'none'}], {duration: 180, easing: 'cubic-bezier(.2,.7,.2,1)'});
          break;
        }
      }
    };
    const s = () => { window.removeEventListener('pointermove', f); window.removeEventListener('pointerup', s); li.classList.remove('dras'); li.style.translate = ''; li.nnOff = 0; if (flyttet) ordne(ol); };
    window.addEventListener('pointermove', f); window.addEventListener('pointerup', s);
  });
  el.addEventListener('keydown', (e) => {
    const h = e.target.closest('.nn-drag'); if (!h || !/^Arrow(Up|Down)$/.test(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const li = h.closest('li'), ol = li.parentNode, o = e.key === 'ArrowUp' ? li.previousElementSibling : li.nextElementSibling;
    if (!o || o.querySelector('.nn-drag')?.disabled) return;
    e.key === 'ArrowUp' ? ol.insertBefore(li, o) : ol.insertBefore(o, li); h.focus(); ordne(ol);
  });
}

/* ------------------------------------------------------------ adding something */
function nnMidtILerret() {
  const f = nnFlate(), sc = NN.el.querySelector('.nn-scene'); if (!f) return [100, 100];
  const r = f.getBoundingClientRect(), q = sc.getBoundingClientRect(), s = nnSkala();
  return [nnRund((q.left + q.width / 2 - r.left) / s), nnRund(Math.max(20, Math.min((q.top + q.height / 2 - r.top) / s, f.offsetHeight - 60)))];
}
function nnNyDel(k) {
  const [x, y] = nnMidtILerret();
  if (k === 'tekst') nnLeggTil(`<Label layout="${x - 80}.0,${y}.0,160.0,20.0" text="${T('Ny tekst', 'New text')}" font="12.0pt Tahoma" foreground="#404040"/>`);
  else if (k === 'ror') nnLeggTil(`<Line stroke="orangeRed" pen="3.0 capRound joinRound" geom="${x - 100}.0,${y}.0 ${x + 100}.0,${y}.0"/>`);
  else if (k === 'ramme') nnLeggTil(`<Rect stroke="silver" pen="2.0 dash(8.0,2.0)" geom="${x - 150}.0,${y - 80}.0,300.0,160.0"/>`);
  else if (k === 'punkt') nnVelgPunkt();
}
/* Things of the plant that are not on the page yet: choose one, and it is put on the canvas as the module draws it. */
function nnVelgPunkt(slag) {
  const gml = slag && NN.valgt.length ? NN.valgt.map(q => q.nxKey) : null, sted = gml ? nnBoks(NN.valgt.find(q => nnSlagFor(q) === slag) || NN.valgt[0]) : null;
  const el = NN.el.querySelector('.nn-insp'), pl = nnPlante(), b = BOG.svar.bilder[NN.side], base = NN.base || b.base || '';
  const paa = new Set([...NN.px.querySelectorAll('[data-ord]')].map(x => x.dataset.ord));
  const komp = new Map();
  for (const p in pl.punkt) { const m = p.slice(0, p.lastIndexOf('/')), n = PX.dek(m.split('/').pop()); const k = /^(Diverse|SYSTEM)$/i.test(n) || !/\d/.test(n) ? p : m; if (!komp.has(k)) komp.set(k, pl.punkt[p].b); }
  const naer = (k) => { const a = k.split('/'), c = base.split('/'); let i = 0; while (i < c.length && a[i] === c[i]) i++; return i; };
  const tegn = (sok) => {
    const l = [...komp].filter(([k, t]) => !sok || (PX.dek(k) + ' ' + t).toLowerCase().includes(sok)).sort((x, y) => (paa.has(x[0]) - paa.has(y[0])) || naer(y[0]) - naer(x[0]) || x[0].localeCompare(y[0])).slice(0, 80);
    el.querySelector('.nn-punkter').innerHTML = l.map(([k, t]) => `<button type="button" data-nyttpunkt="${esc(k)}"${paa.has(k) ? ' class="paa"' : ''}><b>${esc(PX.dek(k).split('/').slice(-3).join(', '))}</b><small>${esc(t)}</small></button>`).join('');
  };
  el.innerHTML = `<div class="nn-hode"><small>${T('Fra anlegget', 'From the plant')}</small><b>${T('Velg det som skal inn', 'Choose what to add')}</b></div><div class="nn-sok nn-sok2">${nnIk('lupe')}<input type="search" placeholder="${T('Navn eller beskrivelse', 'Name or description')}"></div><div class="nn-punkter"></div>`;
  tegn(''); const f = el.querySelector('input'); f.focus(); f.addEventListener('input', () => tegn(f.value.trim().toLowerCase()));
  el.querySelector('.nn-punkter').addEventListener('click', async (e) => {
    const k = e.target.closest('[data-nyttpunkt]'); if (!k) return; e.stopPropagation();
    if (gml) { nnKoblTil(slag, gml, sted, k.dataset.nyttpunkt); return; }
    const [x, y] = nnMidtILerret();
    const side = NN.side, skift = BOG.skift, d = await bogSpor('del', {side, sti: k.dataset.nyttpunkt, x, y});
    if (d.status === 'done' && nnBladd(side, skift)) return;
    if (d.status === 'done') nnLeggTil(d.xml); else if (d.error !== 'laast') toast(T('Fikk ikke laget delen', 'Could not make the part'), true);
  });
}

/* ------------------------------------------------------------ the questions */
function nnSporsmalHtml() {
  const l = nkUbesvart();
  if (!l.length) return '';
  const i = Math.max(0, Math.min(NN.spm || 0, l.length - 1)), q = l[i];
  return `<section class="nn-spm" aria-live="polite"><div class="nn-spm-hode">${NABU_SVG}<small>${T('NABU lurer på', 'NABU wonders')}</small>${l.length > 1 ? `<span><button type="button" data-spmbla="-1"${i ? '' : ' disabled'} aria-label="${T('Forrige', 'Previous')}">‹</button>${i + 1}/${l.length}<button type="button" data-spmbla="1"${i < l.length - 1 ? '' : ' disabled'} aria-label="${T('Neste', 'Next')}">›</button></span>` : ''}</div>
    <b>${esc(T(q.tekst, q.tekstEn || q.tekst))}</b>${q.hjelp ? `<p>${esc(T(q.hjelp, q.hjelpEn || q.hjelp))}</p>` : ''}
    <div class="nn-spm-valg">${q.valg.map(v => `<button type="button" data-sp="${esc(q.id)}" data-svar="${esc(v.v)}"${v.v === q.forslag ? ' class="forslag"' : ''}>${esc(T(v.t, v.en || v.t))}</button>`).join('')}</div></section>`;
}
function nnSvar(id, v) {
  const q = (BOG.svar.sporsmal || []).find(x => x.id === id); if (!q) return;
  BOG.valg.svar = Object.assign({}, BOG.valg.svar, {[id]: v || '-'});
  const sett = q.sett || {}, a = (q.valg.find(x => x.v === v) || {}).sett || {};
  for (const [k, w] of Object.entries(a)) { const d = k.split('|'); let o = BOG.valg; for (const n of d.slice(0, -1)) o = o[n] = Object.assign({}, o[n]); o[d[d.length - 1]] = w; }
  void sett;
  bogLagreValg(); bogForhand(naboResultatVist(), true);
}
