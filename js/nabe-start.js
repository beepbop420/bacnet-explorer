/* NABE - start screen, alarms, routers and usage
   Loaded after app.js and shares its globals (S, $, api, toast, nabeSier ...).
   Kept apart so app.js does not have to carry everything. */
'use strict';

/* =============================================================== NABE 1.1
   Alarms, routers, the start screen, and the small things that happen when
   the tool has been used a lot. New text is written in both languages here
   with T(), and the containers are left out of the language sweep, so nothing
   is translated twice. */
let NABE_VERSJON = '';
fetch('/api/status').then(r => r.json()).then(d => {
  NABE_VERSJON = (d.versjon || '') + (d.mini ? ' Mini' : '');
  // Mini: no local AI and no self-update, so their controls are not shown either.
  document.documentElement.classList.toggle('mini', !!d.mini);
}).catch(() => {});

/* ------------------------------------------------------------ alarm list */
const ALARM_CACHE = {};

/* The device's own alarm list and the points' status flags, together.
   GetEventInformation only lists objects with intrinsic reporting set up in
   the controller; a Corrigo, a WAGO or alarms made in the DDC program never
   show there, and the list comes back empty while points stand in alarm or
   fault. So the flags are read as well, and "no alarms" is only said when
   both are clean and every point's status was actually read. */
async function fyllAlarmer() {
  const boks = document.getElementById('alarmSect');
  const d = S.activeDev;
  if (!boks || !d) return;
  // KNX, Modbus and M-Bus have no alarm list to ask for: there the alarm points are what there is, and the box is there when one stands.
  // So it is with what has been (nabe-tid.js): the list the device keeps is about now.
  const da = iFortid(), harListe = erBacnet(d) && !da;
  if (!harListe && !(S.points || []).some((p) => hasFlag(p, 'in-alarm'))) { boks.hidden = true; return; }
  let data = harListe ? ALARM_CACHE[d.address] : {t: Date.now(), r: {status: 'ingen'}};
  if (!data || Date.now() - data.t > 60000) {
    try {
      const r = await api('/api/device/alarms', {address: d.address});
      data = ALARM_CACHE[d.address] = {t: Date.now(), r};
    } catch { data = {t: Date.now(), r: {status: 'error'}}; }
  }
  // The inspector may have moved on while we waited.
  if (S.activeDev !== d || !document.body.contains(boks)) return;
  const r = data.r;
  const listeOk = r.status === 'done', delvis = listeOk && r.hel === false;
  const alle = new Map();
  for (const a of (listeOk ? r.alarmer || [] : [])) alle.set(a.objid, Object.assign({kilde: 'liste'}, a));
  for (const p of S.points || []) {
    const f = flaggene(p).filter(x => x === 'in-alarm' || x === 'fault');
    if (!f.length) { if (vanligFlagg(p) && !alle.has(p.objid)) alle.set(p.objid, {objid: p.objid, tilstand: 'in-alarm', ukvittert: [], kilde: 'flagg'}); continue; }
    // The list says "normal, not acknowledged" while the flag says the point is in
    // alarm or fault right now: the flag is the present, the list is what it remembers.
    if (alle.has(p.objid)) {
      const a = alle.get(p.objid);
      if (a.tilstand === 'normal') a.tilstand = f.includes('fault') ? 'fault' : 'in-alarm';
      continue;
    }
    alle.set(p.objid, {objid: p.objid, tilstand: f.includes('fault') ? 'fault' : 'in-alarm', ukvittert: [], kilde: (p.status || []).some(x => x === 'in-alarm' || x === 'fault') ? 'flagg' : 'punkt'});
  }
  const alt = [...alle.values()];
  // What stands in alarm now, what is faulty, and what has come back to normal without
  // being acknowledged: three different things, and only the first is "active".
  const erFeil = a => /fault/.test(a.tilstand);
  const erNormal = a => a.tilstand === 'normal';
  const naar = (a) => (window.nabeFolg && window.nabeFolg.siden(d.address, a.objid)) || null, tid = (a) => { const s = naar(a); return s ? s.siden || s.kom || 0 : 0; };
  // The last to come is the first to be looked at. Those nobody knows the time of stand after them.
  // Its own list has everything it flags in it, and some flag whatever is switched on. Those stand by themselves.
  const mistro = !!window.nabeFlagg && window.nabeFlagg.mistro(d.address), bareVanlig = (a) => { const p = S.pointIndex && S.pointIndex.get(a.objid); return !!p && !hasFlag(p, 'in-alarm') && !!window.nabeTolk && window.nabeTolk.vanligFlagg(p, mistro, true); };
  const staar = alt.filter(a => !erFeil(a) && !erNormal(a)), vanlige = staar.filter(bareVanlig);
  const liste = staar.filter(a => !vanlige.includes(a)).sort((a, b) => tid(b) - tid(a));
  const feil = alt.filter(erFeil);
  const venter = alt.filter(a => erNormal(a) && (a.ukvittert || []).length);
  const lest = (S.points || []).length > 0 && S.points.every(p => p.status_lest === true || !VERDITYPER.has(p.type));
  boks.hidden = false;
  const kildeTekst = da ? T('Slik punktene sto da.', 'As the points stood then.') : !harListe || (alt.length && alt.every(a => a.kilde === 'punkt'))
    ? T('Alarmpunkter som står på. Enheten har ikke satt alarmflagg på dem.', 'Alarm points that are on. The device has set no alarm flag on them.')
    : delvis ? T('Enheten har flere alarmer i lista si enn den ga fra seg. Her er første del av den, statusflaggene og alarmpunktene.', 'The device has more alarms in its list than it handed over. Here is the first part of it, the status flags and the alarm points.')
    : listeOk ? T('Fra enhetens alarmliste, statusflaggene og alarmpunktene.', 'From the device’s alarm list, the status flags and the alarm points.')
    : T('Enheten svarer ikke på alarmforespørsel. Dette er fra statusflaggene og alarmpunktene.', 'The device does not answer the alarm request. This is from the status flags and the alarm points.');
  if (!alt.length && !(S.points || []).length && S.cacheMeta[d.address] && !S.job) { boks.hidden = true; return; }      // it has no points, so there is nothing to be unread
  if (!alt.length) {
    // Nothing is said in one line, and under it how sure that is.
    boks.innerHTML = `<div class="sect-head">${lest && !delvis ? T('Ingen alarmer', 'No alarms') : T('Ingen alarmer så langt', 'No alarms so far')}</div><div class="alarm-tom">${!lest ? T('Punktene er ikke ferdig lest.', 'The points are not fully read yet.')
      : delvis ? kildeTekst : listeOk ? T('Verken i enhetens egen liste, i flaggene eller på alarmpunktene.', 'Neither in the device’s own list, in the flags nor on the alarm points.')
      : T('Enheten svarer ikke når den blir spurt om alarmer. Dette er lest av flaggene og alarmpunktene.', 'The device does not answer when asked for alarms. This is read from the flags and the alarm points.')}</div>`;
    if (lest && listeOk && !delvis) nabeSier(T('Ingen alarmer, verken i lista eller i flaggene. Mistenkelig.', 'No alarms, in the list or the flags. Suspicious.'), 'skvatt', 'ingen-alarm:' + d.address);
    return;
  }
  // The words first, as on the home and over the drawing, and the tag under them.
  const navn = oid => { const p = S.pointIndex && S.pointIndex.get(oid); if (!p) return `<b>${esc(oid)}</b>`; const n = window.nabeSkjema ? window.nabeSkjema.alarmNavn(p) : p.name || oid; const s = hasFlag(p, 'in-alarm') && window.nabeFolg ? window.nabeFolg.sidenHtml(d.address, oid) : ''; return `<b>${esc(n)}</b>${p.name && p.name !== n ? `<small>${esc(p.name)}</small>` : ''}${s ? `<small>${s}</small>` : ''}`; };
  // Said with the same words as in the table. That it is off normal goes without saying in a list of alarms.
  const tilstand = t => t === 'fault' ? T('feil', 'fault') : EVENT_TEKST[t] ? T(...EVENT_TEKST[t]) : String(t).replace(/-/g, ' ');
  const rad = a => `
      <button class="alarm-rad${erFeil(a) || erNormal(a) ? '' : ' staar'}" data-o="${esc(a.objid)}" title="${esc(a.kilde === 'flagg'
        ? T('Statusflagget står i alarm eller feil. Ikke i enhetens alarmliste.', 'The status flag is in alarm or fault. Not in the device’s alarm list.')
        : a.kilde === 'punkt' ? T('Alarmpunktet står på. Enheten har ikke satt alarmflagg.', 'The alarm point is on. The device has set no alarm flag.')
        : T('Fra enhetens alarmliste', 'From the device’s alarm list'))}">
        <span class="alarm-navn">${navn(a.objid)}</span>
        ${a.tilstand === 'in-alarm' || a.tilstand === 'offnormal' ? '' : `<span class="alarm-til ${erFeil(a) ? 'bad' : erNormal(a) ? '' : 'warn'}">${esc(tilstand(a.tilstand))}</span>`}
        ${(a.ukvittert || []).length ? `<span class="alarm-ukv" title="${esc(a.ukvittert.join(', '))}">${T('ukvittert', 'unacked')}</span>` : ''}
      </button>`;
  // Alarms first and open. Faults and returned-to-normal are folded away when there are
  // more than a few, so one real alarm is never buried under twenty dead sensors.
  const gruppe = (tittel, rader, apen) => !rader.length ? '' : (apen || rader.length <= 3
    ? `<div class="alarm-del">${tittel} <span class="count">${rader.length}</span></div><div class="alarm-liste">${rader.map(rad).join('')}</div>`
    : `<details class="alarm-fold"><summary>${tittel} <span class="count">${rader.length}</span></summary><div class="alarm-liste">${rader.map(rad).join('')}</div></details>`);
  boks.innerHTML = `<div class="sect-head">${T('Aktive alarmer', 'Active alarms')} <span class="count">${liste.length}</span></div>
    ${liste.length ? `<div class="alarm-liste">${liste.map(rad).join('')}</div>` : `<div class="alarm-tom">${T('Ingen aktive alarmer.', 'No active alarms.')}</div>`}
    ${gruppe(T('Punkter med feil', 'Points with a fault'), feil, false)}
    ${gruppe(T('Tilbake til normal, venter på kvittering', 'Back to normal, waiting to be acknowledged'), venter, false)}
    ${gruppe(T('Flagget, men bare vanlige signaler', 'Flagged, but only ordinary signals'), vanlige, false)}
    <div class="alarm-kilde">${kildeTekst}</div>`;
  // To the point, in the drawing when that is up. It used to press the row in the table, and with the drawing up or a filter on there was none.
  boks.querySelectorAll('.alarm-rad').forEach(b => b.onclick = () => { if (S.activeDev) gaaTilPunkt(S.activeDev.address, b.dataset.o); });
}

/* ------------------------------------------------------- routers on site */
/* What stands behind a router. Through a tunnel the call to everybody stops at the router, so the scan found it and not one of those
   behind it. They are called through it, once, and the ones on a bus that answer only by calling back are asked one address at a time
   when you say so: it takes a minute or two, and is written in the line meanwhile. */
const BAK = new Map();            // router and network -> {jobb, tekst, ingen}
async function hentBak(ruter, nett, buss) {
  const id = ruter + ' ' + nett, skann = S.scanRanges; if (BAK.get(id)?.jobb) return;
  const st = {jobb: true, tekst: T('henter…', 'fetching…'), ingen: false}; BAK.set(id, st); tegnRutere();
  let n = 0, vist = '';
  try {
    const r = await api('/api/router/enheter', {ruter, nett, buss: !!buss}); if (!r || r.status !== 'started') throw new Error((r && r.error) || '');
    st.jobb = r.job_id;
    for (;;) {
      await new Promise((f) => setTimeout(f, 500));
      const j = await (await fetch('/api/job/' + r.job_id)).json();
      if (S.scanRanges !== skann) { api('/api/job/' + r.job_id + '/cancel', {}); BAK.delete(id); return; }     // another scan since: these belong to the list that was
      const d = (j.result && j.result.devices) || j.devices || [], sig = d.map((x) => x.address + (x.object_name || '')).join();
      if (d.length && sig !== vist) { vist = sig; n = d.length; window.nabeLeggInn.leggTil(d.map((x) => ({...x}))); }
      if (j.status !== 'running') { if (j.status === 'error') st.feil = j.error; break; }
      const tekst = j.total ? T(`${j.done} av ${j.total} adresser, ${j.found} funnet`, `${j.done} of ${j.total} addresses, ${j.found} found`) : j.phase || st.tekst;
      if (tekst !== st.tekst) { st.tekst = tekst; tegnRutere(); }
    }
  } catch (e) { st.feil = e.message || T('Fikk ikke spurt', 'Could not ask'); }
  st.jobb = null; st.ingen = !n; st.spurt = !!buss; tegnRutere();
  if (n) toast(T(`${n} ${n === 1 ? 'enhet' : 'enheter'} på nett ${nett}, bak ${ruter}`, `${n} ${n === 1 ? 'device' : 'devices'} on network ${nett}, behind ${ruter}`));
}
const paaNett = (n) => S.devices.filter((d) => String(d.address).startsWith(n + ':')).length;
function tegnRutere() {
  const el = document.getElementById('ruterInfo'), liste = S.rutere || []; if (!el) return;
  el.hidden = !liste.length;
  el.innerHTML = liste.flatMap((x) => x.nett.map((n) => {
    const st = BAK.get(x.ruter + ' ' + n) || {}, ant = paaNett(n), hentes = !st.jobb && !('spurt' in st) && x.nett.some((m) => (BAK.get(x.ruter + ' ' + m) || {}).jobb);
    const hva = st.jobb ? `<span>${esc(st.tekst)}</span>${typeof st.jobb === 'string' ? `<button type="button" class="ruter-k" data-stopp="${esc(st.jobb)}">${T('Stopp', 'Stop')}</button>` : ''}`
      : ant ? `<span>${ant} ${ant === 1 ? T('enhet', 'device') : T('enheter', 'devices')}</span>`
      : st.feil ? `<span>${esc(st.feil)}</span><button type="button" class="ruter-k" data-buss="${n}" data-ruter="${esc(x.ruter)}">${T('Prøv igjen', 'Try again')}</button>`
      : hentes ? `<span>${T('venter på tur', 'waiting its turn')}</span>`
      : `<span>${st.spurt ? T('ingen svarte på noen adresse', 'nobody answered on any address') : st.ingen ? T('ingen svarte på rop', 'nobody answered a call') : T('ikke spurt', 'not asked')}</span><button type="button" class="ruter-k" data-buss="${n}" data-ruter="${esc(x.ruter)}"
          title="${T('Spør adresse 0 til 127 på bussen, to om gangen. Bare lesing, et minutt eller to.', 'Asks address 0 to 127 on the bus, two at a time. Reading only, a minute or two.')}">${T('Spør hver adresse', 'Ask each address')}</button>`;
    return `<div class="ruter-rad"><b title="${T('BACnet-nettet bak ruteren, som oftest MS/TP', 'The BACnet network behind the router, most often MS/TP')}">${T('Nett', 'Network')} ${esc(String(n))}</b><span class="ruter-ip">${T('bak', 'behind')} ${esc(x.ruter)}</span><div class="ruter-st">${hva}</div></div>`;
  })).join('');
  el.querySelectorAll('[data-buss]').forEach((b) => { b.onclick = () => hentBak(b.dataset.ruter, +b.dataset.buss, true); });
  el.querySelectorAll('[data-stopp]').forEach((b) => { b.onclick = () => api('/api/job/' + b.dataset.stopp + '/cancel', {}); });
}
async function visRutere(hent) {
  let r;
  try { r = await (await fetch('/api/routers')).json(); } catch { return; }
  const liste = (r && r.rutere) || [];
  S.rutere = liste;
  let el = document.getElementById('ruterInfo');
  if (!el) {
    el = document.createElement('div');
    el.id = 'ruterInfo';
    el.className = 'ruter-info';
    $('dupWarn')?.after(el);
  }
  tegnRutere();
  // Every router at once, and the networks behind one of them in turn: it is the router that has to carry them.
  if (hent) await Promise.all(liste.map(async (x) => { for (const n of x.nett) if (!paaNett(n)) await hentBak(x.ruter, n, false); }));
}

/* ------------------------------------------------------- usage, and jokes */
const TELLER_NOKKEL = 'nabe_teller';
function teller() {
  try { return JSON.parse(localStorage.getItem(TELLER_NOKKEL)) || {}; } catch { return {}; }
}
function tell(hva, n = 1) {
  const t = teller();
  t[hva] = (t[hva] || 0) + n;
  t.sett = t.sett || [];
  try { localStorage.setItem(TELLER_NOKKEL, JSON.stringify(t)); } catch {}
  milepaeler(hva, t);
}
const MILEPAELER = {
  aapnet: [[10, 'Tiende gang. Vi begynner å bli venner.', 'Tenth time. We are becoming friends.'],
           [50, 'Femti åpninger. Du fortjener en NABE-kopp.', 'Fifty opens. You deserve a NABE mug.'],
           [200, 'To hundre. Jeg tror jeg er favoritten din.', 'Two hundred. I think I am your favourite.']],
  skann:  [[1, 'Første skann. Jeg skal huske denne dagen.', 'First scan. I will remember this day.'],
           [25, '25 skann. Du skanner mer enn en flyplass.', '25 scans. You scan more than an airport.'],
           [100, 'Hundre skann. YABE kunne aldri.', 'A hundred scans. YABE could never.']],
  enheter:[[100, 'Hundre enheter funnet. Noen var til og med konfigurert riktig.', 'A hundred devices found. Some were even configured properly.'],
           [1000, 'Tusen enheter. Du har sett ting.', 'A thousand devices. You have seen things.']],
  skriv:  [[1, 'Første skriving. Husk å frigi.', 'First write. Remember to release.'],
           [50, 'Femti skrivinger. Driften lurer på hvem du er.', 'Fifty writes. Operations wonders who you are.']],
  punkter:[[10000, 'Ti tusen punkter lest. Dataene dine er tunge.', 'Ten thousand points read. Your data is heavy.']],
};
function milepaeler(hva, t) {
  for (const [grense, nb, en] of MILEPAELER[hva] || []) {
    const id = hva + grense;
    if (t[hva] >= grense && !t.sett.includes(id)) {
      t.sett.push(id);
      try { localStorage.setItem(TELLER_NOKKEL, JSON.stringify(t)); } catch {}
      setTimeout(() => nabeSier(T(nb, en), 'fornoyd'), 800);
      return;
    }
  }
}

// Points read: counted once per device per visit.
const LEST_TELT = new Set();
function tellPunkter() {
  const d = S.activeDev;
  if (!d || !S.points.length || LEST_TELT.has(d.address)) return;
  LEST_TELT.add(d.address);
  tell('punkter', S.points.length);
  if (S.points.length > 1500) nabeSier(T('Pratsom regulator, denne.', 'Chatty controller, this one.'), 'skvatt', 'prat');
}

// Flip-flopping between light and dark.
let TEMA_KLIKK = [];
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('#themeBtn')) return;
  const naa = Date.now();
  TEMA_KLIKK = TEMA_KLIKK.filter(t => naa - t < 4000).concat(naa);
  if (TEMA_KLIKK.length >= 5) { TEMA_KLIKK = []; nabeSier(T('Bestem deg.', 'Make up your mind.'), 'svimmel'); }
}, true);

// A long session.
const NABE_OKT_START = Date.now();
setInterval(() => {
  if (Date.now() - NABE_OKT_START > 3 * 3600e3)
    nabeSier(T('Tre timer i strekk. Drikk litt vann.', 'Three hours straight. Drink some water.'), null, 'lang-okt');
}, 60000);

// Copying rows for Excel.
document.addEventListener('copy', () => {
  if (document.activeElement?.closest?.('#pointsWrap'))
    nabeSier(T('Kopiert. Ikke si det til YABE.', 'Copied. Do not tell YABE.'), 'fornoyd', 'kopi');
});

/* ------------------------------------------------------------ start screen
   One screen between opening the tool and using it: who it is, which plants
   you were on last, and what is new. It never stands in the way - any key,
   a click on a plant, or Esc goes straight through - and a plant clicked
   here is scanned the way it was scanned last time. */
