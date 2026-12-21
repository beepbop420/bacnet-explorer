/* NABU, Not Another Bog Utility: the third page, beside NABE and NABO.
   It reads the plant NABO holds and makes the delivery: a .bog with the points, and the pictures that go with it.
   The page asks only what the plant makes relevant, and starts from the standard. It sits behind a code that
   the server checks; the browser holds a token for the session, never the code. Nothing here writes to a plant. */
'use strict';

const BOG_STD = {nettverk: 'BacnetNetwork', samlemappe: '', bygg: '', enheter: 'kjente', skrivbare: 'alle',
  logg: 'trend', loggIntervall: 300, loggKapasitet: 210240, loggPrefiks: '', alarm: 'merket', alarmAnalog: 'hopp',
  alarmLav: -40, alarmHoy: 100, alarmForsinkelse: 5, alarmTilbake: 1, alarmKlasseMal: '{bygg}_Pri_{n}', enhetsId: true, profil: true,
  standard: true, slotNavn: 'modul', oppsett: 'modul', energi: 'samlet', modul: true, lagBog: true,
  bilder: {hjem: true, ventilasjon: true, varme: true, topologi: false, teknisk: true, rom: true, spjeld: true, custom: true, annet: false},
  slotOverstyr: {}, kursStokk: {}, kursNavn: {}, stokker: [{id: 'S1', navn: 'Hovedstokk'}]};
const BOG = {
  token: '', profil: false, svar: null, reserve: [], leser: null, fasit: null, melding: '', bygger: false, tid: 0, neste: 0, fane: 'oversikt', side: '',
  valg: Object.assign({}, BOG_STD, (() => { try { return JSON.parse(localStorage.getItem('nabe_nabu_valg') || '{}'); } catch { return {}; } })()),
};
BOG.valg.bilder = Object.assign({}, BOG_STD.bilder, BOG.valg.bilder);
try { BOG.token = sessionStorage.getItem('nabo_bog_token') || ''; } catch { /* private window */ }

