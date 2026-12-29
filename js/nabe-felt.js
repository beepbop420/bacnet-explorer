/* NABE - field safety and the small things that save time
   Loaded after app.js and shares its globals (S, $, api, toast, nabeSier ...). */
'use strict';

/* ---------------------------------------------------------- my overrides
   What this NABE has written and not released, from the server's write log.
   Kept fresh so the priority list can say who holds a slot, and so closing
   the tool can say what is still commanded. */
let MINE = new Map();          // "ip|objid|pri" -> {value, ts}
const mineNk = (o) => `${o.address}|${o.objid}|${o.priority}|${o.instans ?? ''}`;      // the same address in two plants is two points
let MINE_LEST = false;         // did the last question get an answer? An empty list nobody has read is not a promise

async function hentMine(fersk = false) {
  try {
    const d = await (await fetch('/api/mine' + (fersk ? '?fersk=1' : ''), {cache: 'no-store'})).json();
    if (!Array.isArray(d.overstyrt)) throw new Error('mine');
    MINE = new Map(d.overstyrt.map(o => [mineNk(o), o]));
    MINE_LEST = true;
  } catch { MINE_LEST = false; }
  return MINE;
}
hentMine();
setInterval(() => { if (!document.hidden) hentMine(); }, 30000);
// After any write or release, the list changes.
document.addEventListener('click', (e) => {
  if (e.target.closest?.('#wSend, #selRel, .rel-btn, [data-rel]')) setTimeout(hentMine, 1500);
}, true);

function minHolder(ip, objid, pri) {
  const i = instansFor(ip);
  return [...MINE.values()].find((o) => o.address === ip && o.objid === objid && o.priority === pri && (o.instans == null || i === undefined || o.instans === i)) || null;
}

/* The plug that will not come out. Called by the app window when it is being
   closed with points still commanded; the browser version gets the browser's
   own "leave this page?" question. */
