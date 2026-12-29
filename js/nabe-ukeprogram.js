/* NABE - ukeprogram: reading, drawing and editing a weekly schedule.
   Moved out of app.js; shares its globals. Loaded right after app.js. */
'use strict';

/* ---------------------------------------------------------------- schedules */
/* BACnet stores a weekly schedule as transition points: "at 07:00 the value
   becomes X". A week grid needs spans, so each entry runs until the next one
   or to midnight. */
// A function, not a list: the language is not known yet when this file is read.
const schedDag = (i) => [T('man', 'Mon'), T('tir', 'Tue'), T('ons', 'Wed'), T('tor', 'Thu'), T('fre', 'Fri'), T('lør', 'Sat'), T('søn', 'Sun')][i];

function timeToMin(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
  return m ? (+m[1]) * 60 + (+m[2]) : null;
}
function minToTime(v) {
  const h = Math.floor(v / 60), m = v % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

function spansFromEntries(entries) {
  const pts = (entries || [])
    .map(e => ({min: timeToMin(e.time), value: e.value}))
    .filter(e => e.min !== null)
    .sort((a, b) => a.min - b.min);
  if (!pts.length) return [];

  const spans = [];
  // A schedule that does not start at midnight leaves the small hours to the
  // previous day's last value; show that rather than a hole.
  if (pts[0].min > 0) {
    spans.push({from: 0, to: pts[0].min, value: pts[pts.length - 1].value, carried: true});
  }
  pts.forEach((p, i) => {
    const to = i + 1 < pts.length ? pts[i + 1].min : 24 * 60;
    if (to > p.min) spans.push({from: p.min, to, value: p.value});
  });
  return spans;
}

/* Who is holding this point.

   An overridden point is one that is not following its own logic, and the tool
   said that much already. What it did not say was at which priority - and that
   is the difference between "a person forced this from a keyboard" (priority 8
   is the operator level) and "a program is driving it" (16 is the bottom). On
   a commissioning job that is the whole question, and it was one that sent you
   into another tool to answer.

   Read only for the points on screen, and only when you ask to see the
   overridden ones: a priority-array is sixteen values per object, and reading
   it for two thousand points on every load would cost more than it is worth. */
const PRI_NAVN = {
  1: ['manuell nød', 'manual life safety'], 2: ['automatisk nød', 'automatic life safety'],
  5: ['kritisk', 'critical equipment'], 6: ['minimum på', 'minimum on/off'],
  8: ['operatør', 'manual operator'], 10: ['automatikk', 'automation'], 16: ['laveste', 'lowest'],
};

function tvungetTekst(p) {
  const f = p._tvunget;
  if (!f) return '';
  if (!f.pri) return f.grunn || '';
  return T('holdt', 'held') + ` @${f.pri}${PRI_NAVN[f.pri] ? ', ' + T(PRI_NAVN[f.pri][0], PRI_NAVN[f.pri][1]) : ''}`;
}

async function hentTvungne() {
  if (!S.activeDev) return;
  const kandidater = visiblePoints()
    .filter(p => p.writable && !p._tvunget
              && (p.status || []).some(s => s === 'overridden' || s === 'out-of-service'))
    .slice(0, 400);
  if (!kandidater.length) return;
  const adr = S.activeDev.address; let d;
  try {
    d = await api('/api/points/forced',
                  {address: adr, objids: kandidater.map(p => p.objid)});
  } catch { return; }
  if (d.status !== 'done' || !staarPaa(adr)) return;
  let holdt = 0, lokalt = 0;
  Object.entries(d.forced || {}).forEach(([oid, f]) => {
    const p = S.pointIndex.get(oid);
    if (!p) return;
    p._tvunget = f;
    p._hay = undefined;
    if (f.pri) holdt++; else if (f.grunn === 'lokal overstyring pa enheten') lokalt++;
  });
  renderPoints();
  const deler = [];
  if (holdt) deler.push(T(`${holdt} holdt av en prioritet`, `${holdt} held by a priority`));
  if (lokalt) deler.push(T(`${lokalt} overstyrt lokalt p\u00e5 enheten`, `${lokalt} overridden locally on the device`));
  if (deler.length) toast(deler.join(' \u00b7 '));
}

/* What a schedule is doing right now, and when that changes.
   A schedule row reading "1" is useless on a point list - the question is
   always "is it on, and until when". Both answers are in the weekly schedule,
   which the server now reads alongside the points.

   The controller's own clock decides, not the PC's: a schedule fires on
   device time, and on this site one controller is 18 days out. */
function schedNow(p) {
  const uke = p.weekly;
  if (!Array.isArray(uke) || !uke.length) return null;

  const klokke = deviceNow(p._adr);
  // BACnet weekly-schedule index 0 is Monday; JS getDay() has Sunday at 0.
  let dag = (klokke.getDay() + 6) % 7;
  const min = klokke.getHours() * 60 + klokke.getMinutes();

  const spans = i => spansFromEntries((uke[i] || {}).entries);
  const idag = spans(dag);
  // A day with no entries is not a gap in our reading - the schedule simply
  // has no transitions that day and holds schedule-default. Saying so beats
  // showing an empty cell that looks like a failed read.
  if (!idag.length) return {tom: true};

  const naa = idag.find(sp => min >= sp.from && min < sp.to);
  if (!naa) return {tom: true};

  // Walk forward for the next transition - it may be past midnight, and a
  // schedule that holds one value all week has none at all. Only a change to a
  // DIFFERENT value counts: a schedule sitting at 1 every day was reporting
  // "til fre 00:00 -> 1", which is a transition to what it already is.
  let neste = idag.find(sp => sp.from > min && sp.value !== naa.value);
  let dagerFram = 0;
  while (!neste && dagerFram < 7) {
    dagerFram++;
    neste = spans((dag + dagerFram) % 7).find(sp => sp.value !== naa.value);
  }
  if (dagerFram >= 7) neste = null;

  return {
    verdi: naa.value,
    til: neste ? minToTime(neste.from) : null,
    nesteVerdi: neste ? neste.value : null,
    dagerFram,
  };
}

/* The controller's clock, as far as we know it.

   device-time is a reading taken when the device was identified, so using it
   directly would freeze "now" at that moment. clock-drift is the offset that
   was measured against this PC, and that offset stays true as time passes -
   so apply it to the current time instead. Falls back to this PC's clock when
   the device never answered local-date/local-time. With an address it is that
   device's clock, and not the one of the device that happens to be open. */
function deviceNow(adr) {
  const dev = adr ? {address: adr} : (!$('schOverlay').hidden && S.urDev) || S.activeDev || {};
  const id = (S.identity || {})[dev.address] || {};
  const drift = id['clock-drift'];
  return typeof drift === 'number' ? new Date(Date.now() + drift * 1000) : new Date();
}

function schedTekst(p) {
  const st = schedNow(p);
  if (!st) return '';
  if (st.tom) return T('ingen skift i dag', 'no changes today');
  if (!st.til) return T('hele uka', 'all week');
  const naar = st.dagerFram === 0 ? st.til
             : st.dagerFram === 1 ? T('i morgen ', 'tomorrow ') + st.til
             : schedDag((deviceNow(p._adr).getDay() + 6 + st.dagerFram) % 7) + ' ' + st.til;
  // Two states: that it changes says what it changes to.
  const to = [st.verdi, st.nesteVerdi].every(v => v === true || v === false || v === 'active' || v === 'inactive');
  return `${T('til', 'until')} ${naar}${to ? '' : T(', så ', ', then ') + urOrd(p._adr ? p : {...p, _adr: S.activeDev && S.activeDev.address}, st.nesteVerdi).toLowerCase()}`;
}

/* ---------------------------------------------------------------- the light of a schedule
   A schedule is drawn as light, the same light that stands in a window where something runs. Off is dark and draws nothing, the most
   the schedule ever asks for is full light, and a step between them something between. So on and off are told apart by light and dark,
   never by green and red, and a week can be read from across the room. */
function urTall(v) {
  const o = String(v).toLowerCase();
  if (o === 'true' || o === 'active') return 1;
  if (o === 'false' || o === 'inactive') return 0;
  const n = typeof v === 'number' ? v : lesTall(v);
  return Number.isFinite(n) ? n : null;
}
const UR_AV = /^(av|off|stopp(et)?|stop(ped)?|natt|night|unoccupied|standby|spar|lav|low|inaktiv)$/i;
/* s -> (value -> 0..1, or null for a schedule that lets go). */
function urSkala(s) {
  const alle = [];
  for (const d of s.weekly || []) for (const e of d.entries || []) if (e.value !== null && e.value !== undefined) alle.push(e.value);
  if (s.value !== null && s.value !== undefined) alle.push(s.value);
  const tall = alle.every(v => urTall(v) !== null), av = (v) => (tall ? urTall(v) : UR_AV.test(String(v)) ? '' : String(v));
  const trinn = [...new Set(alle.map(av))].sort((x, y) => (tall ? x - y : NORSK.compare(x, y)));
  return (v) => {
    if (v === null || v === undefined) return null;
    const x = av(v);
    if (trinn.length < 2) return x === 0 || x === '' ? 0 : 1;
    return Math.max(0, trinn.indexOf(x)) / (trinn.length - 1);
  };
}
/* What a value is called: by the point the schedule runs when that has words for its states, else on and off, else as it stands.
   A plain on is nobody's state number one: only a point that is on or off itself has words for it. */
function urOrd(s, v) {
  if (v === null || v === undefined) return T('Slipper', 'Releases');
  const n = urTall(v), pkt = (S.cache || {})[s._adr] || [], avPaa = typeof v !== 'number' && !Number.isFinite(Number(v));
  const mal = (s.styrer || []).filter(r => r.enhet === null || r.enhet === undefined).map(r => pkt.find(p => p.objid === r.objid)).find(p => p && Array.isArray(p.state_text) && p.state_text.length && (!avPaa || /^binary/.test(p.type)));
  const t = mal && n !== null ? mal.state_text[/^binary/.test(mal.type) ? n : n - 1] : '';
  if (t) return t;
  if (['true', 'false', 'active', 'inactive'].includes(String(v).toLowerCase())) return n ? T('På', 'On') : T('Av', 'Off');
  return typeof v === 'number' ? visTall(v) : String(v);
}
const klokkeMin = (m) => (m === 1440 ? '24:00' : minToTime(m));
/* The periods of a day, with two that say the same made into one. */
function urPerioder(entries) {
  const ut = [];
  for (const sp of spansFromEntries(entries)) {
    const f = ut[ut.length - 1];
    if (f && String(f.value) === String(sp.value)) f.to = sp.to; else ut.push({...sp});
  }
  return ut;
}
/* A day as a strip: midnight to midnight, lit where it is on, with a tick where the clock stands now. */
function urStripe(s, entries, naa, lys = urSkala(s)) {
  return `<span class="ur-stripe" aria-hidden="true">${urPerioder(entries).map(x => {
    const l = lys(x.value);
    return l === 0 ? '' : `<i${l === null ? ' class="slipp"' : ''} style="left:${(x.from / 14.4).toFixed(2)}%;width:${((x.to - x.from) / 14.4).toFixed(2)}%;--l:${(l ?? 0).toFixed(2)}"></i>`;
  }).join('')}${naa === undefined || naa === null ? '' : `<b style="left:${(naa / 14.4).toFixed(2)}%"></b>`}</span>`;
}
/* The same day in words: when it is on, or each change when there is more than on and off. */
function urDagTekst(s, entries, lys = urSkala(s)) {
  const p = urPerioder(entries);
  if (!p.length) return T('ingen skift', 'no changes');
  const nivaa = new Set(p.map(x => lys(x.value)));
  if ([...nivaa].every(l => l === 0 || l === 1)) {
    const paa = p.filter(x => lys(x.value) === 1);
    return !paa.length ? T('av hele dagen', 'off all day') : paa.length === 1 && paa[0].from === 0 && paa[0].to === 1440 ? T('på hele dagen', 'on all day')
      : paa.map(x => `${klokkeMin(x.from)}\u2013${klokkeMin(x.to)}`).join(', ');
  }
  return p.map(x => `${minToTime(x.from)} ${urOrd(s, x.value)}`).join(', ');
}
/* How it stands now: the value read, and when the week changes it. */
function urNaaTekst(s) {
  const st = schedNow(s);
  return {ord: urOrd(s, s.value ?? (st && !st.tom ? st.verdi : null)), til: st && st.til ? schedTekst(s) : st && !st.tom ? T('hele uka', 'all week') : ''};
}
/* Seven strips, Monday first: the week in the side pane. */
function urUkeListe(s) {
  const n = deviceNow(s._adr), idag = (n.getDay() + 6) % 7, min = n.getHours() * 60 + n.getMinutes(), lys = urSkala(s);
  return `<div class="ur-uke">${(s.weekly || []).map((d, i) => `<div class="ur-uke-d${i === idag ? ' i-dag' : ''}" title="${esc(`${schedDag(i)}: ${urDagTekst(s, d.entries, lys)}`)}"><span>${schedDag(i)}</span>${urStripe(s, d.entries, i === idag ? min : null, lys)}</div>`).join('')}
    <div class="ur-uke-akse"><span></span><span>${[0, 6, 12, 18, 24].map(h => `<i style="left:${h / .24}%">${String(h).padStart(2, '0')}</i>`).join('')}</span></div></div>`;
}

/* The week grid, editable the way Niagara's BACnet scheduler is: drag a
   block's edge to move the transition it starts, drag its middle to move the
   whole period, double-click to change the value. Nothing is sent to the
   controller until "Lagre til kontroller" - the grid edits a working copy so
   a mis-drag costs nothing.

   The underlying BACnet model is transitions, not blocks: a day is a list of
   {time, value} pairs and a block is simply the gap until the next pair. That
   is why dragging a block's bottom edge moves the NEXT transition. */
const SNAP_MIN = 15;                    // minutter dragging snapper til
let WK_H = 520;                         // px for 24 hours, fitted to the window so the whole day is seen at once

function snapMin(m) {
  return Math.max(0, Math.min(1440 - SNAP_MIN,
    Math.round(m / SNAP_MIN) * SNAP_MIN));
}

function renderWeekGrid(sch, ny) {
  const lys = urSkala(sch), n = deviceNow(sch._adr), idag = (n.getDay() + 6) % 7, naa = n.getHours() * 60 + n.getMinutes(), kanRedigere = !S.readOnly;
  const cols = (sch.weekly || []).map((day, i) => {
    const entries = (day.entries || []).slice().sort((a, b) => timeToMin(a.time) - timeToMin(b.time));
    const blocks = spansFromEntries(entries).map(sp => {
      const top = (sp.from / 1440) * WK_H, hgt = ((sp.to - sp.from) / 1440) * WK_H, l = lys(sp.value), ord = urOrd(sch, sp.value), tid = `${minToTime(sp.from)}\u2013${klokkeMin(sp.to)}`;
      // Which transition does this block start from? A carried block belongs to the previous day and has no entry of its own to drag.
      const idx = sp.carried ? -1 : entries.findLastIndex(e => timeToMin(e.time) === sp.from), kan = kanRedigere && idx >= 0;
      const valgt = S.ukeValgt && S.ukeValgt.dag === i && S.ukeValgt.idx === idx;
      return `<div class="wk-blk${l === null ? ' slipp' : l === 0 ? ' av' : ''}${l > .45 ? ' lyst' : ''}${sp.carried ? ' carried' : ''}${kan ? ' redigerbar' : ''}${valgt ? ' valgt' : ''}${hgt < 40 ? ' lav' : ''}${hgt < 19 ? ' smal' : ''}"
                   data-dag="${i}" data-idx="${idx}" data-til="${sp.to}" style="top:${top}px;height:${Math.max(hgt, 2)}px;--l:${(l ?? 0).toFixed(2)}"
                   title="${esc(`${ord} ${tid}`)}${kan ? T(', klikk for å endre nedenfor, dra for å flytte', ', click to change below, drag to move') : ''}">
        ${kan ? '<span class="wk-grep topp"></span>' : ''}<b>${esc(ord)}</b><i>${tid.replace('\u2013', '\u2013<wbr>')}</i>${kan ? '<span class="wk-grep bunn"></span>' : ''}
      </div>`;
    }).join('');
    return `<div class="wk-col${i === idag ? ' i-dag' : ''}">
      <div class="wk-day">${schedDag(i) || day.day}${i === idag ? `<small>${T('i dag', 'today')}</small>` : ''}</div>
      <div class="wk-body" data-dag="${i}">${blocks || `<div class="wk-empty">${T('ingen skift', 'no changes')}</div>`}${i === idag ? `<div class="wk-naa" style="top:${(naa / 1440 * 100).toFixed(2)}%"><b>${minToTime(naa)}</b></div>` : ''}</div>
    </div>`;
  }).join('');
  return `<div class="wk-wrap${ny ? ' ny' : ''}" style="--wh:${WK_H}px">
    <div class="wk-axis">${[0, 3, 6, 9, 12, 15, 18, 21, 24].map(h => `<span style="top:${h / 24 * 100}%">${String(h).padStart(2, '0')}</span>`).join('')}</div>
    <div class="wk-grid">${cols}</div>
  </div>`;
}
// The line for now moves with the clock of the device while the week is open.
setInterval(() => {
  const b = !document.hidden && document.querySelector('#schOverlay:not([hidden]) .wk-naa'); if (!b) return;
  const n = deviceNow(), m = n.getHours() * 60 + n.getMinutes(); b.style.top = (m / 14.4).toFixed(2) + '%'; b.firstElementChild.textContent = minToTime(m);
}, 15000);

/* ------------------------------------------------------- redigering */
/* S.ukeKladd holds the working copy; S.ukeRort says whether it differs from
   what the controller has. */
function ukeKladd() {
  return S.ukeKladd;
}

/* The head, the names of the days and the foot take their part. What is left is for the 24 hours, so the whole day is seen at once. */
function ukeHoyde() {
  const kropp = $('schBody'), main = kropp.parentElement, r = kropp.getBoundingClientRect(), topp = r.top - main.getBoundingClientRect().top + main.scrollTop;
  return r.width ? Math.round(Math.max(300, Math.min(660, main.clientHeight - topp - 34 - 22 - (S.readOnly ? 46 : 74) - ($('schEdit').hidden ? 0 : 76)))) : WK_H;
}
window.addEventListener('resize', () => { if (!$('schOverlay').hidden && !$('schBody').hidden && S.ukeKladd && Math.abs(ukeHoyde() - WK_H) > 2) tegnUke(); });
function tegnUke(ny) {
  const sch = S.ukeKladd;
  if (!sch) return;
  WK_H = ukeHoyde();
  const note = !(sch.weekly || []).length
    ? `<div class="wk-note">${T('NABE fikk ikke lest ukeprogrammet i dette uret. Det kan ha tider likevel.', 'NABE could not read the week of this schedule. It may have times all the same.')} <button type="button" class="btn" id="ukeLes">${T('Les på nytt', 'Read again')}</button></div>`
    : (sch.weekly || []).every(d => !(d.entries || []).length)
    ? `<div class="wk-note">${T('Dette skjemaet har ingen tidspunkt lagt inn i kontrolleren. '
      + 'Dra i en tom dag for å legge inn den første perioden.', 'This schedule has no times in the controller. '
      + 'Drag in an empty day to add the first period.')}</div>`
    : '';
  /* Every edit redraws the whole week, which throws away the field being
     typed in - so remember where the cursor was and put it back. Without this
     you type an hour, the row rebuilds, and the next keystroke goes nowhere. */
  const aktiv = document.activeElement;
  const fokusId = (aktiv && $('schEdit') && $('schEdit').contains(aktiv)) ? aktiv.id : null;

  $('schBody').innerHTML = (sch.weekly || []).length ? note + renderWeekGrid(sch, ny === true) + ukeFot() : note;
  if ($('ukeLes')) $('ukeLes').onclick = () => openSchedules(sch.objid, (S.urDev || S.activeDev).address, true);
  tegnRedigering();
  koblUke();

  if (fokusId) {
    const igjen = $(fokusId);
    if (igjen) { igjen.focus(); if (igjen.select) igjen.select(); }
  }
}

function ukeFot() {
  if (S.readOnly) {
    return `<div class="wk-foot"><span class="wk-hint">${T('Lesemodus er på, så ukeprogrammet kan ses og ikke endres.', 'Read-only is on, so the schedule can be seen and not changed.')}</span></div>`;
  }
  return `<div class="wk-foot">
    <span class="wk-hint">${T('Klikk en blokk og endre tidene nederst. Dra blokken for å flytte den, dra kanten for å endre lengden, og dra i en tom dag for å tegne en ny. «Del i to» lager to av én.',
      'Click a block and change the times below. Drag the block to move it, drag the edge to change the length, and drag in an empty day to draw a new one. “Split in two” makes two of one.')}</span>
    <span>
      <button class="btn" id="ukeAngre"${S.ukeRort ? '' : ' disabled'}>${T('Forkast', 'Discard')}</button>
      <button class="btn primary" id="ukeLagre"${S.ukeRort ? '' : ' disabled'}>${T('Lagre til kontroller', 'Save to the controller')}</button>
    </span>
  </div>`;
}

function koblUke() {
  const rot = $('schBody');
  if (!rot || S.readOnly) return;

  rot.querySelectorAll('.wk-blk.redigerbar').forEach(el => {
    el.addEventListener('mousedown', ev => startDra(ev, el));
    el.addEventListener('contextmenu', ev => { ev.preventDefault(); fjernSkift(el); });
  });
  // Dragging across an empty part of a day is how a new period is made -
  // the same gesture as in the scheduler people already use.
  rot.querySelectorAll('.wk-body').forEach(el => {
    el.addEventListener('mousedown', ev => startNyPeriode(ev, el));
  });

  const a = $('ukeAngre');
  if (a) a.onclick = () => {
    S.ukeKladd = JSON.parse(JSON.stringify(S.ukeOrig));
    S.ukeRort = false;
    tegnUke();
    toast(T('Endringene er forkastet', 'The changes are discarded'));
  };
  const l = $('ukeLagre');
  if (l) l.onclick = () => lagreUke();
}

function dagEntries(dag) {
  const d = S.ukeKladd.weekly[dag];
  if (!d.entries) d.entries = [];
  d.entries.sort((a, b) => timeToMin(a.time) - timeToMin(b.time));
  return d.entries;
}

function startDra(ev, el) {
  if (ev.button !== 0) return;
  ev.preventDefault();
  ev.stopPropagation();          // ellers starter dagen en ny periode under
  const dag = +el.dataset.dag, idx = +el.dataset.idx;
  const entries = dagEntries(dag);
  const e = entries[idx];
  if (!e) return;
  // Selecting is the point of the click; the drag is what may or may not
  // follow. Doing it here means a plain click both selects and fills the row
  // at the bottom without a second gesture.
  velgBlokk(dag, idx);

  const r = el.getBoundingClientRect();
  const naerTopp = ev.clientY - r.top < 8;
  const naerBunn = r.bottom - ev.clientY < 8;
  const neste = entries[idx + 1];

  const start = ev.clientY;
  const startEgen = timeToMin(e.time);
  const startNeste = neste ? timeToMin(neste.time) : null;
  // A transition may not pass its neighbours; the day would reorder itself
  // under the pointer and the drag would become nonsense.
  const forrige = idx > 0 ? timeToMin(entries[idx - 1].time) : 0;
  const etter = startNeste !== null ? startNeste : 1440;

  const flytt = m => {
    const dm = ((m.clientY - start) / WK_H) * 1440;
    if (naerBunn && neste) {
      const etterNeste = entries[idx + 2] ? timeToMin(entries[idx + 2].time) : 1440;
      neste.time = minToTime(Math.max(startEgen + SNAP_MIN,
        Math.min(etterNeste - SNAP_MIN, snapMin(startNeste + dm))));
    } else if (naerTopp || !neste) {
      e.time = minToTime(Math.max(forrige + (idx > 0 ? SNAP_MIN : 0),
        Math.min(etter - SNAP_MIN, snapMin(startEgen + dm))));
    } else {
      // Middle: move the whole period, both edges together.
      const lengde = startNeste - startEgen;
      const etterNeste = entries[idx + 2] ? timeToMin(entries[idx + 2].time) : 1440;
      let ny = snapMin(startEgen + dm);
      ny = Math.max(forrige + (idx > 0 ? SNAP_MIN : 0), Math.min(etterNeste - lengde, ny));
      e.time = minToTime(ny);
      neste.time = minToTime(ny + lengde);
    }
    S.ukeRort = true;
    tegnUke();
  };
  const slipp = () => {
    document.removeEventListener('mousemove', flytt);
    document.removeEventListener('mouseup', slipp);
    document.querySelectorAll('.gs-overlay.drar').forEach((x) => x.classList.remove('drar'));
  };
  el.closest('.gs-overlay')?.classList.add('drar');
  document.addEventListener('mousemove', flytt);
  document.addEventListener('mouseup', slipp);
}

/* ------------------------------------------------ valg og bunnraden */
function velgBlokk(dag, idx) {
  S.ukeValgt = (idx >= 0) ? {dag, idx} : null;
  const rot = $('schBody');
  if (rot) rot.querySelectorAll('.wk-blk').forEach(b => b.classList.toggle(
    'valgt', +b.dataset.dag === dag && +b.dataset.idx === idx));
  tegnRedigering();
}

/* Where a block ends is where the next one starts; the last one runs to
   midnight, which is why the end reads 00:00 there. */
function blokkSlutt(dag, idx) {
  const e = dagEntries(dag);
  return e[idx + 1] ? timeToMin(e[idx + 1].time) : 1440;
}

function tegnRedigering() {
  const bar = $('schEdit');
  if (!bar) return;
  const v = S.ukeValgt;
  const e = v ? dagEntries(v.dag)[v.idx] : null;
  if (!e || S.readOnly) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  bar.hidden = false;

  const fra = timeToMin(e.time);
  const til = blokkSlutt(v.dag, v.idx);
  const erNull = e.value === null;
  const valg = ukeVerdier();
  const opts = valg.map(x =>
    `<option value="${esc(x)}"${!erNull && String(e.value) === x ? ' selected' : ''}>${esc(urOrd(S.ukeKladd, x))}</option>`).join('');

  const lengde = Math.max(0, til - fra);
  const varighet = lengde >= 60
    ? `${Math.floor(lengde / 60)} t${lengde % 60 ? ' ' + (lengde % 60) + ' min' : ''}`
    : `${lengde} min`;

  const tid = (id, m) => `<span class="tid-boks">
      <input id="${id}T" class="tid-f" inputmode="numeric" maxlength="2" data-maks="23"
             value="${String(Math.floor(m / 60)).padStart(2, '0')}" aria-label="time">
      <span class="kolon">:</span>
      <input id="${id}M" class="tid-f" inputmode="numeric" maxlength="2" data-maks="59"
             data-steg="5" value="${String(m % 60).padStart(2, '0')}" aria-label="minutt">
    </span>`;

  bar.innerHTML = `
    <span class="wk-dag">${schedDag(v.dag)}</span>
    <label class="wk-felt"><span>${T('Fra', 'From')}</span>${tid('hs', fra)}</label>
    <label class="wk-felt"><span>${T('til', 'to')}</span>${tid('he', til === 1440 ? 0 : til)}</label>
    <label class="wk-felt"><span>${T('Verdi', 'Value')}</span><select id="hvVal" class="field"${erNull ? ' disabled' : ''}>${opts}</select></label>
    <label class="wk-null" title="${T('Uret gir fra seg punktet i stedet for å styre det (null)', 'The schedule lets go of the point instead of running it (null)')}"><input type="checkbox" id="hvNull"${erNull ? ' checked' : ''}> ${T('Slipper', 'Releases')}</label>
    <span class="wk-varighet">${esc(varighet)}${til === 1440 ? T(', til midnatt', ', to midnight') : ''}</span>
    <span class="wk-handling">
      <button class="btn" id="hvDel">${T('Del i to', 'Split in two')}</button>
      <button class="btn fare" id="hvFjern">${T('Fjern', 'Remove')}</button>
    </span>`;

  const tall = (id) => {
    const n = parseInt($(id).value, 10);
    return Number.isFinite(n) ? n : 0;
  };
  const les = id => {
    const t = Math.max(0, Math.min(23, tall(id + 'T')));
    const m = Math.max(0, Math.min(59, tall(id + 'M')));
    return t * 60 + m;
  };

  /* One behaviour for all four fields: digits only, two of them, arrow keys
     step, and the value is applied when the field is left or Enter is
     pressed - not on every keystroke, or typing "1" on the way to "11" would
     move the block to 01:00 first. */
  bar.querySelectorAll('.tid-f').forEach(inp => {
    const maks = +inp.dataset.maks;
    const steg = +(inp.dataset.steg || 1);
    const bruk = () => {
      const n = Math.max(0, Math.min(maks, tall(inp.id)));
      inp.value = String(n).padStart(2, '0');
      if (inp.id.startsWith('hs')) settStart(les('hs'));
      else settSlutt(les('he'));
    };
    inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/\D/g, '').slice(0, 2);
    });
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('change', bruk);
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); bruk(); return; }
      if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
      ev.preventDefault();
      /* Step the whole time, not the one field: pressing down on the minutes
         of 08:00 has to give 07:55, the way a clock behaves. Stepping the
         field on its own gave 08:55, which is an hour out and reads as a
         glitch. The hour field steps a whole hour. */
      const par = inp.id.slice(0, 2);            // 'hs' eller 'he'
      const d = (ev.key === 'ArrowUp' ? steg : -steg) * (inp.id.endsWith('T') ? 60 : 1);
      /* Stop at the ends of the day rather than wrapping. Wrapping 00:00 down
         to 23:55 produced a start later than its own end, which the clamp
         then pulled back to one minute before it - the block collapsed and
         it looked broken. Standing still at the boundary is the honest
         answer. */
      const naa = les(par);
      const ny = Math.max(0, Math.min(1439, naa + d));
      $(par + 'T').value = String(Math.floor(ny / 60)).padStart(2, '0');
      $(par + 'M').value = String(ny % 60).padStart(2, '0');
      if (par === 'hs') settStart(ny); else settSlutt(ny);
    });
  });

  $('hvVal').onchange = () => { e.value = $('hvVal').value; S.ukeRort = true; tegnUke(); };
  $('hvNull').onchange = () => {
    // BACnet lets a schedule entry hold Null, which means it stops commanding
    // rather than commanding something. It is a real value here, not a blank.
    e.value = $('hvNull').checked ? null : (ukeVerdier()[0] ?? '0');
    S.ukeRort = true;
    tegnUke();
  };
  $('hvFjern').onclick = () => {
    dagEntries(v.dag).splice(v.idx, 1);
    S.ukeValgt = null;
    S.ukeRort = true;
    tegnUke();
  };

  /* Dragging out a new period needs somewhere empty to start the drag, and on
     these controllers every day is already covered by a single all-day block -
     there is no empty pixel to grab. Splitting the selected block gives the
     same result from the block you are already looking at; the times are then
     typed in above, which is how an exact 11:30 gets entered anyway. */
  $('hvDel').onclick = () => {
    const midt = snapMin(fra + (Math.min(til, 1440) - fra) / 2);
    if (midt <= fra || midt >= til) { toast(T('Perioden er for kort til å deles', 'The period is too short to split'), true); return; }
    nyPeriode(v.dag, midt, Math.min(til, 1440));
  };
}