const FAKTA = [
  ['Instans 4194303 betyr «hvem du enn er». NABE bruker den til å finne deg.', 'Instance 4194303 means "whoever you are". NABE uses it to find you.'],
  ['47808 er 0xBAC0 i heks. Noen hadde det gøy i 1995.', '47808 is 0xBAC0 in hex. Somebody had fun in 1995.'],
  ['Prioritet 1 er for livssikkerhet. Prioritet 8 er for deg.', 'Priority 1 is for life safety. Priority 8 is for you.'],
  ['MS/TP sender en stafettpinne rundt bussen. Den som har den, får snakke.', 'MS/TP passes a token round the bus. Whoever holds it gets to talk.'],
  ['En BBMD gjentar kringkastinger mellom nett. Uten den hører ingen deg over VPN.', 'A BBMD repeats broadcasts between networks. Without one nobody hears you over VPN.'],
  ['BACnet ble standard i 1995. Noen av regulatorene du finner, er nesten like gamle.', 'BACnet became a standard in 1995. Some controllers you find are nearly as old.'],
  ['Relinquish default er verdien som gjelder når ingen prioritet er satt.', 'Relinquish default is the value that applies when no priority is set.'],
  ['COV betyr at regulatoren sier fra selv. Mindre spørring, mer ro.', 'COV means the controller speaks up itself. Less asking, more peace.'],
];
const NYTT = {
  '2.85': [
    ['Å stoppe et skann, eller laste siden på nytt midt i et, kunne få NABE til å slutte å svare. Det skjer ikke lenger', 'Stopping a scan, or reloading the page in the middle of one, could make NABE stop answering. It no longer does'],
    ['Kopier til andre ur: en kalender som ikke lot seg lese, kopieres ikke lenger som tom. Det ville ha slettet datoene i målet', 'Copy to other schedules: a calendar that could not be read is no longer copied as empty. That would have deleted the dates in the target'],
    ['Et ukeprogram som ikke ble lest, vises ikke som tomt, og de neste 14 dagene regnes ikke ut av det', 'A schedule that was not read is not shown as empty, and the next 14 days are not worked out from it'],
    ['Engelske og Siemens-navn kjennes igjen, så skjema, rom og målere kommer av seg selv også der', 'English and Siemens names are recognised, so schematics, rooms and meters appear by themselves there too'],
    ['Trege og sære regulatorer leses ferdig, og enheter bak en BACnet-ruter kan hentes over VPN. En WAGO som svarer på alle Modbus-numre, er én enhet', 'Slow and odd controllers are read to the end, and devices behind a BACnet router can be fetched over VPN. A WAGO that answers every Modbus number is one device'],
    ['Skjemaet tegnes den veien vannet og luften går, og sidene glir over i hverandre uten brå kutt', 'The schematic is drawn the way the water and the air go, and the pages flow into each other without hard cuts'],
  ],
  '2.84': [
    ['Avvik fra settpunkt sier hvor mange enheter lista bygger på, og hvor gamle de eldste verdiene er', 'Deviation from setpoint says how many devices the list is based on, and how old the oldest values are'],
    ['Enheten står ikke med «Ingen avvik» når noen av punktene ikke er lest, og det samme gjelder arket fra skjemaet', 'A device no longer says “No deviations” when some of its points have not been read, and the same goes for the printed drawing'],
    ['Sammenligning av to enheter: to verdier som ikke er lest, regnes ikke som like', 'Comparing two devices: two values that have not been read are not counted as alike'],
    ['Brannmursjekken ser også regler som stopper NABE. De blir til når noen svarer Avbryt på spørsmålet fra Windows', 'The firewall check also sees rules that stop NABE. They are made when somebody answers Cancel to the question from Windows'],
    ['En alarm fra enhetens egen liste er ikke lenger over fordi enheten ikke svarte, og den telles ikke på nytt', 'An alarm from the device’s own list is no longer over because the device did not answer, and it is not counted again'],
  ],
  '2.83': [
    ['«Siden sist»: et punkt som ikke svarte, er ikke lenger en endring, og en overstyring er ikke fjernet fordi status ikke ble lest', '“Since last visit”: a point that did not answer is no longer a change, and an override is not gone because its status was not read'],
    ['«Siden sist» sier også hvor mange enheter og punkter som ikke er med', '“Since last visit” also says how many devices and points are left out'],
    ['Forslag til service sier hvor gamle verdiene er, og hvor mange som ikke svarer nå', 'Service suggestions say how old the values are, and how many devices do not answer now'],
    ['Prøv og se svar: svarer ikke målingen, stopper testen før noe skrives. Før fikk utstyret skylda', 'Try and see the response: if the measurement does not answer, the test stops before anything is written. The equipment used to get the blame'],
    ['Telefonen sier fra når en annen enhet har overtatt adressen, og kurven viser bare det som er lest', 'The phone says when another device has taken over the address, and the curve only shows what has been read'],
  ],
  '2.82': [
    ['Har noen andre endret tidsprogrammet mens du hadde det oppe, spør NABE før det skrives over', 'If somebody else changed the schedule while you had it open, NABE asks before writing over it'],
    ['Test av pådrag starter ikke på et punkt som er tvunget fra før, og slipper derfor aldri andres overstyring', 'The output test does not start on a point that is already forced, so it never lets go of somebody else’s override'],
    ['Punktkontroll og igangkjøring godkjenner bare det som svarer nå. Før kunne en verdi fra tidligere på dagen få OK', 'The point check and commissioning only approve what answers now. A value from earlier in the day could get an OK'],
    ['Igangkjøring: det du har krysset av, følger raden sin når protokollen får nye rader, og blandes ikke mellom to anlegg', 'Commissioning: what you ticked off stays with its row when the protocol gets new rows, and is not mixed between two plants'],
    ['Lister til og fra Excel: «-RT401» blir ikke til 0, og æ, ø og å kommer riktig inn', 'Lists to and from Excel: “-RT401” does not become 0, and special letters come in right'],
    ['«Alt i orden», «Alle svarer» og «Alarmveier ok» sies bare når alt er lest. Ellers står det hvor mye som er lest', '“All fine”, “All answer” and “Alarm routes ok” are only said when everything has been read. Otherwise it says how much has been'],
  ],
  '2.81': [
    ['En skriving NABE har gitt opp, sendes ikke på nytt. Før kunne verdien lande etter at det sto at punktet var som før', 'A write NABE has given up is not sent again. The value could land after it said the point was as before'],
    ['Et tidsprogram som begynner med «slipp», får verdier av riktig type, og 21,5 blir ikke 21', 'A schedule that starts with “let go” gets values of the right type, and 21.5 does not become 21'],
    ['Har noen andre overstyrt punktet etter deg, slipper ikke NABE det når tiden din er ute', 'If somebody else has forced the point after you, NABE does not release it when your time is up'],
    ['Lagrer du unntak, blir ulagrede endringer i kalenderen stående', 'Saving exceptions keeps unsaved changes in the calendar'],
    ['Store målertall rundes ikke av i egenskapene, og små verdier vises ikke som 0', 'Large meter readings are not rounded in the properties, and small values are not shown as 0'],
  ],
  '2.80': [
    ['Unntak som gjelder én ukedag, vises riktig. Før sto «hver mandag» som alle dager, og ble lagret slik', 'Exceptions for one weekday are shown correctly. “Every Monday” used to read as every day, and was saved like that'],
    ['Det du ikke rører i et tidsprogram, sendes tilbake akkurat som det sto', 'What you do not touch in a schedule is sent back exactly as it was'],
    ['Går svaret på en skriving tapt, sjekker NABE om verdien landet. Tiden den skal slippes på, gjelder uansett', 'If the answer to a write is lost, NABE checks whether the value landed. Its release time holds either way'],
    ['En frigivelse som feiler, sletter ikke lenger tiden punktet skal slippes på', 'A release that fails no longer removes the time the point is to be released'],
  ],
  '2.79': [
    ['Bytter du VPN til et anlegg med samme IP-adresser, merker NABE at det er en annen enhet. Da skriver han ingenting', 'If you change VPN to a plant with the same IP addresses, NABE notices that it is another device. Then he writes nothing'],
    ['En tidsstyrt frigivelse venter på enheten den hører til, også når du har byttet anlegg', 'A timed release waits for the device it belongs to, also when you have changed plant'],
    ['Verdier, kurver og festede punkter fra forrige anlegg blir ikke stående under navnene i det nye', 'Values, curves and pinned points from the last plant do not stay under the names in the new one'],
  ],
  '2.78': [
    ['Søket ser om svar går tapt på veien, og spør da flere ganger. En god linje er like rask som før', 'The search sees when answers are lost on the way, and then asks more times. A good link is as fast as before'],
    ['Når du går, står hele navnet og verdien på det du har overstyrt. Slapp ikke et punkt, står det hvorfor', 'When you leave, the whole name and the value of what you have overridden are shown. If a point did not let go, it says why'],
    ['«Slipp alt» på telefonen teller det som faktisk slapp. Resten blir stående på lista med grunnen', '“Release all” on the phone counts what really let go. The rest stays on the list with the reason'],
    ['Skriver eller frigir du mens en annen enhet åpnes, treffer det aldri feil enhet', 'If you write or release while another device is being opened, it never reaches the wrong one'],
    ['NABE sier fra når noe ikke ble lagret. En opptatt fil på PC-en koster deg ikke lenger anlegg, notater eller besøk', 'NABE says so when something was not saved. A busy file on the PC no longer costs you plants, notes or visits'],
    ['Rapporten sier «åpent» og «stengt», og en varmepumpe som avrimer, sier det', 'The report says “open” and “closed”, and a heat pump that is defrosting says so'],
  ],
  '2.77': [
    ['Gata er ett trykk unna fra anlegget. Der står alle anleggene du har vært på, side om side', 'The street is one press away from the plant. All the plants you have been to stand there, side by side'],
    ['Klemmene finner selv hva som er koblet til. Når en vifte starter eller en ventil regulerer, står den tegnet på klemma si', 'The terminals find out by themselves what is connected. When a fan starts or a valve regulates, it is drawn on its terminal'],
    ['Finn ledningen på en Beckhoff-kobler. Hold på føleren eller slå bryteren, og NABE løfter fram kanalen som rører seg. Bare lesing. Klemmelista kan kopieres til Excel', 'Find the wire on a Beckhoff coupler. Hold the sensor or flip the switch, and NABE lifts the channel that moves. Read only. The list of terminals can be copied to Excel'],
    ['NABE sier fra når VPN-en trolig ikke er på. Han skanner av seg selv når veien er der, og hjelpen for kabel ligger rett ved siden av', 'NABE says when the VPN is probably not on. He scans by himself when the way is there, and the help for a cable is right beside it'],
    ['Lim inn adressen slik den er. Med nettmaske, som nettadresse, med mellomrom eller «til». NABE rydder den', 'Paste the address as it is. With a mask, as a web address, with spaces or “to”. NABE tidies it'],
    ['Husene kommer mykt på plass i gata. Et skann er også lettere for trege PC-er', 'The houses settle softly in the street. A scan is easier on slow PCs too'],
  ],
  '2.76': [
    ['Flere signaler sies med ord. Regulatorer, vendere, faser på målere, minne og disk på undersentralen, og sekvenser og kurver fra Corrigo', 'More signals are said in words. Controllers, switches, meter phases, memory and disk of the controller, and sequences and curves from Corrigo'],
    ['Flere kurver tegnes. Også de som heter RT502_U.X1 og SYSTEM.K_X1, med ord på hvert knekkpunkt', 'More curves are drawn. Also the ones named RT502_U.X1 and SYSTEM.K_X1, with words on every breakpoint'],
    ['Slipp en fil hvor du vil. En EDE åpner NABO. En fil NABE ikke kan lese, får du vite om, og du blir stående der du var', 'Drop a file wherever you like. An EDE opens NABO. You are told about one NABE cannot read, and you stay where you were'],
    ['NABE snakker ett språk om gangen. Det han hadde på lur, blir borte når du bytter', 'NABE speaks one language at a time. What he had lined up goes away when you switch'],
  ],
  '2.75': [
    ['Sett et punkt fast, uten å frigi det etterpå. Velg «Sett fast» når du skriver. Verdien blir stående, og NABE minner deg ikke på den. Telefonen kan også gjøre det, når du har sagt ja til det på PC-en', 'Set a point for good, with nothing to release. Choose “Set for good” when you write. The value stays, and NABE does not remind you of it. The phone can do it too, once you have allowed it on the PC'],
    ['Spol hele anlegget tilbake i tid. Trykk T, og tabeller, tegninger og topologi viser det som sto der da. NABE husker mens det er åpent', 'Turn the whole plant back in time. Press T, and tables, drawings and topology show what stood there then. NABE remembers while it is open'],
    ['Du ser hva hvert punkt hører til. Panelet viser delene før og etter i anlegget, kurven med en gang, og hvem som holder verdien', 'You see what each point belongs to. The panel shows the parts before and after it in the plant, the curve at once, and who holds the value'],
    ['Å skrive rett i tabellen virker igjen. Det har stått stille siden 1.32. Nå er det ett skjema og ett spørsmål uansett hvor du skriver fra', 'Writing right in the table works again. It had stood still since 1.32. Now there is one form and one question wherever you write from'],
    ['Aggregatet sier selv hva det gjør og hvem som bestemmer. «På, eget ur» og «Stoppet av systemfeil» står i tabellen, på tegningen, på forsiden og på telefonen', 'The air handler says what it does and who decides. “On, own schedule” and “Stopped by a system fault” stand in the table, the drawing, the front page and the phone'],
    ['Koblere fra Beckhoff tegnes klemme for klemme. Følerne som henger på, får navnet sitt fra anlegget, og en føler med brudd sies fra om', 'Couplers from Beckhoff are drawn terminal by terminal. The sensors on them get their names from the plant, and a broken one is pointed out'],
    ['Varmepumper og kjølemaskiner fra Daikin og Carrier får egen tegning, vanlige ord og feilkoder som sier hva som er galt', 'Heat pumps and chillers from Daikin and Carrier get a drawing of their own, plain words, and fault codes that say what is wrong'],
    ['NABE står ikke stille lenger, og Live stopper ikke når én enhet dør. Alarmer på tegningen kommer med en gang', 'NABE no longer stands still, and Live does not stop when one device dies. Alarms in the drawing come at once'],
    ['Flere signaler sies med ord: kurvepunkter, nattkjøling, grenser, urbrytere og målerperioder. Inntaks- og avtrekksspjeld og trykket over filteret er med på tegningen', 'More signals are said in words: curve points, night cooling, limits, schedule switches and meter periods. Intake and extract dampers and the pressure over the filter are in the drawing'],
    ['Målere, driftstimer, regulatorer, datoer og tekster er punkter de også. Alle enheter har tegnet sitt', 'Meters, run hours, loops, dates and texts are points too. Every unit has its sign'],
    ['NABE sier fra når en undersentral har ordene for av og på feil vei', 'NABE tells you when a controller has the words for on and off the wrong way round'],
    ['«Det siste» på hver enhet viser hva som har skjedd der, også når den startet om', '“Lately” on each device shows what has happened there, also when it last restarted'],
    ['Hvert tidsprogram følger klokka i sin egen undersentral', 'Each schedule follows the clock of its own controller'],
    ['Filer har riktig dato, klokkeslett og komma, og filknapper kan brukes med tastaturet', 'Files have the right date, time and decimal mark, and file buttons can be used from the keyboard'],
    ['Roligere ramme, egne tegn i skriften, og de samme ordene tilbake når du bytter språk', 'A calmer frame, signs of its own in the font, and the same words back when you change the language'],
  ],
  '2.74': [
    ['Aggregater kjennes igjen på Modbus av seg selv. Fjorten slag fra Swegon, IV Produkt, Regin, Systemair, Exhausto, Komfovent og Flexit får navn, enheter og tegning uten at du importerer en liste. Er det feil, sier du fra, og NABE lar være', 'Air handlers on Modbus are recognised by themselves. Fourteen kinds from Swegon, IV Produkt, Regin, Systemair, Exhausto, Komfovent and Flexit get names, units and a drawing without a list being imported. If it is wrong, say so, and NABE leaves it'],
    ['Punkter fra fabrikken står med vanlige ord. GOLD, Corrigo og Climatix har korte engelske navn på BACnet. Nå står det hva de er, og en Climatix kjennes på nummeret til objektene, også når fabrikken har døpt dem om', 'Points named at the factory are said in plain words. GOLD, Corrigo and Climatix have short names on BACnet. Now it says what they are, and a Climatix is known by the numbers of its objects, also when the maker has given them other names'],
    ['Ett tett filter er én alarm, og ikke tre. Samlealarmene viker for den som sier hva som er galt, og den heter det den er: «Avtrekksfilteret er tett»', 'One dirty filter is one alarm, not three. The common alarms step back for the one that says what is wrong, and it is called what it is: “The extract filter is dirty”'],
    ['Søket forstår vanlige ord. «Utetemperatur», «filter tett» og «pådrag varme» finner punktene også der anlegget bare har tagger, på PC-en og på telefonen', 'The search understands ordinary words. “Outdoor temperature”, “dirty filter” and “heating output” find the points also where the plant has only tags, on the PC and on the phone'],
    ['Windows-varsel når en alarm kommer. Slå det på over alarmlista på forsiden. Trykk på varselet, og du er der', 'A Windows notification when an alarm comes. Turn it on above the alarm list on the front page. Press it, and you are there'],
    ['NABO skriver beskrivelsene som mangler. Der anlegget bare har tagger, foreslår NABO hva hvert punkt er, og du tar alle i én vending', 'NABO writes the descriptions that are missing. Where the plant has only tags, NABO suggests what each point is, and you take them all in one go'],
    ['Driftsmodus og vendere på aggregatene vises med ord: «høy hastighet av tidskanal», og ikke 12', 'Run modes and switches of the units are shown in words: “high speed by time channel”, and not 12'],
    ['Energiventiler fra Belimo er målere også, med effekt, telleverk, vannmengde og temperaturer. NABE sier fra når en ventil står helt åpen uten å få vannet den vil ha', 'Energy valves from Belimo are meters as well, with power, counter, water flow and temperatures. NABE tells you when a valve is fully open without getting the water it wants'],
    ['Bygg med statens merking tegnes. Aggregater, kurser, rom og målere leses av tagger som 100501_3601_001_04_RTA04', 'Buildings with the marking of the Norwegian state are drawn. Units, circuits, rooms and meters are read from tags such as 100501_3601_001_04_RTA04'],
    ['På telefonen står det som er i alarm først, og så aggregatet fra inntaket og innover. Alarmer som ikke står, er foldet sammen', 'On the phone what is in alarm stands first, and then the unit from the intake and in. Alarms that are off are folded away'],
    ['En enhet som svarer både på BACnet og Modbus, telles én gang', 'A unit that answers on both BACnet and Modbus is counted once'],
    ['Du ser alltid hvor du er når du bruker tastaturet, og flere tekster og knapper er lettere å lese og treffe', 'You can always see where you are when you use the keyboard, and more texts and buttons are easier to read and hit'],
    ['Rettet: en enhet som bare slipper inn én om gangen på Modbus, forsvant fra lista når du skannet på nytt', 'Fixed: a unit that lets in one at a time on Modbus was gone from the list when you scanned again'],
    ['Rettet: 0 grader ute ble tatt for en føler som ikke er koblet', 'Fixed: 0 degrees outside was taken for a sensor that is not connected'],
  ],
  '2.73': [
    ['Alarmtallet er til å stole på. Noen regulatorer flagger alt som er slått på, og da sto hver pumpe som gikk, i alarm. De vanlige signalene telles nå for seg, og de ekte alarmene står igjen', 'The alarm count can be trusted. Some controllers flag whatever is switched on, and then every pump that ran stood in alarm. The ordinary signals are now counted by themselves, and the real alarms are left'],
    ['Flere aggregater og kurser tegnes helt ferdig. Batteriene, gjenvinneren og viftene kjennes igjen også når de bare heter KB, VGV eller JV400_500, og en tvillingpumpe er to pumper', 'More air handlers and circuits are drawn in full. The coils, the recovery unit and the fans are known also when they are only called KB, VGV or JV400_500, and a twin pump is two pumps'],
    ['Følerne havner på rett sted i kanalen. Der ingen har skrevet beskrivelser, leser NABE av alle aggregatene hva RT401 er på akkurat det anlegget, og husker det', 'Sensors land in the right place in the duct. Where nobody has written descriptions, NABE reads from all the units what RT401 is in that very plant, and remembers it'],
    ['Flere rom kommer med. Rom med navn, og rom der delene ikke har nummer, får temperatur, luft og CO2 på forsiden og i bygget', 'More rooms are included. Rooms with a name, and rooms whose parts have no number, get temperature, air and CO2 on the front page and in the building'],
    ['Feil som ligger i et tall, blir alarmer. Et spjeld på MP-Bus som ikke svarer, og en pumpe med alarmkode, meldes med rommet eller delen det gjelder', 'Faults kept as a number become alarms. A damper on MP-Bus that does not answer, and a pump with an alarm code, are reported with the room or the part they are about'],
    ['En pumpe som går, sies ikke lenger å stå. Leser den 48 Hz, tror NABE mer på det enn på et driftssignal ingen har koblet', 'A pump that runs is no longer said to stand. When it reads 48 Hz, NABE believes that more than a running signal nobody has wired'],
    ['Forslag til service sier fra om regulatorer som flagger vanlige signaler som alarm, og om åpne vinduer med varmen på', 'Service suggestions tell of controllers that flag ordinary signals as alarms, and of open windows with the heat on'],
    ['Varmekurser heter det de heter i anlegget, og en hovedstokk uten beskrivelse tegnes nederst den også', 'Heating circuits are called what they are called in the plant, and a main without a description is drawn at the bottom too'],
    ['Rommene sier mer: lufta er summen av tilluftsspjeldene, og rom med bare varme eller kjøling står i lista', 'The rooms say more: the air is the sum of the supply dampers, and rooms with only heating or cooling are in the list'],
    ['Telefonsiden er lettere å lese og treffe, og gir mer plass til innholdet når du snur telefonen', 'The phone page is easier to read and to hit, and leaves more room for the content when you turn the phone'],
    ['Rettet: lufta i rom på KNX sto som 0 m³/h, fordi den måles i m³/s', 'Fixed: the air to rooms on KNX stood as 0 m³/h, because it is measured in m³/s'],
    ['Rettet: avkastet kunne bli vist som avtrekk på forsiden der avtrekket ikke har føler, og returvannet fra batteriet som luft', 'Fixed: the exhaust could be shown as the extract on the front page where the extract has no sensor, and the return water from the coil as air'],
    ['Rettet: et settpunkt på 0 ble regnet med, og ga målinger som var 2000 % feil i forslagene', 'Fixed: a setpoint of 0 was counted, and gave measurements that were 2000 % off in the suggestions'],
  ],
  '2.72': [
    ['Telefonen viser alarmene i anlegget, de nyeste øverst. Trykk på en, og du ser resten av delen den gjelder: driftssignalet, venderen og pådraget, eller hele rommet', 'The phone shows the alarms, the newest at the top. Press one to see the rest of the part it is about: the running signal, the switch and the output, or the whole room'],
    ['Forsiden følger med på hele anlegget. Før sto alarmene slik de var da anlegget ble åpnet. Nå leses det som står der på nytt hele tiden, og NABE sier fra når en alarm kommer og når den går over', 'The front page keeps watch over the whole plant. Alarms used to stand as they were when the plant was opened. Now what is shown there is read again all the time, and NABE says so when an alarm comes and when it clears'],
    ['Alarmene sier siden når de har stått. Regulatorens egen tid brukes der den har en, og rommet står ved navnet', 'Alarms say since when they have stood. The controller’s own time is used where it has one, and the room stands by the name'],
    ['NABE kan si fra når vinduet ligger bak. Slå det på over alarmlista på forsiden', 'NABE can tell you when its window is behind. Turn it on above the alarm list on the front page'],
    ['Et VPN som faller ut, stopper ikke de andre anleggene. Med to anlegg åpne kunne det ene holde igjen svarene fra det andre i minutter', 'A VPN that drops does not stop the other plants. With two plants open, one could hold back the answers of the other for minutes'],
    ['Rom kjennes igjen på ordene når taggene ikke sier noe. Romstyring med bare spjeld og bevegelse får kort, og står på forsiden og i bygget', 'Rooms are known by the words when the tags say nothing. Room control with only dampers and motion gets cards, and stands on the front page and in the building'],
    ['Telefonsiden ellers: søk i hele anlegget, ett rom på hver linje, navnene på plass med en gang, og tilbake til der du var', 'The phone page otherwise: search the whole plant, one room on each line, the names in place at once, and back to where you were'],
    ['Målere der bare beskrivelsen sier hva som er hva, vises med effekt, energi og temperaturer. En avgasser tegnes som det den er, på returen', 'Meters where only the description says what is what, are shown with power, energy and temperatures. A degasser is drawn as what it is, on the return'],
    ['Forslag til service sier fra om en føler som måler i noe annet enn målet sitt, og om bevegelsesfølere som alle melder at noen er der når bygget skal være tomt', 'Service suggestions tell of a sensor that is measured in something else than its target, and of motion sensors that all report somebody when the building should be empty'],
    ['Navnet du har gitt en enhet, brukes overalt: på kortene, i alarmhistorikken, i forslagene og i rapportene', 'The name you have given a device is used everywhere: on the cards, in the alarm history, in the suggestions and in the reports'],
    ['Rettet: «Prøv og se svar» på telefonen ble tilbudt på settpunkt i grader også, og ville satt 0 og 100 °C. Nå gjelder testen bare pådrag i prosent', 'Fixed: “Try and see response” on the phone was offered on setpoints in degrees too, and would have set 0 and 100 °C. The test is now for outputs in percent only'],
    ['Rettet: NABE slapp ikke alltid porten når en tilkobling ble lukket, og sa etterpå at den var opptatt', 'Fixed: NABE did not always let go of the port when a connection was closed, and said afterwards that it was taken'],
    ['Rettet: tilstanden over tegningen fulgte ikke med når en alarm kom mens enheten sto åpen', 'Fixed: the state above the drawing did not follow when an alarm came while the device was open'],
  ],
  '2.71': [
    ['Forside, topologi og skjemaer kommer alltid opp. En treg enhet du hadde gått fra, kunne holde igjen lesingen av alle de andre', 'Front page, topology and drawings always come up. A slow device you had left could hold back the reading of all the others'],
    ['Hovedstokken ligger nederst, og kursene går opp fra den. Slik tegnes varme og kjøling nå, og flere varmepumper i rekke står side om side, hver med sin pumpe og sin føler', 'The main pipes lie at the bottom, with circuits going up. That is how heating and cooling are drawn now, and several heat pumps stand side by side, each with its pump and its sensor'],
    ['Trykk på et avvik, og du står på delen det gjelder. Den er merket på tegningen, også når det er femten kurser på den', 'Press a deviation, and you stand at the part it is about. It is marked in the drawing, also when there are fifteen circuits in it'],
    ['Søket skjønner hva du mener. «pumpe i alarm», «co2 over 800», «vifte i hånd» og 360.001 rt401 virker, uansett hvordan anlegget skriver taggene sine', 'The search understands what you mean. “pump in alarm”, “co2 above 800”, “fan in hand” and 360.001 rt401 work, however the plant writes its tags'],
    ['Topologien åpner på gata, og den blinker ikke lenger. Mister ei linje svar, sies det én gang om linja, og ikke én gang for hver enhet. Kort i PC-en som ikke er i bruk, ligger under bakken', 'Topology opens on the street, which no longer blinks. When a line loses answers it is said once, about the line, and not once for each device. Adapters that are not in use lie below the ground'],
    ['Boksen med rom under et aggregat er en dør. Trykk, og du ser rommene det betjener', 'The box with rooms below an air handling unit is a door. Press it to see the rooms it serves'],
    ['Et rom med ventilen i hånd, eller med en alarm, sier det. Du ser det på forsiden, på romkortet og i vinduet til rommet', 'A room with its valve in hand, or with an alarm, says so. You see it on the front page, on the card and in the window of the room'],
    ['Tegningen glir når inspektøren kommer og går. Det gjør den også når enhetslista legges sammen', 'The drawing glides when the inspector comes and goes. So it does when the device list is folded'],
    ['Rom og målere kjennes igjen på flere måter å skrive navn på, også når romnummeret bare er de siste sifrene i et langt nummer', 'Rooms and meters are recognised in more ways of writing names, also when the room number is only the last digits of a long number'],
    ['Modbus: enheter bak en gateway som tier om dem den ikke har, blir funnet. Før ga skannet opp når det ikke fantes noen enhet 1', 'Modbus: units behind a gateway that says nothing about the ones it does not have, are found. The scan used to give up when there was no unit 1'],
    ['Rettet: en pumpe i feil kunne stå som i drift fordi den hadde fått start. Nå er det driftssignalet som bestemmer, og «skal gå» står under den som har fått start og står', 'Fixed: a pump in fault could be shown as running because it had been started. Now the running signal decides, and “told to run” stands under one that has been started and stands still'],
    ['Rettet: avvik måles mot settpunktet som gjelder nå, også i lista over avvik, og et rom kan ikke lenger få settpunktet til tilluften', 'Fixed: deviations are measured against the setpoint that applies now, in the list of deviations as well, and a room can no longer be given the setpoint of the supply air'],
    ['Rettet: vinduer med mye i kunne ha knapper under kanten, oppdateringsvinduet blant dem. Nå kan alle rulles', 'Fixed: windows with much in them could have buttons below the edge, the update window among them. Now they all roll'],
    ['Rettet: tilluftsviften kunne mangle på tegningen når beskrivelsen bare sa «vifte»', 'Fixed: the supply fan could be missing from the drawing when the description only said “fan”'],
    ['Rettet: i NABO sto alle tagger som rettet for hånd når regelen med understrek var på. Taggene har også fått plass på én linje', 'Fixed: in NABO every tag was marked as edited by hand when the underscore rule was on. The tags also have room to stand on one line'],
    ['Rettet: musehjulet ruller siden også når pekeren står over gata. Hold Ctrl for å zoome', 'Fixed: the mouse wheel rolls the page when the pointer is over the street as well. Hold Ctrl to zoom'],
  ],
  '2.70': [
    ['Øvingsbygget: et lite kontorbygg som bare finnes på PC-en din, med rom, aggregater, varmekurser og et par feil å finne. Fint for å bli kjent, eller for å vise NABE til noen', 'The practice building: a small office block that exists on your PC only, with rooms, air handling units, heating circuits and a couple of faults to find. Good for getting to know NABE, or for showing it to somebody'],
    ['Alarm betyr det samme overalt. Mange regulatorer setter aldri alarmflagg, så nå teller NABE også alarmpunktene som står på: i enhetslista, i tabellen, på forsiden og i tegningen', 'An alarm means the same everywhere. Many controllers never set the alarm flag, so NABE now counts the alarm points that are on as well: in the device list, the table, the front page and the drawing'],
    ['Trykk på «i alarm» på forsiden, så får du en liste over det som står, med navn, system og enhet. Et trykk til, og du er på punktet', 'Press “in alarm” on the front page for a list of what stands, with its name, system and device. One more press and you are on the point'],
    ['Over tegningen står det med ord hva som er i alarm, også fellesfeil som ikke hører til noen del av den', 'Over the drawing it says in words what is in alarm, common faults that belong to no part of it included'],
    ['En kurs som er skrevet på to måter i anlegget, «ventilasjon» og «ventilasjonskurs», tegnes som én, med både tur og retur', 'A circuit that is written in two ways in the plant is drawn as one, with both flow and return'],
    ['Bedre plass på bærbar: flere rader i tabellen, sidefelt som gir etter, og dialoger som bruker hele høyden', 'More room on a laptop: more rows in the table, side panels that give way, and dialogs that use the whole height'],
    ['Modbus, KNX og M-Bus er sagt med ord. Et register heter HR 40012 både i tabellen, i inspektøren og i søket, og en enhet som ikke svarer, sier hvorfor', 'Modbus, KNX and M-Bus are said in words. A register is called HR 40012 in the table, the inspector and the search, and a device that does not answer says why'],
    ['Angre med ett trykk eller Ctrl+Z når du tar en enhet ut av lista, lukker et anlegg eller sletter en visning. Og meldingene nederst ligger ikke lenger bak dialogene', 'Undo with one press or Ctrl+Z when you take a device out of the list, close a plant or delete a view. And the messages at the bottom no longer lie behind the dialogs'],
    ['Rettet: avvik fra settpunkt kunne blande to like regulatorer, så verdiene til den ene sto under navnet til den andre', 'Fixed: deviation from setpoint could mix up two controllers that are alike, so the values of one stood under the name of the other'],
    ['Rettet: en celle du skriver i i NABO blir stående når lista tegnes på nytt', 'Fixed: a cell you are writing in in NABO stays when the list is drawn again'],
    ['Rettet: ga du ett Modbus-register navn, sto enheten med hundre punkter der de fleste var uleste. Og en som ikke svarte, så ut som en enhet uten punkter', 'Fixed: naming one Modbus register left the device with a hundred points, most of them unread. And one that did not answer looked like a device without points'],
    ['Rettet: i en sammenslått enhetsliste tok en ustabil enhet fem linjer. Nå er det et tegn, og en bjelle på enheter og grupper som har alarm', 'Fixed: in a folded device list an unsteady device took five lines. Now it is a sign, and a bell on the devices and groups in alarm'],
    ['Rettet: simulatoren rydder etter seg når du stopper den, og stopper selv når NABE lukkes', 'Fixed: the simulator tidies up after itself when you stop it, and stops by itself when NABE closes'],
  ],
  '2.69': [
    ['Ny drakt: anlegget er et hus. Hvert vindu er et rom, viftene på taket går når de går i anlegget, og rørene under bakken har fargen til vannet i dem', 'A new look: the plant is a house. Every window is a room, the fans on the roof turn when they run in the plant, and the pipes under the ground have the colour of the water in them'],
    ['Topologi er en gate: hvert hus er et anlegg, hvert vindu en enhet. Faller en ut, slukker vinduet, og tidslinja viser når det skjedde', 'Topology is a street: every house is a site, every window a device. When one drops out its window goes dark, and the time line shows when it happened'],
    ['Det du trykker på åpner seg, og siden går samme vei tilbake. NABE hopper med dit du går, og sier hvordan det står til når du trykker på ham i gata', 'What you press opens up, and the page goes back the same way. NABE comes along where you go, and tells you how things are when you press him in the street'],
    ['Skannet spør alle adressene samtidig i stedet for én og én, så et helt nett går mye raskere', 'The scan asks all the addresses at once instead of one by one, so a whole network goes much faster'],
    ['Punktlista på en enhet du har åpnet før kommer med en gang. Bare verdiene leses på nytt', 'The point list of a device you have opened before is there at once. Only the values are read again'],
    ['Svarer en enhet ikke, sier NABE hva adressen fortsatt svarer på, og hvor du bør se', 'When a device does not answer, NABE says what the address still answers to, and where to look'],
    ['M-Bus: les energimålere bak en omformer på nettet', 'M-Bus: read energy meters behind a converter on the network'],
    ['Finner også utstyr som ikke snakker BACnet: TwinCAT, Niagara og OPC UA', 'Also finds equipment that does not speak BACnet: TwinCAT, Niagara and OPC UA'],
    ['Ett søkefelt for anlegg: navn, deler av navnet, IP, leverandør eller instans, også med en bokstav feil', 'One search field for sites: name, part of the name, IP, maker or instance, also with a letter wrong'],
    ['Gi enhetene dine egne navn. De vises overalt i NABE', 'Give the devices names of your own. They are shown everywhere in NABE'],
    ['Sammenligningen av to enheter er ny: det som er stilt ulikt står øverst', 'Comparing two devices is new: what is set differently comes first'],
    ['Rettet: varsler og opptak på Modbus og KNX ble satt, men aldri lest. Nå virker de', 'Fixed: alerts and recordings on Modbus and KNX were set, but never read. Now they work'],
    ['Rettet: opptaket stopper ikke lenger når du åpner fila i Excel, og mister ingen rader', 'Fixed: a recording no longer stops when you open the file in Excel, and loses no rows'],
    ['Rettet: en skrivefeil i skannfeltet tømmer ikke lenger anlegget, og en enhet som ikke svarer vises ikke lenger som en uten ukeprogram', 'Fixed: a typing error in the scan field no longer clears the site, and a device that does not answer no longer shows as one without schedules'],
    ['Rettet: siden du deler med andre manglet i installasjonen', 'Fixed: the page you share with others was missing from the installation'],
    ['Mer plass til tabellen på små skjermer, og utskrift på hvitt papir også fra mørk modus', 'More room for the table on small screens, and printing on white paper from dark mode too'],
    ['Er det under null på uteføleren, ligger det snø på taket', 'When the outdoor sensor is below zero, there is snow on the roof'],
  ],
  '2.68': [
    ['Svarene kommer med en gang, også rett etter et skann over adresser der ingen er. Windows la tusenvis av feilmeldinger i køen foran dem', 'Answers arrive at once, also right after a scan over addresses where nobody is. Windows put thousands of error reports in line before them'],
    ['Anleggssiden viser enhetene så snart skannet finner dem', 'The site page shows the devices as soon as the scan finds them'],
    ['Åpner du en enhet midt i et skann, står det hva den venter på', 'Open a device in the middle of a scan, and it says what it is waiting for'],
    ['NABO har fått samme ramme som resten: tagger, sammenligning og regler hver for seg, og valgene for fila bak pila på knappen', 'NABO has the same frame as the rest: tags, comparison and rules each in their place, and the choices for the file behind the arrow on the button'],
    ['NABO holder Modbus- og KNX-enheter utenfor filene, som gjelder BACnet, og sier fra om det', 'NABO keeps Modbus and KNX devices out of the files, which are for BACnet, and says so'],
    ['NABO lager og leser merker etter Statsbyggs BACnet-manual, på anlegg som er merket slik', 'NABO makes and reads marks after the BACnet manual of Statsbygg, on sites that are marked that way'],
    ['Aggregater med egen automatikk bestemmer ikke lenger hvordan NABO navngir resten av anlegget', 'Units with controls of their own no longer decide how NABO names the rest of the site'],
    ['26 flere måleenheter vises med tegnet sitt, blant annet l/min, kVA, mbar og g/kg', '26 more units of measure show by their symbol, among them l/min, kVA, mbar and g/kg'],
    ['58 nye linjer å lese mens en oppdatering lastes ned', '58 new lines to read while an update downloads'],
  ],
  '2.67': [
    ['NABE Mini starter igjen. Pakken manglet en fil, så den stoppet før vinduet kom opp', 'NABE Mini starts again. The package was missing a file, so it stopped before the window came up'],
    ['Et anlegg som nettopp svarte på skannet vises som nåbart, også bak en VPN med full tunnel, i stedet for «ingen rute» og grått', 'A site that just answered the scan shows as in reach, also behind a full-tunnel VPN, instead of «no route» and greyed out'],
    ['Klokkevarselet sier hva som er galt: går på UTC fordi tidssonen ikke er satt, feil sommertid eller et avvik i minutter. Like funn står samlet, med hva hver enhet viste', 'The clock warning says what is wrong: on UTC because the time zone is not set, wrong summer time, or a drift in minutes. Equal findings are grouped, with what each device showed'],
    ['Hent-knappene for BACnet, Modbus og KNX deler plassen når enhetslista gjøres smal, i stedet for å gå ut over kanten', 'The fetch buttons for BACnet, Modbus and KNX share the room when the device list is narrowed, instead of running off the edge'],
    ['Verktøymenyen lukkes med én rolig animasjon, uten å vise hele menyen som en lang liste et øyeblikk', 'The tools menu closes with one calm animation, without flashing the whole menu as a long list'],
    ['Svartiden i statuslinja regner bare med svar. Et tidsavbrudd vises ikke lenger som «8003 ms»', 'The response time in the status line counts answers only. A timeout no longer shows as «8003 ms»'],
    ['Startskjermen viser ikke PC-ens egne virtuelle nett (Hyper-V, WSL) som mulige anlegg', 'The start screen no longer offers the PC\'s own virtual networks (Hyper-V, WSL) as sites'],
    ['NABO sier fra når en Variabel-fil er lest inn som fasit før enhetene er der', 'NABO says so when a Variabel file is read in as the answer sheet before the devices are there'],
  ],
  '2.66': [
    ['Raskere og glattere bytte mellom fanene øverst', 'Faster and smoother switching between the tabs at the top'],
    ['Anleggsoversikten bruker hele vinduet, og bredden kan velges: Smal, Normal eller Full', 'The site overview uses the whole window, and the width can be chosen: Narrow, Normal or Full'],
  ],
  '2.65': [
    ['Startskjermen viser hele familien ved siden av NABE', 'The start screen shows the whole family beside NABE'],
  ],
  '2.64': [
    ['Startskjermen viser hele familien ved siden av NABE', 'The start screen shows the whole family beside NABE'],
    ['Små rettelser og opprydding', 'Small fixes and tidying'],
  ],
  '2.63': [
    ['Små rettelser og opprydding', 'Small fixes and tidying'],
  ],
  '2.62': [
    ['Små rettelser og opprydding', 'Small fixes and tidying'],
  ],
  '2.61': [
    ['NABO er mye raskere: tabellen tegner bare det som endrer seg, og resten av radene kommer når du ruller', 'NABO is much faster: the table only redraws what changes, and the rest of the rows arrive as you scroll'],
    ['NABO har heldekkende bakgrunn, mer luft, og tegn i tillegg til farge på feil og advarsler', 'NABO has a solid background, more air, and marks as well as colour on errors and warnings'],
    ['Tabellen i NABO forsvinner ikke lenger i et lite vindu', 'The NABO table no longer disappears in a small window'],
    ['Esc i en celle avbryter redigeringen i stedet for å lukke hele NABO', 'Esc in a cell cancels the edit instead of closing all of NABO'],
  ],
  '2.60': [
    ['Systembilde i ⋯-menyen: hele anlegget på én tegning, med aggregater og kurser, avvik i klartekst og verdier som oppdateres', 'System picture in the ⋯ menu: the whole plant on one drawing, air handlers and circuits, deviations spelled out and values that stay fresh'],
    ['Enhetslista står stille når du folder en leverandør, og varselraden hakker ikke lenger', 'The device list stays put when you fold a maker, and the warning row no longer flickers'],
    ['Ryddig sammenfoldet sidemeny, og riktig overskrift når flere anlegg er åpne', 'A tidy folded sidebar, and the right heading when several sites are open'],
    ['Responstesten og rutersøket tåler at en enhet avslår eller avbryter', 'The response test and the router search cope with a device that refuses or aborts'],
  ],
  '2.59': [
    ['Ett felt øverst til venstre finner enheter, punkter og anlegg, og tar fortsatt IP og område', 'One field at the top left finds devices, points and sites, and still takes IPs and ranges'],
    ['Bytt anlegg fra overskriften over enhetslista, og grupper enhetene på system', 'Switch site from the heading above the device list, and group devices by system'],
    ['«Koble på nytt» ligger synlig, sier fra hva som er galt og følger nettverkskortet til ny adresse', '“Reconnect” is in plain sight, says what is wrong and follows the adapter to a new address'],
    ['Enhetslista står stille mens det skannes og oppdateres', 'The device list stays still while scanning and updating'],
    ['«Koble direkte» viser enheter du har brukt, og prøver selv neste adresse om den valgte er opptatt', '“Connect directly” lists devices you have used, and tries the next address itself if the chosen one is taken'],
    ['Kurver sammen: historikk fra flere trendlogger og enheter på samme tidsakse, med jevnere kurver', 'Curves together: history from several trend logs and devices on one time axis, with smoother curves'],
    ['Live kunne vise en gammel verdi som fersk etter brudd i abonnementet. Det er rettet', 'Live could show an old value as current after a broken subscription. Fixed'],
  ],
  '2.58': [
    ['Mindre hakking med mange enheter og flere anlegg', 'Far less stutter with many devices and several sites'],
    ['Anlegg, leverandører og bussgrupper folder rolig der de står, uten hopp i listen', 'Sites, vendors and bus groups fold quietly where they are, without the list jumping'],
    ['Flere anlegg gir en forside med alle samlet, og ett klikk inn til hvert av dem', 'With several sites the front page shows them all together, one click from each'],
    ['Modbus-tester i ⋯-menyen: velg funksjon, enhet og register, les én gang eller jevnlig, og se verdiene tolket på alle vanlige måter. Bare lesing', 'Modbus tester in the ⋯ menu: pick function, unit and register, read once or keep polling, and see the values read every usual way. Read only'],
    ['Modbus-skann: enheter som svarer på alle enhetsnumre telles som én', 'Modbus scan: devices that answer every unit id count as one'],
    ['Riktigere aggregatkort og utekompenseringskurver: ikke lenger falske 0-grader, duggpunkt som tilluft eller alarmer talt som vifter', 'More accurate air handler cards and compensation curves: no more false zeros, dew point shown as supply or alarms counted as fans'],
  ],
  '2.57': [
    ['Ventilasjonsaggregatene viser utekompenseringen på tilluftsføleren og aktivt tilluftssettpunkt, og kurven sier fra når settpunktet ikke kommer fra den nå', 'Air handlers show the weather compensation on the supply air sensor and the active supply setpoint, and the curve says when the setpoint is not coming from it'],
    ['Kurvepunktene viser hva de er, for eksempel «Y2: settpunkt for punkt 2», med knapper til punktene som bruker kurven', 'The curve points say what they are, such as “Y2: setpoint of point 2”, with buttons to the points that use the curve'],
    ['Kurven forsvant på X- og Y-punkter når fanen Skriv var husket. Det er rettet', 'The curve disappeared on X and Y points when the Write tab was remembered. Fixed'],
    ['Ubrukte kurvepunkter satt til −273 tegnes ikke lenger', 'Unused curve points set to −273 are no longer drawn'],
    ['«Sett opp utekompensering» ligger nederst under Egenskaper og i punktets handlingsmeny (Ctrl+.)', '“Set up weather compensation” now sits at the bottom of Properties and in the point action menu (Ctrl+.)'],
  ],
  '2.56': [
    ['Utekompensering i inspektøren: kurven med punktene etter gradene sine, og aktuelt settpunkt som en blå rombe', 'Weather compensation in the inspector: the curve with its points placed by degrees, and the current setpoint as a blue diamond'],
    ['Føleren som får settpunktet fra kurven viser den også, og merkes «utekomp» i tabellen', 'The sensor that gets its setpoint from the curve shows it too, and is marked “utekomp” in the table'],
    ['Heter punktene noe annet, velger du dem selv med «Sett opp utekompensering». Oppsettet huskes per regulator', 'If the points are named differently, choose them with “Set up weather compensation”. The setup is remembered per controller'],
    ['Leverandørlogoene vises igjen. De var usynlige i NABE-vinduet', 'The vendor logos show again. They were invisible in the NABE window'],
    ['Et klikk i tomt område kunne åpne et systemskjema. Det er rettet', 'A click in empty space could open a system drawing. Fixed'],
  ],
  '2.55': [
    ['NABE rydder selv bort gamle oppdateringspakker et minutt etter start. Det kan frigjøre flere gigabyte', 'NABE clears out old update packages by itself a minute after start. That can free several gigabytes'],
    ['Esc lukker nå også Anleggsfil og de andre vinduene som før måtte lukkes med knappen', 'Esc now also closes Site file and the other windows that used to need the button'],
    ['«I orden» i topologien er en hake i stedet for en prikk, og antall feil og overstyrte i enhetslista står med ord', '“Fine” in the topology is a check mark instead of a dot, and the fault and override counts in the device list are spelled out'],
    ['Små knapper er lettere å treffe', 'Small buttons are easier to hit'],
    ['«Vis fram» heter nå Fullskjerm, og «Side om side» heter Sammenlign', 'The Show button is now called Full screen, and Side by side is called Compare'],
    ['Statuslinjen blander ikke lenger norsk og engelsk etter språkbytte, og forklaringen i skjemaet brytes ikke midt i ordene', 'The status line no longer mixes Norwegian and English after switching language, and the schematic legend no longer breaks mid-phrase'],
  ],
  '2.54': [
    ['Oppdatering er mye raskere: installeringen tar noen sekunder, mot nær et minutt før', 'Updating is much faster: installing takes a few seconds, against nearly a minute before'],
    ['Anleggssiden viser trend fra regulatorens egne logger, ukeprogrammet som et bånd over døgnet, pendling og utekompenseringskurve. Sier fra når noe går utenom programmet', 'The plant page shows trends from the controller’s own logs, the week schedule as a band across the day, hunting and the weather compensation curve. Says when something runs outside the schedule'],
    ['Nye funn i ord: lav gjenvinning, varme og kjøling samtidig, og føler som ikke har rørt seg på et døgn', 'New findings in words: low heat recovery, heating and cooling at once, and a sensor that has not moved in a day'],
    ['Søket øverst (Ctrl F) finner også anlegg og rom. De to andre søkefeltene er borte', 'The search at the top (Ctrl F) also finds systems and rooms. The two other search fields are gone'],
    ['Side om side sammenligner aggregater eller kurser og merker den som skiller seg ut. Vis fram gir en ren fullskjerm for kunden', 'Side by side compares air handlers or circuits and marks the one that stands out. The Show button gives a clean full screen for the customer'],
    ['Siden du var her sist: nye alarmer, feil og overstyringer øverst på anleggssiden', 'Since you were last here: new alarms, faults and overrides at the top of the plant page'],
    ['Hold inne for å skrive, så ett uheldig klikk ikke skriver til anlegget', 'Hold to write, so one stray click does not write to the plant'],
  ],
  '2.53': [
    ['Varmekurser på anlegg med engelske beskrivelser får riktig navn, for eksempel Radiators i stedet for Calculated setpoint', 'Heating circuits on sites with English descriptions get the right name, for example Radiators instead of Calculated setpoint'],
  ],
  '2.52': [
    ['Mens anlegget leses viser anleggssiden en stegliste: hver enhet står som venter, leser, lest eller svarte ikke, med antall punkter og tid. «Prøv igjen» står på dem som ikke svarte, og et klikk åpner enheten', 'While the plant is read, the plant page shows a step list: each device reads waiting, reading, read or no answer, with point count and time. Try again sits on those that did not answer, and a click opens the device'],
    ['Tegningene tegner seg selv når du åpner dem: rørene først, så det som sitter på dem. Det følger Glatt utseende og redusert bevegelse', 'The drawings draw themselves when you open them: pipes first, then what sits on them. It follows Smooth look and reduced motion'],
    ['Roligere utseende: et strekikon i stedet for klokke-emojien, og ingen glød på linjen som sveiper ved bytte av enhet', 'A calmer look: a line icon instead of the clock emoji, and no glow on the line that sweeps when you switch device'],
  ],
  '2.51': [
    ['Anleggssiden: varme- og kjølekurser viser tur og retur som store tall, med settpunkt der anlegget har et utregnet settpunkt. Ventilasjon viser tilluft og avtrekk på samme måte, også med standard tagger (RT401, RT501) uten beskrivelse. Listene har de samme tallene', 'The plant page: heating and cooling circuits show flow and return as big numbers, with a setpoint where the plant has a calculated one. Ventilation shows supply and extract the same way, also with standard tags (RT401, RT501) without a description. The lists carry the same numbers'],
    ['Anlegg uten tur og retur vises med det de har: ute, en annen føler, eller snitt og spredning for rommene. Et modus-punkt blir ikke lenger lest som avtrekk', 'Circuits without flow and return are shown by what they have: outdoor, another sensor, or the average and spread of the rooms. A mode point is no longer read as extract'],
    ['Kort og varselchips sier hvilken enhet de hører til når flere heter det samme. Verktøylinjen med søk og Kort eller Liste ligger fast når du ruller', 'Cards and alert chips say which device they belong to when several share a name. The toolbar with search and Cards or List stays put as you scroll'],
    ['Fra punkt til inspektør er bygget om: ett navn som glir i en rolig bue med en tynn strek etter, i stedet for tre lag som fløy for fort', 'From point to inspector is rebuilt: one name that glides in a calm arc with a thin line behind it, instead of three layers that flew too fast'],
  ],
  '2.50': [
    ['Midten uten valgt enhet viser nå selve anlegget: aggregater, varmekurser og kjølekurser som kort med strektegning, ett stort tall og en linjal mot settpunktet, sagt i ord («6,4 over mål»). Det som trenger en hånd står øverst, alarm og hånd i overskriften kan trykkes for å filtrere, og hvert kort sier hvor gammel verdien er. Vifter og pumper går rundt når de går, og tall som endrer seg ruller til ny verdi', 'The middle with no device selected now shows the plant itself: air handling units, heating circuits and cooling circuits as cards with a line drawing, one large number and a ruler to the setpoint, put in words («6.4 above target»). What needs a hand sits at the top, alarm and hand in the heading can be pressed to filter, and every card says how old its value is. Fans and pumps turn while they run, and numbers that change roll to the new value'],
    ['Store anlegg: søkefelt, Kort eller Liste, foldbare grupper og et skjelett mens enhetene leses. Klikk på tittelen for å gi anlegget et navn', 'Large plants: a search field, Cards or List, foldable groups and a skeleton while the devices are read. Click the title to give the plant a name'],
    ['Del visningen: en skrivebeskyttet lenke kollegaer kan åpne via mobilporten, eller «Send som fil» som lagrer anlegget som én HTML-side som virker hvor som helst uten nett', 'Share the view: a read-only link colleagues can open through the phone port, or «Send as file», which saves the plant as one HTML page that works anywhere without a network'],
    ['Spør NABE forstår tallspørsmål som «rom kaldere enn 20 grader». I «Siden sist» kan du merke et øyeblikk med navn og sammenligne med det senere', 'Ask NABE understands questions with numbers, such as «rooms colder than 20 degrees». In «Since last visit» you can mark a moment by name and compare with it later'],
    ['Enhetshodet har en vei tilbake til anlegget, snarveier til tegningene på enheten og sier «Ingen avvik» når det ikke er noe å melde. Inspektøren viser forrige lesning og hvor mye verdien har flyttet seg, og skjemaet viser hvordan rommene ligger rundt settpunktene', 'The device header has a way back to the plant, shortcuts to the drawings on the device and says «No deviations» when there is nothing to report. The inspector shows the previous reading and how far the value has moved, and the schematic shows how the rooms lie around their setpoints'],
    ['Språket sitter nå også i verktøymenyen og i tilgjengelighetslaget, og tekst som endres på stedet blir oversatt. Produsentfargen i enhetslisten ligger på høyre kant, så venstre kant bare betyr tilstand', 'The language now holds in the tools menu and in the accessibility layer too, and text that changes in place is translated. The vendor colour in the device list sits on the right edge, so the left edge only means state'],
  ],
  '2.49': [
    ['Punktet du velger sendes nå på en tynn ledning fra raden til inspektøren, med en puls langs ledningen. Turen tar en tredjedel av tiden, og et nytt valg avbryter den forrige', 'The point you pick now travels on a thin wire from the row to the inspector, with a pulse along the wire. The trip takes a third of the time, and a new pick cancels the previous one'],
    ['Verdier som endrer seg ruller inn fra den retningen de beveget seg. Når en skriving har gått gjennom, tegnes en hake ved verdien. Formen sier at det gikk bra, ikke fargen', 'Values that change roll in from the direction they moved. When a write has gone through, a check mark is drawn by the value. The shape says it went well, not the colour'],
    ['Midten uten valgt enhet viser de funne enhetene som knapper. Skannevalget sier «innen rekkevidde» i tekst i stedet for en grønn prikk, og rapporten har fått NABE-merke', 'The middle without a selected device shows the found devices as buttons. The scan choice says «in reach» in text instead of a green dot, and the report has the NABE mark'],
    ['Menyene kan brukes med tastaturet: piltaster, Home, End og Esc, og en hopp-lenke tar deg rett til punkttabellen', 'The menus work with the keyboard: arrow keys, Home, End and Esc, and a skip link takes you straight to the point table'],
  ],
  '2.48': [
    ['Halvmåler i inspektøren viser verdien mot området og grensene, og sier «over øvre grense» eller «under nedre grense» i tekst', 'A half gauge in the inspector shows the value against its range and limits, and says «above the high limit» or «below the low limit» in words'],
    ['Trenden har toning under kurven, og menyene vokser ut fra knappen de åpnes fra', 'The trend has a fade under the curve, and menus grow out of the button they open from'],
    ['Et ugyldig tall i egenskapsredigeringen rister feltet kort. Oppdateringen har en rolig glans på fremdriftsstolpen, og inspektøren har en tynn kant mens egenskaper leses', 'An invalid number in the property editor shakes the field briefly. The update has a calm sheen on its progress bar, and the inspector has a thin edge while properties are read'],
  ],
  '2.47': [
    ['Når du klikker på et punkt, flyr navnet og verdien fra raden til inspektøren. Alle egenskaper kan endres ved å klikke på verdien, med bekreftelse som viser før og etter', 'When you click a point, its name and value fly from the row to the inspector. Every property can be changed by clicking its value, with a confirmation that shows before and after'],
    ['Enhetsbytte er mykere og raskere: innholdet dempes med en gang, tegnes én gang og leses inn med en skannelinje. Bevegelseslaget er langt lettere, så det hakker ikke lenger', 'Switching device is softer and faster: the content dims at once, is drawn once and read in with a scan line. The motion layer is much lighter, so it no longer stutters'],
    ['Leverandørgruppene lukkes som en eske: enhetene flyr inn i tallmerket, og ut igjen når du åpner. Lag, menyer og dialoger går ut med en synlig bevegelse', 'The vendor groups close like a box: the devices fly into the count badge and back out when you open. Layers, menus and dialogs leave with a visible motion'],
    ['Oppdatering i appen er mye raskere: bare det som er endret pakkes ut og kopieres, så den innebygde Python-en røres ikke', 'Updating from inside the app is much faster: only what has changed is unpacked and copied, so the bundled Python is left alone'],
    ['Søk på én IP-adresse viser bare den enheten. Verdien i inspektøren oppdateres rett etter en skriving, og mobildialogen på PC-en hakker ikke etter at mobiltilgang er slått på', 'Searching a single IP address shows only that device. The value in the inspector updates right after a write, and the mobile dialog on the PC no longer stutters once mobile access is on'],
  ],
  '2.46': [
    ['Glatt utseende: fanene har en markør som glir, og menyer, dialoger og statuslinje får glass. Kan slås av i Oppsett under Bevegelse', 'Smooth look: the tabs have a gliding marker, and menus, dialogs and the status bar get glass. Can be turned off in Setup under Motion'],
    ['Kopier unntak, kalendere, periode og uke fra ett ur til flere, med forhåndsvisning. Utløpte unntak fjernes med ett trykk. COV-inkrement kan foreslås ut fra hvordan punktet faktisk svinger', 'Copy exceptions, calendars, period and week from one schedule to several, with a preview. Expired exceptions are removed with one click. The COV increment can be suggested from how the point actually moves'],
    ['Ukeprogrammet viser unntakene, kalenderne og gyldighetsperioden, med de neste 14 dagene. Alt kan redigeres, og norske helligdager legges inn med ett trykk', 'The weekly schedule shows exceptions, calendars and the effective period, with the next 14 days. All of it can be edited, and Norwegian holidays are added with one click'],
    ['EDE med min og maks, grenser, COV og varslingsklasse, egen nøkkelnavn-mal, |A|B|C| delt i kolonner, og hele anlegget i én zip', 'EDE with min and max, limits, COV and notification class, your own key name template, |A|B|C| split into columns, and the whole site in one zip'],
    ['Legg inn enhet for hånd, også bak en ruter, eller lim inn enhetslista fra Niagara. Anleggsfil du kan gi en kollega', 'Add a device by hand, also behind a router, or paste the device list from Niagara. A site file you can hand a colleague'],
    ['COV-inkrement på mange punkter, antall endringer i grafen, Structured View som mappetre, og lys eller mørk etter Windows', 'COV increment on many points, change counts in the chart, Structured View as a folder tree, and light or dark following Windows'],
    ['Simulatoren kan svare på nettverket, tvinge alarm og feil, kjøre profiler og utekompensert kurve, i opptil 60 ganger fart', 'The simulator can answer on the network, force alarms and faults, run profiles and an outdoor compensation curve, at up to 60 times speed'],
  ],
  '2.45': [
    ['Mobil med veiviser: hovedveien er at telefonen deler nettet sitt til PC-en (Wi-Fi, Bluetooth eller USB), uten noe å installere. Stegene hakes av etter det NABE ser', 'Mobile with a guide: the main way is the phone sharing its network with the PC (Wi-Fi, Bluetooth or USB), nothing to install. The steps tick off as NABE sees them'],
    ['Tailscale som reserve, med egen veiviser, egen konto per tekniker og en hjelpetekst du kan gi til en KI. Mangler brannmurregelen, kan teksten til IT kopieres', 'Tailscale as a backup, with its own guide, an account per technician and a help prompt for an AI. If the firewall rule is missing, the text for IT can be copied'],
    ['En husket telefon slipper inn uten kode også på et nytt nett. Telefonen viser enheten som er åpen på PC-en og sist brukte, en liten trend på punktet, og steg opp og ned for settpunkt', 'A remembered phone gets in without a code on a new network too. The phone shows the device open on the PC and recent ones, a small trend on the point, and step buttons for setpoints'],
    ['PC-en holdes våken mens mobiltilgangen er på, porten blir stående mens telefonen er i bruk, og Test oppsettet sier fra om lokket og Tailscale', 'The PC is kept awake while mobile access is on, the port stays open while the phone is in use, and Check the setup reports the lid and Tailscale'],
    ['Telefonsiden tåler dårlig dekning: frist på alle forespørsler, ingen opphopning, beskjed om hva som kan være galt, og tydelig varsel når det er usikkert om en skriving kom fram', 'The phone page copes with poor coverage: a deadline on every request, no pile-up, a hint at what is wrong, and a clear warning when it is not certain a write got through'],
  ],
  '2.44': [
    ['Modbus og KNX står i samme bygg som BACnet-enhetene på samme adresse eller i samme område, også når du skannet med bare gatewayens IP', 'Modbus and KNX sit in the same building as the BACnet devices on the same address or in the same range, also when you scanned with only the gateway IP'],
    ['Språkbytte tar med alt som står på skjermen, også systemlappene og tooltipene, uten omstart', 'Switching language takes everything on screen with it, the system tags and tooltips too, without a restart'],
    ['Et skann spør hva det skal lete etter: BACnet, Modbus, KNX eller alle. Valget huskes, og spørsmålet kan slås av. Knappene over enhetslista henter én protokoll om gangen', 'A scan asks what to look for: BACnet, Modbus, KNX or all. The choice is remembered, and the question can be switched off. The buttons above the device list fetch one protocol at a time'],
    ['Skannet venter ikke lenger på Modbus: enhetene kommer i lista etter hvert, og søket går videre av seg selv med egen stoppknapp', 'The scan no longer waits for Modbus: devices come into the list as they answer, and the search goes on by itself with its own stop button'],
    ['Modbus husker hvilke enheter som svarte på hver gateway og spør dem først, så anlegget står i lista på få sekunder neste gang. Adresse 255 vises ikke lenger som en egen enhet bak en gateway', 'Modbus remembers which units answered on each gateway and asks them first, so the plant is in the list within seconds next time. Address 255 is no longer shown as a unit of its own behind a gateway'],
  ],
  '2.43': [
    ['Modbus-skannet legger enhetene i lista etter hvert som de svarer, de laveste enhets-ID-ene først, og har en stoppknapp. Det som er funnet blir stående', 'The Modbus scan puts the devices in the list as they answer, the lowest unit IDs first, and has a stop button. What was found stays'],
    ['Modbus- og KNX-vinduet kan rulles når lista er lang', 'The Modbus and KNX windows scroll when the list is long'],
    ['Modbus-enheter uten registerkart leses ikke lenger i bakgrunnen, så bussen er ledig for enheten du åpner', 'Modbus devices without a register map are no longer read in the background, so the bus is free for the device you open'],
  ],
  '2.42': [
    ['Modbus TCP: skannet finner alle enhetene bak en seriell gateway. Tidligere ble bare ni faste enhets-ID-er spurt; nå går det gjennom 1–247 når det står en gateway der, og spør flere ganger fordi gatewayen mister spørsmål. Det tar et par minutter. Eget felt for enhets-ID når du vet den', 'Modbus TCP: the scan finds every unit behind a serial gateway. Before, only nine fixed unit IDs were asked; now it goes through 1–247 when there is a gateway, and asks more than once because the gateway loses questions. It takes a couple of minutes. A field of its own for the unit ID when you know it'],
    ['Registerkart fra Excel med en blokk per punkt (Display Point, Point Name, BACnet Obj/Modbus Reg) leses direkte, med adresser som teller fra 1', 'Register maps from Excel with one block per point (Display Point, Point Name, BACnet Obj/Modbus Reg) are read as they are, with addresses counting from 1'],
    ['Lesing bak en travel gateway prøver igjen før et punkt står uten verdi, og baudraten du velger ved skann på seriell port brukes', 'Reading behind a busy gateway tries again before a point is left without a value, and the baud rate you choose for a serial scan is used'],
  ],
  '2.41': [
    ['Igangkjøring: åpne protokollen fra FastEL (.xlsm), og hver rad kobles til punktet i enheten. Kryss av OK eller Avvik med verdi og klokkeslett, og lag en utfylt kopi: bare tomme felt fylles, originalen og makroene røres ikke. IO-lista kan også limes inn fra Excel og sammenlignes med enheten. Under ⋯-menyen', 'Commissioning: open the protocol from FastEL (.xlsm) and every row is linked to the point in the device. Tick OK or Differs with value and time, and make a filled copy: only empty fields are filled, the original and its macros are not touched. The IO list can also be pasted from Excel and compared with the device. Under the ⋯ menu'],
    ['Skriv uten prioritet: valget «uten pri» i skriveskjemaet er en vanlig endring av verdien, ikke overstyring. Under skjemaet står hva frigi gir, lest fra prioritetstabellen', 'Write without priority: the “no pri” choice in the write form is a plain change of the value, not an override. Under the form it says what release gives, read from the priority array'],
  ],
  '2.40': [
    ['Systemtaggene kjenner også Beckhoff-skrivemåten S36026 (og s36026, 36026) ved siden av 360.026 og A_360_001, i appen, på mobil og i anleggsminnet', 'The system tags also know the Beckhoff spelling S36026 (and s36026, 36026) next to 360.026 and A_360_001, in the app, on the phone and in the site memory'],
    ['Leverandørlogoer i topologi: i Samlet står logoen ved hver leverandør og i sidepanelet, i Spredt over protokollnavnet', 'Vendor logos in the topology: in Grouped the logo sits at each vendor and in the side panel, in Spread above the protocol name'],
  ],
  '2.39': [
    ['Søket i anlegget kan eksporteres som EDE: hver enhet med treff får sine egne EDE-filer med bare de punktene, i en mappe per enhet i én zip. Enhetsnummer og objektnummer er enhetens egne, så filene stemmer med riktig enhet', 'The plant search can be exported as EDE: each device with a match gets its own EDE files with only those points, in a folder per device in one zip. Device and object numbers are the device own, so the files match the right device'],
  ],
  '2.38': [
    ['Leverandørlogoer i NABE-stil: Beckhoff, Siemens og flere vises med sin egen logo i én farge, i appens tekstfarge, så de følger lys og mørk visning. Leverandører uten logo står som ordmerke. Nye logoer legges i logoer/, og lag_logoer.py gjør dem klare', 'Vendor logos in the NABE style: Beckhoff, Siemens and more show their own logo in one colour, in the text colour of the app, so they follow light and dark. Vendors without a logo stay as a wordmark. New logos go in logoer/, and lag_logoer.py prepares them'],
    ['Alarm er en bjelle overalt, ikke en trekant: i kartet, på anleggslinja, i ventelinja og i figurene', 'An alarm is a bell everywhere, not a triangle: in the map, on the plant line, in the wait line and in the shapes'],
    ['Systemtagger: hver enhet viser hvilke systemer den har punkter i (320 Varme, 360 Luftbehandling), i appen og på mobil. Mobil bruker samme navn som appen: anleggsnavn, leverandørnavn og adresseendelse der flere enheter heter det samme', 'System tags: each device shows which systems it has points in (320 Heating, 360 Air handling), in the app and on the phone. The phone uses the same names as the app: site name, vendor name and the end of the address where several devices share a name'],
    ['Roligere popups: listen og anleggslinja tegnes ikke på nytt mens en popup er åpen, men én gang når den lukkes. Det var den som gjorde at innstillinger og andre popups hakket under innlesing', 'Calmer popups: the list and the plant line are not redrawn while a popup is open, but once when it closes. That redraw was what made settings and other popups stutter during a read'],
    ['Topologi: linjene og de rennende prikkene ligger i eget lag, ringene rundt alarm og feil går noen runder og står så stille, og dra og zoom leser mindre. Strekene i Samlet følger kortene også rett etter bytte fra Spredt', 'Topology: the lines and the flowing dots sit in a layer of their own, the rings around alarm and fault run a few rounds and then rest, and drag and zoom read less. The lines in Grouped follow the cards also right after switching from Spread'],
  ],
  '2.37': [
    ['Roligere popups: animasjonene bak en åpen popup står stille og tabellen tegner ikke nye verdier før popupen lukkes. Færre rader blinker per oppdatering, og tallet synker av seg selv på en treg maskin', 'Calmer popups: the animations behind an open popup stand still and the table does not redraw values until the popup closes. Fewer rows flash per update, and the number drops by itself on a slow machine'],
    ['Topologi: du kan zoome med hjulet midt i et drag, og zoomen glir lettere. Områder i helt ulike deler av adresserommet vises som egne bygg, også når de ligger bak samme VPN', 'Topology: you can zoom with the wheel in the middle of a drag, and the zoom glides more easily. Ranges in quite different parts of the address space show as separate buildings, even behind the same VPN'],
    ['Høyreklikk på et bygg i enhetslista: Skann bygget på nytt, Gi navn, Kopier området. Skann av flere områder stopper ikke lenger ved første feil, og BACnet prøves én gang til der Modbus eller KNX svarte men BACnet ikke', 'Right-click a building in the device list: Scan this building again, Name it, Copy the range. A scan of several ranges no longer stops at the first error, and BACnet is tried once more where Modbus or KNX answered but BACnet did not'],
    ['Leverandører har en liten merkeplate i NABE-stil (BECKHOFF, WAGO og videre) i enhetslista og i enhetsoverskriften. Mobilsiden er sortert i bygg og system (320.012, Varme), med valg for type eller ingen gruppering', 'Vendors have a small badge in the NABE style (BECKHOFF, WAGO and so on) in the device list and the device header. The mobile page is sorted into buildings and systems (320.012, Heating), with a choice for type or no grouping'],
  ],
  '2.36': [
    ['Mobil: et offentlig Wi-Fi uten brannmurregel er nå en feil med Åpne som hovedknapp, gjeste- og IoT-nett får en egen advarsel, og et hotspot sperret av IT forklares med to veier videre (telefonens hotspot eller USB-deling). Mobil-ikon i toppen', 'Mobile: a public Wi-Fi without a firewall rule is now an error with Open as the main button, guest and IoT networks get their own warning, and a hotspot blocked by IT is explained with two ways on (the phone hotspot or USB tethering). Mobile icon in the top bar'],
    ['Standardregler for varme, kjøling og ventilasjon følger med og er på fra start: feil i vifter, pumper og kjøleanlegg, frostvakt, filter, lavt vanntrykk, høy CO2 og overstyringer. Slå en av med en regel med samme id og aktiv: false i egen fil', 'Standard rules for heating, cooling and ventilation come with NABE and are on from the start: faults in fans, pumps and cooling plant, frost protection, filters, low water pressure, high CO2 and overrides. Switch one off with a rule with the same id and aktiv: false in your own file'],
    ['Innstillinger har foldbare grupper i stedet for én lang liste. Alarm har bjelle i stedet for trekant, solbriller settes på i lys visning, lys visning har litt mer dybde, avviksliste fra settpunkt får plass til punktnavnet, og anleggsoversikten skiller enheter med samme navn på adresse', 'Settings have collapsible groups instead of one long list. Alarms have a bell instead of a triangle, sunglasses go on in light mode, light mode has a little more depth, the setpoint deviation list has room for the point name, and the plant overview tells devices with the same name apart by address'],
  ],
  '2.35': [
    ['Verdisøk i søkefeltet: >25, <=10, =0 eller 20..22 filtrerer på måleverdien, og kan blandes med ord, for eksempel RT401 >22. Fungerer også i søket over alle leste enheter', 'Value search in the search field: >25, <=10, =0 or 20..22 filters on the measured value and can be mixed with words, for example RT401 >22. It also works in the search across all read devices'],
    ['Eksport til Excel (.xlsx): punktlisten med tall som tall, fast overskrift, filter og et eget ark som sier hvor filen kom fra. Under Rapport og eksport, og i paletten', 'Export to Excel (.xlsx): the point list with numbers as numbers, a fixed header, a filter and a sheet saying where the file came from. Under Report and export, and in the palette'],
    ['Enhetslinjen bryter nå linjen på smal skjerm i stedet for at tellerne havner oppå klokkevarselet, og filtrene i paletten heter «Only in alarm» på engelsk i stedet for en blanding', 'The device bar now wraps on a narrow screen instead of the counters landing on top of the clock warning, and the palette filters read «Only in alarm» in English instead of a mixture'],
  ],
  '2.34': [
    ['Raskere start: skript og stilark hentes bare én gang per versjon i stedet for å spørres om 67 ganger ved hver åpning. En vanlig åpning er ferdig lastet på ca. 0,4 sekunder mot 0,9. Utseendet er det samme, og en oppdatering gir nye adresser, så du får aldri en blanding av gammelt og nytt', 'Faster start: scripts and style sheets are fetched once per version instead of being asked about 67 times at every opening. A normal opening is fully loaded in about 0.4 seconds instead of 0.9. The look is the same, and an update gives new addresses, so you never get a mix of old and new'],
    ['Store punktlister fylles ca. 35 % raskere: 5000 punkter er komplette på 1,1 sekunder mot 1,7, uten at noe vises annerledes', 'Large point lists fill about 35 % faster: 5000 points are complete in 1.1 seconds instead of 1.7, without anything looking different'],
  ],
  '2.33': [
    ['Test oppsettet: i Mobil-dialogen sjekker NABE kabel, om porten svarer på PC-ens adresser, brannmur, hotspot og telefonoppslag, og sier hva du kan gjøre med hver linje. Listen kan kopieres som melding', 'Check the setup: in the Mobile dialog NABE checks the cable, whether the port answers on the PC addresses, the firewall, the hotspot and phone lookup, and says what you can do about each line. The list can be copied as a message'],
    ['Mobilsiden tåler å miste kontakten: den sier fra, prøver igjen av seg selv og sier at det du har satt slippes uansett. Skjermen holdes våken mens en test går eller noe står overstyrt, og telefonen vibrerer ulikt for skrevet, ferdig og feil', 'The mobile page copes with losing contact: it says so, retries by itself and says that what you set is released anyway. The screen stays awake while a test runs or something is overridden, and the phone vibrates differently for written, done and failed'],
    ['Loggen over det telefonen gjorde har telefonnavn, enhet, punkt og verdi, ligger i en fil og kan kopieres eller lastes ned som CSV. Prøv og se svar huskes med tall, telefonen viser før og etter mot forrige test, og besøksrapporten har deler for testene og for det telefonen gjorde siste døgn', 'The log of what the phone did has phone name, device, point and value, is kept in a file and can be copied or downloaded as CSV. Try and see the response is remembered with numbers, the phone shows before and after against the previous test, and the visit report has parts for the tests and for what the phone did in the last day'],
    ['Protokollprikkene er borte: BACnet, Modbus og KNX står med navn, og valgt filter har hake', 'The protocol dots are gone: BACnet, Modbus and KNX are shown by name, and the chosen filter has a check mark'],
  ],
  '2.32': [
    ['Mobil: telefonen styrer testen direkte mot NABE på PC-en, på PC-ens hotspot eller samme Wi-Fi, uten VPN og uten TeamViewer. Skann en QR-kode eller skriv koden, så er du inne. Skriving er av til du slår den på, alt telefonen setter slippes av seg selv, og en telefon du har lagt til huskes på MAC-adressen og kommer rett inn på hotspotet', 'Mobile: the phone talks straight to NABE on the PC, over the PC hotspot or the same Wi-Fi, without VPN and without TeamViewer. Scan a QR code or type the code and you are in. Writing is off until you turn it on, everything the phone sets is released by itself, and a phone you have added is remembered by its MAC address and comes straight in on the hotspot'],
    ['Hotspot fra NABE: slå på Windows sitt mobile hotspot med ett trykk, og Wi-Fi-koden i dialogen kobler telefonen til riktig nett. Det NABE slo på, slår NABE av igjen når du lukker mobiltilgang', 'Hotspot from NABE: turn on the Windows mobile hotspot with one press, and the Wi-Fi code in the dialog joins the phone to the right network. What NABE turned on, NABE turns off again when you close mobile access'],
    ['Prøv og se svar: setter et pådrag til 0, 50 og 100 % med pause imellom og viser dødtid, tid til 63 % og forsterkning som tall i stedet for øyemål. Pådraget slippes alltid til slutt, også ved avbrudd og feil', 'Try and see the response: sets an output to 0, 50 and 100 % with a pause between and shows dead time, time to 63 % and gain as numbers instead of by eye. The output is always released at the end, also on cancel and on error'],
    ['Mobilsiden er bygget som en app: store titler, glass over et lysende bakteppe, sveip på rader, kantsveip tilbake, trekk for å oppdatere, langt trykk på en widget, ark du drar ned, og app-ikon så den kan ligge på hjemskjermen', 'The mobile page is built like an app: large titles, glass over a glowing backdrop, swipe on rows, edge swipe back, pull to refresh, long press on a widget, sheets you drag down, and an app icon so it can live on the home screen'],
    ['Popups med omtanke: bekreftelsen for å skrive viser før og etter, prioritet og slipptid, og hvert overlegg har et ikon og én linje om hva det er til for. Statusprikker er fjernet: tilstand står med ord og symboler', 'Popups with thought: the confirmation for writing shows before and after, priority and release time, and every overlay has an icon and one line about what it is for. Status dots are gone: state is shown with words and symbols'],
    ['Koble direkte: står du rett på kabelen og må sette IP selv, finner NABE enheten, foreslår en ledig adresse i samme nett, setter den på kortet og skanner. Adressen huskes til neste gang, og en knapp tar kortet tilbake til automatisk adresse. Bare PC-ens eget kort endres, og Windows spør om administrator', 'Connect directly: if you are plugged straight in and must set the IP yourself, NABE finds the device, suggests a free address in the same network, sets it on the adapter and scans. The address is remembered, and one button puts the adapter back on an automatic address. Only the PC’s own adapter is changed, and Windows asks for administrator'],
    ['Alarmer som ikke går noen vei: NABE leser varselklassene og hva hvert punkt melder gjennom, og sier fra om en klasse uten mottaker, en klasse som ikke finnes, og mottakere som ikke lytter på noe. Det tas etter skannet, en enhet av gangen, og leser bare', 'Alarms that go nowhere: NABE reads the notification classes and what each point reports through, and says so about a class with no recipient, a class that does not exist, and recipients that listen for nothing. It runs after the scan, one device at a time, and only reads'],
    ['Nederst i vinduet står «Alarmveier» med hvor langt sjekken er og hva den fant. Er noe galt sier den det med ord, og et trykk åpner forslagene. NABO nevner det én gang per anlegg', 'The bottom bar shows “Alarm routes” with how far the check has come and what it found. If something is wrong it says so in words, and a click opens the suggestions. NABO mentions it once per site'],
  ],
  '2.31': [
    ['Mine anlegg: startsiden viser for hvert anlegg hvor mange forslag som er åpne, hvor mange du bør se på først og hvor mange som er nye, med tid for siste besøk. Overskriften sier hvor mange anlegg som har noe å se på', 'My sites: the start page shows for each site how many suggestions are open, how many to look at first and how many are new, with the time of the last visit. The heading says how many sites have something to look at'],
    ['Lær av meg: «Ikke feil» på en rad i forslagene gjør at NABE slutter å foreslå akkurat det punktet, på akkurat det anlegget. Du velger hvorfor, og det står en liste nederst der hvert valg kan angres. Valgene går ut av seg selv, og følger enheten selv om IP-adressen endres', 'Learn from me: “Not a fault” on a row in the suggestions makes NABE stop suggesting exactly that point, at exactly that site. You choose why, and a list at the bottom lets every choice be undone. The choices run out by themselves, and follow the device even if its IP address changes'],
    ['Besøksrapporten sier til slutt hva NABE gjorde mot anlegget: antall lesinger, skriv (som regel null), hvor mange enheter som ble spurt og i hvilket tidsrom. Det er svaret kundens IT-ansvarlige ellers må spørre om', 'The visit report ends by saying what NABE did to the plant: the number of reads, writes (usually none), how many devices were asked and over what period. It is the answer the IT contact at the customer would otherwise have to ask for'],
    ['Glemte overstyringer: forslaget om overstyrte punkter sier nå hvor lenge de har stått overstyrt, regnet fra første besøk NABE så det. Står noe over to uker, rykker forslaget opp og sier det', 'Forgotten overrides: the suggestion about overridden points now says how long they have been overridden, counted from the first visit NABE saw it. If something has stood for over two weeks, the suggestion moves up and says so'],
    ['Startsiden sier også om et anlegg har fått færre eller flere åpne forslag enn forrige gang det ble talt på en annen dag', 'The start page also says whether a site has fewer or more open suggestions than the last time it was counted on another day'],
    ['Når tre av punktene du har satt til side har samme ord i navnet, for eksempel «reserve», spør NABE om resten med det ordet også kan settes til side. Nei huskes', 'When three of the points you have set aside share a word in the name, such as “reserve”, NABE asks whether the rest with that word can be set aside too. A no is remembered'],
  ],
  '2.30': [
    ['Forslag som arbeidsliste: hvert forslag kan merkes som utført eller settes til side i en uke, og NABE husker det per anlegg. Det kommer tilbake av seg selv hvis noe nytt dukker opp, med et lite merke som sier hvor mange nye', 'Suggestions as a worklist: each suggestion can be marked done or put aside for a week, and NABE remembers it per plant. It comes back by itself if something new turns up, with a small note on how many are new'],
    ['Kopier som melding: ett forslag blir en ferdig tekst til en kollega eller kunden, med hva det gjelder, hvorfor og hva som bør sjekkes', 'Copy as message: one suggestion becomes a ready text for a colleague or the customer, with what it concerns, why and what to check'],
    ['Besøksrapporten tar nå med forslagene som er åpne og de som er utført, og kan lagres som én fil som åpnes i hvilken som helst nettleser, uten at NABE trengs', 'The visit report now includes the open suggestions and the ones that are done, and can be saved as one file that opens in any browser, without NABE'],
    ['API og dokumentasjon: ⋯-menyen åpner dokumentasjonen av NABEs eget grensesnitt, slik at anlegget kan leses fra Python, Excel eller curl mens NABE kjører', 'API and documentation: the ⋯ menu opens the documentation of the interface NABE itself has, so the plant can be read from Python, Excel or curl while NABE runs'],
  ],
  '2.29': [
    ['Aggregat som går utenfor driftstid: NABE leser ukeprogrammene og setter dem ved siden av punktene som sier at noe går. Står programmet på av og aggregatet går, kommer det i Forslag, med hvor lenge programmet har sagt av og om punktet er overstyrt', 'Units that run outside the schedule: NABE reads the weekly schedules and sets them beside the points that say something is running. If the schedule says off and the unit runs, it shows in Suggestions, with how long the schedule has said off and whether the point is overridden'],
    ['Døde punkter: NABE husker hva hver føler viste ved forrige besøk, i en fil per anlegg. En føler med nøyaktig samme verdi på tre ulike dager får en dobbel understrek i tabellen og kommer i Forslag. Er nesten alle følerne på en enhet uendret, sier NABE at det er enheten som ikke oppdaterer', 'Dead points: NABE remembers what each sensor showed on the previous visit, in a file per plant. A sensor with exactly the same value on three different days gets a double underline in the table and shows in Suggestions. When nearly all sensors on a device are unchanged, NABE says it is the device that is not updating'],
  ],
  '2.28': [
    ['Flere varsler på festede punkter: klokka setter nå også «på lenger enn» (en pumpe som går hele døgnet, en dør som står åpen), «ikke lest på» og «endrer seg for fort». Serveren følger dem i bakgrunnen og sier fra, også når vinduet ikke er foran', 'More alerts on pinned points: the bell now also sets “on for more than” (a pump that runs all day, a door left open), “unread for” and “changes too fast”. The server follows them in the background and tells you, also when the window is not in front'],
    ['Pådrag uten effekt: en ventil som har stått på 100 % i et kvarter uten at rommet følger, er noe annet enn en måling som avviker fra settpunktet, og peker på ventil, pumpe eller tilførsel. NABE ser etter det for festede romregulatorer og i opptak, og Forslag til service sier hvilke du kan feste for å få sjekket det', 'Actuator with no effect: a valve that has stood at 100 % for a quarter of an hour without the room following is something other than a measurement off its setpoint, and points at the valve, the pump or the supply. NABE looks for it for pinned room controllers and in recordings, and Service suggestions says which ones you can pin to have it checked'],
    ['Kringkastingsstorm: Who-Is, I-Am og COV-varsler som kommer i hundrevis i sekundet telles, og NABE sier fra med hastighet og hvem som sender mest, i statuslinja, i trafikkloggen og i forslagene. Det samme for det NABE selv sender', 'Broadcast storm: Who-Is, I-Am and COV notifications that arrive by the hundred a second are counted, and NABE tells you the rate and who sends most, in the status bar, the traffic log and the suggestions. The same for what NABE itself sends'],
    ['Egne regler: du skriver regler i en JSON-fil («varsle hvis X, sjekk Y»), og de vises i Forslag til service. Knappen «Åpne regelfila» lager en mal med eksempler første gang. Feil i fila vises som et forslag med hvilken regel det gjelder og hva som mangler. Rettet: starter per time vises nå også i resultatet av et opptak, og bakgrunnsløkkene i serveren kunne stoppe av seg selv etter en stund, noe de ikke lenger gjør', 'Own rules: you write rules in a JSON file (“alert if X, check Y”), and they show in Service suggestions. The “Open the rules file” button makes a template with examples the first time. Mistakes in the file are shown as a suggestion saying which rule and what is wrong. Fixed: starts an hour now also show in the result of a recording, and the server’s background loops could stop by themselves after a while, which they no longer do'],
  ],
  '2.27': [
    ['Idriftsettelse: lim inn en punktliste med område for hvert punkt, så leser NABE alt, krysser av det som svarer, ikke er i feil, overstyrt eller ute av drift og ligger innenfor, og lager en rapport du kan skrive ut eller lagre som PDF. Resten kan godkjennes for hånd med en kommentar', 'Commissioning: paste a point list with a range for each point and NABE reads everything, ticks off what answers, is not faulty, overridden or out of service and sits inside its range, and makes a report you can print or save as PDF. The rest can be approved by hand with a comment'],
    ['Starter per time for festede punkter: en pumpe eller kompressor som starter mange ganger i timen slites ut lenge før den alarmerer. NABE teller i bakgrunnen og sier fra, også i opptak. Urimelige verdier som -50 grader og 0 ppm CO2 merkes med forklaring, og står en føler helt stille finner du det i «Forslag til service»', 'Starts an hour for pinned points: a pump or compressor that starts many times an hour wears out long before it alarms. NABE counts in the background and says so, in recordings too. Impossible values like -50 degrees and 0 ppm CO2 are marked with the reason, and a sensor that stands perfectly still is found in “Service suggestions”'],
    ['Grenser på festede punkter: klokka på et festet punkt setter nedre og øvre grense, og NABE gir beskjed når den passeres, også når vinduet ikke er foran (skrivebordsvarsel og kort lyd, hvis du vil ha det). «Mest alarmerende» viser hvilke punkter som alarmerer oftest, med de nye og sjeldne først så de som alltid roper ikke skjuler dem', 'Limits on pinned points: the bell on a pinned point sets a lower and an upper limit, and NABE tells you when it is passed, also when the window is not in front (desktop notification and a short tone, if you want them). “Most alarming” shows which points alarm most often, the new and the rare first so the ones that always shout do not hide them'],
    ['Rutere og MS/TP i Topologi: hvor mange enheter hver ruter og hvert nett bærer, med varsel nær og over 32 enheter på ett MS/TP-nett. To enheter som svarer fra samme adresse, og samme MAC på flere adresser, meldes. Topologi kan lagres som SVG eller PNG til dokumentasjon, og «Støttepakke» samler enhetsliste, forslag og trafikklogg i én fil du kan sende videre', 'Routers and MS/TP in Topology: how many devices each router and each network carries, with a warning near and over 32 devices on one MS/TP network. Two devices answering from one address, and the same MAC on several addresses, are reported. Topology can be saved as SVG or PNG for documentation, and “Support package” gathers the device list, suggestions and traffic log in one file you can send on'],
  ],
  '2.26': [
    ['Flere anlegg i ett skann. På startkortet kan du huke av flere kjente anlegg (boksen kommer fram når du peker på prikken, mellomrom huker av det markerte, og «Velg alle i rekkevidde» tar alle du har vei til), og trykke «Skann» én gang. Har du først huket av ett, velger et trykk på en rad flere. Områder på ulike nettkort skannes samtidig; er de bak samme kort, tas de etter hverandre', 'Several sites in one scan. On the start card you can tick several known sites (the box appears when you point at the dot, space ticks the marked one, and “Select all in reach” takes every one you have a route to), and press Scan once. Once one is ticked, a click on a row selects more. Ranges on different network adapters are scanned at the same time; behind the same adapter they are taken one after another'],
  ],
  '2.25': [
    ['Forslag til service: en kort liste over hva som er verdt å se på først i anlegget, og hva du kan sjekke der. Den bygger på det som allerede er lest (enheter med nesten alle punkter i feil, enkeltpunkter med feil, alarmer, målinger langt fra settpunktet, overstyringer, punkter ute av drift, enheter som ikke lot seg lese, felles enhets-ID, stille enheter, feil klokke og like navn), og sier hvor mye den bygger på. Klikk en enhet for å gå dit. Åpnes fra Verktøy eller søket', 'Service suggestions: a short list of what is worth looking at first in the plant, and what you can check there. It is built on what has already been read (devices with nearly all points faulty, single faulty points, alarms, measurements far from their setpoint, overrides, points out of service, devices that could not be read, shared device IDs, silent devices, wrong clocks and equal names), and says how much it is built on. Click a device to go there. Opened from Tools or the search'],
  ],
  '2.24': [
    ['Gjennomgang av animasjonene. De rennende prikkene på linjene i Topologi sto stille for alle som har «reduser bevegelse» slått på i Windows, selv om de viser at data går; nå går de, og stopper bare hvis du selv slår av bevegelse i NABE. Lasteindikatoren på enhetskortet som venter på et tall å fylle mot sto også stille, og går nå som et bånd. Alle unntak for «reduser bevegelse» følger nå samme regel, så valget ditt i NABE gjelder overalt. Elleve ubrukte animasjoner og en dobbel definisjon er ryddet bort', 'A review of the animations. The flowing dots on the links in Topology stood still for anyone with "reduce motion" switched on in Windows, even though they show that data is moving; now they run, and stop only if you switch motion off in NABE yourself. The loading indicator on a device card waiting for a number to fill toward was also still, and now moves as a band. All the exceptions for "reduce motion" now follow the same rule, so your choice in NABE applies everywhere. Eleven unused animations and a double definition have been cleared out'],
  ],
  '2.23': [
    ['Appen starter og går raskere. Sidene hentes nå på nytt bare når de er endret, så nettleseren beholder det den allerede har kompilert, og start-tiden er omtrent en tredel av før. De pakkede filene lagres i stedet for å pakkes på nytt for hver forespørsel. Pekertegningen, som bygde et lerret over hele skjermen ved oppstart, venter til du faktisk bruker den. Anleggsstatusen tegnes høyst fire ganger i sekundet under et skann, og feltet med fremdrift tvinger ikke lenger siden til å regne ut oppsettet på nytt for hvert steg', 'The app starts and runs faster. The pages are now fetched again only when they have changed, so the browser keeps what it has already compiled, and the start-up time is about a third of what it was. The packed files are kept instead of being packed again for every request. The pointer drawing, which built a canvas over the whole screen at start-up, waits until you actually use it. The plant status is drawn at most four times a second during a scan, and the progress in the field no longer forces the page to work out its layout again at every step'],
    ['Topologi, spredt: bildet henger ikke lenger. Symboler og kort bygges først når du zoomer dit, og bare for det du ser, så et anlegg på flere hundre enheter beveger seg like lett som ett på ti (målt: 25 ms per bilde mot 133 ms før). Enhetene har symbol for hva de er, grupperes på leverandør innenfor hver buss, og kortene er større og lettere å lese. Samlet visning har ingen rullefelt: alt tilpasses vinduet, du drar for å flytte og zoomer med hjulet', 'Topology, spread view: the picture no longer stutters. Symbols and cards are built only when you zoom to them, and only for what you can see, so a plant of hundreds of devices moves as lightly as one of ten (measured: 25 ms a frame against 133 ms before). Devices have a symbol for what they are, are grouped by vendor inside each bus, and the cards are larger and easier to read. The grouped view has no scrollbars: everything is fitted to the window, you drag to move and zoom with the wheel'],
  ],
  '2.22': [
    ['Beckhoff-enheter som kom opp som «Ukjent» og uten navn får nå riktig gruppe. Når en enhet ikke svarer på navnet eller leverandøren i første forsøk, spør NABE en gang til med mer tålmodighet, leser leverandørnummeret, og leser modellnavnet i bakgrunnen («BACnet/IP for TwinCAT» er Beckhoff). Modbus og KNX regnes ikke lenger som «stille» fordi de ikke dukker opp i et BACnet-søk', 'Beckhoff devices that showed up as Unknown and without a name now get the right group. When a device does not answer the name or the vendor on the first try, NABE asks once more with more patience, reads the vendor number, and reads the model name in the background (BACnet/IP for TwinCAT is Beckhoff). Modbus and KNX are no longer counted as quiet because they do not show up in a BACnet search'],
    ['Topologi, spredt visning: zoomen glir mykt, linjene er tegnet i skjermpiksler så de er skarpe på alle nivåer, og det går rennende prikker langs dem så du ser at det går data. Zoomer du inn blir prikkene til enhetene selv, med ikon, navn og type, og helt inne også adresse, leverandør og punkter. Navn har fast størrelse og legger seg aldri oppå hverandre. Hver adapter holder sin egen avstand, så ett stort anlegg ikke trekker alle de andre langt ut', 'Topology, spread view: the zoom glides, the lines are drawn in screen pixels so they stay sharp at every level, and flowing dots run along them so you can see that data moves. Zoom in and the dots become the devices themselves, with icon, name and kind, and right up close also address, vendor and points. Names keep a fixed size and never lie on top of each other. Each adapter keeps its own distance, so one large site does not pull all the others far out'],
    ['Alarmer på en enhet som ellers er i orden vises som en liten markering, ikke som en stor alarm. Bildet tegnes ikke lenger på nytt hvert par sekunder, og i samlet visning drar du siden rundt og zoomer ut for å se mange anlegg på én gang. Like navn (Beckhoff_0 på tolv enheter) får slutten av adressen ved siden av', 'An alarm on a device that is otherwise fine shows as a small mark, not a large alarm. The picture is no longer redrawn every few seconds, and in the grouped view you drag the page around and zoom out to see many sites at once. Identical names (Beckhoff_0 on twelve devices) get the end of the address beside them'],
  ],
  '2.21': [
    ['Topologi (før: Nettverkskart) har fått tre visninger: Status, som viser hele anlegget på én linje per sted med verste tilstand, Samlet, med enhetene gruppert per protokoll, og Spredt, der hver enhet er en prikk for seg med koblingen til stedet, kortet og PC-en. Protokollene har egne farger (BACnet blå, Modbus oransje, KNX grønn), tilstanden vises med form (trekant alarm, rombe feil, ring overstyrt), og linjene mellom boksene har rennende prikker i protokollens farge', 'Topology (formerly Network map) now has three views: Status, which shows the whole plant as one line per site with its worst state, Grouped, with the devices gathered per protocol, and Spread, where every device is a dot of its own with its link to the site, the adapter and the PC. The protocols have their own colours (BACnet blue, Modbus orange, KNX green), the state shows as a shape (triangle alarm, diamond fault, ring overridden), and the lines between the boxes carry flowing dots in the colour of the protocol'],
    ['Husket anlegg ligger som liste til venstre i Topologi, med søk. Et anlegg innen rekkevidde legges til skannet med ett trykk uten at du forlater siden: kortet blir en radar og enhetene dukker opp en etter en. Detaljer for enhet, sted og kort åpnes til høyre, med knapper for å åpne, lese på nytt, nettside og kopiere adressen', 'Remembered sites are a list on the left in Topology, with search. A site within reach is added to the scan with one click without leaving the page: the card turns into a radar and the devices show up one by one. Details for a device, site or adapter open on the right, with buttons to open, read again, web page and copy the address'],
    ['Skriv navnet på et anlegg i skannefeltet (Nordbygget), så skannes områdene det ble husket med. Det holder med starten av navnet hvis bare ett anlegg begynner slik', 'Type the name of a site in the scan field (Nordbygget) and the ranges it was remembered with are scanned. The start of the name is enough when only one site begins like that'],
  ],
  '2.20': [
    ['NABE finner selv ut hvem som har laget en enhet, i stedet for å legge den under «Ukjent»: først hva enheten sier, så nettsiden den viser (leses etter skannet, også for BACnet), MAC-adressen og til slutt navnet (ECY er Distech, Corrigo er Regin, GOLD er Swegon, Energy Valve er Belimo). Hold over gruppenavnet for å se hvorfor. Står den feil, flytter du den med høyreklikk, og valget huskes', 'NABE works out who made a device instead of putting it under "Unknown": first what the device says, then the web page it shows (read after the scan, for BACnet too), the MAC address and finally the name (ECY is Distech, Corrigo is Regin, GOLD is Swegon, Energy Valve is Belimo). Hold over the group name to see why. If it is wrong, move it with a right-click and the choice is remembered'],
    ['Én ETS-fil dekker hele anlegget: den første du importerer brukes av alle KNX-gatewayer, og en enkelt gateway kan få sin egen. Klikk på filnavnet i toppen for detaljer: opprinnelig fil, hvor den ligger, hvor mange adresser og linjer, hvem som bruker den, og knapper for å vise den i mappen, laste den ned og bytte eller oppdatere', 'One ETS file covers the whole plant: the first one you import is used by every KNX gateway, and a single gateway can get its own. Click the file name at the top for details: the original file, where it is kept, how many addresses and lines, who uses it, and buttons to show it in the folder, download it and change or update it'],
    ['KNX-skjemaet leser nå begge navnemåtene i prosjektet (system-rom-kode og bygg-rom-funksjon) og bygger romkort med nærvær, lys, luftmengde og CO2. Gruppeadresser som ikke hører til et rom blir ikke lenger til et «aggregat»', 'The KNX schematic now reads both naming ways in the project (system-room-code and building-room-function) and builds room cards with presence, light, air flow and CO2. Group addresses that do not belong to a room no longer turn into an "air handler"'],
    ['Alle grupper kan alltid lukkes: hver buss har en overskrift som lukker alle gruppene under seg, og i hvert nett er leverandørgruppene egne knapper, med buss først. Verktøylinja over tabellen bryter til to rader i stedet for å renne ut av ruta, så COV/Poll ved siden av intervallet alltid er synlig', 'All groups can always be closed: each bus has a heading that closes all the groups under it, and within each network the maker groups are buttons of their own, with the bus first. The toolbar above the table wraps to two rows instead of running out of the pane, so COV/Poll beside the interval is always visible'],
    ['KNX-lesing: høyreklikk viser hvilken modus lesingen er i (forsiktig, vanlig, raskt), hvor mange spørsmål i sekundet som faktisk går, og om farten er bremset av trafikk. Er linjen så treg at kvitteringene setter farten, åpnes en andre tunnel hvis gatewayen har en ledig, og de to deler samme takt', 'KNX reading: right-click shows which mode the reading is in (careful, normal, fast), how many questions a second actually go, and whether the pace is slowed by traffic. If the line is so slow that the acknowledgements set the pace, a second tunnel is opened if the gateway has one free, and the two share the same pace'],
  ],
  '2.19': [
    ['KNX leser raskere og smartere: prosjektfila sier hvilken linje hver gruppeadresse hører til, så gatewayen spør sin egen linje først. Verdiene lagres, så en gateway du åpner igjen viser siste kjente verdier med alder med en gang og spør bare på nytt etter det som er gammelt. Farten følger hvor travelt bussen er, og kan velges med høyreklikk. Importer .knxproj-fila på nytt for å få linjene', 'KNX reads faster and smarter: the project file says which line each group address belongs to, so the gateway asks its own line first. The values are kept, so a gateway you open again shows the last known values with their age at once and only asks again for what is old. The pace follows how busy the bus is, and can be chosen with a right-click. Import the .knxproj file again to get the lines'],
    ['KNX-punkter vises som gruppeadresse (GA 1/1/1) og Modbus-punkter som register (HR 40012, IR 30001) i stedet for AV og BV. Toppen sier hvilken ETS-liste eller hvilket registerkart enheten bruker, og et klikk åpner det', 'KNX points are shown as a group address (GA 1/1/1) and Modbus points as a register (HR 40012, IR 30001) instead of AV and BV. The header says which ETS list or register map the device uses, and a click opens it'],
    ['Enhetslista sorteres på buss først (BACnet, Modbus, KNX) og så på leverandør, med en overskrift per buss når det finnes mer enn én. Høyreklikk på en enhet gir flere valg. Modbus-enheter får nettsiden sin lest etter et skann, så leverandøren kan gjettes og et lagret registerkart foreslås', 'The device list is sorted by bus first (BACnet, Modbus, KNX) and then by maker, with a heading per bus when there is more than one. Right-click on a device gives more choices. Modbus devices have their web page read after a scan, so the maker can be guessed and a stored register map suggested'],
    ['Live for BACnet har et synlig valg ved siden av intervallet: COV (enheten sier fra selv, resten leses med intervallet) eller bare Poll', 'Live for BACnet has a visible choice next to the interval: COV (the device reports by itself, the rest is read at the interval) or Poll only'],
  ],
  '2.18': [
    ['Meldingen om at en ny versjon finnes kom ikke når den dukket opp mens NABE var åpen, bare en liten knapp nederst. Nå kommer en melding og NABO sier fra, og NABE ser etter ny versjon hvert femte minutt og når vinduet blir aktivt igjen', 'The message that a new version exists did not appear when it turned up while NABE was open, only a small button at the bottom. Now a message shows and NABO says so, and NABE looks for a new version every five minutes and when the window becomes active again'],
  ],
  '2.17': [
    ['Modbus og KNX skannes samtidig med BACnet i stedet for etterpå, og Modbus-skannet er mye raskere: enheter som ikke svarer på andre enhets-ID-er venter ikke lenger på hver av dem. Versjonen står nederst til høyre i statuslinja', 'Modbus and KNX are scanned at the same time as BACnet instead of afterwards, and the Modbus scan is much faster: devices that do not answer other unit IDs no longer make it wait for each one. The version is shown at the bottom right of the status bar'],
    ['Modbus-enheter heter bare IP-en, ligger i en egen Modbus-gruppe som KNX, og toppen viser enhets-ID (ikke «instans»), modell, versjon, MAC-adresse og svartid der det finnes. Adressen åpner IP-en i nettleseren, ikke en intern lenke', 'Modbus devices are simply named by their IP, sit in their own Modbus group like KNX, and the header shows the unit ID (not "instance"), model, version, MAC address and response time where known. The address opens the IP in the browser, not an internal link'],
    ['Valget om hva som skannes ligger nå bak pilen ved Skann, sammen med det du legger til selv. «Utforsk» heter «Finn registre», viser fremdriften på enhetens egen rad med en stopp-knapp, og åpner enheten med resultatet når den er ferdig', 'The choice of what is scanned now sits behind the arrow by Scan, together with what you add by hand. "Explore" is now "Find registers", shows its progress on the row of the device itself with a stop button, and opens the device with the result when it is done'],
    ['KNX leser nå mange flere adresser: spørringen går i bakgrunnen, fem i sekundet, uten tak på 120, og fremdriften står i statuslinja. Å åpne en KNX-gateway slår på live, så verdiene dukker opp av seg selv', 'KNX now reads many more addresses: the asking goes on in the background, five a second, with no cap of 120, and the progress is shown in the status bar. Opening a KNX gateway turns live on, so the values appear by themselves'],
  ],
  '2.16': [
    ['NABE sjekker nå etter oppdatering mens den er åpen, hvert tiende minutt og når du kommer tilbake til vinduet, så du slipper å starte på nytt for å få vite at en ny versjon finnes. Oppdateringsvinduet er bygget om: det hakker ikke lenger, viser fire steg med en stolpe og hvor mange megabyte som er lastet ned, og har noen ord å lese mens du venter', 'NABE now checks for an update while it is open, every ten minutes and when you come back to the window, so you no longer have to restart to learn that a new version exists. The update window has been rebuilt: it no longer stutters, shows four steps with a bar and how many megabytes have been downloaded, and has a few words to read while you wait'],
  ],
  '2.15': [
    ['KNX har fått sin grønne farge, slik logoen er. BACnet er blå og Modbus oransje. Grønnen er den blågrønne i en palett for fargeblinde, så den skilles fra de to andre også ved rød-grønn fargeblindhet', 'KNX now has its green, like its logo. BACnet is blue and Modbus orange. The green is the bluish green of a palette for colour blindness, so it stays apart from the other two for red-green colour blindness too'],
  ],
  '2.14': [
    ['BACnet, Modbus og KNX har hver sin farge (blå, oransje og rødlilla) på knappene under skannfeltet, i filteret og som en prikk på hver enhet. Fargene er valgt så de skiller seg også ved rød-grønn og blå-gul fargeblindhet. Kanalene i aggregatet (uteluft, tilluft, avtrekk, avkast) hadde farger som var umulige å skille for fargeblinde, og er byttet ut', 'BACnet, Modbus and KNX each have their own colour (blue, orange and reddish purple) on the buttons under the scan field, in the filter and as a dot on each device. The colours are chosen to stay apart for red-green and blue-yellow colour blindness too. The ducts in the air handler (outdoor, supply, extract, exhaust) had colours that colour-blind people could not tell apart, and have been replaced'],
  ],
  '2.13': [
    ['Plusknappen ved siden av BACnet, Modbus og KNX samler det et skann ikke finner: Modbus-enhet med IP og port, Modbus på seriell port, KNX-gateway, KNX-routing, og import av ETS-liste og registerkart. Feil fra routing vises nå også når vinduet er lukket', 'The plus button next to BACnet, Modbus and KNX gathers what a scan does not find: a Modbus device by IP and port, Modbus on a serial port, a KNX gateway, KNX routing, and import of an ETS list and a register map. Routing errors now show even when the window is closed'],
  ],
  '2.12': [
    ['Modbus og KNX er ikke lenger gjemt: tre knapper under skannfeltet (BACnet, Modbus, KNX) sier hva et skann leter etter, enhetslista har filter per protokoll med antall, og en KNX-gateway uten ETS-liste eller en Modbus-enhet med rå registre har Importer, Registerkart og Utforsk rett på raden. Bryteren i innstillinger er borte', 'Modbus and KNX are no longer hidden: three switches under the scan field (BACnet, Modbus, KNX) say what a scan looks for, the device list has a filter per protocol with counts, and a KNX gateway with no ETS list or a Modbus device with raw registers has Import, Register map and Explore right on its row. The switch in settings is gone'],
  ],
  '2.11': [
    ['Skjemaet har en knapp «Lagre underlag» som lagrer alt tegningen er laget av (navn, beskrivelser og hva hver del ble tolket som) i en fil. Ser en tegning feil ut, sender du filen, så kan den rettes uten at noen må være på anlegget', 'The schematic has a "Save basis" button that saves everything the drawing is made from (names, descriptions and what each part was taken to be) to a file. If a drawing looks wrong you send the file, and it can be fixed without anyone being at the plant'],
  ],
  '2.10': [
    ['Systembildene tegnes aldri mindre enn 85 prosent: før ble brede aggregat og kurser så små at teksten var 4 til 6 piksler. Nå ruller de heller sideveis, og teksten er lesbar', 'The schematics are never drawn smaller than 85 percent: before, wide air handlers and circuits became so small that the text was 4 to 6 pixels. Now they scroll sideways instead and the text is readable'],
  ],
  '2.9': [
    ['Kursene tegnes uten at tekst ligger oppå hverandre: trykkfølere uten side henger på siden med færrest følere, lange navn kortes ned og kursene har litt mer luft. Kontrollert på alle 69 tegninger i testanleggene', 'Circuits are drawn without text lying on top of other text: pressure sensors with no side hang on the side with fewer sensors, long names are shortened and the circuits have a little more air. Checked on all 69 drawings in the test plants'],
  ],
  '2.8': [
    ['Ett skann for hele bygget: når du skanner et område, leter NABE nå også etter Modbus TCP (port 502) og KNX-gatewayer (UDP 3671), og det som svarer havner i enhetslista ved siden av BACnet. Kan slås av under Innstillinger. Vinduene Modbus og KNX er der fortsatt for seriell port, andre porter, ETS-lister og registerkart', 'One scan for the whole building: when you scan a range, NABE now also looks for Modbus TCP (port 502) and KNX gateways (UDP 3671), and what answers lands in the device list next to BACnet. Can be turned off under Settings. The Modbus and KNX windows are still there for a serial port, other ports, ETS lists and register maps'],
  ],
  '2.7': [
    ['Systembildene er gått grundig over: pumper og ventiler som nevner en annen kurs (gulvvarme, barnehage) havner på den kursen i stedet for på hovedstokken, kurstitler uten tagkoder og avkuttede ord, og system 310 (vann og avløp) tegnes ikke lenger som sprinkler uten at et punkt sier sprinkler. Aggregatet tegnes i bredden som er tilgjengelig i stedet for å rulle sidelengs', 'The schematics have been gone over closely: pumps and valves that name another circuit (floor heating, kindergarten) now land on that circuit instead of the main, circuit titles have no tag codes or cut-off words, and system 310 (water and drain) is no longer drawn as sprinkler unless a point says sprinkler. The air handler is drawn to the available width instead of scrolling sideways'],
  ],
  '2.6': [
    ['ETS-lister og registerkart kan oppdateres: velg en ny versjon av filen, så får du se hva som er nytt, omdøpt og borte, og navn og skala du har endret selv i appen beholdes. Kartene kan lastes ned igjen som CSV med endringene', 'ETS lists and register maps can be updated: pick a new version of the file and you see what is new, renamed and gone, while names and scales you changed yourself in the app are kept. The maps can be downloaded again as CSV with the changes'],
    ['Skjemaet: pumper og ventiler på kurser står på røret beskrivelsen sier (tur eller retur), og innstillinger, moduser og romventiler tegnes ikke lenger som deler av kursen. Aggregater med varmegjenvinner får en velger for roterende, kryss eller væskekoblet veksler, husket per anlegg', 'The schematic: pumps and valves on circuits sit on the pipe the description names (flow or return), and settings, modes and room valves are no longer drawn as parts of the circuit. Air handlers with heat recovery get a choice of rotary, cross-flow or liquid-coupled exchanger, remembered per plant'],
    ['KNX og Modbus: bedre på smal skjerm, ukjente gruppeadresser vises ikke lenger som meningsløse tall, KNX-enheter viser ikke lenger «baud», og alarmboksen skjules der protokollen ikke har alarmer', 'KNX and Modbus: better on a narrow screen, unknown group addresses no longer show as meaningless numbers, KNX devices no longer say "baud", and the alarm box is hidden where the protocol has no alarms'],
  ],
  '2.5': [
    ['Modbus: registerkart kan leses fra Excel og fra Niagaras eksport av Modbus-punkter, Modicon-adresser som 40012 forstås, punkter kan få nytt navn, skala og enhet i appen, og en enhet av en kjent type får kartet sitt igjen ved neste skann. Ledige Modbus-forbindelser lukkes etter noen minutter', 'Modbus: register maps can be read from Excel and from the Niagara export of Modbus points, Modicon addresses like 40012 are understood, points can be renamed, rescaled and given a unit in the app, and a device of a known type gets its map back at the next scan. Idle Modbus connections are closed after a few minutes'],
    ['KNX: rom i ETS-navn som 563.9-303-RT601 vises som romkort i skjemaet, med temperatur, settpunkt, varmepådrag, CO2 og lux. Gruppeadresser kan få nytt navn og datapunkttype i appen. Telegrammonitor som i ETS, og alder på hver verdi («hørt for 3 timer siden»). Uten verdi skjules som standard, for KNX og for Modbus uten kart', 'KNX: rooms in ETS names like 563.9-303-RT601 show as room cards in the schematic, with temperature, setpoint, heating output, CO2 and lux. Group addresses can be renamed and given a datapoint type in the app. A telegram monitor like the one in ETS, and the age of each value ("heard 3 hours ago"). Points without a value are hidden by default, for KNX and for Modbus without a map'],
    ['KNX routing: NABE kan lytte på multikastgruppen 224.0.23.12 uten å ta en tunnel fra noen gateway. Bare lytting, den sender ingenting. Krever at PC-en står på samme nett som en KNX-ruter. KNX Secure støttes ikke ennå', 'KNX routing: NABE can listen to the multicast group 224.0.23.12 without taking a tunnel from any gateway. Listening only, it sends nothing. Needs the PC to be on the same network as a KNX router. KNX Secure is not supported yet'],
  ],
  '2.4': [
    ['KNX leser lesefanen og datapunkttypen fra kommunikasjonsobjektene i ETS-prosjektet, så NABE bare spør adresser som kan svare og aldri de som har lesefanen av. «Les alle lesbare» spør bussen om dem på forespørsel (fem i sekundet, med bekreftelse), og en adresse som ikke svarte spørres ikke igjen på ti minutter. Tunnelen lukkes ryddig. Prøvd mot en ekte KNX-gateway og et eksisterende prosjekt på 5260 gruppeadresser, bare lesing', 'KNX reads the read flag and the datapoint type from the communication objects in the ETS project, so NABE only asks addresses that can answer and never those with the read flag off. "Read all readable" asks the bus for them on request (five a second, with confirmation), and an address that did not answer is not asked again for ten minutes. The tunnel is closed cleanly. Tried against a real KNX gateway and an existing project of 5260 group addresses, read only'],
  ],
  '2.3': [
    ['Modbus RTU: seriell port (RS-485 via USB-adapter) og RTU over TCP for serielle gatewayer som slipper bytene gjennom. Enheter leses fra beskrivelsene i lister uten enhetskolonne. «Utforsk» finner hvilke registre en enhet svarer på og lagrer dem som et registerkart du kan gi navn. Alarmstatusregistre tegnes ikke lenger som følere i skjemaet. Prøvd mot en ekte Regin-regulator over VPN, bare lesing', 'Modbus RTU: serial port (RS-485 through a USB adapter) and RTU over TCP for serial gateways that pass the bytes through. Units are read from the descriptions in lists with no unit column. "Explore" finds which registers a device answers to and keeps them as a register map you can name. Alarm status registers are no longer drawn as sensors in the schematic. Tried against a real Regin controller over VPN, read only'],
  ],
  '2.2': [
    ['Et registerkart i et format NABE ikke kjenner igjen sier nå hvilke kolonner filen har og hva som støttes, i stedet for «bad address»', 'A register map in a format NABE does not recognise now says which columns the file has and what is supported, instead of "bad address"'],
  ],
  '2.1': [
    ['Modbus leser Regin EXOL-lister (Modbus Type, Signal Name, EXOL Type, Modbus Address): adressene teller fra 1 og trekkes fra 1, reelle verdier (R) skaleres, og begge valgene kan overstyres ved import, med merknader om hva som er antatt. KNX gjetter datapunkttypen fra navn og telegramlengde når ETS-prosjektet ikke har noen, og sier at den er antatt. Klokkeslett og dato i KNX leses', 'Modbus reads Regin EXOL lists (Modbus Type, Signal Name, EXOL Type, Modbus Address): the addresses count from 1 and have 1 taken off, reals (R) are scaled, and both can be overridden at import, with notes on what was assumed. KNX guesses the datapoint type from the name and the length of the telegram when the ETS project has none, and says it is a guess. KNX time and date are read'],
  ],
  '2.0': [
    ['NABE 2.0: BACnet, Modbus og KNX i samme program. KNX leses gjennom én tunnel mot KNXnet/IP-gatewayen: verdiene kommer når de endrer seg, og en gruppeadresse ingen har snakket på spørres om én gang, fem i sekundet. Navnene kommer fra ETS (prosjektfilen eller CSV-eksporten). Det eneste NABE kan sende på KNX er en lesing. Åpnes fra ⋯-menyen eller paletten («KNX…»)', 'NABE 2.0: BACnet, Modbus and KNX in one program. KNX is read through one tunnel to the KNXnet/IP gateway: values arrive as they change, and a group address nobody has spoken on is asked for once, five a second. The names come from ETS (the project file or the CSV export). The only thing NABE can send on KNX is a read. Opened from the ⋯ menu or the palette ("KNX…")'],
  ],
  '1.96': [
    ['Modbus TCP, bare lesing: skann etter enheter, importer et registerkart (CSV eller JSON) som gir registrene navn, type, skalering og enhet, og enhetene ligger i lista med samme tabell, overvåking, opptak, eksport og skjema som BACnet. Åpnes fra ⋯-menyen eller paletten («Modbus…»). Koden har ingen funksjon som skriver', 'Modbus TCP, read only: scan for devices, import a register map (CSV or JSON) that gives the registers a name, type, scale and unit, and the devices sit in the list with the same table, watch list, recording, export and schematic as BACnet. Opened from the ⋯ menu or the palette ("Modbus…"). The code has no function that writes'],
  ],
  '1.95': [
    ['System skrevet med bindestrek («OU01.1OX01 - 320-002-RT401») leses som 320.002, og varmekurser får egen kolonne per system selv når beskrivelsene er generelle engelske ord som «Miscellaneous Pressure»', 'Systems written with a hyphen ("OU01.1OX01 - 320-002-RT401") are read as 320.002, and heating circuits get a column of their own per system even when the descriptions are general English words like "Miscellaneous Pressure"'],
  ],
  '1.94': [
    ['Punkter som en travel regulator ikke ga navnet på i første runde blir spurt om en gang til, hver for seg. Uten navn kan ikke skjemaet lese punktet', 'Points whose name a busy controller did not give in the first pass are asked for once more, on their own. Without the name the schematic cannot read the point'],
  ],
  '1.93': [
    ['Rommoduler på en bussdriver («Drivers.Modbus_3_1.S563.R_338.points.RT600») leses som rom 338 med temperatur, varme- og luftpådrag, og en ventil eller et spjeld i prosent med «_P» i navnet er pådrag', 'Room modules on a bus driver ("Drivers.Modbus_3_1.S563.R_338.points.RT600") are read as room 338 with temperature, heating and air output, and a valve or damper in percent with "_P" in the name is an output'],
  ],
  '1.92': [
    ['Rettet en skrivefeil i nyhetsteksten for 1.91', 'Fixed a typo in the news text for 1.91'],
  ],
  '1.91': [
    ['Installasjonsvinduet er mer levende: figuren blunker og svever, trinnprikker viser hvor du er, fremdriften har prosent og en strek med lys i, og ferdigsiden knaller litt konfetti. Klikk på NABE og se hva som skjer', 'The installer window is livelier: the figure blinks and floats, step dots show where you are, the progress has a percentage and a bar with light in it, and the done page bursts a little confetti. Click NABE and see what happens'],
  ],
  '1.90': [
    ['Snarveiene som installasjonen lager får ikonet med indeks, og Windows får beskjed om at de er nye, så skrivebordet og startmenyen ikke viser tomme ikoner', 'The shortcuts the installer makes get the icon with its index, and Windows is told they are new, so the desktop and Start menu do not show blank icons'],
  ],
  '1.89': [
    ['Varmepumpas kuldekrets (fordamper, kondensator, sugegass, overheting, høy- og lavtrykk) står i en egen gruppe under aggregatet, med navn og verdi, i stedet for blant det andre', 'The refrigerant circuit of a heat pump (evaporator, condenser, suction gas, superheat, high and low pressure) is in a group of its own under the air handler, with name and value, instead of among the rest'],
  ],
  '1.88': [
    ['Installasjonen stopper en NABE som kjører fra målmappa og prøver igjen på filer som er i bruk, i stedet for å feile med «prosessen får ikke tilgang til filen»', 'The installer stops a NABE that runs from the target folder and retries files that are in use, instead of failing with "the process cannot access the file"'],
  ],
  '1.87': [
    ['Installasjonen åpner seg på maskiner der Windows har merket filene fra zip-fila som hentet fra internett (WebView2 ble nektet lastet). NABE fjerner merket selv før vinduet åpnes', 'The installer now opens on machines where Windows has marked the files from the zip as downloaded from the internet (WebView2 was refused). NABE removes the mark itself before the window opens'],
  ],
  '1.86': [
    ['Installasjonen sier fra når vinduet ikke kan åpnes (for eksempel uten Edge WebView2) og tilbyr standardinstallasjon, og «Installer NABE» blir stående med en forklaring hvis zip-fila ikke er pakket ut', 'The installer says so when its window cannot open (for example without Edge WebView2) and offers the default install, and "Installer NABE" stays open with an explanation if the zip has not been unpacked'],
  ],
  '1.85': [
    ['NABE.bat i den bærbare utgaven og Mini blir stående med en forklaring hvis den ikke finner Python (åpnet inne i zip-fila) eller stopper med feil, i stedet for at vinduet lukkes av seg selv', 'NABE.bat in the portable edition and Mini stays open with an explanation if it cannot find Python (opened inside the zip) or stops with an error, instead of the window closing by itself'],
  ],
  '1.84': [
    ['Reguleringsparametre (tid for derivat og integral på styrestrekene) og varmekurver for varmepumper (UtekompVP Y1 til Y4) regnes som innstillinger og tegnes ikke som målinger', 'Control parameters (derivative and integral time of the control loops) and heat pump curves (UtekompVP Y1 to Y4) count as settings and are not drawn as readings'],
  ],
  '1.83': [
    ['Luftkvalitet (CO2) som ikke sier hvor den måles settes i avtrekksluften, der rommets luft kommer tilbake', 'Air quality (CO2) that does not say where it is measured is put in the extract air, where the air of the rooms comes back'],
  ],
  '1.82': [
    ['Avtrekksvifta tegnes på avtrekkssiden også når beskrivelsen kaller den «Exhaust fan», elektrisk varmebatteri tegnes som ettervarme, og «External override» og sommer- og vinterverdier holdes utenfor som innstillinger', 'The extract fan is drawn on the extract side also when the description calls it "Exhaust fan", an electric heater is drawn as reheat, and "External override" and summer and winter values are kept out as settings'],
  ],
  '1.81': [
    ['Romstyringer som står med buss og rom i beskrivelsen («SQ401-02.85 Spjeldposisjon») blir romkort med spjeldpådrag, i stedet for hundrevis av løse målinger i et varmeanlegg. En posisjon er en posisjon uansett hvilken enhet programmereren ga den, og punkter uten navn («Input (Float)») holdes utenfor', 'Room controllers that carry bus and room in the description ("SQ401-02.85 Damper position") become room cards with damper output, instead of hundreds of loose readings in a heating plant. A position is a position whatever unit the programmer gave it, and unnamed points ("Input (Float)") are kept out'],
  ],
  '1.80': [
    ['Anlegg uten systemnummer i taggene som har rør, pumper og ventiler men bare et reléutgang for en nødvifte, tegnes som kjøle- eller varmekurser i stedet for som et tomt aggregat. Punkter på varmekurven (Utekomp Y1 til Y5) regnes som innstillinger', 'Plants with no system number in the tags that have pipes, pumps and valves but only a relay for an emergency fan are drawn as cooling or heating circuits instead of an empty air handler. Points on the heating curve (Utekomp Y1 to Y5) count as settings'],
  ],
  '1.79': [
    ['Et filter som både måles som trykk og meldes som «bytt filter» tegnes som ett filter, med trykket. «Water temperature» settes på batteriet som returtemperatur', 'A filter that is both measured as pressure and reported as "change filter" is drawn as one filter, with the pressure. "Water temperature" is put on the coil as its return temperature'],
  ],
  '1.78': [
    ['Komfovent og andre enheter som skriver måleområdet i beskrivelsen («min:-50, max:+120») leses nå som målinger i stedet for innstillinger, så aggregatet tegnes med temperaturer, filter, spjeld og spoler. Valglister («0-m3/h, 1-l/s») holdes utenfor tegningen', 'Komfovent and other devices that write the measuring range in the description ("min:-50, max:+120") are now read as readings instead of settings, so the air handler is drawn with temperatures, filters, dampers and coils. Choice lists ("0-m3/h, 1-l/s") are kept out of the drawing'],
  ],
  '1.77': [
    ['Skjema leser GOLD- og OJ-Air2-aggregater: kodene i navnene (BDInlet, BVHeat1, BVCool), fire typer spoler (forvarme, varme, kjøling, ettervarme), gjenvinner med virkningsgrad og lesende innganger holdt adskilt fra innstillinger', 'The schematic reads GOLD and OJ-Air2 air handlers: the codes in the names (BDInlet, BVHeat1, BVCool), four kinds of coils (preheat, heating, cooling, reheat), recovery with efficiency and read-only inputs kept apart from settings'],
    ['Hotellrom (OU601.613.-RT601) tegnes som romkort, systemer leses også fra «350 002-RT401» og «350002-RP401», og kjølekurser får navn etter det punktene sier om seg selv', 'Hotel rooms (OU601.613.-RT601) are drawn as room cards, systems are also read from "350 002-RT401" and "350002-RP401", and cooling circuits are named after what their points say about themselves'],
  ],
  '1.76': [
    ['Skjema viser hvilke tagger tegningen er laget av («Tagger brukt»), med hva hver ble tolket som og på hvilket grunnlag: ordene i beskrivelsen, tallet i taggen eller hva føleren leser', 'The schematic shows which tags the drawing is made of ("Tags used"), with what each was taken to mean and on what grounds: the words of the description, the number of the tag or what the sensor reads'],
    ['Aggregat: sensorer som beskrivelsen ikke plasserer (RT50, RT51, RT52) skilles etter nummer og etter verdi, slik en tekniker ville gjort det. Avkast ligger mellom ute og avtrekk, en føler som er mye varmere enn all luft er vannet i batteriet, og romtemperatur RT601 eller RT60 er et rom', 'Air handler: sensors the description does not place (RT50, RT51, RT52) are told apart by number and by value, the way a technician would. The exhaust lies between outdoor and extract, a sensor much hotter than any air is the water of the coil, and room temperature RT601 or RT60 is a room'],
    ['Varmeanlegg deles i kurser etter hva beskrivelsen sier («Tur fra fjernvarme», «Retur til VP veksler», «Trykkgiver ekspansjonskar»), med egne symboler for VP, veksler, tank og ekspansjonskar. Ingen kursnavn som «Analog Utgang» lenger', 'Heating plants are split into circuits by what the description says ("Flow from district heating", "Return to heat pump exchanger", "Expansion vessel pressure"), with symbols of their own for heat pump, exchanger, tank and expansion vessel. No more circuit names like "Analog Output"'],
  ],
  '1.75': [
    ['Skjema leser nå anlegg som navngir punktene med ord (Corrigo, EXcon, OJ-Air2 og lignende): Sup, Ext, Exh og Outdoor settes på riktig sted i luftveien, og innstillinger, tidsverdier og alarmhendelser holdes utenfor tegningen', 'The schematic now reads plants that name their points in words (Corrigo, EXcon, OJ-Air2 and the like): Sup, Ext, Exh and Outdoor are put at the right place in the air path, and settings, time values and alarm events are kept out of the drawing'],
    ['System og komponentkode leses også fra navn som s36001.RT401 og fra beskrivelsen («332.001-SM401»), så Beckhoff-enheter med slike navn deles riktig i systemer', 'System and component code are also read from names like s36001.RT401 and from the description ("332.001-SM401"), so Beckhoff devices with such names are split into systems correctly'],
  ],
  '1.74': [
    ['Skjema: sensorene settes på sin plass i luftveien (inntak, etter gjenvinner, tilluft, avtrekk, avkast) ut fra navn og beskrivelse, og ligger ikke lenger oppå hverandre. Tegningen blir bredere når det trengs', 'Schematic: the sensors are put at their place in the air path (intake, after recovery, supply, extract, exhaust) from the name and description, and no longer sit on top of each other. The drawing grows wider when it needs to'],
    ['Varmekurser er røde (lys rød for retur) og kjølekurser blå (lys blå for retur)', 'Heating circuits are red (light red for return) and cooling circuits blue (light blue for return)'],
    ['Sprinkler og stengeventiler (SM001) er et eget system og kommer ikke med i varme- eller kjølekurser', 'Sprinkler and shut-off valves (SM001) are a system of their own and do not come with the heating or cooling circuits'],
    ['Rom som kort, med et eget vindu per rom: avstand til settpunkt på en skala, pådrag, CO2 og alle punktene i rommet. Svevekort over deler i skjemaet, og høyreklikk fester punktet', 'Rooms as cards, with a window of its own for each room: distance from the setpoint on a scale, signals, CO2 and every point in the room. A card over parts in the schematic, and right-click pins the point'],
    ['Anleggsoversikt over alle aggregater og kurser, enhetslista som smal stripe og punktpanelet i faner', 'Plant overview of every air handling unit and circuit, the device list as a narrow strip and the point panel in tabs'],
  ],
  '1.73': [
    ['Skjema: aggregat og varmekurser tegnes av seg selv ut fra navn og beskrivelse på punktene. Bytt mellom Tabell og Skjema over punktlista. Klikk en vifte, føler eller ventil for å se punktet. Virker med TFM-koder (RT40, JV401), med lange stier og med enheter uten koder', 'Schematic: air handling units and heating circuits draw themselves from the names and descriptions of the points. Switch between Table and Schematic above the point list. Click a fan, sensor or valve to see its point. Works with TFM codes (RT40, JV401), with long paths and with devices that have no codes'],
    ['Innstillinger med flere valg åpner en liste i stedet for å bla til neste', 'Settings with several choices open a list instead of stepping to the next one'],
    ['Verktøymenyen (⋯) er delt i to kolonner og er ikke lenger én lang liste', 'The tools menu (⋯) is split in two columns and is no longer one long list'],
  ],
  '1.72': [
    ['Snakkeboblen til NABE legger seg ikke lenger over søkefeltet. Den bruker plassen foran feltet og bryter linja', 'The speech bubble no longer covers the search field. It uses the room in front of the field and wraps the line'],
    ['Anleggsraden under skannefeltet skjules når den bare viser anlegget du allerede står i. Klikk i feltet for å få den fram', 'The site row under the scan field is hidden when it only shows the plant you are already in. Click the field to bring it back'],
  ],
  '1.71': [
    ['Tre tekster som sto på norsk i engelsk visning er oversatt: hjelpelinja i ukeprogrammet og «…og N til» i to lister', 'Three texts that stayed Norwegian in the English view are translated: the hint line in the schedule and "…and N more" in two lists'],
  ],
  '1.70': [
    ['Anleggslinja holder seg på én linje. Når det er trangt, vises former (▲ alarm, ◆ feil) i stedet for ord, og ordene står når du peker', 'The plant line stays on one row. When space is tight it shows shapes (▲ alarm, ◆ fault) instead of words, and the words are there when you point'],
    ['NABO teller enheter riktig når flere har samme navn, og enheten står på én linje i tabellen', 'NABO counts devices correctly when several share a name, and the unit stays on one line in the table'],
  ],
  '1.69': [
    ['Når et annet BACnet-program (for eksempel en Niagara-stasjon) har port 47808, står det en knapp «Bruk egen port» i varselet. NABE bytter til en ledig port og husker valget. Porten kan også byttes fra Ctrl K', 'When another BACnet program (a Niagara station, for instance) has port 47808, the warning has a button "Use own port". NABE moves to a free port and remembers the choice. The port can also be changed from Ctrl K'],
    ['Snakkeboblen til NABE kan bruke to linjer, så setninger ikke kuttes midt i', 'The speech bubble can use two lines, so sentences are not cut in the middle'],
  ],
  '1.68': [
    ['Spørsmål som «Fortsette?» og «Hva heter anlegget?» kommer i NABEs egen dialog, ikke nettleserens grå boks', 'Questions like "Continue?" and "What is this site called?" come in a dialog of NABE itself, not the grey box of the browser'],
    ['Skriv og Frigi er synlige uten rulling på 1366×768, som er vanlig på fjernskrivebord', 'Write and Release are visible without scrolling at 1366×768, which is common on remote desktops'],
    ['En enhet der nesten alle punktene har feil, telles som én enhet på anleggslinja i stedet for flere hundre punkter', 'A device where nearly every point is faulty counts as one device on the plant line instead of several hundred points'],
    ['En enhet uten punkter sier hvorfor. Handlingene i søket følger språket', 'A device with no points says why. The actions in the search follow the language'],
  ],
  '1.67': [
    ['NABE Mini: en egen pakke for fjernskrivebord. Pakk ut og start, uten installasjon, uten lokal KI, uten selvoppdatering og uten internett. Ligger som NABE-Mini.zip i utgivelsen', 'NABE Mini: a package of its own for remote desktops. Extract and start, with no installation, no local AI, no self-update and no internet. It is NABE-Mini.zip in the release'],
  ],
  '1.66': [
    ['Siden sist: NABE husker anlegget når det er lest til ende, og sammenligner neste besøk med det. Nye alarmer, endrede settpunkt, overstyringer og enheter som ikke svarer lenger. Ligger i menyen under Verktøy', 'Since last visit: NABE remembers the plant once it is read to the end, and compares the next visit with it. New alarms, changed setpoints, overrides and devices that no longer answer. In the menu under Tools'],
    ['Besøksrapport: ett ark med alarmer, feil, overstyringer, klokker, avvik fra settpunkt og notatene dine. Skriv ut eller lagre som PDF', 'Visit report: one sheet with alarms, faults, overrides, clocks, setpoint deviations and your notes. Print it or save it as PDF'],
    ['Lagre alle verdiene til en fil før du endrer noe, og sammenlign anlegget med fila etterpå', 'Save every value to a file before you change anything, and compare the plant with the file afterwards'],
    ['Overvåkingslista huskes per anlegg. Punktene du festet sist, ligger der når du skanner anlegget igjen', 'The watch list is remembered per plant. The points you pinned last time are there when you scan the plant again'],
    ['Ctrl F finner nå enheter og handlinger, ikke bare punkter', 'Ctrl F now finds devices and actions, not only points'],
    ['Kortet enhetene faktisk ligger bak blir hovedkort. Kortene står på én linje, og varselet om klokker ligger som et lite merke på anleggslinja', 'The adapter the devices are actually behind becomes the main one. The adapters sit on one line, and the clock warning is a small mark on the plant line'],
    ['Leverandørfargen vises som en liten stolpe i stedet for en rund prikk, så den ikke forveksles med status', 'The vendor colour is a small bar instead of a round dot, so it is not mistaken for status'],
    ['Statuslinja viser kortnavn og svartid. En treg lenke merkes på kortet', 'The status bar shows the adapter name and the response time. A slow link is marked on the adapter'],
    ['Sikkerhet: forespørsler med et fremmed vertsnavn avvises', 'Security: requests with a foreign host name are rejected'],
  ],
  '1.65': [
    ['Ukeprogram viser nå alle enhetene du har skannet, ikke bare den som er åpen. Enhetene leses i bakgrunnen noen om gangen, og lista fyller seg opp. Sortert på anlegg, så enhetsnavn (med tall i riktig rekkefølge), så navn på ur. «Denne enheten» gir den gamle visningen', 'Schedule now shows every device you have scanned, not only the open one. The devices are read in the background a few at a time, and the list fills in. Sorted by site, then device name (numbers in their natural order), then schedule name. "This device" gives the old view'],
    ['Anleggsstatus brettes sammen til én rolig linje med alarmer og feil, og åpnes ved å trykke på den. Den kan skjules med ✕ og slås på igjen i innstillinger', 'The plant status folds into one quiet line with alarms and faults, and opens when you click it. It can be hidden with ✕ and turned back on in Settings'],
    ['«Feil klokke» er ryddet: enhetsnavn og avvik i stedet for ID og IP, delt per anlegg, og «Still klokka» vises bare når du peker på raden', 'The wrong-clock list is tidied: device name and deviation instead of ID and IP, split per site, and "Set clock" only shows when you point at the row'],
  ],
  '1.64': [
    ['Megapakke med dialoger: NABE og NABO har fått over tusen nye replikker som passer til det du gjør, til tiden på døgnet, til leverandøren du leser og til hvordan det går. Ingenting gjentas før alt annet er sagt. Humørnivå i innstillinger (Stille, Normal, Kaos) styrer hvor mye', 'A mega pack of dialogue: NABE and NABO have over a thousand new lines that fit what you are doing, the time of day, the vendor you are reading and how it is going. Nothing repeats before everything else has been said. Mood in Settings (Quiet, Normal, Chaos) sets how much'],
    ['De to snakker også sammen når det er stille, og kommenterer verktøyene du åpner. NABO har fått mer å skrive i terminalen sin', 'The two also talk to each other when it is quiet, and comment on the tools you open. NABO has more to type in his terminal'],
    ['Femten nye ting i garderoben, alle fortjent og ingen kjøpt: sydvest, brannhjelm, hørselvern, sykkelhjelm, bandana, klovnenese, munnbind, stetoskop, nøkkelkjede, kaffekopp, multimeter, kabelrulle, ballong, termos og flagg. De kommenterer hverandre når de tas på', 'Fifteen new things in the wardrobe, all earned and none bought: rain hat, fire helmet, ear defenders, bike helmet, bandana, clown nose, face mask, stethoscope, key chain, coffee cup, multimeter, cable reel, balloon, flask and flag. They comment on each other when put on'],
    ['Ryddet i teksten: tankestrekene er borte fra grensesnittet, og en notis om avkortet tabell var bare på norsk', 'Tidied the text: the long dashes are gone from the interface, and a note about a truncated table was only in Norwegian'],
  ],
  '1.63': [
    ['Fargesyn i innstillinger: tre paletter som holder alarm, feil og advarsel adskilt ved rød-grønn og blå-gul fargeblindhet, og høy kontrast. Former (▲ alarm, ◆ feil, ● overstyrt) står ved siden av fargen, også i nettverkskartet', 'Colour vision in Settings: three palettes that keep alarm, fault and warning apart for red-green and blue-yellow colour blindness, plus high contrast. Shapes (▲ alarm, ◆ fault, ● overridden) sit beside the colour, in the network map too'],
    ['Venstre side: hvert kort i bruk vises som en rad med svartid, anlegg kan få navn (blyanten ved overskriften), og enheter med samme navn får adressen bak navnet. Oppsummeringen deler alarmene per anlegg', 'Left side: every adapter in use shows as a row with its response time, sites can be named (the pencil by the heading), and devices with the same name get the address behind it. The summary splits the alarms per site'],
    ['«Koble til på nytt» binder hvert kort på nytt og beholder det andre anlegget, i stedet for å bare ta hovedkortet. «Søk etter enheter» spør de kjente enhetene direkte og har fått en egen knapp ved Enheter', '"Reconnect" binds every adapter again and keeps the other site, instead of only taking the main adapter. "Look for devices" asks the known devices directly and has its own button by Devices'],
    ['Menyen er sortert på det den gjør (Verktøy, Overvåk, Tilkobling, Sikkerhet, Vis), Ukeprogram ligger ikke lenger under Eksport, og Escape lukker menyen', 'The menu is sorted by what it does (Tools, Monitor, Connection, Safety, View), Schedule is no longer under Export, and Escape closes the menu'],
    ['NABE sier fra av seg selv når det hjelper: flere enheter med samme navn, et anlegg uten tidssynk, en klokke som står fast. NABO kan gi unike enhetsnavn med ett klikk. Humørnivå (Stille, Normal, Kaos) i innstillinger', 'NABE speaks up when it helps: several devices with the same name, a plant with no time sync, a clock that is stuck. NABO can give unique device names in one click. Mood (Quiet, Normal, Chaos) in Settings'],
  ],
  '1.62': [
    ['Aktive alarmer viser bare det som står i alarm nå. Punkter med feil og alarmer som er tilbake til normal uten å være kvittert ligger i hver sin sammenfoldede liste, så én ekte alarm ikke drukner i tjue døde følere', 'Active alarms shows only what is in alarm now. Points with a fault and alarms back to normal but not acknowledged sit in their own folded lists, so one real alarm is not buried under twenty dead sensors'],
    ['Avvik fra settpunkt: en CO2-verdi under grensen (for eksempel 420 ppm mot 700) regnes ikke lenger som avvik, og lange punktnavn brytes i stedet for å klippes', 'Deviation from setpoint: a CO2 value under its limit (for example 420 ppm against 700) is no longer a deviation, and long point names wrap instead of being cut'],
    ['NABE lærer hva en enhet tåler: en kontroller som ikke kan segmentere et stort svar får mindre forespørsler resten av økten (WAGO fikk 60 % færre avbrutte forespørsler)', 'NABE learns what a device can take: a controller that cannot segment a large answer gets smaller requests for the rest of the session (a WAGO got 60 % fewer aborted requests)'],
    ['Et skann som ikke finner noe prøver én gang til av seg selv, siden en tunnel som har stått stille kan miste de første pakkene', 'A scan that finds nothing tries once more by itself, since a tunnel that has been idle can drop its first packets'],
    ['Kartet deler anlegg som leses via ulike kort, og skanneprober teller ikke lenger som feil. Ukeprogram viser «Frigir», «På» og «Av» i stedet for null og true, dagnavn og klokketekst følger språket, og smale vinduer stables i stedet for å presses sammen', 'The map splits sites read through different adapters, and sweep probes no longer count as errors. Schedules show "Releases", "On" and "Off" instead of null and true, weekday names and clock text follow the language, and narrow windows stack instead of squeezing'],
  ],
  '1.61': [
    ['Flere anlegg samtidig: skanner du et nytt område via et annet nettverkskort, blir bygget du allerede har åpent stående. Et anlegg over WireGuard og en Beckhoff over FortiClient kan ligge side om side', 'Several sites at once: scan a new range through another adapter and the building you already have open stays. Et anlegg over WireGuard and a Beckhoff over FortiClient can sit side by side'],
    ['Nettverkskart: PC-en, nettverkskortene og byggene bak dem på ett bilde, med hver enhet som en liten rute (rød alarm, gul feil). Trykk på et anlegg for å legge det til, på et ledig kort for å ta det i bruk, eller på en enhet for å åpne den', 'Network map: the PC, its adapters and the buildings behind them in one picture, with each device as a small square (red alarm, yellow fault). Click a site to add it, an idle adapter to bring it into use, or a device to open it'],
  ],
  '1.60': [
    ['Alltid-på opptak: punktene du fester leses i bakgrunnen og de siste to timene lagres, også om du lukker NABE. Knappen ⟲ i overvåkingen åpner «Se bakover» med en graf per punkt, og du kan åpne det som CSV', 'Always-on recording: the points you pin are read in the background and the last two hours are kept, even if you close NABE. The ⟲ button in Watch opens "Look back" with a chart per point, and you can open it as CSV'],
    ['Pendling i ettertid: NABE leter i opptaket og sier når en sløyfe begynte å svinge, for eksempel «RT401 pendler siden 14:10», også mens du holder på med noe annet', 'Hunting afterwards: NABE searches the recording and says when a loop began to swing, for example "RT401 is hunting since 14:10", even while you are busy with something else'],
  ],
  '1.59': [
    ['NABE maser ikke lenger om å frigi en overstyring på en enhet som ikke svarer. Før regnet den en enhet som innen rekkevidde så lenge nettet var det samme, selv om enheten var avslått. Nå spørres enheten selv når du lukker, og den som ikke svarer venter til neste besøk', 'NABE no longer nags you to release an override on a device that does not answer. It used to count a device as in reach whenever the network was the same, even if the device was switched off. Now the device itself is asked when you close, and one that does not answer waits for the next visit'],
  ],
  '1.58': [
    ['Feil og alarm skilles, og du ser hvorfor: en feil viser årsaken fra enheten (ingen føler, åpen sløyfe, ingen utgang), en alarm viser tilstanden og alarmverdien. Feil har en roligere rød enn alarm', 'Faults and alarms are told apart, and you see why: a fault shows the reason from the device (no sensor, open loop, no output), an alarm shows the state and the alarm value. A fault is a quieter red than an alarm'],
    ['Flaggene leses på nytt hvert tjuende sekund mens Live går, så en feil som har gått over forsvinner, og en ny alarm dukker opp uten at du leser enheten på nytt', 'The flags are read again every twenty seconds while Live runs, so a fault that has cleared goes away and a new alarm appears without reading the device again'],
  ],
  '1.57': [
    ['NABE kan oppdatere seg selv. Utgivelsen er signert, og signaturen sjekkes før noe installeres: stemmer den ikke, kastes filen og ingenting endres. Fra og med denne versjonen kommer nye versjoner som en knapp i statuslinja', 'NABE can update itself. The release is signed, and the signature is checked before anything is installed: if it does not match, the file is thrown away and nothing changes. From this version on, new versions arrive as a button in the status bar'],
    ['Simulator: et anlegg du har lest kan startes som BACnet-enheter på denne PC-en, med samme navn, beskrivelser og verdier. Den lagres og kan startes igjen uten anlegg, og RT og SB kan pendle. Alt er merket SIMULATOR', 'Simulator: a site you have read can be started as BACnet devices on this PC, with the same names, descriptions and values. It is saved and can be started again without the plant, and RT and SB can hunt. Everything is marked SIMULATOR'],
    ['Overvåkingslista huskes per anlegg og hentes tilbake når du åpner anlegget igjen', 'The watch list is remembered per site and comes back when you open the site again'],
  ],
  '1.56': [
    ['Flere nettverkskort samtidig: hver adresse går ut av kortet den rutes gjennom, og områder bak ulike kort skannes samtidig. Enhetene viser hvilket kort de leses via, og statuslinja viser +1 når flere kort er i bruk', 'Several network adapters at once: every address goes out of the adapter it is routed through, and ranges behind different adapters are scanned at the same time. Devices show which adapter they are read through, and the status bar shows +1 when more than one is in use'],
    ['Et anlegg bak FortiClient med bare standardrute regnes som nåbart når en av enhetene det husker svarer, så oppstarten går til anlegget du var på sist', 'A site behind FortiClient with only the default route counts as in reach once one of its remembered devices answers, so start-up goes to the site you were on last'],
    ['Trafikkloggen viser kortet per forespørsel og et sammendrag per kort, så det er lett å se hvilken forbindelse som er stille', 'The traffic log shows the adapter per request and a summary per adapter, so it is easy to see which connection is silent'],
  ],
  '1.55': [
    ['Slår du av automatisk valg av nettverkskort i innstillinger, går alt ut av kortet du velger. Oppstarten flytter deg ikke til et anlegg på et annet kort', 'Turn automatic adapter choice off in Settings and everything goes out of the adapter you pick. Start-up does not move you to a site on another adapter'],
    ['COV-vakt: når varslene uteblir, merkes punktet «COV stille», leses i stedet og abonneres på nytt. COV leverer nå verdier, det gjorde den ikke før', 'COV guard: when notifications stop, the point is marked "COV silent", read instead and subscribed again. COV now delivers values, which it did not before'],
    ['Flat linje, feil sommertid/vintertid, avvik fra settpunkt, trafikklogg og pendlingsdetektor for RT mot SB', 'Flatline, wrong summer/winter time, deviation from setpoint, a traffic log and a hunting detector for RT against SB'],
  ],
  '1.54': [
    ['Tunnelen spør nå BACnet-enhetene selv om de er der. En ruter med samme adresse hjemme teller ikke lenger som anlegget', 'The tunnel now asks the BACnet devices themselves whether they are there. A router at home with the same address no longer counts as the site'],
  ],
  '1.53': [
    ['Tunnelen kommer når ingen anlegg faktisk svarer, også når VPN-en henger med ruter, men uten forbindelse. Den kan alltid startes fra paletten: Tunnelen (spill)', 'The tunnel comes up when no site actually answers, also when the VPN keeps its routes without a connection. It can always be started from the palette: Tunnelen (spill)'],
  ],
  '1.52': [
    ['Spør NABE leser punktet du står på, navn og beskrivelse, på norsk og engelsk, og foreslår tag også når navnet er AV5. Spør om alle punkter for å få hele enheten', 'Ask NABE reads the point you are on, name and description, in Norwegian and English, and suggests a tag even when the name is AV5. Ask about all points to get the whole device'],
  ],
  '1.51': [
    ['Spør NABE har fått en fast knapp øverst til høyre og Ctrl+J. Med Spør NABE-pekeren stopper han når du hviler musa, og svarer i en snakkeboble', 'Ask NABE has a fixed button at the top right and Ctrl+J. With the Ask NABE pointer he stops when you rest the mouse, and answers in a speech bubble'],
    ['Raskere skann: de stille adressene sjekkes tre ganger så fort, med like mange forsøk. NABE åpner også raskere', 'Faster scans: silent addresses are checked three times as fast, with as many attempts. NABE also opens faster'],
    ['Telleren i IP-feltet legger seg ikke lenger over adressen', 'The counter in the IP field no longer sits on top of the address'],
  ],
  '1.48': [
    ['Opprydding i koden', 'A tidy-up in the code'],
  ],
  '1.47': [
    ['Oppslagsverk i Spør NABE: TFM og tagger per fabrikat, BACnet, Niagara, Regin, TwinCAT, Distech og WAGO', 'A reference in Ask NABE: TFM and tags by make, BACnet, Niagara, Regin, TwinCAT, Distech and WAGO'],
    ['Lokal KI som valg: kjører på PC-en og formulerer svar ut fra oppslagsverket, alltid med kilden under. Uten kilde svarer den ikke. Under Innstillinger, eller i installasjonen', 'Local AI as a choice: runs on the PC and words answers from the reference, always with the source below. Without a source it does not answer. Under Settings, or in the installer'],
  ],
  '1.46': [
    ['Opptak av punkter: velg punkter, la NABE logge dem i timevis og åpne CSV-fila i Excel. Under ⋯-menyen', 'Recording points: select points, let NABE log them for hours and open the CSV in Excel. Under the ⋯ menu'],
    ['Spør NABE: finn overstyrte punkter, alarmer og punkter på navn, og få forklart BACnet-ord. Alt skjer på denne PC-en. I paletten, eller som peker i garderoben', 'Ask NABE: find overridden points, alarms and points by name, and get BACnet words explained. It all happens on this PC. In the palette, or as a pointer in the wardrobe'],
  ],
  '1.45': [
    ['Fullskjerm: knapp øverst til høyre, eller F11', 'Full screen: a button at the top right, or F11'],
  ],
  '1.44': [
    ['25 nye plagg til NABE og NABO: fra sixpence og sveisemaske til kappe, adgangskort og papegøye', '25 new items for NABE and NABO: from a flat cap and a welding mask to a cape, an access card and a parrot'],
    ['Pekere: ny fane i garderoben med 45 pekere, fra patchkabel og tur og retur til lommelykt, Lille NABE og skrutrekker. De kommer av arbeid, som plaggene', 'Pointers: a new tab in the wardrobe with 45 pointers, from a patch cable and flow and return to a flashlight, Little NABE and a screwdriver. They come from work, like the items'],
    ['Lexend som skrift, og enhetsoverskriften er satt som tittelfeltet på en tegning', 'Lexend as the typeface, and the device heading set like the title block on a drawing'],
  ],
  '1.43': [
    ['Alt beveger seg likt nå: dialoger og menyer kommer med en ekte fjær, litt forbi målet og tilbake', 'Everything moves alike now: dialogs and menus arrive on a real spring, a little past the target and back'],
    ['Enheter som bytter plass i lista glir dit i stedet for å hoppe, og punktene glir inn når du bytter enhet', 'Devices that change place in the list glide there instead of jumping, and the points glide in when you change device'],
    ['Tittellinja i Windows følger fargene i NABE, i både mørkt og lyst tema', 'The Windows title bar follows NABE’s colours, in both dark and light theme'],
  ],
  '1.42': [
    ['Ryddet bort det gamle: Tagging-fanen i Innstillinger, den gamle Variabel-generatoren, Lagre/Åpne anlegg og «Anlegg jeg har vært på». NABO gjør taggingen, og startsiden husker anleggene', 'Cleared out the old: the Tagging tab in Settings, the old Variabel generator, Save/Open site and “Sites I have visited”. NABO does the tagging, and the start page remembers the sites'],
    ['Gi navn og Glem står nå på hver rad på startsiden', 'Rename and Forget now sit on each row of the start page'],
    ['EDE-eksporten lager ikke lenger en _TagSettings-fil', 'The EDE export no longer makes a _TagSettings file'],
    ['Plaggene, tellerne og tunnelrekorden lagres også i NABE-mappa, så de følger med til en ny PC', 'Items, counters and the tunnel record are also kept in the NABE folder, so they come along to a new PC'],
  ],
  '1.41': [
    ['Startsiden gjør det du ber om: et anlegg du klikker, skannes også om NABE fortsatt kobler til, og «Bare åpne» eller Esc avlyser søket ved oppstart også før det har begynt', 'The start page does what you ask: a site you click is scanned even while NABE is still connecting, and “Just open it” or Esc call off the search on start even before it has begun'],
  ],
  '1.40': [
    ['NABE åpner maksimert, og husker om vinduet var maksimert. Lukket du den minimert, åpnet den før utenfor skjermen', 'NABE opens maximised, and remembers whether the window was. Closed while minimised, it used to open off screen'],
  ],
  '1.39': [
    ['Flere punkter sammen: velg to eller flere (Ctrl-klikk, Shift-klikk eller dra over radene), så tegner inspektøren dem i én graf mens Live går. Hver kurve har sin egen skala, så % og °C kan stå side om side', 'Several points together: select two or more (Ctrl-click, Shift-click or drag over the rows) and the inspector draws them in one chart while Live runs. Each curve has its own scale, so % and °C can sit side by side'],
    ['Shift- og Ctrl-klikk i tabellen markerer rader, ikke tekst, og Shift tegner ikke lenger en blå ramme rundt panelet', 'Shift- and Ctrl-click in the table select rows, not text, and Shift no longer draws a blue ring around the pane'],
  ],
  '1.38': [
    ['Tunnelen: når ingen anlegg kan nås, kan NABE kjøres gjennom en VPN-tunnel som er nede. Hold mellomrom for å stige, unngå brannmurene, samle I-Am', 'The tunnel: when no site can be reached, NABE can be flown through a dead VPN tunnel. Hold space to rise, dodge the firewalls, collect I-Am'],
    ['Tre plagg som bare finnes i Tunnelen: flygebriller, gullkabel, og en jetpakke for den som klarer 150 poeng i én tur', 'Three items found only in the tunnel: flying goggles, a gold cable, and a jetpack for whoever makes 150 points in one run'],
  ],
  '1.37': [
    ['Lukkevakta stopper deg bare for punkter du kan frigi herfra. Står det noe overstyrt på et nett du har forlatt, lukker NABE og minner deg på det neste gang du er der', 'The close guard only stops you for points you can release from here. Something overridden on a network you have left: NABE closes, and reminds you next time you are there'],
    ['«Glem» tar et punkt av lista uten å skrive noe, for det som er frigitt på annen måte. Det står i skriveloggen', '“Forget” takes a point off the list without writing anything, for what was released some other way. It shows in the write log'],
  ],
  '1.36': [
    ['Klikk IP-adressen i enhetsoverskriften for å åpne regulatorens webgrensesnitt i nettleseren. NABE velger HTTPS eller HTTP etter hva den svarer på', 'Click the IP address in the device heading to open the controller’s web interface in your browser. NABE picks HTTPS or HTTP by what it answers on'],
  ],
  '1.35': [
    ['«Bare åpne» og Esc på startsiden stopper søket ved oppstart. Feltet beholder anlegget, så Enter skanner når du vil', '“Just open it” and Esc on the start page stop the search on start. The field keeps the site, so Enter scans when you like'],
    ['Garderoben kan rulles helt ned til Hals', 'The wardrobe scrolls all the way down to Neck'],
    ['Et skann du stopper selv, gir ikke lenger råd om hvorfor ingen svarte', 'A scan you stop yourself no longer gives advice about why nobody answered'],
  ],
  '1.34': [
    ['Lukkevakta er ny: punktene som står overstyrt med navn, regulator, prioritet og når de ble skrevet, og knapper i vanlig størrelse', 'The close guard is new: the points still overridden by name, controller, priority and when they were written, and buttons of a normal size'],
    ['«Siste punkter» (Ctrl+E) og karrierekortet har fått tilbake sin egen form', '“Recent points” (Ctrl+E) and the career card have their own shape back'],
  ],
  '1.33': [
    ['Garderoben: klær til NABE og NABO, låst opp av ekte arbeid. Hjelmen kommer når du skriver til et anlegg, hodelykta etter et nattskann. Høyreklikk en av dem', 'The wardrobe: clothes for NABE and NABO, unlocked by real work. The hard hat comes with your first write to a plant, the head torch after a scan at night. Right-click either of them'],
    ['Arbeidsklær etter situasjon: lesebriller og notat i dokumenter, hjelm når du skriver, hodetelefoner på Live', 'Work gear for the moment: reading glasses and a note in documents, a hard hat when you write, headphones on Live'],
    ['NABE og NABO prater sammen innimellom, og NABE svarer når NABO pinger', 'NABE and NABO talk now and then, and NABE answers when NABO pings'],
    ['Ny bunnlinje: Live er en knapp med en strek som fylles fram til neste lesing, og bakgrunnslesingen er en fremdriftslinje. Ingen pulserende prikker', 'A new bottom bar: Live is a button with a line that fills up to the next read, and the background read is a progress bar. No pulsing dots'],
    ['Søk i anlegget midt i topplinja. Tomt søk viser alle enhetene per nett', 'Search the plant in the middle of the toolbar. An empty search lists every device per network'],
    ['Hold musa over en trend eller trendlogg for klokkeslett og verdi', 'Hover a trend or trend log for the time and value'],
    ['«Alle egenskaper» i inspektøren leser alt objektet har', '“All properties” in the inspector reads everything the object has'],
    ['Skriveloggen er et eget vindu, gruppert per dag', 'The write log is a proper window, grouped by day'],
    ['NABO: Statsbygg-profil etter merkemanualen: 111096_3601_001_04_RTB01_MV. Profilen velges selv ut fra anlegget', 'NABO: a Statsbygg profile after their tag manual: 111096_3601_001_04_RTB01_MV. The profile picks itself from the site'],
    ['Hele appen på engelsk, også meldingene fra serveren', 'The whole app in English, the server’s messages too'],
  ],
  '1.32': [
    ['NABE henger ikke lenger når du lukker den med punkter overstyrt: lukkevakta kommer i stedet for «svarer ikke»', 'NABE no longer hangs when closed with points overridden: the close guard shows instead of “not responding”'],
    ['Innstillingene har avkrysningsbokser som på en Mac, ikke telefonbrytere', 'Settings have checkboxes as on a Mac, not phone switches'],
    ['Skriv-knappen er rolig til du har en verdi, og sier så nøyaktig hva den gjør: «Skriv 21,5 på pri 8»', 'The Write button is quiet until there is a value, and then says exactly what it does: “Write 21.5 at pri 8”'],
    ['Enhetskortene skiller alarm fra feil, og kommandopaletten har fått tilbake æ, ø og å. «sok» finner fortsatt «Søk»', 'Device cards tell an alarm from a fault, and the command palette has its æ, ø and å back. “sok” still finds “Søk”'],
  ],
  '1.31': [
    ['Ny startside: hvem og hva til venstre, anleggene dine til høyre i én liste med prikk for det som er nåbart. Piltaster og Enter velger', 'A new start page: who and what on the left, your sites on the right in one list with a dot for what is in reach. Arrow keys and Enter choose'],
    ['Startsiden blir stående mens NABE skanner anlegget du var på sist, og raden viser svarene som kommer', 'The start page stays while NABE scans the site you were at last, and the row shows the replies as they come'],
    ['Skanner du flere nett, grupperes enhetene etter nett, med leverandør inni når et nett er stort', 'Scan several networks and the devices are grouped by network, with vendor inside when a network is large'],
    ['NABE avslutter med en gang vinduet lukkes, også når en forespørsel henger', 'NABE exits as soon as the window closes, also when a request is hanging'],
  ],
  '1.30': [
    ['Hundrevis av feil under én del av en JACE blir én linje: «527 under BACnet IP.564001-OU001». Trolig én forbindelse nede, ikke 527 feil. Klikk for bare de punktene', 'Hundreds of faults under one part of a JACE become one line: “527 under BACnet IP.564001-OU001”. Probably one link down, not 527 faults. Click for just those points'],
    ['Et skann som ikke hører noe, sletter ikke lenger enhetene NABE husker fra anlegget', 'A scan that hears nothing no longer wipes the controllers NABE remembers for the site'],
    ['Søket ved oppstart tar anlegget du var på sist, også når flere er innen rekkevidde, og tomme skann står ikke lenger på startkortet', 'The search on start takes the site you were at last, also when several are in reach, and empty scans no longer stand on the start card'],
  ],
  '1.29': [
    ['NABE søker selv når den åpnes: kabelen inn i anlegget, eller anlegget du var på sist, og åpner regulatoren du slapp', 'NABE looks for itself when it opens: the cable into the plant, or the site you were at last, and opens the controller you left'],
    ['Én linje for hele anlegget over enhetslista: overstyrt, i alarm, feil og ute av drift på alle regulatorene. Klikk et tall for punktene', 'One line for the whole plant above the device list: overridden, in alarm, faulty and out of service across every controller. Click a count for the points'],
    ['Kopier status til servicerapporten, og se hva som er endret siden forrige besøk', 'Copy the status for the service report, and see what changed since the last visit'],
  ],
  '1.28': [
    ['Romtagger starter med systemnummer og rom: 564.001.288.RT601.WSP, uten OU001 og Plan2', 'Room tags start with system number and room: 564.001.288.RT601.WSP, without OU001 and Plan2'],
    ['Forslag fra beskrivelsen kjenner Børverdi som Settpunkt, og X3 eller Y3 i et kurvepunkt følger med til taggen (RT401.K.X3)', 'Suggestions from the description know Børverdi as Settpunkt, and X3 or Y3 in a curve point comes along to the tag (RT401.K.X3)'],
  ],
  '1.27': [
    ['NABO foreslår tagger fra beskrivelsen, lært av Variabel-eksportene dine: «Temperatur tilluft» blir RT401, «Pådrag tilluftsvifte» blir JV401 … Gn. Bare på punkter uten komponentkode', 'NABO suggests tags from the description, learnt from your Variabel exports: “Temperatur tilluft” becomes RT401, “Pådrag tilluftsvifte” becomes JV401 … Gn. Only on points without a component code'],
    ['Velg PX-familie per anlegg (freeTag, statsbygg, Beckhoff TC2), så følger signalnavnene PX-malene: Gn blir C, Err blir A, Drift blir D', 'Pick the PX family per site (freeTag, statsbygg, Beckhoff TC2) and the signal names follow the PX templates: Gn becomes C, Err becomes A, Drift becomes D'],
  ],
  '1.26': [
    ['NABO har en ordliste for endelser per komponenttype. Energimålere (OE) er fylt inn fra Variabel-eksportene: Energy blir kWh, Power kW, Flow m3, FT RT4, RT RT5', 'NABO has a word list for endings per kind of component. Energy meters (OE) are filled in from the Variabel exports: Energy becomes kWh, Power kW, Flow m3, FT RT4, RT RT5'],
    ['Retter du en endelse på én komponent, kan du velge «Husk for alle OE», så skjer det av seg selv på alle anlegg', 'Correct an ending on one component and choose “Remember for every OE”, and it happens by itself on every site'],
  ],
  '1.25': [
    ['NABO: «_ etter komponentkoden». RT601.SP.ADJ blir RT601.SP_ADJ, JP400.TW.AUTO blir JP400.TW_AUTO', 'NABO: “_ after the component code”. RT601.SP.ADJ becomes RT601.SP_ADJ, JP400.TW.AUTO becomes JP400.TW_AUTO'],
    ['Valgene for taggene blir med når du skriver inn et anleggsnavn, i stedet for å forsvinne', 'The tag choices come along when you type a site name, instead of disappearing'],
  ],
  '1.24': [
    ['Endrer du én tagg, tilbyr NABO det samme på de andre med lik sti: tatt bort foran, byttet midt inni, eller ledd slått sammen. Ctrl+Z angrer', 'Edit one tag and NABO offers the same on the others with the same path: taken off the front, swapped in the middle, or parts joined. Ctrl+Z undoes it'],
    ['Tar du bort et navn midt i en tagg, går ledd av samme form også (Plan1, Plan2, Plan3)', 'Take a name out of the middle of a tag and parts of the same shape go too (Plan1, Plan2, Plan3)'],
    ['Valg per anlegg: behold _K, _Gn og andre korte endelser som i navnet, også med punktum hele veien', 'Per site: keep _K, _Gn and other short endings as in the name, even with dots all the way'],
  ],
  '1.23': [
    ['NABO: «Start ved systemnummeret». Navn kopiert fra en Niagara-stasjon blir til ekte tagger: 564001-OS001/BACnet IP.360003.AV-40128 blir 360.003.AV.40128', 'NABO: “Start at the system number”. Names copied from a Niagara station become real tags: 564001-OS001/BACnet IP.360003.AV-40128 becomes 360.003.AV.40128'],
    ['Knapp for å nullstille håndrettede tagger, så regelen kan virke på dem også', 'A button to reset hand-edited tags, so the rule applies to them too'],
    ['Tastaturet lyser når NABO taster, og inne i NABO taster den store figuren med', 'The keyboard lights when NABO types, and inside NABO the large figure types along'],
  ],
  '1.22': [
    ['Aktive alarmer viser også punkter med alarm- eller feilflagg. Mange regulatorer har tom alarmliste selv når noe står i alarm, og da sa NABE «ingen alarmer» feil', 'Active alarms also shows points with an alarm or fault flag. Many controllers have an empty alarm list even when something is in alarm, and NABE wrongly said “no alarms”'],
    ['NABO: «Fjern fra starten». Klikk leddet du vil kutte til, så forsvinner f.eks. 564.001.OS001/FCB fra alle tagger. Huskes per anlegg', 'NABO: “Remove from the start”. Click the part to cut to and 564.001.OS001/FCB, say, goes from every tag. Remembered per site'],
    ['Etter kuttet blir 320002 til 320.002, og samme systemnummer to-tre ganger på rad står bare én gang', 'After the cut 320002 becomes 320.002, and the same system number two or three times in a row is kept once'],
    ['Roligere topp i NABO: valgene for anlegg og prefiks vises først når feltet har noe i seg', 'A calmer top in NABO: the site and prefix choices appear only once the field has something in it'],
  ],
  '1.21': [
    ['NABE sier «ingen feil» bare etter en full, fersk lesing der hvert punkts status faktisk ble lest, og bare om den ene regulatoren', 'NABE says “no faults” only after a full, fresh read where every point’s status was actually read, and only about that one controller'],
    ['Ryddigere statuslinje og enhetshode: antall punkter står under navnet, «vist» bare når et filter skjuler noe', 'A tidier status bar and device header: the point count sits under the name, “shown” only when a filter hides something'],
    ['Anlegg jeg har vært på er en liste: klikk skanner, dobbeltklikk gir navn, søk når de blir mange', 'Sites I have visited is a list: a click scans, a double-click renames, a search when there are many'],
    ['Ctrl+S, Ctrl+O og Ctrl+, som i andre programmer, og en knapp som slår på Live der trenden skal være', 'Ctrl+S, Ctrl+O and Ctrl+, as in other programs, and a button that turns Live on where the trend goes'],
  ],
  '1.20': [
    ['Innstillinger med ekte brytere og nedtrekk, samlet i grupper. Indigo er borte fra forhåndsvalgene', 'Settings with real switches and pop-up buttons, in groups. Indigo is gone from the presets'],
    ['Én stille lukk-knapp i alle dialoger, haker i filtermenyen og blå hovedknapp i begge moduser', 'One quiet close button in every dialog, check marks in the filter menu and a blue default button in both themes'],
    ['Engelsk overalt der det manglet, oppdatert hjelp, og simulatorer på 127.0.0.x regnes som nåbare', 'English wherever it was missing, updated help, and simulators on 127.0.0.x count as reachable'],
  ],
  '1.19': [
    ['Ett felt for IP, område eller anleggsnavn. Anleggene står under med grønn prikk når det finnes en vei dit', 'One field for an IP, a range or a site name. Your sites sit below it, with a green dot when there is a way there'],
    ['Kort og modus er én linje. NABE sier fra når Windows ville tatt feil vei, og bruker riktig kort', 'Adapter and mode are one line. NABE tells you when Windows would have taken the wrong way, and uses the right adapter'],
    ['NABE legger merke til en tunnel som kommer opp, et anlegg du lot stå overstyrt og en regulator som mangler siden sist', 'NABE notices a tunnel coming up, a site you left overridden and a controller missing since last time'],
    ['NABO er NABEs lillebror nå. Han sitter ved tastaturet, taster litt innimellom og svarer storebror på sin måte', 'NABO is NABE’s little brother now. He sits at his keyboard, types now and then and answers his big brother in his own way'],
  ],
  '1.18': [
    ['Designgjennomgang med tre par øyne: flat temabryter, lyse skillelinjer i lys modus, ingen piller eller indigo igjen', 'A design review with three pairs of eyes: a flat theme switch, light hairlines in light mode, no pills or indigo left'],
    ['NABO: én knappehøyde, én type faner, Esc går ett steg tilbake om gangen, og .ini ligger under Avansert', 'NABO: one button height, one kind of tab, Esc goes back one step at a time, and .ini sits under Advanced'],
    ['Naboene leker ikke når vinduet er skjult eller en dialog er åpen, og sovner ikke rett etter at du kom tilbake', 'The neighbours do not play while the window is hidden or a dialog is open, and do not doze off right after you return'],
  ],
  '1.17': [
    ['Naboen kler seg for årstiden. Mer sier vi ikke', 'The neighbour dresses for the season. We say no more'],
    ['Når de leker, kan du ta ballen', 'When they play, you can catch the ball'],
    ['Noen ord i NABOs søkefelt får svar, og det lønner seg å banke på', 'A few words in NABO’s search get an answer, and knocking pays off'],
  ],
  '1.16': [
    ['NABO er målt mot 7516 ekte tagger fra ekte EDE-filer, og treffer nå der de var riktige', 'NABO is measured against 7516 real tags from real EDE files, and now matches where they were right'],
    ['Tekst med mellomrom er ett ledd (Drift fra SD-anlegg), romkoder blir R00_0004, og skråstrek beholdes', 'Text with spaces is one part (Drift fra SD-anlegg), room codes become R00_0004, and a slash is kept'],
    ['Et s foran systemnummeret (s360001) markerer hvor taggen starter', 'An s before the system number (s360001) marks where the tag starts'],
    ['Punkter uten SD-kode får ikke trend', 'Points without an SD code get no trend'],
    ['Finnes ikke noe device-navn, brukes filnavnet uten EDE og datoer', 'With no device name to be found, the file name without EDE and dates is used'],
  ],
  '1.15': [
    ['Naboen har fått kinn, og pipa puster litt nå og da', 'The neighbour has cheeks, and the chimney breathes now and then'],
    ['Er du borte en stund, sovner begge to. Så vekker den ene den andre for å leke', 'Away for a while and both fall asleep. Then one wakes the other to play'],
  ],
  '1.14': [
    ['NABO: lange Niagara-stier brytes etter punktum i stedet for å presse tabellen ut av vinduet', 'NABO: long Niagara paths break after a dot instead of pushing the table out of the window'],
    ['Skråstrek i punktnavn (OS001/FCB) blir mapper, som punktum', 'A slash in a point name (OS001/FCB) becomes a folder, like a dot'],
    ['Advarselen om kort sti er borte: den slo ut på hundrevis av leverandørpunkter og druknet de som betyr noe', 'The short path warning is gone: it hit hundreds of vendor points and drowned the ones that matter'],
  ],
  '1.13': [
    ['NABO: systemnummer skrevet i ett deles, 360001 blir 360.001', 'NABO: system numbers written in one piece are split, 360001 becomes 360.001'],
    ['Anlegg og prefiks er valgfrie, og du velger selv om de skal stå i taggen', 'Site and prefix are optional, and you choose whether they go in the tag'],
    ['Ingenting stopper eksporten lenger fordi et felt er tomt', 'Nothing stops the export any more because a field is empty'],
    ['Normalisering ligger under Avansert, og SD-koden leses fra beskrivelsen som før', 'Normalisation sits under Advanced, and the SD code is read from the description as before'],
  ],
  '1.12': [
    ['NABO: punktene står gruppert per enhet, og klikk på enheten markerer alle punktene', 'NABO: points are grouped per device, and clicking the device ticks all of them'],
    ['Hele tabellen får plass uten sidescroll, og verktøylinja bryter pent i smale vinduer', 'The whole table fits without sideways scrolling, and the toolbar wraps neatly in narrow windows'],
    ['En stor slippsone midt i NABO når ingenting er lastet inn ennå', 'A big drop zone in the middle of NABO while nothing is loaded yet'],
  ],
  '1.11': [
    ['NABO: klikk, Shift og Ctrl markerer rader, og «samme navnemønster» eller «samme type» tar resten', 'NABO: click, Shift and Ctrl tick rows, and "same name pattern" or "same type" takes the rest'],
    ['Unntakene huskes per anlegg, også når samme EDE kommer med ny dato i filnavnet', 'The exceptions are kept per site, also when the same EDE arrives with a new date in its name'],
    ['SYSTEM-punktene ligger i egen mappe på toppnivå, utenfor systemene', 'SYSTEM points sit in their own folder at the top, outside the systems'],
    ['Prefiks er valgfritt, med en velger: foran device, foran device og tag, eller +PRE=360.001', 'The prefix is optional, with a choice: before the device, before device and tag, or +PRE=360.001'],
    ['Cluster er Citect-clusteret og påvirker ikke Niagara-taggene', 'Cluster is the Citect cluster and does not touch the Niagara tags'],
    ['Slipp en EDE-fil hvor som helst i NABE, så åpner NABO seg med den', 'Drop an EDE file anywhere on NABE and NABO opens with it'],
  ],
  '1.10': [
    ['NABO: punktum mellom alle ledd er fast standard, slik Niagara lager mapper, og «Del navnet på» er borte', 'NABO: dots between all parts is the fixed standard, the way Niagara makes folders, and "Split the name on" is gone'],
    ['Marker rader (Shift for flere) og velg «Siste ledd med _» for punkter som SYSTEM.OU001.HB_KV, eller «Marker alle som slutter likt»', 'Tick rows (Shift for a range) and choose "Last part with _" for points like SYSTEM.OU001.HB_KV, or "Tick all that end the same"'],
    ['Avansert › SD-kode: legg SD1T, SD00 osv. først i beskrivelsen, ut fra trend og alarm i tabellen', 'Advanced › SD code: put SD1T, SD00 and so on first in the description, from trend and alarm in the table'],
    ['Velg om prefikset eller anleggsnavnet skal stå først i taggen', 'Choose whether the prefix or the site name goes first in the tag'],
    ['Cluster og desimaler ligger under Avansert, og SYSTEM-punkter får ikke lenger advarsel om kort sti', 'Cluster and decimals are under Advanced, and SYSTEM points no longer warn about a short path'],
    ['Filene havner i Nedlastinger også i app-vinduet, der de før kunne forsvinne uten beskjed', 'Files land in Downloads in the app window too, where they could vanish without a word before'],
  ],
  '1.9.1': [
    ['NABO: velg hvor filene lagres - Nedlastinger, eksportmappa eller en mappe du velger selv', 'NABO: choose where files are saved - Downloads, the export folder or a folder of your own'],
    ['«Åpne mappa» viser fila du nettopp lagret i Utforsker', '"Open folder" shows the file you just saved in Explorer'],
  ],
  '1.9': [
    ['NABO: klikk en tag, beskrivelse, enhet eller desimaler for å rette den, Tab går nedover som i Excel', 'NABO: click a tag, description, unit or decimals to edit it, Tab goes down as in Excel'],
    ['Klikk trend eller alarm for å slå av og på, ↺ tar raden tilbake til det automatiske', 'Click trend or alarm to switch it, ↺ takes the row back to the automatic value'],
    ['Erstatt… (Ctrl+H): søk og erstatt i tagger eller beskrivelser, med forhåndsvisning og angre', 'Replace… (Ctrl+H): find and replace in tags or descriptions, with a preview and undo'],
    ['Velg hvilke tegn navnet deles på: _ . - og mellomrom', 'Choose which characters split the name: _ . - and space'],
  ],
  '1.8.1': [
    ['NABE har fått en nabo: huset ved navnet øverst, eller tasten N, går rett til NABO', 'NABE has a neighbour: the house by the name at the top, or the N key, goes straight to NABO'],
    ['På startskjermen står naboen ved siden av NABE, og i NABO titter NABE over gjerdet', 'On the start screen the neighbour stands beside NABE, and in NABO, NABE peeks over the fence'],
  ],
  '1.8': [
    ['NABO › Sammenlign: les inn Variabel-fila Niagara fikk, og se hva som er nytt, endret og borte', 'NABO › Compare: read in the Variabel file Niagara got, and see what is new, changed and gone'],
    ['Lag en fil med bare nye og endrede rader til import', 'Make a file with only the new and changed rows for import'],
    ['NABO › Normalisering: regex, mal for stien og funksjonskoder fra TC2 til NM, med test på ekte navn', 'NABO › Normalisation: a regex, a path template and function codes from TC2 to NM, tested on real names'],
    ['Flere sjekker, og et stopp før en fil med feil eksporteres', 'More checks, and a stop before a file with errors is exported'],
    ['Enheter skrives i entall: pascal, bar, kilowatt hour', 'Units are written in the singular as Niagara expects: pascal, bar, kilowatt hour'],
  ],
  '1.7': [
    ['NABO - Not Another BACnet Object-namer: tagger og Variabel-fil til Niagara, under Eksport', 'NABO - Not Another BACnet Object-namer: tags and the Variabel file for Niagara, under Export'],
    ['Enheter fra anlegget og EDE-filer side om side, med device-navnet riktig', 'Devices from the plant and EDE files side by side, with the device name right'],
    ['Leser og lagrer oppsettet som ini-fil', 'Reads and saves the settings as an .ini file'],
    ['Desimaler per enhetstype og trendintervall, og varsel om like tagger', 'Decimals per unit type and trend interval, and a warning on duplicate tags'],
  ],
  '1.6.4': [
    ['Startskjermen viser kortene dine med IP og nettene bak dem - klikk for å skanne derfra', 'The start screen shows your adapters with their IP and the networks behind them - click to scan from there'],
    ['Anleggene står med kontrollernavn, leverandør og hvilket kort de nås via', 'Sites are listed by controller name, vendor and the adapter that reaches them'],
    ['Nedtrekkslister er mørke i mørk modus', 'Dropdowns are dark in dark mode'],
  ],
  '1.6.3': [
    ['Siste rad i en kort punktliste er ikke lenger tonet ned', 'The last row of a short point list is no longer faded'],
  ],
  '1.6.2': [
    ['Enheter funnet med Who-Is - på eget nett og via BBMD - får navn og leverandør', 'Devices found by Who-Is - on your own subnet and through a BBMD - get their name and vendor'],
  ],
  '1.6.1': [
    ['Kortet som sitter på samme nett som anlegget velges alltid - ikke mobilen fordi Windows husket en gammel vei', 'The adapter on the plant’s own subnet is always picked - not the 4G modem because Windows remembered an old path'],
    ['Kort uten link (Wi-Fi utenfor rekkevidde, frakoblet VPN) står ikke lenger i lista', 'Adapters with no link (Wi-Fi out of range, VPN disconnected) are no longer listed'],
  ],
  '1.6': [
    ['Velg nettverkskort, så foreslår NABE nettene bak det - fra rutetabellen og anlegg du har skannet derfra', 'Pick an adapter and NABE suggests the networks behind it - from the routing table and sites scanned through it'],
    ['Lim inn tekst med IP-er i, porter og ord rundt - feltet tar bare adressene', 'Paste text with IPs in it, ports and words around them - the field keeps just the addresses'],
    ['Finn enhet: filtrer enhetslista på navn, IP eller instans', 'Find device: filter the device list by name, IP or instance'],
    ['Skriv i enhetslista for å hoppe, pil opp i søkefeltet for forrige søk', 'Type in the device list to jump, arrow up in search for earlier searches'],
    ['Pek på AV, BI, MSV … for hva objekttypen er', 'Point at AV, BI, MSV … to see what the object type is'],
    ['Klikk «vist av» i statuslinja for å nullstille filteret', 'Click "shown of" in the status bar to clear the filter'],
  ],
  '1.5': [
    ['Variabel-fila ligger nå i Eksport-menyen', 'The Variabel file is now in the Export menu'],
    ['Enhetslista hopper ikke lenger under musa mens anlegget leses', 'The device list no longer jumps under the pointer while the site is read'],
    ['Smale vinduer: tabellen beholder kolonnene sine', 'Narrow windows: the table keeps its columns'],
    ['Live blinker rolig, og Escape lukker alle dialoger', 'Live flashes quietly, and Escape closes every dialog'],
  ],
  '1.4': [
    ['NABE ser etter musa når den forlater vinduet, og dukker når den kommer for fort', 'NABE watches the pointer leave the window, and ducks when it comes too fast'],
    ['Åpne et varmt eller kaldt temperaturpunkt', 'Open a hot or a cold temperature point'],
    ['Han husker om du klapper ham, eller drar i ham', 'He remembers whether you pet him, or drag him'],
    ['Han snakker ferdig før han sier noe nytt', 'He finishes a line before starting the next'],
  ],
  '1.3': [
    ['NABE puster, fikler når ingen ser, og liker å bli klappet', 'NABE breathes, fidgets when nobody is looking, and likes being petted'],
    ['Prøv å dra i ham', 'Try dragging him'],
    ['Animasjoner på i Innstillinger betyr på, selv om Windows har skrudd dem av', 'Animations on in Settings now means on, even when Windows has them off'],
  ],
  '1.2': [
    ['Lukker du med punkter overstyrt, sier NABE fra', 'Close with points still overridden and NABE says so'],
    ['Prioritetslista viser hvilke plasser som er dine', 'The priority list shows which slots are yours'],
    ['System-knappen grupperer punktene etter 360.003, 320.001 ...', 'The System button groups points by 360.003, 320.001 ...'],
    ['Ctrl+E: siste punkter, på tvers av enheter', 'Ctrl+E: recent points, across devices'],
    ['Klokkevarselet kan trykkes på', 'The clock warning can be clicked'],
  ],
  '1.1': [
    ['Aktive alarmer per enhet i inspektøren', 'Active alarms per device in the inspector'],
    ['Live og overvåking bruker COV der regulatoren kan', 'Live and watch use COV where the controller allows'],
    ['Rutere og nettene bak dem vises etter skann', 'Routers and the networks behind them appear after a scan'],
    ['Diagnosen sier fra når et anlegg bare nås via fjernskrivebord', 'Diagnostics tell you when a plant is only reachable by remote desktop'],
    ['Denne skjermen', 'This screen'],
  ],
};

