/* What makes the little Niagara a station and not a picture book. The folders and points as they will stand in the station, to
   walk through and look at; the menu under the right button; values that can be set to see that a page answers, only here and never
   in the plant; and what is cut and copied from one page to the next.
   Loaded after nabu-niagara.js and shares its globals. */
'use strict';

const NS = {prov: new Map(), aapne: new Set(['/Drivers', '/Drivers/BacnetNetwork']), utklipp: [], barnFor: null, barn: null, bruk: null};

/* ------------------------------------------------------------ values that are only tried */
/* A value set here is shown everywhere it is used on the pages, as the station would, until it is let go. */
function nsProv(abs) {
  if (!NS.prov.has(abs)) return null;
  const v = NS.prov.get(abs), p = nnPlante().punkt[abs], k = nnPlante().kilde(abs), tekst = nsTekst(p, k, v);
  return {tekst, tall: typeof v === 'number' ? v : undefined, bool: p.t === 'bool' ? !!v : undefined, enum: p.t === 'enum' ? Number(v) : undefined, prov: true};
}
function nsTekst(p, k, v) {
  if (p.t === 'num') return `${nnTall(Number(v), k || {})} ${(k && k.unit_symbol) || ''}`.trim();
  return nsValg(p, k).find(([n]) => String(n) === String(p.t === 'bool' ? (v ? 1 : 0) : v))?.[1] ?? String(v);
}
/* What a state can be set to, with the words the point has for it. */
function nsValg(p, k) {
  if (p.tt) return Object.entries(p.tt).map(([n, t]) => [Number(n), t]);
  if (p.t === 'bool') return [[1, (k && k.active_text) || T('På', 'On')], [0, (k && k.inactive_text) || T('Av', 'Off')]];
  const st = k && Array.isArray(k.state_text) ? k.state_text : [];
  return st.length ? st.map((t, i) => [i + 1, t]) : [1, 2, 3, 4].map(n => [n, String(n)]);
}
const nsKanSettes = (abs) => { const p = nnPlante().punkt[abs]; return !!p && /^(1|2|4|5|14|19):/.test(p.o || ''); };          // outputs and values, not inputs
function nsSett(abs, ved) {
  const pl = nnPlante(), p = pl.punkt[abs]; if (!p) return false;
  nsLukkSett();
  const k = pl.kilde(abs), naa = pl.verdi(abs), r = ved && ved.getBoundingClientRect ? ved.getBoundingClientRect() : null;
  const d = document.createElement('form'); d.className = 'nn-popup ns-sett'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', T('Sett verdi', 'Set a value'));
  const felt = p.t === 'num' ? `<span class="ns-tall"><input name="v" inputmode="decimal" autocomplete="off" value="${esc(naa && naa.tall !== undefined ? visTall(naa.tall) : '')}"><small>${esc((k && k.unit_symbol) || '')}</small></span>`
    : `<span class="ns-valg" role="radiogroup">${nsValg(p, k).map(([n, t]) => `<label><input type="radio" name="v" value="${n}"${naa && String(p.t === 'bool' ? (naa.bool ? 1 : 0) : naa.enum) === String(n) ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</span>`;
  d.innerHTML = `<header><span><b>${esc(abs.split('/').slice(-2).map(PX.dek).join(' '))}</b></span></header><div class="ns-inn"><p>${esc(p.b || T('Uten beskrivelse', 'No description'))}</p>${felt}
    <small class="ns-merk">${T('Prøves bare her. Ingenting skrives til anlegget.', 'Only tried here. Nothing is written to the plant.')}</small>
    <div class="ns-knapper">${NS.prov.has(abs) ? `<button type="button" class="btn" data-ns="slipp">${T('Slipp', 'Let go')}</button>` : ''}<button type="button" class="btn" data-ns="nei">${T('Avbryt', 'Cancel')}</button><button type="submit" class="btn primary">${T('Prøv', 'Try')}</button></div></div>`;
  nsPlasser(d, r);
  const f = d.querySelector('input:checked') || d.querySelector('input'); if (f) { f.focus(); if (f.select && p.t === 'num') f.select(); }
  const ferdig = (v) => { if (v === undefined) NS.prov.delete(abs); else NS.prov.set(abs, v); nsLukkSett(); nsVisProv(); };
  d.addEventListener('submit', (e) => {
    e.preventDefault();
    const x = new FormData(d).get('v'); if (p.t !== 'num') { if (x !== null) ferdig(Number(x)); return; }
    const n = lesTall(x); if (isNaN(n)) { const i = d.querySelector('input'); i.setAttribute('aria-invalid', 'true'); i.focus(); return; }
    ferdig(n);
  });
  d.addEventListener('click', (e) => { const b = e.target.closest('[data-ns]'); if (!b) return; if (b.dataset.ns === 'slipp') ferdig(undefined); else nsLukkSett(); });
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); nsLukkSett(); } });
  return true;
}
/* A small form beside what it is about, over it when there is no room below. */
function nsPlasser(d, r) {
  const midt = NN.el.querySelector('.nn-midt'), o = midt.getBoundingClientRect(); r = r || {left: o.left + 60, bottom: o.top + 90}; midt.append(d);
  d.style.left = Math.max(10, Math.min(o.width - d.offsetWidth - 10, r.left - o.left - 20)) + 'px';
  const y = r.bottom - o.top + 8; d.style.top = Math.max(10, y + d.offsetHeight > o.height - 10 ? (r.top ?? r.bottom) - o.top - d.offsetHeight - 8 : y) + 'px';
  if (!bevegelseAv()) d.animate([{opacity: 0, transform: 'translateY(-8px) scale(.97)'}, {opacity: 1, transform: 'none'}], {duration: 200, easing: 'cubic-bezier(.22,1,.36,1)'});
  NS.sett = d;
}
function nsLukkSett() { const d = NS.sett; NS.sett = null; if (d) { if (window.nabeGlatt) nabeGlatt.ut(d); else d.remove(); } }
/* The page, and the popups on it, with the values as they are now. */
async function nsVisProv() {
  if (nnSiden() && nnSiden().nnFra) nnFolg(true); else await nnSide();
  nnFot();
}

/* ------------------------------------------------------------ the menu under the right button */
const nsKopier = (t) => navigator.clipboard.writeText(t).then(() => toast(T('Kopiert: ', 'Copied: ') + t)).catch(() => toast(T('Kunne ikke kopiere', 'Could not copy'), true));
const nsOrd = (abs) => `station:|slot:${abs}`;
const nsNavn = (abs) => PX.dek(abs.split('/').pop());
/* Everything one can do with a point or a component, the way the station's own menu has it: what it opens, what it can be set to, where it is. */
function nsValgFor(abs, klikk, el) {
  const pl = nnPlante(), p = pl.punkt[abs], v = pl.visninger[abs] || [], ut = [];
  const bilde = v.map(([n, o]) => { const m = /^file:\^px\/Bygg\/[^/]+\/(.+)$/.exec(o); return [n, m && BOG.svar.bilder[m[1]] ? m[1] : '']; });
  if (klikk && klikk.art !== 'sett') ut.push({i: 'bilde', t: T('Åpne', 'Open'), hint: T('Klikk', 'Click'), k: () => nnAapne(klikk, el)});
  if (p) for (const [n, t] of [['', T('Punktbilde', 'Point page')], ['PunktbildeTrendTabell', T('Trend og tabell', 'Trend and table')], ['PunktbildeAlarm', T('Alarm', 'Alarm')], ['PunktbildeSettings', T('Innstillinger', 'Settings')]]) ut.push({i: n ? '' : 'punkt', t, k: () => nnVisStasjon(abs, n || undefined)});
  else for (const [n, side] of bilde) ut.push({i: 'bilde', t: n === 'Systembilde' ? T('Systembildet', 'The system page') : n === 'Komponentbilde' ? T('Komponentbildet', 'The component page') : n, k: () => (side ? nnGaa(side, abs) : nnVisStasjon(abs, n))});
  if (nsKanSettes(abs)) { ut.push({skille: true}); ut.push({i: 'penn', t: T('Prøv en verdi…', 'Try a value…'), k: () => nsSett(abs, el)}); if (NS.prov.has(abs)) ut.push({i: 'frigi', t: T('Slipp prøveverdien', 'Let the tried value go'), k: () => { NS.prov.delete(abs); nsVisProv(); }}); }
  ut.push({skille: true});
  if (NN.sted !== abs) ut.push({i: 'mappe', t: T('Vis i stasjonen', 'Show in the station'), k: () => nsGaa(p ? abs.slice(0, abs.lastIndexOf('/')) : abs, true, p ? abs : '')});
  const h = pl.hvor && pl.hvor(abs); if (h && h.adr) ut.push({i: 'gaa', t: T('Se punktet i NABE', 'See the point in NABE'), k: () => nsTilNabe(h)});
  ut.push({i: 'kopi', t: T('Kopier stien', 'Copy the path'), k: () => nsKopier(nsOrd(abs))});
  if (p) { const naa = pl.verdi(abs); if (naa) ut.push({i: 'kopi', t: T('Kopier verdien', 'Copy the value'), k: () => nsKopier(naa.tekst)}); }
  return ut.filter((x, i, a) => !(x.skille && (i === 0 || i === a.length - 1 || a[i - 1].skille)));
}
/* The point where NABE has it, with the row picked. */
function nsTilNabe(h) {
  sideBytte(() => { lukkBog(); gaaTilPunkt(h.adr, h.objid); });
}
/* In the editor the same button gives what the editor can do with what is taken hold of. */
function nsValgRediger() {
  const n = NN.valgt.length, ut = [];
  if (n) {
    ut.push({i: 'klipp', t: T('Klipp ut', 'Cut'), hint: 'Ctrl+X', k: () => { nsKopierDeler(); nnTaBort(); }}, {i: 'kopi', t: T('Kopier', 'Copy'), hint: 'Ctrl+C', k: nsKopierDeler});
  }
  if (NS.utklipp.length) ut.push({i: 'lim', t: NS.utklipp.length > 1 ? T(`Lim inn ${NS.utklipp.length} deler`, `Paste ${NS.utklipp.length} parts`) : T('Lim inn', 'Paste'), hint: 'Ctrl+V', k: () => nsLimInn(true)});
  if (n) {
    ut.push({i: 'dobbel', t: T('Dupliser', 'Duplicate'), hint: 'Ctrl+D', k: nnKopier}, {skille: true});
    ut.push({i: 'foran', t: T('Legg foran', 'Bring to front'), k: () => nsRekke('foran')}, {i: 'bak', t: T('Legg bak', 'Send to back'), k: () => nsRekke('bak')});
    if (n === 1 && NN.valgt[0].dataset.ord) { const abs = NN.valgt[0].dataset.ord; ut.push({skille: true}, {i: 'mappe', t: T('Vis i stasjonen', 'Show in the station'), k: () => nsGaa(nnPlante().punkt[abs] ? abs.slice(0, abs.lastIndexOf('/')) : abs)}, {i: 'kopi', t: T('Kopier stien', 'Copy the path'), k: () => nsKopier(nsOrd(abs))}); }
    ut.push({skille: true}, {i: 'slett', t: T('Ta bort', 'Remove'), hint: 'Delete', k: nnTaBort});
  } else ut.push({i: 'bilde', t: T('Merk alt', 'Select all'), hint: 'Ctrl+A', k: () => { const f = nnFlate(); NN.valgt = [...(f ? f.children : [])].filter(d => d.classList.contains('nx-del')); nnVisValg(); nnInsp(); }});
  return ut;
}
const nsRekke = (hva) => { const b = NN.el.querySelector(`.nn-insp [data-gjor="${hva}"]`); if (b) b.click(); };
function nsMeny(e) {
  if (!nnPaa()) return;
  const node = e.target.closest('[data-sted],[data-pkt]');
  if (node) { e.preventDefault(); const abs = node.dataset.pkt || node.dataset.sted; visMeny(nsNavn(abs), nsValgFor(abs, null, node), e.clientX, e.clientY); return; }
  if (!e.target.closest('.nn-scene,.nn-popup')) return;
  e.preventDefault();
  if (NN.rediger && !e.target.closest('.nn-popup')) {
    const d = nnTreff(e.target); if (d && !NN.valgt.includes(d)) { NN.valgt = [d]; nnVisValg(); nnInsp(); }
    const f = nnFlate(), r = f && f.getBoundingClientRect(), s = nnSkala(); NS.ved = r ? [(e.clientX - r.left) / s, (e.clientY - r.top) / s] : null;
    visMeny(NN.valgt.length === 1 ? nnHva(NN.valgt[0]) : NN.valgt.length ? T(`${NN.valgt.length} deler`, `${NN.valgt.length} parts`) : nnSideNavn(NN.side)[0], nsValgRediger(), e.clientX, e.clientY); return;
  }
  const kl = nnFinnKlikk(e.target); let el = kl || e.target; while (el && el !== NN.el && !(el.dataset && el.dataset.ord)) el = el.parentElement;
  const abs = (kl && kl.nxKlikk.r && kl.nxKlikk.r.abs) || (el && el !== NN.el && el.dataset.ord) || '';
  if (abs) { visMeny(nsNavn(abs), nsValgFor(abs, kl && kl.nxKlikk, kl || el), e.clientX, e.clientY); return; }
  const [navn] = nnSideNavn(NN.side);
  visMeny(navn, [{i: 'tilbake2', t: T('Tilbake', 'Back'), hint: 'Alt+←', av: !NN.hist.length, k: () => nnKnapp('tilbake')}, {i: 'fram', t: T('Fram', 'Forward'), hint: 'Alt+→', av: !NN.fram.length, k: () => nnKnapp('fram')}, {skille: true},
    {i: 'stor', t: T('Tilpass bredden', 'Fit the width'), hint: 'Ctrl+0', k: () => { NN.zoom = 'bredde'; nnMaal(); }}, {i: 'penn', t: T('Rediger bildet', 'Edit the page'), k: () => nnKnapp('rediger')}, {i: 'kopi', t: T('Kopier filnavnet', 'Copy the file name'), k: () => nsKopier(`^${BOG.svar.mappe}/${NN.side}`)},
    ...(NS.prov.size ? [{skille: true}, {i: 'frigi', t: T(`Slipp ${NS.prov.size} ${NS.prov.size === 1 ? 'prøveverdi' : 'prøveverdier'}`, `Let go of ${NS.prov.size} tried ${NS.prov.size === 1 ? 'value' : 'values'}`), k: () => { NS.prov.clear(); nsVisProv(); }}] : [])], e.clientX, e.clientY);
}

/* ------------------------------------------------------------ cut and copied, also from one page to another */
function nsKopierDeler() {
  if (!NN.valgt.length) return;
  NS.utklipp = NN.valgt.map(d => new XMLSerializer().serializeToString(d.nxEl)); NS.fraSide = NN.side; NS.ganger = 0;
  toast(NS.utklipp.length === 1 ? T('Kopiert. Lim inn her eller på et annet bilde.', 'Copied. Paste here or on another page.') : T(`${NS.utklipp.length} deler kopiert`, `${NS.utklipp.length} parts copied`));
}
/* Lands where the menu was asked for, or a little beside where it came from; on another page in the same place as on the first. */
function nsLimInn(her) {
  if (!NS.utklipp.length) return;
  if (!her) NS.ved = null;
  nnHusk();
  const deler = NS.utklipp.map(x => PX.parse(x).documentElement), l = nnEndr(NN.side).slice(), nye = [];
  const plass = deler.map(e => (e.hasAttribute('layout') ? PX.tall(e.getAttribute('layout')) : PX.tall(e.getAttribute('geom'))).slice(0, 2));
  let dx, dy;
  if (NS.ved) { dx = nnRund(NS.ved[0] - Math.min(...plass.map(q => q[0]))); dy = nnRund(NS.ved[1] - Math.min(...plass.map(q => q[1]))); }
  else { NS.ganger = (NS.ganger || 0) + 1; dx = dy = NS.fraSide === NN.side ? 20 * NS.ganger : 0; }
  NS.ved = null;
  for (const e of deler) { for (const [k, v] of Object.entries(nnFlyttet(e, dx, dy))) e.setAttribute(k, v); const id = nnNyId(); nye.push('ny:' + id); l.push({ny: id, lerret: 'tegning', xml: new XMLSerializer().serializeToString(e)}); }
  nnSettEndr(NN.side, l); NN.velgEtter = nye; nnHentSide();
}

/* ------------------------------------------------------------ the station itself: folders and points */
/* Who lies in whom, worked out once for each reading of the plant. */
function nsBarn(abs) {
  const pl = nnPlante();
  if (NS.barnFor !== pl) {
    const m = new Map(), inn = (far, x, slag) => { let b = m.get(far); if (!b) m.set(far, b = {mapper: [], punkt: [], ur: []}); b[slag].push(x); };
    for (const x of pl.mapper) { const i = x.lastIndexOf('/'); if (i > 0) inn(x.slice(0, i), x, 'mapper'); }
    for (const x in pl.punkt) inn(x.slice(0, x.lastIndexOf('/')), x, 'punkt');
    for (const x of pl.urer) inn(x.slice(0, x.lastIndexOf('/')), x, 'ur');
    const cmp = new Intl.Collator('nb', {numeric: true}).compare;
    for (const b of m.values()) { b.mapper.sort((a, c) => cmp(nsNavn(a), nsNavn(c))); b.punkt.sort((a, c) => cmp(nsNavn(a), nsNavn(c))); b.ur.sort((a, c) => cmp(nsNavn(a), nsNavn(c))); }
    NS.barnFor = pl; NS.barn = m; NS.antall = new Map();
  }
  return NS.barn.get(abs) || {mapper: [], punkt: [], ur: []};
}
function nsAntall(abs) { nsBarn(abs); if (!NS.antall.has(abs)) { const b = NS.barn.get(abs); NS.antall.set(abs, b ? b.punkt.length + b.mapper.reduce((s, x) => s + nsAntall(x), 0) : 0); } return NS.antall.get(abs); }
/* What kind of thing a folder is, in the station's own words. */
function nsSlag(abs) {
  const n = abs.split('/').length, siste = abs.split('/').pop();
  if (abs === '/Drivers') return 'DriverContainer';
  if (/Network$/.test(siste) && n <= 4) return siste;
  if (siste === 'points') return 'BacnetPointDeviceExt';
  if (siste === 'schedules') return 'BacnetScheduleDeviceExt';
  if (nnPlante().mapper.has(abs + '/points')) return 'BacnetDevice';
  return 'PointFolder';
}
const NS_KORT = {0: 'AI', 1: 'AO', 2: 'AV', 3: 'BI', 4: 'BO', 5: 'BV', 13: 'MSI', 14: 'MSO', 19: 'MSV'}, nsObjekt = (p) => { const [t, i] = String(p.o || '').split(':'); return i === undefined ? '' : `${NS_KORT[t] || t} ${i}`; };
const nsPunktSlag = (p) => { const k = {num: 'Numeric', bool: 'Boolean', enum: 'Enum'}[p.t] || ''; return k + (/^(1|2|4|5|14|19):/.test(p.o || '') ? 'Writable' : 'Point'); };
const nsIkon = (abs) => { const s = nsSlag(abs); return s === 'BacnetDevice' ? 'enhet' : nnPlante().visninger[abs] ? 'blokk' : 'mappe'; };
/* How much a folder holds, in words. */
const nsHvorMye = (abs) => { const n = nsBarn(abs).ur.length; return n ? T(`${n} tidsprogram`, `${n} ${n === 1 ? 'schedule' : 'schedules'}`) : T(`${nsAntall(abs)} punkter`, `${nsAntall(abs)} points`); };
function nsTre() {
  const pl = nnPlante(), ut = [], tre = NN.el.querySelector('.nn-tre');
  if (!pl) { settRolig(tre, `<p class="nn-tomt">${T('Leser anlegget…', 'Reading the plant…')}</p>`); return; }
  const node = (x, d, punkt) => { const oppe = NS.aapne.has(x), b = punkt ? null : nsBarn(x), kan = b && (b.mapper.length || b.punkt.length || b.ur.length);
    return `<div class="ns-node${x === NN.sted ? ' sel' : ''}${punkt ? ' pkt' : ''}" style="--d:${d}" data-nokkel="${esc(x)}" role="treeitem"${kan ? ` aria-expanded="${oppe}"` : ''}>${kan ? `<button type="button" class="ns-pil" data-brett="${esc(x)}" tabindex="-1" aria-label="${T('Brett ut', 'Unfold')}"></button>` : '<i class="ns-luft"></i>'}<button type="button" class="ns-navn" ${punkt ? 'data-pkt' : 'data-sted'}="${esc(x)}">${pl.ur(x) ? KLOKKE_IKON : strek(punkt ? 'punkt' : nsIkon(x))}<span>${esc(nsNavn(x))}</span></button></div>`; };
  if (NN.sok) {
    const treff = []; for (const x of pl.mapper) if (nsNavn(x).toLowerCase().includes(NN.sok)) treff.push([x, 0]); for (const x in pl.punkt) if (`${nsNavn(x)} ${pl.punkt[x].b || ''} ${pl.punkt[x].nm || ''}`.toLowerCase().includes(NN.sok)) treff.push([x, 1]);
    for (const x of pl.urer) { const u = pl.ur(x); if (`${u.navn} ${u.p && u.p.description || ''}`.toLowerCase().includes(NN.sok)) treff.push([x, 1]); }
    for (const [x, p] of treff.slice(0, 120)) ut.push(node(x, 0, p).replace('</span>', `</span><small>${esc(x.split('/').slice(-4, -1).map(PX.dek).join(' / '))}</small>`));
    settRolig(tre, ut.join('') || `<p class="nn-tomt">${T('Ingenting i stasjonen heter det', 'Nothing in the station is called that')}</p>`); return;
  }
  const gaa = (x, d) => { ut.push(node(x, d, false)); if (!NS.aapne.has(x)) return; const b = nsBarn(x); b.mapper.forEach(y => gaa(y, d + 1)); [...b.ur, ...b.punkt].forEach(y => ut.push(node(y, d + 1, true))); };
  gaa('/Drivers', 0);
  settRolig(tre, ut.join(''));
}
/* Going to a place in the station: the tree opens down to it, and the middle shows what lies there. */
function nsGaa(abs, husk = true, merk = '') {
  const pl = nnPlante(); if (!pl || !pl.mapper.has(abs)) return;
  if (husk) { NN.hist.push([NN.side, NN.base, NN.sted]); NN.fram = []; }
  NN.sted = abs; NN.tre = 'stasjon'; NN.rediger = false; NN.valgt = []; NS.merk = merk; nnLukkPopup(0); nsLukkSett();
  for (let x = abs; x.lastIndexOf('/') > 0; x = x.slice(0, x.lastIndexOf('/'))) NS.aapne.add(x);
  NN.el.classList.add('nn-stasjon');
  nnTre(); nnSide(true);
  const s = NN.el.querySelector('.ns-node.sel'); if (s) s.scrollIntoView({block: 'nearest'});
}
/* The sheet of a place: what lies there, with the values, and the pages it is shown on. */
/* Whether a point warns and is logged, said where it stands and chosen there. NABO's row is the one that keeps it, so the list there says the same. */
const nsRad = (abs) => { const h = nnPlante().hvor(abs); return h && h.adr ? naboResultat().rader.find(x => x.kilde && x.kilde.fil === h.adr && x.objid === h.objid) || null : null; };
const nsAlarmOrd = (p) => (p.al ? T(`Klasse ${p.al}`, `Class ${p.al}`) : ''), nsLoggOrd = (p) => (!p.lo ? '' : p.lo === 'skifte' ? T('Ved skifte', 'On change') : +p.lo % 60 ? `${p.lo} s` : `${p.lo / 60} min`);
function nsVelgRad(abs, felt, anker) {
  const x = nsRad(abs), p = nnPlante().punkt[abs]; if (!x || !p) return;
  const sett = (v) => { settRett([[x.key, felt, v], ...(v === 0 ? [[x.key, 'grense', undefined]] : [])]); NS.merk = abs; bogForhand(naboResultatVist(), true); };
  const tall = p.t === 'num', selv = window.nabeAlarmvei ? window.nabeAlarmvei.melder(x.kilde.fil, x.objid) : null;
  if (felt === 'klasse') aapneValg(anker, [[0, T('Ingen alarm', 'No alarm')], ...[1, 2, 3, 4].map(n => [n, T(`Klasse ${n}`, `Class ${n}`)]), ...(tall && +p.al ? [['g', T('Grenser', 'Limits')]] : [])], +p.al || 0, (v) => { const r = anker.getBoundingClientRect(); if (v !== 'g') sett(v); if (v === 'g' || (v && tall && selv === false && !+p.al)) nsGrenser(abs, x.key, selv, r); });
  else aapneValg(anker, [[false, T('Ingen logg', 'No history')], [true, T('Logges', 'Has a history')]], !!p.lo, sett);
}
/* When a measurement is to warn: over this, or under that. */
function nsGrenser(abs, key, selv, ved) {
  const x = radFor(key), pl = nnPlante(), p = pl.punkt[abs]; if (!x || !p) return;
  nsLukkSett();
  const e = (pl.kilde(abs) || {}).unit_symbol || '', [lav, hoy] = String(x.rett.grense || p.gr || bogVidde(x)).split('|'), vis = (v) => (v === '' || v === undefined ? '' : visTall(+v));
  const d = document.createElement('form'); d.className = 'nn-popup ns-sett'; d.noValidate = true; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', T('Når skal den varsle', 'When is it to warn'));
  d.innerHTML = `<header><span><b>${esc(abs.split('/').slice(-2).map(PX.dek).join(' '))}</b></span></header><div class="ns-inn"><p>${selv === true ? T('Undersentralen melder alarm selv. Med grenser her går stasjonen etter dem i stedet.', 'The controller reports the alarm itself. With limits here the station goes by them instead.') : T('Undersentralen sier ikke fra om denne, så stasjonen gjør det selv.', 'The controller says nothing about this one, so the station does it itself.')}</p>
    <div class="ns-to"><label>${T('Varsle under', 'Warn below')}<span class="ns-tall"><input name="lav" inputmode="decimal" autocomplete="off" value="${esc(vis(lav))}"><small>${esc(e)}</small></span></label><label>${T('Varsle over', 'Warn above')}<span class="ns-tall"><input name="hoy" inputmode="decimal" autocomplete="off" value="${esc(vis(hoy))}"><small>${esc(e)}</small></span></label></div>
    <div class="ns-knapper">${x.rett.grense ? `<button type="button" class="btn" data-ns="slipp">${selv === true ? T('Uten grenser', 'No limits') : T('Vanlige grenser', 'The usual limits')}</button>` : ''}<button type="button" class="btn" data-ns="nei">${T('Avbryt', 'Cancel')}</button><button type="submit" class="btn primary">${T('Bruk', 'Use')}</button></div></div>`;
  nsPlasser(d, ved); const f = d.querySelector('input'); f.focus(); f.select();
  const ferdig = (v) => { nsLukkSett(); if (v === (x.rett.grense || undefined)) return; settRett([[key, 'grense', v]]); NS.merk = abs; bogForhand(naboResultatVist(), true); };
  d.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const l = [...d.querySelectorAll('input')].map(i => [i, i.value.trim() === '' ? '' : lesTall(i.value)]), feil = l.find(([, n]) => n !== '' && isNaN(n)) || (l.every(([, n]) => n === '') ? l[0] : null) || (l[0][1] !== '' && l[1][1] !== '' && l[0][1] >= l[1][1] ? l[1] : null);
    l.forEach(([i]) => i.removeAttribute('aria-invalid')); if (feil) { feil[0].setAttribute('aria-invalid', 'true'); feil[0].focus(); feil[0].select(); return; }
    ferdig(`${l[0][1]}|${l[1][1]}`);
  });
  d.addEventListener('click', (ev) => { const b = ev.target.closest('[data-ns]'); if (!b) return; if (b.dataset.ns === 'slipp') ferdig(undefined); else nsLukkSett(); });
  d.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); nsLukkSett(); } });
}
/* What is said about the alarm of a point when the hand rests on it. */
function nsAlarmTips(p, k) {
  const e = (k && k.unit_symbol) || '', [lav, hoy] = p.gr.split('|'), t = (v) => `${visTall(+v)} ${e}`.trim();
  return !p.gr ? '' : lav && hoy ? T(`Varsler under ${t(lav)} og over ${t(hoy)}`, `Warns below ${t(lav)} and above ${t(hoy)}`) : lav ? T(`Varsler under ${t(lav)}`, `Warns below ${t(lav)}`) : T(`Varsler over ${t(hoy)}`, `Warns above ${t(hoy)}`);
}
function nsArk() {
  const pl = nnPlante(), abs = NN.sted, b = nsBarn(abs), d = document.createElement('div'), v = pl.visninger[abs] || [], sted = pl.steder[abs] || {};
  d.className = 'ns-ark';
  const sider = v.map(([n, o]) => { const m = /^file:\^px\/Bygg\/[^/]+\/(.+)$/.exec(o); return [n, m && BOG.svar.bilder[m[1]] ? m[1] : '']; });
  d.innerHTML = `<header>${strek(nsIkon(abs))}<div><h2>${esc(nsNavn(abs))}</h2><p>${esc(nsSlag(abs))}${sted.Betjener ? `, ${T('betjener', 'serves')} ${esc(sted.Betjener)}` : ''}${b.punkt.length || b.mapper.length || b.ur.length ? `, ${nsHvorMye(abs)}` : ''}</p></div>
      <span>${sider.map(([n, s], i) => `<button type="button" class="btn${i ? '' : ' primary'}" data-nsside="${esc(s)}" data-nsvis="${esc(n)}">${n === 'Systembilde' ? T('Systembildet', 'System page') : n === 'Komponentbilde' ? T('Komponentbildet', 'Component page') : esc(n)}</button>`).join('')}</span></header>
    ${b.mapper.length ? `<div class="ns-mapper">${b.mapper.map(x => `<button type="button" data-sted="${esc(x)}">${strek(nsIkon(x))}<b>${esc(nsNavn(x))}</b><small>${nsHvorMye(x)}</small></button>`).join('')}</div>` : ''}
    ${b.punkt.length ? `<table class="ns-tab ns-pkt"><thead><tr><th>${T('Navn', 'Name')}</th><th>${T('Beskrivelse', 'Description')}</th><th>${T('Type', 'Type')}</th><th>BACnet</th><th>${T('Alarm', 'Alarm')}</th><th>${T('Logg', 'History')}</th><th>${T('Verdi', 'Value')}</th></tr></thead><tbody>${b.punkt.map(x => { const p = pl.punkt[x], w = pl.verdi(x), h = pl.hvor(x), kan = !!(h && h.adr);
      const celle = (felt, ord, hvem) => { const t = [felt === 'klasse' && ord ? nsAlarmTips(p, pl.kilde(x)) : '', ord && p.selv.includes(hvem) ? T('Satt av NABU, etter hva punktet er', 'Set by NABU, by what the point is') : ''].filter(Boolean).join('. '); return kan ? `<td class="ns-velg"><button type="button"${ord ? '' : ' class="tom"'} data-nsrad="${felt}" data-abs="${esc(x)}"${t ? ` title="${t}"` : ''}>${ord || T('Ingen', 'None')}</button></td>` : `<td>${ord}</td>`; }; return `<tr data-pkt="${esc(x)}" tabindex="0"${x === NS.merk ? ' class="merk"' : ''}><td><b>${esc(nsNavn(x))}</b></td><td>${esc(p.b || '')}</td><td>${nsPunktSlag(p)}</td><td>${esc(nsObjekt(p))}</td>${celle('klasse', nsAlarmOrd(p), 'a')}${celle('trend', nsLoggOrd(p), 'l')}<td${w && w.prov ? ' class="prov"' : ''}>${esc(w ? w.tekst : '–')}</td></tr>`; }).join('')}</tbody></table>` : ''}
    ${b.ur.length ? `<table class="ns-tab ns-urtab"><thead><tr><th>${T('Navn', 'Name')}</th>${b.ur.some(x => (pl.ur(x).p || {}).description) ? `<th>${T('Beskrivelse', 'Description')}</th>` : ''}<th>${T('Styrer', 'Runs')}</th><th>${T('Nå', 'Now')}</th></tr></thead><tbody>${b.ur.map(x => { const u = pl.ur(x), n = u.p && urNaaTekst(u.p); return `<tr data-pkt="${esc(x)}" tabindex="0"${x === NS.merk ? ' class="merk"' : ''}><td><b>${esc(u.navn)}</b></td>${b.ur.some(y => (pl.ur(y).p || {}).description) ? `<td>${esc(u.p && u.p.description || '')}</td>` : ''}<td>${esc(u.sys.split(' ')[0])}</td><td>${esc(n ? `${n.ord} ${n.til}` : '–')}</td></tr>`; }).join('')}</tbody></table>
      <p class="nn-tips">${T('Tidsprogrammene er ikke med i bog-fila. Kjør Discover her og legg dem til med navnet de har, så er sidene alt koblet til dem.', 'The schedules are not in the bog file. Run Discover here and add them with the names they have, and the pages are already tied to them.')}</p>` : ''}
    ${!b.mapper.length && !b.punkt.length && !b.ur.length ? `<p class="nn-tomt">${T('Mappa er tom.', 'The folder is empty.')}</p>` : ''}`;
  return d;
}
function nsKlikk(e) {
  const br = e.target.closest('[data-brett]');
  if (br) { const x = br.dataset.brett; NS.aapne.has(x) ? NS.aapne.delete(x) : NS.aapne.add(x); nsTre(); nnTreStopp(); nsNyeInn(x); return true; }
  const v = e.target.closest('[data-nntre]');
  if (v) { nsVelgTre(v.dataset.nntre); return true; }
  const side = e.target.closest('[data-nsside]');
  if (side) { if (side.dataset.nsside) nnGaa(side.dataset.nsside, NN.sted); else nnVisStasjon(NN.sted, side.dataset.nsvis); return true; }
  const s = e.target.closest('[data-sted]');
  if (s) { const x = s.dataset.sted; if (s.classList.contains('ns-navn') && x === NN.sted && NS.aapne.has(x)) { NS.aapne.delete(x); nsTre(); nnTreStopp(); } else { const ny = !NS.aapne.has(x); nsGaa(x); if (ny) nsNyeInn(x); } return true; }
  const vr = e.target.closest('[data-nsrad]'); if (vr) { nsVelgRad(vr.dataset.abs, vr.dataset.nsrad, vr); return true; }
  const p = e.target.closest('[data-pkt]');
  if (p) { nnVisStasjon(p.dataset.pkt); return true; }
  const sm = e.target.closest('[data-smule]'); if (sm) { nsGaa(sm.dataset.smule); return true; }
  return false;
}
/* What a folder held comes out under it, one after the other. */
function nsNyeInn(x) {
  if (!NS.aapne.has(x) || !window.nabeGlatt) return;
  nabeGlatt.bygg([...NN.el.querySelectorAll('.nn-tre .ns-node')].filter(n => n.dataset.nokkel.startsWith(x + '/')).slice(0, 24), 0, 9);
}
function nsVelgTre(hva) {
  if ((NN.tre || 'bilder') === hva) return;
  NN.tre = hva; NN.el.classList.toggle('nn-stasjon', hva === 'stasjon');
  if (hva === 'stasjon') { const b = BOG.svar.bilder[NN.side], abs = NN.sisteSted || (NN.base && nnPlante().mapper.has(NN.base) ? NN.base : b && nnPlante().mapper.has(b.base || '') ? b.base : '/Drivers/BacnetNetwork'); nsGaa(nnPlante().mapper.has(abs) ? abs : '/Drivers'); }
  else { NN.sisteSted = NN.sted; NN.hist.push([NN.side, NN.base, NN.sted]); NN.fram = []; NN.sted = ''; nnTre(); nnSide(true); }
  if (window.nabeGlatt) nabeGlatt.bygg([...NN.el.querySelectorAll('.nn-tre .ns-node,.nn-tre .nn-treside')].slice(0, 26), 0, 9);
}
/* The path of the place, each part of it a way back up. */
function nsSti() {
  const d = NN.sted.split('/').filter(Boolean); let x = '';
  return `<span class="ns-smuler">${d.map((n, i) => { x += '/' + n; return i === d.length - 1 ? `<b>${esc(PX.dek(n))}</b>` : `<button type="button" data-smule="${esc(x)}">${esc(PX.dek(n))}</button>`; }).join('<i aria-hidden="true">/</i>')}</span>`;
}
function nsInspHtml() {
  const abs = NN.sted, pl = nnPlante(), b = nsBarn(abs), arter = {}; let skriv = 0;
  const tell = (x) => { const y = nsBarn(x); y.punkt.forEach(q => { const k = pl.punkt[q].t; arter[k] = (arter[k] || 0) + 1; if (nsKanSettes(q)) skriv++; }); y.mapper.forEach(tell); }; tell(abs);
  const rad = (n, t) => (n ? `<p><b>${n}</b> ${t}</p>` : '');
  return `<div class="nn-hode"><small>${esc(nsSlag(abs))}</small><b>${esc(nsNavn(abs))}</b><code>${esc(nsOrd(abs))}</code></div>
    <section class="ns-tall-liste">${rad(b.mapper.length, T('mapper', 'folders'))}${rad(b.ur.length, T('tidsprogram', b.ur.length === 1 ? 'schedule' : 'schedules'))}${rad(nsAntall(abs), T('punkter', 'points'))}${rad(arter.num, T('med tall', 'numeric'))}${rad(arter.bool, T('av og på', 'on and off'))}${rad(arter.enum, T('med trinn', 'with steps'))}${rad(skriv, T('kan settes i stasjonen', 'can be set in the station'))}</section>
    <section><p class="nn-tips">${T('Slik ligger punktene når bog-fila er lagt inn. Høyreklikk på en mappe eller et punkt for det du kan gjøre med det.', 'This is how the points lie when the bog file is in. Right-click a folder or a point for what you can do with it.')}</p></section>`;
}

/* ------------------------------------------------------------ writing on the page itself, and the parts of it as a list */
/* A text is written where it stands, in the size it has. What comes from the plant is not text, and is left alone. */
function nsSkrivHer(d) {
  const e = d && d.nxEl; if (!e || !/^(Label|BoundLabel)$/.test(e.tagName) || !e.hasAttribute('text') || e.querySelector('ObjectToString')) return false;
  const st = getComputedStyle(d), f = document.createElement('input'), [x, y, w, h] = nnBoks(d);
  f.className = 'ns-skriv'; f.value = e.getAttribute('text') || ''; f.spellcheck = false; f.setAttribute('aria-label', T('Teksten', 'The text'));
  Object.assign(f.style, {left: x + 'px', top: y + 'px', width: Math.max(w, 60) + 'px', height: h + 'px', font: st.font, color: st.color, textAlign: {left: 'left', right: 'right'}[e.getAttribute('halign')] || 'center'});
  d.parentNode.append(f); d.style.visibility = 'hidden'; f.focus(); f.select();
  let ferdig = false;
  const slutt = (ta) => { if (ferdig) return; ferdig = true; const v = f.value; f.remove(); d.style.visibility = ''; if (ta && v !== e.getAttribute('text')) { NN.valgt = [d]; nnSett({text: v}); } NN.el.querySelector('.nn-scene').focus({preventScroll: true}); };
  f.addEventListener('keydown', (k) => { k.stopPropagation(); if (k.key === 'Enter') slutt(true); else if (k.key === 'Escape') slutt(false); });
  f.addEventListener('blur', () => slutt(true)); f.addEventListener('pointerdown', (k) => k.stopPropagation());
  return true;
}
/* Everything on the drawing, in the order it lies: the way to what is small, hidden behind something, or outside the paper. */
function nsDeler() {
  const f = NN.px && nnFlate(); if (!f) return '';
  const l = [...f.children].filter(d => d.classList.contains('nx-del') && d.nxKey);
  return `<section class="ns-deler"><h4>${T('Delene på bildet', 'The parts on the page')} <em>${l.length}</em></h4><div>${l.map(d => { const sti = nnSti(d), n = sti.slice(-1)[0] || d.nxEl.getAttribute('text') || ''; return `<button type="button" data-nsdel="${esc(d.nxKey)}"><span>${esc(nnHva(d))}</span>${n ? `<small>${esc(n)}</small>` : ''}</button>`; }).join('')}</div></section>`;
}
const nsDelFor = (k) => NN.px && [...NN.px.querySelectorAll('.nx-del')].find(d => d.nxKey === k);
document.addEventListener('click', (e) => {
  const k = e.target.closest && e.target.closest('[data-nsdel]'); if (!k) return;
  const d = nsDelFor(k.dataset.nsdel); if (!d) return;
  e.stopPropagation(); NN.valgt = e.ctrlKey || e.shiftKey ? [...new Set([...NN.valgt, d])] : [d]; nnVisValg(); nnInsp();
  const r = d.getBoundingClientRect(), sc = NN.el.querySelector('.nn-scene'), q = sc.getBoundingClientRect(); if (r.top < q.top || r.bottom > q.bottom || r.left < q.left || r.right > q.right) d.scrollIntoView({block: 'center', inline: 'center', behavior: bevegelseAv() ? 'auto' : 'smooth'});
}, true);
document.addEventListener('pointerover', (e) => {
  const k = e.target.closest && e.target.closest('[data-nsdel]'); if (!NN.el) return;
  NN.el.querySelectorAll('.ns-pekt').forEach(x => x.classList.remove('ns-pekt'));
  const d = k && nsDelFor(k.dataset.nsdel); if (d) d.classList.add('ns-pekt');
});
/* While the plant is read NABU draws: a system comes up line by line, and starts again. */
const NS_TEGNER = `<svg class="ns-tegner" viewBox="0 0 260 132" aria-hidden="true"><g><path pathLength="1" class="t" d="M8 104H252"/><path pathLength="1" class="r" d="M252 118H8"/>${[52, 128, 204].map((x, i) => `<path pathLength="1" class="t" style="--i:${i + 1}" d="M${x} 104V24"/><path pathLength="1" class="r" style="--i:${i + 1}" d="M${x + 18} 24V118"/><circle pathLength="1" class="k" style="--i:${i + 2}" cx="${x}" cy="66" r="9"/><path pathLength="1" class="k" style="--i:${i + 3}" d="M${x + 11} 50l14 8v-8l-14 8z"/>`).join('')}</g></svg>`;