const bogLagreValg = () => { try { localStorage.setItem('nabe_nabu_valg', JSON.stringify(BOG.valg)); } catch { /* full */ } };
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
        <div class="bog-merke"><span id="bogHusStor" title="NABU">${NABU_SVG}</span><div><div class="bog-ord">NABU</div>
          <div class="bog-under">Not Another Bog Utility</div></div></div>
        <div class="bog-kilde" id="bogKilde"></div>
        <div class="bog-topp-knapper"><button class="btn" id="bogLaasIgjen" type="button" hidden>${T('Lås', 'Lock')}</button></div>
      </header>
      <div class="bog-inn" id="bogInn"></div>
    </div>`;
    $('bogLaasIgjen').onclick = () => { bogGlem(); tegnBogSide(); };
  }
  $('bogLaasIgjen').hidden = !BOG.token;
  const enheter = new Set([...r.rader.map(x => x.enhetNavn), ...BOG.reserve.map(e => e.navn)]).size, ant = bogAntallRader();
  $('bogKilde').innerHTML = ant
    ? `<span>${BOG.reserve.length && !r.rader.length ? T('Fra Variabel-fil', 'From a Variabel file') : T('Fra anlegget', 'From the plant')}</span><b>${T(`${ant} punkter på ${enheter} ${enheter === 1 ? 'enhet' : 'enheter'}`, `${ant} points on ${enheter} ${enheter === 1 ? 'device' : 'devices'}`)}</b>`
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
    grupper.get(id).rader.push(x.linje.split(';'));
  }
  const antallNavn = new Map();
  for (const g of grupper.values()) antallNavn.set(g.navn, (antallNavn.get(g.navn) || 0) + 1);
  const per = new Map();
  for (const g of grupper.values()) {
    if (antallNavn.get(g.navn) > 1 && g.instans != null) g.navn = `${g.navn}_${g.instans}`;
    per.set(g.navn, g);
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
    const mitt = ++BOG.neste;
    try {
      const d = await api('/api/nabo/bog/forhand', bogSpec(r));
      if (mitt !== BOG.neste) return;
      BOG.feil = d.status === 'done' || d.error === 'laast' ? '' : String(d.error || 'ukjent feil');
      if (BOG.feil) { bogTegnHoyre(); bogTegnValg(); }
      if (d.status === 'done') { const foerste = !BOG.svar; BOG.svar = d; if (foerste) bogForstegang(d); bogTegnHoyre(); bogTegnValg(); if (BOG.fasit) tegnBogKilde(); }
      else if (d.error === 'laast') { bogGlem(); tegnBogSide(); }
    } catch (e) { BOG.feil = String((e && e.message) || e || 'ingen svar'); bogTegnHoyre(); bogTegnValg(); }
  };
  if (rask) kjor(); else BOG.tid = setTimeout(kjor, 280);
}

/* The first time the plant is read, what it is decides the pictures: no heating, no heating picture. */
function bogForstegang(d) {
  const a = d.anbefalt, b = BOG.valg.bilder;
  if (a.oppsett && !BOG.valg.oppsettValgt) BOG.valg.oppsett = a.oppsett;
  if (a.energi && !BOG.valg.energiValgt) BOG.valg.energi = a.energi;
  b.ventilasjon = b.ventilasjon && a.vent.length > 0;
  b.varme = b.varme && (a.varme.length + a.kjol.length + a.tappevann.length) > 0;
  b.teknisk = b.teknisk && a.alarm + a.forslag > 0;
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
  return `<div class="nabo-bog">
  <div class="nabo-bog-valg" id="bogValg"></div>
  <div class="nabo-bog-hoyre" id="naboBogHoyre"></div>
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
  const varme = d ? d.systemer.filter(s => s.kurser && s.kurser.length) : [];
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
      ${a && (a.varme.length || a.kjol.length || a.tappevann.length) ? bogRad('varme', T('Varme og kjøling med hovedstokk', 'Heating and cooling with main line'), T('Hovedstokken tegnes nederst og kursene går opp fra den. Du velger hvilke kurser som hører til hvilken stokk.', 'The main line is drawn along the bottom and the circuits rise from it. You choose which circuits belong to which line.'), bogBryter('bilder.varme', b.varme)) : ''}
      ${bogRad('teknisk', T('Tekniske signaler', 'Technical signals'), T('Alarmer, status og verdier samlet per system, med de samme radene som i dine egne anlegg.', 'Alarms, status and values collected per system, with the same rows as in your own plants.'), bogBryter('bilder.teknisk', b.teknisk))}
      ${a && a.rom ? bogRad('rom', T('Romliste', 'Room list'), T(`${a.rom} rom, én rad per rom, delt etter plan.`, `${a.rom} rooms, one row per room, split by floor.`), bogBryter('bilder.rom', b.rom)) : ''}
      ${bogRad('custom', T('Egne bilder for det som mangler', 'Pictures of your own for what is missing'), T('NABU tegner en tabell i Custom/Generert for punktene ingen andre bilder viser: systemer uten bilde og signaler uten komponent. Ta en kopi opp i Custom og tilpass.', 'NABU draws a table in Custom/Generert for the points no other picture shows: systems with no picture and signals with no component. Copy it up into Custom and adjust it.'), bogBryter('bilder.custom', b.custom !== false))}
      <label><span>${T('Varme, kjøling og tappevann', 'Heating, cooling and tap water')}</span>
        <select class="field" data-bog="energi"><option value="samlet">${T('Samlet på ett bilde: Energisentral', 'Together on one picture: Energisentral')}</option><option value="spredt">${T('Spredt, ett bilde per system', 'Spread out, one picture per system')}</option></select></label>
      <small>${T('Samlet gir ett hovedbilde med alle systemene under hverandre, og hjemsiden lenker dit.', 'Together gives one main picture with all the systems under one another, and the home page links to it.')}</small>
      ${a && a.spjeld ? bogRad('spjeld', T('Spjeldliste', 'Damper list'), T(`${a.spjeld} spjeld med luftmengde, posisjon og settpunkt.`, `${a.spjeld} dampers with flow, position and setpoint.`), bogBryter('bilder.spjeld', b.spjeld)) : ''}
      ${bogRad('topo', T('Topologi', 'Topology'), T('Enhetene på nettverket, med status.', 'The devices on the network, with status.'), bogBryter('bilder.topologi', b.topologi))}
      ${bogRad('modul', T('Bruk modulen der den passer', 'Use the module where it fits'), T('Modulens includes for batteri, filter, røykvakt, veksler og settpunkt. Av gir egne tegninger overalt.', 'The module\'s includes for coil, filter, smoke detector, heat exchanger and setpoint. Off draws everything here.'), bogBryter('modul', v.modul))}
    </section>
    ${varme.length ? `<section class="bog-kurser"><h3>${T('Kurser og hovedstokker', 'Circuits and main lines')}</h3>
      <small>${T('Hver kurs står på sin hovedstokk i bildet. Flytt dem hvis anlegget er delt.', 'Each circuit stands on its main line in the picture. Move them if the plant is split.')}</small>
      ${varme.map(s => `<div class="bog-kursgruppe"><b>${esc(s.id)} ${esc(s.navn)}</b>
        ${s.kurser.map(k => { const nk = s.id + '|' + k.id; return `<div class="bog-kurs"><input class="field" data-kursnavn="${esc(nk)}" value="${esc(v.kursNavn[nk] || k.navn)}" aria-label="${T('Navn på kurs', 'Circuit name')}">
          <select class="field" data-kursstokk="${esc(nk)}" aria-label="${T('Hovedstokk', 'Main line')}">${v.stokker.map(st => `<option value="${esc(st.id)}"${(v.kursStokk[nk] || v.stokker[0].id) === st.id ? ' selected' : ''}>${esc(st.navn)}</option>`).join('')}</select></div>`; }).join('')}</div>`).join('')}
      <div class="bog-stokker">${v.stokker.map(st => `<input class="field" data-stokknavn="${esc(st.id)}" value="${esc(st.navn)}" aria-label="${T('Navn på hovedstokk', 'Main line name')}">`).join('')}
        <button class="btn" type="button" data-nystokk="1">${T('Ny hovedstokk', 'New main line')}</button></div></section>` : ''}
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
    } else if (i.dataset.kursnavn) { BOG.valg.kursNavn[i.dataset.kursnavn] = i.value; bogLagreValg(); bogForhand(naboResultatVist(), false); }
    else if (i.dataset.kursstokk) { BOG.valg.kursStokk[i.dataset.kursstokk] = i.value; bogLagreValg(); bogForhand(naboResultatVist(), true); }
    else if (i.dataset.stokknavn) { const s = BOG.valg.stokker.find(x => x.id === i.dataset.stokknavn); if (s) { s.navn = i.value; bogLagreValg(); bogForhand(naboResultatVist(), false); } }
  };
  el.addEventListener('input', (e) => { if (e.target.type !== 'checkbox' && e.target.tagName !== 'SELECT') handle(e); });
  el.addEventListener('change', handle);
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-nystokk]')) {
      const n = BOG.valg.stokker.length + 1;
      BOG.valg.stokker.push({id: 'S' + n, navn: T('Hovedstokk ', 'Main line ') + n}); bogLagreValg(); bogTegnValg(); bogForhand(naboResultatVist(), true);
    }
  });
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
    bogKoblSkjema($('bogValg'));
    bogTegnValg();
    $('naboBogHoyre').addEventListener('click', bogKlikk);
    $('naboBogHoyre').addEventListener('change', bogEndre);
  }
  if (!BOG.svar) bogTegnHoyre();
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
    T('De får true/false eller «Verdi 1». Legg til _StateTexts for riktig tekst.', 'They get true/false or "Verdi 1". Add _StateTexts for the right text.'));
  if (rap.lange) leggTil('bor', T(`${rap.lange} lange navn`, `${rap.lange} long names`), T('Over 60 tegn som Niagara-navn. Det går, men gir trege lister.', 'Over 60 characters as a Niagara name. It works, but makes slow lists.'));
  if (rap.feil.length) leggTil('ma', T(`${rap.feil.length} punkter ble ikke med`, `${rap.feil.length} points were left out`), rap.feil.slice(0, 3).join('; '));
  const kl = Object.entries(rap.alarmklasser);
  if (kl.length) leggTil('info', T('Alarmklassene må finnes i stasjonen', 'The alarm classes must exist in the station'), kl.map(([n, c]) => `${n} (${c})`).join(', '));
  const n = Object.keys(d.bilder).length;
  if (n) leggTil('info', T('Bildene legges i stasjonen', 'Where the pictures go in the station'),
    T(`${n} bilder i én mappe, ferdig bygd: pakk ut zip-fila og lim mappa «${d.mappe.split('/').pop()}» inn i px/Bygg i stasjonen (slett en gammel mappe med samme navn først). Bogen setter hvert systembilde som Systembilde på systemmappa, og auto_gen.nav i mappa er navigasjonen med Hjem og systemene. Bildene bruker modulens includes, så modulen må ligge i stasjonen.`, `${n} pictures in one folder, ready made: unzip and paste the folder “${d.mappe.split('/').pop()}” into px/Bygg in the station (delete an old folder of the same name first). The bog sets each system picture as the Systembilde of its system folder, and auto_gen.nav in the folder is the navigation with Home and the systems. The pictures use the module's includes, so the module must be in the station.`));
  leggTil('info', T('Etter innliming', 'After pasting'),
    T('1. Slett testpunkter med samme navn først. 2. Slå på loggene (Batch Editor, history:HistoryExt, enabled). 3. Match enheten mot riktig device. 4. Oppdater bildene i Workbench.',
      '1. Delete test points with the same name first. 2. Turn the histories on (Batch Editor, history:HistoryExt, enabled). 3. Match the device to the right one. 4. Refresh the pictures in Workbench.'));
  return k;
}

