/* NABE - the points that alarm most.

   An alarm list sorted by time puts what shouts every day next to what shouted once, and the one that shouted once is
   the one nobody has seen before. This keeps count, per plant, of how often each point has been found in alarm or
   fault, on how many different days, and shows the new and the rare first, and the ones that always shout after them.

   It only counts what NABE has seen: a point is looked at when its device is read, and between two reads
   nothing is seen. Kept in this browser, per plant, and nothing is sent anywhere. Nothing is read from the
   plant for this: it works on the status flags that have already been read. */
'use strict';

(function alarmhist() {
  const NOKKEL = 'nabe_alarmhist';
  const MAKS_PUNKT = 800, MAKS_ANLEGG = 8, MAKS_DAGER = 30;
  const KRONISK_DAGER = 3, KRONISK_ANDEL = 0.8, NY_TIMER = 24;

  const dagAv = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const lagre0 = () => { try { const x = JSON.parse(localStorage.getItem(NOKKEL)); return x && x.v === 1 && x.anlegg ? x : {v: 1, anlegg: {}}; } catch { return {v: 1, anlegg: {}}; } };
  let LAGER = lagre0();
  let lagreT = 0;
  function lagre() {
    clearTimeout(lagreT);
    lagreT = setTimeout(() => {
      const nok = Object.keys(LAGER.anlegg).sort((a, b) => (LAGER.anlegg[b].sist || 0) - (LAGER.anlegg[a].sist || 0)).slice(0, MAKS_ANLEGG);
      LAGER.anlegg = Object.fromEntries(nok.map((k) => [k, LAGER.anlegg[k]]));
      try { localStorage.setItem(NOKKEL, JSON.stringify(LAGER)); } catch { /* private window */ }
    }, 800);
  }

  const anlegg = (lager, nokkel) => (lager.anlegg[nokkel] = lager.anlegg[nokkel] || {enh: {}, pkt: {}, sist: 0});
  const legg = (liste, dag) => { if (!liste.includes(dag)) { liste.push(dag); if (liste.length > MAKS_DAGER) liste.shift(); } };

  // What the point is, in the plant's own words. Empty where it only has a tag.
  const ordene = (p) => { const n = window.nabeSkjema ? window.nabeSkjema.alarmNavn(p) : ''; return n && n !== p.name ? n : ''; };

  /* Which device the history belongs to. The first one seen on an address has the address to itself; another one that answers there later
     has a history of its own, or what somebody called known on the old one would hide an alarm on the new. */
  const eier = (a, d) => { const ip = d.address, id = d.device_instance ?? null, e = a.enh[ip]; return !e || id === null || (e.id ?? null) === null || e.id === id ? ip : ip + '#' + id; };
  const eierPaa = (a, ip) => { const d = (S.devices || []).find((x) => x.address === ip); return d ? eier(a, d) : ip; };

  /* One device read at `nu`: which of its points are in alarm or fault now. Returns how many were new. */
  function registrerEnhet(a, d, punkter, nu) {
    const dag = dagAv(nu), ip = d.address, ek = eier(a, d);
    // The first time a device is looked at, what is in alarm has been so for a while: that is where we start from, not news.
    const grunnlag = !a.enh[ek];
    const e = (a.enh[ek] = a.enh[ek] || {navn: navnPaaEnhet(d) || ip, dager: []});
    if (d.device_instance != null) e.id = d.device_instance;
    e.navn = navnPaaEnhet(d) || e.navn || ip;
    legg(e.dager, dag);
    // Alarm points without a flag were not counted before 2.70. The ones that stand the first time they are, have stood a while too.
    const uteSignal = !e.signal; e.signal = 1;
    let nye = 0;
    for (const p of punkter || []) {
      const flagg = flaggene(p), ord = (p.status || []).includes('in-alarm');
      const iAlarm = flagg.includes('in-alarm'), feil = flagg.includes('fault');
      const k = ek + '|' + p.objid;
      const x = a.pkt[k];
      if (!iAlarm && !feil) { if (x && x.naa) x.naa = false; continue; }
      if (!x) {
        a.pkt[k] = {navn: p.name || p.objid, ord: ordene(p), enhet: e.navn, ip, ek, objid: p.objid, n: 1, dager: [dag], forste: nu, sist: nu, naa: true, type: iAlarm ? 'alarm' : 'feil', kjent: false, grunnlag: grunnlag || (uteSignal && iAlarm && !ord)};
        if (!a.pkt[k].grunnlag) nye++;
        continue;
      }
      if (!x.naa) x.n++;
      x.naa = true; x.sist = nu; x.navn = p.name || x.navn; x.ord = ordene(p) || x.ord; x.enhet = e.navn; x.type = iAlarm ? 'alarm' : 'feil';
      legg(x.dager, dag);
    }
    a.sist = nu;
    // The oldest that are not in alarm now go first when it grows too large
    const nok = Object.keys(a.pkt);
    if (nok.length > MAKS_PUNKT) {
      nok.filter((k) => !a.pkt[k].naa).sort((x, y) => a.pkt[x].sist - a.pkt[y].sist).slice(0, nok.length - MAKS_PUNKT).forEach((k) => delete a.pkt[k]);
    }
    return nye;
  }

  /* chronic: in alarm on nearly every day the device has been looked at, over at least three days.
     new: appeared after the device was first looked at, seen once, within the last day. The rest are rare. */
  function klassifiser(x, enhetDager, nu = Date.now()) {
    const obs = Math.max(enhetDager ? enhetDager.length : 0, x.dager.length);
    const kronisk = x.dager.length >= KRONISK_DAGER && x.dager.length / obs >= KRONISK_ANDEL;
    const ny = !kronisk && x.n === 1 && !x.grunnlag && nu - x.forste < NY_TIMER * 3600 * 1000;
    return {kronisk, ny, sjelden: !kronisk && !ny, obs};
  }

  /* Looks at every device that has been read since last time. */
  const SETT = new Map();
  function skann(nu = Date.now()) {
    if (typeof S === 'undefined' || !S.devices || !S.devices.length || iFortid()) return;
    const nokkel = typeof asNokkel === 'function' ? asNokkel() : '';
    if (!nokkel) return;
    const a = anlegg(LAGER, nokkel);
    let endret = false;
    for (const d of S.devices) {
      const pts = S.cache[d.address], hele = S.cacheMeta[d.address] && S.cacheMeta[d.address].readAt, lest = hele && Math.max(hele, window.nabeFolg ? window.nabeFolg.tilstand.lest[d.address] || 0 : 0);
      if (!pts || !lest || erTvilling(d)) continue;
      // A device is counted once for each time it has been read, by the page or by the round that follows the plant
      if (SETT.get(d.address) === lest) continue;
      SETT.set(d.address, lest);
      registrerEnhet(a, d, pts, nu);
      endret = true;
    }
    if (endret) lagre();
  }
  setInterval(skann, 15000);
  setTimeout(skann, 4000);

  const dagerObs = (a, p) => { const e = a.enh[p.ek || p.ip]; return e ? e.dager : []; };
  /* In alarm now is only said of what has been read now: the device is read in this window, still answers, and the point still says so. */
  function staarNaa(p, kart) {
    if (!p.naa || (window.nabeKontakt && window.nabeKontakt.borte(p.ip)) || BORTE_NAA.has(p.ip)) return false;
    if (!kart.has(p.ip)) kart.set(p.ip, new Map((S.cache[p.ip] || []).map((q) => [q.objid, q])));
    const q = kart.get(p.ip).get(p.objid); return !!q && flaggene(q).some((f) => f === 'in-alarm' || f === 'fault');
  }
  function liste(nu = Date.now()) {
    const nokkel = typeof asNokkel === 'function' ? asNokkel() : '';
    const a = nokkel && LAGER.anlegg[nokkel];
    if (!a) return [];
    const kart = new Map(), her = new Map(), min = (p) => { if (!her.has(p.ip)) her.set(p.ip, eierPaa(a, p.ip)); return her.get(p.ip) === (p.ek || p.ip); };
    return Object.values(a.pkt).filter(min).map((p) => ({...p, sto: p.naa, naa: staarNaa(p, kart), ...klassifiser(p, dagerObs(a, p), nu)}));
  }
  const kronisk = (ip, objid) => {
    const nokkel = typeof asNokkel === 'function' ? asNokkel() : '';
    const a = nokkel && LAGER.anlegg[nokkel];
    const p = a && a.pkt[eierPaa(a, ip) + '|' + objid];
    return !!(p && klassifiser(p, dagerObs(a, p)).kronisk);
  };
  function sett(ip, objid, felt, verdi) {
    const nokkel = typeof asNokkel === 'function' ? asNokkel() : '';
    const a = nokkel && LAGER.anlegg[nokkel], p = a && a.pkt[eierPaa(a, ip) + '|' + objid];
    if (p) { p[felt] = verdi; lagre(); }
  }

  /* ------------------------------------------------------------------ the list */
  const lag = document.createElement('div');
  lag.id = 'alarmhistOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);

  const kl = (ms) => {
    const d = new Date(ms), i = new Date();
    const tid = d.toLocaleTimeString(SPRAAK === 'en' ? 'en-GB' : 'no', {hour: '2-digit', minute: '2-digit'});
    return dagAv(ms) === dagAv(i.getTime()) ? T(`i dag ${tid}`, `today ${tid}`)
      : d.toLocaleDateString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO', {day: 'numeric', month: 'short'}) + ' ' + tid;
  };
  /* The last fourteen days as fourteen windows: lit where it was in alarm, dark where NABE looked and it was quiet, only a frame where nobody looked. */
  function vinduer(p, obs) {
    const l = []; for (let i = 13; i >= 0; i--) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i); const k = dagAv(d.getTime()); l.push([k, d, p.dager.includes(k) ? 'paa' : obs.includes(k) ? 'av' : 'ukjent']); }
    return `<span class="ah-dager" role="img" aria-label="${esc(T(`I alarm ${p.dager.length} av ${Math.max(obs.length, p.dager.length)} dager`, `In alarm on ${p.dager.length} of ${Math.max(obs.length, p.dager.length)} days`))}">${l.map(([, d, k]) => `<i class="${k}" title="${esc(d.toLocaleDateString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO', {weekday: 'short', day: 'numeric', month: 'short'}))}${k === 'paa' ? T(', i alarm', ', in alarm') : k === 'av' ? T(', stille', ', quiet') : T(', ikke lest', ', not read')}"></i>`).join('')}</span>`;
  }
  function raadHtml(p) {
    const n = LAGER.anlegg[typeof asNokkel === 'function' ? asNokkel() : ''], obs = n ? dagerObs(n, p) : [];
    const ord = [p.naa ? `<b class="naa">${p.type === 'feil' ? T('Feil nå', 'Faulty now') : T('I alarm nå', 'In alarm now')}</b>` : p.sto ? T('Sto da den ble lest', 'Stood when it was read') : '', p.kronisk ? T('Roper ofte', 'Shouts often') : p.ny ? T('Ny', 'New') : ''].filter(Boolean).join(', ');
    return `<div class="ah-rad" data-ip="${esc(p.ip)}" data-o="${esc(p.objid)}" tabindex="0" role="button"><div class="ah-navn"><b title="${esc(p.navn)}">${esc(p.ord || p.navn)}</b><span>${esc(p.enhet)}, ${T('sett ' + p.n + (p.n === 1 ? ' gang' : ' ganger'), 'seen ' + p.n + (p.n === 1 ? ' time' : ' times'))}, ${esc(T('sist ', 'last ') + kl(p.sist))}</span></div>
      <span class="ah-ord">${ord}</span>${vinduer(p, obs)}
      <button type="button" class="btn ah-kjent" data-kjent="${p.kjent ? '0' : '1'}" title="${p.kjent ? '' : T('Skjul den herfra: den er kjent', 'Hide it from here: it is known')}">${p.kjent ? T('Angre', 'Undo') : T('Kjent', 'Known')}</button></div>`;
  }
  const tabell = (rader) => `<div class="ah-liste">${rader.map(raadHtml).join('')}</div>`;

  function tegn() {
    const alle = liste();
    const synlige = alle.filter((p) => !p.kjent);
    const nye = synlige.filter((p) => !p.kronisk).sort((a, b) => (b.ny - a.ny) || (b.naa - a.naa) || b.sist - a.sist);
    const ofte = synlige.filter((p) => p.kronisk).sort((a, b) => b.dager.length - a.dager.length || b.n - a.n);
    const kjente = alle.filter((p) => p.kjent).sort((a, b) => b.sist - a.sist);
    const del = (tittel, rader, maks) => (rader.length ? `<div class="ah-gruppe">${esc(tittel)} <em>${rader.length}</em></div>${tabell(rader.slice(0, maks))}${rader.length > maks ? `<div class="sp-meta ah-flere">${T(`og ${rader.length - maks} til`, `and ${rader.length - maks} more`)}</div>` : ''}` : '');
    const tom = !alle.length;
    lag.innerHTML = `<div class="gs-modal sp-modal ah-modal"><div class="gs-head"><span class="gd-tittel">${T('Mest alarmerende', 'Most alarming')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="sp-kropp"><div class="sp-meta">${T('De nye og sjeldne først. De som alltid roper skjuler dem ellers.', 'The new and the rare first. The ones that always shout would hide them otherwise.')}</div>
        <div class="sp-rull">${tom ? `<div class="fo-tom">${T('Ingen alarmer eller feil er sett i dette anlegget ennå. Det telles når en enhet leses.', 'No alarms or faults have been seen in this plant yet. They are counted when a device is read.')}</div>`
          : del(T('Nye og sjeldne', 'New and rare'), nye, 40) + del(T('Roper ofte', 'Shouts often'), ofte, 40) + del(T('Kjente', 'Known'), kjente, 20)}</div>
        <div class="sp-meta">${T('Telles når enheten leses på nytt. Mellom to lesninger ser NABE ingenting.', 'Counted when the device is read again. Between two reads NABE sees nothing.')}</div>
        ${tom ? '' : `<div class="op-knapper"><button type="button" class="btn" data-ah="tom">${T('Tøm historikken', 'Clear the history')}</button></div>`}</div></div>`;
  }
  lag.addEventListener('click', async (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lag.hidden = true; return; }
    const kj = e.target.closest('[data-kjent]');
    if (kj) { const tr = kj.closest('[data-ip]'); sett(tr.dataset.ip, tr.dataset.o, 'kjent', kj.dataset.kjent === '1'); tegn(); return; }
    if (e.target.closest('[data-ah="tom"]')) {
      if (!await nabeBekreft(T('Tømme alarmhistorikken for dette anlegget?', 'Clear the alarm history for this plant?'))) return;
      const nokkel = typeof asNokkel === 'function' ? asNokkel() : '';
      if (nokkel) delete LAGER.anlegg[nokkel];
      SETT.clear();
      lagre(); tegn();
      return;
    }
    const tr = e.target.closest('.ah-rad[data-ip]');
    if (tr) { lag.hidden = true; gaaTilPunkt(tr.dataset.ip, tr.dataset.o); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lag.hidden) { lag.hidden = true; e.stopPropagation(); } }, true);

  window.aapneAlarmhist = () => { skann(); tegn(); lag.hidden = false; };
  window.nabeAlarmhist = {registrerEnhet, eier, klassifiser, liste, kronisk, anlegg, dagAv, KRONISK_DAGER,
    eksport: () => (typeof asNokkel === 'function' && LAGER.anlegg[asNokkel()]) || null, tilbakestill: () => { LAGER = {v: 1, anlegg: {}}; SETT.clear(); }};
  if ($('alarmhistBtn')) $('alarmhistBtn').onclick = () => { closeMenus(); window.aapneAlarmhist(); };
})();
