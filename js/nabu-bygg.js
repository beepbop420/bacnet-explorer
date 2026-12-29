/* NABU: the energy centre put together by hand. The line lies as a track, and every system is a card on it. A card moved
   along the track changes the order, a card dropped on another becomes a branch from it, and a card at the bottom is a
   circuit of its own. The circuits are the small pieces in the cards, and go to another system the same way. Under the
   cards stands the page itself, drawn again after each move. What NABU worked out is where it all starts, and what the
   person moves is kept as choices: BOG.valg.henger (who hangs on whom), BOG.valg.linje (branch, order, name, exchanger)
   and BOG.valg.sys (the circuits). */
'use strict';

const BY = {paa: false, valgt: '', sist: '', angre: [], gjenta: []};
const byStyring = () => { const b = BOG.svar && BOG.svar.bilder[NN.side]; return (b && b.styring) || {}; };
const byKan = () => Array.isArray(byStyring().koblinger);
const byNode = (id) => (byStyring().koblinger || []).find(k => k.id === id);
const byEn = (k) => !k.hoved && k.kurser.length === 1 && k.kurser[0].nr === k.nr;          // a system that is one circuit: they share their name
const byNavn = (id) => { const k = byNode(id); return k ? k.nr : id; };

/* ------------------------------------------------------------ the choices */
const byNaa = () => JSON.stringify([BOG.valg.henger || {}, BOG.valg.linje || {}, BOG.valg.sys || {}, BOG.valg.egne || []]);
function byHusk() {
  BY.angre.push(byNaa()); BY.gjenta = [];
  if (BY.angre.length > 40) BY.angre.shift();
}
function byLagre() { bogLagreValg(); bogForhand(naboResultatVist(), true); }
function byAngre(fra = BY.angre, til = BY.gjenta) {
  if (!fra.length) return;
  til.push(byNaa()); [BOG.valg.henger, BOG.valg.linje, BOG.valg.sys, BOG.valg.egne] = JSON.parse(fra.pop());
  if (BY.valgt.startsWith('egen:') && !byEgen(BY.valgt)) BY.valgt = '';
  byLagre();
}
const byGjenta = () => byAngre(BY.gjenta, BY.angre);
function byForslag() {
  byHusk();
  const egne = (BOG.valg.egne || []).map(e => e.id), ta = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => egne.includes(k)));      // what is written in stays where it is
  BOG.valg.henger = ta(BOG.valg.henger); BOG.valg.linje = ta(BOG.valg.linje);
  const s = {}; for (const [k, v] of Object.entries(BOG.valg.sys || {})) { const x = Object.assign({}, v); delete x.til; delete x.rekke; if (Object.keys(x).length) s[k] = x; }
  BOG.valg.sys = s; BY.valgt = ''; byLagre();
}
/* {field: value} on a system; an empty value takes the choice away. */
function bySett(id, a, husk = true) {
  if (husk) byHusk();
  const alle = Object.assign({}, BOG.valg.linje), x = Object.assign({}, alle[id], a);
  for (const k of Object.keys(x)) if (x[k] === '' || x[k] === null || x[k] === undefined) delete x[k];
  if (Object.keys(x).length) alle[id] = x; else delete alle[id];
  BOG.valg.linje = alle;
}
function byHeng(id, mor) { const h = Object.assign({}, BOG.valg.henger); if (mor) h[id] = mor; else delete h[id]; BOG.valg.henger = h; }

/* ------------------------------------------------------------ what is in the building and not in the points
   A circuit without a single signal is still a circuit. It is written in: number, name, and the parts it is to be drawn with. */
const byEgen = (id) => (BOG.valg.egne || []).find(e => e.id === id);
const BY_DELER = [['pumpe', () => T('Pumpe', 'Pump'), 'JP401'], ['ventil3', () => T('3-veisventil på tur', '3-way valve on supply'), 'SB401'], ['ventil2', () => T('2-veisventil på retur', '2-way valve on return'), 'SB501'],
  ['tur', () => T('Turføler', 'Supply sensor'), 'RT401'], ['retur', () => T('Returføler', 'Return sensor'), 'RT501']];
function byNesteNr(fra) {
  const m = /^(\d{3})\.(\d+)$/.exec(fra || ''); if (!m) return '';
  const a = BOG.svar.anbefalt || {}, brukt = new Set([...[...(a.varme || []), ...(a.kjol || []), ...(a.tappevann || [])].map(x => String(x).split(' ')[0]), ...(byStyring().koblinger || []).flatMap(k => [k.nr, ...k.kurser.map(c => c.nr)]), ...(BOG.valg.egne || []).map(e => e.nr)]);
  for (let n = Number(m[2]) + 1; n < 1000; n++) { const nr = `${m[1]}.${String(n).padStart(m[2].length, '0')}`; if (!brukt.has(nr)) return nr; }
  return '';
}
function byNy(slag, node, nr, typ) {
  byHusk();
  const id = 'egen:' + nnNyId();
  BOG.valg.egne = [...(BOG.valg.egne || []), {id, slag, node: slag === 'kurs' ? node : '', nr, navn: '', typ, deler: {}}];
  if (slag !== 'kurs') { byHeng(id, node); bySett(id, {rekke: 900}, false); }
  BY.valgt = id; BY.fokus = true; byLagre(); nnInsp();
}
function byEgenSett(id, a) { byHusk(); BOG.valg.egne = (BOG.valg.egne || []).map(e => e.id === id ? Object.assign({}, e, a) : e); byLagre(); }
function byEgenSlett(id) {
  byHusk(); BOG.valg.egne = (BOG.valg.egne || []).filter(e => e.id !== id && e.node !== id); byHeng(id, '');
  const l = Object.assign({}, BOG.valg.linje); delete l[id]; BOG.valg.linje = l; BY.valgt = ''; byLagre();
}
function byEgenFelter(e) {
  return `<section><h4>${T('Nummer', 'Number')}</h4><input data-egenfelt="nr" data-egen="${esc(e.id)}" value="${esc(e.nr)}" placeholder="320.008" aria-label="${T('Nummer', 'Number')}"></section>
    <section><h4>${T('Navn', 'Name')}</h4><input data-egenfelt="navn" data-egen="${esc(e.id)}" value="${esc(e.navn)}" placeholder="${T('Varme ny skole', 'Heating new school')}" aria-label="${T('Navn', 'Name')}"></section>
    <section class="nb-deler"><h4>${T('Tegnes med', 'Drawn with')}</h4><p class="nn-tips">${T('Bare tegning, uten signaler.', 'A drawing only, with no signals.')}</p>${BY_DELER.map(([k, t, tagg]) => { const paa = e.deler && k in e.deler; return `<label><input type="checkbox" data-egendel="${k}" data-egen="${esc(e.id)}"${paa ? ' checked' : ''}><span>${t()}</span><input data-egentagg="${k}" data-egen="${esc(e.id)}" value="${esc(paa ? e.deler[k] : '')}" placeholder="${tagg}" aria-label="${t()}"${paa ? '' : ' disabled'}></label>`; }).join('')}</section>`;
}