function hilsen() {
  const t = new Date().getHours();
  const n = teller().aapnet || 0;
  if (n > 100) return T('Du igjen. Selvfølgelig.', 'You again. Of course.');
  if (t < 6) return T('Hvorfor er vi våkne?', 'Why are we awake?');
  if (t < 10) return T('God morgen. Kaffen først.', 'Good morning. Coffee first.');
  if (t < 17) return T('Klar for enda en BACnet-explorer?', 'Ready for another BACnet explorer?');
  return T('God kveld. Sen igangkjøring?', 'Good evening. Late commissioning?');
}

let FAKTA_NR = null;

/* igjen: drawn again after a language switch - same fact, no count, no entrance.

   One field, and the plants under it. What you write is a name, an address or a range, and the list is what NABE makes of it:
   the best answer is marked, Enter goes there. Under the sheet is the street with the same plants as houses. There is light in
   the windows of the ones that answer right now, so before anything is chosen you can see who is home. */
async function visStartskjerm(igjen = false) {
  if (!igjen) tell('aapnet');
  const lag = document.createElement('div');
  lag.id = 'startskjerm';
  lag.className = 'startskjerm' + (igjen ? ' igjen' : '');
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-label', 'NABE');
  if (FAKTA_NR === null) FAKTA_NR = Math.floor(Math.random() * FAKTA.length);
  const fakta = FAKTA[FAKTA_NR];
  const sistSett = (() => { try { return localStorage.getItem('nabe_sett_versjon'); } catch { return null; } })();
  lag.innerHTML = `
    <div class="ss-gate"></div>
    <div class="ss-logo">${NABE_SVG.replace('width="26" height="26"', 'width="84" height="84"')}</div>
    <p class="ss-fakta">${esc(T(fakta[0], fakta[1]))}</p>
    <div class="ss-kort">
      <header class="ss-topp"><h1 class="ss-navn">NABE<span class="ss-ver"></span></h1><p class="ss-hilsen">${esc(hilsen())}</p></header>
      <form class="ss-nytt">
        <div class="ss-felt">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/><path d="m10.500 10.500 3.500 3.500"/></svg>
          <input id="ssOmr" role="combobox" aria-expanded="true" aria-controls="ssListe" aria-label="${T('Finn anlegg eller skann et område', 'Find a site or scan a range')}" placeholder="${T('Navn, IP-adresse eller område', 'Name, IP address or range')}" autocomplete="off" spellcheck="false">
          <button class="btn primary" type="submit">${T('Skann', 'Scan')}</button>
        </div>
      </form>
      <div class="ss-liste" id="ssListe" role="listbox" aria-multiselectable="true" aria-label="${T('Anlegg', 'Sites')}">
        <div class="ss-tom">${T('Ser etter anlegg og nett', 'Looking for sites and networks')}</div>
      </div>
      <div class="ss-nytt-i" hidden></div>
      <div class="ss-valgt" hidden>
        <span class="ss-valgt-n"></span>
        <button type="button" class="btn" data-fjern>${T('Fjern valg', 'Clear')}</button>
        <button type="button" class="btn primary" data-skannvalgte></button>
      </div>
      <footer class="ss-handlinger">
        <button class="ss-videre" type="button">${T('Bare åpne', 'Just open it')}<kbd>Esc</kbd></button>
        <span class="ss-midt"></span>
        <button class="ss-nyttknapp" type="button" aria-expanded="false" hidden></button>
        <button class="ss-sprak" type="button" lang="${T('en', 'no')}">${T('English', 'Norsk')}</button>
      </footer>
    </div>`.replace('m10.500 10.500 3.500 3.500', 'm10.5 10.5 3.5 3.5');
  document.body.appendChild(lag);
  const gata = lag.querySelector('.ss-gate'), bygg = window.nabeBygget, sok = window.nabeStedsok, felt = $('ssOmr'), liste = lag.querySelector('.ss-liste');
  if (bygg) bygg.gate(gata, []);
  (function speil() { if (window.nabeSpeil) nabeSpeil(lag.querySelector('.ss-logo')); else setTimeout(speil, 40); })();          // his face is in a file that may come after this one

  let klokke = 0;
  const lukk = (mot) => {
    clearInterval(klokke);
    // His brothers go up to the line at the top, where they are to be found from now on. He goes there too when a plant is up, and into
    // the street when that is what is behind here: it is the same street, and there he was twice.
    const V = window.nabeVei, F = [['.ss-nabo', 'naboHus'], ['.ss-nabu', 'bogHus'], ['.ss-logo > svg', 'brandMark']].map(([v, id]) => { const f = lag.querySelector(v); return [f && V.nabe(f), id]; });
    lag.classList.add('ut');
    if (window.nabeLete) window.nabeLete.hvile(typeof mot === 'string' ? mot : '');
    const hopp = () => F.forEach(([fra, id], i) => { const gate = id === 'brandMark' && window.nabeLete && window.nabeLete.paa() && window.nabeGata.fig, t = gate && V.nabe(gate) ? gate : $(id); if (fra && t) V.hopp(fra, t, gate ? 560 : 640 + i * 40, i < 2 ? 60 + i * 60 : 0); });
    if (bevegelseAv()) hopp(); else requestAnimationFrame(() => requestAnimationFrame(hopp));
    // In towards the house that was chosen, and the street goes on in the middle of the page (nabe-lete.js).
    const p = typeof mot === 'string' && bygg && !bevegelseAv() ? bygg.gatePlass(mot) : null;
    if (p) { gata.style.transformOrigin = `${p.x}px ${p.y}px`; gata.animate([{transform: 'none'}, {transform: 'scale(2.3)'}], {duration: 520, easing: 'cubic-bezier(.5,0,.75,.3)', fill: 'forwards'}); }
    lag.animate([{opacity: 1}, {opacity: 1, offset: p ? .45 : .1}, {opacity: 0}], {duration: p ? 520 : 260, easing: 'ease', fill: 'forwards'});
    setTimeout(() => lag.remove(), p ? 530 : 260);
    document.removeEventListener('keydown', tast, true);
    try { localStorage.setItem('nabe_sett_versjon', NABE_VERSJON); } catch {}
  };
  const skann = (omr, modus) => {
    // Already being scanned by the search on start: just go in.
    if (document.body.classList.contains('skanner') && $('rangeInput').value.trim() === omr) { lukk(); return; }
    $('rangeInput').value = omr;
    if (modus && [...$('modeSel').options].some(o => o.value === modus)) $('modeSel').value = modus;
    savePrefs({range: omr, mode: $('modeSel').value});
    lukk(omr.split(/[,\s]+/).filter(Boolean).sort().join(' '));
    // A site chosen here is the start: the search on start stands down, and
    // the scan waits for the connection if NABE is still making it.
    if (typeof AN !== 'undefined') AN.avlyst = true;
    (async () => {
      for (let i = 0; i < 60 && !S.connected; i++) await new Promise(r => setTimeout(r, 200));
      await new Promise(r => setTimeout(r, 300));
      if (S.connected && !document.body.classList.contains('skanner')) runScan();
    })();
  };
  // One controller out of a plant: the plant is scanned as always, and the one you asked for is opened when it answers.
  const aapneEnhet = (sted, adr) => {
    skann(sted.key.split(' ').join(', '), sted.modus);
    let n = 0;
    const t = setInterval(() => {
      if (S.devices.some(d => d.address === adr)) { clearInterval(t); selectDevice(adr); } else if (++n > 150) clearInterval(t);
    }, 200);
  };

  /* ------------------------------------------------------ what is known */
  let steder = [], nett = [], treff = [];
  const naar = (t) => {
    if (!t) return '';
    const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t * 1000).setHours(0, 0, 0, 0)) / 864e5);
    return d < 1 ? T('i dag', 'today') : d < 2 ? T('i går', 'yesterday') : d < 30 ? T(`for ${d} dager siden`, `${d} days ago`)
      : new Date(t * 1000).toLocaleDateString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO', {day: 'numeric', month: 'long', ...(d > 300 ? {year: 'numeric'} : {})});
  };
  // In words, never by the light alone: it answers, it is being asked, there is a way there, or when you were there last.
  const kontakt = (s) => (s.svarer ? T('svarer nå', 'answers now') : s.svarer === null ? T('spør anlegget', 'asking the site') : s.naabar ? T('vei dit, men ingen svar', 'a way there, but no answer') : s.sist ? T(`sist ${naar(s.sist)}`, `last ${naar(s.sist)}`) : '');
  const bygd = (key, s) => {
    const a = (typeof SK !== 'undefined' && SK.anlegg || []).find(x => x.key === key) || {};
    return {key, navn: s.navn || enhetsnavn(s) || key, ekte: s.navn || '', enheter: s.enheter || [], sist: s.sist, modus: s.modus, minne: s, naabar: a.naabar || null, svarer: a.key ? a.svarer : undefined, overstyrt: a.overstyrt || 0};
  };
  const hentSteder = () => {
    // A scan that found nothing is not a place you left off.
    steder = Object.entries(MINNE || {}).filter(([, s]) => (s.enheter || []).length).map(([k, s]) => bygd(k, s)).sort((a, b) => (b.sist || 0) - (a.sist || 0)).slice(0, 80);
  };

  /* ---------------------------------------------------------- the list */
  const valg = {set: new Set()};
  const rader = () => [...liste.querySelectorAll('.ss-rad')];
  const markert = () => rader().findIndex(x => x.getAttribute('aria-selected') === 'true');
  const marker = (i, rull = true) => {
    const r = rader();
    if (!r.length) { if (bygg) bygg.gateMerk(''); return; }
    i = Math.max(0, Math.min(r.length - 1, i));
    r.forEach((x, j) => x.setAttribute('aria-selected', String(j === i)));
    if (rull) r[i].scrollIntoView({block: 'nearest'});
    if (bygg) bygg.gateMerk(r[i].dataset.k || r[i].dataset.sted || '');
  };
  const radHtml = (t, q) => {
    if (t.type === 'skann') return `<button type="button" class="ss-rad ss-nyskann" role="option" aria-selected="false" data-v="${esc(t.omr)}"><i class="ss-tegn sok"></i>
        <span class="ss-rad-tekst"><span class="ss-rad-navn">${T('Skann', 'Scan')} ${esc(t.omr)}</span><span class="ss-rad-meta">${t.n} ${t.n === 1 ? T('adresse', 'address') : T('adresser', 'addresses')}<span class="ss-via"></span></span></span></button>`;
    if (t.type === 'nett') return `<button type="button" class="ss-rad" role="option" aria-selected="false" data-v="${esc(t.v)}" title="${esc(t.tittel)}"><i class="ss-tegn nett"></i>
        <span class="ss-rad-tekst"><span class="ss-rad-navn">${esc(t.v)}</span><span class="ss-rad-meta">${esc(t.merke)}, ${esc(t.kort)}</span></span></button>`;
    if (t.type === 'oving') return `<button type="button" class="ss-rad" role="option" aria-selected="false" data-ov="1"><i class="ss-tegn hus"></i>
        <span class="ss-rad-tekst"><span class="ss-rad-navn">${esc(window.nabeOving.navn()[0])}</span><span class="ss-rad-meta">${esc(window.nabeOving.om())}</span></span></button>`;
    const s = t.sted;
    if (t.type === 'enhet') return `<button type="button" class="ss-rad" role="option" aria-selected="false" data-sted="${esc(s.key)}" data-enhet="${esc(t.enhet.address)}"><i class="ss-tegn enhet"></i>
        <span class="ss-rad-tekst"><span class="ss-rad-navn">${sok.merk(t.enhet.object_name || t.enhet.address, q)}</span><span class="ss-rad-meta">${T('enhet i', 'device in')} ${esc(s.navn)}, ${sok.merk(t.enhet.address, q)}</span></span></button>`;
    const n = s.enheter.length, b = sisteBesok(s.key), over = s.overstyrt || (b && b.over) || 0, fl = window.nabeStatus ? window.nabeStatus.linje(s.minne) : null;
    return `<button type="button" class="ss-rad${valg.set.has(s.key) ? ' valgt' : ''}${s.svarer ? ' hjemme' : ''}" role="option" aria-selected="false" data-k="${esc(s.key)}" title="${esc(enhetsliste(s.minne))}">
        <span class="ss-hake" role="checkbox" aria-checked="${valg.set.has(s.key)}" aria-label="${esc(T('Velg for felles skann', 'Select for a joint scan'))}"></span>
        <span class="ss-rad-tekst">
          <span class="ss-rad-navn">${sok.merk(s.navn, q)}</span>
          <span class="ss-rad-meta">${[`<span class="ss-ip">${sok.merk(s.key.split(' ').join(', '), q)}</span>`, `${n} ${n === 1 ? T('enhet', 'device') : T('enheter', 'devices')}${leverandorer(s.minne)}`, s.modus === 'bbmd' ? 'BBMD' : '', t.hvorfor ? esc(t.hvorfor) : ''].filter(Boolean).join(', ')}</span>
          ${over ? `<span class="ss-over">${over} ${T('overstyrt da du gikk', 'overridden when you left')}</span>` : fl && fl.klasse !== 'ro' ? `<span class="ss-funn ${fl.klasse}" title="${esc(fl.tittel)}">${fl.html}</span>` : ''}
        </span>
        <span class="ss-naar">${esc(kontakt(s))}</span>
        <span class="ss-handling" aria-hidden="true">
          <span class="ss-h" data-navngi="${esc(s.key)}">${T('Gi navn', 'Rename')}</span>
          <span class="ss-h fare" data-glem="${esc(s.key)}">${T('Glem', 'Forget')}</span>
        </span>
      </button>`;
  };
  function tegn() {
    const q = felt.value.trim(), valgt = rader()[markert()], fast = valgt && (valgt.dataset.k || valgt.dataset.v || valgt.dataset.enhet);
    treff = sok.finn(q, steder);
    const andre = nett.filter(b => !q || b.v.startsWith(q) || sok.rens(`${b.merke} ${b.kort}`).includes(sok.rens(q)));
    let html = '';
    if (treff.length && treff[0].type === 'ingen') html = `<div class="ss-tom">${T(`Ingen anlegg heter «${esc(q)}». Skriv en IP-adresse eller et område, så finner jeg det.`, `No site is called "${esc(q)}". Type an IP address or a range and I will find it.`)}</div>`;
    else if (!treff.length && !andre.length) html = `<div class="ss-tom">${q ? T('Skriv hele adressen, eller et område som 10.75.1.0/24.', 'Type the whole address, or a range like 10.75.1.0/24.') : T('Ingen anlegg ennå. Skriv en IP-adresse eller et område.', 'No sites yet. Type an IP address or a range.')}</div>`;
    else html = treff.map(t => radHtml(t, q)).join('');
    if (andre.length) html += `<div class="ss-under-hode">${T('Nett denne PC-en står på', 'Networks this PC is on')}</div>` + andre.slice(0, 4).map(b => radHtml({type: 'nett', ...b}, q)).join('');
    // Nobody has been anywhere yet, or somebody is asking for something to practise on.
    if (window.nabeOving && (q ? /^(øv|ov|pra|prø|pro|demo|sim|test)/i.test(q) : !steder.length)) {
      if (q && treff[0] && treff[0].type === 'ingen') html = '';
      html += `<div class="ss-under-hode">${T('Til å øve på', 'To practise on')}</div>${radHtml({type: 'oving'}, q)}`;
    }
    morfInn(liste, html);
    const r = rader(), i = q ? 0 : Math.max(0, r.findIndex(x => fast && (x.dataset.k || x.dataset.v || x.dataset.enhet) === fast));
    marker(i, !!q);
    if (bygg) bygg.gateVis(q ? new Set(treff.map(t => t.sted && t.sted.key).filter(Boolean)) : null);
    if (treff[0] && treff[0].type === 'skann') viaTekst(treff[0].omr);
  }
  // Which way a new range goes, so a tunnel that is down is seen before the scan and not after.
  let viaFor = '';
  async function viaTekst(omr) {
    const forste = omr.split(', ')[0]; viaFor = forste;
    let r = null; try { r = await (await fetch('/api/route?target=' + encodeURIComponent(forste))).json(); } catch {}
    const el = liste.querySelector('.ss-via');
    if (el && viaFor === forste && r && r.status === 'done') el.textContent = `, ${T('går ut via', 'goes out through')} ${r.interface || r.ip}`;
  }

  /* ----------------------------------------------------------- choosing */
  const oppdaterValg = () => {
    liste.classList.toggle('valg', valg.set.size > 0);
    for (const r of liste.querySelectorAll('.ss-rad[data-k]')) { const paa = valg.set.has(r.dataset.k); r.classList.toggle('valgt', paa); r.querySelector('.ss-hake')?.setAttribute('aria-checked', String(paa)); }
    const bar = lag.querySelector('.ss-valgt'), n = valg.set.size;
    bar.hidden = !n;
    if (!n) return;
    const enheter = [...valg.set].reduce((t, k) => t + ((MINNE[k] || {}).enheter || []).length, 0);
    bar.querySelector('.ss-valgt-n').textContent = T(`${n} anlegg valgt, ${enheter} enheter fra før`, `${n} sites chosen, ${enheter} devices from before`);
    bar.querySelector('[data-skannvalgte]').textContent = T(`Skann ${n} anlegg`, `Scan ${n} sites`);
  };
  const veksle = (k) => { if (valg.set.has(k)) valg.set.delete(k); else valg.set.add(k); oppdaterValg(); };
  const skannValgte = () => {
    const nokler = [...valg.set];
    if (!nokler.length) return;
    // Every range once, each in the way the site was last scanned (or the default when they differ)
    const omr = [...new Set(nokler.flatMap(k => k.split(' ')))], modi = new Set(nokler.map(k => (MINNE[k] || {}).modus));
    skann(omr.join(', '), modi.size === 1 ? [...modi][0] : undefined);
  };
  async function velg(b, e) {
    if (b.dataset.v) { skann(b.dataset.v); return; }
    if (b.dataset.ov) { if (typeof AN !== 'undefined') AN.avlyst = true; if (typeof stoppAutoSkann === 'function') stoppAutoSkann(); lukk(); window.nabeOving.start(); return; }
    if (b.dataset.enhet) { const s = steder.find(x => x.key === b.dataset.sted); if (s) aapneEnhet(s, b.dataset.enhet); return; }
    const k = b.dataset.k, paa = (x) => e && e.target.closest && e.target.closest(x);
    // Naming and forgetting live on the row: shown when you point at it, and never a scan.
    const navngi = paa('[data-navngi]'), glem = paa('[data-glem]');
    if (navngi || glem) {
      if (navngi) {
        const navn = await nabeSpor(T('Hva heter dette anlegget?', 'What is this site called?'), (MINNE[k] || {}).navn || '');
        if (navn === null) return;
        MINNE[k] = (await apiOk('/api/sites/name', {key: k, name: navn})).site;
      } else {
        if (!await nabeBekreft(T(`Glemme ${k}? Enhetene og navnet NABE husker for det, forsvinner.`, `Forget ${k}? The devices and name NABE remembers for it go.`))) return;
        await apiOk('/api/sites/delete', {key: k});
        delete MINNE[k]; valg.set.delete(k);
      }
      if (typeof fyllOmradeliste === 'function') fyllOmradeliste();
      hentSteder(); tegn(); visGate(); oppdaterValg();
      return;
    }
    if (paa('.ss-hake') || (e && (e.ctrlKey || e.metaKey || e.shiftKey)) || valg.set.size) { veksle(k); return; }
    skann(k.split(' ').join(', '), (MINNE[k] || {}).modus);
  }
  liste.addEventListener('click', (e) => { const b = e.target.closest('.ss-rad'); if (b) { e.stopPropagation(); velg(b, e); } });
  liste.addEventListener('pointermove', (e) => { const r = e.target.closest('.ss-rad'); if (r) marker(rader().indexOf(r), false); });
  lag.querySelector('[data-skannvalgte]').onclick = skannValgte;
  lag.querySelector('[data-fjern]').onclick = () => { valg.set.clear(); oppdaterValg(); };

  const tast = (e) => {
    if (document.querySelector('.gs-overlay:not([hidden])')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (felt.value) { felt.value = ''; tegn(); return; }
      if (typeof stoppAutoSkann === 'function') stoppAutoSkann();
      lukk();
      return;
    }
    // Up and down belong to the list, whatever is written in the field.
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); marker(markert() + (e.key === 'ArrowDown' ? 1 : -1)); return; }
    const r = rader()[markert()];
    if (e.key === ' ' && !felt.value && r && r.dataset.k) { e.preventDefault(); veksle(r.dataset.k); return; }
    if (e.key === 'Enter' && !e.target.closest('button:not(.ss-rad)')) {
      e.preventDefault();
      if (valg.set.size) skannValgte(); else if (r) velg(r); else if (!felt.value.trim()) lukk();
    }
  };
  document.addEventListener('keydown', tast, true);
  felt.addEventListener('input', tegn);
  lag.querySelector('.ss-nytt').onsubmit = (e) => { e.preventDefault(); if (valg.set.size) { skannValgte(); return; } const r = rader()[markert()]; if (r) velg(r); else felt.focus(); };
  lag.querySelector('.ss-videre').onclick = () => { if (typeof stoppAutoSkann === 'function') stoppAutoSkann(); lukk(); };
  lag.querySelector('.ss-sprak').onclick = () => {
    const omr = felt.value;
    settSprak(SPRAAK === 'en' ? 'nb' : 'en', true);
    document.removeEventListener('keydown', tast, true); clearInterval(klokke);
    lag.remove();
    visStartskjerm(true);  // the sheet is in place before its first await
    if (omr) { $('ssOmr').value = omr; $('ssOmr').dispatchEvent(new Event('input')); }
  };
  lag.addEventListener('click', (e) => { if (e.target === lag || e.target === gata) lukk(); });
  setTimeout(() => felt.focus(), 50);

  // The big NABE watches the pointer too.
  const g = lag.querySelector('.nabe-pupiller');
  lag.addEventListener('pointermove', (e) => {
    const r = lag.querySelector('.ss-logo').getBoundingClientRect();
    const vx = e.clientX - (r.left + r.width / 2), vy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(vx, vy) || 1, mag = Math.min(2.2, len / 60);
    if (g) g.style.transform = `translate(${(vx / len * mag).toFixed(2)}px, ${(vy / len * mag).toFixed(2)}px)`;
  });

  // The version, and what is new behind a word in the foot of the sheet. It stands out until it has been read, and on a first visit everything is new.
  let versjonForsok = 0;
  const visVersjon = () => {
    if (!NABE_VERSJON) { if (++versjonForsok < 40 && lag.isConnected) setTimeout(visVersjon, 200); return; }
    lag.querySelector('.ss-ver').textContent = NABE_VERSJON;
    const nytt = NYTT[NABE_VERSJON];
    if (!nytt) return;
    const boks = lag.querySelector('.ss-nytt-i'), knapp = lag.querySelector('.ss-nyttknapp'), ulest = sistSett !== NABE_VERSJON;
    boks.innerHTML = `<h2>${T('Nytt i', 'New in')} ${esc(NABE_VERSJON)}</h2><ul>${nytt.map(x => `<li>${esc(T(x[0], x[1]))}</li>`).join('')}</ul>`;
    const navn = (apen) => { knapp.textContent = apen ? T('Tilbake', 'Back') : `${T('Nytt i', 'New in')} ${NABE_VERSJON}`; knapp.classList.toggle('ulest', !apen && ulest && !!sistSett && !knapp.dataset.lest); };
    knapp.hidden = false; navn(false);
    knapp.onclick = () => { const apen = boks.hidden; knapp.dataset.lest = '1'; boks.hidden = !apen; liste.hidden = apen; knapp.setAttribute('aria-expanded', String(apen)); navn(apen); };
  };
  visVersjon();

  /* ---------------------------------------------------------- the street */
  const visGate = () => { if (bygg) bygg.gate(gata, sok.finn('', steder).map(({sted: s}) => ({key: s.key, navn: s.navn.split(',')[0], n: s.enheter.length, svarer: !!s.svarer, under: kontakt(s), haand: s.overstyrt}))); };
  if (bygg) {
    const paa = (e) => { const r = gata.getBoundingClientRect(); return bygg.gateTreff(e.clientX - r.left, e.clientY - r.top); };
    const radFor = (k) => rader().findIndex(x => x.dataset.k === k);
    gata.addEventListener('pointermove', (e) => { const k = paa(e), i = k ? radFor(k) : -1; gata.style.cursor = k ? 'pointer' : ''; if (i >= 0) marker(i); });
    gata.addEventListener('click', (e) => { const k = paa(e); if (k) { e.stopPropagation(); skann(k.split(' ').join(', '), (MINNE[k] || {}).modus); } });
  }

  // The last plants, newest first, and the adapters as they are right now.
  try { if (typeof hentMinne === 'function') await hentMinne(); } catch {}
  if (!document.body.contains(lag)) return;
  hentSteder(); tegn(); visGate();
  // Who is home: asked while you look, and the lights come on as they answer.
  const spoer = async () => {
    if (document.hidden) return;
    try { const d = await (await fetch('/api/anlegg', {cache: 'no-store'})).json(); if (d.status === 'done') SK.anlegg = d.anlegg; } catch { return; }
    if (!document.body.contains(lag)) { clearInterval(klokke); return; }
    const for_ = JSON.stringify(steder.map(s => [s.key, s.svarer, !!s.naabar])); hentSteder();
    if (JSON.stringify(steder.map(s => [s.key, s.svarer, !!s.naabar])) !== for_) { tegn(); visGate(); }
  };
  spoer(); klokke = setInterval(spoer, 2000);
  const kortene = await hentNettNaa();
  if (!document.body.contains(lag)) return;
  // Networks the PC is on that are not already a site above.
  const kjent = new Set(steder.map(s => s.key)), andre = [];
  for (const k of kortene) for (const b of k.brikker) {
    // The PC's own virtual switches (Hyper-V, WSL) are never a plant.
    if (/vEthernet|Default Switch|Hyper-V|\bWSL\b/i.test(k.interface || '')) continue;
    const k2 = b.v.split(', ').join(' ');
    // A site that was scanned and found empty is neither a site nor news.
    if (kjent.has(k2) || ((MINNE || {})[k2] && !((MINNE || {})[k2].enheter || []).length) || andre.some(x => x.v === b.v)) continue;
    andre.push({...b, kort: k.interface});
  }
  nett = andre; tegn();
  merkAutoRad();
}

