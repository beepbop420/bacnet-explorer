/* NABE - shared view: a colleague sees what you see, and cannot touch anything.

   The PC sends a snapshot of what is on the screen (the system cards, pinned points, alarms, the point
   you have selected) to the phone port every few seconds, and the link reads only that snapshot. No API
   call goes through the link, so there is nothing to write with. The key in the address is long and
   random, lasts four hours and dies with the phone access. Needs the phone access to be on, since the
   page is served from the same port. */
'use strict';

(function del() {
  const E = (s) => esc(s);
  let status = null;
  let tid = null;

  const lag = document.createElement('div');
  lag.id = 'delOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);

  function tidTekst(s) {
    const t = Math.max(0, s | 0);
    return t >= 3600 ? `${Math.floor(t / 3600)} ${T('t', 'h')} ${Math.floor(t % 3600 / 60)} min` : `${Math.max(1, Math.round(t / 60))} min`;
  }

  // A given name as it is. Without one, the range the plant was found on says more than the controllers' names in a row.
  function plantNavn() {
    let n = typeof asNavn === 'function' ? asNavn() : '';
    const k = typeof asNokkel === 'function' ? asNokkel() : '';
    if (k && n.endsWith(`(${k})`)) n = k;
    return n;
  }

  /* What goes over: only what the screen already shows. */
  // A pinned state is told in the words of the device. The colleague who gets the file has nowhere to look up what «active» is.
  const festetVerdi = (w) => { const p = ((S.cache || {})[w.ip] || []).find((q) => q.objid === w.objid), v = w.value ?? (p && p.value); return !p || typeof v === 'number' && !p.state_text ? {verdi: fmtVal(v).t, e: w.unit || ''} : {verdi: verdiOrd({...p, value: v, unread: false, unit_symbol: ''}), e: ''}; };
  function bilde() {
    const sk = window.nabeSkjema;
    const kort = sk ? sk.oversiktKort() : [];
    const navnPaa = (ip) => navnPaaEnhet(ip);
    // The picture is sent every few seconds, also when what it shows is older than that. Whoever looks at it is told.
    const KO = window.nabeKontakt, stille = (ip) => (KO && KO.borte(ip)) || BORTE_NAA.has(ip), her = S.devices.filter((d) => !erTvilling(d)), leste = her.filter((d) => S.cache[d.address]);
    const eldst = Math.min(...leste.map((d) => { const m = S.cacheMeta[d.address] || {}; return m.heleAt || m.readAt || Infinity; })), fra = Date.now() - eldst > 15 * 60000 && Number.isFinite(eldst) ? new Date(eldst).toLocaleString('nb-NO', {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'}) : '';
    const alarmer = []; let antAlarm = 0;
    for (const [ip, pts] of Object.entries(S.cache)) {
      for (const p of pts) {
        if (!hasFlag(p, 'in-alarm')) continue;
        antAlarm++; if (alarmer.length < 40) alarmer.push({navn: sk ? sk.alarmNavn(p, true) : p.name || p.objid, enhet: navnPaa(ip), verdi: verdiOrd(p), stille: stille(ip)});
      }
    }
    let aktiv = null;
    if (S.activeDev) {
      aktiv = {enhet: navnPaaEnhet(S.activeDev), punkter: (S.points || []).length, alarmer: (S.points || []).filter((p) => hasFlag(p, 'in-alarm')).length, punkt: null, stille: stille(S.activeDev.address)};
      const p = S.selected && S.pointIndex ? S.pointIndex.get(S.selected) : null;
      if (p) aktiv.punkt = {navn: p.name || p.objid, beskr: p.description || '', verdi: verdiOrd({...p, unit_symbol: ''}), enhet: p.unit_symbol || ''};
    }
    return {
      navn: plantNavn(),
      kort: kort.map((k) => ({type: k.s.type, id: k.s.id || k.navn, navn: k.s.id ? k.navn : '', tall: k.tall, alarm: k.alarm, haand: k.haand, enhet: k.enhet, stille: stille(k.ip)})),
      alarmer, antAlarm, aktiv, lest: [leste.length, her.length], fra, stille: her.filter((d) => stille(d.address)).slice(0, 8).map((d) => navnPaa(d.address)),
      fest: (S.watch || []).slice(0, 40).map((w) => ({navn: w.name, enhet: navnPaa(w.ip), stille: stille(w.ip), ...festetVerdi(w)})),
    };
  }

  async function send() {
    if (!status || !status.paa || document.hidden || iFortid()) return;
    try {
      const r = await api('/api/del/push', {snap: bilde()});
      if (r && r.status === 'done') { status.ser = r.ser; oppdaterSer(); }
      else if (r && r.status === 'error') { stopLokalt(); }
    } catch { /* the next round tries again */ }
  }
  function startLokalt() { clearInterval(tid); tid = setInterval(send, 3000); send(); }
  function stopLokalt() { clearInterval(tid); tid = null; if (status) status.paa = false; }

  async function hent() {
    try { status = await (await fetch('/api/del', {cache: 'no-store'})).json(); } catch { status = null; }
    if (status && status.paa && !tid) startLokalt();
    if (status && !status.paa) stopLokalt();
    return status;
  }

  function oppdaterSer() {
    const el = lag.querySelector('[data-del-ser]');
    if (el && status) el.textContent = status.ser ? T(`${status.ser} ser på nå`, `${status.ser} watching now`) : T('Ingen har åpnet lenken ennå', 'Nobody has opened the link yet');
  }

  /* The same page, with one picture of the plant inside it: a file that opens in any browser, anywhere,
     and is sent the way a file is sent. For a colleague the link cannot reach. */
  async function lagreFil() {
    let side = '';
    try { side = await (await fetch('/api/del/side', {cache: 'no-store'})).text(); } catch { /* handled below */ }
    if (!side || !side.includes('__SNAP__') && !side.includes('<script>')) { toast(T('Fikk ikke hentet siden', 'Could not fetch the page')); return; }
    const n = new Date();
    const tid = n.toLocaleDateString(T('nb-NO', 'en-GB'), {day: 'numeric', month: 'short'}) + T(' kl. ', ', ') + n.toLocaleTimeString('nb-NO', {hour: '2-digit', minute: '2-digit', hour12: false});
    const b = bilde();
    const data = JSON.stringify({snap: b, navn: b.navn, tid}).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');
    // Skriften legges inn i fila: der den åpnes, er det ingen NABE å hente den fra.
    let skrift = '';
    try { skrift = await (await fetch('/js/nabe-skrift.js')).text(); } catch { /* maskinens egen duger */ }
    const html = side.replace('<script>', () => `<script>window.__SNAP__ = ${data};</script>\n<script>`)
      .replace('<script src="/m/skrift.js"></script>', () => (skrift ? `<script>${skrift}</script>` : ''));
    const trygt = (b.navn || 'anlegg').replace(/[^\wæøåÆØÅ.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'anlegg';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], {type: 'text/html;charset=utf-8'}));
    a.download = `NABE-visning-${trygt}-${dagNaa(n)}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(T('Visningen er lagret som fil', 'The view is saved as a file'));
  }

  async function mobilPaa() {
    try { const m = await (await fetch('/api/mobil', {cache: 'no-store'})).json(); return !!m.paa; } catch { return false; }
  }

  async function tegn() {
    const paa = await mobilPaa();
    await hent();
    let kropp;
    if (!paa) {
      kropp = `<p class="dl-tekst">${T('Delingen åpnes på samme port som mobiltilgangen, så den må slås på først.', 'The sharing opens on the same port as the phone access, so that has to be switched on first.')}</p>
        <div class="dl-knapper"><button class="btn" data-del="mobil">${T('Åpne mobiltilgang…', 'Open phone access…')}</button></div>`;
    } else if (!status || !status.paa) {
      kropp = `<p class="dl-tekst">${T('En kollega får en lenke og ser det du ser: systemene, festede punkter, alarmer og punktet du har valgt. Bare lesing. Ingenting kan skrives eller endres via lenken, og den slutter å virke etter fire timer eller når mobiltilgangen slås av.', 'A colleague gets a link and sees what you see: the systems, pinned points, alarms and the point you have selected. Read only. Nothing can be written or changed through the link, and it stops working after four hours or when the phone access is switched off.')}</p>
        <div class="dl-knapper"><button class="btn" data-del="start">${T('Start deling', 'Start sharing')}</button></div>`;
    } else {
      const l = status.lenker || [];
      const rad = l.map((x, i) => `<div class="dl-lenke"><code>${E(x.url)}</code><button class="btn" data-del="kopier" data-i="${i}">${T('Kopier', 'Copy')}</button></div>`).join('');
      const qr = l[0] && window.nabeQr ? `<div class="dl-qr">${nabeQr.svg(l[0].url, {px: 150, label: 'NABE'})}</div>` : '';
      kropp = `<div class="dl-grid">${qr}<div>${rad || `<p class="dl-tekst">${T('Fant ingen adresse å dele. Sjekk nettet på PC-en.', 'Found no address to share. Check the network on the PC.')}</p>`}
        <p class="dl-liten"><span data-del-ser></span>, ${T('varer i', 'lasts')} ${tidTekst(status.rest_s)}, ${T('bare lesing', 'read only')}</p></div></div>
        <div class="dl-knapper"><button class="btn" data-del="stopp">${T('Stopp deling', 'Stop sharing')}</button><button class="btn" data-del="forny">${T('Forny fire timer', 'Renew four hours')}</button></div>`;
    }
    const fil = `<div class="dl-fil"><div><b>${T('Send som fil', 'Send as a file')}</b><p class="dl-tekst">${T('En fil med anlegget slik det er nå. Åpnes i hvilken som helst nettleser, hvor som helst i landet, uten nett til anlegget. Send den på e-post eller i Teams. Den oppdateres ikke.', 'A file with the plant as it is now. Opens in any browser, anywhere, with no network to the plant. Send it by mail or in Teams. It does not update.')}</p></div>
      <button class="btn" data-del="fil">${T('Lagre som fil', 'Save as a file')}</button></div>`;
    const live = `<div class="dl-live"><b>${T('Live lenke', 'Live link')}</b><p class="dl-tekst">${T('For en kollega som kan nå denne PC-en: samme nett, din hotspot eller Tailscale. Hvis ikke, bruk filen.', 'For a colleague who can reach this PC: the same network, your hotspot or Tailscale. If not, use the file.')}</p>${kropp}</div>`;
    lag.innerHTML = `<div class="gs-modal dl-modal"><div class="gs-head"><span class="gd-tittel">${T('Del visningen', 'Share the view')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="dl-kropp">${fil}${live}</div></div>`;
    oppdaterSer();
  }

  lag.addEventListener('click', async (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lag.hidden = true; return; }
    const b = e.target.closest('[data-del]');
    if (!b) return;
    const h = b.dataset.del;
    if (h === 'fil') { lagreFil(); return; }
    if (h === 'mobil') { lag.hidden = true; window.aapneMobil(); return; }
    if (h === 'start' || h === 'forny') {
      const r = await api('/api/del/start', {navn: plantNavn()});
      if (r.status === 'error') { toast(r.error); return; }
      status = r; startLokalt(); tegn();
    } else if (h === 'stopp') {
      await apiOk('/api/del/stopp', {});
      stopLokalt(); await hent(); tegn();
    } else if (h === 'kopier') {
      const u = (status.lenker || [])[+b.dataset.i];
      if (u) { try { await navigator.clipboard.writeText(u.url); toast(T('Lenken er kopiert', 'The link is copied')); } catch { toast(T('Kunne ikke kopiere. Marker lenken og kopier selv.', 'Could not copy. Select the link and copy it yourself.')); } }
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lag.hidden) { lag.hidden = true; e.stopPropagation(); } }, true);
  // The count of those watching follows while the dialog is open.
  setInterval(async () => { if (!lag.hidden && !document.hidden && status && status.paa) { await hent(); oppdaterSer(); } }, 4000);

  window.aapneDeling = function () {
    if (!S.devices.length) { toast(T('Skann et anlegg først', 'Scan a plant first')); return; }
    lag.hidden = false;
    tegn();
  };
  if ($('delBtn')) $('delBtn').onclick = () => { closeMenus(); window.aapneDeling(); };
  hent();   // a sharing that was already on when the page was loaded keeps being fed
  window.nabeDel = {bilde};
})();
