/* NABU, Not Another Bog Utility: the third page, beside NABE and NABO.
   It reads the plant NABO holds and makes the delivery: a .bog with the points, and the pictures that go with it.
   The page asks only what the plant makes relevant, and starts from the standard. It sits behind a code that
   the server checks; the browser holds a token for the session, never the code. Nothing here writes to a plant. */
'use strict';

const BOG_STD = {nettverk: 'BacnetNetwork', samlemappe: '', bygg: '', enheter: 'kjente', skrivbare: 'alle',
  logg: 'trend', loggIntervall: 300, loggKapasitet: 210240, loggPrefiks: '', alarm: 'merket', alarmAnalog: 'hopp',
  alarmLav: -40, alarmHoy: 100, alarmForsinkelse: 5, alarmTilbake: 1, alarmKlasseMal: '{bygg}_Pri_{n}', enhetsId: true, profil: true, prefiks: 'auto', punktvisninger: 'behov',
  standard: true, slotNavn: 'modul', oppsett: 'modul', energi: 'samlet', modul: true, lagBog: true,
  bilder: {hjem: true, ventilasjon: true, varme: true, topologi: true, teknisk: true, rom: true, spjeld: true, custom: false, annet: false},
  slotOverstyr: {}, sys: {}, endringer: {}, svar: {}, forsyning: {}};
const BOG = {
  token: '', profil: false, svar: null, reserve: [], leser: null, fasit: null, melding: '', bygger: false, tid: 0, neste: 0, fane: 'klar', enhetKilde: [],
  valg: Object.assign({}, BOG_STD, (() => { try { return JSON.parse(localStorage.getItem('nabe_nabu_valg') || '{}'); } catch { return {}; } })()),
};
BOG.valg.bilder = Object.assign({}, BOG_STD.bilder, BOG.valg.bilder);
if ((BOG.valg.utgave || 0) < 3) { Object.assign(BOG.valg.bilder, {custom: false, topologi: true, teknisk: true}); BOG.valg.utgave = 3; }      // the lists show what those tables did
try { BOG.token = sessionStorage.getItem('nabo_bog_token') || ''; } catch { /* private window */ }

const bogLagreValg = () => { try { localStorage.setItem('nabe_nabu_valg', JSON.stringify(BOG.valg)); } catch { /* full */ } };
/* What was chosen for one plant stays with that plant: the picture of the building, the names, the answers, what was moved on
   a page. A plant is known by its controllers. Coming to another one, the last one's choices are put away, and are
   there again when it is read the next time. How files are written (alarms, histories, names) is the same for all. */
const BOG_ANLEGG = ['bygg', 'adresse', 'byggbilde', 'byggmaal', 'sys', 'svar', 'endringer', 'forsyning', 'slotOverstyr', 'enhet', 'romnavn', 'henger', 'linje', 'egne', 'energiForm', 'romsystem', 'prefiks', 'samlemappe',
  'oppsett', 'oppsettValgt', 'energi', 'energiValgt', 'stokker', 'kursNavn', 'kursStokk', 'kursAvstand', 'romBoks', 'bare', 'bilder', 'fasit', 'statsbygg'];