function settStart(min) {
  const v = S.ukeValgt;
  if (!v) return;
  const e = dagEntries(v.dag);
  const forrige = v.idx > 0 ? timeToMin(e[v.idx - 1].time) : -1;
  const neste = blokkSlutt(v.dag, v.idx);
  const ny = Math.max(forrige + 1, Math.min(neste - 1, min));
  e[v.idx].time = minToTime(ny);
  S.ukeRort = true;
  tegnUke();
}

/* Moving the end moves the NEXT transition. On the last block of the day
   there is no next one, so a new transition is inserted - carrying whatever
   was in force before this block, which is what "the period ends here" means.
*/
function settSlutt(min) {
  const v = S.ukeValgt;
  if (!v) return;
  const e = dagEntries(v.dag);
  const start = timeToMin(e[v.idx].time);
  if (min === 0) min = 1440;                       // 00:00 i sluttfeltet = midnatt
  if (e[v.idx + 1]) {
    const etter = e[v.idx + 2] ? timeToMin(e[v.idx + 2].time) : 1440;
    e[v.idx + 1].time = minToTime(Math.max(start + 1, Math.min(etter - 1, min)));
  } else if (min < 1440) {
    const tilbake = v.idx > 0 ? e[v.idx - 1].value : e[0].value;
    e.push({time: minToTime(Math.max(start + 1, min)), value: tilbake});
  }
  S.ukeRort = true;
  tegnUke();
}