const FARGE = {grey: 'var(--fg-3)', silver: 'var(--fg-3)', '#404040': 'var(--fg)', white: 'var(--panel)', darkorange: '#c25e00', dodgerblue: '#1e6fd0'};
const farge = (c) => FARGE[String(c || '').toLowerCase()] || c || 'var(--fg)';

/* The pictures are drawn from the same list of shapes that becomes the .px file. */
/* The pages by kind, so 40 of them can be found: the overview pages, ventilation, heating, and the generated tables.
   A system page shows its number first and the device it belongs to small after it. */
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
  if (d.length === 1) return ['oversikt', T('Oversikt', 'Overview')];
  if (d[0] === '360') return ['vent', T('Ventilasjon', 'Ventilation')];
  if (/^3[1-8]0$/.test(d[0])) return ['varme', T('Varme og kjøling', 'Heating and cooling')];
  if (d[0] === 'Custom') return ['egne', T('Tabeller for punkter uten bilde', 'Tables for points without a picture')];
  return [d[0], d[0].replace(/_/g, ' ')];
}

function bogSideNavn(n) {
  const f = n.split('/').pop().replace(/\.px$/, '');
  const m = f.match(/^(\d{3})_(\d{2,3})(?:_(.+))?$/);
  if (m) return [`${m[1]}.${m[2]}`, m[3] || ''];
  return [f === 'Hjemside' ? T('Hjemside', 'Home page') : f.replace(/_/g, ' ').replace(/([a-zæøå])([A-ZÆØÅ])/g, '$1 $2'), ''];
}

