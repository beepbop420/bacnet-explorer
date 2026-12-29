/* NABE - tre ting på anleggssiden.

   Trend i kortet: de to store tallene på hvert kort leses hvert tiende sekund mens kortet er på skjermen, og tegnes
   som to linjer. Tur/tilluft heltrukket, retur/avtrekk stiplet. Bare lesing, og bare de kortene man faktisk ser.

   Romveggen: alle rom NABE har lest, som en flis hver. Avvik har ramme og pil, så det kan leses uten farger.

   Overgangen: kortet man trykker på vokser til tegningen, og tegningen går tilbake til kortet. */
'use strict';

(function moderne() {
  const TAKT_MS = 10000, HOLD_MS = 30 * 60 * 1000, MAKS = 180;
  const TREND = perAdr(new Map()); // "ip|objid" -> [[tid, verdi]]
  const nokkel = (ip, o) => `${ip}|${o}`;
  // Anlegget skriver 360.001, 360_001 eller 360-001. Her er de samme nummer.
  const norm = (s) => String(s).toLowerCase().replace(/[_\- ]/g, '.');
  const HIST = perAdr(new Map()); // "ip|objid" -> [[tid, verdi]] fra enhetens egen trendlogg
  const DOGN = 24 * 3600 * 1000;

  // Historikken først, så det NABE har lest selv fra der loggen slutter.
  function serie(ip, o) {
    const k = nokkel(ip, o), alt = TREND.get(k) || [], da = iFortid() ? window.nabeTid.t * 1000 : 0, live = da ? alt.filter((p) => p[0] <= da) : alt, h = da && HIST.get(k) ? HIST.get(k).filter((p) => p[0] <= da) : HIST.get(k);
    if (!h) return live;
    const grense = live.length ? live[0][0] : Infinity;
    return h.filter((p) => p[0] < grense).concat(live);
  }

  const klokke = (t) => new Date(t).toLocaleTimeString('no', {hour: '2-digit', minute: '2-digit'});
  const komma = (v) => visTall(v, 1);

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
    let [min, maks] = minMaks(l.map((p) => p[1]));
    if (maks - min < 2) { const m = (maks + min) / 2; min = m - 1; maks = m + 1; }
    if (l.length < 2) return '';
    const xy = l.map(([t, v]) => [((t - t0) / (t1 - t0 || 1)) * 260, y0 + h - ((v - min) / (maks - min)) * h]);
    return 'M' + kurvePunkter(xy).split(' ').join('L');
  }

  const spenn = (s) => s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} ${T('t', 'h')}`;

  function trend(k) {
    if (!k.hoved || !k.hoved.o) return '';
    const a = serie(k.ip, k.hoved.o);
    const b2 = k.hoved2 && k.hoved2.o ? serie(k.ip, k.hoved2.o) : [];
    if (a.length < 3) return '';          // two readings are not a trend. The card grows when there is something to draw
    // One of the two may have a log of its own in the controller, and the other only the last minutes. A stub at the edge says nothing and is left out.
    const t1 = a[a.length - 1][0], b = b2.length > 1 && t1 - b2[0][0] > .15 * (t1 - a[0][0]) ? b2 : [], t0 = Math.min(a[0][0], b.length ? b[0][0] : Infinity);
    const tid = spenn(Math.round((t1 - t0) / 1000));
    const navn = b.length > 1 ? `${k.hoved.n} ${T('heltrukket', 'solid')}, ${String(k.hoved2.n).toLowerCase()} ${T('stiplet', 'dashed')}` : k.hoved.n;
    return `<span class="tr-rot" data-a="${esc(nokkel(k.ip, k.hoved.o))}" data-an="${esc(k.hoved.n)}"${b.length > 1 ? ` data-b="${esc(nokkel(k.ip, k.hoved2.o))}" data-bn="${esc(k.hoved2.n)}"` : ''}><svg viewBox="0 0 260 44" preserveAspectRatio="none" role="img" aria-label="${esc(T('Trend siste', 'Trend, last') + ' ' + tid + ', ' + navn)}"><path class="tr-a" d="${sti(a, t0, t1, 2, b.length > 1 ? 17 : 40)}"/>${b.length > 1 ? `<path class="tr-b" d="${sti(b, t0, t1, 25, 17)}"/>` : ''}<line class="tr-mark" x1="-9" x2="-9" y1="0" y2="44"/></svg><small>${esc(T('Siste', 'Last'))} ${tid}</small></span>`;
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
    rot.querySelector('small').textContent = `${dag}${klokke(pa[0])}, ${rot.dataset.an} ${komma(pa[1])}${b.length > 1 ? `, ${String(rot.dataset.bn).toLowerCase()} ${komma(naermest(b, pa[0])[1])}` : ''}`;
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

  // Drawn again with everything on its way to its new place
  const stokk = () => window.nabeVei.omstokk('.tom-hjem :is(.hj-hode,.by-rot,.hj-opp,.hj-rekke,.hj-ghode,.hj-kort,.hj-rad)', () => window.nabeHjem.oppdater());

  /* ----------------------------------------------- trendlogger og ukeprogram */
  const UR = perAdr(new Map());      // ip -> {hentet, liste, logger, kalendere}
  const FORLOP = perAdr(new Map());  // "ip|ur" -> {dato, skift}
  const LOGG = perAdr(new Map());    // "ip|trendlogg" -> tidspunktet den ble lest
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
    if (r.status !== 'done') { u.hentet = Date.now() - FERSK_MS + 120000; return u; }      // no answer: asked again in two minutes, not in thirty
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

  // The log a controller keeps of one point, for whoever looks at that point. True when there was something in it that was not there before.
  async function loggFor(ip, o) {
    if (!(S.cache[ip] || []).some((p) => String(p.type).startsWith('trend-log'))) return false;
    const u = await enhetensUr(ip); return u.kart[o] ? lesLogg(ip, o, u.kart[o]) : false;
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
  const DOD = perAdr(new Map()); // "ip|objid" -> {t, v} (v er null når føleren lever)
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
    if (minMaks(tider).reduce((a, b) => b - a) < 20 * 3600 * 1000 || l.some((p) => p[1] !== v)) return false;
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
      if (p && typeof p.value === 'number' && Math.abs(p.value - d.v) < 0.05) ut.push({o: f.o, navn: f.navn, v: komma(Math.round(p.value * 10) / 10)});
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

  /* What the server has read of a card's two numbers since before this page was opened, so that a curve is there at once. Asked for one time each:
     from there on the page reads them itself. What stands before a time when nobody read is left out, for a card has no room to say so. */
  const SPURT = perAdr(new Set());
  async function fraHistorien(kort) {
    const per = new Map(); let noe = false;
    for (const k of kort) for (const h of [k.hoved, k.hoved2]) { const nk = h && h.o ? nokkel(k.ip, h.o) : ''; if (nk && !SPURT.has(nk)) { SPURT.add(nk); per.set(k.ip, [...(per.get(k.ip) || []), h.o]); } }
    await Promise.all([...per].flatMap(([ip, o]) => Array.from({length: Math.ceil(o.length / 12)}, (_, i) => [ip, o.slice(i * 12, i * 12 + 12)])).map(async ([ip, o]) => {
      const r = await fetch(`/api/historie/punkt?adr=${encodeURIComponent(ip)}&o=${encodeURIComponent(o.join(';'))}&min=30`, {cache: 'no-store'}).then((x) => x.json()).catch(() => null);
      for (const [id, s] of Object.entries((r && r.serier) || {})) {
        const nk = nokkel(ip, id), min = TREND.get(nk) || [], til = min.length ? min[0][0] : s.gjelder * 1000, fra = Math.max(s.t[s.v.lastIndexOf(null) + 1] * 1000 || Infinity, Date.now() - HOLD_MS), l = []; let i = 0;
        for (let t = fra; t < til - TAKT_MS / 2; t += TAKT_MS) { while (i + 1 < s.t.length && s.t[i + 1] * 1000 <= t) i++; if (typeof s.v[i] === 'number' && s.t[i] * 1000 <= t) l.push([t, s.v[i]]); }
        if (l.length > 2) { TREND.set(nk, l.concat(min).slice(-MAKS)); noe = true; }
      }
    }));
    return noe;
  }

  async function hentBakgrunn() {
    if (henter || document.hidden || S.scanJob || iFortid()) return;
    henter = true;
    let noe = false;
    try {
      if (await fraHistorien(synlige()) && window.nabeHjem) window.nabeHjem.oppdater();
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
        const har = FORLOP.get(nk) || {};
        if (har.dato === idag || Date.now() - (har.t || 0) < 600000) continue;
        const r = await api('/api/schedule/detail', {address: k.ip, objid: ur.objid, kalendere: u.kalendere, uke: ur.weekly || []});
        const skift = r.status === 'done' && r.forlop && r.forlop[0] ? r.forlop[0].skift : [];
        // One that did not answer is asked again in a while, not tomorrow
        FORLOP.set(nk, {dato: r.status === 'done' && !(r.ulest || []).length ? idag : '', t: Date.now(), skift});
        noe = true;
      }
    } catch { /* historikk og program er tillegg, kortet står fint uten */ } finally { henter = false; }
    if (noe && window.nabeHjem) window.nabeHjem.oppdater();
  }
  setInterval(() => { if (!document.hidden) hentBakgrunn(); }, 3000);

  /* ------------------------------------------------------------- pendling */
  // Samme regel som ellers i NABE (/api/pendling), på det siste sammenhengende stykket av trenden.
  const PEND = perAdr(new Map()); // "ip|objid" -> {sjekket, dom, periode, sykluser, spenn}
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
      return `<span class="pd-rad"><em>${T('Pendler', 'Hunting')}</em> ${esc(h.n.toLowerCase())}, ${T('periode', 'period')} ${spenn(Math.round(p.periode))}, ${Math.round(p.sykluser)} ${T('svingninger siste', 'swings in the last')} ${spenn(Math.round(p.spenn))}</span>`;
    }).join('');
  }

  /* -------------------------------------------------- utekompenseringskurven */
  // On the controller itself (ip), or else on any of them; `blant` keeps it to the devices of one plant.
  function utetemp(ip, uten, blant) {
    const sk = window.nabeSkjema;
    let annen = null;
    for (const d of S.devices) {
      const pkt = S.cache[d.address];
      if (!pkt || erTvilling(d) || (blant && !blant.has(d.address))) continue;
      for (const s of sk.systemeneI(pkt, d.object_name)) {
        for (const c of s.komp) {
          const t = c.art === 'temp' && c.sted === 'ute' && !(uten && c.pkt.pv && uten.has(c.pkt.pv.objid)) ? tall(c.pkt.pv) : null;
          if (t === null || t < -60 || t > 60) continue;
          if (d.address === ip) return t;
          if (annen === null) annen = t;
        }
      }
    }
    return annen;
  }
  // Kurve og ukeprogram ligger sammenfoldet til man ber om dem, ellers fyller to kort hele skjermen.
  let detaljer = !!loadPrefs().hjemDetaljer;
  document.addEventListener('click', (e) => {
    if (!(e.target.closest && e.target.closest('[data-detaljer]'))) return;
    detaljer = !detaljer;
    savePrefs({hjemDetaljer: detaljer});
    stokk();
  });

  function kurve(k) {
    if (!detaljer || !window.nabeKurve) return '';
    const id = norm(k.id);
    return window.nabeKurve.forSystem(k.ip, (navn) => norm(navn).includes(id));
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
      return `<tr data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}"><th scope="row"><button type="button" class="sm-apne" data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}" data-key="${esc(k.key)}">${esc(k.id)}</button><small>${esc(k.navn || '')}</small></th>${celler}<td class="sm-ord">${egen ? T('skiller seg ut', 'stands out') : ''}</td></tr>`;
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
      stokk();
      return;
    }
    const a = e.target.closest && e.target.closest('.sm-apne');
    if (a && window.nabeSkjema) window.nabeSkjema.aapneKort({dataset: {ip: a.dataset.ip, fane: a.dataset.fane, key: a.dataset.key}}, {dor: a});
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
    if (!detaljer) return avvik ? `<span class="pd-rad"><em>${esc(avvik)}</em>, ${esc(tekst)}</span>` : '';
    return `<span class="db-rot" title="${esc(ur.name || '')}"><svg viewBox="0 0 1440 14" preserveAspectRatio="none" role="img" aria-label="${esc(T('Ukeprogrammet', 'The schedule') + ' ' + tekst)}"><g class="db-felt">${felt}</g><line class="db-bunn" x1="0" x2="1440" y1="10" y2="10"/><line class="db-naa" x1="${naa}" x2="${naa}" y1="0" y2="14"/></svg><small>${esc(tekst)}, ${esc(T('nå', 'now'))} ${klokke(d.getTime())}${avvik ? `, <em>${esc(avvik)}</em>` : ''}</small></span>`;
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
    if (leser || document.hidden || S.scanJob || iFortid()) return;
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
          if (v === null || v === undefined || iFortid()) continue;
          const p = punkter.find((x) => x.objid === o);
          if (p) { p.value = v; p._t = Date.now(); }
          noter(ip, o, v);
          noe = true;
        }
      }
      if (noe && window.nabeHjem) window.nabeHjem.oppdater();
    } catch { /* en trend er aldri verdt en feilmelding */ } finally { leser = false; }
  }
  setInterval(takt, TAKT_MS);
  // Den første runden skal ikke vente ti sekunder på at anlegget er lest.
  setInterval(() => { if (!TREND.size) takt(); }, 2500);

  /* --------------------------------------------------------------- romveggen */
  const tall = (p) => (p && typeof p.value === 'number' ? p.value : null);
  /* Every room of the plant once, with what is known of it: a room that two air handling units serve stands under both, and is
     still one room. */
  const pst = (p) => { const v = tall(p); return v === null ? null : Math.max(0, Math.min(100, v)); };
  const paa = (p) => !!p && (p.value === 'active' || p.value === true || p.value === 1);
  const rom = enGang(() => {
    const sk = window.nabeSkjema;
    if (!sk) return [];
    const alle = new Map();
    for (const d of S.devices) {
      const pkt = S.cache[d.address];
      if (!pkt || erTvilling(d)) continue;
      for (const s of sk.systemeneI(pkt, d.object_name)) {
        for (const r of s.romData.values()) {
          const {t, sp} = window.nabeTolk.romTall(r), luft = pst(r.luft), co2 = tall(r.co2), mengde = window.nabeTolk.romMengde(r), varme = pst(r.varme), spj = window.nabeTolk.romSpjeld(r);
          if (t === null && luft === null && !spj && co2 === null && mengde === null && !r.bevegelse && !r.lys && !r.persienne && varme === null && !r.kjol) continue;
          const hus = window.nabeTolk.husAv(r.sys), key = `${hus}|${r.rom}`, x = alle.get(key);
          const ny = {syser: [`${d.address}|${r.sys}`], stille: !!window.nabeKontakt && window.nabeKontakt.borte(d.address), ip: d.address, enhet: enhNavn(d) || d.address, sys: r.sys, hus, rom: r.rom, navn: window.nabeTolk.romKalt(r) || null, t, sp, luft, mengde, co2, varme, spj, folk: window.nabeTolk.romFolk(r), vindu: window.nabeTolk.romVindu(r),
            // More than one zone in a room is still one room: the light is on when one of them is.
            lys: r.lysene ? r.lysene.some((q) => (/percent|%/.test(String(q.units || q.unit || '')) ? tall(q) > 1 : paa(q))) : null, persienne: pst(r.persienne), kjol: pst(r.kjol), haand: sk.romHaand(r).length, alarmO: sk.romAlarm(r).map((p) => `${d.address}|${p.objid}`)};
          if (!x) alle.set(key, ny); else { x.syser.push(ny.syser[0]); x.haand += ny.haand; x.alarmO.push(...ny.alarmO); }
          if (x) for (const [n, v] of Object.entries(ny)) if (x[n] === null || x[n] === undefined) x[n] = v;
        }
      }
    }
    for (const r of alle.values()) r.alarm = new Set(r.alarmO).size;
    for (const r of alle.values()) r.avvik = window.nabeTolk.romAvvik(r.t, r.sp);
    return [...alle.values()].sort((a, b) => NORSK.compare(a.hus, b.hus) || NORSK.compare(a.rom, b.rom));
  });

  /* The rooms, under the building. Two kinds of plants, one list: where the rooms hang on the controller there is a temperature and
     a damper, and where the room control is on a bus of its own (KNX) there is the light, the motion, the blinds and the valve too.
     Only the columns this plant has something in are there. */
  let romUtvalg = '';
  const ROMVALG = [
    ['avvik', () => T('Avvik', 'Off target'), (r) => r.avvik !== 0],
    ['alarm', () => T('I alarm', 'In alarm'), (r) => r.alarm > 0],
    ['haand', () => T('I hånd', 'In hand'), (r) => r.haand > 0],
    ['folk', () => T('I bruk', 'In use'), (r) => r.folk === true],
    ['lys', () => T('Lys på', 'Light on'), (r) => r.lys === true],
    // Light on where the sensor in the same room says that nobody is there.
    ['tomlys', () => T('Lys uten folk', 'Light, nobody there'), (r) => r.lys === true && r.folk === false],
  ];
  const hel = (v) => String(Math.round(v));
  const ROMKOL = [
    ['t', () => T('Temperatur', 'Temperature'), (r) => (r.t === null ? '' : `<b class="hj-tall" style="--f:${window.nabeBygget.farge(r.t)}">${komma(r.t)}</b>`)],
    ['sp', () => T('Mål', 'Target'), (r) => { if (r.sp === null) return ''; const d = r.t === null ? 0 : r.t - r.sp; return `${komma(r.sp)}${Math.abs(d) >= .5 ? `<em${r.avvik ? ' class="ut"' : ''}>${d > 0 ? '+' : '−'}${komma(Math.abs(d))}</em>` : ''}`; }],
    ['varme', () => T('Varme', 'Heating'), (r) => (r.varme === null ? '' : `${hel(r.varme)} %`)],
    ['kjol', () => T('Kjøling', 'Cooling'), (r) => (r.kjol === null ? '' : `${hel(r.kjol)} %`)],
    ['luft', () => T('Luft', 'Air'), (r) => [r.luft !== null ? `${hel(r.luft)} %` : '', r.mengde !== null ? `${hel(r.mengde)} m³/h` : '', r.spj ? r.spj.tekst : ''].filter(Boolean).join(', ')],
    ['co2', () => 'CO2', (r) => (r.co2 === null ? '' : `${hel(r.co2)} ppm`)],
    ['folk', () => T('Bevegelse', 'Motion'), (r) => (r.folk === null ? '' : r.folk ? T('noen der', 'someone there') : `<i>${T('ingen', 'nobody')}</i>`)],
    ['lys', () => T('Lys', 'Light'), (r) => (r.lys === null ? '' : r.lys ? T('på', 'on') : `<i>${T('av', 'off')}</i>`)],
    ['persienne', () => T('Persienner', 'Blinds'), (r) => (r.persienne === null ? '' : r.persienne < 3 ? `<i>${T('oppe', 'up')}</i>` : r.persienne > 97 ? T('nede', 'down') : `${hel(r.persienne)} % ${T('nede', 'down')}`)],
  ];
  function romvegg(sok, lukket, ips, visning, bare) {
    let alle = bare ? rom().filter(bare) : rom();
    if (ips) alle = alle.filter((r) => ips.has(r.ip));
    if (sok) alle = alle.filter((r) => `${r.rom} ${r.navn || ''} ${r.enhet} ${r.ip}`.toLowerCase().includes(sok));
    if (!alle.length) return '';
    const utvalg = ROMVALG.map(([k, navn, f]) => [k, navn(), alle.filter(f).length]).filter(([, , n]) => n && n < alle.length);
    if (romUtvalg && !utvalg.some(([k]) => k === romUtvalg)) romUtvalg = '';
    const l = romUtvalg ? alle.filter(ROMVALG.find(([k]) => k === romUtvalg)[2]) : alle;
    // By house and floor, in the order of the drawing: the top floor first.
    const nk = (r) => `${r.hus || ''}|${r.rom}`, sted = window.nabeRom.plasser(alle.map((r) => ({key: nk(r), rom: r.rom, hus: r.hus}))), grupper = new Map();
    for (const r of l) {
      const p = sted.get(nk(r)), k = `${p.hus}|${p.etg === null ? '' : p.etg}`;
      if (!grupper.has(k)) grupper.set(k, {hus: p.hus, etg: p.etg, navn: [p.hus ? `${T('Bygg', 'Building')} ${p.hus}` : '', p.etg === null ? '' : `${p.hus ? T('plan', 'floor') : T('Plan', 'Floor')} ${p.etgNavn}`].filter(Boolean).join(', '), rom: []});
      grupper.get(k).rom.push(r);
    }
    const gr = [...grupper.values()].sort((a, b) => (a.hus === '') - (b.hus === '') || NORSK.compare(a.hus, b.hus) || (b.etg ?? -99) - (a.etg ?? -99));
    const tittel = (r) => [`${T('Rom', 'Room')} ${r.rom}`, r.navn || '', r.enhet, r.t !== null ? `${komma(r.t)} °C` : '', r.sp !== null ? `${T('mål', 'target')} ${komma(r.sp)}` : '', ...(r.t !== null ? [] : [[r.luft, T('luft', 'air')], [r.varme, T('varme', 'heating')], [r.kjol, T('kjøling', 'cooling')]].map(([v, n]) => (v === null ? '' : `${n} ${hel(v)} %`))), r.avvik ? (r.avvik > 0 ? T('for varmt', 'too warm') : T('for kaldt', 'too cold')) : '', r.haand ? T('i hånd', 'in hand') : '', r.alarm ? T('i alarm', 'in alarm') : ''].filter(Boolean).join(', ');
    const flis = (r) => {
      const f = r.avvik ? window.nabeBygget.avviksfarge(r) : '', hva = r.t !== null ? komma(r.t) : r.luft !== null ? `${hel(r.luft)} %` : r.co2 !== null ? hel(r.co2) : r.mengde !== null ? hel(r.mengde) : r.varme !== null ? `${hel(r.varme)} %` : r.kjol !== null ? `${hel(r.kjol)} %` : r.folk ? T('i bruk', 'in use') : r.lys ? T('lys på', 'light on') : r.folk === false ? T('ledig', 'vacant') : r.spj ? (r.spj.apent === null ? T('ulikt', 'mixed') : r.spj.tekst) : '–';
      return `<button type="button" class="rv-flis${r.avvik ? ' avvik' : ''}${r.lys || (r.lys === null && r.folk) ? ' lys' : ''}"${f ? ` style="--f:${f};--pf:${window.nabeBygget.blekkPaa(f)}"` : ''} data-ip="${esc(r.ip)}" data-rom="${esc(r.rom)}" data-hus="${esc(r.hus)}" title="${esc(tittel(r))}" aria-label="${esc(tittel(r))}"><b>${r.avvik ? `<i aria-hidden="true">${r.avvik > 0 ? '▲' : '▼'}</i>` : ''}${hva}</b><small>${esc(r.rom)}</small>${r.alarm ? '<i class="bjelle" aria-hidden="true"></i>' : r.haand ? '<i class="hj-haand" aria-hidden="true">H</i>' : ''}</button>`;
    };
    const kol = ROMKOL.filter(([k]) => alle.some((r) => (k === 'luft' ? r.luft !== null || r.mengde !== null || r.spj : r[k] !== null && r[k] !== undefined)));
    const kropp = visning === 'liste'
      ? `<table class="rl-tab"><thead><tr><th class="rl-rom">${T('Rom', 'Room')}</th>${kol.map(([k, n]) => `<th class="k-${k}">${esc(n())}</th>`).join('')}</tr></thead>${gr.map((g) => `<tbody>${gr.length > 1 || g.navn ? `<tr class="rl-plan"><th colspan="${kol.length + 1}">${esc(g.navn || T('Andre rom', 'Other rooms'))}<small>${g.rom.length}</small></th></tr>` : ''}${
          g.rom.map((r) => `<tr class="rl-rad${r.avvik ? ' avvik' : ''}" data-ip="${esc(r.ip)}" data-rom="${esc(r.rom)}" data-hus="${esc(r.hus)}"><th class="rl-rom" scope="row"><button type="button">${window.nabeBygget.rute(r)}<b>${esc(r.rom)}</b>${r.navn ? `<span class="rl-navn">${esc(r.navn)}</span>` : ''}${r.alarm ? '<i class="bjelle" aria-hidden="true"></i>' : ''}${r.haand ? '<i class="hj-haand" aria-hidden="true">H</i>' : ''}</button></th>${kol.map(([k, , f]) => `<td class="k-${k}">${f(r)}</td>`).join('')}</tr>`).join('')}</tbody>`).join('')}</table>`
      : `<div class="rv-plan">${gr.map((g) => `${gr.length > 1 ? `<h4>${esc(g.navn || T('Andre rom', 'Other rooms'))}</h4>` : ''}<div class="rv-vegg">${g.rom.map(flis).join('')}</div>`).join('')}</div>`;
    const velg = utvalg.length && !lukket ? `<span class="hj-veksle rl-valg" role="group" aria-label="${esc(T('Utvalg av rom', 'Selection of rooms'))}"><button type="button" data-romvalg="" aria-pressed="${!romUtvalg}">${T('Alle', 'All')} ${alle.length}</button>${utvalg.map(([k, n, ant]) => `<button type="button" data-romvalg="${k}" aria-pressed="${romUtvalg === k}">${esc(n)} ${ant}</button>`).join('')}</span>` : '';
    return `<div class="hj-gruppe hj-rom${lukket ? ' lukket' : ''}"><div class="hj-ghode"><button type="button" class="hj-gt" data-grupper="rom" aria-expanded="${!lukket}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3"/></svg><span>${T('Rom', 'Rooms')}</span><small>${alle.length}</small></button>${velg}</div>${lukket ? '' : kropp}</div>`;
  }

  document.addEventListener('click', async (e) => {
    const v = e.target.closest && e.target.closest('[data-romvalg]');
    if (v) { romUtvalg = v.dataset.romvalg; window.nabeHjem.oppdater(); return; }
    const f = e.target.closest && e.target.closest('.rv-flis, .rl-rad, .hj-chip[data-rom]');
    if (!f || !window.nabeSkjema) return;
    const {ip, rom: navn, hus} = f.dataset;
    await window.nabeSkjema.aapneKort({dataset: {ip, fane: 'rom'}}, {dor: f, finn: () => [...document.querySelectorAll('.hj-chip[data-rom], .rv-flis, .rl-rad')].find((x) => x.dataset.ip === ip && x.dataset.rom === navn && x.dataset.hus === hus)});
    window.nabeSkjema.aapneRom(navn, hus);
  });

  /* -------------------------------------------------------------- overgangen */
  // The circuits of a controller share a tab, so the tab does not say which of them it was. The key does.
  const paaSiden = (ip, fane, key, hva = '.hj-kort,.hj-rad') => () => {
    const k = [...document.querySelectorAll(`#pointsWrap :is(${hva})[data-ip="${CSS.escape(ip)}"][data-fane="${CSS.escape(fane)}"]${key ? `[data-key="${CSS.escape(key)}"]` : ''}`)].find((e) => e.getClientRects().length);
    if (k) { const r = k.getBoundingClientRect(); if (r.bottom < 90 || r.top > innerHeight - 60) k.scrollIntoView({block: 'center'}); }
    return k;
  };
  if (window.nabeSkjema && window.nabeVei) {
    const aapne = window.nabeSkjema.aapneKort;
    /* `o.dor` is where on the screen it was pressed, when that is not the element itself; `o.finn` finds the same place on the way out. */
    window.nabeSkjema.aapneKort = function (el, o = {}) {
      const slag = el && el.classList && ['hj-kort', 'hj-rad', 'hj-chip'].find((k) => el.classList.contains(k)), {ip, fane, key} = el.dataset;
      // A page that has to be read first cannot be seen through the door: then there is only the wait for it.
      if ((!o.dor && !slag) || !S.cache[ip]) return aapne.call(this, el);
      return window.nabeVei.inn(o.dor || el, () => aapne.call(this, el), {lys: o.lys, hjorne: o.hjorne, ip, finn: o.finn || paaSiden(ip, fane, key, slag === 'hj-chip' ? '.hj-chip' : undefined)});
    };
  }
  const tilbake = (bytt) => window.nabeVei.tilbake(bytt);

  window.nabeModerne = {get detaljer() { return detaljer; }, trend, pendling, kurve, utetemp, sosken, sammen, visFram, visPeker, dagsband, romvegg, tilbake, takt, rom, dode, serier: TREND, historikk: HIST, loggFor};
})();