const bogLager = (n) => { try { const x = JSON.parse(localStorage.getItem(n) || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
const ANL = {aktiv: bogLager('nabe_nabu_enheter'), lager: bogLager('nabe_nabu_anlegg'), planer: new Map()};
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
  if (typeof PLAN !== 'undefined') { ANL.planer.set(ANL.aktiv.join('|'), PLAN.planer); PLAN.planer = []; PLAN.aktiv = 0; }
  const i = ANL.lager.findIndex(x => Array.isArray(x.enheter) && felles(x.enheter)), funnet = i < 0 ? null : ANL.lager.splice(i, 1)[0];
  if (funnet) {
    Object.assign(BOG.valg, funnet.valg); BOG.valg.bilder = Object.assign({}, BOG_STD.bilder, BOG.valg.bilder);
    if (typeof PLAN !== 'undefined') PLAN.planer = ANL.planer.get(funnet.enheter.join('|')) || [];
  }
  if (BOG.fasit) { BOG.fasit = null; api('/api/nabo/bog/fasit', {token: BOG.token, data: ''}).catch(() => {}); }
  BOG.valg.fasit = false;
  ANL.lager = [gammel, ...ANL.lager].slice(0, 12);
  ANL.aktiv = [...new Set([...(funnet ? funnet.enheter : []), ...ny])];
  BOG.svar = null; if (typeof NN !== 'undefined') Object.assign(NN, {side: '', base: '', hist: [], fram: [], valgt: [], angre: [], gjenta: [], popup: [], spm: 0});
  bogLagreValg(); bogLagreAnlegg();
  toast(funnet ? T('Valgene du gjorde for dette anlegget er hentet fram igjen.', 'The choices you made for this plant are back.') : T('Nytt anlegg. Valgene for det forrige er tatt vare på.', 'A new plant. The choices for the last one are kept.'));
  return true;
}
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
const BOG_SVG = NABU_SVG;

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
    if (!bogOppe() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (e.key.toLowerCase() === 'n') { e.preventDefault(); e.stopPropagation(); aapneNabo(); }
    else if (e.key.length === 1) e.stopPropagation();
  }, true);
  fetch('/api/nabo/bog/status?token=' + encodeURIComponent(BOG.token))
    .then(r => r.json()).then(d => { BOG.profil = !!d.profil; if (!d.apen) bogGlem(); })
    .catch(() => {});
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
    $('bogLaasIgjen').onclick = () => { bogGlem(); $('bogFaner').replaceChildren(); tegnBogSide(); };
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

/* ------------------------------------------------------------ the lock */
async function bogLaasOpp() {
  const felt = $('naboBogKode');
  const kode = felt ? felt.value : '';
  if (!kode) return;
  $('naboBogLaasKnapp').disabled = true;
  try {
    const d = await api('/api/nabo/bog/laas', {kode});
    if (d.status === 'done') {
      BOG.token = d.token;
      try { sessionStorage.setItem('nabo_bog_token', d.token); } catch { /* */ }
      BOG.melding = '';
      const s = await (await fetch('/api/nabo/bog/status?token=' + encodeURIComponent(BOG.token))).json();
      BOG.profil = !!s.profil;
      tegnBogSide();
      return;
    }
    BOG.melding = d.error || T('Feil kode.', 'Wrong code.');
    setTimeout(() => buSier('bogFeilKode'), 500);
  } catch (e) {
    BOG.melding = T('Fikk ikke kontakt med NABE.', 'Could not reach NABE.');
  }
  const m = $('naboBogMelding');
  if (m) m.textContent = BOG.melding;
  if ($('naboBogLaasKnapp')) $('naboBogLaasKnapp').disabled = false;
  if (felt) { felt.value = ''; felt.focus(); }
}

function bogLaasHtml() {
  return `<div class="nabo-bog-laas"><div class="nabo-bog-laas-kort">
    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>
    <b>${T('NABU er låst', 'NABU is locked')}</b>
    <p>${T('Skriv inn koden for å lage bog-filer og bilder for Niagara.', 'Enter the code to make bog files and pictures for Niagara.')}</p>
    <form id="naboBogSkjema" autocomplete="off">
      <input class="field" id="naboBogKode" type="password" autocomplete="off" spellcheck="false" aria-label="${T('Kode', 'Code')}" placeholder="${T('Kode', 'Code')}">
      <button class="btn primary" id="naboBogLaasKnapp" type="submit">${T('Åpne', 'Open')}</button>
    </form>
    <small id="naboBogMelding" role="alert">${esc(BOG.melding)}</small>
  </div></div>`;
}

/* ------------------------------------------------------------ talking to the server */
function bogSpec(r) {
  // Six controllers can all be called Beckhoff_0. Each stays its own device: a repeated name gets the instance number.
  const grupper = new Map();
  for (const x of r.rader) {
    const id = x.kilde ? x.kilde.id : x.enhetNavn;
    if (!grupper.has(id)) grupper.set(id, {navn: x.enhetNavn, instans: x.kilde && x.kilde.instans, rader: []});
    grupper.get(id).rader.push(x.fysisk ? [...x.linje.split(';'), x.fysisk] : x.linje.split(';'));       // the mark on the thing, for a Statsbygg plant
  }
  const kilder = new Map(r.rader.map(x => [x.kilde ? x.kilde.id : x.enhetNavn, x.kilde && x.kilde.fil]));
  const antallNavn = new Map();
  for (const g of grupper.values()) antallNavn.set(g.navn, (antallNavn.get(g.navn) || 0) + 1);
  const per = new Map();
  BOG.enhetKilde = [];
  for (const [id, g] of grupper) {
    if (antallNavn.get(g.navn) > 1 && g.instans != null) g.navn = `${g.navn}_${g.instans}`;
    per.set(g.navn, g);
    if (kilder.get(id)) BOG.enhetKilde.push([g.navn, kilder.get(id)]);       // where the values of a device are kept
  }
  // A Variabel file only fills in where the plant itself gave nothing under that name.
  for (const e of BOG.reserve) if (!per.has(e.navn)) per.set(e.navn, {navn: e.navn, instans: null, rader: e.rader});
  const anlegg = bogAnlegg([...per.values()]);
  BOG.anleggVist = anlegg;
  return {token: BOG.token, enheter: [...per.values()], anlegg,
          valg: Object.assign({}, BOG.valg, {bygg: BOG.valg.bygg || anlegg})};
}

function bogFeilHtml() {
  return `<div class="nabo-bog-tom"><p><b>${T('Analysen feilet', 'The analysis failed')}</b></p><p>${esc(BOG.feil)}</p>
    <p><button type="button" class="btn" data-bog-igjen>${T('Prøv igjen', 'Try again')}</button></p></div>`;
}
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-bog-igjen]')) { BOG.feil = ''; bogForhand(naboResultatVist(), true); } });