/* ------------------------------------------------------------ from the plan to the tracks
   A track is one line: the system it starts in, and those the line goes on through. A system with a pump or an exchanger
   of its own feeds what comes after it, so the place on the track says what hangs on what. */
function bySpor() {
  const l = byStyring().koblinger || [], barn = (id) => l.filter(k => k.mor === id).sort((a, b) => a.plass - b.plass), ut = [];
  const spor = (k, fra, dybde) => {
    const s = {fra, dybde, kald: k.kald, kort: []}, grener = [];
    const ned = (n) => { s.kort.push(n); const b = barn(n.id); b.filter(x => x.tegnet === 'gren').forEach(x => grener.push([x, n.id])); b.filter(x => x.tegnet !== 'gren').forEach(ned); };
    ned(k); ut.push(s); grener.forEach(([x, m]) => spor(x, m, dybde + 1));
  };
  l.filter(k => !k.mor).sort((a, b) => a.plass - b.plass).forEach(k => spor(k, '', 0));
  return ut;
}
/* The same read back from the cards as they lie now: {id: {mor, gren, plass}}. */
function byLes(el) {
  const ut = {}, teller = {};
  for (const s of el.querySelectorAll('.nb-bane')) {
    let eier = s.dataset.fra || '';
    [...s.querySelectorAll('.nb-kort')].forEach((k, i) => {
      const ider = k.dataset.node.split('|');
      for (const id of ider) { ut[id] = {mor: eier, gren: !!s.dataset.fra && !i, plass: teller[eier] = (teller[eier] ?? -1) + 1}; }
      if (!i || k.dataset.eier) eier = ider[0];
    });
  }
  return ut;
}
/* What is different from the plan becomes choices, and nothing else does: the rest NABU goes on working out itself. */
function byTaImot(el, tatt) {
  const ny = byLes(el), l = byStyring().koblinger, flyttet = [];
  const orden = (hent) => { const m = {}; for (const [id, x] of hent) (m[x.mor] = m[x.mor] || []).push([x.plass, id]); for (const k in m) m[k] = m[k].sort((a, b) => a[0] - b[0]).map(x => x[1]); return m; };
  const foer = orden(bySpor().flatMap(s => s.kort).map((k, i) => [k.id, {mor: k.mor, plass: i}])), naa = orden(Object.entries(ny));
  for (const k of l) {
    const x = ny[k.id]; if (!x) continue;
    if (x.mor !== k.mor) flyttet.push(() => byHeng(k.id, x.mor || '-'));
    if (x.mor && (x.gren !== (k.tegnet === 'gren') || x.mor !== k.mor)) flyttet.push(() => bySett(k.id, {gren: x.gren ? 'gren' : 'linje'}, false));
  }
  for (const m in naa) if (m && String(naa[m]) !== String(foer[m] || [])) flyttet.push(() => naa[m].forEach((id, i) => bySett(id, {rekke: i + 1}, false)));
  if (!flyttet.length) return false;
  byHusk(); flyttet.forEach(f => f()); BY.sist = tatt || ''; byLagre(); return true;
}