/* The row the search on start is scanning says so, with the count of
   controllers that have answered, until the scan is done. */
function merkAutoRad() {
  const lag = $('startskjerm');
  const finn = () => lag && window.SS_AUTO && [...lag.querySelectorAll('.ss-rad[data-k]')].find(x => x.dataset.k === window.SS_AUTO);
  if (!finn() || lag.dataset.auto) return;
  lag.dataset.auto = '1';
  const t = setInterval(() => {
    const r = finn();
    if (!document.body.contains(lag)) { clearInterval(t); return; }
    if (!r) return;
    const naar = r.querySelector('.ss-naar'), n = S.devices.length;
    if (document.body.classList.contains('skanner')) naar.textContent = n ? T(`${n} svar`, `${n} replies`) : T('skanner nå', 'scanning now');
    else if (n) naar.textContent = T(`${n} ${n === 1 ? 'klar' : 'klare'}`, `${n} ready`);
  }, 300);
}

/* What a remembered site is, in the words on the equipment: the controller
   names, not the range you would have to remember. */
function enhetsnavn(s) {
  const navn = (s.enheter || []).map(d => d.object_name).filter(Boolean);
  if (!navn.length) return '';
  return navn.slice(0, 2).join(', ') + (navn.length > 2 ? ` +${navn.length - 2}` : '');
}
function enhetsliste(s) {
  return (s.enheter || []).map(d => `${d.object_name || '-'}  ${d.address}  #${d.device_instance ?? '?'}`).join('\n');
}
function leverandorer(s) {
  const v = [...new Set((s.enheter || []).map(d => d.vendor && vendorOf(d.vendor).label).filter(Boolean))];
  return v.length ? ', ' + esc(v.slice(0, 2).join(', ') + (v.length > 2 ? ' …' : '')) : '';
}

