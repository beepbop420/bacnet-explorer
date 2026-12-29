/* NABE - the plant as it was.

   What the devices have said is kept while the program is open (nabe_historie.py). This turns all of it back: the drawing, the table,
   the front page and the list of devices stand as they stood then, for every one of them is drawn from the same points. The points are
   given the values of that moment, and what they say now is laid aside until somebody goes back to it.

   A value nobody had read is not known, and is drawn as a line. Nothing is read, written or kept as long as the past is on the screen.

   NABE walks along the line himself, and under it stands what happened, the way the words stand under a film. */
'use strict';

(function tid() {
  const X = {t: null, H: null, kontakt: null, aapen: false, a: 0, b: 0, hel: true, hendelser: [], spill: 0, hentet: 0, drar: false, gikk: 0};
  const FOER = new Map();                                                    // a point -> what it says now, and what it was given
  const naa = () => Date.now() / 1000, klem = (a, x, b) => Math.max(a, Math.min(b, x));
  const el = (s) => linje.querySelector(s);
  const KORTEST = 120, LUFT = 4;                                             // the closest look is two minutes. LUFT: seconds from now that is now
  const lyttere = new Set();

  /* ------------------------------------------------------------ what was kept */
  function pakkUt(buf) {
    const n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    let tot = 0; for (const e of Object.values(h.enheter)) for (const k of ['p', 'f']) for (const x of e[k]) tot += x[1];
    const H = {fra: h.fra, til: h.til, t: new Float64Array(buf, 4 + n, tot), v: new Float64Array(buf, 4 + n + 8 * tot, tot), enheter: new Map()}; let i = 0;
    for (const [adr, e] of Object.entries(h.enheter)) {
      const ut = {p: new Map(), f: new Map()};
      for (const k of ['p', 'f']) for (const [o, antall, gjelder, ord] of e[k]) { ut[k].set(o, {a: i, b: i + antall, gjelder, ord: ord || null, i: -1}); i += antall; }
      H.enheter.set(adr, ut);
    }
    return H;
  }
  // Where in a series `t` is: the last change that had come by then, or -1. The next question is most often about the same place.
  function plassen(s, t) {
    const T_ = X.H.t; if (t > s.gjelder) return -1;
    if (s.i >= s.a && T_[s.i] <= t && (s.i + 1 >= s.b || T_[s.i + 1] > t)) return s.i;
    let a = s.a, b = s.b; while (a < b) { const m = (a + b) >> 1; if (T_[m] <= t) a = m + 1; else b = m; }
    return (s.i = a - 1) >= s.a ? s.i : (s.i = -1);
  }
  function verdien(s, t) { const i = s ? plassen(s, t) : -1; if (i < 0) return null; const v = X.H.v[i]; return Number.isNaN(v) ? null : s.ord ? s.ord[v] : v; }
  const FLAGG = ['in-alarm', 'fault', 'overridden', 'out-of-service'], INGEN = [];
  const flaggene = (s, t) => { const n = s ? verdien(s, t) : 0; return n ? FLAGG.filter((_, i) => n & (1 << i)) : INGEN; };
  async function hent() {
    if (X.henter) return X.henter;
    X.henter = (async () => {
      const [b, k, w] = await Promise.all([fetch('/api/historie?min=1440', {cache: 'no-store'}).then((r) => r.arrayBuffer()), fetch('/api/kontakt/historie?min=1440', {cache: 'no-store'}).then((r) => r.json()).catch(() => null), skrevet('')]);
      X.H = pakkUt(b); X.kontakt = k && k.status === 'done' ? k : null; X.hentet = Date.now(); X.byte = b.byteLength; X.hendelser = hendelserI(X.H, w);
    })();
    try { await X.henter; } finally { X.henter = null; }
  }

  /* ------------------------------------------------------------ what happened
     Everything that goes from one state to another, and whoever changed a set point. What goes back and forth all the time is a clock or
     somebody walking about, and is not news. */
  const RANG = {alarm: 0, haand: 1, skrev: 1, over: 2, auto: 2, slapp: 2, drift: 3, settpunkt: 4, tilstand: 5};
  // What was written from here. It is part of what happened: the answer from the plant comes after it.
  const skrevet = (ip) => fetch(`/api/historie/skrevet?min=1440&adr=${encodeURIComponent(ip)}`, {cache: 'no-store'}).then((r) => r.json()).then((r) => r.skrevet || []).catch(() => []);
  function slaget(p) {
    if (p._tidslag !== undefined) return p._tidslag;
    const K = window.nabeTolk, x = K.tolkPunkt(p), al = K.alarmVed(p); let s = null;
    if (al) s = {al};
    else if (/^(schedule|calendar|trend|file|program|notification)/.test(p.type || '') || ['bevegelse', 'lys', 'lux', 'vindu', 'persienne'].includes(x.art)) s = null;
    else if (/^(binary|multi)/.test(p.type || '')) s = ['vifte', 'pumpe'].includes(x.art) ? {drift: 1} : {tilstand: 1};
    else if (/^sp|settpunkt/i.test(x.rolle || '') && p.writable) s = {settpunkt: 1};
    Object.defineProperty(p, '_tidslag', {value: s, configurable: true, writable: true, enumerable: false}); return s;
  }
  const staar = (al, v) => (al[0] === '>' ? typeof v === 'number' && v > +al.slice(1) : v === al);
  function hendelserI(H, skrev = []) {
    const ut = [], mine_ = [];
    for (const w of skrev) { const p = (S.cache[w.adr] || []).find((q) => q.objid === w.o); if (p) mine_.push({t: w.t, ip: w.adr, p, v: loggVerdi(p, w.v), slag: w.slag === 'write' ? 'skrev' : 'slapp', selv: w.slag === 'auto-release'}); }
    for (const [ip, e] of H.enheter) {
      const pkt = S.cache[ip], d = S.devices.find((x) => x.address === ip); if (!pkt || (d && erTvilling(d))) continue;
      for (const p of pkt) {
        const f = e.f.get(p.objid);
        if (f) for (let i = f.a + 1; i < f.b; i++) {
          const n = H.v[i], m = H.v[i - 1]; if (Number.isNaN(n) || Number.isNaN(m)) continue;
          if ((n ^ m) & 4) ut.push({t: H.t[i], ip, p, slag: n & 4 ? 'haand' : 'auto'});
          if ((n ^ m) & 1 && !slaget(p)?.al && !(window.nabeFlagg && window.nabeFlagg.mistro(ip))) ut.push({t: H.t[i], ip, p, slag: n & 1 ? 'alarm' : 'over'});
        }
        const s = e.p.get(p.objid); if (!s || s.b - s.a < 2) continue;
        const k = slaget(p); if (!k || (!k.al && s.b - s.a > 40) || (k.settpunkt && s.b - s.a > 8)) continue;
        for (let i = s.a + 1; i < s.b; i++) {
          const n = H.v[i], m = H.v[i - 1]; if (Number.isNaN(n) || Number.isNaN(m)) continue;
          const v = s.ord ? s.ord[n] : n, u = s.ord ? s.ord[m] : m;
          if (k.al) { const er = staar(k.al, v), var_ = staar(k.al, u); if (er !== var_) ut.push({t: H.t[i], ip, p, v, slag: er ? 'alarm' : 'over'}); }
          else ut.push({t: H.t[i], ip, p, v, u, slag: k.drift ? 'drift' : k.settpunkt ? 'settpunkt' : 'tilstand'});
        }
      }
    }
    // A sum alarm that comes with what it sums up is the same thing said twice.
    const enkelt = ut.filter((h) => h.slag === 'alarm' && window.nabeTolk.sumTrinn(h.p) < 0);
    // Nor is the change that a write brought about anything more than the write.
    for (const w of mine_) for (const slag of ['settpunkt', 'tilstand', 'drift', 'haand', 'auto']) { const i = ut.findIndex((h) => h.p === w.p && h.slag === slag && h.t > w.t - 3 && h.t < w.t + 240 && !mine_.some((q) => q !== w && q.p === w.p && q.t > w.t && q.t < h.t)); if (i >= 0) ut.splice(i, 1); }
    ut.push(...mine_);
    return ut.filter((h) => !(['alarm', 'over'].includes(h.slag) && window.nabeTolk.sumTrinn(h.p) >= 0 && enkelt.some((q) => q.ip === h.ip && Math.abs(q.t - h.t) < 60))).sort((a, b) => a.t - b.t);
  }
  // What is on the screen is what it is about: one device when one is open, and the whole of the plant from the front page.
  const mine = () => { const ip = S.activeDev && S.activeDev.address; return ip ? X.hendelser.filter((h) => h.ip === ip) : X.hendelser; };
  const navnet = (p) => { const s = String(p.description || '').replace(/^SD[0-9A-Z]{2}\s+/, '').trim() || (typeof sagtOm === 'function' ? sagtOm(p) : '') || p.name || p.objid; return s; };
  // «Drift tilluftsvifte» that goes off is a supply fan that stopped.
  const DRIFT = /^(driftssignal|driftsmelding|driftstatus|drift|status|run(ning)?)\s+(?=\p{L})|\s*[,-]?\s*(i drift|drift|driftssignal|status|running|run)$/giu;
  /* What happened last on one device, and since when that is known. Of what goes on and off the newest is told, and once: it is one thing that does so. */
  async function siste(ip, maks) {
    let H = X.H, l; if (X.t !== null && H) l = X.hendelser.filter((h) => h.ip === ip && h.t <= X.t);
    else { const [b, w] = await Promise.all([fetch(`/api/historie?min=1440&adr=${encodeURIComponent(ip)}`, {cache: 'no-store'}).then((r) => r.arrayBuffer()), skrevet(ip)]); H = pakkUt(b); l = hendelserI(H, w); }
    const e = H.enheter.get(ip), sett = new Set(), ut = []; let fra = Infinity; if (e) for (const s of e.p.values()) fra = Math.min(fra, H.t[s.a]);
    for (let i = l.length - 1; i >= 0 && ut.length < maks; i--) { const h = l[i]; if (sett.has(h.p.objid)) continue; sett.add(h.p.objid); if (h.slag === 'alarm' && hasFlag(h.p, 'in-alarm')) continue; ut.push({t: h.t, tekst: ordene(h), o: h.p.objid, slag: h.slag}); }
    return {fra: Number.isFinite(fra) ? fra : null, liste: ut};
  }
  // The system goes without saying where there is only one.
  const ENE = new WeakMap();
  function eneste(ip) { const l = S.cache[ip]; if (!l || !window.nabeSkjema) return false; if (!ENE.has(l)) ENE.set(l, new Set(l.map((p) => window.nabeTolk.tolkPunkt(p).sys).filter(Boolean)).size < 2); return ENE.get(l); }
  function ordene(h) {
    const K = window.nabeTolk, x = K.tolkPunkt(h.p), her = S.activeDev && S.activeDev.address === h.ip, sted = her && eneste(h.ip) ? '' : x.sys || (her ? '' : navnPaaEnhet(h.ip)), kode = x.kode && x.kode !== x.rom ? x.kode : '';
    let hvem = h.slag === 'alarm' || h.slag === 'over' ? K.alarmNavn(h.p) : navnet(h.p); if (h.slag === 'drift') hvem = hvem.replace(DRIFT, '').trim() || hvem; hvem = hvem.charAt(0).toUpperCase() + hvem.slice(1);
    const paa = [kode && !hvem.includes(kode) ? kode : '', sted && !hvem.includes(sted) ? sted : ''].filter(Boolean).join(', '), n = paa ? `${hvem} (${paa})` : hvem;
    const sagt = (v) => K.verdi({...h.p, value: v, status: [], reliability: null});
    if (h.slag === 'alarm') return n;
    if (h.slag === 'over') return T(`${n} gikk over`, `${n} cleared`);
    if (h.slag === 'skrev') return T(`${n} satt til ${sagt(h.v)} herfra`, `${n} set to ${sagt(h.v)} from here`);
    if (h.slag === 'slapp') return h.selv ? T(`${n} sluppet av NABE`, `${n} released by NABE`) : T(`${n} sluppet herfra`, `${n} released from here`);
    if (h.slag === 'haand') return T(`${n} ble satt i hånd`, `${n} was put in hand`);
    if (h.slag === 'auto') return T(`${n} gikk tilbake til auto`, `${n} went back to auto`);
    if (h.slag === 'drift' && (h.v === 'active' || h.v === 'inactive')) return h.v === 'active' ? T(`${n} startet`, `${n} started`) : T(`${n} stoppet`, `${n} stopped`);
    if (h.slag === 'settpunkt') return T(`${n} fra ${sagt(h.u)} til ${sagt(h.v)}`, `${n} from ${sagt(h.u)} to ${sagt(h.v)}`);
    return `${n}: ${sagt(h.v)}`;
  }

  /* ------------------------------------------------------------ the points, given what they were */
  function giEnhet(ip, pkt, t) {
    const e = X.H.enheter.get(ip);
    for (const p of pkt) {
      if (!p || !p.objid) continue;
      let f = FOER.get(p);
      if (!f) FOER.set(p, f = {value: p.value, status: p.status, unread: p.unread, reliability: p.reliability});
      // Somebody put a newer value in it meanwhile: that is what it says now.
      else if (p.value !== f.gitt) { f.value = p.value; f.unread = p.unread; }
      p.value = f.gitt = e ? verdien(e.p.get(p.objid), t) : null; delete p.unread;
      if (p.reliability) p.reliability = null;
      const s = flaggene(e && e.f.get(p.objid), t); p.status = f.flagg = s.length ? s : INGEN;
    }
  }
  function giAlle(t) {
    for (const ip of Object.keys(S.cache)) giEnhet(ip, S.cache[ip], t);
    for (const w of S.watch) { const p = (S.cache[w.ip] || []).find((x) => x.objid === w.objid); if (!p) continue; if (!('_naa' in w)) Object.defineProperty(w, '_naa', {value: w.value, configurable: true, writable: true, enumerable: false}); w.value = p.value; }
    if (window.nabeKontakt) window.nabeKontakt.fortid(kontaktVed(t));
  }
  function giTilbake() {
    for (const [p, f] of FOER) { if (p.value === f.gitt) p.value = f.value; if (p.status === f.flagg) p.status = f.status; if (f.unread !== undefined) p.unread = f.unread; if (f.reliability !== undefined) p.reliability = f.reliability; }
    FOER.clear(); for (const w of S.watch) if ('_naa' in w) { w.value = w._naa; delete w._naa; }
    if (window.nabeKontakt) window.nabeKontakt.fortid(null);
  }
  // Who answered then, a minute at a time.
  function kontaktVed(t) {
    const K = X.kontakt, ut = {}; if (!K) return ut; const i = K.n - 1 - Math.floor((K.slutt - t) / 60);
    for (const [adr, s] of Object.entries(K.enheter)) {
      const c = s[klem(0, i, s.length - 1)], h = {1: 'ok', 2: 'ustabil', 3: 'borte'}[c]; if (!h) { ut[adr] = {s: 'ukjent', da: 1}; continue; }
      let j = klem(0, i, s.length - 1); while (j > 0 && s[j - 1] === c) j--;
      ut[adr] = {s: h, siden: K.slutt - (K.n - 1 - j) * 60, sist: t, da: 1};
    }
    return ut;
  }

  /* ------------------------------------------------------------ drawn again
     What is looked at follows the hand. All that stands around it is drawn a few times a second, and once more when the hand rests. */
  let tungt = 0, sist = 0, ramme = 0;
  function lett() {
    if (document.body.classList.contains('har-popup')) return;
    if (document.body.classList.contains('viser-skjema')) window.nabeSkjema.oppdater(); else if (S.points.length) updateValueCells(S.points.map((p) => p.objid), true);
  }
  function alt() {
    sist = performance.now(); clearTimeout(tungt); tungt = 0;
    const popup = document.body.classList.contains('har-popup') || (window.nabePopupAapen && window.nabePopupAapen());
    if (popup) { window.__verdiStale = true; window.__hjemStale = true; if (X.drar || X.spill) { clearTimeout(tungt); tungt = setTimeout(alt, 300); return; } }
    else { renderPoints(); if (window.nabeHjem) window.nabeHjem.oppdater(); }
    renderDevices(); renderCtx(); renderWatch();
    if (S.activeDev) renderInspector();
    for (const f of lyttere) { try { f(X.t); } catch { /* one that listens badly does not stop the others */ } }
  }
  function tegnAnlegget() {
    if (performance.now() - sist > 110) alt(); else { lett(); clearTimeout(tungt); tungt = setTimeout(alt, 130); }
  }

  /* ------------------------------------------------------------ to a moment, and back to now */
  let oensket = null;
  const hvor = () => (ramme && oensket !== null ? oensket : X.t === null ? naa() : X.t);       // also between two frames, or three quick presses are one
  function til(t) {
    if (t === null || t >= naa() - LUFT) return tilNaa();
    if (!X.H) { aapne(t); return; }
    t = Math.max(X.H.fra, t); X.gikk = X.t === null ? -1 : Math.sign(t - X.t) || X.gikk; oensket = t;
    if (!ramme) ramme = requestAnimationFrame(() => {
      ramme = 0; if (oensket === null) return; const foerste = X.t === null; X.t = oensket;
      if (foerste) { document.body.classList.add('fortid'); if (S.live) document.body.classList.add('fortid-live'); stempel(); }
      giAlle(X.t); tegnAnlegget(); merk();
      if (foerste && typeof nabeSier === 'function') nabeSier(T('Nå går jeg bakover. Ingenting leses eller skrives så lenge.', 'I am walking backwards now. Nothing is read or written meanwhile.'), null, 'fortid');
    });
  }
  function tilNaa() {
    oensket = null; if (ramme) { cancelAnimationFrame(ramme); ramme = 0; } stopp();
    if (X.t === null) { merk(); return; }
    X.t = null; X.gikk = 1; giTilbake(); document.body.classList.remove('fortid', 'fortid-live'); alt(); merk();
    if (window.nabeFolg) window.nabeFolg.hent();                             // all that has happened meanwhile
    if (S.live && typeof pollTick === 'function') pollTick();
  }

  /* ------------------------------------------------------------ the line */
  const linje = document.createElement('section'); linje.id = 'tidLinje'; linje.className = 'spo'; linje.hidden = true;
  const PIL = '<svg class="strek" viewBox="0 0 24 24" aria-hidden="true"><path class="spo-gaa" d="M8 5.500v13l10.500-6.500z"/><path class="spo-staa" d="M8.500 5.500v13M15.500 5.500v13"/></svg>';
  function bygg() {
    if (linje.isConnected) return;
    linje.innerHTML = `<button type="button" class="btn-icon spo-spill">${PIL}</button>
      <div class="spo-naar"><b></b><span></span></div>
      <div class="spo-bane" tabindex="0" role="slider"><svg class="spo-tegn" aria-hidden="true"></svg><div class="spo-merker"></div><div class="spo-her" aria-hidden="true"><i></i><span class="spo-nabe"></span></div></div>
      <div class="spo-ut"><span class="hj-veksle spo-spenn"></span><button type="button" class="btn spo-naa"></button><button type="button" class="btn-icon spo-lukk">${strek('lukk')}</button></div>
      <div class="spo-tekst" aria-live="off"></div>`;
    document.querySelector('footer.statusbar').before(linje);
    const g = document.querySelector('.brand-mark svg.nabe'), n = el('.spo-nabe'); if (g) { const k = g.cloneNode(true); k.setAttribute('width', 30); k.setAttribute('height', 30); n.append(k); if (typeof nabeSpeil === 'function') nabeSpeil(n); }
    el('.spo-spill').onclick = () => (X.spill ? stopp() : spill()); el('.spo-naa').onclick = () => tilNaa(); el('.spo-lukk').onclick = lukk;
    el('.spo-spenn').onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) vindu(b.dataset.s === 'alt' ? null : naa() - +b.dataset.s, naa()); };
    el('.spo-tekst').onclick = (e) => { const b = e.target.closest('[data-h]'); if (b) gaaTil(X.vist[+b.dataset.h]); };
    el('.spo-merker').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { stopp(); til(+b.dataset.t); } };
    hand(el('.spo-bane')); new ResizeObserver(() => { if (X.aapen) tegnLinje(); }).observe(el('.spo-bane'));
  }
  function hand(bane) {
    const ved = (e) => { const r = bane.getBoundingClientRect(); return X.a + klem(0, (e.clientX - r.left) / r.width, 1) * (X.b - X.a); }; let kant = 0;
    const flytt = (e) => { X.peker = e.clientX; til(ved(e)); };
    // Held against the edge, the line moves on by itself.
    const skyv = () => { kant = 0; if (!X.drar) return; const r = bane.getBoundingClientRect(), d = X.peker < r.left + 18 ? -1 : X.peker > r.right - 18 ? 1 : 0, s = X.b - X.a; if (d && (d < 0 ? X.a > X.H.fra : X.b < naa())) { const f = d * s * .012; settVindu(X.a + f, X.b + f); til(ved({clientX: X.peker})); } kant = requestAnimationFrame(skyv); };
    bane.addEventListener('pointerdown', (e) => { if (e.button || !X.H || e.target.closest('button')) return; stopp(); X.drar = true; bane.setPointerCapture(e.pointerId); bane.classList.add('drar'); flytt(e); if (!kant) kant = requestAnimationFrame(skyv); });
    bane.addEventListener('pointermove', (e) => { if (X.drar) flytt(e); });
    const slipp = () => { X.drar = false; bane.classList.remove('drar'); merk(); }; bane.addEventListener('pointerup', slipp); bane.addEventListener('pointercancel', slipp);
    bane.addEventListener('wheel', (e) => {
      if (!X.H) return; e.preventDefault(); const r = bane.getBoundingClientRect(), u = klem(0, (e.clientX - r.left) / r.width, 1), s = X.b - X.a, hele = naa() - X.H.fra;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { const f = e.deltaX / r.width * s; settVindu(X.a + f, X.b + f); return; }
      const n = klem(Math.min(KORTEST, hele), s * Math.exp(klem(-60, e.deltaY, 60) / 260), hele), m = X.a + u * s; settVindu(m - u * n, m + (1 - u) * n);
    }, {passive: false});
    bane.addEventListener('dblclick', () => vindu(null, naa()));
    bane.addEventListener('keydown', (e) => {
      const t = hvor(), s = e.shiftKey ? 600 : 60, k = e.key; if (!X.H) return;
      if (k === 'ArrowLeft') vis(t - s); else if (k === 'ArrowRight') vis(t + s); else if (k === 'Home') vis(X.H.fra); else if (k === 'End') tilNaa();
      else if (k === 'PageUp' || k === 'PageDown') neste(k === 'PageUp' ? -1 : 1); else if (k === ' ' || k === 'Enter') { if (X.spill) stopp(); else spill(); } else return;
      e.preventDefault(); e.stopPropagation();
    });
  }
  // The next thing that happened, to the one side or the other.
  function neste(vei) { const t = hvor(), l = mine().filter((h) => RANG[h.slag] < 4), h = vei < 0 ? l.filter((x) => x.t < t - .5).pop() : l.find((x) => x.t > t + .5); if (h) vis(h.t); else if (vei > 0) tilNaa(); }
  // To a moment that may lie outside what is seen of the line: then the line moves there first.
  function vis(t) { stopp(); if (t < X.a || t > X.b) { const s = X.b - X.a; vindu(t - s / 2, t + s / 2); } til(t); }

  function settVindu(a, b) {
    const n = naa(), fra = X.H ? X.H.fra : n - 3600, s = Math.min(b - a, n - fra);
    if (b > n) { b = n; a = b - s; } if (a < fra) { a = fra; b = a + s; }
    X.a = a; X.b = b; X.hel = a <= fra + 1 && b >= n - 2; tegnLinje();
  }
  let glir = 0;
  function vindu(a, b) {
    const n = naa(); if (a === null) { a = X.H.fra; b = n; } const s = b - a; if (b > n) { b = n; a = b - s; } if (a < X.H.fra) { a = X.H.fra; b = Math.min(n, a + s); }
    cancelAnimationFrame(glir); if (bevegelseAv()) { settVindu(a, b); return; }
    const a0 = X.a, b0 = X.b, t0 = performance.now(), f = (t) => { const u = klem(0, (t - t0) / 420, 1), e = 1 - Math.pow(1 - u, 4); settVindu(a0 + (a - a0) * e, b0 + (b - b0) * e); if (u < 1) glir = requestAnimationFrame(f); };
    glir = requestAnimationFrame(f);
  }

  /* The line itself: how much went on and off, minute by minute, where nobody looked, and what came in alarm. */
  const STEG = [60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600];
  function tegnLinje() {
    const bane = el('.spo-bane'), B = Math.round(bane.clientWidth), HO = 52, G = 38, s = X.b - X.a; if (!B || !X.H || s <= 0) return;
    const x = (t) => (t - X.a) / s * B, l = mine(), N = Math.max(24, Math.round(B / 7)), hoy = new Float32Array(N), merker = [];
    for (const h of l) { if (h.t < X.a || h.t > X.b) continue; if (h.slag === 'alarm' || h.slag === 'haand' || h.slag === 'skrev') merker.push(h); else hoy[Math.min(N - 1, Math.floor((h.t - X.a) / s * N))] += h.slag === 'tilstand' ? .6 : 1; }
    let ut = `<line class="spo-grunn" x1="0" x2="${B}" y1="${G}" y2="${G}"/>`, st = '';
    const topp = Math.max(4, ...hoy); for (let i = 0; i < N; i++) if (hoy[i]) st += `M${((i + .5) * B / N).toFixed(1)} ${G - 2}v${(-3 - Math.sqrt(hoy[i] / topp) * 15).toFixed(1)}`;
    for (const [a, b] of hullene()) { const p = Math.max(0, x(a)), q = Math.min(B, x(b)); if (q - p > 1) ut += `<rect class="spo-hull" x="${p.toFixed(1)}" y="${G - 15}" width="${(q - p).toFixed(1)}" height="15"><title>${esc(T('Ingen leste anlegget da', 'Nobody read the plant then'))}</title></rect>`; }
    if (st) ut += `<path class="spo-uro" d="${st}"/>`;
    // The hours as the clock has them, with room between the words.
    const steg = STEG.find((q) => q / s * B > 86) || 43200, off = new Date().getTimezoneOffset() * 60;
    for (let t = Math.ceil((X.a - off) / steg) * steg + off; t < X.b; t += steg) { const X0 = x(t); if (X0 < 16 || X0 > B - 16) continue; ut += `<line class="spo-hakk" x1="${X0.toFixed(1)}" x2="${X0.toFixed(1)}" y1="${G}" y2="${G + 4}"/><text x="${X0.toFixed(1)}" y="${HO + 1}">${window.nabeTolk.klokka(t * 1000)}</text>`; }
    const svg = el('.spo-tegn'); svg.setAttribute('viewBox', `0 0 ${B} ${HO + 4}`); svg.style.height = `${HO + 4}px`; svg.innerHTML = `<defs><pattern id="spoSkra" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6"/></pattern></defs>${ut}`;
    // Those that came close to one another are one mark, and say how many they are.
    const grupper = []; for (const h of merker) { const X0 = x(h.t), g = grupper[grupper.length - 1]; if (g && X0 - g.x < 20) { g.l.push(h); if (RANG[h.slag] < RANG[g.l[0].slag]) g.alarm = true; } else grupper.push({x: X0, l: [h], alarm: h.slag === 'alarm'}); }
    el('.spo-merker').innerHTML = grupper.map((g) => { const al = g.l.some((h) => h.slag === 'alarm'), tekst = g.l.slice(0, 8).map((h) => `${window.nabeTolk.klokka(h.t * 1000)} ${ordene(h)}`).join('\n') + (g.l.length > 8 ? `\n+ ${g.l.length - 8}` : '');
      return `<button type="button" style="left:${g.x.toFixed(1)}px" data-t="${g.l[0].t + .01}" title="${esc(tekst)}" aria-label="${esc(tekst)}">${al ? '<i class="bjelle"></i>' : g.l.some((h) => h.slag === 'skrev') ? strek('penn') : HAAND}${g.l.length > 1 ? `<b>${g.l.length}</b>` : ''}</button>`; }).join('');
    spennValg(); merk();
  }
  const HAAND = '<svg class="strek" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 12.500V6.200a1.600 1.600 0 0 1 3.200 0V11m0-5.800a1.600 1.600 0 0 1 3.200 0V11m0-4a1.600 1.600 0 0 1 3.200 0v7.500c0 3.500-2.200 5.800-5.600 5.800-2.600 0-4-1-5.400-3.200L4 13.300a1.500 1.500 0 0 1 2.500-1.700L8 13.500"/></svg>';
  // Where nobody read: taken from a few points of each device, for a device is read all at once.
  function hullene() {
    if (X.H.hull) return X.H.hull;
    const biter = [], v = X.H.v, t = X.H.t;
    for (const e of X.H.enheter.values()) { let n = 0; for (const s of e.p.values()) { if (n++ > 5) break; let fra = null; for (let i = s.a; i < s.b; i++) { if (Number.isNaN(v[i])) { if (fra !== null) biter.push([fra, t[i]]); fra = null; } else if (fra === null) fra = t[i]; } if (fra !== null) biter.push([fra, s.gjelder]); } }
    biter.sort((a, b) => a[0] - b[0]); const ut = []; let til = X.H.fra;
    for (const [a, b] of biter) { if (a > til + 60) ut.push([til, a]); til = Math.max(til, b); }
    if (naa() > til + 60) ut.push([til, naa()]);
    return (X.H.hull = ut);
  }
  function spennValg() {
    const kjent = naa() - X.H.fra, l = [[3600, T('1 time', '1 hour')], [21600, T('6 timer', '6 hours')]].filter(([s]) => kjent > s * 1.15), k = el('.spo-spenn'), s = X.b - X.a;
    const h = l.length ? [...l, ['alt', T('Alt', 'All')]].map(([n, o]) => `<button type="button" data-s="${n}" aria-pressed="${n === 'alt' ? X.hel : !X.hel && Math.abs(s - n) < 30 && X.b > naa() - 60}">${o}</button>`).join('') : '';
    if (k.dataset.h !== h) { k.innerHTML = h; k.dataset.h = h; } k.hidden = !h;
  }

  /* ------------------------------------------------------------ where he is, and what he sees */
  const siden = (s) => { const m = Math.round(s / 60); return s < 60 ? T('for et øyeblikk siden', 'a moment ago') : m < 60 ? T(`for ${m} ${m === 1 ? 'minutt' : 'minutter'} siden`, `${m} ${m === 1 ? 'minute' : 'minutes'} ago`) : T(`for ${Math.floor(m / 60)} t ${m % 60} min siden`, `${Math.floor(m / 60)} h ${m % 60} min ago`); };
  const naarTekst = (t) => new Date(t * 1000).toLocaleTimeString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO', {hour: '2-digit', minute: '2-digit', second: '2-digit'});
  let hvilT = 0;
  function merk() {
    if (!X.aapen || !linje.isConnected) return;
    const t = X.t === null ? naa() : X.t, da = X.t !== null, bane = el('.spo-bane'), her = el('.spo-her'), u = klem(0, (t - X.a) / (X.b - X.a || 1), 1);
    her.style.transform = `translateX(${(u * bane.clientWidth).toFixed(1)}px)`; linje.classList.toggle('da', da); her.dataset.vei = da && X.gikk ? (X.gikk < 0 ? 'bak' : 'fram') : ''; clearTimeout(hvilT); hvilT = setTimeout(() => { her.dataset.vei = da ? 'ser' : ''; }, 420);
    const b = el('.spo-naar b'), s = el('.spo-naar span'); b.textContent = da ? naarTekst(t) : T('Nå', 'Now'); s.textContent = da ? siden(naa() - t) : X.H ? (naa() - X.H.fra < 90 ? T('husker fra nå av', 'remembers from now on') : T(`husker fra ${window.nabeTolk.klokka(X.H.fra * 1000)}`, `remembers from ${window.nabeTolk.klokka(X.H.fra * 1000)}`)) : T('Henter', 'Fetching');
    el('.spo-naa').textContent = T('Tilbake til nå', 'Back to now'); el('.spo-naa').hidden = !da;
    bane.setAttribute('aria-label', T('Tid', 'Time')); bane.setAttribute('aria-valuemin', String(Math.round(X.a))); bane.setAttribute('aria-valuemax', String(Math.round(X.b))); bane.setAttribute('aria-valuenow', String(Math.round(t))); bane.setAttribute('aria-valuetext', `${b.textContent}, ${s.textContent}`);
    const sp = el('.spo-spill'); sp.setAttribute('aria-label', X.spill ? T('Stans', 'Stop') : T('Spill av', 'Play')); sp.title = sp.getAttribute('aria-label'); linje.classList.toggle('spiller', !!X.spill); el('.spo-lukk').setAttribute('aria-label', T('Lukk tidslinja', 'Close the time line')); el('.spo-lukk').title = el('.spo-lukk').getAttribute('aria-label');
    undertekst(t, da); if (da) { const q = document.getElementById('tidStempel'); if (q) stempelTall(q, t); }
  }
  /* The words under the film: the last things that happened, the newest first. A press goes to where it is in the plant. */
  function undertekst(t, da) {
    const l = mine(), k = el('.spo-tekst'), ut = [], bredde = k.clientWidth; let i = l.length; while (i > 0 && l[i - 1].t > t + .5) i--;
    // What came with one and the same reading is told with what matters most first, for which of it came first is not known.
    const foer = []; for (const h of l.slice(Math.max(0, i - 60), i).reverse()) { if (t - h.t > Math.max(1800, (X.b - X.a) / 3)) break; const g = foer[foer.length - 1]; if (g && g[0].t - h.t < 3) g.push(h); else foer.push([h]); }
    for (const h of foer.flatMap((g) => g.sort((a, b) => RANG[a.slag] - RANG[b.slag] || b.t - a.t))) { if (ut.length >= (bredde > 1000 ? 4 : bredde > 620 ? 3 : 2)) break; if (!ut.some((q) => q.p === h.p)) ut.push(h); }
    X.vist = ut;
    const her = X.H && naa() - X.H.fra > 1 ? hullene().some(([a, b]) => da && t > a && t < b) : false;
    const h = her ? `<span class="spo-tom">${esc(T('Ingen leste anlegget da. Det som ikke ble lest, står som en strek.', 'Nobody read the plant then. What was not read stands as a line.'))}</span>`
      : ut.length ? ut.map((q, n) => `<button type="button" data-h="${n}" class="${q.slag === 'alarm' ? 'alarm' : ''}${da && t - q.t < 45 ? ' ny' : ''}"><time>${window.nabeTolk.klokka(q.t * 1000)}</time>${q.slag === 'alarm' ? '<i class="bjelle" aria-hidden="true"></i>' : ''}<span>${esc(ordene(q))}</span></button>`).join('')
      : `<span class="spo-tom">${esc(da ? T('Ingenting slo av eller på før dette.', 'Nothing went on or off before this.') : l.length ? T('Ingenting har slått av eller på den siste tiden. Dra NABE bakover for å se hvordan det var.', 'Nothing has gone on or off lately. Pull NABE backwards to see how it was.') : T('Dra NABE bakover, så ser du anlegget slik det var.', 'Pull NABE backwards, and you see the plant as it was.'))}</span>`;
    if (k.dataset.h !== h) { k.dataset.h = h; if (typeof morfInn === 'function') morfInn(k, h); else k.innerHTML = h; }
  }
  // To the point it was about, with the time standing where it stands.
  function gaaTil(h) { if (!h) return; stopp(); if (typeof gaaTilPunkt === 'function') gaaTilPunkt(h.ip, h.p.objid); }

  /* ------------------------------------------------------------ played through: what is seen of the line, in half a minute */
  function spill() {
    if (!X.H) return; if (X.t === null || X.t > X.b - (X.b - X.a) * .02) til(X.a);
    const fart = (X.b - X.a) / 30; let foer = performance.now(), t = X.t === null ? X.a : X.t;
    const f = (n) => { t += (n - foer) / 1000 * fart; foer = n; if (!X.aapen || t >= Math.min(X.b, naa() - LUFT)) { stopp(); if (X.b > naa() - 60) tilNaa(); return; } til(t); X.spill = requestAnimationFrame(f); };
    X.spill = requestAnimationFrame(f); merk();
  }
  /* How it came about: the minute before, up to the moment itself, the way a goal is shown once more. */
  async function reprise(t) {
    await aapne(); if (!X.H) return; t = Math.max(X.H.fra, t); vindu(t - 480, t + 240);
    if (bevegelseAv()) { til(t); return; }
    const fra = Math.max(X.H.fra, t - 80), t0 = performance.now(), MS = 6500; til(fra);
    const f = (n) => { const u = (n - t0 - 500) / MS; if (!X.aapen) { stopp(); return; } if (u >= 1) { X.spill = 0; til(t + 1); merk(); return; } if (u > 0) til(fra + (t + 1 - fra) * u); X.spill = requestAnimationFrame(f); };
    X.spill = requestAnimationFrame(f); merk();
  }
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-tid]'); if (!b) return; e.preventDefault(); e.stopPropagation(); reprise(+b.dataset.tid); }, true);
  // «siden 14:31» is a way back to it, as far back as anything is kept.
  const dor = (t, tekst) => (t && naa() - t < 86000 && tekst ? `<span class="tid-dor" data-tid="${(+t).toFixed(1)}" title="${esc(T('Se hvordan det skjedde', 'See how it happened'))}">${esc(tekst)}</span>` : esc(tekst || ''));
  function stopp() { if (!X.spill) return; cancelAnimationFrame(X.spill); X.spill = 0; merk(); }

  /* ------------------------------------------------------------ the date in the corner
     An old camera burnt the date into the picture. It is how one saw, years after, that this was then. */
  const SEG = {0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg'};
  const LEDD = {a: 'M1.500 0h5', b: 'M7.500 1v5', c: 'M7.500 8v5', d: 'M1.500 14h5', e: 'M.500 8v5', f: 'M.500 1v5', g: 'M1.500 7h5'};
  function stempel() {
    if (document.getElementById('tidStempel')) return; const p = document.querySelector('.pane-main'); if (!p) return;
    const e = document.createElement('div'); e.id = 'tidStempel'; e.setAttribute('aria-hidden', 'true'); p.append(e);
  }
  function stempelTall(e, t) {
    const d = new Date(t * 1000), z = (n) => String(n).padStart(2, '0'), s = `${z(d.getDate())} ${z(d.getMonth() + 1)}  ${z(d.getHours())}:${z(d.getMinutes())}`; if (e.dataset.s === s) return; e.dataset.s = s;
    let x = 0, ut = ''; for (const c of s) { if (c === ' ') { x += 6; continue; } if (c === ':') { ut += `<path d="M${x + 1.500} 4.500v.010M${x + 1.500} 9.500v.010"/>`; x += 5.500; continue; } ut += `<g transform="translate(${x})">${[...SEG[c]].map((q) => `<path d="${LEDD[q]}"/>`).join('')}</g>`; x += 12; }
    e.innerHTML = `<svg viewBox="-1.500 -1.500 ${x} 17" height="17" width="${x}">${ut}</svg>`;
  }

  /* ------------------------------------------------------------ opened and closed */
  async function aapne(t) {
    bygg(); const foerste = !X.aapen; X.aapen = true; document.body.classList.add('tid-aapen'); linje.hidden = false; knappTekst(); if (foerste) merk();
    try { if (foerste || Date.now() - X.hentet > 15000) await hent(); } catch { toast(T('Fikk ikke hentet det som har vært. Prøv igjen.', 'Could not fetch what has been. Try again.'), true); return; }
    if (!X.aapen) return;
    if (foerste) { const n = naa(); settVindu(Math.max(X.H.fra, n - 3600), n); }
    if (typeof t === 'number') { if (t < X.a || t > X.b) { const s = X.b - X.a; settVindu(t - s / 2, t + s / 2); } til(t); } else tegnLinje();
  }
  // From the map, which has a line of its own for who answered: the same time, for all of the plant.
  function fraKart(t) { if (t === null) { X.venter = null; if (X.avKart) lukk(); else tilNaa(); return; } if (!X.aapen) X.avKart = true; if (X.H) { til(t); return; } X.venter = t; if (!X.henter) aapne().then(() => { if (X.venter && X.H) til(X.venter); X.venter = null; }); }
  function lukk() { if (!X.aapen) return; tilNaa(); X.aapen = X.avKart = false; document.body.classList.remove('tid-aapen'); linje.hidden = true; X.H = null; knappTekst(); const k = $('sbTid'); if (k) k.focus({preventScroll: true}); }
  // A little later than the page itself: everything the line stands on is in place by then.
  const knapp = document.createElement('button'); knapp.type = 'button'; knapp.id = 'sbTid'; knapp.className = 'sb-item sb-tid'; knapp.hidden = true;
  const KLOKKE = '<svg class="strek" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.600 9.500A8 8 0 1 1 4 12.500M4.200 4.500v5h5M12 8v4.500l3 1.800"/></svg>';
  function knappTekst() { knapp.innerHTML = `${KLOKKE}<span>${T('Spol tilbake', 'Rewind')}</span>`; knapp.title = T('Se anlegget slik det var (T)', 'See the plant as it was (T)'); knapp.setAttribute('aria-expanded', String(X.aapen)); knapp.hidden = !(S.devices.length && Object.keys(S.cache).length); }
  knapp.onclick = () => (X.aapen ? lukk() : aapne());
  { const etter_ = document.querySelector('.sb-live'); if (etter_) etter_.after(knapp); }
  etter('renderDevices', () => { if (knapp.hidden === !!(S.devices.length && Object.keys(S.cache).length) || !knapp.firstChild) knappTekst(); if (X.aapen && !S.devices.length) lukk(); });
  if (typeof settSprak === 'function') etter('settSprak', () => { knappTekst(); if (X.aapen) tegnLinje(); });

  // The line goes on to the right as long as it stands there, and what has come since is fetched.
  setInterval(() => {
    if (!X.aapen || document.hidden || !X.H || X.drar || X.spill) return;
    if (X.b > naa() - 90 && X.t === null) { const s = X.hel ? naa() - X.H.fra : X.b - X.a; settVindu(naa() - s, naa()); }
    if (Date.now() - X.hentet > (X.byte > 3e6 ? 180000 : 20000)) hent().then(() => { if (!X.aapen) return; if (X.t !== null) giAlle(X.t); tegnLinje(); }).catch(() => { /* the next one tries again */ });
  }, 5000);

  /* ------------------------------------------------------------ nothing is done in the past
     A device that is read to the end while the past is on the screen is given the past as well. Whatever leaves this view, a report, a
     file, NABO, begins with going back to now. */
  etter('cachePoints', (_r, ip, pkt) => { if (X.t !== null && X.H) giEnhet(ip, pkt, X.t); });
  etter('fyllVerdier', () => { if (X.t !== null && X.H && S.activeDev) { giEnhet(S.activeDev.address, S.points, X.t); lett(); } });
  etter('selectDevice', () => { if (X.aapen) requestAnimationFrame(() => { if (X.aapen && X.H) tegnLinje(); }); });
  for (const f of ['runScan', 'aapneNabo', 'aapneBog', 'openSchedules', 'startEdeCompare', 'visSnapshotrapport', 'diagApne', 'kjorCmd', 'startRediger', 'startInlineSkriv']) if (typeof window[f] === 'function') foer(f, () => { if (X.t !== null) tilNaa(); });
  document.addEventListener('click', (e) => { if (X.t !== null && e.isTrusted !== false && e.target.closest && e.target.closest('#toolsPop .menu-item, #expPop .menu-item, #naboHus, #bogHus, .hj-igjen, .dev-rescan, #scanBtn, #pollBtn, .sb-live')) { tilNaa(); if (S.live && e.target.closest('#pollBtn, .sb-live')) { e.preventDefault(); e.stopPropagation(); } } }, true);
  document.addEventListener('keydown', (e) => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((window.nabePopupAapen && window.nabePopupAapen()) || (window.nabeKart && window.nabeKart.aapent())) return;
    if (e.key.toLowerCase() === 't' && !e.shiftKey && !knapp.hidden) { e.preventDefault(); if (X.aapen) lukk(); else { aapne(); requestAnimationFrame(() => el('.spo-bane').focus({preventScroll: true})); } }
    else if (e.key === 'Escape' && X.t !== null) { e.preventDefault(); e.stopPropagation(); tilNaa(); }
  }, true);

  /* Since when something had stood in alarm, as seen from then. */
  function sidenDa(ip, o) {
    const e = X.H && X.H.enheter.get(ip), s = e && e.p.get(o), f = e && e.f.get(o); if (!s || X.t === null) return null;
    const i = plassen(s, X.t), j = f ? plassen(f, X.t) : -1, p = (S.cache[ip] || []).find((x) => x.objid === o), al = p && window.nabeTolk.alarmVed(p), k = al ? i : j, r = al ? s : f; if (!r || k <= r.a) return null;
    return {siden: X.H.t[k] * 1000, etter: null, ganger: 1, kom: null};
  }
  // What a point has been between two moments, for whoever draws a curve of it.
  function serie(ip, o, fra, til_) {
    const e = X.H && X.H.enheter.get(ip), s = e && e.p.get(o); if (!s) return []; const ut = [];
    for (let i = s.a; i < s.b; i++) if (X.H.t[i] >= fra && X.H.t[i] <= til_ && !Number.isNaN(X.H.v[i])) ut.push([X.H.t[i] * 1000, s.ord ? s.ord[X.H.v[i]] : X.H.v[i]]);
    return ut;
  }
  window.nabeTid = {aapne, lukk, til, tilNaa, fraKart, reprise, dor, siste, siden: sidenDa, serie, klokka: () => (X.t === null ? '' : window.nabeTolk.klokka(X.t * 1000)), sidenTekst: () => (X.t === null ? '' : siden(naa() - X.t)), lytt: (f) => { lyttere.add(f); return () => lyttere.delete(f); }, get t() { return X.t; }, get aapen() { return X.aapen; }, get gaar() { return X.drar || !!X.spill; }, tilstand: X};
  knappTekst();
})();