/* Drag across empty space to lay out a new period. Two transitions go in: one
   at the start carrying the new value, one at the end putting back whatever
   was running before - so the rest of the day is left exactly as it was. */
function startNyPeriode(ev, kropp) {
  if (ev.button !== 0 || ev.target !== kropp) return;
  ev.preventDefault();
  const dag = +kropp.dataset.dag;
  const r = kropp.getBoundingClientRect();
  const fra = snapMin(((ev.clientY - r.top) / WK_H) * 1440);

  const spok = document.createElement('div');
  spok.className = 'wk-ny';
  kropp.appendChild(spok);
  let til = fra;

  const tegn = () => {
    const a = Math.min(fra, til), b = Math.max(fra, til);
    spok.style.top = (a / 1440) * WK_H + 'px';
    spok.style.height = Math.max(2, ((b - a) / 1440) * WK_H) + 'px';
    spok.innerHTML = `<b>${minToTime(a)} - ${minToTime(b === 1440 ? 0 : b)}</b>`;
  };
  tegn();

  const flytt = m => {
    til = snapMin(((m.clientY - r.top) / WK_H) * 1440);
    tegn();
  };
  const slipp = () => {
    document.removeEventListener('mousemove', flytt);
    document.removeEventListener('mouseup', slipp);
    document.querySelectorAll('.gs-overlay.drar').forEach((x) => x.classList.remove('drar'));
    spok.remove();
    const a = Math.min(fra, til), b = Math.max(fra, til);
    // A click without a drag should not silently create anything.
    if (b - a < SNAP_MIN) { velgBlokk(-1, -1); return; }
    nyPeriode(dag, a, b);
  };
  kropp.closest('.gs-overlay')?.classList.add('drar');
  document.addEventListener('mousemove', flytt);
  document.addEventListener('mouseup', slipp);
}