async function visLukkVakt() {
  // Asked afresh at the door: whether the plant answers now decides whether to stop you.
  await hentMine(true);
  const liste = [...MINE.values()];
  // Only what can be reached can be released. A point on a network you have
  // left waits for the next visit - NABE says so on start when it is in
  // reach again - so it does not stop you at the door.
  const kan = liste.filter(o => o.naabar !== false);
  if (!kan.length && !MINE_LEST && !await nabeBekreft(T('NABE fikk ikke sjekket om noe står overstyrt.\n\nLukke likevel?', 'NABE could not check whether anything is overridden.\n\nClose anyway?'))) return;
  if (!kan.length) { window.pywebview?.api?.lukk(); return; }
  document.getElementById('lukkvakt')?.remove();
  const lag = document.createElement('div');
  lag.id = 'lukkvakt';
  lag.className = 'lv-lag';
  lag.setAttribute('role', 'alertdialog');
  lag.setAttribute('aria-modal', 'true');
  const lokal = SPRAAK === 'en' ? 'en-GB' : 'nb-NO';
  // The point, the device and the value in the words they have elsewhere: the list is read in a hurry, on the way out. The server
  // knows the names from the last reading, also of a device that is not open now.
  const punkt = (o) => (o.annen ? [] : S.cache[o.address] || []).find(p => p.objid === o.objid) || o;
  const enhet = (o) => navnPaaEnhet(o.address);
  const nokkel = mineNk, feilet = new Map();
  const verdi = (o) => verdiOrd({...punkt(o), objid: o.objid, type: o.objid.split(',')[0], value: o.value, unread: false});
  const naar = (o) => (o.ts ? new Date(o.ts * 1000).toLocaleString(lokal, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) : '');
  const rad = (o) => {
    const p = punkt(o), f = feilet.get(nokkel(o));
    return `
      <div class="lv-rad${o.naabar === false ? ' utenfor' : ''}" data-k="${esc(nokkel(o))}">
        <span class="lv-pkt"><b>${esc(p.name || p.description || o.objid)}</b><small>${esc([enhet(o), `${T('prioritet', 'priority')} ${o.priority}`, naar(o)].filter(Boolean).join(', '))}${o.naabar === false ? `, ${T('ikke innen rekkevidde nå', 'not in reach now')}` : ''}</small>${f ? `<small class="lv-feil">${esc(T('Ble ikke frigitt. ', 'Was not released. ') + f)}</small>` : ''}</span>
        <span class="lv-ver">${esc(verdi(o))}</span>
        <button type="button" class="lv-glem" data-glem="${esc(nokkel(o))}" title="${esc(T('Verdien blir stående, og NABE slutter å minne deg på den', 'The value stays, and NABE stops reminding you of it'))}">${T('La stå', 'Leave it')}</button>
      </div>`;
  };
  const tegn = () => {
    const alle = [...MINE.values()], naa = alle.filter(o => o.naabar !== false);
    lag.innerHTML = `<div class="lv-kort">
    <div class="lv-hode">
      <div class="lv-fig">${NABE_SVG.replace('width="26" height="26"', 'width="44" height="44"')}</div>
      <div>
        <h2 class="lv-tittel">${T('Pluggen sitter fast', 'The plug is stuck')}</h2>
        <p class="lv-tekst">${T(
          `${naa.length} ${naa.length === 1 ? 'punkt står' : 'punkter står'} fortsatt overstyrt av deg. Det er sånn anlegg blir stående i manuell.`,
          `${naa.length} ${naa.length === 1 ? 'point is' : 'points are'} still overridden by you. That is how plants get left in manual.`)}</p>
      </div>
    </div>
    <div class="lv-liste">${naa.map(rad).join('')}${alle.length > naa.length ? `
      <div class="lv-under">${T('Utenfor rekkevidde nå. NABE minner deg på dem neste gang du er der', 'Out of reach now. NABE reminds you of them next time you are there')}</div>
      ${alle.filter(o => o.naabar === false).map(rad).join('')}` : ''}</div>
    <div class="lv-knapper">
      <button class="btn" id="lvAvbryt">${T('Avbryt', 'Cancel')}</button>
      <span class="lv-rom"></span>
      <button class="btn" id="lvLukk">${T('Lukk likevel', 'Close anyway')}</button>
      <button class="btn primary" id="lvFrigi">${naa.length === alle.length ? T('Frigi alle og lukk', 'Release all and close') : T(`Frigi ${naa.length} og lukk`, `Release ${naa.length} and close`)}</button>
    </div></div>`;
    kobl();
  };
  const lukkLag = () => { lag.remove(); document.removeEventListener('keydown', esc_, true); };
  const esc_ = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); lukkLag(); } };
  const kobl = () => {
    lag.querySelector('#lvAvbryt').onclick = lukkLag;
    lag.querySelector('#lvLukk').onclick = () => {
      nabeSier(T('Greit. Jeg sa ingenting.', 'Fine. I said nothing.'), 'trist');
      setTimeout(() => window.pywebview?.api?.lukk(), 900);
    };
    lag.querySelectorAll('[data-glem]').forEach(b => b.onclick = async () => {
      const o = MINE.get(b.dataset.glem);
      if (!o) return;
      await apiOk('/api/mine/glem', {address: o.address, instans: o.instans, objid: o.objid, priority: o.priority});
      await hentMine();
      if (![...MINE.values()].some(x => x.naabar !== false)) { lukkLag(); window.pywebview?.api?.lukk(); return; }
      tegn();
    });
    lag.querySelector('#lvFrigi').onclick = async () => {
      lag.querySelector('#lvFrigi').disabled = true;
      const naa = [...MINE.values()].filter(o => o.naabar !== false), knapp = lag.querySelector('#lvFrigi');
      let ok = 0; feilet.clear();
      for (const [i, o] of naa.entries()) {
        if (naa.length > 1) knapp.textContent = T(`Frigir ${i + 1} av ${naa.length}`, `Releasing ${i + 1} of ${naa.length}`);
        try {
          const r = await api('/api/write', {address: o.address, instans: o.instans ?? undefined, objid: o.objid, priority: o.priority, release: true});
          if (r.status === 'done') ok++; else feilet.set(nokkel(o), r.error || T('Enheten sa nei.', 'The device said no.'));
        } catch { feilet.set(nokkel(o), T('NABE fikk ikke svar.', 'NABE got no answer.')); }
      }
      toast(T(`${ok} av ${naa.length} frigitt`, `${ok} of ${naa.length} released`), ok < naa.length);
      if (ok === naa.length) setTimeout(() => window.pywebview?.api?.lukk(), 700);
      else { await hentMine(); tegn(); }
    };
  };
  tegn();
  document.body.appendChild(lag);
  nabeKlasse('nervos', 4000);
  setTimeout(() => $('lvFrigi')?.focus(), 30);
  document.addEventListener('keydown', esc_, true);
  lag.addEventListener('click', (e) => { if (e.target === lag) lukkLag(); });
}
window.addEventListener('beforeunload', (e) => {
  if (!window.pywebview && MINE.size) { e.preventDefault(); e.returnValue = ''; }
});