function bogForhand(r, rask) {
  clearTimeout(BOG.tid);
  const kjor = async () => {
    const mitt = ++BOG.neste, vent = setTimeout(() => { if (mitt === BOG.neste) bogArbeider(true); }, 450);         // a large plant takes some seconds: say so
    try {
      let sp = bogSpec(r); if (bogSkiftAnlegg(sp.enheter.map(e => e.navn))) sp = bogSpec(r);
      if (typeof planTilFil === 'function' && PLAN.planer.length) sp.valg.planer = planTilFil(true);
      const d = await api('/api/nabo/bog/forhand', sp);
      if (mitt !== BOG.neste) return;
      BOG.feil = d.status === 'done' || d.error === 'laast' ? '' : String(d.error || 'ukjent feil');
      if (BOG.feil) { bogTegnHoyre(); bogTegnValg(); }
      if (d.status === 'done') { const foerste = !BOG.svar; BOG.svar = d; if (BOG.valg.byggbilde) { d.filer['Hjem/Bygg.jpg'] = BOG.valg.byggbilde; d.filer['maal:Hjem/Bygg.jpg'] = BOG.valg.byggmaal; } if (typeof planBilder === 'function') planBilder(d.filer); if (foerste) bogForstegang(d); bogTegnHoyre(); bogTegnValg(); if (BOG.fasit) tegnBogKilde(); }
      else if (d.error === 'laast') { bogGlem(); tegnBogSide(); }
    } catch (e) { BOG.feil = String((e && e.message) || e || 'ingen svar'); bogTegnHoyre(); bogTegnValg(); }
    finally { clearTimeout(vent); if (mitt === BOG.neste) bogArbeider(false); }
  };
  if (rask) kjor(); else BOG.tid = setTimeout(kjor, 280);
}

function bogArbeider(paa) {
  const s = $('bogArbeid'); if (!s) return;
  s.hidden = !paa; s.textContent = paa ? T('Tegner bildene på nytt', 'Drawing the pages again') : '';
  $('bogKilde').hidden = paa;
}

/* The first time the plant is read, what it is decides the pictures: no heating, no heating picture. */
function bogForstegang(d) {
  const a = d.anbefalt, b = BOG.valg.bilder;
  if (a.oppsett && !BOG.valg.oppsettValgt) BOG.valg.oppsett = a.oppsett;
  if (a.energi && !BOG.valg.energiValgt) BOG.valg.energi = a.energi;
  b.ventilasjon = b.ventilasjon && a.vent.length > 0;
  b.varme = b.varme && (a.varme.length + a.kjol.length + a.tappevann.length) > 0;
}

/* ------------------------------------------------------------ the source: the plant itself, a Variabel file as the back-up */
const bogAntallRader = () => naboResultatVist().rader.length + BOG.reserve.reduce((a, e) => a + e.rader.length, 0);

async function bogLesEnhet(d) {
  const startet = await api('/api/device/points', {address: d.address, device_instance: d.device_instance, background: true});
  if (startet.status !== 'started') throw new Error('start');
  const r = await pollJob(startet.job_id, null, null);
  if (!r || !r.points || r.cancelled) throw new Error('lest');
  cachePoints(d.address, r.points);
  S.cacheMeta[d.address] = {type_counts: r.type_counts || {}, total_objects: r.total_objects || 0, readAt: Date.now()};
  if (r.identity && Object.keys(r.identity).length) S.identity[d.address] = r.identity;
}