function nyPeriode(dag, fra, til) {
  const e = dagEntries(dag);
  const spans = spansFromEntries(e);
  const gjeldende = spans.find(sp => fra >= sp.from && fra < sp.to);

  /* What the day returns to when the new period ends. Normally that is
     whatever was running there already. A day with no entries at all has no
     such value - the schedule falls back to its default - so the default is
     what the closing transition carries. Getting this wrong made the new
     period the same value as the rest of the day: three blocks, one colour,
     nothing to see. */
  const valg = ukeVerdier();
  const tilbake = gjeldende ? gjeldende.value
    : (S.ukeKladd.value !== null && S.ukeKladd.value !== undefined
        ? String(S.ukeKladd.value) : (valg[0] ?? '0'));

  // And the period itself has to differ from that, or it changes nothing.
  const nyVerdi = valg.find(x => String(x) !== String(tilbake)) ?? tilbake;

  const uten = (t) => { const i = e.findIndex(x => timeToMin(x.time) === t); if (i >= 0) e.splice(i, 1); };
  uten(fra); uten(til);
  e.push({time: minToTime(fra), value: nyVerdi});
  if (til < 1440) e.push({time: minToTime(til), value: tilbake});

  S.ukeRort = true;
  const sortert = dagEntries(dag);
  S.ukeValgt = {dag, idx: sortert.findIndex(x => timeToMin(x.time) === fra)};
  tegnUke();
}