/* --------------------------------------------------------- a newer NABE */
setTimeout(async () => {
  try {
    const d = await (await fetch('/api/ny-versjon')).json();
    const nyere = (a, b) => {
      const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
      for (let i = 0; i < Math.max(x.length, y.length); i++) {
        if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
      }
      return false;
    };
    if (d.github && nyere(d.github, d.her))
      nabeSier(T(`Det finnes en nyere NABE (${d.github}). Jeg er ${d.her}. Det svir litt.`,
                 `There is a newer NABE (${d.github}). I am ${d.her}. It stings a little.`), 'trist', 'ny-versjon');
  } catch {}
}, 8000);

/* ----------------------------------------------- grouping, odd values */
// "360.003-RT401", "360_003_RT401" and "s36003.RT401" live in a system each, and which one is read where everything else about a tag is read.
function systemAv(p) {
  const s = window.nabeTolk ? window.nabeTolk.tolkPunkt(p).sys : ''; return /^\d{2,4}\.\w{1,4}$/.test(s) ? s : '';
}
/* What a point is listed under in the table: its system, and where the name has none, the room or the meter it belongs to. A room
   controller with five hundred points and not one system number was one long heap called «No system». k is what it is sorted by. */
const TABELLGRUPPE = new WeakMap();
function tabellGruppe(p) {
  const n = `${T(0, 1)}${p.name}\u0001${p.description}\u0001${p._rom || ''}`, h = TABELLGRUPPE.get(p);
  if (h && h.n === n) return h.g;
  const x = window.nabeTolk ? window.nabeTolk.tolkPunkt(p) : {rom: '', sys: ''}, sys0 = systemAv(p), sys = x.rom && /^56/.test(sys0) ? '' : sys0;
  const r = !sys && x.rom, hus = r ? window.nabeTolk.husAv(x.sys) : '', m = !sys && !r && window.nabeMaaler && window.nabeMaaler.nummer ? window.nabeMaaler.nummer(p) : '';
  const lang = (t) => String(t).replace(/\d+/g, (y) => y.padStart(6, '0'));
  const g = sys ? {k: lang(sys), sys, t: sys} : r ? {k: `~1${/X$/.test(r) ? 'z' : ''}${lang(hus)}|${lang(r)}`, sys: '', t: `${T('Rom', 'Room')} ${r}${hus ? `, ${T('bygg', 'building')} ${hus}` : ''}`} : m ? {k: `~2${m.padStart(5, '0')}`, sys: '', t: `${T('Måler', 'Meter')} ${m}`} : {k: '~3', sys: '', t: ''};
  TABELLGRUPPE.set(p, {n, g}); return g;
}
function grupperEtterSystem(rader) {
  // Stable: within a system the user's own sort order is kept.
  return rader.map((p, i) => [tabellGruppe(p).k, i, p])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]))
    .map(x => x[2]);
}
/* Values that are possible but rarely right. Marked, never hidden, and the mark says why.

   Two kinds: a value outside what the quantity can be (a humidity of 120 %, a CO2 reading of 0), and a value
   that is a controller's way of saying "no sensor": -50 °C, 32767, 6553.5 and the like are what an open or shorted
   input shows, and they look like measurements until somebody asks. Only analog inputs are judged for the second
   kind: an output or a value is whatever someone commanded. */