function bogSideVelger(navn, valgt) {
  const grupper = new Map();
  for (const n of navn) {
    const [k, tittel] = bogSideGruppe(n);
    if (!grupper.has(k)) grupper.set(k, {tittel, sider: []});
    grupper.get(k).sider.push(n);
  }
  return `<div class="bog-sidevelger">${[...grupper.values()].map(g => `<div class="bog-sidegr"><span>${esc(g.tittel)}</span>
    <div class="bog-sider" role="tablist" aria-label="${esc(g.tittel)}">${g.sider.map(n => { const [h, u] = bogSideNavn(n);
      return `<button type="button" role="tab" aria-selected="${n === valgt}" class="${n === valgt ? 'sel' : ''}" data-side="${esc(n)}" title="${esc(n)}">${esc(h)}${u ? `<small>${esc(u)}</small>` : ''}</button>`; }).join('')}</div></div>`).join('')}</div>`;
}

function bogKilde(sc) {
  // Which template the page was made from, and what of it the plant did not have.
  if (!sc || !sc.kilde) return '';
  const en = {hjemside: 'the home page', ventilasjon: 'ventilation'};
  const k = sc.kilde.startsWith('Modulens mal for ') ? T(sc.kilde, 'The module\'s template for ' + sc.kilde.slice(17))
    : sc.kilde.startsWith('Din mal for ') ? T(sc.kilde, 'Your template for ' + (en[sc.kilde.slice(12)] || sc.kilde.slice(12)))
    : T(sc.kilde, 'Your page ' + sc.kilde.replace(/^Ditt bilde /, ''));
  const m = sc.mangler ? T(` ${sc.mangler} deler anlegget ikke har er tatt bort.`, ` ${sc.mangler} parts the plant does not have are taken out.`) : '';
  return `<b>${esc(k)}.</b>${esc(m)} `;
}