/* The values a schedule may take are whatever it already uses - offering a
   free text box invites a type the controller will reject. */
function ukeVerdier() {
  const sett = new Set();
  (S.ukeKladd.weekly || []).forEach(d => (d.entries || []).forEach(e => {
    // null is offered by its own checkbox, not as an entry in the list.
    if (e.value !== null && e.value !== undefined) sett.add(String(e.value));
  }));
  if (S.ukeKladd.value !== null && S.ukeKladd.value !== undefined) {
    sett.add(String(S.ukeKladd.value));
  }
  return [...sett].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
}

function fjernSkift(el) {
  const dag = +el.dataset.dag, idx = +el.dataset.idx;
  const entries = dagEntries(dag);
  if (!entries[idx]) return;
  entries.splice(idx, 1);
  S.ukeRort = true;
  tegnUke();
}

/* The seven days as a plain comparable string, so "did anything actually
   change" is a question with an answer. */
function ukeSignatur(sch) {
  return (sch.weekly || []).map(d => (d.entries || [])
    .slice().sort((a, b) => timeToMin(a.time) - timeToMin(b.time))
    .map(e => `${e.time}=${e.value === null ? '\u2400null' : String(e.value ?? '')}`)
    .join(',')).join('|');
}

/* Somebody else has saved the same thing since it was read here. Theirs is not written over without being asked. */
const skrivOver = () => nabeBekreft(T('Noen andre har endret dette siden du åpnet det.\n\nSkriver du nå, forsvinner det de gjorde. Avbryter du, er ingenting skrevet, og endringene dine står her fortsatt.',
  'Somebody else has changed this since you opened it.\n\nIf you write now, what they did is lost. If you cancel, nothing is written, and your changes are still here.'), {hold: true});

