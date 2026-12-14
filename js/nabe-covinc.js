/* NABE - COV increment on many objects at once.
   The increment decides how much an analog value must move before the device
   sends a notification. Too fine floods the network, too coarse hides what
   happens. Mark the points, see what each has today, type one value or take a
   suggestion per unit, and write. Every write goes through /api/write: the
   read-only lock stops it and the write log keeps it. */
'use strict';

(function covInkrement() {
  const ANALOG = /^analog-(input|output|value),/;
  /* Et fornuftig utgangspunkt per enhet. Ukjent enhet får ingen gjetning. */
  const FORSLAG = [[/^°[CF]$|^K$/, 0.2], [/^%/, 1], [/^kPa$/, 0.5], [/^Pa$/, 5], [/^bar$/, 0.05], [/^ppm$/, 20],
                   [/^m³\/h$|^m3\/h$/, 50], [/^l\/s$|^L\/s$/, 5], [/^kW$/, 0.5], [/^V$/, 0.1], [/^Hz$/, 0.5]];
  const forslag = (enhet) => {
    const t = FORSLAG.find(([re]) => re.test(String(enhet || '').trim()));
    return t ? t[1] : null;
  };
  const tall = (s) => {
    const v = Number(String(s).trim().replace(',', '.'));
    return String(s).trim() !== '' && isFinite(v) && v >= 0 ? v : null;
  };
  const pent = (x) => { const e = Math.pow(10, Math.floor(Math.log10(x))), m = x / e; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e; };
  /* Ut fra hvordan verdien faktisk beveget seg: et inkrement litt over det den flytter seg i hvert skritt av ren støy,
     så meldingene kommer når noe skjer og ikke for hver prikk. Står den helt stille, sier funksjonen ikke noe. */
  function foreslaaInkrement(verdier) {
    const v = verdier.filter((x) => typeof x === 'number' && isFinite(x));
    if (v.length < 8) return null;
    const steg = v.slice(1).map((x, i) => Math.abs(x - v[i])).sort((a, b) => a - b);
    const p90 = steg[Math.floor(0.9 * (steg.length - 1))];
    if (!(p90 > 0)) return null;
    return Number(pent(p90 * 2).toPrecision(2));
  }
  const analoge = () => selectedVisible().filter(p => ANALOG.test(p.objid));

  const lag = document.createElement('div');
  lag.id = 'covincOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);
  let rader = [], dev = null, opptatt = false;
  const lukk = () => { if (!opptatt) lag.hidden = true; };

  async function lesNaa() {
    const ut = new Map();
    for (let i = 0; i < rader.length; i += 100) {
      const r = await api('/api/device/ede', {address: dev.address, device_instance: dev.device_instance,
        objids: rader.slice(i, i + 100).map(x => x.objid)});
      if (!r || r.status === 'error') throw new Error((r && r.error) || T('Fikk ikke lest', 'Could not read'));
      for (const [o, v] of Object.entries(r.punkter || {})) if (v.covinc !== undefined && v.covinc !== null) ut.set(o, v.covinc);
    }
    for (const x of rader) x.naa = ut.has(x.objid) ? ut.get(x.objid) : null;
  }

  function tegn() {
    $('ciRader').innerHTML = rader.map((x, i) => `<tr><td>${esc(x.navn)}</td><td class="t">${x.naa === null ? '—' : esc(String(Number(Number(x.naa).toFixed(4))))}</td>
      <td>${esc(x.enhet)}</td><td class="t"><input class="field ci-ny" data-i="${i}" inputmode="decimal" value="${esc(x.ny)}"${x.naa === null ? ' disabled' : ''}></td>
      <td>${esc(x.svar || (x.naa === null ? T('har ikke egenskapen', 'has no such property') : ''))}</td></tr>`).join('');
    $('ciRader').querySelectorAll('.ci-ny').forEach(f => f.oninput = () => { rader[+f.dataset.i].ny = f.value; });
  }

  async function skriv() {
    const endre = rader.filter(x => x.naa !== null && String(x.ny).trim() !== '');
    if (!endre.length) return toast(T('Ingen nye verdier å skrive', 'No new values to write'), 'err');
    if (endre.some(x => tall(x.ny) === null)) return toast(T('Inkrementet må være et tall, 0 eller større', 'The increment must be a number, 0 or more'), 'err');
    if (!await nabeBekreft(T(`Skrive COV-inkrement til ${endre.length} objekter på ${dev.object_name || dev.address}?`,
                             `Write COV increment to ${endre.length} objects on ${dev.object_name || dev.address}?`), {hold: true})) return;
    opptatt = true;
    $('ciSkriv').disabled = true;
    let ok = 0;
    for (const x of endre) {
      try {
        const r = await api('/api/write', {address: dev.address, objid: x.objid, prop: 'cov-increment', value: tall(x.ny)});
        if (r && r.status !== 'error') { ok++; x.svar = T('skrevet', 'written'); }
        else x.svar = (r && r.error) || T('avvist', 'rejected');
      } catch (e) { x.svar = e.message || String(e); }
      tegn();
    }
    try { await lesNaa(); } catch { /* what was written still stands in the table */ }
    opptatt = false;
    $('ciSkriv').disabled = false;
    tegn();
    toast(`${ok} / ${endre.length} ${T('skrevet', 'written')}`, ok === endre.length ? undefined : 'err');
  }

  /* Leser punktene hvert sekund i et halvt minutt og foreslår ut fra det den ser. */
  async function maal() {
    if (opptatt) return;
    opptatt = true;
    $('ciMaal').disabled = true;
    const maalbare = rader.filter((x) => x.naa !== null);
    const hist = new Map(maalbare.map((x) => [x.objid, []]));
    try {
      for (let i = 0; i < 30; i++) {
        $('ciFremdrift').textContent = T(`Leser… ${30 - i} s`, `Reading… ${30 - i} s`);
        const r = await api('/api/poll', {targets: {[dev.address]: maalbare.map((x) => x.objid)}});
        const v = ((r && r.values) || {})[dev.address] || {};
        for (const [o, h] of hist) if (typeof v[o] === 'number') h.push(v[o]);
        await new Promise((res) => setTimeout(res, 1000));
        if (lag.hidden) break;
      }
      let n = 0, stille = 0;
      for (const x of maalbare) {
        const f = foreslaaInkrement(hist.get(x.objid));
        if (f === null) { stille++; const u = forslag(x.enhet); if (u !== null) { x.ny = String(u).replace('.', SPRAAK === 'en' ? '.' : ','); n++; } continue; }
        x.ny = String(f).replace('.', SPRAAK === 'en' ? '.' : ','); n++;
      }
      tegn();
      $('ciFremdrift').textContent = stille ? T(`${stille} beveget seg ikke, de fikk forslag etter enhet`, `${stille} did not move, they got a suggestion by unit`) : '';
      if (!n) toast(T('Ingenting å foreslå', 'Nothing to suggest'));
    } catch (e) {
      toast(e.message || String(e), 'err');
    } finally {
      opptatt = false;
      if ($('ciMaal')) $('ciMaal').disabled = false;
    }
  }

  async function aapne() {
    const valgt = analoge();
    if (!valgt.length || !S.activeDev) return toast(T('Marker en eller flere analoge punkter først', 'Select one or more analog points first'), 'err');
    dev = S.activeDev;
    rader = valgt.slice(0, 400).map(p => ({objid: p.objid, navn: p.name || p.objid, enhet: p.unit_symbol || '', naa: null, ny: '', svar: ''}));
    lag.innerHTML = `<div class="gs-modal ci-modal"><div class="gs-head"><span class="gd-tittel">${T('COV-inkrement', 'COV increment')}</span>
        <button type="button" class="gs-close" style="margin-left:auto"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="ek-innhold"><div class="ur-note">${T('Hvor mye verdien må endre seg før enheten sier fra. Tomt felt blir ikke skrevet.',
        'How much the value must move before the device sends a notification. Empty fields are not written.')}</div>
        <div class="ur-rad"><label class="ur-felt">${T('Samme verdi for alle', 'Same value for all')}<input class="field ur-verdi" id="ciAlle" inputmode="decimal"></label>
          <button type="button" class="btn" id="ciFyll">${T('Fyll ut', 'Fill in')}</button>
          <button type="button" class="btn" id="ciForslag">${T('Foreslå etter enhet', 'Suggest by unit')}</button>
          <button type="button" class="btn" id="ciMaal">${T('Foreslå etter svingning', 'Suggest from movement')}</button><span id="ciFremdrift" class="ur-note"></span></div>
        <div class="sp-rull"><table class="sp-tab"><thead><tr><th>${T('Punkt', 'Point')}</th><th class="t">${T('Nå', 'Now')}</th><th>${T('Enhet', 'Unit')}</th>
          <th class="t">${T('Ny', 'New')}</th><th></th></tr></thead><tbody id="ciRader"><tr><td colspan="5">${T('Leser…', 'Reading…')}</td></tr></tbody></table></div>
        <div class="op-knapper"><button type="button" class="btn primary" id="ciSkriv" disabled>${T('Skriv', 'Write')}</button></div></div></div>`;
    lag.querySelector('.gs-close').onclick = lukk;
    $('ciFyll').onclick = () => { for (const x of rader) if (x.naa !== null) x.ny = $('ciAlle').value.trim(); tegn(); };
    $('ciForslag').onclick = () => {
      let n = 0;
      for (const x of rader) { const f = forslag(x.enhet); if (x.naa !== null && f !== null) { x.ny = String(f).replace('.', SPRAAK === 'en' ? '.' : ','); n++; } }
      tegn();
      if (!n) toast(T('Ingen kjente enheter å foreslå for', 'No known units to suggest for'));
    };
    $('ciMaal').onclick = maal;
    $('ciSkriv').onclick = skriv;
    lag.hidden = false;
    try {
      await lesNaa();
      tegn();
      $('ciSkriv').disabled = false;
    } catch (e) {
      $('ciRader').innerHTML = `<tr><td colspan="5">${esc(e.message || String(e))}</td></tr>`;
    }
  }

  const knapp = () => { const b = $('selCov'); if (b) b.hidden = !analoge().length; };
  etter('renderPoints', knapp);
  if ($('selCov')) $('selCov').onclick = aapne;
  window.nabeCovinc = {aapne, forslag, foreslaaInkrement};
})();