function bogSvg(sc) {
  // The file itself, read back and drawn: what Niagara will show, with the module's parts as small symbols.
  if (sc.svg) return sc.svg.replace('class="bog-svg"', `class="bog-svg bog-svg-px" role="img" aria-label="${esc(sc.navn)}"`);
  const sk = [];
  for (const s of sc.f) {
    if (s.t === 'line') sk.push(`<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="${farge(s.c)}" stroke-width="${s.w}"${s.st ? ' stroke-dasharray="8 4"' : ''} stroke-linecap="round"/>`);
    else if (s.t === 'rect') sk.push(`<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="8" fill="${s.fyll ? farge(s.fyll) : 'none'}" stroke="${farge(s.c)}" stroke-width="2"${s.st ? ' stroke-dasharray="8 4"' : ''}/>`);
    else if (s.t === 'ell') sk.push(`<ellipse cx="${s.x + s.w / 2}" cy="${s.y + s.h / 2}" rx="${s.w / 2}" ry="${s.h / 2}" fill="${s.fyll ? farge(s.fyll) : 'none'}" stroke="${farge(s.c)}" stroke-width="3"/>`);
    else if (s.t === 'poly') sk.push(`<polygon points="${s.pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${farge(s.c)}" stroke-width="3" stroke-linejoin="round"/>`);
    else if (s.t === 'txt') {
      const fs = s.s * 1.33, x = s.hal === 'center' ? s.x + s.w / 2 : s.hal === 'right' ? s.x + s.w : s.x;
      sk.push(`<text x="${x}" y="${s.y + s.h * .72}" font-size="${fs}" font-weight="${s.fet ? 700 : 400}" fill="${farge(s.c)}" text-anchor="${s.hal === 'center' ? 'middle' : s.hal === 'right' ? 'end' : 'start'}"${s.lenke ? ' text-decoration="underline"' : ''}>${esc(s.tekst)}</text>`);
    } else if (s.t === 'val') {
      sk.push(`<rect x="${s.x}" y="${s.y + 2}" width="${Math.min(s.w, 70)}" height="${s.h - 4}" rx="5" fill="var(--raised)" stroke="var(--line)"/><text x="${s.x + 8}" y="${s.y + s.h * .72}" font-size="${s.s * 1.2}" fill="var(--fg-3)">${T('verdi', 'value')}</text>`);
    } else if (s.t === 'inc') {
      sk.push(`<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="10" fill="var(--raised)" stroke="var(--accent)" stroke-width="2" stroke-dasharray="6 4"/><text x="${s.x + s.w / 2}" y="${s.y + s.h / 2}" font-size="13" text-anchor="middle" fill="var(--fg-2)">${esc(s.navn)}</text><text x="${s.x + s.w / 2}" y="${s.y + s.h / 2 + 18}" font-size="10" text-anchor="middle" fill="var(--fg-3)">${T('fra modulen', 'from the module')}</text>`);
    }
  }
  return `<svg class="bog-svg" viewBox="0 0 ${sc.w} ${sc.h}" role="img" aria-label="${esc(sc.navn)}" font-family="Tahoma, Segoe UI, sans-serif">${sk.join('')}</svg>`;
}