async function lagreUke() {
  const sch = S.ukeKladd, adr = (S.urDev || S.activeDev).address;

  /* Refuse to send an unchanged schedule. The button is disabled until
     something is edited, but the function can still be reached another way -
     and it was: two writes reached a live controller during testing carrying
     exactly the values it already held. Nothing changed on the plant, but a
     write that cannot change anything has no business going out at all.
     Comparing against what was read makes that structural rather than a
     matter of which button is enabled. */
  if (S.ukeOrig && ukeSignatur(sch) === ukeSignatur(S.ukeOrig)) {
    S.ukeRort = false;
    tegnUke();
    toast(T('Ukeprogrammet er uendret: ingenting å skrive', 'The schedule is unchanged: nothing to write'));
    return;
  }

  const dager = (sch.weekly || []).map(d => (d.entries || [])
    .slice().sort((a, b) => timeToMin(a.time) - timeToMin(b.time))
    .map(e => ({time: e.time,
                value: e.value === null ? null : String(e.value ?? '')})));
  const antall = dager.reduce((n, d) => n + d.length, 0);

  const linjer = dager.map((d, i) => `  ${schedDag(i)}: ` +
    (d.length ? d.map(e => `${e.time}=${e.value === null ? 'null' : e.value}`).join('  ')
              : T('(ingen)', '(none)'))).join('\n');
  if (!await nabeBekreft(T(`Skrive ukeprogrammet til ${sch.name || sch.objid}?\n\n`
             + `Dette endrer når anlegget går, fra nå av.\n\n${linjer}\n\n`
             + `${antall} skift totalt.`, `Write the schedule to ${sch.name || sch.objid}?\n\n`
             + `This changes when the plant runs, from now on.\n\n${linjer}\n\n`
             + `${antall} changes in all.`), {hold: true})) return;

  const b = $('ukeLagre');
  if (b) { b.disabled = true; b.textContent = T('Skriver…', 'Writing…'); }
  let d;
  try {
    const send = (mer) => api('/api/schedule/write', {address: adr, objid: sch.objid, dager, ...mer});
    d = await send(S.ukeOrig ? {lest: (S.ukeOrig.weekly || []).map((x) => x.entries || [])} : {});
    if (d.endret && await skrivOver()) d = await send({});
  } catch (e) {
    d = {status: 'error', error: e.message};
  }
  if (d.status !== 'done') {
    toast(d.error || T('Skrivingen feilet', 'The write failed'), true);
    if (b) { b.disabled = false; b.textContent = T('Lagre til kontroller', 'Save to the controller'); }
    return;
  }
  toast(T(`Ukeprogrammet er skrevet (${d.skift} skift, ${d.verdi_type})`, `The schedule is written (${d.skift} changes, ${d.verdi_type})`));
  if (S.ukeKladd !== sch) return;                    // another schedule is open by now, and it is not to be closed for this one
  S.ukeOrig = JSON.parse(JSON.stringify(sch));
  S.ukeRort = false;
  // Read it back: what the controller stored is the truth, not what we sent.
  await openSchedules(sch.objid, adr, true);
}

/* The list, not a tab strip: a controller with thirty schedules has to be
   navigable, and the shared name prefix is stripped so what is left is the bit
   that tells them apart. Filtering matches the name, the description and the
   object id, because on site you are as likely to be given "3004247" as a
   name. */
/* The schedules of every device that has been scanned, not only the open one: a plant has
   its time programs spread over the controllers, and the one you want is rarely on the
   device you happen to be looking at. Each device is read once, a few at a time in the
   background, and the list fills in as they answer. Order: the sites as they were
   scanned, the devices by name (numbers in their natural order), the schedules by name. */
