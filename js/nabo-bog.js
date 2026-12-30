/* NABU, Not Another Bog Utility: the third page, beside NABE and NABO.
   It reads the plant NABO holds and makes the delivery: a .bog with the points, and the pictures that go with it.
   The page asks only what the plant makes relevant, and starts from the standard. It sits behind a code that
   the server checks; the browser holds a token for the session, never the code. Nothing here writes to a plant. */
'use strict';

const BOG_STD = {nettverk: 'BacnetNetwork', samlemappe: '', bygg: '', enheter: 'kjente', skrivbare: 'alle',
  logg: 'trend', loggIntervall: 300, loggDigital: 'skifte', loggKapasitet: 210240, loggPrefiks: '', alarm: 'merket', alarmAnalog: 'meldt',
  alarmLav: -40, alarmHoy: 100, alarmForsinkelse: 5, alarmTilbake: 1, alarmKlasseMal: '{bygg}_Pri_{n}', enhetsId: true, profil: true, prefiks: 'auto', punktvisninger: 'behov',
  standard: true, slotNavn: 'modul', oppsett: 'modul', energi: 'samlet', modul: true, lagBog: true, alarmklasser: true,
  bilder: {hjem: true, ventilasjon: true, varme: true, topologi: true, teknisk: true, rom: true, spjeld: true, custom: false, resten: true},
  slotOverstyr: {}, sys: {}, endringer: {}, svar: {}, forsyning: {}};
const BOG = {
  token: '', profil: false, svar: null, reserve: [], leser: null, fasit: null, melding: '', bygger: false, tid: 0, neste: 0, fane: 'klar', enhetKilde: [],
  vindu: Math.random().toString(36).slice(2), nr: 0, nede: false,                     // this window, the number of its last question, and whether something is held in the hand
  valg: Object.assign({}, BOG_STD, (() => { try { return JSON.parse(localStorage.getItem('nabe_nabu_valg') || '{}'); } catch { return {}; } })()),
};
BOG.valg.bilder = Object.assign({}, BOG_STD.bilder, BOG.valg.bilder);
if ((BOG.valg.utgave || 0) < 3) { Object.assign(BOG.valg.bilder, {custom: false, topologi: true, teknisk: true}); BOG.valg.utgave = 3; }      // the lists show what those tables did
if (BOG.valg.utgave < 4) { Object.assign(BOG.valg.bilder, {ventilasjon: true, varme: true}); BOG.valg.utgave = 4; }      // turned off by a plant that had none, and stayed off for the next one
if (BOG.valg.utgave < 5) { if (BOG.valg.alarmAnalog === 'hopp') BOG.valg.alarmAnalog = 'meldt'; BOG.valg.utgave = 5; }      // a measurement had no alarm until somebody asked for limits: now the controller's own is followed
if (BOG.valg.utgave < 6) { BOG.valg.modul = true; BOG.valg.utgave = 6; }      // the switch for the module's symbols is gone: the pages are made from the templates, and it did nothing there
try { BOG.token = sessionStorage.getItem('nabo_bog_token') || ''; } catch { /* private window */ }

const bogLagreValg = () => { try { localStorage.setItem('nabe_nabu_valg', JSON.stringify(BOG.valg)); } catch { /* full */ } };
/* What was chosen for one plant stays with that plant: the picture of the building, the names, the answers, what was moved on
   a page. A plant is known by its controllers. Coming to another one, the last one's choices are put away, and are
   there again when it is read the next time. How files are written (alarms, histories, names) is the same for all. */
const BOG_ANLEGG = ['bygg', 'adresse', 'byggbilde', 'byggmaal', 'sys', 'svar', 'endringer', 'forsyning', 'slotOverstyr', 'enhet', 'romnavn', 'henger', 'linje', 'egne', 'energiForm', 'romsystem', 'prefiks', 'samlemappe',
  'oppsett', 'oppsettValgt', 'energi', 'energiValgt', 'stokker', 'kursNavn', 'kursStokk', 'kursAvstand', 'romBoks', 'bare', 'bilder', 'fasit', 'statsbygg', 'ventiler', 'batterier', 'byttOrd'];
