/* NABE - M-Bus: the energy meters.

   Heat, cooling, water and electricity meters hang on two wires, and a converter puts the wires on the network. A search asks the
   converter for the meters behind it, by address and by serial number, and each one becomes a device in the list with what it says:
   energy, power, flow, temperatures. The telegram names its own values, so there is nothing to import.

   A meter is read when somebody looks at it, and at most once a minute. Many of them run on a battery that is to last twelve years.
   Read only. Opened from the ⋯ menu, from «Valg» beside the search, or from the palette. */
'use strict';

(function mbus() {
  let melding = '', jobb = null, opptatt = false, sist = {omr: '', port: '', fra: 1, til: 250, baud: 2400};
  try { sist = {...sist, ...JSON.parse(localStorage.getItem('nabe.mbus') || '{}')}; } catch { /* the usual */ }
  const lag = document.createElement('div');
  lag.id = 'mbusOverlay'; lag.className = 'gs-overlay'; lag.setAttribute('role', 'dialog'); lag.setAttribute('aria-modal', 'true'); lag.setAttribute('aria-labelledby', 'muTittel'); lag.hidden = true;
  document.body.append(lag);
  const maalere = () => S.devices.filter((d) => d.protocol === 'mbus');

  function listeHtml() {
    const l = maalere();
    if (!l.length) return `<p class="sp-meta">${opptatt ? T('Målerne kommer inn her etter hvert som de svarer.', 'The meters appear here as they answer.') : T('Ingen målere ennå.', 'No meters yet.')}</p>`;
    return `<table class="sp-tab"><thead><tr><th>${T('Måler', 'Meter')}</th><th>${T('Fabrikat', 'Maker')}</th><th>${T('Serienummer', 'Serial number')}</th><th>${T('Adresse', 'Address')}</th><th></th></tr></thead><tbody>${l.map((d) => `<tr><td>${esc(d.model_name || d.object_name)}</td><td>${esc(d.vendor_name || '')}</td><td>${esc(d.serienummer || '')}</td><td>${esc(d.ip)}:${d.port}${String(d.unit).length > 3 ? '' : `, ${esc(d.unit)}`}</td><td class="mb-knapper"><button type="button" class="btn" data-mu="aapne" data-adr="${esc(d.address)}">${T('Åpne', 'Open')}</button></td></tr>`).join('')}</tbody></table>`;
  }
  function tegn() {
    lag.innerHTML = `<div class="gs-modal sp-modal mb-modal"><div class="gs-head"><span class="gd-tittel" id="muTittel">M-Bus</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="sp-kropp">
        <div class="mb-sek"><div class="mb-tittel">${T('Finn målere', 'Find meters')}</div>
          <p class="sp-meta">${T('Adressen er omformeren som setter målerbussen på nettet. Uten port prøves 10001, 4001 og 2001. Står det en SD-sentral og leser på samme omformer, kan svarene krasje mens du leter.', 'The address is the converter that puts the meter bus on the network. With no port, 10001, 4001 and 2001 are tried. If an SD system is reading on the same converter, the answers can collide while you search.')}</p>
          <div class="mu-felt"><label class="mu-omr">${T('IP eller område', 'IP or range')}<input class="field" id="muOmr" value="${esc(sist.omr || ($('rangeInput') ? $('rangeInput').value.split(/[\s,;]+/)[0] : ''))}" placeholder="10.0.0.20" spellcheck="false"></label>
            <label>${T('Port', 'Port')}<input class="field" id="muPort" value="${esc(sist.port)}" placeholder="${T('vanlige', 'usual')}" inputmode="numeric"></label>
            <label>${T('Adresser', 'Addresses')}<input class="field" id="muAdr" value="${sist.fra}-${sist.til}" spellcheck="false"></label>
            <label>${T('Hastighet', 'Speed')}<select class="field" id="muBaud"><option value="2400"${sist.baud === 2400 ? ' selected' : ''}>2400 baud</option><option value="300"${sist.baud === 300 ? ' selected' : ''}>300 baud</option></select></label>
            <button type="button" class="btn${opptatt ? '' : ' primary'}" data-mu="${opptatt ? 'stopp' : 'skann'}">${opptatt ? T('Stopp', 'Stop') : T('Let', 'Search')}</button></div>
          <p class="sp-meta" id="muMelding" role="status">${esc(melding)}</p></div>
        <div class="mb-sek" id="muListe">${listeHtml()}</div>
        <p class="sp-meta">${T('En måler leses når du ser på den, og høyst en gang i minuttet. Mange går på et batteri som skal vare i tolv år.', 'A meter is read when you look at it, and at most once a minute. Many run on a battery that is to last twelve years.')}</p>
      </div></div>`;
  }
  const sett = (m) => { melding = m; const e = $('muMelding'); if (e) e.textContent = m; };
  const api2 = async (sti, kropp) => (await fetch(sti, kropp === undefined ? {cache: 'no-store'} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(kropp)})).json();

  async function skann() {
    if (opptatt) return;
    const omr = $('muOmr').value.trim(), port = parseInt($('muPort').value, 10) || null, m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec($('muAdr').value), baud = parseInt($('muBaud').value, 10);
    if (!omr) { sett(T('Skriv adressen til omformeren.', 'Give the address of the converter.')); $('muOmr').focus(); return; }
    sist = {omr, port: port || '', fra: m ? Math.max(1, +m[1]) : 1, til: m ? Math.min(250, +(m[2] || m[1])) : 250, baud};
    try { localStorage.setItem('nabe.mbus', JSON.stringify(sist)); } catch { /* private window */ }
    opptatt = true; sett(T('Leter etter omformeren…', 'Looking for the converter…')); tegn();
    try {
      const st = await api2('/api/mbus/scan', {subnet: omr, port, fra: sist.fra, til: sist.til, tid: baud === 300 ? 3 : 1.2});
      if (st.status !== 'started') throw new Error(st.error || T('Fikk ikke startet letingen', 'Could not start the search'));
      jobb = st.job_id;
      for (let vist = 0; ;) {
        await new Promise((r) => setTimeout(r, 400));
        const j = await api2('/api/job/' + st.job_id), l = (j.result && j.result.devices) || j.devices || [];
        if (l.length > vist || j.status === 'done') { vist = l.length; if (l.length) mergeDevices(l, omr); window.__tegnNaa = true; try { renderDevices(); } finally { window.__tegnNaa = false; } const e = $('muListe'); if (e) e.innerHTML = listeHtml(); }
        if (j.status === 'running') { sett([vist ? T(`${vist} funnet`, `${vist} found`) : '', j.phase].filter(Boolean).join(', ')); continue; }
        if (j.status === 'error') throw new Error(j.error);
        sett(j.status === 'cancelled' ? T(`Stoppet. ${vist} funnet, de står i lista.`, `Stopped. ${vist} found, they are in the list.`)
          : l.length ? T(`${l.length} ${l.length === 1 ? 'måler svarte' : 'målere svarte'}.`, `${l.length} ${l.length === 1 ? 'meter answered' : 'meters answered'}.`)
            : j.result.open_hosts.length ? T('Omformeren er der, men ingen målere svarte. Sjekk at bussen har spenning, og prøv 300 baud på eldre målere.', 'The converter is there, but no meters answered. Check that the bus has power, and try 300 baud for older meters.')
              : T('Fant ingen M-Bus-omformer. Sjekk IP og port, og at omformeren står i åpen TCP (transparent).', 'Found no M-Bus converter. Check the IP and port, and that the converter is set to open TCP (transparent).'));
        break;
      }
    } catch (e) { sett(e.message); }
    opptatt = false; jobb = null; tegn();
  }
  const lukk = () => { lag.hidden = true; };
  lag.addEventListener('click', (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lukk(); return; }
    const b = e.target.closest('[data-mu]'); if (!b) return;
    if (b.dataset.mu === 'skann') skann(); else if (b.dataset.mu === 'stopp') { sett(T('Stopper…', 'Stopping…')); if (jobb) api2('/api/job/' + jobb + '/cancel', {}).catch(() => {}); } else if (b.dataset.mu === 'aapne') { lukk(); selectDevice(b.dataset.adr); }
  });
  lag.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') skann(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lag.hidden) { lukk(); e.stopPropagation(); } }, true);
  window.aapneMbus = () => { melding = opptatt ? melding : ''; tegn(); lag.hidden = false; setTimeout(() => $('muOmr')?.focus(), 30); };
  if ($('mbusBtn')) $('mbusBtn').onclick = () => { closeMenus(); window.aapneMbus(); };
})();