/* Reads every device the scan found that has not been read yet, three at a time, the way NABE does it. */
async function bogLesAlle() {
  if (BOG.leser) return;
  const kø = (S.devices || []).filter(d => !(S.cache[d.address] || []).length);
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
  const dev = S.devices || [];
  const lest = dev.filter(d => (S.cache[d.address] || []).length);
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
      <label class="btn">${T('Velg .bog', 'Choose .bog')}<input type="file" accept=".bog" hidden data-bogfasit="1"></label></span></div>
    <div class="bog-kilde-rad reserve"><span><b>${T('Reserve: Variabel-fil', 'Back-up: Variabel file')}</b>
      <small>${BOG.reserve.length ? BOG.reserve.map(e => esc(e.navn) + ' · ' + e.rader.length).join(', ') : T('Brukes bare der anlegget ikke ga noe.', 'Used only where the plant gave nothing.')}</small></span>
      <span class="bog-kilde-knapper">${BOG.reserve.length ? `<button class="btn" type="button" data-bogtom="1">${T('Fjern', 'Remove')}</button>` : ''}
      <label class="btn">${T('Velg fil', 'Choose file')}<input type="file" accept=".csv,.txt" multiple hidden data-bogfil="1"></label></span></div>
  </div>`;
}
function fasitTekst() {
  const f = BOG.fasit, r = BOG.svar && BOG.svar.fasit && BOG.svar.fasit.aktiv ? BOG.svar.fasit : null;
  const grunn = `${esc(f.navn)} · ${T(`${f.punkter} punkter`, `${f.punkter} points`)}`;
  return r ? `${grunn} · ${T(`${r.funnet} funnet i anlegget, ${r.ukjent} uten treff, ${r.ekstra} bare i stasjonen`, `${r.funnet} found in the plant, ${r.ukjent} without a match, ${r.ekstra} only in the station`)}` : grunn;
}
async function bogFasitFil(fil) {
  const buf = new Uint8Array(await fil.arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  const d = await api('/api/nabo/bog/fasit', {token: BOG.token, navn: fil.name, data: btoa(bin)});
  if (d.status !== 'done') { toast(T('Fikk ikke lest eksporten: ', 'Could not read the export: ') + (d.error || '?'), true); return; }
  BOG.fasit = d.fasit; BOG.valg.fasit = true; bogLagreValg();
  bogForhand(naboResultatVist(), true); tegnBogKilde();
}
async function bogFasitTom() {
  await api('/api/nabo/bog/fasit', {token: BOG.token, data: ''});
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
  const sysTekst = a ? [a.vent.length ? T(`${a.vent.length} ventilasjon`, `${a.vent.length} ventilation`) : '',
    a.varme.length ? T(`${a.varme.length} varme`, `${a.varme.length} heating`) : '',
    a.kjol.length ? T(`${a.kjol.length} kjøling`, `${a.kjol.length} cooling`) : '',
    a.tappevann.length ? T(`${a.tappevann.length} tappevann`, `${a.tappevann.length} domestic water`) : ''].filter(Boolean).join(' · ') : '';
  const html = `
    <section class="bog-kilde-seksjon"><div class="bog-kilde-vrap">${bogKildeHtml()}</div></section>
    <section class="bog-fant">
      <h3>${T('Slik ser anlegget ut', 'What the plant looks like')}</h3>
      ${a ? `<p>${T(`${a.punkter} punkter på ${a.enheter} ${a.enheter === 1 ? 'enhet' : 'enheter'}`, `${a.punkter} points on ${a.enheter} ${a.enheter === 1 ? 'device' : 'devices'}`)}${sysTekst ? ' · ' + sysTekst : ''}</p>
      <ul class="bog-chips">
        <li>${a.beckhoff ? T('Beckhoff-navn gjenkjent', 'Beckhoff naming recognised') : T('Navn leses som system.nr.komponent.signal', 'Names read as system.no.component.signal')}</li>
        <li>${a.forslag ? T(`${a.forslag} navn kan passe modulen bedre`, `${a.forslag} names could fit the module better`) : T('Navnene passer modulen', 'The names fit the module')}</li>
        <li>${a.trend || a.alarm ? T(`${a.trend} logger og ${a.alarm} alarmer valgt i NABO`, `${a.trend} histories and ${a.alarm} alarms chosen in NABO`) : T('Logger og alarmer etter standarden, ingen valgt i NABO', 'Histories and alarms by the standard, none chosen in NABO')}</li>
      </ul>` : (BOG.feil ? `<p>${T('Analysen feilet', 'The analysis failed')}: ${esc(BOG.feil)}</p>` : `<p>${T('Leser anlegget…', 'Reading the plant…')}</p>`)}
    </section>
    <section><h3>${T('Hva skal lages', 'What to make')}</h3>
      ${bogRad('bog', T('Bog-fil', 'Bog file'), T('Punktene, mappene, loggene og alarmene, klar til å limes inn i stasjonen.', 'The points, folders, histories and alarms, ready to paste into the station.'), bogBryter('lagBog', v.lagBog))}
      ${bogRad('hjem', T('Hjemside', 'Home page'), T('Én flis per system med lenke og de viktigste alarmene.', 'One tile per system with a link and the main alarms.'), bogBryter('bilder.hjem', b.hjem))}
      ${a && a.vent.length ? bogRad('vent', T('Ventilasjonsbilder', 'Ventilation pictures'), T(`${a.vent.join(', ')}. Fra modulens mal eller dine tidligere anlegg der en passer, ellers tegnet av punktene.`, `${a.vent.join(', ')}. From the module's template or your earlier plants where one fits, else drawn from the points.`), bogBryter('bilder.ventilasjon', b.ventilasjon)) : ''}
      ${a && (a.varme.length || a.kjol.length || a.tappevann.length) ? bogRad('varme', T('Varme og kjøling med hovedstokk', 'Heating and cooling with main line'), T('Ett bilde per kontroller med hovedstokken nederst og en kolonne per kurs. Rekkefølge, navn og ventiler velger du ved siden av bildet.', 'One page per controller with the main line along the bottom and a column per circuit. Order, names and valves are chosen beside the page.'), bogBryter('bilder.varme', b.varme)) : ''}
      ${bogRad('teknisk', T('Tekniske signaler', 'Technical signals'), T('Alarmer, status og verdier samlet per system, med de samme radene som i dine egne anlegg.', 'Alarms, status and values collected per system, with the same rows as in your own plants.'), bogBryter('bilder.teknisk', b.teknisk))}
      ${a && a.rom ? bogRad('rom', T('Romliste', 'Room list'), T(`${a.rom} rom, én rad per rom, delt etter plan.`, `${a.rom} rooms, one row per room, split by floor.`), bogBryter('bilder.rom', b.rom)) : ''}
      ${bogRad('custom', T('Egne bilder for det som mangler', 'Pictures of your own for what is missing'), T('NABU tegner en tabell i Custom/Generert for punktene ingen andre bilder viser: systemer uten bilde og signaler uten komponent. Ta en kopi opp i Custom og tilpass.', 'NABU draws a table in Custom/Generert for the points no other picture shows: systems with no picture and signals with no component. Copy it up into Custom and adjust it.'), bogBryter('bilder.custom', b.custom !== false))}
      <label><span>${T('Varme, kjøling og tappevann', 'Heating, cooling and tap water')}</span>
        <select class="field" data-bog="energi"><option value="spredt">${T('Hver for seg: 320, 370 og 310', 'Each by itself: 320, 370 and 310')}</option><option value="samlet">${T('Samlet: 350, 370, 320 og 310 i ett bilde', 'Together: 350, 370, 320 and 310 on one page')}</option></select></label>
      <small>${T('Energisentralen har alt unntatt ventilasjon på ett stort lerret, der linja går gjennom det som henger sammen. Hva som henger på hva, kan endres ved siden av bildet.', 'The energy centre has everything but ventilation on one large canvas, with the line running through what hangs together. What hangs on what can be changed beside the page.')}</small>
      ${a && a.spjeld ? bogRad('spjeld', T('Spjeldliste', 'Damper list'), T(`${a.spjeld} spjeld med luftmengde, posisjon og settpunkt.`, `${a.spjeld} dampers with flow, position and setpoint.`), bogBryter('bilder.spjeld', b.spjeld)) : ''}
      ${bogRad('topo', T('Topologi', 'Topology'), T('Enhetene på nettverket, med status.', 'The devices on the network, with status.'), bogBryter('bilder.topologi', b.topologi))}
      ${bogRad('modul', T('Bruk modulen der den passer', 'Use the module where it fits'), T('Modulens includes for batteri, filter, røykvakt, veksler og settpunkt. Av gir egne tegninger overalt.', 'The module\'s includes for coil, filter, smoke detector, heat exchanger and setpoint. Off draws everything here.'), bogBryter('modul', v.modul))}
    </section>
    <section><h3>${T('Hvor filene skal inn', 'Where the files go')}</h3>
      <label><span>${T('Nettverket i stasjonen', 'The network in the station')}</span><input class="field" data-bog="nettverk" spellcheck="false"></label>
      <label><span>${T('Samlemappe', 'Folder around the devices')} <i>${T('valgfritt', 'optional')}</i></span><input class="field" data-bog="samlemappe" spellcheck="false"></label>
      <label><span>${T('Byggnavn i stien og alarmklassene', 'Building name in the path and alarm classes')}</span><input class="field" data-bog="bygg" spellcheck="false" placeholder="${esc(BOG.anleggVist || '')}"></label>
      <small>${T('Brukes i loggkildene og bildene. Stemmer det ikke med stasjonen, peker de feil.', 'Used in the history sources and pictures. If it does not match the station, they point the wrong way.')}</small>
    </section>
    <section><h3>${T('Tilpass standarden', 'Adjust the standard')}</h3>
      <label><span>${T('Mappeoppsett', 'Folder layout')}</span>
        <select class="field" data-bog="oppsett"><option value="stasjon">${T('Som stasjonene er bygget: komponenten som mappe, resten av navnet som slot', 'As the stations are built: the component as a folder, the rest of the name as the slot')}</option><option value="modul">${T('Modulen: komponent med egne slots (S, A, MAN, KMD)', 'The module: a component with slots of its own (S, A, MAN, KMD)')}</option></select></label>
      <small>${T('Valgt ut fra anlegget ditt. Bildene følger valget.', 'Picked from your plant. The pictures follow the choice.')}</small>
      ${bogRad('std', T('Modulens oppsett', "The module's setup"), T('System, løpenummer, komponent og Diverse som mapper, tekster som Alarm/Normal, logg hvert 5. minutt og alarmklasse på alarmene.', 'System, number, component and Diverse as folders, texts like Alarm/Normal, history every 5 minutes and alarm class on the alarms.'), bogBryter('standard', v.standard))}
      ${bogRad('slot', T('Slotnavn etter modulen', 'Slot names after the module'), T('S, C, MV, A, KMD i stedet for egne navn der det er sikkert. Du ser dem under Forslag.', 'S, C, MV, A, KMD instead of your own names where it is certain. See them under Suggestions.'),
        `<input type="checkbox" class="bog-bryter" data-bog="slotNavn" data-verdi="modul"${v.slotNavn === 'modul' ? ' checked' : ''}>`)}
      <label><span>${T('Skrivbare punkter', 'Writable points')}</span>
        <select class="field" data-bog="skrivbare"><option value="alle">${T('Utganger og verdier', 'Outputs and values')}</option><option value="utganger">${T('Bare utganger', 'Outputs only')}</option><option value="ingen">${T('Ingen, bare lesing', 'None, read only')}</option></select></label>
      <label><span>${T('Logg', 'History')}</span>
        <select class="field" data-bog="logg"><option value="trend">${T('Standard og de merket i NABO', 'Standard and the ones marked in NABO')}</option><option value="alle">${T('Alle punkter', 'All points')}</option><option value="ingen">${T('Ingen', 'None')}</option></select></label>
      <label><span>${T('Analoge punkter med alarmklasse', 'Analog points with an alarm class')}</span>
        <select class="field" data-bog="alarmAnalog"><option value="hopp">${T('Hopp over', 'Skip')}</option><option value="grenser">${T('Alarm utenfor grenser', 'Alarm outside limits')}</option></select></label>
      <label><span>${T('Navn på alarmklasse', 'Alarm class name')}</span><input class="field" data-bog="alarmKlasseMal" spellcheck="false"></label>
      <small>{bygg} ${T('er byggnavnet', 'is the building name')}, {n} ${T('er klassenummeret', 'is the class number')}.</small>
      ${BOG.profil ? bogRad('profil', T('Lokal profil', 'Local profile'), T('Punkttyper og ekstra felt fra bog_profil.json. Av gir standardtypene i Niagara.', 'Point types and extra slots from bog_profil.json. Off gives the standard Niagara types.'), bogBryter('profil', v.profil)) : ''}
    </section>`;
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

function bogKoblSkjema(el) {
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
function bogKort(rap, d) {
  const k = [];
  const r = naboResultatVist();
  const feilRader = r.rader.filter(x => x.feil.length).length;
  const leggTil = (art, tittel, tekst, knapp, id) => k.push({art, tittel, tekst, knapp, id});
  if (feilRader) leggTil('ma', T(`${feilRader} rader har feil i NABO`, `${feilRader} rows have errors in NABO`),
    T('De havner i bog-fila som de er. Se dem over først.', 'They end up in the bog file as they are. Look them over first.'), T('Vis dem', 'Show them'), 'feil');
  if (rap.dobbelObjekt.length) leggTil('ma', T(`${rap.dobbelObjekt.length} punkter deler objekt`, `${rap.dobbelObjekt.length} points share an object`),
    T('Samme type og instans to ganger på en enhet. Niagara får to punkter som leser det samme.', 'The same type and instance twice on one device. Niagara gets two points reading the same thing.') + ' ' + rap.dobbelObjekt.slice(0, 3).join(', '));
  if (rap.navnekonflikt.length) leggTil('bor', T(`${rap.navnekonflikt.length} navn ble like`, `${rap.navnekonflikt.length} names came out alike`),
    T('To punkter ender på samme navn i samme mappe. Det siste fikk _2. Rett taggen i NABO.', 'Two points end up with the same name in the same folder. The later one got _2. Fix the tag in NABO.') + ' ' + rap.navnekonflikt.slice(0, 3).join(', '));
  if (rap.hoppetAlarm) leggTil('bor', T(`${rap.hoppetAlarm} analoge punkter har alarmklasse`, `${rap.hoppetAlarm} analog points have an alarm class`),
    T('Et analogt punkt trenger grenser for å varsle. Nå er de hoppet over.', 'An analog point needs limits to alarm. For now they are skipped.'),
    BOG.valg.alarmAnalog === 'grenser' ? '' : T(`Bruk ${BOG.valg.alarmLav} og ${BOG.valg.alarmHoy}`, `Use ${BOG.valg.alarmLav} and ${BOG.valg.alarmHoy}`), 'grenser');
  const uk = Object.entries(rap.ukjenteEnheter);
  if (uk.length) leggTil('bor', T(`${uk.length} enheter er ukjente`, `${uk.length} units are unknown`),
    T('Punktene får ingen enhet i Niagara: ', 'Those points get no unit in Niagara: ') + uk.map(([n, c]) => `${n} (${c})`).join(', '));
  if (rap.utenTekst) leggTil('bor', T(`${rap.utenTekst} punkter mangler tilstandstekst`, `${rap.utenTekst} points have no state text`),
    T('De får Av/På, Normal/Alarm eller Av/Manuell/Auto etter hva de er. Legg til _StateTexts hvis anlegget sier noe annet.', 'They get Av/På, Normal/Alarm or Av/Manuell/Auto by what they are. Add _StateTexts if the plant says something else.'));
  if (rap.lange) leggTil('bor', T(`${rap.lange} lange navn`, `${rap.lange} long names`), T('Over 60 tegn som Niagara-navn. Det går, men gir trege lister.', 'Over 60 characters as a Niagara name. It works, but makes slow lists.'));
  if (rap.feil.length) leggTil('ma', T(`${rap.feil.length} punkter ble ikke med`, `${rap.feil.length} points were left out`), rap.feil.slice(0, 3).join('; '));
  const kl = Object.entries(rap.alarmklasser);
  if (kl.length) leggTil('info', T('Alarmklassene må finnes i stasjonen', 'The alarm classes must exist in the station'), kl.map(([n, c]) => `${PX.dek(n)} (${c})`).join(', '));
  const n = Object.keys(d.bilder).length;
  if (n) leggTil('info', T('Bildene legges i stasjonen', 'Where the pictures go in the station'),
    T(`${n} bilder i én mappe, ferdig bygd: pakk ut zip-fila og lim mappa «${d.mappe.split('/').pop()}» inn i px/Bygg i stasjonen (slett en gammel mappe med samme navn først). Bogen setter hvert systembilde som Systembilde på systemmappa, og auto_gen.nav i mappa er navigasjonen med Hjem og systemene. Bildene bruker modulens includes, så modulen må ligge i stasjonen.`, `${n} pictures in one folder, ready made: unzip and paste the folder “${d.mappe.split('/').pop()}” into px/Bygg in the station (delete an old folder of the same name first). The bog sets each system picture as the Systembilde of its system folder, and auto_gen.nav in the folder is the navigation with Home and the systems. The pictures use the module's includes, so the module must be in the station.`));
  leggTil('info', T('Etter innliming', 'After pasting'),
    T('1. Slett testpunkter med samme navn først. 2. Slå på loggene (Batch Editor, history:HistoryExt, enabled). 3. Match enheten mot riktig device. 4. Oppdater bildene i Workbench.',
      '1. Delete test points with the same name first. 2. Turn the histories on (Batch Editor, history:HistoryExt, enabled). 3. Match the device to the right one. 4. Refresh the pictures in Workbench.'));
  return k;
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
  return best;
}

