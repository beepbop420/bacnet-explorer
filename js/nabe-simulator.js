/* NABE - the simulator.

   A site you have read, run as BACnet devices on this PC: the same names,
   descriptions, units and values, on 127.0.0.2 and up. For practice, for
   showing what NABE does without a plant, and for trying the name check and
   the hunting detector without a VPN. It is a snapshot of what NABE has read,
   saved so it can be started again later with no plant in reach.

   While it runs the status bar says SIMULATOR, and the devices say so too, so
   nobody mistakes it for a plant. What is written to it is not remembered as an
   override, and it is never remembered as a site. */
'use strict';

(function simulator() {
  let sim = {kjorer: false, filer: []};

  const lag = document.createElement('div');
  lag.id = 'simOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);

  // The reminder in the status bar, for as long as it runs.
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.id = 'sbSim';
  chip.className = 'sb-item sb-sim';
  chip.hidden = true;
  chip.textContent = 'SIMULATOR';
  chip.title = T('Simulatoren går. Enhetene på 127.0.0.x er ikke et anlegg', 'The simulator is running. The devices on 127.0.0.x are not a plant');
  chip.onclick = () => window.aapneSimulator();
  document.querySelector('.statusbar')?.prepend(chip);

  const erSim = (adr) => String(adr || '').startsWith('127.') || (sim.enheter || []).some(e => e.address === adr);
  const paaNett = () => !!(sim.enheter || [])[0] && !sim.enheter[0].address.startsWith('127.');
  let kort = [];
  const dato = (t) => t ? new Date(t * 1000).toLocaleString(SPRAAK === 'en' ? 'en-GB' : 'no', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) : '';

  async function hent() {
    try { sim = await (await fetch('/api/sim', {cache: 'no-store'})).json(); } catch { /* no answer is not a stop: it stays as it was */ }
    S.sim = sim;
    try { kort = ((await (await fetch('/api/interfaces', {cache: 'no-store'})).json()).interfaces || []).filter(k => !String(k.ip).startsWith('127.')); } catch { kort = []; }
    chip.hidden = !sim.kjorer;
    return sim;
  }

  /* The snapshot of what has been read: only what identifies a device and what a
     point is and says, not NABE's own bookkeeping. */
  function bygg(adresser) {
    return adresser.map(ip => {
      const d = S.devices.find(x => x.address === ip) || {};
      return {
        address: ip, device_instance: d.device_instance, object_name: d.object_name || null,
        vendor_name: d.vendor_name || null, vendor_id: d.vendor_id ?? null,
        punkter: (S.cache[ip] || []).map(p => ({
          objid: p.objid, type: p.type, instance: p.instance, name: p.name, description: p.description,
          units: p.units, value: p.value, state_text: p.state_text,
        })),
      };
    }).filter(e => e.device_instance != null && e.punkter.length);
  }

  const leste = () => S.devices.filter(d => S.cache[d.address] && S.cache[d.address].length && !erSim(d.address));

  function tegn() {
    const kropp = sim.kjorer ? kjorer() : ledig();
    lag.innerHTML = `<div class="gs-modal sim-modal"><div class="gs-head"><span class="gd-tittel">${T('Simulator', 'Simulator')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="sim-kropp">${kropp}</div></div>`;
    koble();
  }

  const erOving = () => !!window.nabeOving && window.nabeOving.navn().includes(sim.navn);
  function kjorer() {
    const egen = erOving(), n = (sim.enheter || []).length;
    const rader = (sim.enheter || []).map(e => `<tr><td class="mono">${esc(e.address)}</td><td>${esc(e.navn || '')}</td>
      ${egen ? '' : `<td class="sp-meta">${esc(e.original || '')}</td>`}<td class="t">${e.punkter}</td></tr>`).join('');
    // Two things are asked of a simulator that runs: look at it, and stop it. The rest is a fold away.
    return `<div><div class="sim-h">${esc(sim.navn || T('Simulatoren', 'The simulator'))} ${T('går på denne PC-en', 'is running on this PC')}</div>
      <div class="sp-meta">${egen ? esc(window.nabeOving.om()) : T(`${n} enheter. Navn, beskrivelser og verdier er fra anlegget som ble lest.`, `${n} devices. Names, descriptions and values are from the site that was read.`)}</div></div>
      <div class="sim-omr"><span>${paaNett() ? T('Svarer på nettverket:', 'Answering on the network:') : T('Adresser', 'Addresses')} ${esc(sim.omrade || '')}</span>
        <span class="sim-knapper"><button type="button" class="btn" data-sim="stopp">${T('Stopp', 'Stop')}</button><button type="button" class="btn primary" data-sim="skann">${paaNett() ? T('Legg inn i lista', 'Add to the list') : T('Skann', 'Scan')}</button></span></div>
      <details class="sim-mer"><summary>${T('Styr verdiene', 'Control the values')}</summary><div>${styring()}</div></details>
      <details class="sim-mer"><summary>${T('Enhetene', 'The devices')} <small>${n}</small></summary><div><table class="sp-tab"><thead><tr><th>${T('Adresse', 'Address')}</th><th>${T('Navn', 'Name')}</th>
        ${egen ? '' : `<th>${T('Fra', 'From')}</th>`}<th class="t">${T('Punkter', 'Points')}</th></tr></thead><tbody>${rader}</tbody></table></div></details>`;
  }

  const PROFILER = () => [['', T('Vanlig (litt bevegelse)', 'Normal (moves a little)')], ['fast', T('Fast verdi', 'Fixed value')], ['sinus', T('Svinger', 'Swings')],
    ['rampe', T('Rampe', 'Ramp')], ['sprang', T('Sprang av og på', 'Steps on and off')], ['ute', T('Utetemperatur', 'Outdoor temperature')], ['utekomp', T('Utekompensert kurve', 'Outdoor compensation curve')]];
  const tallEller = (v) => { const n = Number(String(v).trim().replace(',', '.')); return String(v).trim() !== '' && isFinite(n) ? n : null; };
  /* "-20:55, 0:40, 15:25" -> [[-20,55],[0,40],[15,25]], eller null */
  function tolkKurve(tekst) {
    const par = String(tekst || '').split(/[,;]\s+|;|\n/).map(x => x.trim()).filter(Boolean).map(x => x.split(':').map(tallEller));
    return par.length >= 2 && par.every(p => p.length === 2 && p[0] !== null && p[1] !== null) ? par : null;
  }

  function styring() {
    const s = sim.styr || {};
    const punkt = (a, o) => (S.cache[(sim.enheter.find(e => e.address === a) || {}).original] || []).find(p => p.objid === o);
    const styrte = Object.entries(s.punkter || {}).map(([k, p]) => {
      const [a, o] = k.split('|');
      const hva = [p.profil ? (PROFILER().find(x => x[0] === p.profil) || [])[1] : '', p.tilstand === 'alarm' ? T('alarm', 'alarm') : p.tilstand === 'feil' ? T('feil', 'fault') : ''].filter(Boolean).join(', ');
      return `<div class="sim-lagret"><span>${esc((punkt(a, o) || {}).name || o)}</span><span class="sp-meta">${esc(adrVis(a))}, ${esc(hva)}</span>
        <button type="button" class="btn" style="margin-left:auto" data-sim="normal" data-k="${esc(k)}">${T('Tilbake til vanlig', 'Back to normal')}</button></div>`;
    }).join('');
    const enheter = (sim.enheter || []).map(e => `<option value="${esc(e.address)}">${esc(e.navn || e.address)}</option>`).join('');
    return `<div class="ur-rad"><label class="ur-felt">${T('Tidsfaktor', 'Speed')}<select class="field" id="simFart">${[1, 5, 20, 60].map(f => `<option value="${f}"${(s.fart || 1) === f ? ' selected' : ''}>${f}×</option>`).join('')}</select></label>
        <label class="ur-felt">${T('Utetemperatur °C', 'Outdoor °C')}<input class="field ur-verdi" id="simUte" inputmode="decimal" placeholder="${T('Følger døgnet', 'Follows the day')}" value="${s.ute ?? ''}"></label></div>
      <div class="ur-rad"><label class="ur-felt">${T('Enhet', 'Device')}<select class="field" id="simEnhet">${enheter}</select></label>
        <label class="ur-felt">${T('Punkt', 'Point')}<input class="field" id="simPunkt" list="simPunkter" placeholder="${T('Navn eller analog-input,1', 'Name or analog-input,1')}" spellcheck="false"><datalist id="simPunkter"></datalist></label></div>
      <div class="ur-rad"><label class="ur-felt">${T('Oppførsel', 'Behaviour')}<select class="field" id="simProfil">${PROFILER().map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
        <label class="ur-felt">${T('Tilstand', 'State')}<select class="field" id="simTilstand"><option value="">${T('Normal', 'Normal')}</option><option value="alarm">${T('Alarm', 'Alarm')}</option><option value="feil">${T('Feil på føler', 'Sensor fault')}</option></select></label></div>
      <div class="ur-rad" id="simTall"></div>
      <div class="sim-knapper"><button type="button" class="btn" data-sim="bruk">${T('Bruk på punktet', 'Apply to the point')}</button></div>
      ${styrte}`;
  }

  function felt() {
    const boks = $('simTall');
    if (!boks) return;
    const p = $('simProfil').value;
    const f = (id, navn, verdi) => `<label class="ur-felt">${navn}<input class="field ur-verdi" id="${id}" value="${verdi}"></label>`;
    boks.innerHTML = p === 'fast' ? f('simVerdi', T('Verdi', 'Value'), '')
      : ['sinus', 'rampe', 'sprang'].includes(p) ? f('simMin', T('Fra', 'From'), '0') + f('simMaks', T('Til', 'To'), '100') + f('simPer', T('Periode, sekunder', 'Period, seconds'), '600')
      : p === 'utekomp' ? `<label class="ur-felt" style="flex:1">${T('Kurve, ute:verdi', 'Curve, outdoor:value')}<input class="field" id="simKurve" value="-20:60; -10:52; 0:42; 10:30; 18:22"></label>` : '';
  }

  function punktliste() {
    const e = (sim.enheter || []).find(x => x.address === $('simEnhet')?.value);
    if (!e || !$('simPunkter')) return;
    $('simPunkter').innerHTML = (S.cache[e.original] || S.cache[e.address] || []).slice(0, 2000).map(p => `<option value="${esc(p.name || p.objid)}">${esc(p.objid)}</option>`).join('');
  }

  async function styr(body) {
    const r = await api('/api/sim/styr', body);
    if (r.status !== 'done') { toast(r.error, 'err'); return false; }
    sim.styr = r.styr;
    return true;
  }

  async function bruk() {
    const adr = $('simEnhet').value, tekst = $('simPunkt').value.trim();
    const e = sim.enheter.find(x => x.address === adr) || {};
    const funnet = (S.cache[e.original] || S.cache[adr] || []).find(p => p.name === tekst || p.objid === tekst);
    const objid = funnet ? funnet.objid : (/^[a-z-]+,\d+$/.test(tekst) ? tekst : '');
    if (!objid) return toast(T('Velg et punkt fra lista, eller skriv analog-input,1', 'Pick a point from the list, or write analog-input,1'), 'err');
    const punkt = {profil: $('simProfil').value, tilstand: $('simTilstand').value};
    for (const [id, k] of [['simVerdi', 'verdi'], ['simMin', 'min'], ['simMaks', 'maks'], ['simPer', 'periode']]) {
      if (!$(id)) continue;
      punkt[k] = tallEller($(id).value);
      if (punkt[k] === null) return toast(T('Fyll ut tallene', 'Fill in the numbers'), 'err');
    }
    if ($('simKurve')) {
      punkt.kurve = tolkKurve($('simKurve').value);
      if (!punkt.kurve) return toast(T('Skriv kurven som -20:60; 0:42; 18:22', 'Write the curve as -20:60; 0:42; 18:22'), 'err');
    }
    if (await styr({address: adr, objid, punkt})) tegn();
  }

  function koble() {
    if ($('simProfil')) { $('simProfil').onchange = felt; felt(); }
    if ($('simEnhet')) { $('simEnhet').onchange = punktliste; punktliste(); }
    if ($('simFart')) $('simFart').onchange = () => styr({fart: +$('simFart').value});
    if ($('simUte')) $('simUte').onchange = () => {
      const v = tallEller($('simUte').value);
      styr(v === null ? {ute_auto: true} : {ute: v});
    };
    if ($('simNett')) $('simNett').onchange = () => { $('simNettValg').hidden = !$('simNett').value; };
  }

  const nettFelt = () => !kort.length ? '' : `<label class="sim-felt"><span>${T('Svarer hvor', 'Answers where')}</span><select class="field" id="simNett">
      <option value="">${T('Bare denne PC-en', 'This PC only')}</option>${kort.map(k => `<option value="${esc(k.ip)}">${esc(k.interface || '')} ${esc(k.ip)}</option>`).join('')}</select></label>
    <div id="simNettValg" hidden><label class="sim-felt"><span>${T('Første UDP-port', 'First UDP port')}</span><input class="field ur-verdi" id="simPort" value="47809"></label>
      <label class="sim-felt"><span>${T('Legg 900000 til instansnumrene', 'Add 900000 to the instance numbers')}</span><input type="checkbox" id="simPluss" checked></label>
      <p class="op-tekst">${T('Andre på nettet kan da lese og skrive til simulatoren. Kjør den aldri på et nett med anlegg i drift. Port 47808 brukes av NABE selv, så Who-Is alene finner den ikke: bruk adressen med port.',
        'Others on the network can then read and write the simulator. Never run it on a network with a plant in operation. NABE itself uses port 47808, so Who-Is alone does not find it: use the address with the port.')}</p></div>`;
  const nettBody = () => !$('simNett')?.value ? {} : {nett: $('simNett').value, port: parseInt($('simPort').value, 10) || 47809, instans_pluss: $('simPluss').checked ? 900000 : 0};

  function ledig() {
    const l = leste();
    const fraLest = l.length
      ? `${l.map(d => `<label class="sim-rad"><input type="checkbox" data-ip="${esc(d.address)}" checked>
          <span>${esc(d.object_name || String(d.device_instance))}</span>
          <span class="sp-meta">${esc(adrVis(d.address))}, ${S.cache[d.address].length} ${T('punkter', 'points')}</span></label>`).join('')}
        <label class="sim-felt"><span>${T('Navn', 'Name')}</span><input id="simNavn" class="field" style="width:240px" value="${esc(l[0].object_name || '')}"></label>
        <label class="sim-felt"><span>${T('La sløyfer pendle (RT og SB)', 'Let loops hunt (RT and SB)')}</span><input type="checkbox" id="simPend"></label>
        ${nettFelt()}
        <div class="sim-knapper"><button type="button" class="btn primary" data-sim="start">${T('Start simulator', 'Start simulator')}</button></div>`
      : `<p class="op-tekst">${T('Les en enhet først, så kan den simuleres. Eller start en lagret simulering under.', 'Read a device first and it can be simulated. Or start a saved one below.')}</p>`;
    // The practice building stands first by itself, and is made anew every time.
    const filer = (sim.filer || []).filter(f => !window.nabeOving || !window.nabeOving.navn().includes(f.navn));
    const lagret = filer.length
      ? filer.map(f => `<div class="sim-lagret"><span>${esc(f.navn || f.fil)}</span>
          <span class="sp-meta">${f.enheter} ${T('enheter', 'devices')}, ${f.punkter} ${T('punkter', 'points')}, ${esc(dato(f.t))}</span>
          <span style="margin-left:auto;display:flex;gap:6px"><button type="button" class="btn" data-sim="fil" data-fil="${esc(f.fil)}">${T('Start', 'Start')}</button>
          <button type="button" class="btn" data-sim="slett" data-fil="${esc(f.fil)}" data-navn="${esc(f.navn || f.fil)}" title="${T('Slett', 'Delete')}">✕</button></span></div>`).join('')
      : `<p class="op-tekst">${T('Ingen lagrede simuleringer ennå. Hver simulering du starter lagres her.', 'No saved simulations yet. Every simulation you start is saved here.')}</p>`;
    const oving = window.nabeOving ? `<div class="sim-h">${esc(window.nabeOving.navn()[0])}</div><p class="op-tekst">${esc(window.nabeOving.om())}</p>
      <div class="sim-knapper"><button type="button" class="btn${l.length ? '' : ' primary'}" data-sim="oving">${T('Start', 'Start')}</button></div>` : '';
    return `${oving}<div class="sim-h">${T('Fra enhetene du har lest', 'From the devices you have read')}</div>${fraLest}
      <div class="sim-h">${T('Lagrede simuleringer', 'Saved simulations')}</div>${lagret}`;
  }

  // The adapter NABE was on before the simulator came with its own.
  let foer = '';
  async function start(body) {
    if (S.localAddr && !String(S.localAddr).startsWith('127.')) foer = String(S.localAddr).split(/[/:]/)[0];
    const r = await api('/api/sim/start', body);
    if (r.status !== 'done') { toast(r.error || T('Fikk ikke startet simulatoren', 'Could not start the simulator'), true); return false; }
    await hent();
    // The loopback is an adapter now; the page has to know it.
    if (typeof loadInterfaces === 'function') await loadInterfaces();
    await refreshStatus();
    sim.styr = {};
    toast(T(`Simulatoren går: ${(r.enheter || []).length} enheter på ${r.omrade}`, `The simulator is running: ${(r.enheter || []).length} devices on ${r.omrade}`));
    tegn();
    return true;
  }

  /* The practice building (nabe-oving.js): fresh every time, so the copy from the last time goes first. Then it is scanned like any other. */
  async function startOving(navn, enheter) {
    await hent();
    if (sim.kjorer && navn.includes(sim.navn)) { skann(); return; }
    if (sim.kjorer) {
      if (!await nabeBekreft(T(`Simulatoren går allerede med ${sim.navn}. Stoppe den og starte ${navn[0]}?`, `The simulator is already running ${sim.navn}. Stop it and start ${navn[0]}?`))) return;
      await stopp();
    }
    for (const f of (sim.filer || []).filter(f => navn.includes(f.navn))) await apiOk('/api/sim/slett', {fil: f.fil});
    if (await start({navn: navn[0], enheter, pendling: false})) skann();
  }

  async function stopp() {
    const omr = sim.omrade, ri = $('rangeInput');
    await apiOk('/api/sim/stopp', {});
    // The range was the simulator's, and there is nobody there now.
    if (omr && ri.value.trim() === omr) { ri.value = ''; savePrefs({range: ''}); ri.dispatchEvent(new Event('input', {bubbles: true})); }
    // What was found there goes with it.
    const igjen = S.devices.filter(d => !erSim(d.address));
    if (!igjen.length) clearDiscovery();
    else { S.devices = igjen; if (S.activeDev && erSim(S.activeDev.address)) clearDiscovery(); renderDevices(); }
    await hent();
    if (typeof loadInterfaces === 'function') await loadInterfaces();
    await refreshStatus();
    // Back to the adapter the PC is really on.
    const k = kort.find(x => x.ip === foer) || kort[0];
    if (k && (!S.connected || String(S.localAddr || '').startsWith('127.'))) await connectTo(k.cidr || k.ip, {quiet: true});
    toast(T('Simulatoren er stoppet', 'The simulator is stopped'));
    tegn();
  }

  function skann() {
    lag.hidden = true;
    if (paaNett()) {
      // Own ports are not reached by a sweep: each is asked directly, like any device typed in by hand.
      window.nabeLeggInn.sporOgLeggTil(sim.enheter.map(e => ({address: e.address, device_instance: e.device_instance})));
      return;
    }
    const ri = $('rangeInput');
    ri.value = sim.omrade;
    ri.dispatchEvent(new Event('input', {bubbles: true}));
    // A quick sweep: broadcasts do not reach 127.0.0.x, the devices answer a direct question.
    if ([...$('modeSel').options].some(o => o.value === 'unicast_fast')) {
      $('modeSel').value = 'unicast_fast';
      $('modeSel').dispatchEvent(new Event('change'));
    }
    (async () => {
      if (!S.connected && typeof connectTo === 'function') await connectTo('127.0.0.1/8', {quiet: true});
      $('scanBtn').click();
    })();
  }

  lag.addEventListener('click', async (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lag.hidden = true; return; }
    const k = e.target.closest('[data-sim]');
    if (!k) return;
    const hva = k.dataset.sim;
    if (hva === 'start') {
      const valgte = [...lag.querySelectorAll('input[data-ip]:checked')].map(x => x.dataset.ip);
      const enheter = bygg(valgte);
      if (!enheter.length) { toast(T('Velg minst én enhet', 'Choose at least one device'), true); return; }
      await start({navn: $('simNavn')?.value.trim() || '', enheter, pendling: !!$('simPend')?.checked, ...nettBody()});
    } else if (hva === 'fil') await start({fil: k.dataset.fil, pendling: false});
    else if (hva === 'oving') { lag.hidden = true; await window.nabeOving.start(); }
    else if (hva === 'slett') {
      // Often the only thing left of a visit: what was read there, and it is on this PC only.
      if (!await nabeBekreft(T(`Slette «${k.dataset.navn}»? Det lagrede anlegget finnes bare på denne PC-en.`, `Delete “${k.dataset.navn}”? The saved site exists on this PC only.`), {ok: T('Slett', 'Delete')})) return;
      const r = await api('/api/sim/slett', {fil: k.dataset.fil});
      if (r.status === 'error') toast(r.error, true);
      await hent(); tegn();
    }
    else if (hva === 'stopp') await stopp();
    else if (hva === 'bruk') await bruk();
    else if (hva === 'normal') {
      const [address, objid] = k.dataset.k.split('|');
      if (await styr({address, objid, punkt: null})) tegn();
    }
    else if (hva === 'skann') skann();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !lag.hidden) { lag.hidden = true; e.stopPropagation(); }
  }, true);

  window.aapneSimulator = async () => { await hent(); tegn(); lag.hidden = false; };
  window.nabeSimulator = {bygg, tolkKurve, startOving};
  if ($('simBtn')) $('simBtn').onclick = () => { closeMenus(); window.aapneSimulator(); };

  // What the server says is running, now and whenever the page asks it for its status.
  hent();
  etter('refreshStatus', () => {
    const kjorer = !!(S.sim && S.sim.kjorer);
    chip.hidden = !kjorer;
    if (!kjorer) { sim.kjorer = false; sim.enheter = []; sim.omrade = ''; }
  });
})();
