/* NABE - since last visit, and the visit report.

   When a plant has been read to the end, what was read is kept on this PC:
   every point's name, value and status. The next visit is compared with it,
   and the question a service technician actually has is answered: what is
   different from last time. New alarms, alarms that are gone, overrides
   somebody left behind, setpoints somebody moved, controllers that no longer
   answer.

   The same record can be saved as a file before work starts and compared
   with afterwards, which is the backup nobody takes until the day they need
   it.

   The report is one page with everything worth telling the customer, made to
   be printed or saved as PDF from the browser's own print dialog.

   Nothing here writes to a plant. Loaded after nabe-anlegg.js. */
'use strict';

(function besok() {
  const BES = {forrige: null, naa: null, sendt: '', sendtT: 0, kilde: '', alle: false, merker: []};

  const rund = (v) => typeof v === 'number' ? (Math.abs(v) < 1 ? +v.toPrecision(4) : Math.round(v * 1000) / 1000)
    : v == null || typeof v === 'string' || typeof v === 'boolean' ? (v ?? null)
    : JSON.stringify(v).slice(0, 80);

  /* What the plant looks like now, small enough to keep. */
  function besokNaa() {
    const enheter = {}, ulest = [];
    for (const d of S.devices) {
      const pts = S.cache[d.address];
      if (!pts) { ulest.push(d.address); continue; }
      const p = {};
      // The fifth says what was not read: `v` the value, `s` the flags. No answer is not a change, and not an override that has been let go.
      for (const x of pts) p[x.objid] = [x.name || '', rund(x.value), (hasFlag(x, 'in-alarm') && !(x.status || []).includes('in-alarm') ? ['alarmpunkt', ...(x.status || [])] : (x.status || []).map((f) => (f === 'in-alarm' && !hasFlag(x, f) ? 'flagget' : f))).join(','), x.unit || '', ...(x.unread || x.status_lest !== true ? [(x.unread ? 'v' : '') + (x.status_lest !== true ? 's' : '')] : [])];
      enheter[d.address] = {n: navnPaaEnhet(d), i: d.device_instance ?? null, p};
    }
    return {t: Date.now() / 1000, key: asNokkel(), navn: asNavn(), enheter, ulest};
  }
  const harV = (g) => g[1] != null && !String(g[4] || '').includes('v'), harS = (g) => !String(g[4] || '').includes('s');
  const annen = (x, y) => x.i != null && y.i != null && x.i !== y.i;

  const endret = (a, b, alle) => {
    if (typeof a === 'number' && typeof b === 'number') {
      const d = Math.abs(a - b);
      // A setpoint is typed, so any change counts. A measurement moves by itself.
      return alle ? d > 0.5 && d > Math.abs(a) * 0.05 : d > 0.011;
    }
    return a !== b;
  };

  /* Pure: two records in, the differences out. `a` is the older one. */
  function besokDiff(a, b, alle) {
    const ut = {borte: [], nye: [], alarmNy: [], alarmBorte: [], feilNy: [], overNy: [], overBorte: [], verdi: []};
    if (!a || !b) return ut;
    const naaAdr = new Set(S.devices.map(d => d.address));
    for (const [ip, e] of Object.entries(a.enheter || {})) {
      if (!b.enheter[ip] && !(b.ulest || []).includes(ip) && (b !== BES.naa || !naaAdr.has(ip))) ut.borte.push({ip, enhet: e.n || ip});
    }
    for (const [ip, e] of Object.entries(b.enheter || {})) {
      let f = (a.enheter || {})[ip];
      // Another device has the address now. Its points are not the old ones changed.
      if (f && annen(f, e)) { ut.borte.push({ip, enhet: f.n || ip}); f = null; }
      if (!f && (a.ulest || []).includes(ip)) continue;           // it was there, and did not answer
      if (!f) { ut.nye.push({ip, enhet: e.n || ip}); continue; }
      for (const [objid, na] of Object.entries(e.p)) {
        const [navn, verdi, st, enhet] = na, g = f.p[objid];
        if (!g) continue;
        const V = harV(g) && harV(na), st2 = harS(g) && harS(na);
        const rad = {ip, enhet: e.n || ip, objid, navn: navn || objid, fra: g[1], til: verdi, u: enhet || ''};
        const foer = new Set(String(g[2] || '').split(',')), naa = new Set(String(st || '').split(','));
        // The device's own flag, or an alarm point that is on. A record from before 2.70 has no word for the latter: with the same value it stood then too.
        const iNaa = naa.has('in-alarm') || naa.has('alarmpunkt'), iFoer = foer.has('in-alarm') || foer.has('alarmpunkt') || (naa.has('alarmpunkt') && g[1] === verdi);
        if (iNaa && !iFoer && (naa.has('alarmpunkt') ? harV(g) : harS(g))) ut.alarmNy.push(rad);
        // `flagget`: the controller flags it, and nothing is wrong. Before 2.73 that was called an alarm, and it has not gone now.
        if (!iNaa && iFoer && !naa.has('flagget') && (foer.has('alarmpunkt') ? harV(na) : harS(na))) ut.alarmBorte.push(rad);
        if (st2 && naa.has('fault') && !foer.has('fault')) ut.feilNy.push(rad);
        if (st2 && naa.has('overridden') && !foer.has('overridden')) ut.overNy.push(rad);
        if (st2 && !naa.has('overridden') && foer.has('overridden')) ut.overBorte.push(rad);
        if (V && (alle || erSettpunktNavn(navn)) && endret(g[1], verdi, alle)) ut.verdi.push(rad);
      }
    }
    return ut;
  }
  /* What the comparison could not say anything about: devices read only one of the times, and points that answered only one of them. */
  function besokHull(a, b) {
    const ut = {enheter: 0, punkter: 0}; if (!a || !b) return ut;
    const naaAdr = new Set(S.devices.map((d) => d.address)), A = a.enheter || {}, B = b.enheter || {};
    for (const ip of Object.keys(A)) if (!B[ip] && ((b.ulest || []).includes(ip) || (b === BES.naa && naaAdr.has(ip)))) ut.enheter++;
    for (const [ip, e] of Object.entries(B)) {
      const f = A[ip]; if (!f) { if ((a.ulest || []).includes(ip)) ut.enheter++; continue; } if (annen(f, e)) continue;
      for (const [o, n] of Object.entries(e.p)) { const g = f.p[o]; if (g && (harV(g) !== harV(n) || (harS(g) !== harS(n) && /in-alarm|fault|overridden/.test(`${g[2]},${n[2]}`)))) ut.punkter++; }
    }
    return ut;
  }
  function hullOrd(h) {
    const d = [h.enheter && T(`${h.enheter} ${h.enheter === 1 ? 'enhet' : 'enheter'}`, `${h.enheter} ${h.enheter === 1 ? 'device' : 'devices'}`), h.punkter && T(`${h.punkter} ${h.punkter === 1 ? 'punkt' : 'punkter'}`, `${h.punkter} ${h.punkter === 1 ? 'point' : 'points'}`)].filter(Boolean);
    return d.length ? T(`${d.join(' og ')} er ikke med, for de svarte ikke begge gangene.`, `${d.join(' and ')} left out, as they did not answer both times.`) : '';
  }
  const antall = (d) => Object.values(d).reduce((n, l) => n + l.length, 0);

  const DELER = () => [
    ['alarmNy', T('Nye alarmer', 'New alarms'), 'bad'],
    ['feilNy', T('Nye feil', 'New faults'), 'bad'],
    ['borte', T('Enheter som ikke svarer lenger', 'Devices that no longer answer'), 'bad'],
    ['overNy', T('Nye overstyringer', 'New overrides'), 'warn'],
    ['verdi', BES.alle ? T('Endrede verdier', 'Changed values') : T('Endrede settpunkt', 'Changed setpoints'), ''],
    ['nye', T('Nye enheter', 'New devices'), ''],
    ['alarmBorte', T('Alarmer som er borte', 'Alarms that are gone'), 'ok'],
    ['overBorte', T('Overstyringer som er fjernet', 'Overrides that were removed'), 'ok'],
  ];

  const naar = (t) => {
    const d = new Date(t * 1000), midnatt = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
    // Days as the calendar has them: this morning is today, and last night is yesterday however few hours ago it was.
    const dager = Math.round((midnatt(new Date()) - midnatt(d)) / 86400000), kl = d.toLocaleTimeString('no', {hour: '2-digit', minute: '2-digit'});
    const dato = d.toLocaleDateString(T('no', 'en-GB'), {day: 'numeric', month: 'short', year: 'numeric'});
    return dager < 1 ? T(`i dag ${kl}`, `today ${kl}`) : dager === 1 ? T(`i går ${kl}`, `yesterday ${kl}`) : T(`${dato}, for ${dager} dager siden`, `${dato}, ${dager} days ago`);
  };
  const vis = (v, u) => v == null ? '–' : (typeof v === 'number' ? tallMed(v, u) : v === 'active' ? T('på', 'on') : v === 'inactive' ? T('av', 'off') : String(v)) + (u ? ' ' + u : '');

  /* ------------------------------------------------------------- keeping */
  async function lagre() {
    const key = asNokkel();
    if (!key || !Object.keys(S.cache).length || iFortid()) return;
    if (BES.sendt === key && Date.now() - BES.sendtT < 30 * 60000) return;
    BES.sendt = key; BES.sendtT = Date.now();
    const naa = besokNaa();
    try {
      const d = await api('/api/besok', {key, data: naa});
      if (d.status !== 'done') return;
      BES.naa = naa;
      if (!BES.kilde) BES.forrige = d.forrige || null;
      if (d.forrige) {
        const diff = besokDiff(d.forrige, naa, false);
        const n = antall(diff);
        const verst = diff.alarmNy.length + diff.feilNy.length + diff.borte.length;
        if (window.nabeStatus) window.nabeStatus.siden(n, verst);
        if (n && typeof nabeSier === 'function') {
          nabeSier(T(`Siden sist: ${n} ${n === 1 ? 'ting er' : 'ting er'} annerledes. Se «Siden sist» i menyen.`,
                     `Since last visit: ${n} ${n === 1 ? 'thing is' : 'things are'} different. See "Since last visit" in the menu.`),
                   verst ? 'nervos' : 'fornoyd', 'besok:' + key, true);
        }
      }
    } catch { BES.sendt = ''; }
  }
  if (typeof anSammenlign === 'function') etter('anSammenlign', () => { lagre(); });

  /* -------------------------------------------------------------- overlay */
  const lag = document.createElement('div');
  lag.id = 'besokOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);

  /* ---------------------------------------------------------------- merker */
  /* Navngitte øyeblikksbilder på serveren (se /api/merke). Et merke blir stående til du sletter det, til forskjell fra besøkene. */
  function merkeRad() {
    if (!BES.merker.length) return '';
    return `<div class="bs-merker" role="group" aria-label="${esc(T('Merker', 'Marks'))}"><span class="bs-merker-tittel">${T('Sammenlign med merke', 'Compare with a mark')}</span>
      ${BES.merker.map(m => `<span class="bs-merke${BES.kilde === m.navn ? ' valgt' : ''}"><button type="button" class="bs-merke-k" data-merke="${esc(m.id)}" title="${esc(naar(m.t))}, ${m.punkter} ${T('punkter', 'points')}">${esc(m.navn)}</button><button type="button" class="bs-merke-x" data-merke-slett="${esc(m.id)}" aria-label="${esc(T('Slett merket', 'Delete the mark') + ' ' + m.navn)}">✕</button></span>`).join('')}</div>`;
  }
  async function hentMerker() {
    try {
      const d = await (await fetch('/api/merke?key=' + encodeURIComponent(asNokkel()), {cache: 'no-store'})).json();
      BES.merker = d.status === 'done' ? d.merker : [];
    } catch { BES.merker = []; }
  }

  function tegn() {
    const naa = BES.naa = besokNaa();
    const f = BES.forrige;
    const diff = besokDiff(f, naa, BES.alle);
    const n = antall(diff), hull = hullOrd(besokHull(f, naa));
    const kropp = !f
      ? `<div class="gs-empty">${T('Dette er første gang NABE leser dette anlegget til ende. Neste besøk blir sammenlignet med dette.', 'This is the first time NABE has read this plant to the end. The next visit is compared with this one.')}</div>`
      : !n && hull ? `<div class="gs-empty">${T('Ingenting er annerledes i det som er lest.', 'Nothing is different in what has been read.')} ${esc(hull)}</div>`
      : !n ? `<div class="gs-empty">${T('Ingenting er annerledes. Enten er anlegget stabilt, eller så har ingen turt å røre det.', 'Nothing is different. Either the plant is stable, or nobody dared touch it.')}</div>`
      : DELER().filter(([k]) => diff[k].length).map(([k, tittel, kl]) => `
        <div class="bs-del"><div class="bs-tittel ${kl}"><span>${esc(tittel)}</span><b>${diff[k].length}</b></div>
        ${diff[k].slice(0, 80).map(r => `<button type="button" class="bs-rad" data-ip="${esc(r.ip)}" data-o="${esc(r.objid || '')}">
          <span class="bs-enhet">${esc(r.enhet)}</span><span class="bs-navn">${esc(r.navn || '')}</span>
          <span class="bs-verdi">${r.objid ? (k === 'verdi' ? `${esc(vis(r.fra, ''))} → <b>${esc(vis(r.til, r.u))}</b>` : esc(vis(r.til, r.u))) : esc(adrVis(r.ip))}</span></button>`).join('')}
        ${diff[k].length > 80 ? `<div class="bs-mer">+ ${diff[k].length - 80}</div>` : ''}</div>`).join('') + (hull ? `<div class="bs-mer">${esc(hull)}</div>` : '');
    lag.innerHTML = `<div class="gs-modal sp-modal"><div class="gs-head"><span class="gd-tittel">${T('Siden sist', 'Since last visit')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="sp-kropp">
        <div class="sp-topp"><span>${f ? esc((BES.kilde ? BES.kilde + ', ' : '') + T('sammenlignet med ', 'compared with ') + naar(f.t)) : esc(asNavn() || '')}</span>
          <label class="tr-feil" title="${esc(T('Tar med målinger som har flyttet seg mye, ikke bare settpunkt', 'Includes measurements that moved a lot, not only setpoints'))}"><input type="checkbox" id="bsAlle"${BES.alle ? ' checked' : ''}> ${T('Alle verdier', 'All values')}</label></div>
        ${merkeRad()}
        <div class="sp-rull bs-rull">${kropp}</div>
        <div class="op-knapper"><input type="file" id="bsFil" accept=".json" hidden>
          <button type="button" class="btn" data-bs="merke" title="${esc(T('Husk anlegget slik det er nå. Ta det før du endrer noe, og sammenlign etterpå.', 'Remember the plant as it is now. Take it before you change anything, and compare afterwards.'))}">${T('Sett merke nå…', 'Set a mark now…')}</button>
          <button type="button" class="btn" data-bs="fil" title="${esc(T('Sammenlign anlegget slik det er nå med en fil du lagret tidligere', 'Compare the plant as it is now with a file you saved earlier'))}">${T('Sammenlign med fil…', 'Compare with file…')}</button>
          <button type="button" class="btn" data-bs="lagre" title="${esc(T('Alle leste verdier til en fil. Ta den før du endrer noe.', 'Every value read, to a file. Take it before you change anything.'))}">${T('Lagre verdiene til fil', 'Save the values to a file')}</button>
          <button type="button" class="btn" data-bs="rapport">${T('Besøksrapport…', 'Visit report…')}</button></div>
      </div></div>`;
  }

  lag.addEventListener('click', async (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lag.hidden = true; return; }
    const rad = e.target.closest('.bs-rad');
    if (rad) {
      lag.hidden = true;
      await selectDevice(rad.dataset.ip);
      if (rad.dataset.o && S.activeDev?.address === rad.dataset.ip) {
        await selectPoint(rad.dataset.o);
        const tr = document.querySelector(`#pointsWrap tbody tr[data-o="${CSS.escape(rad.dataset.o)}"]`);
        if (tr) tr.scrollIntoView({block: 'center'});
      }
      return;
    }
    const mk = e.target.closest('[data-merke]');
    if (mk) {
      const d = await (await fetch('/api/merke/hent?key=' + encodeURIComponent(asNokkel()) + '&id=' + encodeURIComponent(mk.dataset.merke), {cache: 'no-store'})).json().catch(() => ({}));
      if (d.status !== 'done') { toast(d.error || T('Fant ikke merket', 'Could not find the mark'), true); await hentMerker(); tegn(); return; }
      BES.forrige = d.data; BES.kilde = d.navn;
      tegn();
      return;
    }
    const sl = e.target.closest('[data-merke-slett]');
    if (sl) {
      const m = BES.merker.find(x => x.id === sl.dataset.merkeSlett);
      if (!m || !await nabeBekreft(T(`Slette merket «${m.navn}»? Det kan ikke angres.`, `Delete the mark "${m.navn}"? It cannot be undone.`))) return;
      await apiOk('/api/merke/slett', {key: asNokkel(), id: m.id});
      if (BES.kilde === m.navn) { BES.kilde = ''; }
      await hentMerker(); tegn();
      return;
    }
    const b = e.target.closest('[data-bs]');
    if (!b) return;
    if (b.dataset.bs === 'merke') {
      const standard = new Date().toLocaleTimeString(T('no', 'en-GB'), {hour: '2-digit', minute: '2-digit'});
      const navn = typeof nabeSpor === 'function' ? await nabeSpor(T('Hva skal merket hete?', 'What should the mark be called?'), T('Før jobben ', 'Before the job ') + standard) : T('Før jobben ', 'Before the job ') + standard;
      if (navn === null) return;
      const n = besokNaa();
      const d = await api('/api/merke', {key: asNokkel(), navn, data: n}).catch((x) => ({status: 'error', error: String(x.message || x)}));
      if (d.status !== 'done') { toast(d.error || T('Kunne ikke lagre merket', 'Could not save the mark'), true); return; }
      toast(T('Merket er satt. Sammenlign med det når jobben er gjort.', 'The mark is set. Compare with it when the job is done.'));
      await hentMerker(); tegn();
      return;
    }
    if (b.dataset.bs === 'lagre') {
      const n = besokNaa();
      const stamp = veggtid().slice(0, 16).replace(/[: ]/g, '-');
      downloadText(JSON.stringify(n), `nabe-verdier-${(n.navn || 'anlegg').replace(/[^\p{L}\p{N}]+/gu, '-')}-${stamp}.json`, false);
      toast(T(`${Object.values(n.enheter).reduce((s, x) => s + Object.keys(x.p).length, 0)} verdier lagret`, `${Object.values(n.enheter).reduce((s, x) => s + Object.keys(x.p).length, 0)} values saved`));
    } else if (b.dataset.bs === 'fil') {
      $('bsFil').click();
    } else if (b.dataset.bs === 'rapport') {
      lag.hidden = true;
      window.aapneRapport();
    }
  });
  lag.addEventListener('change', async (e) => {
    if (e.target.id === 'bsAlle') { BES.alle = e.target.checked; tegn(); return; }
    if (e.target.id !== 'bsFil' || !e.target.files[0]) return;
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (!d || typeof d.enheter !== 'object' || !d.t) throw new Error('format');
      BES.forrige = d;
      BES.kilde = e.target.files[0].name;
      tegn();
    } catch {
      toast(T('Den fila er ikke lagret fra NABE', 'That file was not saved from NABE'), true);
    }
  });

  window.aapneBesok = function () {
    if (!S.devices.length) { toast(T('Skann et anlegg først', 'Scan a plant first')); return; }
    tegn();
    lag.hidden = false;
    hentMerker().then(() => { if (!lag.hidden) tegn(); });
  };
  window.besokDiff = besokDiff; window.besokHull = besokHull;
  // Det anleggssiden viser øverst: forrige besøk mot det som ble lest nå, ikke mot et merke man har valgt.
  // Anleggssiden spør hver gang den tegnes, men de to besøkene er de samme til det er lagret et nytt.
  let sidenH = {};
  window.besokSiden = () => {
    if (!(BES.forrige && BES.naa && !BES.kilde && BES.sendt === asNokkel())) return null;
    const antEnh = S.devices.length;
    if (sidenH.a !== BES.forrige || sidenH.b !== BES.naa || sidenH.n !== antEnh) sidenH = {a: BES.forrige, b: BES.naa, n: antEnh, diff: besokDiff(BES.forrige, BES.naa, false)};
    return {t: BES.forrige.t, naar: naar(BES.forrige.t), diff: sidenH.diff};
  };
  window.besokNaa = besokNaa;

  /* --------------------------------------------------------------- report */
  const rap = document.createElement('div');
  rap.id = 'rapOverlay';
  rap.className = 'gs-overlay';
  rap.setAttribute('role', 'dialog');
  rap.setAttribute('aria-modal', 'true');
  rap.hidden = true;
  document.body.append(rap);

  function rapportData() {
    const t = anleggTall();
    const flagg = (f) => t.flagg[f].map(({d, p}) => [navnPaaEnhet(d), punktMedOrd(p), anVerdi(p)]);
    const klokker = siteWarnings().filter(s => s.nokkel === 'klokke').flatMap(s => s.rader.map(r => [r.navn || r.id, r.adresse, r.tekst]));
    const avvik = settpunktAvvik(S.cache).sort((a, b) => b.rel - a.rel).slice(0, 15)
      .map(a => [navnPaaEnhet(a.ip), punktMedOrd(a.p),
                 `${tallMed(a.p.value, a.p.unit_symbol)} ${T('mot', 'against')} ${tallMed(a.sp.value, a.p.unit_symbol)} ${a.p.unit_symbol || ''}`.trim()]);
    const notater = S.devices.map(d => [navnPaaEnhet(d), d.address, noteFor(d)]).filter(x => x[2]);
    if (!iFortid() || !BES.naa) BES.naa = besokNaa();                 // as it is now, like the rest of the sheet
    const diff = BES.forrige && !BES.kilde ? besokDiff(BES.forrige, BES.naa, false) : null;
    return {t, flagg, klokker, avvik, notater, diff};
  }
  // Hvilke enheter det gjelder, hver av dem én gang.
  const hvor = (rader) => { const u = [...new Set(rader.map((x) => x.navn))]; return u.slice(0, 3).join(', ') + (u.length > 3 ? T(` og ${u.length - 3} til`, ` and ${u.length - 3} more`) : ''); };
  function rapportDeler() {
    const r = rapportData();
    const deler = [];
    if (r.diff && antall(r.diff)) {
      deler.push([T('Siden forrige besøk', 'Since the previous visit') + ', ' + naar(BES.forrige.t),
        DELER().filter(([k]) => r.diff[k].length).map(([k, tittel]) => [tittel, String(r.diff[k].length),
          r.diff[k].slice(0, 4).map(x => x.navn || x.enhet).join(', ') + (r.diff[k].length > 4 ? T(' og flere', ' and more') : '')])]);
    }
    // What is still standing by your hand comes first: it is the last thing to look at before you leave.
    deler.push([T('Står fortsatt overstyrt av deg', 'Still overridden by you'), MINE.map((o) => [navnFor(o.address), punktFor(o.address, o.objid), `${T('prioritet', 'priority')} ${o.priority}, ${T('siden', 'since')} ${hmKort(o.ts)}`])]);
    deler.push([T('Skrevet i denne økta', 'Written in this session'), SKREVET.map((e) => [navnFor(e.address), punktFor(e.address, e.objid), `${e.action === 'write' ? `${skrevetOrd(e, e.before)} → ${skrevetOrd(e, e.value)}${e.varig ? T(', satt fast', ', set for good') : ''}` : e.action === 'forget' ? T('latt stå', 'left as it is') : T('frigitt', 'released')}, ${hmKort(e.ts)}`])]);
    let fo = {synlige: [], skjulte: []};
    try { fo = typeof window.forslagNaa === 'function' ? window.forslagNaa() : fo; } catch { /* the sheet stands without it */ }
    deler.push([T('Forslag til service', 'Service suggestions'), fo.synlige.map((p) => [p.tittel, /^\d/.test(p.tittel) ? '' : String(p.rader.length || ''), hvor(p.rader)])]);
    deler.push([T('Utført eller satt til side', 'Done or put aside'), fo.skjulte.map((p) => [p.tittel, p.state === 'utfort' ? T('utført', 'done') : T('utsatt', 'aside'), ''])]);
    deler.push([T('I alarm', 'In alarm'), r.flagg('in-alarm')]);
    deler.push([T('Med feil', 'Faulty'), r.flagg('fault')]);
    deler.push([T('Overstyrt', 'Overridden'), r.flagg('overridden')]);
    deler.push([T('Ute av drift', 'Out of service'), r.flagg('out-of-service')]);
    deler.push([T('Feil klokke', 'Wrong clock'), r.klokker]);
    deler.push([T('Størst avvik fra settpunkt', 'Largest deviations from setpoint'), r.avvik]);
    deler.push([T('Notater', 'Notes'), r.notater]);
    deler.push([T('Prøv og se svar', 'Try and see the response'), svarRader(SVAR)]);
    deler.push([T('Fra telefonen', 'From the phone'), telefonRader(TELEFON)]);
    deler.push([T('Hva NABE gjorde mot anlegget', 'What NABE did to the plant'), bevisRader(BEVIS)]);
    return {r, deler: deler.filter(([, rader]) => rader.length)};
  }
  /* Tester kjørt det siste døgnet på enheter i dette anlegget, med tallene som ble målt. Bevis, ikke protokoll:
     igangkjøringsprotokollen er der den alltid har vært. */
  let SVAR = [], TELEFON = [], MINE = [], SKREVET = [];
  const navnFor = (ip) => navnPaaEnhet(ip);
  const punktFor = (ip, o) => { const p = (S.cache[ip] || []).find((q) => q.objid === o); return p ? punktMedOrd(p) : o; };
  const hmKort = (t) => new Date(t * 1000).toLocaleTimeString(T('no', 'en-GB'), {hour: '2-digit', minute: '2-digit'});
  function svarRader(l) {
    return (l || []).map((t) => {
      const r = t.resultat || {};
      const tall = r.dom === 'ulest' ? T('målingen svarte ikke', 'the measurement did not answer') : r.dom === 'ingen' ? T('ingen tydelig respons', 'no clear response')
        : [r.per_10 != null ? T('per 10 %: ', 'per 10 %: ') + visTall(Math.abs(r.per_10), 2) : '', r.dode_s != null ? T('dødtid ', 'dead time ') + r.dode_s + ' s' : '', r.t63_s != null ? '63 % ' + r.t63_s + ' s' : ''].filter(Boolean).join(', ');
      return [`${t.padrag_navn || t.padrag} → ${t.maaling_navn || t.maaling}`, tall, hmKort(t.t) + (t.status === 'avbrutt' ? ', ' + T('avbrutt', 'cancelled') : '') + (t.sluppet || t.skrevet === false ? '' : ', ' + T('slipp ikke bekreftet', 'release not confirmed'))];
    });
  }
  function telefonRader(l) {
    return (l || []).map((x) => [x.navn || T('Telefon', 'Phone'), x.tekst, hmKort(x.t)]);
  }
  /* What NABE sent, from the traffic log: the answer to "what did you do on our network" */
  let BEVIS = null;
  function bevisRader(b) {
    if (!b || !b.antall) return [];
    const hm = (t) => new Date(t * 1000).toLocaleTimeString(T('no', 'en-GB'), {hour: '2-digit', minute: '2-digit'});
    const dag = (t) => new Date(t * 1000).toLocaleDateString(T('no', 'en-GB'), {day: 'numeric', month: 'short'});
    const n = (x) => Number(x).toLocaleString(T('nb-NO', 'en-GB'));
    const lik = dag(b.fra) === dag(b.til);
    return [
      [T('Lesinger', 'Reads'), n(b.lesinger), ''],
      [T('Skriv til anlegget', 'Writes to the plant'), n(b.skriv), b.skriv ? T('mot ', 'to ') + b.skrivMot.join(', ') : T('ingenting er endret', 'nothing was changed')],
      ...(b.abonnement ? [[T('Abonnement på endringer (COV)', 'Subscriptions to changes (COV)'), n(b.abonnement), T('slutter av seg selv', 'end by themselves')]] : []),
      [T('Enheter spurt', 'Devices asked'), n(b.enheter), ''],
      [T('Tidsrom', 'Period'), lik ? `${hm(b.fra)} ${T('til', 'to')} ${hm(b.til)}` : `${dag(b.fra)} ${hm(b.fra)} ${T('til', 'to')} ${dag(b.til)} ${hm(b.til)}`, ''],
      ...(b.feil ? [[T('Forespørsler som ikke ble besvart', 'Requests not answered'), n(b.feil), '']] : []),
      ...(b.avkortet ? [[T('Merk', 'Note'), T('Bare de siste forespørslene er med', 'Only the latest requests are included'), '']] : []),
    ];
  }
  /* When it was read, if that is not now: a report printed after lunch with the numbers from this morning says so. */
  function lestNaar() {
    const t = S.devices.map((d) => { const m = S.cacheMeta[d.address] || {}; return (S.cache[d.address] && (m.heleAt || m.readAt)) || 0; }).filter(Boolean); if (!t.length) return '';
    const [a, b] = minMaks(t); if (Date.now() - a < 15 * 60000) return '';
    const fra = naar(a / 1000), til = naar(b / 1000); return b - a < 5 * 60000 || fra === til ? T(`Lest ${fra}`, `Read ${fra}`) : T(`Lest fra ${fra} til ${til}`, `Read from ${fra} to ${til}`);
  }
  function rapportTekst() {
    const {r, deler} = rapportDeler();
    const linjer = [`${asNavn() || asNokkel()}, ${new Date().toLocaleDateString(T('no', 'en-GB'))}`,
      T(`${r.t.lest} av ${r.t.total} enheter lest, ${r.t.punkter} punkter`, `${r.t.lest} of ${r.t.total} devices read, ${r.t.punkter} points`), ...[lestNaar()].filter(Boolean), ''];
    for (const [tittel, rader] of deler) {
      linjer.push(`${tittel} (${rader.length})`);
      for (const x of rader.slice(0, 40)) linjer.push('  ' + x.filter(Boolean).join(', '));
      if (rader.length > 40) linjer.push(`  + ${rader.length - 40}`);
      linjer.push('');
    }
    return linjer.join('\n');
  }
  function tegnRapport() {
    const {r, deler} = rapportDeler();
    const dato = new Date().toLocaleDateString(T('no', 'en-GB'), {day: 'numeric', month: 'long', year: 'numeric'});
    rap.innerHTML = `<div class="gs-modal sp-modal rap-modal"><div class="gs-head rap-skjerm"><span class="gd-tittel">${T('Besøksrapport', 'Visit report')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="sp-kropp"><div class="sp-rull rap-ark" id="rapArk">
        <div class="rap-hode"><h1>${esc(asNavn() || asNokkel())}</h1>
          <div>${esc([dato, asNavn() === asNokkel() ? '' : asNokkel()].filter(Boolean).join(', '))}</div>
          <div>${T(`${r.t.lest} av ${r.t.total} enheter lest, ${r.t.punkter} punkter`, `${r.t.lest} of ${r.t.total} devices read, ${r.t.punkter} points`)}</div>${lestNaar() ? `<div>${esc(lestNaar())}</div>` : ''}</div>
        ${deler.length ? '' : r.t.lest < r.t.total || !r.t.alleStatus ? `<p>${T('Ingenting å melde om det som er lest. Resten er ikke lest, og kan ikke sies noe om.', 'Nothing to report on what has been read. The rest has not been read, and nothing can be said of it.')}</p>` : `<p>${T('Ingen alarmer, ingen feil, ingen overstyringer. Skriv det ut og heng det på veggen.', 'No alarms, no faults, no overrides. Print it and hang it on the wall.')}</p>`}
        ${deler.map(([tittel, rader]) => `<h2>${esc(tittel)} <small>${rader.length}</small></h2>
          <table class="rap-tab"><tbody>${rader.slice(0, 60).map(x => `<tr><td>${esc(x[0] || '')}</td><td>${esc(x[1] || '')}</td><td>${esc(x[2] || '')}</td></tr>`).join('')}</tbody></table>
          ${rader.length > 60 ? `<div class="bs-mer">+ ${rader.length - 60}</div>` : ''}`).join('')}
        <div class="rap-fot">NABE ${esc(typeof NABE_VERSJON !== 'undefined' ? NABE_VERSJON : '')}, ${T('lest fra anlegget, ingenting er endret av rapporten', 'read from the plant, the report changed nothing')}</div>
      </div>
      <div class="op-knapper rap-skjerm"><button type="button" class="btn" data-rap="kopier">${T('Kopier som tekst', 'Copy as text')}</button>
        <button type="button" class="btn" data-rap="html">${T('Lagre som fil', 'Save as a file')}</button>
        <button type="button" class="btn primary" data-rap="skriv">${T('Skriv ut eller lagre som PDF', 'Print or save as PDF')}</button></div></div></div>`;
  }
  rap.addEventListener('click', async (e) => {
    if (e.target === rap || e.target.closest('.gs-close')) { rap.hidden = true; return; }
    const b = e.target.closest('[data-rap]');
    if (!b) return;
    if (b.dataset.rap === 'html') {
      lagreRapportHtml();
    } else if (b.dataset.rap === 'kopier') {
      try { await navigator.clipboard.writeText(rapportTekst()); toast(T('Rapporten er kopiert', 'The report is copied')); }
      catch { toast(T('Fikk ikke kopiert', 'Could not copy'), true); }
    } else {
      skrivPapir(document.getElementById('rapArk').innerHTML);
    }
  });
  /* The sheet as one file that opens in any browser, with nothing else needed. It is what the customer gets. */
  const RAP_CSS = ':root{--fg:#14171f;--fg2:#555b69;--linje:#e2e5eb;--bunn:#fff}'
    + '@media (prefers-color-scheme:dark){:root{--fg:#eef1f8;--fg2:#9aa3b8;--linje:#262d42;--bunn:#0f1424}}'
    + 'body{max-width:860px;margin:56px auto 72px;padding:0 24px;background:var(--bunn);color:var(--fg);font:400 14px/1.5 Lexend,"Segoe UI",system-ui,sans-serif}'
    + '.rap-hode{color:var(--fg2)} .rap-hode h1{margin:0 0 6px;font-size:30px;font-weight:600;line-height:1.15;letter-spacing:-.01em;color:var(--fg)}'
    + 'h2{margin:36px 0 6px;font-size:16px;font-weight:600} h2 small{margin-left:7px;font-size:14px;font-weight:400;color:var(--fg2)}'
    + 'table{width:100%;border-collapse:collapse} td{padding:8px 18px 8px 0;border-top:1px solid var(--linje);vertical-align:top} td:last-child{padding-right:0;text-align:right} tr:first-child td{border-top:0}'
    + '.rap-fot,.bs-mer{margin-top:40px;font-size:12px;color:var(--fg2)} .bs-mer{margin-top:8px}'
    + '@media print{:root{--fg:#14171f;--fg2:#555b69;--linje:#d9dce3;--bunn:#fff} body{margin:0;max-width:none;padding:0;font-size:11px} td{padding:4px 12px 4px 0}}';
  function rapportHtml(skrift = '') {
    const ark = document.getElementById('rapArk');
    if (!ark) return '';
    const navn = asNavn() || asNokkel();
    return `<!doctype html><html lang="${SPRAAK === 'en' ? 'en' : 'nb'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(navn)}</title><style>${RAP_CSS}</style></head><body>${ark.innerHTML}${skrift ? `<script>${skrift}</script>` : ''}</body></html>`;
  }
  async function lagreRapportHtml() {
    let skrift = '';
    try { skrift = await (await fetch('/js/nabe-skrift.js')).text(); } catch { /* maskinens egen duger */ }
    const html = rapportHtml(skrift);
    if (!html) return;
    const trygt = (asNavn() || 'anlegg').replace(/[^\wæøåÆØÅ.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'anlegg';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], {type: 'text/html;charset=utf-8'}));
    a.download = `NABE-rapport-${trygt}-${dagNaa()}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(T('Rapporten er lagret som fil', 'The report is saved as a file'));
  }
  window.rapportHtml = rapportHtml;
  window.aapneRapport = async function () {
    if (!S.devices.length) { toast(T('Skann et anlegg først', 'Scan a plant first')); return; }
    BEVIS = null;
    try {
      const d = await Promise.race([fetch('/api/bevis', {cache: 'no-store'}).then((r) => r.json()), new Promise((ok) => setTimeout(() => ok(null), 2000))]);
      if (d && d.status === 'done') BEVIS = d;
    } catch { /* the report stands without it */ }
    MINE = []; SKREVET = [];
    try {
      const [m, w] = await Promise.all([fetch('/api/mine', {cache: 'no-store'}).then((r) => r.json()), fetch('/api/writelog', {cache: 'no-store'}).then((r) => r.json())]);
      MINE = m.overstyrt || []; SKREVET = (w.entries || []).filter((e) => e.ts >= OKT_START / 1000 && e.status === 'done').sort((a, b) => a.ts - b.ts);
    } catch { /* without them the sheet says nothing about writing, and nothing wrong */ }
    SVAR = []; TELEFON = [];
    try {
      const siden = Date.now() / 1000 - 24 * 3600;
      const adr = new Set(S.devices.map((d) => d.address));
      const [a, b] = await Promise.race([
        Promise.all([fetch('/api/test/svar-historikk?siden=' + siden, {cache: 'no-store'}).then((r) => r.json()), fetch('/api/mobil/logg', {cache: 'no-store'}).then((r) => r.json())]),
        new Promise((ok) => setTimeout(() => ok([null, null]), 2000))]);
      if (a && a.tester) SVAR = a.tester.filter((t) => adr.has(t.address)).reverse();
      if (b && b.logg) TELEFON = b.logg.filter((x) => x.t >= siden && ['skriv', 'slipp', 'test'].includes(x.type) && (!x.enhet || adr.has(x.enhet))).reverse();
    } catch { /* ditto */ }
    tegnRapport();
    rap.hidden = false;
  };
  window.rapportTekst = rapportTekst;

  if ($('besokBtn')) $('besokBtn').onclick = () => { closeMenus(); window.aapneBesok(); };
  if ($('rapportBtn')) $('rapportBtn').onclick = () => { closeMenus(); window.aapneRapport(); };
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!rap.hidden) { rap.hidden = true; e.stopPropagation(); }
    else if (!lag.hidden) { lag.hidden = true; e.stopPropagation(); }
  }, true);
})();