const FEILKODER = [-50, -99, -999, -9999, 999, 9999, 327.67, 655.35, 3276.7, 6553.5, 32767, 32768, -32768, 65535];
const erFeilkode = (v) => FEILKODER.some((k) => Math.abs(v - k) < 0.05 * Math.max(1, Math.abs(k) / 1000));
function rarGrunn(p) {
  const v = p.value;
  if (typeof v !== 'number' || !isFinite(v) || p.unread) return '';
  const u = String(p.units || '');
  const innLop = p.type === 'analog-input';
  const navn = `${p.name || ''} ${p.description || ''}`;
  if (u === 'percent' && (v < -1 || v > 101)) return T('Prosent utenfor 0 til 100.', 'A percentage outside 0 to 100.');
  if (u === 'percent-relative-humidity' && (v < -1 || v > 101)) return T('Fuktighet utenfor 0 til 100 %.', 'Humidity outside 0 to 100 %.');
  if (u === 'degrees-celsius' && (v < -50 || v > 150)) return T('Utenfor det en temperaturføler kan vise.', 'Outside what a temperature sensor can show.');
  if (/per-second|per-hour|per-minute/.test(u) && v < -0.5) return T('Negativ strømning.', 'Negative flow.');
  if (!innLop) return '';
  if (u === 'percent-relative-humidity' && v === 0) return T('0 % fuktighet finnes ikke i luft. Føleren er trolig frakoblet.', '0 % humidity does not exist in air. The sensor is probably disconnected.');
  if (u === 'parts-per-million' && /co2|co_2|karbondioksid|carbon.?dioxide/i.test(navn)) {
    if (v === 0) return T('0 ppm CO2 finnes ikke. Uteluft er rundt 420. Føleren er trolig frakoblet.', '0 ppm CO2 does not exist. Outdoor air is around 420. The sensor is probably disconnected.');
    if (v < 250) return T('Under det som finnes i uteluft (rundt 420 ppm).', 'Below what outdoor air holds (around 420 ppm).');
    if (v > 10000) return T('Over det en CO2-føler måler.', 'Above what a CO2 sensor measures.');
  }
  if (erFeilkode(v) && u && u !== 'no-units') {
    return T(`${String(v).replace('.', ',')} er en vanlig feilverdi fra en føler som ikke er koblet til.`,
             `${v} is a common error value from a sensor that is not connected.`);
  }
  return '';
}
function rarVerdi(p) { return !!rarGrunn(p); }

/* Flat line: an analog input that has not moved for a chosen time. A live
   sensor jitters a little; one that stands perfectly still has often lost its
   wire or been left on a fixed value. Marked like rarVerdi, never hidden.

   Only the open device is followed, and only while it is being read: a gap in
   the reading restarts the watch, so "unchanged" always means someone was
   looking the whole time. A point that arrives by COV is left out, because
   COV only speaks when the value passes its increment and silence is normal. */
