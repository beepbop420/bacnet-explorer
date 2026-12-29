/* NABE - Kurver sammen: the history from several trend logs, from any of the devices read, on one time axis.

   A valve on one controller and a temperature on another are what one actually wants side by side when asking
   why something happened. Points with the same unit share a scale, so they can be compared; each further unit
   gets its own. Every curve has a number at its end and its own dash, so none is told apart by colour alone.
   Watched points that Live has read are offered too. Reading only. Loaded after nabe-sammen.js. */
'use strict';

(function () {
  const STREK = ['', '9 4', '2 3', '12 4 2 4', '5 5', '1 5'];
  const MAKS = SAMMEN_FARGER.length;
  const PERIODER = [['6', 6], ['24', 24], ['168', 168], ['alt', 0]];
  const KU = {kilder: new Map(), valgt: [], data: perAdr(new Map()), feil: new Map(), merk: new Map(), periode: 24, sok: '', leter: ''};
  const LIVE = perAdr(new Map());   // "ip|objid" -> [[time, value]] for watched points, kept while Live runs
  const FANT = perAdr(new Map());   // ip -> {tid, liste} of the trend logs found on a device

  const nk = (ip, o) => `${ip}|${o}`;
  const enhetsNavn = (ip) => navnPaaEnhet(ip);
  const desimal = (v) => visTall(Math.round(v * 100) / 100);

  etter('pollTick', () => {
    if (iFortid()) return;
    const naa = Date.now();
    for (const w of S.watch) {
      const v = tallAv(w.value);
      if (v === null) continue;
      const l = LIVE.get(nk(w.ip, w.objid)) || [];
      if (!l.length || naa - l[l.length - 1][0] > 400) l.push([naa, v]);
      if (l.length > 2000) l.shift();
      LIVE.set(nk(w.ip, w.objid), l);
    }
    if (aapen()) tegnGraf();
  });

  /* ------------------------------------------------------------ finding the logs */
  async function loggerPaa(d) {
    const h = FANT.get(d.address);
    if (h && Date.now() - h.tid < 10 * 60 * 1000) return h.liste;
    if (!erBacnet(d) || d.device_instance == null) return [];          // the logs a device keeps itself are a BACnet thing
    const r = await api('/api/device/schedules', {address: d.address, device_instance: d.device_instance});
    if (r.status !== 'done') throw new Error(r.error || '');
    const logger = r.trend_logs || [];
    let kart = {};
    if (logger.length) {
      const k = await api('/api/trend/kart', {address: d.address, objids: logger});
      kart = (k && k.kart) || {};
    }
    const punkter = new Map((S.cache[d.address] || []).map((p) => [p.objid, p]));
    const liste = logger.map((logg) => {
      const ref = kart[logg];
      const p = ref && ref.egenskap === 'present-value' && (ref.enhet === null || ref.enhet === d.device_instance) ? punkter.get(ref.objid) : null;
      return {nk: nk(d.address, logg), ip: d.address, logg, o: p ? p.objid : '', type: 'logg',
        navn: p ? (p.name || p.objid) : logg, beskr: p ? (p.description || '') : '', unit: p ? (p.unit_symbol || '') : ''};
    });
    FANT.set(d.address, {tid: Date.now(), liste});
    return liste;
  }

  async function finnKilder() {
    for (const [k, l] of LIVE) {
      const [ip, o] = k.split('|');
      const w = S.watch.find((x) => x.ip === ip && x.objid === o);
      if (w && l.length > 1) KU.kilder.set('live:' + k, {nk: 'live:' + k, ip, o, type: 'live', navn: w.name, beskr: '', unit: w.unit || ''});
    }
    const lest = S.devices.filter((d) => (S.cache[d.address] || []).length);
    let i = 0;
    KU.stumme = 0;
    for (const d of lest) {
      i++;
      KU.leter = T(`Leter etter trendlogger på ${i} av ${lest.length}…`, `Looking for trend logs on ${i} of ${lest.length}…`);
      tegnListe();
      try { for (const k of await loggerPaa(d)) KU.kilder.set(k.nk, k); } catch { KU.stumme++; }
      if (!aapen()) return;
      tegnListe();
    }
    KU.leter = '';
    tegnListe();
  }

  async function hent(k) {
    if (k.type === 'live') return;
    KU.feil.delete(k.nk); KU.merk.delete(k.nk);
    try {
      const r = await api('/api/object/trendlog', {address: k.ip, objid: k.logg, limit: 1000});
      if (r.status !== 'done') throw new Error(r.error || T('Loggen kunne ikke leses', 'The log could not be read'));
      // The log is stamped with the clock of the device. Beside another device, or the live curve, a clock that is wrong would put the two apart.
      const drift = clockDrift(k.ip), feil = drift !== null && Math.abs(drift) >= CLOCK_WARN ? drift : 0;
      const l = (r.records || []).map((p) => [new Date(String(p.ts).replace(' ', 'T')).getTime() - feil * 1000, tallAv(p.value)])
        .filter(([t, v]) => Number.isFinite(t) && v !== null && Number.isFinite(v)).sort((a, b) => a[0] - b[0]);
      if (!l.length) throw new Error(r.error || T('Loggen er tom', 'The log is empty'));
      const merk = [feil ? T(`klokka i enheten er ${driftText(feil)}, og kurven er flyttet etter det`, `the clock in the device is ${driftText(feil)}, and the curve is moved by that`) : '', r.delvis ? T('enheten sluttet å svare underveis, så bare en del av loggen er med', 'the device stopped answering on the way, so only a part of the log is here') : ''].filter(Boolean);
      if (merk.length) KU.merk.set(k.nk, merk.join('. '));
      KU.data.set(k.nk, l);
    } catch (e) { KU.feil.set(k.nk, e.message); }
    if (aapen()) { tegnListe(); tegnGraf(); }
  }

  const serieData = (k) => (k.type === 'live' ? LIVE.get(k.nk.slice(5)) : KU.data.get(k.nk)) || [];

  /* ------------------------------------------------------------ the dialog */
  let lag = null;
  const aapen = () => !!lag && !lag.hidden;
  function lukk() { if (lag) lag.hidden = true; }

  function bygg() {
    lag = document.createElement('div');
    lag.id = 'kurverOverlay';
    lag.className = 'gs-overlay';
    lag.hidden = true;
    lag.setAttribute('role', 'dialog');
    lag.setAttribute('aria-modal', 'true');
    lag.innerHTML = `<div class="gs-modal ks-modal">
      <div class="gs-head"><span class="ks-tittel">${T('Kurver sammen', 'Curves together')}</span>
        <button type="button" class="gs-close" id="ksLukk"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="ks-kropp">
        <div class="ks-side">
          <input type="search" id="ksSok" class="field" placeholder="${esc(T('Søk i loggene', 'Search the logs'))}" autocomplete="off">
          <div id="ksStatus" class="ks-status" aria-live="polite"></div>
          <div id="ksListe" class="ks-liste"></div>
        </div>
        <div class="ks-hoved">
          <div class="ks-verktoy">
            <div class="ks-perioder" role="group" aria-label="${esc(T('Periode', 'Period'))}">${PERIODER.map(([id, t]) => `<button type="button" data-t="${t}">${
              id === 'alt' ? T('Alt', 'All') : id === '168' ? T('7 døgn', '7 days') : T(`${id} t`, `${id} h`)}</button>`).join('')}</div>
            <button type="button" class="btn" id="ksNy">${T('Les på nytt', 'Read again')}</button>
            <button type="button" class="btn" id="ksCsv">CSV</button>
          </div>
          <div id="ksGraf" class="ks-graf"></div>
          <div id="ksTegn" class="ks-tegn"></div>
        </div>
      </div></div>`;
    document.body.appendChild(lag);
    lag.addEventListener('mousedown', (e) => { if (e.target === lag) lukk(); });
    $('ksLukk').onclick = lukk;
    $('ksSok').oninput = (e) => { KU.sok = e.target.value.toLowerCase(); tegnListe(); };
    $('ksNy').onclick = () => { for (const id of KU.valgt) { const k = KU.kilder.get(id); if (k) hent(k); } };
    $('ksCsv').onclick = csv;
    lag.querySelector('.ks-perioder').onclick = (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      KU.periode = +b.dataset.t;
      tegnGraf();
    };
    $('ksListe').onchange = (e) => {
      const id = e.target.dataset.id;
      if (!id) return;
      if (e.target.checked) {
        if (KU.valgt.length >= MAKS) { e.target.checked = false; toast(T(`Høyst ${MAKS} kurver om gangen`, `At most ${MAKS} curves at a time`), true); return; }
        KU.valgt.push(id);
        if (!KU.data.has(id)) hent(KU.kilder.get(id));
      } else KU.valgt = KU.valgt.filter((x) => x !== id);
      tegnListe();
      tegnGraf();
    };
    const graf = $('ksGraf');
    graf.addEventListener('pointermove', pek);
    graf.addEventListener('pointerleave', () => { graf.querySelector('.ks-peker')?.remove(); graf.querySelector('.ks-lapp')?.remove(); });
    new ResizeObserver(() => { if (aapen()) tegnGraf(); }).observe(graf);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && aapen()) { e.stopPropagation(); lukk(); } }, true);
  }

  /* `fra` = {ip, objider}: opened from a drawing, the logs of the points in it are ticked at once. */
  function aapne(fra) {
    if (!S.devices.some((d) => (S.cache[d.address] || []).length)) {
      toast(S.devices.length ? T('Les minst én enhet først', 'Read at least one device first') : T('Skann et anlegg først', 'Scan a plant first'));
      return;
    }
    if (!lag) bygg();
    lag.hidden = false;
    // The log being looked at when this is opened is the natural first curve.
    const p = S.activeDev && S.selected && S.pointIndex.get(S.selected);
    const forvalg = p && String(p.type).startsWith('trend-log') ? nk(S.activeDev.address, p.objid) : '';
    tegnListe();
    tegnGraf();
    if (fra) { KU.valgt = []; KU.sok = ''; $('ksSok').value = ''; }
    finnKilder().then(() => {
      if (fra) {
        const treff = [...KU.kilder.values()].filter((x) => x.ip === fra.ip && x.o && fra.objider.includes(x.o)).slice(0, MAKS);
        for (const x of treff) { KU.valgt.push(x.nk); hent(x); }
        if (!treff.length) toast(T('Ingen trendlogger på punktene i denne tegningen', 'No trend logs on the points in this drawing'));
        tegnListe(); tegnGraf();
        return;
      }
      const k = KU.kilder.get(forvalg);
      if (k && !KU.valgt.includes(forvalg) && KU.valgt.length < MAKS) { KU.valgt.push(forvalg); hent(k); tegnListe(); }
      // Nothing asked for: the logs of the device that is open are the ones somebody came here for.
      if (!KU.valgt.length && S.activeDev) { for (const x of [...KU.kilder.values()].filter((q) => q.ip === S.activeDev.address).slice(0, 2)) { KU.valgt.push(x.nk); hent(x); } tegnListe(); }
      tegnGraf();
    });
  }

  const TOMT = () => T('Ingen trendlogger på enhetene som er lest. Følg punkter med ☆ og slå på Live, så kommer kurvene deres her.', 'No trend logs on the devices read. Watch points with ☆ and turn Live on, and their curves come here.');
  function tegnListe() {
    if (!aapen()) return;
    // With no logs at all there is nothing to search in, tick or choose a period for: then only that is said.
    const tomt = !KU.leter && !KU.kilder.size && !KU.stumme, modal = lag.querySelector('.ks-modal');
    if (modal.classList.contains('tomt') !== tomt) { modal.classList.toggle('tomt', tomt); tegnGraf(); }
    $('ksStatus').textContent = KU.leter || (KU.stumme ? T(`${KU.stumme} ${KU.stumme === 1 ? 'enhet' : 'enheter'} svarte ikke, så loggene der er ikke med.`, `${KU.stumme} ${KU.stumme === 1 ? 'device' : 'devices'} did not answer, so the logs there are missing.`)
      : KU.kilder.size ? '' : TOMT());
    const alle = [...KU.kilder.values()].filter((k) => !KU.sok || `${k.navn} ${k.beskr} ${enhetsNavn(k.ip)} ${k.ip}`.toLowerCase().includes(KU.sok));
    const per = new Map();
    for (const k of alle) (per.get(k.ip) || per.set(k.ip, []).get(k.ip)).push(k);
    const html = [...per].map(([ip, l]) => `<div class="ks-enhet">${esc(enhetsNavn(ip))}</div>${l.map((k) => {
      const i = KU.valgt.indexOf(k.nk);
      return `<label class="ks-kilde${i >= 0 ? ' valgt' : ''}"><input type="checkbox" data-id="${esc(k.nk)}"${i >= 0 ? ' checked' : ''}>
        <span class="ks-navn">${esc(k.beskr || k.navn)}<small>${esc(k.beskr ? k.navn : '')}${k.type === 'live' ? ` ${T(', fra Live', ', from Live')}` : ''}</small></span>
        <span class="ks-nr">${i >= 0 ? i + 1 : ''}</span></label>`;
    }).join('')}`).join('');
    const el = $('ksListe');
    if (el._html !== html) { el._html = html; el.innerHTML = html; }
  }

  /* ------------------------------------------------------------ the chart */
  let tegnet = null;
  function utsnitt() {
    const serier = KU.valgt.map((id, i) => {
      const k = KU.kilder.get(id), alle = k ? serieData(k) : [];
      return {k, alle, i, farge: SAMMEN_FARGER[i], strek: STREK[i]};
    }).filter((s) => s.k && s.alle.length);
    if (!serier.length) return null;
    const t1 = Math.max(...serier.map((s) => s.alle[s.alle.length - 1][0]));
    const forst = Math.min(...serier.map((s) => s.alle[0][0]));
    const t0 = Math.min(t1 - 60000, KU.periode ? Math.max(forst, t1 - KU.periode * 3600000) : forst);
    for (const s of serier) {
      // One reading before the window, so the curve comes in from the edge.
      let a = s.alle.findIndex((q) => q[0] >= t0);
      a = a < 0 ? s.alle.length - 1 : Math.max(0, a - 1);
      s.l = s.alle.slice(a);
      const v = s.l.map((q) => q[1]);
      [s.min, s.maks] = minMaks(v);
      s.avPa = erAvPa(v);
      s.akse = s.avPa ? 'av/på' : (s.k.unit || s.k.nk);
    }
    const akser = new Map();
    for (const s of serier) {
      const a = akser.get(s.akse) || {min: Infinity, maks: -Infinity, unit: s.avPa ? '' : s.k.unit, avPa: s.avPa, farge: s.farge, nr: []};
      a.min = Math.min(a.min, s.min); a.maks = Math.max(a.maks, s.maks); a.nr.push(s.i + 1);
      akser.set(s.akse, a);
    }
    for (const a of akser.values()) {
      if (a.avPa) { a.min = 0; a.maks = 4; continue; }   // on/off stays in the lowest quarter
      // Four equal steps of a round size, so the numbers on the axis are ones a person would choose.
      const spenn = a.maks - a.min || 1;
      let steg = 10 ** Math.floor(Math.log10(spenn / 4));
      for (const f of [1, 2, 2.5, 5, 10, 20, 25, 50]) {
        const s = steg * f, bunn = Math.floor(a.min / s) * s;
        if (bunn + 4 * s >= a.maks) { a.min = bunn; a.maks = bunn + 4 * s; break; }
      }
    }
    return {serier, akser, t0, t1};
  }

  const klokke = (t, spenn) => {
    const d = new Date(t), to = (n) => String(n).padStart(2, '0');
    const kl = `${to(d.getHours())}:${to(d.getMinutes())}`;
    return spenn > 36 * 3600000 ? `${to(d.getDate())}.${to(d.getMonth() + 1)} ${kl}` : kl;
  };

  /* Times a clock would choose: whole quarters and hours, or whole days when it is long. Counted from midnight, so 06, 12 and 18 fall where they should. */
  function tider(t0, t1, maks) {
    const time = 3600000, steg = [1 / 12, .25, .5, 1, 2, 3, 6, 12, 24, 48, 168].find((h) => (t1 - t0) / (h * time) <= maks) || 336;
    const d = new Date(t0), l = []; d.setHours(0, 0, 0, 0);
    for (let t = d.getTime(); t <= t1; t += steg * time) if (t >= t0) l.push(t);
    return {l, steg};
  }
  /* A curve that was there goes over into its new place when another one is added or the time is changed. A new one is drawn in. */
  const forrige = new Map();
  const jevnt = (s, n = 180) => {
    const p = s.trim().split(/\s+/).map((q) => q.split(',').map(Number)), ut = []; if (p.length < 2) return null;
    const a = p[0][0], b = p[p.length - 1][0]; let i = 0;
    for (let k = 0; k < n; k++) { const xx = a + (b - a) * k / (n - 1); while (i < p.length - 2 && p[i + 1][0] < xx) i++; const d = p[i + 1][0] - p[i][0] || 1; ut.push([xx, p[i][1] + (p[i + 1][1] - p[i][1]) * Math.min(1, Math.max(0, (xx - p[i][0]) / d))]); }
    return ut;
  };
  function glid(rot, serier) {
    const l = serier.map((s, i) => { const el = rot.querySelectorAll('.ks-kurve')[i], til = el.getAttribute('points'), fra = forrige.get(s.k.nk); forrige.set(s.k.nk, til); return {el, til, fra: fra && fra !== til ? jevnt(fra) : null, ny: !fra}; });
    for (const k of [...forrige.keys()]) if (!serier.some((s) => s.k.nk === k)) forrige.delete(k);
    if (typeof bevegelseAv === 'function' && bevegelseAv()) return;
    l.filter((q) => q.ny).forEach((q) => q.el.classList.add('ny'));
    const flytt = l.filter((q) => q.fra).map((q) => ({...q, mot: jevnt(q.til)})); if (!flytt.length) return;
    const t0 = performance.now(), D = 460;
    const steg = (n) => {
      const p = Math.min(1, (n - t0) / D), e = 1 - Math.pow(1 - p, 4);
      for (const q of flytt) { if (!q.el.isConnected) return; q.el.setAttribute('points', p >= 1 ? q.til : q.mot.map((m, i) => `${(q.fra[i][0] + (m[0] - q.fra[i][0]) * e).toFixed(1)},${(q.fra[i][1] + (m[1] - q.fra[i][1]) * e).toFixed(1)}`).join(' ')); }
      if (p < 1) requestAnimationFrame(steg);
    };
    steg(t0); requestAnimationFrame(steg);
  }

  function tegnGraf() {
    if (!aapen()) return;
    lag.querySelectorAll('.ks-perioder button').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.t === KU.periode));
    const el = $('ksGraf'), u = utsnitt();
    $('ksCsv').disabled = !u;
    $('ksNy').disabled = !KU.valgt.length;
    const sagt = KU.valgt.flatMap((id) => [KU.feil, KU.merk].filter((m) => m.has(id)).map((m) => [id, m.get(id)]));
    const feil = sagt.map(([id, ord]) => `<div class="ks-feil">${esc(KU.kilder.get(id).navn)}: ${esc(ord)}</div>`).join('');
    if (!u) {
      tegnet = null; forrige.clear();
      el.innerHTML = `<div class="ks-tom">${KU.valgt.length && !feil ? `<span class="spin"></span> ${T('Leser loggene…', 'Reading the logs…')}`
        : KU.leter ? '' : KU.kilder.size ? T('Huk av én eller flere logger til venstre.', 'Tick one or more logs on the left.') : TOMT()}</div>`;
      $('ksTegn').innerHTML = feil;
      return;
    }
    const W = Math.max(320, el.clientWidth), H = Math.max(200, el.clientHeight);
    const V = 52, Hm = u.akser.size > 1 ? 56 : 24, O = 26, N = H - 24;
    const x = (t) => V + ((t - u.t0) / (u.t1 - u.t0)) * (W - V - Hm);
    const y = (a, v) => (a.maks === a.min ? (O + N) / 2 : N - ((v - a.min) / (a.maks - a.min)) * (N - O));
    const tallAkser = [...u.akser.values()].filter((a) => !a.avPa);
    let rute = '';
    for (let i = 0; i <= 4; i++) {
      const yy = N - (i / 4) * (N - O);
      rute += `<line class="ks-rute" x1="${V}" x2="${W - Hm}" y1="${yy}" y2="${yy}"/>`;
      tallAkser.slice(0, 2).forEach((a, side) => {
        rute += `<text class="ks-merke" x="${side ? W - Hm + 8 : V - 8}" y="${yy + 4}" text-anchor="${side ? 'start' : 'end'}">${esc(desimal(a.min + (i / 4) * (a.maks - a.min)))}</text>`;
      });
    }
    tallAkser.slice(0, 2).forEach((a, side) => {
      rute += `<text class="ks-enh" x="${side ? W - 4 : 4}" y="11" text-anchor="${side ? 'end' : 'start'}">${esc(a.unit || '')} ${a.nr.join(' ')}</text>`;
    });
    const {l: merker, steg} = tider(u.t0, u.t1, W < 600 ? 4 : 9);
    for (const t of merker) {
      const xx = x(t), midnatt = new Date(t).getHours() === 0 && new Date(t).getMinutes() === 0;
      if (midnatt && u.t1 - u.t0 > 86400000) rute += `<line class="ks-rute" x1="${xx}" x2="${xx}" y1="${O}" y2="${N}"/>`;
      if (xx > V + 14 && xx < W - Hm - 14) rute += `<text class="ks-merke${midnatt ? ' dag' : ''}" x="${xx}" y="${H - 6}" text-anchor="middle">${esc(midnatt || steg >= 24 ? new Date(t).toLocaleDateString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO', {weekday: 'short', day: 'numeric'}) : klokke(t, 0))}</text>`;
    }
    const brukt = [];
    const kurver = u.serier.map((s) => {
      const a = u.akser.get(s.akse);
      const xy = s.l.map(([t, v]) => [x(Math.max(t, u.t0)), y(a, v)]);
      const punkter = kurvePunkter(xy, s.avPa);
      // The number sits at the curve's end, moved up or down when another number is already there.
      let ny = xy[xy.length - 1][1];
      for (let n = 0; n < 8 && brukt.some((b) => Math.abs(b - ny) < 15); n++) ny += ny > (O + N) / 2 ? -15 : 15;
      brukt.push(ny);
      const ex = xy[xy.length - 1][0];
      return `<polyline class="ks-kurve" points="${punkter}" stroke="${s.farge}" stroke-dasharray="${s.strek}"/>
        <g class="ks-ende"><circle cx="${ex - 8}" cy="${ny}" r="7.5" stroke="${s.farge}"/><text x="${ex - 8}" y="${ny + 3.5}" text-anchor="middle">${s.i + 1}</text></g>`;
    }).join('');
    el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T('Kurver sammen', 'Curves together'))}: ${esc(u.serier.map((s) => s.k.navn).join(', '))}">
      <clipPath id="ksKlipp"><rect x="${V}" y="0" width="${W - V - Hm}" height="${H}"/></clipPath>${rute}<g clip-path="url(#ksKlipp)">${kurver}</g></svg>`;
    glid(el, u.serier);
    tegnet = {...u, x, y, W, V, Hm, O, N};
    $('ksTegn').innerHTML = u.serier.map((s) => `<div class="ks-rad">
        <svg width="26" height="10" aria-hidden="true"><line x1="0" y1="5" x2="26" y2="5" stroke="${s.farge}" stroke-width="2" stroke-dasharray="${s.strek}"/></svg>
        <b>${s.i + 1}</b><span class="ks-rnavn">${esc(s.k.beskr || s.k.navn)} <small>${esc(enhetsNavn(s.k.ip))}</small></span>
        <span class="ks-verdi">${s.avPa ? (s.l[s.l.length - 1][1] ? T('på', 'on') : T('av', 'off')) : `${desimal(s.l[s.l.length - 1][1])} ${esc(s.k.unit)}`}</span>
        <small class="ks-spenn">${s.avPa ? '' : `${desimal(s.min)} – ${desimal(s.maks)}`}</small></div>`).join('') + feil;
  }

  function pek(e) {
    const el = $('ksGraf');
    if (!tegnet) return;
    const r = el.getBoundingClientRect(), px = Math.min(tegnet.W - tegnet.Hm, Math.max(tegnet.V, e.clientX - r.left));
    const t = tegnet.t0 + ((px - tegnet.V) / (tegnet.W - tegnet.V - tegnet.Hm)) * (tegnet.t1 - tegnet.t0);
    const svg = el.querySelector('svg');
    if (!svg) return;
    let l = svg.querySelector('.ks-peker');
    if (!l) { l = document.createElementNS('http://www.w3.org/2000/svg', 'line'); l.setAttribute('class', 'ks-peker'); svg.appendChild(l); }
    l.setAttribute('x1', px); l.setAttribute('x2', px); l.setAttribute('y1', tegnet.O); l.setAttribute('y2', tegnet.N);
    let lapp = el.querySelector('.ks-lapp');
    if (!lapp) { lapp = document.createElement('div'); lapp.className = 'ks-lapp'; el.appendChild(lapp); }
    lapp.innerHTML = `<span>${esc(klokke(t, 48 * 3600000))}</span>${tegnet.serier.map((s) => {
      // The reading that applied at that moment: the last one at or before it.
      let v = null;
      for (const q of s.alle) { if (q[0] > t) break; v = q[1]; }
      const tekst = v === null ? '–' : s.avPa ? (v ? T('på', 'on') : T('av', 'off')) : `${desimal(v)} ${s.k.unit}`;
      return `<div><b>${s.i + 1}</b> ${esc(tekst)}</div>`;
    }).join('')}`;
    const b = lapp.offsetWidth;
    lapp.style.left = `${px + 12 + b > tegnet.W ? px - 12 - b : px + 12}px`;
  }

  function csv() {
    const u = utsnitt();
    if (!u) return;
    const felt = (x) => (/[;"\n]/.test(filNavn(x)) ? filCelle(x) : x);
    const rader = [[T('tid', 'time'), T('enhet', 'device'), T('punkt', 'point'), T('verdi', 'value'), T('benevning', 'unit')]];
    for (const s of u.serier) {
      for (const [t, v] of s.alle.filter((q) => q[0] >= u.t0)) rader.push([veggtid(new Date(t)), enhetsNavn(s.k.ip), s.k.navn, filTall(v), s.k.unit]);
    }
    downloadText(rader.map((r) => r.map(felt).join(';')).join('\r\n'), 'kurver.csv', true);
  }

  window.nabeKurver = {aapne, lukk, tilstand: KU};
  if ($('kurverBtn')) $('kurverBtn').onclick = () => { closeMenus(); aapne(); };
})();