function bogSideGruppe(n) {
  const d = n.split('/');
  if (d.length === 1 || d[0] === 'Oversikt') return ['oversikt', T('Oversikt', 'Overview')];
  if (/^36\d$/.test(d[0])) return ['vent', T('Ventilasjon', 'Ventilation')];
  if (/^(3[1-8]0|732)$/.test(d[0])) return ['varme', T('Varme og kjøling', 'Heating and cooling')];
  if (d[0] === 'Custom') return ['egne', T('Tabeller for punkter uten bilde', 'Tables for points without a picture')];
  return [d[0], d[0].replace(/_/g, ' ')];
}

function bogSideNavn(n) {
  const f = n.split('/').pop().replace(/\.px$/, '');
  const m = f.match(/^(\d{3})_(\d{2,3})(?:_(.+))?$/);
  if (m) return [`${m[1]}.${m[2]}`, (m[3] || '').replace(/_/g, ' ')];
  return [f === 'Hjemside' ? T('Hjemside', 'Home page') : f === 'Energimaalere' ? T('Energimålere', 'Energy meters') : f.replace(/_/g, ' ').replace(/([a-zæøå])([A-ZÆØÅ])/g, '$1 $2'), ''];
}

function bogKilde(sc) {
  // Which template the page was made from, and what of it the plant did not have.
  if (!sc || !sc.kilde) return '';
  const en = {hjemside: 'the home page', ventilasjon: 'ventilation'};
  if (sc.kilde === 'Statsbyggs maler') {
    const u = sc.utenPlass || [];
    return `<b>${T('Satt sammen av Statsbygg-malene.', 'Put together from the Statsbygg templates.')}</b> ${u.length ? esc(T(`Ikke i bildet: ${u.slice(0, 6).join(', ')}${u.length > 6 ? ` og ${u.length - 6} til` : ''}.`, `Not in the picture: ${u.slice(0, 6).join(', ')}${u.length > 6 ? ` and ${u.length - 6} more` : ''}.`)) : ''} `;
  }
  const k = sc.kilde.startsWith('Modulens mal for ') ? T(sc.kilde, 'The module\'s template for ' + sc.kilde.slice(17))
    : sc.kilde.startsWith('Din mal for ') ? T(sc.kilde, 'Your template for ' + (en[sc.kilde.slice(12)] || sc.kilde.slice(12)))
    : T(sc.kilde, 'Your page ' + sc.kilde.replace(/^Ditt bilde /, ''));
  const m = sc.mangler ? T(` ${sc.mangler} ${sc.mangler === 1 ? 'del' : 'deler'} anlegget ikke har, er tatt bort.`, ` ${sc.mangler} ${sc.mangler === 1 ? 'part the plant does not have is' : 'parts the plant does not have are'} taken out.`) : '';
  return `<b>${esc(k)}.</b>${esc(m)} `;
}