const FLAT_VALG = [0, 15, 30, 60, 120];          // minutes, 0 = off
let FLAT_TICK = 0;
function flatMin() {
  const v = loadPrefs().flatMin;
  return FLAT_VALG.includes(v) ? v : 30;
}
function flatVerdi(p, nu = Date.now(), vinduMs = flatMin() * 60000) {
  if (!vinduMs || !p || p.type !== 'analog-input' || typeof p.value !== 'number' || p.unread) return false;
  if (p._flatCov || !p._flatSett || nu - p._flatSist > 60000) return false;
  if (typeof hasFlag === 'function' && hasFlag(p, 'out-of-service')) return false;
  const u = String(p.units || '');
  if (!u || u === 'no-units') return false;
  // A fan that is off, a closed damper, no flow: zero is a true reading.
  if (p.value === 0 && /^(percent|pascals|kilopascals|hectopascals|bars|millibars)$|per-(second|hour|minute)/.test(u)) return false;
  return nu - p._flatSett >= vinduMs && nu - p._flatEndret >= vinduMs;
}
function flatTittel(p, nu = Date.now()) {
  const m = Math.max(1, Math.round((nu - p._flatEndret) / 60000));
  return T(`Uendret i ${m} min. En levende føler flytter seg som regel litt.`,
           `Unchanged for ${m} min. A live sensor usually moves a little.`);
}
function flatTekst() {
  const m = flatMin();
  return !m ? T('av', 'off') : m < 60 ? `${m} min` : T(`${m / 60} t`, `${m / 60} h`);
}
function syncFlat() {
  $('flatBtn')?.classList.toggle('on', flatMin() > 0);
  const s = $('flatState');
  if (s) s.textContent = flatTekst();
}
/* Watches what each poll brings, before the table takes the new value in. */
etter('api', (d, sti) => {
  if (sti !== '/api/poll' || !d || d.status !== 'done' || !S.activeDev) return;
  const ip = S.activeDev.address, vals = d.values && d.values[ip];
  if (!vals) return;
  const nu = Date.now();
  const hull = Math.max(60000, 4 * (parseInt($('pollInt')?.value, 10) || 5000));
  const cov = new Set((d.cov_ok && d.cov_ok[ip]) || []);
  for (const [objid, val] of Object.entries(vals)) {
    const p = S.pointIndex.get(objid);
    if (!p || p.type !== 'analog-input') continue;
    p._flatCov = cov.has(objid);
    if (!p._flatSett || nu - p._flatSist > hull) p._flatSett = p._flatEndret = nu;
    else if (val !== p.value) p._flatEndret = nu;
    p._flatSist = nu;
  }
});
/* The marks follow the polls, at most every other second. */
function merkFlat(tving) {
  const nu = Date.now();
  if (!S.rowIndex || (!tving && nu - FLAT_TICK < 2000)) return;
  FLAT_TICK = nu;
  for (const [objid, tr] of S.rowIndex) {
    const p = S.pointIndex.get(objid);
    const td = tr._valCell || (tr._valCell = tr.querySelector('td.c-val'));
    if (!p || !td) continue;
    const flat = flatVerdi(p, nu);
    if (flat === td.classList.contains('flat')) continue;
    td.classList.toggle('flat', flat);
    if (flat) td.title = flatTittel(p, nu); else td.removeAttribute('title');
  }
}
etter('pollTick', () => { if (!iFortid()) merkFlat(); });
etter('syncMenuStates', syncFlat);
if ($('flatBtn')) {
  $('flatBtn').onclick = () => {
    const navn = (m) => !m ? T('av', 'off') : m < 60 ? `${m} min` : T(`${m / 60} t`, `${m / 60} h`);
    aapneValg($('flatBtn'), FLAT_VALG.map(m => [m, navn(m)]), flatMin(), (neste) => {
      savePrefs({flatMin: neste});
      syncFlat(); merkFlat(true);
    });
  };
  syncFlat();
}

/* ------------------------------------------------------- recent points */
const SISTE_NOKKEL = 'nabe_siste_punkter';
function sistePunkter() {
  try { return JSON.parse(localStorage.getItem(SISTE_NOKKEL)) || []; } catch { return []; }
}
let SIST_REGISTRERT = '';
setInterval(() => {
  const d = S.activeDev, o = S.selected;
  if (!d || !o) return;
  const k = d.address + '|' + o;
  if (k === SIST_REGISTRERT) return;
  SIST_REGISTRERT = k;
  const p = S.pointIndex && S.pointIndex.get(o);
  const liste = sistePunkter().filter(x => !(x.ip === d.address && x.objid === o));
  liste.unshift({ip: d.address, objid: o, navn: (p && (p.name || p.description)) || o,
                 enhet: navnPaaEnhet(d)});
  try { localStorage.setItem(SISTE_NOKKEL, JSON.stringify(liste.slice(0, 10))); } catch {}
}, 1000);

