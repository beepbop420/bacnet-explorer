/* NABE - EDE-eksport med valg.
   Grenser, min og maks, COV, alarmklasse og COV increment leses fra enheten rett før filen skrives. Eksporten kan
   gjelde den åpne enheten eller hele anlegget, med egen mal for nøkkelnavn og beskrivelsen delt etter |A|B|C|. */
'use strict';

(function eksport() {
  const STD = {les: true, abc: false, bom: false, mal: '', hele: false, utelat: []};
  let valg = Object.assign({}, STD);

  /* |A|B|C| i beskrivelsen. Uten streker går hele teksten i A. */
  function delAbc(tekst) {
    const t = String(tekst || '').trim();
    if (!t.includes('|')) return [t, '', ''];
    const d = t.replace(/^\|/, '').replace(/\|$/, '').split('|').map((x) => x.trim());
    return [d[0] || '', d[1] || '', d.slice(2).join(' ')];
  }

  function nokkel(mal, dev, p) {
    const type = String(p.type || '').toUpperCase().replace(/-/g, '_');
    if (!mal) return `OBJECT_${type}:${p.instance}`;
    return mal.replace(/\{enhet\}/gi, dev.object_name || dev.device_instance).replace(/\{enhetnr\}/gi, dev.device_instance)
      .replace(/\{navn\}/gi, p.name || '').replace(/\{type\}/gi, type).replace(/\{nr\}/gi, p.instance).replace(/[;\r\n]+/g, ' ');
  }

  /* Egenskapene EDE har kolonner for, lest i biter så en stor enhet kan avbrytes og ikke spør om alt på en gang. */
  async function hentEkstra(dev, rows, si) {
    const ut = {punkter: {}, cov: null};
    const ids = rows.map((p) => p.objid);
    for (let i = 0; i < ids.length; i += 120) {
      si(i, ids.length);
      const r = await api('/api/device/ede', {address: dev.address, device_instance: dev.device_instance, objids: ids.slice(i, i + 120)})
        .catch((e) => ({status: 'error', error: e.message}));
      if (r.status !== 'done') throw new Error(r.error || T('Kunne ikke lese egenskapene', 'Could not read the properties'));
      Object.assign(ut.punkter, r.punkter);
      if (r.cov !== null) ut.cov = r.cov;
    }
    return ut;
  }

  function alleEnheter() {
    return S.devices.filter((d) => erBacnet(d) && (S.cache[d.address] || []).length);
  }

  function lastNed(blob, navn) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = navn;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function kjor(si) {
    const hele = valg.hele, utelat = new Set(valg.utelat);
    const enheter = hele ? alleEnheter().map((d) => ({dev: d, rows: S.cache[d.address]})) : [{dev: S.activeDev, rows: actionRows()}];
    const trygt = (t) => String(t || '').replace(/[^A-Za-z0-9ÆØÅæøå_.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
    const poster = [];
    let antall = 0, mislyktes = 0;
    for (const [n, {dev, rows}] of enheter.entries()) {
      const med = rows.filter((p) => !utelat.has(p.type) && !(p.unread && !String(p.name || '').trim()));          // an object without its name is no line in an EDE file
      if (!med.length) continue;
      let ekstra = null;
      if (valg.les && erBacnet(dev)) {
        try {
          ekstra = await hentEkstra(dev, med, (i, tot) => si(T(`${navnPaaEnhet(dev)} (${n + 1}/${enheter.length}): leser ${i} av ${tot}…`, `${navnPaaEnhet(dev)} (${n + 1}/${enheter.length}): reading ${i} of ${tot}…`)));
        } catch { mislyktes++; }
      }
      const {filer} = byggEde(dev, med, hele ? trygt(dev.object_name) : '', {ekstra, mal: valg.mal.trim(), abc: valg.abc});
      for (const [tekst, navn] of filer) {
        // BOM bare på hovedfilen og tekstene, og bare når det er valgt: noen verktøy vil ha # som første tegn
        const innhold = (valg.bom ? '﻿' : '') + tekst;
        poster.push([hele ? `${trygt(dev.object_name) || 'Device'}_${dev.device_instance}/${navn}` : navn, innhold]);
      }
      antall += med.length;
    }
    if (!antall) { toast(T('Ingen punkter å eksportere', 'No points to export'), true); return false; }
    if (hele) lastNed(lagZip(poster), `NABE_EDE_${dagNaa()}.zip`);
    else poster.forEach(([navn, tekst], i) => setTimeout(() => downloadText(tekst, navn, false), i * 350));
    const utenom = hele ? S.devices.filter(erBacnet).length - enheter.length : 0;
    toast(T(`${antall} punkter eksportert som EDE`, `${antall} points exported as EDE`)
      + (utenom > 0 ? T(`. ${utenom} ${utenom === 1 ? 'enhet' : 'enheter'} er ikke lest og er ikke med`, `. ${utenom} ${utenom === 1 ? 'device has' : 'devices have'} not been read and ${utenom === 1 ? 'is' : 'are'} not included`) : '') + halvtOrd(enheter.map((x) => x.dev.address))
      + (mislyktes ? T(`. ${mislyktes} enheter svarte ikke på tilleggsegenskapene, de kolonnene er tomme.`, `. ${mislyktes} devices did not answer for the extra properties, those columns are empty.`) : ''), !!mislyktes);
    return true;
  }

  function aapne() {
    if (!S.activeDev && !alleEnheter().length) { toast(T('Les en enhet først', 'Read a device first'), true); return; }
    valg = Object.assign({}, STD, loadPrefs().ede || {}, {hele: !S.activeDev});
    let lag = $('edeUtOverlay');          // sin egen: sammenligningen med en EDE-fil bor i edeOverlay, og mistet innmaten sin da eksporten lånte den
    if (!lag) {
      lag = document.createElement('div');
      lag.id = 'edeUtOverlay'; lag.className = 'gs-overlay'; lag.setAttribute('role', 'dialog'); lag.setAttribute('aria-modal', 'true');
      document.body.appendChild(lag);
      lag.addEventListener('click', (e) => { if (e.target === lag || e.target.closest('.gs-close')) lag.hidden = true; });
    }
    const typer = [...new Set((valg.hele ? alleEnheter().flatMap((d) => S.cache[d.address]) : (S.cache[S.activeDev.address] || [])).map((p) => p.type))].sort();
    const hake = (k, tekst, under) => `<label class="ek-valg"><input type="checkbox" data-v="${k}" ${valg[k] ? 'checked' : ''}><span>${tekst}${under ? `<small>${under}</small>` : ''}</span></label>`;
    lag.innerHTML = `<div class="gs-modal" style="max-width:560px"><div class="gs-head"><span class="lk-tittel">${T('Eksporter EDE', 'Export EDE')}</span>
        <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="ek-innhold">
        <div class="ek-seg">
          <label><input type="radio" name="ekHva" value="en" ${valg.hele ? '' : 'checked'} ${S.activeDev ? '' : 'disabled'}> ${T('Denne enheten', 'This device')} <small>${S.activeDev ? T(`${actionRows().length} punkter`, `${actionRows().length} points`) : ''}</small></label>
          <label><input type="radio" name="ekHva" value="hele" ${valg.hele ? 'checked' : ''}> ${T('Hele anlegget', 'The whole site')} <small>${((n, av) => T(n < av ? `${n} av ${av} enheter er lest, en mappe hver` : `${n} leste enheter, en mappe hver`, n < av ? `${n} of ${av} devices are read, a folder each` : `${n} devices read, a folder each`))(alleEnheter().length, S.devices.filter(erBacnet).length)}</small></label>
        </div>
        ${hake('les', T('Les grenser, min/maks, COV, alarmklasse og COV increment', 'Read limits, min/max, COV, notification class and COV increment'), T('Spør enheten før filen skrives. Tar litt tid på store enheter.', 'Asks the device before writing the file. Takes a while on large devices.'))}
        ${hake('abc', T('Del beskrivelsen etter |A|B|C|', 'Split the description by |A|B|C|'), T('Tre ekstra kolonner til slutt.', 'Three extra columns at the end.'))}
        ${hake('bom', T('UTF-8 med BOM', 'UTF-8 with BOM'), T('Når æøå blir feil i Excel. La den stå av for import i andre verktøy.', 'When æøå look wrong in Excel. Leave it off for import into other tools.'))}
        <label class="ek-felt"><span>${T('Mal for nøkkelnavn', 'Key name template')}</span><input class="field" data-v="mal" value="${esc(valg.mal)}" placeholder="OBJECT_{type}:{nr}" spellcheck="false">
          <small>{enhet} {enhetnr} {navn} {type} {nr}. ${T('Tom gir standard.', 'Empty gives the default.')}</small></label>
        <details class="ek-typer"><summary>${T('Utelat objekttyper', 'Leave out object types')}</summary>
          ${typer.map((t) => `<label><input type="checkbox" data-type="${esc(t)}" ${valg.utelat.includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</details>
        <div class="ek-status" id="ekStatus"></div>
        <div class="op-knapper"><button class="btn primary" id="ekKjor">${T('Eksporter', 'Export')}</button></div>
      </div></div>`;
    lag.hidden = false;
    lag.querySelectorAll('input[name="ekHva"]').forEach((r) => r.onchange = () => { valg.hele = r.value === 'hele'; });
    lag.querySelectorAll('[data-v]').forEach((el) => el.onchange = () => { valg[el.dataset.v] = el.type === 'checkbox' ? el.checked : el.value; });
    lag.querySelectorAll('[data-type]').forEach((el) => el.onchange = () => { valg.utelat = [...lag.querySelectorAll('[data-type]:checked')].map((x) => x.dataset.type); });
    $('ekKjor').onclick = async () => {
      const b = $('ekKjor');
      b.disabled = true;
      const {hele, ...husk} = valg;
      savePrefs({ede: husk});
      let ok = false;
      try { ok = await kjor((t) => { $('ekStatus').textContent = t; }); } finally { b.disabled = false; $('ekStatus').textContent = ''; }
      if (ok) lag.hidden = true;
    };
  }

  window.exportEDE = aapne;
  if ($('edeBtn')) $('edeBtn').onclick = aapne;
  window.nabeEksport = {delAbc, nokkel};
})();