/* ------------------------------------------------------------ drawing the cards */
const BY_VEKSLER = '<svg class="nb-veksler" viewBox="0 0 12 22" width="12" height="22" aria-hidden="true"><rect x=".75" y=".75" width="10.500" height="20.500" rx="2"/><path d="M1.500 20 10.500 2"/></svg>';
function byKortHtml(ks) {
  const k = ks[0], flere = ks.length > 1, valgt = ks.some(x => x.id === BY.valgt);
  const brikker = flere ? ks.map(x => ({id: x.id, t: x.nr, tt: (x.kurser[0] && x.kurser[0].navn) || '', node: 1})) : k.kurser.map(c => ({id: c.id, egen: c.egen, t: c.egen ? `${c.nr} ${c.navn}`.trim() || T('Ny kurs', 'New circuit') : c.navn && c.navn !== c.nr ? (c.nr !== k.nr ? `${c.nr} ${c.navn}` : c.navn) : c.nr, fast: c.pumpe, tt: c.pumpe ? T('Står på varmepumpa', 'Stands on the heat pump') : ''}));
  const slag = new Map(); for (const q of k.kilder) { const n = q.navn.replace(/\s[\d.]+$/, ''); slag.set(n, [...(slag.get(n) || []), q.kode].filter(Boolean)); }
  const kilder = [...slag].map(([n, l]) => [n, l.join(' ')].filter(Boolean).join(' '));
  const vis = k.egen ? k.kurser.length > 1 : flere || brikker.length > 1 || (brikker.length === 1 && brikker[0].t !== k.navn && brikker[0].t !== k.nr);
  return `<article class="nb-kort${valgt ? ' valgt' : ''}${flere ? ' nb-bunke' : ''}" tabindex="0" data-node="${esc(ks.map(x => x.id).join('|'))}"${ks.some(x => x.eget) || (byStyring().koblinger || []).some(x => ks.some(q => q.id === x.mor) && x.tegnet !== 'gren') ? ' data-eier="1"' : ''} data-kald="${k.kald ? 1 : ''}"
    aria-label="${esc(`${k.nr} ${k.navn}. ${T('Henger på', 'Hangs on')}: ${k.mor ? byNavn(k.mor) : T('ingenting', 'nothing')}`)}">${k.veksler && k.mor ? BY_VEKSLER : ''}
    <header><span>${esc(flere ? `${k.nr}–${ks.at(-1).nr.split('.').pop()}` : k.nr || '–')}</span>${k.egen ? `<em>${T('skrevet inn', 'written in')}</em>` : k.valgt || k.gren || k.rekke !== null ? `<em>${T('flyttet', 'moved')}</em>` : !k.sikker && !flere ? `<em>${T('gjettet', 'a guess')}</em>` : ''}</header>
    <b>${esc(k.navn || (k.egen ? T('Uten navn', 'No name') : ''))}</b>${kilder.length ? `<p>${esc(kilder.join(', '))}</p>` : ''}
    ${`<div class="nb-brikker">${(vis ? brikker : []).map(c => `<span class="nb-brikke${c.fast ? ' fast' : ''}${c.id === BY.valgt ? ' valgt' : ''}" ${c.node ? 'data-delnode' : 'data-brikke'}="${esc(c.id)}"${c.tt ? ` title="${esc(c.tt)}"` : ''}>${esc(c.t)}</span>`).join('')}${flere || k.tapp ? '' : `<button type="button" class="nb-ny" data-nykurs="${esc(k.id)}" title="${T('Skriv inn en kurs', 'Write in a circuit')}" aria-label="${T('Skriv inn en kurs i', 'Write in a circuit in')} ${esc(k.nr)}">+</button>`}</div>`}</article>`;
}
function byTavle() {
  const spor = bySpor(), ute = byStyring().tattut || [];
  const kort = (l) => { const ut = []; for (const k of l) { const f = ut.at(-1); if (k.typ === '350' && f && f[0].typ === '350' && f[0].mor === k.mor && !k.eget && !k.egen && !f[0].egen) f.push(k); else ut.push([k]); } return ut.map(byKortHtml).join(''); };
  const vp = (k) => k.vp ? `<span class="nb-vp">${T(`Kald side av varmepumpene i ${esc(byNavn(k.vp))}`, `The cold side of the heat pumps in ${esc(byNavn(k.vp))}`)}</span>` : '';
  const alene = (s) => !s.fra && s.kort.length === 1 && !s.kort[0].kilder.length && !s.kort[0].vp;
  return spor.map(s => `<section class="nb-spor${s.fra ? ' nb-gren' : ''}${s.fra || alene(s) ? ' nb-los' : ''}" style="--d:${s.dybde}" data-kald="${s.kald ? 1 : ''}">
      <h5>${s.fra ? T(`Gren fra ${esc(byNavn(s.fra))}`, `Branch from ${esc(byNavn(s.fra))}`) : alene(s) ? T('Egen krets', 'A circuit of its own') : s.kald ? T('Kjøling', 'Cooling') : T('Varme', 'Heating')}${vp(s.kort[0])}</h5>
      <div class="nb-bane" data-fra="${esc(s.fra)}" data-kald="${s.kald ? 1 : ''}">${kort(s.kort)}<button type="button" class="nb-nytt" data-nyttsystem="1" title="${T('Skriv inn et system som ikke har signaler', 'Write in a system that has no signals')}">+ ${T('Nytt system', 'New system')}</button></div></section>`).join('')
    + `<div class="nb-felt"><div data-felt="egen">${T('Slipp her for en egen krets', 'Drop here for a circuit of its own')}</div><div data-felt="ut">${T('Slipp her for å ta det ut av bildet', 'Drop here to leave it out of the page')}</div></div>`
    + (ute.length ? `<div class="nb-ute"><h5>${T('Tatt ut av bildet', 'Left out of the page')}</h5>${ute.map(u => `<button type="button" data-tilbake="${esc(u.id)}" data-slag="${u.node ? 'node' : 'kurs'}" title="${T('Ta med igjen', 'Take back')}">${esc(u.nr)} ${esc(u.navn)}</button>`).join('')}</div>` : '');
}
function byTegn() {
  const el = NN.el; if (!el) return;
  let b = el.querySelector('.nn-bygg');
  const paa = BY.paa && byKan();
  el.classList.toggle('nn-bygger', paa);
  if (!paa) { if (b) b.remove(); return; }
  if (!b) {
    b = document.createElement('div'); b.className = 'nn-bygg';
    b.innerHTML = `<header class="nb-topp"><p>${T('Dra kortene langs linja. Slipp et kort oppå et annet, så blir det en gren derfra.', 'Drag the cards along the line. Drop a card on another, and it becomes a branch from it.')}</p>
      <span class="nb-form" role="radiogroup" aria-label="${T('Bildets form', 'The shape of the page')}">${[['', T('Automatisk', 'Automatic')], ['bred', T('Bred', 'Wide')], ['hoy', T('Høy', 'Tall')]].map(([v, t]) => `<button type="button" role="radio" data-byform="${v}">${t}</button>`).join('')}</span>
      <button type="button" data-by="angre">${T('Angre', 'Undo')}</button><button type="button" data-by="forslag">${T('NABUs forslag', 'What NABU suggests')}</button></header>
      <div class="nb-tavle" tabindex="-1"></div><p class="nb-si" role="status" aria-live="polite"></p>`;
    el.querySelector('.nn-midt').insertBefore(b, el.querySelector('.nn-scene'));
    byKoble(b);
    if (!bevegelseAv()) b.animate([{opacity: 0, transform: 'translateY(-8px)'}, {opacity: 1, transform: 'none'}], {duration: 220, easing: 'cubic-bezier(.2,.7,.2,1)'});
  }
  const t = b.querySelector('.nb-tavle'), rull = [t.scrollLeft, t.scrollTop], fokus = document.activeElement && document.activeElement.closest && document.activeElement.closest('.nb-kort');
  const gren = () => {                                                           // a branch lies under the card it comes from, with its pipe down from there
    const t0 = t.getBoundingClientRect();
    for (const s of t.querySelectorAll('.nb-gren')) {
      const fra = s.querySelector('.nb-bane').dataset.fra, k = [...t.querySelectorAll('.nb-kort')].find(x => x.dataset.node.split('|').includes(fra)); if (!k) continue;
      const r = k.getBoundingClientRect(); s.style.marginLeft = Math.round(r.left - t0.left + t.scrollLeft - 20 + 38) + 'px';
      s.style.setProperty('--opp', Math.round(s.getBoundingClientRect().top - r.bottom) + 'px');
    }
  };
  const plass = new Map([...t.querySelectorAll('.nb-kort')].map(k => [k.dataset.node, k.getBoundingClientRect()])), hadde = fokus && fokus.dataset.node;
  t.innerHTML = byTavle(); gren(); t.scrollTo(...rull);
  if (hadde) { const k = [...t.querySelectorAll('.nb-kort')].find(x => x.dataset.node === hadde); if (k) k.focus({preventScroll: true}); }
  if (plass.size && !bevegelseAv()) for (const k of t.querySelectorAll('.nb-kort')) {                                  // a card that has a new place slides there
    const f = plass.get(k.dataset.node), n = k.getBoundingClientRect(); if (!f || (Math.abs(f.left - n.left) < 2 && Math.abs(f.top - n.top) < 2)) continue;
    k.animate([{transform: `translate(${f.left - n.left}px,${f.top - n.top}px)`}, {transform: 'none'}], {duration: 260, easing: 'cubic-bezier(.2,.7,.2,1)'});
  }
  b.querySelector('[data-by="angre"]').disabled = !BY.angre.length;
  b.querySelector('[data-by="forslag"]').disabled = !Object.keys(BOG.valg.henger || {}).length && !Object.keys(BOG.valg.linje || {}).length && !Object.values(BOG.valg.sys || {}).some(x => x.til || x.rekke);
  b.querySelector('.nb-form').hidden = !byStyring().former && !BOG.valg.energiForm;                 // a small plant has only one shape
  b.querySelectorAll('[data-byform]').forEach(x => x.setAttribute('aria-checked', String((BOG.valg.energiForm || '') === x.dataset.byform)));
}
function byModus(paa) {
  if (BY.paa === paa) return;
  BY.paa = paa; BY.valgt = ''; if (paa && NN.rediger) nnModusTil(false);
  nnLinje(); byTegn(); nnInsp(); if (NN.zoom === 'bredde') nnMaal(); byLys();
  if (paa) NN.el.querySelector('.nn-scene').scrollTo({top: 0, behavior: bevegelseAv() ? 'auto' : 'smooth'});
}