S.urCache = S.urCache || {};
const cmpAdr = (x, y) => {
  const p = String(x).split('.').map(Number), q = String(y).split('.').map(Number);
  for (let i = 0; i < 4; i++) { const d = (p[i] || 0) - (q[i] || 0); if (d) return d; }
  return String(x).localeCompare(String(y));
};
function urEnheter(bare) {
  const rekke = S.scanRanges || [];
  const plass = d => { const i = rekke.indexOf(d._range); return i < 0 ? 1e6 : i; };
  let ut = S.devices.filter(d => erBacnet(d) && d.device_instance != null);      // ukeprogram er BACnet: en Modbus-måler har ingen å spørre om
  if (bare && S.activeDev) ut = ut.filter(d => d.address === S.activeDev.address);
  return ut.sort((a, b) => plass(a) - plass(b) || NORSK.compare(a.object_name || '', b.object_name || '') || cmpAdr(a.address, b.address));
}
/* Read, and still worth something: a device that did not answer is asked again after two minutes. */
const urLest = (d) => { const c = S.urCache[d.address]; return !!(c && c.klar && !(c.feil && Date.now() - c.tid > 120000)); };
async function urLes(d, tvang) {
  const c = S.urCache[d.address];
  if (c && c.henter) return c.henter;
  if (urLest(d) && !tvang) return c;
  const lopende = api('/api/device/schedules', {address: d.address, device_instance: d.device_instance})
    .then(r => { S.urCache[d.address] = {klar: true, tid: Date.now(), schedules: r.status === 'done' ? (r.schedules || []) : [], feil: r.status === 'done' ? '' : (r.error || 'Feil'), trend: r.trend_logs || [], calendars: r.calendars || []}; })
    .catch(e => { S.urCache[d.address] = {klar: true, schedules: [], feil: e.message || 'x', trend: [], tid: Date.now()}; });
  S.urCache[d.address] = {henter: lopende};
  await lopende;
  return S.urCache[d.address];
}
/* A few at a time: a plant of forty controllers should not be forty requests at once. */
async function urLesAlle(enheter, etterHver) {
  const ko = enheter.filter(d => !(S.urCache[d.address] && S.urCache[d.address].klar));
  const arbeid = async () => {
    for (let d = ko.shift(); d; d = ko.shift()) { await urLes(d); if (etterHver) etterHver(); }
  };
  await Promise.all([arbeid(), arbeid(), arbeid()]);
}
function urBygg(bare) {
  const flat = [];
  let leser = 0;
  for (const d of urEnheter(bare)) {
    const c = S.urCache[d.address];
    if (!c || !c.klar) { leser++; continue; }
    const rekke = (c.schedules || []).slice().sort((x, y) => NORSK.compare(x.name || x.objid, y.name || y.objid));
    for (const s of rekke) { s._adr = d.address; s._dev = navnPaaEnhet(d); s._omr = d._range || ''; flat.push(s); }
  }
  S.schedules = flat;
  return leser;
}
function urNokkel(s) { return s ? `${s._adr}|${s.objid}` : ''; }

function tegnUrListe(filter) {
  const boks = $('schTabs');
  if (!boks) return;
  if (filter !== undefined) S.urFilter = filter;
  const q = (S.urFilter || '').toLowerCase().trim();
  const bare = S.urModus === 'en';
  const leser = urBygg(bare);
  const valgt = S.urValgtNokkel;
  S.urValgt = valgt ? S.schedules.findIndex(s => urNokkel(s) === valgt) : -1;
  const treff = S.schedules.map((s, i) => ({s, i})).filter(({s}) => !q
    || (s.name || '').toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q)
    || s.objid.toLowerCase().includes(q) || s._dev.toLowerCase().includes(q) || s._adr.includes(q));
  const enheter = urEnheter(bare);
  const lest = enheter.map(d => S.urCache[d.address]).filter(c => c && c.klar);
  const utenUr = lest.filter(c => !c.feil && !(c.schedules || []).length).length, stumme = lest.filter(c => c.feil).length;      // no answer is not the same as no schedule
  const antEnh = new Set(S.schedules.map(s => s._adr)).size;
  $('schCount').textContent = T(`${S.schedules.length} ur på ${antEnh} ${antEnh === 1 ? 'enhet' : 'enheter'}`,
                                `${S.schedules.length} ${S.schedules.length === 1 ? 'schedule' : 'schedules'} on ${antEnh} ${antEnh === 1 ? 'device' : 'devices'}`);
  if (!treff.length) {
    // Nothing to list, and the pane beside says why: only a filter that hides everything needs a word here.
    boks.innerHTML = leser ? `<div class="gs-empty" style="padding:10px">${T('Leser enhetene…', 'Reading the devices…')}</div>`
      : S.schedules.length ? `<div class="gs-empty" style="padding:10px">${T('Ingen ur matcher', 'No schedules match')}</div>` : '';
    return;
  }
  const flereSteder = new Set(treff.map(({s}) => s._omr).filter(Boolean)).size > 1;
  let sisteDev = '', sisteOmr = null, html = '';
  for (const {s, i} of treff) {
    if (flereSteder && s._omr !== sisteOmr) {
      sisteOmr = s._omr;
      const nn = (typeof nettNavn === 'function' && nettNavn(s._omr)) || s._omr || T('Ukjent nett', 'Unknown network');
      html += `<div class="sch-sted">${esc(nn)}</div>`;
    }
    if (s._adr !== sisteDev) {
      sisteDev = s._adr;
      const n = treff.filter(x => x.s._adr === s._adr).length;
      html += `<div class="sch-dev"><b>${esc(s._dev)}</b><span>${esc(s._adr)}</span><i>${n}</i></div>`;
    }
    const delt = s._dev && (s.name || '').startsWith(s._dev) ? (s.name || '').slice(s._dev.length).replace(/^[._\-\s]+/, '') : '';
    const navn = delt || s.name || s.objid;
    const n = deviceNow(s._adr), idag = (n.getDay() + 6) % 7, dag = ((s.weekly || [])[idag] || {}).entries || [];
    html += `<button class="sch-tab${i === S.urValgt ? ' sel' : ''}" data-i="${i}" title="${esc(`${s.name || s.objid}, ${s._dev}, ${s.objid}. ${T('I dag', 'Today')}: ${(s.weekly || []).length ? urDagTekst(s, dag) : T('ikke lest', 'not read')}`)}"><span class="st-navn">${esc(navn)}</span><em>${!(s.weekly || []).length ? T('ikke lest', 'not read') : s.entry_count === 0 ? T('tomt', 'empty') : esc(urOrd(s, s.value).toLowerCase())}</em>${urStripe(s, dag, n.getHours() * 60 + n.getMinutes())}</button>`;
  }
  html += `<div class="sch-fot">${leser ? T(`Leser ${leser} enheter til…`, `Reading ${leser} more devices…`)
    : [utenUr ? T(`${utenUr} ${utenUr === 1 ? 'enhet' : 'enheter'} uten ukeprogram`, `${utenUr} ${utenUr === 1 ? 'device' : 'devices'} without a schedule`) : '',
       stumme ? T(`${stumme} svarte ikke`, `${stumme} did not answer`) : ''].filter(Boolean).join(', ')}</div>`;
  boks.innerHTML = html;
  boks.querySelectorAll('.sch-tab').forEach(b => b.onclick = () => showSchedule(+b.dataset.i));
}