function visSistePunkter() {
  document.getElementById('sisteLag')?.remove();
  const liste = sistePunkter();
  const lag = document.createElement('div');
  lag.id = 'sisteLag';
  lag.className = 'startskjerm';
  // One in a plant that is not open now is still told of, last, and says why it cannot be gone to
  const aapen = (x) => S.devices.some((d) => d.address === x.ip); liste.sort((a, b) => aapen(b) - aapen(a));
  const rad = (x, i) => {
    const p = aapen(x) && (S.cache[x.ip] || []).find((q) => q.objid === x.objid), ord = p ? sagtOm(p) : '';
    return `<button type="button" class="sp-siste${aapen(x) ? '' : ' borte'}" data-i="${i}"><span><b>${esc(p ? punktNavn(p) : x.navn)}</b><small>${esc([ord, x.enhet].filter(Boolean).join(', '))}</small></span><em>${p ? esc(verdiOrd(p)) : aapen(x) ? '' : T('ikke åpen nå', 'not open now')}</em></button>`;
  };
  lag.innerHTML = `<div class="ss-kort enkel liste" style="text-align:left" role="dialog" aria-label="${T('Siste punkter', 'Recent points')}">
    <div class="ss-tittel">${T('Siste punkter', 'Recent points')} <kbd style="margin-left:6px">Ctrl E</kbd></div>
    <div class="ss-liste">${liste.length ? liste.map(rad).join('') : `<div class="alarm-tom">${T('Ingen ennå. Klikk på noen punkter først.', 'None yet. Click a few points first.')}</div>`}</div></div>`;
  document.body.appendChild(lag);
  const lukk = () => lag.remove();
  lag.addEventListener('click', e => { if (e.target === lag) lukk(); });
  document.addEventListener('keydown', function esc_(e) { if (e.key === 'Escape') { lukk(); document.removeEventListener('keydown', esc_); } });
  const knapper = [...lag.querySelectorAll('.sp-siste')];
  // Straight back to the one before the one that is open
  (knapper.find((b) => { const x = liste[+b.dataset.i]; return !(S.activeDev && x.ip === S.activeDev.address && x.objid === S.selected); }) || knapper[0])?.focus();
  lag.addEventListener('keydown', (e) => { const n = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (!n || !knapper.length) return; e.preventDefault(); knapper[(knapper.indexOf(document.activeElement) + n + knapper.length) % knapper.length].focus(); });
  knapper.forEach(b => b.onclick = async () => {
    const x = liste[Number(b.dataset.i)];
    lukk();
    if (!aapen(x)) { toast(T(`${x.enhet} er ikke åpen nå. Skann ${utenPrefiks(x.ip)} først.`, `${x.enhet} is not open now. Scan ${utenPrefiks(x.ip)} first.`)); return; }
    if (!S.activeDev || S.activeDev.address !== x.ip) {
      selectDevice(x.ip);
      for (let i = 0; i < 80 && !(S.activeDev && S.activeDev.address === x.ip && S.pointIndex && S.pointIndex.get(x.objid)); i++) await new Promise(r => setTimeout(r, 150));
    }
    if (!(S.pointIndex && S.pointIndex.get(x.objid))) return;
    selectPoint(x.objid);
    document.querySelector(`#pointsWrap tr[data-o="${CSS.escape(x.objid)}"]`)?.scrollIntoView({block: 'center'});
  });
}
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') { e.preventDefault(); visSistePunkter(); }
});

