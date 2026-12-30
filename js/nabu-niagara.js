/* The little Niagara inside NABU. Left: the pages, as the station's navigation will have them. Middle: the page itself,
   drawn from the file (js/nabu-px.js), with links, popups and the values NABE has read. Right: what is chosen, and
   the choices the page was made from. In edit mode things are taken hold of on the same ten pixel grid the station's
   own editor has, and what is moved here is moved in the file. */
'use strict';

const NN = {
  side: '', base: '', hist: [], fram: [], zoom: 'bredde', rediger: false, valgt: [], angre: [], gjenta: [], verdier: true,
  doks: new Map(), popup: [], sok: '', sted: '', tre: 'bilder', aapne: new Set(['oversikt', 'varme', 'vent']), rute: 10,
};
const nnPaa = () => BOG.fane === 'bilder' && bogOppe();

/* ------------------------------------------------------------ the plant and its values */
const NN_TYPE = {0: 'analog-input', 1: 'analog-output', 2: 'analog-value', 3: 'binary-input', 4: 'binary-output', 5: 'binary-value',
  13: 'multi-state-input', 14: 'multi-state-output', 19: 'multi-state-value', ...Object.fromEntries(Object.entries(VAR_FLER).map(([n, k]) => [k, n]))};
let nnPl = null, nnPlFra = null;
function nnPlante() {
  const d = BOG.svar;
  if (!d || !d.plante) return null;
  if (nnPlFra === d) return nnPl;
  const punkt = {};
  for (const [k, v] of Object.entries(d.plante.punkt)) punkt[k] = {b: v[2], t: v[3], e: v[0], o: v[1], nm: v[4] || undefined, des: v[6], al: v[7] || '', lo: v[8] || '', selv: v[9] || '', gr: v[10] || '', tt: v[5] && Object.fromEntries(v[5].split('|').map(x => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]))};
  // the device itself: its name in the station, and the address and number a page asks for
  const enhet = new Map();
  for (const m of d.plante.mapper) if (m.endsWith('/points')) enhet.set(m.slice(0, -7), PX.dek(m.slice(0, -7).split('/').pop()));
  const omEnhet = (abs) => {
    const m = /^(.*?)\/(address|config\/deviceObject\/objectId)$/.exec(abs), navn = m && enhet.get(m[1]), a = navn && adr.get(navn), e = a && (S.devices || []).find(x => x.address === a);
    return e ? {tekst: m[2] === 'address' ? e.address.replace(/^\w+:(?=\d)/, '') : `device:${e.device_instance ?? ''}`} : null;
  };
  const adr = new Map((BOG.enhetKilde || []).map(([navn, a]) => [navn, a]));
  const laget = (abs) => { const d = (S.devices || []).find(x => x.address === adr.get(PX.dek(abs.split('/').pop() || ''))) || {}; return {vendorName: d.vendor_name || '', modelName: d.model_name || ''}; };
  const indeks = new Map();
  const finn = (e, o) => {
    const a = adr.get(e); if (!a) return null;
    const naa = S.cache[a]; let ix = indeks.get(a);
    if (!ix || ix.av !== naa) {                             // read again: the points are others, and it is those that say something
      const m = new Map();
      for (const p of naa || []) m.set(p.objid || `${p.type}:${p.instance}`, p);
      indeks.set(a, ix = {av: naa, m});
    }
    const [t, i] = o.split(':'), m = ix.m, n = NN_TYPE[t];
    return m.get(`${n}:${i}`) || m.get(`${n},${i}`) || null;
  };
  const urer = d.plante.ur || {}, mapper = new Set(d.plante.mapper);
  for (const o in urer) mapper.add(o.slice(0, o.lastIndexOf('/')));
  nnPl = {
    urer: Object.keys(urer),
    /* A schedule by its place in the station: its name, the system it runs, and what NABE has read of it. */
    ur: (abs) => { const u = urer[abs]; if (!u) return null; const a = adr.get(u[0]), p = a && (S.cache[a] || []).find(x => x.type === 'schedule' && x.instance === u[1]); return {enhet: u[0], nr: u[1], navn: u[2], sys: u[3], adr: a || '', p: p ? {...p, _adr: a} : null}; },
    /* When it changes, and to what, the way the station's own words ask for it. */
    urOrd: (abs, felt) => {
      const u = nnPl.ur(abs), st = u && u.p && NN.verdier && schedNow(u.p); if (!st || !st.til) return '';
      if (felt === 'nextValue.value') return urOrd(u.p, st.nesteVerdi);
      const n = deviceNow(u.adr); n.setDate(n.getDate() + st.dagerFram); const ord = (o) => n.toLocaleDateString(T('nb-NO', 'en-GB'), o);
      return {time: st.til, weekday: ord({weekday: 'long'}), day: String(n.getDate()), month: ord({month: 'long'})}[felt.split('.')[1]] || '';
    },
    urDag: (abs) => {
      if (nnPl.spurt) nnPl.spurt.add(abs);
      const u = nnPl.ur(abs); if (!u || !u.p || !NN.verdier || !(u.p.weekly || []).length) return null;
      const n = deviceNow(u.adr), dag = (u.p.weekly[(n.getDay() + 6) % 7] || {}).entries || [], lys = urSkala(u.p), naa = urNaaTekst(u.p), dato = n.toLocaleDateString(T('nb-NO', 'en-GB'), {weekday: 'long', day: 'numeric', month: 'long'});
      return {tekst: `${dato[0].toUpperCase()}${dato.slice(1)}. ${naa.ord} ${naa.til}`.trim(), deler: urPerioder(dag).filter(x => lys(x.value)).map(x => ({fra: x.from, til: x.to, lys: lys(x.value) ?? 0, ord: `${klokkeMin(x.from)}\u2013${klokkeMin(x.to)} ${urOrd(u.p, x.value)}`}))};
    },
    punkt, mapper, visninger: d.plante.visninger || {}, steder: d.plante.steder || {}, merke: d.plante.merke || {},
    laget, kilde: (abs) => { const p = punkt[abs]; return p ? finn(p.e, p.o) : null; },
    hvor: (abs) => { const p = punkt[abs], k = p && finn(p.e, p.o); return k ? {adr: adr.get(p.e), objid: k.objid} : null; },
    verdi: (abs) => {
      if (nnPl.spurt) nnPl.spurt.add(abs);
      const pr = nsProv(abs); if (pr) return pr;
      if (!NN.verdier) return null;
      if (urer[abs]) { const u = nnPl.ur(abs); return u.p ? {tekst: urNaaTekst(u.p).ord} : null; }
      if (!punkt[abs]) return omEnhet(abs);
      const p = nnPl.kilde(abs);
      if (!p || p.value === null || p.value === undefined || p.value === '') return null;
      const art = punkt[abs].t, n = Number(p.value);
      if (art === 'num' && !isNaN(n) && /\btt\.mm\b/i.test(punkt[abs].b || '')) return {tekst: n.toFixed(2), tall: n};          // a time of day as a number, as the bog has it: 9.37 is 09:37
      const f = art === 'num' && !isNaN(n) ? nnTall(n, p, punkt[abs].des) : fmtVal(p.value).t;
      const paa = art === 'bool' ? /^(1|true|active|on)$/i.test(String(p.value)) : undefined;
      const tekst = (punkt[abs].tt && punkt[abs].tt[art === 'bool' ? (paa ? 1 : 0) : n]) || stateTextFor(p) || p.value_text || f;
      return {tekst: (art === 'num' ? `${f} ${p.unit_symbol || ''}` : String(tekst)).trim(), tall: isNaN(n) ? undefined : n, bool: paa, enum: art === 'enum' ? n : undefined};
    },
  };
  nnPlFra = d;
  return nnPl;
}
/* A number the way the station will show it: the decimals the point gets in the bog, or the ones its unit gets in NABO's table. */
function nnTall(n, p, des) {
  const k = euNokkel(p.units), eu = des ?? (naboInnst().eu || {})[k] ?? EU_STD[k] ?? 1;
  return n.toFixed(Math.max(0, Math.min(4, Number(eu) || 0))).replace(/^-(0(\.0+)?)$/, '$1');
}
const nnHarVerdier = () => { const p = nnPlante(); if (!p) return false; for (const k in p.punkt) if (p.kilde(k)) return true; return false; };