/* ------------------------------------------------------------ taking hold of things */
function byKoble(b) {
  const tavle = b.querySelector('.nb-tavle'), si = b.querySelector('.nb-si');
  for (const n of ['dragover', 'dragleave', 'drop']) b.addEventListener(n, (e) => {                  // the drawing can be let go anywhere on the board
    if (![...(e.dataTransfer ? e.dataTransfer.types : [])].includes('Files')) return;
    e.preventDefault(); b.classList.toggle('rt-over', n === 'dragover');
    if (n === 'drop') { const f = [...e.dataTransfer.files]; if (BY.valgt) byVelg(BY.valgt); rtLes(f); }
  });
  b.addEventListener('click', (e) => {
    const k = e.target.closest('button'); if (!k) return;
    if (k.dataset.nykurs) { const n = byNode(k.dataset.nykurs); byNy('kurs', n.id, byNesteNr(n.kurser.filter(c => /^\d{3}\.\d+$/.test(c.nr)).map(c => c.nr).sort().pop() || n.nr), n.typ === '310' ? '320' : n.typ); return; }
    if (k.dataset.nyttsystem) {                                                 // at the end of the line: it hangs where a card dropped there would
      const kort = [...k.parentNode.querySelectorAll('.nb-kort')], siste = byNode(kort.at(-1).dataset.node.split('|').pop()), eier = [...kort].reverse().find(x => x.dataset.eier) || kort[0]; let m = byNode(eier.dataset.node.split('|')[0]);
      while (m && m.tapp) m = byNode(m.mor);
      const typ = siste.typ === '310' ? '320' : siste.typ; byNy('system', m.id, byNesteNr((byStyring().koblinger || []).filter(x => x.typ === typ && /^\d{3}\.\d+$/.test(x.nr)).map(x => x.nr).sort().pop() || siste.nr), typ); return;
    }
    if (k.dataset.by === 'angre') byAngre();
    else if (k.dataset.by === 'forslag') byForslag();
    else if (k.dataset.byform !== undefined) { bogSett('energiForm', k.dataset.byform); byTegn(); bogForhand(naboResultatVist(), true); }
    else if (k.dataset.tilbake) { if (k.dataset.slag === 'node') { bySett(k.dataset.tilbake, {skjult: null}); byLagre(); } else { byHusk(); nnSettSys(k.dataset.tilbake, {rolle: ''}); } }
  });
  b.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const brikke = e.target.closest('.nb-brikke:not(.fast)'), kort = e.target.closest('.nb-kort');
    if (!kort || e.target.closest('button')) return;
    byDra(e, tavle, si, kort, brikke);
  });
  b.addEventListener('keydown', (e) => {
    const k = e.target.closest('.nb-kort'); if (!k) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); byVelg(k.dataset.node.split('|')[0]); return; }
    if (!/^Arrow/.test(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const bane = k.parentNode, kort = [...bane.querySelectorAll('.nb-kort')], i = kort.indexOf(k);
    if (!e.ctrlKey && !e.metaKey) {                                             // the arrows walk between the cards, Ctrl and an arrow moves the card
      const baner = [...tavle.querySelectorAll('.nb-bane')], j = baner.indexOf(bane) + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
      const til = /Left|Right/.test(e.key) ? kort[i + (e.key === 'ArrowRight' ? 1 : -1)] : baner[j] && ((l) => l[Math.min(i, l.length - 1)])([...baner[j].querySelectorAll('.nb-kort')]);
      if (til) til.focus(); return;
    }
    if (e.key === 'ArrowLeft' && i > 1) bane.insertBefore(k, kort[i - 1]);
    else if (e.key === 'ArrowRight' && i && kort[i + 1]) bane.insertBefore(kort[i + 1], k);
    else if (e.key === 'ArrowDown' && i) { byGren(k.dataset.node.split('|'), kort[i - 1].dataset.node.split('|')[0]); return; }
    else if (e.key === 'ArrowUp' && bane.dataset.fra) { const m = [...tavle.querySelectorAll('.nb-bane')].find(x => x !== bane && [...x.children].some(q => q.dataset.node.split('|').includes(bane.dataset.fra))); if (m) m.querySelector('.nb-nytt').before(...kort); }
    else return;
    byTaImot(tavle, k.dataset.node.split('|')[0]); k.focus();
  });
}
function byVelg(id) { BY.valgt = BY.valgt === id ? '' : id; byTegn(); nnInsp(); byLys(true); }
/* Where a system stands on the page: its frame, or the circuit under its number when it has none. */
function byHvor(id) {
  const nr = (byNode(id) || byEgen(id) || {}).nr, fl = NN.px && nnFlate(); if (!nr || !fl) return null;
  const l = [...fl.children].filter(d => d.classList.contains('nx-del') && d.nxEl), t = (d) => /Label$/.test(d.nxEl.tagName) ? d.textContent.trim() : '';
  const m = l.find(d => t(d).startsWith(nr + ' - ')) || l.find(d => new RegExp(`^${nr.replace(/\W/g, '\\$&')}(?![\\d.])`).test(t(d))); if (!m) return null;
  const [x, y, w] = nnBoks(m), i = l.filter(d => d.nxEl.tagName === 'Rect').map(nnBoks).filter(b => x + 4 > b[0] && y + 4 > b[1] && x < b[0] + b[2] && y < b[1] + b[3]).sort((a, b) => a[2] * a[3] - b[2] * b[3])[0];
  return i && t(m).startsWith(nr + ' - ') ? i : [x, y, w, 320];
}
/* The card and the page are one thing: what is chosen above has a ring around it below, and what was moved is shown where it ended. */
function byLys(rull) {
  const ark = NN.el && NN.el.querySelector('.nn-ark'); if (!ark) return;
  ark.querySelectorAll('.nb-lys').forEach(l => l.remove());
  const id = BY.paa && (BY.valgt || BY.sist), b = id && byHvor(id); BY.sist = ''; if (!b) return;
  const s = nnSkala(), a = ark.getBoundingClientRect(), f = nnFlate().getBoundingClientRect(), sc = NN.el.querySelector('.nn-scene'), d = document.createElement('i'), x = f.left - a.left + b[0] * s, y = f.top - a.top + b[1] * s;
  d.className = 'nb-lys'; Object.assign(d.style, {left: x / a.width * 100 + '%', top: y / a.height * 100 + '%', width: b[2] * s / a.width * 100 + '%', height: b[3] * s / a.height * 100 + '%'}); ark.append(d);
  if (!BY.valgt) d.animate([{opacity: 1}, {opacity: 1, offset: .7}, {opacity: 0}], {duration: 2600}).finished.then(() => d.remove(), () => {});
  else if (rull && !bevegelseAv()) d.animate([{opacity: 0, transform: 'scale(1.03)'}, {opacity: 1, transform: 'none'}], {duration: 260, easing: 'cubic-bezier(.22,1,.36,1)'});
  if (rull || !BY.valgt) sc.scrollTo({left: x + b[2] * s / 2 - sc.clientWidth / 2, top: b[3] * s > sc.clientHeight - 40 ? y - 20 : y + b[3] * s / 2 - sc.clientHeight / 2, behavior: bevegelseAv() ? 'auto' : 'smooth'});
}
function byGren(ider, mor) {
  byHusk(); for (const id of ider) { byHeng(id, mor); bySett(id, {gren: 'gren', rekke: null}, false); } BY.sist = ider[0]; byLagre();
}
/* May this card hang here? Heat does not hang on cold, and nothing hangs on what hangs on itself. */
function byLov(ider, morId) {
  const k = byNode(ider[0]), m = byNode(morId); if (!k || !m || k.kald !== m.kald || m.tapp || ider.includes(morId)) return false;
  for (let x = m; x; x = byNode(x.mor)) if (ider.includes(x.id)) return false;
  return true;
}
function byDra(e, tavle, si, kort, brikke) {
  const x0 = e.clientX, y0 = e.clientY, hel = !brikke, delnode = brikke && brikke.dataset.delnode, ider = delnode ? [delnode] : kort.dataset.node.split('|');
  let sp = null, maal = null, holder = null, tikk = 0, sist = e;
  const tekst = (t) => { if (sp) sp.lastChild.textContent = t; si.textContent = t; };
  const start = () => {
    const kilde = hel ? kort : brikke, r = kilde.getBoundingClientRect();
    sp = document.createElement('div'); sp.className = 'nb-svev'; sp.style.width = r.width + 'px';
    const k = kilde.cloneNode(true); k.removeAttribute('tabindex'); sp.append(k, document.createElement('small'));
    sp.dataset.dx = x0 - r.left; sp.dataset.dy = y0 - r.top; document.body.append(sp);
    if (hel) { holder = kort; } else if (delnode) { holder = document.createElement('article'); holder.className = 'nb-kort'; holder.dataset.node = delnode; holder.dataset.kald = kort.dataset.kald; holder.innerHTML = `<header><span>${esc(byNavn(delnode))}</span></header><b>${esc((byNode(delnode) || {}).navn || '')}</b>`; }
    kilde.classList.add('nb-hull'); tavle.classList.add('nb-drar'); tavle.dataset.drarKald = kort.dataset.kald || ''; tavle.dataset.drar = hel || delnode ? 'kort' : 'brikke';
    const rull = () => {                                                       // the board follows a card held at its edge
      const t = tavle.getBoundingClientRect(), k = 46, fx = sist.clientX < t.left + k ? -1 : sist.clientX > t.right - k ? 1 : 0, fy = sist.clientY < t.top + k ? -1 : sist.clientY > t.bottom - k ? 1 : 0;
      if (fx || fy) { tavle.scrollBy(fx * 9, fy * 7); finn(); }
      tikk = requestAnimationFrame(rull);
    };
    tikk = requestAnimationFrame(rull);
  };
  const glid = (gjor) => {                                                       // the others make room
    const l = [...tavle.querySelectorAll('.nb-kort')], f = l.map(k => k.getBoundingClientRect().left); gjor();
    if (!bevegelseAv()) l.forEach((k, i) => { const d = f[i] - k.getBoundingClientRect().left; if (Math.abs(d) > 1 && k !== holder) k.animate([{transform: `translateX(${d}px)`}, {transform: 'none'}], {duration: 170, easing: 'cubic-bezier(.2,.7,.2,1)'}); });
  };
  const finn = () => {
    const x = sist.clientX, y = sist.clientY;
    tavle.querySelectorAll('.mottar').forEach(k => k.classList.remove('mottar')); maal = null;
    const under = document.elementFromPoint(x, y), felt = under && under.closest('[data-felt]'), bane = under && (under.closest('.nb-bane') || (under.closest('.nb-spor') || {querySelector: () => null}).querySelector('.nb-bane')), over = under && under.closest('.nb-kort');
    if (felt) { felt.classList.add('mottar'); maal = {felt: felt.dataset.felt}; tekst(maal.felt === 'ut' ? T('Tas ut av bildet', 'Is left out of the page') : hel || delnode ? T('Egen krets', 'A circuit of its own') : T('En kurs må høre til et system', 'A circuit belongs to a system')); return; }
    if (!hel && !delnode) {                                                      // a circuit: into a system, or to another place in its own
      const k = over && byNode(over.dataset.node.split('|')[0]);
      if (!k || k.typ === '350' || k.tapp || String(over.dataset.kald) !== String(kort.dataset.kald)) { tekst(k ? T('Passer ikke der', 'Does not fit there') : ''); return; }
      over.classList.add('mottar');
      if (over === kort) { const n = [...kort.querySelectorAll('.nb-brikke')].find(q => { const r = q.getBoundingClientRect(); return q !== brikke && y < r.bottom && x < r.left + r.width / 2; }); if (n !== brikke.nextSibling) brikke.parentNode.insertBefore(brikke, n || null); maal = {orden: true}; tekst(T('Rekkefølgen i', 'The order in') + ' ' + k.nr); }
      else { maal = {til: k.id}; tekst(T('Flyttes til', 'Goes to') + ` ${k.nr} ${k.navn}`); }
      return;
    }
    if (over && over !== holder && over !== kort) {
      const r = over.getBoundingClientRect(), m = over.dataset.node.split('|')[0];
      if (x > r.left + r.width * .28 && x < r.right - r.width * .28) { if (byLov(ider, m)) { over.classList.add('mottar'); maal = {gren: m}; tekst(T('Egen gren fra', 'A branch from') + ` ${byNavn(m)}`); } else tekst(T('Passer ikke der', 'Does not fit there')); return; }
    }
    if (!bane) { tekst(''); return; }
    const andre = [...bane.querySelectorAll('.nb-kort')].filter(k => k !== holder), foer = andre.filter(k => { const r = k.getBoundingClientRect(); return x > r.left + r.width / 2; });
    if (!foer.length || String(bane.dataset.kald) !== String(kort.dataset.kald) || !byLov(ider, foer.at(-1).dataset.node.split('|')[0])) { tekst(foer.length ? T('Passer ikke der', 'Does not fit there') : ''); return; }
    const etter = foer.at(-1);
    if (etter.nextElementSibling !== holder) glid(() => etter.after(holder));
    maal = {linje: true}; tekst(T('På linja etter', 'On the line after') + ` ${byNavn(etter.dataset.node.split('|').pop())}`);
  };
  const flytt = (v) => {
    sist = v;
    if (!sp) { if (Math.hypot(v.clientX - x0, v.clientY - y0) < 6) return; start(); }
    sp.style.translate = `${v.clientX - sp.dataset.dx}px ${v.clientY - sp.dataset.dy}px`; finn();
  };
  const rydd = () => {
    cancelAnimationFrame(tikk); window.removeEventListener('pointermove', flytt); window.removeEventListener('pointerup', slipp); window.removeEventListener('keydown', avbryt, true); window.removeEventListener('pointercancel', av);
    tavle.classList.remove('nb-drar'); delete tavle.dataset.drar; if (sp) sp.remove(); si.textContent = '';
  };
  const av = () => { rydd(); byTegn(); };
  const avbryt = (v) => { if (v.key === 'Escape' && sp) { v.preventDefault(); v.stopPropagation(); av(); } };
  const slipp = () => {
    const m = maal, dro = !!sp; rydd();
    if (!dro) { byVelg(delnode || (brikke && /^egen:/.test(brikke.dataset.brikke) && brikke.dataset.brikke) || kort.dataset.node.split('|')[0]); return; }
    (hel ? kort : brikke).classList.remove('nb-hull');
    if (!m) { byTegn(); return; }
    if (m.linje) {
      if (delnode) { brikke.remove(); kort.dataset.node = kort.dataset.node.split('|').filter(x => x !== delnode).join('|'); }
      if (!byTaImot(tavle, ider[0])) byTegn();
    } else if (m.gren) byGren(ider, m.gren);
    else if (m.felt === 'egen' && (hel || delnode)) { byHusk(); for (const id of ider) { byHeng(id, '-'); bySett(id, {gren: null, rekke: null}, false); } BY.sist = ider[0]; byLagre(); }
    else if (m.felt === 'ut') { byHusk(); if (hel || delnode) { for (const id of ider) bySett(id, {skjult: true}, false); byLagre(); } else nnSettSys(brikke.dataset.brikke, {rolle: 'skjult'}); }
    else if (m.til) { byHusk(); const k = byNode(m.til), c = kort.dataset.node && (byNode(ider[0]).kurser.find(q => q.id === brikke.dataset.brikke) || {}); nnSettSys(brikke.dataset.brikke, {til: c.flyttet && c.nr === k.nr ? '' : m.til, rekke: ''}); }
    else if (m.orden) { byHusk(); BOG.valg.sys = Object.assign({}, BOG.valg.sys); [...kort.querySelectorAll('.nb-brikke')].forEach((q, i) => { const id = q.dataset.brikke; BOG.valg.sys[id] = Object.assign({}, BOG.valg.sys[id], {rekke: i + 1}); }); byLagre(); }
    else byTegn();
  };
  window.addEventListener('pointermove', flytt); window.addEventListener('pointerup', slipp); window.addEventListener('keydown', avbryt, true); window.addEventListener('pointercancel', av);
}