const bogLager = (n) => { try { const x = JSON.parse(localStorage.getItem(n) || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
const ANL = {aktiv: bogLager('nabe_nabu_enheter'), lager: bogLager('nabe_nabu_anlegg')};
function bogLagreAnlegg() {
  try { localStorage.setItem('nabe_nabu_enheter', JSON.stringify(ANL.aktiv)); } catch { /* full */ }
  while (true) {                                   // the pictures of buildings are big: the oldest plant goes first when the browser is full
    try { localStorage.setItem('nabe_nabu_anlegg', JSON.stringify(ANL.lager)); return; } catch { if (!ANL.lager.length) return; ANL.lager.pop(); }
  }
}
function bogSkiftAnlegg(navn) {
  const ny = [...new Set(navn.filter(Boolean))], felles = (l) => l.some(n => ny.includes(n));
  if (!ny.length) return false;
  if (!ANL.aktiv.length || felles(ANL.aktiv)) {
    const alle = [...new Set([...ANL.aktiv, ...ny])];
    if (alle.length !== ANL.aktiv.length) { ANL.aktiv = alle; bogLagreAnlegg(); }
    return false;
  }
  const gammel = {enheter: ANL.aktiv, valg: {}};
  for (const k of BOG_ANLEGG) { if (k in BOG.valg) gammel.valg[k] = BOG.valg[k]; delete BOG.valg[k]; if (k in BOG_STD) BOG.valg[k] = structuredClone(BOG_STD[k]); }
  if (typeof PLAN !== 'undefined') Object.assign(PLAN, {planer: [], aktiv: 0, angre: [], klipp: null, zoom: 1, hentet: ''});          // they are kept, and fetched again with the plant
  const i = ANL.lager.findIndex(x => Array.isArray(x.enheter) && felles(x.enheter)), funnet = i < 0 ? null : ANL.lager.splice(i, 1)[0];
  if (funnet) {
    Object.assign(BOG.valg, funnet.valg); BOG.valg.bilder = Object.assign({}, BOG_STD.bilder, BOG.valg.bilder);
  }
  if (BOG.fasit) { BOG.fasit = null; api('/api/nabo/bog/fasit', {token: BOG.token, data: ''}).catch(() => {}); }
  BOG.valg.fasit = false;
  ANL.lager = [gammel, ...ANL.lager].slice(0, 12);
  ANL.aktiv = [...new Set([...(funnet ? funnet.enheter : []), ...ny])];
  BOG.skift = (BOG.skift || 0) + 1;                  // what was asked for before this belongs to the last plant
  if (typeof RT !== 'undefined') { RT.svar = null; RT.feil = ''; RT.av.clear(); }
  BOG.svar = null; if (typeof NN !== 'undefined') Object.assign(NN, {side: '', base: '', hist: [], fram: [], valgt: [], angre: [], gjenta: [], popup: [], spm: 0});
  bogLagreValg(); bogLagreAnlegg();
  toast(funnet ? T('Valgene du gjorde for dette anlegget er hentet fram igjen.', 'The choices you made for this plant are back.') : T('Nytt anlegg. Valgene for det forrige er tatt vare på.', 'A new plant. The choices for the last one are kept.'));
  return true;
}
const bogStatus = async () => { try { return await api('/api/nabo/bog/status', {token: BOG.token}); } catch { return {}; } };
/* Every question NABU has for the server goes through here. A key lasts a day's work, and two hours without a hand on it. When it has run out the door
   closes where that is noticed: before, one part after another stayed away and nothing was said. */
async function bogSpor(sti, kropp) {
  const d = await api('/api/nabo/bog/' + sti, Object.assign({}, kropp, {token: BOG.token, vindu: BOG.vindu}));
  if (d && d.error === 'laast' && BOG.token) bogStengSeg();
  return d;
}
function bogStengSeg() {
  nnLukkPopup(0); bogGlem();
  BOG.melding = T('NABU låste seg selv. Skriv koden, så er alt der du slapp.', 'NABU locked himself. Enter the code, and everything is where you left it.');
  $('bogFaner')?.replaceChildren(); tegnBogSide();
}
/* What stands open on a screen is not for whoever walks by. A hand on the page is use, also when it asks the server for nothing. */
(() => {
  const HVILE = 2 * 3600e3, MELD = 10 * 60e3; let brukt = Date.now(), meldt = brukt;
  for (const h of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(h, () => { if (bogOppe()) brukt = Date.now(); }, {capture: true, passive: true});
  setInterval(() => {
    const naa = Date.now();
    if (!BOG.token) { brukt = meldt = naa; return; }
    if (naa - brukt > HVILE) { api('/api/nabo/bog/laasigjen', {token: BOG.token}).catch(() => {}); bogStengSeg(); }
    else if (brukt > meldt && naa - meldt > MELD) { meldt = naa; bogStatus().then(d => { if (d.apen === false && BOG.token) bogStengSeg(); }); }
  }, 30e3);
})();
const bogGlem = () => { BOG.token = ''; BOG.svar = null; try { sessionStorage.removeItem('nabo_bog_token'); } catch { /* */ } };

/* ------------------------------------------------------------ the page and its tab */
const bogOppe = () => document.body.classList.contains('side-bog');
/* NABU: the youngest. A box with a face: lid, tape, two square eyes, little feet. He packs what NABO tags. */
const NABU_SVG = `<svg class="nabu-fig" viewBox="0 0 32 32" aria-hidden="true">
  <g class="nabu-hode">
    <path class="nabu-kropp" d="M6.4 12.6h19.2v10.2a3 3 0 0 1-3 3H9.4a3 3 0 0 1-3-3z"/>
    <g class="nabu-lokk"><rect class="nabu-lokkflate" x="4.2" y="7.6" width="23.6" height="5.4" rx="2.2"/><path class="nabu-tape" d="M13.4 7.6v5.4M18.6 7.6v5.4"/></g>
    <g class="nabu-oyne"><rect x="10.2" y="16.2" width="3.4" height="3.4" rx=".8"/><rect x="18.4" y="16.2" width="3.4" height="3.4" rx=".8"/></g>
    <path class="nabu-munn" d="M14.2 22.4h3.6"/>
  </g>
  <rect class="nabu-fot" x="9" y="25.4" width="5" height="3.2" rx="1.4"/><rect class="nabu-fot" x="18" y="25.4" width="5" height="3.2" rx="1.4"/>
  <g class="nabu-pust"><circle cx="27.6" cy="5.2" r=".9"/><circle cx="29.4" cy="3.2" r=".6"/></g>
</svg>`;

(function bogSide() {
  const app = document.querySelector('.app'), fot = app?.querySelector(':scope > footer'), nabo = $('naboHus');
  if (!app || !nabo) return;
  const ov = document.createElement('div');
  ov.id = 'bogOverlay'; ov.className = 'bog-side'; ov.hidden = true;
  ov.setAttribute('aria-label', 'NABU');
  app.insertBefore(ov, fot || null);
  const fane = document.createElement('button');
  fane.id = 'bogHus'; fane.type = 'button'; fane.className = 'bog-hus-knapp side-fane';
  fane.innerHTML = `${NABU_SVG}<span>NABU</span>`;
  fane.title = T('NABU, Not Another Bog Utility: lager bog-fil og bilder for Niagara av anlegget', 'NABU, Not Another Bog Utility: makes a bog file and pictures for Niagara from the plant');
  nabo.classList.add('side-fane');
  nabo.insertAdjacentElement('afterend', fane);
  fane.addEventListener('click', aapneBog);
  $('brandLink')?.addEventListener('click', () => lukkBog());
  const _aapneNabo = aapneNabo;
  aapneNabo = function () { lukkBog(true); return _aapneNabo.apply(this, arguments); };
  // NABE's one-letter keys are not heard while NABU is up, except N for next door.
  window.addEventListener('keydown', (e) => {
    if (!bogOppe() || e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    // On the pages the editor's keys are heard wherever the hand was last, not only when the page itself has the focus.
    if (nnPaa() && NN.el && !e.target.closest('.nn-drag, .menu-pop, .dlg-lag, .gs-overlay')) {
      const k = e.key.toLowerCase(), ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (ctrl && k === 'f') { e.preventDefault(); e.stopPropagation(); const f = NN.el.querySelector('.nn-sok input'); f.focus(); f.select(); return; }
      if ((ctrl && 'zyaxcvd0'.includes(k)) || (e.altKey && /^Arrow(Left|Right)$/.test(e.key)) || (!ctrl && !e.altKey && (/^(Arrow|Delete|Backspace|Escape)/.test(e.key) || k === 'f') && !(e.target.closest('button') && /^Arrow/.test(e.key) && !NN.valgt.length))) { nnTast(e); if (e.defaultPrevented) { e.stopPropagation(); return; } }
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === 'n') { e.preventDefault(); e.stopPropagation(); sideBytte(() => aapneNabo()); }
    else if (e.key.length === 1) e.stopPropagation();
  }, true);
  bogStatus().then(d => { if (d.apen === undefined) return; BOG.profil = !!d.profil; BOG.egenKode = !!d.egen; if (!d.apen) bogGlem(); });
})();

function aapneBog() {
  const ov = $('bogOverlay');
  if (!ov) return;
  if (typeof closeMenus === 'function') closeMenus();
  if (typeof lukkNabo === 'function') lukkNabo();
  NABO.perEnhet = naboInnst().perEnhet;
  oppdaterKilder();   // the same points NABO holds
  const vaar = ov.hidden;
  ov.hidden = false;
  document.body.classList.add('side-bog');
  $('bogHus')?.setAttribute('aria-current', 'page');
  const sig = naboSideSig() + '|' + BOG.token + '|' + BOG.reserve.length;
  if (!vaar && BOG.tegnetSig === sig) { /* nothing new */ }
  else if (!ov.querySelector('.bog-modal') || BOG.tegnetSig !== sig) { tegnBogSide(); BOG.tegnetSig = sig; }
  if (vaar) { sideInn(ov); setTimeout(() => buSier(naboResultatVist().rader.length ? 'bogApnet' : 'bogTom'), 1100); }
  if (typeof blikk === 'function') blikk(2.6, -0.4, 1600);   // NABE looks over, two doors down
}

function lukkBog(stille) {
  const ov = $('bogOverlay');
  if (!ov || ov.hidden) return;
  ov.hidden = true;
  document.body.classList.remove('side-bog');
  $('bogHus')?.removeAttribute('aria-current');
  if (!stille && !document.body.classList.contains('side-nabo')) sideInn(document.querySelector('.workspace'));
  if (!stille && typeof nabeKlasse === 'function') setTimeout(() => nabeKlasse('vink', 1100), 180);
}

function tegnBogSide() {
  const ov = $('bogOverlay');
  if (!ov || ov.hidden) return;
  const r = naboResultatVist();
  if (!ov.querySelector('.bog-modal')) {
    ov.innerHTML = `<div class="bog-modal">
      <header class="bog-topp">
        <div class="bog-merke"><span id="bogHusStor" title="NABU, Not Another Bog Utility">${NABU_SVG}</span></div>
        <nav class="bog-faner" id="bogFaner" role="tablist"></nav>
        <span class="bog-arbeid" id="bogArbeid" role="status" hidden></span><div class="bog-kilde" id="bogKilde"></div>
        <div class="bog-topp-knapper"><button class="bog-laas" id="bogLaasIgjen" type="button" hidden title="${T('Lås NABU', 'Lock NABU')}" aria-label="${T('Lås NABU', 'Lock NABU')}"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7.500" width="9" height="6" rx="1.2"/><path d="M5.500 7.500V5.500a2.500 2.500 0 0 1 5 0v2"/></svg></button>
          <span class="bog-lag"><button class="btn primary" id="naboBogLag" type="button" hidden></button><button class="btn primary" id="bogLagMer" type="button" hidden aria-haspopup="menu" aria-label="${T('Velg hva som skal lages', 'Choose what to make')}"><svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.500 4.500 6 8l3.500-3.500"/></svg></button></span></div>
      </header>
      <div class="bog-inn" id="bogInn"></div>
    </div>`;
    $('bogLaasIgjen').onclick = () => { api('/api/nabo/bog/laasigjen', {token: BOG.token}).catch(() => {}); bogGlem(); $('bogFaner').replaceChildren(); tegnBogSide(); };
    $('naboBogLag').onclick = () => bogLag();
    $('bogLagMer').onclick = bogLagMeny;
    $('bogFaner').addEventListener('click', (e) => {
      const x = e.target.closest('[data-fane]'); if (x) bogGaaTil(x.dataset.fane);
    });
  }
  $('bogLaasIgjen').hidden = !BOG.token;
  const enheter = NABO.kilder.filter(k => !k.av).length || new Set(BOG.reserve.map(e => e.navn)).size, ant = bogAntallRader();
  $('bogKilde').innerHTML = ant
    ? `${T(`${ant} punkter på ${enheter} ${enheter === 1 ? 'enhet' : 'enheter'}`, `${ant} points on ${enheter} ${enheter === 1 ? 'device' : 'devices'}`)}<small>${BOG.reserve.length && !r.rader.length ? T('fra Variabel-fil', 'from a Variabel file') : NABO.kilder.filter(k => !k.av).every(k => k.type === 'ede') ? T('fra EDE-filer', 'from EDE files') : T('fra anlegget', 'from the plant')}</small>`
    : '';
  tegnBog(r);
  tegnBogKilde();
}

/* ------------------------------------------------------------ talking to the server */
/* What a point gets in the station where nobody has said it in a code: alarm and history the way they were given, one by one, to the thirteen thousand
   points without codes in nine delivered stations. What the guards and the safety switches say is an alarm there, and so is a sprinkler valve that is
   closed. Frost, fire and a controller that has lost its parts are class 1, a dirty filter is 3, and the rest is 2. What is measured, controlled and
   told to run has a history. A limit, a point on a curve and a switch have none. `melder` is what the controller itself says of the point. */
const BOG_BRYTER = /sikkerhetsbryter|servicebryter|safety switch|sprinkler[a-zæøå ]*(stengt|closed)|overspenningsvern|surge (arrest|protect)/;
// Never worth a history: what keeps the line alive, restarts, the points of a curve, what is added to a setpoint, and what a damper was sized for.
const BOG_UTEN_LOGG = /(^|[._])((k_?)?[xy]\d{1,2}|rem|hb\d?|heart ?beat|ur|v\d|re?set|rst|test|nom|ofs|nattkjol|kjolgjen)$|reboot|restart|offset|offnatt|nominell?|hyst|(^|_)sp[a-zæøå]*(max|min|dag|natt|brann|day|night|fire)/i;
const BOG_MAALT = /watt|joule|cubic|liter|pascal|\bbar\b|celsius|fahrenheit|kelvin|per[- ]million|humidity|volt|amp|hertz|revolutions|lux/;
function bogSelv(p, melder) {
  const t = window.nabeTolk, x = t.tolkPunkt(p), type = String(p.type || ''), ord = t.kamel(`${p.name || ''} ${p.description || ''}`).toLowerCase();
  const hale = String(p.name || '').split(/[.\/]/).pop().trim(), enhet = String(p.units || p.unit_symbol || '').toLowerCase();
  let alarm = t.erAlarmpunkt(p), logg = false;
  if (type.startsWith('binary')) {
    alarm = alarm || (type !== 'binary-output' && ((!!x.kode && /(^|[._])A\d?$/.test(hale)) || BOG_BRYTER.test(ord)));
    logg = alarm || (['start', 'drift', 'paadrag', 'pv'].includes(x.rolle) && !BOG_UTEN_LOGG.test(hale) && !BOG_UTEN_LOGG.test(ord));
  } else if (!type.startsWith('multi') && !alarm && !BOG_UTEN_LOGG.test(hale) && !BOG_UTEN_LOGG.test(ord)) {
    const maalt = BOG_MAALT.test(enhet);
    logg = ['sp', 'paadrag', 'virkningsgrad'].includes(x.rolle) || (x.rolle === 'pv' && (type === 'analog-input' || !!x.art || maalt || /posisjon|position/.test(ord)))
      || (maalt && !['innstilling', 'manuell'].includes(x.rolle) && !/(^|_)sp/i.test(hale)) || /(utregnet|beregnet|lokalt|calculated|effective|local) (sett?punkt|set ?point)/.test(ord);
  }
  alarm = alarm || melder === true;
  return {logg, klasse: !alarm ? 0 : x.art === 'filter' ? 3 : /frost|r[øo]yk|smoke|\bfire\b|brann(?!spj)|kommunikasjon|\bcomm?(fault|unication)?\b/.test(ord) || ['frost', 'royk'].includes(x.art) ? 1 : 2};
}
/* One row for NABU. After the thirty-four columns comes the mark on the thing, for a Statsbygg plant. A point the plant itself says nothing about
   goes with the words NABE reads out of its tag, and with what the plant had in the last column: the pages show the words, and the
   description of the point in the station is left as the device gives it. */
/* The limits a measurement warns outside when nobody has set any for it: those it is watched by in NABE, else the wide ones that tell of a broken sensor. */
function bogVidde(x) {
  const g = (window.nabeGrenser && x.kilde && window.nabeGrenser.hent(x.kilde.fil, x.objid)) || {}, t = (v) => (typeof v === 'number' ? v : '');
  return t(g.lav) !== '' || t(g.hoy) !== '' ? `${t(g.lav)}|${t(g.hoy)}` : `${BOG.valg.alarmLav}|${BOG.valg.alarmHoy}`;
}
const bogErTall = (x) => ![3, 4, 5, 13, 14, 19].includes(x.type);
function bogLinje(x, enhet) {
  const f = x.linje.split(';');
  if (x.fysisk) f[34] = x.fysisk;
  if (x.sagtNb && x.rett.beskr === undefined && x.beskr === x.navn && f[10].endsWith(x.beskr)) {
    f[34] = f[34] || ''; f[35] = ''; f[36] = f[10];
    f[10] = x.sagtNb; if (f[12]) f[13] = x.sagtNb;
  }
  // Whether the controller reports the alarm itself: read from it, or said by the code its programmer put in the description.
  const m = window.nabeAlarmvei && x.kilde && x.kilde.type === 'anlegg' && x.objid ? window.nabeAlarmvei.melder(x.kilde.fil, x.objid) : null;
  if (m !== null || x.auto.klasse) f[39] = m === false ? '0' : '1';
  // A class that is given by hand is meant to warn. Where the controller does not do it, the station goes by limits.
  if (+f[12] && bogErTall(x)) { if (x.rett.grense) f[38] = x.rett.grense; else if (x.rett.klasse && (m === false || BOG.valg.alarmAnalog === 'hopp')) f[38] = bogVidde(x); }
  // Nobody has given this controller any codes. What the point is then says what it gets, except where a hand has been.
  if (enhet && !enhet.kodet && BOG.valg.standard && x.pkt) {
    const s = bogSelv(x.pkt, enhet.melderAlt ? null : m); let hva = '';
    if (s.klasse && x.rett.klasse === undefined && !f[12]) { f[12] = String(s.klasse); f[13] = varUtenSd(f[10]); f[14] = x.alarmkilde; hva += 'a';
      // A fault that is kept as a number: nought when all is well. Where the controller does not report it, the station warns when it is more.
      const over = m === true ? null : /^>(\d+)$/.exec(window.nabeTolk.alarmVed(x.pkt) || ''); if (over) f[38] = String(+over[1] + .5); }
    if (s.logg && x.rett.trend === undefined && !f[11]) { f[11] = `Interval|${naboInnst().trend}`; hva += 'l'; }
    if (hva) f[40] = hva;
  }
  for (let i = 34; i < f.length; i++) f[i] = f[i] ?? '';
  return f;
}
/* The schedules of a controller, for the pages that show them: [number, name, description, what it runs, how many different values the week has].
   Null when nobody has read the controller, for that is another thing than having none. */
function bogUr(d) {
  const l = d && erBacnet(d) && S.cache[d.address]; if (!l || !l.length) return null;
  const nr = (o) => { const [t, i] = String(o).split(','); return `${VAR_TYPE[t] ?? VAR_FLER[t] ?? t}:${i}`; };
  return l.filter(p => p.type === 'schedule').map(p => [p.instance, p.name || '', p.description || '',
    (p.styrer || []).filter(r => r.enhet === null || r.enhet === undefined || r.enhet === d.device_instance).map(r => nr(r.objid)).slice(0, 12),
    new Set((p.weekly || []).flatMap(x => (x.entries || []).map(e => String(e.value)))).size]);
}
/* A heat pump or a chiller that came with its own controls: what NABE knows of every point in it goes along, and NABU makes the page the plants give
   theirs. The fault numbers are said once for each maker, for a table of two hundred words is the same on all of them. */
function bogMaskin(d, feil) {
  const l = d && S.cache[d.address]; if (!l || !l.length || !window.nabeSkjema || !window.nabeMaskin) return null;
  const s = window.nabeSkjema.systemeneI(l, d.object_name).find((x) => x.maskin); if (!s) return null;
  const m = paaNorsk(() => window.nabeMaskin.tilNabu(s)), oid = (p) => { const [t, n] = String(p.objid).split(','); return `${VAR_TYPE[t] ?? VAR_FLER[t] ?? ''}:${n}`; };
  Object.assign(feil, m.feil); const st = l.find((p) => p.objid === m.status);
  return Object.assign(m, {feil: undefined, status: st ? oid(st) : '', rader: m.rader.map(({p, ...x}) => ({o: oid(p), e: varEnhet(p.units || '') === 'null' ? p.unit_symbol || '' : '', ...x}))});
}
function bogSpec(r) {
  // Six controllers can all be called Beckhoff_0. Each stays its own device: a repeated name gets the instance number.
  const grupper = new Map(), om = new Map();
  // Whether the one who programmed a controller has said in codes what is to have alarm and history, and whether it reports next to everything.
  for (const x of r.rader) {
    const id = x.kilde ? x.kilde.id : x.enhetNavn, o = om.get(id) || {n: 0, kode: 0, melder: 0}; om.set(id, o);
    o.n++; if (x.harSd) o.kode++; if (x.kilde && x.kilde.type === 'anlegg' && window.nabeAlarmvei && window.nabeAlarmvei.melder(x.kilde.fil, x.objid) === true) o.melder++;
  }
  for (const o of om.values()) { o.kodet = o.kode > .1 * o.n; o.melderAlt = o.melder > .6 * o.n; }
  for (const x of r.rader) {
    const id = x.kilde ? x.kilde.id : x.enhetNavn;
    if (!grupper.has(id)) grupper.set(id, {navn: x.enhetNavn, instans: x.kilde && x.kilde.instans, rader: []});
    grupper.get(id).rader.push(bogLinje(x, om.get(id)));
  }
  const kilder = new Map(r.rader.map(x => [x.kilde ? x.kilde.id : x.enhetNavn, x.kilde && x.kilde.fil]));
  const antallNavn = new Map();
  for (const g of grupper.values()) antallNavn.set(g.navn, (antallNavn.get(g.navn) || 0) + 1);
  const per = new Map(), feil = {};
  BOG.enhetKilde = []; BOG.alarmSvar = window.nabeAlarmvei ? window.nabeAlarmvei.svart() : 0;
  for (const [id, g] of grupper) {
    if (antallNavn.get(g.navn) > 1 && g.instans != null) g.navn = `${g.navn}_${g.instans}`;
    per.set(g.navn, g);
    const d = g.instans != null && (S.devices || []).find(x => x.device_instance === g.instans);       // who made it: a unit with fixed controls is known again by it
    if (d && (d.vendor_name || d.model_name)) g.modell = [d.vendor_name, d.model_name].filter(Boolean).join(' ');
    const m = bogMaskin(d, feil); if (m) g.maskin = m;
    const u = bogUr(d); if (u) g.ur = u;
    const st = d && String((S.identity[d.address] || {}).location || '').trim();
    if (st && st.length < 61 && /[a-zæøå]{3}/i.test(st) && !/^(un(known|defined|specified|configured)|(device )?location|not (set|configured|specified)|n\/?a|none|null|default|ukjent|(set|enter|your) .*|[\w ]*here)$/i.test(st)) g.sted = st;
    if (kilder.get(id)) BOG.enhetKilde.push([g.navn, kilder.get(id)]);       // where the values of a device are kept
  }
  // A Variabel file only fills in where the plant itself gave nothing under that name.
  for (const e of BOG.reserve) if (!per.has(e.navn)) per.set(e.navn, {navn: e.navn, instans: null, rader: e.rader});
  const anlegg = bogAnlegg([...per.values()]);
  BOG.anleggVist = anlegg;
  return {token: BOG.token, enheter: [...per.values()], anlegg, ...(Object.keys(feil).length ? {feilord: feil} : {}),
          valg: Object.assign({}, BOG.valg, {bygg: BOG.valg.bygg || anlegg})};
}

function bogFeilHtml() {
  return `<div class="nabo-bog-tom"><p><b>${T('Analysen feilet', 'The analysis failed')}</b></p><p>${esc(BOG.feil)}</p>
    <p><button type="button" class="btn" data-bog-igjen>${T('Prøv igjen', 'Try again')}</button></p></div>`;
}
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-bog-igjen]')) { BOG.feil = ''; bogForhand(naboResultatVist(), true); } });

/* An answer that comes while something is held waits until it is let go: a page is not drawn anew under a hand that is moving a part of it. */
for (const [h, paa] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false], ['blur', false]]) window.addEventListener(h, () => { BOG.nede = paa; }, true);
async function bogSluppet() { while (BOG.nede) await new Promise(ok => setTimeout(ok, 60)); }

function bogForhand(r, rask) {
  clearTimeout(BOG.tid);
  const kjor = async () => {
    const mitt = ++BOG.neste, vent = setTimeout(() => { if (mitt === BOG.neste) bogArbeider(true); }, 450);         // a large plant takes some seconds: say so
    try {
      let sp = bogSpec(r); if (bogSkiftAnlegg(sp.enheter.map(e => e.navn))) sp = bogSpec(r);
      if (typeof planHent === 'function') await planHent(sp.enheter.map(e => e.navn));
      if (typeof planTilFil === 'function' && PLAN.planer.length) sp.valg.planer = planTilFil(true);
      const sendt = sp.valg.endringer || {}; sp.nr = BOG.nr = Math.max(Date.now(), BOG.nr + 1);
      const d = await bogSpor('forhand', sp);
      if (mitt !== BOG.neste) return;
      await bogSluppet();
      if (d.status === 'done' && typeof nnInnhent === 'function') await nnInnhent(d, sendt);
      if (mitt !== BOG.neste) return;
      BOG.feil = d.status === 'done' || d.error === 'laast' ? '' : String(d.error || 'ukjent feil');
      if (BOG.feil) { bogTegnHoyre(); bogTegnValg(); }
      if (d.status === 'done') { const foerste = !BOG.svar; BOG.svar = d; if (BOG.valg.byggbilde) { d.filer['Hjem/Bygg.jpg'] = BOG.valg.byggbilde; d.filer['maal:Hjem/Bygg.jpg'] = BOG.valg.byggmaal; } if (typeof planBilder === 'function') planBilder(d.filer); if (foerste) bogForstegang(d); bogTegnHoyre(); bogTegnValg(); if (BOG.fasit) tegnBogKilde(); }
    } catch (e) { if (mitt !== BOG.neste) return; BOG.feil = String((e && e.message) || e || 'ingen svar'); bogTegnHoyre(); bogTegnValg(); }
    finally { clearTimeout(vent); if (mitt === BOG.neste) bogArbeider(false); }
  };
  if (rask) kjor(); else BOG.tid = setTimeout(kjor, 280);
}

function bogArbeider(paa) {
  const s = $('bogArbeid'); if (!s) return;
  s.hidden = !paa; s.textContent = paa ? T('Tegner bildene på nytt', 'Drawing the pages again') : '';
  $('bogKilde').hidden = paa;
}

/* The first time the plant is read, what it is decides how it is set up. */
function bogForstegang(d) {
  const a = d.anbefalt;
  if (a.oppsett && !BOG.valg.oppsettValgt) BOG.valg.oppsett = a.oppsett;
  if (a.energi && !BOG.valg.energiValgt) BOG.valg.energi = a.energi;
}

/* ------------------------------------------------------------ the source: the plant itself, a Variabel file as the back-up */
const bogAntallRader = () => naboResultatVist().rader.length + BOG.reserve.reduce((a, e) => a + e.rader.length, 0);

async function bogLesEnhet(d) {
  const startet = await api('/api/device/points', {address: d.address, device_instance: d.device_instance, background: true});
  if (startet.status !== 'started') throw new Error('start');
  const r = await pollJob(startet.job_id, null, null);
  if (!r || !r.points || r.cancelled) throw new Error('lest');
  cachePoints(d.address, r.points);
  S.cacheMeta[d.address] = {type_counts: r.type_counts || {}, total_objects: r.total_objects || 0, hull: r.hull || 0, readAt: Date.now()};
  if (r.identity && Object.keys(r.identity).length) S.identity[d.address] = r.identity;
}

/* The devices whose points go in the file: what is on Modbus, KNX or M-Bus has no object to be bound to, and is not asked for or waited for. */
const bogEnhetene = () => (S.devices || []).filter(erBacnet);

/* Reads every device the scan found that has not been read yet, three at a time, the way NABE does it. */
async function bogLesAlle() {
  if (BOG.leser) return;
  const kø = bogEnhetene().filter(d => !(S.cache[d.address] || []).length || ikkeFerdigLest(d.address));
  if (!kø.length) return;
  BOG.leser = {n: 0, tot: kø.length, feil: 0};
  tegnBogKilde();
  const jobb = async () => {
    while (kø.length) {
      const d = kø.shift();
      try { await bogLesEnhet(d); } catch { BOG.leser.feil++; }
      BOG.leser.n++;
      tegnBogKilde();
    }
  };
  await Promise.all([jobb(), jobb(), jobb()]);
  const feil = BOG.leser.feil;
  BOG.leser = null;
  if (typeof oppdaterKilder === 'function') oppdaterKilder();
  if (feil) toast(T(`${feil} enheter svarte ikke. Prøv igjen, eller bruk en Variabel-fil.`, `${feil} devices did not answer. Try again, or use a Variabel file.`), true);

  tegnBogSide();
}

async function bogLesFil(filer) {
  for (const f of filer) {
    const tekst = await lesTekst(f);
    const per = new Map();
    for (const l of tekst.split(/\r?\n/)) {
      const k = l.split(';');
      if (k.length < 6 || !/^\d+$/.test((k[4] || '').trim())) continue;
      const navn = (k[2] || '').trim() || f.name.replace(/\.\w+$/, '');
      if (!per.has(navn)) per.set(navn, []);
      per.get(navn).push((k.concat(Array(34).fill('')).slice(0, 34)));
    }
    if (!per.size) { toast(T(`${f.name}: fant ingen Variabel-rader`, `${f.name}: no Variabel rows found`), true); continue; }
    // a file from another plant takes the place of the one before it: two plants in one bog is never what was meant
    const eier = (l) => l.length ? String(l[0].rader[0]?.[1] || '').trim() : '', denne = eier([{rader: [...per.values()][0]}]), forrige = eier(BOG.reserve);
    if (forrige && denne && forrige !== denne && !BOG.reserve.some(e => per.has(e.navn))) BOG.reserve = [];
    for (const [navn, rader] of per) {
      BOG.reserve = BOG.reserve.filter(e => e.navn !== navn);
      BOG.reserve.push({navn, rader, fil: f.name});
    }
  }

  tegnBogSide();
}

function bogKildeHtml() {
  const dev = bogEnhetene();
  const lest = dev.filter(d => (S.cache[d.address] || []).length && !ikkeFerdigLest(d.address));
  const ulest = dev.length - lest.length;
  const l = BOG.leser;
  const linje = dev.length
    ? (l ? T(`Leser enhet ${Math.min(l.n + 1, l.tot)} av ${l.tot}…`, `Reading device ${Math.min(l.n + 1, l.tot)} of ${l.tot}…`)
         : T(`${lest.length} av ${dev.length} enheter lest fra anlegget`, `${lest.length} of ${dev.length} devices read from the plant`))
    : T('Ingen enheter funnet ennå. Skann anlegget i NABE først.', 'No devices found yet. Scan the plant in NABE first.');
  return `<div class="bog-kilde-boks">
    <div class="bog-kilde-rad"><span><b>${T('Fra anlegget', 'From the plant')}</b><small>${linje}</small></span>
      ${ulest && !l ? `<button class="btn primary" type="button" data-bogles="1">${T(`Les ${ulest === dev.length ? 'alle' : 'resten'}`, `Read ${ulest === dev.length ? 'all' : 'the rest'}`)}</button>` : ''}</div>
    ${l ? `<div class="bog-fremdrift" role="progressbar" aria-valuemin="0" aria-valuemax="${l.tot}" aria-valuenow="${l.n}"><i style="transform:scaleX(${l.n / l.tot})"></i></div>` : ''}
    <div class="bog-kilde-rad reserve"><span><b>${T('Fasit: stasjonseksport', 'Answer sheet: station export')}</b>
      <small>${BOG.fasit ? fasitTekst() : T('En .bog hentet fra Niagara. Punktene legges da nøyaktig der stasjonen har dem, og bildene binder mot de stiene.', 'A .bog exported from Niagara. The points then go exactly where the station has them, and the pictures bind to those paths.')}</small></span>
      <span class="bog-kilde-knapper">${BOG.fasit ? `<button class="btn" type="button" data-bogfasittom="1">${T('Fjern', 'Remove')}</button>` : ''}
      <label class="btn" tabindex="0" role="button">${T('Velg .bog', 'Choose .bog')}<input type="file" accept=".bog" hidden data-bogfasit="1"></label></span></div>
    <div class="bog-kilde-rad reserve"><span><b>${T('Reserve: Variabel-fil', 'Back-up: Variabel file')}</b>
      <small>${BOG.reserve.length ? BOG.reserve.map(e => esc(e.navn) + ' ' + e.rader.length).join(', ') : T('Brukes bare der anlegget ikke ga noe.', 'Used only where the plant gave nothing.')}</small></span>
      <span class="bog-kilde-knapper">${BOG.reserve.length ? `<button class="btn" type="button" data-bogtom="1">${T('Fjern', 'Remove')}</button>` : ''}
      <label class="btn" tabindex="0" role="button">${T('Velg fil', 'Choose file')}<input type="file" accept=".csv,.txt" multiple hidden data-bogfil="1"></label></span></div>
  </div>`;
}
function fasitTekst() {
  const f = BOG.fasit, r = BOG.svar && BOG.svar.fasit && BOG.svar.fasit.aktiv ? BOG.svar.fasit : null;
  const grunn = `${esc(f.navn)}, ${T(`${f.punkter} punkter`, `${f.punkter} points`)}`;
  return r ? `${grunn}, ${T(`${r.funnet} funnet i anlegget, ${r.ukjent} uten treff, ${r.ekstra} bare i stasjonen`, `${r.funnet} found in the plant, ${r.ukjent} without a match, ${r.ekstra} only in the station`)}` : grunn;
}
async function bogFasitFil(fil) {
  const buf = new Uint8Array(await fil.arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  const skift = BOG.skift, d = await bogSpor('fasit', {navn: fil.name, data: btoa(bin)});
  if (BOG.skift !== skift) { toast(T('Et annet anlegg ble åpnet imens. Velg eksporten på nytt.', 'Another plant was opened meanwhile. Choose the export again.'), true); return; }
  if (d.status !== 'done') { if (d.error !== 'laast') toast(T('Fikk ikke lest eksporten: ', 'Could not read the export: ') + (d.error || '?'), true); return; }
  BOG.fasit = d.fasit; BOG.valg.fasit = true; bogLagreValg();
  bogForhand(naboResultatVist(), true); tegnBogKilde();
}
async function bogFasitTom() {
  const skift = BOG.skift, d = await bogSpor('fasit', {data: ''});
  if (BOG.skift !== skift || d.error === 'laast') return;
  BOG.fasit = null; BOG.valg.fasit = false; bogLagreValg();
  bogForhand(naboResultatVist(), true); tegnBogKilde();
}
function tegnBogKilde() {
  document.querySelectorAll('#bogInn .bog-kilde-vrap').forEach(w => settRolig(w, bogKildeHtml()));
}
document.addEventListener('click', (e) => {
  if (e.target.closest && e.target.closest('[data-bogles]')) bogLesAlle();
  else if (e.target.closest && e.target.closest('[data-bogfasittom]')) bogFasitTom();
  else if (e.target.closest && e.target.closest('[data-bogtom]')) { BOG.reserve = []; tegnBogSide(); }
});
document.addEventListener('change', (e) => {
  if (!e.target.dataset) return;
  if (e.target.dataset.bogfil) { bogLesFil([...e.target.files]); e.target.value = ''; }
  else if (e.target.dataset.bogfasit) { const f = e.target.files[0]; e.target.value = ''; if (f) bogFasitFil(f); }
});

/* ------------------------------------------------------------ the page */
const bogRad = (id, tittel, hjelp, kontroll) => `<label class="bog-rad" data-rad="${id}"><span class="bog-rad-tekst"><b>${tittel}</b><small>${hjelp}</small></span>${kontroll}</label>`;
const bogBryter = (k, paa) => `<input type="checkbox" class="bog-bryter" data-bog="${k}"${paa ? ' checked' : ''}>`;

function bogSkjema() {
  return `<div class="nabo-bog nabu-flate">
  <div class="bog-flater">
    <div class="bog-flate bog-flate-klar" data-flate="klar"></div>
    <div class="bog-flate" data-flate="hoyre"><div class="nabo-bog-hoyre" id="naboBogHoyre"></div></div>
    <div class="bog-flate bog-flate-nn" data-flate="bilder"></div>
  </div>
</div>`;
}

function bogTegnValg() {
  const el = $('bogValg');
  if (!el) return;
  const d = BOG.svar, v = BOG.valg, b = v.bilder;
  const a = d ? d.anbefalt : null;
  const aktiv = document.activeElement;
  if (aktiv && el.contains(aktiv) && /^(INPUT|SELECT)$/.test(aktiv.tagName) && aktiv.type !== 'checkbox') return;   // never redraw under a hand that is typing
  const fokus = aktiv && el.contains(aktiv) ? (aktiv.dataset.bog || '') : '';
  // Only what no other row on the page asks about: what is made, where it goes and what the building is called stand there.
  const velg = (k, l) => `<select class="field" data-bog="${k}">${l.map(([x, t]) => `<option value="${x}">${t}</option>`).join('')}</select>`;
  const html = `<div class="bv">
      ${bogRad('oppsett', T('Mappene', 'The folders'), v.oppsett === 'modul' ? T('Hver komponent får sine egne slots: S, A, MAN, KMD.', 'Every component gets slots of its own: S, A, MAN, KMD.') : T('Komponenten er en mappe, og resten av navnet er punktet i den.', 'The component is a folder, and the rest of the name is the point in it.'),
        velg('oppsett', [['stasjon', T('Som stasjonene er bygget', 'As the stations are built')], ['modul', T('Slik modulen har dem', 'The way the module has them')]]))}
      ${v.oppsett !== 'modul' ? '' : bogRad('slot', T('Slotnavn etter modulen', 'Slot names after the module'), T('S, C, MV, A og KMD i stedet for navnene i anlegget, der det er sikkert. De står under Kontroll.', 'S, C, MV, A and KMD instead of the names in the plant, where it is certain. They are listed under Check.'),
        `<input type="checkbox" class="bog-bryter" data-bog="slotNavn" data-verdi="modul"${v.slotNavn === 'modul' ? ' checked' : ''}>`)}
      ${bogRad('std', T('Standard på tekster, logger og alarmer', 'Standard for texts, histories and alarms'), T('Alarm og Normal i stedet for 0 og 1, logg på det som måles og styres, og alarmklasse på det som er alarmer.', 'Alarm and Normal instead of 0 and 1, a history on what is measured and controlled, and an alarm class on what is an alarm.'), bogBryter('standard', v.standard))}
      ${bogRad('skriv', T('Hva som kan skrives', 'What can be written'), T('Resten blir punkter man bare kan lese.', 'The rest become points that can only be read.'), velg('skrivbare', [['alle', T('Utganger og verdier', 'Outputs and values')], ['utganger', T('Bare utganger', 'Outputs only')], ['ingen', T('Ingenting', 'Nothing')]]))}
      ${bogRad('logg', T('Hva som logges', 'What is logged'), d ? T(`${d.rapport.logger} punkter logges.`, `${d.rapport.logger} points are logged.`) : '', velg('logg', [['trend', T('Standarden og valgene i NABO', 'The standard and NABO\'s choices')], ['alle', T('Alle punkter', 'Every point')], ['ingen', T('Ingenting', 'Nothing')]]))}
      ${bogRad('loggd', T('Av og på, og trinn', 'On and off, and steps'), T('Logges de når de skifter, står klokkeslettet på sekundet, og det blir færre rader.', 'Logged when they change, the time stands to the second, and there are fewer rows.'),
        velg('loggDigital', [['skifte', T('Logges når de skifter', 'Logged when they change')], ['fast', T('Logges hvert 5. minutt', 'Logged every 5 minutes')]]))}
      ${bogRad('alarm', T('Alarm på målinger', 'Alarm on measurements'), T(`Undersentralen vet selv når en måling er i alarm. Der den ikke melder det, kan stasjonen varsle utenfor ${visTall(v.alarmLav)} og ${visTall(v.alarmHoy)}.`, `The controller knows itself when a measurement is in alarm. Where it does not report it, the station can warn outside ${visTall(v.alarmLav)} and ${visTall(v.alarmHoy)}.`),
        velg('alarmAnalog', [['meldt', T('Når undersentralen melder den', 'When the controller reports it')], ['grenser', T('Også utenfor grensene', 'Outside the limits as well')], ['hopp', T('Ingen', 'None')]]))}
      ${bogRad('klasse', T('Navn på alarmklassene', 'Name of the alarm classes'), T('{bygg} er navnet på bygget, {n} er nummeret på klassen.', '{bygg} is the name of the building, {n} is the number of the class.'), '<input class="field" data-bog="alarmKlasseMal" spellcheck="false">')}
      ${bogRad('custom', T('Tabell over det som mangler bilde', 'A table of what has no page'), T('Legges i Custom/Generert. Ta en kopi opp i Custom og tilpass den.', 'Goes in Custom/Generert. Copy it up into Custom and adjust it.'), bogBryter('bilder.custom', b.custom !== false))}
      ${BOG.profil ? bogRad('profil', T('Lokal profil', 'Local profile'), T('Punkttyper og ekstra felt fra bog_profil.json.', 'Point types and extra slots from bog_profil.json.'), bogBryter('profil', v.profil)) : ''}</div>`;
  settRolig(el, html);
  el.querySelectorAll('[data-bog]').forEach(i => {
    if (i.type === 'checkbox') return;
    const verdi = i.dataset.bog.split('.').reduce((o, n) => o?.[n], v);
    i.value = verdi ?? '';
  });
  if (fokus) el.querySelector(`[data-bog="${fokus}"]`)?.focus();
}

function bogSett(k, val) {
  const deler = k.split('.');
  let o = BOG.valg;
  for (const n of deler.slice(0, -1)) o = o[n];
  o[deler.at(-1)] = val;
  if (k === 'oppsett') o.oppsettValgt = true;
  if (k === 'energi') o.energiValgt = true;
  bogLagreValg();
}

/* The page around the settings is drawn again after every answer, and the settings stay where they are. They were wired once more each time,
   so one choice asked the server as many times as it had answered before. */
function bogKoblSkjema(el) {
  if (el._koblet) return;
  el._koblet = true;
  const handle = (e) => {
    const i = e.target;
    if (i.dataset.bog) {
      let val;
      if (i.type === 'checkbox') val = i.dataset.verdi ? (i.checked ? i.dataset.verdi : 'original') : i.checked;
      else if (i.type === 'number') val = i.value === '' ? '' : Number(i.value);
      else val = i.value;
      bogSett(i.dataset.bog, val);
      bogForhand(naboResultatVist(), i.type === 'checkbox' || i.tagName === 'SELECT');
    }
  };
  el.addEventListener('input', (e) => { if (e.target.type !== 'checkbox' && e.target.tagName !== 'SELECT') handle(e); });
  el.addEventListener('change', handle);
}

function tegnBog(r) {
  const el = $('bogInn');
  if (!BOG.token) {
    if (!el.querySelector('.nabo-bog-laas')) {
      el.innerHTML = bogLaasHtml();
      $('naboBogSkjema').addEventListener('submit', (e) => { e.preventDefault(); bogLaasOpp(); });
      setTimeout(() => $('naboBogKode')?.focus(), 30);
    }
    return;
  }
  if (!bogAntallRader()) {
    el.innerHTML = `<div class="nabo-bog-tom bog-start"><b>${T('Ingenting å lage bog av ennå', 'Nothing to make a bog from yet')}</b>
      <p>${T('NABU leser anlegget direkte. Finn enhetene med en skanning i NABE, les dem her, så er alt klart. Har du ikke tilgang til anlegget, kan en Variabel-fil brukes i stedet.', 'NABU reads the plant directly. Find the devices with a scan in NABE, read them here, and it is ready. Without access to the plant, a Variabel file works instead.')}</p>
      <div class="bog-kilde-vrap">${bogKildeHtml()}</div></div>`;
    return;
  }
  if (!el.querySelector('.nabo-bog')) {
    el.innerHTML = bogSkjema();
    nkKobl(el.querySelector('.bog-flate-klar'));
    $('naboBogHoyre').addEventListener('click', bogKlikk);
    $('naboBogHoyre').addEventListener('change', bogEndre);
  }
  if (!BOG.svar || BOG.fane === 'klar') bogTegnHoyre();
  bogForhand(r, true);
}

/* ------------------------------------------------------------ the right side: overview, pictures, suggestions, folders */
function bogKort(d) {
  const n = naboResultatVist().rader.filter(x => x.feil.length).length;
  const egen = n ? [{niva: 'maa', tittel: T(`${n} ${n === 1 ? 'rad' : 'rader'} har feil i NABO`, `${n} ${n === 1 ? 'row has' : 'rows have'} errors in NABO`), tekst: T('De havner i bog-fila som de er. Se dem over først.', 'They end up in the bog file as they are. Look them over first.'), knapp: T('Vis dem', 'Show them'), id: 'feil'}] : [];
  return [...egen, ...(d.sjekk || []).map(x => ({niva: x.niva, tittel: T(x.tittel, x.tittelEn), tekst: T(x.tekst, x.tekstEn), knapp: x.knapp && T(...x.knapp), id: x.id}))];
}

/* The plant's name: what the user typed in NABO, else the name the rows themselves carry (the second column),
   the same one the alarm classes get. Used for the folder, the home page and the file names. */
function bogAnlegg(enheter) {
  const satt = (tagInnstillinger().anleggsnavn || '').trim();
  if (satt) return satt;
  const tell = new Map();
  for (const e of enheter || []) for (const r of (e.rader || []).slice(0, 400)) {
    const a = String(r[1] || '').trim();
    if (a) tell.set(a, (tell.get(a) || 0) + 1);
  }
  let best = '', n = 0;
  for (const [a, k] of tell) if (k > n) { best = a; n = k; }
  if (best) return best;
  // what the network is called in NABE, when all of it is one plant
  const her = new Set((enheter || []).map(e => e.instans).filter(i => i != null)), nett = [...new Set((S.devices || []).filter(d => her.has(d.device_instance)).map(d => d._range).filter(Boolean))];
  const navn = [...new Set(nett.map(x => (typeof nettNavn === 'function' && nettNavn(x)) || ''))];
  return navn.length === 1 ? navn[0] : '';
}

function bogSideGruppe(n) {
  const d = n.split('/');
  if (d.length === 1 || d[0] === 'Oversikt') return ['oversikt', T('Oversikt', 'Overview')];
  if (/^36\d$/.test(d[0])) return ['vent', T('Ventilasjon', 'Ventilation')];
  if (/^(3[1-8]0|732)$/.test(d[0])) return ['varme', T('Varme og kjøling', 'Heating and cooling')];
  if (d[0] === 'Planbilder') return ['plan', T('Planbilder', 'Floor plans')];
  if (d[0] === 'Custom') return ['egne', T('Tabeller for punkter uten bilde', 'Tables for points without a picture')];
  return [d[0], d[0].replace(/_/g, ' ')];
}

function bogSideNavn(n) {
  const f = n.split('/').pop().replace(/\.px$/, '');
  const m = f.match(/^(\d{3})_(\d{2,3})(?:_(.+))?$/);
  if (m) return [`${m[1]}.${m[2]}`, (m[3] || '').replace(/(?<!\d)(43\d)_(\d{3})(?!\d)/, '$1.$2').replace(/_/g, ' ')];
  const etasje = n.startsWith('Planbilder/') && f.match(/^Plan_(\w{1,3})$/); if (etasje) return [T('Plan ', 'Floor ') + etasje[1], ''];
  const mask = f.match(/^(Varmepumpe|Kjolemaskin)_(?:(\d{3})_(\d{2,3})_)?([A-ZÆØÅ]{2}\d{2,4})$/);
  if (mask) return [`${mask[1] === 'Varmepumpe' ? T('Varmepumpe', 'Heat pump') : T('Kjølemaskin', 'Chiller')} ${mask[4]}`, mask[2] ? `${mask[2]}.${mask[3]}` : ''];
  const flere = f.match(/^(\D+)_(\d{1,2})$/), fast = BOG_SIDER[flere ? flere[1] : f];
  return [fast ? T(...fast) + (flere ? ' ' + flere[2] : '') : f.replace(/_/g, ' ').replace(/([a-zæøå])([A-ZÆØÅ])/g, '$1 $2'), ''];
}
/* The pages every plant gets, by the name of the file. */
const BOG_SIDER = {Hjemside: ['Hjemside', 'Home page'], Energimaalere: ['Energimålere', 'Energy meters'], Topologi: ['Topologi', 'Topology'], Energisentral: ['Energisentral', 'Energy centre'],
  Romoversikt: ['Romoversikt', 'Room overview'], Spjeldoversikt: ['Spjeldoversikt', 'Damper overview'], TekniskeSignaler: ['Tekniske signaler', 'Technical signals'], Varmesentral: ['Varmesentral', 'Heating plant'], Kjolesentral: ['Kjølesentral', 'Cooling plant']};
/* The titles and the templates, for somebody who reads English. What stands on the pages themselves is Norwegian, as the station is. */
const BOG_ENGELSK = {hjemside: 'the home page', ventilasjon: 'ventilation', 'ventilasjon med roterende gjenvinner': 'ventilation with a rotary recovery', 'ventilasjon med kryssveksler': 'ventilation with a cross flow recovery',
  'ventilasjon med batterigjenvinner': 'ventilation with a run-around recovery', varme: 'heating', varmesentral: 'the heating plant', 'kjølesentral': 'the cooling plant', tappevann: 'hot water', 'energimålere': 'the energy meters',
  'Termiske målere': 'the heat meters', planbilder: 'floor plans'};
const BOG_TITLER = [[/^Energisentral/, 'Energy centre'], [/^Varmesentral/, 'Heating plant'], [/^Kjølesentral/, 'Cooling plant'], [/^Varme(?=\s|$)/, 'Heating'], [/^Kjøling(?=\s|$)/, 'Cooling'], [/^Tappevann/, 'Hot water'], [/^Hovedfordeling/, 'Main distribution']];
function bogTittelOrd(t) {
  const f = T(0, 1) ? BOG_TITLER.find(([m]) => m.test(t || '')) : null;
  return f ? t.replace(f[0], f[1]) : t || '';
}

function bogKilde(sc) {
  // Which template the page was made from, and what of it the plant did not have.
  if (!sc || !sc.kilde) return '';
  const en = BOG_ENGELSK;
  if (sc.kilde === 'Statsbyggs maler') {
    const u = sc.utenPlass || [];
    return `<b>${T('Satt sammen av Statsbygg-malene.', 'Put together from the Statsbygg templates.')}</b> ${u.length ? esc(T(`Ikke i bildet: ${u.slice(0, 6).join(', ')}${u.length > 6 ? ` og ${u.length - 6} til` : ''}.`, `Not in the picture: ${u.slice(0, 6).join(', ')}${u.length > 6 ? ` and ${u.length - 6} more` : ''}.`)) : ''} `;
  }
  if (sc.kilde === 'maskin') return `<b>${T('Satt opp som maskinsidene dere har fra før.', 'Set up like the machine pages you already have.')}</b> `;
  const k = sc.kilde.startsWith('Modulens mal for ') ? T(sc.kilde, 'The module\'s template for ' + (en[sc.kilde.slice(17)] || sc.kilde.slice(17)))
    : sc.kilde.startsWith('Din mal for ') ? (n => { const s = BOG_SIDER[n]; return T(`Din mal for ${s ? s[0].toLowerCase() : n}`, `Your template for ${s ? 'the ' + s[1].toLowerCase() : en[n] || n}`); })(sc.kilde.slice(12))
    : T(sc.kilde, 'Your page ' + sc.kilde.replace(/^Ditt bilde /, ''));
  const m = sc.mangler ? T(` ${sc.mangler} ${sc.mangler === 1 ? 'del' : 'deler'} anlegget ikke har, er tatt bort.`, ` ${sc.mangler} ${sc.mangler === 1 ? 'part the plant does not have is' : 'parts the plant does not have are'} taken out.`) : '';
  return `<b>${esc(k)}.</b>${esc(m)} `;
}

/* The tabs over the page: the pictures, what they are made from, the check, and the floor plans. */
function bogTegnFaner() {
  const el = $('bogFaner'); if (!el) return;
  const d = BOG.svar, bilder = d ? Object.keys(d.bilder).length : 0;
  const ma = d ? bogKort(d).filter(x => x.niva === 'maa').length : 0;
  const spm = d ? nkUbesvart().length : 0, planer = typeof PLAN !== 'undefined' ? PLAN.planer.length : 0;
  const faner = [['klar', T('Klargjør', 'Prepare'), spm || ''], ['bilder', T('Bilder', 'Pages'), bilder || ''], ...(BOG.fane === 'plan' || planer ? [['plan', T('Planbilder', 'Floor plans'), planer || '']] : []),
                 ['kontroll', T('Kontroll', 'Check'), ma ? `▲ ${ma}` : '']];
  const kan = BOG.valg.lagBog || bilder;
  settRolig(el, `<div class="bog-fanegr">${faner.map(([k, l, n]) => `<button type="button" role="tab" data-fane="${k}" aria-selected="${k === BOG.fane}" class="${k === BOG.fane ? 'sel' : ''}">${l}${n !== '' ? `<em>${n}</em>` : ''}</button>`).join('')}</div>`);
  const lag = $('naboBogLag');
  if (lag) { lag.hidden = !BOG.token || !bogAntallRader(); lag.disabled = !!(BOG.bygger || !d || !kan); lag.textContent = BOG.bygger ? T('Lager…', 'Making…') : T('Lag filene', 'Make the files'); const mer = $('bogLagMer'); mer.hidden = lag.hidden; mer.disabled = lag.disabled; }
}

function bogTegnHoyre() {
  const el = $('naboBogHoyre');
  if (!el) return;
  bogTegnFaner();
  const d = BOG.svar, fane = BOG.fane, vis = fane === 'klar' ? 'klar' : fane === 'bilder' && d ? 'bilder' : 'hoyre';
  for (const x of document.querySelectorAll('#bogInn .bog-flate')) x.classList.toggle('vis', x.dataset.flate === vis);
  if (fane === 'klar') { if (BOG.feil) document.querySelector('#bogInn .bog-flate-klar').innerHTML = bogFeilHtml(); else nkTegn(); return; }
  if (!d) { el.innerHTML = BOG.feil ? bogFeilHtml() : `<div class="nabo-bog-tom bog-leser">${NS_TEGNER}<p>${T('Leser anlegget og legger opp bildene…', 'Reading the plant and laying out the pages…')}</p></div>`; return; }
  if (fane === 'bilder') {
    const plass = document.querySelector('#bogInn .bog-flate-nn');
    if (Object.keys(d.bilder).length) { if (bogOppe()) nnTegn(plass); }
    else plass.innerHTML = `<div class="nabo-bog-tom"><b>${T('Ingen bilder valgt', 'No pages chosen')}</b><p>${T('Velg hva som skal lages under Klargjør.', 'Choose what to make under Prepare.')}</p></div>`;
    return;
  }
  const rap = d.rapport;
  let innhold = '';
  if (fane === 'plan') innhold = '<div class="plan-plass"></div>';
  else {
    const kort = bogKort(d), gr = [['maa', T('Må rettes', 'Must be fixed')], ['bor', T('Bør sees på', 'Should be looked at')], ['steg', T('Så gjør du dette i stasjonen', 'Then you do this in the station')], ['info', T('Verdt å vite', 'Worth knowing')]];
    const ma = kort.filter(x => x.niva === 'maa').length, tall = (n, en, fl) => `<span><b>${n}</b> ${n === 1 ? en : fl}</span>`;
    innhold = `<div class="nk bk"><header class="nk-topp"><h1>${ma ? T(`${ma} ting må rettes`, `${ma} ${ma === 1 ? 'thing' : 'things'} to fix`) : T('Klart til å lages', 'Ready to be made')}</h1>
      <p>${ma ? T('Filene kan lages likevel, men dette blir feil i stasjonen.', 'The files can be made anyway, but this will be wrong in the station.') : T('Ingenting i anlegget står i veien.', 'Nothing in the plant is in the way.')}</p>
      <p class="bk-tall">${tall(rap.punkter, T('punkt', 'point'), T('punkter', 'points'))}${tall(rap.enheter.length, T('enhet', 'device'), T('enheter', 'devices'))}${tall(rap.logger, T('logg', 'history'), T('logger', 'histories'))}${tall(rap.alarmer, T('alarm', 'alarm'), T('alarmer', 'alarms'))}${tall(rap.skrivbare, T('skrivbart', 'writable'), T('skrivbare', 'writable'))}</p></header>
      ${gr.map(([a, t]) => { const l = kort.filter(x => x.niva === a), li = a === 'steg' ? 'ol' : 'ul'; return l.length ? `<section class="bk-gr"><h3>${t}</h3><${li}>${l.map(x => `<li class="bk-rad"><span><b>${esc(x.tittel)}</b><small>${esc(x.tekst)}</small></span>
        ${x.knapp ? `<button type="button" class="btn" data-bogkort="${x.id}">${esc(x.knapp)}</button>` : ''}</li>`).join('')}</${li}></section>` : ''; }).join('')}
      ${d.forslag.length ? `<section class="bog-kontroll"><h3>${T('Navn som passer modulen', 'Names that fit the module')} <em>${d.forslag.length}</em></h3><p class="bog-merk">${T('Fjern haken der du vil beholde ditt eget.', 'Untick where you want to keep your own.')}</p>
      <div class="bog-forslag">${d.forslag.map(f => { const av = BOG.valg.slotOverstyr[f.key] === '-'; return `<label class="bog-fr"><input type="checkbox" data-fr="${esc(f.key)}"${av ? '' : ' checked'}><span><code>${esc(f.komp)}</code> <s>${esc(f.fra)}</s> → <b>${esc(f.til)}</b><small>${esc(f.grunn)}</small></span></label>`; }).join('')}</div></section>` : ''}</div>`;
  }
  const rull = el.querySelector('.bog-innhold')?.scrollTop || 0;
  settRolig(el, `<div class="bog-innhold">${innhold}</div>`);
  const nytt = el.querySelector('.bog-innhold'); if (nytt) nytt.scrollTop = rull;
  const plass = el.querySelector('.plan-plass');
  if (plass && typeof planTegn === 'function') { const rot = planTegn(); if (rot.parentNode !== plass) plass.appendChild(rot); }
}

function bogKlikk(e) {
  const kort = e.target.closest('[data-bogkort]');
  if (kort) {
    if (kort.dataset.bogkort === 'feil') { NABO.filter = 'adv'; aapneNabo(); }
    else if (kort.dataset.bogkort === 'aggregat') { bogGaaTil('klar'); if (NK.aapen !== 'aggregat') nkAapne('aggregat'); }
    else if (kort.dataset.bogkort === 'grenser') { BOG.valg.alarmAnalog = 'grenser'; bogLagreValg(); bogTegnValg(); bogForhand(naboResultatVist(), true); }
    else if (kort.dataset.bogkort === 'ord') { BOG.valg.byttOrd = !BOG.valg.byttOrd; bogLagreValg(); bogForhand(naboResultatVist(), true); }
  }
}
function bogEndre(e) {
  const k = e.target.dataset.fr;
  if (!k) return;
  if (e.target.checked) delete BOG.valg.slotOverstyr[k]; else BOG.valg.slotOverstyr[k] = '-';
  bogLagreValg(); bogForhand(naboResultatVist(), true);
}

/* ------------------------------------------------------------ making the files */
const bogRamse = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ${T('og', 'and')} ${l[l.length - 1]}` : l[0] || '');
/* The report that opens when the files are made: what the person pasting them has to look at, said once each. */
const BOG_NIVA = {maa: ['Må sjekkes', 'Must be checked'], bor: ['Bør sjekkes', 'Should be checked'], steg: ['I stasjonen', 'In the station'], info: ['Verdt å vite', 'Worth knowing']};
function bogRapportVis(sjekk, lagret) {
  let lag = $('bogRapportLag');
  if (!lag) {
    lag = document.createElement('div');
    lag.id = 'bogRapportLag'; lag.className = 'gs-overlay';
    lag.setAttribute('role', 'dialog'); lag.setAttribute('aria-modal', 'true'); lag.hidden = true;
    document.body.append(lag);
    lag.addEventListener('click', (e) => {
      if (e.target === lag || e.target.closest('.gs-close')) { lag.hidden = true; return; }
      if (e.target.closest('[data-rapportkopi]')) {
        const t = lag.querySelector('.bog-rapport-kropp').innerText;
        navigator.clipboard?.writeText(t).then(() => toast(T('Rapporten er kopiert', 'The report is copied')));
      }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lag.hidden) { lag.hidden = true; e.stopPropagation(); } }, true);
  }
  const grupper = ['maa', 'bor', 'steg', 'info'].map(n => [n, (sjekk || []).filter(x => x.niva === n)]).filter(([, l]) => l.length);
  const antMaa = (sjekk || []).filter(x => x.niva === 'maa').length;
  lag.innerHTML = `<div class="gs-modal bog-rapport"><div class="gs-head"><span class="gd-tittel">${T('Rapport fra NABU', 'Report from NABU')}</span>
      <button type="button" class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
    <div class="bog-rapport-kropp">
      <p class="bog-rapport-inn">${lagret.length ? T(`${lagret.length === 1 ? 'Én fil ligger' : `${lagret.length} filer ligger`} i ${esc(lagret.ned ? T('Nedlastinger', 'Downloads') : mappeNavn())}: ${bogRamse(lagret)}.`, `${lagret.length === 1 ? 'One file is' : `${lagret.length} files are`} in ${esc(lagret.ned ? T('Nedlastinger', 'Downloads') : mappeNavn())}: ${bogRamse(lagret)}.`) : T('Ingenting ble laget.', 'Nothing was made.')}
        ${antMaa ? T(`${antMaa} ting må rettes før du limer inn.`, `${antMaa === 1 ? '1 thing has' : `${antMaa} things have`} to be put right before you paste.`) : grupper.some(([n]) => n === 'bor') ? T('Ingenting må rettes, men les det som bør sees på.', 'Nothing has to be put right, but read what should be looked at.') : ''}</p>
      ${grupper.map(([n, l]) => `<section class="bog-rapport-gr bog-rapport-${n}"><h3>${T(...BOG_NIVA[n])} <i>${l.length}</i></h3>
        <${n === 'steg' ? 'ol' : 'ul'}>${l.map(x => `<li><b>${esc(T(x.tittel, x.tittelEn || x.tittel))}</b><span>${esc(T(x.tekst, x.tekstEn || x.tekst))}</span></li>`).join('')}</${n === 'steg' ? 'ol' : 'ul'}></section>`).join('')}
    </div>
    <div class="gs-fot bog-rapport-fot"><button type="button" class="btn" data-rapportkopi="1">${T('Kopier rapporten', 'Copy the report')}</button>
      ${lagret.zip ? `<small>${T('Samme tekst ligger som Custom/Rapport.txt i zip-fila.', 'The same text is in the zip file as Custom/Rapport.txt.')}</small>` : ''}</div></div>`;
  lag.hidden = false;
  lag.querySelector('.gs-close').focus();
}

async function bogLag(bare) {
  if (BOG.bygger) return;
  BOG.bygger = true; bogTegnFaner();
  try {
    const sp = bogSpec(naboResultatVist());
    if (typeof planTilFil === 'function') sp.valg.planer = planTilFil();
    if (bare && bare.bare) sp.valg.bare = bare.bare;
    if (bare && bare.lagBog === false) sp.valg.lagBog = false;
    const skift = BOG.skift, bilder = Object.keys((BOG.svar && BOG.svar.bilder) || {}).length, d = await bogSpor('lag', sp);
    const anlegg = sp.anlegg;
    if (d.status !== 'done') {
      if (d.error !== 'laast') toast(T('Fikk ikke laget filene: ', 'Could not make the files: ') + (d.error || '?'), true);
      return;
    }
    const ren = (n) => n.replace(/[\\/:*?"<>|]/g, '_');
    const lagret = [];                 // what lies in the folder afterwards, in the order it is used in the station
    if (d.data) {
      const bin = atob(d.data); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      lagret.ned = !(await naboLagre(ren(`${[anlegg, 'bog', stempel()].filter(Boolean).join(' ')}.bog`), bytes, 'application/octet-stream')) || lagret.ned;
      lagret.push(T('bog-fila med punktene', 'the bog file with the points'));
    }
    if (d.hjem && !(bare && bare.bareBog)) {
      lagret.ned = !(await naboLagre(ren(`${[anlegg, 'Hjem', stempel()].filter(Boolean).join(' ')}.bog`), Uint8Array.from(atob(d.hjem), c => c.charCodeAt(0)), 'application/octet-stream')) || lagret.ned;
      lagret.push('Hjem');
    }
    if (d.klasser) {                   // the points ask for them, so they go with the points
      lagret.ned = !(await naboLagre(ren(`${[anlegg, 'Alarmklasser', stempel()].filter(Boolean).join(' ')}.bog`), Uint8Array.from(atob(d.klasser), c => c.charCodeAt(0)), 'application/octet-stream')) || lagret.ned;
      lagret.push('Alarmklasser');
    }
    if (d.bilderZip && !(bare && bare.bareBog)) {
      // The pictures keep their folders: a page that includes another asks for it by path.
      const bin = atob(d.bilderZip); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      lagret.ned = !(await naboLagre(ren(`${[anlegg, 'px-mappe', stempel()].filter(Boolean).join(' ')}.zip`), bytes, 'application/zip')) || lagret.ned;
      const sider = bare && bare.bare ? bare.bare.sider.length : bilder;
      lagret.push(T(`en zip med ${sider} ${sider === 1 ? 'bilde' : 'bilder'} og delene de bruker`, `a zip with ${sider} ${sider === 1 ? 'page' : 'pages'} and the parts they use`)); lagret.zip = !!d.px['Custom/Rapport.txt'];
    } else if (!(bare && bare.bareBog)) for (const [navn, tekst] of Object.entries(d.px || {})) { lagret.ned = !(await naboLagre(ren(navn), tekst, 'text/xml')) || lagret.ned; lagret.push(ren(navn)); }
    if (BOG.svar && BOG.skift === skift) BOG.svar = Object.assign({}, BOG.svar, {rapport: d.rapport || BOG.svar.rapport});
    BOG.sjekk = (d.sjekk || []).filter(x => x.niva !== 'steg' || !(bare && bare.bareBog) || !['bilder', 'hjem'].includes(x.fil));
    bogRapportVis(BOG.sjekk, lagret);
    setTimeout(() => buSier(d.kontroll && d.kontroll.length ? 'bogKontrollFeil' : 'bogLaget', {n: lagret.length}, {tvang: true}), 900);
    if (d.kontroll && d.kontroll.length) toast(T(`Filene er laget, men kontrollen fant ${d.kontroll.length} ting: `, `The files are made, but the check found ${d.kontroll.length} things: `) + d.kontroll[0], true);
    if (typeof naboFigur === 'function') naboFigur('vink');
  } catch (e) {
    toast(T('Fikk ikke laget filene: ', 'Could not make the files: ') + e.message, true);
  } finally {
    BOG.bygger = false; bogTegnFaner();
  }
}

/* ------------------------------------------------------------ NABU among the brothers
   He speaks like NABO does: a line typed on a little terminal beside his tab. The dialog engine
   knows him as "U:", so NABE, NABO and he can share one conversation. */
const BU = {ko: [], skriver: false, sistPing: 0};
const buHus = () => $('bogHus');
function buKlasse(k, ms) {
  const h = buHus(), s = $('bogHusStor');
  [h, s].forEach(x => x && x.classList.add(k));
  clearTimeout(buKlasse['t' + k]);
  if (ms) buKlasse['t' + k] = setTimeout(() => [h, s].forEach(x => x && x.classList.remove(k)), ms);
}
function buSkriv(tekst, {fart = 55, holde = 2400, tvang = false} = {}) {
  if (!buHus() || bevegelseAv() || document.hidden || (!tvang && ($('startskjerm') || document.querySelector('.gs-overlay:not([hidden])')))) return;
  BU.ko.push({tekst, fart, holde});
  if (BU.ko.length > 3) BU.ko.splice(1, 1);
  if (!BU.skriver) buNeste();
}
function buNeste() {
  const jobb = BU.ko.shift(), h = buHus();
  if (!jobb || !h || bevegelseAv()) { BU.skriver = false; return; }
  BU.skriver = true;
  h.querySelector('.nabo-term')?.remove();
  const el = document.createElement('span');
  el.className = 'nabo-term nabu-term';
  el.setAttribute('aria-hidden', 'true');
  h.appendChild(el);
  buKlasse('snakker');
  let i = 0;
  const steg = () => {
    if (nabeSnakker()) { el.remove(); h.classList.remove('snakker'); $('bogHusStor')?.classList.remove('snakker'); BU.skriver = false; BU.ko = []; return; }
    el.textContent = jobb.tekst.slice(0, ++i);
    if (i < jobb.tekst.length) { setTimeout(steg, jobb.fart * (0.6 + Math.random() * 0.9)); return; }
    setTimeout(() => {
      el.classList.add('ut');
      setTimeout(() => { el.remove(); h.classList.remove('snakker'); $('bogHusStor')?.classList.remove('snakker'); buNeste(); }, 500);
    }, jobb.holde);
  };
  setTimeout(steg, 180);
}
function buSier(nokkel, c, o) { try { return typeof nabeDia === 'function' && nabeDia(nokkel, c || {}, o || {}); } catch { return false; } }

/* A word along the top bar and back: NABO hands him tags, he hands back a bog. */
async function pingNabu() {
  const a = bror && bror(), b = buHus();
  if (!a || !b || bevegelseAv() || document.hidden || BU.skriver || (typeof brorStille === 'function' && brorStille())
      || (typeof nabeSnakker === 'function' && nabeSnakker())) return;
  BU.sistPing = Date.now();
  await sendOrd(a, b, 'tags');
  buKlasse('snakker', 500);
  await new Promise(r => setTimeout(r, 260));
  await sendOrd(b, a, '.bog');
  if (typeof brorTap === 'function') brorTap();
}
window.nabuPing = pingNabu;
(function pingPlan() { setTimeout(() => { pingNabu(); pingPlan(); }, 240000 + Math.random() * 300000); })();

/* NABO saves a Variabel file; the youngest notices, now and then. */
if (typeof naboLagre === 'function') {
  const _lagre2 = naboLagre;
  naboLagre = function () {
    const r = _lagre2.apply(this, arguments);
    if (!BOG.bygger) setTimeout(() => buSier('naboTilNabu'), 2600);
    return r;
  };
}

/* NABO and NABU are one line of work: tag in NABO, and NABU follows without being asked.
   While this page is open, a change in what NABO holds (a tag, a device switched off, a new device read)
   is noticed within a second and the preview is made again. Coming back from NABO does the same. */
(function folgNabo() {
  let sist = null, t = 0;
  setInterval(() => {
    if (!bogOppe() || !BOG.token || document.hidden || BOG.bygger || BOG.leser) return;
    let r;
    try { r = naboResultatVist(); } catch { return; }
    if (sist === null) { sist = r; return; }
    // Where the alarms go is read a while after the points are: what NABU says of them is worked out once more when it is known.
    const av = window.nabeAlarmvei; if (r === sist && av && BOG.svar && av.svart() !== BOG.alarmSvar && !av.fremdrift().kjorer) { BOG.alarmSvar = av.svart(); bogForhand(r); return; }
    if (r === sist) return;
    sist = r;
    clearTimeout(t);
    t = setTimeout(() => { tegnBogSide(); }, 250);
  }, 1000);
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#naboTilBog')) sist = null; }, true);
})();

// On the start screen NABU stands on the other side of NABE, and is a way in.
(() => {
  const paaStart = () => {
    const l = $('startskjerm');
    const logo = l && l.querySelector('.ss-logo');
    if (!logo || logo.querySelector('.ss-nabu')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ss-nabu';
    b.title = 'NABU';
    b.innerHTML = NABU_SVG;
    b.onclick = () => { l.querySelector('.ss-videre')?.click(); setTimeout(aapneBog, 280); };
    logo.appendChild(b);
  };
  const _start = visStartskjerm;
  visStartskjerm = function () { const r = _start.apply(this, arguments); paaStart(); return r; };
  paaStart();
  setTimeout(paaStart, 300);
})();

/* The other language: what is put together of several words is written again, on the tab one stands on. The others are written when one goes there. */
etter('tegnPaaNytt', () => { if (bogOppe() && BOG.svar) bogTegnHoyre(); });