async function openSchedules(velgObjid, velgAdr, tvang) {
  if (typeof velgObjid !== 'string') velgObjid = null;
  if (!S.devices.length) { toast(T('Skann et anlegg først', 'Scan a plant first')); return; }
  $('schOverlay').hidden = false;
  const runde = openSchedules.runde = (openSchedules.runde || 0) + 1, gammel = () => runde !== openSchedules.runde;      // opened anew while the first one was still reading
  S.urModus = loadPrefs().urModus === 'en' && S.activeDev ? 'en' : 'alle';
  // Two choices above the list, made once.
  if (!$('schModus')) {
    const m = document.createElement('div');
    m.id = 'schModus'; m.className = 'sch-modus';
    m.innerHTML = `<button type="button" data-m="alle">${T('Alle enheter', 'All devices')}</button><button type="button" data-m="en">${T('Denne enheten', 'This device')}</button>`;
    $('schFilter').before(m);
    m.onclick = (e) => {
      const b = e.target.closest('button[data-m]');
      if (!b || S.urModus === b.dataset.m || (b.dataset.m === 'en' && !S.activeDev)) return;
      savePrefs({urModus: b.dataset.m});
      S.urModus = b.dataset.m;
      urSynkModus();
      tegnUrListe();
      urLesAlle(urEnheter(S.urModus === 'en'), () => tegnUrListe());
    };
  }
  urSynkModus();
  $('schTabs').innerHTML = `<div class="gs-empty" style="padding:10px"><span class="spin"></span> ${T('Leser skjema…', 'Reading schedules…')}</div>`;
  // The ones that did not answer last time are asked again, and so are those read a while ago: the list says what is on now, and somebody may have changed the times
  for (const [a, c] of Object.entries(S.urCache)) if (c.feil || c.klar && Date.now() - c.tid > 5 * 60000) delete S.urCache[a];
  const f = $('schFilter');
  if (f) { f.value = ''; S.urFilter = ''; f.oninput = () => tegnUrListe(f.value); }
  const forst = [velgAdr && S.devices.find(d => d.address === velgAdr), S.activeDev].find(d => d && erBacnet(d)) || urEnheter(false)[0];
  if (forst) await urLes(forst, tvang);
  if (gammel()) return;
  S.trendLogs = (S.urCache[(S.activeDev || forst || {}).address] || {}).trend || [];
  S.urValgtNokkel = '';
  tegnUrListe();
  const valgNokkel = velgObjid ? `${(forst || {}).address}|${velgObjid}` : '';
  let i = valgNokkel ? S.schedules.findIndex(x => urNokkel(x) === valgNokkel) : -1;
  if (i < 0 && forst) i = S.schedules.findIndex(x => x._adr === forst.address);
  if (i < 0) i = 0;
  if (S.schedules.length) { showSchedule(i); $('schTabs').querySelector('.sch-tab.sel')?.scrollIntoView({block: 'center'}); }
  else $('schBody').innerHTML = `<div class="gs-empty">${esc(forst && (S.urCache[forst.address] || {}).feil ? T('Enheten svarte ikke. Resten leses fortsatt.', 'The device did not answer. The rest is still being read.')
    : T('Denne enheten har ingen ukeprogram. Resten leses fortsatt.', 'This device has no weekly schedules. The rest is still being read.'))}</div>`;
  await urLesAlle(urEnheter(S.urModus === 'en'), () => { if (!$('schOverlay').hidden) tegnUrListe(); });
  if (!$('schOverlay').hidden && !gammel()) {
    tegnUrListe();
    if (!S.schedules.length) {
      const e = urEnheter(S.urModus === 'en'), n = e.filter(d => (S.urCache[d.address] || {}).feil).length;
      $('schBody').innerHTML = `<div class="gs-empty">${esc(!e.length ? T('Ukeprogram finnes bare i BACnet, og her er det ingen BACnet-enheter.', 'Schedules are a BACnet thing, and there are no BACnet devices here.')
        : n === e.length ? T('Ingen av enhetene svarte. Sjekk at anlegget er på nett, og åpne vinduet på nytt.', 'None of the devices answered. Check that the plant is online, and open the window again.')
        : n ? T(`Fant ingen ukeprogram. ${n} av ${e.length} enheter svarte ikke.`, `Found no schedules. ${n} of ${e.length} devices did not answer.`)
        : T('Ingen av enhetene har ukeprogram.', 'None of the devices has a weekly schedule.'))}</div>`;
    }
    else if (!S.ukeKladd) showSchedule(0);
  }
}
function urSynkModus() {
  document.querySelectorAll('#schModus button').forEach(b => b.classList.toggle('sel', b.dataset.m === S.urModus));
  const en = document.querySelector('#schModus [data-m="en"]');
  if (en) en.disabled = !S.activeDev;
}
function closeSchedules() {
  if (S.ukeRort) {
    nabeBekreft(T('Ulagrede endringer i ukeprogrammet går tapt. Lukke likevel?', 'Unsaved changes to the schedule will be lost. Close anyway?'))
      .then(ja => { if (ja) { S.ukeRort = false; closeSchedules(); } });
    return;
  }
  S.ukeRort = false;
  $('schOverlay').hidden = true;
}

function showSchedule(i) {
  const s = S.schedules[i];
  if (!s) return;
  if (S.ukeRort) {
    nabeBekreft(T('Du har ulagrede endringer i ukeprogrammet. Forkaste dem?', 'You have unsaved changes to the schedule. Discard them?'))
      .then(ja => { if (ja) { S.ukeRort = false; showSchedule(i); } });
    return;
  }
  S.urValgt = i;
  S.urValgtNokkel = urNokkel(s);
  S.urDev = S.devices.find(d => d.address === s._adr) || S.activeDev;
  const boks = $('schTabs');
  if (boks) boks.querySelectorAll('.sch-tab').forEach(b =>
    b.classList.toggle('sel', +b.dataset.i === i));
  // Edit a copy, never the read result - "Forkast" has to have something to
  // go back to, and a failed write must not leave the grid showing values the
  // controller never accepted.
  S.ukeOrig = JSON.parse(JSON.stringify(s));
  S.ukeKladd = JSON.parse(JSON.stringify(s));
  S.ukeRort = false;
  S.ukeValgt = null;
  const na = urNaaTekst(s), pkt = (S.cache || {})[s._adr] || [];
  const styrer = (s.styrer || []).map(r => { const p = (r.enhet === null || r.enhet === undefined) && pkt.find(q => q.objid === r.objid); return p ? `<button type="button" class="ur-styrer" data-adr="${esc(s._adr)}" data-o="${esc(p.objid)}" title="${esc(T('Vis punktet', 'Show the point'))}">${esc(p.name || p.objid)}</button>` : ''; }).filter(Boolean);
  $('schMeta').innerHTML = `<div class="ur-tittel"><b>${esc(s.name || s.objid)}</b><span>${esc(s.description || '')}</span></div>
    <div class="ur-na"><b>${esc(na.ord)}</b><span>${esc(na.til)}</span></div>
    <div class="ur-mer">${esc([s._dev, utenPrefiks(s._adr || ''), s.objid.replace(',', ' ')].filter(Boolean).join(', '))}${s.priority ? `, ${T('prioritet', 'priority')} ${esc(String(s.priority))}` : ''}${styrer.length ? `. ${T('Styrer', 'Runs')} ${styrer.join(' ')}` : ''}</div>`;
  tegnUke(true);
}

// From the schedule to the point it runs.
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('.ur-styrer'); if (!b) return;
  closeSchedules(); if (!$('schOverlay').hidden) return;
  if (!S.activeDev || S.activeDev.address !== b.dataset.adr) await selectDevice(b.dataset.adr);
  selectPoint(b.dataset.o);
});