/* The tabs over the page: the pictures, what they are made from, the check, and the floor plans. */
function bogTegnFaner() {
  const el = $('bogFaner'); if (!el) return;
  const d = BOG.svar, rap = d && d.rapport, bilder = d ? Object.keys(d.bilder).length : 0;
  const ma = d ? bogKort(rap, d).filter(x => x.art === 'ma').length : 0;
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
  if (!d) { el.innerHTML = BOG.feil ? bogFeilHtml() : `<div class="nabo-bog-tom bog-leser">${NABU_SVG}<p>${T('Leser anlegget og legger opp bildene…', 'Reading the plant and laying out the pages…')}</p></div>`; return; }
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
    const kort = bogKort(rap, d), gr = [['ma', T('Må rettes', 'Must be fixed')], ['bor', T('Bør sees på', 'Should be looked at')], ['info', T('Husk', 'Remember')]];
    const ma = kort.filter(x => x.art === 'ma').length, tall = (n, en, fl) => `<span><b>${n}</b> ${n === 1 ? en : fl}</span>`;
    innhold = `<div class="nk bk"><header class="nk-topp"><h1>${ma ? T(`${ma} ting må rettes`, `${ma} ${ma === 1 ? 'thing' : 'things'} to fix`) : T('Klart til å lages', 'Ready to be made')}</h1>
      <p>${ma ? T('Filene kan lages likevel, men dette blir feil i stasjonen.', 'The files can be made anyway, but this will be wrong in the station.') : T('Ingenting i anlegget står i veien.', 'Nothing in the plant is in the way.')}</p>
      <p class="bk-tall">${tall(rap.punkter, T('punkt', 'point'), T('punkter', 'points'))}${tall(rap.enheter.length, T('enhet', 'device'), T('enheter', 'devices'))}${tall(rap.logger, T('logg', 'history'), T('logger', 'histories'))}${tall(rap.alarmer, T('alarm', 'alarm'), T('alarmer', 'alarms'))}${tall(rap.skrivbare, T('skrivbart', 'writable'), T('skrivbare', 'writable'))}</p></header>
      ${gr.map(([a, t]) => { const l = kort.filter(x => x.art === a); return l.length ? `<section class="bk-gr"><h3>${t}</h3>${l.map(x => `<div class="bk-rad"><span><b>${esc(x.tittel)}</b><small>${esc(x.tekst)}</small></span>
        ${x.knapp ? `<button type="button" class="btn" data-bogkort="${x.id}">${esc(x.knapp)}</button>` : ''}</div>`).join('')}</section>` : ''; }).join('')}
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
    else if (kort.dataset.bogkort === 'grenser') { BOG.valg.alarmAnalog = 'grenser'; bogLagreValg(); bogTegnValg(); bogForhand(naboResultatVist(), true); }
  }
}
function bogEndre(e) {
  const k = e.target.dataset.fr;
  if (!k) return;
  if (e.target.checked) delete BOG.valg.slotOverstyr[k]; else BOG.valg.slotOverstyr[k] = '-';
  bogLagreValg(); bogForhand(naboResultatVist(), true);
}

/* ------------------------------------------------------------ making the files */
/* The report that opens when the files are made: what the person pasting them has to look at, said once each. */
const BOG_NIVA = {maa: ['Må sjekkes', 'Must be checked'], bor: ['Bør sjekkes', 'Should be checked'], info: ['Husk', 'Remember']};
function bogRapportVis(sjekk, antall) {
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
  const grupper = ['maa', 'bor', 'info'].map(n => [n, (sjekk || []).filter(x => x.niva === n)]).filter(([, l]) => l.length);
  const antMaa = (sjekk || []).filter(x => x.niva === 'maa').length;
  lag.innerHTML = `<div class="gs-modal bog-rapport"><div class="gs-head"><span class="gd-tittel">${T('Rapport fra NABU', 'Report from NABU')}</span>
      <button type="button" class="gs-close" style="margin-left:auto"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
    <div class="bog-rapport-kropp">
      <p class="bog-rapport-inn">${antMaa ? T(`${antall} filer er laget. ${antMaa} ting må sjekkes før du limer inn.`, `${antall} files are made. ${antMaa} things must be checked before you paste.`) : T(`${antall} filer er laget. Ingenting må sjekkes, men les gjennom det som bør.`, `${antall} files are made. Nothing must be checked, but read through what should.`)}</p>
      ${grupper.map(([n, l]) => `<section class="bog-rapport-gr bog-rapport-${n}"><h3>${T(...BOG_NIVA[n])} <i>${l.length}</i></h3>
        <ul>${l.map(x => `<li><b>${esc(T(x.tittel, x.tittelEn || x.tittel))}</b><span>${esc(T(x.tekst, x.tekstEn || x.tekst))}</span></li>`).join('')}</ul></section>`).join('')}
    </div>
    <div class="gs-fot bog-rapport-fot"><button type="button" class="btn" data-rapportkopi="1">${T('Kopier rapporten', 'Copy the report')}</button>
      <small>${T('Samme tekst ligger som Custom/Rapport.txt i mappa.', 'The same text is in the folder as Custom/Rapport.txt.')}</small></div></div>`;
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
    const d = await api('/api/nabo/bog/lag', sp);
    const anlegg = sp.anlegg;
    if (d.status !== 'done') {
      if (d.error === 'laast') { bogGlem(); tegnBogSide(); }
      else toast(T('Fikk ikke laget filene: ', 'Could not make the files: ') + (d.error || '?'), true);
      return;
    }
    const ren = (n) => n.replace(/[\\/:*?"<>|]/g, '_');
    let antall = 0;
    if (d.data) {
      const bin = atob(d.data); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await naboLagre(ren(`${[anlegg, 'bog', stempel()].filter(Boolean).join(' ')}.bog`), bytes, 'application/octet-stream');
      antall++;
    }
    if (d.bilderZip && !(bare && bare.bareBog)) {
      // The pictures keep their folders: a page that includes another asks for it by path.
      const bin = atob(d.bilderZip); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await naboLagre(ren(`${[anlegg, 'px-mappe', stempel()].filter(Boolean).join(' ')}.zip`), bytes, 'application/zip');
      antall += Object.keys(d.px || {}).length;
    } else if (!(bare && bare.bareBog)) for (const [navn, tekst] of Object.entries(d.px || {})) { await naboLagre(ren(navn), tekst, 'text/xml'); antall++; }
    BOG.svar = Object.assign({}, BOG.svar, {rapport: d.rapport || BOG.svar.rapport});
    BOG.sjekk = d.sjekk || [];
    bogRapportVis(BOG.sjekk, antall);
    setTimeout(() => buSier(d.kontroll && d.kontroll.length ? 'bogKontrollFeil' : 'bogLaget', {n: antall}, {tvang: true}), 900);
    if (d.kontroll && d.kontroll.length) toast(T(`Filene er laget, men kontrollen fant ${d.kontroll.length} ting: `, `The files are made, but the check found ${d.kontroll.length} things: `) + d.kontroll[0], true);
    else toast(T(`${antall} filer laget og kontrollert → ${mappeNavn()}`, `${antall} files made and checked → ${mappeNavn()}`));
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
