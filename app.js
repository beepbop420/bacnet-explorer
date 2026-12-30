'use strict';
/* Norwegian or English, said where the text is written. Defined first, so
   code that runs while this file is still loading can use it too; until
   the language is set further down, that text is Norwegian. */
/* Hvert par T har gitt ut huskes begge veier. Da kan tekst som alt står på skjermen, og tekst som ble regnet ut da en
   fil ble lastet, følge med når språket byttes (se parTekst). */
const T_PAR = new Map(), T_PAR_EN = new Map();
// «1 enheter» and "1 devices": the counts are written into hundreds of sentences, so one is made singular here.
const ENTALL = {enheter: 'enhet', punkter: 'punkt', rader: 'rad', systemer: 'system', skrivinger: 'skriving', avlesninger: 'avlesning', starter: 'start', døgn: 'døgn', devices: 'device', points: 'point', rows: 'row',
  writes: 'write', readings: 'reading', starts: 'start', days: 'day', matches: 'match', selected: 'selected', systems: 'system', rooms: 'room', files: 'file', sites: 'site', alarms: 'alarm', changes: 'change', sheets: 'sheet',
  adresser: 'adresse', alarmer: 'alarm', bilder: 'bilde', dager: 'dag', deler: 'del', endringer: 'endring', filer: 'fil', forespørsler: 'forespørsel', følere: 'føler', ganger: 'gang', grensevarsler: 'grensevarsel',
  gruppeadresser: 'gruppeadresse', helligdager: 'helligdag', innganger: 'inngang', kalendere: 'kalender', kurver: 'kurve', leverandører: 'leverandør', linjer: 'linje', logger: 'logg', maskiner: 'maskin', objekter: 'objekt',
  områder: 'område', overstyringer: 'overstyring', registre: 'register', regler: 'regel', romregulatorer: 'romregulator', stormer: 'storm', tagger: 'tagg', telegrammer: 'telegram', varsler: 'varsel', ventiler: 'ventil', verdier: 'verdi',
  trendlogger: 'trendlogg', alarmklasser: 'alarmklasse', programmer: 'program', mapper: 'mappe', alarmregler: 'alarmregel', hendelseslogger: 'hendelseslogg', flerlogger: 'flerlogg', grupper: 'gruppe', nettverksporter: 'nettverksport', kanaler: 'kanal',
  'trend logs': 'trend log', 'notification classes': 'notification class', programs: 'program', 'structured views': 'structured view', 'event enrollments': 'event enrollment', 'event logs': 'event log', groups: 'group', averages: 'average', 'network ports': 'network port',
  adapters: 'adapter', addresses: 'address', calendars: 'calendar', characters: 'character', circuits: 'circuit', curves: 'curve', deviations: 'deviation', endings: 'ending', exceptions: 'exception', faults: 'fault', guesses: 'guess',
  histories: 'history', hits: 'hit', holidays: 'holiday', hours: 'hour', inputs: 'input', lines: 'line', minutes: 'minute', mistakes: 'mistake', names: 'name', notifications: 'notification', objects: 'object', overrides: 'override',
  parts: 'part', pictures: 'picture', ranges: 'range', registers: 'register', replies: 'reply', requests: 'request', rules: 'rule', seconds: 'second', sensors: 'sensor', suggestions: 'suggestion', tags: 'tag', telegrams: 'telegram',
  things: 'thing', times: 'time', units: 'unit', values: 'value', valves: 'valve', visits: 'visit',
  // Where more than the noun has to bend
  'nye punkter': 'nytt punkt', 'new points': 'new point', 'analoge punkter': 'analogt punkt', 'analoge innganger': 'analog inngang', 'analog points have': 'analog point has', 'andre tagger': 'annen tagg', 'other tags': 'other tag',
  'egne endringer': 'egen endring', 'leste enheter': 'lest enhet', 'måleenheter er ukjente': 'måleenhet er ukjent', 'units are unknown': 'unit is unknown', 'units were found and are': 'unit was found and is',
  'utløpte fjernet': 'utløpt fjernet', 'points were left out': 'point was left out', 'things must be checked': 'thing must be checked', 'files are made': 'file is made', 'navn ble like': 'navn ble likt et annet',
  'names came out alike': 'name came out like another', 'objekter, og ingen av dem har en verdi': 'objekt, og det har ingen verdi', 'objects, and none of them has a value': 'object, and it has no value',
  'have a class': 'has a class', 'are gone': 'is gone', 'report to it': 'reports to it', 'do not answer': 'does not answer'};
const ENTALL_RE = new RegExp(`(^|[^\\w.,:æøåÆØÅ]|>)1( |<\\/b> )(${Object.keys(ENTALL).sort((a, b) => b.length - a.length).join('|')})(?![\\wæøå])`, 'g');
const entall = (s) => (typeof s === 'string' && s.indexOf('1') >= 0 ? s.replace(ENTALL_RE, (_, foer, mellom, ord) => `${foer}1${mellom}${ENTALL[ord]}`) : s);
const T = (nb0, en0) => {
  const nb = entall(nb0), en = entall(en0);
  if (nb !== en && typeof nb === 'string' && typeof en === 'string' && T_PAR.size < 20000) {
    const a = nb.trim(), b = en.trim();
    // Words are remembered, numbers are not: «1.» for a date once made every 1 on the page into «1.»
    if (/\p{L}\p{L}/u.test(a) && /\p{L}\p{L}/u.test(b) && !T_PAR.has(a)) { T_PAR.set(a, b); if (!T_PAR_EN.has(b)) T_PAR_EN.set(b, a); }
  }
  try { return SPRAAK === 'en' ? en : nb; } catch { return nb; }
};
/* The other scripts reach T through window: a top-level const is not a property of it, so without this line
   nabe-meny.js and nabe-tilgang.js fell back to Norwegian text for good. */
window.T = T;
// Demovideoen ligger ved utgivelsen den ble laget til, ikke i pakken. Språket velges i klikket, så et bytte etter at lenken er tegnet teller.
// Somebody with no plant within reach has one on this PC (nabe-oving.js).
document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('[data-oving]'); if (a && window.nabeOving) { if (typeof closeMenus === 'function') closeMenus(); window.nabeOving.start(); } });
// The plant stands as it was some time ago (nabe-tid.js). Then nothing is read, written or kept: what is on the screen is not what is.
const iFortid = () => !!window.nabeTid && window.nabeTid.t !== null;
// The modules add to the core functions (scan, the device list, a poll) by
// name, so each one wraps whatever is there by then. Buttons call the global
// by name too (() => runScan()), so they always get the newest wrapping.
function foer(navn, fn) {
  const f = window[navn];
  window[navn] = function (...a) { fn.apply(this, a); return f.apply(this, a); };
}
function etter(navn, fn) {
  const f = window[navn];
  window[navn] = function (...a) {
    const r = f.apply(this, a);
    if (r && typeof r.then === 'function') return r.then(v => { fn.call(this, v, ...a); return v; });
    fn.call(this, r, ...a);
    return r;
  };
}
/* Flett ny HTML inn i det som står der i stedet for å bytte det ut. Det som er likt blir stående urørt (fokus, rulling,
   tegnede kurver, løpende animasjoner), og bare det som faktisk er nytt endres. Brukes når samme innhold oppdateres. */
function morfInn(el, html) {
  const mal = document.createElement('template');
  mal.innerHTML = html;
  const hopp = (x) => x.nodeType === 1 && (x.matches('.insp-val'));
  (function morf(a, b) {
    const bk = b.childNodes;
    for (let i = 0; i < bk.length; i++) {
      const x = a.childNodes[i], y = bk[i];
      if (!x) { a.appendChild(y.cloneNode(true)); continue; }
      if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName) { x.replaceWith(y.cloneNode(true)); continue; }
      if (y.nodeType !== 1) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; continue; }
      if (x.dataset.levende !== y.dataset.levende) { x.replaceWith(y.cloneNode(true)); continue; }       // it leaves nothing behind: the height of the building stood there as a hole when the building was gone
      if (x.dataset.levende) continue;                                                  // a picture that keeps itself up to date
      if (x.isEqualNode(y)) continue;                                                   // det meste er som det var, og det sjekker nettleseren fortere enn vi gjør
      for (const at of [...x.attributes]) if (!y.hasAttribute(at.name) && at.name !== 'style' && at.name !== 'class') x.removeAttribute(at.name);
      // Klassene bevegelseslaget la på underveis (gl-...) står; fjernes de, starter en annen animasjon forfra. Resten følger det nye, også
      // når det ikke har noen: ellers ble en linje i alarmlista stående med skriften til det kortet som sto på plassen før.
      const ny = [y.getAttribute('class') || '', ...[...x.classList].filter((c) => c.startsWith('gl-'))].join(' ').trim();
      if ((x.getAttribute('class') || '') !== ny) { if (ny) x.setAttribute('class', ny); else x.removeAttribute('class'); }
      for (const at of [...y.attributes]) if (at.name !== 'class' && x.getAttribute(at.name) !== at.value) x.setAttribute(at.name, at.value);
      if (x.nodeName === 'TEXTAREA' || x.nodeName === 'INPUT' || x.nodeName === 'SELECT') continue;
      if (hopp(x)) continue;
      morf(x, y);
    }
    while (a.childNodes.length > bk.length) a.lastChild.remove();
  })(el, mal.content);
}

/* Mye arbeid i små stykker: aldri mer enn et øyeblikk om gangen, så hjulet og tastene ikke må vente på det. */
async function iBiter(liste, gjor, ms = 7) {
  const ut = []; let t = performance.now();
  for (let i = 0; i < liste.length; i++) {
    ut.push(gjor(liste[i], i));
    if (performance.now() - t > ms) { await new Promise((r) => setTimeout(r)); t = performance.now(); }
  }
  return ut;
}

/* Samme svar så lenge siden tegnes: regnes ut én gang, og glemmes så snart den som spurte er ferdig med sitt. */
function enGang(f) {
  let har = false, v;
  return () => { if (!har) { v = f(); har = true; queueMicrotask(() => { har = false; v = undefined; }); } return v; };
}

/* One collator, made once. localeCompare with a locale argument builds a new
   one for every comparison - measured at 22 ms to sort 528 points, most of the
   time it took to redraw the table. */
const NORSK = new Intl.Collator('no', {numeric: true});

/* ------------------------------------------------------------------ state */
const S = {
  connected: false,
  localAddr: null,
  devices: [],
  activeDev: null,          // {address, device_instance, object_name, ...}
  points: [],               // points of activeDev
  pointIndex: new Map(),    // objid -> point
  selected: null,           // objid
  detail: null,             // properties of selected
  sort: {key: 'objid', dir: 1},
  filters: {q: '', type: '', flag: '', writable: false, diff: false, medVerdi: false},
  live: false,
  pollTimer: null,
  pollBusy: false,
  watch: [],                // [{ip, objid, name, unit, hist:[]}]
  snapshot: null,           // {"ip|objid": value}
  snapAt: null,
  bbmder: new Map(),        // address -> the other BBMDs it repeats broadcasts to, from the last scan
  readOnly: false,
  sel: new Set(),           // "ip|objid" picked for bulk actions
  selAnchor: null,          // last plainly-clicked row, for shift-range
  job: null,                // id of the running load job
  scanJob: null,            // id of a running scan job
  scanJobs: new Set(),      // every running scan job: ranges on different adapters run side by side
  kort: [],                 // adapters in use, from /api/status
  via: {},                  // device address -> adapter IP it is read through
  rowIndex: null,           // objid -> <tr>, rebuilt on render
  gsFlag: '',               // global search: filter by status flag instead of text
  cache: {},                // ip -> points, reused when revisiting a device
  notes: {},                // "ip|instans" -> {text, updated}, lagret paa serveren
  noteSync: null,           // status for deling mot fellesserveren
  noteUpstream: '',         // adressen til fellesserveren, tom paa serveren selv
  namePrefix: '',           // leading segment shared by every point name
  cacheMeta: {},            // ip -> {type_counts, total_objects}
  identity: {},             // ip -> {model-name, firmware-revision, ...}
  projectSnaps: [],         // snapshot history of the open project
};
const MAX_HIST = 40;

/* Leverandørene (VENDORS, vendorOf, levLogo) ligger i js/nabe-lev.js, som mobilsiden bruker også. */

/* Mirrors VALUE_TYPES on the server: the types that carry a live value and
   therefore make it into the table unless "alle objekttyper" is on. */
const VERDITYPER = new Set([
  'analog-input','analog-output','analog-value',
  'binary-input','binary-output','binary-value',
  'multi-state-input','multi-state-output','multi-state-value',
  'accumulator','pulse-converter','loop','integer-value','positive-integer-value','large-analog-value','lighting-output','timer','staging','command',
  'characterstring-value','date-value','time-value','datetime-value','date-pattern-value','time-pattern-value','datetime-pattern-value','bitstring-value',
  'octetstring-value','binary-lighting-output','life-safety-point','life-safety-zone','access-door','load-control','channel',
  'schedule',
]);

const TYPE_CLASS = {
  'analog-input': 't-ai', 'analog-output': 't-ao', 'analog-value': 't-av',
  'binary-input': 't-bi', 'binary-output': 't-bo', 'binary-value': 't-bv',
  'multi-state-input': 't-msi', 'multi-state-output': 't-mso', 'multi-state-value': 't-msv',
};

/* --------------------------------------------------------- persisted prefs */
const PREFS_KEY = 'nm-bacnet-prefs';
/* Innstillingene leses fra localStorage og tolkes bare én gang; de spørres om titt og ofte (bevegelseslaget hver gang noe skal animeres).
   Kopien gis ut hver gang, så den som endrer den ikke rører det som er lagret. */
let PREFS_TEKST = null, PREFS_OBJ = null;
function loadPrefs() {
  let t = null;
  try { t = localStorage.getItem(PREFS_KEY); } catch {}
  if (PREFS_OBJ === null || t !== PREFS_TEKST) {
    PREFS_TEKST = t;
    try { PREFS_OBJ = JSON.parse(t) || {}; } catch { PREFS_OBJ = {}; }
  }
  return Object.assign({}, PREFS_OBJ);
}
function savePrefs(patch) {
  const p = Object.assign(loadPrefs(), patch);
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch {}
}

/* ------------------------------------------------------------------ utils */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* Two very different failures used to look identical here.
   "Failed to fetch" is what the browser says when it cannot reach *our own*
   backend - the program on this PC has stopped, or the page is open against a
   server that is gone. Standing at a plant, that message reads as "the plant
   is unreachable", and the next hour goes into debugging a VPN that was never
   the problem.

   So the two are separated: a request that never reached the backend says so
   in those words, and raises a banner that stays up until it answers again.
   Anything the backend itself refuses keeps its own message. */
let BACKEND_NEDE = false;

/* Sender en linje tvers over hele appen. Ned naar sambandet ryker, opp naar
   det er tilbake. Kalles bare paa selve overgangen - ikke hver gang noe
   sjekker status, for da hadde den gaatt hvert fjerde sekund. */
function sambandslinje(opp) {
  if (bevegelseAv()) return;
  const lag = document.getElementById('linjelag');
  if (!lag) return;
  const el = document.createElement('div');
  el.className = 'samband ' + (opp ? 'opp' : 'ned');
  lag.appendChild(el);
  /* animationend alene er ikke nok: bytter du fane mens linja gaar, fryser
     animasjonen og hendelsen kommer aldri - og streken blir liggende over
     skjermen til sida lastes om. Tidsavbruddet rydder uansett. */
  const vekk = () => el.remove();
  el.addEventListener('animationend', vekk, {once: true});
  setTimeout(vekk, 4000);
}

/* Samler alt som skjer naar kontakten gaar eller kommer, saa de tre stedene
   som oppdager det ikke hver for seg maa huske aa gjore det samme. */
function sambandEndret(oppe) {
  if (SAMBAND_OPPE === oppe) return;
  SAMBAND_OPPE = oppe;
  document.body.classList.toggle('frakoblet', !oppe);
  sambandslinje(oppe);
}
let SAMBAND_OPPE = true;

function meldBackend(nede, detalj) {
  if (BACKEND_NEDE === nede) return;
  BACKEND_NEDE = nede;
  sambandEndret(!nede);
  const el = $('backendWarn'), kl = () => new Date((S.activeDev && (S.cacheMeta[S.activeDev.address] || {}).readAt) || Date.now()).toLocaleTimeString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO', {hour: '2-digit', minute: '2-digit'});
  if (el) {
    el.hidden = !nede;
    if (nede) el.innerHTML = T('Mistet kontakt med NABE på denne PC-en', 'Lost contact with NABE on this PC')
      + '<span class="bw-note">' + T('Dette er programmet, ikke anlegget. ', 'This is the program, not the plant. ')
      + T('Start NABE igjen, så kobler siden seg på av seg selv.', 'Start NABE again, and the page reconnects by itself.')
      + (S.points.length ? ' ' + T(`Tallene du ser, er fra ${kl()}.`, `The numbers you see are from ${kl()}.`) : '') + '</span>';
  }
  if (nede) {
    // The address indicator must stop claiming a live connection: with the
    // backend gone we have no idea what the proxy is bound to any more.
    S.connected = false;
    const c = $('conn');
    if (c) {
      c.classList.add('down');
      $('connText').textContent = 'Ikke tilkoblet';
      $('connAddr').textContent = '';
    }
    $('scanBtn').disabled = true;
    nabeTie();                                        // what he was about to say would lie on top of it
  }
  markFreshness();
}

/* The server writes some messages itself - a diagnosis, why a scan found
   nothing. Every request to it carries the page's language, so they come
   back in the same one as the rest of the screen. */
(function sprakTilServer() {
  const _fetch = window.fetch.bind(window);
  /* Et svar blir ikke sett på før alle skriptene er lest. På en treg PC kom det raske svaret inn mellom to av dem og spurte etter noe
     som først kom med det neste, og da ble lista på startsiden borte til neste runde. Spørsmålene går av gårde med en gang som før. */
  const vindu = Math.random().toString(36).slice(2, 12);               // two windows may have a plant each open
  let lest = document.readyState !== 'loading';
  const alleLest = lest ? null : new Promise((r) => document.addEventListener('DOMContentLoaded', () => { lest = true; r(); }, {once: true}));
  /* Windows cuts every connection when a VPN or a cable comes or goes, also the one to this PC, and whatever was asked just then got no
     answer although NABE is right here. What only reads is asked again; what does something is left to api() to say. */
  const hent = async (u, o) => {
    for (let n = 0; ; n++) {
      try { return await _fetch(u, o); } catch (e) {
        if (n > 1 || !o || (o.method || 'GET') !== 'GET' || (o.signal && o.signal.aborted)) throw e;
        await new Promise((r) => setTimeout(r, 250 + 450 * n));
      }
    }
  };
  const sporr = (u, o) => { const p = hent(u, o); if (lest) return p; p.catch(() => { /* tas av den som spurte */ }); return alleLest.then(() => p); };
  window.fetch = (u, o) => {
    if (typeof u === 'string' && u.startsWith('/api/')) {
      o = Object.assign({}, o);
      let sp = 'nb';
      try { sp = SPRAAK; } catch { /* before the language is set */ }
      o.headers = Object.assign({}, o.headers, {'X-Sprak': sp, 'X-Vindu': vindu});
    }
    return sporr(u, o);
  };
})();

/* What a call that failed says. Nobody waiting for it is not a reason to say nothing: a button that did nothing at all was the worst of
   the answers, so what is not caught is told here, once. While NABE itself is gone the banner says it. */
function apiFeil(tekst) { const e = new Error(tekst); e.fraApi = true; return e; }
window.addEventListener('unhandledrejection', (e) => {
  // The same for a plain fetch nobody waited for: no contact, or an answer that was no answer.
  const r = e.reason, nett = r instanceof TypeError && /fetch|network/i.test(r.message), rart = r instanceof SyntaxError && /JSON/i.test(r.message);
  if (!r || !(r.fraApi || nett || rart)) return;
  e.preventDefault();
  const m = r.fraApi ? r.message : nett ? T('Ingen kontakt med NABE på denne PC-en.', 'No contact with NABE on this PC.') : T('NABE svarte noe som ikke lar seg lese.', 'NABE answered something that cannot be read.'), naa = Date.now();
  if (BACKEND_NEDE || (apiFeil.sist === m && naa - apiFeil.t < 8000)) return;
  apiFeil.sist = m; apiFeil.t = naa; toast(m, true);
});
const I_ANLEGGET = /\/write$|\/device\/clock$|\/test\/svar$/;            // done in the plant: never a second time by itself
const EN_GANG = /\/api\/(lokal\/|mobil\/|del\/st|nyhetsbrev|oppdater|ki\/|lagre|vis-fil|velg-mappe|apne-mappe|webside|stotte|opptak\/|sim\/|regler\/|reconnect|port$|start$|stop$|scan$|\w+\/(scan|serial|utforsk|les-alle|routing)|nabo\/bog\/lag$)/;
/* Which device it is, sent along with everything that is asked of the plant by address. Many plants use the same private addresses, and with
   another VPN up it is another device that answers: then the server writes nothing, and hands over no values. */
const instansFor = (adr) => { const d = S.devices.find((x) => x.address === adr); return d && (!d.protocol || d.protocol === 'bacnet') && Number.isInteger(d.device_instance) ? d.device_instance : undefined; };
function medEnhet(path, body) {
  if (!body) return body;
  if (path === '/api/poll' && body.targets && !body.instans) return {...body, instans: Object.fromEntries(Object.keys(body.targets).map((a) => [a, instansFor(a)]).filter((x) => x[1] !== undefined))};
  return I_ANLEGGET.test(path) && body.address && body.instans === undefined ? {...body, instans: instansFor(body.address)} : body;
}

async function api(path, body) {
  body = medEnhet(path, body);
  if (I_ANLEGGET.test(path) && iFortid()) throw apiFeil(T('Fortiden kan ses, ikke endres. Gå tilbake til nå først.', 'The past can be seen, not changed. Go back to now first.'));
  const send = () => fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body || {})});
  const borte = () => { meldBackend(true); return apiFeil(T('Ingen kontakt med NABE på denne PC-en. Er programmet lukket?', 'No contact with NABE on this PC. Has the program been closed?')); };
  let res;
  try { res = await send(); } catch (e) {
    // Gone, or only cut off for a moment by a VPN that came up? NABE is asked before it is said to be gone.
    if (!await fetch('/api/status', {cache: 'no-store'}).then((r) => r.ok, () => false)) throw borte();
    if (I_ANLEGGET.test(path)) throw apiFeil(T('Nettverket på PC-en skiftet akkurat da, så det er usikkert om det kom fram. Les verdien før du prøver igjen.', 'The network on this PC changed just then, so it is not certain that it got through. Read the value before you try again.'));
    if (EN_GANG.test(path)) throw apiFeil(T('Nettverket på PC-en skiftet akkurat da. Prøv igjen.', 'The network on this PC changed just then. Try again.'));
    try { res = await send(); } catch { throw borte(); }
  }
  meldBackend(false);
  if (!res.ok) {
    // The backend answered, so it is alive - this is a real error from it.
    let detalj = '';
    try { const j = await res.json(); detalj = j.error || j.detail || ''; } catch {}
    throw apiFeil(typeof detalj === 'string' && detalj ? detalj : T(`Serveren svarte ${res.status}`, `The server answered ${res.status}`));
  }
  try {
    return await res.json();
  } catch (e) {
    throw apiFeil(T('Uventet svar fra serveren (ikke JSON)', 'Unexpected answer from the server (not JSON)'));
  }
}

/* For what is told as done afterwards. The server can answer nicely that it could not: then nothing after this runs, and the reason is
   told by the one who tells of failed calls. Whoever wants to say something of their own about it uses api() and looks at the status. */
async function apiOk(path, body) {
  const r = await api(path, body);
  if (r && r.status === 'error') throw apiFeil(r.error || T('NABE fikk det ikke til.', 'NABE could not do it.'));
  return r;
}
/* The same with GET for what is only fetched, and with the answer of the server as it is, also when it is an error. */
async function apiSvar(path, body) {
  let res;
  try { res = await fetch(path, body === undefined ? {cache: 'no-store'} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}); }
  catch { throw apiFeil(T('Ingen kontakt med NABE på denne PC-en.', 'No contact with NABE on this PC.')); }
  const j = await res.json().catch(() => null);
  if (!j || (!res.ok && !j.status)) return {status: 'error', error: (j && (j.error || (typeof j.detail === 'string' && j.detail))) || T(`Serveren svarte ${res.status}`, `The server answered ${res.status}`)};
  return j;
}
/* Is this still the point, on this device, that is open? Every device has an analog-value 1, so the number alone does not tell. */
const staarPaa = (adr, objid) => !!S.activeDev && S.activeDev.address === adr && (objid === undefined || S.selected === objid);

/* The page's idea of being connected can go stale without anything failing:
   the backend restarts - autostart, a crash, a service restart - and comes
   back unbound, while the page still shows the old address. Nothing notices
   until the next scan fails with "not connected", which reads as a
   problem with the plant.
   
   So the binding is checked on a slow timer and restored if it was lost.
   Only when we believed we were connected: an unbound backend the user has
   not connected yet is not something to fix behind their back. */
setInterval(async () => {
  if (BACKEND_NEDE || S.job || S.scanJob || !S.connected) return;
  try {
    const d = await (await fetch('/api/status', {cache: 'no-store'})).json();
    settLesemodus(d.lesemodus);
    if (d.running) {
      // An adapter may have been opened since the page last looked.
      const sig = JSON.stringify(d.kort || []) + JSON.stringify(d.via || {}) + JSON.stringify(d.sim || {});
      if (sig !== S._kortSig) {
        S._kortSig = sig;
        await refreshStatus();
        renderDevices();
        if (S.activeDev) renderCtx();
      }
    }
    if (!d.running) {
      const kort = S.localAddr || $('localAddr').value;
      await connectTo(kort, {quiet: true});
      if (S.connected) { sambandEndret(true); toast('Forbindelsen ble gjenopprettet: sender fra ' + S.localAddr); }
      else { S.connected = false; sambandEndret(false); await refreshStatus(); }
    }
  } catch { /* haandteres av backend-vakten under */ }
}, 20000);

/* Polls quietly while the backend is down so the banner clears itself the
   moment it comes back, without the user having to reload. */
setInterval(async () => {
  if (!BACKEND_NEDE) return;
  try {
    const r = await fetch('/api/status', {cache: 'no-store'});
    if (r.ok) {
      meldBackend(false);
      await refreshStatus();
      // The restarted backend has no network card bound yet, so pick up the
      // one that was in use. Without this the page recovers but still says
      // "Ikke tilkoblet" until the user works out that they must choose it
      // again - which is exactly the kind of small stall this whole banner
      // exists to prevent.
      if (!S.connected) await connectTo($('localAddr').value, {quiet: true});
      toast(S.connected ? 'Kontakt gjenopprettet: sender fra ' + S.localAddr
                        : 'Kontakt gjenopprettet: velg nettverkskort');
    }
  } catch { /* fortsatt nede */ }
}, 4000);

let toastTimer;
/* A question in NABE's own clothes instead of the browser's grey box. One
   function for both kinds: without `standard` it is yes or no and resolves to
   true or false, with it there is a field and it resolves to the text, or null
   when cancelled. Enter answers yes, Escape and a click outside answer no.
   Keys are held here while it is open, so no shortcut fires behind it. */
/* Dialogen har tre former, etter hva den spør om:
   - Skriv og frigi viser det som faktisk skjer: hva punktet står på nå, hva det blir, hvilken prioritet
     og hvor lenge. Det er hele beslutningen, så det er det som står først.
   - Spørsmål med et felt er en liten skjemadialog.
   - Alt annet er en kort tekst, der første linje er overskriften.
   Linjen nederst er NABE (eller NABO) som kommenterer det du er i ferd med å gjøre. Den følger humornivået
   og er borte på «stille». Resten av dialogen er den samme uansett. */
const DLG_IKON = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const DLG_GLYPH = {
  skriv: DLG_IKON('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  frigi: DLG_IKON('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.6-2"/>'),
  slett: DLG_IKON('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>'),
  sporsmaal: DLG_IKON('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.7-2.5 2-2.5 4"/><path d="M12 17h.01"/>'),
};

function dlgKortHtml(k) {
  const chip = (t) => `<span class="dlg-chip">${esc(t)}.</span> `;
  const enhet = k.enhet ? ' ' + esc(k.enhet) : '';
  const prio = chip(k.prio === null || k.prio === undefined ? T('Uten prioritet', 'No priority') : T('Prioritet ', 'Priority ') + k.prio);
  // En egenskap har ingen prioritet og ingen overstyring: bare før og etter.
  if (k.art === 'skriv' && k.egenskap) {
    return `<div class="dlg-diff"><div><span class="dlg-merke">${T('Nå', 'Now')}</span><b>${esc(k.naa)}${enhet}</b></div>
      <span class="dlg-pil" aria-hidden="true">→</span>
      <div class="dlg-ny"><span class="dlg-merke">${T('Ny', 'New')}</span><b>${esc(k.ny)}${enhet}</b></div></div>`;
  }
  if (k.art === 'skriv') {
    return `<div class="dlg-diff"><div><span class="dlg-merke">${T('Nå', 'Now')}</span><b>${esc(k.naa)}${enhet}</b></div>
      <span class="dlg-pil" aria-hidden="true">→</span>
      <div class="dlg-ny"><span class="dlg-merke">${T('Ny', 'New')}</span><b>${esc(k.ny)}${enhet}</b></div></div>
      ${k.maater ? `<div class="seg dlg-maate" role="group" aria-label="${T('Hvor lenge', 'For how long')}">${k.maater.map((m, i) => `<button type="button" data-maate="${i}" aria-pressed="${i === k.valgt}">${esc(m.navn)}</button>`).join('')}</div>` : ''}
      <div class="dlg-chips">${k.maater ? esc(k.maater[k.valgt].tekst) : k.varig ? esc(k.varig) : prio}${k.maater || k.varig ? '' : chip(k.auto ? T('Slippes automatisk etter ' + k.auto + ' min', 'Released automatically after ' + k.auto + ' min') : (k.prio === null || k.prio === undefined) ? T('Vanlig endring', 'Plain change') : T('Blir stående til du frigir den', 'Stays until you release it'))}${k.virker ? chip(k.virker) : ''}</div>`;
  }
  if (k.art === 'frigi') {
    return `<div class="dlg-diff"><div><span class="dlg-merke">${T('Nå', 'Now')}</span><b>${esc(k.naa)}${enhet}</b></div>
      <span class="dlg-pil" aria-hidden="true">→</span>
      <div class="dlg-ny"><span class="dlg-merke">${T('Etterpå', 'Afterwards')}</span>${k.etter ? `<b>${esc(k.etter.v)}</b>` : `<b class="dlg-tekstverdi">${T('Anleggets eget', 'The plant’s own')}</b>`}</div></div>
      <div class="dlg-chips">${k.etter ? chip(k.etter.hvem) : prio}</div>`;
  }
  return '';
}

const HOLD_SKRIV_MS = 900;
function nabeDialog(tekst, o = {}) {
  return new Promise(losning => {
    const harFelt = o.standard !== undefined;
    const kort = o.kort || null;
    const lag = document.createElement('div');
    lag.className = 'gs-overlay dlg-lag';
    lag.setAttribute('role', 'alertdialog');
    lag.setAttribute('aria-modal', 'true');
    // Uten kort er første linje overskriften og resten brødtekst.
    const linjer = String(tekst).split(String.fromCharCode(10));
    const tittel = kort ? (o.tittel || '') : (linjer.length > 2 && linjer[0].trim() && linjer[0].length <= 90 ? linjer[0].trim() : '');
    const broed = kort ? (o.broed || '') : (tittel ? linjer.slice(1).join(String.fromCharCode(10)).replace(/^\s+/, '') : String(tekst));
    const art = kort ? kort.art : (o.art || (/^(Skriv verdi|Write value)/i.test(linjer[0]) ? 'skriv' : /^(Frigi|Release)/i.test(linjer[0]) ? 'frigi'
      : /(slett|delete|fjern|remove)/i.test(linjer[0]) ? 'slett' : ''));
    // En kommentar fra NABE eller NABO, bare når det passer med humornivået.
    let sno = null;
    try {
      const niva = (window.nabeSyn && nabeSyn.humorNiva && nabeSyn.humorNiva()) || 'normal';
      const nokkel = 'popup' + art.charAt(0).toUpperCase() + art.slice(1);
      if (art && !harFelt && niva !== 'stille' && window.nabeDialoger && typeof DIA_INNHOLD !== 'undefined' && DIA_INNHOLD[nokkel]
          && Math.random() < (niva === 'kaos' ? 1 : 0.7)) {
        const e = nabeDialoger.velg(nokkel, {});
        if (e && !Array.isArray(e)) sno = nabeDialoger.linje(e);
      }
    } catch { /* en kommentar er aldri verdt en feil */ }
    // Alt som går til anlegget må holdes inne: et dobbeltklikk eller en Enter for mye skal ikke kunne skrive.
    const hold = !!(kort || o.hold);
    const okTekst = hold ? (art === 'frigi' ? T('Hold for å frigi', 'Hold to release') : T('Hold for å skrive', 'Hold to write'))
      : o.ok || (art === 'skriv' ? T('Skriv', 'Write') : art === 'frigi' ? T('Frigi', 'Release') : 'OK');
    const ansikt = sno ? (sno.hvem === 'nabo' ? (typeof NABO_SVG !== 'undefined' ? NABO_SVG : '') : (typeof NABE_SVG !== 'undefined' ? NABE_SVG : '')) : '';
    lag.innerHTML = `<div class="gs-modal dlg-modal${art ? ' dlg-' + art : ''}">
      ${kort ? `<div class="dlg-topp"><span class="dlg-glyph">${DLG_GLYPH[art] || ''}</span><div class="dlg-titler"><div class="dlg-tittel"></div><div class="dlg-under"></div></div></div>${dlgKortHtml(kort)}`
        : (tittel ? `<div class="dlg-topp"><span class="dlg-glyph">${DLG_GLYPH[art] || (harFelt ? DLG_GLYPH.sporsmaal : '')}</span><div class="dlg-titler"><div class="dlg-tittel"></div></div></div>` : '')}
      <div class="dlg-tekst"></div>${harFelt ? '<input class="field dlg-felt" type="text" autocomplete="off" spellcheck="false">' : ''}
      ${kort && kort.advarsel ? '<div class="dlg-advarsel"><span aria-hidden="true">!</span><span class="dlg-advarsel-tekst"></span></div>' : ''}
      ${sno ? `<div class="dlg-sno${sno.hvem === 'nabo' ? ' nabo' : ''}"><span class="dlg-ansikt">${String(ansikt).replace(/width="\d+" height="\d+"/, 'width="20" height="20"')}</span><span class="dlg-sno-tekst"></span></div>` : ''}
      <div class="op-knapper"><button type="button" class="btn" data-d="nei">${esc(o.avbryt || T('Avbryt', 'Cancel'))}</button>
      <button type="button" class="btn primary${hold ? ' dlg-hold' : ''}" data-d="ja"><span>${esc(okTekst)}</span></button></div></div>`;
    lag.querySelector('.dlg-tekst').textContent = broed;
    const tEl = lag.querySelector('.dlg-tittel');
    if (tEl) tEl.textContent = tittel;
    const uEl = lag.querySelector('.dlg-under');
    if (uEl && kort) uEl.textContent = [kort.navn, kort.adresse].filter(Boolean).join(', ');
    const aEl = lag.querySelector('.dlg-advarsel-tekst');
    if (aEl) aEl.textContent = kort.advarsel;
    const sEl = lag.querySelector('.dlg-sno-tekst');
    if (sEl) sEl.textContent = (sno.hvem === 'nabo' ? '$ ' : '') + T(sno.nb, sno.en);
    const felt = lag.querySelector('.dlg-felt');
    if (felt) felt.value = o.standard || '';
    const forrige = document.activeElement;
    let holdTid = null;
    const ja = () => lag.querySelector('[data-d="ja"]');
    const slipp = () => { if (holdTid === null) return; clearTimeout(holdTid); holdTid = null; ja().classList.remove('holdes'); };
    const begynn = () => {
      if (holdTid !== null) return;
      ja().classList.add('holdes');
      holdTid = setTimeout(() => { holdTid = null; ferdig(true); }, HOLD_SKRIV_MS);
    };
    const ferdig = (ja) => {
      clearTimeout(holdTid); holdTid = null;
      document.removeEventListener('keydown', tast, true);
      document.removeEventListener('keyup', slipp, true);
      window.removeEventListener('blur', slipp);
      lag.remove();
      try { if (forrige && forrige.focus) forrige.focus(); } catch {}
      losning(harFelt ? (ja ? felt.value : null) : !!ja);
    };
    const tast = (e) => {
      if (e.key === 'Tab') return;
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); ferdig(false); }
      else if (kort && kort.maater && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); if (holdTid === null) velgMaate(e.key === 'ArrowRight' ? 1 : 0); }
      else if (e.key === 'Enter' || (hold && e.key === ' ')) {
        e.preventDefault();
        if (e.target.dataset?.maate) velgMaate(+e.target.dataset.maate);
        else if (e.target.dataset?.d === 'nei') ferdig(false);
        else if (!hold) ferdig(true);
        // En tast som allerede lå nede da dialogen kom opp, teller ikke.
        else if (!e.repeat) begynn();
      }
    };
    document.addEventListener('keydown', tast, true);
    // For how long: chosen in the question itself, where the answer to it is what decides.
    const velgMaate = (i) => {
      if (!kort || !kort.maater || !kort.maater[i]) return; kort.valgt = i;
      for (const b of lag.querySelectorAll('[data-maate]')) b.setAttribute('aria-pressed', String(+b.dataset.maate === i));
      lag.querySelector('.dlg-chips').textContent = kort.maater[i].tekst; lag.querySelector('.dlg-tittel').textContent = kort.maater[i].tittel;
    };
    lag.addEventListener('click', (e) => {
      const m = e.target.closest('[data-maate]'); if (m) { velgMaate(+m.dataset.maate); return; }
      const b = e.target.closest('[data-d]');
      if (b) { if (!hold || b.dataset.d !== 'ja') ferdig(b.dataset.d === 'ja'); }
      else if (e.target === lag) ferdig(false);
    });
    if (hold) {
      document.addEventListener('keyup', slipp, true);
      window.addEventListener('blur', slipp);
      const b = lag.querySelector('[data-d="ja"]');
      b.addEventListener('pointerdown', (e) => { if (e.button === 0) begynn(); });
      for (const h of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(h, slipp);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    document.body.append(lag);
    (felt || lag.querySelector('[data-d="ja"]')).focus();
    if (felt) felt.select();
  });
}
const nabeBekreft = (tekst, o) => nabeDialog(tekst, o);
const nabeSpor = (tekst, standard, ok) => nabeDialog(tekst, {standard: standard || '', ok});

/* A setting with more than two answers opens a list of them. It used to step
   to the next one on every click, which meant clicking through "2 t" and "av"
   to get from 30 minutes to 15, and never seeing what there was to choose
   from. `valg` is [[value, label], ...]; `velg` gets the value picked. */
function aapneValg(anker, valg, naa, velg) {
  document.querySelectorAll('.valg-pop').forEach(e => e.remove());
  const pop = document.createElement('div');
  pop.className = 'menu-pop valg-pop';
  pop.setAttribute('role', 'listbox');
  pop.innerHTML = valg.map(([v, navn], i) => `<button type="button" class="menu-item${v === naa ? ' sel' : ''}" role="option" aria-selected="${v === naa}" data-i="${i}">
    <span class="valg-hake" aria-hidden="true">${v === naa ? '✓' : ''}</span>${esc(navn)}</button>`).join('');
  document.body.append(pop);
  const r = (anker.querySelector('.menu-state') || anker).getBoundingClientRect();
  pop.style.minWidth = Math.max(150, Math.round(r.width)) + 'px';
  const h = pop.offsetHeight, b = pop.offsetWidth;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - b - 8, Math.round(r.right - b))) + 'px';
  pop.style.top = (r.bottom + 6 + h > window.innerHeight - 8 ? Math.max(8, Math.round(r.top - h - 6)) : Math.round(r.bottom + 6)) + 'px';
  const lukk = () => { (window.nabeGlatt && window.nabeGlatt.ut ? window.nabeGlatt.ut(pop) : pop.remove()); document.removeEventListener('mousedown', ute, true); document.removeEventListener('keydown', tast, true); try { anker.focus(); } catch {} };
  const ute = (e) => { if (!pop.contains(e.target)) lukk(); };
  const knapper = [...pop.querySelectorAll('button')];
  const tast = (e) => {
    const i = knapper.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); lukk(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); knapper[(i + 1) % knapper.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); knapper[(i - 1 + knapper.length) % knapper.length].focus(); }
  };
  pop.addEventListener('click', (e) => {
    const k = e.target.closest('[data-i]');
    if (!k) return;
    const v = valg[+k.dataset.i][0];
    lukk();
    if (v !== naa) velg(v);
  });
  setTimeout(() => { document.addEventListener('mousedown', ute, true); document.addEventListener('keydown', tast, true); }, 0);
  (pop.querySelector('.sel') || knapper[0]).focus();
}

/* vei: one way back, {ord, gjor}, offered for as long as the message stands. Ctrl+Z takes it too. */
let TOAST_VEI = null;
const tilbakeVei = () => { const v = TOAST_VEI; if (!v) return false; TOAST_VEI = null; clearTimeout(toastTimer); document.querySelector('.toast')?.remove(); v.gjor(); return true; };
// A button that opens a file is a label, and a label hears neither Enter nor the space bar by itself.
window.addEventListener('keydown', (e) => {
  if ((e.key !== 'Enter' && e.key !== ' ') || !(e.target instanceof HTMLLabelElement)) return;
  const fil = e.target.querySelector('input[type="file"]'); if (!fil) return;
  e.preventDefault(); e.stopPropagation(); if (!e.repeat) fil.click();
}, true);
document.addEventListener('keydown', (e) => { if (TOAST_VEI && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')) { e.preventDefault(); tilbakeVei(); } });
function toast(msg, isErr, vei) {
  let el = document.querySelector('.toast');
  if (el && el.hasAttribute('aria-hidden')) { el.remove(); el = null; }        // on its way out: the next one is a new one
  if (!el) {
    el = document.createElement('div');
    // Announced to screen readers: a toast that says "12 punkter frigitt" is
    // the confirmation that the write happened, and it was silent before.
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.className = 'toast' + (isErr ? ' err' : '') + (vei ? ' med-vei' : '');
  el.textContent = msg;
  TOAST_VEI = vei || null;
  if (vei) { const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-vei'; b.textContent = vei.ord || T('Angre', 'Undo'); b.title = 'Ctrl+Z'; b.onclick = tilbakeVei; el.append(b); }
  // Above the bar for what is picked, never on top of it.
  const bar = ['selBar', 'naboMarkert', 'naboLike'].map(id => $(id)).find(b => b && !b.hidden && b.getClientRects().length);
  el.style.bottom = bar ? `${Math.round(innerHeight - bar.getBoundingClientRect().top + 12)}px` : '';
  const gaa = () => { clearTimeout(toastTimer); toastTimer = setTimeout(() => { TOAST_VEI = null; if (window.nabeGlatt) window.nabeGlatt.ut(el); else el.remove(); }, vei ? 8000 : 3200); };
  // It does not go while the pointer is on its way to the button.
  el.onmouseenter = vei ? () => clearTimeout(toastTimer) : null; el.onmouseleave = vei ? gaa : null;
  gaa();
}
/* ny: en funksjon som tegner samme melding på nytt. Den brukes når språket byttes, så ikke halve linjen blir stående på det gamle språket. */
let STATUS_NY = null;
const status = (m, ny) => { $('sbMsg').textContent = m || ''; STATUS_NY = ny || null; };
/* The line at the foot is the last one in the queue for room. With room for two letters of it there is nothing to read, and it stands back. */
new ResizeObserver(() => { const e = $('sbMsg'); e.classList.toggle('trang', e.scrollWidth > e.clientWidth + 2 && e.clientWidth < 120); }).observe($('sbMsg'));

/* Numbers are shown and read in one place. Shown: the comma in Norwegian and the point in English, a real minus, and no more
   decimals than the size of the number makes room for. Read: 21,5 and 21.5 are the same number, and anything that is not
   a number all the way through is not one. parseFloat stopped at the comma, so 21,5 was written to the plant as 21. */
function visTall(v, des) {
  if (typeof v !== 'number' || !isFinite(v)) return String(v ?? '');
  const a = Math.abs(v);
  if (a >= 1e13) {                                                     // the largest number a controller can say, and it says it when it has nothing: 3,4·10³⁸
    const [m, e] = v.toExponential(1).split('e'), opp = [...String(+e)].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c]).join('');
    return `${(SPRAAK === 'en' ? m : m.replace('.', ',')).replace(/^-/, '\u2212')}·10${opp}`;
  }
  const n = des ?? (a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.001 || a < 1e-5 ? 3 : Math.ceil(-Math.log10(a)) + 1);       // a trickle of 0.00012 is not nothing
  const s = des === undefined ? Number(v.toFixed(n)).toString() : v.toFixed(n);
  return (SPRAAK === 'en' ? s : s.replace('.', ',')).replace(/^-(?=0([.,]0*)?$)/, '').replace(/^-/, '\u2212');
}
/* A number as it came, only with the decimal sign of the language. */
const medKomma = (v) => (SPRAAK === 'en' ? String(v) : String(v).replace('.', ','));
/* Long numbers in groups of three, the way they stand in the drawing. The gap is only drawn: what is marked and copied is the number itself. */
/* The time on the wall, in files and in their names. toISOString is UTC: what was saved at half past midnight got yesterday's date, and the times inside
   were an hour off, two in summer. */
const veggtid = (d = new Date()) => new Date(+d - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' ');
const dagNaa = (d) => veggtid(d).slice(0, 10);
// A number in a file for Excel. With a full stop in it a Norwegian Excel reads 21.5 as the 21st of May.
const filTall = (v) => (typeof v !== 'number' || !isFinite(v) ? String(v ?? '') : SPRAAK === 'en' ? String(Number(v.toFixed(6))) : String(Number(v.toFixed(6))).replace('.', ','));
/* A mark like -RT401 or =360.001-RT401 is a sum to Excel: the name of the point was shown as 0. Said as ="-RT401" it stands as it is. */
/* A list from a file. Excel writes its plain CSV in the old Windows letters and its "Unicode text" in two bytes a letter, and both came in with broken æøå. */
async function lesTekstfil(fil) {
  const buf = await fil.arrayBuffer(), b = new Uint8Array(buf);
  if ((b[0] === 255 && b[1] === 254) || (b[0] === 254 && b[1] === 255)) return new TextDecoder(b[0] === 255 ? 'utf-16le' : 'utf-16be').decode(buf).replace(/^\uFEFF/, '');
  try { return new TextDecoder('utf-8', {fatal: true}).decode(buf).replace(/^\uFEFF/, ''); } catch { return new TextDecoder('windows-1252').decode(buf); }
}
const filNavn = (x) => { const s = String(x ?? ''); return /^[=+@-](?![\d\s.,]*$)/.test(s) && s.length < 250 ? `="${s.replace(/"/g, '""')}"` : s; };
const filCelle = (x) => `"${filNavn(x).replace(/"/g, '""')}"`;
/* The cells of one line somebody has made, in Excel or by hand: a separator inside quotes is not one, and ="-RT401" is -RT401. */
function csvCeller(linje, skille = ';') {
  const ut = []; let s = '', q = false;
  for (let i = 0; i < linje.length; i++) {
    const c = linje[i];
    if (q) { if (c !== '"') s += c; else if (linje[i + 1] === '"') { s += c; i++; } else q = false; }
    else if (c === '"' && !s.trim()) { s = ''; q = true; }
    else if (c === skille) { ut.push(s); s = ''; } else s += c;
  }
  return [...ut, s].map((c) => c.trim().replace(/^="(.*)"$/, (m, x) => x.replace(/""/g, '"')).trim());
}
const tusen = (s) => s.replace(/^([−-]?)(\d{5,})(?!\d)/, (m, f, d) => f + d.replace(/\B(?=(\d{3})+$)/g, '<i class="tus"></i>'));
// A value as it is said, not as it is stored: a temperature always with one decimal, so that 21,0 stands beside 22,5.
const tallMed = (v, u) => (typeof v === 'number' && isFinite(v) && /^(°C|°F|K)$/.test(u || '') ? visTall(v, 1) : fmtVal(typeof v === 'number' && Math.abs(v) >= .01 ? Math.round(v * 100) / 100 : v).t);
/* Det minste og det største i en serie. Math.min(...serie) legger hele serien på stabelen, og en trendlogg på et par hundre tusen
   målinger får ikke plass der: da krasjet kurven i stedet for å bli tegnet. */
function minMaks(l) {
  let a = Infinity, b = -Infinity;
  for (const v of l) { if (v < a) a = v; if (v > b) b = v; }
  return [a, b];
}
function lesTall(s) {
  const t = String(s ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(/\u2212/g, '-').replace(',', '.');
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? Number(t) : NaN;
}

function fmtVal(v) {
  if (v === null || v === undefined) return {t: '–', c: 'val-null'};
  if (typeof v === 'number') return {t: visTall(v), c: v === 0 ? 'val-zero' : 'val-num'};
  if (v === 'active') return {t: 'active', c: 'val-on'};
  if (v === 'inactive') return {t: 'inactive', c: 'val-off'};
  if (v === true || v === false) return {t: v ? T('på', 'on') : T('av', 'off'), c: v ? 'val-on' : 'val-off'};
  // Et sammensatt svar (en liste, et par) vises som det er. «[object Object]» sier ingen noe.
  return {t: typeof v === 'object' ? JSON.stringify(v).slice(0, 200) : String(v), c: 'val-str'};
}
/* The words of BACnet are kept for BACnet. A coil, a group address and a flag in a telegram are on or off, yes or no. */
function verdiTekst(p) {
  if (p && (p.modbus || p.knx || p.mbus) && (p.value === 'active' || p.value === 'inactive')) return p.mbus ? (p.value === 'active' ? T('ja', 'yes') : T('nei', 'no')) : (p.value === 'active' ? T('på', 'on') : T('av', 'off'));
  return p && p.value && typeof p.value === 'object' ? '–' : fmtVal(p.value).t;                       // a group's value is a list of others
}
/* One family of small line icons for the tools of the table and the side pane: the ink of the text around them, 24 grid. */
const STREK = {
  kopi: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.500 8.500V6A2.500 2.500 0 0 0 13 3.500H6A2.500 2.500 0 0 0 3.500 6v7A2.500 2.500 0 0 0 6 15.500h2.500"/>',
  penn: '<path d="M4 20l1.200-4.400L16.600 4.200a2.100 2.100 0 0 1 3 3L8.200 18.700z"/>',
  stor: '<path d="M14 4h6v6M10 20H4v-6M20 4l-6.500 6.500M4 20l6.500-6.500"/>',
  stjerne: '<g transform="rotate(40 12 12)"><path d="M9.600 4.600h4.800M10.400 4.600l-.5 5.600-2.600 3.200h9.400l-2.600-3.200-.5-5.600M12 13.400v6.200"/></g>',
  frigi: '<rect x="4.500" y="10.500" width="15" height="10" rx="2.500"/><path d="M8 10.500V7.500a4 4 0 0 1 7.700-1.500"/>',
  lukk: '<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>',
  paanytt: '<path d="M19.500 12a7.500 7.500 0 1 1-2.300-5.400M17.500 3v4h-4"/>',
  ned: '<path d="M12 4v11.500M7.500 11l4.500 4.500 4.500-4.500M5 20h14"/>',
  tilbake: '<path d="M4.500 12a7.500 7.500 0 1 0 2.300-5.400M6.500 3v4h4M12 8v4.300l3 1.800"/>',
  notat: '<path d="M5 4.500h14V14l-5.500 5.500H5zM13.500 19.500V14H19M8.500 9h7"/>',
  trinn: '<path d="M4 18h4.500v-5H13V8h4.500V4"/>',
  mappe: '<path d="M3.500 7.500a2 2 0 0 1 2-2h4l2 2.500h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  blokk: '<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M4 10h16M8 14.500h3.500"/>',
  enhet: '<rect x="5" y="3.500" width="14" height="17" rx="2.500"/><path d="M8.500 8h7M8.500 11.500h7M9 17h.01M12 17h.01"/>',
  punkt: '<circle cx="12" cy="12" r="3.500"/><path d="M3.500 12h5M15.500 12h5"/>',
  bilde: '<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><path d="M3.500 15l4.500-4 4 3.500 3-2.500 5.500 4.500"/>',
  gaa: '<path d="M13 4.500h6.500V11M19.500 4.500L11 13M9.500 5.500h-3a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/>',
  klipp: '<circle cx="6.500" cy="17" r="2.700"/><circle cx="17.500" cy="17" r="2.700"/><path d="M8 14.700L16.500 4M16 14.700L7.500 4"/>',
  lim: '<rect x="5" y="5.500" width="14" height="15" rx="2.500"/><path d="M9 5.500a3 3 0 0 1 6 0v1.500H9zM8.500 12h7M8.500 15.500h5"/>',
  dobbel: '<rect x="8.500" y="8.500" width="12" height="12" rx="2.500"/><path d="M15.500 8.500V6A2.500 2.500 0 0 0 13 3.500H6A2.500 2.500 0 0 0 3.500 6v7A2.500 2.500 0 0 0 6 15.500h2.500M14.500 11.800v5.400M11.800 14.500h5.400"/>',
  foran: '<rect x="4" y="4" width="11" height="11" rx="2"/><path d="M18 9.500h.5a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V18"/>',
  bak: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M6 14.500h-.5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2V6"/>',
  slett: '<path d="M4.500 6.500h15M9.500 6.500v-2h5v2M6.500 6.500l.8 13h9.400l.8-13M10.300 10.500v5.500M13.700 10.500v5.500"/>',
  tilbake2: '<path d="M14.500 5.500L8 12l6.500 6.500"/>', fram: '<path d="M9.500 5.500L16 12l-6.500 6.500"/>',
  kolonner: '<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><path d="M9.200 5v14M14.800 5v14"/>',
};
const strek = (n) => `<svg class="strek" viewBox="0 0 24 24" aria-hidden="true">${STREK[n]}</svg>`;
/* What stands in the value column. A state is read as the device names it, with its number quiet beside it: the number is what is
   written back, and what tells which way round the contact is. A measured value comes first, and what is said about it after. */
const ORDTYPE = /^(date|time|characterstring|bitstring|octetstring|life-safety|access-door|binary-lighting|load-control)/;
function verdiCelle(p) {
  if (p.unread) return p.venter ? '…' : '?';
  const bin = p.value === 'active' ? 1 : p.value === 'inactive' ? 0 : null;
  const tilst = stateTextFor(p) || (bin !== null && !(p.modbus || p.knx || p.mbus) ? (bin ? T('på', 'on') : T('av', 'off')) : '');
  if (tilst && (ORDTYPE.test(p.type) || window.nabeTolk.statuspunkt(p))) return `<span class="st-txt">${esc(tilst)}</span>`;
  if (tilst) return `<span class="st-tall">${bin ?? esc(String(p.value))}</span><span class="st-txt">${esc(tilst)}</span>`;
  const tom = window.nabeTolk.kanalOrd(p); if (tom) return `<span class="st-mer kl-tom">${esc(tom)}</span>`;
  const mer = schedTekst(p) || tvungetTekst(p);
  return (typeof p.value === 'number' ? tusen(esc(verdiTekst(p))) : esc(verdiTekst(p))) + (mer ? `<span class="st-mer">${esc(mer)}</span>` : '');
}
/* The same in one piece of text, for the lists outside the table. */
function verdiOrd(p) {
  if (p.unread) return '?';
  const bin = p.value === 'active' ? 1 : p.value === 'inactive' ? 0 : null, tom = window.nabeTolk.kanalOrd(p); if (tom) return tom;
  return stateTextFor(p) || (bin !== null && !(p.modbus || p.knx || p.mbus) ? (bin ? T('på', 'on') : T('av', 'off')) : verdiTekst(p) + (p.unit_symbol ? ' ' + p.unit_symbol : ''));
}
/* The first letters, but where two of them would be called the same: a text and a counter are not both CV. */
const TYPE_KODE = {'accumulator': 'ACC', 'averaging': 'AVG', 'loop': 'LP', 'timer': 'TMR', 'bitstring-value': 'BSV', 'characterstring-value': 'CSV', 'octetstring-value': 'OSV', 'datetime-value': 'DTV',
  'datetime-pattern-value': 'DTPV', 'channel': 'CH', 'staging': 'STG', 'command': 'CMD', 'calendar': 'CAL', 'file': 'FIL', 'program': 'PRG', 'device': 'DEV'};
const shortType = t => TYPE_KODE[t] || (t || '').split('-').map(p => p[0]).join('').toUpperCase();
const wkey = (ip, objid) => ip + '|' + objid;

/* Ranges you have actually scanned become suggestions next time — engineers
   revisit the same buildings and retyping the CIDR every visit is pure
   friction. */
function rememberRange(range) {
  // The simulator is not a place to come back to: its addresses answer only while it runs.
  if (!range || (S.sim && S.sim.kjorer && range === S.sim.omrade)) return;
  const list = (loadPrefs().ranges || []).filter(r => r !== range);
  list.unshift(range);
  savePrefs({ranges: list.slice(0, 8)});
  renderRangeSuggestions();
}

// The field had two list attributes and only the first counts, so these
// recent ranges never showed. They now share the site list's datalist.
function renderRangeSuggestions() {
  if (typeof fyllOmradeliste === 'function') fyllOmradeliste();
}

/* -------------------------------------------------------------- splitters */
const PANE_DEFAULT = {devices: 300, side: 400};
const PANE_LIMITS = {devices: [160, 460], side: [240, 760]};

const ruteFor = (which) => document.querySelector(which === 'devices' ? '.pane-devices' : '.pane-side');
function applyPaneWidth(which, px) {
  const [lo, hi] = PANE_LIMITS[which];
  const v = Math.max(lo, Math.min(hi, Math.round(px)));
  // På selve ruta, ikke øverst på siden: der ville hvert eneste element på siden fått ny stil for hver piksel det dras.
  ruteFor(which)?.style.setProperty('--w-' + which, v + 'px');
  // A narrow device list lays its rows out tighter: the fetch buttons share the width instead of running out of it.
  if (which === 'devices') {
    document.body.classList.toggle('enheter-smal', v < 240);
    document.body.classList.toggle('enheter-smalest', v < 200);
  }
  return v;
}

const MAIN_MIN = 430;   // keep the points table usable

/* The side panes are rigid (flex 0 0), so on a narrow window they would
   happily squeeze the points table down to a few characters. Give the table
   a floor and take the space back from the inspector first, then the device
   list, without overwriting the user's saved preference. */
function clampPanes() {
  const prefs = loadPrefs();
  // On a laptop both give way before the table does: from their full width at 1600 down to 252 and 276 at 1360. Somebody who has pulled them has them as they are.
  const trang = Math.max(0, Math.min(1, (1600 - window.innerWidth) / 240));
  let dev = prefs.wDevices || Math.round(PANE_DEFAULT.devices - 48 * trang);
  let side = prefs.wSide || Math.round(PANE_DEFAULT.side - 124 * trang);
  const avail = window.innerWidth - 10; // two splitters

  let over = (dev + side + MAIN_MIN) - avail;
  if (over > 0) {
    const sideCut = Math.min(over, side - PANE_LIMITS.side[0]);
    side -= Math.max(0, sideCut);
    over -= Math.max(0, sideCut);
  }
  if (over > 0) {
    const devCut = Math.min(over, dev - PANE_LIMITS.devices[0]);
    dev -= Math.max(0, devCut);
  }
  applyPaneWidth('devices', dev);
  applyPaneWidth('side', side);
}

function initSplitters() {
  clampPanes();

  document.querySelectorAll('.splitter').forEach(sp => {
    const which = sp.dataset.pane;
    sp.addEventListener('pointerdown', e => {
      e.preventDefault();
      sp.setPointerCapture(e.pointerId);
      sp.classList.add('dragging');
      const startX = e.clientX;
      const startW = parseInt(ruteFor(which)?.style.getPropertyValue('--w-' + which), 10) || PANE_DEFAULT[which];

      const move = ev => {
        // The devices pane grows to the right, the side pane to the left.
        const delta = which === 'devices' ? ev.clientX - startX : startX - ev.clientX;
        applyPaneWidth(which, startW + delta);
      };
      const up = ev => {
        sp.releasePointerCapture(ev.pointerId);
        sp.classList.remove('dragging');
        sp.removeEventListener('pointermove', move);
        sp.removeEventListener('pointerup', up);
        const w = parseInt(ruteFor(which)?.style.getPropertyValue('--w-' + which), 10) || PANE_DEFAULT[which];
        savePrefs(which === 'devices' ? {wDevices: w} : {wSide: w});
        renderPoints();
      };
      sp.addEventListener('pointermove', move);
      sp.addEventListener('pointerup', up);
    });

    sp.addEventListener('dblclick', () => {
      applyPaneWidth(which, PANE_DEFAULT[which]);
      savePrefs(which === 'devices'
        ? {wDevices: PANE_DEFAULT.devices} : {wSide: PANE_DEFAULT.side});
      renderPoints();
    });
  });
}

/* ------------------------------------------------------------ interfaces */
async function loadInterfaces() {
  const sel = $('localAddr');
  try {
    const d = await (await fetch('/api/interfaces')).json();
    const list = d.interfaces || [];
    if (!list.length) { sel.innerHTML = '<option value="">Fant ingen nettverkskort</option>'; return []; }
    // The address first: it is what you compare with the plant, and a long
    // adapter name is what gets cut when the field is narrow.
    sel.innerHTML = list.map(i =>
      `<option value="${esc(i.cidr)}" title="${esc(i.interface + ', ' + i.cidr)}">${esc(i.cidr.split('/')[0])}, ${esc(i.interface)}</option>`).join('');
    const saved = loadPrefs().kortLast || loadPrefs().iface;
    if (saved && list.some(i => i.cidr === saved)) sel.value = saved;
    return list;
  } catch {
    sel.innerHTML = '<option value="">Kunne ikke lese nettverkskort</option>';
    return [];
  }
}

/* Bind to a specific interface. Called on startup and whenever the user
   picks a different one, there is no reason to make them press a separate
   connect button when choosing the interface already says what they want. */
async function connectTo(cidr, {quiet = false, restart = false} = {}) {
  $('connText').textContent = 'Kobler til…';
  try {
    // Another adapter becomes the main one while the rest stay up: devices
    // already found keep being read through theirs. Only a reconnect starts over.
    if (S.connected && restart) { await api('/api/stop'); stopPolling(); }
    const d = await api('/api/start', {local_address: cidr || null});
    if (d.status === 'error') {
      if (!quiet) toast(d.error || T('Tilkobling feilet', 'Could not connect'), true);
    } else {
      savePrefs({iface: d.local_address});
    }
  } catch (e) {
    if (!quiet) toast(e.message, true);
  }
  await refreshStatus();
}


/* Every address goes out of the adapter it is routed through, several adapters
   at once, and the server opens each when it is needed. The page's adapter is
   only the main one, where a broadcast goes when nothing says otherwise.

   Some jobs want the opposite: a plant that is reachable through two adapters,
   and Windows prefers the wrong one. The switch in Settings (automatic choice
   off) sends everything out of one adapter; the lock follows the main adapter
   while it is on. A lock on an adapter that is gone lets go. */
function kortLaast() {
  const k = loadPrefs().kortLast;
  return !!k && [...$('localAddr').options].some(o => o.value === k);
}
function laasKort(stille) {
  savePrefs({kortLast: S.localAddr || $('localAddr').value});
  if (typeof syncKortAuto === 'function') syncKortAuto();
  const navn = ($('localAddr').selectedOptions[0]?.textContent || '').split(', ')[1] || S.localAddr;
  if (!stille) toast(T(`Alt går nå ut av ${navn}. Automatisk valg slår du på i innstillinger.`,
                       `Everything now goes out of ${navn}. Turn automatic choice back on in Settings.`));
}

/* ------------------------------------------------- another program on 47808
   BACnet/IP is a fixed port. When a second program takes it, Windows does not
   always refuse the bind, and bacpypes3 builds its transports in a background
   task, so a bind that does fail never reaches the caller either. Between
   them, /api/start answers "done" and the tool sits there deaf: right adapter,
   connected indicator lit, no devices.

   That is indistinguishable from a cable in the wrong port, which is where a
   technician goes looking first. The server checks who else holds the port and
   this puts the answer on screen, since nothing else will. */
let PORT_VARSEL_SETT = null;

function meldPort(tekst) {
  const el = $('portWarn');
  if (!el) return;
  if (!tekst) { el.hidden = true; PORT_VARSEL_SETT = null; return; }
  if (tekst === PORT_VARSEL_SETT) return;      // allerede vist, eller avvist
  el.hidden = false;
  el.innerHTML = '<span>' + esc(tekst) + '</span>'
    + `<span class="bw-knapper"><button class="bw-port btn primary">${T('Bruk egen port', 'Use own port')}</button>`
    + '<button class="bw-lukk" title="Skjul">Skjul</button></span>';
  el.querySelector('.bw-lukk').onclick = () => {
    el.hidden = true;
    PORT_VARSEL_SETT = tekst;   // hold den skjult til teksten endrer seg
  };
  el.querySelector('.bw-port').onclick = () => byttPort();
}

/* Another BACnet program has the port: move to a free one, here, without a
   file to edit. NABE picks the first port nobody else listens on, binds the
   adapters again and remembers the choice. */
async function byttPort(port) {
  try {
    const d = await api('/api/port', port ? {port} : {});
    if (d.status !== 'done') { toast(d.error || T('Fikk ikke byttet port', 'Could not change the port'), true); return; }
    const feil = (d.kort || []).filter(k => !k.ok);
    toast(feil.length
      ? T(`Port ${d.port}, men ${feil.length} kort lot seg ikke binde`, `Port ${d.port}, but ${feil.length} adapters would not bind`)
      : T(`NABE bruker nå UDP ${d.port}. Skann på nytt.`, `NABE now uses UDP ${d.port}. Scan again.`), feil.length > 0);
    await refreshStatus();
  } catch (e) { toast(e.message, true); }
}

/* ------------------------------------------------------- connect / status */
async function refreshStatus() {
  try {
    const d = await (await fetch('/api/status')).json();
    S.connected = !!d.running;
    S.localAddr = d.local_address;
    S.kort = d.kort || [];
    S.via = d.via || {};
    S.sim = d.sim || {kjorer: false};
    settLesemodus(d.lesemodus);
    meldPort(d.port_advarsel);
  } catch { S.connected = false; }
  const c = $('conn');
  // Nothing to announce while it works; only speak up when it does not.
  c.classList.toggle('down', !S.connected);
  $('connText').textContent = S.connected ? '' : 'Ikke tilkoblet';
  const flere = S.connected && S.kort.length > 1;
  /* The name of the adapter and how fast the plant answers says more than an
     address with a mask and a port. The address is in the tooltip. */
  const hk = (S.kort || []).find(k => k.primary);
  const hkMs = hk && S.kortMs && S.kortMs[hk.ip];
  $('connAddr').textContent = !S.connected ? ''
    : hk && hk.interface ? hk.interface + (hkMs ? `, ${hkMs} ms` : '') : (S.localAddr || '');
  $('connAddr').title = !flere ? (S.localAddr || '') : S.kort.map(k => `${k.interface || k.ip} ${k.local_address}${k.primary ? ', ' + T('hovedkort', 'main') : ''}${k.enheter ? ', ' + k.enheter + ' ' + T('enheter', 'devices') : ''}`).join('\n');
  $('scanBtn').disabled = !S.connected;
  $('scanBtn').title = S.connected ? '' : T('Velg et nettverkskort først', 'Pick a network adapter first');
  // Keep the dropdown showing what is actually bound, not a stale pick.
  if (S.connected && S.localAddr) {
    const sel = $('localAddr');
    if (![...sel.options].some(o => o.value === S.localAddr)) {
      sel.insertAdjacentHTML('afterbegin', `<option value="${esc(S.localAddr)}">${esc(S.localAddr)}</option>`);
    }
    sel.value = S.localAddr;
  }
  if (typeof tegnVei === 'function') tegnVei();
}

/* How much room there is in the middle. It is not the window that decides: the list and the inspector may be there or not. */
{
  const midten = document.querySelector('.pane-main');
  if (midten) new ResizeObserver(([e]) => { const b = e.contentRect.width; if (!b) return; midten.classList.toggle('smal', b < 760); midten.classList.toggle('en-linje', b >= 680); midten.classList.toggle('trang', b < 470); }).observe(midten);
}

/* The table that was put off while the drawing lay over it. */
function tabellenNaa() {
  if (!renderPoints.vent) return;
  clearTimeout(renderPoints.vent); renderPoints.vent = 0; renderPoints.naa = true;
  try { renderPoints(); } finally { renderPoints.naa = false; }
}

/* The table is made for the width it has. Under the drawing it has none, so it is made for the one it had the last time, and seen to
   when it comes up: made again if the room is another, and read from the top when the device is a new one, or from the point chosen. */
function tabellPasser() {
  const w = $('pointsWrap'), b = w && !w.hidden ? w.clientWidth : 0;
  // Only the table of a device. The plant page has tables in it as well, and drawing that one again would come by here for ever.
  if (!b || !S.activeDev || !S.points.length || !w.querySelector(':scope > table') || tabellPasser.igang) return;
  const ny = w._tilTopps, omigjen = Math.abs(b - (w._bredde || 0)) > 40, y = ny ? 0 : w.scrollTop;
  w._tilTopps = false;                          // before it is drawn again: that comes by here too
  if (omigjen) { tabellPasser.igang = true; try { renderPoints(); } finally { tabellPasser.igang = false; } }
  // What was pressed on the drawing is what one goes to the table to see.
  const valgt = S.selected && (ny || S.selected !== w._valgt) && w.querySelector(`tr[data-o="${CSS.escape(S.selected)}"]`); w._valgt = S.selected;
  if (ny || omigjen) w.scrollTop = y;
  if (valgt) { const r = valgt.getBoundingClientRect(), t = w.getBoundingClientRect(); if (r.top < t.top + 44 || r.bottom > t.bottom) valgt.scrollIntoView({block: 'center'}); }
}

/* No device is open any more, and its points go with it. Every way out of a device goes through here: with the points left behind, the
   table stood there for a device that was gone, and the next thing that drew it stopped on the address it did not have. */
function slippEnheten() {
  VALG_GEN++; leggBak();                         // what was on its way in has no page to come to any more
  S.activeDev = null; S.points = []; S.pointIndex = new Map(); S.selected = null; S.detail = null; markFreshness();
  renderCtx(); renderPoints(); renderInspector(); visAntall();
  document.querySelectorAll('#devList .dev.sel').forEach(e => e.classList.remove('sel'));      // and no device is the open one
  status('');                                    // what the line says about the device that was open is about nothing now
}

/* Taken out of the list, with the way back in the message. What was read of them is kept, so they stand there again as they were. */
function fjernEnheter(borte, msg, etterpaa) {
  const adr = new Set(borte.map(d => d.address)), akt = S.activeDev && adr.has(S.activeDev.address) ? S.activeDev.address : '';
  const vis = () => { renderDevices(); if (etterpaa) etterpaa(); };
  S.devices = S.devices.filter(d => !adr.has(d.address));
  if (akt) slippEnheten();
  for (const a of adr) if (PRE.jobs.get(a)) { api('/api/job/' + PRE.jobs.get(a) + '/cancel').catch(() => {}); PRE.jobs.delete(a); }
  vis();
  toast(msg, false, {gjor: () => { const her = new Set(S.devices.map(d => d.address)); S.devices = S.devices.concat(borte.filter(d => !her.has(d.address))); vis(); if (akt && !S.activeDev) selectDevice(akt); }});
}

/* Everything the page keeps by address, wherever it is kept. A module that keeps something of its own says so here. */
const PER_ADR = [], perAdr = (m) => { PER_ADR.push(m); return m; }, HVEM_VAR = new Map();
const erOmAdr = (k, ip) => typeof k === 'string' && (k = k.replace(/^live:/, ''), k === ip || k.startsWith(ip + '|') || k.endsWith('|' + ip));
/* Another device than the one that was read answers at this address: another plant with the same private addresses, as a rule. Nothing that
   was read of the first is to stand under the name of the second. */
function glemAdresse(ip) {
  const jobb = PRE.jobs.get(ip); if (jobb) { api('/api/job/' + jobb + '/cancel').catch(() => {}); PRE.jobs.delete(ip); }
  for (const o of [S.cache, S.cacheMeta, S.identity, S.urCache, ALARM_CACHE]) if (o) delete o[ip];
  for (const m of [...PER_ADR, PRE.fra, PRE.failed, PRE.forsok, PRE.igjen]) for (const k of [...m.keys()]) if (erOmAdr(k, ip)) m.delete(k);
  for (const w of S.watch) if (w.ip === ip) { w._p = null; w.value = undefined; w.hist = []; }
  if (S.activeDev && S.activeDev.address === ip) slippEnheten();
  // What was read over Modbus, KNX or M-Bus at the same address was of the first plant too, and has nothing in it that says who it is
  if (!ip.includes('m')) for (const a of new Set([...Object.keys(S.cache), ...Object.keys(S.cacheMeta)])) if (/^(mb|mr|kx|mu):/.test(a) && a.split(/[:/]/).includes(ip.split(':')[0])) glemAdresse(a);
}
function merkHvem(d) {
  if (!d || d.device_instance == null || (d.protocol && d.protocol !== 'bacnet')) return;
  const foer = HVEM_VAR.get(d.address); HVEM_VAR.set(d.address, d.device_instance);
  if (foer !== undefined && foer !== d.device_instance) glemAdresse(d.address);
}
/* A pinned point belongs to the device it was pinned on. */
const festetHer = (w) => { const i = instansFor(w.ip); return w.inst === undefined || w.inst === null || i === undefined || i === w.inst; };

/* Switching interface invalidates everything discovered through the old one. */
function clearDiscovery() {
  VALG_GEN++; if (S.job) { api('/api/job/' + S.job + '/cancel').catch(() => {}); S.job = null; }
  S.devices = []; S.activeDev = null; S.points = [];
  S.selected = null; S.detail = null; S.pointIndex = new Map();
  S.snapshot = null; S.sel.clear();
  // What the line at the bottom says was about what is gone.
  status('');
  renderDevices(); renderCtx(); renderPoints(); renderInspector();
}

/* ------------------------------------------------------------------ scan */
/* A plant is often more than one subnet - a building with 192.168.40.0/24 for
   the ventilation and 10.75.1.0/24 for the heating is ordinary. Several ranges
   can be given at once, separated by comma, semicolon, space or newline, and
   they are swept one after another into one list.

   One at a time rather than in parallel: the sweeps share a single BACnet
   socket and the link is usually the constraint, so running them together
   would only make each one less reliable - and the progress line could no
   longer say which range it was on. */
function parseRanges(text) {
  return medPunktum(text)
    .split(/[\s,;]+/)
    .map(x => x.trim())
    .filter(Boolean);
}

/* The key for decimals on the number pad gives a comma here: 10,42,12,1 is one address, not four numbers. */
function medPunktum(text) {
  return ryddAdresse(String(text || '').replace(/(?<![\d.,])\d{1,3}(?:,\d{1,3}){3}(?![\d.]|,\d)/g, (x) => x.replace(/,/g, '.')));
}

/* An address is pasted from a mail, from the browser and from the window where Windows shows the adapter, and it comes with what stood
   around it. What can only mean one thing is put right here. The name of a place is left as it is: everything below needs a whole
   address beside it. "10.1.2.0 255.255.255.0" used to be two places to look, and the other one was the mask. */
function ryddAdresse(t) {
  const IP = '\\d{1,3}(?:\\.\\d{1,3}){3}', re = (s) => new RegExp(s, 'gi');
  if (!re(IP).test(t)) return t;
  return t.replace(/[\u00a0\u200b\ufeff]/g, ' ')
    .replace(re(`\\bhttps?://(${IP})(?::\\d+)?(?:/[^\\s,;]*)?`), '$1')
    .replace(re(`\\b(?:ip|ip-?adresse|ip address|adresse|address|host)\\s*[:=]\\s*(?=${IP})`), '')
    .replace(re(`["'“”«»()<>\\[\\]]+(?=${IP})`), '').replace(re(`(${IP}(?:[-/]\\d[\\d.]*)?)["'“”«»()<>\\[\\]]+`), '$1')
    .replace(re(`(?<![\\d.])(${IP})\\.(?=[\\s,;]|$)`), '$1')
    .replace(re(`(?<![\\d.])${IP}(?![\\d.])`), (x) => x.split('.').map(Number).join('.'))
    .replace(re(`(${IP})\\s*(?:[,/]|mask|maske|netmask|nettmaske|subnet mask)?\\s*[:=]?\\s*(255(?:\\.\\d{1,3}){3})(?![\\d.])`), (hel, ip, m) => {
      const n = m.split('.').reduce((a, b) => a * 256 + Number(b), 0), nuller = 2 ** 32 - n, l = Math.log2(nuller);
      return m.split('.').every((x) => Number(x) < 256) && Number.isInteger(l) ? `${ip}/${32 - l}` : hel;
    })
    .replace(re(`(?<![\\d.])(${IP}):47808(?!\\d)`), '$1')                    // the port they all have
    .replace(re(`(${IP})\\s*[/\\\\]\\s*(\\d{1,2})(?![\\d.])`), '$1/$2')
    .replace(re(`(${IP})\\s*(?:-|–|—|\\.{2,3}|…|\\b(?:til|to)\\b)\\s*(${IP}|\\d{1,3})(?![\\d./])`), '$1-$2')
    .replace(re(`(${IP}(?:[-/]\\d[\\d.]*)?)\\s*(?:&|\\+|\\b(?:og|and)\\b)\\s*(?=${IP})`), '$1, ');
}

/* In a field for an address that key gives a full stop right away. After a whole address it is a comma again: then another one follows. */
document.addEventListener('keydown', (e) => {
  const f = e.target;
  if (e.code !== 'NumpadDecimal' || e.key !== ',' || !(f instanceof HTMLInputElement) || !(f.matches('#rangeInput, #ssOmr') || /\d+\.\d+\.\d+/.test(f.placeholder))) return;
  const naa = f.value.slice(0, f.selectionStart || 0).split(/[\s,;]/).pop();
  if (!/^\d/.test(naa) || naa.split('.').length > 3) return;
  e.preventDefault();
  document.execCommand('insertText', false, '.');           // the browser's own typing, so Ctrl+Z still works
});

async function scanOneRange(subnet, mode, thorough, onProgress, via) {
  const body = mode === 'broadcast' || mode === 'bbmd'
    ? {subnet, mode, timeout: mode === 'bbmd' ? 6 : 4}
    : mode === 'auto'
    ? {subnet, mode: 'auto', timeout: 3, per_host_timeout: 0.6, concurrency: 40, thorough: true}
    // A responding device answers in ~90 ms, so 600 ms is already a 6x
    // margin and the wait is almost entirely empty addresses. Measured on a
    // /24 over a hotel VPN: 4.4 s at 0.6 s against 6.6-22.9 s at 1.0 s, for
    // the same devices. Thorough mode adds the patient passes on top.
    : {subnet, mode: 'unicast_sweep', per_host_timeout: 0.6,
       concurrency: 40, thorough};

  // Left out, the routing table picks the adapter; a locked adapter is sent along.
  if (via) body.via = via;
  const started = await api('/api/scan', body);
  if (started.status !== 'started') throw new Error(started.error || T('Skann feilet', 'Scan failed'));
  S.scanJob = started.job_id;
  S.scanJobs.add(started.job_id);

  try {
    for (;;) {
      await new Promise(r => setTimeout(r, 110));
      const j = await (await fetch('/api/job/' + started.job_id)).json();
      if (j.status === 'running') {
        onProgress(j);
        continue;
      }
      if (j.status === 'cancelled') return {cancelled: true};
      if (j.status === 'error') throw new Error(j.error || T('Skann feilet', 'Scan failed'));
      for (const b of (j.result && j.result.bbmder) || []) S.bbmder.set(b.address, b.andre);
      return j.result;
    }
  } finally {
    S.scanJobs.delete(started.job_id);
    // The devices are known: the reading of them starts now, also while Modbus and KNX are still being looked for.
    if (!S.scanJobs.size) { S.scanJob = null; PRE.on = true; }
  }
}

/* Which adapter each range goes out of, so ranges behind different adapters
   can be scanned at the same time and ranges behind one still go in turn. A
   locked adapter takes them all. */
async function gruppeEtterKort(omraader, via) {
  const grupper = new Map();
  const ruter = await Promise.all(omraader.map(async (subnet) => {
    if (via) return via;
    try {
      const r = await (await fetch('/api/route?target=' + encodeURIComponent(subnet))).json();
      return r && r.status === 'done' ? r.ip : '';
    } catch { return ''; }
  }));
  omraader.forEach((subnet, n) => {
    const k = ruter[n] || '';
    if (!grupper.has(k)) grupper.set(k, []);
    grupper.get(k).push([n, subnet]);
  });
  return grupper;
}

/* Devices from a previous range are kept; a second range adds to the list
   rather than replacing it. Keyed by address, so re-scanning the same range
   updates in place instead of duplicating. */
function mergeDevices(funnet, subnet) {
  S.tomtSkann = null;   // det kom noe likevel
  // Two answers from one address with different device IDs would otherwise be one device with the last one's ID.
  const iDenne = window.nabeNett ? window.nabeNett.ny() : null;
  for (const d of funnet || []) {
    // It answers whatever unit it is asked for: the others in the list from the same place were this one all the time
    if (d.answers_any_unit && d.ip) S.devices = S.devices.filter(x => x === S.activeDev || x.address === d.address || x.protocol !== 'modbus' || x.ip !== d.ip || x.port !== d.port);
    const eksisterende = S.devices.find(x => x.address === d.address);
    if (iDenne) window.nabeNett.noterAdresse(eksisterende, d, iDenne);
    if (eksisterende && !HVEM_VAR.has(d.address)) merkHvem(eksisterende);
    merkHvem(d);
    if (eksisterende) Object.assign(eksisterende, d, {_range: subnet});
    else {
      // Marked so the list can stage its arrival once, and only once - a
      // device that has been on screen for a minute should not re-animate
      // every time the list is redrawn.
      S.devices.push(Object.assign({}, d, {_range: subnet, _seen: [], _ny: true}));
    }
  }
  if (iDenne) window.nabeNett.ferdigMed(iDenne);
  ordneEnheter();
  samleBygg();
}

/* Står IP-adressen i området? Én adresse, 10.0.0.0/24, 10.0.0.10-40 eller 10.0.0.10-10.0.1.5. */
function ipIOmraade(ip, omraade) {
  const tall = (a) => a.split('.').reduce((s, x) => s * 256 + (+x), 0);
  const kort = /^(\d+\.\d+\.\d+\.)(\d+)-(\d+)$/.exec(omraade);
  if (kort) { const siste = ip.startsWith(kort[1]) ? +ip.slice(kort[1].length) : -1; return siste >= +kort[2] && siste <= +kort[3]; }
  const lang = /^(\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)$/.exec(omraade);
  if (lang) return tall(ip) >= tall(lang[1]) && tall(ip) <= tall(lang[2]);
  return iOmraade(ip, omraade);
}

/* Modbus og KNX hører til samme bygg som BACnet-enhetene på samme adresse, uansett hvilket område de ble funnet med:
   skrev du bare gatewayens IP i Modbus-vinduet, skal den likevel stå sammen med resten av anlegget. Først en
   BACnet-enhet på samme IP, så et skannet område som dekker adressen, så BACnet-enheter i samme /24. */
function samleBygg() {
  const erIp = (a) => /^\d+\.\d+\.\d+\.\d+$/.test(a || '');
  const vert = (d) => String(d.address).split(':')[0];
  const nett = (ip) => ip.split('.').slice(0, 3).join('.');
  const bac = S.devices.filter(d => erBacnet(d) && d._range);
  const omr = [...new Set([...bac.map(d => d._range), ...(S.scanRanges || [])])];
  for (const d of S.devices) {
    if (erBacnet(d) || !erIp(d.ip)) continue;      // en seriell buss har ingen adresse
    const samme = bac.find(b => vert(b) === d.ip);
    let bygg = samme ? samme._range : omr.find(r => ipIOmraade(d.ip, r));
    if (!bygg) { const nabo = bac.find(b => erIp(vert(b)) && nett(vert(b)) === nett(d.ip)); bygg = nabo && nabo._range; }
    if (bygg) d._range = bygg;
  }
}

/* Modbus-enhetene kommer inn etter hvert som de svarer. De står likevel etter maskin og enhets-ID (6 foran 16),
   på plassene Modbus-enhetene allerede har i lista. */
/* By address, plant by plant, in the list, in the search and in the windows of the street. They used to stand as they had answered, and that
   is a new order every time: .23 first one day and last the next. */
function ordneEnheter() {
  const omr = new Map((S.scanRanges || []).map((r, i) => [r, i])), plass = (d) => omr.get(d._range) ?? 1e6;
  S.devices.sort((a, b) => plass(a) - plass(b) || (PROT_RANG[protAv(a)] ?? 0) - (PROT_RANG[protAv(b)] ?? 0) || NORSK.compare(utenPrefiks(a.address), utenPrefiks(b.address)) || (+a.unit || 0) - (+b.unit || 0));
}
async function runScan() {
  // The wrappers around runScan pass no arguments, so the automatic second try says so
  // through a flag instead.
  const auto = !!S._autoNeste; S._autoNeste = false;
  if (!auto) S._tomtForsok = false;
  let proevIgjen = false, protLopp = null;
  let raa = $('rangeInput').value.trim();
  if (window.nabeNavnTilOmraade) {
    const nn = window.nabeNavnTilOmraade(raa);
    if (nn.byttet.length) { raa = nn.tekst; $('rangeInput').value = raa; toast(nn.byttet.join(', ')); }
  }
  // Høyreklikk på et bygg skanner bare det: de andre byggene og lista over områder står som de er
  const kun = S._kunOmraade || ''; S._kunOmraade = '';
  const omraader = kun ? [kun] : parseRanges(raa);
  if (!omraader.length) { toast(T('Skriv inn et IP-område', 'Type an IP range'), true); return; }
  if (!kun && medPunktum(raa) !== raa) $('rangeInput').value = omraader.join(', ');
  const mode = $('modeSel').value;
  // Before anything is cleared: a slip of the finger is not a new place to look
  if (mode !== 'bbmd' && window.nabeOmraadeGalt && window.nabeOmraadeGalt(omraader)) return;
  const thorough = mode !== 'unicast_fast';
  const b = $('scanBtn');
  if (mode === 'bbmd' && (omraader.length !== 1 || /[\/-]/.test(omraader[0]))) {
    toast(T('BBMD-modus tar én IP: adressen til BBMD-en (som oftest JACE-en).', 'BBMD mode takes one IP: the BBMD (usually the JACE).'), true);
    return;
  }
  b.disabled = true;
  b.innerHTML = '<span class="spin"></span>';

  // A device that would not answer ten minutes ago may well answer now -
  // reachability on a site VPN drifts. A new scan is the natural moment to
  // stop holding that against it.
  PRE.failed.clear();
  prefetchStop();

  /* Devices already known for these same ranges are kept. Measured on a site
     VPN, the six WAGO controllers there answered a discovery probe 46% of the
     time - 3/12, 5/12, 6/12 and so on, in bursts - so a single sweep is close
     to a coin flip per device and clearing the list would throw away
     controllers that are demonstrably there.

     This is what YABE and Niagara get right without trying: once a device is
     in the tree or the database it stays, and they poll what they know rather
     than rediscovering from scratch. Scanning a different range starts over,
     because then the old list really is about somewhere else. */
  /* Another range replaces only what is read through the same adapter. A building
     behind a different adapter (one site next to a plant over the VPN) stays,
     so two sites can be open side by side. Cleared here, once the routes are known. */
  const sammeOmraader = omraader.join(' ') === (S.scanRanges || []).join(' ');
  const viaLaast = kortLaast() ? String(loadPrefs().kortLast).split(/[\/:]/)[0] : '';
  const grupper = await gruppeEtterKort(omraader, viaLaast);
  if (!sammeOmraader && !kun) {
    const nye = new Set(grupper.keys());
    S.devices = nye.has('') ? [] : S.devices.filter(d =>
      omraader.includes(d._range) || !nye.has((S.via && S.via[d.address]) || ''));
  }
  if (!kun) { S.scanRanges = omraader.slice(); S.bbmder.clear(); }
  renderDevices();
  // The device that is open belongs to the place that is left. It would have stood there under the name of the new one.
  if (S.activeDev && !S.devices.includes(S.activeDev)) slippEnheten();
  // Modbus and KNX are looked for at the same time as BACnet, not after it: a building is scanned once, in one go
  protLopp = (window.skannProtokoller && mode !== 'bbmd') ? window.skannProtokoller(omraader, null).catch(() => null) : null;

  document.body.classList.add('skanner');
  const t0 = performance.now();
  const perOmraade = [];
  b.textContent = T('Stopp', 'Stop');
  b.disabled = false;
  b.onclick = () => cancelScan();

  try {
    // Ranges behind different adapters run side by side, each out of its own;
    // ranges behind one adapter go in turn, as before. A locked adapter takes all.
    const via = viaLaast;
    const samtidig = grupper.size > 1;
    const frak = omraader.map(() => 0);
    const antallBac = omraader.map(() => -1);          // BACnet-treff per område, -1 til området er skannet
    let nektet = 0;                                     // områder tjeneren ikke ville skanne: de er det ingen vits i å prøve en gang til
    const kortFor = new Map();
    for (const [kort, liste] of grupper) for (const [n] of liste) kortFor.set(n, kort);
    S._viaOmr = S._viaOmr || {};

    const skannOmraade = async (n, subnet, kort) => {
      let sist = 0;
      const merke = omraader.length > 1 ? `[${n + 1}/${omraader.length}] ${subnet}, ` : '';
      const d = await scanOneRange(subnet, mode, thorough, (j) => {
        const pct = j.total ? Math.round((j.done / j.total) * 100) : 0;
        if (samtidig) {
          frak[n] = j.total ? j.done / j.total : 0;
          skannFramdrift(frak.reduce((a, x) => a + x, 0) / frak.length * 100, false, j.phase, 0, 1);
        } else skannFramdrift(pct, !j.total, j.phase, n, omraader.length);
        status(`${merke}${j.phase || T('søker', 'searching')}, ${j.done}/${j.total} ${T('adresser', 'addresses')}, ${
          S.devices.length + (j.devices ? Math.max(0, j.devices.length - sist) : 0)} ${T('funnet', 'found')}, ${pct}%`);
        // Devices are published as they answer, so the list fills in while the
        // sweep runs instead of staying empty until it finishes.
        if (j.devices && j.devices.length !== sist) {
          sist = j.devices.length;
          // Something answered - the button says so before the list redraws.
          skannSvar();
          mergeDevices(j.devices, subnet);
          const foer = synligeGrupper();
          S._flyr = true;
          renderDevices();
          S._flyr = false;
          flyInnNye(foer);
          PRE.on = true; prefetchTick();
        }
      }, kort || via);

      if (d && d.cancelled) { status(T('Skann avbrutt', 'Scan cancelled')); return false; }
      if (!d || d.status !== 'done') return false;
      if (d.note) toast(d.note, d.bbmd_status !== 0);
      if (d.via && d.via.cidr) S._viaOmr[subnet] = d.via.cidr;
      mergeDevices(d.devices, subnet);
      // Record who answered this round so a device kept from an earlier scan
      // is shown as remembered rather than as answering now.
      const svarte = new Set((d.devices || []).map(x => x.address));
      for (const dev of S.devices) {
        // Only BACnet devices answer this search: a Modbus or KNX device is not "quiet" for not being in the list of BACnet answers
        if (dev._range === subnet && erBacnet(dev)) noteSeen(dev.address, svarte.has(dev.address));
      }
      renderDevices();
      rememberRange(subnet);
      perOmraade[n] = `${subnet}: ${d.count}`;
      antallBac[n] = d.count != null ? d.count : (d.devices || []).length;
      frak[n] = 1;
      return true;
    };

    // BACnet is one of three things a scan looks for; with it switched off only Modbus and KNX are looked for
    if (!window.nabeProtPaa || window.nabeProtPaa('bacnet')) {
      // Et område som feiler stopper ikke de neste: bare Avbryt gjør det
      await Promise.all([...grupper.entries()].map(async ([kort, liste]) => {
        for (const [n, subnet] of liste) {
          if (LINJE.avbrutt) break;
          try { await skannOmraade(n, subnet, kort); }
          catch (e) { nektet++; toast(e.message.includes(subnet) ? e.message : `${subnet}: ${e.message}`, true); }
        }
      }));
    }
    await refreshStatus();
    // The same range is looked through for Modbus and KNX too, unless it was stopped or is a BBMD lookup. The scan waits
    // a few seconds for their first answers and no more: a Modbus gateway takes minutes, and goes on by itself.
    if (protLopp) { try { await Promise.race([protLopp, new Promise(r => setTimeout(r, 6000))]); } catch { /* the BACnet result stands */ } }
    const protPagar = !!(window.nabeProtKjorer && window.nabeProtKjorer());
    // Modbus eller KNX svarte i et område der BACnet ikke fant noe: da er anlegget der, og BACnet bommet
    // (en tunnel som våkner mister de første pakkene). Én runde til for akkurat de områdene.
    if ((!window.nabeProtPaa || window.nabeProtPaa('bacnet')) && mode !== 'bbmd' && !LINJE.avbrutt) {
      const bom = omraader.map((sn, n) => [n, sn]).filter(([n, sn]) => antallBac[n] === 0
        && S.devices.some(d => d._range === sn && !erBacnet(d)));
      for (const [n, sn] of bom) {
        if (LINJE.avbrutt) break;
        status(T(`${sn}: Modbus svarer, men ingen BACnet ennå. Prøver BACnet en gang til…`, `${sn}: Modbus answers, but no BACnet yet. Trying BACnet once more…`));
        try { await skannOmraade(n, sn, kortFor.get(n)); } catch { /* the first round stands */ }
      }
    }

    const secs = ((performance.now() - t0) / 1000).toFixed(0);
    if (omraader.length > 1) {
      status(T(`${S.devices.length} enheter i ${omraader.length} områder, ${secs} s, ${perOmraade.filter(Boolean).join(', ')}`, `${S.devices.length} devices in ${omraader.length} ranges, ${secs} s, ${perOmraade.filter(Boolean).join(', ')}`));
    } else {
      status(T(`${S.devices.length} enheter, ${secs} s`, `${S.devices.length} devices, ${secs} s`));
    }
    /* Hva som ble skannet, saa manglendeEnheter() vet hvilke savnede enheter
       som hoerer til - ikke enheter paa et helt annet nett. */
    S.sisteOmraader = kun ? (S.scanRanges || omraader) : omraader;
    // A scan you stopped found nothing because you stopped it - no advice for that.
    S.tomtSkann = S.devices.length || LINJE.avbrutt || protPagar ? null : {mode, omraader};
    // A tunnel that has sat idle drops its first packets while it wakes up, so a first
    // sweep can come back empty over a plant that answers a moment later. One more try,
    // quietly, before telling anyone nothing answered.
    if (!S.devices.length && !LINJE.avbrutt && !protPagar && !S._tomtForsok && nektet < omraader.length && mode !== 'bbmd' && mode !== 'broadcast') {
      S._tomtForsok = true; proevIgjen = true;
      status(T('Ingen svar ennå. Prøver en gang til…', 'No answer yet. Trying once more…'));
    } else if (!S.devices.length && !LINJE.avbrutt && !protPagar) nabeTrist();
    nabeEtterSkann(S.devices.length);
    tell('skann'); tell('enheter', S.devices.length);
    if (S.devices.length) visRutere(true);
    renderDevices();          // varselpanelet skal med en gang
  } catch (e) { toast(e.message, true); status(''); }
  document.body.classList.remove('skanner');
  skannSlutt(LINJE.avbrutt);
  if (S._etterSkann) { const f = S._etterSkann; S._etterSkann = null; f(); }
  LINJE.avbrutt = false;
  S.scanJob = null;
  // Remembered once the sweep is finished, not while it runs - a half-done
  // scan is not the list you want to come back to next month.
  // Modbus or KNX still looking: remembered when they are done, so what they find is in it
  const omrNaa = (S.scanRanges || []).slice();
  const huskNaa = () => { if (omrNaa.join() === (S.scanRanges || []).join()) husk(S.scanRanges, S.devices.filter(d => !d._range || omrNaa.includes(d._range))); };
  if (window.nabeProtKjorer && window.nabeProtKjorer() && protLopp) protLopp.then(huskNaa, huskNaa); else huskNaa();
  // Not re-enabled when the backend is gone: pressing it again would only
  // produce the same failure.
  b.disabled = BACKEND_NEDE || !S.connected;
  b.textContent = T('Skann', 'Scan'); b.onclick = () => runScan();
  if (proevIgjen) setTimeout(() => { if (!document.body.classList.contains('skanner')) S._autoNeste = true; runScan(); }, 1500);
}

/* Skann bare dette bygget på nytt (høyreklikk på overskriften i enhetslista). */
function skannBygg(omraade) {
  if (document.body.classList.contains('skanner')) { toast(T('Et skann pågår allerede', 'A scan is already running')); return; }
  S._kunOmraade = omraade;
  runScan();
}
window.skannBygg = skannBygg;

async function cancelScan() {
  if (window.nabeProtStopp) window.nabeProtStopp();
  if (!S.scanJob && !S.scanJobs.size) return;
  LINJE.avbrutt = true;
  const alle = new Set(S.scanJobs);
  if (S.scanJob) alle.add(S.scanJob);
  await Promise.all([...alle].map(id => api('/api/job/' + id + '/cancel')));
}

/* Two devices answering to the same instance number is a real and nasty
   fault on a BACnet network: requests reach whichever replies first, so
   readings and writes land on the wrong controller intermittently. The scan
   already has everything needed to spot it, and nothing was doing so. */
function duplicateInstances() {
  const seen = {};
  for (const d of S.devices) {
    if (d.device_instance == null || !erBacnet(d)) continue;
    (seen[d.device_instance] = seen[d.device_instance] || []).push(d.address);
  }
  return Object.entries(seen).filter(([, ips]) => ips.length > 1);
}

/* Faults that belong to the site rather than to any one device. Both are
   things nobody goes looking for - you notice the symptoms months later and
   never connect them to the cause.

   Presented as a collapsed summary by default: on a site where five
   controllers have drifted clocks, the expanded list pushed the device list
   off screen, and a wall of amber text at full brightness makes every line
   shout equally loudly. Inside it, only the fault itself is coloured - the
   instance and address stay neutral so the eye lands on what is wrong
   rather than on the whole block. */

/* ------------------------------------------- enheter som pleier aa svare */
/* Anleggsminnet husker hvilke enheter som har svart paa dette anlegget - med
   adresse, ID og leverandoer. Det er en langt bedre fasit enn et antall:

   - Den overlever at verktoyet lukkes. Kjoerer du rask sweep foerste gang i
     dag, vet den likevel hva som pleier aa vaere der.
   - Den kan si HVILKE som mangler, ikke bare hvor mange. "Tre WAGO svarte
     ikke" er noe man kan gjoere noe med; "tre faerre enn sist" er det ikke.

   Rask sweep proever hver adresse en gang, og rekkevidden over VPN driver fra
   minutt til minutt - saa manglende enheter er regelen, ikke unntaket. Derfor
   hoerer dette hjemme i varselpanelet sammen med klokkeavvikene, som blir
   staaende og kan foldes bort, og ikke i en rute som forsvinner ved neste
   omtegning. */
function manglendeEnheter() {
  if (!S.devices.length) return [];
  const naa = new Set(S.devices.map(d => d.address));
  const sett = new Map();
  for (const site of Object.values(MINNE || {})) {
    for (const e of (site.enheter || [])) {
      if (!e || !e.address || naa.has(e.address)) continue;
      // Bare enheter som hoerer til et omraade vi faktisk skannet naa.
      if (!(S.sisteOmraader || []).some(o => iOmraade(e.address, o))) continue;
      sett.set(e.address, e);
    }
  }
  return [...sett.values()];
}

/* Er adressen innenfor omraadet? Brukes til aa la vaere aa melde savn om
   enheter paa et helt annet nett enn det som ble skannet. */
function iOmraade(ip, omraade) {
  try {
    const [nett, bits] = omraade.split('/');
    const n = +bits;
    if (!isFinite(n)) return ip === omraade;
    const tall = (a) => a.split('.').reduce((s, x) => (s << 8) + (+x), 0) >>> 0;
    const maske = n === 0 ? 0 : (0xFFFFFFFF << (32 - n)) >>> 0;
    return (tall(ip) & maske) === (tall(nett) & maske);
  } catch (e) { return false; }
}

function siteWarnings() {
  const ut = [];

  const dup = duplicateInstances();
  if (dup.length) {
    ut.push({
      nokkel: 'dup',
      tittel: T(`${dup.length} enhets-ID i konflikt`, `${dup.length} device ID ${dup.length === 1 ? 'conflict' : 'conflicts'}`),
      note: T('Forespørsler treffer den som svarer først, så lesinger og skrivinger kan lande på feil sentral.',
              'Requests reach whichever answers first, so reads and writes can land on the wrong controller.'),
      rader: dup.map(([inst, ips]) => ({
        alvorlig: true, id: inst, adresse: ips.join('  '),
        tekst: T(`svarer fra ${ips.length} adresser`, `answers from ${ips.length} addresses`), ip: ips[0],
      })),
    });
  }

  const samme = window.nabeNett ? window.nabeNett.sammeAdresse(S.devices) : [];
  if (samme.length) {
    ut.push({
      nokkel: 'sammeadr',
      tittel: T(`${samme.length} ${samme.length === 1 ? 'adresse svarer' : 'adresser svarer'} med flere enhets-ID`, `${samme.length} ${samme.length === 1 ? 'address answers' : 'addresses answer'} with several device IDs`),
      note: T('Samme adresse, ulike enhets-ID i samme skann. Én av dem står ikke der den skal, eller en gateway melder seg som flere enheter.',
              'One address, different device IDs in the same scan. One of them is not where it should be, or a gateway presents itself as several devices.'),
      rader: samme.map(x => ({
        alvorlig: true, id: x.ider.join(', '), adresse: x.adresse,
        tekst: T(`svarer som ${x.ider.length} enheter`, `answers as ${x.ider.length} devices`), ip: x.adresse,
      })),
    });
  }

  const mangler = manglendeEnheter();
  if (mangler.length) {
    // Gruppert paa leverandoer, fordi det som regel er en hel type som ryker -
    // "alle WAGO-ene" er et moenster, tre tilfeldige adresser er det ikke.
    const perLev = {};
    for (const e of mangler) {
      const l = e.vendor || 'Ukjent';
      (perLev[l] = perLev[l] || []).push(e);
    }
    const levTekst = Object.entries(perLev)
      .sort((x, y) => y[1].length - x[1].length)
      .map(([l, xs]) => xs.length + ' ' + l).join(', ');
    ut.push({
      nokkel: 'mangler',
      tittel: T(`${mangler.length} ${mangler.length === 1 ? 'enhet' : 'enheter'} svarte ikke`, `${mangler.length} ${mangler.length === 1 ? 'device' : 'devices'} did not answer`),
      note: T('Disse har svart her før. Rask sweep prøver hver adresse én gang, og '
          + 'rekkevidden over VPN driver, «Sweep, grundig» prøver de stille om igjen. ',
          'These have answered here before. A quick sweep tries each address once, and '
          + 'reach over a VPN drifts, “Sweep, thorough” tries the silent ones again. ')
          + levTekst,
      rader: mangler.map(e => ({
        alvorlig: false,
        id: String(e.device_instance ?? '?'),
        adresse: e.address, ip: e.address,
        navn: enhNavn(e), omr: e._range || '',
        tekst: e.vendor || '',
        savnet: true,
      })),
    });
  }

  const skjeve = S.devices
    .map(d => ({d, sek: clockDrift(d.address)}))
    .filter(x => x.sek !== null && Math.abs(x.sek) >= CLOCK_WARN)
    // Worst first: a controller that has never had its clock set matters more
    // than one running half an hour fast.
    .sort((a, b) => Math.abs(b.sek) - Math.abs(a.sek));
  if (skjeve.length) {
    ut.push({
      nokkel: 'klokke',
      tittel: T(`${skjeve.length} ${skjeve.length === 1 ? 'enhet har' : 'enheter har'} feil klokke`, `${skjeve.length} ${skjeve.length === 1 ? 'device has' : 'devices have'} the wrong clock`),
      note: T('Ukeprogram kjører etter enhetens egen klokke, og trendlogger stemples med den.',
              'Weekly schedules run on the device’s own clock, and trend logs are stamped with it.')
        + (skjeve.some(x => utcAvvik(x.sek)) ? ' ' + T('Går den på UTC, er det tidssonen i regulatoren som må settes, ikke klokka.',
              'If it runs on UTC, it is the time zone in the controller that needs setting, not the clock.') : ''),
      rader: skjeve.map(({d, sek}) => ({
        alvorlig: Math.abs(sek) > CLOCK_SEVERE,
        id: String(d.device_instance ?? '?'), adresse: d.address, ip: d.address,
        navn: enhNavn(d), omr: d._range || '',
        tekst: klokkeTekst(sek, (S.identity[d.address] || {})['device-time']),
        viser: klokkeViser((S.identity[d.address] || {})['device-time']),
      })),
    });
  }
  return ut;
}

/* What the device's own clock said when it was read: the time, and the date too when it is another day. */
function klokkeViser(t) {
  if (!t) return '';
  const s = String(t), dag = s.slice(0, 10), kl = s.slice(11, 16);
  const idag = dagNaa();
  return T('viste ', 'showed ') + (dag === idag ? kl : `${dag} ${kl}`);
}

function renderSiteWarnings() {
  const el = $('dupWarn');
  if (!el) return;
  const seksjoner = siteWarnings();
  /* Toem ogsaa innholdet. Med bare hidden=true blir forrige varsel liggende i
     dokumentet - usynlig, men det er fortsatt der for skjermlesere og for alt
     som leser teksten. */
  const apen = !!loadPrefs().warnOpen;
  const antall = seksjoner.reduce((n, s) => n + s.rader.length, 0);
  const alvorlige = seksjoner.reduce((n, s) => n + s.rader.filter(r => r.alvorlig).length, 0);
  /* Folded, the warning is one mark on the plant status line instead of a row
     of its own. The plant status draws it from S._varsel. Without that line
     (hidden by choice, or nothing read yet) the row is shown as before. */
  const merke = seksjoner.length ? {n: antall, alvorlig: alvorlige > 0,
    klokke: seksjoner.every(s => s.nokkel === 'klokke'), tittel: seksjoner.map(s => s.tittel).join(', ')} : null;
  const foer = JSON.stringify(S._varsel || null);
  S._varsel = merke;
  if (foer !== JSON.stringify(merke) && typeof tegnAnlegg === 'function') tegnAnlegg();
  if (!seksjoner.length || (!apen && S._anKompakt)) { el.hidden = true; el.innerHTML = ''; el._html = ''; return; }
  el.hidden = false;

  const ikon = seksjoner.length === 1 && seksjoner[0].nokkel === 'klokke' ? KLOKKE_IKON : '<i class="bjelle"></i>';
  const hode = `<button class="warn-head${alvorlige ? ' severe' : ''}" id="warnToggle"
      aria-expanded="${apen}" title="${apen ? T('Skjul detaljer', 'Hide details') : T('Vis detaljer', 'Show details')}">
    <span class="warn-ikon" aria-hidden="true">${ikon}</span>
    <span class="warn-title">${seksjoner.map(s => esc(s.tittel)).join(', ')}</span>
    <span class="warn-chev">${apen ? '⌃' : '⌄'}</span>
  </button>`;

  // The end of the address is enough inside one network; a different network gets the whole one.
  const kortAdr = (a, alle) => {
    const m = /^(\d+\.\d+\.\d+)\.(\d+)$/.exec(a);
    return m && alle.every(x => String(x.adresse).startsWith(m[1] + '.')) ? '.' + m[2] : a;
  };
  const rad = (s, r, grp) => {
    const navn = r.navn || r.id;
    const fiks = s.nokkel === 'klokke' && !S.readOnly
      ? `<span class="wr-fiks" data-synk="${esc(r.ip)}" title="${esc(T('Sett klokka på denne enheten fra denne PC-en', 'Set this device’s clock from this PC'))}">${T('Still klokka', 'Set clock')}</span>` : '';
    const ping = r.savnet
      ? `<span class="wr-fiks" data-pingen="${esc(r.ip)}" title="${esc(T('Svarer denne adressen på ping?', 'Does this address answer a ping?'))}">Ping</span>` : '';
    return `<button class="warn-row${r.alvorlig ? ' severe' : ''}${r.vis ? ' wr-vis' : ''}" data-goto="${esc(r.ip)}" title="${esc(T('Gå til', 'Go to') + ' ' + r.adresse)}">
        <span class="wr-navn">${esc(navn)}<small>${esc(kortAdr(r.adresse, grp || s.rader))}</small></span>
        <span class="wr-txt">${esc(r.tekst)}</span>${fiks}${ping}
      </button>`;
  };
  // Several networks in one list: a heading per network, so "which plant" is answered at a glance.
  const grupper = (s) => {
    if (s.nokkel === 'klokke') {
      /* Seven controllers on UTC is one finding, not seven lines saying the same. The finding is said once as a
         heading, and each row says what that device's clock showed. */
      const g = new Map();
      for (const r of s.rader) { if (!g.has(r.tekst)) g.set(r.tekst, []); g.get(r.tekst).push(r); }
      if ([...g.values()].some(rs => rs.length > 1)) {
        return [...g].map(([k, rs]) => `<div class="wr-sted wr-diag"><span>${esc(k)}</span><b>${rs.length}</b></div>`
          + rs.map(r => rad(s, Object.assign({}, r, {tekst: r.viser || '', vis: true}), s.rader)).join('')).join('');
      }
    }
    const omr = [...new Set(s.rader.map(r => r.omr).filter(Boolean))];
    if (omr.length < 2) return s.rader.map(r => rad(s, r, s.rader)).join('');
    return omr.map(o => {
      const rs = s.rader.filter(r => r.omr === o);
      const navn = (typeof nettNavn === 'function' && nettNavn(o)) || o;
      return `<div class="wr-sted"><span>${esc(navn)}</span><b>${rs.length}</b></div>${rs.map(r => rad(s, r, rs)).join('')}`;
    }).join('');
  };
  const kropp = !apen ? '' : '<div class="warn-body">' + seksjoner.map(s => `
    <div class="warn-sect">
      ${grupper(s)}
      <div class="warn-note">${esc(s.note)}</div>
    </div>`).join('') + '</div>';

  el.classList.toggle('severe', alvorlige > 0);
  // The list is drawn many times over; the warning is written again only when it says something else.
  if (el._html === hode + kropp && el.firstChild) return;
  el._html = hode + kropp;
  el.innerHTML = hode + kropp;
  el.querySelector('#warnToggle').onclick = () => {
    savePrefs({warnOpen: !apen});
    renderSiteWarnings();
    if (!apen && !bevegelseAv()) el.querySelector('.warn-body')?.animate([{opacity: 0, transform: 'translateY(-6px)'}, {opacity: 1, transform: 'none'}], {duration: 200, easing: 'ease-out'});
  };
  // The point of listing a device is to go and look at it.
  el.querySelectorAll('[data-goto]').forEach(b =>
    b.onclick = () => window.nabeVei.enhet(b, b.dataset.goto));
  el.querySelectorAll('[data-synk]').forEach(sp =>
    sp.onclick = ev => { ev.stopPropagation(); stillKlokka(sp.dataset.synk); });

  /* Ping paa en enkelt savnet adresse. Svarer den, staar regulatoren der og
     det er BACnet-oppdagelsen som feiler - da er grundig sweep svaret. */
  el.querySelectorAll('[data-pingen]').forEach(sp =>
    sp.onclick = async ev => {
      ev.stopPropagation();
      const ip = sp.dataset.pingen;
      const foer = sp.textContent;
      sp.textContent = T('pinger…', 'pinging…');
      try {
        const d = await api('/api/ping', {subnet: ip + '/32', timeout_ms: 900});
        const lever = (d.alive || []).length > 0;
        sp.textContent = lever ? T('svarer på ping', 'answers ping') : T('stille', 'silent');
        sp.classList.toggle('wr-ok', lever);
        sp.classList.toggle('wr-nei', !lever);
        if (lever) toast(T(ip + ' svarer på ping, prøv «Sweep, grundig»', ip + ' answers ping, try “Sweep, thorough”'));
      } catch (e) {
        sp.textContent = /404|not found/i.test(e.message || '')
          ? T('krever omstart', 'needs a restart') : T('feilet', 'failed');
        sp.title = /404|not found/i.test(e.message || '')
          ? T('Ping kom i en nyere versjon, start NABE på nytt', 'Ping came in a newer version, start NABE again')
          : e.message;
      }
    });
}

/* The tool already spotted the wrong clock and said why it matters; what it
   could not do was anything about it. On this site one controller sits at
   2000-02-02 and another is eighteen days behind, and both drive schedules -
   so the fix belongs next to the finding, not in another program. */
async function stillKlokka(ip) {
  const d = S.devices.find(x => x.address === ip);
  const naavaerende = (S.identity[ip] || {})['device-time'];
  if (!await nabeBekreft(T(`Sette klokka på ${d ? (d.device_instance ?? ip) : ip} til denne PC-ens tid?\n\n`, `Set the clock of ${d ? (d.device_instance ?? ip) : ip} to this PC’s time?\n\n`)
             + T(`Enheten står nå på: ${naavaerende || 'ukjent'}\n`, `The device now says: ${naavaerende || 'unknown'}\n`)
             + T(`Denne PC-en:        ${new Date().toLocaleString('no')}\n\n`, `This PC:            ${new Date().toLocaleString('en-GB')}\n\n`)
             + T('Ukeprogram og trendlogger på enheten følger denne klokka.', 'Schedules and trend logs on the device follow this clock.'), {hold: true})) return;

  toast(T('Stiller klokka…', 'Setting the clock…'));
  let r;
  try {
    r = await api('/api/device/clock', {address: ip});
  } catch (e) {
    r = {status: 'error', error: e.message};
  }
  if (r.status !== 'done') { toast(r.error || 'Klarte ikke å stille klokka', true); return; }

  if (r.advarsel) {
    toast(r.advarsel, true);
  } else {
    toast(T(`Klokka er stilt: enheten er nå ${r.avvik_etter ?? 0} s fra denne PC-en`, `Clock set: the device is now ${r.avvik_etter ?? 0} s from this PC`));
  }
  // Re-read so the warning reflects what the device says now, not what it
  // said when it was first identified.
  if (r.etter) {
    S.identity[ip] = Object.assign({}, S.identity[ip], {
      'device-time': r.etter, 'clock-drift': r.avvik_etter ?? 0,
    });
  }
  renderSiteWarnings();
  renderDevices();
}

/* Once a device has been read we already know whether anything in it is in
   fault or overridden - but the device list said nothing, so you had to open
   each one to find out. Counts only, and only when non-zero: the list stays
   quiet on a healthy site. */
/* The rail down the left of a device row used to be the vendor's brand colour.
   That put a permanent red bar on every Honeywell and Sauter, and a green one
   on every WAGO and Schneider - colour spent on identity, which ISA-101 rules
   out for exactly the reason it bit here: the same row now shows fault counts
   in red, so a red rail beside a red chip is noise arguing with signal.

   The rail carries state instead. On a healthy site the device list is quiet,
   and colour there means something. The vendor keeps its name - identity
   carried by text, which costs no salience. */
function devState(ip) {
  const pts = S.cache[ip];
  if (!pts) return '';
  const c = flagCounts(pts);
  if ((c['in-alarm'] || 0) + (c['fault'] || 0)) return 'bad';
  if ((c['overridden'] || 0) + (c['out-of-service'] || 0)) return 'warn';
  return 'ok';
}

/* Shown only when a device has actually missed a sweep - on a healthy network
   this never appears. */
function presenceTag(d) {
  const p = presence(d);
  if (!p || p.svar === p.av) return '';
  const tittel = T(`Svarte på ${p.svar} av de siste ${p.av} søkene`, `Answered ${p.svar} of the last ${p.av} searches`)
    + (d._lastSeen ? `, ${T('sist sett', 'last seen')} ${new Date(d._lastSeen).toLocaleTimeString('no')}` : '');
  return `<em class="dev-seen${p.naa ? '' : ' borte'}" title="${esc(tittel)}">${p.svar}/${p.av}</em>`;
}


/* One word on the right of the card: the worst thing about it, in words.
   Faults before overrides, because a fault is the thing to go and look at;
   nothing at all when the device is healthy, so the quiet cards stay quiet. */
function devStatus(d) {
  const pts = S.cache[d.address];
  return pts ? statusOrd(flagCounts(pts)) : PRE.jobs.has(d.address) ? `<em class="dev-st">${T('leser…', 'reading…')}</em>` : '';
}
function statusOrd(c) {
  const feil = (c['in-alarm'] || 0) + (c['fault'] || 0);
  const over = (c['overridden'] || 0) + (c['out-of-service'] || 0);
  // Named as the plant line names them: an alarm is not a fault.
  const alarm = c['in-alarm'] || 0, fault = c['fault'] || 0;
  // Said as two things: an alarm is the process, a fault is a point the device cannot trust.
  // Where the list is narrow the bell stands for the word, so that the name keeps its room.
  const ord = [alarm ? `<span class="dev-al"><i class="bjelle" aria-hidden="true"></i>${alarm}<span class="dev-ord"> ${fault ? 'alarm' : T('i alarm', 'in alarm')}</span></span>` : '', fault ? `${fault} ${T('feil', 'faulty')}` : ''].filter(Boolean).join(', ');
  if (feil) return `<em class="dev-st ${alarm ? 'bad' : 'feil'}" title="${alarm} ${T('i alarm', 'in alarm')}, ${fault} ${T('med feil', 'with a fault')}">${ord}</em>`;
  // Nobody has taken anything over where the points are only out of service.
  if (over) return `<em class="dev-st warn" title="${over} ${T('punkter overstyrt eller ute av drift', 'points overridden or out of service')}">${over} ${c['overridden'] ? T('overstyrt', 'overridden') : T('ute av drift', 'out of service')}</em>`;
  return '';
}

/* Hvem som var stille sist lista ble tegnet. */
let BORTE_FOER = new Set();
let BORTE_NAA = new Set();

/* How the device list is grouped. Left to itself: by network once more
   than one has been scanned - each network is usually its own part of the
   building, a substation or a floor - and by vendor when it is all one
   network. A choice made in the settings is kept. */
function grupperingsValg() {
  const p = loadPrefs();
  if (p.groupBy) return p.groupBy;
  return p.groupVendor === false ? 'none' : 'auto';
}
function grupperingsAkse() {
  const v = grupperingsValg();
  if (v !== 'auto') return v;
  return new Set(S.devices.map(d => d._range).filter(Boolean)).size > 1 ? 'range' : 'vendor';
}
function grupperingsTekst() {
  const v = grupperingsValg();
  const navn = (k) => T(GROUP_NAVN[k], GROUP_EN[k]);
  return v === 'auto' ? `${navn('auto')}, ${navn(grupperingsAkse())}` : navn(v);
}

/* Which adapter a network is reached through, asked once per network and
   kept: the heading says "via <the tunnel>" without a request per redraw. */
const NETT_VIA = {};
function nettVia(omr) {
  if (omr in NETT_VIA) return NETT_VIA[omr];
  NETT_VIA[omr] = '';
  fetch('/api/route?target=' + encodeURIComponent(omr.split(/[\s,]/)[0]))
    .then(r => r.json())
    .then(r => { if (r && r.interface) { NETT_VIA[omr] = r.interface; renderDevices(); } })
    .catch(() => {});
  return '';
}

/* Which adapter a device is read through; only said when more than one is in
   use, because with one it is the same for every card. */
function kortChip(d) {
  // The simulator is never mistaken for a plant.
  if (String(d.address).startsWith('127.')) return `<span class="dev-kort dev-sim" title="${esc(T('Simulert enhet', 'Simulated device'))}">${T('simulert', 'simulated')}</span>`;
  if (!flereKortIBruk()) return '';
  // Grouped by network the heading already says which adapter; saying it on every
  // card as well is the same word repeated.
  if (grupperingsAkse() === 'range') return '';
  const ip = S.via && S.via[d.address];
  const k = ip && S.kort.find(x => x.ip === ip);
  if (!k) return '';
  const navn = k.interface || k.ip;
  return `<span class="dev-kort" title="${esc(T('Leses via ', 'Read via ') + navn + ' ' + k.local_address)}">${esc(navn)}</span>`;
}

/* Which adapter a device is read through only matters when the devices are
   spread over more than one. A second adapter that is open with nothing behind
   it would put the same name on every card. */
function flereKortIBruk() {
  return new Set(Object.values(S.via || {}).filter(Boolean)).size > 1;
}

/* The same, in the heading of the open device: which adapter its points are read through. */
/* The group of a device: Modbus and KNX each have their own, with their own colour, the way a maker is the group of a
   BACnet device. Nothing in a Modbus register says who made the controller, so "unknown maker" is not a group worth having. */
/* Who made a device is worked out from every sign there is, strongest first, and the reason is kept so it can be shown:
     1. what the technician has said (a right-click, remembered)
     2. what the device says itself (BACnet vendor name and id), unless that is blank or only the platform (Niagara)
     3. what its own web page says (read after the scan), then its MAC address
     4. the name it has (ECY is Distech, Corrigo is Regin, GOLD is Swegon, Energy Valve is Belimo ...)
   A device that is in the wrong group can be moved by hand, and stays where it was put. */
const NAVN_LEVERANDOR = [
  [/^ecy[-_ ]|^eclypse|distech/i, 'Distech'], [/corrigo|^exo(?:flex|dom)|^regin\b/i, 'Regin'], [/^gold[_ ]|swegon|^wise[_ ]/i, 'Swegon'],
  [/^beckhoff|^cx\d{4}|^cp\d{4}|twincat/i, 'Beckhoff'], [/energy\s*valve|belimo|^nrg/i, 'Belimo'], [/^oj[-_ ]?air|^oj[-_ ]?(?:dcc|dvs)/i, 'OJ Electronics'],
  [/^30r[ab]/i, 'Carrier'], [/^pol\d{3}|climatix|desigo|^pxc|simatic/i, 'Siemens'], [/^na[ei]\d|^nie\d|^metasys|^ncm?\b/i, 'Johnson C.'],
  [/komfovent|^c\d?\s?-?\d{2,3}\b.*komfovent/i, 'Komfovent'], [/^excon|exhausto/i, 'Exhausto'], [/^wago|^pfc\d|750-\d/i, 'WAGO'],
  [/fieldserver|^fs[-_]|^fs_/i, 'FieldServer'], [/^jace|^niagara|^fcb\./i, 'Tridium'], [/^saia|^pcd\d/i, 'Saia-Burgess'],
  [/^moxa/i, 'Moxa'], [/^abb[-_ ]/i, 'ABB'], [/^danfoss|^ecl\d/i, 'Danfoss'], [/^grundfos|^cu\s?\d{3}/i, 'Grundfos'],
];
const LEV_GENERISK = /^(ukjent|unknown|bacnet|)$|bacnet\s*stack|unknown/i;
const LEV_PLATTFORM = new Set(['Tridium', 'Embedded Sys.']);       // the software on the box, not who made the box
function levOverstyrt(d) { try { return (loadPrefs().levOverstyr || {})[d.address] || ''; } catch { return ''; } }
function levKandidater(d) {
  const ut = [];
  const legg = (label, grunn) => { if (label && !ut.some(x => x.label === label)) ut.push({label, grunn}); };
  if (d.web_vendor) legg(d.web_vendor, T('nettsiden sier det', 'its web page says so'));
  if (d.mac_vendor) legg(d.mac_vendor, T('MAC-adressen er fra dem', 'its MAC address is theirs'));
  const id = S.identity[d.address] || {};
  const navn = [d.object_name, d.model_name, d.description, id['model-name'], id.description, id['application-software-version'], id['firmware-revision']].filter(Boolean).join(' ');
  for (const [re, label] of NAVN_LEVERANDOR) if (re.test(d.object_name || '') || re.test(navn)) { legg(label, id['model-name'] && re.test(id['model-name']) ? T('modellnavnet sier det', 'its model name says so') : T('navnet ligner', 'the name looks like it')); break; }
  return ut;
}
function gruppeFor(d) {
  if (d.protocol === 'modbus') { const lev = d.vendor_name || d.web_vendor; return {label: lev ? 'Modbus, ' + lev : 'Modbus', color: 'var(--prot-modbus)', prot: 'modbus'}; }
  if (d.protocol === 'knx') return {label: 'KNX', color: 'var(--prot-knx)', prot: 'knx'};
  if (d.protocol === 'mbus') return {label: d.vendor_name ? 'M-Bus, ' + d.vendor_name : 'M-Bus', color: 'var(--prot-mbus)', prot: 'mbus'};
  const over = levOverstyrt(d);
  if (over) return {label: over, color: VENDOR_COLOR[over] || VENDOR_GREY, prot: 'bacnet', grunn: T('valgt av deg', 'chosen by you')};
  const v = vendorOf(d.vendor_name, d.vendor_id);
  if (!(LEV_GENERISK.test(v.label) || LEV_PLATTFORM.has(v.label))) return Object.assign({}, v, {prot: 'bacnet'});
  const k = levKandidater(d)[0];
  if (k) { const nv = vendorOf(k.label, null); return {label: nv.label, color: nv.color, prot: 'bacnet', grunn: k.grunn + (v.label && !LEV_GENERISK.test(v.label) ? ', ' + T('BACnet sier ', 'BACnet says ') + v.label : '')}; }
  return Object.assign({}, v, {prot: 'bacnet'});
}
/* What NABE talks to a device in. A new bus is a line here, and the letters its addresses begin with. */
const PROT_RANG = {bacnet: 0, modbus: 1, knx: 2, mbus: 3};
const PROT_NAVN = {bacnet: 'BACnet', modbus: 'Modbus', knx: 'KNX', mbus: 'M-Bus'};
// An address as a person says it: without the program's own prefix, and without the port where it is the usual one.
const adrVis = (a) => utenPrefiks(a).replace(/^(\d+\.\d+\.\d+\.\d+):(?:502|3671|10001)(?=\/|$)/, '$1');
// Where a device on another bus is: the address, and the unit behind it.
const bussAdr = (d) => (d.serial === true ? `${d.ip} ${d.port} baud` : `${d.ip}:${d.port}`) + (d.protocol === 'knx' || d.unit === undefined || d.unit === null ? '' : T(`, enhet ${d.unit}`, `, unit ${d.unit}`));
const BUSS_PROP = {'modbus-function': ['Registertype', 'Register type'], 'modbus-address': ['Adresse', 'Address'], 'data-type': ['Type', 'Type'], scale: ['Skala', 'Scale'],
  offset: ['Forskyvning', 'Offset'], terminal: ['Klemme', 'Terminal'], channel: ['Kanal', 'Channel'], 'word-order': ['Ordrekkefølge', 'Word order'], bit: ['Bit', 'Bit'], 'group-address': ['Gruppeadresse', 'Group address'], 'datapoint-type': ['Datapunkttype', 'Datapoint type'],
  'last-telegram': ['Siste telegram', 'Last telegram'], 'last-kind': ['Telegram', 'Telegram'], 'last-source': ['Sendt av', 'Sent by'], raw: ['Rådata', 'Raw data'], 'serial-number': ['Serienummer', 'Serial number'],
  manufacturer: ['Produsent', 'Manufacturer'], 'storage-number': ['Lager', 'Storage'], tariff: ['Tariff', 'Tariff'], 'read-at': ['Lest', 'Read']};
const BUSS_VERDI = {holding: ['holding-register', 'holding register'], input: ['input-register', 'input register'], discrete: ['discrete input', 'discrete input'], write: ['skriving', 'write'], response: ['svar', 'response']};
function protAv(d) { return d && d.protocol && PROT_NAVN[d.protocol] ? d.protocol : 'bacnet'; }
function erBacnet(d) { return protAv(d) === 'bacnet'; }
const IKKE_BACNET = /^(mb|mr|ms|kx|mu):/;
function utenPrefiks(a) { return String(a === undefined || a === null ? '' : a).replace(IKKE_BACNET, ''); }
const webAdr = (d) => !erBacnet(d) && d.ip ? d.ip : d.address;

/* What the header says about a Modbus or a KNX device in place of the BACnet instance, which they do not have. */
function protFelt(d) {
  const liste = d.protocol === 'knx' ? (window.nabeKnxHjelp && window.nabeKnxHjelp.listeNavn(d.address)) : d.protocol === 'modbus' ? (window.nabeMbHjelp && window.nabeMbHjelp.kartNavn(d.address)) : '';
  const fil = (d.protocol === 'knx' || d.protocol === 'modbus') ? `<span class="tf"><small>${d.protocol === 'knx' ? T('ETS-liste', 'ETS list') : T('Registerkart', 'Register map')}</small><button type="button" class="ctx-ip ctx-liste" data-liste="${d.protocol}" data-adr="${esc(d.address)}" title="${esc(liste ? T('Åpne lista i vinduet: bytt, oppdater, last ned', 'Open the list in the window: change, update, download') : T('Ingen liste ennå. Åpne vinduet for å importere en', 'No list yet. Open the window to import one'))}">${liste ? esc(liste) : T('ingen', 'none')}</button></span>` : '';
  const f = (navn, verdi, tittel) => verdi === undefined || verdi === null || verdi === '' ? '' : `<span class="tf"${tittel ? ` title="${esc(tittel)}"` : ''}><small>${navn}</small><span class="ctx-id">${esc(verdi)}</span></span>`;
  if (d.protocol === 'modbus') {
    return fil + f(T('Enhets-ID', 'Unit ID'), d.unit, T('Modbus-adressen til enheten, 1 til 247. Ikke en BACnet-instans', 'The Modbus address of the device, 1 to 247. Not a BACnet instance'))
      + (String(d.object_name || '').includes(d.model_name || ' ') ? '' : f(T('Modell', 'Model'), d.model_name)) + f(T('Versjon', 'Version'), d.firmware)
      + f('MAC', d.mac ? d.mac + (d.mac_vendor ? ', ' + d.mac_vendor : '') : '', T('Hentes bare for enheter på samme nett som PC-en', 'Only available for devices on the same network as the PC'))
      + f(T('Svartid', 'Response'), d.rtt_ms ? d.rtt_ms + ' ms' : '')
      + f(T('Nettside', 'Web page'), d.web && (d.web.tittel || d.web.realm || d.web.leverandor) ? (d.web.tittel || d.web.realm || d.web.leverandor) + (d.web.innlogging ? ', ' + T('innlogging', 'login') : '') : '', T('Det enhetens egen nettside sier om seg selv, lest uten innlogging', 'What the own web page of the device says about itself, read without logging in'));
  }
  if (d.protocol === 'mbus') {
    return f(T('Serienummer', 'Serial number'), d.serienummer) + f(T('Bussadresse', 'Bus address'), String(d.unit).length > 3 ? T('ingen egen', 'none of its own') : d.unit) + f(T('Svartid', 'Response'), d.rtt_ms ? d.rtt_ms + ' ms' : '');
  }
  if (d.protocol === 'knx') {
    return fil + f(T('KNX-adresse', 'KNX address'), d.knx_address, d.serial ? T('Serienummer ', 'Serial number ') + d.serial : '') + f('MAC', d.mac);
  }
  return `<span class="tf"><small>${T('Instans', 'Instance')}</small><span class="ctx-id">${esc(d.device_instance ?? '?')}</span></span>`
    + f(T('Nettside', 'Web page'), d.web && (d.web.tittel || d.web.realm || d.web.leverandor) ? (d.web.tittel || d.web.realm || d.web.leverandor) + (d.web.innlogging ? ', ' + T('innlogging', 'login') : '') : '')
    + (window.nabeAnnet ? window.nabeAnnet.felt(d) : '')
    + f('MAC', d.mac ? d.mac + (d.mac_vendor ? ', ' + d.mac_vendor : '') : '');
}

function kortFelt(d) {
  if (String(d.address).startsWith('127.')) return `<span class="tf"><small>${T('Via', 'Via')}</small><b class="sim-merke">${T('Simulator', 'Simulator')}</b></span>`;
  if (!flereKortIBruk()) return '';
  const k = S.kort.find(x => x.ip === (S.via && S.via[d.address]));
  if (!k) return '';
  return `<span class="tf"><small>${T('Via', 'Via')}</small><b title="${esc(k.local_address)}">${esc(k.interface || k.ip)}</b></span>`;
}

/* Enheten står under det første systemet punktene dens hører til. Ikke lest ennå: uten system. */
function systemGruppe(d) {
  const nr = systemerAv(S.cache[d.address])[0];
  if (!nr) return {label: T('Uten system', 'No system'), color: VENDOR_GREY};
  const t = SYSTEMTYPE[nr];
  return {nr, label: t ? `${nr} ${T(t[0], t[1])}` : nr, color: VENDOR_GREY};
}

function renderDevices() {
  // A name being typed in a heading must not be wiped by the next background redraw.
  if (S._redigerNavn) { S._renderUtsatt = true; return; }
  // Bak en åpen popup ses ikke listen: den tegnes én gang når popupen lukkes (popupRo, nabe-verktoy.js).
  if (!window.__tegnNaa && window.nabePopupAapen && window.nabePopupAapen()) { window.__devStale = true; return; }
  // A group that is folding is left alone until it is done: redrawing in the middle cuts the motion off.
  const vent = (S._foldTil || 0) - performance.now();
  if (vent > 0) { clearTimeout(S._foldTimer); S._foldTimer = setTimeout(() => renderDevices(), vent + 10); return; }
  BORTE_NAA = new Set();
  $('devCount').textContent = S.devices.length;
  if ($('devRescan')) $('devRescan').hidden = !S.devices.length;
  renderSiteWarnings();
  if (window.nabeProtFilterTegn) window.nabeProtFilterTegn();
  const synlig = S.devices.filter(d => !window.nabeProtOK || window.nabeProtOK(d));
  const el = $('devList');
  if (!S.devices.length && S.tomtSkann) {
    // Forklaringa paa et tomt skann tegnes HER, ikke skrives inn en gang
    // utenfra - ellers viskes den bort neste gang lista bygges.
    tomtSkannResultat(S.tomtSkann.mode, S.tomtSkann.omraader);
    return;
  }
  if (!S.devices.length && document.body.classList.contains('skanner')) {
    settRolig(el, `<p class="dev-ingen">${T('Enhetene kommer her etter hvert som de svarer.', 'The devices appear here as they answer.')}</p>`);
    return;
  }
  if (!S.devices.length && Object.keys(MINNE || {}).length) {
    settRolig(el, `<p class="dev-ingen">${T('Enhetene i anlegget du velger kommer her.', 'The devices of the plant you choose appear here.')}</p>`);
    return;
  }
  if (!S.devices.length) {
    el._html = null; el.innerHTML = `<div class="guide">
      <b>Kom i gang</b>
      <ol>
        <li>Skriv området i feltet over, f.eks. <b>10.75.1.0/24</b>, én IP eller <b>10.75.1.10-40</b>.</li>
        <li>Trykk <b>Skann</b>. Nettverkskortet velges selv.</li>
        <li>Enhetene glir inn her etter hvert som de svarer.</li>
      </ol>
      <p class="guide-oving">${T('Ingen anlegg i nærheten?', 'No plant within reach?')} <button type="button" class="demo-lenke" data-oving="1">${T('Prøv øvingsbygget', 'Try the practice building')}</button></p>
    </div>`;
    return;
  }
  const dupIds = new Set(duplicateInstances().map(([inst]) => String(inst)));
  // Beckhoff ships every controller as «Beckhoff_0»: a card that cannot be told from the
  // next one is a card nobody can use. The end of the address is added where names repeat.
  const navnTall = new Map();
  for (const d of S.devices) { const n = enhNavn(d); if (n) navnTall.set(n, (navnTall.get(n) || 0) + 1); }

  const gruppert = grupperingsAkse() === 'vendor';
  const kort = (d) => {
    const sel = S.activeDev && S.activeDev.address === d.address ? ' sel' : '';
    const v = gruppeFor(d);
    const dup = erBacnet(d) && dupIds.has(String(d.device_instance));
    const st = devState(d.address);
    const ny = d._ny ? ' ny' : '';
    // Not deleted here: the flight needs to know which cards are new after
    // the list has been laid out, and this pass runs before that.
    if (d._ny && !S._flyr) delete d._ny;
    const L = (S._lastere && S._lastere[d.address]) || null;
    const laster = L ? ' laster' + (L.ukjent ? ' ukjent' : '') : '';
    const frem = L && !L.ukjent
      ? `;--frem:${L.andel};--frem2:${L.andel2 || 0}` : '';
    // En regulator som ikke svarte sist runde skal SES, ikke telles.
    // Selve overgangen til stillhet faar tegne streken; er den allerede
    // stille, staar streken der uten aa gjore noe.
    const pres = presence(d);
    const erBorte = !!(pres && !pres.naa);
    // Tre tilstander, ikke to: stille, nettopp blitt stille, og nettopp
    // kommet tilbake. Den siste manglet - streken bare forsvant.
    const borte = erBorte
      ? (BORTE_FOER.has(d.address) ? ' borte' : ' borte nyborte')
      : (BORTE_FOER.has(d.address) ? ' tilbake' : '');
    if (erBorte) BORTE_NAA.add(d.address);
    const lest = S.cache[d.address] ? ' lest' : '';
    // Which bus it is on stands beside the address. The maker is said without it, and not at all where it is only the bus over again.
    const levOrd = v.label.replace(/^(Modbus|M-Bus), /, '');
    return `<button class="dev p-${protAv(d)}${sel}${ny}${laster}${borte}${lest}${st ? ' st-' + st : ''}" data-ip="${esc(d.address)}" style="--vc:${v.color}${frem}">
      <span class="dev-l1">
        <span class="dev-name"${enhNavn(d) !== (d.object_name || '') ? ` title="${esc(T(`Heter ${d.object_name || '–'} i enheten`, `Called ${d.object_name || '–'} in the device`))}"` : ''}>${esc(enhNavn(d) || '–')}${navnTall.get(enhNavn(d)) > 1 && adrHale(d.address) !== utenPrefiks(String(d.address)) ? `<span class="dev-suff" title="${esc(T('Flere enheter heter det samme. Adressen skiller dem.', 'Several devices share this name. The address tells them apart.'))}">${esc(adrHale(d.address))}</span>` : ''}</span>
        ${noteFor(d) ? `<span class="dev-note" title="${esc(noteFor(d))}" role="img" aria-label="${T('har notat', 'has a note')}">${strek('notat')}</span>` : ''}
        ${devStatus(d)}
      </span>
      <span class="dev-l2">
        <span class="dev-ip">${esc(d.serial === true ? d.ip + ' ' + d.port + ' baud' : !erBacnet(d) ? (d.object_name === d.ip ? T('port ', 'port ') + d.port : d.ip + ':' + d.port) : d.address)}</span>
        <span class="dev-id${dup ? ' dup' : ''}"${dup ? ` title="${T('Flere enheter svarer på denne ID-en', 'Several devices answer to this ID')}"` : ''}>${d.protocol === 'modbus' ? (d.serial === true ? 'RTU ' : d.address.startsWith('mr:') ? 'RTU ' : 'MB ') + d.unit : d.protocol === 'knx' ? 'KNX' : d.protocol === 'mbus' ? (String(d.unit).length > 3 ? T('serienr.', 'serial') : 'adr. ' + esc(d.unit)) : esc(d.device_instance ?? '?')}</span>
        ${gruppert || levOrd === PROT_NAVN[protAv(d)] ? '' : `<span class="dev-lev" title="${esc(levOrd)}">${levLogo(levOrd, v.color)}</span>`}
        ${kortChip(d)}
        ${presenceTag(d)}
        ${S.cache[d.address] ? (S.cache[d.address].length
            ? `<em class="dev-pkt">${S.cache[d.address].length} pkt</em>`
            : `<em class="dev-pkt" title="${esc(T('Enheten svarte, men har ingen objekter med verdi. Slå på «alle objekttyper» under Filter for å se det den har.', 'The device answered, but has no objects with a value. Turn on "all object types" under Filter to see what it has.'))}">${T('ingen punkter', 'no points')}</em>`) : ''}
      </span>
      ${(() => { const sy = systemerAv(S.cache[d.address]); return sy.length ? `<span class="dev-l3">${systemTagger(sy)}</span>` : ''; })()}
    </button>${window.nabeProtHint ? window.nabeProtHint(d) : ''}`;
  };

  const akse = grupperingsAkse(), annetHtml = () => (window.nabeAnnet ? window.nabeAnnet.html() : '');
  if (akse === 'none') {
    settRolig(el, synlig.map(kort).join('') + annetHtml());
  } else {
    // Grouped by maker, because on a mixed site that is genuinely how you
    // think about the plant: the Beckhoffs behave one way, the WAGOs another.
    // Sections are ordered by size so the dominant system comes first, and a
    // section carrying a fault sorts above an equally large healthy one.
    const grupper = new Map();
    for (const d of synlig) {
      // Grouping by range answers "which part of the plant"; by vendor it
      // answers "which system". Both are things you actually ask.
      const v = akse === 'range'
        ? {label: d._range || 'Ukjent område', color: VENDOR_GREY}
        : akse === 'system' ? systemGruppe(d)
        : gruppeFor(d);
      // A maker is a group within its bus: a BACnet and a Modbus device from the same maker are two groups
      const gk = (v.prot || 'bacnet') + '|' + v.label;
      if (!grupper.has(gk)) grupper.set(gk, {v, enheter: [], prot: v.prot || 'bacnet'});
      grupper.get(gk).enheter.push(d);
    }
    const verst = (g) => g.enheter.reduce((n, d) =>
      Math.max(n, devState(d.address) === 'bad' ? 2 : devState(d.address) === 'warn' ? 1 : 0), 0);
    const skjulte = new Set(loadPrefs().vendorCollapsed || []);
    /* Faults first - but not while the pointer is in the list. Background
       reading turns sections red one by one, and a section that jumps up
       under the cursor turns a click on a device into a click on a heading.
       The new order is applied when the pointer leaves. */
    // Networks stay in the order you gave them: they are places, and a
    // floor that moves up because it has a fault is a floor you lose.
    const plassNett = (g) => { const i = (S.scanRanges || []).indexOf(g.v.label); return i < 0 ? 1e6 : i; };
    let rekke = [...grupper.values()]
      .sort(akse === 'system'
        ? (a, b) => !a.v.nr - !b.v.nr || NORSK.compare(a.v.label, b.v.label)
        : akse === 'range'
        ? (a, b) => plassNett(a) - plassNett(b) || NORSK.compare(a.v.label, b.v.label)
        : (a, b) => (PROT_RANG[a.prot] ?? 0) - (PROT_RANG[b.prot] ?? 0) || verst(b) - verst(a) || b.enheter.length - a.enheter.length
                    || NORSK.compare(a.v.label, b.v.label));
    if (el.matches(':hover') && S._grpRekke) {
      const plass = (g) => { const i = S._grpRekke.indexOf(g.v.label); return i < 0 ? 1e6 : i; };
      rekke = rekke.slice().sort((a, b) => plass(a) - plass(b));
      if (!el._ventOrden) { el._ventOrden = true;
        el.addEventListener('mouseleave', () => { el._ventOrden = false; renderDevices(); }, {once: true}); }
    }
    S._grpRekke = rekke.map(g => g.v.label);
    const flereProt = new Set(rekke.map(g => g.prot)).size > 1;
    // One maker on a bus is said in the heading of the bus. A heading inside a heading, for two devices, was two too many.
    const alene = (g) => g.prot !== 'bacnet' && rekke.filter(x => x.prot === g.prot).length === 1;
    settRolig(el, rekke
      .map((g, gi) => {
        // First by bus: BACnet, then Modbus, then KNX, each with its makers. With only one bus in the list there is no heading.
        const skille = (akse !== 'range' && flereProt && (gi === 0 || rekke[gi - 1].prot !== g.prot))
          ? `<button type="button" class="prot-skille p-${g.prot}" data-vendor="prot:${g.prot}" aria-expanded="${!skjulte.has('prot:' + g.prot)}" title="${esc(T('Lukk eller åpne alle ' + PROT_NAVN[g.prot] + '-gruppene', 'Close or open all the ' + PROT_NAVN[g.prot] + ' groups'))}"><i></i><span>${PROT_NAVN[g.prot]}</span>${alene(g) && g.v.label !== PROT_NAVN[g.prot] ? `<small>${esc(g.v.label.replace(PROT_NAVN[g.prot] + ', ', ''))}</small>` : ''}<em>${rekke.filter(x => x.prot === g.prot).reduce((n, x) => n + x.enheter.length, 0)}</em><b class="prot-chev">⌃</b></button>` : '';
        // All of one bus sits in its own box, so it folds away as one.
        const boks = flereProt && akse !== 'range';
        const fra = boks && (gi === 0 || rekke[gi - 1].prot !== g.prot) ? `<div class="prot-kropp fold${skjulte.has('prot:' + g.prot) ? ' av' : ''}"><div class="vgroup-inner">` : '';
        const til = boks && (gi === rekke.length - 1 || rekke[gi + 1].prot !== g.prot) ? '</div></div>' : '';
        const av = skjulte.has(g.v.label);
        // Under a heading of its own bus, a group that is only the name of that bus (Modbus, KNX) has nothing more to say
        const likt = flereProt && akse !== 'range' && g.prot !== 'bacnet' && (g.v.label === PROT_NAVN[g.prot] || alene(g));
        return `${skille}${fra}<div class="vgroup${av && !likt ? ' av' : ''}${likt ? ' uten-hode' : ''}" style="--vc:${g.v.color}">
          <button class="vgroup-head" data-vendor="${esc(g.v.label)}" data-kort="${esc(stripeNavn(akse === 'range' ? nettNavn(g.v.label) || `Nett ${gi + 1}` : g.v.label, akse === 'range' ? 6 : 4))}" data-n="${g.enheter.length}" title="${esc(akse === 'range' ? nettNavn(g.v.label) || g.v.label : g.v.label)}">
            <span class="vgroup-bar"></span>
            <span class="vgroup-name${akse === 'range' ? ' nett' : ''}"${g.v.grunn ? ` title="${esc(T('Gruppert slik fordi ', 'Grouped like this because ') + g.v.grunn)}"` : ''}>${akse === 'range' ? esc(nettNavn(g.v.label) || g.v.label) : akse === 'system' ? esc(g.v.label) : (flereProt && g.prot !== 'bacnet' ? esc(g.v.label.replace(/^(Modbus|M-Bus), /, '')) : levLogo(g.v.label, g.v.color))}</span>
            ${akse === 'range' ? `<span class="vgroup-edit" role="button" tabindex="0" data-navngi="${esc(g.v.label)}" title="${esc(T('Gi anlegget et navn', 'Name this site'))}" aria-label="${esc(T('Gi anlegget et navn', 'Name this site'))}">${IKON_BLYANT}</span>` : ''}
            ${akse === 'range' ? nettMeta(g) : ''}
            ${av ? gruppeStatus(g.enheter) : ''}
            <span class="vgroup-n">${g.enheter.length}</span>
            <span class="vgroup-chev">⌃</span>
          </button>
          <div class="vgroup-body"><div class="vgroup-inner">${
            akse === 'range' ? nettInnhold(g, kort) : g.enheter.map(kort).join('')}</div></div>
        </div>${til}`;
      }).join('') + annetHtml());

    el.querySelectorAll('[data-navngi]').forEach(p => {
      const go = (e) => { e.stopPropagation(); e.preventDefault(); navngiNett(p.dataset.navngi, p.closest('.vgroup-head')); };
      p.onclick = go;
      p.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') go(e); };
    });
    el.querySelectorAll('[data-vendor]').forEach(b => b.onclick = () => {
      const sett = new Set(loadPrefs().vendorCollapsed || []);
      const lukker = !sett.has(b.dataset.vendor);
      lukker ? sett.add(b.dataset.vendor) : sett.delete(b.dataset.vendor);
      savePrefs({vendorCollapsed: [...sett]});
      // Folded where it stands: nothing is drawn again, so nothing else in the list can jump.
      const n = b.dataset.vendor;
      const boks = n.startsWith('prot:') || n.startsWith('sub:') ? b.nextElementSibling : b.closest('.vgroup');
      if (!boks) { renderDevices(); return; }
      // The cards are copied before the group folds (closing), or from where they will stand (opening).
      if (lukker) window.nabeGlatt?.eske(boks, b, true);
      if (lukker) holdVedFolding(el, boks);
      boks.classList.toggle('av', lukker);
      if (!lukker) window.nabeGlatt?.eske(boks, b, false);
      if (n.startsWith('sub:')) b.classList.toggle('av', lukker);
      if (n.startsWith('sub:') || n.startsWith('prot:')) b.setAttribute('aria-expanded', !lukker);
      S._foldTil = performance.now() + 300;
    });
  }

  el.querySelectorAll('.dev').forEach(b =>
    b.onclick = () => window.nabeVei.enhet(b, b.dataset.ip));

  // Neste tegning vet hvem som allerede sto stille, saa streken ikke tegnes
  // opp igjen for dem.
  BORTE_FOER = BORTE_NAA;

  // Kort som er i lufta maa foelge med paa at lista flyttet seg.
  // Arrivals still opening carry on where they were, on the new elements.
  fortsettAnkomster();
  nabeKortEgg();
}

/* Folding takes height away, and the list must not move under the pointer for that. A heading that is stuck to the top
   is put where its group starts, so it stays put and nothing above it is pulled away. Near the end, the room that
   disappears is held open until it is scrolled past. */
function holdVedFolding(liste, boks) {
  if (boks.matches('.vgroup')) {
    const over = liste.getBoundingClientRect().top - boks.getBoundingClientRect().top;
    if (over > 1) liste.scrollTop -= over;
  }
  const kropp = boks.matches('.vgroup') ? boks.querySelector(':scope > .vgroup-body') : boks;
  if (!kropp) return;
  const mangler = liste.scrollTop - Math.max(0, liste.scrollHeight - kropp.offsetHeight - liste.clientHeight);
  if (mangler <= 0) return;
  const fyll = (n) => { liste._fyll = n; liste.style.paddingBottom = n ? `calc(10px + ${n}px)` : ''; };
  fyll((liste._fyll || 0) + Math.ceil(mangler));
  if (liste._fyllLytter) return;
  liste._fyllLytter = true;
  liste.addEventListener('scroll', () => {
    if (!liste._fyll || performance.now() < (S._foldTil || 0)) return;
    const til_overs = liste.scrollHeight - liste.clientHeight - liste.scrollTop;
    if (til_overs >= 1) fyll(Math.max(0, liste._fyll - Math.floor(til_overs)));
  }, {passive: true});
}

/* Under a network heading: the adapter it is reached through, a name it was
   given, and how many answered this round when not all did. */
function nettMeta(g) {
  const via = nettVia(g.v.label);
  // With a name given the heading shows the name, and the range moves here.
  const navn = nettNavn(g.v.label) ? g.v.label : '';
  const stille = g.enheter.filter(d => { const p = presence(d); return p && !p.naa; }).length;
  const deler = [navn, via, stille && T(`${g.enheter.length - stille} av ${g.enheter.length} svarte`, `${g.enheter.length - stille} of ${g.enheter.length} answered`)].filter(Boolean);
  // Always there, empty or not: it is what pushes the count to the right.
  return `<span class="vgroup-meta">${esc(deler.join(', '))}</span>`;
}

const IKON_BLYANT = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

/* The remembered site a network belongs to: the one with the fewest ranges that
   includes it, so a site scanned together with another is still found by its own range. */
function minneNokkel(label) {
  let best = null, n = 1e9;
  for (const [k, s] of Object.entries(MINNE || {})) {
    const r = s.ranges || k.split(' ');
    if (r.includes(label) && r.length < n) { best = k; n = r.length; }
  }
  return best;
}
function nettNavn(label) {
  const k = minneNokkel(label), bak = /^(\d+):\*$/.exec(label || '');
  return (k && MINNE[k].navn) || (bak ? T(`Bak ruter, nett ${bak[1]}`, `Behind router, network ${bak[1]}`) : '');
}
async function lagreAnleggsnavn(label, navn) {
  let nokkel = minneNokkel(label);
  if (!nokkel) {
    // Not remembered yet: remember this network on its own, with its devices, then name it.
    await husk([label], S.devices.filter(d => d._range === label));
    nokkel = minneNokkel(label);
  }
  if (!nokkel) { toast(T('Kunne ikke lagre navnet', 'Could not save the name'), true); return; }
  const d = await apiOk('/api/sites/name', {key: nokkel, name: navn});
  MINNE[nokkel] = d.site; if (typeof fyllOmradeliste === 'function') fyllOmradeliste();
}
/* Rename in place: the name turns into a field, Enter keeps it, Esc leaves it. */
function navngiNett(label, head) {
  const span = head && head.querySelector('.vgroup-name');
  if (!span || S._redigerNavn) return;
  const naa = nettNavn(label);
  const inp = document.createElement('input');
  inp.className = 'vgroup-input';
  inp.value = naa;
  inp.placeholder = label;
  inp.maxLength = 60;
  inp.setAttribute('aria-label', T('Navn på anlegget', 'Site name'));
  S._redigerNavn = true;
  span.replaceWith(inp);
  inp.focus();
  inp.select();
  let ferdig = false;
  const lagre = async (behold) => {
    if (ferdig) return;
    ferdig = true;
    const navn = inp.value.trim();
    try { if (behold && navn !== naa) await lagreAnleggsnavn(label, navn); } catch (f) { toast(f.message || T('Kunne ikke lagre navnet', 'Could not save the name'), true); }
    S._redigerNavn = false;
    S._renderUtsatt = false;
    renderDevices();
  };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') lagre(true); else if (e.key === 'Escape') lagre(false); };
  inp.onblur = () => lagre(true);
  inp.onclick = (e) => e.stopPropagation();
}

/* A big network with more than one maker is split by maker inside it - a
   line, not another heading you have to open. A small one is not: four
   cards need no sections, and their colour already says the maker. */
/* The few letters that fit on the folded strip. A name that is short already, or has a short one (JCI), is not cut. */
const stripeNavn = (navn, n = 4) => { if (navn === 'Ukjent') return T('UKJENT', 'OTHER'); const k = String(LEV_KORT[navn] || navn).replace(/^(Modbus|M-Bus), /, ''); return (k.length <= n + 1 ? k : k.slice(0, n)).trim().toUpperCase(); };

/* Folded, a heading says what its rows would have said, added up. */
function gruppeStatus(enheter) {
  const sum = {};
  for (const d of enheter) { const c = S.cache[d.address] ? flagCounts(S.cache[d.address]) : {}; for (const f in c) sum[f] = (sum[f] || 0) + c[f]; }
  return statusOrd(sum);
}

function nettInnhold(g, kort) {
  // Inside one network: first by bus (BACnet, Modbus, KNX), then by maker, and every sub-group can be closed
  const per = new Map();
  for (const d of g.enheter) {
    const v = gruppeFor(d);
    const k = (v.prot || 'bacnet') + '|' + v.label;
    if (!per.has(k)) per.set(k, {v, enheter: [], prot: v.prot || 'bacnet'});
    per.get(k).enheter.push(d);
  }
  const flereProt = new Set([...per.values()].map(u => u.prot)).size > 1;
  if (g.enheter.length < 8 && !flereProt) return g.enheter.map(kort).join('');
  if (per.size < 2 && !flereProt) return g.enheter.map(kort).join('');
  const skjulte = new Set(loadPrefs().vendorCollapsed || []);
  return [...per.values()]
    .sort((a, b) => (PROT_RANG[a.prot] ?? 0) - (PROT_RANG[b.prot] ?? 0) || b.enheter.length - a.enheter.length || NORSK.compare(a.v.label, b.v.label))
    .map(u => {
      const nokkel = 'sub:' + g.v.label + '|' + u.prot + '|' + u.v.label;
      const av = skjulte.has(nokkel);
      const navn = flereProt && u.prot !== 'bacnet' && u.v.label === PROT_NAVN[u.prot] ? PROT_NAVN[u.prot] : u.v.label.replace(/^Modbus, /, '');
      return `<button type="button" class="vsub vsub-knapp${av ? ' av' : ''}" style="--vc:${u.v.color}" data-vendor="${esc(nokkel)}" data-kort="${esc(stripeNavn(u.v.label))}" data-n="${u.enheter.length}" aria-expanded="${!av}"${u.v.grunn ? ` title="${esc(T('Gruppert slik fordi ', 'Grouped like this because ') + u.v.grunn)}"` : ''}>`
        + `${flereProt ? `<i class="vsub-prikk p-${u.prot}"></i>` : ''}<span class="vsub-navn">${u.prot === 'bacnet' ? levLogo(u.v.label, u.v.color) : esc(navn)}</span>${av ? gruppeStatus(u.enheter) : ''}<span class="vsub-n">${u.enheter.length}</span><b class="prot-chev">⌃</b></button>`
        + `<div class="vsub-kropp fold${av ? ' av' : ''}"><div class="vgroup-inner">${u.enheter.map(kort).join('')}</div></div>`;
    }).join('');
}

/* -------------------------------------------------------------- load points */
/* Poll a server-side job until it finishes, reporting progress as it goes.
   Loading a large controller is slow enough that a frozen pane with no way
   out is the worst possible answer. */
/* Watch a job to completion. Kept separate from starting one so that a
   background prefetch and the foreground can both use it - and so clicking
   the device that is already being prefetched can adopt that job instead of
   cancelling it and reading the same controller twice. */
async function pollJob(jobId, onProgress, onPartial) {
  let handedOver = false;
  let shownCount = -1;
  for (let runde = 0; ; runde++) {
    // Often at first: what is kept from before is ready at once.
    await new Promise(r => setTimeout(r, runde < 12 ? 60 : 200));
    const j = await (await fetch('/api/job/' + jobId)).json();
    if (j.status === 'running') {
      // The server publishes points as they arrive and keeps running for the
      // descriptions. Show them as they come rather than holding the table
      // back for a pass the user never asked to wait for. Only re-render when
      // the count actually moved - polling is faster than the read.
      const sett = j.result && `${j.result.count}/${j.result.verdier ?? ''}`;
      if (j.result && onPartial && sett !== shownCount) {
        shownCount = sett;
        handedOver = true;
        onPartial(j.result);
      }
      if (onProgress) onProgress(j.done, j.total, j.phase, handedOver, j.counts, j.identity);
      continue;
    }
    if (j.status === 'cancelled') return {cancelled: true};
    if (j.status === 'error') throw new Error(j.error || 'Lasting feilet');
    return j.result;
  }
}

async function runJob(startBody, onProgress, onPartial) {
  const started = await api('/api/device/points', startBody);
  if (started.status !== 'started') throw new Error(started.error || 'Kunne ikke starte');
  S.job = started.job_id; S.jobIp = startBody.address;
  try {
    return await pollJob(started.job_id, onProgress, onPartial);
  } finally {
    if (S.job === started.job_id) S.job = null;                                       // another may be in front by now
    if (PRE.jobs.get(startBody.address) === started.job_id) PRE.jobs.delete(startBody.address);
  }
}
/* Walked away from before it was read. The reading goes on behind the others, where it holds nobody back, and what comes of it is
   kept. It used to go on in front: the whole plant waited for a device nobody was looking at. */
function leggBak() {
  const id = S.job, ip = S.jobIp;
  if (!id) return;
  S.job = null;
  if (ip && !PRE.jobs.has(ip)) { PRE.jobs.set(ip, id); PRE.fra.set(ip, performance.now()); }
  api('/api/job/' + id + '/demote').catch(() => {});
}

/* ------------------------------------------------------- background prefetch
   Reading a controller's points takes seconds to minutes, and the user
   almost always wants more than one. So after a scan the remaining devices
   are read quietly in the background.

   The rule that keeps this from making things worse: strictly one device at
   a time, and never while the user is waiting for something. Everything
   shares one BACnet socket, so a "parallel" prefetch would simply steal
   bandwidth from whatever the user is actually looking at - which is the
   failure mode this is meant to prevent. */
/* Three at a time, measured. Reading one device is bounded by that device,
   not by the link or by our socket: within a single controller, raising the
   request concurrency from 6 to 20 changed nothing (8.9 s either way). So
   reading several controllers at once is close to free, and it scales -
   six devices took 18.6 s one at a time, 10.8 s at two, 7.5 s at three and
   7.1 s at four.

   Three is the point where the curve flattens. And it costs the user
   nothing: a foreground load of a 1301-point controller took 8.4 s with
   nothing else running, and 8.1-8.3 s with three background reads in
   flight - inside the noise on this link. */
/* Four of those that answer. One that has been read for eight seconds without being done is slow, and does not keep the place of the
   next one: behind a poor line four such held back twenty quick ones for minutes. */
const PRE = {on: true, max: 4, maks: 8, treg: 8000, jobs: new Map(), fra: new Map(), failed: new Set(), forsok: new Map(), igjen: new Set()};

function prefetchStop() {
  for (const id of PRE.jobs.values()) if (id) api('/api/job/' + id + '/cancel').catch(() => {});
  PRE.jobs.clear(); PRE.forsok.clear();
  renderDevices();
  renderPrefetchStatus();
}

/* Modbus uten registerkart leses ikke i bakgrunnen: rå registre sier lite, tar lang tid, og bak en seriell gateway
   deler de bussen med skannet og med enheten du faktisk vil åpne. Mens et Modbus-skann går venter også de andre. */
/* The same unit as one that is read over BACnet: it can be opened, and is in no count. */
const erTvilling = (d) => !!d && d.protocol === 'modbus' && !!window.nabeMbHjelp && !!window.nabeMbHjelp.tvilling(d);
/* The devices that count when it is said how many are read: those that have been, and those that will be. */
const telles = (d) => !erTvilling(d) && (!!S.cache[d.address] || skalForhaandsleses(d));
function skalForhaandsleses(d) {
  const mb = window.nabeMbHjelp;
  if (erTvilling(d)) return false;
  return !(d.protocol === 'modbus' && mb && (!mb.harKart(d.address) || mb.skanner() || (window.nabeProtKjorer && window.nabeProtKjorer('modbus'))));
}

function prefetchNextDevice() {
  // Never the device on screen. The foreground load claims S.job only once
  // its request comes back, and a tick landing in that window would start a
  // second read of the very controller the user is waiting for.
  const aktiv = S.activeDev && S.activeDev.address;
  return S.devices.find(d => (!S.cache[d.address] || PRE.igjen.has(d.address))
                          && skalForhaandsleses(d)
                          && !PRE.failed.has(d.address)
                          && !PRE.jobs.has(d.address)
                          && d.address !== aktiv);
}

/* One that did not answer is asked again after a minute, after three and after ten. On a line that loses answers that is the
   difference between a plant and half a plant, and it used to stay half until somebody pressed. */
function prefetchFeilet(ip) {
  PRE.failed.add(ip);
  const n = PRE.forsok.get(ip) || 0, vent = [60, 180, 600][n]; PRE.forsok.set(ip, n + 1);
  if (vent) setTimeout(() => { if (PRE.failed.has(ip) && !S.cache[ip] && S.devices.some((d) => d.address === ip)) { PRE.failed.delete(ip); prefetchTick(); } }, vent * 1000);
}

async function prefetchOne(dev) {
  const ip = dev.address, alle = loadPrefs().allTypes === true;
  PRE.jobs.set(ip, null);            // claim the slot before any await
  PRE.fra.set(ip, performance.now());
  PRE.igjen.delete(ip);
  try {
    const started = await api('/api/device/points',
                              {address: ip, device_instance: dev.device_instance, include_all_types: alle,
                               background: true});
    if (started.status !== 'started') { prefetchFeilet(ip); return; }
    // Between the await above and here the user may have clicked something.
    if (!PRE.on || !PRE.jobs.has(ip)) {
      api('/api/job/' + started.job_id + '/cancel').catch(() => {});
      return;
    }
    PRE.jobs.set(ip, started.job_id);
    renderDevices();
    /* The background read is the same work on the same device, so it gets the
       same two bars. It reported nothing at all before - a device could be
       read for half a minute with the card showing only "leser…", which says
       that something is happening and nothing about how far along it is. */
    const bakgrunnFramdrift = (done, total, phase) =>
      kortFramdrift(ip, total ? (done / total) * 100 : 0, !total, phase);
    const d = await pollJob(started.job_id, bakgrunnFramdrift, null);
    if (d && d.points && !d.cancelled) {
      cachePoints(ip, d.points);
      S.cacheMeta[ip] = {type_counts: d.type_counts || {}, total_objects: d.total_objects || 0,
                         hull: d.hull || 0, readAt: Date.now(), alle};
      // Also from the background, so the site warnings cover every device
      // that has been read - not only the ones opened by hand.
      if (d.identity && Object.keys(d.identity).length) S.identity[ip] = d.identity;
      if (d.modbus && window.nabeMbHjelp) window.nabeMbHjelp.lest(ip, d.modbus);
      PRE.forsok.delete(ip);
    } else if (!d || !d.cancelled) {
      prefetchFeilet(ip);
    }
  } catch (e) {
    prefetchFeilet(ip);
  } finally {
    PRE.jobs.delete(ip);
    PRE.fra.delete(ip);
    kortFerdig(ip);
    renderDevices();
    renderPrefetchStatus();
    // The slot is free: the next one starts now, not at the next beat of the clock.
    prefetchTick();
  }
}
/* The whole plant once more, in the background. What is on screen stays until the new values are in. */
function lesAnleggetIgjen() {
  for (const d of S.devices) if (skalForhaandsleses(d)) PRE.igjen.add(d.address);
  PRE.failed.clear();
  PRE.on = true;
  prefetchTick();
}

/* Starting new background reads waits for the foreground; ones already in
   flight are left alone, since they were measured not to cost it anything. */
/* The background reads are otherwise only visible as badges appearing in the
   device list. One line saying how far it has got tells you whether waiting a
   moment longer will save you a load. */
/* How many points: of the device that is open, or of everything that is read when none is. It used to say the number of the last one
   that had been open. */
function visAntall() {
  const el = $('sbPts'), n = S.activeDev ? S.points.length : S.devices.reduce((s, d) => s + (erTvilling(d) ? 0 : (S.cache[d.address] || []).length), 0);
  const t = n > 9999 ? n.toLocaleString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO') : String(n);
  if (el && el.textContent !== t) el.textContent = t;
}
function renderPrefetchStatus() {
  visAntall();
  const el = $('sbPre');
  if (!el) return;
  const med = S.devices.filter(telles);
  const total = med.length;
  if (!total || !PRE.on) { el.hidden = true; return; }
  const lest = med.filter(d => S.cache[d.address]).length;
  const feilet = med.filter(d => PRE.failed.has(d.address)).length;
  const html = (lest + feilet >= total)
    ? T(`<b>${lest}</b> av ${total} enheter lest`, `<b>${lest}</b> of ${total} devices read`) + (feilet ? T(`, ${feilet} svarte ikke`, `, ${feilet} did not answer`) : '')
    : T(`leser anlegget: <b>${lest}</b> av ${total}`, `reading the plant: <b>${lest}</b> of ${total}`);
  el.hidden = false;
  // This runs on a 1.2 s timer whether or not anything moved. Rewriting
  // innerHTML with the same string tears down and rebuilds the nodes, which
  // drops a text selection and makes screen readers re-announce - so only
  // write when it actually changed.
  if (el.innerHTML !== html) el.innerHTML = html;
}

function prefetchTick() {
  renderPrefetchStatus();
  // A search does not stand in the way: it has a socket of its own, so what is found is read while the rest is looked for.
  if (!PRE.on || S.job) return;
  const naa = performance.now(), trege = [...PRE.jobs.keys()].filter((ip) => naa - (PRE.fra.get(ip) || naa) > PRE.treg).length;
  while (PRE.jobs.size - trege < PRE.max && PRE.jobs.size < PRE.maks) {
    const dev = prefetchNextDevice();
    if (!dev) return;
    prefetchOne(dev).catch(() => {});
  }
}

setInterval(prefetchTick, 1200);
// The values do not change, but their age does - so the label has to keep up
// on its own rather than only when something is clicked.
setInterval(() => { if (!document.hidden) markFreshness(); }, 15000);

async function cancelJob() {
  if (!S.job) return;
  await apiOk('/api/job/' + S.job + '/cancel');
  toast(T('Lasting avbrutt', 'Loading cancelled'));
}

const IDENT_LABELS = {
  'model-name': 'Modell', 'firmware-revision': 'Firmware',
  'application-software-version': 'Programvare', 'location': 'Plassering',
  'description': 'Beskrivelse', 'device-time': 'Enhetens klokke',
};

/* Under two minutes is round-trip and rounding. Above it, the device's
   schedules fire at the wrong hour and its trend timestamps are fiction -
   a fault that produces complaints about ventilation running at odd times
   long before anyone thinks to check a clock. */
const KLOKKE_IKON = '<svg class="ikon-klokke" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.6V8l2.4 1.6"/></svg>';
const CLOCK_WARN = 300;      // under fem minutter endrer ikke driften av et anlegg
const CLOCK_SEVERE = 86400;  // et døgn eller mer: klokka er ikke stilt, ikke bare drevet

function clockDrift(ip) {
  const id = S.identity[ip];
  if (!id || typeof id['clock-drift'] !== 'number') return null;
  return id['clock-drift'];
}

/* Past about a month a duration stops being informative - "9695 døgn etter"
   is harder to act on than "står på 2000-02-02", which immediately reads as
   a controller that has never had its clock set. */
function driftText(sek, deviceTime) {
  const a = Math.abs(sek);
  const retning = sek > 0 ? 'foran' : 'etter';
  if (a > 2592000 && deviceTime) return T(`står på ${String(deviceTime).slice(0, 10)}`, `stuck at ${String(deviceTime).slice(0, 10)}`);
  const en = sek > 0 ? 'ahead' : 'behind';
  if (a < 90) return T(`${Math.round(a)} s ${retning}`, `${Math.round(a)} s ${en}`);
  if (a < 5400) return T(`${Math.round(a / 60)} min ${retning}`, `${Math.round(a / 60)} min ${en}`);
  if (a < 172800) return T(`${visTall(a / 3600, 1)} t ${retning}`, `${visTall(a / 3600, 1)} h ${en}`);
  return T(`${Math.round(a / 86400)} døgn ${retning}`, `${Math.round(a / 86400)} days ${retning === 'foran' ? 'ahead' : 'behind'}`);
}

/* Exactly one hour is not drift, it is the summer/winter switch: the clock
   itself is right, but the device sits on the wrong side of it, or on the
   wrong time zone. Setting the clock hides it until the next change-over, so
   it is named as what it is instead of as "1.0 t foran". */
const SOMMER_TOL = 120;   // seconds either side of the hour
function sommertidAvvik(sek) {
  return Math.abs(Math.abs(sek) - 3600) <= SOMMER_TOL ? Math.sign(sek) : 0;
}
/* A clock that is behind by exactly the PC's own distance from UTC is not wrong, it is on UTC: the time zone was never
   set. That is common on controllers that keep UTC inside (a Beckhoff on TwinCAT/BSD, say). It is still a fault for
   the plant, since schedules run on local time, but setting the clock does not cure it: the zone has to be set. */
function utcAvvik(sek) {
  const pc = -new Date().getTimezoneOffset() * 60;     // +3600 in a Norwegian winter, +7200 in summer
  return pc !== 0 && Math.abs(sek + pc) <= SOMMER_TOL;
}
function klokkeTekst(sek, deviceTime) {
  if (utcAvvik(sek)) return T('går på UTC, tidssonen er ikke satt', 'runs on UTC, the time zone is not set');
  const sa = sommertidAvvik(sek);
  if (!sa) return driftText(sek, deviceTime);
  return T(`feil sommertid/vintertid, 1 t ${sa > 0 ? 'foran' : 'etter'}`,
           `wrong summer/winter time, 1 h ${sa > 0 ? 'ahead' : 'behind'}`);
}

/* What the wait shows is whatever the device has already told us. The object
   list arrives about a second before the first values, and it says what kind
   of controller this is - which is the question you actually have while
   standing there. No filler.

   The box is built once and then patched. Rebuilding it from a string on every
   poll - four times a second - replaced the spinner element each time, so its
   CSS animation restarted from zero and the thing visibly juddered; and it
   replaced the progress bar before its width transition could run, so the bar
   snapped instead of sliding. Neither is fixable with CSS while the element
   keeps being thrown away. */
const FASE_TEKST = {
  'objektliste': 'Leser objektliste fra',
  'stopper': 'Avslutter skannet før',
  'punkter': 'Leser verdier fra',
  'beskrivelser': 'Leser beskrivelser fra',
  'tilstandstekster': 'Leser tilstandstekster fra',
  'av/pa-tekster': 'Leser av/på-tekster fra',
  'ukeprogram': 'Leser ukeprogram fra',
};

/* Each phase reports its own done/total starting at zero, so a bar driven
   straight off them ran to full and snapped back to nothing five times in one
   load. The phases get a share of the bar instead, and the result is clamped
   so it can never move backwards - a progress bar that retreats tells the user
   the tool has lost its place. */
const FASE_ANDEL = {
  'objektliste': [0, 40],
  'punkter': [40, 75],
  'beskrivelser': [75, 88],
  'tilstandstekster': [88, 92],
  'av/pa-tekster': [92, 97],
  'ukeprogram': [97, 100],
};

function samletPct(done, total, phase) {
  const andel = FASE_ANDEL[phase];
  const inne = total ? Math.min(1, done / total) : 0;
  if (!andel) return inne * 100;
  return andel[0] + inne * (andel[1] - andel[0]);
}

function loadingSkall(ip) {
  return `<div class="loadbox" id="loadbox" data-ip="${esc(ip)}">
    <div class="loadbox-top"><span class="spin"></span>
      <span id="lbWhat">Kobler til ${esc(ip)}</span>
      <button id="cancelLoad" class="btn">${T('Avbryt', 'Cancel')}</button></div>
    <div class="prog"><div class="prog-fill" id="lbFill" style="width:0%"></div>
      <div class="prog-fill2" id="lbFill2" style="width:0%"></div></div>
    <div class="loadbox-meta" id="lbMeta">venter på svar fra enheten…</div>
    <div id="lbIdent"></div>
    <div id="lbTypes"></div>
  </div>
  <div class="skjelett" aria-hidden="true">${skjelettRader(12)}</div>`;
}

/* Formen paa tabellen som er paa vei. Lasteboksen sier hvor langt det er
   kommet; denne sier hva som kommer. */
function skjelettRader(n) {
  if (bevegelseAv()) return '';
  let ut = '';
  for (let i = 0; i < n; i++) {
    // Litt ulik bredde per rad, ellers ser blokka ut som et rutenett og ikke
    // som tekst.
    const nb = 58 + ((i * 37) % 34);
    const db = 46 + ((i * 53) % 44);
    ut += `<div class="skjelett-rad">
      <span class="skjelett-felt sk-obj"></span>
      <span class="skjelett-felt sk-navn" style="width:${nb}%"></span>
      <span class="skjelett-felt sk-verdi"></span>
      <span class="skjelett-felt sk-desc" style="width:${db}%"></span>
    </div>`;
  }
  return ut;
}

function loadingView(ip, done, total, phase, counts, identity) {
  const wrap = $('pointsWrap');
  let boks = $('loadbox');
  venterAv();                                     // what is said here is to be read, and the button in it is to be pressed
  if (!boks || boks.dataset.ip !== ip) {
    if (window.nabeHjem) window.nabeHjem.gjem(wrap);
    wrap.innerHTML = loadingSkall(ip);
    boks = $('loadbox');
    LAST_PCT = 0;
    $('lbFill').style.width = '0%';
    $('lbFill2').style.width = '0%';
  }

  /* Each pass gets its own bar, the way the device card does - the overall
     percentage is still what the text says, but a single bar could not show
     that the second sweep had started. */
  const pct = Math.max(LAST_PCT, samletPct(done, total, phase));
  LAST_PCT = pct;
  const gruppe = FASE_GRUPPE[phase] || 1;
  const egen = total ? (done / total) * 100 : 0;
  $('lbFill').style.width = (gruppe === 2 ? 100 : egen).toFixed(1) + '%';
  $('lbFill2').style.width = (gruppe === 2 ? egen : 0).toFixed(1) + '%';

  const hva = `${FASE_TEKST[phase] || 'Kobler til'} ${ip}`;
  const w = $('lbWhat');
  if (w.textContent !== hva) w.textContent = hva;

  const meta = total ? `${done} av ${total} objekter, ${Math.round(pct)}%`
                     : phase === 'stopper' ? 'noen sekunder, så leses den' : 'venter på svar fra enheten…';
  const m = $('lbMeta');
  if (m.textContent !== meta) m.textContent = meta;

  if (identity && Object.keys(identity).length) {
    const html = '<div class="load-ident">' + Object.entries(IDENT_LABELS)
      .filter(([k]) => identity[k])
      .map(([k, label]) => `<span><b>${label}</b> ${esc(String(identity[k]))}</span>`)
      .join('') + '</div>';
    const el = $('lbIdent');
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  if (counts && Object.keys(counts).length) {
    const sum = Object.values(counts).reduce((a, b) => a + b, 0);
    const rader = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const html = `<div class="load-types"><div class="load-types-sum">${sum} objekter</div>` +
      rader.map(([t, n]) => `<span class="lt"><span class="type-tag ${
        TYPE_CLASS[t] || ''}">${esc(shortType(t))}</span><b>${n}</b></span>`).join('') + '</div>';
    const el = $('lbTypes');
    if (el.innerHTML !== html) el.innerHTML = html;
  }
}
let LAST_PCT = 0;

/* Hvilket enhetsvalg som gjelder akkurat naa.

   selectDevice er async og bruker titalls sekunder over VPN. Uten en vakt
   kunne to kjoeringer vaere i lufta samtidig: klikket du enhet B mens A leste,
   fortsatte A - og naar A ble ferdig skrev den sine punkter inn i S.points
   selv om du forlengst sto paa B. Tabellen viste da punktene til en annen
   regulator enn den lista sa var valgt.

   Hver kjoering tar et nummer. Alt som roerer felles tilstand - lasteboksen,
   statuslinja, tabellen - spoer foerst om det fortsatt er DENS tur. Det som
   IKKE spoer er hurtiglageret: lesinga ble faktisk fullfoert, og de punktene
   er like gyldige om et halvt minutt. */
let VALG_GEN = 0;

/* Mens en enhet leses står det gamle innholdet igjen, dempet, i stedet for å byttes mot en lastevisning med en gang.
   Kommer svaret raskt, skjer det ett bytte. Tar det lang tid, kommer lastevisningen etter et lite øyeblikk. */
let VENTER_TID = 0;
function venterPaa() {
  for (const id of ['pointsWrap', 'inspector']) { const e = $(id); if (e) e.classList.add('venter'); }
  // The page is dead to the hand meanwhile, so this is for a moment and no more.
  clearTimeout(VENTER_TID); VENTER_TID = setTimeout(venterAv, 1200);
}
function venterAv() {
  for (const id of ['pointsWrap', 'inspector']) { const e = $(id); if (e) e.classList.remove('venter'); }
}

async function selectDevice(ip, opts = {}) {
  const dev = S.devices.find(d => d.address === ip);
  if (!dev) return;
  // KNX and Modbus have thousands of addresses and values for a few: the empty ones are hidden until asked for.
  S.filters.medVerdi = dev.protocol === 'knx' || dev.protocol === 'modbus';
  syncMenuStates();

  // Another device on its way in goes behind this one and is read on there. Asked for once more from the start, it is stopped.
  if (S.job) { if (opts.force && S.jobIp === ip) { try { await cancelJob(); } catch (e) { /* jobben kan alt vaere ferdig */ } } else leggBak(); }
  const min = ++VALG_GEN;
  const gjelder = () => min === VALG_GEN;

  // The context bar restages itself when the device behind it changes, so the
  // switch is something you see rather than something you notice afterwards.
  if (S.activeDev && S.activeDev.address !== ip) S._ctxBytte = true;

  // Points already read this session are reused. Re-reading a controller
  // takes tens of seconds over a VPN, and nothing about it has changed since
  // a minute ago - live values are refreshed by polling anyway.
  // Read with another answer to «all kinds of object» than the one that stands now: that is not the list asked for.
  const meta = S.cacheMeta[ip], annet = meta && meta.alle !== undefined && meta.alle !== (loadPrefs().allTypes === true);
  const cached = S.cache[ip];
  if (cached && cached.length && !opts.force && !annet) {
    /* Bytte til en enhet som allerede er lest: tegningen koster over 200 ms i ett strekk. Først dempes innholdet slik at klikket
       svarer i samme bilde, så tegnes delene i hvert sitt bilde, så blir det ikke ett stort hakk. */
    const myk = window.nabeGlatt && window.nabeGlatt.paa && window.nabeGlatt.paa() && !document.hidden && S.activeDev && S.activeDev.address !== ip && !bevegelseAv();
    const bilde = () => new Promise(r => requestAnimationFrame(() => r()));
    if (myk) {
      venterPaa();
      await bilde();
      if (!gjelder()) return;
    }
    S.activeDev = dev;
    S.selected = null; S.detail = null; S.sel.clear();
    S.points = cached;
    S.pointIndex = new Map(cached.map(p => [p.objid, p]));
    S.namePrefix = commonNamePrefix(cached);
    S.typeCounts = S.cacheMeta[ip] ? S.cacheMeta[ip].type_counts : {};
    S.totalObjects = S.cacheMeta[ip] ? S.cacheMeta[ip].total_objects : cached.length;
    fillTypeFilter(S.typeCounts);
    renderDevices(); renderCtx();
    if (myk) { await bilde(); if (!gjelder()) return; }
    renderPoints();
    if (myk) { await bilde(); if (!gjelder()) return; }
    renderInspector(); venterAv();
    $('sbDev').textContent = dev.device_instance;
    visAntall();
    ['pollBtn', 'expBtn', 'reloadBtn'].forEach(i => $(i).disabled = false);
    const cacheStatus = () => { const alder = valuesAge(ip), n = alder === null ? '?' : ageText(alder); status(T(`${cached.length} punkter, lest ${n}`, `${cached.length} points, read ${n}`), cacheStatus); };
    cacheStatus.eldes = true;          // it says how long ago, and is said again as the time goes
    cacheStatus();
    markFreshness();
    return;
  }

  // If a background read of this very device is already in flight, take it
  // over rather than cancelling it and reading the same controller twice.
  // Clicking the device the prefetch reached first is the common case.
  //
  // The other background reads are deliberately left running: they are
  // against different controllers, and measured to cost this load nothing.
  // prefetchTick will not start any new ones while this job is open.
  // A background read claims its slot with a null placeholder before it has
  // a job id back from the server. Landing in that window means there is
  // nothing to adopt yet - but the claim must still be released, because
  // prefetchOne treats a missing claim as "cancel what I just started".
  // Without that, the click started a second read of the same controller
  // and the background one kept running alongside it.
  const reservert = PRE.jobs.has(ip);
  const adoptJob = PRE.jobs.get(ip) || null;
  if (reservert) { PRE.jobs.delete(ip); PRE.fra.delete(ip); }
  // The points of the one that was open go at once. Left there, whatever is chosen or read next would ask this device for the points of that one.
  // The panel too: the form in it would have written to the same number on this device.
  const annen = !S.activeDev || S.activeDev.address !== ip;
  if (annen) { S.points = []; S.pointIndex = new Map(); S.sel.clear(); }
  S.activeDev = dev;   // set before any await, so prefetchTick sees it
  if (annen) { S.selected = null; S.detail = null; renderInspector(); }

  // A thorough sweep runs for minutes. If it is still going when the user
  // picks a device, both fight over the same BACnet socket and the load
  // crawls or times out - which looked like "the points never appear".
  // Clicking a device says the scan has served its purpose.
  if (S.scanJob) {
    status(T('Stopper skannet…', 'Stopping the scan…'));
    // The click is answered at once: which device it was, and what it is waiting for.
    renderDevices(); renderCtx();
    loadingView(ip, 0, 0, 'stopper', null, null);
    await cancelScan();
    // The search has a socket of its own (nabe_sok.py), so nothing of it is left in the way of what is read now.
    status(T('Skann stoppet: laster enheten', 'Scan stopped: loading the device'));
  }
  S.selected = null; S.detail = null;
  renderDevices(); venterPaa();
  const venteFra = performance.now();
  const showLoading = (done, total, phase, handedOver, counts, identity) => {
    // En eldre lesing skal ikke tegne lasteboksen til en enhet du forlot.
    if (!gjelder()) return;
    // Once the table is up, the remaining pass reports itself in the status
    // bar. Replacing the table with a progress box again would be a step
    // backwards for the user.
    // The card keeps filling after the table is up: the later passes are real
    // work on the same device, and stopping the bar at 75 % would say the
    // opposite.
    /* Each pass reports its own 0 to 100 rather than a share of one overall
       number: the two bars are separate jobs, and the second one starting at
       75 % would read as the first having stalled. */
    kortFramdrift(ip, total ? (done / total) * 100 : 0, !total, phase);
    if (handedOver) { status(T(`Leser beskrivelser… ${done}/${total}`, `Reading descriptions… ${done}/${total}`)); return; }
    if (identity && Object.keys(identity).length) S.identity[ip] = identity;
    const fantes = !!$('loadbox');               // his own or that of the one before: either way it is a loading page, and changes at once
    // Svarer enheten innen et øyeblikk, kommer det aldri noen lastevisning å se på.
    if (!fantes && performance.now() - venteFra < 650) return;
    loadingView(ip, done, total, phase, counts, identity);
    // The cancel button only needs wiring once, whoever built the box.
    const cb = $('cancelLoad');
    if (cb && !cb.onclick) cb.onclick = cancelJob;
  };
  showLoading(0, 0);
  status('Laster punkter…');
  const t0 = performance.now();

  // Used twice: once when the points arrive and the table can go up, and
  // again when the descriptions have filled in.
  const applyResult = (d) => {
    /* Hurtiglageret fylles uansett - lesinga ble fullfoert, og punktene er
       like gyldige selv om du gikk videre. Skjermen roeres bare hvis dette
       fortsatt er enheten du staar paa. */
    cachePoints(ip, d.points || []);
    S.cacheMeta[ip] = {type_counts: d.type_counts || {}, total_objects: d.total_objects || 0,
                       hull: d.hull || 0, readAt: Date.now(), alle: loadPrefs().allTypes === true};
    if (d.identity && Object.keys(d.identity).length) S.identity[ip] = d.identity;
    if (d.modbus && window.nabeMbHjelp) window.nabeMbHjelp.lest(ip, d.modbus, gjelder());
    if (!gjelder()) { renderDevices(); return; }

    S.points = d.points || [];
    S.pointIndex = new Map(S.points.map(p => [p.objid, p]));
    S.namePrefix = commonNamePrefix(S.points);
    fillTypeFilter(d.type_counts);
    S.typeCounts = d.type_counts || {};
    S.totalObjects = d.total_objects || 0;
    renderDevices();   // the device now carries its point count
    renderCtx();
    renderPoints();
    renderInspector();
    markFreshness();
    $('sbDev').textContent = dev.device_instance;
    visAntall();
    ['pollBtn', 'expBtn', 'reloadBtn'].forEach(i => $(i).disabled = false);
  };

  /* Partial results exist so the table appears early, not so the row count
     ticks up live. The server publishes about eleven times during a load of
     this size, and a full table draw measured 520 ms for 2418 rows - so
     redrawing on every publish spent close to six seconds with the main
     thread blocked, in half-second freezes. That is what made the whole
     window stutter while loading.

     So: the first publish goes up immediately, because that is the one the
     user is waiting for. After that a redraw needs either a real jump in the
     row count or a couple of seconds since the last one. The status line
     still updates every time, which is cheap and keeps it honest. */
  let sistTegnet = 0;
  let sistAntall = 0;
  const onPartial = (partial) => {
    if (!gjelder()) return;
    const naa = performance.now();
    const forste = sistAntall === 0;
    const vokstMye = partial.count >= sistAntall * 1.5;
    const lengeSiden = naa - sistTegnet > 2000;
    // Known from before: the list is up already, and the values go into the cells that are waiting for them.
    if (partial.minne && !forste) {
      fyllVerdier(partial.points);
      status(T(`${partial.verdier} av ${partial.count} verdier lest`, `${partial.verdier} of ${partial.count} values read`));
      return;
    }
    if (forste || vokstMye || lengeSiden) {
      sistTegnet = naa;
      sistAntall = partial.count;
      applyResult(partial);
    } else {
      // Keep the data current even when the draw is skipped, so the final
      // render has everything and nothing is lost by waiting.
      S.points = partial.points || S.points;
      S.pointIndex = new Map(S.points.map(p => [p.objid, p]));
    }
    const secs = visTall((naa - t0) / 1000, 1);
    const igjen = partial.total_objects && partial.count < partial.total_objects;
    status(igjen ? T(`${partial.count} punkter, ${secs} s, leser fortsatt…`, `${partial.count} points, ${secs} s, still reading…`)
                 : T(`${partial.count} punkter, ${secs} s, leser beskrivelser…`, `${partial.count} points, ${secs} s, reading descriptions…`));
  };

  try {
    let d;
    if (adoptJob) {
      status('Fortsetter lastingen som allerede var i gang…');
      // It was started as background work and is still yielding to
      // foreground jobs; now it is the foreground job.
      await api('/api/job/' + adoptJob + '/promote');
      S.job = adoptJob; S.jobIp = ip;
      try { d = await pollJob(adoptJob, showLoading, onPartial); }
      finally { if (S.job === adoptJob) S.job = null; if (PRE.jobs.get(ip) === adoptJob) { PRE.jobs.delete(ip); PRE.fra.delete(ip); } }
    } else {
      d = await runJob({address: ip, device_instance: dev.device_instance,
                        include_all_types: loadPrefs().allTypes === true, paa_nytt: !!opts.force},
                       showLoading, onPartial);
    }
    if (d && d.cancelled) {
      /* Avbrytelsen kan komme fordi DU trykket paa en annen enhet. Da skal
         ikke denne kjoringa legge en feilrute over den som lastes naa. */
      if (gjelder()) { feilVisning(ip, T('Lasting avbrutt', 'Loading cancelled'), 'Ingenting er lest fra enheten.'); status(''); }
      return;
    }
    if (!d || d.status !== 'done') {
      /* En feilmelding uten vei videre er en blindvei. Regulatorer paa en
         site-VPN svarer ikke alltid foerste gang, og det aller vanligste
         neste steget er aa proeve om igjen - saa den knappen skal staa her,
         ikke i en meny. */
      if (gjelder()) {
        feilVisning(ip, 'Kunne ikke lese enheten', (d && d.error) || 'Ukjent feil');
        status('');
      }
      return;
    }
    applyResult(d);
    if (gjelder() && !d.unread && !d.hull && (!d.total_objects || d.count >= d.total_objects)
        && typeof nabeRentAnlegg === 'function') nabeRentAnlegg(dev, S.points);
    const secs = visTall((performance.now() - t0) / 1000, 1);
    const extra = (d.rpm === false ? T(', uten RPM', ', without RPM') : '')
                + (d.unread ? T(`, ${d.unread} uleste`, `, ${d.unread} unread`) : '')
                + (d.hull ? T(`, ${d.hull} objekter kom aldri med i lista. Les på nytt`, `, ${d.hull} objects never came with the list. Read again`) : '');
    if (gjelder()) status(T(`${d.count} punkter av ${d.total_objects} objekter, ${secs} s${extra}`, `${d.count} points of ${d.total_objects} objects, ${secs} s${extra}`));
  } catch (e) {
    // Kastes det fordi lesinga ble avbrutt av et nytt valg, er det ikke en
    // feil brukeren skal se - da staar det alt en annen enhet og laster.
    if (gjelder()) {
      feilVisning(ip, 'Kunne ikke lese enheten', e.message);
      status('');
    }
  } finally {
    // Every way out of here - finished, cancelled, failed, thrown - clears the
    // bar, or a card sits at 60 % for the rest of the session.
    kortFerdig(ip);
  }
}

function fillTypeFilter(counts) {
  const present = {};
  S.points.forEach(p => present[p.type] = (present[p.type] || 0) + 1);
  const sel = $('typeSel');
  const cur = sel.value;
  sel.innerHTML = `<option value="">${T('Alle typer', 'All types')}</option>` +
    Object.keys(present).sort().map(t =>
      `<option value="${t}">${esc(typeOrd(t))}, ${present[t]}</option>`).join('');
  sel.value = cur;
}

/* ---------------------------------------------------------------- selection */
/* Keyed by ip|objid rather than objid alone so a selection made on one device
   is not silently reinterpreted as different points on the next. */
/* Every caller reaches these through a render, and renders happen from timers
   and the resize handler as well as from clicks, so they must not assume a
   device is selected. Without the guard, clearing the device while points were
   still in memory threw out of renderPoints and left a half-drawn table. */
function selKey(p) { return S.activeDev ? wkey(S.activeDev.address, p.objid) : ''; }
function isSel(p)  { const k = selKey(p); return !!k && S.sel.has(k); }

function toggleSel(objid) {
  const p = S.pointIndex.get(objid);
  if (!p) return;
  const k = selKey(p);
  S.sel.has(k) ? S.sel.delete(k) : S.sel.add(k);
  renderPoints();
}

/* Checked AND currently visible. Export acts on this, so "select all"
   followed by a filter change cannot silently export rows the user can no
   longer see. */
function selectedVisible() {
  return visiblePoints().filter(isSel);
}

/* What export/pin operate on: the selection if there is one, else everything
   currently filtered in. */
function actionRows() {
  const sel = selectedVisible();
  return sel.length ? sel : visiblePoints();
}

function toggleSelectAll() {
  const rows = visiblePoints();
  const allOn = rows.length > 0 && rows.every(isSel);
  rows.forEach(p => allOn ? S.sel.delete(selKey(p)) : S.sel.add(selKey(p)));
  renderPoints();
}

/* Shift-click extends from the last plainly-clicked row through the clicked
   one, over the rows as currently sorted and filtered. */
function selectRange(objid) {
  const rows = visiblePoints();
  const to = rows.findIndex(p => p.objid === objid);
  if (to < 0) return;
  let from = rows.findIndex(p => p.objid === S.selAnchor);
  if (from < 0) from = to;
  const [a, b] = from <= to ? [from, to] : [to, from];
  for (let i = a; i <= b; i++) S.sel.add(selKey(rows[i]));
  renderPoints();
}

function clearSel() { S.sel.clear(); renderPoints(); }

function renderSelBar() {
  const rows = selectedVisible();
  const n = rows.length;
  const bar = $('selBar');
  if (!bar) return;
  if (!n) { bar.hidden = true; return; }
  bar.hidden = false;
  $('selCount').textContent = T(`${n} valgt`, `${n} selected`);

  // Releasing only makes sense for commandable objects, and never in read-only
  // mode. Both controls hide together so the bar does not offer an action that
  // would only be refused.
  const skrivbare = rows.filter(p => p.writable).length;
  const vis = skrivbare > 0 && !S.readOnly;
  const sel = $('selPri'), btn = $('selRel');
  if (!sel.options.length) {
    sel.innerHTML = [...Array(16)].map((_, i) =>
      `<option value="${i + 1}"${i + 1 === 8 ? ' selected' : ''}>pri ${i + 1}</option>`).join('');
  }
  sel.hidden = !vis; btn.hidden = !vis;
  bar.querySelector('.selbar-skriv').hidden = !vis;
  btn.lastChild.nodeValue = skrivbare === n ? T('Frigi', 'Release') : T(`Frigi ${skrivbare}`, `Release ${skrivbare}`);
}

/* Handing control back after a test is the step that gets forgotten, and
   doing it one point at a time is how a plant is left commanded. The writes
   go out one after another rather than in parallel: the controller is the
   bottleneck anyway, the write log then reads in the order things happened,
   and a failure part-way names exactly which points were already released. */
async function releaseSelected() {
  // Which device this is about is settled once. Another may be opened while the releases go out, and it has the same object numbers.
  const adr = S.activeDev && S.activeDev.address, instans = instansFor(adr), rows = adr ? selectedVisible().filter(p => p.writable) : [];
  if (!rows.length) { toast(T('Ingen skrivbare punkter valgt', 'No writable points selected'), true); return; }
  if (S.readOnly) { toast(T('Lesemodus er på: skriving er blokkert', 'Read-only is on: writing is blocked'), true); return; }
  const pri = parseInt($('selPri').value, 10);
  const NL = String.fromCharCode(10);
  const vis = rows.slice(0, 8).map(p => ' , ' + (p.name || p.objid)).join(NL)
            + (rows.length > 8 ? NL + T(`  … og ${rows.length - 8} til`, `  … and ${rows.length - 8} more`) : '');
  const msg = T(`Frigi prioritet ${pri} på ${rows.length} punkter`, `Release priority ${pri} on ${rows.length} points`) + NL + NL
            + adr + NL + vis + NL + NL
            + T('Punktene faller tilbake til anleggets egen styring.', 'The points fall back to the plant’s own control.') + NL
            + T('Dette endrer et anlegg i drift. Fortsette?', 'This changes a plant in operation. Continue?');
  if (!await nabeBekreft(msg, {hold: true, art: 'frigi'})) return;

  const btn = $('selRel');
  btn.disabled = true;
  let ok = 0; const feil = [];
  try {
    for (let i = 0; i < rows.length; i++) {
      const p = rows[i];
      status(T(`Frigir ${i + 1} av ${rows.length}…`, `Releasing ${i + 1} of ${rows.length}…`));
      try {
        const r = await api('/api/write', {address: adr, instans, objid: p.objid,
                                           value: null, priority: pri, release: true});
        if (r.status === 'done') ok++;
        else feil.push((p.name || p.objid) + ': ' + (r.error || T('feilet', 'failed')));
      } catch (e) {
        feil.push((p.name || p.objid) + ': ' + e.message);
      }
    }
  } finally {
    btn.disabled = false;
  }
  // Samme signal som en enkeltskriving: regulatoren fikk noe.
  if (ok && !bevegelseAv()) {
    slaaPaaNytt(document.querySelector(
      `.dev[data-ip="${CSS.escape(adr)}"]`), 'mottok', 1040);
  }
  status(T(`${ok} av ${rows.length} frigitt på prioritet ${pri}`, `${ok} of ${rows.length} released at priority ${pri}`));
  toast(feil.length ? T(`${ok} frigitt, ${feil.length} feilet, se skriveloggen`, `${ok} released, ${feil.length} failed, see the write log`)
                    : T(`${ok} punkter frigitt på prioritet ${pri}`, `${ok} points released at priority ${pri}`), feil.length > 0);
  if (typeof hentMine === 'function') hentMine();
  if (S.activeDev && S.activeDev.address === adr) await refreshMany(rows.map(p => p.objid));
}

/* A channel on a bus coupler that has no number says why, and that goes with the value: when it is back, there is nothing to say any more. */
function taGrunn(p, grunner, ip) {
  if (!p.klemme) return false;
  const g = ((grunner || {})[ip] || {})[p.objid], for_ = `${p.reliability || ''}|${(p.status || []).join()}`;
  if (g) { p.reliability = g.r; p.status = g.f ? ['fault'] : []; p.mistet = g.sist; } else if (p.reliability) { delete p.reliability; delete p.mistet; p.status = []; }
  return for_ !== `${p.reliability || ''}|${(p.status || []).join()}`;
}
/* The points that answer now, with their values taken in. For what is written down as seen at this minute: a value from the memory is not that.
   Something heard in the last ten seconds is now. */
async function svarerNaa(objids) {
  const adr = S.activeDev && S.activeDev.address, ut = new Set(); if (!adr || iFortid()) return ut;
  const spor = objids.filter((o) => { const p = S.pointIndex.get(o), ny = p && p._t && Date.now() - p._t < 10000 && p.value !== null && p.value !== undefined; if (ny) ut.add(o); return p && !ny; });
  if (!spor.length) return ut;
  let d = null; try { d = await api('/api/poll', {targets: {[adr]: spor}, behold: true}); } catch { return ut; }
  const v = (d && d.values && d.values[adr]) || {};
  if (!S.activeDev || S.activeDev.address !== adr) return ut;
  for (const o of spor) { const p = S.pointIndex.get(o); if (p && v[o] !== undefined && v[o] !== null) { p.value = v[o]; p._t = Date.now(); taGrunn(p, d.grunner, adr); ut.add(o); } }
  return ut;
}
async function refreshMany(objids) {
  if (!S.activeDev || !objids.length) return;
  const adr = S.activeDev.address, d = await api('/api/poll', {targets: {[adr]: objids}});
  const v = d.values && d.values[adr];
  if (!v || !S.activeDev || S.activeDev.address !== adr) return;
  for (const [objid, val] of Object.entries(v)) {
    const p = S.pointIndex.get(objid);
    if (p) { p.value = val; p._t = Date.now(); taGrunn(p, d.grunner, adr); }
  }
  renderPoints(); renderInspector();
}

function pinSelected() {
  const rows = selectedVisible();
  if (!rows.length) { toast(T('Ingen punkter valgt', 'No points selected'), true); return; }
  let added = 0;
  rows.forEach(p => {
    if (S.watch.some(w => w.ip === S.activeDev.address && w.objid === p.objid)) return;
    S.watch.push({ip: S.activeDev.address, inst: instansFor(S.activeDev.address), objid: p.objid,
                  name: p.name || p.objid, unit: p.unit_symbol || '',
                  hist: [], value: p.value});
    added++;
  });
  // Ett fly per punkt blir et snoedrev naar man fester tjue; de tre foerste
  // sier hvor det bar, og resten teller toasten.
  rows.slice(0, 3).forEach((p, i) =>
    setTimeout(() => festFly(p.objid, p.name || p.objid), i * 70));
  renderWatch(); renderPoints();
  toast(added ? T(added + ' punkter festet', added + ' points pinned') : T('Alle var allerede festet', 'All were already pinned'));
}

/* Merker radene som faktisk ble kopiert. */
function merkKopiert(rows) {
  if (bevegelseAv() || !S.rowIndex) return;
  rows.forEach((p, i) => {
    const tr = S.rowIndex.get(p.objid);
    if (!tr) return;
    // Ovenfra og ned, men taket holder det under et halvt sekund selv om du
    // kopierer to tusen rader.
    setTimeout(() => slaaPaaNytt(tr, 'kopiert', 850), Math.min(i * 12, 420));
  });
}

function copySelected() {
  const rows = actionRows();
  const TAB = String.fromCharCode(9);
  const NL = String.fromCharCode(10);
  const head = ['objekt', 'navn', 'verdi', 'tilstandstekst', 'enhet', 'beskrivelse'].join(TAB);
  const body = rows.map(p => [p.objid, p.name || '', p.value ?? '', stateTextFor(p),
                              p.unit_symbol || '', p.description || ''].join(TAB));
  navigator.clipboard.writeText([head].concat(body).join(NL))
    .then(() => { merkKopiert(rows); toast(rows.length + ' rader kopiert - lim inn i Excel'); })
    .catch(() => toast('Kunne ikke kopiere', true));
}

/* ------------------------------------------------------------ context bar */
/* Model and firmware read once during the load and kept: the sort of thing
   you need when a controller misbehaves and someone asks what is actually
   installed. Hover gives the rest, including where it says it sits. */
function identBadge(ip) {
  const id = S.identity[ip];
  if (!id || IKKE_BACNET.test(ip)) return '';                    // a Modbus, KNX or M-Bus device has said this in fields of its own
  const kort = [id['model-name'], id['firmware-revision']].filter(v => v && !/^(n\/?a|none|-)$/i.test(String(v).trim())).join(', ');
  if (!kort) return '';
  const full = Object.entries(IDENT_LABELS)
    .filter(([k]) => id[k])
    .map(([k, label]) => `${label}: ${id[k]}`)
    .join(String.fromCharCode(10));
  return `<span class="tf"><small>${T('Modell', 'Model')}</small><b class="ctx-ident" title="${esc(full)}">${esc(kort)}</b></span>`;
}

function clockBadge(ip) {
  const sek = clockDrift(ip);
  if (sek === null || Math.abs(sek) < CLOCK_WARN) return '';
  const id = S.identity[ip] || {};
  const alvorlig = Math.abs(sek) > CLOCK_SEVERE;
  return `<button class="ctx-stat ${alvorlig ? 'bad' : 'warn'}" data-klokke="${esc(ip)}" title="${T('Enheten sier ', 'The device says ')}${
    esc(String(id['device-time'] || '?'))} ${T('ukeprogram og trendlogger følger denne klokka. Klikk for å stille den.',
    '- weekly schedules and trend logs follow this clock. Click to set it.')}${sommertidAvvik(sek) ? T(
      ' Klokka er riktig time, men feil sommertid eller tidssone: rett det i enheten, ellers kommer det tilbake. Står denne PC-en i en annen tidssone, kan det forklare timen.',
      ' The clock is an hour off: wrong daylight saving or time zone. Fix it in the device or it comes back. A PC in another time zone can also explain the hour.') : ''}">${KLOKKE_IKON} ${T('klokke', 'clock')} ${
    esc(klokkeTekst(sek, id['device-time']))}</button>`;
}

function renderCtx() {
  const el = $('ctxBar');
  if (S._ctxBytte) {
    S._ctxBytte = false;
    // Restart the animation: removing the class and forcing one layout is
    // what makes it run again on a second switch.
    el.classList.remove('byttet');
    void el.offsetWidth;
    if (!bevegelseAv()) el.classList.add('byttet');
  }
  const d = S.activeDev;
  if (!d) {
    el.style.removeProperty('--vc');
    el.innerHTML = '<span class="ctx-empty">Ingen enhet valgt</span>';
    return;
  }
  const v = gruppeFor(d);
  const flagg = flagCounts(S.points);
  const writable = S.points.filter(p => p.writable).length;
  // How it stands is said in the same place whether there is something to say or not.
  const tilst = Object.entries(FLAGS).filter(([f]) => flagg[f]);
  if (typeof huskBesok === 'function') huskBesok();
  el.style.setProperty('--vc', v.color);
  el.innerHTML = `
    <div class="ctx-tittel">
      <span class="ctx-linje"><span class="ctx-name" title="${esc(enhNavn(d) || '')}">${esc(enhNavn(d) || String(d.device_instance ?? '?'))}</span><button type="button" class="ctx-gi" data-ginavn="1">${egetNavn(d) ? T('Endre navn', 'Rename') : T('Gi navn', 'Name it')}</button></span>
      <span class="ctx-under">
        <span class="tf"><small>${v.prot && v.prot !== 'bacnet' && v.label === PROT_NAVN[v.prot] ? T('Buss', 'Bus') : T('Leverandør', 'Vendor')}</small><span class="vendor" style="--vc:${v.color};flex:0 0 auto"><i></i><span>${levLogo(v.label, v.color)}</span></span></span>
        ${d.object_name && enhNavn(d) !== d.object_name ? `<span class="tf"><small>${T('Navn i enheten', 'Name in the device')}</small><b>${esc(d.object_name)}</b></span>` : ''}
        ${protFelt(d)}
        <span class="tf"><small>${T('Adresse', 'Address')}</small><button type="button" class="ctx-ip ctx-web" data-web="${esc(webAdr(d))}" title="${esc(T('Åpne webgrensesnittet til regulatoren', 'Open the controller’s web interface'))}">${esc(webAdr(d))}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M5 2H2.5v7.5H10V7M7 2h3v3M10 2 5.6 6.4"/></svg></button></span>
        ${kortFelt(d)}
        <span class="tf"><small>${T('Punkter', 'Points')}</small><b>${S.points.length}</b></span>
        ${writable ? `<span class="tf"><small>${T('Skrivbare', 'Writable')}</small><b>${writable}</b></span>` : ''}
        ${identBadge(d.address)}
        ${tilst.length ? `<span class="tf ctx-tilst"><small>${T('Tilstand', 'State')}</small><span>${tilst.map(([f, m]) =>
      `<button type="button" class="ctx-stat ${m.cls}" data-flag="${f}" title="${T('Vis kun punkter ' + esc(m.label), 'Show only points ' + esc(oversettTekst(m.label, true)))}">${flagg[f]} ${esc(m.label)}</button>`).join('')}</span></span>` : ''}
        ${clockBadge(d.address)}
      </span>
    </div>
    ${(S.namePrefix && loadPrefs().shortNames !== false) ? `<span class="ctx-prefix" title="${T('Alle punktnavn på denne enheten starter med dette. Det er utelatt fra tabellen for lesbarhet, hold over et navn for å se det fullt ut.', 'Every point name on this device starts with this. It is left out of the table to keep it readable, hover a name to see it in full.')}">${esc(S.namePrefix)}…</span>` : ''}
`;

  el.querySelectorAll('[data-klokke]').forEach(b => b.onclick = () => stillKlokka(b.dataset.klokke));
  el.querySelectorAll('[data-liste]').forEach(b => b.onclick = () => (window.nabeListeInfo ? window.nabeListeInfo(b.dataset.liste, b.dataset.adr) : (b.dataset.liste === 'knx' ? window.aapneKnx() : window.aapneModbus())));
  // The address opens the controller's own web page, in the PC's browser.
  el.querySelector('[data-ginavn]').onclick = () => giNavn(d);
  el.querySelectorAll('[data-web]').forEach(b => b.onclick = async () => {
    b.classList.add('venter');
    try {
      const r = await api('/api/webside', {address: b.dataset.web});
      if (r.status === 'done') toast(T(`Åpner ${r.url}`, `Opening ${r.url}`));
      else toast(r.error || T('Fant ingen webside', 'Found no web page'), true);
    } catch (e) { toast(e.message, true); }
    b.classList.remove('venter');
  });
  // Clicking a count filters to it; clicking the one already active clears it,
  // so the same button gets you back out.
  el.querySelectorAll('[data-flag]').forEach(b => b.onclick = () => {
    const f = b.dataset.flag;
    settFlaggfilter(S.filters.flag === f ? '' : f);
    S.filters.q = ''; $('q').value = '';
  });
}

/* One place for "the flag filter changed", because asking who is holding a
   point only makes sense once you have asked to see the held ones - and the
   filter can be set from the counts, the menu and the command palette. */
function settFlaggfilter(f) {
  S.filters.flag = f;
  renderPoints();
  syncMenuStates();
  if (f === 'overridden' || f === 'out-of-service') hentTvungne();
}

/* Reusing points from the cache is what makes revisiting a device instant,
   but a value read twenty minutes ago looks exactly like one read now. On a
   plant in operation that is worse than showing nothing, so the age is stated
   and stale values are dimmed until a poll refreshes them. */
const FRESH_SECONDS = 60;

function valuesAge(ip) {
  const m = S.cacheMeta[ip];
  if (!m || !m.readAt) return null;
  return (Date.now() - m.readAt) / 1000;
}

function ageText(sek) {
  if (sek < 60) return T('nå nettopp', 'just now');
  if (sek < 5400) return T(`${Math.round(sek / 60)} min siden`, `${Math.round(sek / 60)} min ago`);
  return T(`${visTall(sek / 3600, 1)} t siden`, `${visTall(sek / 3600, 1)} h ago`);
}

/* Live polling rewrites the visible values, so while it runs they are current
   whatever the cache timestamp says. So are the ones in a drawing: nabe-folg.js
   reads all that is drawn again, round and round. The table has more in it. */
function markFreshness() {
  const ip = S.activeDev && S.activeDev.address, fulgt = !!ip && document.body.classList.contains('viser-skjema') && !!window.nabeFolg && window.nabeFolg.fersk(new Set([ip]));
  const taus = !!ip && (BACKEND_NEDE || (!!window.nabeKontakt && window.nabeKontakt.borte(ip))), sek = ip && (taus || !fulgt) ? valuesAge(ip) : null;
  const gammel = (!S.live || taus) && sek !== null && (BACKEND_NEDE || sek > FRESH_SECONDS) && !iFortid();
  document.body.classList.toggle('stale-values', !!gammel);
  const el = $('sbLive');
  if (!el) return;
  const base = S.live && BACKEND_NEDE ? T('Live venter', 'Live is waiting') : S.live ? (el.dataset.live ? oversettTekst(el.dataset.live, SPRAAK === 'en') : T('Live på', 'Live on')) : T('Live av', 'Live off');
  el.textContent = gammel && (sek > FRESH_SECONDS || !S.live) ? `${base}, ${T('verdier', 'values')} ${ageText(sek)}` : base;
  el.classList.toggle('stale', !!gammel);
  if (STATUS_NY && STATUS_NY.eldes) STATUS_NY();
}

/* BACnet status-flags are four different things, and lumping them together
   was actively misleading: on one controller 96 points were reported as "in
   alarm" when the truth was 77 in fault and 19 overridden, and none in alarm
   at all. Overridden in particular is what you are looking for when handing a
   plant back - it says someone has taken manual control of that point. */
const FLAGS = {
  'in-alarm':      {get label() { return T('i alarm', 'in alarm'); },           kort: 'alarm',    cls: 'bad'},
  'fault':         {get label() { return T('med feil', 'with a fault'); },      kort: 'feil',     cls: 'bad'},
  'overridden':    {get label() { return T('overstyrte', 'overridden'); },      kort: 'overstyrt', cls: 'warn'},
  'out-of-service':{get label() { return T('ute av drift', 'out of service'); }, kort: 'ute av drift', cls: 'warn'},
};
/* In alarm is one thing in the whole program: the flag the device sets, or an alarm point that stands. Most PLCs never set the flag, and
   then the drawing rang while the list beside it said that all was well. The other flags are only ever the device's own.
   And some set it on everything that is switched on: a pump that is told to run is not in alarm for that (`vanligFlagg` in nabe-tolk.js). */
const PAA_ENHET = Symbol('enhet');           // the address of the device a point belongs to, where nothing that writes points to a file sees it
const alarmSignal = (p) => !!window.nabeSkjema && window.nabeSkjema.staarIAlarm(p);
const vanligFlagg = (p) => !!window.nabeTolk && !!p.status && p.status.includes('in-alarm') && window.nabeTolk.vanligFlagg(p, !!window.nabeFlagg && window.nabeFlagg.mistro(p[PAA_ENHET]));
const hasFlag = (p, f) => (f === 'in-alarm' ? alarmSignal(p) || (!!p.status && p.status.includes(f) && !vanligFlagg(p) && !window.nabeTolk.bareSum(p)) : !!(p.status && p.status.includes(f)) && !(f === 'out-of-service' && window.nabeTolk.uteFraFabrikk(p)));
const flaggene = (p) => { const s0 = p.status || [], s = s0.includes('out-of-service') && window.nabeTolk.uteFraFabrikk(p) ? s0.filter((x) => x !== 'out-of-service') : s0, flagget = s.includes('in-alarm'); return alarmSignal(p) ? (flagget ? s : ['in-alarm', ...s]) : flagget && (vanligFlagg(p) || window.nabeTolk.bareSum(p)) ? s.filter((x) => x !== 'in-alarm') : s; };

/* An alarm and a fault are not the same thing, and a table that paints them alike
   says "something is wrong" about both. An alarm is the process: a value the
   device was told to call an alarm. A fault is the device saying it cannot trust
   the point: a sensor that is not connected, an output that is not configured.
   The first row class is for alarms, the second for faults alone. */
const flaggKlasse = (p) => hasFlag(p, 'in-alarm') ? 'alarm' : hasFlag(p, 'fault') ? 'fault' : '';

const EVENT_TEKST = {
  'offnormal': ['unormal', 'off-normal'], 'high-limit': ['over øvre grense', 'above high limit'],
  'low-limit': ['under nedre grense', 'below low limit'], 'life-safety-alarm': ['livssikkerhet', 'life safety'],
};

/* Why the flag is there, in a few words, from what the device itself says.
   Nothing until that has been read: a guess would be worse than a blank. */
function flaggArsak(p) {
  if (hasFlag(p, 'in-alarm')) {
    const e = p.event_state, a = p.alarm_value;
    const ord = e && EVENT_TEKST[e] ? T(...EVENT_TEKST[e]) : (e && e !== 'normal' ? String(e).replace(/-/g, ' ') : '');
    const av = a === 'active' ? T('alarm ved på', 'alarm when on') : a === 'inactive' ? T('alarm ved av', 'alarm when off') : '';
    return [ord, av].filter(Boolean).join(', ');
  }
  return window.nabeTolk.feilOrd(p);
}
/* «SD2T Romtemperatur»: which alarm class it is in and whether it has a trend, and then what it is. The code is for the SD system, so it
   stands back, and in a narrow table it stands down. The whole text is in the tooltip. */
const SD_KODE = /^(SD[0-9A-Z]{2})\s+(?=\S)/;
function beskrHtml(t) {
  const m = SD_KODE.exec(t);
  return m ? `<span class="sd-kode">${esc(m[1])} </span>${esc(t.slice(m[0].length))}` : esc(t);
}
function flaggTag(p) {
  const t = flaggArsak(p);
  return t ? ` <small class="flagg-arsak ${flaggKlasse(p)}">${esc(t)}</small>` : '';
}

function flagCounts(points) {
  const out = {};
  for (const p of points) for (const f of flaggene(p)) if (FLAGS[f]) out[f] = (out[f] || 0) + 1;
  return out;
}

/* Every point on a controller carries the controller's own name as the first
   segment of its own: 1421 points, 1421 copies of "563001-1OS001/", a quarter
   of every name spent on something the device list already tells you. Worse,
   text-overflow trims the tail, and the tail ("AI-4", "AV-256") is the only
   part that differs.

   So leading segments that are identical across every point are dropped from
   the rows and stated once above the table. The full name is still on the row
   as a tooltip, in the inspector, and in every export. */
function commonNamePrefix(points) {
  const navn = points.map(p => p.name).filter(Boolean);
  if (navn.length < 2) return '';
  let pre = navn[0];
  for (const n of navn) {
    let i = 0;
    while (i < pre.length && i < n.length && pre[i] === n[i]) i++;
    pre = pre.slice(0, i);
    if (!pre) return '';
  }
  // Only cut at a separator: trimming mid-token ("563001-1OS0") would be
  // worse than not trimming at all.
  const kutt = Math.max(pre.lastIndexOf('/'), pre.lastIndexOf('.'));
  if (kutt < 2) return '';
  pre = pre.slice(0, kutt + 1);
  // 360.002 is one number with a point in it. Cut in the middle, «360.» stood over the table and «002-RT401» in it.
  if (/(^|\D)\d{3}\.$/.test(pre) && navn.some((n) => /^\d{2,4}(?!\d)/.test(n.slice(pre.length)))) pre = pre.replace(/\d{3}\.$/, '');
  return pre.length > 2 ? pre : '';
}

function shortName(p) {
  const n = p.name || '';
  if (loadPrefs().shortNames === false) return n;
  return (S.namePrefix && n.startsWith(S.namePrefix)) ? n.slice(S.namePrefix.length) : n;
}

/* "Ingen treff" is the same sentence whether you mistyped a search or the
   plant simply has nothing in alarm, and those deserve different reactions.
   Say which filter came up empty, and offer the way back out. */
function emptyResultView() {
  const f = S.filters;
  const aktive = [];
  if (f.flag) aktive.push(FLAGS[f.flag].label);
  if (f.writable) aktive.push('skrivbare');
  if (f.diff) aktive.push('endret siden snapshot');
  if (f.type) aktive.push(f.type);

  let tittel, hjelp = '';
  if (f.q.trim() && !aktive.length) {
    tittel = T(`Ingen punkter matcher «${esc(f.q.trim())}»`, `No points match “${esc(f.q.trim())}”`);
    hjelp = T('Søket dekker navn, beskrivelse og objekt-ID på denne enheten. '
          + 'Flere ord må alle treffe, uansett rekkefølge, «360.001 RT601» '
          + 'finner punkter som inneholder begge. Sett minus foran et ord for '
          + 'å utelate det. Trykk Ctrl+F for å søke i alle leste enheter.',
          'The search covers name, description and object ID on this device. '
          + 'Several words must all match, in any order, “360.001 RT601” '
          + 'finds points that contain both. Put a minus in front of a word to '
          + 'leave it out. Press Ctrl+F to search every device read.');
  } else if (aktive.length && !f.q.trim()) {
    tittel = aktive.length === 1 && f.flag
      ? T(`Ingen punkter ${esc(FLAGS[f.flag].label)} på denne enheten`, `No points ${esc(oversettTekst(FLAGS[f.flag].label, true))} on this device`)
      : T(`Ingen punkter igjen etter filteret (${esc(aktive.join(' + '))})`, `No points left after the filter (${esc(aktive.join(' + '))})`);
  } else if (aktive.length) {
    tittel = T(`Ingen treff på «${esc(f.q.trim())}» blant ${esc(aktive.join(' + '))}`, `No matches for “${esc(f.q.trim())}” among ${esc(aktive.join(' + '))}`);
  } else {
    tittel = 'Ingen treff';
  }
  const knapp = (f.q.trim() || aktive.length)
    ? '<button class="btn" id="emptyClear" style="margin-top:12px">Nullstill filter</button>' : '';
  return `<div class="empty"><div style="color:var(--fg-2)">${tittel}</div>${
    hjelp ? `<div style="margin-top:7px;font-size:11px;line-height:1.6">${hjelp}</div>` : ''}${knapp}</div>`;
}

/* ------------------------------------------------------- continuous rescan */
/* On a link that drops in and out, a single sweep is a snapshot of luck: the
   same plant answered with 13 devices one minute and 20 the next during
   testing. So the range is swept again in the background and the results are
   merged rather than replaced - a device that answered once is never dropped
   from the list, only marked as not answering now.

   What you end up with is the union of everything seen, plus an honest record
   of how reliably each one answers. On a good network nothing changes and the
   loop costs one sweep every few minutes; on a bad one it is the difference
   between guessing and knowing. */
const RESCAN = {on: false, timer: null, running: false, runs: 0, last: 0};
const RESCAN_HISTORY = 10;        // how many sweeps the presence record keeps

function rescanIntervalMs() {
  return Math.max(60, parseInt(loadPrefs().rescanSec, 10) || 180) * 1000;
}

function noteSeen(ip, sett) {
  const d = S.devices.find(x => x.address === ip);
  if (!d) return;
  d._seen = (d._seen || []).concat(sett ? 1 : 0).slice(-RESCAN_HISTORY);
  if (sett) d._lastSeen = Date.now();
}

/* "Answered 7 of the last 10" says something a green dot cannot. */
function presence(d) {
  const h = d._seen || [];
  if (h.length < 2) return null;
  return {svar: h.reduce((a, b) => a + b, 0), av: h.length, naa: h[h.length - 1] === 1};
}

async function rescanOnce(manuell) {
  if (RESCAN.running || S.job || S.scanJob || iFortid()) return;
  const omraader = parseRanges($('rangeInput').value);
  if (!omraader.length || !S.connected) return;
  RESCAN.running = true;
  $('devRescan')?.classList.add('snurrer');
  try {
    // Every range is covered, or a device on the second subnet would be
    // reported as missing on every round simply because nobody looked.
    const funnet = new Set();
    for (const subnet of omraader) {
      // Out of the adapter that reads this range, not wherever the routing table points:
      // a full-tunnel VPN has no route of its own to the plant behind it.
      const dv = S.devices.find(d => d._range === subnet && S.via && S.via[d.address]);
      const kropp = {subnet, mode: 'unicast_sweep', per_host_timeout: 0.6, concurrency: 40, thorough: false};
      if (dv) kropp.via = S.via[dv.address];
      const started = await api('/api/scan', kropp);
      if (started.status !== 'started') continue;
      let res = null;
      for (let i = 0; i < 400; i++) {
        await new Promise(r => setTimeout(r, 500));
        const j = await (await fetch('/api/job/' + started.job_id)).json();
        if (j.status !== 'running') { res = j.result; break; }
        // A foreground load or a scan started while we were sweeping: it wins.
        if (S.job || S.scanJob) { api('/api/job/' + started.job_id + '/cancel').catch(() => {}); return; }
      }
      if (!res || res.status !== 'done') continue;
      for (const d of res.devices || []) {
        funnet.add(d.address);
        if (!S.devices.some(x => x.address === d.address)) {
          // Something new answered - keep whatever the scan learned about it.
          // Same flag the scan uses, so a controller that turns up while the
          // network is being watched arrives the way every other one does
          // rather than simply being there on the next redraw.
          S.devices.push(Object.assign({}, d, {_range: subnet, _seen: [], _ny: true})); merkHvem(d);
        }
      }
    }
    // The known devices are asked one by one as well: the sweep is quick and loses the odd
    // one, and "did not answer" should not rest on that.
    try {
      const sv = await api('/api/svar', {adresser: S.devices.map(d => d.address)});
      for (const [a, ok] of Object.entries((sv && sv.svar) || {})) if (ok) funnet.add(a);
    } catch { /* the sweep alone then */ }
    for (const d of S.devices) if (erBacnet(d)) noteSeen(d.address, funnet.has(d.address));

    RESCAN.runs++; RESCAN.last = Date.now();
    ordneEnheter(); renderDevices(); renderRescanStatus();
    if (manuell) {
      const borte = S.devices.filter(d => { const p = presence(d); return p && !p.naa; }).length;
      toast(T(`${funnet.size} av ${S.devices.length} svarte`, `${funnet.size} of ${S.devices.length} answered`) + (borte ? T(`, ${borte} svarte ikke`, `, ${borte} did not answer`) : ''));
    }
  } catch (e) {
    if (manuell) toast(T('Skann feilet: ', 'Scan failed: ') + e.message, true);
  } finally {
    RESCAN.running = false;
    const kn = $('devRescan');
    if (kn) {
      kn.classList.remove('snurrer');
      const k = new Date().toLocaleTimeString(SPRAAK === 'en' ? 'en-GB' : 'no', {hour: '2-digit', minute: '2-digit'});
      kn.title = T(`Søk etter enheter nå, sist sjekket ${k}`, `Look for devices now, last checked ${k}`);
    }
  }
}

function rescanStart() {
  rescanStop();
  RESCAN.on = true;
  RESCAN.timer = setInterval(() => rescanOnce(false), rescanIntervalMs());
  savePrefs({rescan: true});
  renderRescanStatus(); syncMenuStates();
  rescanOnce(false);
}
function rescanStop() {
  RESCAN.on = false;
  if (RESCAN.timer) clearInterval(RESCAN.timer);
  RESCAN.timer = null;
  savePrefs({rescan: false});
  renderRescanStatus(); syncMenuStates();
}

function renderRescanStatus() {
  const el = $('sbRescan');
  if (!el) return;
  if (!RESCAN.on) { el.hidden = true; return; }
  const borte = S.devices.filter(d => { const p = presence(d); return p && !p.naa; }).length;
  const html = T(`overvåker, ${RESCAN.runs} ${RESCAN.runs === 1 ? 'runde' : 'runder'}`, `watching, ${RESCAN.runs} ${RESCAN.runs === 1 ? 'round' : 'rounds'}`) + (borte ? T(`, <b>${borte}</b> svarer ikke`, `, <b>${borte}</b> not answering`) : '');
  el.hidden = false;
  el.classList.toggle('stale', borte > 0);
  if (el.innerHTML !== html) el.innerHTML = html;
}

/* ------------------------------------------------------------------ notes */
/* What you noticed at ten in the morning, still there when you write the
   report at four - and when a colleague opens the same site next month.
   Stored on the server, so it survives a cleared cache, a new laptop and a
   restart of anything.

   Keyed on address and instance together: a note belongs to one controller,
   and on a plant network both are fixed. If a device is re-addressed the note
   does not follow it, which is honest - it would be worse to attach a note to
   whatever answers on that IP next. */
function noteKey(d) {
  if (!d) return '';
  return d.address + '|' + (d.device_instance == null ? '?' : d.device_instance);
}
function noteFor(d) {
  const n = S.notes[noteKey(d)];
  return n ? n.text : '';
}

/* Ditt eget navn på en enhet. Seks undersentraler som alle heter Beckhoff_0 skilles bare av en adresse ingen husker. Navnet
   ligger sammen med notatene, så det følger anlegget og kollegaene, og enheten selv beholder navnet sitt. */
const egetNavn = (d) => (d && (S.notes['navn|' + noteKey(d)] || {}).text) || '';
/* A controller nobody has given a name answers with its type number, or with its address: three heat pumps in a row were all POL468.85/MCQ. What it
   is says more, and that is known as soon as its points are read. What it calls itself stands in the header. */
const TYPENAVN = /^(\d+\.\d+\.\d+\.\d+( #\d+)?|(Siemens |Daikin )?POL\d{3}[.\/_]\S*|Daikin MicroTech( CZ)?)$/i;
function hvaDenEr(d) {
  const l = S.cache[d.address], F = l ? window.nabeTolk.fabrikk(l.find((p) => p && p._fab)) : ''; if (!F) return '';
  const s = window.nabeSkjema.systemeneI(l, d.object_name).find((x) => x.maskin); return !s ? '' : s.maskin.varmer ? T(`${F} varmepumpe`, `${F} heat pump`) : T(`${F} kjølemaskin`, `${F} chiller`);
}
const navnSelv = (d) => (!d ? '' : TYPENAVN.test(d.object_name || '') ? hvaDenEr(d) || d.object_name : d.object_name || '');
const enhNavn = (d) => egetNavn(d) || navnSelv(d);
async function giNavn(d) {
  const naa = egetNavn(d);
  const n = await nabeSpor(T(`Hva kaller du ${d.object_name || utenPrefiks(d.address)}? Navnet vises bare i NABE, ingenting endres i enheten.`, `What do you call ${d.object_name || utenPrefiks(d.address)}? The name is only shown in NABE, nothing is changed in the device.`), naa || d.object_name || '', T('Lagre', 'Save'));
  if (n === null || n === undefined) return;
  const nytt = String(n).trim().slice(0, 60);
  const r = await api('/api/notes', {key: 'navn|' + noteKey(d), text: nytt === d.object_name ? '' : nytt});
  if (r.status !== 'done') { toast(r.error || T('Kunne ikke lagre navnet', 'Could not save the name'), true); return; }
  S.notes = r.notes || {}; S.noteSync = r.sync || null;
  renderDevices(); if (S.activeDev) renderCtx(); else renderPoints();
}

async function lastNotater() {
  try {
    const d = await (await fetch('/api/notes')).json();
    if (d.status === 'done') {
      S.notes = d.notes || {};
      S.noteSync = d.sync || null;
      S.noteUpstream = d.upstream || '';
      renderDevices();
    }
  } catch { /* uten notater fungerer alt annet som før */ }
}

async function lagreNotat(dev, tekst) {
  const key = noteKey(dev);
  if (!key) return;
  const d = await api('/api/notes', {key, text: tekst});
  if (d.status !== 'done') { toast(d.error || T('Kunne ikke lagre notatet', 'Could not save the note'), true); return false; }
  S.notes = d.notes || {};
  S.noteSync = d.sync || null;
  renderDevices();
  return true;
}

/* Whether the note reached the shared server is not a detail the writer can
   be left guessing about: a note that only exists on one laptop is the exact
   failure this feature is meant to prevent. */
function noteSyncTekst() {
  if (!S.noteUpstream) return '';
  const s = S.noteSync || {};
  if (s.state === 'ok') return T('delt med fellesserveren', 'shared with the common server');
  if (s.state === 'ikke delt') return T('lagret her, men ikke delt, fellesserveren svarte ikke', 'saved here, but not shared, the common server did not answer');
  if (s.state === 'frakoblet') return T('lagret her, fellesserveren er ikke tilgjengelig', 'saved here, the common server is not available');
  return T('lagret her', 'saved here');
}

/* ------------------------------------------------------------ dialog focus */
/* Tab used to walk straight out of an open dialog and into the controls
   behind it, which for a keyboard user means losing the dialog without
   closing it. Focus is kept inside while one is open, and handed back to
   whatever opened it on the way out. */
let FOKUS_FOER_DIALOG = null;
let SISTE_FOKUS_UTENFOR = null;

/* Recorded as it happens rather than when a dialog opens: by then the dialog
   has already moved focus to itself, and we would be remembering the dialog
   instead of the field the user came from. */
document.addEventListener('focusin', e => {
  if (!e.target.closest || !e.target.closest('[role="dialog"]')) {
    SISTE_FOKUS_UTENFOR = e.target;
  }
}, true);

function dialogElementer(d) {
  return [...d.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter(e => !e.disabled && e.offsetWidth > 0 && e.offsetHeight > 0);
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Tab') return;
  const d = [...document.querySelectorAll('[role="dialog"]')].find(x => !x.hidden);
  if (!d) return;
  const felt = dialogElementer(d);
  if (!felt.length) return;
  const forste = felt[0], siste = felt[felt.length - 1];
  if (e.shiftKey && document.activeElement === forste) { e.preventDefault(); siste.focus(); }
  else if (!e.shiftKey && document.activeElement === siste) { e.preventDefault(); forste.focus(); }
  else if (!d.contains(document.activeElement)) { e.preventDefault(); forste.focus(); }
}, true);

// Remembers where focus was so closing a dialog does not dump the user at the
// top of the page.
new MutationObserver(muts => {
  for (const m of muts) {
    const d = m.target;
    if (!d.matches || !d.matches('[role="dialog"]')) continue;
    if (!d.hidden) {
      FOKUS_FOER_DIALOG = FOKUS_FOER_DIALOG || SISTE_FOKUS_UTENFOR || document.activeElement;
      const f = dialogElementer(d);
      if (f.length && !d.contains(document.activeElement)) f[0].focus();
    } else if (FOKUS_FOER_DIALOG) {
      const aapen = [...document.querySelectorAll('[role="dialog"]')].some(x => !x.hidden);
      if (!aapen) {
        try { FOKUS_FOER_DIALOG.focus(); } catch {}
        FOKUS_FOER_DIALOG = null;
      }
    }
  }
}).observe(document.body, {attributes: true, attributeFilter: ['hidden'], subtree: true});

/* Clicking the dark area outside a dialog closes it. Every other tool on a
   technician's screen behaves this way, and without it the only way out is a
   button in one corner - which is exactly the complaint. Escape already
   worked; this is the same escape hatch for the mouse. */
const DIALOG_LUKK = {
  schOverlay: () => closeSchedules(),
  temaOverlay: () => closeTema(),
  edeOverlay: () => closeEde(),
  kurverOverlay: () => window.nabeKurver?.lukk(),
  cmdOverlay: () => closeCmd(),
  colsOverlay: () => closeCols(),
  gsOverlay: () => closeGlobal(),
  zoomOverlay: () => closeZoom(),
};
Object.entries(DIALOG_LUKK).forEach(([id, lukk]) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('mousedown', e => {
    // Only a press that both starts and ends on the backdrop counts, so a
    // drag that began inside the dialog does not dismiss it.
    if (e.target !== el) return;
    const opp = ev => {
      document.removeEventListener('mouseup', opp, true);
      if (ev.target === el) lukk();
    };
    document.addEventListener('mouseup', opp, true);
  });
});

/* -------------------------------------------------------------- bilder */
/* Images live under their own storage key, never in the preferences.

   localStorage gives an origin a handful of megabytes, and a write that goes
   over throws. savePrefs swallows that exception - so a background image put
   in the same object would not merely fail to save: it would take the range
   you scan, your column layout and every colour with it, silently. Separate
   keys mean a picture too large can only ever lose the picture. */
const BILDE_KEY = 'nm-bacnet-bilder';
const BILDE_MAKS = {bg: [1920, 1200], logo: [96, 96], banner: [1600, 120]};

function lastBilder() {
  try { return JSON.parse(localStorage.getItem(BILDE_KEY)) || {}; } catch { return {}; }
}
function lagreBilde(navn, dataUri) {
  const b = lastBilder();
  if (dataUri) b[navn] = dataUri; else delete b[navn];
  try {
    localStorage.setItem(BILDE_KEY, JSON.stringify(b));
    return true;
  } catch {
    toast('Bildet er for stort til å lagres, prøv et mindre', true);
    return false;
  }
}

/* Scale down before storing. A phone photo is several megabytes of base64,
   which is most of the quota for a picture nobody will look at closely. */
function skalerBilde(fil, maks) {
  return new Promise((ok, nei) => {
    const les = new FileReader();
    les.onerror = () => nei(new Error('kunne ikke lese filen'));
    les.onload = () => {
      const img = new Image();
      img.onerror = () => nei(new Error('ikke et bilde'));
      img.onload = () => {
        const [mw, mh] = maks;
        const f = Math.min(1, mw / img.width, mh / img.height);
        const w = Math.round(img.width * f), h = Math.round(img.height * f);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        // PNG for anything small enough to have sharp edges (a logo), JPEG
        // for photographs - a photo as PNG is several times the size.
        const stor = w * h > 90000;
        ok(c.toDataURL(stor ? 'image/jpeg' : 'image/png', 0.82));
      };
      img.src = les.result;
    };
    les.readAsDataURL(fil);
  });
}

/* Take an image from wherever it comes: the picker, a drag onto the row, or
   the clipboard. The picker alone was the whole story, and a file input that
   is never put in the document is exactly the case browsers have been
   tightening up on - it stayed silent instead of opening. It is attached now,
   and it is no longer the only way in: dropping a file on the row or pasting a
   screenshot both work, which is how anyone actually has an image to hand. */
async function taImot(navn, fil, etterpaa) {
  if (!fil) return;
  if (!/^image\//.test(fil.type || '')) {
    toast('Det er ikke et bilde', true);
    return;
  }
  try {
    const uri = await skalerBilde(fil, BILDE_MAKS[navn] || [1200, 1200]);
    const kb = Math.round(uri.length * 0.75 / 1024);
    if (navn === 'bg') savePrefs({bgSnitt: await snittFarge(uri)});
    if (lagreBilde(navn, uri)) {
      brukTema();
      if (etterpaa) etterpaa();
      toast(T(`Bilde lagt inn (${kb} kB)`, `Picture added (${kb} kB)`));
    }
  } catch (e) {
    toast('Kunne ikke lese bildet: ' + e.message, true);
  }
}

function velgBilde(navn, etterpaa) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/*';
  // Attached and hidden: a detached input is the version that quietly does
  // nothing in current Chrome.
  inp.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0';
  document.body.appendChild(inp);
  const rydd = () => { try { inp.remove(); } catch {} };
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    rydd();
    if (!f) return;
    await taImot(navn, f, etterpaa);
  };
  // If the dialog is dismissed without picking, the element still has to go.
  window.addEventListener('focus', () => setTimeout(rydd, 2000), {once: true});
  if (typeof inp.showPicker === 'function') {
    try { inp.showPicker(); return; } catch { /* faller tilbake under */ }
  }
  inp.click();
}

function lesbarhetRad(p) {
  const k = lesbarhet(p);
  const tall = medKomma(k.toFixed(1));
  if (k >= 4.5) {
    return `<div class="tema-hjelp">${T('Tekst mot bakgrunn:', 'Text against the background:')} <b>${tall}:1</b>, ${T('lesbar', 'readable')}</div>`;
  }
  return `<div class="tema-advarsel">
    Tekst mot bakgrunn: <b>${tall}:1</b>. Under 4,5:1 blir punktlista tung å lese.
    <button class="btn" id="temaFiks">Fiks lesbarheten</button></div>`;
}

/* Whether the text still reads over the picture.

   The old warning guessed from two slider positions: a lot of transparency
   plus little dimming, therefore probably bad. But a dark photograph at 60 %
   is perfectly readable and a bright one at 20 % is not - the picture decides,
   and the picture is right here to be measured. So the layers are composed the
   way the browser composes them (image over background, scrim over that,
   surface over that) and the real ratio comes out the far end.

   Measured with the whole stack at their current settings, this is the number
   that decides whether a technician can read the point list at all. */
function snittFarge(dataUri) {
  return new Promise(ok => {
    const img = new Image();
    img.onerror = () => ok(null);
    img.onload = () => {
      const c = document.createElement('canvas');
      // 16x16 is enough for an average and costs nothing.
      c.width = 16; c.height = 16;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, 16, 16);
      try {
        const d = g.getImageData(0, 0, 16, 16).data;
        let r = 0, gr = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; }
        const n = d.length / 4;
        ok([Math.round(r / n), Math.round(gr / n), Math.round(b / n)]);
      } catch { ok(null); }
    };
    img.src = dataUri;
  });
}

function relLum([r, g, b]) {
  const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function rgbAv(farge) {
  const h = hexAv(farge);
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const bland = (over, under, a) => over.map((x, i) => x * a + under[i] * (1 - a));

/* The ratio body text ends up with, given the picture and every slider. */
function lesbarhet(p) {
  p = p || loadPrefs();
  const snitt = p.bgSnitt;
  const flate = rgbAv(temaVerdi('--panel'));
  /* The dimmest text decides, not the brightest. Measuring --fg said the page
     was readable while every unit symbol, column header and status line in
     --fg-3 was still lost in the picture - the fix stopped one step early
     because it was watching the wrong text. */
  const tekst = rgbAv(temaVerdi('--fg-3'));
  if (!snitt || !lastBilder().bg) {
    const l1 = relLum(tekst), l2 = relLum(flate);
    return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
  }
  let c = bland(snitt, rgbAv(temaVerdi('--bg')), (p.bgStyrke ?? 40) / 100);
  c = bland([0, 0, 0], c, (p.bgMorkne ?? 0) / 100);
  c = bland(flate, c, 1 - (p.flateGjennom ?? 0) / 100);
  const l1 = relLum(tekst), l2 = relLum(c);
  return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
}

/* Raise the dimming until the text passes - the one slider that always helps,
   and the smallest value that does, so the picture stays as visible as it can. */
function fiksLesbarhet() {
  const p = loadPrefs();
  for (let m = p.bgMorkne ?? 0; m <= 80; m += 5) {
    if (lesbarhet(Object.assign({}, p, {bgMorkne: m})) >= 4.5) {
      savePrefs({bgMorkne: m});
      brukTema();
      tegnTema();
      toast(T(`Mørklegging satt til ${m} %, teksten er lesbar igjen`, `Dimming set to ${m} %, the text is readable again`));
      return;
    }
  }
  // Dimming alone was not enough; the surfaces have to close up too.
  savePrefs({bgMorkne: 80, flateGjennom: Math.max(0, (p.flateGjennom ?? 0) - 30)});
  brukTema();
  tegnTema();
  toast('Bildet er for lyst, dempet det og gjorde flatene mer dekkende', true);
}

function rgbaAv(hex, alfa) {
  const h = hexAv(hex);
  const n = parseInt(h.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alfa})`;
}

/* Everything that is not a colour token: pictures, corner radius, the name in
   the top bar. Called from brukTema so there is one entry point for "make the
   page look like the saved settings". */
/* The one place the mark in the top bar is written.

   There were two: this, and the start-up check for a logo file next to the
   server. They fought, and the start-up one won because it ran last and
   removed the element the other needed. */
let LOGO_FRA_SERVER = null;

function settMerke(kilde) {
  const merke = $('brandMark');
  if (!merke) return;
  if (kilde) {
    const img = merke.querySelector('img');
    if (img && img.getAttribute('src') === kilde) return;   // allerede riktig
    merke.innerHTML = '';
    const ny = new Image();
    ny.alt = '';
    ny.src = kilde;
    merke.appendChild(ny);
    merke.classList.add('eget-bilde');
  } else if (merke.querySelector('img') || !merke.querySelector('svg.nabe')) {
    // No logo of your own: NABE goes back on.
    merke.innerHTML = NABE_SVG;
    merke.classList.remove('eget-bilde');
  }
}
// Taken from the page before anything can replace it.
const NABE_SVG = document.querySelector('#brandMark svg.nabe')?.outerHTML || 'N';

function brukUtseende() {
  const p = loadPrefs();
  const b = lastBilder();
  const rot = document.documentElement;

  // --- bakgrunnsbilde ---
  const lag = $('bgLag'), skjerm = $('bgScrim');
  if (lag) {
    if (b.bg) {
      const modus = p.bgModus || 'dekk';
      lag.style.backgroundImage = `url("${b.bg}")`;
      lag.style.backgroundSize = modus === 'fliser' ? 'auto'
                               : modus === 'tilpass' ? 'contain' : 'cover';
      lag.style.backgroundRepeat = modus === 'fliser' ? 'repeat' : 'no-repeat';
      lag.style.opacity = (p.bgStyrke ?? 40) / 100;
      lag.style.filter = p.bgUskarp ? `blur(${p.bgUskarp}px)` : '';
      lag.hidden = false;
    } else {
      lag.hidden = true;
      lag.style.backgroundImage = '';
    }
  }
  if (skjerm) {
    const m = (p.bgMorkne ?? 0) / 100;
    skjerm.hidden = !b.bg || m <= 0;
    skjerm.style.background = `rgba(0,0,0,${m})`;
  }

  /* Surfaces have to let some light through or the picture is only visible in
     the gaps. Read the tokens after the colour overrides have been applied,
     so this works on top of whatever palette is in force. */
  const gjennom = Math.min(70, Math.max(0, p.flateGjennom ?? 0));
  document.body.classList.toggle('gjennomsiktig', !!b.bg && gjennom > 0);
  if (b.bg && gjennom > 0) {
    const a = 1 - gjennom / 100;
    ['--panel', '--raised', '--bg'].forEach(t => {
      rot.style.setProperty(t, rgbaAv(temaVerdi(t), a));
    });
  }

  // --- hjornerunding ---
  rot.style.removeProperty('--radius');
  if (p.radius !== undefined && p.radius !== null) {
    rot.style.setProperty('--radius', p.radius + 'px');
  }

  // --- toppbaren ---
  // Chosen picture first, then whatever the server has, then the letter.
  settMerke(b.logo || LOGO_FRA_SERVER || null);
  const topp = document.querySelector('.topbar');
  if (topp) {
    topp.style.backgroundImage = b.banner ? `url("${b.banner}")` : '';
    topp.style.backgroundSize = 'cover';
    topp.style.backgroundPosition = 'center';
  }
  const tittel = document.querySelector('.brand-text b');
  if (tittel) tittel.textContent = p.tittel || 'NABE';
  const under = $('brandSub');
  if (under && p.undertittel !== undefined) under.textContent = p.undertittel;
}

/* ---------------------------------------------------- enheter som lander */
/* A controller that answers arrives from the button that called it.

   It flies as a copy in a layer over the whole window, not as the card itself:
   the device pane clips its contents, so a card animating up towards the top
   bar disappeared at the pane's edge the moment it left. The real card waits
   invisible and is revealed the instant the copy lands on it, so nothing
   flickers and the list never reflows.

   Positions are measured after layout - a row has no position until it is in
   the document - which is why this runs on the next frame rather than while
   the markup is being written. */
/* The class comes off the element, but the flag lives on the device object -
   and that is what renderDevices reads. Leaving it set meant the next redraw
   during the same sweep put the class straight back and the card flew again,
   over and over, for as long as the scan ran. A controller arrives once. */
function glemNy(el) {
  const ip = el.dataset.ip;
  const d = S.devices.find(x => x.address === ip);
  if (d) delete d._ny;
}

/* Kan kortet faktisk SES der det ligger?

   getBoundingClientRect paa kortet sier ingenting om noe over det klipper det
   bort. Et kort i en sammenslaatt leverandorgruppe har full hoyde og bredde -
   det er innpakningen som er null - saa vakten mot nullstore kort slapp det
   rett igjennom. Kortet floy tvers over skjermen og landet paa et sted der det
   ikke er noe aa se.

   Det var ikke et problem for trekkspillet kom: en sammenslaatt gruppe utelot
   kortene fra dokumentet, saa de ble aldri funnet. Naa ligger de der, og da maa
   spoersmaalet stilles ordentlig.

   Samme vakt dekker kort som er rullet ut av syne i en lang liste - de har
   ogsaa full storrelse og er like lite synlige. */
function synligIListen(el) {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return false;

  // Sammenslaatt gruppe. Klassen er fasit; hoyden er midt i en overgang naar
  // gruppa nettopp ble lukket, og da svarer geometrien feil.
  if (el.closest('.vgroup.av, .fold.av')) return false;

  // Rullet ut av syne. Halve kortet maa vaere innenfor for at en landing der
  // skal bety noe.
  const liste = document.getElementById('devList');
  if (liste) {
    const lr = liste.getBoundingClientRect();
    const innenfor = Math.min(r.bottom, lr.bottom) - Math.max(r.top, lr.top);
    if (innenfor < r.height * 0.5) return false;
  }
  return true;
}

/* Arrivals. A device that answers opens its own place in the list and comes into sight there, while its square in the
   address map lights up. Nothing flies: where it stands is where it came. */
const ANKOMST = new Map();          // nøkkel → {t0, innhold}
const ANKOMST_MS = 420;
const ANKOMST_KURVE = 'cubic-bezier(.2,.8,.2,1)';

function ankomstNokkel(el) {
  return el.classList.contains('vgroup')
    ? 'g:' + (el.querySelector('[data-vendor]')?.dataset.vendor || '')
    : 'd:' + el.dataset.ip;
}

function spillAnkomst(el, t0, innhold) {
  const h = el.offsetHeight;
  if (!h) return;
  const cs = getComputedStyle(el);
  el.style.overflow = 'hidden';
  el.style.boxSizing = 'border-box';
  const fra = {height: '0px', paddingTop: '0px', paddingBottom: '0px'};
  const til = {height: h + 'px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom};
  const ramme = innhold
    ? [{...fra, opacity: 0, transform: 'translateY(-6px)'}, {opacity: 0, offset: 0.35},
       {...til, opacity: 1, transform: 'none'}]
    : [fra, til];
  const anim = el.animate(ramme, {duration: ANKOMST_MS, easing: ANKOMST_KURVE, fill: 'backwards'});
  anim.id = 'ankomst';
  anim.currentTime = performance.now() - t0;
  const rydd = () => { el.style.overflow = ''; el.style.boxSizing = ''; };
  anim.onfinish = rydd;
  anim.oncancel = rydd;
}

function fortsettAnkomster() {
  if (!ANKOMST.size) return;
  const naa = performance.now();
  for (const [k, a] of ANKOMST) {
    if (naa - a.t0 > ANKOMST_MS + 200) { ANKOMST.delete(k); continue; }
    const el = k.startsWith('g:')
      ? document.querySelector(`#devList [data-vendor="${CSS.escape(k.slice(2))}"]`)?.closest('.vgroup')
      : document.querySelector(`#devList .dev[data-ip="${CSS.escape(k.slice(2))}"]`);
    if (el && !el.getAnimations().some(x => x.id === 'ankomst')) spillAnkomst(el, a.t0, a.innhold);
  }
}

/* foer: the vendor groups on screen before this redraw. A device that brings a
   new vendor brings its heading with it, so the heading opens first. */
function flyInnNye(foer) {
  const nye = [...document.querySelectorAll('.dev.ny')];
  if (!nye.length) return;
  nye.forEach(e => { e.classList.remove('ny'); glemNy(e); });
  if (bevegelseAv()) return;

  const start = performance.now();
  let nr = 0;
  for (const el of nye) {
    if (!synligIListen(el)) continue;
    const t0 = start + Math.min(nr++ * 45, 360);
    const gruppe = el.closest('.vgroup');
    const navn = gruppe?.querySelector('[data-vendor]')?.dataset.vendor;
    const ny = gruppe && foer && !foer.has(navn);
    const maal = ny ? gruppe : el;
    const k = ankomstNokkel(maal);
    if (ANKOMST.has(k)) continue;
    ANKOMST.set(k, {t0, innhold: true});
    spillAnkomst(maal, t0, true);
  }
}

function synligeGrupper() {
  return new Set([...document.querySelectorAll('#devList [data-vendor]')].map(b => b.dataset.vendor));
}

/* ------------------------------------------------------- skanneknappen */
/* Progress is a hairline under the scan box, drawn every frame.

   The server reports progress a few times a second, and the old fill eased to
   each report and then stood still until the next - so it moved in pulls. Here
   the line runs on its own clock: it heads for the last reported position plus
   how far the scan has been moving per second, never further than a little
   ahead, and never backwards. A thorough sweep's second, third and fourth
   rounds start their count again from zero; they are mapped onto the last
   quarter of the line instead of sending it back to the start. */
const LINJE = {maal: 0, vis: 0, fart: 0, sist: 0, runde: 0, fase: '', raf: 0, ferdig: false};

function linjeEl() { return document.querySelector('.skann-linje'); }

function skannFramdrift(pst, ukjent, fase, del = 0, av = 1) {
  const el = linjeEl();
  if (!el) return;
  $('scanBtn')?.classList.add('skanner');
  el.classList.add('aktiv');
  el.classList.toggle('ukjent', !!ukjent);
  if (ukjent) return;
  const stille = /stille|silent/i.test(fase || '');
  if (stille && LINJE.fase !== fase + '|' + del) LINJE.runde += 1;
  LINJE.fase = (fase || '') + '|' + del;
  const p = Math.max(0, Math.min(1, pst / 100));
  // First pass is the real work; the re-checks share the last quarter.
  const iOmraade = stille ? 0.75 + 0.25 * Math.min(1, (LINJE.runde - 1 + p) / 3) : 0.75 * p;
  const maal = (del + iOmraade) / av;
  const naa = performance.now();
  if (maal > LINJE.maal) {
    if (LINJE.sist) {
      const v = (maal - LINJE.maal) / Math.max(50, naa - LINJE.sist);
      LINJE.fart = LINJE.fart ? LINJE.fart * 0.6 + v * 0.4 : v;
    }
    LINJE.maal = maal;
    LINJE.sist = naa;
  }
  if (!LINJE.raf) {
    let forrige = naa;
    const steg = (t) => {
      const dt = t - forrige; forrige = t;
      const ahead = Math.min(0.04, LINJE.fart * (t - LINJE.sist));
      const mot = LINJE.ferdig ? 1 : Math.min(1, LINJE.maal + Math.max(0, ahead));
      LINJE.vis = Math.max(LINJE.vis, LINJE.vis + (mot - LINJE.vis) * (1 - Math.exp(-dt / 180)));
      el.style.transform = `scaleX(${LINJE.vis.toFixed(4)})`;
      if (LINJE.ferdig && LINJE.vis > 0.995) { LINJE.raf = 0; avsluttLinje(el); return; }
      LINJE.raf = requestAnimationFrame(steg);
    };
    LINJE.raf = requestAnimationFrame(steg);
  }
}

function avsluttLinje(el) {
  el.style.transform = 'scaleX(1)';
  el.classList.add('ut');
  setTimeout(() => {
    el.classList.remove('aktiv', 'ut', 'ukjent');
    el.style.transform = 'scaleX(0)';
  }, 500);
}

/* ------------------------------------------------------------- NABE himself
   One small state machine for the mascot in the top bar. Moods win in this
   order: asleep, dizzy, scanning, nervous, pleased, watching, bored.

   - Watching: while the pointer moves, the pupils follow it.
   - Bored: five seconds without a move and the eyes go back to the ceiling.
   - Asleep: after two minutes. Any movement wakes it with a start.
   - Blinks every few seconds, at random, never in step with anything.
   - Dizzy: shake the mouse back and forth fast.
   - Nervous: the pointer is on a button that writes to the plant.
   - Pleased for a moment when a device answers; sulks after an empty scan. */
const NABE = {x: 0, y: 0, sist: Date.now(), raf: 0, snu: [], retning: 0, klikk: 0, klikkT: 0};

function nabeMerke() { return document.querySelector('.nabe-mark'); }
// Posisjonen leses høyst hver 250. ms: å lese den ved hver musebevegelse tvinger frem layout og gjør dra og zoom i kartet seigt.
let NABE_RECT = null, NABE_RECT_T = 0;
function nabeMerkeRect(m) { const n = performance.now(); if (!NABE_RECT || (n - NABE_RECT_T > 250 && !document.body.classList.contains('har-popup'))) { NABE_RECT = m.getBoundingClientRect(); NABE_RECT_T = n; } return NABE_RECT; }
// After every script has run: T lives in nabe-start.js, which loads after this file.
document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('.gs-close').forEach(b => { if (!b.title) b.title = T('Lukk (Esc)', 'Close (Esc)'); }));

function nabeTegn() {
  NABE.raf = 0;
  const m = nabeMerke();
  const g = m?.querySelector('.nabe-pupiller');
  if (!g) return;
  const har = c => m.classList.contains(c);
  let dx = 0, dy = -2.6;                                  // bored: the ceiling
  if (har('sover') || har('svimmel')) { g.style.transform = ''; return; }
  if (document.body.classList.contains('skanner')) { dx = 0; dy = 1.8; }
  else if (har('fornoyd')) { dx = 0; dy = 0.5; }
  else if (har('ser') || har('nervos')) {
    const r = nabeMerkeRect(m);
    const vx = NABE.x - (r.left + r.width / 2), vy = NABE.y - (r.top + r.height / 2);
    const len = Math.hypot(vx, vy) || 1;
    const mag = Math.min(2.2, len / 50);
    dx = vx / len * mag; dy = vy / len * mag;
  }
  g.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
}
function nabeOppdater() { if (!NABE.raf) NABE.raf = requestAnimationFrame(nabeTegn); }

function nabeKlasse(k, ms) {
  const m = nabeMerke();
  if (!m) return;
  m.classList.add(k);
  nabeOppdater();
  clearTimeout(nabeKlasse['t' + k]);
  if (ms) nabeKlasse['t' + k] = setTimeout(() => { m.classList.remove(k); nabeOppdater(); }, ms);
}

function nabeFornoyd() { nabeKlasse('fornoyd', 900); }
function nabeTrist() { nabeKlasse('trist', 4000); }

document.addEventListener('pointermove', (e) => {
  const m = nabeMerke();
  if (!m) return;
  const naa = Date.now();
  if (m.classList.contains('sover')) {
    // Woken up. It was not asleep. It was resting its eyes.
    m.classList.remove('sover');
    nabeKlasse('skvatt', 450);
  }
  // Shaking: count quick changes of direction across the screen.
  const dx = e.clientX - NABE.x;
  if (Math.abs(dx) > 14) {
    const ret = Math.sign(dx);
    if (NABE.retning && ret !== NABE.retning) NABE.snu.push(naa);
    NABE.retning = ret;
    NABE.snu = NABE.snu.filter(t => naa - t < 900);
    if (NABE.snu.length >= 7 && !bevegelseAv()) { NABE.snu = []; nabeKlasse('svimmel', 1800); }
  }
  NABE.x = e.clientX; NABE.y = e.clientY; NABE.sist = naa;
  m.classList.add('ser');
  nabeOppdater();
}, {passive: true});

// Nervous on anything that writes to the plant.
const NABE_SKRIV = '#wSend, #selRel, .w-rel, [data-skriv], .rel-btn';
document.addEventListener('pointerover', (e) => {
  if (e.target.closest?.(NABE_SKRIV)) nabeKlasse('nervos');
});
document.addEventListener('pointerout', (e) => {
  if (e.target.closest?.(NABE_SKRIV) && !e.relatedTarget?.closest?.(NABE_SKRIV)) {
    nabeMerke()?.classList.remove('nervos'); nabeOppdater();
  }
});

// Bored after five seconds, asleep after two minutes.
setInterval(() => {
  const m = nabeMerke();
  if (!m || document.hidden) return;
  const stille = Date.now() - NABE.sist;
  if (stille > 5000 && m.classList.contains('ser')) { m.classList.remove('ser'); nabeOppdater(); }
  if (stille > 120000 && !m.classList.contains('sover') && !document.body.classList.contains('skanner')) {
    m.classList.add('sover'); nabeOppdater();
  }
}, 1000);

// Blinks, at no particular rhythm.
(function blunk() {
  setTimeout(() => {
    const m = nabeMerke();
    if (m && !bevegelseAv() && !m.classList.contains('sover')) {
      m.classList.add('blunk');
      setTimeout(() => m.classList.remove('blunk'), 130);
      // Now and then a double blink.
      if (Math.random() < 0.2) setTimeout(() => { m.classList.add('blunk');
        setTimeout(() => m.classList.remove('blunk'), 120); }, 260);
    }
    blunk();
  }, 3000 + Math.random() * 6000);
})();

/* Click it and it talks. What it says depends on what is going on. */
const NABE_REPLIKKER = [
  'Ja. Enda en BACnet-explorer.',
  'YABE var opptatt.',
  'Har du prøvd å slå den av og på igjen?',
  'Prioritet 8. Selvfølgelig.',
  'Who-Is? Jeg er NABE.',
  'Klokka på den WAGO-en står fortsatt i 2000.',
  'Husk å frigi før du går hjem.',
  'Det er aldri BACnet. Bortsett fra når det er BACnet.',
  'MS/TP: mye styr, til pass.',
  'Har du sjekket at kabelen står i?',
  '47808. Fint tall.',
  'Jeg ser deg.',
  'Instans 4194303? Det er meg. Det er alle.',
  'Hvem satte denne på prioritet 1?',
  'Jeg var også bare en sweep en gang.',
  'Kaffe først, igangkjøring etterpå.',
];
nabeMerke()?.addEventListener('click', (e) => {
  e.preventDefault();
  const naa = Date.now();
  NABE.klikk = naa - NABE.klikkT < 1200 ? NABE.klikk + 1 : 1;
  NABE.klikkT = naa;
  const m = nabeMerke();
  if (NABE.klikk === 10) {
    nabeSnakk('Ok. Nå holder det.');
    m.classList.add('sover'); nabeOppdater();
    setTimeout(() => { m.classList.remove('sover'); nabeOppdater(); }, 2500);
    NABE.klikk = 0;
    return;
  }
  if (NABE.klikk !== 3) return;
  let linje;
  if (document.body.classList.contains('skanner')) linje = 'Ikke nå. Jeg teller.';
  else if (m.classList.contains('trist')) linje = 'Ingen svarte. Det er ikke personlig.';
  else if (document.documentElement.getAttribute('data-theme') === 'light') linje = 'Sterkt lys her inne.';
  else linje = NABE_REPLIKKER[Math.floor(Math.random() * NABE_REPLIKKER.length)];
  nabeSnakk(linje);
  nabeKlasse('fornoyd', 700);
});
nabeOppdater();

/* ------------------------------------------------------------ easter eggs
   The rules: an egg never blocks anything, never repeats in the same session,
   and only fires on something a technician would actually do. It speaks
   through NABE (a toast plus a face), so there is one voice for all of them,
   and most of them are about the trade - BACnet numbers, priorities, ports,
   the WAGO that thinks it is the year 2000. */

/* NABE says it himself.

   Everything the mascot has to say comes out of the mascot: a speech bubble
   hanging from the logo, typed out while the mouth moves, gone again after
   about as long as it takes to read. Toasts stay for the tool's own messages -
   "saved", "exported" - so the joke never looks like a system notice and a
   system notice never looks like a joke.

   The text is translated before it is typed. Typing it letter by letter in
   Norwegian and letting the language sweep translate it afterwards would show
   a half-Norwegian sentence flickering into English. */
function nabeSnakk(tekst) {
  if (BACKEND_NEDE) return;                            // the page has something more important to say, and says it right under him
  const m = nabeMerke();
  if (!m) { toast(tekst); return; }
  if (SPRAAK === 'en') tekst = oversettTekst(tekst, true);
  let b = document.getElementById('nabeBoble');
  if (!b) {
    b = document.createElement('div');
    b.id = 'nabeBoble';
    b.className = 'nabe-boble';
    b.setAttribute('role', 'status');
    b.setAttribute('aria-live', 'polite');
    b.innerHTML = '<span class="nb-hode" aria-hidden="true"></span><span class="nb-tekst"></span>';
    b.onclick = () => { nabeTie(); if (b.classList.contains('i-felt')) $('tbSok').click(); };         // the search field is what one meant to press
    document.body.appendChild(b);
  }
  clearInterval(nabeSnakk.skriv);
  clearTimeout(nabeSnakk.ferdig);
  // After the last of the three names, in the empty top bar: it covers neither the scan box nor
  // a name someone is about to press. His own head stands in it, since NABU is the one beside it.
  const gate = !!window.nabeGata && window.nabeGata.boble(b);       // with the street open he stands in it, and talks from there
  const synlig = (id) => { const e = document.getElementById(id); return e && e.offsetParent ? e : null; };
  const navn = synlig('bogHus') || synlig('naboHus') || m.closest('.brand') || m;
  const hode = m.cloneNode(true); hode.removeAttribute('id'); hode.classList.remove('snakker'); if (hode.firstElementChild) hode.firstElementChild.style.opacity = '';
  b.querySelector('.nb-hode').replaceChildren(hode);
  const r = navn.getBoundingClientRect();
  const venstre = Math.round(r.right + 14);
  if (!gate) b.style.left = venstre + 'px';
  // The bubble gets the room between the name and the search field, and the line wraps. Where there is no room, he borrows the
  // field while he talks: the same place and the same size, not half over it.
  const sok = document.getElementById('tbSok');
  const sr = sok && sok.offsetParent ? sok.getBoundingClientRect() : null;
  const felt = !gate && !!sr && sr.left - venstre <= 170; b.classList.toggle('i-felt', felt);
  if (!gate) { b.style.maxWidth = felt ? 'none' : sr ? Math.round(sr.left - venstre - 16) + 'px' : ''; b.style.width = felt ? sr.width + 'px' : ''; b.style.top = felt ? sr.top + 'px' : ''; b.style.minHeight = felt ? sr.height + 'px' : ''; if (felt) b.style.left = sr.left + 'px'; }
  const ut = b.querySelector('.nb-tekst');
  b.classList.remove('ut');
  b.classList.add('inne');
  m.classList.add('snakker');
  // Reduced motion: the whole line at once, no typing, no moving mouth.
  if (bevegelseAv()) {
    ut.textContent = tekst;
    m.classList.remove('snakker');
  } else {
    // The bubble has its full size from the first letter: what is not said yet is there, only not seen.
    const sagt = document.createElement('span'), rest = document.createElement('span');
    rest.style.visibility = 'hidden';
    ut.replaceChildren(sagt, rest);
    let i = 0;
    const si = () => { sagt.textContent = tekst.slice(0, i); rest.textContent = tekst.slice(i); };
    si();
    nabeSnakk.skriv = setInterval(() => {
      i += tekst[i] === ' ' ? 2 : 1;
      si();
      if (i >= tekst.length) { clearInterval(nabeSnakk.skriv); m.classList.remove('snakker'); }
    }, 24);
  }
  const lesetid = Math.min(7500, 2200 + tekst.length * 55);
  nabeSnakk.ferdig = setTimeout(nabeTie, lesetid);
}

function nabeTie() {
  const b = document.getElementById('nabeBoble');
  clearInterval(nabeSnakk.skriv);
  nabeMerke()?.classList.remove('snakker');
  if (!b) return;
  b.classList.remove('inne');
  b.classList.add('ut');
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') nabeTie(); });

const NABE_SAGT = new Set();

/* What counts as useful, for the Quiet mood: advice and facts about the plant, not remarks.
   Recognised by key or by what it says, so the calls themselves stay as they were. */
const NABE_NYTTIG_NOKKEL = /^(kabel-start|start-naabar|auto-stopp|sist:|fortsett|bbmd-tips|rute:|ingen-alarm|komplett:|tunnel-oppe|raad:|kontakt:)/;
const NABE_NYTTIG_TEKST = /rekkevidde|in reach|Mistet veien|Lost the way|fortsatt overstyrt|still overridden|Ingen vei til|No way to|Kjenner ikke|Do not know|fra sist|since last time|Ny forbindelse|New connection|nyere NABE|newer NABE|Hovedkort|Main adapter|pendler|hunting|Nytt anlegg|A new site/i;
function nabeSier(tekst, humor, nokkel, nyttig) {
  if (!nyttig && !$('zoomOverlay').hidden) return;                            // somebody stands across the room and reads a number
  let niva = 'normal';
  try { niva = loadPrefs().humor || 'normal'; } catch { /* default */ }
  if (niva === 'stille' && !nyttig && !NABE_NYTTIG_NOKKEL.test(nokkel || '') && !NABE_NYTTIG_TEKST.test(String(tekst))) return;
  if (nokkel) {
    if (NABE_SAGT.has(nokkel)) return;
    NABE_SAGT.add(nokkel);
  }
  if (humor) nabeKlasse(humor, 1600);
  nabeSnakk(tekst);
}

/* -- dates. Costumes only on the day; nothing is said about them. */
(function nabeKalender() {
  const m = nabeMerke();
  if (!m) return;
  const d = new Date(), mnd = d.getMonth() + 1, dag = d.getDate();
  if (mnd === 12 && dag <= 26) m.classList.add('jul');
  if (mnd === 5 && dag === 17) m.classList.add('mai17');
  if (mnd === 10 && dag === 31) m.classList.add('halloween');
  // April fools: it looks the other way.
  if (mnd === 4 && dag === 1) NABE.april = true;
  setTimeout(() => {
    const t = d.getHours();
    if (d.getDay() === 5 && t >= 14) nabeSier('Fredag etter to. Ingen nye overstyringer nå, ok?', null, 'fredag');
    else if (t >= 22 || t < 5) nabeSier('Sen kveld med igangkjøring? Jeg holder deg med selskap.', 'fornoyd', 'natt');
    else if (t < 7) nabeSier('Tidlig ute. Kaffen er ikke ferdig ennå.', null, 'morgen');
  }, 2500);
})();

/* -- what you type in the range field */
const NABE_OMRADE = {
  '127.0.0.1': 'Det er deg selv. Du svarer ikke på Who-Is.',
  'localhost': 'Det er deg selv. Du svarer ikke på Who-Is.',
  '8.8.8.8': 'Google har ingen BACnet. Vi har sjekket.',
  '1.1.1.1': 'Cloudflare heller ikke.',
  '192.168.1.1': 'Klassikeren. Ruteren i hvert eneste teknisk rom.',
  '255.255.255.255': 'Alle sammen, ja.',
  '0.0.0.0': 'Overalt og ingensteds.',
  '10.0.0.0/8': 'Seksten millioner adresser. Ta med matpakke.',
};
$('rangeInput')?.addEventListener('change', (e) => {
  const v = e.target.value.trim().toLowerCase();
  if (NABE_OMRADE[v]) nabeSier(NABE_OMRADE[v], 'skvatt', 'omr:' + v);
});

/* -- what you search for in the point table */
const NABE_SOK = {
  '47808': 'Det er en port, ikke et punkt.',
  'bac0': '47808 i heks. Du kan protokollen.',
  'yabe': 'Feil app.',
  'nabe': 'Hei.',
  'help': 'Prøv F1. Eller ? øverst til høyre.',
  'hjelp': 'Prøv ? øverst til høyre.',
  'kaffe': 'Ingen kaffemaskin på dette anlegget. Jeg har sjekket alle objektene.',
  'coffee': 'Ingen kaffemaskin på dette anlegget. Jeg har sjekket alle objektene.',
};
$('q')?.addEventListener('input', (e) => {
  const v = e.target.value.trim().toLowerCase();
  if (NABE_SOK[v]) nabeSier(NABE_SOK[v], v === 'nabe' ? 'fornoyd' : 'skvatt', 'sok:' + v);
});

/* -- writing. Read from the form as it is sent; never changes what is sent. */
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('#wSend')) return;
  tell('skriv');
  const verdi = ($('wVal')?.value || '').trim().replace(',', '.');
  const pri = parseInt($('wPri')?.value, 10);
  if (pri === 1) nabeSier('Prioritet 1. Livsfarlig modig.', 'nervos', 'p1');
  else if (pri === 16) nabeSier('Prioritet 16. Regulatoren vinner uansett.', null, 'p16');
  else if (verdi === '42') nabeSier('Svaret på alt. Men hva var spørsmålet?', 'fornoyd', 'v42');
  else if (verdi === '1337') nabeSier('l33t.', 'fornoyd', 'v1337');
  else if (Number(verdi) >= 1000 && Number(verdi) < 1e9) nabeSier('Det var et stort tall. Sikker på enheten?', 'skvatt', 'stor');
}, true);

/* -- what a scan turns up */
function nabeEtterSkann(n) {
  if (n === 1) nabeSier('Én regulator. Litt ensomt.', null, 'en');
  else if (n === 7) nabeSier('Sju. Akkurat som dvergene.', 'fornoyd', 'sju');
  else if (n >= 100) nabeSier(`${n} enheter. Det var mange.`, 'skvatt', 'mange');
}

/* -- device numbers with a story. Only a hover title, nothing on screen. */
const NABE_INSTANS = {
  '42': ['Svaret på alt.', 'The answer to everything.'],
  '1337': ['l33t.', 'l33t.'],
  '4194303': ['Jokertegnet. Hvordan fikk du dette?', 'The wildcard. How did you get this?'],
  '0': ['Den første. Eller den som ingen konfigurerte.', 'The first. Or the one nobody configured.'],
  '1234': ['Noen hadde det travelt.', 'Someone was in a hurry.'],
  '47808': ['Porten og ID-en. Noen har humor.', 'The port as the ID. Someone has a sense of humour.'],
  '69': ['Nice.', 'Nice.'],
};
function nabeKortEgg() {
  for (const el of document.querySelectorAll('#devList .dev .dev-id')) {
    const t = NABE_INSTANS[el.textContent.trim()];
    if (t && !el.title) el.title = T(t[0], t[1]);
  }
}

/* -- a device with nothing wrong at all */
/* Said only when it is known: every point's status was actually read on
   this pass, nothing is left unread, and the device itself has nothing
   flagged in the list (duplicate instance, clock, missing). And it is said
   about this controller, never about the whole plant. */
function nabeRentAnlegg(d, pts) {
  if (!d || !pts || pts.length < 20) return;
  if (!pts.every(p => p.status_lest === true)) return;
  if (pts.some(p => p.value === null || p.value === undefined)) return;
  const c = flagCounts(pts);
  if (Object.values(c).some(Boolean)) return;
  const kort = [...document.querySelectorAll('#devList .dev')].find(b => b.dataset.ip === d.address || b.textContent.includes(d.address));
  if (kort && kort.querySelector('.dev-st.bad, .dev-st.warn, .dev-id.dup')) return;
  nabeSier('Ingen feil på denne regulatoren. Hvem igangkjørte den?', 'fornoyd', 'ren:' + d.address);
}

/* -- the lights */
function nabeTemaByttet(lys) {
  if (lys) nabeSier('Sterkt lys. Godt jeg hadde med solbriller.', null, 'lys');
}

/* -- ↑ ↑ ↓ ↓ ← → ← → B A. B, A ... cnet. */
const NABE_KODE = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
let NABE_KODE_I = 0;
document.addEventListener('keydown', (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  NABE_KODE_I = k === NABE_KODE[NABE_KODE_I] ? NABE_KODE_I + 1 : (k === NABE_KODE[0] ? 1 : 0);
  if (NABE_KODE_I === NABE_KODE.length) {
    NABE_KODE_I = 0;
    nabeKlasse('snurr', 800);
    nabeSier('B, A … cnet. +30 liv.', 'fornoyd');
  }
});

/* -- April fools: the gaze is mirrored. */
const _nabeTegn = nabeTegn;
nabeTegn = function () {
  _nabeTegn();
  if (!NABE.april) return;
  const g = nabeMerke()?.querySelector('.nabe-pupiller');
  const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(g?.style.transform || '');
  if (m) g.style.transform = `translate(${-m[1]}px, ${-m[2]}px)`;
};

// Kalles for hver enhet som svarer; NABO og NABU hekter seg på den (nabo-brodre.js).
function skannSvar() { nabeFornoyd(); }

function skannSlutt(avbrutt) {
  $('scanBtn')?.classList.remove('skanner', 'ukjent');
  const el = linjeEl();
  const nullstill = () => Object.assign(LINJE, {maal: 0, vis: 0, fart: 0, sist: 0, runde: 0, fase: '', ferdig: false});
  if (!el || !el.classList.contains('aktiv') || bevegelseAv()) {
    cancelAnimationFrame(LINJE.raf); LINJE.raf = 0; nullstill();
    if (el) { el.classList.remove('aktiv', 'ukjent'); el.style.transform = 'scaleX(0)'; }
    return;
  }
  if (avbrutt) {
    // Cancelled: the line draws back rather than vanishing.
    cancelAnimationFrame(LINJE.raf); LINJE.raf = 0;
    el.animate([{transform: `scaleX(${LINJE.vis})`}, {transform: 'scaleX(0)'}],
               {duration: 360, easing: ANKOMST_KURVE}).onfinish = () => {
      el.classList.remove('aktiv', 'ukjent'); el.style.transform = 'scaleX(0)'; };
    nullstill();
    return;
  }
  // Done: the line finishes its run to the end, then fades.
  LINJE.ferdig = true;
  if (!LINJE.raf) skannFramdrift(100, false, LINJE.fase.split('|')[0]);
  setTimeout(() => {
    if (LINJE.raf) { cancelAnimationFrame(LINJE.raf); LINJE.raf = 0; avsluttLinje(el); }
    nullstill();
  }, 1400);
}

/* --------------------------------------------------- framdrift paa kortet */
/* The card in the list is what was clicked, so the card is where the waiting
   belongs - not a box in the middle of the screen, which is not where you are
   looking.

   Held in state as well as written to the element: partial results call
   renderDevices, which rebuilds the list from a string, so a class set only on
   the node would vanish the first time points arrived - precisely when the bar
   matters. State survives the rebuild; the direct write keeps the in-between
   updates smooth without re-rendering four times a second. */
/* Which of the two passes a phase belongs to. The first is the object list and
   the values on it; everything after that is a second sweep over the same
   objects for the things the table fills in afterwards. */
const FASE_GRUPPE = {
  'objektliste': 1, 'punkter': 1,
  'beskrivelser': 2, 'tilstandstekster': 2, 'av/pa-tekster': 2, 'ukeprogram': 2,
};
const FASE_ORD = {
  'objektliste': ['leser objektlista', 'reading the object list'], 'punkter': ['leser verdier', 'reading values'],
  'beskrivelser': ['leser beskrivelser', 'reading descriptions'], 'tilstandstekster': ['leser tilstandstekster', 'reading state texts'],
  'av/pa-tekster': ['leser av/på-tekster', 'reading on/off texts'], 'ukeprogram': ['leser ukeprogram', 'reading schedules'],
};

/* Three devices can be read at once in the background, so the state is per
   address rather than one slot - with a single slot the second device to
   report simply erased the first one's bar. */
function kortFramdrift(ip, pst, ukjent, fase) {
  const andel = Math.max(0, Math.min(1, pst / 100));
  const gruppe = FASE_GRUPPE[fase] || 1;
  if (!S._lastere) S._lastere = {};
  const forrige = S._lastere[ip] || null;
  S._lastere[ip] = S._laster = {
    ip, ukjent: !!ukjent, fase,
    // The first bar stays full once its pass is done - it did finish, and
    // emptying it would say otherwise.
    andel: gruppe === 1 ? andel : 1,
    andel2: gruppe === 2 ? andel : (forrige ? forrige.andel2 || 0 : 0),
  };
  const el = document.querySelector(`.dev[data-ip="${CSS.escape(ip)}"]`);
  if (!el) return;
  el.classList.add('laster');
  el.classList.toggle('ukjent', !!ukjent);
  if (!ukjent) {
    el.style.setProperty('--frem', S._laster.andel);
    el.style.setProperty('--frem2', S._laster.andel2);
  }
  if (fase && FASE_ORD[fase]) el.title = T(FASE_ORD[fase][0], FASE_ORD[fase][1]);
}

function kortFerdig(ip) {
  if (S._lastere) delete S._lastere[ip];
  if (S._laster && S._laster.ip === ip) S._laster = null;
  const el = document.querySelector(`.dev[data-ip="${CSS.escape(ip)}"]`);
  if (!el) return;
  el.classList.remove('laster', 'ukjent');
  el.removeAttribute('title');
  el.style.removeProperty('--frem2');
  el.style.removeProperty('--frem');
  if (bevegelseAv()) return;
  el.classList.remove('ferdig');
  void el.offsetWidth;
  el.classList.add('ferdig');
  setTimeout(() => el.classList.remove('ferdig'), 700);
}

/* --------------------------------------------------------- anleggsminne */
/* What was scanned here, and what answered.

   Coming back to a building weeks later, the first question is always the
   same: what was the range, and what did I find last time. That lived in the
   technician's head, and the tool opened blank every visit. Now every scan is
   remembered - the ranges, the controllers that answered, when, and how many
   times - so the next visit starts from what is already known.

   Deliberately not a project: no point values, no snapshots. This is the list
   you skim to remember where you were, and projects are for taking the whole
   site with you. */
let MINNE = {};

async function hentMinne() {
  try {
    const d = await (await fetch('/api/sites')).json();
    if (d.sites) MINNE = d.sites;
  } catch { /* what was known stays known */ }
  fyllOmradeliste();
}

function fyllOmradeliste() {
  const dl = $('kjenteOmrader');
  if (!dl) return;
  // Most recent first: the site you were at yesterday is the one you want.
  const rader = Object.entries(MINNE)
    .sort((a, b) => (b[1].sist || 0) - (a[1].sist || 0))
    .slice(0, 25);
  const nylige = (loadPrefs().ranges || []).filter(r => !rader.some(([key]) => key === r));
  dl.innerHTML = rader.map(([key, s]) => {
    const merke = s.navn || `${(s.enheter || []).length} enheter`;
    return `<option value="${esc(key)}">${esc(merke)}</option>`;
  }).join('') + nylige.map(r => `<option value="${esc(r)}">`).join('');
}

/* Recorded after a scan finishes, not while it runs: a half-finished sweep is
   not what you want to come back to. */
async function husk(omraader, enheter) {
  if (!omraader || !omraader.length) return;
  // Ranges read through different adapters are different places, even when they were
  // scanned in one go: each is remembered, and named, on its own.
  const via = S._viaOmr || {};
  const grupper = new Map();
  for (const r of omraader) { const k = via[r] || ''; if (!grupper.has(k)) grupper.set(k, []); grupper.get(k).push(r); }
  if (grupper.size > 1 && !grupper.has('')) {
    for (const rs of grupper.values()) await huskEn(rs, (enheter || []).filter(d => rs.includes(d._range)));
    return;
  }
  return huskEn(omraader, enheter);
}
async function huskEn(omraader, enheter) {
  try {
    const d = await api('/api/sites', {
      ranges: omraader,
      local_address: (S._viaOmr && S._viaOmr[omraader[0]]) || S.localAddr || null,
      mode: $('modeSel').value,
      devices: (enheter || []).map(x => ({
        address: x.address, device_instance: x.device_instance,
        object_name: x.object_name, // vendor_name, not object_name: the device list looks it up that way, and
        // passing the device's own name made every remembered site record its
        // controller names where the vendor belongs.
        vendor: (vendorOf(x.vendor_name, x.vendor_id) || {}).label || null,
      })),
    });
    if (d.status === 'done') { MINNE[d.key] = d.site; fyllOmradeliste(); }
  } catch { /* minnet er en bekvemmelighet, ikke noe aa stoppe skannet for */ }
}



/* ------------------------------------------------------------- tagging */
/* The settings the tag generator asks for every single time.

   The workflow today is: read a controller here, export EDE, open the old generator, and
   type in prefix, cluster, site name and the rest before it will do anything.
   Those answers do not change between visits - they belong to the building,
   not to the session - so they are kept with the site, next to the ranges and
   the controllers that answered. Come back to the same building next month
   and they are already filled in.

   Field names follow the old generator's own: prefix, cluster, anleggsnavn, prosjekt,
   delimiter, building-id-first. Same words, so there is nothing to translate
   between the two screens. */
const TAG_STD = {prefiks: '', cluster: '', anleggsnavn: '', prosjekt: ''};

// the old generator warns above this; the tag becomes unwieldy in Niagara long before it
// becomes invalid.
const PREFIKS_MAKS = 12;

function tagNokkel() {
  const r = (S.scanRanges || []).slice().sort().join(' ');
  return r || null;
}

function tagInnstillinger() {
  const k = tagNokkel();
  const fra = k && MINNE[k] && MINNE[k].tagging ? MINNE[k].tagging : {};
  return Object.assign({}, TAG_STD, loadPrefs().taggingStd || {}, fra);
}

async function lagreTagging(patch) {
  const k = tagNokkel();
  const naa = Object.assign({}, tagInnstillinger(), patch);
  // Kept as the default for the next site too, so a new building starts from
  // what you last used rather than from blank.
  savePrefs({taggingStd: naa});
  if (!k) return;
  try {
    const d = await api('/api/sites/tagging', {key: k, tagging: naa});
    if (d.status === 'done') MINNE[k] = d.site;
  } catch { /* lokalt er lagret uansett */ }
}

/* ------------------------------------------------------------------ tema */
/* Everything the look is made of, in one place, editable and remembered.

   The app already had two themes; what it did not have was any way to change
   them. On a machine that runs this tool all day - sometimes on a laptop in a
   plant room under fluorescent light, sometimes on a desk monitor - the right
   contrast is not the same, and neither is the right size. So the tokens are
   exposed rather than fixed, stored per mode (dark and light keep separate
   overrides), and applied as inline custom properties on :root, which beats
   every stylesheet rule without touching the stylesheet. */
const TEMA_GRUPPER = [
  {navn: 'Flater', felt: [
    ['--bg', 'Bakgrunn'], ['--panel', 'Paneler'], ['--raised', 'Hevet flate'],
    ['--sunken', 'Innfelte felt'], ['--hover', 'Peker over'],
    ['--line', 'Linjer'], ['--line-2', 'Linjer, sterkere'], ['--line-soft', 'Linjer, svake'],
  ]},
  {navn: 'Tekst', felt: [
    ['--fg', 'Tekst'], ['--fg-2', 'Tekst, dempet'], ['--fg-3', 'Tekst, svak'],
  ]},
  {navn: 'Aksent', felt: [
    ['--accent', 'Aksent'], ['--accent-dim', 'Aksent, flate'],
    ['--accent-edge', 'Aksent, kant'], ['--accent-press', 'Aksent, trykket'],
    ['--on-accent', 'Tekst på aksent'], ['--live', 'Live og trend'],
  ]},
  {navn: 'Status', felt: [
    ['--ok', 'Normal / på'], ['--warn', 'Unormal tilstand'],
    ['--err', 'Alarm'], ['--err-fg', 'Alarmtekst'], ['--adjust', 'Justerbart settpunkt'],
  ]},
  {navn: 'Merkevare', felt: [
    ['--nm-blue', 'Topplinje'], ['--nm-blue-lift', 'Topplinje, lysere'],
    ['--nm-red', 'Merke'],
  ]},
];
const TEMA_ALLE = TEMA_GRUPPER.flatMap(g => g.felt.map(f => f[0]));

/* Presets are whole palettes, not tweaks: picking one replaces every token so
   there is no half-applied state to reason about. */
const TEMA_FORVALG = {
  'Standard': null,
  'Høy kontrast': {
    dark: {'--bg': '#000000', '--panel': '#0a0a0a', '--raised': '#141414',
           '--sunken': '#000000', '--line': '#3a3a3a', '--line-2': '#5a5a5a',
           '--line-soft': '#1e1e1e', '--fg': '#ffffff', '--fg-2': '#d8d8d8',
           '--fg-3': '#b4b4b4', '--accent': '#4da3ff', '--accent-dim': '#10365e',
           '--on-accent': '#ffffff', '--ok': '#3ce03c', '--warn': '#ffd633', '--err': '#ff7b6b'},
    light: {'--bg': '#ffffff', '--panel': '#ffffff', '--raised': '#f0f0f0',
            '--line': '#9a9a9a', '--line-2': '#5a5a5a', '--fg': '#000000',
            '--fg-2': '#2b2b2b', '--fg-3': '#454545', '--accent': '#0b52a8',
            '--ok': '#046004', '--warn': '#6b4d00', '--err': '#b00d00'},
  },
  'Dempet': {
    dark: {'--bg': '#14171a', '--panel': '#191d21', '--raised': '#1f242a',
           '--sunken': '#111417', '--fg': '#c6ccd2', '--fg-2': '#9aa2aa',
           '--fg-3': '#7d858d', '--accent': '#6f9fd8', '--accent-dim': '#22303f',
           '--ok': '#5c9e64', '--warn': '#c9a227', '--err': '#d1705f'},
    light: {'--bg': '#f7f7f5', '--panel': '#fffffe', '--raised': '#efefec',
            '--fg': '#2a2f34', '--fg-2': '#565d64', '--fg-3': '#6e757c',
            '--accent': '#4a72a8', '--ok': '#3f7a45', '--warn': '#8a6a12', '--err': '#b5432f'},
  },
};

function temaModus() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

/* Read the value a token has right now, whether that comes from the stylesheet
   or from an override - the colour input needs something concrete to show. */
function temaVerdi(token) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return v || '#000000';
}

function hexAv(farge) {
  if (/^#[0-9a-f]{6}$/i.test(farge)) return farge.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(farge)) {
    return '#' + farge.slice(1).split('').map(c => c + c).join('').toLowerCase();
  }
  const m = farge.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b] = m[1].split(',').map(x => Math.round(parseFloat(x)));
    return '#' + [r, g, b].map(x => Math.max(0, Math.min(255, x || 0))
      .toString(16).padStart(2, '0')).join('');
  }
  return '#000000';
}

function brukBevegelse() {
  const av = bevegelseAv();
  document.body.classList.toggle('uten-bevegelse', loadPrefs().utenBevegelse === true);
  document.documentElement.classList.toggle('med-bevegelse', loadPrefs().utenBevegelse === false);
  const el = $('motionState');
  if (el) el.textContent = av ? 'av' : 'på';
  const knapp = $('motionBtn');
  if (knapp) knapp.classList.toggle('on', !av);
}

function brukTema() {
  const p = loadPrefs();
  const rot = document.documentElement;
  const t = ((p.tema || {})[temaModus()]) || {};
  // Clear first: without this a token removed from the overrides would keep
  // whatever it was last set to, and "tilbakestill" would do nothing visible.
  TEMA_ALLE.forEach(k => rot.style.removeProperty(k));
  Object.entries(t).forEach(([k, v]) => { if (v) rot.style.setProperty(k, v); });

  rot.style.removeProperty('--row');
  if (p.radHoyde) rot.style.setProperty('--row', p.radHoyde + 'px');
  // Pictures and shapes come after the colours, because surface transparency
  // is computed from whatever the tokens ended up being.
  brukUtseende();
  // zoom scales the whole layout, which is what "larger" has to mean in a tool
  // measured in px throughout; font-size alone would change nothing.
  // Clear rather than set zoom:1 - a zoom value, even 1, creates a
  // containing block, and there is no reason to carry that by default.
  document.body.style.zoom = (p.uiSkala && p.uiSkala !== 100) ? (p.uiSkala / 100) : '';
  brukBevegelse();
}

function settTema(token, verdi) {
  const p = loadPrefs();
  const tema = p.tema || {};
  const m = temaModus();
  tema[m] = tema[m] || {};
  if (verdi) tema[m][token] = verdi; else delete tema[m][token];
  savePrefs({tema});
  brukTema();
}

function openTema(fane) {
  $('temaOverlay').hidden = false;
  visSettFane(fane || 'oppsett');
  syncMenuStates();
}
function closeTema() { $('temaOverlay').hidden = true; }

function tegnTema() {
  const p = loadPrefs();
  const m = temaModus();
  const egne = (p.tema || {})[m] || {};
  $('temaModus').textContent = m === 'light' ? 'lys visning' : 'mørk visning';

  const grupper = TEMA_GRUPPER.map(g => `
    <div class="tema-gruppe">
      <div class="tema-tittel">${esc(g.navn)}</div>
      ${g.felt.map(([token, navn]) => {
        const hex = hexAv(temaVerdi(token));
        const endret = !!egne[token];
        return `<div class="tema-rad${endret ? ' endret' : ''}">
          <input type="color" class="tema-farge" data-token="${token}" value="${hex}"
                 aria-label="${esc(navn)}">
          <span class="tema-navn">${esc(navn)}</span>
          <input type="text" class="tema-hex" data-token="${token}" value="${hex}"
                 spellcheck="false" aria-label="${esc(navn)} som heksadesimal">
          <button class="tema-null" data-token="${token}"
                  title="Tilbakestill"${endret ? '' : ' disabled'}>↺</button>
        </div>`;
      }).join('')}
    </div>`).join('');

  const skala = p.uiSkala || 100;
  const rad = p.radHoyde || 26;
  const runding = p.radius ?? 4;
  const b = lastBilder();

  const skyv = (id, navn, min, maks, steg, verdi, enhet) => `
    <div class="tema-rad"><span class="tema-navn">${navn}</span>
      <input type="range" id="${id}" min="${min}" max="${maks}" step="${steg}" value="${verdi}">
      <span class="tema-tall" id="${id}Tall">${verdi}${enhet}</span></div>`;

  const bildeRad = (navn, etikett, uri, hjelp) => `
    <div class="tema-rad bilde-rad" tabindex="0"
         title="Velg fil, dra et bilde hit, eller lim inn med Ctrl+V">
      <span class="bilde-visning">${uri ? `<img src="${uri}" alt="">` : '<i>tomt</i>'}</span>
      <span class="tema-navn">${etikett}<small>${hjelp}</small></span>
      <button class="btn" data-bilde="${navn}">${uri ? 'Bytt' : 'Velg fil'}</button>
      <button class="tema-null" data-fjernbilde="${navn}" title="Fjern"${uri ? '' : ' disabled'}>↺</button>
    </div>`;

  $('temaBody').innerHTML = `
    <div class="tema-forvalg">
      <span class="tema-tittel">Ferdige oppsett</span>
      ${Object.keys(TEMA_FORVALG).map(n =>
        `<button class="btn" data-forvalg="${esc(n)}">${esc(n)}</button>`).join('')}
    </div>

    <div class="tema-gruppe">
      <div class="tema-tittel">Bilder</div>
      <div class="tema-hjelp">Velg fil, dra et bilde inn i raden, eller lim inn
        med Ctrl+V når raden er markert.</div>
      ${bildeRad('bg', 'Bakgrunnsbilde', b.bg, 'bak hele vinduet')}
      ${b.bg ? skyv('bgStyrke', 'Styrke', 5, 100, 5, p.bgStyrke ?? 40, ' %')
             + skyv('bgUskarp', 'Uskarphet', 0, 20, 1, p.bgUskarp ?? 0, ' px')
             + skyv('bgMorkne', 'Mørklegging', 0, 80, 5, p.bgMorkne ?? 0, ' %')
             + skyv('flateGjennom', 'Gjennomsiktige flater', 0, 70, 5, p.flateGjennom ?? 0, ' %')
             + lesbarhetRad(p)
             + `<div class="tema-rad"><span class="tema-navn">Plassering</span>
                 <span class="sel-boks"><select id="bgModus">
                   ${['dekk', 'tilpass', 'fliser'].map(m =>
                     `<option value="${m}"${(p.bgModus || 'dekk') === m ? ' selected' : ''}>${
                       {dekk: 'Fyller vinduet', tilpass: 'Hele bildet synlig', fliser: 'Gjentas som fliser'}[m]
                     }</option>`).join('')}
                 </select></span></div>`
             : '<div class="tema-hjelp">Legg inn et bakgrunnsbilde for å få flere valg.</div>'}
      ${bildeRad('logo', 'Logo i toppbaren', b.logo, 'erstatter N-merket')}
      ${bildeRad('banner', 'Banner i toppbaren', b.banner, 'bak knappene øverst')}
    </div>

    <div class="tema-gruppe">
      <div class="tema-tittel">Navn</div>
      <div class="tema-rad"><span class="tema-navn">Tittel</span>
        <input type="text" class="tema-tekst" id="temaTittel"
               value="${esc(p.tittel || 'NABE')}" spellcheck="false"></div>
      <div class="tema-rad"><span class="tema-navn">Undertittel</span>
        <input type="text" class="tema-tekst" id="temaUnder"
               value="${esc(p.undertittel ?? '')}" spellcheck="false"></div>
    </div>

    <div class="tema-gruppe">
      <div class="tema-tittel">Størrelse og form</div>
      ${skyv('temaSkala', 'Hele grensesnittet', 80, 140, 5, skala, ' %')}
      ${skyv('temaRad', 'Radhøyde i tabellen', 20, 40, 1, rad, ' px')}
      ${skyv('temaRunding', 'Runde hjørner', 0, 14, 1, runding, ' px')}
    </div>
    ${grupper}`;

  $('temaBody').querySelectorAll('.tema-farge').forEach(i => {
    i.oninput = () => {
      settTema(i.dataset.token, i.value);
      const hex = $('temaBody').querySelector(`.tema-hex[data-token="${i.dataset.token}"]`);
      if (hex) hex.value = i.value;
      i.closest('.tema-rad').classList.add('endret');
      i.closest('.tema-rad').querySelector('.tema-null').disabled = false;
    };
  });
  $('temaBody').querySelectorAll('.tema-hex').forEach(i => {
    i.onchange = () => {
      const v = i.value.trim();
      if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) { i.value = hexAv(temaVerdi(i.dataset.token)); return; }
      settTema(i.dataset.token, v);
      tegnTema();
    };
  });
  $('temaBody').querySelectorAll('.tema-null').forEach(b => {
    b.onclick = () => { settTema(b.dataset.token, null); tegnTema(); };
  });
  $('temaBody').querySelectorAll('[data-forvalg]').forEach(b => {
    b.onclick = () => {
      const v = TEMA_FORVALG[b.dataset.forvalg];
      const pr = loadPrefs();
      const tema = pr.tema || {};
      tema[m] = v ? Object.assign({}, v[m] || {}) : {};
      savePrefs({tema});
      brukTema();
      tegnTema();
      toast(T('Oppsett: ', 'Setup: ') + b.dataset.forvalg);
    };
  });

  /* Every slider behaves the same: update the number beside it, store, apply.
     Redrawing the dialog on each step would fight the drag, so the panel is
     only rebuilt when something changes what it contains. */
  const kobleSkyv = (id, noekkel, enhet) => {
    const el = $(id);
    if (!el) return;
    el.oninput = () => {
      $(id + 'Tall').textContent = el.value + enhet;
      savePrefs({[noekkel]: +el.value});
      brukTema();
    };
  };
  kobleSkyv('temaSkala', 'uiSkala', ' %');
  kobleSkyv('temaRad', 'radHoyde', ' px');
  kobleSkyv('temaRunding', 'radius', ' px');
  kobleSkyv('bgStyrke', 'bgStyrke', ' %');
  kobleSkyv('bgUskarp', 'bgUskarp', ' px');
  kobleSkyv('bgMorkne', 'bgMorkne', ' %');
  kobleSkyv('flateGjennom', 'flateGjennom', ' %');
  /* These two decide whether text stays readable over the picture, and the
     warning that says so has to appear while the slider is being dragged -
     so they redraw the panel when released, not on every step. */
  ['bgMorkne', 'flateGjennom'].forEach(id => {
    const el = $(id);
    if (el) el.onchange = () => tegnTema();
  });

  const fiks = $('temaFiks');
  if (fiks) fiks.onclick = fiksLesbarhet;

  const modus = $('bgModus');
  if (modus) modus.onchange = () => { savePrefs({bgModus: modus.value}); brukTema(); };

  // Drop a file on the row, or paste one while it is focused.
  $('temaBody').querySelectorAll('.bilde-rad').forEach(rad => {
    const navn = rad.querySelector('[data-bilde]')?.dataset.bilde;
    if (!navn) return;
    rad.addEventListener('dragover', ev => {
      ev.preventDefault();
      rad.classList.add('slipp-her');
    });
    rad.addEventListener('dragleave', () => rad.classList.remove('slipp-her'));
    rad.addEventListener('drop', async ev => {
      ev.preventDefault();
      rad.classList.remove('slipp-her');
      const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      await taImot(navn, f, tegnTema);
    });
    rad.addEventListener('paste', async ev => {
      const el = [...(ev.clipboardData || {}).items || []]
        .find(x => x.kind === 'file' && /^image\//.test(x.type));
      if (!el) return;
      ev.preventDefault();
      await taImot(navn, el.getAsFile(), tegnTema);
    });
  });

  $('temaBody').querySelectorAll('[data-bilde]').forEach(btn => {
    btn.onclick = () => velgBilde(btn.dataset.bilde, tegnTema);
  });
  $('temaBody').querySelectorAll('[data-fjernbilde]').forEach(btn => {
    btn.onclick = () => { lagreBilde(btn.dataset.fjernbilde, null); brukTema(); tegnTema(); };
  });

  const tit = $('temaTittel');
  if (tit) tit.onchange = () => { savePrefs({tittel: tit.value.trim() || 'NABE'}); brukTema(); };
  const und = $('temaUnder');
  if (und) und.onchange = () => { savePrefs({undertittel: und.value.trim()}); brukTema(); };
}

/* Everything the appearance is made of, so a theme file restores the look
   rather than a third of it. The colours were all that travelled before the
   pictures existed; exporting after setting a background produced a file that
   silently dropped the picture, the dimming, the surface transparency and the
   name in the top bar - which is most of what makes one install look unlike
   another. */
const UTSEENDE_TALL = ['uiSkala', 'radHoyde', 'radius', 'bgStyrke', 'bgUskarp',
                       'bgMorkne', 'flateGjennom'];
// The measured average of the background picture travels with it, so an
// imported theme can judge its own readability without re-measuring.
const UTSEENDE_LISTE = ['bgSnitt'];
const UTSEENDE_TEKST = ['bgModus', 'tittel', 'undertittel'];
const UTSEENDE_BILDER = ['bg', 'logo', 'banner'];

function temaEksporter() {
  const p = loadPrefs();
  const b = lastBilder();
  const data = {format: 'bacnet-explorer-tema', versjon: 2, tema: p.tema || {}, bilder: {}};
  UTSEENDE_TALL.forEach(k => { if (p[k] !== undefined) data[k] = p[k]; });
  UTSEENDE_TEKST.forEach(k => { if (p[k] !== undefined) data[k] = p[k]; });
  UTSEENDE_BILDER.forEach(k => { if (b[k]) data.bilder[k] = b[k]; });
  UTSEENDE_LISTE.forEach(k => { if (Array.isArray(p[k])) data[k] = p[k]; });

  const tekst = JSON.stringify(data, null, 2);
  const kb = Math.round(tekst.length / 1024);
  const blob = new Blob([tekst], {type: 'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'bacnet-explorer-tema.json';
  a.click();
  URL.revokeObjectURL(a.href);
  const antall = Object.keys(data.bilder).length;
  toast(T(`Temaet er lagret (${kb} kB${antall ? `, ${antall} bilde${antall > 1 ? 'r' : ''}` : ''})`, `Theme saved (${kb} kB${antall ? `, ${antall} image${antall > 1 ? 's' : ''}` : ''})`));
}

function temaImporter() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const d = JSON.parse(r.result);
        // Only take what belongs to a theme; a stray file should not be able
        // to write arbitrary keys into the preferences.
        const rent = {};
        for (const modus of ['dark', 'light']) {
          const kilde = (d.tema || {})[modus] || {};
          rent[modus] = {};
          TEMA_ALLE.forEach(k => { if (kilde[k]) rent[modus][k] = String(kilde[k]); });
        }
        const patch = {tema: rent};
        UTSEENDE_TALL.forEach(k => { if (d[k] !== undefined) patch[k] = Number(d[k]) || 0; });
        UTSEENDE_TEKST.forEach(k => { if (typeof d[k] === 'string') patch[k] = d[k].slice(0, 60); });
        UTSEENDE_LISTE.forEach(k => {
          if (Array.isArray(d[k]) && d[k].length === 3) patch[k] = d[k].map(Number);
        });
        savePrefs(patch);

        // Only data: URIs for images, and only the three slots that exist. A
        // theme file is something people mail each other, and it should not be
        // able to point the page at an address off this machine.
        let bilder = 0;
        UTSEENDE_BILDER.forEach(k => {
          const v = (d.bilder || {})[k];
          if (typeof v === 'string' && /^data:image\//.test(v)) {
            if (lagreBilde(k, v)) bilder++;
          }
        });

        brukTema();
        tegnTema();
        toast(T(`Temaet er hentet fra fil${bilder ? ` (${bilder} bilde${bilder > 1 ? 'r' : ''})` : ''}`, `Theme loaded from file${bilder ? ` (${bilder} image${bilder > 1 ? 's' : ''})` : ''}`));
      } catch {
        toast('Kunne ikke lese temafilen', true);
      }
    };
    r.readAsText(f);
  };
  inp.click();
}

/* ---------------------------------------------------------- command palette */
/* Everything the tool can do, reachable by typing part of its name. The
   features are spread across three menus and a dozen shortcuts - fine once
   you know them, a wall if you use this a few times a year. Devices are in
   here too: on a site with twenty controllers, typing part of a name beats
   hunting down the list.

   `when` decides whether an action is offered at all, so the list never
   presents something that would only fail. */
function commands() {
  const harEnhet = () => !!S.activeDev;
  const harPunkter = () => S.points.length > 0;
  const c = [];
  const add = (gruppe, etikett, kjor, o = {}) =>
    c.push(Object.assign({gruppe, etikett, kjor}, o));

  add('Naviger', 'Skann IP-område', () => { closeCmd(); $('rangeInput').focus(); $('rangeInput').select(); });
  add('Naviger', 'Søk i alle leste enheter', () => { closeCmd(); openGlobal(); }, {hint: 'Ctrl+F'});
  add('Naviger', 'Søk i punkter på denne enheten', () => { closeCmd(); $('q').focus(); }, {hint: '/', when: harPunkter});

  add('Filter', 'Vis alle punkter', () => {
    S.filters = {q: '', type: '', flag: '', writable: false, diff: false, medVerdi: false};
  S.sortMer = [];
    $('q').value = ''; $('typeSel').value = ''; renderPoints(); syncMenuStates();
  }, {when: () => harPunkter() && (S.filters.flag || S.filters.writable || S.filters.diff || S.filters.q || S.filters.type)});

  for (const [f, m] of Object.entries(FLAGS)) {
    add('Filter', T('Kun ', 'Only ') + m.label, () => {
      settFlaggfilter(S.filters.flag === f ? '' : f);
    }, {when: harPunkter,
        tilstand: () => S.filters.flag === f ? 'pa' : '',
        undertekst: () => { const n = flagCounts(S.points)[f]; return n ? n + ' punkter' : 'ingen'; }});
  }
  add('Filter', 'Kun skrivbare', () => { S.filters.writable = !S.filters.writable; renderPoints(); syncMenuStates(); },
      {when: harPunkter, tilstand: () => S.filters.writable ? 'pa' : ''});
  add('Filter', 'Kun endret siden snapshot', () => { S.filters.diff = !S.filters.diff; renderPoints(); syncMenuStates(); },
      {when: () => harPunkter() && !!S.snapshot, tilstand: () => S.filters.diff ? 'pa' : ''});

  add('Handling', 'Les punktene på nytt', () => {
    const ip = S.activeDev.address;
    delete S.cache[ip]; delete S.cacheMeta[ip]; closeCmd(); selectDevice(ip, {force: true});
  }, {when: harEnhet});
  add('Handling', 'Start/stopp live-oppdatering', () => { S.live ? stopPolling() : startPolling(); },
      {hint: 'L', when: harPunkter, tilstand: () => S.live ? 'pa' : ''});
  add('Handling', 'Sjekk en adresse', () => { closeCmd(); diagApne(); },
      {hint: 'Ctrl+D', undertekst: () => 'når du vet IP-en og den ikke svarer'});
  add('Handling', 'Søk etter enheter nå', () => { closeCmd(); rescanOnce(true); },
      {when: () => S.connected && !!$('rangeInput').value.trim(),
       undertekst: () => S.devices.length + ' ' + T('kjent', 'known')});
  add('Handling', 'Overvåk nettet kontinuerlig', () => $('rescanBtn').click(),
      {tilstand: () => RESCAN.on ? 'pa' : '',
       undertekst: () => RESCAN.on ? RESCAN.runs + ' runder' : 'av'});
  add('Handling', 'Ta snapshot', () => takeSnapshot(), {when: harPunkter});
  add('Handling', 'Frigi valgte punkter', () => { closeCmd(); releaseSelected(); },
      {when: () => harPunkter() && selectedVisible().some(p => p.writable) && !S.readOnly,
       undertekst: () => selectedVisible().filter(p => p.writable).length + ' valgt'});
  add('Handling', 'Lesemodus: blokker all skriving', () => $('roBtn').click(),
      {tilstand: () => S.readOnly ? 'pa' : ''});

  add('Visning', 'Vis alle objekttyper (ukeprogram, kalender, trendlogg)',
      () => { closeCmd(); $('allTypesBtn').click(); },
      {tilstand: () => loadPrefs().allTypes === true ? 'pa' : '',
       undertekst: () => { const t = S.typeCounts || {};
         const skjult = Object.entries(t).filter(([k]) => !VERDITYPER.has(k))
                              .reduce((n,[,v]) => n+v, 0);
         return skjult ? skjult + ' objekter skjult nå' : ''; }});
  add('Visning', 'Fullskjerm', () => { closeCmd(); byttFullskjerm(); });
  add('Handling', 'Spør NABE…', () => { closeCmd(); aapneSpor(); });
  add('Handling', 'Opptak av punkter…', () => { closeCmd(); aapneOpptak(); });
  add('Handling', 'Igangkjøringsprotokoll…', () => { closeCmd(); aapneIgang(); }, {when: () => !!S.activeDev});
  add('Handling', 'Trafikklogg…', () => { closeCmd(); aapneTrafikk(); });
  if (window.nabeAnleggsfil) add('Handling', 'Anleggsfil…', () => { closeCmd(); window.nabeAnleggsfil.aapne(); });
  if (window.nabeLeggInn) add('Handling', 'Legg inn enhet…', () => { closeCmd(); window.nabeLeggInn.aapne(); });
  add('Handling', 'Mobil…', () => { closeCmd(); aapneMobil(); });
  add('Handling', 'Modbus…', () => { closeCmd(); aapneModbus(); });
  add('Handling', 'KNX…', () => { closeCmd(); aapneKnx(); });
  add('Handling', 'Skjema: aggregat og varmekurser', () => { closeCmd(); aapneSkjema(); }, {when: harEnhet});
  add('Handling', 'Anleggssiden', () => { closeCmd(); aapneOversikt(); }, {when: () => S.devices.length > 0});
  add('Handling', 'Siden sist…', () => { closeCmd(); aapneBesok(); }, {when: () => S.devices.length > 0});
  add('Handling', 'Del visningen…', () => { closeCmd(); aapneDeling(); }, {when: () => S.devices.length > 0});
  add('Handling', 'Besøksrapport…', () => { closeCmd(); aapneRapport(); }, {when: () => S.devices.length > 0});
  add('Handling', 'Topologi…', () => { closeCmd(); aapneKart(); });
  add('Handling', 'Åpne lagret overvåkingsliste', () => { closeCmd(); fortsettHent(); });
  add('Handling', 'Simulator…', () => { closeCmd(); aapneSimulator(); });
  add('Handling', 'Se etter oppdatering…', () => { closeCmd(); aapneOppdatering(); });
  add('Handling', 'Se bakover…', () => { closeCmd(); aapneBakover(); });
  add('Handling', 'Avvik fra settpunkt…', () => { closeCmd(); aapneAvvik(); });
  add('Handling', 'Forslag til service…', () => { closeCmd(); aapneForslag(); }, {when: () => S.devices.length > 0});
  add('Handling', 'Punktkontroll…', () => { closeCmd(); aapneSat(); }, {when: () => S.devices.length > 0});
  add('Handling', 'Mest alarmerende…', () => { closeCmd(); aapneAlarmhist(); }, {when: () => S.devices.length > 0});
  add('Handling', 'Grensevarsler…', () => { closeCmd(); aapneGrenser(); });
  add('Handling', 'Støttepakke…', () => { closeCmd(); aapneStotte(); });
  add('Visning', 'Innstillinger…', () => { closeCmd(); openTema(); });
  add('Eksport', 'NABO: tagger og Variabel-fil…', () => { closeCmd(); aapneNabo(); }, {hint: 'N'});
  add('Visning', 'Utseende: farger, bilder og størrelse…',
      () => { closeCmd(); openTema('utseende'); });
  add('Visning', 'Kolonner…', () => { closeCmd(); openCols(); });
  add('Visning', 'Grupper enheter (automatisk / leverandør / nett / av)', () => $('groupBtn').click(),
      {tilstand: () => grupperingsTekst(),
       undertekst: () => { const lev = new Set(S.devices.map(d => vendorOf(d.vendor_name, d.vendor_id).label)).size;
                           const omr = new Set(S.devices.map(d => d._range).filter(Boolean)).size;
                           return `${lev} leverandører${omr > 1 ? ', ' + omr + ' nett' : ''}`; },
       when: () => S.devices.length > 0});
  add('Visning', 'Forkort punktnavn', () => $('shortBtn').click(),
      {tilstand: () => loadPrefs().shortNames !== false ? 'pa' : '',
       undertekst: () => S.namePrefix || 'ingen felles start'});
  add('Visning', 'Følg Windows lys og mørk', () => { closeCmd(); savePrefs({light: null}); temaFraValg(); },
      {tilstand: () => typeof loadPrefs().light === 'boolean' ? '' : 'pa'});
  add('Visning', 'Lys visning', () => $('themeBtn').click(),
      {tilstand: () => document.documentElement.getAttribute('data-theme') === 'light' ? 'pa' : ''});
  add('Visning', 'Tett visning', () => $('denseBtn').click(),
      {tilstand: () => document.body.classList.contains('dense') ? 'pa' : ''});
  add('Visning', 'Forhåndsles enheter i bakgrunnen', () => $('preBtn').click(),
      {tilstand: () => PRE.on ? 'pa' : ''});
  add('Visning', 'Stor visning av valgt punkt', () => { closeCmd(); openZoom(); },
      {hint: 'Z', when: () => !!S.selected});

  add('Nettverk', 'Sammenlign to enheter…', () => { closeCmd(); openSammenlign(); },
      {when: () => S.devices.filter(d => (S.cache[d.address] || []).length).length >= 2});

  add('Eksport', 'Endret siden snapshot…', () => { closeCmd(); visSnapshotrapport(); },
      {when: () => !!S.snapshot});

  add('Eksport', 'CSV…', () => { closeCmd(); exportCSV(); }, {when: harPunkter});
  add('Eksport', 'Excel…', () => { closeCmd(); exportXlsx(); }, {when: harPunkter});
  add('Eksport', 'EDE 2.3…', () => { closeCmd(); exportEDE(); }, {when: harPunkter});
  add('Visning', 'Kurver sammen', () => { closeCmd(); window.nabeKurver?.aapne(); }, {when: harPunkter});
  add('Eksport', 'Sammenlign med EDE-fil…', () => { closeCmd(); startEdeCompare(); }, {when: harPunkter});
  add('Eksport', 'Skrivelogg', () => { closeCmd(); showWriteLog(); });
  add('Visning', 'Garderobe…', () => { closeCmd(); aapneGarderobe(); });
  add('Visning', 'Tunnelen (spill)', () => { closeCmd(); aapneTunnel(); }, {when: () => !S.activeDev});
  add('Handling', 'Ukeprogram: vis og rediger', () => { closeCmd(); $('schBtn').click(); }, {when: harEnhet});

  add('Anlegg', 'Koble til på nytt', () => $('reconnBtn').click());
  add('Anlegg', 'Prøv øvingsbygget', () => { closeCmd(); window.nabeOving.start(); }, {undertekst: () => window.nabeOving.om()});
  add('Anlegg', 'Bytt BACnet-port…', async () => {
    closeCmd();
    const p = await nabeSpor(T('Hvilken UDP-port skal NABE bruke? 47808 er standard. Tomt felt velger en ledig.', 'Which UDP port should NABE use? 47808 is the standard. An empty field picks a free one.'), '');
    if (p === null) return;
    byttPort(p.trim() ? parseInt(p, 10) : null);
  });

  for (const d of S.devices) {
    const ip = d.address;
    add('Enheter', (d.device_instance == null ? '?' : d.device_instance) + ' - ' + (enhNavn(d) || ip),
        () => { closeCmd(); window.nabeVei.enhet(null, ip); },
        {undertekst: () => ip + (S.cache[ip] ? ' - ' + S.cache[ip].length + ' pkt' : '')});
  }
  return c.filter(x => !x.when || x.when());
}

let CMD_VALG = 0;

function settCmdSeg(seg) {
  CMD_SEG = seg;
  document.querySelectorAll('.cmd-segk').forEach(b =>
    b.classList.toggle('sel', b.dataset.seg === seg));
  CMD_VALG = 0;
  renderCmd();
}

function openCmd() {
  closeMenus(); closeGlobal();
  CMD_SEG = 'alt';
  document.querySelectorAll('.cmd-segk').forEach(b =>
    b.classList.toggle('sel', b.dataset.seg === 'alt'));
  $('cmdOverlay').hidden = false;
  $('cmdInput').value = '';
  CMD_VALG = 0;
  $('cmdList').classList.add('kaskade');
  renderCmd();
  $('cmdInput').focus();
}
function closeCmd() { $('cmdOverlay').hidden = true; }

/* Loose enough that "frgi" finds "Frigi valgte punkter", strict enough that
   "tett" does not land on "Kun overstyrte" - which it did when every field was
   thrown into one string and any subsequence counted as a hit ("Filter Kun
   overstyrte" contains t, e, t, t in order). Matches are scored and the label
   is what counts most; the group and the subtext only break ties. */
const cmdBrett = (t) => String(t).toLowerCase().replace(/æ/g, 'ae').replace(/[øö]/g, 'o').replace(/[åä]/g, 'a');
function cmdScore(x, q) {
  q = cmdBrett(q);
  const etikett = cmdBrett(x.etikett);
  const ekstra = cmdBrett(x.gruppe + ' ' + (x.undertekst ? x.undertekst() : ''));

  if (etikett.startsWith(q)) return 100;
  const i = etikett.indexOf(q);
  if (i >= 0) return 80 - Math.min(i, 20);          // earlier in the label is better
  if (ekstra.includes(q)) return 40;

  // Subsequence, label only - never across the group name.
  let j = 0;
  for (const ch of q) { j = etikett.indexOf(ch, j); if (j < 0) return -1; j++; }
  // A short query matching a long label this loosely is usually noise.
  return 25 - Math.min(20, Math.round(etikett.length / q.length));
}

/* Paletten husker hva du faktisk bruker.

   Et fuzzy-treff alene rangerer etter hvor godt bokstavene passer, ikke etter
   hva du gjor ti ganger om dagen. Bruk teller med som et lite paaslag - nok
   til at "Ta snapshot" legger seg over "Ta bort snapshot" naar du alltid tar
   det foerste, og for lite til aa dytte et aapenbart bedre tekstreff ned.

   Tellinga ligger i prefs og er ikke knyttet til anlegg. */
function cmdBruk() {
  const b = loadPrefs().cmdBruk;
  return (b && typeof b === 'object') ? b : {};
}

function tellCmdBruk(etikett) {
  if (!etikett) return;
  const b = cmdBruk();
  b[etikett] = (b[etikett] || 0) + 1;
  // Et tak, saa en handling du brukte mye i fjor ikke ligger evig paa toppen.
  if (b[etikett] > 50) for (const k in b) b[k] = Math.round(b[k] * 0.6);
  savePrefs({cmdBruk: b});
}

function cmdTreff() {
  const q = $('cmdInput').value.trim().toLowerCase();
  const alle = commands();
  const bruk = cmdBruk();
  // Uten soek: mest brukte foerst, resten i sin egen rekkefolge.
  if (!q) {
    return alle.slice().sort((a, b2) => (bruk[b2.etikett] || 0) - (bruk[a.etikett] || 0));
  }
  const handlinger = alle
    .map(x => ({x, s: cmdScore(x, q) + Math.min(6, (bruk[x.etikett] || 0)) * 0.8}))
    .filter(o => o.s >= 0)
    .sort((a, b2) => b2.s - a.s)
    .map(o => o.x);

  // Segmentet avgjor hva som er med. "Alt" viser handlinger foerst - de er
  // faerre og mer presise - og punktene under.
  const seg = CMD_SEG;
  if (seg === 'handling') return handlinger;
  if (seg === 'punkt') return cmdPunkter(q);
  if (seg === 'enhet') return cmdEnheter(q);
  return handlinger.concat(cmdEnheter(q), cmdPunkter(q));
}

function renderCmd() {
  const treff = cmdTreff();
  const box = $('cmdList');
  if (!treff.length) { box.innerHTML = '<div class="gs-empty">Ingen handling matcher</div>'; return; }
  CMD_VALG = Math.max(0, Math.min(CMD_VALG, treff.length - 1));

  // With a query the list is in score order, so group headings would break it
  // into meaningless fragments; they only make sense on the unfiltered list.
  const sokt = !!$('cmdInput').value.trim();
  let html = '';
  let forrige = '';
  treff.forEach((x, i) => {
    if (!sokt && x.gruppe !== forrige) { html += '<div class="cmd-group">' + esc(x.gruppe) + '</div>'; forrige = x.gruppe; }
    const st = x.tilstand ? x.tilstand() : '';
    const und = x.undertekst ? x.undertekst() : '';
    html += '<button class="cmd-item" data-i="' + i + '" aria-selected="' + (i === CMD_VALG) + '">'
      + (x.merke ? '<span class="cmd-merke">' + esc(x.merke) + '</span>' : '')
      + '<span class="cmd-label">' + esc(x.etikett)
      + (und ? '<span class="cmd-sub">' + esc(und) + '</span>' : '')
      + (sokt ? '<span class="cmd-sub">' + esc(x.gruppe) + '</span>' : '') + '</span>'
      + (x.verdi ? '<span class="cmd-verdi">' + esc(x.verdi) + '</span>' : '')
      + (st ? '<span class="cmd-state">' + esc(st) + '</span>' : '')
      + (x.hint ? '<span class="cmd-hint">' + esc(x.hint) + '</span>' : '')
      + '</button>';
  });
  box.innerHTML = html;
  box.querySelectorAll('.cmd-item').forEach(b => {
    b.onclick = () => kjorCmd(treff[+b.dataset.i]);
    b.onmousemove = () => { if (CMD_VALG !== +b.dataset.i) { CMD_VALG = +b.dataset.i; merkValgt(); } };
  });
  merkValgt();
}

function merkValgt() {
  const items = [...$('cmdList').querySelectorAll('.cmd-item')];
  items.forEach((b, i) => b.setAttribute('aria-selected', i === CMD_VALG));
  const v = items[CMD_VALG];
  if (v) v.scrollIntoView({block: 'nearest'});
}

function kjorCmd(x) {
  if (!x) return;
  tellCmdBruk(x.etikett);
  try { x.kjor(); } catch (e) { toast(e.message, true); }
  // Toggles keep the palette open so several can be set in one pass; anything
  // that opens its own surface closes the palette in its own handler.
  if (!$('cmdOverlay').hidden) renderCmd();
}

/* -------------------------------------------------------------- column setup */
/* The picker names each column for its own list, but never touches the table's
   headings - those stay exactly as they have always read. */
function colState() {
  const prefs = loadPrefs();
  const kjent = COLS.map(c => c.k);
  const rekke = Array.isArray(prefs.colOrder) ? prefs.colOrder.filter(k => kjent.includes(k)) : [];
  for (const k of kjent) if (!rekke.includes(k)) rekke.push(k);
  return {rekke, skjult: new Set(prefs.colHidden || [])};
}

function openCols() {
  $('colsOverlay').hidden = false;
  renderColsList();
}
function closeCols() { $('colsOverlay').hidden = true; }

function renderColsList() {
  const {rekke, skjult} = colState();
  const box = $('colsList');
  box.innerHTML = rekke.filter(k => !COL_BY_KEY[k].bare || COL_BY_KEY[k].bare === protAv(S.activeDev)).map(k => {
    const c = COL_BY_KEY[k];
    return `<div class="cols-row" draggable="true" data-k="${k}">
      <span class="cols-grip" aria-hidden="true">⠿</span>
      <label class="cols-name"><input type="checkbox" data-vis="${k}"${
        skjult.has(k) ? '' : ' checked'}> ${esc(c.menu)}</label>
    </div>`;
  }).join('');

  box.querySelectorAll('[data-vis]').forEach(inp => inp.onchange = () => {
    const s2 = new Set(loadPrefs().colHidden || []);
    inp.checked ? s2.delete(inp.dataset.vis) : s2.add(inp.dataset.vis);
    // Hiding every column would leave a table with nothing in it.
    if (s2.size >= COLS.length) { inp.checked = true; toast('Minst én kolonne må vises', true); return; }
    savePrefs({colHidden: [...s2]});
    renderPoints();
  });

  let dratt = null;
  box.querySelectorAll('.cols-row').forEach(row => {
    row.ondragstart = e => { dratt = row; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; };
    row.ondragend = () => { dratt = null; box.querySelectorAll('.cols-row').forEach(r => r.classList.remove('dragging','over')); };
    row.ondragover = e => { e.preventDefault(); if (dratt && dratt !== row) row.classList.add('over'); };
    row.ondragleave = () => row.classList.remove('over');
    row.ondrop = e => {
      e.preventDefault();
      row.classList.remove('over');
      if (!dratt || dratt === row) return;
      const ny = [...box.querySelectorAll('.cols-row')].map(r => r.dataset.k);
      const fra = ny.indexOf(dratt.dataset.k);
      ny.splice(fra, 1);
      ny.splice(ny.indexOf(row.dataset.k) + (fra < ny.indexOf(row.dataset.k) ? 1 : 0), 0, dratt.dataset.k);
      savePrefs({colOrder: ny});
      renderColsList();
      renderPoints();
    };
  });
}

/* The search key was rebuilt and lowercased for every point on every search.
   Measured on a 5000-point controller that made a single filter pass take
   1034 ms - a full second of frozen UI after each pause in typing. Built once
   per point instead and kept on it; the values it is made of do not change
   while the device is loaded. */
/* The label the device gives for the state it is currently in. Read in the
   background pass, so it is present for display, for search and for export
   without anyone waiting on it. */
function stateTextFor(p) {
  // A factory-made machine can keep a state, or which fault it has, as a number and nothing more.
  const tall = window.nabeTolk.tallOrd(p); if (tall) return tall;
  if (typeof p.value === 'string') { const dag = window.nabeTolk.ordVerdi(p) || window.nabeTolk.datoOrd(p.value); if (dag) return dag; }
  const st = tilstander(p);
  if (!st.length) return '';
  // A multi-state point is 1-based; a binary one answers "active"/"inactive"
  // and its two labels are inactive first. Subtracting 1 from "active" gives
  // NaN, which is why a binary point showed the raw word and not its label.
  if (typeof p.value === 'number') return (p.value ? st[p.value - 1] : p.tekst0) || '';
  if (p.value === 'inactive') return st[0] || '';
  if (p.value === 'active') return st[1] || '';
  return '';
}

/* What a point is found by beside what it is called: the words for what it is, its part, its room and its system. A_360_001_RT50 says none of
   it, and a plant of 17 000 points answered «utetemperatur» with nothing at all. The reading of the tag is the one the drawing goes by. */
let ORD_LEST = 0;                                // how many devices had been read: what a number means is settled by all of them together
const ENHETORD = {'°C': 'grader temperatur degrees temperature', ppm: 'co2 luftkvalitet', Pa: 'trykk pressure', bar: 'trykk pressure', kWh: 'energi energy', lux: 'lys light'};
const systemNr = (s) => (/^\d{2,4}[._\-]\d{1,4}$/.test(s) ? s.split(/[._\-]/).map((d) => d.replace(/^0+(?=\d)/, '')).join('.') : '');
function ordene(p) {
  if (p._ord && p._ord.lest === ORD_LEST) return p._ord;
  const [x, d] = lestAv(p);
  const o = x ? window.nabeTolk.sokeord(x, d ? d.plass : '', d ? d.sys : '') : '', e = ENHETORD[p.unit_symbol];
  return p._ord = {lest: ORD_LEST, ord: e ? `${o || ' '}${e} ` : o, kode: x ? x.kode.toLowerCase() : '', rom: x ? x.rom.toLowerCase() : '', iRom: x ? x.rom : '', iSys: x ? x.sys : '', sys: x ? systemNr(x.sys || (d && d.sys) || '') : ''};
}
const ordFor = (p) => ordene(p).ord;
// What the tag says, and the part of the drawing it belongs to. What the part as a whole turned out to be goes before what one point of it looks like.
function lestAv(p) {
  const d = window.nabeSkjema ? window.nabeSkjema.delFor(p, p[PAA_ENHET]) : null, x = window.nabeTolk ? window.nabeTolk.tolkPunkt(p) : null;
  if (d && d.k && d.k.kode && !x.under) x.art = d.k.art;
  return [x, d];
}
/* «Avtrekkstemperatur», read out of the tag, for a point the plant itself has not described. It is shown as what it is, and is never written to a file. */
function sagtOm(p) {
  if (!p || String(p.description || '').trim() || !window.nabeTolk) return '';
  const [x, d] = lestAv(p); return window.nabeTolk.sagt(x, d ? d.plass : '', d ? d.sys : '');
}
// The same words in Norwegian, whatever language the page is in: for a station, where the plant's own texts are Norwegian.
function paaNorsk(fn) {
  const s = SPRAAK; if (s === 'nb') return fn();
  SPRAAK = 'nb'; try { return fn(); } finally { SPRAAK = s; }
}
const sagtNorsk = (p) => paaNorsk(() => sagtOm(p));
// The room a point is in goes by its name as well: the light in 01-105 is called «Kantine», and the temperature beside it only 01-105.
const ROMNAVN = new Map();
function romNavnet(ip, sys, rom) {
  const l = S.cache[ip]; let h = ROMNAVN.get(ip); if (!l || !window.nabeSkjema) return '';
  if (!h || h.l !== l) { ROMNAVN.set(ip, h = {l, m: new Map()}); const d = S.devices.find((x) => x.address === ip); for (const s of window.nabeSkjema.systemeneI(l, d ? d.object_name : '')) for (const r of s.romData.values()) { const n = window.nabeTolk.romKalt(r); if (n) h.m.set(`${r.sys}|${r.rom}`, ` ${n.toLowerCase()} `); } }
  return h.m.get(`${sys}|${rom}`) || '';
}
// A point in a line of text: its tag, and what it is, in the plant's words or in those the tag gives.
const punktMedOrd = (p) => [p.name || p.objid, p.description || sagtOm(p)].filter(Boolean).join(', ');
// «Pumper», «viftene»: the ending is not what anybody looks for. Kept, for the same few words are asked about for every point.
const STAMMER = new Map();
function omOrd(o) {
  let h = STAMMER.get(o);
  if (!h) { if (STAMMER.size > 500) STAMMER.clear(); STAMMER.set(o, h = {sys: systemNr(o), stamme: o.length > 4 && !/\d/.test(o) ? o.replace(/(ene|er|en|et|a|r|s)$/, '') : ''}); }
  return h;
}
function iOrdene(o, p) {
  const x = ordene(p); if (x.ord.includes(' ' + o)) return true;
  const h = omOrd(o); if ((h.stamme && h.stamme !== o && x.ord.includes(' ' + h.stamme)) || (h.sys && x.sys === h.sys) || (/\d/.test(o) && o.length > 2 && (x.kode.startsWith(o) || x.rom === o))) return true;
  return !!x.iRom && o.length > 2 && romNavnet(p[PAA_ENHET], x.iSys, x.iRom).includes(' ' + (h.stamme || o));
}
function hayFor(p) {
  if (p._hay === undefined) {
    // The number that stands in the table is what people have in front of them, so a register is found by 40012, HR 40012 and HR40012.
    const m = p.modbus || p.knx ? punktMerke(p) : '';
    p._hay = ((p.name || '') + ' ' + (p.description || '') + ' ' + p.objid + ' ' + (m && m + ' ' + m.replace(' ', '') + ' ')
              + (p.alarmkode ? '' : tilstander(p).join(' ')) + ' ' + (p.unit_symbol || '') + (p.klemme ? ` klemme:${p.klemme[0]}; kanal:${p.klemme[1]};` : '')).toLowerCase();
  }
  // An alarm code can be any of two hundred alarms, and is found by the one it is.
  const tall = window.nabeTolk.tallOrd(p);
  return tall || (p.alarmkode && p.value > 0) ? `${p._hay} ${(tall || window.nabeTolk.verdi(p)).toLowerCase()}` : p._hay;
}

/* Soek med flere ord: alle maa treffe, uansett rekkefolge.

   Punktnavn er satt sammen av anlegg, system og komponent i en rekkefolge man
   ikke husker - "+AB12=360.001-RT601". Et sammenhengende soek fant bare det du
   skrev i riktig rekkefolge, saa du maatte kjenne navnet for aa lete etter det.

   Naa er mellomrom "og": AB12 RT601 finner alle RT601 paa AB12, uansett hva
   som staar mellom dem. I tillegg:
     -ord      utelater treff som inneholder ordet
     "to ord"  soeker etter dem som en sammenhengende frase

   Ordene tolkes en gang per soek, ikke en gang per punkt - paa 2418 punkter er
   det forskjellen paa en tolkning og to tusen.

   Det som er sagt slik man sier det, blir forstaatt: «pumpe i alarm», «co2 over 800», «temperatur mellom 18 og 20».
   I hermetegn, eller med `ordrett`, er ordene bare ord. */
const TALL_ORD = '(-?\\d+(?:[.,]\\d+)?)';
const SAGT = [
  [/(^|\s)(?:i|in) alarm(?=\s|$)/g, 'in-alarm'], [/(^|\s)(?:i hånd|i hand|overstyrte?|in hand|overridden)(?=\s|$)/g, 'haand'],
  [/(^|\s)(?:med feil|with (?:a )?fault|in fault)(?=\s|$)/g, 'fault'], [/(^|\s)(?:ute av drift|out of service)(?=\s|$)/g, 'out-of-service'],
  [/(^|\s)(?:(?:som |er )?(?:står stille|står|stoppet|stoppa)|not running|stopped)(?=\s|$)/g, 'staar'], [/(^|\s)(?:(?:som |er )?(?:går|i drift)|running)(?=\s|$)/g, 'gaar'],
  [/(^|\s)(?:ingen|uten|mangler|manglende|no|without|missing) (?:følere?|sensors?)(?=\s|$)/g, 'ufoler'],
];
/* Whether a fan, a pump or another machine runs, asked of the one point of it that says so: the run signal, and what it is told where there is none. */
function gaarNaa(p) {
  const k = window.nabeSkjema ? window.nabeSkjema.delFor(p, p[PAA_ENHET]).k : null;
  return k && ['vifte', 'pumpe', 'varmepumpe', 'kompressor', 'kjel', 'elkjel', 'gjenvinner'].includes(k.art) && p === (k.pkt.drift || k.pkt.start || k.pkt.paadrag) ? window.nabeTolk.meldtDrift(p) : null;
}
const SAGT_ER = {haand: (p) => (window.nabeSkjema ? window.nabeSkjema.haandPunkt(p) : hasFlag(p, 'overridden')), gaar: (p) => gaarNaa(p) === true, staar: (p) => gaarNaa(p) === false,
  ufoler: (p) => /^(no-sensor|open-loop|shorted-loop)$/.test(p.reliability || '')};
const SAGT_TALL = [
  [new RegExp(`(^|\\s)(?:mellom|between) ${TALL_ORD} (?:og|and) ${TALL_ORD}(?=\\s|$)`, 'g'), ' $2..$3'],
  [new RegExp(`(^|\\s)(?:over|mer enn|høyere enn|større enn|above|more than|higher than) ${TALL_ORD}(?=\\s|$)`, 'g'), ' >$2'],
  [new RegExp(`(^|\\s)(?:under|mindre enn|lavere enn|kaldere enn|below|less than|lower than|colder than) ${TALL_ORD}(?=\\s|$)`, 'g'), ' <$2'],
];
function sokeOrd(q, ordrett) {
  const nei = [], tall = [], flagg = [], hel = q; let ja = [], fyll = false;
  if (!ordrett) {
    for (const [re2, f] of SAGT) q = q.replace(re2, () => { flagg.push(f); return ' '; });
    for (const [re2, ny] of SAGT_TALL) q = q.replace(re2, ny);
    // «Klemme 7 kanal 1»: a place on the rail, and not a 7 and a 1 somewhere in the text
    q = q.replace(/(^|\s)(?:klemme|terminal) (\d+)(?=\s|$)/g, '$1klemme:$2;').replace(/((?:klemme:\d+;|\b[ke][lm]\d{4}\S*),?) (?:kanal|channel) (\d+)(?=\s|$)/g, '$1 kanal:$2;');
  }
  const re = /(-?)"([^"]*)"|(-?)(\S+)/g;
  let m;
  while ((m = re.exec(q)) !== null) {
    const v = m[2] === undefined ? valgSok(m[0]) : null;
    if (v) { tall.push(v); continue; }
    const negativ = (m[1] || m[3]) === '-';
    const ord = (m[2] !== undefined ? m[2] : m[4]).toLowerCase().trim();
    if (!ord) continue;
    (negativ ? nei : ja).push(ord);
  }
  // «Temperaturen i kantina»: the small words hold a sentence together, and stand in no tag.
  if (!ordrett && ja.length > 1) { const uten = ja.filter((o) => !/^(i|og|til|for|som|er|the|of|in|and)$/.test(o)); if (uten.length && uten.length < ja.length) { ja = uten; fyll = true; } }
  return (ja.length || nei.length || tall.length || flagg.length) ? {ja, nei, tall, flagg, tolket: fyll || q !== hel} : null;
}

/* A word that is a comparison on the value instead of a word in the name:
   >25  <10  >=0  =1  and a range, 20..22. "verdi>25" works too. Comma or point
   as the decimal mark. */
function valgSok(ord) {
  const n = (s) => parseFloat(s.replace(',', '.'));
  let m = /^(?:verdi|value|v)?(>=|<=|>|<|=)(-?\d+(?:[.,]\d+)?)$/.exec(ord);
  if (m) return {op: m[1], a: n(m[2])};
  m = /^(-?\d+(?:[.,]\d+)?)\.\.(-?\d+(?:[.,]\d+)?)$/.exec(ord);
  if (m) { const a = n(m[1]), b = n(m[2]); return {op: '..', a: Math.min(a, b), b: Math.max(a, b)}; }
  return null;
}

function valgTreff(v, k) {
  if (typeof v !== 'number' || !isFinite(v)) return false;
  switch (k.op) {
    case '>': return v > k.a;
    case '<': return v < k.a;
    case '>=': return v >= k.a;
    case '<=': return v <= k.a;
    case '=': return Math.abs(v - k.a) < 1e-9;
    default: return v >= k.a && v <= k.b;
  }
}

/* 360.002, 360_002 and 360-002 are the same system, and nobody remembers which of them this plant writes. */
const utenSkille = (s) => s.replace(/[._\-\/\s+=|]+/g, '');
function iTaggen(o, p) {
  if (!p || !p.name || o.length < 5 || !/\d/.test(o) || !(/[._\-\/]/.test(o) || (o.length > 5 && /[a-zæøå]/.test(o)))) return false;
  if (p._flat === undefined) p._flat = utenSkille(String(p.name).toLowerCase());
  return p._flat.includes(utenSkille(o));
}
function sokTreff(hay, ord, p) {
  for (const o of ord.nei) if (hay.includes(o)) return false;
  for (const o of ord.ja)  if (!hay.includes(o) && !iTaggen(o, p) && !(p && p.type && iOrdene(o, p))) return false;
  for (const k of ord.tall || []) if (!p || !valgTreff(p.value, k)) return false;
  for (const f of ord.flagg || []) if (!p || !(SAGT_ER[f] ? SAGT_ER[f](p) : hasFlag(p, f))) return false;
  return true;
}
// One word against one point: in what it is called, or in what it is.
const punktHar = (o, p) => hayFor(p).includes(o) || iTaggen(o, p) || iOrdene(o, p);

/* ---------------------------------------------------------------- filtering */

/* The table and the selection bar both ask for the visible points in the same
   redraw. The answer cannot change within one task, so the second asker gets
   the first one's list. */
let VIS_MEMO = null;
/* KNX says nothing when nothing happens, so how long ago a value was heard says whether it is still true. */
function alderTekst(epoch) {
  const s = Math.max(0, Math.round(Date.now() / 1000 - epoch));
  const t = s < 90 ? T(`${s} s`, `${s} s`) : s < 5400 ? T(`${Math.round(s / 60)} min`, `${Math.round(s / 60)} min`)
    : s < 172800 ? T(`${Math.round(s / 3600)} t`, `${Math.round(s / 3600)} h`) : T(`${Math.round(s / 86400)} d`, `${Math.round(s / 86400)} d`);
  return T(`Hørt for ${t} siden`, `Heard ${t} ago`);
}

function visiblePoints() {
  // What it was worked out from goes with it: a device can be left and another one opened before the memory is cleared.
  const av = JSON.stringify([S.filters, S.sort, S.sortMer]);
  if (VIS_MEMO && VIS_MEMO.punkter === S.points && VIS_MEMO.av === av) return VIS_MEMO.ut;
  if (!VIS_MEMO) queueMicrotask(() => { VIS_MEMO = null; });
  VIS_MEMO = {punkter: S.points, av, ut: beregnSynlige()};
  return VIS_MEMO.ut;
}

/* A point with nothing to show. One that had a value and has lost it is not that, nor is one that says it is in fault: they are what
   somebody looking for an error is looking for. */
const utenVerdi = (p) => (p.unread || p.value === null || p.value === undefined) && !p._borte && !p.mistet && !(p.status || []).includes('fault');
/* Nobody has seen how it is: no answer for the value, or for its flags. Modbus and KNX have no flags to read. */
const ikkeSett = (p, ip) => !!p.unread || (p.status_lest === false && VERDITYPER.has(p.type) && !/^(mb|kx):/.test(String(ip || '')));
function beregnSynlige() {
  const {q, type, flag, writable, diff, medVerdi} = S.filters;
  let ord = sokeOrd(q.trim().toLowerCase());
  // What was understood and found nobody is looked for as it stands.
  if (ord && ord.tolket && !S.points.some(p => sokTreff(hayFor(p), ord, p))) ord = sokeOrd(q.trim().toLowerCase(), true);
  let out = S.points.filter(p => {
    if (type && p.type !== type) return false;
    if (flag && !hasFlag(p, flag)) return false;
    if (writable && !p.writable) return false;
    if (diff && !isDiff(p)) return false;
    if (medVerdi && utenVerdi(p)) return false;
    if (ord && !sokTreff(hayFor(p), ord, p)) return false;
    return true;
  });
  /* Sortering paa flere kolonner.

     "Type, saa navn" er den naturlige maaten aa lese en punktliste paa - alle
     temperaturene sammen, i navnerekkefolge. Med en kolonne om gangen maatte
     man velge hvilken av dem man ville ha.

     S.sort er fortsatt den foerste noekkelen, og S.sortMer er de neste. Shift
     paa en kolonneoverskrift legger den til i stedet for aa erstatte. */
  const noekler = [S.sort].concat(S.sortMer || []);
  const felt = (p, key) => {
    if (key === 'objid') return (TYPE_CLASS[p.type] ? '0' : '1') + p.type + String(p.instance).padStart(9, '0');       // the nine every controller has come first
    if (key === 'description' && !p.description) return sagtOm(p);
    const v = p[key];
    return (v === null || v === undefined) ? '' : v;
  };
  // Keys worked out once per point, not once per comparison.
  const nokkel = new Map(out.map(p => [p, noekler.map(({key}) => felt(p, key))]));
  out.sort((a, b) => {
    const ka = nokkel.get(a), kb = nokkel.get(b);
    for (let i = 0; i < noekler.length; i++) {
      const x = ka[i], y = kb[i];
      const c = (typeof x === 'number' && typeof y === 'number') ? x - y
              : NORSK.compare(String(x), String(y));
      if (c) return c * noekler[i].dir;
    }
    return 0;
  });
  return out;
}

function isDiff(p) {
  if (!S.snapshot || !S.activeDev) return false;
  const k = wkey(S.activeDev.address, p.objid);
  return k in S.snapshot && S.snapshot[k] !== p.value;
}

/* ------------------------------------------------------------ render points */
/* Both the header and the body are generated from this list, so the order can
   be changed without the two drifting apart. `menu` is only what the column
   picker calls it, the table's own headings are left exactly as they were. */
/* A Modbus register the way a technician writes it: HR 40012, IR 30001, CO 1, DI 10001. The number is the Modicon one, which is
   what register lists and Niagara use; the address in the device is one lower. */
const MB_SLAG = {holding: ['HR', 40001, 'holding-register'], input: ['IR', 30001, 'input-register'], coil: ['CO', 1, 'coil'], discrete: ['DI', 10001, 'discrete input']};
// What a point is called where it is, on its own bus: the register, the group address or the object.
const punktMerke = (p) => { const m = p.modbus && (MB_SLAG[p.modbus.function] || [p.modbus.function, 0]); return m ? `${m[0]} ${m[1] + p.modbus.address}` : p.knx ? `GA ${p.knx.ga}` : `${shortType(p.type)} ${p.instance}`; };
// What it is called where there is room for one name. A register nobody has named goes by its number, the same everywhere.
const punktNavn = (p) => (p.modbus && /^(HR|IR|CO|DI)\d+$/.test(p.name || '') ? punktMerke(p) : p.name || p.objid);
function modbusCelle(p) {
  const f = p.modbus.function, a = p.modbus.address;
  const [kort, grunn, navn] = MB_SLAG[f] || [f, 0, f];
  return `<span class="type-tag ${TYPE_CLASS[p.type] || ''}" title="${esc(`${navn} ${a}`)}">${kort}</span><span class="inst" title="${esc(T(`Adresse ${a} i enheten`, `Address ${a} in the device`))}">${grunn + a}</span>`;
}

const COLS = [
  {k: 'objid', label: 'Objekt', menu: 'Objekt', cls: 'c-obj', col: 'w-obj',
   cell: p => p.knx ? `<span class="type-tag ${TYPE_CLASS[p.type] || ''}" title="${esc(T('Gruppeadresse', 'Group address'))}">GA</span><span class="inst">${esc(p.knx.ga)}</span>`
     : p.modbus ? modbusCelle(p)
     : `<span class="type-tag ${TYPE_CLASS[p.type] || ''}">${shortType(p.type)}</span><span class="inst">${p.instance}</span>`},
  {k: 'name', label: 'Tag', menu: 'Tag', cls: 'c-name', col: '',
   attrs: p => ` title="${esc(p.name ? punktNavn(p) : '')}"`,
   cell: p => (window.nabeRegister && (nabeRegister.raa(p) || nabeRegister.raaKnx(p)) ? `<span class="uten-navn">${T('uten navn', 'no name')}</span>` : esc(shortName(p) || '–')) + (renderPoints.beskr ? '' : flaggTag(p)) + (window.nabeKurve ? window.nabeKurve.merke(p) : '')},
  {k: 'description', label: 'Beskrivelse', menu: 'Beskrivelse', cls: 'c-desc', col: '',
   attrs: p => ` title="${esc(p.description || (sagtOm(p) && T('Lest av taggen. Enheten gir ingen beskrivelse.', 'Read from the tag. The device gives no description.')))}"`,
   // Why it is in alarm is about what it measures, and there is room for it here.
   cell: p => { const b = (window.nabeRegister && nabeRegister.tekst(p)) ?? (p.description || ''), s = b ? '' : sagtOm(p); return (s ? `<span class="av-taggen">${esc(s)}</span>` : beskrHtml(b)) + flaggTag(p); }},
  {k: 'value', label: 'Verdi', menu: 'Verdi', cls: 'c-val', col: 'w-val',
   extraCls: p => fmtVal(p.value).c + (p.unread ? ' unread' : '') + (p.sist && Date.now() / 1000 - p.sist > 3600 ? ' gammel' : '')
     + (typeof rarVerdi === 'function' && rarVerdi(p) ? ' rar' : '')
     + (typeof flatVerdi === 'function' && flatVerdi(p) ? ' flat' : '')
     + (typeof dodTittel === 'function' && dodTittel(p) ? ' dod' : ''),
   attrs: p => p.unread && !p.venter ? ` title="${T('Ingen svar fra enheten på dette punktet', 'No answer from the device for this point')}"`
     : (typeof rarGrunn === 'function' && rarGrunn(p)) ? ` title="${esc(rarGrunn(p))}"`
     : (typeof dodTittel === 'function' && dodTittel(p)) ? ` title="${esc(dodTittel(p))}"`
     : p.sist ? ` title="${esc(alderTekst(p.sist))}"`
     : ORDTYPE.test(p.type) ? ` title="${esc(verdiOrd(p))}"`
     : stateTextFor(p) ? ` title="${esc(`${stateTextFor(p)} (${p.value})`)}"`
     : (typeof flatVerdi === 'function' && flatVerdi(p) ? ` title="${esc(flatTittel(p))}"` : ''),
   cell: verdiCelle},
  {k: '_u', label: '', get menu() { return T('Enhet', 'Unit'); }, cls: 'c-unit', col: 'w-unit', nosort: true,
   cell: p => esc(p.unit_symbol || '')},
  // KNX talks when it wants to: when it was heard belongs beside what it said. No other bus has this column.
  {k: 'sist', label: 'Hørt', menu: 'Hørt', cls: 'c-sist', col: 'w-sist', bare: 'knx',
   cell: p => (p.sist && window.nabeRegister ? esc(nabeRegister.siden(p.sist)) : '')},
];
const COL_BY_KEY = Object.fromEntries(COLS.map(c => [c.k, c]));

/* Order and visibility are the user's, kept across sessions. Anything saved
   that no longer exists is dropped, and anything new is appended, so an older
   saved layout cannot make a column unreachable. */
function orderedCols() {
  const lagret = loadPrefs().colOrder;
  const kjent = COLS.map(c => c.k);
  const rekke = Array.isArray(lagret) ? lagret.filter(k => kjent.includes(k)) : [];
  for (const k of kjent) if (!rekke.includes(k)) rekke.push(k);
  const skjult = new Set(loadPrefs().colHidden || []);
  const prot = protAv(S.activeDev);
  return rekke.map(k => COL_BY_KEY[k]).filter(c => !skjult.has(c.k) && (!c.bare || c.bare === prot));
}

// The description column must be dropped from the markup entirely when the
// pane is narrow. Hiding it with CSS alone is not enough: under
// table-layout:fixed its <col> still claims a share of the free width, which
// starves the name column down to a couple of characters.
const DESC_MIN_WIDTH = 560;
const MAX_ROWS = 500;

/* Chip-raden over tabellen: hvert aktive filter, med krysset som slaar det av.

   Filtrene laa i en meny med haker, og de ble bare nevnt naar ingenting matchet.
   En filtrert liste MED treff saa ut som hele lista - og et punkt som er
   filtrert bort ser ut som et punkt som ikke finnes. */
function tegnFilterChips() {
  const boks = document.getElementById('filterChips');
  if (!boks) return; if (document.body.classList.contains('viser-skjema')) { boks.hidden = true; return; }
  const f = S.filters;
  const chips = [];
  // What is typed and the kind chosen stand in their own fields right above. A chip is for what lies hidden in a menu.
  if (f.flag)      chips.push({k: 'flag',     e: T('Status', 'Status'),  v: FLAGS[f.flag] ? FLAGS[f.flag].label : f.flag});
  if (f.writable)  chips.push({k: 'writable', e: T('Kun', 'Only'),       v: T('skrivbare', 'writable')});
  if (f.diff)      chips.push({k: 'diff',     e: T('Kun', 'Only'),       v: T('endret siden snapshot', 'changed since the snapshot')});
  if (f.medVerdi)  chips.push({k: 'medVerdi', e: T('Kun', 'Only'),       v: T('med verdi', 'with a value')});

  if (!chips.length || !S.activeDev) { boks.hidden = true; boks.innerHTML = ''; return; }
  boks.hidden = false;
  boks.innerHTML = chips.map(c =>
    `<span class="fchip">${esc(c.e)} <b>${esc(c.v)}</b>` +
    `<button class="fchip-x" data-av="${c.k}" title="${T('Fjern dette filteret', 'Remove this filter')}"` +
    ` aria-label="${T('Fjern filter', 'Remove filter')} ${esc(c.e)} ${esc(c.v)}">✕</button></span>`).join('')
    + (chips.length > 1
        ? `<button class="fchip-alle" id="fchipAlle">${T('Nullstill alle', 'Clear all')}</button>` : '');

  boks.querySelectorAll('[data-av]').forEach(b2 => b2.onclick = () => {
    const k = b2.dataset.av;
    if (k === 'flag') S.filters.flag = '';
    else S.filters[k] = false;
    syncMenuStates();
    flyttRader(document.getElementById('pointsWrap'), renderPoints);
  });
  const alle = document.getElementById('fchipAlle');
  if (alle) alle.onclick = () => {
    S.filters = {q: '', type: '', flag: '', writable: false, diff: false, medVerdi: false};
  S.sortMer = [];
    const q = document.getElementById('q'); if (q) q.value = '';
    const s2 = document.getElementById('typeSel'); if (s2) s2.value = '';
    syncMenuStates();
    flyttRader(document.getElementById('pointsWrap'), renderPoints);
  };
}

/* ------------------------------------------------------- lagrede visninger */
/* Et navngitt oppsett av filter, sortering og kolonner.

   Paa et anlegg gjor man det samme utvalget om igjen hver gang: "alt som er i
   alarm", "alle settpunkt", "det som er overstyrt". I dag maa det settes opp
   paa nytt hver eneste okt - fire klikk og et soek for aa komme tilbake til
   noe du saa paa i gaar.

   Visningene ligger i prefs, altsaa per maskin og ikke per anlegg. Det er med
   vilje: maaten DU leser et anlegg paa er den samme uansett hvilket anlegg det
   er, og et filter som "kun overstyrte" gir mening overalt. */
const TOMT_FILTER = {q: '', type: '', flag: '', writable: false, diff: false, medVerdi: false};
function hentVisninger() {
  const v = loadPrefs().visninger;
  return Array.isArray(v) ? v : [];
}

function naavaerendeVisning() {
  const p = loadPrefs();
  return {
    filters: {...S.filters},
    sort: {...S.sort},
    colHidden: p.colHidden || [],
    colOrder: p.colOrder || [],
  };
}

function lagreVisning(navn) {
  navn = (navn || '').trim();
  if (!navn) return false;
  const alle = hentVisninger().filter(v => v.navn !== navn);
  alle.push({navn, ...naavaerendeVisning()});
  // Nyeste sist, men lista vises alfabetisk - man leter etter navn, ikke tid.
  alle.sort((a, b) => a.navn.localeCompare(b.navn, 'no'));
  savePrefs({visninger: alle});
  return true;
}

function slettVisning(navn) {
  savePrefs({visninger: hentVisninger().filter(v => v.navn !== navn)});
}

function brukVisning(navn) {
  const v = hentVisninger().find(x => x.navn === navn);
  if (!v) return false;
  S.filters = {...TOMT_FILTER, ...(v.filters || {})};
  if (v.sort) S.sort = {...v.sort};
  savePrefs({colHidden: v.colHidden || [], colOrder: v.colOrder || []});
  const q = $('q'); if (q) q.value = S.filters.q || '';
  const ts = $('typeSel'); if (ts) ts.value = S.filters.type || '';
  syncMenuStates();
  flyttRader($('pointsWrap'), renderPoints);
  toast(T('Visning: ', 'View: ') + navn);
  return true;
}

/* Menyen med visningene. Bygges hver gang den apnes, saa den alltid viser det
   som faktisk ligger lagret. */
function tegnVisninger() {
  const pop = $('visPop');
  if (!pop) return;
  const alle = hentVisninger();
  const naa = {...TOMT_FILTER, ...naavaerendeVisning().filters};
  let h = '';
  if (alle.length) {
    h += `<div class="menu-gruppe">${T('Lagrede', 'Saved')}</div>`;
    h += alle.map(v => {
      const f = {...TOMT_FILTER, ...(v.filters || {})}, lik = Object.keys(TOMT_FILTER).every(k => f[k] === naa[k]);
      return `<button class="menu-item" data-vis="${esc(v.navn)}">${esc(v.navn)}`
        + `<span class="menu-state">${lik ? '✓' : ''}</span>`
        + `<span class="vis-slett" data-slett="${esc(v.navn)}" title="${T('Slett visningen', 'Delete the view')}">✕</span>`
        + '</button>';
    }).join('');
    h += '<div class="menu-sep"></div>';
  } else {
    h += `<div class="menu-gruppe">${T('Ingen lagret ennå', 'None saved yet')}</div>`;
  }
  h += `<button class="menu-item" id="visLagre">${T('Lagre det du ser nå…', 'Save what you see now…')}</button>`;
  pop.innerHTML = h;

  pop.querySelectorAll('[data-vis]').forEach(b3 => b3.onclick = e => {
    if (e.target.dataset.slett) return;      // krysset handteres under
    brukVisning(b3.dataset.vis);
    closeMenus();
  });
  pop.querySelectorAll('[data-slett]').forEach(x => x.onclick = e => {
    e.stopPropagation();
    const foer = hentVisninger(), navn = x.dataset.slett;
    slettVisning(navn);
    tegnVisninger();
    toast(T(`Visningen «${navn}» er slettet`, `The view “${navn}” is deleted`), false, {gjor: () => { savePrefs({visninger: foer}); tegnVisninger(); }});
  });
  const lagre = $('visLagre');
  if (lagre) lagre.onclick = async () => {
    closeMenus();
    const navn = await nabeSpor(T('Navn på visningen:', 'Name of the view:'), forslagVisningsnavn(), T('Lagre', 'Save'));
    if (navn && lagreVisning(navn)) { toast(T('Visning lagret: ', 'View saved: ') + navn.trim()); }
    tegnVisninger();
  };
}

/* Et forslag basert paa hva som faktisk er valgt - de fleste visninger heter
   det samme som filteret sitt. */
function forslagVisningsnavn() {
  const f = S.filters, d = [];
  if (f.flag && FLAGS[f.flag]) d.push(FLAGS[f.flag].label);
  if (f.writable) d.push(T('skrivbare', 'writable'));
  if (f.diff) d.push(T('endret', 'changed'));
  if (f.medVerdi) d.push(T('med verdi', 'with a value'));
  if (f.type) d.push(typeOrd(f.type));
  if (f.q.trim()) d.push('«' + f.q.trim() + '»');
  return d.length ? d.join(' + ') : T('Min visning', 'My view');
}

/* Feiltilstand med vei videre. */
function feilVisning(ip, tittel, detalj) {
  venterAv();
  const wrap = $('pointsWrap');
  if (!wrap) return;
  if (window.nabeHjem) window.nabeHjem.gjem(wrap);
  wrap.innerHTML =
    '<div class="empty feilrute">'
    + `<div class="feil-tittel">${esc(tittel)}</div>`
    + `<div class="feil-detalj">${esc(detalj || '')}</div>`
    + `<div class="feil-adr">${esc(adrVis(ip))}</div>`
    + '<div class="feil-knapper">'
    + '<button class="btn primary" id="feilRetry">Prøv igjen</button>'
    + '<button class="btn" id="feilTilbake">Velg en annen enhet</button>'
    + '</div></div>';
  const r = $('feilRetry');
  if (r) r.onclick = () => selectDevice(ip);
  const tb = $('feilTilbake');
  if (tb) tb.onclick = () => {
    slippEnheten();
    const f = document.querySelector('#devList .dev');
    if (f) f.focus();
  };
}

/* Sekvenser: to tastetrykk etter hverandre i stedet for en akkord.

   g d, g p, g o - "gaa til enheter / punkter / overvaaking". Lettere aa lære
   og huske enn Ctrl+Alt-kombinasjoner, og de krasjer ikke med nettleseren.

   Vinduet er kort med vilje: skriver du g i et soekefelt skal det bli en g. */
let SEKV = {tast: '', tid: 0};
const SEKV_VINDU = 900;

function sekvensTast(e) {
  // Aldri naar noen skriver.
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)) return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;

  const naa = Date.now();
  const k = e.key.toLowerCase();
  if (SEKV.tast === 'g' && naa - SEKV.tid < SEKV_VINDU) {
    SEKV = {tast: '', tid: 0};
    /* Maalene maa kunne ta imot fokus. Et enhetskort er en button og gaar av
       seg selv; en tabellrad og overvaakingslista er ikke fokuserbare, saa der
       er det ruta som faar fokus - den har tabindex="-1" nettopp for dette. */
    const fokus = (sel) => { const el = document.querySelector(sel); if (el) el.focus(); return !!el; };
    if (k === 'd') { fokus('#devList .dev') || fokus('#devList'); return true; }
    if (k === 'p') {
      fokus('#pointsWrap');
      // Er ingen rad valgt, velg den foerste - ellers er "gaa til punkter" et
      // hopp uten et sted aa staa.
      if (!S.selected && S.points.length) {
        const f = visiblePoints()[0];
        if (f) selectPoint(f.objid);
      }
      return true;
    }
    if (k === 'o') { fokus('#watchList'); return true; }
    if (k === 's') { const q = $('q'); if (q) { q.focus(); q.select(); } return true; }
    return false;
  }
  if (k === 'g') { SEKV = {tast: 'g', tid: naa}; return true; }
  SEKV = {tast: '', tid: 0};
  return false;
}

/* --------------------------------------------------------------- rapporter */
/* C5 - sesjonsrapport, og C4 - hva har endret seg siden snapshot.

   Begge svarer paa noe man uansett skriver i en e-post etterpaa: hva gjorde
   jeg, og hva beveget seg mens jeg holdt paa. Verktoyet vet det allerede - det
   har bare aldri sagt det samlet.

   De deler dialog og kopiknapp, fordi begge skal kunne limes rett inn et annet
   sted. Derfor bygges innholdet som tekst med en enkel HTML-speiling, ikke som
   en tabell man maa formatere om for aa faa den ut. */
let OKT_START = Date.now();
let RAPPORT_TEKST = '';

function closeRapport() { $('raportOverlay').hidden = true; }

/* What has moved since the snapshot. What did not is not listed: that it did not is the first line. */
async function visSnapshotrapport() {
  if (!S.snapshot || !S.activeDev) {
    toast(T('Ta et snapshot først. Rapporten viser hva som har endret seg siden da.', 'Take a snapshot first. The report shows what has changed since then.'), true);
    return;
  }
  const ip = S.activeDev.address, navn = navnPaaEnhet(S.activeDev), kl = S.snapAt.toLocaleTimeString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO', {hour: '2-digit', minute: '2-digit'});
  const endret = [], nye = [], sett = new Set(), lik = (a, c) => (typeof a === 'number' && typeof c === 'number' ? Math.abs(a - c) <= 1e-9 : String(a) === String(c));
  // Read before it is compared: without that, nothing has changed because nobody has looked.
  let taus = 0;
  if (!iFortid()) {
    $('rapTittel').textContent = T('Endret siden snapshot', 'Changed since the snapshot'); $('rapBody').innerHTML = `<p class="sr-linje"><span class="spin"></span> ${T('Leser punktene på nytt…', 'Reading the points again…')}</p>`; RAPPORT_TEKST = ''; $('raportOverlay').hidden = false;
    const svart = await svarerNaa(S.points.filter(p => p.value !== null && p.value !== undefined || (ip + '|' + p.objid) in S.snapshot && S.snapshot[ip + '|' + p.objid] !== null).map(p => p.objid));
    if ($('raportOverlay').hidden) return;
    if (!S.snapshot || !S.activeDev || S.activeDev.address !== ip) { closeRapport(); return; }
    for (const p of S.points) { const v = S.snapshot[ip + '|' + p.objid]; if (v !== null && v !== undefined && !svart.has(p.objid)) { p._sroTaus = true; taus++; } else delete p._sroTaus; }
    if (taus && !svart.size) { $('rapBody').innerHTML = `<p class="sr-linje">${esc(T(`Enheten svarer ikke nå, så det kan ikke sies hva som har endret seg siden ${kl}.`, `The device does not answer now, so it cannot be said what has changed since ${kl}.`))}</p>`; return; }
  }
  for (const p of S.points) {
    const n = ip + '|' + p.objid; sett.add(n); if (taus && p._sroTaus) continue;
    if (!(n in S.snapshot)) nye.push(p); else if (!lik(S.snapshot[n], p.value)) endret.push([p, S.snapshot[n]]);
  }
  const borte = Object.keys(S.snapshot).filter(n => n.startsWith(ip + '|') && !sett.has(n)).map(n => n.split('|')[1]);
  const foer = (p, v) => verdiOrd({...p, value: v, unread: false}), diff = (p, v) => (typeof v === 'number' && typeof p.value === 'number' ? (p.value > v ? '+' : '\u2212') + visTall(Math.abs(Math.round((p.value - v) * 1000) / 1000)) : '');
  endret.sort(([p, v], [q, w]) => (typeof v !== 'number') - (typeof w !== 'number') || Math.abs((q.value - w) / (Math.abs(w) || 1)) - Math.abs((p.value - v) / (Math.abs(v) || 1)) || 0);
  const linje = endret.length + nye.length + borte.length === 0 ? T(`Ingenting har endret seg siden ${kl}. ${S.points.length - taus} punkter er sammenlignet.`, `Nothing has changed since ${kl}. ${S.points.length - taus} points were compared.`)
    : [endret.length && T(`${endret.length} av ${S.points.length} har ny verdi`, `${endret.length} of ${S.points.length} have a new value`), nye.length && T(`${nye.length} nye punkter`, `${nye.length} new points`), borte.length && T(`${borte.length} er borte`, `${borte.length} are gone`)].filter(Boolean).join(', ') + T(` siden ${kl}.`, ` since ${kl}.`);
  const tausOrd = taus ? T(`${taus} ${taus === 1 ? 'punkt' : 'punkter'} svarte ikke, og er ikke med.`, `${taus} ${taus === 1 ? 'point' : 'points'} did not answer, and ${taus === 1 ? 'is' : 'are'} not included.`) : '';
  RAPPORT_TEKST = [`${navn}: ${linje}`, ...(tausOrd ? [tausOrd] : []), '', ...endret.map(([p, v]) => `${p.name || p.objid}: ${foer(p, v)} -> ${verdiOrd(p)}`), ...nye.map(p => `${T('Ny', 'New')}: ${p.name || p.objid}`), ...borte.map(o => `${T('Borte', 'Gone')}: ${o}`)].join(String.fromCharCode(10));
  $('rapTittel').textContent = T('Endret siden snapshot', 'Changed since the snapshot');
  $('rapBody').innerHTML = `<p class="sr-linje">${esc([linje, tausOrd].filter(Boolean).join(linje.endsWith('.') ? ' ' : '. '))}</p>
    ${endret.length ? `<table class="sr-tab"><thead><tr><th>${T('Punkt', 'Point')}</th><th>${esc(kl)}</th><th>${T('Nå', 'Now')}</th><th>${T('Endring', 'Change')}</th></tr></thead><tbody>${endret.slice(0, 400).map(([p, v]) => `<tr data-sro="${esc(p.objid)}"><td><b>${esc(p.name || p.objid)}</b><span>${esc(p.description || '')}</span></td><td>${esc(foer(p, v))}</td><td><b>${esc(verdiOrd(p))}</b></td><td>${esc(diff(p, v))}</td></tr>`).join('')}</tbody></table>` : ''}
    ${nye.length ? `<h4>${T('Nye punkter', 'New points')}</h4><p class="sr-navn">${esc(nye.slice(0, 200).map(p => p.name || p.objid).join(', '))}</p>` : ''}${borte.length ? `<h4>${T('Borte', 'Gone')}</h4><p class="sr-navn">${esc(borte.slice(0, 200).join(', '))}</p>` : ''}`;
  $('raportOverlay').hidden = false;
}
document.addEventListener('click', (e) => { const r = e.target.closest && e.target.closest('[data-sro]'); if (r) { closeRapport(); selectPoint(r.dataset.sro); } });

/* ------------------------------------------------- B3: handlinger paa raden */
/* Alt du kan gjore med punktet, uten aa flytte handa til musa.

   Verktoyet i radkanten dekker de tre vanligste, og kommandopaletten dekker
   alt - men paletten gjelder hele verktoyet og maa soke seg fram til punktet.
   Dette er den mellomtingen som mangler: en liste over hva som gjelder NETTOPP
   det punktet som er valgt.

   Ctrl+. er valgt fordi punktum ligger ved siden av piltastene man akkurat har
   brukt for aa komme dit. */
function punktHandlinger(p) {
  const h = [], kopier = (t) => navigator.clipboard.writeText(t).then(() => toast(T('Kopiert: ', 'Copied: ') + t)).catch(() => toast(T('Kunne ikke kopiere', 'Could not copy'), true));
  const festet = S.watch.some(w => S.activeDev && w.ip === S.activeDev.address && w.objid === p.objid);
  h.push({i: 'stjerne', t: festet ? T('Løs fra overvåking', 'Unpin') : T('Fest til overvåking', 'Pin'), hint: T('Mellomrom', 'Space'), k: () => togglePin(p.objid)});
  h.push({i: 'stor', t: T('Stor visning', 'Large display'), hint: 'Z', k: () => openZoom()});
  if (p.writable && !S.readOnly) h.push({i: 'penn', t: T('Skriv verdi…', 'Write a value…'), k: () => aapneSkriv(p)});
  h.push({i: 'paanytt', t: T('Les punktet på nytt', 'Read the point again'), k: () => refreshOne(p.objid)});
  if (window.nabeKurve && /^analog/.test(p.type)) h.push({i: 'trinn', t: T('Utekompensering…', 'Weather compensation…'), k: () => window.nabeKurve.oppsett(p)});
  h.push({skille: true});
  h.push({i: 'kopi', t: T('Kopier taggen', 'Copy the tag'), k: () => kopier(p.name || p.objid)});
  h.push({i: 'kopi', t: T('Kopier verdien', 'Copy the value'), k: () => kopier(verdiOrd(p))});
  h.push({i: 'kopi', t: T('Kopier objekt-ID', 'Copy the object ID'), k: () => kopier(p.objid)});
  return h;
}

function apneRadmeny(vedX, vedY) {
  const p = S.selected && S.pointIndex ? S.pointIndex.get(S.selected) : null;
  if (!p) { toast(T('Velg et punkt først', 'Choose a point first'), true); return; }
  lukkRadmeny();
  const tr = S.rowIndex && S.rowIndex.get(p.objid);
  const wrap = $('pointsWrap');
  if (!wrap) return;

  // At the pointer when it was asked for with the mouse, else under the row. Over it when there is no room under.
  const wr = wrap.getBoundingClientRect(), rr = tr ? tr.getBoundingClientRect() : wr;
  visMeny(punktNavn(p), punktHandlinger(p), vedX ?? wr.left + 38, vedY ?? rr.bottom + 2, vedY ?? rr.top - 2);
}
/* The menu under the right button, the same wherever it is asked for. What cannot be done now stands there, but quiet. */
function visMeny(tittel, valg, x, y, over = y) {
  lukkRadmeny();
  const m = document.createElement('div');
  m.id = 'radmeny'; m.className = 'menu-pop'; m.setAttribute('role', 'menu');
  m.innerHTML = `<div class="menu-gruppe">${esc(tittel)}</div>` + valg.map((h, i) => (h.skille ? '<div class="menu-sep"></div>'
    : `<button type="button" role="menuitem" class="menu-item" data-h="${i}"${h.av ? ' disabled' : ''}>${h.i ? strek(h.i) : '<span class="strek"></span>'}<span>${esc(h.t)}</span>${h.hint ? `<span class="menu-hint">${esc(h.hint)}</span>` : ''}</button>`)).join('');
  document.body.appendChild(m);
  const b = m.offsetWidth, hh = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - b - 8, x)) + 'px';
  m.style.top = (y + hh < innerHeight - 8 ? y : Math.max(8, over - hh)) + 'px';
  m.addEventListener('contextmenu', (e) => e.preventDefault());
  m.onclick = (e) => { const k = e.target.closest('[data-h]'); if (!k || k.disabled) return; const h = valg[+k.dataset.h]; lukkRadmeny(); try { h.k(); } catch (f) { toast(f.message, true); } };
  m.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); lukkRadmeny(); return; }
    const r = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (!r) return;
    e.preventDefault(); e.stopPropagation();
    const l = [...m.querySelectorAll('.menu-item:not(:disabled)')]; l[(l.indexOf(document.activeElement) + r + l.length) % l.length]?.focus();
  };
  m.querySelector('.menu-item:not(:disabled)')?.focus({preventScroll: true});
}

document.addEventListener('contextmenu', (e) => {
  const tr = e.target.closest && e.target.closest('#pointsWrap tbody tr[data-o]'); if (!tr) return;
  e.preventDefault();
  if (S.selected !== tr.dataset.o) selectPoint(tr.dataset.o);
  apneRadmeny(e.clientX, e.clientY);
});
document.addEventListener('pointerdown', (e) => { if (!e.target.closest || !e.target.closest('#radmeny')) lukkRadmeny(); }, true);
window.addEventListener('blur', () => lukkRadmeny());
function lukkRadmeny() {
  const m = document.getElementById('radmeny');
  if (m) m.remove();
}

/* ------------------------------------------------- B4: hopp mellom rutene */
/* F6 er konvensjonen for aa sykle mellom ruter, og Ctrl+1/2/3 gaar rett dit.
   Uten dette maatte man tabbe seg gjennom hver knapp i verktoylinja for aa
   komme fra enhetslista til punktene. */
const RUTER = ['devList', 'pointsWrap', 'watchList'];

function hoppRute(steg) {
  const naa = RUTER.findIndex(id => {
    const el = document.getElementById(id);
    return el && el.contains(document.activeElement);
  });
  const i = naa < 0 ? 0 : (naa + steg + RUTER.length) % RUTER.length;
  gaaTilRute(i);
}

function gaaTilRute(i) {
  const el = document.getElementById(RUTER[i]);
  if (!el) return;
  // Foerste fokuserbare inni, ellers ruta selv.
  const f = el.querySelector('.dev, .watch-row button, button');
  (f || el).focus();
  el.scrollIntoView({block: 'nearest'});
  // The ring says where the keys went - only when they were what moved you.
  el.classList.add('rute-fokus');
  el.addEventListener('focusout', () => el.classList.remove('rute-fokus'), {once: true});
}
// A click is a mouse move, not a pane jump: the ring goes.
document.addEventListener('pointerdown', () => document.querySelectorAll('.rute-fokus').forEach(e => e.classList.remove('rute-fokus')), true);

/* ------------------------------------------- D1/D2: paletten som ett soek */
/* Paletten kunne bare handlinger. Skulle man til et punkt maatte man lukke
   den, klikke i soekefeltet og lete der - to forskjellige soek for det som
   foles som ett spoersmaal: "hvor er RT401".

   Naa er punktene paa den aapne enheten og enhetene selv med i samme liste,
   og segmentene over gjor at man kan si hva man ville ha. Treffene baerer
   typemerke og verdi, saa man ser hvilket RT401 det er uten aa aapne det. */
let CMD_SEG = 'alt';

function cmdPunkter(q) {
  if (!q || q.length < 2 || !S.points || !S.points.length) return [];
  const ut = [];
  for (const p of S.points) {
    if (!q.split(/\s+/).every(o => punktHar(o, p))) continue;
    ut.push({
      art: 'punkt',
      gruppe: 'Punkter',
      etikett: p.name || p.objid,
      undertekst: () => p.description || sagtOm(p),
      merke: shortType(p.type),
      verdi: verdiOrd(p),
      kjor: () => { closeCmd(); selectPoint(p.objid); },
    });
    if (ut.length >= 40) break;
  }
  return ut;
}

function cmdEnheter(q) {
  if (!q || q.length < 2) return [];
  return S.devices
    .filter(d => (egetNavn(d) + ' ' + (d.object_name || '') + ' ' + d.address + ' '
                  + (d.device_instance ?? '')).toLowerCase().includes(q))
    .slice(0, 20)
    .map(d => ({
      art: 'enhet',
      gruppe: 'Enheter',
      etikett: navnPaaEnhet(d),
      undertekst: () => vendorOf(d.vendor_name, d.vendor_id).label,
      merke: String(d.device_instance ?? '?'),
      verdi: d.address,
      kjor: () => { closeCmd(); window.nabeVei.enhet(null, d.address); },
    }));
}

/* ------------------------------------------------- A5: skriv fra tabellen */
/* Dobbeltklikk paa en skrivbar verdi gir et felt i cella.

   VIKTIG: dette skriver ikke. Feltet fyller ut skjemaet i inspektoren og
   trykker paa Skriv - som fortsatt stiller det samme spoersmaalet det alltid
   har gjort, med punktnavn, adresse, gammel og ny verdi, og "dette endrer et
   anlegg i drift".

   Det er hele poenget med aa gjore det slik. En redigering rett i tabellen som
   gaar rett ut paa nettet ville gjort et uhell til en driftsendring - og paa
   et anlegg med 2418 punkter er et feilklikk ikke en fjern mulighet. Her
   sparer man klikkene fram til spoersmaalet, ikke spoersmaalet. */
function startInlineSkriv(td, p) {
  if (!p || !p.writable || td.querySelector('input')) return;
  if (S.readOnly) { toast(T('Lesemodus er på: skriving er blokkert', 'Read-only is on: writing is blocked'), true); return; }
  // A state is chosen, not typed.
  if (typeof p.value !== 'number' || /^(multi|binary)/.test(p.type)) { aapneSkriv(p); return; }

  const inni = [...td.childNodes], inp = document.createElement('input');
  inp.className = 'inline-skriv';
  inp.value = SPRAAK === 'en' ? String(p.value) : String(p.value).replace('.', ',');
  inp.inputMode = 'decimal';
  inp.setAttribute('aria-label', T('Ny verdi for ', 'New value for ') + (p.name || p.objid));
  td.replaceChildren(inp);
  inp.focus();
  inp.select();

  const tilbake = () => { if (inp.isConnected) td.replaceChildren(...inni); };
  inp.onkeydown = (e) => {
    e.stopPropagation();                  // ikke la piltaster flytte valget
    if (e.key === 'Escape') { e.preventDefault(); tilbake(); }
    else if (e.key === 'Enter') { e.preventDefault(); const raa = inp.value.trim(); tilbake(); if (raa) skrivFraRaden(p, raa); }
  };
  inp.onblur = tilbake;
}
/* The point's own page knows what holds it. It is waited for, so that a point without priorities is not promised that it will be let go of. */
async function detaljene(p) {
  const adr = S.activeDev && S.activeDev.address; if (!adr) return false;
  if (S.selected !== p.objid) selectPoint(p.objid);
  for (let i = 0; i < 60 && staarPaa(adr, p.objid) && !S.detail && !S.detailError; i++) await new Promise((r) => setTimeout(r, 50));
  return staarPaa(adr, p.objid);
}
async function skrivFraRaden(p, raa) {
  const adr = S.activeDev && S.activeDev.address;
  if (!await detaljene(p)) return;
  const uten = utenPri(S.detail);
  skrivPunkt(p, uten ? {raa, varig: true, paa: adr} : {raa, pri: 8, autoMin: 15, velg: true, paa: adr});
}
/* Is it to be forced for a while, or set and left? What a point is run by is forced for a while, always. For a setpoint NABE does as you did the last time. */
const skrivesFast = (p) => !/-output$/.test(p.type) && loadPrefs().skrivFast === true;
/* The form, open and ready to be written in. */
async function aapneSkriv(p) {
  if (!await detaljene(p)) return;
  savePrefs({tingAapne: {...(loadPrefs().tingAapne || {}), skriv: true}}); renderInspector();
  const f = $('wVal'); if (f) { f.scrollIntoView({block: 'nearest'}); f.focus({preventScroll: true}); }
}

/* --------------------------------------------------- ping som motbevis */
/* ------------------------------------------- when nobody answered */
/* «No BACnet devices in the range» is seldom true and never of any use. Measured over a hotel VPN, the same range in three ways: Who-Is
   found 0, a quick sweep 0, a thorough one 4, and all four answered ping the whole time. So NABE looks into it itself instead of
   listing what it can be: is there a way there, is anybody alive, and has somebody else taken the port. Three steps, one after the
   other, and the heading becomes what they add up to. */
/* The end of an address, for telling apart devices that share a name. */
/* Papir. Det som skal ut legges på et eget ark, og bare arket skrives ut. Papiret er hvitt, så siden står i lyst tema så lenge. */
function skrivPapir(html) {
  let ark = $('arkUt');
  if (!ark) { ark = document.createElement('div'); ark.id = 'arkUt'; ark.className = 'skjema'; document.body.appendChild(ark); }
  ark.innerHTML = html;
  const rot = document.documentElement, foer = rot.dataset.theme;
  rot.dataset.theme = 'light';
  document.body.classList.add('skriver-ark');
  window.addEventListener('afterprint', () => {
    document.body.classList.remove('skriver-ark');
    if (foer === undefined) delete rot.dataset.theme; else rot.dataset.theme = foer;
    ark.innerHTML = '';
  }, {once: true});
  window.print();
}

/* Til et punkt på en enhet, uansett hvor man står: enheten åpnes, raden velges og kommer midt i bildet. */
async function gaaTilPunkt(ip, objid) {
  const her = () => S.activeDev && S.activeDev.address === ip;
  if (!her()) {
    window.nabeVei.enhet(null, ip);
    for (let i = 0; objid && i < 120 && !(her() && S.pointIndex && S.pointIndex.get(objid)); i++) await new Promise((r) => setTimeout(r, 100));
  }
  if (!objid || !her() || !S.pointIndex || !S.pointIndex.get(objid)) return;
  // With the drawing up it is found in the drawing, on whichever sheet it stands. What no sheet has is found in the table.
  if (window.nabeSkjema && window.nabeSkjema.dekker()) { if (window.nabeSkjema.finnPunkt(objid)) return; window.nabeSkjema.visTabell(); }
  await selectPoint(objid);
  document.querySelector(`#pointsWrap tr[data-o="${CSS.escape(objid)}"]`)?.scrollIntoView({block: 'center'});
}

/* Navnet på en enhet, med slutten av adressen når flere heter det samme. «Beckhoff_0, Beckhoff_0, Beckhoff_0 og flere» sier ingen hvor de skal gå. */
function navnPaaEnhet(d) {
  if (typeof d === 'string') d = S.devices.find((x) => x.address === d) || {address: d};
  if (!d) return '';
  const n = enhNavn(d);
  return !n ? utenPrefiks(String(d.address || d.device_instance || '')) : S.devices.some((x) => x !== d && x.address !== d.address && enhNavn(x) === n) ? `${n} ${adrHale(d.address)}` : n;
}
function adrHale(a) { const r = /^mr:(\d+\.\d+\.\d+\.\d+):\d+\/(\d+)$/.exec(a), sr = /^ms:([A-Za-z0-9_.\/-]+)@\d+-\d[NEO]\d\/(\d+)$/.exec(a); if (r) return 'RTU .' + r[1].split('.')[3] + ' #' + r[2]; if (sr) return sr[1] + ' #' + sr[2]; const m = /^mb:(\d+\.\d+\.\d+\.\d+):\d+\/(\d+)$/.exec(a), k = /^kx:(\d+\.\d+\.\d+\.\d+):\d+$/.exec(a); return k ? 'KNX .' + k[1].split('.')[3] : m ? 'MB .' + m[1].split('.')[3] + ' #' + m[2] : /^\d+\.\d+\.\d+\.\d+$/.test(a) ? '.' + a.split('.')[3] : String(a); }
/* Draws `html` into `el` by changing only what differs. Replacing innerHTML rebuilt every card each time one
   of them changed: hover flickered, running animations started over and the logos blinked. */
function settRolig(el, html) {
  // The same as last time, and still there: somebody else may have drawn a page of their own in the same place meanwhile
  if (el._html === html && el.firstChild && el.firstChild === el._forst) return;
  el._html = html;
  const mal = document.createElement('template');
  mal.innerHTML = html;
  const nokkel = (n) => n.nodeType !== 1 ? '#' + n.nodeType
    : n.dataset.nokkel ? 'n:' + n.dataset.nokkel
    : n.dataset.ip ? 'd:' + n.dataset.ip
    : n.dataset.vendor ? 'h:' + n.dataset.vendor
    : n.classList.contains('vgroup') ? 'g:' + (n.querySelector('[data-vendor]')?.dataset.vendor || '')
    : n.tagName + '.' + (n.classList[0] || '');
  const likne = (gml, ny) => {
    const gamle = new Map();
    for (const n of gml.childNodes) {
      if (n.nodeType === 1 && n.classList.contains('dev-smal')) continue;      // added after drawing, kept
      const k = nokkel(n);
      (gamle.get(k) || gamle.set(k, []).get(k)).push(n);
    }
    let pos = gml.firstChild;
    for (const n of [...ny.childNodes]) {
      let g = gamle.get(nokkel(n))?.shift();
      if (g && g.nodeType === 1) {
        for (const a of [...g.attributes]) if (a.name !== 'title' && !n.hasAttribute(a.name)) g.removeAttribute(a.name);
        for (const a of n.attributes) if (g.getAttribute(a.name) !== a.value) g.setAttribute(a.name, a.value);
        likne(g, n);
      } else if (g) {
        if (g.nodeValue !== n.nodeValue) g.nodeValue = n.nodeValue;
      } else g = n;
      if (g === pos) pos = pos.nextSibling;
      else gml.insertBefore(g, pos);
    }
    for (const liste of gamle.values()) for (const n of liste) n.remove();
  };
  likne(el, mal.content);
  el._forst = el.firstChild;
}

let TOMT_GEN = 0;
/* BACnet can be left out of a scan, on purpose or because the switch was pressed last week. Then «no BACnet» is about the scan and not about
   the plant, and that is the first thing to say. */
const utenBacnet = () => !!window.nabeProtPaa && !window.nabeProtPaa('bacnet');
function tomtSkannResultat(mode, omraader) {
  // In the middle when the street is there, where it has room. The list says only that it is empty.
  const midt = window.nabeLete && window.nabeLete.plassTom(), el = midt || $('devList');
  if (!el) return;
  // Under it, whoever is there and speaks something else.
  if (midt) settRolig($('devList'), `<p class="dev-ingen">${utenBacnet() ? T('Ingen svarte. BACnet var ikke med i skannet.', 'Nobody answered. BACnet was not part of the scan.') : T('Ingen enheter svarte på BACnet.', 'No devices answered BACnet.')}</p>${window.nabeAnnet ? window.nabeAnnet.html() : ''}`);
  if (el.querySelector('.tomt-skann') && el._tomt === S.tomtSkann) return;                 // it is being looked into already
  el._tomt = S.tomtSkann;
  const omr = (omraader || []), gen = ++TOMT_GEN, grundig = mode === 'unicast_sweep';
  const STEG = [['vei', T('Veien dit', 'The way there')], ['liv', T('Noen som lever', 'Anybody alive')], ['port', T('BACnet på denne PC-en', 'BACnet on this PC')], ...(window.nabeAnnet && window.nabeAnnet.paaslaatt() ? [['hvem', T('Svarer på noe annet', 'Answers something else')]] : [])];
  el.innerHTML = `<div class="tomt-skann"><div class="tomt-tittel" role="status">${T('Ingen svarte. Ser etter hvorfor', 'Nobody answered. Finding out why')}</div><div class="tomt-omr">${esc(omr.join(', '))}</div>
    <ol class="tomt-steg">${STEG.map(([k, n]) => `<li data-steg="${k}" class="venter"><i aria-hidden="true"></i><b>${n}</b><span></span></li>`).join('')}</ol><p class="tomt-raad"></p>
    <div class="tomt-knapper">${utenBacnet() ? `<button class="btn primary" id="tomtBacnet">${T('Skann med BACnet', 'Scan with BACnet')}</button>` : grundig ? `<button class="btn primary" id="tomtIgjen">${T('Let en gang til', 'Look once more')}</button>` : `<button class="btn primary" id="tomtGrundig">${T('Let grundigere', 'Look more thoroughly')}</button>`}
      <button class="btn" id="tomtKoble">${T('Koble på nytt', 'Reconnect')}</button><button class="btn" id="tomtEn">${T('Sjekk én adresse', 'Check one address')}</button></div></div>`;
  const paa = (id, fn) => { const b = el.querySelector('#' + id); if (b) b.onclick = fn; };
  paa('tomtGrundig', () => { $('modeSel').value = 'unicast_sweep'; runScan(); });
  paa('tomtIgjen', () => runScan());
  paa('tomtBacnet', () => { savePrefs({protSok: true, protBacnet: true}); if (window.nabeProtMeny) window.nabeProtMeny(); runScan(); });
  paa('tomtKoble', () => kobleTilPaaNytt());
  paa('tomtEn', () => diagApne(enkeltAdresse($('rangeInput').value), false));
  tomtHvorfor(el, omr, gen, mode);
}

/* The door is shut. The help for the one who stands there with a cable is put first, and the way is looked at every few seconds: when
   it opens, by a VPN or a cable, the scan that was asked for goes on. Only for the range that was asked for, only as long as the message
   is up and the field still says the same, and only when the way is a new one. */
function tomtVei(el, omr, gen, foer) {
  const knapper = el.querySelector('.tomt-knapper'), slutt = Date.now() + 20 * 60000, spor = (r) => (r && r.status === 'done' ? `${r.slag}|${r.ip}` : ''), var_ = spor(foer);
  if (knapper && !knapper.querySelector('#tomtKabel')) {
    knapper.querySelectorAll('.primary').forEach((b) => { b.classList.remove('primary'); b.textContent = T('Let en gang til', 'Look once more'); b.onclick = () => runScan(); });
    knapper.insertAdjacentHTML('afterbegin', `<button class="btn primary" id="tomtKabel">${T('Koble direkte med kabel', 'Connect by cable')}</button>`);
    knapper.querySelector('#tomtKabel').onclick = () => document.dispatchEvent(new CustomEvent('nabe-kabel'));
  }
  const se = async () => {
    if (gen !== TOMT_GEN || !el.isConnected || !el.querySelector('.tomt-skann') || Date.now() > slutt) return;
    if (!document.hidden && el.offsetParent && !S.devices.length && !document.body.classList.contains('skanner') && parseRanges($('rangeInput').value).join() === omr.join()) {
      let r = null; try { r = await (await fetch('/api/route?target=' + encodeURIComponent(omr[0]))).json(); } catch { /* asked again in a moment */ }
      if (gen !== TOMT_GEN || !el.isConnected) return;
      if (r && r.status === 'done' && r.slag !== 'vanlig' && spor(r) !== var_) { toast(T(`Veien er åpen gjennom ${r.interface || r.ip}. Skanner.`, `The way is open through ${r.interface || r.ip}. Scanning.`)); runScan(); return; }
    }
    setTimeout(se, 4000);
  };
  setTimeout(se, 4000);
}

async function tomtHvorfor(el, omr, gen, mode) {
  const vent = (ms) => new Promise(r => setTimeout(r, ms)), her = () => gen === TOMT_GEN && el.isConnected && el.querySelector('.tomt-steg');
  const steg = (k, s, t) => { const li = el.querySelector(`[data-steg="${k}"]`); if (li) { li.className = s; li.querySelector('span').innerHTML = t; } };
  const si = (tittel, raad) => { const h = el.querySelector('.tomt-tittel'), p = el.querySelector('.tomt-raad'); if (h) h.textContent = tittel; if (p) p.innerHTML = raad; };
  steg('vei', 'gaar', '');
  let rute = null; try { rute = await (await fetch('/api/route?target=' + encodeURIComponent(omr[0] || ''))).json(); } catch { /* said below */ }
  await vent(bevegelseAv() ? 0 : 320); if (!her()) return;
  const kort = rute && rute.status === 'done' ? rute : null, navn = kort ? kort.interface || kort.ip : '', key = omr.slice().sort().join(' '), kjent = MINNE[key], sted = typeof SK !== 'undefined' && SK.anlegg.find(x => x.key === key), mangler = !kort || (sted && !sted.naabar), utenom = !mangler && kort.slag === 'vanlig';
  steg('vei', mangler ? 'nei' : utenom ? 'ukjent' : 'ja', mangler ? T('Verken kabel eller VPN går dit nå', 'Neither a cable nor a VPN goes there now') : utenom ? T(`Går ut på ${esc(navn)}, den vanlige veien, ikke gjennom en VPN`, `Goes out on ${esc(navn)}, the ordinary way, not through a VPN`) : T(`Går gjennom ${esc(navn)}`, `Goes through ${esc(navn)}`));

  steg('liv', 'gaar', T('pinger', 'pinging'));
  // The ones that were there the last time tell more than a whole range of empty addresses.
  const vet = ((kjent && kjent.enheter) || []).map(e => utenPrefiks(e.address).split(/[:/]/)[0]).filter(x => /^\d+\.\d+\.\d+\.\d+$/.test(x)).slice(0, 60);
  let lever = [], spurt = 0;
  try { for (const kropp of vet.length ? [{subnet: omr[0], adresser: [...new Set(vet)]}] : omr.slice(0, 4).map(subnet => ({subnet}))) { const d = await api('/api/ping', {timeout_ms: 700, ...kropp}); if (d.status === 'done') { lever = lever.concat(d.alive || []); spurt += d.checked || 0; } } } catch { /* the step says so */ }
  if (!her()) return;
  steg('liv', !spurt ? 'ukjent' : lever.length ? 'ja' : 'nei', !spurt ? T('fikk ikke pinget', 'could not ping') : lever.length ? T(`${lever.length} av ${spurt} svarer på ping`, `${lever.length} of ${spurt} answer ping`) : T(`Ingen av ${spurt} svarer på ping`, `None of ${spurt} answer ping`));

  steg('port', 'gaar', '');
  let andre = []; try { const s = await (await fetch('/api/status', {cache: 'no-store'})).json(); andre = [s.port_advarsel].filter(Boolean); } catch { /* the server is down, and that is said elsewhere */ }
  await vent(bevegelseAv() ? 0 : 260); if (!her()) return;
  const uten = utenBacnet();
  steg('port', uten || andre.length ? 'nei' : 'ja', uten ? T('Ikke med i skannet', 'Not part of the scan') : andre.length ? esc(typeof andre[0] === 'string' ? andre[0] : andre[0].tekst || T('Et annet program bruker porten', 'Another program is using the port')) : T('Porten er vår', 'The port is ours'));

  // Who they are, in the languages of the makers. A controller that has power and an address but no BACnet is another fault than a wire that is out.
  let hvem = [];
  if (el.querySelector('[data-steg="hvem"]')) {
    if (!lever.length) steg('hvem', 'ukjent', T('ingen å spørre', 'nobody to ask'));
    else {
      steg('hvem', 'gaar', T('spør dem', 'asking them'));
      hvem = await window.nabeAnnet.vent(omr, 9000); if (!her()) return;
      steg('hvem', hvem.length ? 'ja' : 'nei', hvem.length ? hvem.slice(0, 4).map(x => `${esc(x.navn)}${x.navn === x.hva ? '' : `, ${esc(x.hva)}`}`).join('<br>') + (hvem.length > 4 ? `<br>${T(`og ${hvem.length - 4} til`, `and ${hvem.length - 4} more`)}` : '') : T('Nei, heller ikke på TwinCAT, Niagara eller OPC UA', 'No, not to TwinCAT, Niagara or OPC UA either'));
    }
  }

  const slag = new Set(hvem.flatMap(x => x.slag));
  // With no way there nothing else is worth trying, so the way is what is offered, and NABE stands by the door until it opens.
  const stengt = mangler || (utenom && !lever.length && !uten);
  if (stengt) { tomtVei(el, omr, gen, rute); }
  if (mangler) si(T('Ingen vei til anlegget', 'No way to the plant'), T('Koble til VPN-en eller sett i kabelen. NABE skanner av seg selv når veien er der.', 'Connect the VPN or plug in the cable. NABE scans by itself when the way is there.'));
  else if (stengt) si(T('VPN-en er trolig ikke på', 'The VPN is probably not on'), T(`Spørsmålene gikk ut på ${esc(navn)} og ingen svarte. Koble til VPN-en eller sett i kabelen, så skanner NABE av seg selv når veien er der.`, `The questions went out on ${esc(navn)} and nobody answered. Connect the VPN or plug in the cable, and NABE scans by itself when the way is there.`));
  else if (uten) si(T('Skannet lette ikke etter BACnet', 'The scan did not look for BACnet'), T('BACnet er slått av ved skanneknappen, og ingen av de andre bussene svarte her.', 'BACnet is switched off beside the scan button, and none of the other buses answered here.'));
  else if (slag.has('ads')) si(hvem.length > 1 ? T('Utstyret er der, men BACnet svarer ikke', 'The equipment is there, but BACnet does not answer') : T('PLS-en er der, men BACnet kjører ikke', 'The PLC is there, but BACnet is not running'), T('TwinCAT svarer, så den har strøm og nett. Se om programmet går, og om BACnet er med i det. «Sjekk én adresse» prøver andre porter også.', 'TwinCAT answers, so it has power and network. See if the program runs, and if BACnet is in it. «Check one address» tries other ports as well.'));
  else if (slag.has('fox')) si(T('En Niagara-stasjon er der, uten BACnet ut', 'A Niagara station is there, with no BACnet out'), T('Den svarer på sitt eget språk. Vil du se punktene her, må stasjonen eksportere dem på BACnet.', 'It answers in its own language. To see its points here, the station has to export them on BACnet.'));
  else if (lever.length) si(T('Noen er der, men BACnet svarer ikke', 'Somebody is there, but BACnet does not answer'), (andre.length ? T('Lukk det andre programmet først. ', 'Close the other program first. ') : '') + T('Linja er i orden. Da stoppes UDP 47808 på veien, eller så kjører ikke BACnet i enhetene. «Sjekk én adresse» prøver andre porter også.', 'The line is fine. Then UDP 47808 is stopped on the way, or BACnet is not running in the devices. “Check one address” tries other ports too.'));
  else si(T('Stille på hele linja', 'Silent all along the line'), kjent && (kjent.enheter || []).length ? T('Ingen av dem som pleier å svare gjør det nå, heller ikke på ping. Det tyder på linja dit eller strømmen, ikke på BACnet.', 'None of those that usually answer do so now, not to ping either. That points at the line there or the power, not at BACnet.') : T('Ingen svarer på ping heller. Er området riktig? Noen regulatorer svarer på BACnet uten å svare på ping, så et grundigere søk er verdt et forsøk.', 'Nobody answers ping either. Is the range right? Some controllers answer BACnet without answering ping, so a more thorough search is worth a try.'));
  if (mode === 'bbmd') { const p = el.querySelector('.tomt-raad'); if (p) p.innerHTML += ' ' + T('BBMD tar adressen til BBMD-en, som oftest JACE-en eller hovedsentralen.', 'BBMD takes the address of the BBMD, usually the JACE or the main controller.'); }
}

/* Den antall-baserte varslinga er tatt ut.

   Den talte enheter per omraade og sa fra naar dagens skann fant faerre enn
   det hoyeste den hadde sett. To ting var galt med den:

   - Den bodde i enhetslista, og renderDevices bygger den lista paa nytt hver
     gang noe skjer - saa ruta forsvant etter noen sekunder.
   - Et antall kan ikke si HVA som mangler. "Tre faerre enn sist" er ikke noe
     man kan handle paa; "tre WAGO svarte ikke, her er adressene" er det.

   Anleggsminnet visste allerede hvilke enheter som har svart her, med adresse
   og leverandoer, og det overlever at verktoyet lukkes. Varslinga ligger naa i
   varselpanelet sammen med klokkeavvikene - der den blir staaende og kan
   foldes bort. Se manglendeEnheter(). */

let RENDER_GEN = 0;

function renderPoints() {
  venterAv();
  oppdaterSynlighet();
  const wrap = $('pointsWrap');
  /* Chipsene tegnes foerst, ikke sist.

     Foerste utkast la kallet nederst i funksjonen - men renderPoints gaar ut
     tidlig baade naar ingen enhet er valgt og naar filteret ikke gir treff, og
     det siste er nettopp naar det betyr mest aa se hva som filtrerer. Da sto
     raden tom i det ene tilfellet den fantes for. */
  tegnFilterChips();
  if (!S.points.length) {
    const d = S.activeDev;
    if (d && S.cache[d.address] && !S.job) { if (window.nabeHjem) window.nabeHjem.gjem(wrap); wrap.innerHTML = utenPunkterHtml(d); }
    else if (!window.nabeHjem || !window.nabeHjem.fram(wrap)) wrap.innerHTML = tomMidtHtml();
    $('sbShown').textContent = '0';
    return;
  }
  if (window.nabeHjem) window.nabeHjem.gjem(wrap);
  const all = visiblePoints();
  $('sbShown').textContent = all.length;
  /* "40 vist" sa ingenting om at 2378 var filtrert bort. Naa staar begge tall
     der, saa du vet om du ser paa anlegget eller paa et utvalg av det. */
  const sbTot = $('sbShownTot');
  if (sbTot) {
    const skjult = S.points.length - all.length;
    sbTot.textContent = skjult > 0 ? T(` av ${S.points.length}`, ` of ${S.points.length}`) : '';
    sbTot.title = skjult > 0 ? T(`${skjult} punkter er filtrert bort`, `${skjult} points are filtered out`) : '';
  }
  renderSelBar();
  if (!all.length) {
    wrap.innerHTML = emptyResultView();
    const b = $('emptyClear');
    if (b) b.onclick = () => {
      S.filters = {q: '', type: '', flag: '', writable: false, diff: false, medVerdi: false};
  S.sortMer = [];
      $('q').value = ''; $('typeSel').value = '';
      renderPoints(); syncMenuStates();
    };
    return;
  }
  /* Under the drawing nobody sees the table, and it was most of the work of opening a device. It is made when it is asked for, or when the
     hands have been still for a moment. */
  clearTimeout(renderPoints.vent); renderPoints.vent = 0;
  if (!renderPoints.naa && window.nabeSkjema && window.nabeSkjema.dekker()) {
    wrap.replaceChildren(); S.rowIndex = new Map(); nyeMerker(all);
    if (renderPoints.bredde) renderPoints.vent = setTimeout(tabellenNaa, 1400); else renderPoints.vent = -1;          // no width known yet: it waits until it is asked for
    return;
  }
  // Every point is rendered - engineers need the whole list. This is only
  // affordable because live updates patch individual cells instead of
  // rebuilding the table (see updateValueCells).
  // Grouped by system (360.003, 320.001 ...) when switched on: the way a
  // plant is read, not the order the controller happens to list it in.
  const gruppert = !!S.grupperSystem && typeof grupperEtterSystem === 'function';
  const rows = gruppert ? grupperEtterSystem(all) : all;
  const truncated = 0;
  const sysAntall = {};
  if (gruppert) for (const p of rows) { const {k} = tabellGruppe(p); sysAntall[k] = (sysAntall[k] || 0) + 1; }
  let forrigeSys = null;

  // A meter names its own values, and has nothing to add about them.
  // In a narrow pane one of the two has to go, and it is the description. When the tag has been hidden there is only the description,
  // and without it a line would be a number that nobody knows the name of.
  if (wrap.clientWidth) renderPoints.bredde = wrap.clientWidth;
  const plass = wrap._bredde = wrap.clientWidth || renderPoints.bredde || 0;
  const maaler = protAv(S.activeDev) === 'mbus', utenTag = (loadPrefs().colHidden || []).includes('name'), showDesc = (plass >= DESC_MIN_WIDTH || utenTag) && !maaler;
  wrap.classList.toggle('maaler', maaler);
  // A text or a time of day needs the room a number does not, and so does «Klar, venter på start».
  const langt = (p) => (ORDTYPE.test(p.type) ? String(p.value ?? '').length > 12 : typeof p.value === 'number' && (p.state_text || p._fab || window.nabeTolk.statuspunkt(p)) && stateTextFor(p).length > 14) || (typeof p.value === 'number' && Math.abs(p.value) >= 1e8);
  wrap.classList.toggle('medord', !maaler && rows.some(langt));
  // "Luftmengde tilluft" is what the point is; "BACnet IP.360002.AI-4" is
  // where it lives. The address was the emphasised one and the meaning was
  // dimmed. When the description column is on screen the emphasis flips; when
  // it is too narrow to show, the name is all there is and keeps it.
  wrap.classList.toggle('desc-primary', showDesc);
  /* The fixed columns add up to 250 px. When the table has less room than
     that plus something to read, the name column, the one that identifies
     the point, is what gets squeezed, and it was measured down to 20 px on a
     700 px window. Below this the object instance stands down: it is an
     address you rarely read, and the type tag next to it survives. */
  wrap.classList.toggle('cramped', plass < 420);
  // Staged only when the list is genuinely new, not on every filter keystroke.
  const fersk = S._sisteTabell !== S.activeDev.address;
  S._sisteTabell = S.activeDev.address; if (fersk) wrap._tilTopps = true;
  const cols = orderedCols().filter(c => (showDesc || c.k !== 'description') && !(maaler && c.k === 'objid'));
  renderPoints.beskr = cols.some(c => c.k === 'description');

  const head = cols.map(c => {
    /* Pila viser retning; tallet viser hvilken noekkel kolonnen er. Uten
       tallet er "sortert paa tre kolonner" umulig aa lese av. */
    const mer = S.sortMer || [];
    const i = mer.findIndex(s => s.key === c.k);
    const aktiv = S.sort.key === c.k ? S.sort : (i >= 0 ? mer[i] : null);
    const nr = S.sort.key === c.k ? (mer.length ? 1 : 0) : i + 2;
    const arr = aktiv
      ? `<span class="arr${aktiv.dir > 0 ? ' opp' : ''}" aria-hidden="true"></span>${nr ? `<b class="arr-nr">${nr}</b>` : ''}` : '';
    const sortert = S.sort.key === c.k ? (S.sort.dir > 0 ? 'ascending' : 'descending') : 'none';
    return `<th class="${c.cls}" data-k="${c.k}" scope="col"${
      c.nosort ? ' style="cursor:default"' : ` aria-sort="${sortert}"`}>${c.label} ${arr}</th>`;
  }).join('');

  /* Radene bygges i biter.

     Aa sette sammen 2418 rader og la nettleseren tolke dem i en operasjon
     maalte 470 ms - en halv sekunds frossen skjerm hver gang du sorterer eller
     filtrerer paa et anlegg av denne storrelsen. Ingenting av det er synlig:
     ~30 rader faar plass paa skjermen.

     Foerste bit kommer med en gang og fyller skjermen. Resten legges til bit
     for bit mellom rammene, saa listen er komplett like fort som foer, men uten
     at noe staar stille imens. */
  const radHtml = (p) => {
    const pinned = S.watch.some(w => w.ip === S.activeDev.address && w.objid === p.objid);
    const cls = [
      S.selected === p.objid ? 'sel' : '',
      isSel(p) ? 'picked' : '',
      flaggKlasse(p),
      (hasFlag(p, 'overridden') || hasFlag(p, 'out-of-service')) ? 'over' : '',
      isDiff(p) ? 'diff' : '',
    ].filter(Boolean).join(' ');
    const celler = cols.map(c =>
      `<td class="${c.cls}${c.extraCls ? ' ' + c.extraCls(p) : ''}"${
        c.attrs ? c.attrs(p) : ''}>${c.cell(p)}</td>`).join('');
    let hode = '';
    if (gruppert) {
      const g = tabellGruppe(p), sys = g.k;
      if (sys !== forrigeSys) {
        forrigeSys = sys;
        const type = typeof SYSTEMTYPE === 'object' && SYSTEMTYPE[(g.sys.match(/^\d\d/) || [''])[0] + '0'];
        hode = `<tr class="sys-hode"><td></td><td colspan="${cols.length}">${esc(g.t || T('Uten system', 'No system'))}${type ? `<em>${esc(T(type[0], type[1]))}</em>` : ''}<span>${sysAntall[sys]}</span></td></tr>`;
      }
    }
    return hode + `<tr class="${cls}" data-o="${esc(p.objid)}">
      <td class="c-act"><span class="pin${pinned ? ' on' : ''}" data-pin="${esc(p.objid)}">${pinned ? '★' : '☆'}</span></td>
      ${celler}
    </tr>`;
  };

  const FORSTE_BIT = 160, BIT = 320;
  const body = rows.slice(0, FORSTE_BIT).map(radHtml).join('');

  // The tag gets the room it needs and the description the rest: two equal halves left one half empty and cut the other. Where there is
  // not room for both, neither takes more than half unless the other has no use for it.
  let navnB = 0;
  if (showDesc && cols.some(c => c.k === 'name') && cols.some(c => c.k === 'description')) {
    const m = renderPoints.maal || (renderPoints.maal = document.createElement('canvas').getContext('2d'));
    m.font = '400 12.5px Lexend, "Segoe UI", sans-serif';
    // Some names far longer than the rest do not decide for all of them: they are read in full in the inspector.
    const vil = (f) => { const l = rows.slice(0, 3000).map(f).sort((x, y) => x.length - y.length), maal = (n) => m.measureText(n || '').width; return Math.max(maal(l[Math.floor(l.length * .9)]), maal(l[Math.floor(l.length * .88)])) + 34; };
    const vilN = vil(p => shortName(p) || '');
    m.font = '500 13px Lexend, "Segoe UI", sans-serif';
    const fri = plass - (plass < 760 ? 280 : 308), vilB = vil(p => (p.description ? (plass < 760 ? p.description.replace(SD_KODE, '') : p.description) : sagtOm(p)));
    navnB = Math.round(Math.max(150, Math.min(vilN, Math.max(fri * .5, fri - vilB))));
  }
  const colgroup = '<colgroup><col class="w-act">'
    + cols.map(c => `<col${c.col ? ` class="${c.col}"` : ''}${navnB && c.k === 'name' ? ` style="width:${navnB}px"` : ''}>`).join('') + '</colgroup>';
  const moreNote = truncated
    ? `<div class="empty" style="padding:12px">${T(`Viser ${MAX_ROWS} av ${all.length} punkter. Bruk søk eller typefilter for å snevre inn.`, `Showing ${MAX_ROWS} of ${all.length} points. Use search or the type filter to narrow it down.`)}</div>`
    : '';
  /* What else there is in the device. Trend logs, alarm classes and programs have no value, so they are not in the list, but nobody is to believe that they are not there. */
  const resten = Object.entries(S.typeCounts || {}).filter(([t, n]) => n && !VERDITYPER.has(t) && t !== 'device').sort((a, b) => b[1] - a[1]), rest = resten.reduce((n, [, x]) => n + x, 0);
  const restNote = rest && all.length === S.points.length && loadPrefs().allTypes !== true && erBacnet(S.activeDev || {}) && !iFortid() ? `<p class="tb-resten">${T(rest === 1 ? 'Enheten har ett objekt til, uten verdi' : `Enheten har ${rest} objekter til, uten verdi`, rest === 1 ? 'The device has one more object, without a value' : `The device has ${rest} more objects, without a value`)}: ${resten.slice(0, 5).map(([t, n]) => esc(entall(`${n} ${typeOrd(t).toLowerCase()}`))).join(', ')}${resten.length > 5 ? T(' og annet', ' and other things') : ''}. <button type="button" class="tb-vis" data-uten="typer">${T('Vis dem', 'Show them')}</button></p>` : '';
  wrap.innerHTML = `<table>${colgroup}<thead><tr><th></th>${head}</tr></thead><tbody${fersk ? ' class="ferske"' : ''}>${body}</tbody></table>${moreNote}${restNote}`;

  wrap.querySelectorAll('thead th[data-k]').forEach(th => {
    if (th.dataset.k === '_u') return;
    th.onclick = (event) => {
      const k = th.dataset.k;
      if (event && event.shiftKey) {
        // Shift legger kolonnen til som neste noekkel, eller snur den om den
        // alt er med.
        S.sortMer = S.sortMer || [];
        if (S.sort.key === k) S.sort.dir *= -1;
        else {
          const i = S.sortMer.findIndex(s => s.key === k);
          if (i >= 0) S.sortMer[i].dir *= -1;
          else S.sortMer.push({key: k, dir: 1});
        }
      } else if (S.sort.key === k) S.sort.dir *= -1;
      else { S.sort = {key: k, dir: 1}; S.sortMer = []; }
      flyttRader(wrap, renderPoints);
    };
  });
  /* Punkter som nettopp tippet over tennes. Gjoeres etter at tabellen er
     bygget, ellers finnes ikke radene. */
  if (!bevegelseAv()) {
    const nye = nyeMerker(rows);
    /* Alt i en bunt, med EN tvungen layout for hele slengen.

       slaaPaaNytt leser offsetWidth per element for aa faa animasjonen til aa
       starte om igjen. Det er riktig for ett element, men naar et anlegg
       tripper og hundre og femti punkter gaar i alarm samtidig blir det hundre
       og femti tvungne layouts - maalt til 123 ms paa en tabell med fire
       hundre rader. Samme grep som updateValueCells allerede bruker: rydd
       foerst, tving layout en gang, sett saa klassene. */
    const bunt = [];
    for (const [liste, klasse, ms] of [[nye.alarm, 'tenn', 1200],
                                       [nye.tvang, 'tvang', 1200],
                                       [nye.drift, 'drift', 950]]) {
      for (const o of liste) {
        const tr = wrap.querySelector(`tbody tr[data-o="${CSS.escape(o)}"]`);
        if (tr) { tr.classList.remove(klasse); bunt.push([tr, klasse, ms]); }
      }
    }
    if (bunt.length) {
      void document.body.offsetWidth;
      for (const [tr, klasse, ms] of bunt) {
        tr.classList.add(klasse);
        setTimeout(() => tr.classList.remove(klasse), ms);
      }
    }
  } else {
    nyeMerker(rows);   // hold bokfoeringa i takt selv uten bevegelse
  }

  // Tabellen er bygget paa nytt, saa settet og radmenyen er borte med den.
  skjulRadVerktoy();
  lukkRadmeny();
  // Rullefeltet vises bare naar det faktisk er noe aa rulle i.

  /* EN klikkhaandterer paa tbody, ikke en per rad.

     Foer fikk hver eneste rad sin egen onclick. Paa 2418 punkter er det 2418
     funksjoner aa opprette og feste hver gang tabellen bygges - for en
     hendelse som uansett bobler opp til samme sted. Delegeringa gjor det samme
     med en. */
  S.rowIndex = new Map();
  const tbody = wrap.querySelector('tbody');
  if (tbody) {
    for (const tr of tbody.rows) S.rowIndex.set(tr.dataset.o, tr);
    /* A5: dobbeltklikk paa en skrivbar verdi. Delegert som klikket, saa det
       koster ingenting per rad. */
    tbody.ondblclick = e => {
      const td = e.target.closest && e.target.closest('td.c-val');
      if (!td) return;
      const tr = td.closest('tr[data-o]');
      const p = tr && S.pointIndex.get(tr.dataset.o);
      if (!p || !p.writable) return;
      e.preventDefault(); e.stopPropagation();
      startInlineSkriv(td, p);
    };

    tbody.onclick = e => {
      const tr = e.target.closest && e.target.closest('tr[data-o]');
      if (!tr) return;
      if (e.target.dataset.pin) { togglePin(e.target.dataset.pin); e.stopPropagation(); return; }
      // Ctrl/Cmd toggles one row, Shift takes the range from the last anchor;
      // a plain click still just inspects the point.
      if (e.ctrlKey || e.metaKey) { S.selAnchor = tr.dataset.o; toggleSel(tr.dataset.o); return; }
      if (e.shiftKey) { selectRange(tr.dataset.o); return; }
      S.selAnchor = tr.dataset.o;
      selectPoint(tr.dataset.o);
    };

    /* Resten av radene, en bit per ramme.

       Generasjonstelleren stopper en paagaaende paafylling naar tabellen
       bygges paa nytt - uten den ville en sortering midt i en paafylling
       fortsette aa legge rader inn i en tabell som ikke finnes lenger. */
    if (rows.length > FORSTE_BIT) {
      const min = ++RENDER_GEN;
      let i = FORSTE_BIT;
      const mer = () => {
        if (min !== RENDER_GEN || !tbody.isConnected) return;
        /* Hver bit er like stor som det som alt er tegnet, opp til et tak.
           Aa legge til rader i en tabell legger HELE tabellen ut paa nytt, saa
           med faste biter paa 320 ble totalarbeidet kvadratisk: 5000 punkter
           maalte femten runder paa 110-250 ms. Dobling med tak paa 640 gir ti runder, og den verste
           enkeltpausen vokser lite (maalt 130 til 190 ms paa 5000 rader), siden den bestemmes av tabellens storrelse
           og bare delvis av bitens. Listen blir komplett ca. 35 % raskere (1,1 mot 1,7 s). */
        const slutt = Math.min(i + Math.min(640, Math.max(BIT, i)), rows.length);
        let h = '';
        for (let k = i; k < slutt; k++) h += radHtml(rows[k]);
        tbody.insertAdjacentHTML('beforeend', h);
        for (let k = i; k < slutt; k++) S.rowIndex.set(rows[k].objid, tbody.rows[k]);
        i = slutt;
        if (i < rows.length) requestAnimationFrame(mer);
      };
      requestAnimationFrame(mer);
    }
  }
}

/* ---------------------------------------------------------------- menus */
/* One open menu at a time, closed by clicking away or Esc. */
const MENUS = [['toolsBtn', 'toolsPop'], ['filtBtn', 'filtPop'], ['expBtn', 'expPop'],
               ['visBtn', 'visPop'], ['liveValg', 'livePop']];

/* How often live reads, and who speaks first: the two things that are set once and then left alone, so they lie behind the time
   beside the switch and not as two fields in the row. The selects still hold the values, for everything that reads them there. */
function tegnLiveValg() {
  const pop = $('livePop'), bac = erBacnet(S.activeDev), cov = $('covModus').value !== 'poll';
  const rad = (id) => `<div class="lp-valg" role="radiogroup">${[...$(id).options].map(o => `<button type="button" role="radio" aria-checked="${o.value === $(id).value}" data-lp="${id}" data-v="${o.value}">${esc(o.textContent)}</button>`).join('')}</div>`;
  pop.innerHTML = `<div class="lp-navn">${T('Hvor ofte', 'How often')}</div>${rad('pollInt')}${bac ? `<div class="lp-navn">${T('Hvem sier fra', 'Who speaks first')}</div>${rad('covModus')}
    <p>${cov ? T('Enheten melder selv når en verdi endrer seg. De som ikke kan det, blir spurt.', 'The device reports by itself when a value changes. Those that cannot are asked.') : T('NABE spør om alle verdiene hver gang.', 'NABE asks for every value each time.')}</p>` : ''}`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-lp]'); if (!b) return;
  e.stopPropagation();
  const s = $(b.dataset.lp); if (s.value !== b.dataset.v) { s.value = b.dataset.v; s.dispatchEvent(new Event('change')); }
  syncLiveValg(); tegnLiveValg();
}, true);
const syncLiveValg = () => { $('liveValg').textContent = $('pollInt').selectedOptions[0].textContent; $('liveValg').title = T('Hvor ofte live leser, og hvem som sier fra', 'How often live reads, and who speaks first'); };

function closeMenus(except) {
  MENUS.forEach(([, pop]) => { if (pop !== except) $(pop).hidden = true; });
}

function initMenus() {
  MENUS.forEach(([btn, pop]) => {
    $(btn).onclick = e => {
      e.stopPropagation();
      const el = $(pop);
      const willOpen = el.hidden;
      if (willOpen && pop === 'visPop') tegnVisninger();
      if (willOpen && pop === 'livePop') tegnLiveValg();
      closeMenus();
      // Some states depend on the device on screen, not just on a saved
      // preference, so they are refreshed at the moment the menu is shown.
      if (willOpen) syncMenuStates();
      el.hidden = !willOpen;
    };
    $(pop).onclick = e => e.stopPropagation();
  });
  document.addEventListener('click', () => closeMenus());
}

/* Toggle states live inside menus, so the button that opens the menu has to
   signal that something is active - otherwise a filter can be left on with
   nothing on screen to say so. */
function syncMenuStates() {
  const f = S.filters;
  [['fWrit', f.writable], ['fDiff', f.diff], ['fMedVerdi', f.medVerdi]].forEach(([id, on]) => {
    const el = $(id);
    el.classList.toggle('on', !!on);
    el.querySelector('.menu-state').textContent = on ? 'på' : '';
  });
  // The four flag filters are mutually exclusive - a point cannot be shown as
  // "only overridden" and "only in fault" at once - so they behave as a
  // radio group rather than four independent toggles.
  document.querySelectorAll('.menu-item[data-flag]').forEach(el => {
    const on = f.flag === el.dataset.flag;
    el.classList.toggle('on', on);
    el.querySelector('.menu-state').textContent = on ? 'på' : '';
  });
  const anyFilter = f.flag || f.writable || f.diff || f.medVerdi;
  $('filtBtn').classList.toggle('has-active', !!anyFilter);
  $('filtBtn').textContent = anyFilter ? 'Filter ✓' : 'Filter';

  $('roBtn').classList.toggle('on', S.readOnly);
  // Every switch shows a word now that the state sits in a pill - an empty
  // pill reads as a control that failed to load, not as "off".
  $('roState').textContent = S.readOnly ? 'på' : 'av';
  $('toolsBtn').classList.toggle('has-active', S.readOnly);

  const dense = document.body.classList.contains('dense');
  $('denseBtn').classList.toggle('on', dense);
  $('denseState').textContent = dense ? 'på' : 'av';

  syncPrefetchBtn();

  /* Shortening only has anything to remove when every point on the device
     shares a leading segment. Saying "på" on a device where nothing is being
     shortened would be a claim the table does not support, so the state says
     what is actually happening. */
  const ab = $('allTypesBtn');
  if (ab) {
    const alle = loadPrefs().allTypes === true;
    ab.classList.toggle('on', alle);
    $('allTypesState').textContent = alle ? T('alle', 'all') : T('kun verdier', 'values only');
  }

  const rb = $('rescanBtn');
  if (rb) {
    rb.classList.toggle('on', RESCAN.on);
    $('rescanState').textContent = RESCAN.on
      ? Math.round(rescanIntervalMs() / 1000) + 's' : 'av';
  }

  const gb = $('groupBtn');
  if (gb) {
    gb.classList.toggle('on', grupperingsAkse() !== 'none');
    $('groupState').textContent = grupperingsTekst();
  }

  const kort = loadPrefs().shortNames !== false;
  const el = $('shortBtn');
  if (el) {
    el.classList.toggle('on', kort && !!S.namePrefix);
    el.classList.toggle('paa', kort);
    $('shortState').textContent = !kort ? 'av'
      : S.namePrefix ? 'på' : 'ingen felles start';
    el.title = !kort ? 'Punktnavn vises fullt ut'
      : S.namePrefix ? T(`Utelater «${S.namePrefix}» fra tabellen, fullt navn i tooltip, søk og eksport`, `Leaves “${S.namePrefix}” out of the table, full name in the tooltip, search and export`)
                     : 'På, men punktnavnene her har ingen felles start å utelate';
  }
}

/* ------------------------------------------------------------ global search */
/* Points are cached per device as they are loaded, so a search can span every
   device visited this session instead of only the active one. Devices that
   have not been opened yet simply are not in the cache - the result header
   says so rather than pretending the search was exhaustive. */
// The few units that are words are said in the language of the page
const ORDENHET = {years: ['år', 'yr'], months: ['mnd', 'mo'], weeks: ['uker', 'wk']};
function ordEnheter(points) { for (const p of points || []) { const e = p && ORDENHET[p.units]; if (e) p.unit_symbol = T(...e); } }
function cachePoints(ip, points) {
  merkHvem(S.devices.find((d) => d.address === ip));
  if (!S.cache[ip]) ORD_LEST++;
  // A pinned point on this device has a value now, whether Live runs or not.
  if (S.watch.some(w => w.ip === ip)) { for (const w of S.watch) if (w.ip === ip) w._p = null; setTimeout(renderWatch, 0); }
  S.cache[ip] = points; ordEnheter(points);
  // The status of a start block is what the program says, many times a second: there is nothing to set.
  for (const p of points) if (p) { p[PAA_ENHET] = ip; if (p.writable && window.nabeTolk.statuspunkt(p)) p.writable = false; }
  if (window.nabeTolk) window.nabeTolk.fabrikkAv(points);
}

function globalMatches(term, maks = 300) {
  const out = [];
  // Flag mode answers a different question from the search box: not "where is
  // this point" but "is anything still forced anywhere on this site". It is
  // read straight out of the cache, so it costs nothing and covers every
  // device that has been opened or prefetched.
  if (S.gsFlag) {
    for (const [ip, pts] of Object.entries(S.cache)) {
      const dev = S.devices.find(d => d.address === ip);
      for (const p of pts) {
        if (hasFlag(p, S.gsFlag)) {
          out.push({ip, dev, p});
          if (out.length >= maks) return out;
        }
      }
    }
    return out;
  }
  const t = term.trim().toLowerCase();
  if (t.length < 2) return [];
  const ord = sokeOrd(t);
  if (!ord) return [];
  let l = globaleTreff(ord); if (!l.length && ord.tolket) l = globaleTreff(sokeOrd(t, true));
  const sp = /settpunkt|setpoint|(^|\s)sp(\s|$)/.test(t), rang = new Map(l.length > 1 ? l.map(h => [h, sokRang(h.p, ord, sp, l.length < 1500)]) : []);
  if (l.length > 1) l.sort((a, b) => rang.get(b) - rang.get(a));
  const ut = l.slice(0, maks); ut.totalt = l.length;
  return ut;
}
/* What one is most likely after stands first: the part that is called just this, and what it reads or does before what it is set to. */
function sokRang(p, ord, sp, noye) {
  const n = String(p.name || '').toLowerCase(), biter = p._biter || (p._biter = ` ${n.split(/[^a-z0-9æøå]+/).join(' ')} `), t = String(p.type), b = ' ' + String(p.description || '').toLowerCase(), x = ordene(p); let r = 0;
  // By its name first, then by what it is. A word in the middle of another says least: «tur» stands in every temperature.
  for (const o of ord.ja) r += biter.includes(` ${o} `) || (o.length > 1 && x.rom === o) ? 4 : biter.includes(' ' + o) ? 3 : n.includes(o) && (o.length > 3 || /\d/.test(o)) ? 2 : x.ord.includes(` ${o} `) || b.includes(' ' + o) ? 1.8 : x.ord.includes(' ' + o) || (x.sys && x.sys === omOrd(o).sys) ? 1.4 : .2;
  r += /-(input|output)$/.test(t) ? 1 : 0;
  if (noye && window.nabeSkjema) { const x = window.nabeSkjema.tolkPunkt(p).rolle; r += x === 'pv' ? 3 : x === 'paadrag' ? 2.5 : x === 'drift' || x === 'start' ? 2 : x === 'sp' ? (sp ? 5 : 1) : x === 'alarm' ? .5 : 0; }
  return r + (hasFlag(p, 'in-alarm') ? 1.5 : 0);
}
function globaleTreff(ord, maks = 5000) {
  const out = [];
  for (const [ip, pts] of Object.entries(S.cache)) {
    const dev = S.devices.find(d => d.address === ip);
    /* Enheten er med i hoystakken her, men ikke i det lokale soeket - der har
       du alt valgt hvilken regulator du staar paa. "AB12 RT601" skal finne alle
       RT601 paa AB12 selv naar AB12 er navnet paa enheten og ikke en del av
       punktnavnet. Bygges en gang per enhet, ikke en gang per punkt. */
    const devHay = (' ' + (dev ? egetNavn(dev) + ' ' + (dev.object_name || '') + ' ' + dev.device_instance : '')
                    + ' ' + ip).toLowerCase();
    for (const p of pts) {
      if (sokTreff(hayFor(p) + devHay, ord, p)) {
        out.push({ip, dev, p});
        if (out.length >= maks) return out;
      }
    }
  }
  return out;
}

function renderGlobalChips() {
  const box = $('gsChips');
  if (!box) return;
  const alle = [];
  for (const pts of Object.values(S.cache)) for (const p of pts) alle.push(p);
  const tellinger = flagCounts(alle);
  const finnes = Object.entries(FLAGS).filter(([f]) => tellinger[f]);
  if (!finnes.length) { box.innerHTML = ''; return; }
  box.innerHTML = finnes.map(([f, m]) =>
    `<button class="gs-chip ${m.cls}${S.gsFlag === f ? ' on' : ''}" data-gsflag="${f}">${
      tellinger[f]} ${esc(m.label)} ${T('i anlegget', 'in the plant')}</button>`).join('');
  box.querySelectorAll('[data-gsflag]').forEach(b => b.onclick = () => {
    S.gsFlag = S.gsFlag === b.dataset.gsflag ? '' : b.dataset.gsflag;
    if (S.gsFlag) { $('gsInput').value = ''; }
    renderGlobalChips(); renderGlobal();
  });
}

function openGlobal() {
  closeCmd();
  $('gsOverlay').hidden = false;
  // Treffene deles ut naar ruta apnes; foerste tastetrykk avslutter det.
  S._gsSkrevet = false;
  $('gsResults').classList.add('kaskade');
  const inp = $('gsInput');
  inp.value = S.filters.q || '';
  inp.focus(); inp.select();
  renderGlobalChips();
  renderGlobal();
}
function closeGlobal() { $('gsOverlay').hidden = true; }
const gsAdr = (d) => adrVis(d.address) + (erBacnet(d) ? `, ${d.device_instance ?? '?'}` : '');
/* The hands stay on the keys: down and up walk the hits, Enter opens the one marked. The first is marked as soon as something is typed. */
let GS_VALG = -1;
function gsMerk(i, rull) {
  const l = $('gsResults').querySelectorAll('.gs-enhet,.gs-row');
  GS_VALG = l.length ? Math.max(-1, Math.min(l.length - 1, i)) : -1;
  l.forEach((b, n) => { const s = n === GS_VALG; if (b.classList.contains('sel') !== s) { b.classList.toggle('sel', s); b.setAttribute('aria-selected', s); } });
  if (rull && l[GS_VALG]) l[GS_VALG].scrollIntoView({block: 'nearest'});
}
/* What was typed, marked in what was found. */
function gsLys(tekst, ord) {
  const t = String(tekst || ''); if (!ord || !ord.length || !t) return esc(t);
  const re = new RegExp(`(${ord.filter(o => o.length > 1).map(o => o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') || '(?!)'})`, 'ig');
  return t.split(re).map((d, i) => (i % 2 ? `<mark>${esc(d)}</mark>` : esc(d))).join('');
}
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#tbSok')) openGlobal(); });

/* Anlegg og rom er det en tekniker tenker i, så de står i det samme søket som enheter og punkter. */
function gsAnlegg(term) {
  const H = window.nabeHjem, M = window.nabeModerne, o = sokeOrd(term.trim().toLowerCase()) || {ja: [], nei: [], tall: [], flagg: []};
  const ORD = {ventilasjon: 'ventilasjon aggregat ventilation air handling', varme: 'varme kurs heating circuit', kjoling: 'kjøling cooling'};
  const har = (tekst, l) => l.every(o => { const t = tekst.toLowerCase(); return t.includes(o) || (/\d[._\-]?\d/.test(o) && o.length > 4 && utenSkille(t).includes(utenSkille(o))) || (!!omOrd(o).sys && omOrd(o).sys === systemNr(t.split(' ')[0])); });
  /* A room is asked for by its name, and by what it is like: «varme rom», «kalde rom», «rom over 24», «co2 over 800», «rom i alarm». */
  const om = o.ja.some(w => /^(rom(met|mene)?|rooms?)$/.test(w)), l = o.ja.filter(w => !/^(rom(met|mene)?|rooms?|for|som|er)$/.test(w)), co2 = l.includes('co2') && o.tall.length > 0, navn = l.filter(w => !(co2 && w === 'co2'));
  const er = (x) => `${x.avvik > 0 ? 'varmt varme hot warm' : x.avvik < 0 ? 'kaldt kalde cold' : ''} ${x.avvik ? 'avvik deviation' : ''} ${x.vindu === true ? 'åpent åpne vindu vinduer open window' : ''}`;
  const passer = (x) => har(`${x.rom} ${x.enhet} ${x.navn || ''} ${x.hus ? `bygg ${x.hus} building` : ''} ${om ? er(x) : ''}`, navn) && o.tall.every(k => valgTreff(co2 ? x.co2 : x.t, k)) && o.flagg.every(f => (f === 'in-alarm' ? x.alarm > 0 : f === 'haand' ? x.haand > 0 : false)) && !o.nei.length;
  const rom = M && (o.ja.length || o.flagg.length) && (om || co2 || (!o.tall.length && !o.flagg.length)) ? M.rom().filter(passer) : [];
  const hvor = co2 ? (x) => -x.co2 : om && navn.some(w => /^(varm|hot|warm)/.test(w)) ? (x) => (x.sp ?? 21) - x.t : om && navn.some(w => /^(kald|cold)/.test(w)) ? (x) => x.t - (x.sp ?? 21) : om && o.tall.length ? (x) => (o.tall[0].op[0] === '<' ? x.t : -x.t) : null;
  return {
    anlegg: H && !o.tall.length && !o.nei.length && o.flagg.every(f => f === 'in-alarm') ? H.systemer().filter(k => har(`${k.id} ${k.navn} ${k.enhet} ${ORD[k.type] || ''}`, o.ja) && (!o.flagg.length || k.alarm > 0)) : [],
    rom: hvor ? rom.sort((a, b) => hvor(a) - hvor(b)) : rom, co2, maks: hvor || o.flagg.length ? 24 : 8,
  };
}
function gsAnleggHtml({anlegg, rom, co2, maks = 8}) {
  const maaler = (x) => (co2 || typeof x.t !== 'number' ? (typeof x.co2 === 'number' ? Math.round(x.co2) + ' ppm' : '') : `${visTall(x.t, 1)} °C${x.avvik && x.sp !== null ? `, ${T('mål', 'target')} ${visTall(x.sp, 1)}` : ''}`);
  return (anlegg.length ? `<div class="gs-nett">${T('Anlegg', 'Systems')}</div>`
      + anlegg.slice(0, 8).map(k => `<button class="gs-enhet gs-anlegg" data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}" data-key="${esc(k.key)}"><span>${esc([k.id, k.navn].filter(Boolean).join(', '))}</span>`
        + `<small>${esc(k.enhet)}</small>${k.alarm ? `<small>${k.alarm} ${T('i alarm', 'in alarm')}</small>` : ''}</button>`).join('') : '')
    + (rom.length ? `<div class="gs-nett">${T('Rom', 'Rooms')}${rom.length > maks ? ` <small>${T(`${maks} av ${rom.length}`, `${maks} of ${rom.length}`)}</small>` : ''}</div>`
      + rom.slice(0, maks).map(x => `<button class="gs-enhet gs-rom" data-ip="${esc(x.ip)}" data-rom="${esc(x.rom)}" data-hus="${esc(x.hus || '')}"><span>${esc([x.rom, x.navn].filter(Boolean).join(', '))}</span>`
        + `<small>${esc(x.hus ? `${T('Bygg', 'Building')} ${x.hus}` : x.enhet)}</small><small>${maaler(x)}</small></button>`).join('') : '');
}
function gsKobleAnlegg(box) {
  box.querySelectorAll('.gs-anlegg').forEach(b => b.onclick = () => {
    closeGlobal(); window.nabeSkjema.aapneKort({dataset: {ip: b.dataset.ip, fane: b.dataset.fane, key: b.dataset.key}});
  });
  box.querySelectorAll('.gs-rom').forEach(b => b.onclick = async () => {
    closeGlobal(); await window.nabeSkjema.aapneKort({dataset: {ip: b.dataset.ip, fane: 'rom'}});
    window.nabeSkjema.aapneRom(b.dataset.rom, b.dataset.hus);
  });
}

function renderGlobal() {
  const term = $('gsInput').value;
  const hits = globalMatches(term);
  const her = S.devices.filter((d) => !erTvilling(d)), total = her.length, loaded = her.filter((d) => S.cache[d.address]).length;
  const dekning = loaded < total
    ? T(`søker i ${loaded} av ${total} enheter (åpne en enhet for å ta den med)`, `searching ${loaded} of ${total} devices (open a device to include it)`)
    : T(`alle ${total} enheter`, `all ${total} devices`);
  const metaTekst = S.gsFlag
    ? T(`${hits.length} punkter ${FLAGS[S.gsFlag].label}, ${dekning}`, `${hits.length} points ${FLAGS[S.gsFlag].label}, ${dekning}`)
    : term.trim() ? T(`${hits.totalt ?? hits.length} treff, ${dekning}`, `${hits.totalt ?? hits.length} matches, ${dekning}`) : dekning.charAt(0).toUpperCase() + dekning.slice(1);
  $('gsMeta').innerHTML = `<span>${esc(metaTekst)}</span>`
    + (hits.length ? `<button type="button" class="btn gs-eks" id="gsEks" title="${esc(T('Hver enhet med treff får sine egne EDE-filer med bare de punktene, i en mappe per enhet', 'Each device with a match gets its own EDE files with only those points, in a folder per device'))}">${T('Eksporter EDE', 'Export EDE')}</button>` : '');
  if ($('gsEks')) $('gsEks').onclick = exportGlobalEde;

  const box = $('gsResults');
  // Kaskaden hoerer til apninga. Lista bygges om paa hvert tastetrykk, og en
  // synlig kaskade der ville stroboskopere mens du skriver.
  if (S._gsSkrevet) box.classList.remove('kaskade');
  if (!S.gsFlag && (!term.trim() || term.trim().length < 2)) {
    // Nothing typed yet: the plant itself, every device per network, each
    // with what has been read of it. Clicking one opens it.
    const per = new Map();
    for (const d of S.devices) {
      const k = d._range || T('Ukjent nett', 'Unknown network');
      if (!per.has(k)) per.set(k, []);
      per.get(k).push(d);
    }
    const punkter = Object.values(S.cache).reduce((n, l) => n + l.length, 0);
    box.innerHTML = !S.devices.length
      ? `<div class="gs-empty">${T('Skann et anlegg først, så kan alt i det søkes her.', 'Scan a site first, then everything in it can be searched here.')}</div>`
      : `<div class="gs-hint">${T(`Skriv for å søke i ${punkter} punkter. «avtrekkstemperatur 360.001», «vifter som står» og «varme rom» virker.`, `Type to search ${punkter} points. “extract temperature 360.001”, “fans stopped” and “warm rooms” work.`)}</div>`
        + gsAnleggHtml(gsAnlegg('')) + [...per].map(([nett, enheter]) => `<div class="gs-nett">${esc(nett)}</div>`
          + enheter.map(d => `<button class="gs-enhet" data-ip="${esc(d.address)}"><span>${esc(navnPaaEnhet(d))}</span>`
            + `<small>${esc(gsAdr(d))}</small>`
            + `<small>${S.cache[d.address] ? T(`${S.cache[d.address].length} pkt`, `${S.cache[d.address].length} pts`) : T('ikke lest', 'not read')}</small></button>`).join('')).join('');
    box.querySelectorAll('.gs-enhet:not(.gs-anlegg):not(.gs-rom)').forEach(b => b.onclick = () => gsInn(b, b.dataset.ip));
    gsKobleAnlegg(box); gsMerk(-1);
    return;
  }
  /* One field for everything: the devices and the actions that match come
     first, a few of each, and then the points. Looking for "ukeprogram" or
     "AHU 3" should not need a different box than looking for a sensor. */
  const ord = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const enheter = S.gsFlag ? [] : S.devices.filter(d => {
    const tekst = `${egetNavn(d)} ${d.object_name || ''} ${d.address} ${d.device_instance ?? ''}`.toLowerCase();
    return ord.every(o => tekst.includes(o));
  }).slice(0, 6);
  const handlinger = S.gsFlag ? [] : commands().filter(x => x.gruppe !== 'Enheter' && x.gruppe !== 'Punkter' && (!x.when || x.when()))
    .map(x => [cmdScore(x, term.trim()), x]).filter(([s]) => s >= 60)
    .sort((a, b) => b[0] - a[0]).slice(0, 4).map(([, x]) => x);
  const anl = S.gsFlag ? '' : gsAnleggHtml(gsAnlegg(term)), enh = enheter.length ? `<div class="gs-nett">${T('Enheter', 'Devices')}</div>`
      + enheter.map(d => `<button class="gs-enhet" data-ip="${esc(d.address)}"><span>${esc(navnPaaEnhet(d))}</span>`
        + `<small>${esc(gsAdr(d))}</small>`
        + `<small>${S.cache[d.address] ? T(`${S.cache[d.address].length} pkt`, `${S.cache[d.address].length} pts`) : T('ikke lest', 'not read')}</small></button>`).join('') : '';
  // The name, the address or the ID of a device typed in full means that device, so Enter goes there.
  const hel = term.trim().toLowerCase(), enhFoerst = hel.length > 1 && enheter.some(d => enhNavn(d).toLowerCase().includes(hel) || utenPrefiks(d.address) === hel || String(d.device_instance) === hel);
  const topp = (enhFoerst ? enh + anl : anl + enh)
    + (handlinger.length ? `<div class="gs-nett">${T('Handlinger', 'Actions')}</div>`
      + handlinger.map((x, i) => `<button class="gs-enhet gs-handling" data-h="${i}"><span>${esc(SPRAAK === 'en' ? oversettTekst(x.etikett, true) : x.etikett)}</span><small>${esc(x.gruppe)}</small><small>${esc(x.hint || '')}</small></button>`).join('') : '');
  const kobleTopp = () => {
    box.querySelectorAll('.gs-enhet[data-ip]:not(.gs-anlegg):not(.gs-rom)').forEach(b => b.onclick = () => gsInn(b, b.dataset.ip));
    gsKobleAnlegg(box);
    box.querySelectorAll('.gs-handling').forEach(b => b.onclick = () => { closeGlobal(); kjorCmd(handlinger[+b.dataset.h]); });
  };
  const lyse = S.gsFlag ? [] : (sokeOrd(term) || {ja: []}).ja;
  if (!hits.length) {
    box.innerHTML = topp || `<div class="gs-empty">${T('Ingen treff', 'No matches')}</div>`;
    kobleTopp(); gsMerk(0);
    return;
  }

  box.innerHTML = topp + (topp ? `<div class="gs-nett">${T('Punkter', 'Points')}</div>` : '') + hits.slice(0, 200).map((h, i) => {
    const v = fmtVal(h.p.value);
    return `<button class="gs-row" data-i="${i}">
      <span class="gs-dev" title="${esc(h.dev ? String(h.dev.device_instance) : '')}">${gsLys(h.dev ? (enhNavn(h.dev) || h.dev.device_instance) : '?', lyse)}</span>
      <span class="gs-name">${gsLys(punktNavn(h.p), lyse)}</span>
      <span class="gs-desc${h.p.description ? '' : ' av-taggen'}">${gsLys(h.p.description || sagtOm(h.p), lyse)}</span>
      <span class="gs-val ${v.c}">${esc(verdiOrd(h.p))}</span>
      <span class="gs-ip" title="${esc(adrVis(h.ip))}">${esc(adrVis(h.ip))}</span>
    </button>`;
  }).join('');

  box.querySelectorAll('.gs-row').forEach(b => b.onclick = async () => {
    const h = hits[+b.dataset.i];
    if (!S.activeDev || S.activeDev.address !== h.ip) await gsInn(b, h.ip); else closeGlobal();
    S.filters.q = ''; $('q').value = '';
    renderPoints();
    await selectPoint(h.p.objid);
    const tr = document.querySelector(`#pointsWrap tbody tr[data-o="${CSS.escape(h.p.objid)}"]`);
    if (tr) tr.scrollIntoView({block: 'center'});
  });
  kobleTopp(); gsMerk(0);
}

/* A result is a door like the others: the window with the search closes behind it. */
function gsInn(b, ip) {
  const r = b.getBoundingClientRect();
  if (S.activeDev || !S.cache[ip]) { closeGlobal(); return selectDevice(ip); }
  return window.nabeVei.inn({x: r.x, y: r.y, w: r.width, h: r.height}, () => { closeGlobal(); return selectDevice(ip); }, {ip, hjorne: 12});
}

/* --------------------------------------------------------------- inspector */
/* Aa velge en rad skal ikke bygge tabellen paa nytt.

   selectPoint kalte renderPoints(), som setter sammen hele tabellen som en
   HTML-streng og bytter ut innmaten. Paa 2400 punkter - som er det anlegget
   faktisk har - maalte jeg verste ramme til 398 ms for et enkelt radklikk.
   Fire tideler frossen skjerm for aa flytte en markering fra en rad til en
   annen.

   Her flyttes bare klassen. Alt annet i tabellen er uendret: samme rader,
   samme rekkefolge, samme kolonner.

   Jeg proevde ogsaa en View Transition som morfet verdien fra raden opp i
   inspektoren. Den var fin, og den kostet ytterligere nitti millisekunder paa
   toppen av de fire hundre - saa den ligger ikke her. Maalingen var poenget:
   en animasjon som gjor den vanligste handlingen tregere har ikke fortjent
   plassen. */
/* Ett verktoysett som flytter seg, ikke ett per rad.

   Foerste utkast la knappene i markupen til hver eneste rad. Det virket, men
   maalt paa 2418 punkter - som er det anlegget har - kostet det naesten ti
   tusen ekstra DOM-noder, og byggetida for tabellen gikk fra 346 til 603 ms.
   Jeg gjorde den vanligste handlingen tregere for aa spare tre knappetrykk.

   Naa finnes settet en gang og flyttes til raden under peker. Samme opplevelse,
   samme knapper, uten 2417 kopier som ingen ser. */
function radVerktoy() {
  let el = document.getElementById('radVerktoy');
  if (el) return el;
  const wrap = document.getElementById('pointsWrap');
  if (!wrap) return null;
  el = document.createElement('div');
  el.id = 'radVerktoy';
  el.className = 'rad-verktoy';
  el.innerHTML =
    `<button class="rv-knapp" data-rv="navn" title="${T('Kopier taggen', 'Copy the tag')}">${strek('kopi')}</button>`
  + `<button class="rv-knapp" data-rv="skriv" title="${T('Skriv verdi', 'Write a value')}">${strek('penn')}</button>`
  + `<button class="rv-knapp" data-rv="zoom" title="${T('Stor kurve', 'Large curve')}">${strek('stor')}</button>`;

  /* Handtereren maa ligge HER. Settet er soesken av tabellen, ikke barn av en
     rad, saa klikk paa det bobler aldri opp til tbody - der klikkene ellers
     fanges. Foerste utkast lot den ligge igjen der, og da var knappene doede. */
  el.onclick = e => {
    const rv = e.target.closest && e.target.closest('[data-rv]');
    if (!rv) return;
    e.stopPropagation(); e.preventDefault();
    const p = S.pointIndex && S.pointIndex.get(el.dataset.o);
    if (!p) return;
    if (rv.dataset.rv === 'navn') {
      navigator.clipboard.writeText(p.name || p.objid)
        .then(() => toast(T('Kopiert: ', 'Copied: ') + (p.name || p.objid)))
        .catch(() => toast(T('Kunne ikke kopiere', 'Could not copy'), true));
    } else if (rv.dataset.rv === 'skriv') {
      selectPoint(p.objid);
    } else if (rv.dataset.rv === 'zoom') {
      selectPoint(p.objid); openZoom();
    }
  };

  wrap.appendChild(el);
  return el;
}

function visRadVerktoy(tr) {
  const el = radVerktoy();
  if (!el) return;
  const p = tr && S.pointIndex && S.pointIndex.get(tr.dataset.o);
  if (!p) { el.classList.remove('paa'); el.dataset.o = ''; return; }
  el.dataset.o = p.objid;
  // Skriveknappen finnes bare der den betyr noe.
  el.querySelector('[data-rv="skriv"]').hidden = !p.writable;
  el.style.top = tr.offsetTop + 'px';
  el.style.height = tr.offsetHeight + 'px';
  // Up to the value and never over it: the value is what the row was pointed at for.
  const v = tr.querySelector('td.c-val'); el.style.right = (v ? Math.max(4, tr.offsetWidth - v.offsetLeft) : 4) + 'px';
  el.classList.add('paa');
}

function skjulRadVerktoy() {
  const el = document.getElementById('radVerktoy');
  if (el) { el.classList.remove('paa'); el.dataset.o = ''; }
}

function velgPunktRad(objid) {
  const wrap = document.getElementById('pointsWrap');
  if (!wrap) return false;
  const gammel = wrap.querySelector('tbody tr.sel');
  const ny = objid && S.rowIndex ? S.rowIndex.get(objid) : null;
  // Finnes ikke raden - filtrert bort, eller tabellen hoerer til en annen
  // enhet - maa den bygges paa vanlig maate.
  if (objid && !ny) return false;
  if (gammel === ny) return true;
  if (gammel) gammel.classList.remove('sel');
  if (ny) ny.classList.add('sel');
  return true;
}

/* The one that was picked is read by itself, a little after the others. That is the newest there is, so it is what the row and the drawing say too. */
function nyesteVerdi(objid, v) {
  const p = S.pointIndex.get(objid); if (!p || v === undefined || v === null || iFortid() || typeof v !== typeof p.value || v === p.value || p.klemme) return;
  p.value = v; p._t = Date.now(); updateValueCells([objid], true);
}
async function selectPoint(objid) {
  if (!S.pointIndex.size) return;                      // the device is still being read, and nothing is there to choose
  if (S.selected !== objid) {
    S.tlData = null;
    S.tlHentet = null;
  }
  S.selected = objid; S.detail = null; S.detailError = null;
  // Flytt markeringa hvis raden allerede staar der; ellers full omtegning.
  if (!velgPunktRad(objid)) renderPoints();
  if (window.nabeSkjema) window.nabeSkjema.merk();
  renderInspector();
  if (!S.activeDev || iFortid()) return;
  // Moved on means another point, or the same number on another device: every device has an analog-value 1.
  const adr = S.activeDev.address, videre = () => !staarPaa(adr, objid);
  try {
    const d = await api('/api/object/detail', {address: adr, objid});
    if (videre()) return;
    if (d.status === 'done') taDetalj(objid, d);
    else S.detailError = d.error || T('Enheten svarte ikke på spørsmålet om egenskapene.', 'The device did not answer when asked for the properties.');
  } catch (e) {
    if (videre()) return;
    S.detailError = e.message;
  }
  // Always re-render: without this a failed read leaves "laster…" on screen
  // forever with no indication that anything went wrong.
  renderInspector();
}

/* What the device says about the point. `_uten` is what it says outright that the point does not have, `_slippes` what NABE is to release there by itself, and when. */
function taDetalj(objid, d) {
  S.detail = d.properties || {}; S.detailNaar = Date.now();
  Object.defineProperties(S.detail, {_uten: {value: d.uten || []}, _slippes: {value: d.slippes || []}, _mine: {value: d.mine || []}, _satt: {value: d.satt || null}});
  const p = d.levende && S.pointIndex.get(objid); if (p) { p.levende = d.levende; p.description = ''; }
  nyesteVerdi(objid, S.detail['present-value']);
}
/* Read again when somebody has written to it, and when it no longer says what the one who holds it wrote: then somebody has let go, or taken over. */
async function friskDetalj(objid) {
  if (!S.activeDev || S.selected !== objid || iFortid() || !erBacnet(S.activeDev)) return;
  const ip = S.activeDev.address; S.detailNaar = Date.now(); let d;
  try { d = await api('/api/object/detail', {address: ip, objid}); } catch { return; }
  if (d.status !== 'done' || !staarPaa(ip, objid)) return;
  taDetalj(objid, d); renderInspector();
}

/* Wired after the summary is written to the DOM, since the field is part of
   that markup and is replaced every time the panel re-renders. */
function wireNoteField() {
  const ta = $('devNote');
  if (!ta || !S.activeDev) return;
  const dev = S.activeDev;
  ta.value = noteFor(dev);
  const sagtOmNotatet = () => {
    const st = $('noteState'), n = S.notes[noteKey(dev)]; if (!st) return;
    const naar = n ? T('Skrevet ', 'Written ') + new Date(n.updated * 1000).toLocaleString(SPRAAK === 'en' ? 'en-GB' : 'no', {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'}) : '';
    const delt = noteSyncTekst();
    st.textContent = [naar, delt].filter(Boolean).join(', ');
    st.classList.toggle('advarsel', /ikke delt|ikke tilgjengelig/.test(delt));
  };
  sagtOmNotatet();

  /* It is kept when the field is left, or with Ctrl+Enter for the one who wants to see it happen. Nobody goes back to a note to press a button. */
  let staar = ta.value;
  const lagre = async () => {
    if (ta.value === staar) return;
    const tekst = ta.value; staar = tekst;
    if (!await lagreNotat(dev, tekst)) { staar = null; return; }
    if (window.nabeDia) setTimeout(() => window.nabeDia('notatLagret'), 900);
    if (!ta.isConnected) return;
    if (!bevegelseAv()) slaaPaaNytt(ta, 'lagret', 1050);
    sagtOmNotatet();
  };
  ta.onblur = lagre;
  ta.onkeydown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); lagre(); }
    e.stopPropagation();   // arrow keys belong to the note, not the point list
  };
}

/* Midten uten valgt enhet: i stedet for en grå setning, de enhetene som er funnet, klare til å åpnes med ett trykk. */
function tomMidtHtml() {
  // Where a plant is found, the empty middle is the plant itself (nabe-hjem.js). Otherwise the old invitation.
  if (typeof nabeHjemSide === 'function' && !S.activeDev && (S.devices || []).length) { const h = nabeHjemSide(); if (h) return h; }
  const ds = (S.devices || []).filter(d => d && d.address).slice(0, 4);
  const valg = ds.map(d => `<button type="button" class="tom-valg" data-adr="${esc(d.address)}">
      <b>${esc(navnPaaEnhet(d))}</b><small>${esc(utenPrefiks(d.address))}</small></button>`).join('');
  return `<div class="empty tom-midt"><div class="tom-linje">Velg en enhet for å laste punkter</div>${valg ? `<div class="tom-valgrad">${valg}</div>` : ''}
    <div class="tom-hint">${esc(T('Ctrl F søker i hele anlegget', 'Ctrl F searches the whole plant'))}</div></div>`;
}
/* A device that is open and has nothing to show. It has answered, and that is worth saying: the page used to ask which device to open. */
function utenPunkterHtml(d) {
  const n = (S.cacheMeta[d.address] || {}).total_objects || 0, navn = navnPaaEnhet(d), knapp = (hva, tekst) => `<div class="tom-valgrad"><button type="button" class="btn" data-uten="${hva}">${tekst}</button></div>`;
  const [raad, gjor] = d.protocol === 'knx' ? [T('Gruppeadressene får navn når ETS-lista er lest inn.', 'The group addresses get names when the ETS list has been read in.'), knapp('liste', T('ETS-liste…', 'ETS list…'))]
    : d.protocol === 'modbus' ? [T('Registrene får navn når enheten har fått et registerkart.', 'The registers get names when the device has been given a register map.'), knapp('liste', T('Registerkart…', 'Register map…'))]
    : d.protocol === 'mbus' ? [T('Måleren sendte et tomt telegram. Prøv å lese den på nytt.', 'The meter sent an empty telegram. Try reading it again.'), '']
    : n > 1 ? [T(`Den har ${n} objekter, og ingen av dem har en verdi.`, `It has ${n} objects, and none of them has a value.`), loadPrefs().allTypes === true ? '' : knapp('typer', T('Vis alle objekttyper', 'Show all object types'))]
    : [T('Den har bare seg selv på BACnet. Slik er det med mange skjermer og gatewayer: punktene ligger i regulatorene de viser.', 'It has only itself on BACnet. Many displays and gateways are like that: the points are in the controllers they show.'), ''];
  return `<div class="empty tom-uten"><div class="tom-linje">${esc(T(`${navn} svarer, men har ingen punkter`, `${navn} answers, but has no points`))}</div><p class="tom-raadet">${raad}</p>${gjor}</div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-uten]'), d = S.activeDev; if (!b || !d) return;
  if (b.dataset.uten === 'typer') $('allTypesBtn').click(); else if (window.nabeListeInfo) window.nabeListeInfo(d.protocol, d.address);
});
// The logo is the way back: to the plant as a whole, where no device is open.
(function () {
  const b = $('brandLink');
  if (!b) return;
  b.setAttribute('role', 'button');
  b.setAttribute('tabindex', '0');
  b.style.cursor = 'pointer';
  const hjem = () => {
    if (!(S.devices || []).length || !S.activeDev) return;
    if (window.nabeModerne) window.nabeModerne.tilbake(slippEnheten); else slippEnheten();
  };
  b.addEventListener('click', hjem);
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hjem(); } });
})();
// Kommer det en enhet til mens midten er tom, får den knappen sin med en gang.
etter('renderDevices', () => {
  const m = document.querySelector('#pointsWrap .tom-midt');
  if (m && m.querySelectorAll('.tom-valg').length < Math.min(4, (S.devices || []).length)) renderPoints();
});
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.tom-valg');
  if (b && b.dataset.adr) window.nabeVei.enhet(b, b.dataset.adr);
});

/* No point is picked, and then it is about the device: what stands in alarm on it, what has happened there lately (nabe-tingen.js), and what
   somebody wrote down the last time. How many there are of each kind stands in the list they are picked by. */
function renderDeviceSummary() {
  if (!S.activeDev) return `<div class="empty">${T('Velg en enhet', 'Choose a device')}</div>`;
  // Filled after the markup is in place: alarms come from the device itself.
  setTimeout(() => { if (typeof fyllAlarmer === 'function') { fyllAlarmer(); tellPunkter(); } }, 0);
  return `<div class="sect" id="alarmSect" data-levende="alarm" hidden></div>
    <section class="ting-siste" id="sisteSect" data-levende="siste" hidden></section>
    ${iFortid() ? '' : `<section class="ting-notat" data-levende="notat"><h3><label for="devNote">${T('Notat', 'Note')}</label></h3>
      <textarea id="devNote" class="note-field" rows="3" placeholder="${T('Hva du fant, hva som gjenstår, hva nestemann bør vite', 'What you found, what is left, what the next one should know')}"></textarea>
      <p id="noteState" aria-live="polite"></p></section>`}`;
}
/* The object types as they are said, not as they are spelled in the protocol. */
function typeOrd(t) {
  const ord = {'analog-input': ['Analoge innganger', 'Analog inputs'], 'analog-output': ['Analoge utganger', 'Analog outputs'], 'analog-value': ['Analoge verdier', 'Analog values'],
    'binary-input': ['Digitale innganger', 'Binary inputs'], 'binary-output': ['Digitale utganger', 'Binary outputs'], 'binary-value': ['Digitale verdier', 'Binary values'],
    'multi-state-input': ['Trinn inn', 'Multi-state inputs'], 'multi-state-output': ['Trinn ut', 'Multi-state outputs'], 'multi-state-value': ['Trinnverdier', 'Multi-state values'],
    'schedule': ['Ukeprogram', 'Schedules'], 'calendar': ['Kalendere', 'Calendars'], 'trend-log': ['Trendlogger', 'Trend logs'], 'notification-class': ['Alarmklasser', 'Notification classes'],
    'file': ['Filer', 'Files'], 'program': ['Programmer', 'Programs'], 'loop': ['Regulatorer', 'Loops'], 'structured-view': ['Mapper', 'Structured views'], 'accumulator': ['Målere og tellere', 'Accumulators'],
    'pulse-converter': ['Pulsomformere', 'Pulse converters'], 'integer-value': ['Heltall', 'Integer values'], 'positive-integer-value': ['Positive heltall', 'Positive integers'], 'large-analog-value': ['Store tall', 'Large analog values'],
    'characterstring-value': ['Tekster', 'Texts'], 'date-value': ['Datoer', 'Dates'], 'time-value': ['Klokkeslett', 'Times'], 'datetime-value': ['Dato og klokkeslett', 'Dates and times'], 'date-pattern-value': ['Datomønstre', 'Date patterns'],
    'time-pattern-value': ['Tidsmønstre', 'Time patterns'], 'datetime-pattern-value': ['Dato- og tidsmønstre', 'Date and time patterns'], 'bitstring-value': ['Bitrekker', 'Bit strings'], 'octetstring-value': ['Rådata', 'Raw bytes'],
    'lighting-output': ['Lys med dimming', 'Lighting outputs'], 'binary-lighting-output': ['Lys av og på', 'Binary lighting outputs'], 'life-safety-point': ['Branndetektorer', 'Life safety points'], 'life-safety-zone': ['Brannsoner', 'Life safety zones'],
    'access-door': ['Dører', 'Access doors'], 'timer': ['Nedtellinger', 'Timers'], 'averaging': ['Snitt', 'Averages'], 'event-enrollment': ['Alarmregler', 'Event enrollments'], 'event-log': ['Hendelseslogger', 'Event logs'],
    'trend-log-multiple': ['Flerlogger', 'Multiple trend logs'], 'load-control': ['Lastutkobling', 'Load controls'], 'command': ['Kommandoer', 'Commands'], 'channel': ['Kanaler', 'Channels'], 'staging': ['Trinnstyringer', 'Stagings'],
    'group': ['Grupper', 'Groups'], 'global-group': ['Globale grupper', 'Global groups'], 'network-port': ['Nettverksporter', 'Network ports'], 'notification-forwarder': ['Videresending av alarmer', 'Notification forwarders'],
    'device': ['Enheten selv', 'The device itself']}[t];
  if (ord) return T(ord[0], ord[1]);
  const s = String(t).replace(/-/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/* Bygger og oppdaterer et rullende tall.

   Poenget er aa IKKE bygge om naar tallet bare endrer verdi: da ville sifrene
   bli erstattet og ingenting rullet. Har teksten samme form - like mange tegn,
   samme tegn paa de faste plassene - flyttes bare --d paa de sifrene som
   faktisk er nye, og CSS-overgangen gjor resten. */
function tegnOdometer(el, tekst, enhet) {
  const form = [...tekst].map(c => (c >= '0' && c <= '9') ? '#' : c).join('');
  const lik = el.dataset.form === form;

  if (!lik) {
    el.dataset.form = form;
    let h = '<span class="od">';
    const hele = (tekst.match(/^[^\d]*(\d+)/) || ['', ''])[1].length; let nr = 0;
    for (const c of tekst) {
      if (c >= '0' && c <= '9') {
        if (hele > 4 && nr && nr < hele && (hele - nr) % 3 === 0) h += '<i class="tus"></i>';
        nr++;
        h += '<span class="od-sif" data-d="' + c + '"><span class="od-strip" style="--d:'
           + c + '">' + '0123456789'.split('').map(d => '<b>' + d + '</b>').join('')
           + '</span></span>';
      } else {
        h += '<span class="od-fast">' + esc(c) + '</span>';
      }
    }
    h += '</span>';
    el.innerHTML = h + '<small>' + esc(enhet || '') + '</small>';
    return;
  }

  // Samme form: flytt bare sifrene som er endret.
  const sifre = el.querySelectorAll('.od-sif');
  let i = 0;
  for (const c of tekst) {
    if (c < '0' || c > '9') continue;
    const sif = sifre[i++];
    if (!sif || sif.dataset.d === c) continue;
    sif.dataset.d = c;
    sif.classList.add('rull');
    sif.firstElementChild.style.setProperty('--d', c);
  }
  const sm = el.querySelector('small');
  if (sm) sm.textContent = enhet || '';
}

/* Bare rene tall skal rulle. "Hoy hastighet" eller "active" er ord, ikke
   maalinger, og et ord som ruller sifferveis er bare stoy. */
function kanRulle(tekst) {
  return /^[-\u2212]?\d+([.,]\d+)?$/.test(tekst);
}

/* The large value, the same in the side pane, while live runs, and on the large display: a state by its name, a number with its unit,
   and a schedule with the time it changes. */
function vistVerdi(p, d = {}) {
  const tom = window.nabeTolk.kanalOrd(p); if (tom) return {ord: tom, under: ''};
  if (p.type === 'schedule' && Array.isArray(p.weekly) && p.weekly.length) { const n = urNaaTekst({...p, _adr: S.activeDev && S.activeDev.address}); return {ord: n.ord, under: n.til}; }
  const bin = p.value === 'active' || p.value === 'inactive', trinn = Array.isArray(d['state-text']) && typeof p.value === 'number' ? d['state-text'][p.value - 1] : '';
  const ord = trinn || (bin ? d[p.value + '-text'] : '') || stateTextFor(p) || (bin && !p.mbus ? (p.value === 'active' ? T('på', 'on') : T('av', 'off')) : verdiTekst(p));
  return {ord, under: p.unit_symbol || ''};
}
function renderInspector() {
  venterAv();
  const el = $('inspector');
  if (!S.selected) {
    const nk = `enhet|${S.activeDev ? S.activeDev.address : ''}|${SPRAAK}|${iFortid()}`, html = renderDeviceSummary();
    if (el._innKey === nk && el.firstElementChild) morfInn(el, html); else { el._innKey = nk; el.innerHTML = html; wireNoteField(); }
    window.nabeTing.enheten();
    return;
  }
  const p = S.pointIndex.get(S.selected);
  if (!p) { el.innerHTML = '<div class="empty">–</div>'; return; }
  const d = S.detail || {};
  const v = fmtVal(p.value);

  // Multi-state and binary points carry human labels; show those instead of raw codes.
  const {ord: shown, under} = vistVerdi(p, d);

  // A log has no value of its own, and a schedule says when it changes next.
  const uten = window.nabeTing.utenVerdi(p.type);
  const skip = new Set(['object-name', 'present-value', 'description', 'units_symbol', 'priority-array']), bac = erBacnet(S.activeDev || {});
  // A BACnet property has a name in the standard, and is called by it. The names on the other buses are only the program's own, so there
  // it is said in words, and the unit that stands by the value is not said again.
  if (!bac) skip.add('units');
  // Controllers report "no limit" as ±MAX_FLOAT; printing 3.4028e+38 as a
  // min/max just adds noise, so drop those rows.
  const isFloatSentinel = x => typeof x === 'number' && Math.abs(x) > 1e37;
  const rows = Object.keys(d).filter(k => !skip.has(k) && !isFloatSentinel(d[k])).map(k => {
    const val = d[k], egen = !bac && BUSS_VERDI[val];
    return `<dt>${esc(!bac && BUSS_PROP[k] ? T(BUSS_PROP[k][0], BUSS_PROP[k][1]) : k)}</dt><dd${radAttr(k, d[k])}>${egen ? esc(T(egen[0], egen[1])) : propHtml(k, val)}</dd>`;
  }).join('');
  // Navn og beskrivelse står i overskriften, men er egenskaper som alle andre og kan endres her.
  const navnRader = rows && bac ? [['object-name', p.name], ['description', p.levende ? d.description : p.description]].filter(([, v]) => typeof v === 'string')
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd${radAttr(k, v)}>${esc(v === '' ? '–' : v)}</dd>`).join('') : '';

  const propsBody = rows ? `<dl class="kv">${navnRader}${rows}</dl>`
    : S.detailError
      ? `<div style="font-size:11px;color:var(--warn)">${esc(S.detailError)}
         <button class="btn" style="margin-top:6px;width:100%" onclick="selectPoint('${esc(S.selected)}')">${T('Prøv igjen', 'Try again')}</button></div>`
      : `<div class="skjelett" aria-label="${T('Leser egenskaper', 'Reading properties')}"><i style="width:62%"></i><i style="width:84%"></i><i style="width:48%"></i><i style="width:73%"></i></div>`;

  const pa = d['priority-array'];
  let paHtml = '';
  if (Array.isArray(pa)) {
    const active = pa.map((x, i) => x === null ? null : {p: i + 1, v: x}).filter(Boolean);
    paHtml = `<div class="sect"><div class="sect-head">${T('Prioritetsarray', 'Priority array')}</div><div class="sect-body">` +
      (active.length
        ? `<dl class="kv">${active.map(a => {
            // Whether this slot is ours: written by this NABE and not released.
            const fast = d._satt && d._satt.pri === a.p && String(d._satt.v) === String(a.v) ? d._satt : null, min = (d._mine || []).find((q) => q.pri === a.p) || fast;
            const hvem = min
              ? `<small class="pri-hvem min">${T('deg', 'you')}, ${esc(window.nabeTolk.klokka(min.t * 1000))}${min === fast ? T(', satt fast', ', set for good') : ''}</small>`
              : `<small class="pri-hvem">${T('ikke fra NABE', 'not from NABE')}</small>`;
            return `<dt>${T('prioritet', 'priority')} ${a.p}${PRI_NAVN[a.p] ? ` <small class="pri-navn">${esc(T(PRI_NAVN[a.p][0], PRI_NAVN[a.p][1]))}</small>` : ''}</dt><dd>${esc(a.v)} ${hvem}</dd>`;
          }).join('')}</dl>`
        : `<div style="font-size:11px;color:var(--fg-3)">${T('Ingen aktive kommandoer, styres av lokal logikk', 'No active commands, run by its own logic')}</div>`) +
      `</div></div>`;
  }

  // What the flags say, in words, with the reason the device gives and since when it has stood so. An alarm point that is on is an alarm here too.
  const flagg = flaggene(p), naar = flagg.includes('in-alarm') && window.nabeFolg && S.activeDev ? window.nabeFolg.sidenHtml(S.activeDev.address, p.objid) : '';
  const alarmHtml = flagg.length
    ? `<div class="insp-flagg ${flaggKlasse(p)}">${flagg.map(f => `<b>${esc(FLAGS[f] ? FLAGS[f].kort.charAt(0).toUpperCase() + FLAGS[f].kort.slice(1) : f)}</b>`).join(', ')}${flaggArsak(p) ? `<span>${esc(flaggArsak(p))}</span>` : ''}${naar ? `<span>${naar}</span>` : ''}</div>`
    : vanligFlagg(p) ? `<div class="insp-flagg"><span>${T('Regulatoren flagger dette som alarm. Det er et vanlig signal, og telles ikke med.', 'The controller flags this as an alarm. It is an ordinary signal, and is not counted.')}</span></div>`
    : window.nabeTolk.uteFraFabrikk(p) ? `<div class="insp-flagg"><span>${T('Merket «ute av drift» fra fabrikken. Slik er det på alle maskiner av denne typen, og det telles ikke med.', 'Marked “out of service” by the factory. It is so on every machine of this kind, and is not counted.')}</span></div>` : '';

  // What the machine itself calls the state, where the list from its maker has another word for it.
  const selv = p.tekst_selv && typeof p.value === 'number' ? String(p.tekst_selv[p.value - 1] ?? '') : '', lista = selv ? stateTextFor(p) : '';
  const selvHtml = lista && selv !== lista ? `<div class="insp-flagg"><span>${T(`Maskinen skriver «${esc(selv)}» for ${p.value}. I lista fra ${esc(window.nabeTolk.fabrikk(p))} er det «${esc(lista)}».`, `The machine writes “${esc(selv)}” for ${p.value}. In the list from ${esc(window.nabeTolk.fabrikk(p))} it is “${esc(lista)}”.`)}</span></div>` : '';

  const innKey = (S.activeDev ? S.activeDev.address : '') + '|' + S.selected;
  const sammePunkt = el._innKey === innKey && el.firstElementChild && el.querySelector('.insp-title');
  el._innKey = innKey;
  // A register nobody has named is called by its number, as it is in the table.
  const navn = punktNavn(p), navnlos = navn !== (p.name || p.objid);
  /* What it says, what it was told to hold and what there is to say about that; how it got there; and what it is a part of. What it is made of
     and the way to change it are folded away until somebody asks for them, and stay open for the one who works with them. */
  const G = window.nabeTing, fortid = iFortid(), objekt = uten || p.type === 'schedule' || p.type === 'calendar';
  const adresse = `<div class="insp-adr">${bac ? `<span class="insp-hvor"><code>${esc(p.type)} ${p.instance}, ${esc(S.activeDev.address)}</code><button class="cp" data-cp="${esc(p.objid)}" title="${T('Kopier objekt-ID', 'Copy the object ID')}">${strek('kopi')}</button></span>`
      : `${navnlos || p.mbus || (p.knx && p.name === p.knx.ga) ? '' : `<span class="insp-hvor"><code>${esc(punktMerke(p))}</code><button class="cp" data-cp="${esc(punktMerke(p))}" title="${T('Kopier adressen', 'Copy the address')}">${strek('kopi')}</button></span>`}
      <span class="insp-hvor"><code>${esc(bussAdr(S.activeDev))}</code></span>`}</div>`;
  const egenskaper = `${adresse}<div class="data-verdier">${propsBody}</div>${bac ? `<div class="alle-sect" id="alleSect">${alleBlock(p, d)}</div>` : ''}${paHtml}${window.nabeKurve ? window.nabeKurve.nederst(p) : ''}`;
  const innHtml = `
    <div class="insp-title"><span>${esc(navn)}</span>${G.knapper(p, navn)}</div>
    <div class="insp-sub">${esc(navnlos ? T('uten navn', 'no name') : p.description || sagtOm(p))}</div>
    ${uten ? `<p class="ting-fakta">${G.faktaHtml(p)}</p>` : `<div class="ting-verdi"><div class="insp-val${p.writable ? ' adjustable' : ''}${ORDTYPE.test(p.type) && String(shown).length > 12 ? ' ord' : ''}" aria-live="off" data-rull="${kanRulle(shown) ? '1' : ''}">${tusen(esc(shown))}<small>${esc(under)}</small></div>${G.maalHtml(p)}</div>
    <p class="ting-fakta">${G.faktaHtml(p)}</p>`}
    ${p.writable && !fortid ? G.fold('skriv', G.aapen('skriv'), S.readOnly ? roNotice() : writeForm(p, d)) : ''}
    ${alarmHtml}${selvHtml}
    ${window.nabeKlemmer && S.activeDev ? window.nabeKlemmer.kobling(p, S.activeDev.address) : ''}
    ${maalerHtml(p)}
    ${G.kurveHtml(p)}
    ${ukeBlock(p)}
    ${loggBlock(p)}
    ${window.nabeKurve ? window.nabeKurve.forPunkt(p) : ''}
    ${G.strengPlass}
    ${fortid ? '' : objekt ? `<div class="ting-egne">${egenskaper}</div>` : `<button type="button" class="ting-brett" data-ting="egenskaper" aria-expanded="${G.aapen('egenskaper')}"><span>${T('Egenskaper', 'Properties')}</span><small>${esc(bac ? `${p.type} ${p.instance}` : punktMerke(p))}</small><i>⌄</i></button>${G.fold('egenskaper', G.aapen('egenskaper'), egenskaper)}`}
  `;
  // The same point with more known about it is woven in. Another point is another page, but for the strand, which only moves along.
  const sto = G.foer(el);
  if (sammePunkt) { morfInn(el, innHtml); try { updateInspectorLive(); } catch (e) { /* the value comes with the next round */ } } else G.bytt(el, innHtml);
  G.etterpaa(el, p, sto, !sammePunkt);
  el.querySelectorAll('[data-cp]').forEach(b => b.onclick = ev => {
    ev.stopPropagation();
    navigator.clipboard.writeText(b.dataset.cp)
      .then(() => toast(T('Kopiert: ', 'Copied: ') + b.dataset.cp))
      .catch(() => toast(T('Kunne ikke kopiere', 'Could not copy'), true));
  });
  if (p.writable && !S.readOnly) wireWriteForm(p, d);
  const hb = $('tlHent');
  if (hb) {
    hb.onclick = () => hentTrendlogg(p);
    // Choosing a log is asking to see it: fetched at once, and only once however often the inspector is drawn.
    const nk = `${S.activeDev?.address}|${p.objid}`;
    if (S.tlHentet !== nk) { S.tlHentet = nk; hentTrendlogg(p); }
  }
  const ub = $('ukeAapne');
  if (ub) ub.onclick = () => openSchedules(p.objid, S.activeDev && S.activeDev.address);
}

/* A property as it stands in the panel. What points to another object is a way there, a calendar says its days and an alarm class who it tells. */
function propHtml(k, v) {
  if (v === null || v === undefined || v === '') return '–';
  if (typeof v === 'boolean') return v ? T('ja', 'yes') : T('nei', 'no');
  if (typeof v === 'number') return esc(propTall(v));
  if (Array.isArray(v)) return v.length ? v.map((x) => propHtml(k, x)).join(', ') : T('ingen', 'none');
  if (typeof v === 'object') return window.nabeTing ? window.nabeTing.sagtObjekt(k, v) : esc(JSON.stringify(v));
  return esc(window.nabeTolk.datoOrd(v) || v);
}

/* Everything the object has, on request: its own property-list read out,
   less what the section above already shows. Read once per object and kept
   for the session; a second click reads it again. */
function alleBlock(p, d) {
  const a = S.alle && S.alle[`${S.activeDev && S.activeDev.address}|${p.objid}`];
  const knapp = `<button type="button" class="btn alle-knapp" data-alle="${esc(p.objid)}">${a
    ? T('Les på nytt', 'Read again') : T('Les alle egenskaper', 'Read every property')}</button>`;
  if (!a) return `<div class="sect-head alle-hode">${T('Alle egenskaper', 'All properties')}${knapp}</div>`;
  if (a.laster) return `<div class="sect-head alle-hode">${T('Alle egenskaper', 'All properties')}<span class="alle-laster"><span class="spin"></span></span></div>`;
  if (a.feil) return `<div class="sect-head alle-hode">${T('Alle egenskaper', 'All properties')}${knapp}</div><div class="sect-body alle-feil">${esc(a.feil)}</div>`;
  const vist = new Set(Object.keys(d || {}).concat(['object-name', 'present-value', 'description', 'status-flags', 'units', 'object-identifier', 'object-type']));
  const vis = (v) => {
    if (v === null || v === undefined) return '–';
    if (typeof v === 'object') { const j = JSON.stringify(v); return j.length > 140 ? j.slice(0, 140) + '…' : j; }
    return typeof v === 'number' ? propTall(v) : String(v);
  };
  const rader = Object.entries(a.properties).filter(([k]) => !vist.has(k));
  /* Lister og sammensatte verdier som små merker som brytes på linja, i stedet for én lang streng som klippes. */
  const merke = (t) => `<span class="av">${esc(t)}</span>`;
  const visH = (k, v) => {
    const tekst = (x) => (x !== null && typeof x === 'object') ? JSON.stringify(x) : typeof x === 'number' ? propTall(x) : String(x ?? '–');
    if (Array.isArray(v) && v.length && typeof v[0] !== 'object') return v.map((x) => merke(tekst(x))).join('');
    if (v && typeof v === 'object' && !Array.isArray(v) && !v.objid) return Object.entries(v).map(([k, x]) => merke(k + ': ' + tekst(x))).join('') || '–';
    return propHtml(k, v);
  };
  return `<div class="sect-head alle-hode">${T('Alle egenskaper', 'All properties')}
      <small>${rader.length} ${T('til', 'more')}${a.kilde === 'fallback' ? ', ' + T('uten property-list', 'no property-list') : ''}</small>${knapp}</div>
    <div class="sect-body data-verdier"><dl class="kv alle-kv">${rader.map(([k, v]) =>
      `<dt>${esc(k)}</dt><dd title="${esc(vis(v))}"${radAttr(k, v)}>${visH(k, v)}</dd>`).join('') || `<dt>–</dt><dd>${T('ingenting mer', 'nothing more')}</dd>`}</dl></div>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-alle]');
  if (!b || !S.activeDev || S.selected !== b.dataset.alle) return;
  const oid = b.dataset.alle, key = `${S.activeDev.address}|${oid}`;
  S.alle = S.alle || {};
  S.alle[key] = {laster: true};
  const tegn = () => {
    const p = S.pointIndex.get(oid), el = $('alleSect');
    if (p && el && S.selected === oid) el.innerHTML = alleBlock(p, S.detail);
  };
  tegn();
  try {
    const r = await api('/api/object/all', {address: S.activeDev.address, objid: oid});
    S.alle[key] = r.status === 'done' ? r : {feil: r.error || T('Lesingen feilet', 'The read failed')};
  } catch (err) { S.alle[key] = {feil: err.message}; }
  tegn();
});

/* ------------------------------------------------------ endre en egenskap
   Alle egenskaper på et punkt kan endres, ikke bare verdien: klikk på verdien, skriv en ny, og bekreft med før og etter. Det er enheten som
   avgjør hva den tar imot, og svarer den nei, står den gamle verdien igjen og du får grunnen. */
const LAAST_PROP = new Set(['object-identifier', 'object-type', 'property-list', 'status-flags', 'event-state', 'priority-array', 'units_symbol',
  'object-list', 'protocol-services-supported', 'protocol-object-types-supported', 'current-command-priority', 'event-time-stamps', 'acked-transitions',
  'log-buffer', 'total-record-count', 'local-date', 'local-time', 'device-address-binding', 'database-revision', 'active-cov-subscriptions', 'system-status',
  'vendor-name', 'vendor-identifier', 'model-name', 'firmware-revision', 'application-software-version', 'protocol-version', 'protocol-revision',
  'segmentation-supported', 'max-apdu-length-accepted', 'change-of-state-count', 'change-of-state-time']);
/* A property as it is read: seven figures is all a controller has behind a number, and the rest is the sum of the conversion. */
const enkelTall = (v) => (Math.abs(v) >= 1e5 ? Number(v.toFixed(2)) : Number(v.toPrecision(7)));       // 0.1 as the device stores it is 0.10000000149; a meter on 12 345 678.9 is not 12 345 680
const propTall = (v) => (Number.isInteger(v) ? String(v) : (SPRAAK === 'en' ? String(enkelTall(v)) : String(enkelTall(v)).replace('.', ','))).replace(/^-/, '\u2212');
function radAttr(k, v) {
  if (S.readOnly || !erBacnet(S.activeDev || {}) || LAAST_PROP.has(k) || !(v === null || v === undefined || ['string', 'number', 'boolean'].includes(typeof v))) return '';
  return ` class="red" tabindex="0" title="${esc(T('Endre', 'Change'))}" data-prop="${esc(k)}" data-raw="${esc(JSON.stringify(v === undefined ? null : v))}"`;
}
function startRediger(dd) {
  const prop = dd.dataset.prop, raw = JSON.parse(dd.dataset.raw), gammel = dd.innerHTML, type = typeof raw;
  const p = S.pointIndex.get(S.selected), adr = S.activeDev && S.activeDev.address, instans = instansFor(adr), oid = S.selected;      // what the field was opened for
  const felt = type === 'boolean'
    ? `<select class="red-felt field"><option value="true"${raw ? ' selected' : ''}>true</option><option value="false"${raw ? '' : ' selected'}>false</option></select>`
    : `<input class="red-felt field" type="text"${type === 'number' ? ' inputmode="decimal"' : ''} value="${esc(raw === null ? '' : type === 'number' ? (SPRAAK === 'en' ? String(raw) : String(raw).replace('.', ',')) : String(raw))}">`;
  dd.classList.add('redigerer');
  dd.removeAttribute('title');
  dd.innerHTML = felt + `<span class="red-knapper"><button type="button" class="btn primary red-lagre">${T('Skriv', 'Write')}</button><button type="button" class="btn red-avbryt" aria-label="${T('Avbryt', 'Cancel')}">✕</button></span>`;
  const f = dd.querySelector('.red-felt');
  f.focus(); if (f.select) f.select();
  const avbryt = () => { dd.classList.remove('redigerer', 'lagrer'); dd.innerHTML = gammel; dd.title = T('Endre', 'Change'); };
  const lagre = async () => {
    const tekst = f.value;
    let ny;
    if (type === 'boolean') ny = tekst === 'true';
    else if (type === 'number') {
      ny = lesTall(tekst);
      if (isNaN(ny)) { toast(T('Det er ikke et tall', 'That is not a number'), true); f.classList.remove('rist'); void f.offsetWidth; f.classList.add('rist'); f.focus(); return; }
    } else { ny = tekst; if (raw === null && !isNaN(lesTall(tekst))) ny = lesTall(tekst); }
    if (ny === raw) { avbryt(); return; }
    if (!p || !staarPaa(adr, oid)) { avbryt(); return; }
    const NL = String.fromCharCode(10), naa = raw === null ? '–' : String(raw);
    const msg = T('Endre egenskapen ', 'Change the property ') + prop + NL + NL + (p.name || p.objid) + NL + adr + NL + NL + T('Nå: ', 'Now: ') + naa + NL + T('Ny: ', 'New: ') + ny
      + NL + NL + T('Dette endrer et anlegg i drift. Fortsette?', 'This changes a plant in operation. Continue?');
    const kort = {art: 'skriv', egenskap: true, navn: (p.name || p.objid) + ', ' + prop, adresse: adr, naa, ny: String(ny), enhet: '', prio: null, auto: null,
      advarsel: T('Dette endrer et anlegg i drift.', 'This changes a plant in operation.')};
    if (!await nabeBekreft(msg, {kort, tittel: T('Endrer en egenskap', 'Changing a property')})) return;
    dd.classList.add('lagrer');
    let r;
    try { r = await api('/api/write', {address: adr, instans, objid: oid, prop, value: ny}); } catch (err) { r = {status: 'error', error: err.message}; }
    if (r.status !== 'done') {
      const e = String(r.error || '');
      const grunn = /write-access-denied/.test(e) ? T('Enheten tillater ikke at denne egenskapen endres', 'The device does not allow this property to be changed')
        : /value-out-of-range|out-of-range/.test(e) ? T('Verdien er utenfor det enheten tar imot', 'The value is outside what the device accepts')
        : /invalid-data-type|datatype/.test(e) ? T('Enheten forventer en annen verditype', 'The device expects another kind of value')
        : /unknown-property/.test(e) ? T('Enheten har ikke denne egenskapen', 'The device does not have this property')
        : (e || T('Enheten tok ikke imot endringen', 'The device did not accept the change'));
      toast(prop + ': ' + grunn, true); avbryt(); return;
    }
    toast(T(`${prop} er endret`, `${prop} changed`));
    // Les tilbake det enheten faktisk har nå, så skjermen viser fasit og ikke det vi sendte.
    try {
      const d2 = await api('/api/object/detail', {address: adr, objid: oid});
      if (d2.status === 'done' && staarPaa(adr, oid)) {
        taDetalj(oid, d2);
        if (typeof d2.properties['object-name'] === 'string') p.name = d2.properties['object-name'];
        if (typeof d2.properties.description === 'string' && !d2.levende) p.description = d2.properties.description;
      }
      const a = S.alle && S.alle[`${adr}|${oid}`];
      if (a && a.properties) {
        const r2 = await api('/api/object/all', {address: adr, objid: oid});
        if (r2.status === 'done') S.alle[`${adr}|${oid}`] = r2;
      }
    } catch (err) { /* skjermen beholder det som ble skrevet */ }
    if (staarPaa(adr, oid)) {
      renderInspector();
      if (prop === 'object-name' || prop === 'description') renderPoints();
      const ny_dd = document.querySelector(`#inspector dd[data-prop="${CSS.escape(prop)}"]`);
      if (ny_dd) { ny_dd.classList.add('red-ny'); setTimeout(() => ny_dd.classList.remove('red-ny'), 1600); }
    }
  };
  dd.querySelector('.red-lagre').onclick = (e) => { e.stopPropagation(); lagre(); };
  dd.querySelector('.red-avbryt').onclick = (e) => { e.stopPropagation(); avbryt(); };
  f.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); lagre(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); avbryt(); }
  });
}
document.addEventListener('click', (e) => {
  const dd = e.target.closest && e.target.closest('#inspector dd.red');
  if (!dd || dd.querySelector('.red-felt') || !S.activeDev || !S.selected) return;
  if (S.readOnly) { toast(T('Lesemodus er på: egenskapene kan ikke endres', 'Read-only is on: the properties cannot be changed'), true); return; }
  startRediger(dd);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const dd = e.target.closest && e.target.closest('#inspector dd.red');
  if (dd && e.target === dd && !dd.querySelector('.red-felt') && !S.readOnly) { e.preventDefault(); startRediger(dd); }
});

/* Patch only the value and the trend. A full renderInspector() on every
   poll tick would rebuild the write form and wipe whatever the user was
   halfway through typing into it. */
function maalerGeo(p) {
  const d = S.detail || {};
  if (typeof p.value !== 'number' || !isFinite(p.value) || !/^analog-/.test(p.type || '')) return null;
  // Mange enheter svarer med flyttallets ytterpunkter (3,4e38) når ingen min/maks er satt. Det er ikke et område.
  const num = (k) => (typeof d[k] === 'number' && isFinite(d[k]) && Math.abs(d[k]) < 1e7) ? d[k] : null;
  let lo = num('min-pres-value'), hi = num('max-pres-value');
  const gl = num('low-limit'), gh = num('high-limit');
  let fraGrenser = false;
  if (lo === null || hi === null || !(lo < hi)) {
    if (gl !== null && gh !== null && gl < gh) { lo = gl; hi = gh; fraGrenser = true; } else return null;
  }
  const fr = (x) => (x === null || x < lo || x > hi) ? null : (x - lo) / (hi - lo);
  const ute = gh !== null && p.value > gh ? 'over' : (gl !== null && p.value < gl ? 'under' : '');
  return {lo, hi, gl, gh, fraGrenser, f: Math.max(0, Math.min(1, (p.value - lo) / (hi - lo))), fl: fraGrenser ? null : fr(gl), fh: fraGrenser ? null : fr(gh), ute};
}
function maalerTekst(g, u) {
  const n = (x) => Number(x.toFixed(2));
  const grenser = (!g.fraGrenser && (g.gl !== null || g.gh !== null))
    ? T('grenser ', 'limits ') + (g.gl !== null ? n(g.gl) : '–') + T(' til ', ' to ') + (g.gh !== null ? n(g.gh) : '–') : '';
  const ute = g.ute === 'over' ? T('over øvre grense', 'above the high limit') : g.ute === 'under' ? T('under nedre grense', 'below the low limit') : '';
  // Er området bare laget av grensene, er det grensene som står under buen, ikke tall vi har funnet på.
  return {lo: n(g.fraGrenser ? g.gl : g.lo) + ' ' + u, hi: n(g.fraGrenser ? g.gh : g.hi) + ' ' + u, midt: ute || grenser};
}
function maalerHtml(p) {
  const g = maalerGeo(p);
  if (!g) return '';
  const u = p.unit_symbol || '';
  const t = maalerTekst(g, u);
  const tikk = (f) => { const a = Math.PI * (1 - f), c = Math.cos(a), s = Math.sin(a);
    return `<line class="maaler-tikk" x1="${(60 + 41 * c).toFixed(1)}" y1="${(56 - 41 * s).toFixed(1)}" x2="${(60 + 55 * c).toFixed(1)}" y2="${(56 - 55 * s).toFixed(1)}"/>`; };
  return `<div class="insp-maaler${g.ute ? ' ute' : ''}" style="--p:${g.f.toFixed(4)}" role="img" aria-label="${esc(T('Verdi i forhold til område', 'Value against range'))}">
    <svg viewBox="0 0 120 64" preserveAspectRatio="xMidYMid meet"><path class="maaler-spor" pathLength="1" d="M12 56 A48 48 0 0 1 108 56"/><path class="maaler-fyll" pathLength="1" d="M12 56 A48 48 0 0 1 108 56"/>${g.fl !== null ? tikk(g.fl) : ''}${g.fh !== null ? tikk(g.fh) : ''}</svg>
    <div class="maaler-tekst"><span>${esc(t.lo)}</span><b class="maaler-midt">${esc(t.midt)}</b><span>${esc(t.hi)}</span></div></div>`;
}
function oppdaterMaaler(p) {
  const mg = document.querySelector('.insp-maaler');
  if (!mg) return;
  const g = maalerGeo(p);
  if (!g) return;
  mg.style.setProperty('--p', g.f.toFixed(4));
  mg.classList.toggle('ute', !!g.ute);
  const m = mg.querySelector('.maaler-midt');
  if (m) m.textContent = maalerTekst(g, p.unit_symbol || '').midt;
}
function updateInspectorLive() {
  const p = S.pointIndex.get(S.selected);
  if (!p) return;
  const valEl = document.querySelector('.insp-val');
  if (valEl) {
    const d = S.detail || {};
    const {ord: shown, under} = vistVerdi(p, d);
    if (kanRulle(shown) && !bevegelseAv()) {
      valEl._html = null; tegnOdometer(valEl, shown, under);
    } else {
      valEl.dataset.form = '';
      const nyVal = tusen(esc(shown)) + `<small>${esc(under)}</small>`;
      if (valEl._html !== nyVal) { valEl._html = nyVal; valEl.innerHTML = nyVal; }
    }
  }
  oppdaterMaaler(p);
  window.nabeTing.oppdater(p);
  const uenig = S.detail && !iFortid() ? holderUenig(p, S.detail) : 0; if (uenig && Date.now() - (S.detailNaar || 0) > (uenig < 16 ? 4000 : 20000)) friskDetalj(p.objid);
}

/* A schedule selected in the point list gets its week right there, plus a way
   into the editor - the dialog is no longer somewhere you have to know to go. */
function ukeBlock(p) {
  if (p.type !== 'schedule') return '';
  const s = {...p, _adr: S.activeDev && S.activeDev.address}, lest = Array.isArray(p.weekly) && p.weekly.length, na = lest ? urNaaTekst(s) : null;
  return `<div class="sect uke-sect"><div class="sect-head">${T('Ukeprogram', 'Schedule')}</div>
    <div class="sect-body">
      ${lest ? urUkeListe(s) : `<p class="uke-tom">${T('Ukeprogrammet er ikke lest', 'The schedule has not been read')}</p>`}
      <button class="btn" id="ukeAapne">${T('Åpne ukeprogrammet', 'Open the schedule')}</button>
    </div></div>`;
}

/* ------------------------------------------------------ lagret historikk */
/* The live sparkline above only knows what has happened since the point was
   selected. A trend-log object holds what the controller recorded while
   nobody was watching - which is the part a technician actually needs when
   asked why something tripped last Tuesday. Reading it needs ReadRange; a log
   buffer is not an ordinary property, and every ReadProperty attempt came
   back read-access-denied, so this returned nothing and was never wired up. */
function loggBlock(p) {
  if (p.type !== 'trend-log' && p.type !== 'trend-log-multiple') return '';
  const d = S.tlData && S.tlData.objid === p.objid ? S.tlData : null;
  return `<div class="sect"><div class="sect-head">${T('Lagret historikk', 'Stored history')}</div>
    <div class="sect-body" id="tlBody">${d ? tlInnhold(d)
      : `<button class="btn" id="tlHent">${T('Hent logg fra kontrolleren', 'Fetch the log from the controller')}</button>`}</div>
  </div>`;
}

async function hentTrendlogg(p) {
  const boks = $('tlBody');
  if (!boks || !S.activeDev) return;
  const adr = S.activeDev.address;
  boks.innerHTML = `<div class="tl-note"><span class="spin"></span> ${T('Leser logg…', 'Reading the log…')}</div>`;
  let d, av = null;
  try {
    // The log itself does not say what it measures in. The point it follows does.
    const [logg, kart] = await Promise.all([api('/api/object/trendlog', {address: adr, objid: p.objid, limit: 500}),
      api('/api/trend/kart', {address: adr, objids: [p.objid]}).catch(() => null)]);
    d = logg; av = kart && kart.kart && kart.kart[p.objid];
  } catch (e) {
    d = {status: 'error', error: e.message};
  }
  if (d.status !== 'done') {
    boks.innerHTML = `<div class="tl-note">${esc(d.error || T('Feil ved lesing', 'Could not read it'))}</div><button class="btn" id="tlNy">${T('Prøv igjen', 'Try again')}</button>`;
    wireLogg(d);
    return;
  }
  const kilde = av && (S.cache[adr] || []).find(q => q.objid === av.objid);
  d.kilde = kilde ? {objid: kilde.objid, navn: kilde.name || kilde.objid, tekst: kilde.description || '', state_text: tilstander(kilde)} : null;
  d.unit_kilde = kilde ? kilde.unit_symbol || '' : '';
  d.objid = p.objid;
  d.unit = p.unit_symbol || d.unit_kilde;
  // Another point may have been chosen while the log was read; and the inspector may have been drawn again.
  if (!staarPaa(adr, p.objid)) return;
  S.tlData = d;
  const na = $('tlBody');
  if (!na) return;
  na.innerHTML = tlInnhold(d);
  wireLogg(d);
  tlSykluser(d);
}

/* A log of something that switches on and off says how often: starts an hour, and how long it runs each time. The server counts,
   with every row taken as a change, since a log that only writes when the value moves has long waits that are not gaps. */
async function tlSykluser(d) {
  const recs = (d.records || []).filter(r => r.value !== null && r.value !== undefined);
  const paa = v => v === 1 || v === true || v === 'active' || v === '1';
  const av = v => v === 0 || v === false || v === 'inactive' || v === '0';
  if (recs.length < 8 || !recs.every(r => paa(r.value) || av(r.value))) return;
  const t = recs.map(r => Date.parse(String(r.ts).replace(' ', 'T')) / 1000);
  if (t.some(x => !isFinite(x))) return;
  let r;
  try { r = await api('/api/pendling', {paa_av: {logg: {t, v: recs.map(x => (paa(x.value) ? 1 : 0))}}, trinn: true, alle: true}); } catch { return; }
  const x = r && r.sykluser && r.sykluser[0], boks = $('tlBody');
  if (!x || !boks || S.tlData !== d) return;
  const min = s => (s < 120 ? `${Math.round(s)} s` : s < 7200 ? `${visTall(Math.round(s / 6) / 10)} min` : T(`${visTall(Math.round(s / 360) / 10)} t`, `${visTall(Math.round(s / 360) / 10)} h`));
  // Less than one an hour is said by the day.
  const vindu = x.vindu_s >= 1.5 * 86400 ? T(`${Math.round(x.vindu_s / 86400)} døgn`, `${Math.round(x.vindu_s / 86400)} days`) : min(x.vindu_s), sjelden = x.per_time !== null && x.per_time < 1;
  const tall = sjelden ? visTall(Math.round(x.per_time * 240) / 10) : visTall(x.per_time);
  const tekst = x.per_time === null
    ? T(`${x.starter} starter på ${vindu}. For kort tid til å si hvor ofte.`, `${x.starter} starts in ${vindu}. Too short a time to say how often.`)
    : T(`${tall} starter ${sjelden ? 'i døgnet' : 'i timen'} (${x.starter} på ${vindu})${x.snitt_pa_s ? `, i snitt ${min(x.snitt_pa_s)} på om gangen` : ''}${x.dom === 'mange' ? '. Det er mange.' : x.dom === 'noen' ? '. Verdt å følge med på.' : '.'}`,
        `${tall} starts ${sjelden ? 'a day' : 'an hour'} (${x.starter} in ${vindu})${x.snitt_pa_s ? `, ${min(x.snitt_pa_s)} on at a time on average` : ''}${x.dom === 'mange' ? '. That is a lot.' : x.dom === 'noen' ? '. Worth watching.' : '.'}`);
  const el = document.createElement('div');
  el.className = 'tl-note tl-syk' + (x.dom === 'mange' ? ' mange' : '');
  el.textContent = tekst;
  boks.querySelector('.tl-note')?.after(el);
}

function wireLogg(d) {
  const k = document.querySelector('#tlBody .tl-kilde'); if (k) k.onclick = () => selectPoint(k.dataset.o);
  const st = $('tlStor'); if (st) st.onclick = () => window.nabeKurver.aapne();
  const c = $('tlCsv'); if (c) c.onclick = () => eksporterLogg(d);
  const n = $('tlNy'); if (n) n.onclick = () => {
    S.tlData = null;
    S.tlHentet = null;
    const p = S.pointIndex.get(S.selected);
    if (p) hentTrendlogg(p);
  };
}

/* A log as it is read: what it follows, the curve with its span and its limits, and the readings under their day, newest first. */
function tlInnhold(d) {
  const recs = d.records || [], lokal = SPRAAK === 'en' ? 'en-GB' : 'nb-NO';
  if (!recs.length) {
    return `<div class="tl-note">${esc(d.error || T('Loggen er tom', 'The log is empty'))}</div>
      <button class="btn" id="tlNy">${T('Prøv igjen', 'Try again')}</button>`;
  }
  const naar = (r) => new Date(String(r.ts).replace(' ', 'T')), kl = (t) => t.toLocaleTimeString(lokal, {hour: '2-digit', minute: '2-digit'});
  const dag = (t) => { const n = new Date(), i = new Date(n - 864e5); return t.toDateString() === n.toDateString() ? T('i dag', 'today') : t.toDateString() === i.toDateString() ? T('i går', 'yesterday') : t.toLocaleDateString(lokal, {weekday: 'long', day: 'numeric', month: 'long'}); };
  // A line without a value says that the log was stopped or the power gone, and is not a reading of 0.
  const tallI = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
  const nums = recs.map(r => tallI(r.value)).filter(v => Number.isFinite(v)), avPa = erAvPa(nums);
  // One number of decimals down the whole list, or the column wavers: what the readings have, and never more than two.
  const des = Math.min(/^(°C|K)$/.test(d.unit || '') ? 1 : 2, Math.max(0, ...nums.slice(-60).map((n) => (String(Math.round(n * 100) / 100).split('.')[1] || '').length)));
  const ord = (v) => { if (v === null || v === undefined || v === '') return '–'; const n = Number(v); if (!Number.isFinite(n)) return String(v);
    const st = d.kilde && Array.isArray(d.kilde.state_text) ? d.kilde.state_text[/^binary/.test(d.kilde.objid) ? n : n - 1] : ''; return st || (avPa ? (n ? T('på', 'on') : T('av', 'off')) : visTall(n, des)); };
  let graf = '';
  if (nums.length >= 2) {
    const w = 300, h = 84, [min, max] = minMaks(nums), flat = max === min, span = max - min, f = kurveFarger({unit: d.unit}, max, min);
    const line = kurvePunkter(nums.map((v, i) => [(i / (nums.length - 1)) * w, flat ? h / 2 : h - 4 - ((v - min) / span) * (h - 10)]), avPa);
    S.tlPunkter = recs.filter(r => Number.isFinite(tallI(r.value)));
    const t0 = naar(S.tlPunkter[0]), t1 = naar(S.tlPunkter[S.tlPunkter.length - 1]);
    graf = `<svg class="trend tl-graf" data-kilde="logg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${kurveDefs('tlg', f, 5, h - 3)}
        <polygon points="0,${h} ${line} ${w},${h}" fill="url(#tlgf)"/>
        <polyline pathLength="1" points="${line}" fill="none" stroke="${flat ? f[1] : 'url(#tlgs)'}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>
      </svg>
      <div class="trend-meta"><span>${esc(`${dag(t0)} ${kl(t0)}`)}</span><span>${esc(`${dag(t1)} ${kl(t1)}`)}</span></div>
      <div class="tl-tall">${avPa ? '' : flat ? `<span>${T('Uendret på', 'Unchanged at')} <b>${visTall(min)} ${esc(d.unit)}</b></span>`
        : `<span>${T('Lavest', 'Lowest')} <b>${visTall(min)} ${esc(d.unit)}</b></span><span>${T('Høyest', 'Highest')} <b>${visTall(max)} ${esc(d.unit)}</b></span><span>${T('Snitt', 'Mean')} <b>${visTall(nums.reduce((a, b) => a + b, 0) / nums.length)} ${esc(d.unit)}</b></span>`}</div>`;
  }
  // Newest first: the last thing that happened is the thing being asked about.
  let forrige = '';
  // What switches is told by its changes: the same word on every line says nothing.
  const vist = avPa ? recs.filter((r, i) => !i || String(r.value) !== String(recs[i - 1].value)) : recs;
  const rader = vist.slice(-60).reverse().map(r => {
    const t = naar(r), dd = isFinite(t) ? dag(t) : '', hode = dd && dd !== forrige ? `<tr class="tl-dag"><td colspan="2">${esc(dd)}</td></tr>` : ''; forrige = dd || forrige;
    return `${hode}<tr><td class="tl-t">${esc(isFinite(t) ? kl(t) : String(r.ts))}</td><td class="tl-v">${esc(ord(r.value))}${!avPa && d.unit ? ` <small>${esc(d.unit)}</small>` : ''}</td></tr>`;
  }).join('');
  return `<div class="tl-note">${d.kilde ? `${T('Følger', 'Follows')} <button type="button" class="tl-kilde" data-o="${esc(d.kilde.objid)}">${esc(d.kilde.navn)}</button>${d.kilde.tekst ? `, ${esc(d.kilde.tekst)}` : ''}. ` : ''}${T(`${recs.length} avlesninger`, `${recs.length} readings`)}${d.total_records > recs.length ? T(` av ${d.total_records}`, ` of ${d.total_records}`) : ''}.</div>
    ${d.delvis ? `<div class="tl-note">${T('Enheten sluttet å svare underveis, så bare en del av loggen er med.', 'The device stopped answering on the way, so only a part of the log is here.')}</div>` : ''}${graf}
    <div class="tl-foot"><button class="btn" id="tlNy">${T('Les på nytt', 'Read again')}</button>
      ${window.nabeKurver ? `<button class="btn" id="tlStor">${T('Se i Kurver', 'Open in Curves')}</button>` : ''}
      <button class="btn" id="tlCsv">${T('Lagre som CSV', 'Save as CSV')}</button></div>
    <div class="tl-scroll"><table class="tl-tab"><tbody>${rader}</tbody></table></div>`;
}

function eksporterLogg(d) {
  const l = d.records || [], lines = [[T('tidspunkt', 'time'), T('verdi', 'value'), T('enhet', 'unit'), T('objekt', 'object'), T('navn', 'name')].join(';')];
  l.forEach(r => lines.push([r.ts, filTall(r.value), d.unit || '', d.objid, d.name || ''].map(filCelle).join(';')));
  downloadText(lines.join('\r\n'), `trend_${d.objid.replace(/[^\w]+/g, '_')}_${dagNaa()}.csv`);
  toast(T(`${l.length} logglinjer lagret`, `${l.length} log lines saved`));
}

/* Filled area chart for the point being inspected — bigger than the
   watchlist sparkline, with min/max so a flat line is distinguishable
   from a line that simply has a tiny range. */
/* Geometrien for kurven, skilt ut fra HTML-en.

   Oppdateringa under trenger de samme tallene uten aa bygge markup, og to
   steder som regner ut det samme hver for seg kommer alltid til aa gli fra
   hverandre. */
/* C3 - settpunktet til punktet du ser paa, hvis det finnes.

   Navnestrukturen er fast: 360.003-RT401 er foelerne, 360.003-RT401-SP er
   settpunktet. Da kan kurva vise begge deler - maalt verdi mot det den skal
   vaere - i stedet for bare en linje du selv maa vurdere.

   Uten dette maa man aapne to punkter etter hverandre og huske det ene. */
function finnSettpunkt(p) {
  if (!p || !p.name || !S.pointIndex) return null;
  const sp = settpunktParFor(S.points.length === S.pointIndex.size ? S.points : [...S.pointIndex.values()]).get(p);
  return sp && typeof sp.value === 'number' && kanVaereSettpunkt(p, sp) ? sp : null;
}
/* The names say that the two belong together; the numbers must agree. 19 ppm is not a target for CO2, 500 degrees not for a
   duct, and a temperature of exactly 0.0 is an input with nothing on it, which is another fault than being off target. */
function kanVaereSettpunkt(p, sp) {
  const slag = (x) => { const u = String(x.units || '').toLowerCase(); return /celsius|kelvin|fahrenheit/.test(u) ? 't' : /parts-per-million|ppm/.test(u) ? 'c' : /pascal|\bbar\b/.test(u) ? 'p' : /percent/.test(u) ? '%' : ''; };
  const a = slag(p), b = slag(sp);
  if (a && b && a !== b) return false;
  if (a === 't') return p.value !== 0 && sp.value > -40 && sp.value < 130;
  if (a === 'c') return p.value > 0 && sp.value >= 300;
  return true;
}

/* Settpunktene heter ikke det samme overalt: X-SP, X_SP, X.SP, XSp, Akt_Sp.
   Sp/SP/SPT regnes bare som settpunkt naar det staar som siste ord, saa
   Spenning og Spjeld er aldri det. Gir navnet uten endelsen, ellers null.
   Brukes av kurva og av listen over avvik, saa de aldri glir fra hverandre. */
function erSettpunktNavn(navn) {
  const n = String(navn || '').trim();
  let m = /^(.+?)[-_.\s]SPT?$/i.exec(n);
  if (m) return m[1];
  // XSp, AktSp: Sp som eget ord. AktSP og RT401SP: SP etter liten bokstav eller tall,
  // ellers ville ASP og WASP vaert settpunkt.
  m = /^(.+)(Sp|Spt)$/.exec(n) || /^(.+[a-zæøå0-9])(SPT?)$/.exec(n);
  return m ? m[1] : null;
}
const _spNorm = s => String(s || '').toLowerCase().replace(/[^a-z0-9æøå]/g, '');
/* The setpoint it works after right now goes by names of its own: RT_WSP, RT01_SPK, JV401.SpAkt. It stands before the one somebody has set,
   which is what a room is to have by day and not what it is held at. The drawings read it the same way. */
const ARBEIDS_SP = /^(.+?)[-_.\s](?:W[-_]?SPT?\d?|SPK|SP[-_]?AKT|SP[-_]?ARB)$/i;
// RT01_SPN, RT_SP_ADJ and JV401.SpLav are settings, and never what the setpoint is for.
const erInnstillingsnavn = (n) => String(n).trim().split(/[-_.\s]+/).slice(-2).some(x => /^W?SP([NKDXT]|\d+)?$/i.test(x) || /^Sp[A-ZÆØÅ]/.test(x));
const MAALT_HALE = /[-_.\s](?:PV|MV\d?|KV|AI|VERDI|VALUE|TEMP)$/i;

/* Maalt verdi -> settpunkt, for punktene til en enhet. Ett treff eller ingen:
   to punkter som passer like godt hoppes over, det er bedre enn aa gjette.
   Foerst nøyaktig samme navn, saa (for AktSp mot AktTemp) et punkt som
   begynner likt og har samme enhet, hvis det bare er ett. */
/* Kept with the list it was worked out from, and with nothing else. It used to be kept by how many points there were and what the first
   and the last were called, and room controllers are made alike by the dozen: then the setpoints of one were shown under the name of the next. */
const _spCache = new WeakMap();
function settpunktParFor(liste) {
  const kjent = _spCache.get(liste), siste = liste[liste.length - 1];
  if (kjent && kjent.n === liste.length && kjent.forste === liste[0] && kjent.siste === siste) return kjent.par;
  const par = new Map(), sps = [], arb = [], mal = new Map(), alle = [], legg = (k, q) => { if (!mal.has(k)) mal.set(k, []); mal.get(k).push(q); };
  for (const q of liste) {
    if (!q || !q.name) continue;
    const n = String(q.name).trim(), a = ARBEIDS_SP.exec(n), b = a ? a[1] : erSettpunktNavn(n);
    if (b) { (a ? arb : sps).push([q, _spNorm(b)]); continue; }
    if (erInnstillingsnavn(n)) continue;
    alle.push(q); legg(_spNorm(n), q);
    if (MAALT_HALE.test(n)) legg(_spNorm(n.replace(MAALT_HALE, '')), q);
  }
  // A working setpoint of exactly nothing is one that is not in use.
  for (const [sp, b] of [...arb.filter(([q]) => q.value !== 0), ...sps]) {
    if (!b) continue;
    let kand = mal.get(b) || [];
    if (kand.length > 1) kand = kand.filter(q => q.units === sp.units);
    if (!kand.length && b.length >= 2) kand = alle.filter(q => _spNorm(q.name).startsWith(b) && q.units === sp.units);
    if (kand.length === 1 && !par.has(kand[0])) par.set(kand[0], sp);
  }
  _spCache.set(liste, {n: liste.length, forste: liste[0], siste, par});
  return par;
}

/* Alle leste enheter paa en gang, sortert etter relativt avvik (avvik delt paa
   settpunktet, minst 1) slik at grader, Pa og prosent kan staa i samme liste. */
function settpunktAvvik(cache) {
  const ut = [];
  for (const [ip, liste] of Object.entries(cache || {})) {
    if (!Array.isArray(liste)) continue;
    for (const [p, sp] of settpunktParFor(liste)) {
      if (typeof p.value !== 'number' || typeof sp.value !== 'number' || p.unread || sp.unread || !kanVaereSettpunkt(p, sp)) continue;
      // Nobody asks for exactly nothing: a setpoint of 0 is one that is not in use, and a room at 20 degrees is not 2044 % off.
      if (sp.value === 0) continue;
      const avvik = p.value - sp.value;
      // CO2 is held under a limit, not at a target: 420 ppm against a 700 ppm limit is
      // as it should be. Only a reading above the limit is a deviation.
      if (avvik <= 0 && /parts-per-million/.test(String(sp.units || p.units || ''))) continue;
      ut.push({ip, p, sp, avvik, rel: Math.abs(avvik) / Math.max(Math.abs(sp.value), 1)});
    }
  }
  return ut.sort((a, b) => b.rel - a.rel);
}

/* A curve has the colour of what it measures: a temperature the one its pipe has in the drawing, anything else is ink. */
function kurveFarger(p, hoy, lav) {
  const t = /celsius/i.test(p.units || '') || (p.unit_symbol || p.unit) === '°C';
  return t && window.nabeBygget ? [0, .5, 1].map(k => nabeBygget.strek(hoy + (lav - hoy) * k)) : ['var(--live)', 'var(--live)', 'var(--live)'];
}
/* The gradients behind a curve: the line follows the value from the highest to the lowest, the surface under it fades out. */
const kurveDefs = (id, f, y0, y1) => `<defs><linearGradient id="${id}s" gradientUnits="userSpaceOnUse" x1="0" y1="${y0}" x2="0" y2="${y1}">${f.map((c, i) => `<stop offset="${i / 2}" stop-color="${c}"/>`).join('')}</linearGradient>
  <linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${f[0]}" stop-opacity=".34"/><stop offset="1" stop-color="${f[2]}" stop-opacity="0"/></linearGradient></defs>`;
/* ------------------------------------------------------- read-only + log */
/* The lock on writing is the server's, and may have been set before this page was opened, or from another window or the phone.
   It comes along with the status, so the page never offers to write what would be refused. */
function settLesemodus(paa) {
  if (paa === undefined || !!paa === S.readOnly) return;
  S.readOnly = !!paa;
  syncMenuStates(); renderSelBar();
  if (S.selected) renderInspector();
}
async function refreshReadOnly() {
  try {
    const d = await (await fetch('/api/readonly')).json();
    S.readOnly = !!d.enabled;
  } catch { /* no answer is not a yes: it stays as it was */ }
  syncMenuStates();
  if (S.selected) renderInspector();
}

function roNotice() {
  return `<div class="wf ro-boks"><p>${T('Lesemodus er på, så ingenting kan skrives til anlegget.', 'Read-only is on, so nothing can be written to the plant.')}</p>`
       + `<button type="button" class="btn" onclick="$('roBtn').click()">${T('Slå av lesemodus', 'Turn off read-only')}</button></div>`;
}

/* The write log as a NABE dialog: newest first, grouped by day, what was
   written where, and whether it took. A release closes the write it
   belongs to, so what is still standing reads at a glance. Escape and a
   click outside close it, like every other dialog here. */
// What stands in the write log is what was sent. This is the same as the point itself would say it.
const loggVerdi = (p, v) => (v === null || v === undefined ? null : /^binary/.test(p.type) ? (/^(1|active|true)$/i.test(String(v)) ? 'active' : 'inactive') : typeof v === 'number' ? v : lesTall(v));
/* Before and after, in the words of the point: for the log, for the visit report and for whoever asks. */
const skrevetOrd = (e, v) => { if (v === null || v === undefined) return '–'; const p = (S.cache[e.address] || []).find((x) => x.objid === e.objid), n = typeof v === 'number' ? v : lesTall(v); return p ? verdiOrd({...p, value: /^binary/.test(p.type) ? (/^(1|active|true)$/i.test(String(v)) ? 'active' : 'inactive') : Number.isFinite(n) ? n : v, unread: false}) : typeof v === 'number' ? visTall(v) : String(v); };
async function showWriteLog() {
  const d = await apiSvar('/api/writelog'); if (d.status !== 'done') { toast(d.error || T('Fikk ikke lest loggen', 'Could not read the log'), true); return; }
  const rader = (d.entries || []).slice().sort((x, y) => y.ts - x.ts);
  if (!rader.length) { toast(T('Ingen skrivinger logget', 'No writes logged')); return; }
  const lokal = SPRAAK === 'en' ? 'en-GB' : 'nb-NO';
  const navn = (ip) => enhNavn(S.devices.find(x => x.address === ip));
  const pkt = (ip, oid) => (S.cache[ip] || []).find(x => x.objid === oid), punkt = (ip, oid) => (pkt(ip, oid) || {}).name || '';
  const dager = new Map();
  for (const e of rader) {
    const dag0 = new Date(e.ts * 1000).toLocaleDateString(lokal, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}), dag = dag0.charAt(0).toUpperCase() + dag0.slice(1);
    if (!dager.has(dag)) dager.set(dag, []);
    dager.get(dag).push(e);
  }
  const hva = (e) => e.action === 'auto-release' ? T('auto-frigi', 'auto-release')
    : e.action === 'release' ? T('frigi', 'release') : e.action === 'forget' ? T('av lista', 'off the list') : e.varig ? T('satt fast', 'set for good') : T('skriv', 'write');
  const rad = (e) => {
    const ok = e.status === 'done';
    const pn = punkt(e.address, e.objid);
    return `<div class="wl-rad${ok ? '' : ' feil'}">
      <span class="wl-tid">${new Date(e.ts * 1000).toLocaleTimeString(lokal, {hour: '2-digit', minute: '2-digit'})}</span>
      <span class="wl-hva ${e.action === 'write' ? 'skriv' : 'frigi'}">${esc(hva(e))}</span>
      <span class="wl-pkt" title="${esc(adrVis(e.objid))}">${esc(pn || adrVis(e.objid))}<small>${esc(navn(e.address) || adrVis(e.address))}</small></span>
      <span class="wl-pri">pri ${esc(String(e.priority ?? '–'))}</span>
      <span class="wl-ver">${e.action === 'write' ? `${esc(skrevetOrd(e, e.before))} <i>→</i> <b>${esc(skrevetOrd(e, e.value))}</b>` : ''}</span>
      <span class="wl-st" title="${esc(e.error || '')}">${ok ? '' : esc(T('feilet', 'failed'))}</span>
    </div>`;
  };
  let lag = $('wlOverlay');
  if (!lag) {
    lag = document.createElement('div');
    lag.id = 'wlOverlay';
    lag.className = 'gs-overlay';
    lag.setAttribute('role', 'dialog');
    lag.setAttribute('aria-modal', 'true');
    document.body.appendChild(lag);
    lag.addEventListener('click', (e) => { if (e.target === lag || e.target.closest('.gs-close')) lag.hidden = true; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lag.hidden) { lag.hidden = true; e.stopPropagation(); } }, true);
  }
  const skrevet = rader.filter(e => e.action === 'write' && e.status === 'done').length;
  const feilet = rader.filter(e => e.status !== 'done').length;
  lag.innerHTML = `<div class="gs-modal wl-modal">
      <div class="gs-head">
        <span class="wl-tittel">${T('Skrivelogg', 'Write log')}</span>
        <span class="gs-meta wl-tall">${T(`${skrevet} skrivinger`, `${skrevet} writes`)}${feilet ? `, <b class="wl-feiltall">${T(`${feilet} feilet`, `${feilet} failed`)}</b>` : ''}</span>
        <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button>
      </div>
      <div class="wl-liste">${[...dager].map(([dag, liste]) => `<div class="wl-dag">${esc(dag)}</div>${liste.map(rad).join('')}`).join('')}</div>
    </div>`;
  lag.hidden = false;
}

/* Where the controller has the words for on and off the wrong way round, the number goes with the word: «Av (1)» is what switches it on. */
const snuddTall = (p, v) => (window.nabeTolk.snudd(p) ? ` (${/^(1|active|true)$/i.test(String(v)) ? 1 : 0})` : '');
function writeForm(p, d) {
  const valg = (v, navn) => `<option value="${esc(String(v))}" data-navn="${esc(navn)}"${String(p.value) === String(v) ? ' selected' : ''}>${esc(navn)}${snuddTall(p, v)}</option>`;
  let input;
  if (Array.isArray(d['state-text'])) input = `<select id="wVal" class="field">${d['state-text'].map((t, i) => `<option value="${i + 1}" data-navn="${esc(t)}"${p.value === i + 1 ? ' selected' : ''}>${i + 1}, ${esc(t)}</option>`).join('')}</select>`;
  else if (p.type === 'binary-lighting-output') input = `<select id="wVal" class="field">${['on', 'off'].map((v) => valg(v, window.nabeTolk.ordVerdi({...p, value: v}))).join('')}</select>`;
  else if (p.type === 'characterstring-value') input = `<input id="wVal" class="field" autocomplete="off" maxlength="200" aria-label="${T('Ny tekst', 'New text')}" placeholder="${T('Ny tekst', 'New text')}">`;
  else if (p.type.startsWith('binary')) { const ord = (v) => window.nabeTolk.ordVerdi({...p, value: v}).replace(/^./, (s) => s.toUpperCase()); input = `<select id="wVal" class="field">${valg('active', d['active-text'] || ord('active') || T('På', 'On'))}${valg('inactive', d['inactive-text'] || ord('inactive') || T('Av', 'Off'))}</select>`; }
  else input = `<span class="wf-tall"><input id="wVal" class="field" inputmode="decimal" autocomplete="off" aria-label="${T('Ny verdi', 'New value')}" placeholder="${T('Ny verdi', 'New value')}">${p.unit_symbol ? `<i>${esc(p.unit_symbol)}</i>` : ''}</span>`;
  // The form is drawn anew whenever something about the point has been read. What you have chosen in it stands.
  const staar = document.querySelector('#inspector .wf'), rort = !!staar && staar.dataset.o === p.objid && staar.dataset.rort === '1' && !!staar.querySelector('.wf-to');
  const uten = utenPri(d), fast = !uten && (rort ? staar.querySelector('.wf-to').dataset.fast === '1' : skrivesFast(p));
  return `<div class="wf" data-o="${esc(p.objid)}"${rort ? ' data-rort="1"' : ''}>
      ${input}
      ${uten ? '' : `<div class="seg wf-maate" role="group" aria-label="${T('Hvor lenge', 'For how long')}"><button type="button" data-fast="0" aria-pressed="${!fast}">${T('Overstyr en stund', 'Override for a while')}</button><button type="button" data-fast="1" aria-pressed="${fast}">${T('Sett fast', 'Set for good')}</button></div>
      <div class="wf-to" data-fast="${fast ? 1 : 0}">
        <label><span>${T('Prioritet', 'Priority')}</span><select id="wPri" class="field">
          ${[...Array(16)].map((_, i) => `<option value="${i + 1}"${i + 1 === (fast ? 16 : 8) ? ' selected' : ''}>${i + 1}${PRI_NAVN[i + 1] ? `, ${esc(T(PRI_NAVN[i + 1][0], PRI_NAVN[i + 1][1]))}` : ''}</option>`).join('')}
        </select></label>
        <label class="wf-slipp"><span>${T('Slippes', 'Released')}</span><select id="wAuto" class="field">
          ${[[5, '5 min'], [15, '15 min'], [30, '30 min'], [60, T('1 time', '1 hour')]].map(([v, t]) => `<option value="${v}"${v === 15 ? ' selected' : ''}>${T('etter ', 'after ')}${t}</option>`).join('')}
          <option value="">${T('når du frigir', 'when you release it')}</option>
        </select></label>
      </div>`}
      <div class="wf-row">
        <button id="wSend" class="btn primary">${T('Skriv', 'Write')}</button>
        ${uten ? '' : `<button id="wRel" class="btn">${T('Frigi', 'Release')}</button>`}
      </div>
      <p class="wf-hint" id="wHint"></p>
    </div>`;
}

/* Who holds the point, read of its sixteen priorities: the first that has something in it. */
const utenPri = (d) => !!(d && d._uten && d._uten.includes('priority-array'));
const priTabell = (d) => (d && Array.isArray(d['priority-array']) && d['priority-array'].length ? d['priority-array'] : null);
const priHar = (pa, n) => pa[n - 1] !== null && pa[n - 1] !== undefined;
const priVerdi = (p, v) => (/^binary/.test((p && p.type) || '') ? (v === 1 || v === true || v === 'active' ? 'active' : 'inactive') : v);
const priOrd = (p, d, v) => { const t = d && d['state-text']; return Array.isArray(t) && t[v - 1] ? t[v - 1] : p && p.type ? verdiOrd({...p, value: priVerdi(p, v), status: [], unread: false, reliability: null}).replace(/(\d) (?=\S+$)/, '$1\u00a0') : typeof v === 'number' ? propTall(v) : String(v); };
/* What takes over when `pri` is let go of: the next one that has something, or the value the point falls back to. */
function etterFrigi(p, d, pri) {
  const pa = priTabell(d); if (!pa) return null;
  for (let n = 1; n <= pa.length; n++) if (n !== pri && priHar(pa, n)) { const v = priOrd(p, d, pa[n - 1]); return {v, tekst: T(`${v} fra prioritet ${n}`, `${v} from priority ${n}`), hvem: T(`Prioritet ${n} tar over`, `Priority ${n} takes over`)}; }
  const rd = d['relinquish-default']; if (rd === null || rd === undefined || rd === '') return null;
  const v = priOrd(p, d, rd); return {v, tekst: T(`grunnverdien, ${v}`, `the default, ${v}`), hvem: T('Ingen andre holder punktet, og det går til grunnverdien', 'Nobody else holds the point, and it goes to its default')};
}
/* What will happen to the point, in the middle of a test: does it take effect at all, what does it replace, and what does it go back to. */
function skrivHint(d, pri, p, fast) {
  if (utenPri(d)) return T('Punktet har ingen prioriteter. Verdien står til programmet eller noen andre skriver over den.', 'The point has no priorities. The value stays until the program or somebody else writes over it.');
  const pa = priTabell(d); if (!pa && !fast) return '';
  if (fast) {
    const n = pa ? pa.findIndex((v) => v !== null && v !== undefined) + 1 : 0, min = n && n < pri && (d._mine || []).some((q) => q.pri === n);
    if (min) return T(`Verdien blir stående. Din egen overstyring på prioritet ${n} slippes samtidig.`, `The value stays. Your own override at priority ${n} is released with it.`);
    if (n && n < pri) return T(`Prioritet ${n} holder punktet på ${priOrd(p, d, pa[n - 1])}. Det du setter, gjelder først når den er sluppet.`, `Priority ${n} holds the point at ${priOrd(p, d, pa[n - 1])}. What you set applies once that is released.`);
    return T('Verdien blir stående. Du trenger ikke frigi, og NABE minner deg ikke på den.', 'The value stays. There is nothing to release, and NABE does not remind you of it.');
  }
  for (let n = 1; n < pri; n++) if (priHar(pa, n)) return T(`Prioritet ${n} holder punktet på ${priOrd(p, d, pa[n - 1])}. Det du skriver på ${pri}, virker ikke før den er sluppet.`, `Priority ${n} holds the point at ${priOrd(p, d, pa[n - 1])}. What you write at ${pri} has no effect until that is released.`);
  const til = etterFrigi(p, d, pri), slutt = til ? T(`Når du frigir, gjelder ${til.tekst}.`, `When you release it, ${til.tekst} applies.`) : T('Når du frigir, bestemmer anlegget igjen.', 'When you release it, the plant decides again.');
  return priHar(pa, pri) ? T(`Prioritet ${pri} holder punktet på ${priOrd(p, d, pa[pri - 1])}. ${slutt}`, `Priority ${pri} holds the point at ${priOrd(p, d, pa[pri - 1])}. ${slutt}`) : slutt;
}
/* The point says something else than the one who holds it wrote. */
function holderUenig(p, d) {
  const pa = priTabell(d); if (!pa || !p || p.unread || p.value === null || p.value === undefined) return 0;
  const n = pa.findIndex((v) => v !== null && v !== undefined) + 1, v = priVerdi(p, n ? pa[n - 1] : d['relinquish-default']); if (v === null || v === undefined) return 0;
  return (typeof v === 'number' && typeof p.value === 'number' ? Math.abs(v - p.value) > Math.max(.011, Math.abs(v) * 1e-4) : String(v) !== String(p.value)) ? n || 17 : 0;
}

/* The one way to write, whoever asks for it: the form in the panel or the row in the table. What it says now, what it will say and for how long stand in the
   question, and afterwards everything about the point is read again. */
async function skrivPunkt(p, {raa = '', pri = null, autoMin = null, release = false, felt = null, varig = false, velg = false, paa = null} = {}) {
  const adr = S.activeDev && S.activeDev.address, instans = instansFor(adr); if (!adr) return;
  // The form was made for a point on one device. With another one open by now, the same number is another thing.
  if (paa && paa !== adr) { toast(T('En annen enhet er åpnet. Ingenting er skrevet.', 'Another device was opened. Nothing was written.'), true); return; }
  if (release || pri === null || varig) autoMin = null;
  let value = null, nyTxt = raa;
  if (!release) {
    value = raa;
    if (/^(analog|multi-state|integer|large-analog|positive-integer|lighting-output)/.test(p.type)) {
      value = lesTall(raa);
      if (isNaN(value) || (p.type.startsWith('multi-state') && !Number.isInteger(value))) {
        toast(T(`«${raa}» er ikke et tall`, `“${raa}” is not a number`), true);
        if (felt) { felt.classList.remove('rist'); void felt.offsetWidth; felt.classList.add('rist'); felt.focus(); }
        return;
      }
      if (p.type.startsWith('analog')) nyTxt = visTall(value, (String(value).split('.')[1] || '').length);
      if (/^(integer|positive-integer)/.test(p.type) && (!Number.isInteger(value) || (p.type.startsWith('positive') && value < 0))) {
        toast(T(p.type.startsWith('positive') ? 'Dette punktet tar bare hele tall fra null og opp' : 'Dette punktet tar bare hele tall', p.type.startsWith('positive') ? 'This point only takes whole numbers from zero and up' : 'This point only takes whole numbers'), true);
        if (felt) felt.focus(); return;
      }
    } else if (!/^(binary|characterstring)/.test(p.type) && !isNaN(lesTall(raa))) value = lesTall(raa);
    // A state is written by its number and read by its name: the name is what stands in the question.
    if (/^(binary|multi-state)/.test(p.type)) nyTxt = verdiOrd({...p, value: p.type === 'binary-lighting-output' ? raa : p.type.startsWith('binary') ? (/^(1|active|true)$/i.test(raa) ? 'active' : 'inactive') : Number(value), unread: false}) + (p.type.startsWith('binary') ? snuddTall(p, raa) : '');
  }
  const d = S.selected === p.objid ? S.detail : null, naa = /^(binary|multi-state)/.test(p.type) ? verdiOrd(p) : fmtVal(p.value).t, enhet = String(p.unit_symbol || '').trim(), NL = String.fromCharCode(10);
  const priTxt = pri === null ? T('uten prioritet', 'no priority') : T('prioritet ' + pri, 'priority ' + pri), advarsel = T('Dette endrer et anlegg i drift.', 'This changes a plant in operation.');
  const kort = {art: release ? 'frigi' : 'skriv', navn: p.name || p.objid, adresse: adr, naa, ny: nyTxt, enhet, prio: pri, auto: autoMin, etter: release ? etterFrigi(p, d, pri) : null, virker: !release && pri ? hvemHolder(p, d, pri) : '', advarsel};
  const fastTittel = T('Setter verdien fast', 'Setting the value for good'), fastTekst = (n) => skrivHint(d, n, p, true);
  if (varig && !release) kort.varig = fastTekst(pri || 16);
  // From the row nobody has said for how long. It is asked here, and the answer is part of what is held in.
  if (velg) {
    kort.maater = [{navn: T(`I ${autoMin} minutter`, `For ${autoMin} minutes`), tittel: T('Overstyrer en stund', 'Overriding for a while'), tekst: [T(`Prioritet ${pri}. Slippes av seg selv ${window.nabeTolk.klokka(Date.now() + autoMin * 60000)}.`, `Priority ${pri}. Released by itself ${window.nabeTolk.klokka(Date.now() + autoMin * 60000)}.`), kort.virker && kort.virker + '.'].filter(Boolean).join(' ')},
      {navn: T('Fast', 'For good'), tittel: fastTittel, tekst: fastTekst(16)}];
    kort.valgt = skrivesFast(p) ? 1 : 0;
  }
  const msg = [release ? T('Frigi ' + priTxt, 'Release ' + priTxt) : T('Skriv verdi, ' + priTxt, 'Write value, ' + priTxt), (p.name || p.objid) + NL + adr, T('Nå: ', 'Now: ') + naa + (release ? '' : NL + T('Ny: ', 'New: ') + nyTxt + (enhet ? ' ' + enhet : '')), advarsel].join(NL + NL);
  if (!await nabeBekreft(msg, {kort, tittel: release ? T('Frigir ' + priTxt, 'Releasing ' + priTxt) : velg ? kort.maater[kort.valgt].tittel : varig ? fastTittel : T('Skriver til anlegget', 'Writing to the plant')})) return;
  if (velg && kort.valgt === 1) { varig = true; pri = null; autoMin = null; }
  if (!release && !utenPri(d) && !/-output$/.test(p.type)) savePrefs({skrivFast: varig});
  const r = await api('/api/write', {address: adr, instans, objid: p.objid, value, priority: pri, release, auto_release_min: autoMin, varig: varig && !release});
  if (r.status !== 'done') { toast(r.error || T('Skriving feilet', 'The write failed'), true); if (r.uvisst) { if (typeof hentMine === 'function') hentMine(); if (staarPaa(adr)) refreshOne(p.objid); } return; }
  if (typeof hentMine === 'function') hentMine();
  toast(varig ? T(`Satt til ${nyTxt}${enhet ? ' ' + enhet : ''}. Den blir stående`, `Set to ${nyTxt}${enhet ? ' ' + enhet : ''}. It stays`) : release ? (pri === null ? T('Frigitt', 'Released') : T(`Prioritet ${pri} er frigitt`, `Priority ${pri} is released`))
    : r.auto_release_min ? T(`Skrevet. Slippes ${window.nabeTolk.klokka(Date.now() + r.auto_release_min * 60000)}`, `Written. Released ${window.nabeTolk.klokka(Date.now() + r.auto_release_min * 60000)}`) : T('Skrevet', 'Written'));
  if (!S.activeDev || S.activeDev.address !== adr) return;
  skriveEffekt(p.objid);
  if (varig) window.nabeTing.voktSatt(p, value, adr);
  await refreshOne(p.objid); if (!staarPaa(adr)) return;
  friskDetalj(p.objid); window.nabeTing.skrev(p);
}
const hvemHolder = (p, d, pri) => { const pa = priTabell(d); if (pa) for (let n = 1; n < pri; n++) if (priHar(pa, n)) return T(`Prioritet ${n} holder punktet på ${priOrd(p, d, pa[n - 1])}, så dette virker ikke før den er sluppet`, `Priority ${n} holds the point at ${priOrd(p, d, pa[n - 1])}, so this has no effect until that is released`); return ''; };

function wireWriteForm(p, d) {
  d = d || {};
  const knapp = $('wSend'), felt = $('wVal'), pri = $('wPri'), auto = $('wAuto'), slipp = $('wRel'), hint = $('wHint'); if (!knapp || !felt) return;
  const to = knapp.closest('.wf').querySelector('.wf-to'), erFast = () => !to || to.dataset.fast === '1';
  const standard = () => { if (to && to._for !== to.dataset.fast) { pri.value = erFast() ? '16' : '8'; to._for = to.dataset.fast; } }; standard();
  const valgt = () => (pri && pri.value !== '' ? parseInt(pri.value, 10) : null);
  // The lowest priority is what a plain write is, and a device that has never heard of priorities understands it too.
  const paa = S.activeDev && S.activeDev.address, send = (release) => skrivPunkt(p, {paa, raa: String(felt.value ?? '').trim(), pri: release && slipp.dataset.pri ? +slipp.dataset.pri : !release && erFast() && valgt() === 16 ? null : valgt(), autoMin: (auto && parseFloat(auto.value)) || null, release, felt, varig: !release && erFast()});
  knapp.onclick = () => send(false);
  if (slipp) slipp.onclick = () => send(true);
  /* The button is quiet until there is something to write, and then says exactly what it will do: the value and the priority, read once more on
     the thing you press. A select (binary, multi-state) always has a value. */
  const synk = () => {
    const v = String(felt.value ?? '').trim(), n = valgt(), pa = priTabell(d), fast = erFast();
    const vis = felt.tagName === 'SELECT' ? (felt.selectedOptions[0]?.dataset.navn || v).trim() : v + (p.unit_symbol ? ' ' + p.unit_symbol : '');
    knapp.disabled = !v;
    knapp.classList.toggle('primary', !!v);
    knapp.textContent = v && fast ? (n === null || n === 16 ? T(`Sett til ${vis}`, `Set to ${vis}`) : T(`Sett til ${vis} på prioritet ${n}`, `Set to ${vis} at priority ${n}`)) : v ? (n === null ? T(`Skriv ${vis}`, `Write ${vis}`) : T(`Skriv ${vis} på prioritet ${n}`, `Write ${vis} at priority ${n}`)) : fast && to ? T('Sett', 'Set') : T('Skriv', 'Write');
    // Without a priority nothing is held, and there is nothing to let go of. So it is where nobody has written.
    /* What is set for good is not let go of, but something stronger can be in its way, and that can be. */
    const holder = fast && pa ? pa.findIndex((x) => x !== null && x !== undefined) + 1 : 0;
    if (slipp) {
      slipp.hidden = fast && !(holder && holder < 16); slipp.disabled = fast ? false : n === null || !!(pa && !priHar(pa, n)); slipp.dataset.pri = fast && holder ? holder : '';
      slipp.textContent = fast && holder ? T(`Frigi prioritet ${holder}`, `Release priority ${holder}`) : T('Frigi', 'Release');
    }
    if (hint) hint.textContent = skrivHint(d, n, p, fast && !!to);
  };
  felt.oninput = felt.onchange = synk; if (pri) pri.onchange = synk;
  knapp.closest('.wf').querySelectorAll('.wf-maate [data-fast]').forEach((b) => b.onclick = () => {
    const f = b.dataset.fast; if (to.dataset.fast === f) return; to.dataset.fast = f; to.closest('.wf').dataset.rort = '1'; standard();
    for (const x of b.parentElement.children) x.setAttribute('aria-pressed', String(x === b)); synk();
  });
  if (felt.tagName === 'INPUT') felt.onkeydown = (e) => { if (e.key === 'Enter' && !knapp.disabled) { e.preventDefault(); send(false); } };
  synk();
}

async function refreshOne(objid) {
  if (!S.activeDev) return;
  const adr = S.activeDev.address, d = await api('/api/poll', {targets: {[adr]: [objid]}});
  const v = d.values && d.values[adr];
  if (v && objid in v && S.activeDev && S.activeDev.address === adr) {
    const p = S.pointIndex.get(objid);
    if (p) {
      p.value = v[objid]; p._t = Date.now(); renderPoints(); renderInspector();
      bekreftEffekt(objid);
    }
  }
}

/* --------------------------------------------------------------- watchlist */
/* Sender navnet paa punktet fra raden sin til overvaakingslista.

   Maalet maales foer flyginga starter: lista kan vaere tom, og da er det
   overskrifta som er stedet punktet skal havne. */
function festFly(objid, navn) {
  if (bevegelseAv()) return;
  const fra = document.querySelector(`tr[data-o="${CSS.escape(objid)}"]`);
  const lag = document.getElementById('festlag');
  const maal = document.getElementById('watchList');
  if (!fra || !lag || !maal) return;

  const a = fra.getBoundingClientRect();
  const b = maal.getBoundingClientRect();
  if (!a.width || !b.width) return;

  const el = document.createElement('div');
  el.className = 'fest-fly';
  el.textContent = navn;
  el.style.left = Math.round(a.left + 26) + 'px';
  el.style.top = Math.round(a.top + 2) + 'px';
  lag.appendChild(el);

  // Maales etter innsetting - bredden er ukjent foer teksten er i dokumentet.
  const e = el.getBoundingClientRect();
  const dx = (b.left + Math.min(b.width / 2, 90)) - e.left;
  const dy = (b.top + 10) - e.top;
  const avstand = Math.hypot(dx, dy);
  el.style.setProperty('--dx', Math.round(dx) + 'px');
  el.style.setProperty('--dy', Math.round(dy) + 'px');
  // Lengre vei tar lengre tid; ellers ser korte hopp ut som de somler.
  el.style.setProperty('--flytid', Math.round(360 + Math.min(avstand, 900) * 0.32) + 'ms');

  el.addEventListener('animationend', () => {
    el.remove();
    slaaPaaNytt(maal, 'mottok', 760);
  }, {once: true});
}

function togglePin(objid) {
  if (!S.activeDev) return;
  const ip = S.activeDev.address;
  const i = S.watch.findIndex(w => w.ip === ip && w.objid === objid);
  if (i >= 0) S.watch.splice(i, 1);
  else {
    const p = S.pointIndex.get(objid);
    S.watch.push({ip, inst: instansFor(ip), objid, name: p.name || objid, unit: p.unit_symbol || '', hist: [], value: p.value});
    festFly(objid, p.name || objid);
  }
  renderPoints(); renderWatch();
}

/* Every curve in NABE is drawn through here. Rounded with a monotone cubic, which passes through the readings
   and never swings above or below them, so no peak is shown that was not measured. More readings than there is room
   to tell apart are averaged in groups first; the numbers beside and under the pointer are always the readings.
   An on/off signal keeps its square steps: there is nothing between off and on. Returns a points string. */
function kurvePunkter(xy, trapp) {
  const tekst = (l) => l.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  if (trapp) {
    const ut = [xy[0]];
    for (let i = 1; i < xy.length; i++) {
      if (xy[i][1] !== xy[i - 1][1]) ut.push([Math.max(xy[i - 1][0] + 0.1, xy[i][0] - 0.3), xy[i - 1][1]]);
      ut.push(xy[i]);
    }
    return tekst(ut);
  }
  let p = xy;
  const MAKS = 90;
  if (p.length > MAKS) {
    const n = p.length - 2, b = MAKS - 2;
    p = [xy[0]];
    for (let i = 0; i < b; i++) {
      const bit = xy.slice(1 + Math.floor(i * n / b), 1 + Math.floor((i + 1) * n / b));
      p.push([bit.reduce((s, q) => s + q[0], 0) / bit.length, bit.reduce((s, q) => s + q[1], 0) / bit.length]);
    }
    p.push(xy[xy.length - 1]);
  }
  p = p.filter((q, i) => !i || q[0] > p[i - 1][0] + 1e-6);
  const n = p.length;
  if (n < 3) return tekst(p);
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  m.push(d[0]);
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) { m.push(0); continue; }
    const h0 = p[i][0] - p[i - 1][0], h1 = p[i + 1][0] - p[i][0], a = 2 * h1 + h0, c = h1 + 2 * h0;
    m.push((a + c) / (a / d[i - 1] + c / d[i]));
  }
  m.push(d[n - 2]);
  const K = Math.min(16, Math.max(3, Math.ceil(240 / (n - 1))));
  const ut = [p[0]];
  for (let i = 0; i < n - 1; i++) {
    const h = p[i + 1][0] - p[i][0];
    for (let k = 1; k <= K; k++) {
      const s = k / K, s2 = s * s, s3 = s2 * s;
      ut.push([p[i][0] + h * s, (2 * s3 - 3 * s2 + 1) * p[i][1] + (s3 - 2 * s2 + s) * h * m[i]
        + (-2 * s3 + 3 * s2) * p[i + 1][1] + (s3 - s2) * h * m[i + 1]]);
    }
  }
  return tekst(ut);
}
const erAvPa = (tall) => tall.every((v) => v === 0 || v === 1);

function sparkPunkter(hist) {
  const nums = hist.filter(v => typeof v === 'number');
  if (nums.length < 2) return null;
  const [min, max] = minMaks(nums);
  const span = (max - min) || 1;
  const w = 62, h = 20;
  return kurvePunkter(nums.map((v, i) => [(i / (nums.length - 1)) * (w - 2) + 1, h - 2 - ((v - min) / span) * (h - 4)]), erAvPa(nums));
}

function sparkline(hist, w0) {
  const pts = sparkPunkter(hist), n = hist.filter(v => typeof v === 'number');
  if (!pts) return '<svg class="spark"></svg>';
  const w = 62, h = 20;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <polyline pathLength="1" points="${pts}" fill="none" stroke="${kurveFarger(w0 || {}, n[n.length - 1], n[n.length - 1])[1]}" stroke-width="1.2"
      stroke-linejoin="round" stroke-linecap="round" opacity=".85"/></svg>`;
}

/* Hvilke punkter lista bestaar av - ikke verdiene deres. Endres denne maa
   lista bygges; endres bare tallene skal den ikke roeres. */
function watchSignatur() {
  return S.watch.map(w => w.ip + '~' + w.objid).join(';');
}

/* Samme feil som trendkurven hadde, og verre her fordi det kan vaere mange:
   renderWatch bygde hele lista paa nytt ved hvert poll, saa hver eneste
   sparkline fikk et nytt polyline-element hvert andre sekund og tegnet seg
   selv opp igjen forfra. Ti festede punkter blinket i takt hvert annet
   sekund. Naa endres bare tallene i elementene som allerede staar der. */
/* What a pinned point says, in the words of the device. Before the first live reading it is the value the table already has. */
function watchVerdi(w) {
  if (!w._p || w._p.objid !== w.objid || w._ip !== w.ip) { w._p = ((S.cache || {})[w.ip] || []).find(p => p.objid === w.objid) || null; w._ip = w.ip; }
  const p = w._p, v = w.value !== undefined && w.value !== null ? w.value : p ? p.value : w.value;
  if (!p || typeof v === 'number' && !p.state_text && !window.nabeTolk.tallOrd({...p, value: v})) { const f = fmtVal(v); return `${esc(f.t)}${w.unit && v !== null && v !== undefined ? `<small>${esc(w.unit)}</small>` : ''}`; }
  return esc(verdiOrd({...p, value: v, unread: false, unit_symbol: ''}));
}
function oppdaterWatch() {
  const el = $('watchList');
  const rader = el.querySelectorAll('.watch-row');
  if (rader.length !== S.watch.length) return false;
  S.watch.forEach((w, i) => {
    const rad = rader[i];
    const v = fmtVal(w.value);
    const val = rad.querySelector('.watch-val');
    if (val) {
      val.className = 'watch-val ' + v.c;
      const h = watchVerdi(w); if (val._h !== h) { val._h = h; val.innerHTML = h; }
    }
    const pts = sparkPunkter(w.hist);
    const pl = rad.querySelector('.spark polyline');
    if (pts && pl) pl.setAttribute('points', pts);
    else if (pts && !pl) {
      // Foerste to maalinger: kurven finnes ikke enda og maa faktisk bygges.
      const svg = rad.querySelector('.spark');
      if (svg) svg.outerHTML = sparkline(w.hist, w);
    }
  });
  return true;
}

function renderWatch() {
  oppdaterSynlighet();
  $('watchCount').textContent = S.watch.length;
  const el = $('watchList');
  // Er det de samme punktene som sist, holder det aa oppdatere tallene.
  if (S.watch.length && S._watchSig === watchSignatur() && oppdaterWatch()) return;
  S._watchSig = watchSignatur();
  if (!S.watch.length) {
    // Drawn while app.js is still loading, before T exists: plain Norwegian,
    // and the language sweep translates it like the rest of this file.
    el.innerHTML = '<div class="watch-tom"><span class="watch-stjerne">☆</span>'
      + 'Fest punkter med ☆ eller mellomrom. De følges live, også fra andre enheter.</div>';
    return;
  }
  el.innerHTML = S.watch.map((w, i) => {
    const v = fmtVal(w.value);
    return `<div class="watch-row">
      <div class="watch-r1">
        <div class="watch-name" title="${esc(w.name)}">${esc(w.name)}</div>
        <button class="x" data-w="${i}" title="${typeof T === 'function' ? T('Slutt å følge', 'Stop following') : ''}">✕</button>
      </div>
      <div class="watch-r2">
        <span class="watch-ip">${esc(utenPrefiks(w.ip))}</span>
        ${sparkline(w.hist, w)}
        <span class="watch-val ${v.c}">${watchVerdi(w)}</span>
      </div>
    </div>`;
  }).join('');
  el.querySelectorAll('[data-w]').forEach(b =>
    b.onclick = () => { S.watch.splice(+b.dataset.w, 1); renderWatch(); renderPoints(); });
}

/* ----------------------------------------------------------------- polling */
/* What live asks for. First what stands on the screen, the parts of the drawing or the rows in view, and then the list from the top as far as
   there is room for. A device with four hundred points is never asked for all of them, and the ones that are looked at are never left out. */
const LIVE_TAK = 120;
function pollTargets() {
  const t = {};
  // The large display alone: its own point, and what that is to hold.
  if (!S.live && ZOOM_T) { const p = S.pointIndex.get(S.selected), sp = p && finnSettpunkt(p); if (p && S.activeDev) t[S.activeDev.address] = [p, sp].filter(Boolean).map((q) => q.objid); return t; }
  // In NABU it is the page there that is looked at, and not what lies behind it.
  const der = typeof nnIBruk === 'function' ? nnIBruk() : null;
  if (der) Object.assign(t, der);
  else if (S.activeDev && S.points.length) {
    const tegnet = window.nabeSkjema ? window.nabeSkjema.iBruk() : null, ut = new Set(tegnet || raderISynet());
    if (!tegnet) for (const p of visiblePoints()) { if (ut.size >= LIVE_TAK) break; ut.add(p.objid); }
    // A bus coupler gives its whole image in a few questions, however many channels there are in it.
    t[S.activeDev.address] = [...ut].slice(0, S.points.some((p) => p.klemme) ? 600 : LIVE_TAK);
  }
  S.watch.filter(festetHer).forEach(w => {
    (t[w.ip] = t[w.ip] || []);
    if (!t[w.ip].includes(w.objid)) t[w.ip].push(w.objid);
  });
  return t;
}

/* The rows that can be seen now, and the few on either side that a turn of the wheel brings in. */
function raderISynet() {
  const boks = $('pointsWrap'); if (!boks || boks.hidden) return [];
  const r = boks.getBoundingClientRect(), rader = boks.getElementsByTagName('tr'), ut = [];
  for (const rad of rader) { const o = rad.dataset.o; if (!o) continue; const b = rad.getBoundingClientRect(); if (b.top > r.bottom + 300) break; if (b.bottom > r.top - 300) ut.push(o); }
  return ut;
}

/* The device that was read is not the one that answers now. Said once, and again only if it has been right in between. */
const ANNEN = new Set();
function sagtAnnen(naa, spurt) {
  for (const ip of spurt) if (!naa.includes(ip)) ANNEN.delete(ip);
  const nye = naa.filter((ip) => !ANNEN.has(ip)); if (!nye.length) return;
  nye.forEach((ip) => ANNEN.add(ip));
  toast(T(`En annen enhet svarer på ${nye[0]} nå. Verdiene her er fra den du leste først. Skann på nytt hvis du har byttet anlegg.`,
    `Another device answers at ${nye[0]} now. The values here are from the one you read first. Scan again if you have changed plant.`), true);
}

async function pollTick() {
  if (S.pollBusy || !(S.live || ZOOM_T) || iFortid()) return;
  const targets = pollTargets();
  if (!Object.keys(targets).length) return;
  S.pollBusy = true;
  try {
    const d = await api('/api/poll', {targets, cov: $('covModus') ? $('covModus').value !== 'poll' : true});
    if (d.status !== 'done' || iFortid()) return;
    // A poll rewrites the values, so the cache timestamp advances with it -
    // otherwise the table would keep claiming the numbers were minutes old
    // while they were being refreshed every few seconds.
    // One that gave no answer has not been read.
    sagtAnnen(d.annen || [], Object.keys(targets));
    for (const [ip, v] of Object.entries(d.values || {})) {
      // Only the points in sight are asked for: `heleAt` is still when the whole of it was read
      const m = S.cacheMeta[ip]; if (m && Object.values(v).some((x) => x !== null && x !== undefined)) { m.heleAt = m.heleAt || m.readAt; m.readAt = Date.now(); }
    }
    const changed = [];
    let nyttPunkt = false, nyGrunn = false;
    for (const [ip, vals] of Object.entries(d.values || {})) {
      for (const [objid, val] of Object.entries(vals)) {
        if (S.activeDev && ip === S.activeDev.address) {
          const p = S.pointIndex.get(objid);
          if (p && (p.unread || p.value === null || p.value === undefined) && val !== null && val !== undefined) nyttPunkt = true;
          if (p && p.unread && val !== null && val !== undefined) { p.unread = false; changed.push(objid); }
          if (p) { if (val !== null && val !== undefined) p._borte = false; else if (p.value !== null && p.value !== undefined) p._borte = true; }
          const sagt = p && d.tekster && d.tekster[ip] && d.tekster[ip][objid], annet = sagt && (!p.levende || p.levende[0] !== sagt[0]); if (sagt) p.levende = sagt;
          if (p) { const g = taGrunn(p, d.grunner, ip); nyGrunn = nyGrunn || g; if (g || annet || p.value !== val) { p.value = val; changed.push(objid); } }
          if (p) p._t = Date.now();                    // when it was last said, for whoever comes with an older one
          if (p && d.tider && d.tider[ip] && d.tider[ip][objid]) p.sist = d.tider[ip][objid];
        } else if (val !== null && val !== undefined) {
          const p = window.nabeFolg.punktet(ip, objid), sagt = d.tekster && d.tekster[ip] && d.tekster[ip][objid]; if (p) { p.value = val; delete p.unread; p._t = Date.now(); if (sagt) p.levende = sagt; }
        }
        S.watch.filter(w => w.ip === ip && w.objid === objid && festetHer(w)).forEach(w => {
          w.value = val;
          if (typeof val === 'number') { w.hist.push(val); if (w.hist.length > MAX_HIST) w.hist.shift(); }
        });
      }
    }
    if ((nyttPunkt && S.filters.medVerdi) || nyGrunn) renderPoints();
    if (nyGrunn) { delete ALARM_CACHE[S.activeDev.address]; renderDevices(); renderCtx(); }          // a sensor that was lost, or is back, is told of wherever the device is
    if (changed.length) {
      updateValueCells(changed);
      // Kortet til regulatoren som faktisk leverte noe nytt drar til seg et
      // svakt streif, saa du ser hvem som er i bevegelse.
      if (S.activeDev && !bevegelseAv()) {
        slaaPaaNytt(document.querySelector(
          `#devList .dev[data-ip="${CSS.escape(S.activeDev.address)}"]`), 'puls', 950);
      }
    }
    if (S.selected) { updateInspectorLive(); updateZoom(); }
    renderWatch();
  } catch { /* transient network hiccup; next tick retries */ }
  finally { S.pollBusy = false; }
}

/* Update just the value cells that changed.
   Rebuilding the whole table on every poll tick meant assembling several
   hundred rows of HTML twice a second, which blocked the main thread long
   enough to make the spinner and transitions visibly stutter. */
/* Values that come in for points that stand in the list already, from what was kept the last time the device was read. */
function fyllVerdier(nye) {
  const kom = [];
  for (const n of nye || []) {
    const p = S.pointIndex.get(n.objid);
    if (!p || n.unread || (!p.unread && p.value === n.value)) continue;
    Object.assign(p, n); delete p.unread; delete p.venter;
    kom.push(n.objid);
  }
  if (kom.length) { if (window.nabeTolk) window.nabeTolk.fabrikkAv(S.points); updateValueCells(kom, true); }
}
function updateValueCells(objids, stille = false) {
  // Bak en åpen popup ses ikke tabellen: tegnes i stedet på en gang når den lukkes (popupRo, nabe-verktoy.js).
  if (document.body.classList.contains('har-popup') || (window.nabePopupAapen && window.nabePopupAapen())) { window.__verdiStale = true; return; }
  const t0 = performance.now();
  const touched = [];
  // Look the row up in a map built once per render. Querying the DOM per
  // cell scans the whole table each time, which with a few hundred live
  // points cost more than the poll interval itself.
  for (const objid of objids) {
    const p = S.pointIndex.get(objid);
    if (!p) continue;
    const tr = S.rowIndex && S.rowIndex.get(objid);
    if (!tr) continue;
    const td = tr._valCell || (tr._valCell = tr.querySelector('td.c-val'));
    if (!td) continue;
    const v = fmtVal(p.value);
    td.className = 'c-val ' + v.c + (p.unread ? ' unread' : '');
    const ny = verdiCelle(p); if (tr._verdi !== ny) td.innerHTML = tr._verdi = ny;
    // Hvert animerte felt koster en tegning per bilde. Mer enn en skjermfull blinker ingen hjelp av,
    // og på en treg maskin er det blinkingen, ikke tallene, som får tabellen til å hakke.
    const animer = !stille && touched.length < (window.__animMaks || 24);
    if (animer) tr.classList.remove('flash');
    /* Which way it moved, so a wall of changing values reads as a pattern
       instead of a blink. Only for numbers - "active" has no direction. */
    const celle = tr.querySelector('td.c-val');
    if (celle) {
      celle.classList.remove('opp', 'ned');
      const p = S.pointIndex.get(tr.dataset.o);
      const forrige = p && p._forrige;
      if (animer && typeof p?.value === 'number' && typeof forrige === 'number' && p.value !== forrige) {
        celle.classList.add(p.value > forrige ? 'opp' : 'ned');
      }
      if (p) p._forrige = p.value;
    }
    if (animer) touched.push(tr);
  }
  // Restarting the flash animation needs one forced layout, not one per row:
  // reading offsetWidth inside the loop made the browser lay out the whole
  // table for every changed cell, which is what made updates stutter.
  if (touched.length) {
    void document.body.offsetWidth;
    requestAnimationFrame(() => touched.forEach(tr => tr.classList.add('flash')));
  }
  // Tar oppdateringen lang tid er maskinen treg: da blinker færre rader, så tabellen ikke hakker.
  const brukt = performance.now() - t0;
  window.__animMaks = brukt > 40 ? 6 : brukt > 20 ? 12 : 24;
}

/* Start en animasjon paa nytt: klassen maa vekk, layouten tvinges fram, saa
   settes den tilbake. Uten offsetWidth ser nettleseren bare sluttilstanden og
   spiller ingenting av. */
function slaaPaaNytt(el, klasse, ms) {
  if (!el) return;
  el.classList.remove(klasse);
  void el.offsetWidth;
  el.classList.add(klasse);
  setTimeout(() => el.classList.remove(klasse), ms);
}

function rad(objid) {
  return document.querySelector(`tr[data-o="${CSS.escape(objid)}"]`);
}

// Foerste slag: kommandoen gaar ut, og regulatoren som fikk den svarer i lista.
function skriveEffekt(objid) {
  if (bevegelseAv()) return;
  /* Radene er ikke lenger ferske naar noen skriver til dem, og
     tbody.ferske tr:nth-child(-n+15) er spissere enn tbody tr.sender - saa uten
     dette ville inngangsanimasjonen slaa ut baandet i det smale vinduet rett
     etter et enhetsbytte. */
  const kropp = document.querySelector('#pointsWrap tbody.ferske');
  if (kropp) kropp.classList.remove('ferske');
  slaaPaaNytt(rad(objid), 'sender', 520);
  if (S.activeDev) {
    slaaPaaNytt(document.querySelector(
      `.dev[data-ip="${CSS.escape(S.activeDev.address)}"]`), 'mottok', 1040);
  }
}

// Andre slag: verdien er lest tilbake. Kalles etter at tabellen er tegnet om,
// ellers finnes ikke raden lenger.
function bekreftEffekt(objid) {
  if (bevegelseAv()) return;
  slaaPaaNytt(rad(objid), 'bekreftet', 1060);
}

/* Radene flytter seg til sin nye plass i stedet for aa bare staa der.

   Sortering er den ene handlingen i tabellen der ALT endrer seg samtidig, og
   foer var resultatet at 2400 rader byttet innhold i samme ramme. Da ser man
   ikke at det ble sortert - man ser at bildet ble et annet. Naa beholder hver
   rad blikket sitt: den gaar fra der den var til der den skal.

   Teknikken er FLIP - maal foer, bygg om, maal etter, sett den inverse
   forskyvningen og slipp den. Tabellen bygges om med innerHTML, saa radene er
   ikke de samme elementene etterpaa; de kjennes igjen paa objekt-IDen.

   Bare radene som faktisk er synlige. De andre kan ingen se flytte seg, og
   2400 samtidige transformer er ikke gratis. */
/* Hvem som var i alarm sist vi tegnet.

   Foerste gang en enhet aapnes tenner ingenting: paa 558269 var 1236 av 2418
   punkter flagget, og aa tenne alle sammen paa en gang er ikke en varsling,
   det er et lysshow. Bare overgangen fra frisk til alarm teller. */
let ALARM_FOER = {ip: null, alarm: new Set(), tvang: new Set(), drift: new Set()};

/* Hva som er NYTT siden forrige tegning, per kategori.

   Alle tre er samme spoersmaal: hvilke punkter gikk over kanten mens du saa
   paa? Foerste gang en enhet aapnes svarer den ingen - paa 558269 var 1236 av
   2418 flagget, og aa tenne alle paa en gang er ikke en varsling, det er et
   lysshow. */
function nyeMerker(rows) {
  const ip = S.activeDev ? S.activeDev.address : null;
  const naa = {
    alarm: new Set(), tvang: new Set(), drift: new Set(),
  };
  for (const p of rows) {
    if (hasFlag(p, 'in-alarm') || hasFlag(p, 'fault')) naa.alarm.add(p.objid);
    else if (hasFlag(p, 'overridden') || hasFlag(p, 'out-of-service')) naa.tvang.add(p.objid);
    if (isDiff(p)) naa.drift.add(p.objid);
  }
  if (ALARM_FOER.ip !== ip) {
    ALARM_FOER = {ip, ...naa};
    return {alarm: [], tvang: [], drift: []};
  }
  const nye = {alarm: [], tvang: [], drift: []};
  for (const k of ['alarm', 'tvang', 'drift']) {
    for (const o of naa[k]) if (!ALARM_FOER[k].has(o)) nye[k].push(o);
  }
  ALARM_FOER = {ip, ...naa};
  return nye;
}

function flyttRader(wrap, bygg) {
  if (bevegelseAv()) { bygg(); return; }
  const boks = wrap.getBoundingClientRect(), synlige = () => {
    const ut = [];
    for (const tr of wrap.querySelectorAll('tbody tr[data-o]')) {
      const r = tr.getBoundingClientRect();
      if (r.top > boks.bottom + 60) break;
      if (r.bottom > boks.top - 60) ut.push([tr, r.top]);
    }
    return ut;
  };
  const foer = new Map(synlige().map(([tr, y]) => [tr.dataset.o, y]));
  bygg();
  const etter = synlige();
  if (!foer.size || !etter.length) return;
  const ble = etter.filter(([tr]) => foer.has(tr.dataset.o)).length, ut = 'cubic-bezier(.16,1,.3,1)';
  // Mostly the same rows: each goes to its new place, opaque, so two that cross pass like cards and not like two texts on top
  // of each other. Mostly other rows: nothing to follow with the eye, so the list is dealt again from the top.
  if (ble * 2 >= etter.length) for (const [tr, y] of etter) {
    const y0 = foer.get(tr.dataset.o), dy = y0 - y;
    if (y0 === undefined) tr.animate([{opacity: 0}, {opacity: 1}], {duration: 240, delay: 120, fill: 'backwards'});
    else if (Math.abs(dy) > 1) {
      tr.classList.add('glir');
      tr.animate([{transform: `translateY(${dy}px)`}, {transform: 'none'}], {duration: 380, easing: ut}).onfinish = () => tr.classList.remove('glir');
    }
  }
  else etter.forEach(([tr], i) => tr.animate([{opacity: 0, transform: 'translateY(9px)'}, {opacity: 1, transform: 'none'}], {duration: 280, delay: Math.min(i * 12, 220), easing: ut, fill: 'backwards'}));
}

function flash(objids) {
  const set = new Set(objids);
  document.querySelectorAll('#pointsWrap tbody tr').forEach(tr => {
    if (set.has(tr.dataset.o)) { tr.classList.remove('flash'); void tr.offsetWidth; tr.classList.add('flash'); }
  });
}

function startPolling() {
  const varAv = !S.live;
  S.live = true;
  // Bolgen hoerer til OVERGANGEN. Endrer du intervallet mens Live allerede
  // gaar, kalles denne paa nytt - og da skal det ikke skje noe.
  if (varAv && !bevegelseAv()) slaaPaaNytt($('pointsWrap'), 'vaakner', 950);
  const ms = parseInt($('pollInt').value, 10);
  clearInterval(S.pollTimer);
  S.pollTimer = setInterval(() => { if (!iFortid()) pollTick(); }, ms);          // nobody who hangs on the round is to take what was for what is
  pollTick();
  $('pollBtn').textContent = T('Live på', 'Live on');
  $('pollBtn').classList.add('on');
  $('sbLive').dataset.live = 'Live ' + (ms / 1000) + 's';
  markFreshness();
}
function stopPolling() {
  S.live = false;
  clearInterval(S.pollTimer);
  $('pollBtn').textContent = T('Live av', 'Live off');
  $('pollBtn').classList.remove('on');
  markFreshness();
}

/* -------------------------------------------------------- snapshot / diff */
function takeSnapshot() {
  if (!S.activeDev) return;
  S.snapshot = {};
  S.points.forEach(p => S.snapshot[wkey(S.activeDev.address, p.objid)] = p.value);
  S.snapAt = new Date();
  $('sbSnap').innerHTML = `<b>snapshot</b> ${S.snapAt.toLocaleTimeString('no')}`;
  $('snapBtn').textContent = T('Nytt snapshot', 'New snapshot');
  toast(T(S.points.length + ' verdier lagret, endringer markeres gult', S.points.length + ' values saved, changes are marked yellow'));
  renderPoints();
}

/* ------------------------------------------------------------------- CSV */
/* When the values on the screen are from: the moment the time has been pulled back to, or when the device was read. A file is looked at
   long after, and the time it was made is not that. `navn` is for the file name, and empty when they are from now. */
function verdieneFra(ip) {
  const m = S.cacheMeta[ip] || {}, t = iFortid() ? window.nabeTid.t * 1000 : m.heleAt || m.readAt || 0, d = new Date(t);
  return {t, tekst: t ? d.toLocaleString(T('nb-NO', 'en-GB')) : T('ukjent', 'unknown'), navn: iFortid() ? `_${T('slik_det_var', 'as_it_was')}_${veggtid(d).slice(0, 16).replace(' ', '_').replace(':', '')}` : ''};
}
/* A device whose list came with holes in it, or with points nobody answered about. A file made of it lacks something, and the file can not say so. */
const ikkeFerdigLest = (ip) => !!(S.cacheMeta[ip] || {}).hull || (S.cache[ip] || []).some((p) => p.unread);
const filStatus = (p) => [...(p.unread ? [T('ikke lest', 'not read')] : []), ...(p.status || [])];
const halvtOrd = (ips) => { const n = ips.filter(ikkeFerdigLest).length; return !n ? '' : ips.length === 1 ? T('. Enheten er ikke lest ferdig, så noe mangler', '. The device was not read to the end, so something is missing') : T(`. ${n} av enhetene er ikke lest ferdig, så noe mangler`, `. ${n} of the devices were not read to the end, so something is missing`); };

function exportCSV() {
  if (!S.activeDev) { toast(T('Åpne en enhet først', 'Open a device first')); return; }
  const rows = actionRows();
  const head = [T('objekt', 'object'), 'type', T('instans', 'instance'), T('navn', 'name'), T('verdi', 'value'), T('tilstandstekst', 'state text'),
                T('alle tilstander', 'all states'), T('enhet', 'unit'), T('beskrivelse', 'description'), 'status'];
  const lines = [head.join(';')];
  rows.forEach(p => lines.push([
    p.objid, p.type, p.instance, p.name || '', filTall(p.value),
    stateTextFor(p) || schedTekst(p),
    p.alarmkode ? '' : tilstander(p).map((t, i) => `${i + 1}=${t}`).join(' | '),
    p.unit_symbol || '', p.description || '', filStatus(p).join('|'),
  ].map(filCelle).join(';')));
  downloadText(lines.join('\r\n'), `bacnet_${S.activeDev.device_instance}_${dagNaa()}${verdieneFra(S.activeDev.address).navn}.csv`);
  toast(T(`${rows.length} rader eksportert`, `${rows.length} rows exported`) + (selectedVisible().length ? T(' (kun valgte)', ' (selected only)') : '') + halvtOrd([S.activeDev.address]));
}

/* ------------------------------------------------------------------ Excel
   The same points as the CSV, in a real Excel file: numbers that are numbers,
   a header row that stays put, a filter, and an info sheet saying where the
   file came from. Built on the server (nabe_xlsx.py); nothing is kept there. */
async function exportXlsx() {
  if (!S.activeDev) return;
  const rows = actionRows();
  const d = S.activeDev, na = new Date();
  const head = [T('Objekt', 'Object'), T('Type', 'Type'), T('Instans', 'Instance'), T('Navn', 'Name'), T('Verdi', 'Value'),
                T('Enhet', 'Unit'), T('Tilstandstekst', 'State text'), T('Beskrivelse', 'Description'), T('Status', 'Status'),
                T('Skrivbar', 'Writable')];
  const punkter = [head].concat(rows.map(p => [
    p.objid, p.type, p.instance, p.name || '', typeof p.value === 'number' ? p.value : (p.value ?? ''),
    p.unit_symbol || '', stateTextFor(p) || schedTekst(p) || '', p.description || '', filStatus(p).join(' | '),
    p.writable ? T('ja', 'yes') : '']));
  const info = [[T('Felt', 'Field'), T('Verdi', 'Value')],
    [T('Enhet', 'Device'), d.object_name || ''], [T('Instans', 'Instance'), d.device_instance],
    [T('Adresse', 'Address'), d.address], [T('Leverandør', 'Vendor'), d.vendor_name || ''],
    [T('Punkter i filen', 'Points in the file'), rows.length],
    [T('Utvalg', 'Selection'), selectedVisible().length ? T('Valgte punkter', 'Selected points') : (S.filters.q ? T('Søk: ', 'Search: ') + S.filters.q : T('Alle viste punkter', 'All shown points'))],
    [iFortid() ? T('Verdiene er slik de var', 'The values are as they were at') : T('Enheten lest', 'Device read'), verdieneFra(d.address).tekst],
    [T('Eksportert', 'Exported'), na.toLocaleString(T('nb-NO', 'en-GB'))], ['NABE', ($('sbVersjon') || {}).textContent ? $('sbVersjon').textContent.trim() : '']];
  const navn = `bacnet_${d.device_instance}_${dagNaa(na)}${verdieneFra(d.address).navn}`;
  let r;
  try {
    r = await fetch('/api/xlsx', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({filnavn: navn, ark: [{navn: T('Punkter', 'Points'), rader: punkter}, {navn: 'Info', rader: info}]})});
    if (!r.ok) throw new Error(r.status);
  } catch (e) {
    toast(T('Excel-filen ble ikke laget', 'The Excel file was not made'));
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob());
  a.download = navn + '.xlsx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(T(`${rows.length} rader eksportert til Excel`, `${rows.length} rows exported to Excel`)
    + (selectedVisible().length ? T(' (kun valgte)', ' (selected only)') : '') + halvtOrd([d.address]));
}

/* --------------------------------------------------- watch history export */
/* What has been read of the pinned points this last day, with the time of each change. It used to be numbered samples and nothing about when. */
async function exportWatchHistory() {
  if (!S.watch.length) { toast(T('Ingen punkter i overvåkingen', 'No points being watched'), true); return; }
  const lines = [[T('tidspunkt', 'time'), T('adresse', 'address'), T('objekt', 'object'), T('navn', 'name'), T('verdi', 'value'), T('tilstand', 'state'), T('enhet', 'unit')].join(';')], per = new Map();
  for (const w of S.watch) { if (!per.has(w.ip)) per.set(w.ip, []); per.get(w.ip).push(w); }
  for (const [ip, l] of per) for (let i = 0; i < l.length; i += 12) {
    const del = l.slice(i, i + 12); let r = null;
    try { r = await (await fetch(`/api/historie/punkt?adr=${encodeURIComponent(ip)}&o=${encodeURIComponent(del.map(w => w.objid).join(';'))}&min=1440`, {cache: 'no-store'})).json(); } catch {}
    for (const w of del) {
      const s = r && r.serier && r.serier[w.objid], p = (S.cache[ip] || []).find(x => x.objid === w.objid), rad = (t, v) => lines.push([t, ip, w.objid, w.name, filTall(v), p ? stateTextFor({...p, value: v}) || '' : '', w.unit].map(filCelle).join(';'));
      if (s && s.t.length) s.t.forEach((t, j) => rad(veggtid(new Date(t * 1000)), s.v[j])); else if (w.value !== undefined && w.value !== null) { const t = (p && p._t) || (S.cacheMeta[ip] || {}).readAt; rad(t ? veggtid(new Date(t)) : '', w.value); }
    }
  }
  downloadText(lines.join('\r\n'), `overvaaking_${dagNaa()}.csv`);
  toast(T(`${lines.length - 1} avlesninger av ${S.watch.length} ${S.watch.length === 1 ? 'punkt' : 'punkter'} lagret`, `${lines.length - 1} readings of ${S.watch.length} ${S.watch.length === 1 ? 'point' : 'points'} saved`));
}

/* -------------------------------------------------------------- zoom view */
/* The large display is read from the ladder and from across the room. It is there to be watched, so it reads its own point every second for as long as it is
   open, whether Live is on or not, and the curve at the foot of it begins with what is already known. */
let ZOOM_T = 0;
function openZoom() {
  if (!S.selected) { toast(T('Velg et punkt først', 'Choose a point first'), true); return; }
  $('zoomOverlay').hidden = false; $('zoomKurve')._html = null; $('zoomKurve').replaceChildren();
  clearInterval(ZOOM_T); ZOOM_T = setInterval(() => { if (!S.live) pollTick(); }, 1000); if (!S.live) pollTick();
  updateZoom(true);
}
function closeZoom() { $('zoomOverlay').hidden = true; clearInterval(ZOOM_T); ZOOM_T = 0; }

function updateZoom(ny) {
  if ($('zoomOverlay').hidden) return;
  const p = S.pointIndex.get(S.selected); if (!p) return;
  const {ord: shown, under} = vistVerdi(p, S.detail || {}), flagg = flaggene(p), G = window.nabeTing;
  $('zoomName').textContent = punktNavn(p); $('zoomDesc').textContent = p.description || sagtOm(p);
  const zv = $('zoomVal'); zv.style.setProperty('--n', Math.max(4, String(shown).length + under.length * .32)); zv.className = 'zoom-val' + (flagg.includes('in-alarm') ? ' alarm' : '');
  // Only the figures that changed are changed, where they stand. It is here one is to see that the number moves.
  if (kanRulle(shown) && !bevegelseAv()) tegnOdometer(zv, shown, under); else { zv.dataset.form = ''; const h = esc(shown) + `<small>${esc(under)}</small>`; if (zv._html !== h) { zv._html = h; zv.innerHTML = h; } }
  const ord = [iFortid() ? T(`Slik det var ${window.nabeTid.klokka()}`, `As it was at ${window.nabeTid.klokka()}`) : '', flagg.map((f) => (FLAGS[f] ? FLAGS[f].label : f)).join(', '), G.faktaTekst(p)].filter(Boolean).join('. ');
  $('zoomFakta').textContent = ord.charAt(0).toUpperCase() + ord.slice(1);
  G.avstand(p, !!ny);
}

/* ------------------------------------------------------------------ wiring */
$('localAddr').onchange = async e => {
  await connectTo(e.target.value);
  // A lock (everything out of one adapter) follows the adapter picked here.
  if (S.connected && kortLaast()) laasKort(true);
  const navn = ($('localAddr').selectedOptions[0]?.textContent || '').split(', ')[1] || S.localAddr;
  if (S.connected) toast(T(`Hovedkort: ${navn}. Andre kort brukes der adressene rutes.`, `Main adapter: ${navn}. Other adapters are used where the addresses are routed.`));
};
/* Bind every adapter in use again, each as it was, main one first. Used to stop
   everything and start only the main adapter, which dropped the other site. One
   adapter when ip is given. Afterwards the devices are asked once whether they
   answer, so the message says how it went rather than only that it was done. */
let KOBLER_NYTT = false;
async function kobleTilPaaNytt(ip) {
  if (KOBLER_NYTT) return;
  KOBLER_NYTT = true;
  $('connText').textContent = T('Kobler til på nytt…', 'Reconnecting…');
  $('gjenkobleBtn')?.classList.add('snurrer');
  try {
    // A sweep or a read still running belongs to the sockets about to be closed. Left alone it waits out
    // every timeout, and the next scan looks as stuck as the one before.
    await cancelScan().catch(() => {});
    prefetchStop();
    PRE.failed.clear();
    const d = await api('/api/reconnect', ip ? {ip} : {});
    await refreshStatus();
    if (d.status !== 'done') { toast(d.error || T('Klarte ikke koble til', 'Could not connect'), true); return; }
    const navn = k => k.interface || k.ip;
    const feil = d.kort.filter(k => !k.ok);
    if (feil.length) {
      toast(T(`Klarte ikke å koble til ${feil.map(navn).join(', ')}: ${feil[0].error}`,
              `Could not reconnect ${feil.map(navn).join(', ')}: ${feil[0].error}`), true);
    } else {
      toast(T(`Koblet til på nytt: ${d.kort.map(navn).join(', ')}.`, `Reconnected: ${d.kort.map(navn).join(', ')}.`));
    }
    document.dispatchEvent(new CustomEvent('nabe:reconnect', {detail: {ok: !feil.length}}));
    // Nothing in the list is why one reconnects: then the scan is the next thing wanted
    if (!feil.length) setTimeout(() => {
      if (S.devices.length) rescanOnce(true);
      else if ($('rangeInput').value.trim() && !document.body.classList.contains('skanner')) runScan();
    }, 900);
  } catch (e) {
    toast(e.message, true);
  } finally {
    KOBLER_NYTT = false;
    $('gjenkobleBtn')?.classList.remove('snurrer');
  }
}
$('reconnBtn').onclick = () => { closeMenus(); kobleTilPaaNytt(); };
$('devRescan').onclick = () => rescanOnce(true);
$('cmpBtn').onclick = () => { closeMenus(); openSammenlign(); };
$('rapOktBtn').onclick = () => { closeMenus(); window.aapneRapport(); };
$('rapSnapBtn').onclick = () => { closeMenus(); visSnapshotrapport(); };
$('rapKopi').onclick = () => {
  navigator.clipboard.writeText(RAPPORT_TEKST)
    .then(() => toast('Rapporten er kopiert - lim inn der du vil'))
    .catch(() => toast('Kunne ikke kopiere', true));
};

$('helpBtn').onclick = e => {
  e.stopPropagation();
  $('helpPop').hidden = !$('helpPop').hidden;
  // The keyboard goes with it: else the Tab key went on in the page behind, on buttons nobody could see.
  if (!$('helpPop').hidden) { $('helpPop').tabIndex = -1; $('helpPop').focus({preventScroll: true}); }
};
$('helpPop').addEventListener('focusout', e => { if (e.relatedTarget && !$('helpPop').contains(e.relatedTarget) && e.relatedTarget !== $('helpBtn')) $('helpPop').hidden = true; });
document.addEventListener('click', e => {
  if (!$('helpPop').hidden && !$('helpPop').contains(e.target) && e.target !== $('helpBtn')) {
    $('helpPop').hidden = true;
  }
});
$('scanBtn').onclick = () => runScan();
$('rangeInput').onkeydown = e => { if (e.key === 'Enter' && !$('scanBtn').disabled) runScan(); };

let qTimer;
$('q').oninput = e => {
  clearTimeout(qTimer);
  /* Radene som overlever soket glir opp til sin nye plass i stedet for aa bli
     byttet ut. Du ser at lista snevret seg inn, ikke at den ble en annen - og
     en rad du hadde oye paa er den samme raden etterpaa.

     Samme FLIP som sortering. 120ms debounce staar, saa det kjoerer ikke per
     tastetrykk; uten den ville hver bokstav starte en ny omflytting oppi den
     forrige. */
  qTimer = setTimeout(() => {
    S.filters.q = e.target.value;
    flyttRader($('pointsWrap'), renderPoints);
  }, 120);
};
$('typeSel').onchange = e => {
  S.filters.type = e.target.value;
  flyttRader($('pointsWrap'), renderPoints);
};
document.querySelectorAll('.menu-item[data-flag]').forEach(el => {
  el.onclick = () => {
    const f = el.dataset.flag;
    settFlaggfilter(S.filters.flag === f ? '' : f);
  };
});
[['fWrit', 'writable'], ['fDiff', 'diff'], ['fMedVerdi', 'medVerdi']].forEach(([id, key]) => {
  $(id).onclick = () => {
    S.filters[key] = !S.filters[key];
    syncMenuStates();
    renderPoints();
  };
});
$('pollBtn').onclick = () => S.live ? stopPolling() : startPolling();
$('pollInt').onchange = () => { if (S.live) startPolling(); };
if ($('covModus')) $('covModus').onchange = () => { savePrefs({covModus: $('covModus').value}); if (S.live) startPolling(); toast($('covModus').value === 'poll' ? T('Live leser alt med intervallet', 'Live reads everything at the interval') : T('Live bruker COV der enheten kan, og leser resten med intervallet', 'Live uses COV where the device can, and reads the rest at the interval')); };
$('snapBtn').onclick = takeSnapshot;
$('csvBtn').onclick = exportCSV;
$('xlsxBtn').onclick = exportXlsx;
$('watchClear').onclick = () => { S.watch = []; renderWatch(); renderPoints(); };
$('edeBtn').onclick = () => exportEDE();
$('varBtn').onclick = () => { closeMenus(); aapneNabo(); };
document.querySelectorAll('.cmd-segk').forEach(b =>
  b.onclick = () => settCmdSeg(b.dataset.seg));

$('cmdInput').oninput = () => {
  // First keystroke ends the deal-out; from here the list must change without
  // reintroducing itself.
  $('cmdList').classList.remove('kaskade');
  CMD_VALG = 0; renderCmd();
};
$('cmdInput').onkeydown = e => {
  const n = $('cmdList').querySelectorAll('.cmd-item').length;
  if (e.key === 'ArrowDown') { e.preventDefault(); CMD_VALG = (CMD_VALG + 1) % Math.max(1, n); merkValgt(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); CMD_VALG = (CMD_VALG - 1 + n) % Math.max(1, n); merkValgt(); }
  else if (e.key === 'Enter') { e.preventDefault(); kjorCmd(cmdTreff()[CMD_VALG]); }
};
$('cmdOverlay').onclick = e => { if (e.target === $('cmdOverlay')) closeCmd(); };

$('gsInput').onkeydown = (e) => {
  const steg = {ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10}[e.key];
  if (steg) { e.preventDefault(); gsMerk(GS_VALG < 0 && steg > 0 ? 0 : Math.max(0, GS_VALG + steg), true); }
  else if (e.key === 'Enter') { const b = $('gsResults').querySelectorAll('.gs-enhet,.gs-row')[GS_VALG]; if (b) { e.preventDefault(); b.click(); } }
};
$('gsResults').addEventListener('pointermove', (e) => {
  const b = e.target.closest('.gs-enhet,.gs-row'); if (b && !b.classList.contains('sel')) gsMerk([...$('gsResults').querySelectorAll('.gs-enhet,.gs-row')].indexOf(b));
});
$('gsInput').oninput = () => {
  S._gsSkrevet = true;
  // Typing means the user wants text search again, not the flag list.
  if (S.gsFlag && $('gsInput').value.trim()) { S.gsFlag = ''; renderGlobalChips(); }
  renderGlobal();
};
// Firing an action from a menu should also dismiss it.
['snapBtn','csvBtn','xlsxBtn','edeBtn','edeCmpBtn','schBtn','wlogBtn','reconnBtn','denseBtn','roBtn']
  .forEach(id => { const el = $(id); if (el) el.addEventListener('click', () => closeMenus()); });
$('edeCmpBtn').onclick = () => startEdeCompare();
$('colsBtn').onclick = openCols;
$('colsReset').onclick = () => {
  savePrefs({colOrder: null, colHidden: []});
  renderColsList(); renderPoints();
};
$('rescanBtn').onclick = () => { RESCAN.on ? rescanStop() : rescanStart();
  toast(RESCAN.on ? T('Overvåker nettet i bakgrunnen', 'Watching the network in the background') : T('Overvåking av', 'Watching off')); };
$('rescanNow').onclick = () => { toast(T('Søker…', 'Searching…')); rescanOnce(true); };
$('motionBtn').onclick = () => {
  savePrefs({utenBevegelse: !bevegelseAv()});
  brukBevegelse();
  syncMenuStates();
};

$('temaBtn').onclick = () => { closeMenus(); openTema(); };
/* Two tabs, because the settings that change behaviour and the ones that
   change appearance are not the same question and do not want the same
   scroll. */
document.querySelectorAll('.sett-fane').forEach(f => {
  f.onclick = () => visSettFane(f.dataset.fane);
});

/* One place that knows which panels exist, so adding a tab is one entry here
   rather than a chain of booleans that grows a term each time. */
const SETT_FANER = {oppsett: 'settOppsett', utseende: 'temaBody'};

function visSettFane(navn) {
  const valgt = SETT_FANER[navn] ? navn : 'oppsett';
  document.querySelectorAll('.sett-fane').forEach(x =>
    x.classList.toggle('sel', x.dataset.fane === valgt));
  // Move the strip to the chosen tab; the transition does the sliding.
  const f = document.querySelector('.sett-fane.sel');
  const rad = document.querySelector('.sett-faner');
  if (f && rad) {
    rad.style.setProperty('--fane-x', (f.offsetLeft) + 'px');
    rad.style.setProperty('--fane-w', (f.offsetWidth) + 'px');
  }
  Object.entries(SETT_FANER).forEach(([n, id]) => {
    const el = $(id);
    if (el) el.hidden = n !== valgt;
  });
  if (valgt === 'utseende') tegnTema();
  brukSettAkkordeon(valgt);
}

/* Innstillingene er mange, så bare en gruppe står åpen om gangen fra start. Overskriften åpner og
   lukker, og hvilke som er åpne huskes mens vinduet lever. Gruppene finnes på plass i begge
   panelene, men utseendet tegnes på nytt ved hver endring, så oppsettet hentes fra indeksen. */
const SETT_APEN = {oppsett: new Set([0]), utseende: new Set([0])};
function brukSettAkkordeon(navn) {
  const panel = $(SETT_FANER[navn]);
  if (!panel) return;
  [...panel.children].filter(g => g.classList.contains('sett-gruppe') || g.classList.contains('tema-gruppe')).forEach((g, i) => {
    const apen = SETT_APEN[navn].has(i);
    g.classList.toggle('lukket', !apen);
    const t = g.querySelector(':scope > .tema-tittel');
    if (t) { t.setAttribute('role', 'button'); t.tabIndex = 0; t.setAttribute('aria-expanded', String(apen)); }
  });
}
function settAkkordeonKlikk(e) {
  const t = e.target.closest && e.target.closest('.sett-gruppe > .tema-tittel, .tema-gruppe > .tema-tittel');
  if (!t || (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault();
  const g = t.parentElement, panel = g.parentElement;
  const navn = Object.keys(SETT_FANER).find(n => $(SETT_FANER[n]) === panel);
  if (!navn) return;
  const i = [...panel.children].filter(x => x.classList.contains('sett-gruppe') || x.classList.contains('tema-gruppe')).indexOf(g);
  if (SETT_APEN[navn].has(i)) SETT_APEN[navn].delete(i); else SETT_APEN[navn].add(i);
  brukSettAkkordeon(navn);
}
$('temaOverlay').addEventListener('click', settAkkordeonKlikk);
$('temaOverlay').addEventListener('keydown', settAkkordeonKlikk);
new MutationObserver(() => brukSettAkkordeon('utseende')).observe($('temaBody'), {childList: true});
$('temaEksport').onclick = temaEksporter;
$('temaImport').onclick = temaImporter;
$('temaNullstill').onclick = async () => {
  if (!await nabeBekreft(T('Tilbakestille alle farger og størrelser til standard?', 'Reset every colour and size to the default?'))) return;
  savePrefs({tema: {}, uiSkala: 100, radHoyde: 26, radius: 4,
             bgStyrke: 40, bgUskarp: 0, bgMorkne: 0, flateGjennom: 0,
             bgModus: 'dekk', tittel: 'NABE', undertittel: '',
             bgSnitt: null});
  ['bg', 'logo', 'banner'].forEach(n => lagreBilde(n, null));
  brukTema(); tegnTema();
  toast('Utseendet er tilbakestilt');
};

/* Dark stays the default - it is what the tool was designed against and what
   most of this work is measured on. Light is there for a bright plant room
   or a sunlit van, and the choice is remembered. */
function applyTheme(lys) {
  const rot = document.documentElement;
  const bytter = rot.getAttribute('data-theme') !== (lys ? 'light' : 'dark')
    && rot.hasAttribute('data-theme') && !bevegelseAv();
  if (bytter) {
    // NABE notices the lights change.
    if (typeof nabeTemaByttet === 'function') nabeTemaByttet(lys);
  }
  document.documentElement.setAttribute('data-theme', lys ? 'light' : 'dark');
  // The sun and moon are drawn by the stylesheet now, so there is no glyph
  // to swap - and nothing to go wrong if a font lacks the character.
  // Light and dark keep separate overrides, so switching mode has to swap
  // which set is applied - otherwise a dark palette bleeds into light.
  if (typeof brukTema === 'function') brukTema();
  if (typeof tegnTema === 'function' && $('temaOverlay') && !$('temaOverlay').hidden) tegnTema();
}
/* Until the switch has been used, light and dark follow Windows. */
const WINDOWS_LYS = matchMedia('(prefers-color-scheme: light)');
function temaFraValg() {
  const valg = loadPrefs().light;
  applyTheme(typeof valg === 'boolean' ? valg : WINDOWS_LYS.matches);
}
WINDOWS_LYS.addEventListener('change', temaFraValg);
$('themeBtn').onclick = (ev) => {
  const lys = document.documentElement.getAttribute('data-theme') !== 'light';
  savePrefs({light: lys});
  /* The screen changes over as a time of day, not as a setting. View
     Transitions wipes the two snapshots; the sky layer on top carries the sun
     or the moon across while it happens. Without support, or with motion
     switched off, the theme changes the way it always did. */
  if (!document.startViewTransition || bevegelseAv()) { applyTheme(lys); return; }
  visHimmel(lys);
  // Cut short by the next one, and that is no fault
  document.startViewTransition(() => applyTheme(lys)).ready.catch(() => {});
};

/* The sun or the moon crossing while the theme changes under it. Restarted by
   removing the classes and forcing one layout, or a second switch inside a
   second would find the animation already finished and show nothing. */
let HIMMEL_TIMER = null;
function visHimmel(lys) {
  const el = $('himmel');
  if (!el) return;
  clearTimeout(HIMMEL_TIMER);
  el.hidden = false;
  el.classList.remove('dag', 'natt');
  void el.offsetWidth;
  el.classList.add(lys ? 'dag' : 'natt');
  HIMMEL_TIMER = setTimeout(() => {
    el.hidden = true;
    el.classList.remove('dag', 'natt');
  }, 1000);
}

/* One place to ask whether motion is wanted: the setting, or the operating
   system's own answer, which is not ours to override. */
/* The setting wins when it has been set, either way. Windows' own "animation
   effects" switch is often off on work machines without anyone choosing it,
   so it is only the default - and turning motion on in NABE means on. */
function bevegelseAv() {
  const valgt = loadPrefs().utenBevegelse;
  if (valgt === true || valgt === false) return valgt;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const GROUP_AKSER = ['auto', 'vendor', 'range', 'system', 'none'];
const GROUP_NAVN = {auto: 'automatisk', vendor: 'leverandør', range: 'nett', system: 'system', none: 'av'};
const GROUP_EN = {auto: 'automatic', vendor: 'vendor', range: 'network', system: 'system', none: 'off'};
$('groupBtn').onclick = () => {
  aapneValg($('groupBtn'), GROUP_AKSER.map(k => [k, T(GROUP_NAVN[k], GROUP_EN[k])]), grupperingsValg(), (neste) => {
    savePrefs({groupBy: neste, groupVendor: neste !== 'none'});
    renderDevices(); syncMenuStates();
  });
};

/* Schedules, calendars, trend logs and notification classes are objects like
   any other, but the table only ever showed the ones carrying a live value.
   A controller with six weekly schedules therefore looked like it had none -
   they existed, and there was no way to see them. */
$('allTypesBtn').onclick = () => {
  const paa = loadPrefs().allTypes === true;
  savePrefs({allTypes: !paa});
  syncMenuStates();
  toast(!paa ? T('Viser alle objekttyper, også trendlogger og filer', 'Showing every kind of object, trend logs and files too') : T('Viser bare det som har en verdi', 'Showing only what has a value'));
  if (S.activeDev) {
    const ip = S.activeDev.address;
    delete S.cache[ip]; delete S.cacheMeta[ip];
    selectDevice(ip, {force: true});
  }
};

$('shortBtn').onclick = () => {
  const paa = loadPrefs().shortNames !== false;
  savePrefs({shortNames: !paa});
  renderPoints(); renderCtx(); syncMenuStates();
  toast(!paa ? 'Punktnavn forkortes' : 'Punktnavn vises fullt ut');
};

$('preBtn').onclick = () => {
  PRE.on = !PRE.on;
  if (!PRE.on) prefetchStop();
  savePrefs({prefetch: PRE.on});
  syncPrefetchBtn();
  toast(PRE.on ? 'Forhåndsleser enheter i bakgrunnen'
               : 'Forhåndslesing av enheter er av');
};
function syncPrefetchBtn() {
  $('preBtn').classList.toggle('on', PRE.on);
  $('preState').textContent = PRE.on ? 'på' : 'av';
}

$('reloadBtn').onclick = () => {
  if (!S.activeDev) return;
  const ip = S.activeDev.address;
  delete S.cache[ip]; delete S.cacheMeta[ip];
  selectDevice(ip, {force: true});
};
$('schBtn').onclick = () => openSchedules();
$('edeFile').onchange = (e) => onEdeFile(e);
$('wlogBtn').onclick = showWriteLog;
$('roBtn').onclick = async () => {
  const d = await apiOk('/api/readonly', {enabled: !S.readOnly});
  S.readOnly = !!d.enabled;
  toast(S.readOnly ? T('Lesemodus på: skriving blokkert', 'Read-only on: writing blocked') : T('Lesemodus av', 'Read-only off'));
  refreshReadOnly();
};
$('selPin').onclick = pinSelected;
$('selRel').onclick = releaseSelected;
$('selCopy').onclick = copySelected;
$('selClear').onclick = clearSel;
$('zoomClose').onclick = closeZoom;
$('zoomOverlay').onclick = e => { if (e.target === $('zoomOverlay')) closeZoom(); };
$('watchExport').onclick = exportWatchHistory;

/* The logo is a mascot, not a way out: there is no portal to go back to. */
$('brandLink')?.removeAttribute('title');

/* Build the image off-DOM with both handlers attached before src is set, so
   the load cannot fire before we are listening. It is only inserted once it
   has actually decoded, with no logo file installed the placeholder mark
   simply stays and no broken image is ever shown. */
(function loadLogo() {
  const img = new Image();
  img.alt = 'Logo';
  img.onload = () => {
    /* Fill the mark, never replace it. replaceWith() took #brandMark out of
       the document altogether, so every later attempt to put a chosen logo
       there wrote to an element that no longer existed - which is why a
       picked logo silently did nothing. The element stays; only its contents
       change. */
    LOGO_FRA_SERVER = img.src;
    if (lastBilder().logo) return;   // brukerens eget bilde vinner
    settMerke(img.src);
  };
  img.onerror = () => { /* no logo installed */ };
  img.src = '/logo';
})();

$('denseBtn').onclick = () => {
  const on = document.body.classList.toggle('dense');
  savePrefs({dense: on});
  syncMenuStates();
};

/* Keyboard navigation through the points list — arrow keys move the
   selection and scroll it into view, which is how anyone works through a
   few hundred points quickly. */
/* Streken som glir med piltastene.

   Den ligger i punktruta og flyttes ved aa sette top og height - begge har en
   overgang, saa den glir i stedet for aa hoppe. Bare ved tastatur: bruker du
   musa vet du selv hvor du trykket. */
function flyttMarkor(tr) {
  const wrap = document.getElementById('pointsWrap');
  if (!wrap) return;
  let m = document.getElementById('radmarkor');
  if (!m) {
    m = document.createElement('div');
    m.id = 'radmarkor';
    m.setAttribute('aria-hidden', 'true');
    wrap.appendChild(m);
  }
  if (!tr || bevegelseAv()) { m.classList.remove('paa'); return; }
  m.style.top = tr.offsetTop + 'px';
  m.style.height = tr.offsetHeight + 'px';
  m.classList.add('paa');
}

function skjulMarkor() {
  const m = document.getElementById('radmarkor');
  if (m) m.classList.remove('paa');
}

function moveSelection(step) {
  const rows = visiblePoints();
  if (!rows.length) return;
  let i = rows.findIndex(p => p.objid === S.selected);
  i = i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + step));
  selectPoint(rows[i].objid);
  requestAnimationFrame(() => {
    const tr = document.querySelector(`#pointsWrap tbody tr[data-o="${CSS.escape(rows[i].objid)}"]`);
    if (tr) { tr.scrollIntoView({block: 'nearest'}); flyttMarkor(tr); visRadVerktoy(tr); }
  });
}

/* Settet foelger raden under peker. Delegert, saa det koster ingenting per
   rad - og det er hele poenget med aa ha bare ett. */
document.addEventListener('mouseover', e => {
  const wrap = document.getElementById('pointsWrap');
  if (!wrap || !e.target.closest) return;
  if (!wrap.contains(e.target)) { skjulRadVerktoy(); return; }
  if (e.target.closest('#radVerktoy')) return;   // ikke skjul mens du sikter
  const tr = e.target.closest('#pointsWrap tbody tr[data-o]');
  if (tr) visRadVerktoy(tr); else skjulRadVerktoy();
}, true);

document.addEventListener('mousedown', e => {
  const m = document.getElementById('radmeny');
  if (m && !m.contains(e.target)) lukkRadmeny();
}, true);

// Musa slaar av tastaturmarkoeren - to markeringer som konkurrerer er verre
// enn en.
document.addEventListener('mousedown', e => {
  if (e.target.closest && e.target.closest('#pointsWrap')) skjulMarkor();
}, true);

document.addEventListener('keydown', e => {
  const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName);

  /* ? aapner hurtigtastene. Det er konvensjonen i alt som er tastaturdrevet,
     og hjelpa fantes allerede - den hadde bare ingen tast. */
  if (!typing && (e.key === '?' || (e.key === '/' && e.shiftKey))) {
    e.preventDefault(); $('helpBtn').click(); return;
  }

  // NABO og NABU er egne sider med egne taster. Det som gjelder tabellen her hører hjemme her.
  const side = document.body.classList.contains('side-nabo') || document.body.classList.contains('side-bog');
  if (side && !(e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && ['k', 'f', ','].includes(e.key.toLowerCase())))) return;

  // Sekvenser (g d, g p, ...) foer alt annet, men aldri mens noen skriver.
  if (!typing && sekvensTast(e)) { e.preventDefault(); return; }

  // B3: handlingene som gjelder punktet du staar paa.
  if ((e.ctrlKey || e.metaKey) && e.key === '.') {
    e.preventDefault(); apneRadmeny(); return;
  }
  // B4: mellom rutene. F6 sykler, Ctrl+1/2/3 gaar rett dit.
  if (e.key === 'F6') { e.preventDefault(); hoppRute(e.shiftKey ? -1 : 1); return; }
  if ((e.ctrlKey || e.metaKey) && ['1', '2', '3'].includes(e.key)) {
    e.preventDefault(); gaaTilRute(+e.key - 1); return;
  }
  if (e.key === 'Escape' && document.getElementById('radmeny')) {
    e.preventDefault(); lukkRadmeny(); return;
  }

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing) {
    e.preventDefault(); toggleSelectAll(); return;
  }
  // Ctrl+K works while typing too: it is the way out of any field, which is
  // the point of a palette.
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    $('cmdOverlay').hidden ? openCmd() : closeCmd();
    return;
  }
  if (e.key === '/' && !typing) { e.preventDefault(); $('q').focus(); return; }
  if (e.key === '?' && !typing) { e.preventDefault(); openGlobal(); return; }
  /* Ctrl+D is the browser's bookmark key, which is worth taking here: the
     tool fills the window, and a bookmark to 127.0.0.1 helps nobody. */
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
    e.preventDefault(); diagApne(); return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); openGlobal(); return; }
  // The key every Mac and Windows app has for settings.
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && $('naboOverlay').hidden) {
    const k = e.key.toLowerCase();
    if (e.key === ',') { e.preventDefault(); $('temaBtn')?.click(); return; }
  }
  if (e.key === 'Escape') {
    // An open menu sits on top of everything, so it goes first.
    if (MENUS.some(([, pop]) => !$(pop).hidden)) { closeMenus(); return; }
    if (!$('diagOverlay').hidden) { diagLukk(); return; }
    if (!$('cmpOverlay').hidden) { closeSammenlign(); return; }
    if (!$('raportOverlay').hidden) { closeRapport(); return; }
    if (!$('temaOverlay').hidden) { closeTema(); return; }
    if (!$('schOverlay').hidden) { closeSchedules(); return; }
    if (!$('edeOverlay').hidden) { closeEde(); return; }
    if (!$('cmdOverlay').hidden) { closeCmd(); return; }
    if (!$('colsOverlay').hidden) { closeCols(); return; }
    if (!$('gsOverlay').hidden) { closeGlobal(); return; }
    if (!$('zoomOverlay').hidden) { closeZoom(); return; }
    if (!$('helpPop').hidden) { $('helpPop').hidden = true; $('helpBtn').focus(); return; }
    $('q').blur(); return;
  }
  if (typing || e.ctrlKey || e.metaKey) return;
  if (e.key.toLowerCase() === 'z') { e.preventDefault(); $('zoomOverlay').hidden ? openZoom() : closeZoom(); return; }

  if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1); }
  else if (e.key === 'PageDown') { e.preventDefault(); moveSelection(15); }
  else if (e.key === 'PageUp') { e.preventDefault(); moveSelection(-15); }
  else if (e.key === ' ' && S.selected) { e.preventDefault(); togglePin(S.selected); }
  else if (e.key.toLowerCase() === 'l') { S.live ? stopPolling() : startPolling(); }
});

/* Restore what the user last used so the tool opens ready to work. */
(function restore() {
  const p = loadPrefs();
  if (p.range) $('rangeInput').value = p.range;
  /* Auto replaced "Sweep - grundig" as the default. A saved grundig from
     before is just the old default, so it moves over once; anything chosen
     after that is kept. */
  if (p.mode && !(p.mode === 'unicast_sweep' && !p.modeV2)) $('modeSel').value = p.mode;
  if (!p.modeV2) savePrefs({modeV2: true, mode: $('modeSel').value});
  if (p.pollInt) $('pollInt').value = p.pollInt;
  if (p.covModus && $('covModus')) $('covModus').value = p.covModus;
  syncLiveValg();
  if (p.dense) document.body.classList.add('dense');
})();
$('rangeInput').addEventListener('change', e => {
  savePrefs({range: e.target.value.trim()});
  // A site scanned before remembers how: a building behind a BBMD is scanned
  // through it again, a hotel VPN gets the thorough sweep it needed.
  const nokkel = parseRanges(e.target.value).sort().join(' ');
  const modus = (MINNE[nokkel] || {}).modus;
  if (modus && [...$('modeSel').options].some(o => o.value === modus) && $('modeSel').value !== modus) {
    $('modeSel').value = modus;
    savePrefs({mode: modus});
    toast(T(`Bruker ${$('modeSel').selectedOptions[0].textContent} som sist på dette anlegget`, `Using ${$('modeSel').selectedOptions[0].textContent} as last time at this plant`));
  }
});
$('modeSel').addEventListener('change', e => savePrefs({mode: e.target.value}));
$('pollInt').addEventListener('change', e => savePrefs({pollInt: e.target.value}));

let rsTimer;
window.addEventListener('resize', () => {
  clearTimeout(rsTimer);
  rsTimer = setTimeout(() => { clampPanes(); if (S.points.length) renderPoints(); }, 140);
});

initMenus();
syncMenuStates();
initSplitters();
brukTema();
hentMinne();
renderRangeSuggestions();
renderWatch();
renderDevices();

/* Open ready to work: bind an interface immediately rather than making the
   user discover that "Skann" is disabled until they press a connect button. */
(async function boot() {
  temaFraValg();
  lastNotater();
  if (loadPrefs().rescan) setTimeout(() => { if (S.connected) rescanStart(); }, 3000);
  const prefs = loadPrefs();
  if (prefs.prefetch === false) PRE.on = false;
  syncPrefetchBtn();
  await loadInterfaces();
  await refreshStatus();
  if (!S.connected) await connectTo($('localAddr').value, {quiet: true});
  if (!S.connected) status('Velg nettverkskort øverst til venstre');
})();


/* ------------------------------------------------------------- diagnose
   The scan answers "what is out there". This answers "why is that one not",
   which is the question you actually have standing next to a controller with
   its IP on a label in front of you.

   Each step is its own request. They take very different times - the port
   check is instant, a BACnet read against a silent address takes the whole
   timeout - and waiting for the slowest before showing any of them would
   throw away the part that is most useful, which is watching where it stops. */
const DIAG_STEG = [['port', () => T('Porten på denne PC-en', 'The port on this PC')], ['kort', () => T('Veien dit', 'The way there')], ['brannmur', () => T('Windows-brannmuren', 'The Windows firewall')],
  ['ping', () => 'Ping'], ['bacnet', () => 'BACnet'], ['tjenester', () => T('Hvem det er', 'Who it is')]];

/* One line a step. What went well is said in a word. What did not, says what to do. */
function diagTegn(i, tilstand, detalj, forklaring, kommando) {
  const el = $('diagSteg').children[i];
  if (!el) return;
  el.className = 'dg-rad ' + tilstand;
  el.innerHTML = `<i class="dg-merke" role="img" aria-label="${({ok: T('i orden', 'fine'), advarsel: T('merk', 'note'), feil: T('stopper her', 'stops here'), gaar: T('sjekker', 'checking')})[tilstand] || ''}"></i>
    <b>${esc(DIAG_STEG[i][1]())}</b><div><span>${esc(detalj || '')}</span>${forklaring && tilstand !== 'ok' ? `<p>${esc(forklaring)}</p>` : ''}${kommando ? `<div class="dg-kode"><code>${esc(kommando)}</code><button type="button" class="btn" data-dgkopi>${strek('kopi')}${T('Kopier', 'Copy')}</button></div>` : ''}</div>`;
  el.hidden = tilstand === 'venter';
}


/* The button beside the range field. It exists because of where the question
   arrives: you are next to a controller, its IP is on a label, and you type
   that IP. Burying the answer two clicks into a menu asks you to know the
   feature is there before you need it, which is backwards.

   Shown only for a single address, because that is the only time it means
   anything, and because a range in the field means you want the scan. */

/* --------------------------------------------------- hide what cannot act
   Called from the two renders that already run whenever this could change,
   so nothing new has to remember to call it. */
function oppdaterSynlighet() {
  const fb = document.querySelector('.filterbar');
  if (fb) fb.hidden = !S.activeDev;
  const wv = document.querySelector('.watch-verktoy'), har = !!(S.watch && S.watch.length);
  if (wv) wv.hidden = !har;
  // A list with nothing in it is not worth the room. The pin stands beside the name of whatever is picked, and the list comes with the first one.
  document.querySelector('.pane-side')?.classList.toggle('uten-fester', !har);
}

function enkeltAdresse(tekst) {
  const t = medPunktum(tekst).trim();
  if (!t || /[\s,;]/.test(t)) return null;          // flere oppforinger = omraade
  const m = t.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:\/32)?$/);
  if (!m) return null;
  if (m[1].split('.').some(d => +d > 255)) return null;
  return t;
}

function oppdaterDiagKjapp() {
  const b = $('diagKjapp');
  if (!b) return;
  const ip = enkeltAdresse($('rangeInput').value);
  b.classList.toggle('vis', !!ip); b.textContent = T('Sjekk\u00a0én', 'Check\u00a0one');          // in the scan field, which the change of language goes around
  /* Out of the tab order while it is invisible: a focus ring landing on
     nothing is worse than the button not being reachable at all. Back in it
     the moment it means something. */
  if (ip) b.removeAttribute('tabindex'); else b.setAttribute('tabindex', '-1');
  b.title = ip ? T('Sjekk ' + ip + ', hvorfor svarer den ikke?', 'Check ' + ip + ', why is it not answering?') : '';
}

let DIAG_GEN = 0;

async function diagKjor() {
  const ip = utenPrefiks($('diagIp').value.trim());
  if (!ip) { $('diagIp').focus(); return; }
  const min = ++DIAG_GEN, knapp = $('diagKjor'), r = {};
  knapp.disabled = true;
  $('diagSteg').innerHTML = DIAG_STEG.map(() => '<li class="dg-rad venter" hidden></li>').join('');
  diagDom('gaar', T(`Sjekker ${ip}`, `Checking ${ip}`), T('Fra denne PC-en og utover, ett ledd om gangen.', 'From this PC and outwards, one link at a time.'));
  try {
    for (let i = 0; i < DIAG_STEG.length; i++) {
      const steg = DIAG_STEG[i][0];
      // Who it is matters only when it is not a BACnet device that says so itself.
      if (steg === 'tjenester' && r.bacnet && r.bacnet.status === 'ok') continue;
      diagTegn(i, 'gaar', T('sjekker…', 'checking…'));
      let d;
      try { d = await api('/api/diagnose', {address: ip, step: steg}); }
      catch (e) { d = {status: 'feil', detalj: T('Kunne ikke spørre serveren', 'Could not ask the server'), forklaring: e.message}; }
      if (min !== DIAG_GEN) return;              // a new check was started
      r[steg] = d;
      diagTegn(i, d.status || 'feil', d.detalj, d.forklaring, d.kommando);
    }
    diagOppsummer(ip, r);
  } finally { if (min === DIAG_GEN) knapp.disabled = false; }
}

/* What it adds up to stands first, in the words you would use to the next person. The steps under it are the reasons. */
function diagDom(tilstand, tittel, tekst, knapper = '') {
  const b = $('diagSvar');
  b.className = 'dg-dom ' + tilstand; b.hidden = false;
  b.innerHTML = `<h3>${esc(tittel)}</h3><p>${esc(tekst)}</p>${knapper ? `<div class="dg-knapper">${knapper}</div>` : ''}`;
}
function diagOppsummer(ip, r) {
  const st = (k) => (r[k] || {}).status, hvem = ((r.tjenester || {}).annet || []), ads = hvem.find(x => x.slag === 'ads'), fox = hvem.find(x => x.slag === 'fox'), porter = (r.tjenester || {}).porter || [];
  const kn = (id, tekst, ekstra = '') => `<button type="button" class="btn${ekstra}" data-dg="${id}">${tekst}</button>`;
  if (st('bacnet') === 'ok') {
    const e = r.bacnet.enhet || {}, navn = e.object_name || T('Enheten', 'The device');
    diagDom('ok', r.bacnet.port ? T(`${navn} svarer på port ${r.bacnet.port}`, `${navn} answers on port ${r.bacnet.port}`) : T(`${navn} svarer`, `${navn} answers`),
      r.bacnet.port ? T(`BACnet går på UDP ${r.bacnet.port} her, ikke 47808. Skriv ${ip}:${r.bacnet.port} når du skanner.`, `BACnet runs on UDP ${r.bacnet.port} here, not 47808. Write ${ip}:${r.bacnet.port} when you scan.`)
        : T('Den er lest herfra nå. Virker noe fortsatt ikke, ligger det et annet sted enn i forbindelsen.', 'It has been read from here now. If something still does not work, it lies somewhere other than the connection.'),
      e.address ? kn('aapne', T('Åpne enheten', 'Open the device'), ' primary') : '');
    S._diagEnhet = e;
    // It answers, so the firewall is no longer a question. What it says stays, what to do about it goes.
    if (r.brannmur && r.brannmur.status !== 'ok') diagTegn(2, r.brannmur.status, r.brannmur.detalj);
  } else if ((r.ping || {}).ruter && st('kort') !== 'feil') diagDom('feil', T('Det finnes ingen vei dit', 'There is no way there'), T(`Ruteren ${r.ping.ruter} svarer at den ikke når ${ip}. Slå på VPN-en eller koble til anleggets nett, og sjekk at adressen er riktig.`, `The router ${r.ping.ruter} answers that it does not reach ${ip}. Turn on the VPN or connect to the network of the plant, and check that the address is right.`));
  else if (st('port') === 'feil') diagDom('feil', T('Et annet program har porten', 'Another program has the port'), T('Så lenge det holder UDP-porten, er det tilfeldig hvem som får svarene. Lukk det først, og sjekk igjen.', 'As long as it holds the UDP port, it is chance who gets the replies. Close it first, then check again.'));
  else if (st('kort') === 'feil') diagDom('feil', T('NABE sender fra feil nettverkskort', 'NABE sends from the wrong adapter'), T('Spørsmålene kommer aldri fram. Koble på nytt, så velger NABE kortet som når adressen.', 'The questions never arrive. Reconnect, and NABE picks the adapter that reaches the address.'), kn('koble', T('Koble på nytt', 'Reconnect'), ' primary'));
  else if (ads) diagDom('merk', T('PLS-en lever, men BACnet svarer ikke', 'The PLC is alive, but BACnet does not answer'), T(`${ads.navn || ip} kjører TwinCAT${ads.versjon ? ' ' + ads.versjon : ''} og har strøm og nett. Da kjører ikke BACnet i programmet, eller så står BACnet-serveren på et annet nettkort i PLS-en.`,
    `${ads.navn || ip} runs TwinCAT${ads.versjon ? ' ' + ads.versjon : ''} and has power and network. Then BACnet is not running in the program, or the BACnet server is on another adapter in the PLC.`));
  else if (fox) diagDom('merk', T('Dette er en Niagara-stasjon', 'This is a Niagara station'), T(`${fox.navn || ip}${fox.versjon ? ', Niagara ' + fox.versjon.split('.').slice(0, 3).join('.') : ''}. Den henter fra regulatorene, og svarer på BACnet bare når den er satt opp til å eksportere punktene sine.`,
    `${fox.navn || ip}${fox.versjon ? ', Niagara ' + fox.versjon.split('.').slice(0, 3).join('.') : ''}. It reads from the controllers, and answers on BACnet only when it is set up to export its points.`), kn('web', T('Åpne nettsiden', 'Open its web page')));
  else if (porter.includes(502)) diagDom('merk', T('Den snakker Modbus, ikke BACnet', 'It speaks Modbus, not BACnet'), T('Port 502 er åpen. Skann adressen etter Modbus-enheter i stedet.', 'Port 502 is open. Scan the address for Modbus devices instead.'), kn('modbus', T('Åpne Modbus', 'Open Modbus'), ' primary'));
  else if (st('ping') === 'ok' || porter.length) diagDom('merk', T('Adressen lever, men BACnet svarer ikke', 'The address is alive, but BACnet does not answer'), T('Veien er i orden. Er det en regulator, er BACnet slått av i den, eller så slipper ikke VPN-en eller brannmuren UDP gjennom.', 'The way there is fine. If it is a controller, BACnet is turned off in it, or the VPN or the firewall does not let UDP through.'), porter.some(p => p === 80 || p === 443) ? kn('web', T('Åpne nettsiden', 'Open its web page')) : '');
  else if (st('kort') === 'advarsel') diagDom('feil', T('Ingenting svarer, og adressen ligger på et annet nett', 'Nothing answers, and the address is on another network'), T('Den må rutes. Er VPN-en på, og står du på riktig nettverkskort?', 'It has to be routed. Is the VPN on, and are you on the right adapter?'));
  else diagDom('feil', T('Ingenting svarer', 'Nothing answers'), T('Sjekk strøm, kabel og VLAN, og at IP-en er riktig. Noen regulatorer svarer aldri på ping, så sjekk helst en adresse du vet virker i samme slengen.', 'Check power, cable and VLAN, and that the IP is right. Some controllers never answer ping, so check an address you know works while you are at it.'));
}
document.addEventListener('click', async (e) => {
  const kopi = e.target.closest && e.target.closest('[data-dgkopi]'), b = e.target.closest && e.target.closest('[data-dg]');
  if (kopi) { try { await navigator.clipboard.writeText(kopi.previousElementSibling.textContent); toast(T('Kopiert. Lim inn i PowerShell som administrator.', 'Copied. Paste it into PowerShell as administrator.')); } catch { toast(T('Kunne ikke kopiere', 'Could not copy'), true); } return; }
  if (!b) return;
  const ip = utenPrefiks($('diagIp').value.trim()), hva = b.dataset.dg;
  if (hva === 'aapne') {
    const d = S._diagEnhet; if (!d || !d.address) return;
    if (!S.devices.some(x => x.address === d.address)) { S.devices.push(d); merkHvem(d); ordneEnheter(); renderDevices(); }
    diagLukk(); selectDevice(d.address);
  } else if (hva === 'koble') { diagLukk(); kobleTilPaaNytt(); }
  else if (hva === 'modbus') { diagLukk(); window.aapneModbus(); const f = document.querySelector('#modbusOverlay input'); if (f) f.value = ip; }
  else if (hva === 'web') { const x = await api('/api/webside', {address: ip}).catch(err => ({error: err.message})); if (x.status === 'done') toast(T(`Åpner ${x.url}`, `Opening ${x.url}`)); else toast(x.error || T('Fant ingen nettside', 'Found no web page'), true); }
});

function diagApne(ip, kjorStraks) {
  const o = $('diagOverlay');
  if (!o) return;
  o.hidden = false;
  $('diagSteg').innerHTML = '';
  $('diagSvar').hidden = true;
  const f = $('diagIp');
  f.value = ip || f.value || '';
  f.focus();
  f.select();
  /* Opened from the field with an address already in it, the next click would
     only ever be Check. Asking for it is a step that carries no decision. */
  if (kjorStraks && f.value.trim()) diagKjor();
}
function diagLukk() { const o = $('diagOverlay'); if (o) { o.hidden = true; DIAG_GEN++; } }

(function diagKoble() {
  const mb = $('diagBtn'); if (mb) mb.onclick = () => { closeMenus(); diagApne(); };
  const kb = $('diagKjapp');
  if (kb) kb.onclick = () => diagApne(enkeltAdresse($('rangeInput').value), true);
  const ri = $('rangeInput');
  if (ri) { ri.addEventListener('input', oppdaterDiagKjapp); oppdaterDiagKjapp(); }
  const k = $('diagKjor'); if (k) k.onclick = diagKjor;
  const l = $('diagClose'); if (l) l.onclick = diagLukk;
  const f = $('diagIp');
  if (f) f.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); diagKjor(); } };
  const o = $('diagOverlay');
  if (o) o.onclick = (e) => { if (e.target === o) diagLukk(); };
})();

/* ==========================================================================
   Keyboard containment for the overlays, and a guard on unsaved work

   Eleven overlays carry role="dialog" aria-modal="true". Nothing enforced it:
   Tab walked straight out of the dialog and into the page behind, where the
   focused control was hidden under the backdrop. aria-modal was a promise the
   page did not keep, which is worse than not making it - a screen reader is
   told the rest of the page is inert while the keyboard proves it is not.

   The overlays are toggled by `hidden` in forty-three places and share no
   open/close function, so this hangs off the attribute rather than off those
   forty-three sites. Nothing else has to remember to call it. */

(function fokusfelle() {
  const FOKUSERBAR = [
    'a[href]', 'button:not([disabled])', 'input:not([disabled])',
    'select:not([disabled])', 'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  const OVERLEGG = '.gs-overlay, .zoom-overlay';

  let forrige = null;

  const apenDialog = () => {
    const alle = document.querySelectorAll(OVERLEGG);
    for (let i = alle.length - 1; i >= 0; i--) {
      if (!alle[i].hidden) return alle[i];   // den øverste, om flere er åpne
    }
    return null;
  };

  const iDialog = (d) => [...d.querySelectorAll(FOKUSERBAR)]
    .filter(el => el.offsetParent !== null || el === document.activeElement);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const d = apenDialog();
    if (!d) return;
    const f = iDialog(d);
    if (!f.length) return;
    const forst = f[0], sist = f[f.length - 1];
    if (!d.contains(document.activeElement)) {
      e.preventDefault();
      (e.shiftKey ? sist : forst).focus();
    } else if (e.shiftKey && document.activeElement === forst) {
      e.preventDefault();
      sist.focus();
    } else if (!e.shiftKey && document.activeElement === sist) {
      e.preventDefault();
      forst.focus();
    }
  }, true);

  /* Several dialogs already focus a field of their own when they open - the
     command palette its search box, the site dialog its name field. This waits
     a frame and only steps in when nothing took focus, so those keep winning. */
  const obs = new MutationObserver((muts) => {
    for (const m of muts) {
      const d = m.target;
      if (d.classList.contains('nabo-side')) continue;                // a page of its own, not a dialog: nothing takes the hand there
      if (!d.hidden) {
        forrige = document.activeElement;
        requestAnimationFrame(() => {
          if (d.hidden || d.contains(document.activeElement)) return;
          const f = iDialog(d)[0];
          if (f) f.focus();
        });
      } else if (forrige && document.contains(forrige) && forrige.offsetParent !== null) {
        forrige.focus();
        forrige = null;
      }
    }
  });
  for (const d of document.querySelectorAll(OVERLEGG)) {
    obs.observe(d, {attributes: true, attributeFilter: ['hidden']});
  }
})();


/* Typing a handover note at a site and closing the window used to lose it
   without a word. The browser only allows this prompt when the page has been
   interacted with, which it always has by the time there is a note to lose. */
(function ulagretVern() {
  const ulagret = () => {
    const ta = document.getElementById('devNote');
    if (!ta || !S.activeDev) return false;
    try {
      return ta.value !== noteFor(S.activeDev);
    } catch (e) {
      return false;
    }
  };

  window.addEventListener('beforeunload', (e) => {
    if (!ulagret() && !S.job) return;
    e.preventDefault();
    e.returnValue = '';        // teksten bestemmer nettleseren, ikke vi
  });
})();

/* ==========================================================================
   Language

   The interface is written in Norwegian, inline, in about 3500 string
   literals across this file. Wrapping every one of them in a lookup would
   have been 3500 edits through code that is otherwise working, so the
   translation happens on the way out instead: the DOM is swept and any text
   that matches a dictionary entry exactly is replaced.

   Sweeping has one property that matters more than the saved edits: plant
   data passes through untouched. A device called "Skann" is not a phrase in
   the dictionary as a whole text node unless it is exactly that, and point
   names, IP addresses and values never match, so nothing a controller
   reports can be mangled by a language switch.

   What it cannot do is translate a sentence that was built around a value -
   "5 enheter i 2 områder". Those are handled by MONSTER below, pattern by
   pattern, and anything not covered stays in Norwegian rather than coming
   out half-translated. */

const ORDBOK = {
  'Punktlisten som en Excel-fil: tall som tall, fast overskrift og filter':
    'The point list as an Excel file: numbers as numbers, a fixed header and a filter',
  'Mellomrom betyr og: RT601 tilluft finner punkter med begge ordene. -ord utelater. "to ord" søker som frase. Verdi: >25, <=10, =0 eller 20..22.':
    'A space means and: RT601 supply finds points with both words. -word leaves out. "two words" searches as a phrase. Value: >25, <=10, =0 or 20..22.',
  'Søk ved oppstart': 'Search on start',
  'Lest': 'Read',
  'Søk i anlegget': 'Search the plant',
  'Garderobe…': 'Wardrobe…',
  'Klær til NABE og NABO, låst opp av arbeid': 'Clothes for NABE and NABO, unlocked by work',
  'Søk i alle punkter på alle enheter som er lest (Ctrl+F)': 'Search every point on every device read (Ctrl+F)',
  'Skanner kabelen inn i anlegget, eller anlegget du var på sist, når NABE åpnes':
    'Scans the cable into the plant, or the site you were at last, when NABE opens',
  'Menyer, dialoger, temabytte og NABE selv beveger seg. Følger Windows til du velger her':
    'Menus, dialogs, the theme switch and NABE himself move. Follows Windows until you choose here',
  'med feil': 'with a fault',
  'Prioritetsarray': 'Priority array',
  'Variabel-fil…': 'Variabel file…',
  'Punkt': 'Point',
  'avvik': 'difference',
  'Ett eller flere IP-områder: 10.75.1.0/24, én IP, eller 10.75.1.10-40. Skill dem med komma, semikolon eller mellomrom, de skannes etter tur inn i én liste. I BBMD-modus: IP-en til BBMD-en.':
    'One or more IP ranges: 10.75.1.0/24, one IP, or 10.75.1.10-40. Separate them with commas, semicolons or spaces - they are scanned in turn into one list. In BBMD mode: the IP of the BBMD.',
  'Auto: Who-Is på eget subnett, grundig sweep over VPN og rutet nett. BBMD: skriv IP-en til BBMD-en og få hele anlegget - også MS/TP bak rutere - uten å treffe naboanleggene på samme VPN.':
    'Auto: Who-Is on your own subnet, a thorough sweep over VPN and routed networks. BBMD: type the IP of the BBMD and get the whole plant - MS/TP behind routers too - without touching the neighbours on the same VPN.',
  /* --- top bar and scanning --- */
  'Skann': 'Scan',
  'Avbryt': 'Cancel',
  'Sweep: grundig': 'Sweep: thorough',
  'BBMD: via én IP': 'BBMD: via one IP',
  'Sweep: rask': 'Sweep: fast',
  'Laster nettverkskort…': 'Loading adapters…',
  'Nettverkskortet forespørslene sendes fra': 'The adapter requests are sent from',
  'Bytt mellom mørk og lys visning': 'Switch between dark and light',
  'Valgt punkt': 'Selected point', 'Bytt visning': 'Switch appearance',
  'Hurtigtaster': 'Keyboard shortcuts',
  'Mer': 'More',

  /* --- panes --- */
  'Enheter': 'Devices',
  'Punkter': 'Points',
  'Overvåking': 'Watch',
  'Inspektør': 'Inspector',
  'Ingen enhet valgt': 'No device selected',
  'Ingen enheter': 'No devices',
  'Velg en enhet for å laste punkter': 'Select a device to load points',
  'Velg et punkt': 'Select a point',
  'Koble til og skann et IP-område': 'Connect and scan an IP range',

  /* --- getting started ---
     A bold word inside a sentence splits it into several text nodes, so
     these are the fragments as they actually reach the DOM, not the
     sentences as they read in the source. */
  'Kom i gang': 'Getting started',
  'Prøv øvingsbygget': 'Try the practice building',
  'ikke fra NABE': 'not from NABE',
  'Uten system': 'No system',
  'Står fortsatt overstyrt av deg': 'Still overridden by you',
  'Lag Variabel-fil': 'Make Variabel file',
  'Brannmuren': 'Firewall',
  'Fredag etter to. Ingen nye overstyringer nå, ok?': 'Friday after two. No new overrides now, ok?',
  'Sen kveld med igangkjøring? Jeg holder deg med selskap.': 'Late commissioning night? I will keep you company.',
  'Hvem banker?': 'Who is knocking?',
  'Tidlig ute. Kaffen er ikke ferdig ennå.': 'Early start. The coffee is not ready yet.',
  'Det er deg selv. Du svarer ikke på Who-Is.': 'That is you. You do not answer Who-Is.',
  'Google har ingen BACnet. Vi har sjekket.': 'Google has no BACnet. We checked.',
  'Cloudflare heller ikke.': 'Neither does Cloudflare.',
  'Klassikeren. Ruteren i hvert eneste teknisk rom.': 'The classic. The router in every plant room.',
  'Alle sammen, ja.': 'Everybody, yes.',
  'Overalt og ingensteds.': 'Everywhere and nowhere.',
  'Seksten millioner adresser. Ta med matpakke.': 'Sixteen million addresses. Pack a lunch.',
  'Det er en port, ikke et punkt.': 'That is a port, not a point.',
  '47808 i heks. Du kan protokollen.': '47808 in hex. You know your protocol.',
  'Feil app.': 'Wrong app.',
  'Hei.': 'Hi.',
  'Prøv F1. Eller ? øverst til høyre.': 'Try F1. Or the ? top right.',
  'Prøv ? øverst til høyre.': 'Try the ? top right.',
  'Ingen kaffemaskin på dette anlegget. Jeg har sjekket alle objektene.': 'No coffee machine on this site. I checked every object.',
  'Prioritet 1. Livsfarlig modig.': 'Priority 1. Dangerously brave.',
  'Prioritet 16. Regulatoren vinner uansett.': 'Priority 16. The controller wins anyway.',
  'Svaret på alt. Men hva var spørsmålet?': 'The answer to everything. But what was the question?',
  'Det var et stort tall. Sikker på enheten?': 'That is a big number. Sure about the unit?',
  'Én regulator. Litt ensomt.': 'One controller. A bit lonely.',
  'Sju. Akkurat som dvergene.': 'Seven. Like the dwarfs.',
  'Ingen feil på denne regulatoren. Hvem igangkjørte den?': 'No faults on this controller. Who commissioned it?',
  'Sterkt lys. Godt jeg hadde med solbriller.': 'Bright. Good thing I brought sunglasses.',
  'B, A … cnet. +30 liv.': 'B, A … cnet. +30 lives.',
  'Det er aldri BACnet. Bortsett fra når det er BACnet.': 'It is never BACnet. Except when it is BACnet.',
  'MS/TP: mye styr, til pass.': 'MS/TP: Mostly Slow, Terribly Patient.',
  'Har du sjekket at kabelen står i?': 'Have you checked the cable is plugged in?',
  '47808. Fint tall.': '47808. Lovely number.',
  'Jeg ser deg.': 'I see you.',
  'Instans 4194303? Det er meg. Det er alle.': 'Instance 4194303? That is me. That is everyone.',
  'Hvem satte denne på prioritet 1?': 'Who put this on priority 1?',
  'Jeg var også bare en sweep en gang.': 'I was just a sweep once, too.',
  'Kaffe først, igangkjøring etterpå.': 'Coffee first, commissioning after.',
  'Ok. Nå holder det.': 'Right. That is enough.',
  'Ikke nå. Jeg teller.': 'Not now. I am counting.',
  'Ingen svarte. Det er ikke personlig.': 'Nobody answered. It is not personal.',
  'Sterkt lys her inne.': 'Bright in here.',
  'Ja. Enda en BACnet-explorer.': 'Yes. Another BACnet explorer.',
  'YABE var opptatt.': 'YABE was taken.',
  'Har du prøvd å slå den av og på igjen?': 'Have you tried turning it off and on again?',
  'Prioritet 8. Selvfølgelig.': 'Priority 8. Obviously.',
  'Who-Is? Jeg er NABE.': 'Who-Is? I am NABE.',
  'Klokka på den WAGO-en står fortsatt i 2000.': 'That WAGO still thinks it is the year 2000.',
  'Husk å frigi før du går hjem.': 'Remember to release before you go home.',
  'Skriv': 'Write',
  'Skriv området i feltet over, f.eks.': 'Type the range in the field above, e.g.',
  ', én IP eller': ', one IP or',
  '. Nettverkskortet velges selv.': '. The network adapter is picked for you.',
  'Enhetene glir inn her etter hvert som de svarer.': 'Devices glide in here as they answer.',
  'Sjekk at': 'Check that',
  'Fra': 'From',
  ', f.eks.': ', e.g.',
  'Trykk': 'Press',
  'Skriv en IP, et område eller navnet på et anlegg øverst til venstre. NABE velger nettverkskort selv.':
    'Type an IP, a range or a site name at the top left. NABE picks the adapter itself.',
  'Trykk Enter eller Skann. Anlegg du har vært på står under feltet.':
    'Press Enter or Scan. Sites you have visited are listed under the field.',
  'Hopp til skannefeltet': 'Jump to the scan field',
  'Åpne NABO, naboen': 'Open NABO, the neighbour',
  'Klikk en enhet for å laste punktene.': 'Click a device to load its points.',
  'Klikk et punkt for detaljer, trend og skriving.':
    'Click a point for details, trend and writing.',

  /* --- search and filtering --- */
  'Søk i punkter': 'Search points',
  'Søk i tabellen (/)': 'Search the table (/)',
  'Kurver sammen…': 'Curves together…',
  'Søk i punkter, enheter og handlinger…': 'Search points, devices and actions…',
  'Søk i alle enheter samtidig': 'Search every device at once',
  'Søk etter handling eller enhet…': 'Search for an action or a device…',
  'Kommandopalett: alt verktøyet kan gjøre, ett søkefelt':
    'Command palette: everything the tool can do, one search field',
  'Alle typer': 'All types',
  'Filter': 'Filter',
  'Visninger': 'Views',
  'Lagrede visninger: filter, sortering og kolonner under ett navn':
    'Saved views: filter, sorting and columns under one name',
  'Denne lista': 'This list',
  'Kun med feil': 'Only with a fault',
  'Kun ute av drift': 'Only out of service',
  'Kun endret siden snapshot': 'Only changed since the snapshot',
  'Bare det som er ulikt': 'Only what differs',
  'Kun i alarm': 'Only in alarm',
  'Kun overstyrte': 'Only overridden',
  'Kun skrivbare': 'Only writable',
  'Bare med verdi': 'Only with a value',
  'kun verdier': 'values only',
  'leverandør': 'vendor',
  'IP-område': 'IP range',
  'ingen felles start': 'no common prefix',
  'På, men punktnavnene her har ingen felles start å utelate':
    'On, but the point names here have no common prefix to drop',

  /* --- table and selection --- */
  'Kopier': 'Copy',
  'Tøm': 'Clear',
  'Tøm utvalg': 'Clear selection',
  'Tøm overvåkingslista': 'Clear the watch list',
  'Velg enkeltrad. Shift for område, Ctrl+A alle':
    'Single row. Shift for a range, Ctrl+A for all',
  'Ctrl-klikk': 'Ctrl-click',
  'Ctrl-klikk for enkeltrader, Shift for område, Ctrl+A for alle':
    'Ctrl-click for single rows, Shift for a range, Ctrl+A for all',
  'Dra for å endre bredde, dobbeltklikk for å nullstille':
    'Drag to resize, double-click to reset',
  'Dra for å endre rekkefølge. Overskriftene i tabellen er uendret.':
    'Drag to reorder. The table headings are unchanged.',
  'Skjuler den delen av navnet alle punkter deler':
    'Hides the part of the name every point shares',
  'Punktnavn forkortes av/på i ⋯-menyen.': 'Point names are shortened on/off in the ⋯ menu.',

  /* --- live and watch --- */
  'Live av': 'Live off',
  'Fest punkter med ☆ eller mellomrom. De følges live, også fra andre enheter.':
    'Pin points with ☆ or space. They are followed live, from other devices too.',
  'Live på': 'Live on',
  'Live av/på': 'Live on/off',
  'Start/stopp live-oppdatering (L)': 'Start/stop live updating (L)',
  'Les punktene fra enheten på nytt': 'Read the points from the device again',
  'Fest punkt til overvåking': 'Pin the point to the watch list',
  'Fest punkter med ☆ for å følge dem live på tvers av enheter':
    'Pin points with ☆ to follow them live across devices',
  'Zoom: stor visning av valgt punkt': 'Zoom: large view of the selected point',

  /* --- menu: sites --- */
  'Anlegg': 'Sites',
  'Anlegg jeg har vært på': 'Sites I have visited',

  'Sammenlign to enheter…': 'Compare two devices…',

  /* --- menu: network --- */
  'Nettverk': 'Network',
  'Overvåk nettet': 'Watch the network',
  'Søker jevnlig etter enheter som faller inn og ut':
    'Looks regularly for devices that come and go',
  'Følg med i bakgrunnen': 'Keep watch in the background',
  'Leser rolig videre når vinduet ligger bak de andre, så du kan spole tilbake til det som skjedde': 'Reads calmly on while the window is behind the others, so that you can rewind to what happened',
  'Forhåndsles enheter': 'Pre-read devices',
  'Hva skannet leter etter': 'What the scan looks for',
  'Vis protokoll': 'Show protocol',
  'Leser de andre enhetene i bakgrunnen etter et skann':
    'Reads the other devices in the background after a scan',
  'Grupper enheter': 'Group devices',
  'Etter nett når flere er skannet, ellers etter leverandør':
    'By network when several are scanned, otherwise by vendor',

  /* --- menu: view and settings --- */
  'Vis': 'View',
  'Verktøy': 'Tools',
  'Overvåk': 'Monitor',
  'Nett': 'Network',
  'Tilkobling': 'Connection',
  'Sikkerhet': 'Safety',
  'Siden sist': 'Since last time',
  'Rapport og eksport': 'Report and export',
  'Binder hvert kort som er i bruk på nytt, uten å miste de andre anleggene': 'Binds every adapter in use again, without losing the other sites',
  'Flere rader på skjermen, mindre luft': 'More rows on screen, less air',
  'Endringer vises med en gang og lagres på denne maskinen. Lys og mørk visning huskes hver for seg.':
    'Changes apply at once and are stored on this machine. Light and dark are remembered separately.',
  'Blokkerer all skriving til anlegget': 'Blocks all writing to the plant',
  'Lesemodus': 'Read-only mode',

  /* --- export --- */
  'Eksport': 'Export',
  'Eksporter loggede verdier som CSV': 'Export logged values as CSV',
  'Endret siden snapshot…': 'Changed since the snapshot…',
  'EDE mot anlegg': 'EDE against the plant',
  'Ta med trendlogger, programmer og enhetsobjektet':
    'Include trend logs, programs and the device object',
  'Lagre til fil': 'Save to a file',
  'Hent fra fil': 'Load from a file',

  /* --- writing --- */
  'Dobbeltklikk på verdi': 'Double-click a value',
  'Skriv til et skrivbart punkt, bekreftelsen kommer som vanlig':
    'Write to a writable point, the confirmation appears as usual',
  'Skriv Null til valgt prioritet på alle markerte punkter':
    'Write Null at the chosen priority on every selected point',
  'Prioritet som frigis': 'Priority to release',
  'Handlinger for punktet du står på': 'Actions for the point you are on',

  /* --- navigation --- */
  'Bla mellom punkter': 'Move between points',
  'Hopp 15 punkter': 'Jump 15 points',
  'Neste rute: enheter, punkter, overvåking': 'Next pane: devices, points, watch',
  'Rett til en rute': 'Straight to a pane',
  'Gå til enheter, punkter, overvåking, søk': 'Go to devices, points, watch, search',

  /* --- generic --- */
  'Lukk': 'Close',
  'Kopier som tekst': 'Copy as text',
  'Lukk (Esc)': 'Close (Esc)',
  'lukk': 'close',
  'velg': 'select',
  'kjør': 'run',
  'mot': 'to',
  'enhet': 'device',
  'enheter': 'devices',
  'punkt': 'point',
  'punkter': 'points',
  'vist': 'shown',

  /* --- the rest of the interface --- */
  'Kobler til': 'Connecting',
  'Kobler til…': 'Connecting…',
  'Klarte ikke koble til': 'Could not connect',
  'Kunne ikke starte': 'Could not start',
  'Sender fra': 'Sending from',
  'Denne PC-en:': 'This PC:',
  'Forbindelsen ble gjenopprettet: sender fra': 'The connection is back, sending from',
  'Kontakt gjenopprettet: sender fra': 'Contact restored: sending from',
  'Kontakt gjenopprettet: velg nettverkskort': 'Contact restored: pick an adapter',
  'Mistet kontakt med NABE på denne PC-en': 'Lost contact with NABE on this PC',
  'Ingen kontakt med NABE på denne PC-en. Er programmet lukket?': 'No contact with NABE on this PC. Has the program been closed?',
  'Uventet svar fra serveren (ikke JSON)': 'Unexpected reply from the server (not JSON)',
  'Velg nettverkskort øverst til venstre': 'Pick an adapter at the top left',
  'Fant ingen nettverkskort': 'Found no adapters',
  'Kunne ikke lese nettverkskort': 'Could not read the adapters',
  'Skriv inn et IP-område': 'Enter an IP range',
  'Ingen enheter svarte': 'No devices answered',
  'Ukjent område': 'Unknown range',
  'Skann på nytt': 'Scan again',
  'Prøv igjen': 'Try again',
  'Velg en annen enhet': 'Pick another device',
  'Svarer denne adressen på ping?': 'Does this address answer a ping?',
  'Søker…': 'Searching…',
  'Overvåker nettet i bakgrunnen': 'Watching the network in the background',
  'Søk etter enheter nå': 'Look for devices now',
  'Koble til på nytt': 'Reconnect',
  'Laster punkter…': 'Loading points…',
  'Leser verdier fra': 'Reading values from',
  'Leser beskrivelser fra': 'Reading descriptions from',
  'Leser objektliste fra': 'Reading the object list from',
  'Avslutter skannet før': 'Ending the scan before reading',
  'noen sekunder, så leses den': 'a few seconds, then it is read',
  'Leser tilstandstekster fra': 'Reading state texts from',
  'Leser av/på-tekster fra': 'Reading on/off texts from',
  'Leser ukeprogram fra': 'Reading the schedule from',
  'leser verdier': 'reading values',
  'leser av/på-tekster': 'reading on/off texts',
  'Fortsetter lastingen som allerede var i gang…': 'Continuing the load that was already running…',
  'venter på svar fra enheten…': 'waiting for the device to answer…',
  'Kunne ikke lese enheten': 'Could not read the device',
  'Feil ved lesing': 'Read failed',
  'Enheten svarte ikke på egenskapsforespørselen.': 'The device did not answer the property request.',
  'Ingen svar fra enheten på dette punktet': 'No answer from the device for this point',
  'Ingenting er lest fra enheten.': 'Nothing has been read from the device.',
  'Les punktet på nytt': 'Read the point again',
  'Forhåndsleser enheter i bakgrunnen': 'Pre-reading devices in the background',
  'Forhåndsles enheter i bakgrunnen': 'Pre-read devices in the background',
  'Forhåndslesing av enheter er av': 'Pre-reading devices is off',
  'Flere enheter svarer på denne ID-en': 'Several devices answer this ID',
  'Forespørsler treffer den som svarer først, så lesinger og skrivinger': 'Requests reach whichever answers first, so reads and writes',
  'kan lande på feil sentral.': 'can land on the wrong controller.',
  'Ingen treff': 'No matches',
  'Ingen punkter': 'No points',
  'Ingen punkter valgt': 'No points selected',
  'Ingen punkter i overvåkingen': 'No points on the watch list',
  'Ingen skrivbare punkter valgt': 'No writable points selected',
  'Ingen handling matcher': 'No action matches',
  'Ingen ur matcher': 'No schedule matches',
  'Ingen lagret ennå': 'None saved yet',
  'Ingen skrivinger logget': 'No writes logged',
  'Loggen er tom': 'The log is empty',
  'ingen skift i dag': 'no periods today',
  'Velg et punkt først': 'Pick a point first',
  'Åpne en enhet først': 'Open a device first',
  'Velg to forskjellige enheter': 'Pick two different devices',
  'Skriv verdi': 'Write value',
  'Skriv verdi…': 'Write value…',
  'Ny verdi for': 'New value for',
  'Enheten står nå på:': 'The device is now at:',
  'Nå:': 'Now:',
  'Dette endrer et anlegg i drift. Fortsette?': 'This changes a plant in operation. Continue?',
  'Blir stående til du frigir den.': 'It stays until you release it.',
  'Frigis automatisk etter': 'Released automatically after',
  'Frigjør prioriteten automatisk etter valgt tid': 'Releases the priority automatically after the chosen time',
  'Frigi valgte punkter': 'Release the selected points',
  'Skriv Null: frigjør prioriteten': 'Write Null: releases the priority',
  'Punktene faller tilbake til anleggets egen styring.': 'The points fall back to the plant’s own control.',
  'Kommanderbart punkt: kan skrives': 'Commandable point: can be written',
  'Lesemodus er på: skriving er blokkert': 'Read-only mode is on, writing is blocked',
  'Lesemodus på: skriving blokkert': 'Read-only: writing blocked',
  'Ukeprogram': 'Schedule',
  'Åpne ukeprogram': 'Open the schedule',
  'Ukeprogram: vis og rediger': 'Schedule: view and edit',
  'Ukeprogrammet er ikke lest': 'The schedule has not been read',
  'Ukeprogrammet er uendret: ingenting å skrive': 'The schedule is unchanged, nothing to write',
  'Skrive ukeprogrammet til': 'Write the schedule to',
  'Lagre til kontroller': 'Save to the controller',
  'Du har ulagrede endringer i ukeprogrammet. Forkaste dem?': 'You have unsaved changes to the schedule. Discard them?',
  'Ulagrede endringer i ukeprogrammet går tapt. Lukke likevel?': 'Unsaved changes to the schedule will be lost. Close anyway?',
  'Endringene er forkastet': 'The changes were discarded',
  'Perioden er for kort til å deles': 'The period is too short to split',
  'hele uka': 'the whole week',
  ', til midnatt': ', to midnight',
  'lør': 'Sat',
  'søn': 'Sun',
  'feil klokke': 'wrong clock',
  'Sette klokka på': 'Set the clock on',
  'Sett klokka på denne enheten fra denne PC-en': 'Set this device’s clock from this PC',
  'Klokka er stilt: enheten er nå': 'The clock is set, the device is now',
  'Klarte ikke å stille klokka': 'Could not set the clock',
  'Ukeprogram kjører etter enhetens egen klokke, og trendlogger stemples med den.': 'The schedule runs on the device’s own clock, and trend logs are stamped with it.',
  'Ukeprogram og trendlogger på enheten følger denne klokka.': 'The schedule and trend logs on the device follow this clock.',
  'står på': 'is at',
  'Hva heter dette anlegget?': 'What is this site called?',
  'Navn på visningen:': 'View name:',
  'Hvor ofte live leser, og hvordan': 'How often live reads, and how',
  'Lagre notat': 'Save note',
  'Kunne ikke lagre notatet': 'Could not save the note',
  'lagret her': 'saved here',
  'ikke delt': 'not shared',
  'delt med fellesserveren': 'shared with the common server',
  'lagret her, fellesserveren er ikke tilgjengelig': 'saved here, the common server is unreachable',
  'lagret her, men ikke delt, fellesserveren svarte ikke': 'saved here, but not shared, the common server did not answer',
  'Ulikt navn': 'Different name',
  'Endrede verdier': 'Changed values',
  'Nye punkter': 'New points',
  'endret siden snapshot': 'changed since the snapshot',
  'Last ned CSV': 'Download CSV',
  'Velg fil': 'Choose a file',
  'kunne ikke lese filen': 'could not read the file',
  'EDE-filen mangler object-name, object-type eller object-instance.': 'The EDE file is missing object-name, object-type or object-instance.',
  'Fant ikke EDE-kolonneoverskriften (object-name / object-type).': 'Could not find the EDE column heading (object-name / object-type).',
  'Rapporten er kopiert - lim inn der du vil': 'The report is copied, paste it wherever you want',
  'Kunne ikke kopiere': 'Could not copy',
  'Hva du fant, hva som gjenstår, hva neste mann bør vite…': 'What you found, what is left, what the next person should know…',
  'Fjern dette filteret': 'Remove this filter',
  'Nullstill alle': 'Reset all',
  'Vis alle punkter': 'Show all points',
  'Vis alle objekttyper (ukeprogram, kalender, trendlogg)': 'Show every object type (schedule, calendar, trend log)',
  'alle objekttyper': 'every object type',
  'alle tilstander': 'every state',
  'kun overstyrte': 'overridden only',
  'Minst én kolonne må vises': 'At least one column must be shown',
  'Grupper enheter (automatisk / leverandør / nett / av)': 'Group devices (vendor / IP range / off)',
  'Punktnavn vises fullt ut': 'Point names are shown in full',
  'Alle punktnavn på denne enheten starter med dette. Det er utelatt fra tabellen for lesbarhet, hold over et navn for å se det fullt ut.': 'Every point name on this device starts with this. It is dropped from the table for readability, hover a name to see it in full.',
  'Live og trend': 'Live and trend',
  'Stor visning av valgt punkt': 'Large view of the selected point',
  'Fest til overvåking': 'Pin to the watch list',
  'Løs fra overvåking': 'Unpin from the watch list',
  'Alle var allerede festet': 'They were all pinned already',
  'Type, saa navn': 'Type, then name',
  'Søk i punkter på denne enheten': 'Search points on this device',
  'Søk i alle leste enheter': 'Search every device read',
  'Søket dekker navn, beskrivelse og objekt-ID på denne enheten.': 'The search covers name, description and object ID on this device.',
  'Flere ord må alle treffe, uansett rekkefølge, «360.001 RT601»': 'Several words must all match, in any order, “360.001 RT601”',
  'finner punkter som inneholder begge. Sett minus foran et ord for': 'finds points containing both. Put a minus in front of a word to',
  'å utelate det. Trykk Ctrl+F for å søke i alle leste enheter.': 'exclude it. Press Ctrl+F to search every device read.',
  'hvor er RT401': 'where is RT401',
  'søker i': 'searching in',
  'gaa til punkter': 'go to points',
  'gaa til enheter / punkter / overvaaking': 'go to devices / points / watch',
  'Utseende: farger, bilder og størrelse…': 'Appearance: colours, images and size…',
  'Utseendet er tilbakestilt': 'Appearance reset',
  'Tilbakestille alle farger og størrelser til standard?': 'Reset every colour and size to the default?',
  'Hele grensesnittet': 'The whole interface',
  'Radhøyde i tabellen': 'Row height in the table',
  'Runde hjørner': 'Rounded corners',
  'Størrelse og form': 'Size and shape',
  'Tekst mot bakgrunn:': 'Text against the background:',
  'Tekst på aksent': 'Text on the accent',
  'Høy kontrast': 'High contrast',
  'mørk visning': 'dark appearance',
  'Mørklegging': 'Dimming',
  'Mørklegging satt til': 'Dimming set to',
  'Gjentas som fliser': 'Repeated as tiles',
  'Hele bildet synlig': 'The whole image visible',
  'bak hele vinduet': 'behind the whole window',
  'bak knappene øverst': 'behind the buttons at the top',
  'Legg inn et bakgrunnsbilde for å få flere valg.': 'Add a background image for more options.',
  'Velg fil, dra et bilde hit, eller lim inn med Ctrl+V': 'Choose a file, drag an image here, or paste with Ctrl+V',
  'Velg fil, dra et bilde inn i raden, eller lim inn med Ctrl+V når raden er markert.':
    'Choose a file, drag an image onto the row, or paste with Ctrl+V when the row is selected.',
  'Det er ikke et bilde': 'That is not an image',
  'ikke et bilde': 'not an image',
  'Kunne ikke lese bildet:': 'Could not read the image:',
  'Bildet er for stort til å lagres, prøv et mindre': 'The image is too large to store, try a smaller one',
  'Bildet er for lyst, dempet det og gjorde flatene mer dekkende': 'The image is too light, dimmed it and made the surfaces more opaque',
  '%, teksten er lesbar igjen': '%, the text is legible again',
  'Kunne ikke lese temafilen': 'Could not read the theme file',
  'Navn': 'Name',
  'Verdi': 'Value',
  'Enhet': 'Device',
  'Feil': 'Fault',
  'Ukjent': 'Unknown',
  'Ukjent feil': 'Unknown error',
  'Høy': 'High',
  'Normal / på': 'Normal / on',
  'automatisk nød': 'automatic emergency',
  'manuell nød': 'manual emergency',
  'operatør': 'operator',
  'Skjul': 'Hide',
  'Vis detaljer': 'Show details',
  'Skjul detaljer': 'Hide details',
  '(ingen)': '(none)',
  '(kun valgte)': '(selected only)',
  'i går': 'yesterday',
  'nå nettopp': 'just now',
  'Peker over': 'Pointing at',
  'Punkter lest': 'Points read',
  'Slik bruker du den': 'How to use it',
  'Åpne minst to enheter først': 'Open at least two devices first',
  'på denne enheten': 'on this device',
  'svarer ikke': 'does not answer',
  'svarte ikke': 'did not answer',
  'svarer fra': 'answers from',
  'svarer på ping': 'answers a ping',
  'svarer på ping, prøv «Sweep, grundig»': 'answers a ping, try “Sweep, thorough”',
  'utløst': 'triggered',
  'områder': 'ranges',
  'døgn': 'days',
  'dager siden': 'days ago',
  'Ping kom i en nyere versjon, start NABE på nytt': 'Ping came in a newer version, start NABE again',
  /* --- settings and menu state --- */
  'Innstillinger': 'Settings',
  'Oppsett': 'Setup',
  'Tagging': 'Tagging',
  'Tabellen': 'The table',
  'Enhetslista': 'The device list',
  'Bevegelse': 'Motion',
  'Spør NABE (Ctrl+J)': 'Ask NABE (Ctrl+J)',
  'Bruk telefonen som fjernkontroll: QR, kode og hotspot': 'Use the phone as a remote control: QR, code and hotspot',
  'Mobil': 'Mobile',
  'Spør NABE': 'Ask NABE',
  'Lokal KI': 'Local AI',
  'Spør NABE med lokal KI': 'Ask NABE with local AI',
  'Formulerer svar ut fra oppslagsverket. Kjører på denne PC-en, og laster ned 5 GB': 'Words answers from the reference. Runs on this PC, and downloads 5 GB',
  'Spør NABE…': 'Ask NABE…',
  'Opptak av punkter…': 'Recording points…',
  'Igangkjøringsprotokoll…': 'Commissioning protocol…',
  'Avvik fra settpunkt…': 'Deviation from setpoint…',
  'Forslag til service…': 'Service suggestions…',
  'API og dokumentasjon…': 'API and documentation…',
  'Punktkontroll…': 'Point check…',
  'Grupper etter system': 'Group by system',
  'Grupper punktene etter system: 360.003, 320.001': 'Group the points by system: 360.003, 320.001',
  'Mest alarmerende…': 'Most alarming…',
  'Grensevarsler…': 'Limit alerts…',
  'Støttepakke…': 'Support package…',
  'Trafikklogg…': 'Traffic log…',
  'Modbus-tester…': 'Modbus tester…',
  'Legg inn enhet…': 'Add device…',
  'Anleggsfil…': 'Site file…',
  'Struktur i regulatoren…': 'Structure in the controller…',
  'Følg Windows lys og mørk': 'Follow Windows light and dark',
  'COV-inkrement…': 'COV increment…',
  'Sett COV-inkrement på de markerte analoge punktene': 'Set the COV increment on the selected analog points',
  'Mobil…': 'Mobile…',
  'Bytt BACnet-port…': 'Change BACnet port…',
  'Modbus…': 'Modbus…',
  'KNX…': 'KNX…',
  'Siden sist…': 'Since last visit…',
  'Del visningen…': 'Share the view…',
  'Anleggssiden': 'The plant page',
  'Skjema: aggregat og varmekurser': 'Schematic: air handling and heating circuits',
  'Besøksrapport…': 'Visit report…',
  'Topologi…': 'Topology…',
  'Åpne lagret overvåkingsliste': 'Open saved watch list',
  'Simulator…': 'Simulator…',
  'Se etter oppdatering…': 'Check for updates…',
  'Se bakover…': 'Look back…',
  'Fullskjerm': 'Full screen',
  'Fullskjerm (F11)': 'Full screen (F11)',
  'Peker': 'Pointer',
  'Velg peker i garderoben': 'Choose a pointer in the wardrobe',
  'Animasjoner': 'Animations',
  'Tett visning': 'Dense view',
  'Forkort punktnavn': 'Shorten point names',
  'Flat linje': 'Flatline',
  'Velg nettverkskort automatisk': 'Pick the network adapter automatically',
  'Hver adresse går ut av kortet den rutes gjennom, flere kort samtidig. Av: alt går ut av kortet du velger': 'Every address goes out of the adapter it is routed through, several at once. Off: everything goes out of the adapter you pick',
  'Markerer analoge innganger som ikke har beveget seg': 'Marks analog inputs that have not moved',
  'Objekttyper i tabellen': 'Object types in the table',
  'Tilbakestill alt': 'Restore defaults',
  'Filtrer ur…': 'Filter schedules…',
  'Intervall': 'Interval',
  'Sammendrag': 'Summary',
  'Objekttyper': 'Object types',
  'Egenskaper': 'Properties',
  'Notat': 'Note',
  'objekter': 'objects',
  'lokal': 'local',
  /* The tool's own on/off pills. Safe to translate because every element a
     controller's own state text lands in - the table, the big value, the
     property list - is excluded above. */
  'av': 'off',
  'på': 'on',
  'Alt': 'All',
  'Mellomrom': 'Space',
  'Piltaster': 'Arrow keys',
  'Handling': 'Action',
  'Handlinger': 'Actions',
  'Innstillinger…': 'Settings…',
  'Kolonner…': 'Columns…',
  'Lys visning': 'Light appearance',
  'Naviger': 'Navigate',
  'Overvåk nettet kontinuerlig': 'Watch the network continuously',
  'Skann IP-område': 'Scan an IP range',
  'Skrivelogg': 'Write log',
  'Visning': 'Display',
  'pa': 'on',

  /* --- found by rendering the device screens with data --- */
  'Beskrivelse': 'Description',
  'Objekt': 'Object',
  'Kolonner': 'Columns',
  'Rapport': 'Report',
  'Ta snapshot': 'Take a snapshot',
  'Tilbakestill': 'Reset',
  'Ukeprogram…': 'Schedule…',
  'leser anlegget:': 'reading the site:',
  'leser…': 'reading…',
  'Frigi': 'Release',
  'Fest': 'Pin',
  'Prioritet': 'Priority',
  'Trend': 'Trend',
  'Status': 'Status',
  'Type': 'Type',
  'ingen': 'none',
  'Ingen': 'None',
  'Les punktene på nytt': 'Read the points again',
  'Start/stopp live-oppdatering': 'Start/stop live updating',
  'leverandorer': 'vendors',
  /* --- check an address --- */
  'Sjekk én': 'Check one',
  'Sjekk én': 'Check one',
  'Sjekk en adresse': 'Check an address',
  'Sjekk en adresse…': 'Check an address…',
  'Sjekk': 'Check',
  'IP-adressen til enheten du står ved': 'The IP of the device you are standing at',
  'UDP-porten': 'The UDP port',
  'Nettverkskortet': 'The adapter',
  'Ping': 'Ping',
  'BACnet': 'BACnet',
  'sjekker…': 'checking…',
  'Kunne ikke spørre serveren': 'Could not ask the server',
  'når du vet IP-en og den ikke svarer': 'when you know the IP and it does not answer',
  /* Sentences the diagnose endpoint returns as free text. They are long and
     specific, so they live here rather than being rebuilt client-side from a
     key - the server stays the one place that decides what a step means. */
  'Ikke tilkoblet': 'Not connected',
  /* the conclusions */
  /* The conclusion tails. A <b> splits the sentence, so these are the halves
     that follow it, and they are here in full: an exact match short-circuits
     before the phrase pass can touch them. */
  /* The command palette carries ASCII variants of the same labels - three
     dots rather than an ellipsis, and no diacritics - so they are their own
     entries rather than being folded into the ones above. */
  'Skriving': 'Writing',
  'Utseende': 'Appearance',
  'Lesemodus: blokker all skriving': 'Read-only mode - block all writing',
  'Sammenlign med EDE-fil…': 'Compare with an EDE file…',
  // Settings → Tagging
  'Prefiks': 'Prefix',
  'Anleggsnavn': 'Site name',
  'Sortering': 'Sorting',
  // Settings → Appearance
  'Ferdige oppsett': 'Presets',
  'Standard': 'Default',
  'Dempet': 'Muted',
  'Bilder': 'Images',
  'tomt': 'empty',
  'Bakgrunnsbilde': 'Background image',
  'Logo i toppbaren': 'Logo in the top bar',
  'erstatter N-merket': 'replaces the N mark',
  'Banner i toppbaren': 'Banner in the top bar',
  'Tittel': 'Title',
  'Undertittel': 'Subtitle',
  'Fjern': 'Remove',
  'Flater': 'Surfaces',
  'Bakgrunn': 'Background',
  'Paneler': 'Panels',
  'Hevet flate': 'Raised surface',
  'Innfelte felt': 'Inset fields',
  'Linjer': 'Lines',
  'Linjer, sterkere': 'Lines, stronger',
  'Linjer, svake': 'Lines, faint',
  'Tekst': 'Text',
  'Tekst, dempet': 'Text, muted',
  'Tekst, svak': 'Text, faint',
  'Aksent': 'Accent',
  'Aksent, flate': 'Accent, surface',
  'Aksent, kant': 'Accent, edge',
  'Aksent, trykket': 'Accent, pressed',
  'Unormal tilstand': 'Abnormal state',
  'Alarmtekst': 'Alarm text',
  'Justerbart settpunkt': 'Adjustable setpoint',
  'Merkevare': 'Brand',
  'Topplinje': 'Top bar',
  'Topplinje, lysere': 'Top bar, lighter',
  'Merke': 'Mark',
  // Status bar fragments - the number sits in its own <b>, so these have none
  'enheter lest': 'devices read',
  'Finn enhet': 'Find device',
  'Åpne NABO': 'Open NABO',
  'NABO: tagger og Variabel-fil…': 'NABO: tags and the Variabel file…',
  'Tagger og Variabel-fil i NABO…': 'Tags and Variabel file in NABO…',
  'Tagger og Variabel-fil til import i Niagara, fra anlegget og EDE-filer':
    'Tags and the Variabel file for import into Niagara, from the plant and EDE files',
  /* Deliberately absent: Av, På, Ja, Nei. Those are state texts, and a
     controller supplies them - translating one would be editing what the
     plant reports, not what the tool says. */
};

/* Sentences built around a value. Each entry is the Norwegian shape, the
   English shape, and the group order that maps one to the other. Anything
   not listed here stays Norwegian rather than coming out half-translated. */
const MONSTER = [
  [/^(.+) som heksadesimal$/, (m) => `${oversettTekst(m[1], true)} as hex`,
   /^(.+) as hex$/, (m) => `${oversettTekst(m[1], false)} som heksadesimal`],
  [/^deg, (.+)$/, (m) => `you, ${m[1]}`, /^you, (.+)$/, (m) => `deg, ${m[1]}`],
  [/^Svarer på (.+)$/, (m) => `Answers on ${m[1]}`, /^Answers on (.+)$/, (m) => `Svarer på ${m[1]}`],
  [/^Bruker (.+) som sist på dette anlegget$/, (m) => `Using ${m[1]}, as last time on this site`,
   /^Using (.+), as last time on this site$/, (m) => `Bruker ${m[1]} som sist på dette anlegget`],
  [/^Tillatt på (.+)$/, (m) => `Allowed on ${m[1]}`, /^Allowed on (.+)$/, (m) => `Tillatt på ${m[1]}`],
  [/^(\d+) enheter\. Det var mange\.$/, (m) => `${m[1]} devices. That is a lot.`,
   /^(\d+) devices\. That is a lot\.$/, (m) => `${m[1]} enheter. Det var mange.`],
  [/^(\d+) punkter av (\d+) objekter, (.+)$/, (m) => `${m[1]} points of ${m[2]} objects, ${m[3]}`,
   /^(\d+) points of (\d+) objects, (.+)$/, (m) => `${m[1]} punkter av ${m[2]} objekter, ${m[3]}`],
  [/^(\d+) av (\d+) objekter, (\d+)%$/, (m) => `${m[1]} of ${m[2]} objects, ${m[3]}%`,
   /^(\d+) of (\d+) objects, (\d+)%$/, (m) => `${m[1]} av ${m[2]} objekter, ${m[3]}%`],
  [/^(\d+) objekter$/, (m) => `${m[1]} objects`, /^(\d+) objects$/, (m) => `${m[1]} objekter`],
  [/^(\d+) objekter skjult nå$/, (m) => `${m[1]} objects hidden now`,
   /^(\d+) objects hidden now$/, (m) => `${m[1]} objekter skjult nå`],
  [/^(\d+) feil$/, (m) => `${m[1]} faults`, /^(\d+) faults$/, (m) => `${m[1]} feil`],
  [/^Skriv (.+) på pri (\d+)$/, (m) => `Write ${m[1]} at pri ${m[2]}`, /^Write (.+) at pri (\d+)$/, (m) => `Skriv ${m[1]} på pri ${m[2]}`],
  [/^(\d+) i alarm$/, (m) => `${m[1]} in alarm`, /^(\d+) in alarm$/, (m) => `${m[1]} i alarm`],
  [/^(\d+) alarm\/feil$/, (m) => `${m[1]} alarm/fault`, /^(\d+) alarm\/fault$/, (m) => `${m[1]} alarm/feil`],
  [/^(\d+) i alarm, (\d+) med feil$/, (m) => `${m[1]} in alarm, ${m[2]} faulty`, /^(\d+) in alarm, (\d+) faulty$/, (m) => `${m[1]} i alarm, ${m[2]} med feil`],
  [/^(\d+) overstyrt$/, (m) => `${m[1]} overridden`, /^(\d+) overridden$/, (m) => `${m[1]} overstyrt`],
  [/^(\d+) pkt$/, (m) => `${m[1]} pts`, /^(\d+) pts$/, (m) => `${m[1]} pkt`],
  // The device count inside this sentence is translated on its own first,
  // so both the Norwegian and the half-translated form have to match.
  [/^(\d+) (?:enheter|devices) har feil klokke$/, (m) => `${m[1]} devices have the wrong clock`,
   /^(\d+) devices have the wrong clock$/, (m) => `${m[1]} enheter har feil klokke`],
  [/^1 enhet har feil klokke$/, () => '1 device has the wrong clock',
   /^1 device has the wrong clock$/, () => '1 enhet har feil klokke'],
  [/^klokke står på (.+)$/, (m) => `clock is at ${m[1]}`,
   /^clock is at (.+)$/, (m) => `klokke står på ${m[1]}`],
  [/^klokke (.+) etter$/, (m) => `clock ${m[1]} behind`,
   /^clock (.+) behind$/, (m) => `klokke ${m[1]} etter`],
  [/^klokke (.+) foran$/, (m) => `clock ${m[1]} ahead`,
   /^clock (.+) ahead$/, (m) => `klokke ${m[1]} foran`],
  [/^(\d+) enheter$/, (m) => `${m[1]} devices`,
   /^(\d+) devices$/, (m) => `${m[1]} enheter`],
  [/^(\d+) punkter$/, (m) => `${m[1]} points`,
   /^(\d+) points$/, (m) => `${m[1]} punkter`],
  [/^(\d+) vist$/, (m) => `${m[1]} shown`,
   /^(\d+) shown$/, (m) => `${m[1]} vist`],
  [/^(\d+) min siden$/, (m) => `${m[1]} min ago`,
   /^(\d+) min ago$/, (m) => `${m[1]} min siden`],
  [/^([\d.]+) t siden$/, (m) => `${m[1]} h ago`,
   /^([\d.]+) h ago$/, (m) => `${m[1]} t siden`],
  [/^(\d+) døgn siden$/, (m) => `${m[1]} days ago`,
   /^(\d+) days ago$/, (m) => `${m[1]} døgn siden`],
  [/^(\d+) punkter frigitt$/, (m) => `${m[1]} points released`,
   /^(\d+) points released$/, (m) => `${m[1]} punkter frigitt`],
  [/^(\d+) enheter med feil$/, (m) => `${m[1]} devices with a fault`,
   /^(\d+) devices with a fault$/, (m) => `${m[1]} enheter med feil`],
  [/^(\d+) enheter med overstyringer$/, (m) => `${m[1]} devices with overrides`,
   /^(\d+) devices with overrides$/, (m) => `${m[1]} enheter med overstyringer`],
  [/^(\d+) punkter i alarm eller med feil$/, (m) => `${m[1]} points in alarm or with a fault`,
   /^(\d+) points in alarm or with a fault$/, (m) => `${m[1]} punkter i alarm eller med feil`],
  [/^(\d+) punkter overstyrt eller ute av drift$/, (m) => `${m[1]} points overridden or out of service`,
   /^(\d+) points overridden or out of service$/, (m) => `${m[1]} punkter overstyrt eller ute av drift`],
  [/^(\d+) enheter lest$/, (m) => `${m[1]} devices read`,
   /^(\d+) devices read$/, (m) => `${m[1]} enheter lest`],
  [/^(\d+) rader kopiert - lim inn i Excel$/, (m) => `${m[1]} rows copied, paste into Excel`,
   /^(\d+) rows copied, paste into Excel$/, (m) => `${m[1]} rader kopiert - lim inn i Excel`],
  [/^(\d+) punkter er filtrert bort$/, (m) => `${m[1]} points filtered out`,
   /^(\d+) points filtered out$/, (m) => `${m[1]} punkter er filtrert bort`],
];


/* Sentences the tool builds around a value never match a dictionary entry:
   "0 treff, søker i 0 av 2 enheter" is one text node, and the numbers in it
   change. Rather than writing a pattern for every shape, the words inside
   such a node are swapped one at a time.

   This is only safe because it runs nowhere near plant data - every field a
   controller writes into is excluded before the walk reaches it. Inside the
   tool's own sentences the vocabulary is small and fixed, so a whole-word
   swap cannot turn one term into another.

   Order matters: longer phrases first, so "søker i" is taken before "søker",
   and each side is applied to text the other side has not touched. */
const FRASER = [
  ['uendret på', 'unchanged at'],
  ['henter navn', 'reading names'],
  ['overvåker', 'watching'],
  ['svarte ikke', 'did not answer'],
  ['runder', 'rounds'],
  ['t siden', 'h ago'],
  ['nå nettopp', 'just now'],
  ['Live av', 'Live off'],
  ['Live på', 'Live on'],
  ['åpne en enhet for å ta den med', 'open a device to include it'],
  ['er ikke lest ennå', 'has not been read yet'],
  ['punkter overstyrt eller ute av drift', 'points overridden or out of service'],
  ['punkter i alarm eller med feil', 'points in alarm or with a fault'],
  ['enheter med overstyringer', 'devices with overrides'],
  ['punkter er filtrert bort', 'points filtered out'],
  ['punkter frigitt på prioritet', 'points released at priority'],
  ['rader kopiert', 'rows copied'],
  ['enheter med feil', 'devices with a fault'],
  ['enheter lest', 'devices read'],
  ['punkter frigitt', 'points released'],
  ['ulike verdier', 'differing values'],
  ['verdier lagret', 'values stored'],
  ['med feil', 'with a fault'],
  ['søker i', 'searching in'],
  ['bare i A', 'only in A'],
  ['bare i B', 'only in B'],
  ['døgn siden', 'days ago'],
  ['min siden', 'min ago'],
  ['t siden', 'h ago'],
  ['er vår alene', 'is ours alone'],
  ['er i samme subnett som', 'is on the same subnet as'],
  ['svarer ikke på ping', 'does not answer a ping'],
  ['svarer på ping', 'answers a ping'],
  ['Ingen BACnet-svar fra', 'No BACnet answer from'],
  ['er utenfor', 'is outside'],
  ['har også UDP', 'also has UDP'],
  ['uten navn', 'no name'],
  ['ukjent leverandør', 'unknown vendor'],
  ['leverandorer', 'vendors'],
  ['leverandører', 'vendors'],
  ['leverandør', 'vendor'],
  ['skrivbare', 'writable'],
  ['overstyrte', 'overridden'],
  ['områder', 'ranges'],
  ['område', 'range'],
  ['enheter', 'devices'],
  ['enhet', 'device'],
  ['punkter', 'points'],
  ['punkt', 'point'],
  ['verdier', 'values'],
  ['verdi', 'value'],
  ['treff', 'matches'],
  ['valgt', 'selected'],
  ['festet', 'pinned'],
  ['lest', 'read'],
  ['søkene', 'the searches'],
  ['søker', 'searching'],
  ['leser', 'reading'],
  ['skjult', 'hidden'],
  ['vist', 'shown'],
  ['av', 'of'],
];

/* \b is ASCII-only in JavaScript, so it puts a boundary in the middle of
   "påske". These classes spell the alphabet out instead. */
const ORD = '[A-Za-zÆØÅæøå0-9]';
let FRASE_RE = null;
function fraseRe() {
  if (!FRASE_RE) {
    const lag = (t) => new RegExp(
      '(?<!' + ORD + ')' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      + '(?!' + ORD + ')', 'g');
    FRASE_RE = FRASER.map(([nb, en]) => [lag(nb), en, lag(en), nb]);
  }
  return FRASE_RE;
}

/* Only sentences the tool built are worth running through this: a node with
   no digit and no separator is a label, and labels are handled exactly. */
/* A digit is the only reliable sign that a sentence was built around a
   value. The guard used to accept a separator too, and separators turn up in
   ordinary prose - which is how an untranslated conclusion came out as "ikke
   answers a ping i det hele tatt". Half-translated is worse than Norwegian. */
const SAMMENSATT = /\d/;

function fraseBytt(s, tilEn) {
  if (!SAMMENSATT.test(s)) return s;
  let ut = s;
  for (const [nbRe, enUt, enRe, nbUt] of fraseRe()) {
    ut = tilEn ? ut.replace(nbRe, enUt) : ut.replace(enRe, nbUt);
  }
  return ut;
}

let ORDBOK_REV = null;
function revOrdbok() {
  if (!ORDBOK_REV) {
    ORDBOK_REV = Object.create(null);
    /* First declaration wins. Some English words are reached from two
       Norwegian spellings - the command palette strips diacritics, so it
       says "Sok etter enheter na" where the menu says "Søk etter enheter
       nå". Both must translate, but only one can come back, and the one
       that comes back should be the properly spelled one. */
    for (const [nb, en] of Object.entries(ORDBOK)) {
      if (ORDBOK_REV[en] === undefined) ORDBOK_REV[en] = nb;
    }
  }
  return ORDBOK_REV;
}

/* Whitespace is preserved around the match so a text node that is only
   padding inside markup does not collapse when it is swapped. */
Object.setPrototypeOf(ORDBOK, null);          // a device called «constructor» is not in it
function oversettTekst(s, tilEn) {
  if (!s) return s;
  const kjerne = s.trim();
  if (kjerne.length < 2) return s;
  const bok = tilEn ? ORDBOK : revOrdbok();
  // Text that wraps in the markup arrives with a newline and indentation inside it.
  let ny = bok[kjerne] ?? bok[kjerne.replace(/\s+/g, ' ')];
  if (ny === undefined) {
    for (const [nbRe, nbUt, enRe, enUt] of MONSTER) {
      const m = (tilEn ? nbRe : enRe).exec(kjerne);
      if (m) { ny = (tilEn ? nbUt : enUt)(m); break; }
    }
  }
  // The same words without the dots that say a window follows.
  if (ny === undefined && bok[kjerne + '…'] !== undefined) ny = bok[kjerne + '…'].replace(/…$/, '');
  if (ny === undefined) ny = fraseBytt(kjerne, tilEn);
  if (ny === undefined || ny === kjerne) return s;
  return s.replace(kjerne, ny);
}

const ATTR_SPRAAK = ['title', 'placeholder', 'aria-label'];
const HOPP_OVER = /^(SCRIPT|STYLE|CODE|SVG|PATH)$/;

/* Where the plant speaks rather than the tool. Point names, device names,
   descriptions and pinned rows are read straight off the equipment, and a
   controller is entirely free to call a point "Filter" or "Vis". Nothing in
   here is looked at, so no dictionary entry can reach it.

   These are the fields that carry the data, not the panes that contain them:
   the device list also holds the getting-started text and the watch pane its
   own empty state, and both of those are the tool talking. */
const DATA_SONE = 'tbody, .ks-navn, .st-navn, .sch-dev, .bs-navn, .cmp-rad, .sd-rad, .ko-mal, .dlg-under, .bak-navn, .hj-kort i, .ur-tittel, .ctx-name, .sk-lerret, .sk-alarmer button, .nn-tre, .nn-ark, .nb-kort b, .nb-brikke, [data-bynavn], [data-sysnavn], .ns-smuler, .nn-hode b, .nn-hode code, .nabo-kliste, .nf-ek, .nr-eks, .nabe-boble, .startskjerm, #alarmSect, .ruter-info, .dev-name, .dev-ip, .dev-note, '
  + '.watch-name, .watch-ip, .insp-title, .insp-sub, .insp-val, .ting-maal, .ting-fakta, .ting-kurve, .ting-streng, .data-verdier, .cmp-navn, .cmp-v, .omr-forslag, #naboOverlay, .skann-ny, .fo-post.egen, '
  + '.nx-side, .nn-sti code, .nn-hode code, .nn-kursnr, .nn-ark-liste, .bog-rapport-kropp, .hj-topp > b, .hj-alarm > b, .hj-chip, .hj-sted, #tpTrobbel b, .sk-alarmer b, .sk-tagrad, .rk-topp > b, .rp-rad';

/* Where a name from the plant stands in the middle of a sentence of NABE's own. The whole sentence may be swapped for its other half, but no word
   of it: «Drift» is a schedule there, and the question is what is about to be written to. */
const PAR_SONE = '.fo-rad, .dlg-tekst, .dlg-tittel, .sch-tab, .ko-res, .rv-flis';

function iDataSone(n) {
  const el = n.nodeType === 1 ? n : n.parentElement;
  return !!(el && el.closest && el.closest(DATA_SONE));
}

/* En hel tekst som er den ene halvdelen av et par byttes til den andre. Mot norsk bare når teksten ikke også er norsk
   i et annet par, så et ord som finnes på begge språk blir stående. */
function parTekst(v, tilEn) {
  const t = v.trim();
  if (!t) return v;
  const ny = tilEn ? T_PAR.get(t) : (T_PAR.has(t) ? undefined : T_PAR_EN.get(t));
  return ny === undefined ? v : v.replace(t, () => ny);
}
/* `bareePar` brukes mens norsk står på: ordboka skal da ikke snu noe, bare tekst som er igjen på engelsk rettes. */
const snuTekst = (v, tilEn, barePar) => {
  if (tilEn && T_PAR_EN.has(v.trim()) && !T_PAR.has(v.trim())) return v;            // T() has made it, and it is English already
  const par = parTekst(v, tilEn);           // et helt par først: ordboka kan ellers bytte bare en del av teksten
  return par !== v || barePar ? par : parTekst(oversettTekst(v, tilEn), tilEn);
};

/* Two Norwegian words can be the same one in English: «Tøm» and «Fjern valg» are both «Clear», and the dictionary knows only one way back. So what stood
   there is remembered, and as long as nobody has written over it that is what comes back. */
const SNUDD = new WeakMap();
function snuHusk(n, felt, v, tilEn, barePar) {
  let h = SNUDD.get(n); const f = h && h[felt]; let ny = f && f.til === v && f.en !== tilEn ? f.fra : snuTekst(v, tilEn, barePar);
  if (ny !== v && !barePar && ny !== (f || {}).fra) { const e = n.nodeType === 1 ? n : n.parentElement; if (e && e.closest(PAR_SONE)) ny = parTekst(v, tilEn); }
  if (ny !== v) { if (!h) SNUDD.set(n, h = {}); h[felt] = {fra: v, til: ny, en: tilEn}; }
  return ny;
}

function sveipSprak(rot, tilEn, barePar) {
  if (!rot) return;
  if (rot.nodeType === 3) {
    if (iDataSone(rot)) return;
    const ny = snuHusk(rot, 't', rot.nodeValue, tilEn, barePar);
    if (ny !== rot.nodeValue) rot.nodeValue = ny;
    return;
  }
  if (rot.nodeType !== 1) return;
  if (iDataSone(rot)) return;

  /* Elements are walked as well as text, and that is the whole point: a
     rejected ELEMENT takes its subtree with it, while rejecting a text node
     only skips that one node. Filtering text alone meant one closest() call
     per text node - 14 400 of them on a full points table, which cost about
     5ms per render. Rejecting tbody once costs one. */
  const tw = document.createTreeWalker(rot,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        if (n.nodeType === 1) {
          return (HOPP_OVER.test(n.nodeName) || (n.matches && n.matches(DATA_SONE)))
            ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
  const noder = [];
  while (tw.nextNode()) noder.push(tw.currentNode);
  for (const n of noder) {
    const ny = snuHusk(n, 't', n.nodeValue, tilEn, barePar);
    if (ny !== n.nodeValue) n.nodeValue = ny;
  }

  const med = rot.matches && rot.matches('[title],[placeholder],[aria-label]')
    ? [rot, ...rot.querySelectorAll('[title],[placeholder],[aria-label]')]
    : (rot.querySelectorAll ? rot.querySelectorAll('[title],[placeholder],[aria-label]') : []);
  for (const el of med) {
    if (iDataSone(el)) continue;
    for (const a of ATTR_SPRAAK) {
      const v = el.getAttribute(a);
      if (v == null) continue;
      const ny = snuHusk(el, a, v, tilEn, barePar);
      if (ny !== v) el.setAttribute(a, ny);
    }
  }
}

/* Anything the app renders after the switch has to be caught too, in both
   directions. Only
   added nodes are swept, so the cost follows what was rendered rather than
   the size of the table. Text and attribute writes are not childList
   mutations, so this cannot feed itself. */
let SPRAAK_OBS = null;
let SKRIVER = false;
function oversettAttr(el, navn, tilEn, barePar) {
  if (!el || el.nodeType !== 1 || !navn) return;
  if (iDataSone(el)) return;
  const v = el.getAttribute(navn);
  if (v == null) return;
  const ny = snuHusk(el, navn, v, tilEn, barePar);
  if (ny !== v) el.setAttribute(navn, ny);
}

function startSprakObs() {
  if (SPRAAK_OBS) return;
  SPRAAK_OBS = new MutationObserver((muts) => {
    if (SKRIVER) return;
    SKRIVER = true;
    try {
      const en = SPRAAK === 'en';
      for (const m of muts) {
        if (m.type === 'attributes') { oversettAttr(m.target, m.attributeName, en, !en); continue; }
        if (m.type === 'characterData') { sveipSprak(m.target, en, !en); continue; }
        for (const n of m.addedNodes) sveipSprak(n, en, !en);
      }
    } finally { SKRIVER = false; }
  });
  /* Attributes are watched too: a tooltip written after the sweep - the one
     explaining why point names are not being shortened, for instance - would
     otherwise stay Norwegian for the rest of the session. SKRIVER stops the
     write from being read back as a new mutation. */
  SPRAAK_OBS.observe(document.body, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ATTR_SPRAAK,
  });
}
function stoppSprakObs() {
  if (!SPRAAK_OBS) return;
  SPRAAK_OBS.disconnect();
  SPRAAK_OBS = null;
}

let SPRAAK = 'nb';

function settSprak(kode, lagre) {
  const til = kode === 'en';
  const byttet = (SPRAAK === 'en') !== til;
  if (byttet) {
    stoppSprakObs();
    sveipSprak(document.body, til);
    SPRAAK = til ? 'en' : 'nb';
  }
  startSprakObs();
  if (byttet) { for (const l of [...Object.values(S.cache), S.points]) ordEnheter(l); nabeTie(); if (typeof SIER_KO !== 'undefined') SIER_KO.length = 0; tegnPaaNytt(); }      // what he had lined up was in the other language
  if (lagre) savePrefs({sprak: SPRAAK});
  const b = $('langBtn');
  if (b) {
    b.textContent = til ? 'NO' : 'EN';
    b.title = til ? 'Bytt til norsk' : 'Switch to English';
    b.setAttribute('aria-label', b.title);
  }
  document.documentElement.lang = til ? 'en' : 'no';
  if (window.nabeKartSprak) window.nabeKartSprak();
  if (byttet && window.nabeMbHjelp) window.nabeMbHjelp.nyttSprak();
}

/* Det koden selv har tegnet (systemlappene, tooltips, lista, inspektøren) bygges på nytt på det nye språket.
   Ved oppstart er det ikke noe å tegne ennå, så en visning som ikke er klar hoppes over. */
function tegnPaaNytt() {
  if (STATUS_NY) { try { STATUS_NY(); } catch { /* meldingen er borte */ } }
  for (const navn of ['renderDevices', 'renderPoints', 'renderInspector', 'renderWatch', 'renderPrefetchStatus', 'tegnAnleggNu', 'oppdaterDiagKjapp', 'nabeProtMeny', 'lokalRad']) {
    try { if (typeof window[navn] === 'function') window[navn](); } catch { /* ikke klar ennå */ }
  }
  // Skannefeltet ligger i en sone sveipet går utenom (adressene er data), så knappene og hjelpetekstene der tas for seg
  const en = SPRAAK === 'en';
  for (const id of ['rangeInput', 'scanBtn', 'scanMeny']) {
    const rot = $(id);
    if (!rot) continue;
    for (const el of [rot, ...rot.querySelectorAll('*')]) {
      for (const a of ATTR_SPRAAK) {
        const v = el.getAttribute(a);
        if (v == null) continue;
        const ny = snuHusk(el, a, v, en);
        if (ny !== v) el.setAttribute(a, ny);
      }
      for (const n of el.childNodes) {
        if (n.nodeType !== 3) continue;
        const ny = snuTekst(n.nodeValue, en);
        if (ny !== n.nodeValue) n.nodeValue = ny;
      }
    }
  }
}

(function sprakOppstart() {
  const b = $('langBtn');
  if (b) b.onclick = () => window.nabeVei.mykt(() => settSprak(SPRAAK === 'en' ? 'nb' : 'en', true));
  const lagret = loadPrefs().sprak;
  // This edition is English unless Norwegian has been chosen.
  if (lagret === 'nb') settSprak('nb', false); else settSprak('en', false);
})();
