/* NABE - tre ting på anleggssiden.

   Trend i kortet: de to store tallene på hvert kort leses hvert tiende sekund mens kortet er på skjermen, og tegnes
   som to linjer. Tur/tilluft heltrukket, retur/avtrekk stiplet. Bare lesing, og bare de kortene man faktisk ser.

   Romveggen: alle rom NABE har lest, som en flis hver. Avvik har ramme og pil, så det kan leses uten farger.

   Overgangen: kortet man trykker på vokser til tegningen, og tegningen går tilbake til kortet. */
'use strict';

(function moderne() {
  const TAKT_MS = 10000, HOLD_MS = 30 * 60 * 1000, MAKS = 180;
  const TREND = new Map(); // "ip|objid" -> [[tid, verdi]]
  const nokkel = (ip, o) => `${ip}|${o}`;
  // Anlegget skriver 360.001, 360_001 eller 360-001. Her er de samme nummer.
  const norm = (s) => String(s).toLowerCase().replace(/[_\- ]/g, '.');
  const HIST = new Map(); // "ip|objid" -> [[tid, verdi]] fra enhetens egen trendlogg
  const DOGN = 24 * 3600 * 1000;

  // Historikken først, så det NABE har lest selv fra der loggen slutter.
  function serie(ip, o) {
    const k = nokkel(ip, o), live = TREND.get(k) || [], h = HIST.get(k);
    if (!h) return live;
    const grense = live.length ? live[0][0] : Infinity;
    return h.filter((p) => p[0] < grense).concat(live);
  }

  const klokke = (t) => new Date(t).toLocaleTimeString('no', {hour: '2-digit', minute: '2-digit'});
  const komma = (v) => T(v.toFixed(1).replace('.', ','), v.toFixed(1));

  /* ------------------------------------------------------------------ trend */
  function noter(ip, o, v) {
    if (typeof v !== 'number' || !isFinite(v)) return;
    const k = nokkel(ip, o), naa = Date.now();
    const l = TREND.get(k) || [];
    l.push([naa, v]);
    while (l.length > MAKS || (l.length && naa - l[0][0] > HOLD_MS)) l.shift();
    TREND.set(k, l);
  }

  // Hver linje har sin egen skala i sitt eget bånd: tur og retur ligger langt fra hverandre, og en felles skala
  // gjorde begge flate. Minst to grader fra bunn til topp, så en føler som står stille ikke ser urolig ut.
  function sti(l, t0, t1, y0, h) {
    let min = Math.min(...l.map((p) => p[1])), maks = Math.max(...l.map((p) => p[1]));
    if (maks - min < 2) { const m = (maks + min) / 2; min = m - 1; maks = m + 1; }
    return l.map(([t, v], i) => `${i ? 'L' : 'M'}${(((t - t0) / (t1 - t0 || 1)) * 260).toFixed(1)} ${(y0 + h - ((v - min) / (maks - min)) * h).toFixed(1)}`).join('');
  }

  const spenn = (s) => s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} ${T('t', 'h')}`;

  function trend(k) {
    if (!k.hoved || !k.hoved.o) return '';
    const a = serie(k.ip, k.hoved.o);
    const b = k.hoved2 && k.hoved2.o ? serie(k.ip, k.hoved2.o) : [];
    if (a.length < 2) return `<span class="tr-rot tom"><small>${esc(T('Trenden fylles mens kortet er på skjermen', 'The trend fills while the card is on screen'))}</small></span>`;
    const t0 = Math.min(a[0][0], b.length ? b[0][0] : Infinity), t1 = a[a.length - 1][0];
    const tid = spenn(Math.round((t1 - t0) / 1000));
    const navn = b.length > 1 ? `${k.hoved.n} ${T('heltrukket', 'solid')}, ${String(k.hoved2.n).toLowerCase()} ${T('stiplet', 'dashed')}` : k.hoved.n;
    return `<span class="tr-rot" data-a="${esc(nokkel(k.ip, k.hoved.o))}" data-an="${esc(k.hoved.n)}"${b.length > 1 ? ` data-b="${esc(nokkel(k.ip, k.hoved2.o))}" data-bn="${esc(k.hoved2.n)}"` : ''}><svg viewBox="0 0 260 44" preserveAspectRatio="none" role="img" aria-label="${esc(T('Trend siste', 'Trend, last') + ' ' + tid)}"><path class="tr-a" d="${sti(a, t0, t1, 2, b.length > 1 ? 17 : 40)}"/>${b.length > 1 ? `<path class="tr-b" d="${sti(b, t0, t1, 25, 17)}"/>` : ''}<line class="tr-mark" x1="-9" x2="-9" y1="0" y2="44"/></svg><small>${esc(T('siste', 'last'))} ${tid} · ${esc(navn)}</small></span>`;
  }

  /* ------------------------------------------------------------ pek og les */
  let peker = null; // {nokkel, andel} mens musa er over en graf
  function naermest(l, t) {
    let best = l[0];
    for (const p of l) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
    return best;
  }
  function visPeker() {
    if (!peker) return;
    const rot = document.querySelector(`#pointsWrap .tr-rot[data-a="${CSS.escape(peker.nokkel)}"]`);
    if (!rot) return;
    const serien = (k) => { if (!k) return []; const i = k.indexOf('|'); return serie(k.slice(0, i), k.slice(i + 1)); };
    const a = serien(rot.dataset.a), b = serien(rot.dataset.b);
    if (a.length < 2) return;
    const t0 = Math.min(a[0][0], b.length ? b[0][0] : Infinity), t1 = a[a.length - 1][0];
    const t = t0 + peker.andel * (t1 - t0);
    const pa = naermest(a, t);
    const x = ((pa[0] - t0) / (t1 - t0 || 1)) * 260;
    const linje = rot.querySelector('.tr-mark');
    linje.setAttribute('x1', x.toFixed(1)); linje.setAttribute('x2', x.toFixed(1));
    const dag = new Date(pa[0]).toDateString() === new Date().toDateString() ? '' : `${T('i går', 'yesterday')} `;
    rot.querySelector('small').textContent = `${dag}${klokke(pa[0])} · ${rot.dataset.an} ${komma(pa[1])}${b.length > 1 ? ` · ${rot.dataset.bn} ${komma(naermest(b, pa[0])[1])}` : ''}`;
  }
  document.addEventListener('pointermove', (e) => {
    const svg = e.target.closest && e.target.closest('.tr-rot svg');
    if (!svg) {
      if (peker) { peker = null; if (window.nabeHjem) window.nabeHjem.oppdater(); }
      return;
    }
    const r = svg.getBoundingClientRect();
    peker = {nokkel: svg.parentElement.dataset.a, andel: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))};
    visPeker();
  });

  /* ----------------------------------------------- trendlogger og ukeprogram */
  const UR = new Map();      // ip -> {hentet, liste, logger, kalendere}
  const FORLOP = new Map();  // "ip|ur" -> {dato, skift}
  const LOGG = new Map();    // "ip|trendlogg" -> tidspunktet den ble lest
  const FERSK_MS = 30 * 60 * 1000;
  let henter = false;

  async function enhetensUr(ip) {
    let u = UR.get(ip);
    if (u && Date.now() - u.hentet < FERSK_MS) return u;
    const pkt = S.cache[ip] || [];
    const harNoe = pkt.some((p) => p.type === 'schedule' || String(p.type).startsWith('trend-log'));
    const d = S.devices.find((x) => x.address === ip);
    u = {hentet: Date.now(), liste: [], logger: [], kalendere: [], kart: {}};
    UR.set(ip, u);
    if (!harNoe || !d) return u;
    const r = await api('/api/device/schedules', {address: ip, device_instance: d.device_instance});
    if (r.status !== 'done') return u;
    u.liste = r.schedules || []; u.logger = r.trend_logs || []; u.kalendere = r.calendars || [];
    if (u.logger.length) {
      const k = await api('/api/trend/kart', {address: ip, objids: u.logger});
      for (const [logg, ref] of Object.entries((k && k.kart) || {})) {
        // En logg av et punkt i en annen enhet hører ikke til dette kortet.
        if (ref.egenskap === 'present-value' && (ref.enhet === null || ref.enhet === d.device_instance)) u.kart[ref.objid] = logg;
      }
    }
    return u;
  }

  async function lesLogg(ip, o, logg) {
    const k = nokkel(ip, o);
    if (Date.now() - (LOGG.get(k) || 0) < FERSK_MS) return false;
    LOGG.set(k, Date.now());
    const r = await api('/api/object/trendlog', {address: ip, objid: logg, limit: 200});
    if (r.status !== 'done') return false;
    const naa = Date.now();
    const l = (r.records || []).filter((p) => typeof p.value === 'number')
      .map((p) => [new Date(String(p.ts).replace(' ', 'T')).getTime(), p.value])
      // Går klokka i enheten feil, er historikken ikke til å tegne.
      .filter(([t]) => t > naa - DOGN && t <= naa + 60000).sort((x, y) => x[0] - y[0]);
    if (l.length < 2) return false;
    HIST.set(k, l);
    return true;
  }

  /* Død føler: trendloggen dekker minst 20 timer av siste døgn og har nøyaktig samme tall hele veien.
     En logg som bare skriver ved endring får aldri nok linjer til å dømmes, så den sier vi ingenting om. */
  const DOD = new Map(); // "ip|objid" -> {t, v} (v er null når føleren lever)
  async function sjekkDod(ip, o, logg) {
    const k = nokkel(ip, o), f = DOD.get(k);
    if (f && Date.now() - f.t < 4 * 3600 * 1000) return null;
    DOD.set(k, {t: Date.now(), v: null});
    const r = await api('/api/object/trendlog', {address: ip, objid: logg, limit: 1500});
    if (r.status !== 'done') return false;
    const naa = Date.now();
    const l = (r.records || []).filter((p) => typeof p.value === 'number')
      .map((p) => [new Date(String(p.ts).replace(' ', 'T')).getTime(), p.value])
      .filter(([t]) => t > naa - DOGN && t <= naa + 60000);
    if (l.length < 12) return false;
    const tider = l.map((p) => p[0]), v = l[0][1];
    if (Math.max(...tider) - Math.min(...tider) < 20 * 3600 * 1000 || l.some((p) => p[1] !== v)) return false;
    DOD.set(k, {t: naa, v});
    return true;
  }
  // Bare så lenge det vi leser nå fortsatt er det samme tallet.
  function dode(k) {
    const pkt = S.cache[k.ip] || [];
    const ut = [];
    for (const f of k.folere || []) {
      const d = DOD.get(nokkel(k.ip, f.o));
      if (!d || d.v === null) continue;
      const p = pkt.find((x) => x.objid === f.o);
      if (p && typeof p.value === 'number' && Math.abs(p.value - d.v) < 0.05) ut.push({navn: f.navn, v: komma(Math.round(p.value * 10) / 10)});
    }
    return ut;
  }

  // Uret som hører til kortet: det med systemnummeret i navnet, ellers det eneste når enheten bare har ett system.
  function urFor(k) {
    const u = UR.get(k.ip);
    if (!u || !u.liste.length) return null;
    const id = norm(k.id);
    const med = u.liste.filter((x) => norm(`${x.name || ''} ${x.description || ''}`).includes(id));
    // Flere ur på samme system: det som slår av og på går foran det som velger hastighet.
    if (med.length) return med.find((x) => /on.?off|av.?på|av.?pa|drift|start/i.test(x.name || '')) || med[0];
    return u.liste.length === 1 && window.nabeHjem.systemer().filter((s) => s.ip === k.ip).length === 1 ? u.liste[0] : null;
  }

  async function hentBakgrunn() {
    if (henter || document.hidden || S.scanJob) return;
    henter = true;
    let noe = false;
    try {
      for (const k of synlige()) {
        if (typeof PRE !== 'undefined' && PRE.jobs.has(k.ip)) continue;
        noe = (await sjekkPendling(k)) || noe;
        const u = await enhetensUr(k.ip);
        for (const h of [k.hoved, k.hoved2]) {
          if (h && h.o && u.kart[h.o]) noe = (await lesLogg(k.ip, h.o, u.kart[h.o])) || noe;
        }
        // Noen få om gangen: regulatoren har annet å gjøre enn å svare oss.
        let lest = 0;
        for (const f of k.folere || []) {
          if (lest >= 3 || !u.kart[f.o]) continue;
          const x = await sjekkDod(k.ip, f.o, u.kart[f.o]);
          if (x !== null) lest++;
          noe = x || noe;
        }
        const ur = urFor(k);
        if (!ur) continue;
        const nk = nokkel(k.ip, ur.objid), idag = new Date().toDateString();
        if ((FORLOP.get(nk) || {}).dato === idag) continue;
        const r = await api('/api/schedule/detail', {address: k.ip, objid: ur.objid, kalendere: u.kalendere, uke: ur.weekly || []});
        const skift = r.status === 'done' && r.forlop && r.forlop[0] ? r.forlop[0].skift : [];
        FORLOP.set(nk, {dato: idag, skift});
        noe = true;
      }
    } catch { /* historikk og program er tillegg, kortet står fint uten */ } finally { henter = false; }
    if (noe && window.nabeHjem) window.nabeHjem.oppdater();
  }
  setInterval(hentBakgrunn, 3000);

  /* ------------------------------------------------------------- pendling */
  // Samme regel som ellers i NABE (/api/pendling), på det siste sammenhengende stykket av trenden.
  const PEND = new Map(); // "ip|objid" -> {sjekket, dom, periode, sykluser, spenn}
  function jevnt(l) {
    let i = l.length - 1;
    while (i > 0 && l[i][0] - l[i - 1][0] <= 150000) i--;
    const del_ = l.slice(i);
    if (del_.length < 16) return null;
    const steg = del_.slice(1).map((p, n) => p[0] - del_[n][0]).sort((a, b) => a - b);
    const dt = steg[Math.floor(steg.length / 2)];
    // Står det minutter mellom punktene, kan en pendling gå usett imellom.
    if (!dt || dt > 120000) return null;
    const v = [];
    let j = 0;
    for (let t = del_[0][0]; t <= del_[del_.length - 1][0]; t += dt) {
      while (j + 1 < del_.length && del_[j + 1][0] <= t) j++;
      v.push(del_[j][1]);
    }
    return {dt: dt / 1000, v: v.slice(-2000)};
  }
  async function sjekkPendling(k) {
    let noe = false;
    for (const h of [k.hoved, k.hoved2]) {
      if (!h || !h.o) continue;
      const nk = nokkel(k.ip, h.o), gml = PEND.get(nk);
      if (gml && Date.now() - gml.sjekket < 60000) continue;
      const s = jevnt(serie(k.ip, h.o));
      if (!s || s.v.length < 16) continue;
      const r = await api('/api/pendling', {serier: {[`${h.n} (${h.u || '°C'})`]: s.v}, intervall: s.dt});
      const x = r.status === 'done' && r.serier && r.serier[0];
      PEND.set(nk, {sjekket: Date.now(), dom: x ? x.dom : 'nei', periode: x && x.periode_s, sykluser: x && x.sykluser, spenn: s.dt * s.v.length});
      noe = true;
    }
    return noe;
  }
  function pendling(k) {
    return [k.hoved, k.hoved2].map((h) => {
      const p = h && h.o && PEND.get(nokkel(k.ip, h.o));
      if (!p || p.dom !== 'pendler') return '';
      return `<span class="pd-rad"><em>${T('Pendler', 'Hunting')}</em> ${esc(h.n.toLowerCase())} · ${T('periode', 'period')} ${spenn(Math.round(p.periode))} · ${Math.round(p.sykluser)} ${T('svingninger siste', 'swings in the last')} ${spenn(Math.round(p.spenn))}</span>`;
    }).join('');
  }

  /* -------------------------------------------------- utekompenseringskurven */
  const XY = /(?:utekomp|kompkurve|kurve)\w*[._ -]+([xy])(\d)(?!\d)/i;
  function utetemp(ip) {
    const sk = window.nabeSkjema;
    let annen = null;
    for (const d of S.devices) {
      const pkt = S.cache[d.address];
      if (!pkt) continue;
      for (const s of sk.byggSystemer(pkt)) {
        for (const c of s.komp) {
          const t = c.art === 'temp' && c.sted === 'ute' ? tall(c.pkt.pv) : null;
          if (t === null || t < -60 || t > 60) continue;
          if (d.address === ip) return t;
          if (annen === null) annen = t;
        }
      }
    }
    return annen;
  }
  function kurvepunkter(k) {
    const id = norm(k.id), x = {}, y = {};
    for (const p of S.cache[k.ip] || []) {
      const navn = `${p.name || ''}`, m = XY.exec(navn);
      if (!m || !norm(navn).includes(id) || typeof p.value !== 'number') continue;
      (m[1].toLowerCase() === 'x' ? x : y)[m[2]] = p.value;
    }
    return Object.keys(x).filter((n) => n in y).map((n) => [x[n], y[n]]).sort((a, b) => a[0] - b[0]);
  }
  function paaKurven(l, x) {
    if (x <= l[0][0]) return l[0][1];
    for (let i = 1; i < l.length; i++) {
      if (x <= l[i][0]) { const [a, b] = [l[i - 1], l[i]]; return b[0] === a[0] ? b[1] : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
    }
    return l[l.length - 1][1];
  }
  // Kurve og ukeprogram ligger sammenfoldet til man ber om dem, ellers fyller to kort hele skjermen.
  let detaljer = !!loadPrefs().hjemDetaljer;
  document.addEventListener('click', (e) => {
    if (!(e.target.closest && e.target.closest('[data-detaljer]'))) return;
    detaljer = !detaljer;
    savePrefs({hjemDetaljer: detaljer});
    window.nabeHjem.oppdater();
  });

  function kurve(k) {
    if (!detaljer) return '';
    const l = kurvepunkter(k);
    if (l.length < 2) return '';
    const ute = utetemp(k.ip), na = k.hoved && /^(tur|flow|tilluft|supply)$/i.test(k.hoved.n) ? k.hoved.v : null;
    const xs = l.map((p) => p[0]).concat(ute === null ? [] : [ute]), ys = l.map((p) => p[1]).concat(na === null ? [] : [na]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const X = (v) => 8 + ((v - x0) / (x1 - x0 || 1)) * 244, Y = (v) => 52 - ((v - y0) / (y1 - y0 || 1)) * 46;
    const sti_ = [[x0, paaKurven(l, x0)], ...l, [x1, paaKurven(l, x1)]].map(([a, b], i) => `${i ? 'L' : 'M'}${X(a).toFixed(1)} ${Y(b).toFixed(1)}`).join('');
    const gir = ute === null ? null : paaKurven(l, ute);
    const prikk = ute !== null && na !== null ? `<line class="kv-ned" x1="${X(ute).toFixed(1)}" x2="${X(ute).toFixed(1)}" y1="${Y(na).toFixed(1)}" y2="56"/><circle class="kv-na" cx="${X(ute).toFixed(1)}" cy="${Y(na).toFixed(1)}" r="4"/>` : '';
    const tekst = ute === null ? T('Utekompensering · utetemperaturen er ikke funnet', 'Weather compensation · no outdoor temperature found')
      : `${T('ute', 'outdoor')} ${komma(ute)} · ${T('kurven gir', 'the curve gives')} ${komma(gir)}${na === null ? '' : ` · ${k.hoved.n.toLowerCase()} ${komma(na)}`}`;
    return `<span class="kv-rot"><svg viewBox="0 0 260 58" role="img" aria-label="${esc(tekst)}"><path class="kv-linje" d="${sti_}"/>${l.map(([a, b]) => `<rect class="kv-pkt" x="${(X(a) - 2).toFixed(1)}" y="${(Y(b) - 2).toFixed(1)}" width="4" height="4"/>`).join('')}${prikk}</svg><small>${esc(tekst)}</small></span>`;
  }

  /* -------------------------------------------------------- søsken side om side */
  const sammen = new Set(); // gruppene som vises som sammenligning
  function median(l) { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function sosken(type, liste) {
    const vent = type === 'ventilasjon';
    const h = (k, i) => { const x = i ? k.hoved2 : k.hoved; return x && typeof x.v === 'number' ? x : null; };
    const avMaal = (k) => { const a = h(k, 0); return a && a.sp !== null ? a.v - a.sp : null; };
    // [overskrift, verdi, minste avstand fra de andre før den merkes]
    const KOL = vent
      ? [[T('Tilluft', 'Supply'), (k) => h(k, 0)?.v ?? null, null], [T('Fra mål', 'From target'), avMaal, 2], [T('Avtrekk', 'Extract'), (k) => h(k, 1)?.v ?? null, 2]]
      : [[T('Tur', 'Flow'), (k) => h(k, 0)?.v ?? null, null], [T('Fra mål', 'From target'), avMaal, 3], [T('Retur', 'Return'), (k) => h(k, 1)?.v ?? null, 8],
        [T('Tur minus retur', 'Flow minus return'), (k) => h(k, 0) && h(k, 1) ? h(k, 0).v - h(k, 1).v : null, 5]];
    const midt = KOL.map(([, f, grense]) => {
      const v = liste.map(f).filter((x) => x !== null);
      if (grense === null || v.length < 3) return null;
      const m = median(v);
      return {m, terskel: Math.max(grense, 3 * median(v.map((x) => Math.abs(x - m))))};
    });
    let skiller = 0;
    const rader = liste.map((k) => {
      let egen = false;
      const celler = KOL.map(([, f], i) => {
        const v = f(k);
        if (v === null) return '<td>–</td>';
        const s = midt[i], ut = s && Math.abs(v - s.m) > s.terskel;
        if (ut) egen = true;
        return ut ? `<td class="sm-ut"><i aria-hidden="true">${v > s.m ? '▲' : '▼'}</i> ${komma(v)}</td>` : `<td>${komma(v)}</td>`;
      }).join('');
      if (egen) skiller++;
      return `<tr data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}"><th scope="row"><button type="button" class="sm-apne" data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}">${esc(k.id)}</button><small>${esc(k.navn || '')}</small></th>${celler}<td class="sm-ord">${egen ? T('skiller seg ut', 'stands out') : ''}</td></tr>`;
    }).join('');
    const bunn = liste.length < 3 ? T('Det trengs minst tre like for å si hvem som skiller seg ut.', 'It takes at least three alike to say which one stands out.')
      : skiller ? '' : T('Ingen skiller seg ut.', 'None stands out.');
    return `<div class="sm-rot"><table class="sm-tab"><thead><tr><th></th>${KOL.map(([n]) => `<th scope="col">${esc(n)}</th>`).join('')}<th></th></tr></thead><tbody>${rader}</tbody></table>${bunn ? `<small>${esc(bunn)}</small>` : ''}</div>`;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-sammen]');
    if (b) {
      const t = b.dataset.sammen;
      if (sammen.has(t)) sammen.delete(t); else sammen.add(t);
      window.nabeHjem.oppdater();
      return;
    }
    const a = e.target.closest && e.target.closest('.sm-apne');
    if (a && window.nabeSkjema) window.nabeSkjema.aapneKort({dataset: {ip: a.dataset.ip, fane: a.dataset.fane}});
  });

  /* ------------------------------------------------------------- vis fram */
  let linje = null;
  function visFram(paa) {
    document.body.classList.toggle('visfram', paa);
    if (!paa) {
      if (linje) linje.remove();
      linje = null;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      return;
    }
    linje = document.createElement('div');
    linje.className = 'vf-linje';
    linje.innerHTML = `<button type="button" class="btn" data-vf="tilbake">${T('Til anlegget', 'To the plant')}</button><button type="button" class="btn" data-vf="av">${T('Avslutt visning', 'End the show')} <small>Esc</small></button>`;
    document.body.append(linje);
    // Fullskjerm er et tillegg: går det ikke, er sidepanelene borte likevel.
    document.documentElement.requestFullscreen?.().catch(() => {});
    if (S.activeDev) document.getElementById('brandLink').click();
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('[data-visfram]')) { visFram(true); return; }
    const v = e.target.closest && e.target.closest('[data-vf]');
    if (!v) return;
    if (v.dataset.vf === 'av') visFram(false); else document.getElementById('brandLink').click();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('visfram') && !document.querySelector('.dlg-lag,.gs-overlay:not([hidden])')) visFram(false);
  });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('visfram')) visFram(false); });

  /* -------------------------------------------------------------- dagsbånd */
  const minutt = (s) => { const [t, m] = String(s).split(':').map(Number); return t * 60 + (m || 0); };
  const erAv = (v) => v === null || v === undefined || v === false || v === 0 || v === 'inactive' || v === '0';
  function dagsband(k) {
    const ur = urFor(k);
    const f = ur && FORLOP.get(nokkel(k.ip, ur.objid));
    if (!f || f.dato !== new Date().toDateString() || !f.skift.length) return '';
    // Noen regulatorer svarer med tall som tekst: «0» og «1».
    const somTall = (v) => (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);
    const s = f.skift.map((x, i) => ({fra: minutt(x.time), til: i + 1 < f.skift.length ? minutt(f.skift[i + 1].time) : 1440, v: somTall(x.value)}));
    const av_paa = s.every((x) => erAv(x.v) || x.v === true || x.v === 1 || x.v === 'active');
    const tall_ = s.map((x) => Number(x.v)).filter((v) => isFinite(v));
    const lav = Math.min(...tall_), hoy = Math.max(...tall_);
    const hoyde = (v) => av_paa ? (erAv(v) ? 0 : 1) : erAv(v) && typeof v !== 'number' ? 0 : hoy === lav ? 1 : 0.35 + 0.65 * ((Number(v) - lav) / (hoy - lav));
    const d = new Date(), naa = d.getHours() * 60 + d.getMinutes();
    const nu = s.find((x) => naa >= x.fra && naa < x.til) || s[0];
    const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const verdi = (v) => typeof v === 'number' ? komma(v).replace(/[,.]0$/, '') : String(v);
    let tekst;
    if (av_paa) {
      const paa = s.filter((x) => !erAv(x.v)).map((x) => `${hhmm(x.fra)}–${x.til === 1440 ? '24:00' : hhmm(x.til)}`);
      tekst = paa.length ? `${T('i dag', 'today')} ${paa.join(', ')}` : T('av hele dagen', 'off all day');
    } else {
      tekst = s.length === 1 ? `${verdi(s[0].v)} ${T('hele dagen', 'all day')}`
        : s.filter((x) => x.fra > 0).map((x) => `${verdi(x.v)} ${T('fra', 'from')} ${hhmm(x.fra)}`).join(', ');
    }
    // Ord når programmet og anlegget sier hver sin ting.
    let avvik = '';
    if (av_paa && k.drift) {
      if (!erAv(nu.v) && !k.gaar) avvik = T('Skal gå nå, men står', 'Should be running, but is stopped');
      else if (erAv(nu.v) && k.gaar) avvik = T('Går utenom programmet', 'Running outside the schedule');
    }
    const felt = s.map((x) => { const h = hoyde(x.v); return h ? `<rect x="${x.fra}" y="${(10 - 10 * h).toFixed(1)}" width="${x.til - x.fra}" height="${(10 * h).toFixed(1)}"/>` : ''; }).join('');
    // Sammenfoldet: bare det som ikke stemmer.
    if (!detaljer) return avvik ? `<span class="pd-rad"><em>${esc(avvik)}</em> ${esc(tekst)}</span>` : '';
    return `<span class="db-rot" title="${esc(ur.name || '')}"><svg viewBox="0 0 1440 14" preserveAspectRatio="none" role="img" aria-label="${esc(T('Ukeprogrammet', 'The schedule') + ' ' + tekst)}"><g class="db-felt">${felt}</g><line class="db-bunn" x1="0" x2="1440" y1="10" y2="10"/><line class="db-naa" x1="${naa}" x2="${naa}" y1="0" y2="14"/></svg><small>${esc(tekst)} · ${esc(T('nå', 'now'))} ${klokke(d.getTime())}${avvik ? ` · <em>${esc(avvik)}</em>` : ''}</small></span>`;
  }

  /* Kortene som er på skjermen, og punktene deres. */
  function synlige() {
    const wrap = document.getElementById('pointsWrap');
    if (!wrap || S.activeDev || !wrap.querySelector('.tom-hjem') || !window.nabeHjem) return [];
    const ramme = wrap.getBoundingClientRect();
    const paa = new Set([...wrap.querySelectorAll('.hj-kort')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.bottom > ramme.top && r.top < ramme.bottom;
    }).map((e) => `${e.dataset.ip}|${e.dataset.fane}`));
    return window.nabeHjem.systemer().filter((k) => paa.has(`${k.ip}|${k.fane}`));
  }

  let leser = false;
  async function takt() {
    if (leser || document.hidden || S.scanJob) return;
    const kort = synlige();
    const mål = {};
    for (const k of kort) {
      // En enhet som holder på å bli lest får være i fred.
      if (typeof PRE !== 'undefined' && PRE.jobs.has(k.ip)) continue;
      for (const h of [k.hoved, k.hoved2]) if (h && h.o) (mål[k.ip] = mål[k.ip] || new Set()).add(h.o);
    }
    const targets = Object.fromEntries(Object.entries(mål).map(([ip, s]) => [ip, [...s]]));
    if (!Object.keys(targets).length) return;
    leser = true;
    try {
      const d = await api('/api/poll', {targets, behold: true});
      let noe = false;
      for (const [ip, verdier] of Object.entries(d.values || {})) {
        const punkter = S.cache[ip];
        if (!punkter) continue;
        for (const [o, v] of Object.entries(verdier)) {
          if (v === null || v === undefined) continue;
          const p = punkter.find((x) => x.objid === o);
          if (p) p.value = v;
          noter(ip, o, v);
          noe = true;
        }
        if (Object.keys(verdier).length && window.nabeHjem) window.nabeHjem.tilstand.lest[ip] = Date.now();
      }
      if (noe && window.nabeHjem) window.nabeHjem.oppdater();
    } catch { /* en trend er aldri verdt en feilmelding */ } finally { leser = false; }
  }
  setInterval(takt, TAKT_MS);
  // Den første runden skal ikke vente ti sekunder på at anlegget er lest.
  setInterval(() => { if (!TREND.size) takt(); }, 2500);

  /* --------------------------------------------------------------- romveggen */
  const tall = (p) => (p && typeof p.value === 'number' ? p.value : null);
  function rom() {
    const sk = window.nabeSkjema;
    if (!sk) return [];
    const ut = [];
    for (const d of S.devices) {
      const pkt = S.cache[d.address];
      if (!pkt) continue;
      for (const s of sk.byggSystemer(pkt)) {
        for (const r of s.romData.values()) {
          const t = tall(r.temp);
          // En «temperatur» utenfor det et rom kan ha er et annet punkt som har fått rommets nummer.
          // Nøyaktig 0,0 er en føler som ikke er koblet, ikke et rom som fryser.
          if (t === null || t === 0 || t < -10 || t > 60) continue;
          const sp = tall(r.tempSp);
          const settpunkt = sp !== null && sp > 5 && sp < 40 ? sp : null;
          const avvik = settpunkt !== null ? (t - settpunkt >= 1.5 ? 1 : settpunkt - t >= 1.5 ? -1 : 0) : (t > 25 ? 1 : t < 19 ? -1 : 0);
          ut.push({ip: d.address, enhet: d.object_name || d.address, rom: r.rom, t, sp: settpunkt, avvik});
        }
      }
    }
    return ut.sort((a, b) => NORSK.compare(a.rom, b.rom) || NORSK.compare(a.ip, b.ip));
  }

  function romvegg(sok, lukket) {
    let l = rom();
    if (sok) l = l.filter((r) => `${r.rom} ${r.enhet} ${r.ip}`.toLowerCase().includes(sok));
    if (!l.length) return '';
    const av = l.filter((r) => r.avvik).length;
    const flis = (r) => {
      const ord = r.avvik ? (r.avvik > 0 ? T('over', 'above') : T('under', 'below')) : '';
      const tittel = `${T('Rom', 'Room')} ${r.rom} · ${r.enhet} · ${komma(r.t)} °C${r.sp !== null ? ` · ${T('mål', 'target')} ${komma(r.sp)}` : ''}${ord ? ` · ${ord}` : ''}`;
      return `<button type="button" class="rv-flis${r.avvik ? ' avvik' : ''}" data-ip="${esc(r.ip)}" data-rom="${esc(r.rom)}" title="${esc(tittel)}" aria-label="${esc(tittel)}"><b>${r.avvik ? `<i aria-hidden="true">${r.avvik > 0 ? '▲' : '▼'}</i>` : ''}${komma(r.t)}</b><small>${esc(r.rom)}</small></button>`;
    };
    const tell = `${l.length}${av ? ` · ${av} ${T('avvik', 'off target')}` : ''}`;
    return `<div class="hj-gruppe${lukket ? ' lukket' : ''}"><button type="button" class="hj-gt" data-grupper="rom" aria-expanded="${!lukket}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3"/></svg><span>${T('Rom', 'Rooms')}</span><small>${tell}</small></button>${lukket ? '' : `<div class="rv-vegg">${l.map(flis).join('')}</div>`}</div>`;
  }

  document.addEventListener('click', async (e) => {
    const f = e.target.closest && e.target.closest('.rv-flis');
    if (!f || !window.nabeSkjema) return;
    const {ip, rom: navn} = f.dataset;
    await window.nabeSkjema.aapneKort({dataset: {ip, fane: 'rom'}});
    window.nabeSkjema.aapneRom(navn);
  });

  /* -------------------------------------------------------------- overgangen */
  const NAVN = 'nb-kort';
  const rolig = () => !document.startViewTransition || !document.body.classList.contains('glatt') || (typeof bevegelseAv === 'function' && bevegelseAv());
  const merk = (el, paa) => { if (el) el.style.viewTransitionName = paa ? NAVN : ''; };
  let sist = null; // kortet tegningen ble åpnet fra

  function overgang(fra, bytt, til) {
    merk(fra, true);
    document.documentElement.classList.add('nb-overgang');
    let ny = null;
    const vt = document.startViewTransition(async () => {
      await bytt();
      merk(fra, false);
      ny = til();
      merk(ny, true);
    });
    vt.ready.catch(() => {});
    return vt.finished.catch(() => {}).then(() => { merk(ny, false); merk(fra, false); document.documentElement.classList.remove('nb-overgang'); });
  }

  if (window.nabeSkjema) {
    const aapne = window.nabeSkjema.aapneKort;
    window.nabeSkjema.aapneKort = function (el) {
      const kort = el && el.classList && (el.classList.contains('hj-kort') || el.classList.contains('hj-rad'));
      if (kort) sist = {ip: el.dataset.ip, fane: el.dataset.fane};
      // Bare når enheten er lest: en overgang holder bildet stille, og kan ikke vente på nettet.
      if (!kort || rolig() || !S.cache[el.dataset.ip]) return aapne.apply(this, arguments);
      return overgang(el, () => aapne.call(this, el), () => document.getElementById('skjemaWrap'));
    };
  }

  // Veien tilbake: samme overgang motsatt vei, til kortet man kom fra.
  function tilbake(bytt) {
    const tegning = document.getElementById('skjemaWrap');
    if (!sist || rolig() || !tegning || tegning.hidden || !S.activeDev || S.activeDev.address !== sist.ip) { bytt(); return; }
    const {ip, fane} = sist;
    overgang(tegning, bytt, () => {
      const k = document.querySelector(`#pointsWrap .hj-kort[data-ip="${CSS.escape(ip)}"][data-fane="${CSS.escape(fane)}"], #pointsWrap .hj-rad[data-ip="${CSS.escape(ip)}"][data-fane="${CSS.escape(fane)}"]`);
      if (k) k.scrollIntoView({block: 'center'});
      return k;
    });
  }

  window.nabeModerne = {get detaljer() { return detaljer; }, trend, pendling, kurve, sosken, sammen, visFram, visPeker, dagsband, romvegg, tilbake, takt, rom, dode, serier: TREND, historikk: HIST};
})();