/* Every adapter with a link, what it sits on and what lies behind it. An
   adapter with nothing behind it - the 4G modem's own /28, a Tailscale
   address - is left out; it is not where a building is. */
async function hentNettNaa() {
  let kort = [];
  try { kort = (await (await fetch('/api/interfaces')).json()).interfaces || []; } catch { return []; }
  return Promise.all(kort.map(async (k) => {
    let d = {};
    try { d = await (await fetch('/api/forslag?ip=' + encodeURIComponent(k.ip))).json(); } catch {}
    const anlegg = d.anlegg || [];
    const brikker = [];
    for (const a of anlegg) {
      const s = (MINNE || {})[a.key] || {};
      brikker.push({v: a.key.split(' ').join(', '),
        merke: s.navn || enhetsnavn(s) || `${a.enheter} ${a.enheter === 1 ? T('enhet', 'device') : T('enheter', 'devices')}`,
        tittel: T('Skannet herfra før', 'Scanned from here before')});
    }
    for (const r of d.ruter || []) {
      if (brikker.some(b => b.v === r.cidr)) continue;
      if (r.egen && Number(r.cidr.split('/')[1]) > 24) continue;
      brikker.push({v: r.cidr, merke: r.egen ? T('eget nett', 'own subnet') : T('rute', 'route'),
        tittel: r.egen ? T('Nettet kortet sitter på', 'The network the adapter is on')
                       : T('Windows sender dit gjennom dette kortet', 'Windows routes it through this adapter')});
    }
    return {...k, anlegg, brikker: brikker.slice(0, 4)};
  }));
}
setTimeout(visStartskjerm, 0);
