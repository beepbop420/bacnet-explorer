/* NABE - what answers, but not on BACnet.

   A controller that is missing from the list is often standing there all the same, with power and an address. After a search every
   address in the range is asked who it is in three more languages (nabe_annet.py): Beckhoff's own, Niagara's own, and OPC UA. What
   comes back is used twice. A device that is in the list gets its machine name and version. One that is not gets a line of its own at
   the end of the list, saying what it is, and pressed it says what that means and what to do about it. */
'use strict';

(function annet() {
  const A = {rader: new Map(), jobb: null, runde: 0};
  const vent = (ms) => new Promise((r) => setTimeout(r, ms));
  const api2 = async (sti, kropp) => (await fetch(sti, kropp === undefined ? {cache: 'no-store'} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(kropp)})).json();
  const vert = (d) => (erBacnet(d) ? String(d.address).split(':')[0] : d.ip);

  // What it says it is, in the words of the one who reads it.
  const HVA = {
    ads: (r) => ({hva: r.versjon ? `TwinCAT ${r.versjon}` : 'TwinCAT', slag: T('Beckhoff-PLS', 'Beckhoff PLC')}),
    fox: (r) => ({hva: r.versjon ? `Niagara ${r.versjon.split('.').slice(0, 3).join('.')}` : 'Niagara', slag: T('Niagara-stasjon', 'Niagara station')}),
    opcua: () => ({hva: 'OPC UA', slag: T('OPC UA-server', 'OPC UA server')}),
  };
  const navnAv = (x) => (x.svar.find((r) => r.navn) || {}).navn || (HVA[x.svar[0].slag](x.svar[0])).slag;

  function flett(omr, svar) {
    let nytt = false;
    for (const [ip, l] of Object.entries(svar || {})) {
      const foer = A.rader.get(ip);
      if (foer && foer.svar.length === l.length) continue;
      A.rader.set(ip, {ip, omr, svar: l}); nytt = true;
    }
    if (nytt && window.renderDevices) { renderDevices(); if (S.activeDev && typeof renderCtx === 'function') renderCtx(); }
  }

  const paaslaatt = () => loadPrefs().protAnnet !== false;
  /* Those that have answered in these ranges, for the one who explains why nobody answered BACnet. Waits until they have been asked. */
  async function vent_(omraader, maks) {
    const slutt = performance.now() + maks;
    while (A.gaar && performance.now() < slutt) await vent(200);
    return [...A.rader.values()].filter((x) => !omraader.length || omraader.includes(x.omr)).sort((a, b) => NORSK.compare(a.ip, b.ip))
      .map((x) => { const r = x.svar.find((q) => q.slag !== 'opcua') || x.svar[0]; return {ip: x.ip, navn: r.navn || x.ip, hva: HVA[r.slag](r).hva, slag: x.svar.map((q) => q.slag)}; });
  }

  /* After the search and not during it: an answer to BACnet is worth more than an answer to this. */
  async function letEtter(omraader) {
    A.gaar = true; const denne = A.runde + 1;
    try { await let_(omraader); } finally { if (A.runde === denne) A.gaar = false; }
  }
  async function let_(omraader) {
    const runde = ++A.runde;
    for (let i = 0; i < 600 && document.body.classList.contains('skanner'); i++) await vent(300);
    for (const omr of omraader) {
      if (runde !== A.runde) return;
      // Whatever else runs on this PC answers on the addresses of the simulator too, and has nothing to do with what is played there.
      if (S.sim && S.sim.kjorer && String(omr).startsWith('127.')) continue;
      try {
        const st = await api2('/api/annet/scan', {subnet: omr});
        if (st.status !== 'started') continue;
        A.jobb = st.job_id;
        for (;;) {
          await vent(500);
          if (runde !== A.runde) { api2(`/api/job/${st.job_id}/cancel`, {}).catch(() => {}); return; }
          const j = await api2(`/api/job/${st.job_id}`);
          flett(omr, (j.result && j.result.annet) || j.annet);
          if (j.status !== 'running') break;
        }
      } catch { /* the list stands without it */ }
    }
    A.jobb = null;
  }

  const uten = () => { const har = new Set(S.devices.map(vert)), omr = new Set([...(S.scanRanges || []), ...S.devices.map((d) => d._range)]); return [...A.rader.values()].filter((x) => !har.has(x.ip) && omr.has(x.omr)).sort((a, b) => a.ip.localeCompare(b.ip, 'no', {numeric: true})); };
  /* A device that repeats broadcasts for other networks was found, and nothing of what is in them. The rest of the plant is a click away. */
  function nettTil() {
    const v4 = (a) => String(a || '').split(/[:/]/)[0], nett = (a) => v4(a).split('.').slice(0, 3).join('.');
    const har = new Set(S.devices.map((d) => nett(d.ip || d.address))), dekket = (a) => (S.scanRanges || []).some((r) => ipIOmraade(v4(a), r));
    let best = null;
    for (const [a, andre] of S.bbmder) { const n = new Set(andre.filter((x) => !dekket(x)).map(nett).filter((x) => !har.has(x))); if (n.size && (!best || n.size > best.n)) best = {a, n: n.size}; }
    if (!best) return '';
    const d = S.devices.find((x) => x.address === best.a), navn = `${(d && d.object_name) || ''} ${adrHale(best.a)}`.trim();
    return `<button type="button" class="dev-annet nett-til" data-annet="bbmd" data-ip="${esc(best.a)}"><span class="dev-l1"><span class="dev-name">${best.n === 1 ? T('Ett nett til i anlegget', 'One more network in the plant') : T(`${best.n} nett til i anlegget`, `${best.n} more networks in the plant`)}</span></span><span class="dev-l2"><span>${T(`${esc(navn)} videresender dit.`, `${esc(navn)} repeats to it.`)}</span><u>${T('Hent dem også', 'Fetch them too')}</u></span></button>`;
  }
  async function hentVia(ip) {
    if (document.body.classList.contains('skanner')) { toast(T('Vent til skannet er ferdig', 'Wait until the scan is done')); return; }
    if (!await nabeBekreft(T(`Hente resten av anlegget via ${ip}? NABE melder seg på hos den som gjest i noen minutter, og hører da enhetene i de andre nettene også. Ingenting blir endret i anlegget.`, `Fetch the rest of the plant through ${ip}? NABE signs in to it as a guest for a few minutes, and then hears the devices in the other networks too. Nothing is changed in the plant.`))) return;
    const m = $('modeSel'), foer = m.value, her = (S.devices.find((d) => d.address === ip) || {})._range || (S.scanRanges || []).find((r) => ipIOmraade(utenPrefiks(ip), r));
    m.value = 'bbmd'; S._kunOmraade = ip;
    // The rest of the plant is the same plant: put there before the scan is remembered.
    S._etterSkann = () => { if (her) for (const d of S.devices) if (d._range === ip) d._range = her; S.bbmder.delete(ip); renderDevices(); };
    runScan(); m.value = foer;
  }

  const html = () => utstyr() + nettTil();
  function utstyr() {
    const l = uten(); if (!l.length) return '';
    const lukket = new Set(loadPrefs().vendorCollapsed || []).has('annet:');
    return `<button type="button" class="prot-skille p-annet${lukket ? ' av' : ''}" data-annet="fold" aria-expanded="${!lukket}"><i></i><span>${T('Uten BACnet', 'Without BACnet')}</span><em>${l.length}</em><b class="prot-chev">⌃</b></button><div class="prot-kropp fold${lukket ? ' av' : ''}"><div class="vgroup-inner">${
      l.map((x) => `<button type="button" class="dev-annet" data-annet="vis" data-ip="${esc(x.ip)}"><span class="dev-l1"><span class="dev-name">${esc(navnAv(x))}</span></span><span class="dev-l2"><span class="dev-ip">${esc(x.ip)}</span><span>${esc(x.svar.map((r) => HVA[r.slag](r).hva).join(', '))}</span></span></button>`).join('')}</div></div>`;
  }

  /* What the head of a device says more, when it has told it. */
  function felt(d) {
    const x = A.rader.get(vert(d)); if (!x) return '';
    return x.svar.filter((r) => r.slag !== 'opcua').map((r) => { const h = HVA[r.slag](r), n = r.navn && r.navn !== d.object_name ? r.navn : ''; return `<span class="tf" title="${esc([r.os, r.netid ? 'NetId ' + r.netid : '', r.vert].filter(Boolean).join(', '))}"><small>${n ? T('Maskin', 'Machine') : esc(h.slag)}</small><span class="ctx-id">${esc([n, h.hva].filter(Boolean).join(', '))}</span></span>`; }).join('');
  }

  /* ------------------------------------------------------------ one of them, opened */
  const lag = document.createElement('div');
  lag.id = 'annetInfo'; lag.className = 'gs-overlay'; lag.setAttribute('role', 'dialog'); lag.setAttribute('aria-modal', 'true'); lag.hidden = true;
  document.body.append(lag);
  function vis(ip) {
    const x = A.rader.get(ip); if (!x) return;
    const rad = (n, v) => (v ? `<tr><td>${n}</td><td>${esc(v)}</td></tr>` : ''), slag = new Set(x.svar.map((r) => r.slag));
    const raad = slag.has('ads') ? T('TwinCAT svarer, så PLS-en har strøm og nett. Kommer den ikke på BACnet, kjører ikke BACnet i programmet, eller så bruker den en annen port enn 47808.', 'TwinCAT answers, so the PLC has power and network. If it does not come up on BACnet, BACnet is not running in the program, or it uses another port than 47808.')
      : slag.has('fox') ? T('En Niagara-stasjon. Den viser anlegget i sin egen nettside. Vil du se punktene i NABE, må stasjonen eksportere dem på BACnet.', 'A Niagara station. It shows the plant on its own web page. To see its points in NABE, the station has to export them on BACnet.')
        : T('En OPC UA-server. NABE leser ikke OPC UA.', 'An OPC UA server. NABE does not read OPC UA.');
    lag.innerHTML = `<div class="gs-modal op-modal"><div class="gs-head"><span class="gd-tittel">${esc(navnAv(x))}</span><button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="op-kropp"><p>${esc(raad)}</p><table class="liste-tab"><tbody>${rad(T('Adresse', 'Address'), x.ip)}${x.svar.map((r) => rad(HVA[r.slag](r).slag, HVA[r.slag](r).hva + (r.port && ![1911, 4911, 4840].includes(r.port) ? `, ${T('port', 'port')} ${r.port}` : '')) + rad(T('Stasjon', 'Station'), r.slag === 'fox' ? r.navn : '') + rad(T('Maskin', 'Machine'), r.slag === 'fox' ? r.vert : r.navn) + rad(T('Kjører på', 'Runs on'), r.os) + rad('NetId', r.netid)).join('')}</tbody></table>
        <div class="op-knapper"><button type="button" class="btn" data-annet="kopi" data-ip="${esc(ip)}">${T('Kopier adresse', 'Copy address')}</button><button type="button" class="btn" data-annet="web" data-ip="${esc(ip)}">${T('Åpne nettsiden', 'Open its web page')}</button>${slag.has('fox') ? '' : `<button type="button" class="btn primary" data-annet="diag" data-ip="${esc(ip)}">${T('Sjekk BACnet på adressen', 'Check BACnet on the address')}</button>`}</div></div></div>`;
    lag.hidden = false;
  }
  const lukk = () => { lag.hidden = true; };
  document.addEventListener('click', async (e) => {
    if (e.target === lag || (lag.contains(e.target) && e.target.closest('.gs-close'))) { lukk(); return; }
    const b = e.target.closest && e.target.closest('[data-annet]'); if (!b) return;
    const ip = b.dataset.ip, t = b.dataset.annet;
    if (t === 'vis') vis(ip);
    else if (t === 'fold') { const s = new Set(loadPrefs().vendorCollapsed || []), l = !s.has('annet:'); if (l) s.add('annet:'); else s.delete('annet:'); savePrefs({vendorCollapsed: [...s]}); b.classList.toggle('av', l); b.setAttribute('aria-expanded', String(!l)); b.nextElementSibling.classList.toggle('av', l); }
    else if (t === 'kopi') { try { await navigator.clipboard.writeText(ip); toast(T('Kopiert', 'Copied')); } catch { toast(ip); } }
    else if (t === 'web') { const r = await api('/api/webside', {address: ip}); if (r.status === 'done') toast(T(`Åpner ${r.url}`, `Opening ${r.url}`)); else toast(r.error || T('Fant ingen webside', 'Found no web page'), true); }
    else if (t === 'diag') { lukk(); diagApne(ip, true); }
    else if (t === 'bbmd') hentVia(ip);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lag.hidden) { lukk(); e.stopPropagation(); } }, true);

  window.nabeAnnet = {letEtter, vent: vent_, paaslaatt, stopp: () => { A.runde++; A.gaar = false; }, html, felt, uten, vis, paa: (ip) => A.rader.get(ip) || null, tilstand: A};
})();