/* ------------------------------------------------- what NABE knows about */
const LEVERANDOR_TIPS = [
  [/wago/i, 'WAGO. Sjekk klokka, de glemmer den.', 'WAGO. Check the clock, they forget it.'],
  [/regin|corrigo/i, 'Regin. Alarmklassen står ofte i beskrivelsen.', 'Regin. The alarm class is often in the description.'],
  [/distech/i, 'Distech. Mange punkter, få beskrivelser. Lykke til.', 'Distech. Many points, few descriptions. Good luck.'],
  [/johnson|jci|metasys/i, 'JCI. «I alarm» betyr ofte bare overstyrt. Se på flaggene.', 'JCI. "In alarm" often just means overridden. Read the flags.'],
  [/siemens/i, 'Siemens. Prioritetene er der de skal være. Stort sett.', 'Siemens. The priorities are where they should be. Mostly.'],
  [/beckhoff/i, 'Beckhoff. Noen har skrevet strukturert tekst her. Vær snill.', 'Beckhoff. Someone wrote structured text here. Be kind.'],
  [/tridium|niagara/i, 'En JACE. Den vet mer om anlegget enn noen andre her.', 'A JACE. It knows more about this plant than anyone here.'],
  [/exor/i, 'Exor. Et panel som tror det er en regulator.', 'Exor. A panel that thinks it is a controller.'],
];
const LEV_SAGT = new Set();
setInterval(() => {
  const d = S.activeDev;
  if (!d || !S.points.length) return;
  const navn = d.vendor_name || '';
  for (const [re, nb, en] of LEVERANDOR_TIPS) {
    if (re.test(navn) && !LEV_SAGT.has(re.source)) {
      LEV_SAGT.add(re.source);
      nabeSier(T(nb, en), null, 'lev:' + re.source);
      return;
    }
  }
}, 4000);

/* The System button above the table. Remembered between visits. */
(function systemKnapp() {
  const b = $('sysBtn');
  if (!b) return;
  S.grupperSystem = !!loadPrefs().grupperSystem;
  const vis = () => { b.classList.toggle('on', S.grupperSystem); const s = b.querySelector('.menu-state'); if (s) s.textContent = S.grupperSystem ? T('på', 'on') : ''; };
  vis();
  b.onclick = () => {
    S.grupperSystem = !S.grupperSystem;
    savePrefs({grupperSystem: S.grupperSystem});
    vis();
    if (S.activeDev) renderPoints();
  };
})();

/* ------------------------------------------------ avvik fra settpunkt
   One list across every device that has been read: where the measured value
   stands away from its setpoint, worst first. The pairing is the same one the
   trend uses (finnSettpunkt), so the two never disagree. */