function bogTegnHoyre() {
  const el = $('naboBogHoyre');
  if (!el) return;
  const d = BOG.svar;
  if (!d) { el.innerHTML = BOG.feil ? bogFeilHtml() : `<div class="nabo-bog-tom"><p>${T('Leser anlegget…', 'Reading the plant…')}</p></div>`; return; }
  const rap = d.rapport;
  const bilder = Object.entries(d.bilder);
  if (BOG.side && !d.bilder[BOG.side]) BOG.side = '';
  const valgtSide = BOG.side || (bilder[0] && bilder[0][0]) || '';
  const fane = BOG.fane;
  const faner = [['oversikt', T('Oversikt', 'Overview')], ['bilder', `${T('Bilder', 'Pictures')} <em>${bilder.length}</em>`],
                 ['forslag', `${T('Forslag', 'Suggestions')} <em>${d.forslag.length}</em>`], ['mapper', T('Mapper', 'Folders')],
                 ...(d.anbefalt && d.anbefalt.rom ? [['plan', `${T('Planbilder', 'Floor plans')} <em>${PLAN.planer.length}</em>`]] : [])];
  let innhold = '';
  if (fane === 'oversikt') {
    innhold = `<div class="nabo-bog-sum">
      <div><b>${rap.punkter}</b><span>${T('punkter', 'points')}</span></div><div><b>${rap.enheter.length}</b><span>${T('enheter', 'devices')}</span></div>
      <div><b>${rap.logger}</b><span>${T('logger', 'histories')}</span></div><div><b>${rap.alarmer}</b><span>${T('alarmer', 'alarms')}</span></div>
      <div><b>${rap.skrivbare}</b><span>${T('skrivbare', 'writable')}</span></div></div>
      <div class="nabo-bog-kort">${bogKort(rap, d).map(x => `<div class="nr-kort ${x.art}"><b>${x.art === 'ma' ? '<i aria-hidden="true">▲</i> ' : ''}${esc(x.tittel)}</b><p>${esc(x.tekst)}</p>
        ${x.knapp ? `<div class="nr-valg"><button type="button" class="btn" data-bogkort="${x.id}">${esc(x.knapp)}</button></div>` : ''}</div>`).join('')}</div>`;
  } else if (fane === 'bilder') {
    innhold = bilder.length ? `<div class="bog-bilder">${bogSideVelger(bilder.map(([n]) => n), valgtSide)}
      <div class="bog-visning"><div class="bog-lerret">${bogSvg(d.bilder[valgtSide])}</div>
      <p class="bog-merk">${bogKilde(d.bilder[valgtSide])}${T('Tegnet av selve PX-fila, slik Niagara åpner den. Modulens deler vises som i Niagara, verdiene (–) kommer fra stasjonen.', 'Drawn from the PX file itself, the way Niagara opens it. The module\'s parts show as in Niagara, values (–) come from the station.')}</p></div></div>`
      : `<div class="nabo-bog-tom"><b>${T('Ingen bilder valgt', 'No pictures chosen')}</b><p>${T('Velg hva som skal lages til venstre.', 'Choose what to make on the left.')}</p></div>`;
  } else if (fane === 'forslag') {
    innhold = d.forslag.length ? `<p class="bog-merk">${T('Navn som passer modulens slots. Fjern haken der du vil beholde ditt eget.', 'Names that fit the module\'s slots. Untick where you want to keep your own.')}</p>
      <div class="bog-forslag">${d.forslag.map(f => { const av = BOG.valg.slotOverstyr[f.key] === '-'; return `<label class="bog-fr"><input type="checkbox" data-fr="${esc(f.key)}"${av ? '' : ' checked'}><span><code>${esc(f.komp)}</code> <s>${esc(f.fra)}</s> → <b>${esc(f.til)}</b><small>${esc(f.grunn)}</small></span></label>`; }).join('')}</div>`
      : `<div class="nabo-bog-tom"><b>${T('Ingen forslag', 'No suggestions')}</b><p>${T('Navnene passer allerede modulen, eller de er for uklare til å foreslå.', 'The names already fit the module, or they are too unclear to suggest.')}</p></div>`;
  } else if (fane === 'plan') {
    innhold = '<div class="plan-plass"></div>';
  } else {
    innhold = `<div class="nabo-bog-tre"><code>${rap.forhandsvisning.map(esc).join('\n')}</code>${rap.punkter > rap.forhandsvisning.length ? `<small>${T('og flere', 'and more')} …</small>` : ''}</div>`;
  }
  const antall = bilder.length;
  const html = `<div class="bog-faner" role="tablist">${faner.map(([k, l]) => `<button type="button" role="tab" data-fane="${k}" class="${k === fane ? 'sel' : ''}">${l}</button>`).join('')}</div>
    <div class="bog-innhold">${innhold}</div>
    <div class="nabo-bog-bunn">
      <small>${[BOG.valg.lagBog ? T('1 bog-fil', '1 bog file') : '', antall ? T(`${antall} bilder`, `${antall} pictures`) : ''].filter(Boolean).join(' + ') || T('Ingenting valgt', 'Nothing chosen')}</small>
      <button class="btn primary" id="naboBogLag" type="button"${BOG.bygger || (!BOG.valg.lagBog && !antall) ? ' disabled' : ''}>${BOG.bygger ? T('Lager…', 'Making…') : T('Lag filene', 'Make the files')}</button>
    </div>`;
  const rull = el.querySelector('.bog-innhold')?.scrollTop || 0;
  settRolig(el, html);
  const nytt = el.querySelector('.bog-innhold'); if (nytt) nytt.scrollTop = rull;
  const lag = $('naboBogLag'); if (lag) lag.onclick = bogLag;
  const plass = el.querySelector('.plan-plass');
  if (plass && typeof planTegn === 'function') { const rot = planTegn(); if (rot.parentNode !== plass) plass.appendChild(rot); }
}

function bogKlikk(e) {
  const f = e.target.closest('[data-fane]');
  if (f) { BOG.fane = f.dataset.fane; bogTegnHoyre(); return; }
  const s = e.target.closest('[data-side]');
  if (s) { BOG.side = s.dataset.side; bogTegnHoyre(); return; }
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

async function bogLag() {
  if (BOG.bygger) return;
  BOG.bygger = true; bogTegnHoyre();
  try {
    const sp = bogSpec(naboResultatVist());
    if (typeof planTilFil === 'function') sp.valg.planer = planTilFil();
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
    if (d.bilderZip) {
      // The pictures keep their folders: a page that includes another asks for it by path.
      const bin = atob(d.bilderZip); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await naboLagre(ren(`${[anlegg, 'px-mappe', stempel()].filter(Boolean).join(' ')}.zip`), bytes, 'application/zip');
      antall += Object.keys(d.px || {}).length;
    } else for (const [navn, tekst] of Object.entries(d.px || {})) { await naboLagre(ren(navn), tekst, 'text/xml'); antall++; }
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
    BOG.bygger = false; bogTegnHoyre();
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