async function nnHent(ords) {
  const d = await bogSpor('ressurs', {ords});
  return d.status === 'done' ? d.filer : null;
}

/* The parsed page, kept while it is the same file. */
function nnDok(navn) {
  const b = BOG.svar && BOG.svar.bilder[navn];
  if (!b) return null;
  let c = NN.doks.get(navn);
  if (!c || c.px !== b.px) NN.doks.set(navn, c = {px: b.px, doc: PX.parse(b.px), nokler: b.nokler || []});
  return c;
}

/* ------------------------------------------------------------ the frame */
const NN_IK = {
  tilbake: '<path d="M10 3 5 8l5 5"/>', fram: '<path d="m6 3 5 5-5 5"/>', hjem: '<path d="M2.5 7.5 8 3l5.5 4.5M4 6.8V13h8V6.8"/>',
  hand: '<path d="M4 8.5V5a1 1 0 0 1 2 0v2.5M6 7V3.6a1 1 0 0 1 2 0V7M8 7V4.2a1 1 0 0 1 2 0V8M10 7.5V6a1 1 0 0 1 2 0v3.5A4 4 0 0 1 8 13.5c-2 0-3-1-4-3.2L2.8 8.6a.9.9 0 0 1 1.5-1z"/>',
  angre: '<path d="M4.5 6H10a3 3 0 0 1 0 6H7M4.5 6 7 3.5M4.5 6 7 8.5"/>', gjenta: '<path d="M11.500 6H6a3 3 0 0 0 0 6h3M11.500 6 9 3.500M11.500 6 9 8.500"/>',
  rute: '<path d="M2.500 2.500h11v11h-11zM6.200 2.500v11M9.800 2.500v11M2.500 6.200h11M2.500 9.800h11"/>', full: '<path d="M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3"/>',
  slett: '<path d="M3.500 4.500h9M6.500 4.500V3h3v1.500M5 4.500l.5 8.500h5l.5-8.500"/>', kopi: '<path d="M5.500 5.500h7v7h-7zM3.500 10.500v-7h7"/>',
  fram2: '<path d="M4 6h8v6H4zM6 6V4h6"/>', lupe: '<circle cx="7" cy="7" r="4"/><path d="m10 10 3.500 3.500"/>',
};
const nnIk = (n) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NN_IK[n]}</svg>`;

function nnRamme() {
  const el = document.createElement('div');
  el.className = 'nn'; el.id = 'nn';
  el.innerHTML = `
    <aside class="nn-nav"><div class="nn-tretopp"><span class="seg" role="tablist"><button type="button" role="tab" data-nntre="bilder">${T('Bilder', 'Pages')}</button><button type="button" role="tab" data-nntre="stasjon">${T('Stasjonen', 'The station')}</button></span></div><div class="nn-sok">${nnIk('lupe')}<input type="search" placeholder="${T('Finn bilde', 'Find a page')}" aria-label="${T('Finn bilde', 'Find a page')}"></div>
      <div class="nn-tre" role="tree" aria-label="${T('Bildene i stasjonen', 'The pages in the station')}"></div></aside>
    <section class="nn-midt">
      <div class="nn-linje">
        <span class="nn-gr"><button type="button" data-nn="tilbake" title="${T('Tilbake', 'Back')}">${nnIk('tilbake')}</button><button type="button" data-nn="fram" title="${T('Fram', 'Forward')}">${nnIk('fram')}</button><button type="button" data-nn="hjem" title="${T('Hjemside', 'Home')}">${nnIk('hjem')}</button></span>
        <span class="nn-sti"></span>
        <span class="nn-gr nn-red-gr"><button type="button" data-nn="angre" title="${T('Angre', 'Undo')}  Ctrl+Z">${nnIk('angre')}</button><button type="button" data-nn="gjenta" title="${T('Gjør om igjen', 'Redo')}  Ctrl+Y">${nnIk('gjenta')}</button></span>
        <span class="nn-gr"><button type="button" data-nn="minus" title="${T('Mindre', 'Smaller')}">−</button><button type="button" class="nn-zoom" data-nn="tilpass" title="${T('Tilpass bredden', 'Fit the width')}">100 %</button><button type="button" data-nn="pluss" title="${T('Større', 'Larger')}">+</button></span>
        <button type="button" class="nn-fullknapp" data-nn="full" aria-pressed="false" title="${T('Bare bildet', 'Only the page')}  F">${nnIk('full')}</button>
        <span class="nn-modus" role="radiogroup" aria-label="${T('Modus', 'Mode')}"><button type="button" role="radio" data-nn="se">${T('Se', 'View')}</button><button type="button" role="radio" data-nn="bygg" hidden>${T('Bygg opp', 'Build')}</button><button type="button" role="radio" data-nn="rediger">${T('Rediger', 'Edit')}</button><i aria-hidden="true"></i></span>
      </div>
      <div class="nn-scene" tabindex="0" aria-label="${T('Bildet', 'The page')}"><div class="nn-ark"></div></div>
      <div class="nn-fot"><span class="nn-merk"></span><span class="nn-hjelp"></span></div>
    </section>
    <aside class="nn-insp"></aside>`;
  el.addEventListener('click', nnKlikk);
  el.addEventListener('contextmenu', nsMeny);
  // The two buttons on the side of the mouse go back and forward here, as in any window that has a way back.
  for (const h of ['mousedown', 'mouseup', 'auxclick']) el.addEventListener(h, (e) => { if (e.button !== 3 && e.button !== 4) return; e.preventDefault(); e.stopPropagation(); if (h === 'mouseup') nnKnapp(e.button === 3 ? 'tilbake' : 'fram'); });
  el.addEventListener('keydown', (e) => { if (e.target.matches('.ns-tab tr') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.target.click(); } });
  el.querySelector('.nn-sok input').addEventListener('input', (e) => { NN.sok = e.target.value.trim().toLowerCase(); nnTre(); });
  el.querySelector('.nn-sok input').addEventListener('keydown', (e) => { const f = e.key === 'ArrowDown' && nnTreRader().find(x => !x.matches('.nn-trehode')); if (f) { e.preventDefault(); nnTreStopp(f); f.focus(); } });
  el.querySelector('.nn-tre').addEventListener('keydown', nnTreTast);
  const sc = el.querySelector('.nn-scene');
  sc.addEventListener('pointerdown', nnNed);
  sc.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); nnZoomTil(nnSkala() * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e); } }, {passive: false});
  sc.addEventListener('dblclick', (e) => {
    if (NN.rediger) { if (!nsSkrivHer(nnTreff(e.target))) { const f = el.querySelector('[data-felt="text"]'); if (f) { f.focus(); f.select(); } } return; }
    if (NN.sted || nnFinnKlikk(e.target) || e.target.closest('.nn-popup')) return;
    nnMykZoom(() => { if (nnSkala() < .95) nnZoomTil(1, e); else { NN.zoom = 'bredde'; nnMaal(); } }); nnFot();          // up close where the hand is, and back to the whole of it
  });
  new ResizeObserver(() => { if (NN.zoom === 'bredde') nnMaal(); }).observe(sc);
  nnKoblInsp(el.querySelector('.nn-insp'));
  return el;
}

/* Puts the workspace in its place and draws what is needed. Kept alive between redraws of the page around it. */
function nnTegn(plass) {
  if (!NN.el) NN.el = nnRamme();
  if (NN.el.parentNode !== plass) plass.replaceChildren(NN.el);
  const sider = Object.keys(BOG.svar.bilder);
  if (!NN.side || !BOG.svar.bilder[NN.side]) { NN.side = sider[0] || ''; NN.base = ''; }
  nnTre();
  nnSide();
}

/* ------------------------------------------------------------ the navigation */
function nnGruppe(n) {
  const [k, t] = bogSideGruppe(n);
  return /^Tekniske|^Spjeld|^564|^Rom/.test(n) && k !== 'oversikt' ? ['tabell', T('Tabeller', 'Tables')] : [k, t];
}
function nnSideNavn(n) {
  const b = BOG.svar.bilder[n], s = b && b.styring;
  if (s && s.tittel) return [bogTittelOrd(s.tittel), bogTittelOrd(s.under)];
  const x = bogSideNavn(n);
  return b && b.sted && /^\d{3}\./.test(x[0]) ? [x[0], b.sted] : x;          // Bygg A says more than the name of the controller
}
/* The drawing of a page: the largest canvas on it, not the title above. */
function nnFlate() {
  let best = null, a = 0;
  for (const f of NN.px.querySelectorAll('.nx-topp > .nx-flate, .nx-topp .nx-flate')) { const n = f.offsetWidth * f.offsetHeight; if (n > a) { a = n; best = f; } }
  return best;
}
function nnTre() {
  for (const k of NN.el.querySelectorAll('[data-nntre]')) { const paa = k.dataset.nntre === NN.tre; k.setAttribute('aria-selected', String(paa)); k.classList.toggle('sel', paa); }
  const felt = NN.el.querySelector('.nn-sok input'); felt.placeholder = NN.tre === 'stasjon' ? T('Finn punkt eller mappe', 'Find a point or folder') : T('Finn bilde', 'Find a page');
  if (NN.tre === 'stasjon') { nsTre(); nnTreStopp(); return; }
  const tre = NN.el.querySelector('.nn-tre'), gr = new Map();
  for (const n of Object.keys(BOG.svar.bilder)) {
    const [h, u] = nnSideNavn(n);
    if (NN.sok && !`${n} ${h} ${u}`.toLowerCase().includes(NN.sok)) continue;
    const [k, t] = nnGruppe(n);
    if (!gr.has(k)) gr.set(k, {t, sider: []});
    gr.get(k).sider.push([n, h, u]);
  }
  // Units stand by their number. The heating keeps the order of the plant, with what the others hang on first.
  if (gr.has('vent')) gr.get('vent').sider.sort((a, b) => a[1].localeCompare(b[1], 'nb', {numeric: true}));
  const rekke = ['oversikt', 'varme', 'vent', 'tabell'];
  const html = [...gr].sort((a, b) => (rekke.indexOf(a[0]) + 1 || 9) - (rekke.indexOf(b[0]) + 1 || 9)).map(([k, g]) => {
    const oppe = NN.sok || NN.aapne.has(k) || g.sider.some(([n]) => n === NN.side);
    return `<div class="nn-tregr${oppe ? ' oppe' : ''}"><button type="button" class="nn-trehode" data-gr="${esc(k)}" aria-expanded="${!!oppe}"><i aria-hidden="true"></i>${esc(g.t)}<em>${g.sider.length}</em></button>
      <div class="nn-treinn"><div>${g.sider.map(([n, h, u]) => `<button type="button" role="treeitem" class="nn-treside${n === NN.side ? ' sel' : ''}" data-gaa="${esc(n)}" title="${esc(n)}"><span>${esc(h)}</span>${u ? `<small>${esc(u)}</small>` : ''}${nnEndr(n).length ? `<b class="nn-endret" title="${T('Endret av deg', 'Changed by you')}">✎</b>` : ''}</button>`).join('')}</div></div></div>`;
  }).join('');
  settRolig(tre, html || `<p class="nn-tomt">${T('Ingen bilder passer', 'No pages match')}</p>`); nnTreStopp();
}
/* Both trees are gone through with the arrows, as any tree: up and down along what shows, right opens and goes in, left closes and goes out. Tab
   stops at one of them, and not at each of a thousand points. */
const nnTreRader = () => [...NN.el.querySelectorAll('.nn-tre :is(.nn-trehode, .nn-tregr.oppe .nn-treside, .ns-navn)')];
function nnTreStopp(b) {
  const l = nnTreRader(), sel = b || l.find(x => x === document.activeElement) || l.find(x => x.matches('.nn-treside.sel, .ns-node.sel > .ns-navn')) || l[0];
  for (const x of l) x.tabIndex = x === sel ? 0 : -1;
}
function nnTreTast(e) {
  const b = e.target.closest('.nn-trehode, .nn-treside, .ns-navn'); if (!b || e.ctrlKey || e.metaKey || e.altKey || !/^(Arrow(Up|Down|Left|Right)|Home|End)$/.test(e.key)) return;
  const l = nnTreRader(), i = l.indexOf(b), node = b.closest('.ns-node'), hode = b.matches('.nn-trehode'), oppe = (hode ? b : node) && (hode ? b : node).getAttribute('aria-expanded'), dyp = (x) => +x.parentNode.style.getPropertyValue('--d');
  const brett = () => (hode ? b : node.querySelector('.ns-pil')).click(); let til = null;
  if (e.key === 'ArrowDown') til = l[i + 1]; else if (e.key === 'ArrowUp') til = l[i - 1] || (i === 0 && NN.sok ? NN.el.querySelector('.nn-sok input') : null); else if (e.key === 'Home') til = l[0]; else if (e.key === 'End') til = l[l.length - 1];
  else if (e.key === 'ArrowRight') { if (oppe === 'false') brett(); else if (oppe === 'true') til = l[i + 1]; }
  else if (oppe === 'true') brett(); else til = node ? l.slice(0, i).reverse().find(x => dyp(x) < dyp(b)) : hode ? null : b.closest('.nn-tregr').querySelector('.nn-trehode');
  e.preventDefault(); e.stopPropagation(); if (til) { if (til.tagName !== 'INPUT') nnTreStopp(til); til.focus(); til.scrollIntoView({block: 'nearest'}); }
}

function nnGaa(side, base, husk = true) {
  if (!BOG.svar.bilder[side]) return;
  if (husk && NN.side) { NN.hist.push([NN.side, NN.base, NN.sted]); NN.fram = []; if (NN.hist.length > 60) NN.hist.shift(); }
  const ny = side !== NN.side || !!NN.sted;
  if (NN.sted) NN.sisteSted = NN.sted;
  NN.sted = ''; NN.tre = 'bilder'; NN.el.classList.remove('nn-stasjon'); nsLukkSett();
  NN.side = side; NN.base = base || ''; NN.valgt = []; nnLukkPopup(0);
  if (ny) { NN.angre = []; NN.gjenta = []; }
  nnTre(); nnSide(ny);
}

/* ------------------------------------------------------------ drawing the page */
let nnRunde = 0;
async function nnSide(ny) {
  const ark = NN.el.querySelector('.nn-ark'), b = BOG.svar.bilder[NN.side], c = nnDok(NN.side), sc = NN.el.querySelector('.nn-scene');
  const min = ++nnRunde;
  nnLinje();
  if (NN.sted) {
    const st = nnVis(nsArk); NN.px = null; ark.style.width = ark.style.height = ''; ark.replaceChildren(st);
    if (ny) { sc.scrollTo(0, 0); if (window.nabeGlatt) nabeGlatt.bygg([...st.querySelectorAll('header>*,.ns-mapper>*,.ns-tab tr')].slice(0, 40), 0, 12); const m = st.querySelector('tr.merk'); if (m) m.scrollIntoView({block: 'center'}); }
    nnInsp(); nnFot(); return;
  }
  if (!c || !c.doc) { ark.textContent = T('Bildet kan ikke leses.', 'The page cannot be read.'); return; }
  await PX.forbered(c.doc, BOG.svar.filer, nnHent);
  if (min !== nnRunde || !BOG.svar) return;
  const rull = [sc.scrollLeft, sc.scrollTop];
  const d = nnVis(nnLagSide(c, NN.base || b.base || '/Drivers'));
  ark.replaceChildren(d);
  NN.px = d;
  nnMaal(); nnKurver(d);
  if (ny) { sc.scrollTo(0, 0); nnByggOpp(d); }
  else sc.scrollTo(...rull);
  nnVisValg();
  byTegn();
  nnInsp();
  nnFot();
  if (BY.paa) byLys();
}
/* The page as it is now, with what is only tried here marked. */
const nnLagSide = (c, base) => (pl) => {
  const d = PX.vis({doc: c.doc, base, filer: BOG.svar.filer}, pl);
  nnMerkNokler(d, c);
  for (const abs of NS.prov.keys()) d.querySelectorAll(`[data-ord="${CSS.escape(abs)}"]`).forEach(x => x.classList.add('ns-proves'));
  return d;
};
/* A page is drawn up the way it is read: what the water and the air run in first, and what sits on it from left to right. */
function nnByggOpp(d) {
  if (bevegelseAv() || document.hidden) return;
  const flater = [...d.querySelectorAll('.nx-topp > .nx-flate, .nx-topp .nx-flate')].filter(f => f.parentElement.closest('.nx-del') === null), ut = 'cubic-bezier(.22,1,.36,1)';
  let n = 0;
  for (const f of flater) { const w = f.offsetWidth || 1; for (const e of f.children) { if (n > 420) return; if (!e.classList.contains('nx-del')) continue; n++; const strek = e.tagName === 'svg'; e.animate([{opacity: 0}, {opacity: 1}], {duration: strek ? 260 : 220, delay: (strek ? 0 : 90) + Math.round(nnBoks(e)[0] / w * 260), easing: ut, fill: 'backwards'}); } }
}
/* Every canvas and everything lying on it gets the key the server knows it by, in document order. */
function nnMerkNokler(rot, c) {
  if (!c.nr) { c.nr = new Map(); let i = 0; for (const cv of c.doc.getElementsByTagName('CanvasPane')) { c.nr.set(cv, c.nokler[i++]); for (const e of cv.children) c.nr.set(e, c.nokler[i++]); } }
  for (const x of rot.querySelectorAll('.nx-del, .nx-topp')) if (x.nxEl) x.nxKey = c.nr.get(x.nxEl) || '';
}

const nnBredde = () => {
  const b = BOG.svar.bilder[NN.side]; let w = 1340;
  const c = nnDok(NN.side);
  if (c && c.doc) for (const cv of c.doc.getElementsByTagName('CanvasPane')) { const n = PX.tall(cv.getAttribute('viewSize'))[0] || 0; if (n + 40 > w) w = n + 40; }
  return b ? w : 1340;
};
function nnSkala() {
  const sc = NN.el.querySelector('.nn-scene');
  return NN.zoom === 'bredde' ? Math.max(.12, Math.min(1.25, (sc.clientWidth - 2) / nnBredde())) : NN.zoom;
}
function nnMaal() {
  if (!NN.px || !BOG.svar) return;
  const ark = NN.el.querySelector('.nn-ark'), s = nnSkala(), w = nnBredde();
  NN.px.style.width = w + 'px';
  NN.px.style.transform = `scale(${s})`;
  ark.style.width = w * s + 'px';
  ark.style.height = NN.px.offsetHeight * s + 'px';
  NN.el.querySelector('.nn-zoom').textContent = Math.round(s * 100) + ' %';
  NN.el.style.setProperty('--nn-skala', s);
}
/* The buttons take the page over to its new size, and it does not jump there. The wheel is under the hand and follows it at once. */
function nnMykZoom(gjor) {
  const d = NN.px, f = d && d.getBoundingClientRect(); gjor();
  if (!d || bevegelseAv()) return;
  const n = d.getBoundingClientRect(), s = nnSkala(), q = f.width / (n.width || 1);
  d.animate([{transform: `translate(${f.left - n.left}px,${f.top - n.top}px) scale(${s * q})`}, {transform: `scale(${s})`}], {duration: 260, easing: 'cubic-bezier(.22,1,.36,1)'});
}
function nnZoomTil(z, e) {
  const sc = NN.el.querySelector('.nn-scene'), r = sc.getBoundingClientRect(), gml = nnSkala();
  z = Math.max(.1, Math.min(3, z));
  const mx = e ? e.clientX - r.left : r.width / 2, my = e ? e.clientY - r.top : r.height / 2;
  const x = (sc.scrollLeft + mx) / gml, y = (sc.scrollTop + my) / gml;
  NN.zoom = z; nnMaal();
  sc.scrollTo(x * z - mx, y * z - my);
}

function nnLinje() {
  const el = NN.el, b = BOG.svar.bilder[NN.side], [h, u] = nnSideNavn(NN.side);
  el.querySelector('.nn-modus').hidden = !!NN.sted;
  el.classList.toggle('nn-rediger', NN.rediger);
  el.querySelector('.nn-sti').innerHTML = NN.sted ? nsSti() : `<b>${esc(h)}</b>${u ? `<span>${esc(u)}</span>` : ''}<code title="${T('Fila i stasjonen', 'The file in the station')}">^${esc(BOG.svar.mappe)}/${esc(NN.side)}</code>`;
  const av = (n, x) => { const k = el.querySelector(`[data-nn="${n}"]`); if (k) k.disabled = x; };
  av('tilbake', !NN.hist.length); av('fram', !NN.fram.length); av('hjem', !BOG.svar.bilder['Hjemside.px']);
  av('angre', !NN.angre.length); av('gjenta', !NN.gjenta.length);
  const bygg = byKan(); if (!bygg && BY.paa) BY.paa = false;
  el.querySelector('.nn-modus').classList.toggle('tre', bygg); el.querySelector('[data-nn="bygg"]').hidden = !bygg;
  el.querySelector('.nn-modus').style.setProperty('--m', NN.rediger ? (bygg ? 2 : 1) : BY.paa ? 1 : 0);
  el.querySelector('[data-nn="bygg"]').setAttribute('aria-checked', String(BY.paa));
  el.querySelector('[data-nn="se"]').setAttribute('aria-checked', String(!NN.rediger && !BY.paa));
  el.querySelector('[data-nn="rediger"]').setAttribute('aria-checked', String(NN.rediger));
  return b;
}
function nnFot() {
  if (NN.sted) { NN.el.querySelector('.nn-merk').textContent = T('Slik ligger det i stasjonen.', 'This is how it lies in the station.'); NN.el.querySelector('.nn-hjelp').textContent = nsProvTekst() || T('Verdiene er lest av NABE. Ingenting skrives til anlegget.', 'The values are read by NABE. Nothing is written to the plant.'); return; }
  const b = BOG.svar.bilder[NN.side], n = nnEndr(NN.side).length;
  NN.el.querySelector('.nn-merk').innerHTML = bogKilde({kilde: b.kilde, mangler: (b.mangler || []).length, utenPlass: b.mangler}) + (n ? ` <span>${T(`${n} egne endringer`, `${n} changes of your own`)}</span>` : '');
  NN.el.querySelector('.nn-hjelp').textContent = NN.rediger
    ? T('Dra for å flytte, piltastene flytter 10 px. Høyreklikk for resten.', 'Drag to move, the arrow keys move 10 px. Right-click for the rest.')
    : nsProvTekst() ? nsProvTekst() : nnHarVerdier() && nnSkala() < .55 ? T('Dobbeltklikk der du vil se nærmere. Ingenting skrives til anlegget.', 'Double-click where you want a closer look. Nothing is written to the plant.')
    : nnHarVerdier() ? T('Verdiene er lest av NABE. Ingenting skrives til anlegget.', 'The values are read by NABE. Nothing is written to the plant.')
      : T('Verdiene kommer når NABE har lest anlegget. Klikk på en komponent for popup.', 'Values come when NABE has read the plant. Click a component for its popup.');
}

/* ------------------------------------------------------------ clicking: links, popups, setpoints */
function nnFinnKlikk(t) { while (t && t !== NN.el) { if (t.nxKlikk) return t; t = t.parentElement; } return null; }
function nnAapne(k, fra) {
  const r = k.r || {}, raa = String(k.raa || '');
  const fil = /file:\^px\/Bygg\/[^/]+\/(.+?\.px)/.exec(PX.dek(raa));
  if (fil && BOG.svar.bilder[fil[1]]) { nnGaa(fil[1]); return true; }
  if (k.art === 'sett' && r.abs && nnPlante().punkt[r.abs]) return nsSett(r.abs, fra);
  if (k.art === 'sett') {
    const p = r.punkt || {};
    toast(T(`${PX.dek((r.abs || '').split('/').pop())}: settes i stasjonen. NABU skriver aldri til anlegget.`, `${PX.dek((r.abs || '').split('/').pop())}: set in the station. NABU never writes to the plant.`) + (p.b ? ` (${p.b})` : ''));
    return true;
  }
  if (!r.abs) return false;
  return nnVisStasjon(r.abs, r.view, k.art === 'lenke', fra);
}
/* What the station would open for a path: the page set on it, the view of a component, or the view of a point. */
function nnVisStasjon(abs, view, helside, fra) {
  const pl = nnPlante(), v = pl.visninger[abs] || [];
  const s = v.find(([n]) => n === (view || 'Systembilde')) || (!view && v[0]);
  if (s) {
    const m = /^file:\^px\/Bygg\/[^/]+\/(.+)$/.exec(s[1]);
    if (m && BOG.svar.bilder[m[1]] && helside) { nnGaa(m[1], abs); return true; }
    nnPopup(abs, s[1], s[0], v, fra); return true;
  }
  if (pl.ur(abs)) { nnPopup(abs, '', T('Tidsprogram', 'Schedule'), [], fra); return true; }
  const p = pl.punkt[abs];
  if (p) {
    const g = nnModul() + `/px/beckhoff/TC2/view/point/${p.t === 'num' ? 'analog' : 'digital'}`;
    const vis = [['Punktbilde', g + '.px'], ['PunktbildeTrendTabell', g + 'TrendTable.px'], ['PunktbildeAlarm', g + 'Alarm.px'], ['PunktbildeSettings', g + 'Settings.px']];
    const valg = vis.find(([n]) => n === view) || vis[0];
    nnPopup(abs, valg[1], valg[0], vis, fra); return true;
  }
  if (pl.mapper.has(abs)) { nnPopup(abs, '', '', [], fra); return true; }
  return false;
}
const nnModul = () => { for (const o of [...PX.lager.xml.keys()]) { const m = /^(module:\/\/[^/]+)\/px\/beckhoff\//.exec(o); if (m) return m[1]; } return 'module://modul'; };

/* The week as it lies in the controller, and what it runs. The station opens its own editor here; this one only shows. */
function nnUrHtml(u) {
  const p = u.p; if (!p || !(p.weekly || []).length) return `<div class="nn-urinn"><p>${T('NABE har ikke lest uka i dette tidsprogrammet.', 'NABE has not read the week of this schedule.')}</p></div>`;
  const naa = urNaaTekst(p), pkt = S.cache[u.adr] || [], styrer = (p.styrer || []).map(r => pkt.find(x => x.objid === r.objid)).filter(Boolean);
  return `<div class="nn-urinn"><p class="nn-urnaa"><b>${esc(naa.ord)}</b> ${esc(naa.til)}</p>${urUkeListe(p)}
    ${styrer.length ? `<p>${T('Styrer', 'Runs')} ${esc(styrer.map(x => punktNavn(x) || x.name).join(', '))}</p>` : ''}
    <p class="nn-urfot"><span>${T('Hentes med Discover under Schedules, med navnet', 'Fetched with Discover under Schedules, by the name')} <code>${esc(u.navn)}</code></span><button type="button" class="btn" data-tilur="${esc(p.objid)}" data-adr="${esc(u.adr)}">${T('Se det i NABE', 'See it in NABE')}</button></p></div>`;
}
const nnVisNavn = (n) => ({Systembilde: T('Systembilde', 'System page'), Komponentbilde: T('Komponentbilde', 'Component page'), Punktbilde: T('Verdi', 'Value')}[n] || n || '');
async function nnPopup(abs, ord, navn, visninger, fra) {
  const nr = NN.popup.length, sc = NN.el.querySelector('.nn-midt');
  const p = document.createElement('div');
  p.className = 'nn-popup'; p.setAttribute('role', 'dialog');
  const deler = abs.split('/').filter(Boolean).map(PX.dek), pl = nnPlante();
  const tegn = async (o, n) => {
    p.nnTegn = () => tegn(o, n);
    p.innerHTML = `<header><span><b>${esc(deler.slice(-2).join(' '))}</b>${visninger.length > 1 ? '' : `<small>${esc(nnVisNavn(n) || T('Mappe', 'Folder'))}</small>`}</span>
      ${visninger.length > 1 ? `<span class="nn-popvis seg">${visninger.map(([x], i) => `<button type="button" data-vis="${i}" class="${x === n ? 'sel' : ''}">${esc({Punktbilde: T('Verdi', 'Value'), PunktbildeTrendTabell: T('Trend', 'Trend'), PunktbildeAlarm: T('Alarm', 'Alarm'), PunktbildeSettings: T('Oppsett', 'Setup')}[x] || x.replace(/^(Punktbilde|Komponentbilde)(?=.)/, ''))}</button>`).join('')}</span>` : ''}
      <button type="button" class="nn-poplukk gs-close" title="${T('Lukk', 'Close')}" aria-label="${T('Lukk', 'Close')}"></button></header><div class="nn-popinn"></div>`;
    const inn = p.querySelector('.nn-popinn'), ur = pl.ur(abs);
    if (ur) { p.classList.add('nn-ur'); p.querySelector('header b').textContent = ur.p && ur.p.description || ur.navn; inn.innerHTML = nnUrHtml(ur); return; }
    if (o) {
      const res = await PX.forbered(PX.parse(`<x><PxInclude ord="${esc(o)}"/></x>`), BOG.svar.filer, nnHent).then(() => BOG.svar && PX.dok(o, BOG.svar.filer));
      if (!BOG.svar) return;                      // the door closed meanwhile
      if (res) {
        inn.replaceChildren(nnVis((q) => PX.vis({doc: res, base: abs, filer: BOG.svar.filer}, q))); nnKurver(inn);
        let w = 0; for (const c of res.getElementsByTagName('CanvasPane')) w = Math.max(w, PX.tall(c.getAttribute('viewSize'))[0] || 0);
        inn.style.minWidth = Math.min(sc.clientWidth - 80, Math.max(440, w + 60)) + 'px';
        return;
      }
    }
    // a folder with no view of its own opens as its list of points, as the station's property sheet would
    const pkt = Object.keys(pl.punkt).filter(k => k.startsWith(abs + '/') || k === abs).slice(0, 80);
    inn.replaceChildren(nnVis((q) => { const t = document.createElement('div'); t.innerHTML = `<table class="nn-ark-liste"><tbody>${pkt.map(k => { const v = q.verdi(k); return `<tr><th>${esc(PX.dek(k.slice(abs.length + 1) || deler[deler.length - 1]))}</th><td>${esc(v ? v.tekst : '–')}</td><td>${esc(pl.punkt[k].b)}</td></tr>`; }).join('')}</tbody></table>`; return t; }));
  };
  p.addEventListener('click', (e) => {
    if (e.target.closest('.nn-poplukk')) { nnLukkPopup(NN.popup.indexOf(p)); return; }
    const u = e.target.closest('[data-tilur]'); if (u) { openSchedules(u.dataset.tilur, u.dataset.adr); return; }
    const v = e.target.closest('[data-vis]'); if (v) { const x = visninger[Number(v.dataset.vis)]; tegn(x[1], x[0]); return; }
    const k = nnFinnKlikk(e.target); if (k) { e.stopPropagation(); nnAapne(k.nxKlikk, k); }
  });
  // the title bar moves it
  p.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('header'); if (!h || e.target.closest('button')) return;
    const r = p.getBoundingClientRect(), o = sc.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    p.setPointerCapture(e.pointerId);
    const flytt = (ev) => { p.style.left = Math.max(0, Math.min(o.width - 80, ev.clientX - o.left - dx)) + 'px'; p.style.top = Math.max(0, Math.min(o.height - 40, ev.clientY - o.top - dy)) + 'px'; };
    const slutt = () => { p.removeEventListener('pointermove', flytt); p.removeEventListener('pointerup', slutt); };
    p.addEventListener('pointermove', flytt); p.addEventListener('pointerup', slutt);
  });
  p.style.left = 40 + nr * 26 + 'px'; p.style.top = 70 + nr * 26 + 'px';
  sc.appendChild(p); NN.popup.push(p);
  await tegn(ord, navn);
  const o = sc.getBoundingClientRect(), r = p.getBoundingClientRect(), k = fra && fra.getBoundingClientRect && fra.isConnected ? fra.getBoundingClientRect() : null;
  // beside what was clicked when there is room, so that both are seen
  if (k && !nr) { const h = k.right + 24 + r.width < o.right - 12, v = k.left - 24 - r.width > o.left + 12; if (h || v) { p.style.left = (h ? k.right + 24 : k.left - 24 - r.width) - o.left + 'px'; p.style.top = Math.max(66, Math.min(o.height - r.height - 46, k.top - o.top - 60)) + 'px'; } }
  if (bevegelseAv()) return;
  const n = p.getBoundingClientRect(); if (k) p.nnOpp = `${k.left + k.width / 2 - n.left}px ${k.top + k.height / 2 - n.top}px`;
  p.style.transformOrigin = p.nnOpp || '50% 0';
  p.animate([{opacity: 0, transform: 'scale(.72)'}, {opacity: 1, offset: .45}, {opacity: 1, transform: 'none'}], {duration: 300, easing: 'cubic-bezier(.22,1,.36,1)'});
}
function nnLukkPopup(fra) {
  for (const p of NN.popup.splice(fra)) {
    if (bevegelseAv() || document.hidden) { p.remove(); continue; }
    p.style.pointerEvents = 'none'; p.animate([{opacity: 1, transform: 'none'}, {opacity: 0, transform: 'scale(.9)'}], {duration: 140, easing: 'cubic-bezier(.4,0,.7,.2)', fill: 'forwards'}).onfinish = () => p.remove(); setTimeout(() => p.remove(), 260);
  }
}
const nsProvTekst = () => (NS.prov.size ? T(`${NS.prov.size} ${NS.prov.size === 1 ? 'verdi prøves' : 'verdier prøves'} bare her. Høyreklikk for å slippe.`, `${NS.prov.size} ${NS.prov.size === 1 ? 'value is' : 'values are'} only tried here. Right-click to let go.`) : '');

function nnKlikk(e) {
  const gr = e.target.closest('[data-gr]');
  if (nsKlikk(e)) return;
  if (gr) { const k = gr.dataset.gr; const oppe = gr.parentNode.classList.toggle('oppe'); oppe ? NN.aapne.add(k) : NN.aapne.delete(k); gr.setAttribute('aria-expanded', String(oppe)); nnTreStopp(gr); return; }
  const g = e.target.closest('[data-gaa]'); if (g) { nnGaa(g.dataset.gaa); return; }
  const n = e.target.closest('[data-nn]');
  if (n) { nnKnapp(n.dataset.nn); return; }
  if (e.target.closest('.nn-popup')) return;
  if (!NN.rediger && e.target.closest('.nn-ark')) { const k = nnFinnKlikk(e.target); if (k) nnAapne(k.nxKlikk, k); else nnLukkPopup(0); }
}
function nnKnapp(k) {
  if (k === 'tilbake' && NN.hist.length) { const [s, b, st] = NN.hist.pop(); NN.fram.push([NN.side, NN.base, NN.sted]); st ? nsGaa(st, false) : nnGaa(s, b, false); }
  else if (k === 'fram' && NN.fram.length) { const [s, b, st] = NN.fram.pop(); NN.hist.push([NN.side, NN.base, NN.sted]); st ? nsGaa(st, false) : nnGaa(s, b, false); }
  else if (k === 'hjem') nnGaa('Hjemside.px');
  else if (k === 'minus') nnMykZoom(() => nnZoomTil(nnSkala() / 1.2));
  else if (k === 'pluss') nnMykZoom(() => nnZoomTil(nnSkala() * 1.2));
  else if (k === 'tilpass') nnMykZoom(() => { NN.zoom = NN.zoom === 'bredde' ? 1 : 'bredde'; nnMaal(); });
  else if (k === 'full') { const paa = NN.el.classList.toggle('nn-full'); NN.el.querySelector('[data-nn="full"]').setAttribute('aria-pressed', String(paa)); }
  else if (k === 'bygg') byModus(true);
  else if (k === 'se' || k === 'rediger') { byModus(false); nnModusTil(k === 'rediger'); }
  else if (k === 'angre') nnAngre();
  else if (k === 'gjenta') nnGjenta();
}
function nnModusTil(paa) {
  if (NN.rediger === paa) return;
  NN.rediger = paa; NN.valgt = []; nnLukkPopup(0);
  nnLinje(); nnVisValg(); nnInsp(); nnFot();
  if (paa) NN.el.querySelector('.nn-scene').focus({preventScroll: true});
}

/* ------------------------------------------------------------ changes
   Kept per page as the server takes them: {k: key, a: {attribute: value}}. The page on the screen is changed at once,
   the file is made with the same change. */
const nnEndr = (side) => (BOG.valg.endringer || {})[side] || [];
function nnSettEndr(side, liste) {
  BOG.valg.endringer = Object.assign({}, BOG.valg.endringer);
  if (liste.length) BOG.valg.endringer[side] = liste; else delete BOG.valg.endringer[side];
  bogLagreValg();
}
function nnHusk() { NN.angre.push(JSON.stringify(nnEndr(NN.side))); if (NN.angre.length > 100) NN.angre.shift(); NN.gjenta = []; }
function nnAngre() { if (!NN.angre.length) return; NN.gjenta.push(JSON.stringify(nnEndr(NN.side))); nnSettEndr(NN.side, JSON.parse(NN.angre.pop())); nnHentSide(); }
function nnGjenta() { if (!NN.gjenta.length) return; NN.angre.push(JSON.stringify(nnEndr(NN.side))); nnSettEndr(NN.side, JSON.parse(NN.gjenta.pop())); nnHentSide(); }
function nnEndre(key, a) {
  const l = nnEndr(NN.side).map(x => ({...x}));
  if (key.startsWith('ny:')) {
    const x = l.find(y => y.ny === key.slice(3));
    if (x) { const d = PX.parse(x.xml); for (const [k, v] of Object.entries(a)) d.documentElement.setAttribute(k, v); x.xml = new XMLSerializer().serializeToString(d.documentElement); }
  } else {
    let x = l.find(y => y.k === key && !y.slett);
    if (!x) l.push(x = {k: key, a: {}});
    x.a = Object.assign({}, x.a, a);
  }
  nnSettEndr(NN.side, l);
}
/* The one page made again on the server with the changes as they are now, without reading the whole plant anew. */
/* A part is made for the page it was asked for on. Leafed on meanwhile: it is not put on the one that is open now. */
function nnBladd(side, skift) {
  if (side === NN.side && skift === BOG.skift) return false;
  toast(T('Du bladde videre, så delen ble ikke lagt til. Gå tilbake og prøv igjen.', 'You leafed on, so the part was not added. Go back and try again.'), true); return true;
}
let nnSideTid = 0;
function nnHentSide(vent = 0, side = NN.side) {
  clearTimeout(nnSideTid);
  nnSideTid = setTimeout(async () => {
    try {
      const bilder = BOG.svar && BOG.svar.bilder, d = await bogSpor('side', {side, endringer: nnEndr(side)});
      if (d.error === 'laast') return;
      if (!BOG.svar || BOG.svar.bilder !== bilder) { if (BOG.svar && BOG.svar.bilder[side]) nnHentSide(0, side); return; }        // the plant was read again meanwhile, and may be another one
      if (d.status !== 'done') { bogForhand(naboResultatVist(), true); return; }
      Object.assign(BOG.svar.bilder[side], {px: d.px, nokler: d.nokler, endret: d.endret}); Object.assign(BOG.svar.filer, d.filer);
      if (side === NN.side) { await nnSide(); nnTre(); nnLinje(); }
    } catch { bogForhand(naboResultatVist(), true); }
  }, vent);
}

/* What was moved on a page while the plant was being drawn is not in the answer. It is put on before the answer is shown. */
async function nnInnhent(d, sendt) {
  const naa = BOG.valg.endringer || {};
  for (const side of new Set([...Object.keys(naa), ...Object.keys(sendt)])) {
    if (!d.bilder[side] || JSON.stringify(naa[side] || []) === JSON.stringify(sendt[side] || [])) continue;
    const s = await bogSpor('side', {side, endringer: nnEndr(side)});
    if (s.status === 'done') { Object.assign(d.bilder[side], {px: s.px, nokler: s.nokler, endret: s.endret}); Object.assign(d.filer, s.filer); }
  }
}

/* ------------------------------------------------------------ taking hold of things */
function nnTreff(t) { while (t && t !== NN.el) { if (t.classList && t.classList.contains('nx-del')) return t; t = t.parentElement; } return null; }
const nnBoks = (d) => d.tagName === 'svg' ? (d.dataset.boks || '0,0,0,0').split(',').map(Number) : ['left', 'top', 'width', 'height'].map(k => parseFloat(d.style[k]) || 0);
const nnRund = (v, fri) => fri ? Math.round(v) : Math.round(v / NN.rute) * NN.rute;

function nnNed(e) {
  if (!NN.rediger || e.button === 1) {                    // looking, or the wheel pressed down: drag the paper, as the zoom script does
    if ((e.button !== 0 && e.button !== 1) || (e.button === 0 && nnFinnKlikk(e.target)) || e.target.closest('.nn-popup') || NN.sted) return;
    if (e.button === 1) e.preventDefault();
    const sc = e.currentTarget, x = e.clientX, y = e.clientY, l = sc.scrollLeft, t = sc.scrollTop;
    const f = (v) => { sc.scrollTo(l - v.clientX + x, t - v.clientY + y); sc.classList.add('nn-drar'); };
    const s = () => { window.removeEventListener('pointermove', f); window.removeEventListener('pointerup', s); sc.classList.remove('nn-drar'); };
    window.addEventListener('pointermove', f); window.addEventListener('pointerup', s);
    return;
  }
  if (e.button !== 0) return;
  const h = e.target.closest('.nn-hjorne');
  if (h) { nnStorrelseDra(e, h); return; }
  const d = nnTreff(e.target);
  if (!d) { nnRamme2(e); return; }
  e.preventDefault(); e.currentTarget.focus({preventScroll: true});
  const flere = e.shiftKey || e.ctrlKey || e.metaKey;
  if (!NN.valgt.includes(d)) NN.valgt = flere ? [...NN.valgt, d] : [d];
  else if (flere) { NN.valgt = NN.valgt.filter(x => x !== d); }
  nnVisValg(); nnInsp();
  // move them together
  const s = nnSkala(), x0 = e.clientX, y0 = e.clientY, start = NN.valgt.map(x => nnBoks(x)); let dx = 0, dy = 0, flyttet = false;
  const f = (v) => {
    dx = (v.clientX - x0) / s; dy = (v.clientY - y0) / s;
    if (!flyttet && Math.hypot(dx, dy) < 3) return;
    flyttet = true;
    if (v.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    // the first one taken hold of lands on the grid, the rest keep their distance to it
    const [a, b] = start[0]; dx = nnRund(a + dx, v.altKey) - a; dy = nnRund(b + dy, v.altKey) - b;
    NN.valgt.forEach(q => { q.style.translate = `${dx}px ${dy}px`; });
    nnHold(dx, dy); nnLinjaler(start[0], dx, dy);
  };
  const slutt = () => {
    window.removeEventListener('pointermove', f); window.removeEventListener('pointerup', slutt);
    NN.el.querySelectorAll('.nn-linjal').forEach(q => q.remove());
    if (flyttet && (dx || dy)) nnFlyttValgte(dx, dy); else NN.valgt.forEach(q => { q.style.translate = ''; });
  };
  window.addEventListener('pointermove', f); window.addEventListener('pointerup', slutt);
}
const nnTall1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
function nnFlyttet(el, dx, dy) {
  if (el.hasAttribute('layout')) { const n = PX.tall(el.getAttribute('layout')); return {layout: [n[0] + dx, n[1] + dy, n[2], n[3]].map(nnTall1).join(',')}; }
  const g = el.getAttribute('geom') || '';
  if (/^(Rect|Ellipse)$/.test(el.tagName)) { const n = PX.tall(g); return {geom: [n[0] + dx, n[1] + dy, n[2], n[3]].map(nnTall1).join(',')}; }
  return {geom: g.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, a, b) => `${nnTall1(Number(a) + dx)},${nnTall1(Number(b) + dy)}`)};
}
function nnFlyttValgte(dx, dy) {
  nnHusk();
  for (const d of NN.valgt) { const a = nnFlyttet(d.nxEl, dx, dy); for (const [k, v] of Object.entries(a)) d.nxEl.setAttribute(k, v); nnEndre(d.nxKey, a); }
  nnOmtegn(NN.valgt.map(d => d.nxKey));
}
/* The page drawn again from the changed document, with the same things chosen. */
function nnOmtegn(keys) {
  const c = nnDok(NN.side), b = BOG.svar.bilder[NN.side], ark = NN.el.querySelector('.nn-ark');
  const d = nnVis(nnLagSide(c, NN.base || b.base || '/Drivers'));
  ark.replaceChildren(d); NN.px = d; nnMaal(); nnKurver(d);
  const alle = [...d.querySelectorAll('.nx-del')];
  NN.valgt = keys.map(k => alle.find(x => x.nxKey === k)).filter(Boolean);
  nnVisValg(); nnInsp(); nnLinje(); nnFot(); nnTre();
  // the file on the server's side follows, so "make the files" and the next reading have it
  nnBakSide();
}
let nnBakTid = 0;
function nnBakSide(side = NN.side) {
  clearTimeout(nnBakTid);
  nnBakTid = setTimeout(async () => {
    try {
      const bilder = BOG.svar && BOG.svar.bilder, d = await bogSpor('side', {side, endringer: nnEndr(side)});
      if (!BOG.svar || BOG.svar.bilder !== bilder) { if (BOG.svar && BOG.svar.bilder[side]) nnBakSide(side); return; }
      if (d.status === 'done') {
        const c = NN.doks.get(side);
        Object.assign(BOG.svar.bilder[side], {px: d.px, nokler: d.nokler, endret: d.endret}); Object.assign(BOG.svar.filer, d.filer);
        if (c) c.px = d.px;                                       // the document on the screen already is this file
      }
    } catch { /* the next reading brings it */ }
  }, 500);
}

function nnVisValg() {
  NN.el.querySelectorAll('.nn-valgt').forEach(x => x.remove());
  if (!NN.rediger || !NN.px) return;
  NN.valgt = NN.valgt.filter(d => d.isConnected);
  for (const d of NN.valgt) {
    const [x, y, w, h] = nnBoks(d), r = document.createElement('div');
    r.className = 'nn-valgt'; const m = d.tagName === 'svg' ? 5 : 0;
    Object.assign(r.style, {left: x - m + 'px', top: y - m + 'px', width: w + 2 * m + 'px', height: h + 2 * m + 'px'});
    r.nnFor = d;
    if (NN.valgt.length === 1 && d.tagName !== 'svg') r.innerHTML = '<i class="nn-hjorne" data-h="se"></i>';
    if (NN.valgt.length === 1 && d.nxEl.tagName === 'Line') { const g = PX.tall(d.nxEl.getAttribute('geom')); r.innerHTML = [0, 2].map(i => `<i class="nn-hjorne nn-ende" data-h="${i}" style="left:${g[i] - x + m}px;top:${g[i + 1] - y + m}px"></i>`).join(''); }
    d.parentNode.appendChild(r);
  }
}
const nnHold = (dx, dy) => NN.el.querySelectorAll('.nn-valgt').forEach(r => { r.style.translate = `${dx}px ${dy}px`; });
/* Guide lines when an edge or a middle lines up with something else on the canvas. */
function nnLinjaler(b, dx, dy) {
  NN.el.querySelectorAll('.nn-linjal').forEach(q => q.remove());
  const f = NN.valgt[0].parentNode, x = [b[0] + dx, b[0] + dx + b[2] / 2, b[0] + dx + b[2]], y = [b[1] + dy, b[1] + dy + b[3] / 2, b[1] + dy + b[3]];
  let gx = null, gy = null;
  for (const d of f.children) {
    if (!d.classList.contains('nx-del') || NN.valgt.includes(d)) continue;
    const o = nnBoks(d); if (!o[2] && !o[3]) continue;
    for (const v of [o[0] + o[2] / 2]) if (gx === null && Math.abs(v - x[1]) < .6) gx = v;
    for (const v of [o[1] + o[3] / 2]) if (gy === null && Math.abs(v - y[1]) < .6) gy = v;
  }
  for (const [v, k] of [[gx, 'x'], [gy, 'y']]) if (v !== null) { const l = document.createElement('div'); l.className = 'nn-linjal nn-linjal-' + k; l.style[k === 'x' ? 'left' : 'top'] = v + 'px'; f.appendChild(l); }
}
function nnStorrelseDra(e, h) {
  e.preventDefault(); e.stopPropagation();
  const d = h.parentNode.nnFor, s = nnSkala(), x0 = e.clientX, y0 = e.clientY, el = d.nxEl, ende = h.dataset.h !== 'se';
  const n = PX.tall(el.getAttribute(ende ? 'geom' : 'layout')); let a = null;
  const f = (v) => {
    const dx = (v.clientX - x0) / s, dy = (v.clientY - y0) / s;
    if (ende) {
      const i = Number(h.dataset.h), g = n.slice(0, 4), j = 2 - i;
      g[i] = nnRund(n[i] + dx, v.altKey); g[i + 1] = nnRund(n[i + 1] + dy, v.altKey);
      if (v.shiftKey) { if (Math.abs(g[i] - g[j]) > Math.abs(g[i + 1] - g[j + 1])) g[i + 1] = g[j + 1]; else g[i] = g[j]; }
      a = {geom: `${nnTall1(g[0])},${nnTall1(g[1])} ${nnTall1(g[2])},${nnTall1(g[3])}`};
      const l = d.querySelector('line'); ['x1', 'y1', 'x2', 'y2'].forEach((k, q) => l.setAttribute(k, g[q])); h.style.translate = `${g[i] - n[i]}px ${g[i + 1] - n[i + 1]}px`;
    } else {
      const w = Math.max(10, nnRund(n[2] + dx, v.altKey)), hh = Math.max(10, nnRund(n[3] + dy, v.altKey));
      a = {layout: [n[0], n[1], w, hh].map(nnTall1).join(',')};
      h.parentNode.style.width = w + 'px'; h.parentNode.style.height = hh + 'px'; d.style.width = w + 'px'; d.style.height = hh + 'px';
    }
  };
  const slutt = () => { window.removeEventListener('pointermove', f); window.removeEventListener('pointerup', slutt); if (a) { nnHusk(); for (const [k, v] of Object.entries(a)) el.setAttribute(k, v); nnEndre(d.nxKey, a); nnOmtegn([d.nxKey]); } };
  window.addEventListener('pointermove', f); window.addEventListener('pointerup', slutt);
}
/* A frame drawn on the empty paper takes everything inside it. */
function nnRamme2(e) {
  const f = e.target.closest('.nx-topp > .nx-flate') || e.target.closest('.nx-topp')?.querySelector('.nx-flate');
  if (!e.shiftKey) { NN.valgt = []; nnVisValg(); nnInsp(); }
  if (!f) return;
  e.preventDefault();
  const s = nnSkala(), r0 = f.getBoundingClientRect(), x0 = (e.clientX - r0.left) / s, y0 = (e.clientY - r0.top) / s;
  const m = document.createElement('div'); m.className = 'nn-marker'; f.appendChild(m); let b = null;
  const flytt = (v) => { const x = (v.clientX - r0.left) / s, y = (v.clientY - r0.top) / s; b = [Math.min(x, x0), Math.min(y, y0), Math.abs(x - x0), Math.abs(y - y0)]; Object.assign(m.style, {left: b[0] + 'px', top: b[1] + 'px', width: b[2] + 'px', height: b[3] + 'px'}); };
  const slutt = () => {
    window.removeEventListener('pointermove', flytt); window.removeEventListener('pointerup', slutt); m.remove();
    if (!b || b[2] + b[3] < 6) return;
    const inne = [...f.children].filter(d => d.classList.contains('nx-del') && d.style.display !== 'none').filter(d => { const q = nnBoks(d); return q[0] >= b[0] && q[1] >= b[1] && q[0] + q[2] <= b[0] + b[2] && q[1] + q[3] <= b[1] + b[3]; });
    NN.valgt = [...new Set([...NN.valgt, ...inne])]; nnVisValg(); nnInsp();
  };
  window.addEventListener('pointermove', flytt); window.addEventListener('pointerup', slutt);
}

function nnTast(e) {
  if (e.target.closest('input, textarea, select')) return;
  if (e.key === 'Escape') { if (NS.sett) { nsLukkSett(); e.preventDefault(); return; } if (NN.popup.length) { nnLukkPopup(NN.popup.length - 1); e.preventDefault(); return; } if (NN.valgt.length) { NN.valgt = []; nnVisValg(); nnInsp(); e.preventDefault(); return; } if (NN.el.classList.contains('nn-full')) { nnKnapp('full'); e.preventDefault(); } return; }
  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); e.stopPropagation(); nnKnapp(e.key === 'ArrowLeft' ? 'tilbake' : 'fram'); return; }
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    const k = e.key.toLowerCase();
    if (NN.rediger && (k === 'c' || k === 'x') && NN.valgt.length) { e.preventDefault(); nsKopierDeler(); if (k === 'x') nnTaBort(); return; }
    if (NN.rediger && k === 'v' && NS.utklipp.length) { e.preventDefault(); nsLimInn(); return; }
    if (k === 'z' || k === 'y') { e.preventDefault(); const om = k === 'y' || e.shiftKey; BY.paa ? (om ? byGjenta() : byAngre()) : om ? nnGjenta() : nnAngre(); return; }          // on the board it is the cards that go back
    if (k === 'a' && NN.rediger) { e.preventDefault(); const f = nnFlate(); NN.valgt = [...(f ? f.children : [])].filter(d => d.classList.contains('nx-del')); nnVisValg(); nnInsp(); return; }
    if (k === 'd' && NN.rediger) { e.preventDefault(); nnKopier(); return; }
    if (k === '0') { e.preventDefault(); NN.zoom = 'bredde'; nnMaal(); return; }
  }
  if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); nnKnapp('full'); return; }
  if (!NN.rediger || !NN.valgt.length) return;
  const p = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[e.key];
  if (p) { e.preventDefault(); e.stopPropagation(); const s = e.shiftKey ? 1 : NN.rute; nnFlyttValgte(p[0] * s, p[1] * s); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); nnTaBort(); }
}
function nnTaBort() {
  if (!NN.valgt.length) return;
  nnHusk();
  let l = nnEndr(NN.side).slice();
  for (const d of NN.valgt) {
    if (d.nxKey.startsWith('ny:')) l = l.filter(x => x.ny !== d.nxKey.slice(3));
    else { l = l.filter(x => x.k !== d.nxKey); l.push({k: d.nxKey, slett: true}); }
  }
  NN.valgt = []; nnSettEndr(NN.side, l); nnHentSide();
}
const nnNyId = () => Math.random().toString(36).slice(2, 9);
function nnLeggTil(xml, lerret) {
  nnHusk();
  const id = nnNyId(); nnSettEndr(NN.side, [...nnEndr(NN.side), {ny: id, lerret: lerret || 'tegning', xml}]);
  NN.velgEtter = 'ny:' + id;
  nnHentSide();
}
function nnKopier() {
  if (!NN.valgt.length) return;
  nnHusk();
  const l = nnEndr(NN.side).slice(), nye = [];
  for (const d of NN.valgt) {
    const e = d.nxEl.cloneNode(true); for (const [k, v] of Object.entries(nnFlyttet(d.nxEl, 20, 20))) e.setAttribute(k, v);
    const id = nnNyId(); nye.push('ny:' + id);
    l.push({ny: id, lerret: (nnDok(NN.side).nr.get(d.nxEl.parentNode)) || 'tegning', xml: new XMLSerializer().serializeToString(e)});
  }
  nnSettEndr(NN.side, l); NN.velgEtter = nye; nnHentSide();
}