(function avvikFraSettpunkt() {
  const GRENSER = [0, 0.02, 0.05, 0.1];
  let grense = 0.02, sist = 0;
  const lag = document.createElement('div');
  lag.id = 'avvikOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);

  const alder = (ip) => {
    const m0 = S.cacheMeta[ip], t = m0 && (m0.heleAt || m0.readAt);
    if (!t) return '';
    const m = Math.round((Date.now() - t) / 60000);
    return m < 1 ? T('nå', 'now') : T(`${m} min siden`, `${m} min ago`);
  };
  const enhetNavn = (ip) => navnPaaEnhet(ip);

  function rader() {
    const alle = settpunktAvvik(S.cache), over = alle.filter(r => r.rel >= grense);
    return {alle: alle.length, over: over.length, vist: over.slice(0, 200)};
  }
  /* What the list has not seen, so an empty one is not taken for a plant in order. */
  function dekning() {
    const e = (S.devices || []).filter(d => !erTvilling(d)), lest = e.filter(d => (S.cache[d.address] || []).length);
    return window.nabeForslagsregler ? window.nabeForslagsregler.grunnlagNaa({lest: lest.length, totalt: e.length}) : '';
  }
  function kropp(r) {
    if (!r.vist.length) {
      return `<tr><td colspan="4" class="sp-tom">${r.alle
        ? T('Ingen avvik over grensen i det som er lest.', 'No deviations above the limit in what has been read.')
        : T('Fant ingen punkter med settpunkt i enhetene som er lest.', 'No points with a setpoint in the devices read so far.')}</td></tr>`;
    }
    return r.vist.map(x => {
      const u = esc(x.p.unit_symbol || '');
      // Two values 20 times apart under the same name and unit are more often a wrong unit
      // or a wrong pairing than a plant that far off. Said quietly, never hidden.
      const a = Math.abs(x.p.value), b = Math.abs(x.sp.value);
      const skjev = Math.max(a, b) > 20 * Math.max(Math.min(a, b), 1);
      return `<tr data-ip="${esc(x.ip)}" data-o="${esc(x.p.objid)}" title="${esc((x.p.name || x.p.objid) + ' / ' + (x.sp.name || ''))}">
        <td><div class="sp-navn">${esc(x.p.name || x.p.objid)}</div>
            <div class="sp-meta">${esc(enhetNavn(x.ip))}${alder(x.ip) ? ', ' + esc(alder(x.ip)) : ''}${skjev ? ', ' + esc(T('verdiene ligger langt fra hverandre, sjekk enhet', 'values far apart, check the unit')) : ''}</div></td>
        <td class="t">${esc(tallMed(x.p.value, x.p.unit_symbol))} ${u}</td>
        <td class="t">${esc(tallMed(x.sp.value, x.p.unit_symbol))} ${u}</td>
        <td class="t sp-avvik${x.rel >= 0.1 ? ' stor' : ''}">${x.avvik > 0 ? '+' : ''}${esc(tallMed(x.avvik, x.p.unit_symbol))} ${u}</td></tr>`;
    }).join('');
  }
  function tegn() {
    const r = rader();
    lag.innerHTML = `<div class="gs-modal sp-modal"><div class="gs-head"><span class="gd-tittel">${T('Avvik fra settpunkt', 'Deviation from setpoint')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="sp-kropp"><div class="sp-topp"><span id="spAnt"></span>
        <select id="spGrense" class="field">${GRENSER.map(g => `<option value="${g}"${g === grense ? ' selected' : ''}>${g ? '≥ ' + g * 100 + ' %' : T('Alle', 'All')}</option>`).join('')}</select></div>
        <div class="sp-rull"><table class="sp-tab"><thead><tr><th>${T('Punkt', 'Point')}</th><th class="t">${T('Verdi', 'Value')}</th><th class="t">${T('Settpunkt', 'Setpoint')}</th><th class="t">${T('Avvik', 'Deviation')}</th></tr></thead>
        <tbody id="spRader"></tbody></table></div><div class="sp-meta" id="spDekning"></div></div></div>`;
    oppdater(r);
  }
  function oppdater(r = rader()) {
    $('spAnt').textContent = T(`${r.over} av ${r.alle}`, `${r.over} of ${r.alle}`) + (r.over > r.vist.length ? T(`, de ${r.vist.length} største vises`, `, the ${r.vist.length} largest are shown`) : '');
    $('spDekning').textContent = dekning();
    $('spRader').innerHTML = kropp(r);
  }

  lag.addEventListener('click', (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lag.hidden = true; return; }
    const tr = e.target.closest('tr[data-ip]');
    if (tr) { lag.hidden = true; gaaTilPunkt(tr.dataset.ip, tr.dataset.o); }
  });
  lag.addEventListener('change', (e) => {
    if (e.target.id === 'spGrense') { grense = Number(e.target.value); oppdater(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !lag.hidden) { lag.hidden = true; e.stopPropagation(); }
  }, true);
  // Live values move the list while it is open, at most every other second.
  etter('pollTick', () => {
    if (lag.hidden || Date.now() - sist < 2000 || !$('spRader')) return;
    sist = Date.now();
    oppdater();
  });

  window.aapneAvvik = () => { if (!S.devices.length) { toast(T('Skann et anlegg først', 'Scan a plant first')); return; } tegn(); lag.hidden = false; };
  if ($('avvikBtn')) $('avvikBtn').onclick = () => { closeMenus(); window.aapneAvvik(); };
})();
