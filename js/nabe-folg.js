/* NABE - the whole plant, kept true.

   Every device is read when the plant is opened. After that only the one on the screen was, and the front page, the list of
   devices and the street went on saying what the others had said in the beginning: a pump that failed five minutes later was not
   there. Now the server goes round and reads again what those pages stand on (nabe_folg.py). This tells it what that is, and puts
   what has changed where it belongs.

   It is asked for as long as the window is seen. Behind the others the round goes four times as slowly, so that what happens meanwhile is
   known when somebody comes back (nabe-tid.js), and at its full pace where somebody has asked to be told. A phone that asks keeps the
   round going on its own. */
'use strict';

(function folg() {
  const HVER = 4000, MAKS = 1500;
  const F = {nr: 0, liste: '', runde: 0, lest: {}, alarm: {}, hendelser: {}};
  const sendt = new Map(), mis = new Map(), lestAv = new Map(), lyttere = new Set(), tomme = new Set();         // tomme: nothing on them to follow
  let gaar = false, ropte = 0;
  const iBakgrunnen = () => { try { return loadPrefs().folgSkjult !== false; } catch { return true; } };

  /* ------------------------------------------------------------ what a device is followed by
     All that is drawn of it, what a room and a meter are known by, and whatever can stand in alarm. The alarms first: a device with
     thousands of points is cut, and it is not those that are to go. */
  function punktene(d, pkt) {
    // A bus coupler is left to its controller, and is read when somebody looks at it.
    if (window.nabeKlemmer && window.nabeKlemmer.er(pkt)) return [];
    const ut = new Set(), M = window.nabeMaaler, ta = (p) => { if (p && p.objid && !/^(schedule|calendar|trend)/.test(p.type || '')) ut.add(p); };
    for (const p of pkt) if (window.nabeTolk.erAlarmpunkt(p) || (p.status || []).includes('in-alarm') || hasFlag(p, 'overridden')) ta(p);
    for (const s of window.nabeSkjema.systemeneI(pkt, d.object_name)) {
      for (const k of s.komp) for (const [r, p] of Object.entries(k.pkt)) if (r !== 'annet') [p].flat().forEach(ta);
      for (const r of s.romData.values()) { Object.values(r).forEach((p) => { if (p && typeof p === 'object' && !Array.isArray(p)) ta(p); }); for (const l of [r.beveg, r.lysene, r.vendere, r.spjeld, r.mengder, r.vindu]) (l || []).forEach(ta); }
    }
    for (const m of M ? M.avEnhet(d) : []) [...Object.values(m.r), ...(m.volter || []), ...(m.amper || [])].forEach(ta);
    if (M) M.verdier(pkt).forEach(ta);
    return [...ut].slice(0, MAKS);
  }
  /* And what somebody has looked at, or pinned: from then on it has a past too. */
  const SETT = perAdr(new Map()), nyeSett = new Set();
  function sett_(d, pkt, fulgt) {
    if (window.nabeKlemmer && window.nabeKlemmer.er(pkt)) return [];
    const h = new Set(SETT.get(d.address) || []), har = new Set(fulgt); for (const w of S.watch) if (w.ip === d.address) h.add(w.objid);
    return pkt.filter((p) => h.has(p.objid) && !har.has(p) && !/^(schedule|calendar|trend|file|program|notification|device)/.test(p.type || '')).slice(-200);
  }
  const huskSett = (ip, o) => { const h = SETT.get(ip) || SETT.set(ip, new Set()).get(ip); if (h.has(o)) return; h.add(o); nyeSett.add(ip); };
  etter('selectPoint', (_r, o) => { if (o && S.activeDev) huskSett(S.activeDev.address, o); });
  etter('togglePin', (_r, o) => { if (o && S.activeDev) huskSett(S.activeDev.address, o); });
  const gruppen = (d) => (typeof simNavn === 'function' && simNavn()) || (window.nabeKontakt ? window.nabeKontakt.stedNavn(window.nabeKontakt.stedAv(d)) : '');
  function pakke(d, pkt) {
    const tvilling = erTvilling(d), tegnet = tvilling ? [] : punktene(d, pkt), l = [...sett_(d, pkt, tegnet), ...tegnet], alarm = {}, verdi = {}, flagg = {}, ord = {}, stille = {}, mistro = !!window.nabeFlagg && window.nabeFlagg.mistro(d.address); tomme[l.length ? 'delete' : 'add'](d.address);
    for (const p of l) {
      const v = tvilling ? null : window.nabeTolk.alarmVed(p); if (v) alarm[p.objid] = v;
      // A flag that says nothing: what is flagged for being switched on is not in alarm for the phone either.
      const q = window.nabeTolk.stilleRegel(p, mistro); if (q) stille[p.objid] = q;
      if (!p.unread && p.value !== null && p.value !== undefined) verdi[p.objid] = p.value;
      if ((p.status || []).length) flagg[p.objid] = p.status;
      ord[p.objid] = {name: p.name, description: p.description || '', type: p.type, unit_symbol: p.unit_symbol || '', ...(p.state_text ? {state_text: p.state_text} : {}), ...(p.writable ? {writable: true} : {}), ...Object.fromEntries(['_rom', '_fab', 'fnavn', 'sagt', 'alarmkode', 'tekst0'].filter((k) => p[k]).map((k) => [k, p[k]]))};
    }
    const summer = Object.fromEntries(l.map((p) => [p.objid, window.nabeTolk.sumTrinn(p)]).filter(([, i]) => i >= 0));
    return {summer, adr: d.address, navn: navnPaaEnhet(d), gruppe: gruppen(d), instans: typeof d.device_instance === 'number' ? d.device_instance : null, alder: Math.max(0, (Date.now() - (lestAv.get(d.address) || Date.now())) / 1000), punkter: l.map((p) => p.objid), ord, alarm, stille, mistro, tvilling, verdi, flagg};
  }
  async function send() {
    // A machine that answers on two buses is followed on the one of them, and on the other only where somebody has looked.
    const enheter = S.devices.filter((d) => d.address && (!erTvilling(d) || SETT.has(d.address) || S.watch.some((w) => w.ip === d.address))), alle = enheter.map((d) => d.address), liste = alle.join();
    // Told of again when it has been read again, and when it turns out that it flags whatever is switched on: that can be seen first when all of them are read.
    const mistro = (d) => !!window.nabeFlagg && window.nabeFlagg.mistro(d.address);
    const nye = enheter.filter((d) => S.cache[d.address] && (sendt.get(d.address) !== S.cache[d.address] || mis.get(d.address) !== mistro(d) || nyeSett.has(d.address))).map((d) => [d, S.cache[d.address]]);
    if (!nye.length && liste === F.liste) return;
    // A few at a time: a large plant is many names, and the window is to be answered in between.
    do {
      const del = nye.splice(0, 4), r = await api('/api/folg/sett', {enheter: del.map(([d, pkt]) => pakke(d, pkt)), alle});
      if (r.status !== 'done') return;
      F.liste = liste; for (const [d, pkt] of del) { sendt.set(d.address, pkt); mis.set(d.address, mistro(d)); nyeSett.delete(d.address); }
    } while (nye.length);
    for (const a of [...sendt.keys()]) if (!alle.includes(a)) sendt.delete(a);
  }

  /* ------------------------------------------------------------ what has changed */
  const INDEKS = new WeakMap();
  const punktet = (ip, o) => { const pkt = S.cache[ip]; if (!pkt) return null; let h = INDEKS.get(pkt); if (!h || h.n !== pkt.length) INDEKS.set(pkt, h = {n: pkt.length, m: new Map(pkt.map((p) => [p.objid, p]))}); return h.m.get(o) || null; };
  const medFlagg = (p, f, paa) => { const har = (p.status || []).includes(f); if (har === paa) return false; p.status = paa ? [...(p.status || []), f] : p.status.filter((x) => x !== f); return true; };
  // The device on the screen says it in three places beside the drawing: over it, in the header and in the panel. A note that is being written there is left alone.
  function tegnHer(ip) {
    delete ALARM_CACHE[ip];
    renderPoints(); renderCtx();
    if (S.selected) renderInspector(); else fyllAlarmer();
  }
  function ta(r) {
    const skjev = Date.now() - r.t * 1000, her = S.activeDev && S.activeDev.address, verdier = [], nye = [], over = [], rort = new Set();         // rort: whose alarms or flags are not what they were
    F.runde = r.runde;
    for (const [ip, e] of Object.entries(r.enheter)) {
      const t = e.lest * 1000 + skjev, hjem = window.nabeHjem && window.nabeHjem.tilstand;
      if (t > (F.lest[ip] || 0)) { F.lest[ip] = t; if (hjem && S.cache[ip] && t > (hjem.lest[ip] || 0)) hjem.lest[ip] = t; }
      for (const [o, [v, f]] of Object.entries(r.verdier[ip] || {})) {
        const p = punktet(ip, o); if (!p) continue;
        // The one on the screen is read every other second. What it said there after this was read, is the newer of the two.
        if (v !== null && v !== undefined && !(p._t > t) && (p.unread || p.value !== v)) { p.value = v; delete p.unread; if (ip === her) verdier.push(o); }
        if (f) { p.status_lest = true; if (f.join() !== (p.status || []).join()) { p.status = f; rort.add(ip); } }
      }
      // What only the device's own list of events tells about.
      const naa = new Set(e.hendelser), foer = F.hendelser[ip] || new Set();
      for (const o of naa) { const p = punktet(ip, o); if (p && medFlagg(p, 'in-alarm', true)) rort.add(ip); }
      for (const o of foer) if (!naa.has(o)) { const p = punktet(ip, o); if (p && !(r.verdier[ip] || {})[o] && medFlagg(p, 'in-alarm', false)) rort.add(ip); }
      F.hendelser[ip] = naa;
      const gml = F.alarm[ip];
      if (gml) {
        for (const o of Object.keys(e.alarm)) if (!gml[o] && e.alarm[o][0]) nye.push({ip, o, p: punktet(ip, o), ganger: e.alarm[o][2]});
        for (const o of Object.keys(gml)) if (!e.alarm[o]) over.push({ip, o, p: punktet(ip, o), siden: gml[o][0]});
      }
      F.alarm[ip] = e.alarm;
    }
    for (const ip of Object.keys(F.alarm)) if (!r.enheter[ip]) { delete F.alarm[ip]; delete F.lest[ip]; delete F.hendelser[ip]; }
    F.nr = r.nr;
    if (verdier.length) updateValueCells(verdier);
    for (const x of [...nye, ...over]) rort.add(x.ip);
    if (rort.size) { renderDevices(); if (rort.has(her)) tegnHer(her); if (window.nabeHjem) window.nabeHjem.oppdater(); }
    for (const f of lyttere) { try { f({nye, over}); } catch { /* one that listens badly does not stop the others */ } }
  }

  /* ------------------------------------------------------------ in words
     NABE says it when an alarm comes, and when it is over. One that comes and goes is told of twice and then left alone. */
  const varsel = () => { try { return loadPrefs().alarmVarsel === true; } catch { return false; } };
  const hvor = (x) => { const s = x.p ? window.nabeTolk.tolkPunkt(x.p).sys : ''; return s || navnPaaEnhet(x.ip); };
  const hvaSkjer = (x) => window.nabeTolk.alarmNavn(x.p);
  const oppramsing = (l) => l.map((x, i) => (i ? (i === l.length - 1 ? T(' og ', ' and ') : ', ') : '') + x).join('');
  function si({nye, over}) {
    const l = nye.filter((x) => x.p && x.ganger < 4), steder = [...new Set(l.map(hvor))];
    if (l.length) {
      const kort = l.length === 1 ? T(`${hvaSkjer(l[0])} på ${hvor(l[0])}`, `${hvaSkjer(l[0])} on ${hvor(l[0])}`) : steder.length <= 3 ? T(`${l.length} nye alarmer på ${oppramsing(steder)}`, `${l.length} new alarms on ${oppramsing(steder)}`) : T(`${l.length} nye alarmer på ${steder.length} steder`, `${l.length} new alarms in ${steder.length} places`);
      nabeSier(l.length === 1 && l[0].ganger === 3 ? T(`${kort}, for tredje gang. Den kommer og går.`, `${kort}, for the third time. It comes and goes.`) : `${kort}.`, 'nervos', null, true);
      if (varsel() && (document.hidden || !document.hasFocus()) && window.nabeGrenser) window.nabeGrenser.utenfor(l.length === 1 ? T('Ny alarm', 'New alarm') : T(`${l.length} nye alarmer`, `${l.length} new alarms`), kort, 'nabe-alarm', l.length === 1 ? () => gaaTilPunkt(l[0].ip, l[0].o) : null);
      if (!bevegelseAv()) requestAnimationFrame(() => new Set(l.map((x) => x.ip)).forEach((ip) => document.querySelectorAll(`#devList .dev[data-ip="${CSS.escape(ip)}"] .bjelle`).forEach((b) => { b.style.transformOrigin = '50% 10%'; b.animate({rotate: ['0deg', '24deg', '-20deg', '15deg', '-10deg', '6deg', '-3deg', '0deg']}, {duration: 1400, easing: 'ease-in-out'}); })));
      return;
    }
    const f = over.filter((x) => x.p && x.siden);
    if (f.length === 1) nabeSier(T(`${hvaSkjer(f[0])} på ${hvor(f[0])} har gått over.`, `${hvaSkjer(f[0])} on ${hvor(f[0])} has cleared.`), 'kos', null, true);
    else if (f.length) nabeSier(T(`${f.length} alarmer har gått over.`, `${f.length} alarms have cleared.`), 'kos', null, true);
  }
  lyttere.add(si);
  // Told of also while the window lies behind the others. The press is what lets the browser ask.
  function settVarsel(paa) { savePrefs({alarmVarsel: paa}); if (paa && window.nabeGrenser) window.nabeGrenser.spoerOmLov(); }

  /* ------------------------------------------------------------ the round */
  async function hent() {
    // A plant that is closed is told of too, once: else the phone would go on with its alarms.
    if (gaar || S.scanJob || (!S.devices.length && !F.liste)) return;
    if (iFortid() && F.liste) { fetch(`/api/folg?etter=${F.nr}`, {cache: 'no-store'}).catch(() => { /* the next one tries again */ }); return; }      // the round goes on, and what it finds is put in when they are back
    gaar = true;
    try {
      // What is open is told also when nobody looks here: the phone may be out there, asking. Asking for ourselves is another matter.
      await send();
      if (!F.liste || !PRE.on) return;
      if (document.hidden && !varsel()) {
        if (!iBakgrunnen() || Date.now() - ropte < 50000) return;
        ropte = Date.now(); await fetch(`/api/folg?rolig=1&etter=${F.nr}`, {cache: 'no-store'}); return;           // what has changed is asked for when somebody is here to see it
      }
      const r = await (await fetch(`/api/folg?etter=${F.nr}`, {cache: 'no-store'})).json();
      if (r.status !== 'done' || iFortid()) return;
      if (r.nr < F.nr || (sendt.size && !Object.keys(r.enheter).length)) { sendt.clear(); F.liste = ''; F.nr = 0; F.alarm = {}; return; }       // the server has started again and follows nobody
      ta(r);
    } catch { /* the next one tries again */ } finally { gaar = false; }
  }
  setInterval(hent, HVER);
  (function valget() {
    const b = $('folgBtn'); if (!b) return;
    const synk = () => { const paa = iBakgrunnen(); b.classList.toggle('on', paa); b.setAttribute('aria-checked', String(paa)); $('folgState').textContent = paa ? T('på', 'on') : T('av', 'off'); };
    b.onclick = () => { savePrefs({folgSkjult: !iBakgrunnen()}); synk(); toast(iBakgrunnen() ? T('NABE følger rolig med når vinduet ligger bak', 'NABE keeps a calm watch when the window is behind') : T('NABE leser ingenting når vinduet ligger bak', 'NABE reads nothing when the window is behind')); };
    synk(); if (typeof settSprak === 'function') etter('settSprak', synk);
  })();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) hent(); });
  etter('cachePoints', (_r, ip) => { lestAv.set(ip, Date.now()); });

  /* Is it kept true now, all that is asked about? Then the page says that it is, instead of how old it is. */
  function fersk(ips) {
    if (!PRE.on || !F.runde || iFortid()) return false;
    const grense = Date.now() - Math.max(60, 3 * F.runde) * 1000, l = S.devices.filter((d) => S.cache[d.address] && !erTvilling(d) && !tomme.has(d.address) && (!ips || ips.has(d.address)) && !(window.nabeKontakt && window.nabeKontakt.borte(d.address)));
    return l.length > 0 && l.every((d) => (F.lest[d.address] || 0) > grense);
  }
  /* Since when a point has stood in alarm: {siden, etter} in milliseconds. `etter` is the last time it was looked at and did not. One that stood
     there when the plant was opened has only what the device says itself (`kom`, by its own clock), and most say nothing. */
  const siden = (ip, o) => { if (iFortid()) return window.nabeTid.siden(ip, o); const x = (F.alarm[ip] || {})[o]; return x && (x[0] || x[3]) ? {siden: x[0] ? x[0] * 1000 : null, etter: x[1] ? x[1] * 1000 : null, ganger: x[2], kom: x[3] ? x[3] * 1000 : null} : null; };
  const sidenTekst = (ip, o) => { const s = siden(ip, o); return !s ? '' : s.siden ? window.nabeTolk.sidenTekst(s.siden, s.etter) : `${T('siden', 'since')} ${window.nabeTolk.klokka(s.kom)}`; };
  // The same as a way back to it (nabe-tid.js), where it was seen to come.
  const sidenHtml = (ip, o) => { const s = siden(ip, o), t = sidenTekst(ip, o); return s && s.siden && window.nabeTid ? window.nabeTid.dor(s.siden / 1000, t) : esc(t); };
  window.nabeFolg = {punktet, fersk, siden, sidenTekst, sidenHtml, hent, ta, varsel, settVarsel, punktene, lytt: (f) => { lyttere.add(f); return () => lyttere.delete(f); }, tilstand: F};
})();