/* ------------------------------------------------------------ the panel beside: one system */
function byPanel() {
  const k = BY.valgt && byNode(BY.valgt), eg = BY.valgt && byEgen(BY.valgt);
  if (BY.fokus && eg) { BY.fokus = false; setTimeout(() => { const i = NN.el.querySelector('.nn-insp [data-egenfelt="navn"]'); if (i) i.focus(); }, 0); }
  if (eg && (!k || eg.slag === 'kurs')) return `<div class="nn-hode"><small>${T('Skrevet inn av deg', 'Written in by you')}</small><b>${esc(eg.nr || T('Ny kurs', 'New circuit'))}</b></div>${byEgenFelter(eg)}
    <section class="nn-knapper"><button type="button" data-egenslett="${esc(eg.id)}">${T('Slett', 'Delete')}</button><button type="button" data-byferdig="1">${T('Ferdig', 'Done')}</button></section>`;
  if (!k) return `<div class="nn-hode"><small>${T('Bygg opp', 'Build')}</small><b>${T('Energisentral', 'Energy centre')}</b></div>${rtHtml()}
    <section class="nb-hjelp"${RT.svar ? ' hidden' : ''}>${[[T('Langs linja', 'Along the line'), T('Dra et kort til siden for å bytte rekkefølge. Det som står etter et system med egen pumpe eller veksler, henger på det.', 'Drag a card sideways to change the order. What stands after a system with its own pump or exchanger hangs on it.')],
      [T('Oppå et kort', 'On a card'), T('Slipp et kort på et annet, så får det sin egen gren derfra.', 'Drop a card on another, and it gets a branch of its own from there.')],
      [T('Brikkene', 'The pieces'), T('Kursene i kortet. Dra dem i rekkefølge, eller over til et annet system.', 'The circuits in the card. Drag them in order, or to another system.')],
      [T('Pluss', 'Plus'), T('Kurser og systemer uten signaler skriver du inn selv, med nummer, navn og det de skal tegnes med.', 'Circuits and systems without signals are written in by you, with a number, a name and what they are drawn with.')],
      [T('Klikk', 'Click'), T('Navn, veksler, ventiler og resten av valgene for ett system.', 'Name, exchanger, valves and the other choices for one system.')],
      [T('Tastatur', 'Keyboard'), T('Piltastene går mellom kortene, Ctrl og piltast flytter.', 'The arrow keys walk between the cards, Ctrl and an arrow moves.')]].map(([a, b]) => `<h4>${a}</h4><p>${b}</p>`).join('')}</section>`;
  const v = (BOG.valg.linje || {})[k.id] || {}, valg = (navn, felt, naa, l) => `<section><h4>${navn}</h4><div class="nn-bildevalg nb-tre">${l.map(([x, t]) => `<button type="button" data-byfelt="${felt}" data-v="${x}" aria-pressed="${String(naa) === x}">${t}</button>`).join('')}</div></section>`;
  const auto = T('Automatisk', 'Automatic');
  return `<div class="nn-hode"><small>${esc(k.nr)}</small><b>${esc(k.navn)}</b><p>${k.sikker ? '' : T('Gjettet. ', 'A guess. ')}${esc(T(k.hvorfor, k.hvorforEn))}</p></div>
    ${eg ? byEgenFelter(eg) : `<section><h4>${T('Navn', 'Name')}</h4><input data-bynavn="${esc(k.id)}" value="${esc(byEn(k) ? (nnSys(k.kurser[0].id).navn || '') : (v.navn || ''))}" placeholder="${esc(k.auto || k.navn)}" aria-label="${T('Navn', 'Name')}"></section>`}
    <section><h4>${T('Henger på', 'Hangs on')}</h4><select class="field" data-henger="${esc(k.id)}" aria-label="${T('Henger på', 'Hangs on')}"><option value="-"${k.mor ? '' : ' selected'}>${T('Egen krets', 'A circuit of its own')}</option>${k.kan.map(m => `<option value="${esc(m)}"${m === k.mor ? ' selected' : ''}>${esc(m)} ${esc((byNode(m) || {}).navn || '')}</option>`).join('')}${k.valgt ? `<option value="">${T('La NABU finne ut', 'Let NABU work it out')}</option>` : ''}</select></section>
    ${k.mor ? valg(T('Hvordan den henger', 'How it hangs'), 'gren', v.gren || '', [['', auto], ['linje', T('På linja', 'On the line')], ['gren', T('Egen gren', 'A branch')]]) : ''}
    ${k.tapp ? '' : valg(T('Veksler foran', 'Exchanger before it'), 'veksler', v.veksler === undefined ? '' : v.veksler, [['', auto], ['true', T('Ja', 'Yes')], ['false', T('Nei', 'No')]])}
    ${k.vpValg.length ? `<section><h4>${T('Kald side av varmepumpene i', 'The cold side of the heat pumps in')}</h4><select class="field" data-byvp="${esc(k.id)}"><option value="">${auto}${k.vp && !k.vpValgt ? `: ${esc(k.vp)}` : ''}</option>${k.vpValg.map(m => `<option value="${esc(m)}"${v.vp === m ? ' selected' : ''}>${esc(m)}</option>`).join('')}<option value="-"${v.vp === '-' ? ' selected' : ''}>${T('Ingen, den står for seg', 'None, it stands by itself')}</option></select></section>` : ''}
    ${k.kurser.length && !eg ? `<section class="nn-kurser"><h4>${T('Kurser', 'Circuits')}</h4><ol>${k.kurser.map(c => nnKursRad(c, k)).join('')}</ol></section>` : ''}
    <section class="nn-knapper">${eg ? `<button type="button" data-egenslett="${esc(k.id)}">${T('Slett', 'Delete')}</button>` : `<button type="button" data-byut="${esc(k.id)}">${T('Ta ut av bildet', 'Leave out of the page')}</button>`}<button type="button" data-byferdig="1">${T('Ferdig', 'Done')}</button></section>`;
}
function byPanelKlikk(k) {
  if (rtKlikk(k)) return true;
  if (k.dataset.byfelt) { const v = k.dataset.v; bySett(BY.valgt, {[k.dataset.byfelt]: v === 'true' ? true : v === 'false' ? false : v}); byLagre(); return true; }
  if (k.dataset.byut) { const id = k.dataset.byut; BY.valgt = ''; bySett(id, {skjult: true}); byLagre(); return true; }
  if (k.dataset.byferdig) { byVelg(BY.valgt); return true; }
  if (k.dataset.egenslett) { byEgenSlett(k.dataset.egenslett); nnInsp(); return true; }
  if (k.dataset.byaapne) { byModus(true); return true; }
  return false;
}
function byPanelEndre(t) {
  if (rtEndre(t)) return true;
  if (t.dataset.egen) {
    const e = byEgen(t.dataset.egen); if (!e) return true;
    const d = Object.assign({}, e.deler), k = t.dataset.egendel || t.dataset.egentagg;
    if (t.dataset.egenfelt) byEgenSett(e.id, {[t.dataset.egenfelt]: t.value.trim()});
    else {
      if (t.dataset.egentagg) d[k] = t.value.trim(); else if (t.checked) d[k] = BY_DELER.find(x => x[0] === k)[2]; else delete d[k];
      if (t.checked && k === 'ventil3') delete d.ventil2; if (t.checked && k === 'ventil2') delete d.ventil3;                          // one valve on a circuit
      byEgenSett(e.id, {deler: d}); if (t.dataset.egendel) { t.blur(); nnInsp(); }
    }
    return true;
  }
  if (t.dataset.sysnavn && t.dataset.sysnavn.startsWith('egen:')) { byEgenSett(t.dataset.sysnavn, {navn: t.value.trim()}); return true; }
  if (t.dataset.bynavn) {
    const k = byNode(t.dataset.bynavn), n = t.value.trim();
    if (k && byEn(k)) { byHusk(); nnSettSys(k.kurser[0].id, {navn: n}); } else { bySett(t.dataset.bynavn, {navn: n}); byLagre(); }
    return true;
  }
  if (t.dataset.byvp) { bySett(t.dataset.byvp, {vp: t.value}); byLagre(); return true; }
  if (t.dataset.tilFor) { byHusk(); nnSettSys(t.dataset.tilFor, {til: t.value, rekke: ''}); return true; }
  return false;
}
