/* NABE - what a bare number can be.

   Modbus gives 16 bits and no word about them, and a KNX address nobody imported a list for gives a value without a name. A technician
   reads them anyway: 217 in a room controller is 21.7 degrees, 65411 is minus 125, two registers side by side that make 231.4 are a
   float. This does the same reading. The best guess stands in the table, in the column where the description would have been, and in
   the inspector every reading that makes sense is listed with a button that makes it so.

   A guess is always said to be one, and nothing is changed before somebody presses. */
'use strict';

(function register() {
  const raa = (p) => !!p && !!p.modbus && /^(HR|IR|CO|DI)\d+$/.test(p.name || ''), raaKnx = (p) => !!p && !!p.knx && (!p.name || p.name === p.knx.ga);
  const buf = new DataView(new ArrayBuffer(8));
  const flyt = (a, b, bytt) => { buf.setUint16(0, bytt ? b : a); buf.setUint16(2, bytt ? a : b); return buf.getFloat32(0); };
  const s16 = (v) => (v > 32767 ? v - 65536 : v);
  const tall = (v, d) => visTall(v, d);

  // The register beside it, in the same table of the device.
  function nabo(p, steg) { const f = p.modbus.function, a = p.modbus.address + steg; return (nabo.kart && nabo.for_ === S.points ? nabo.kart : (nabo.for_ = S.points, nabo.kart = new Map((S.points || []).filter((q) => q.modbus).map((q) => [`${q.modbus.function}|${q.modbus.address}`, q])))).get(`${f}|${a}`); }
  const verdi = (p) => (p && typeof p.value === 'number' && Number.isInteger(p.value) && p.value >= 0 && p.value <= 65535 ? p.value : null);
  const fornuftig = (x) => Number.isFinite(x) && Math.abs(x) >= .01 && Math.abs(x) < 1e6;

  /* Every reading that makes sense, the likeliest first. `felter` is what is written in the register map when it is chosen. */
  function tolk(p) {
    if (raaKnx(p)) return tolkKnx(p);
    const v = verdi(p); if (v === null || !raa(p) || !/holding|input/.test(p.modbus.function)) return [];
    const ut = [], s = s16(v), n = verdi(nabo(p, 1)), f = verdi(nabo(p, -1));
    if (n !== null) {
      const a = flyt(v, n), b = flyt(n, v), ok = (x) => fornuftig(x) && (v > 255 || n > 255);
      // Two whole numbers side by side make a float now and then too. It is only believed when it is of a size things have.
      if (ok(a) && v >= 0x3c00 && (v & 0x7fff) < 0x4a00) ut.push({p: 90, tekst: tall(a, Math.abs(a) < 100 ? 2 : 1), hva: T('desimaltall over to registre', 'a float over two registers'), felter: {type: 'f32', order: 'ABCD', scale: 1}});
      if (ok(b) && n >= 0x3c00 && (n & 0x7fff) < 0x4a00) ut.push({p: 88, tekst: tall(b, Math.abs(b) < 100 ? 2 : 1), hva: T('desimaltall over to registre, ordene byttet', 'a float over two registers, words swapped'), felter: {type: 'f32', order: 'CDAB', scale: 1}});
      if (v > 0 && v < 64 && n > 0 && !ut.length) ut.push({p: 34, tekst: tall(v * 65536 + n, 0), hva: T('teller over to registre', 'a counter over two registers'), felter: {type: 'u32', order: 'ABCD', scale: 1}});
    }
    if (f !== null) { const a = flyt(f, v), b = flyt(v, f); if ((fornuftig(a) && f >= 0x3c00 && (f & 0x7fff) < 0x4a00 && f > 255) || (fornuftig(b) && v >= 0x3c00 && (v & 0x7fff) < 0x4a00)) ut.push({p: 60, tekst: '', hva: T('andre halvdel av registeret foran', 'the second half of the register before'), felter: null}); }
    if (v === 65535 || v === 32768) ut.push({p: 95, tekst: '', hva: T('ikke tilkoblet eller ikke i bruk', 'not connected or not in use'), felter: null});
    const c1 = v >> 8, c2 = v & 255, tegn = (c) => c >= 32 && c < 127;
    if (tegn(c1) && tegn(c2) && [nabo(p, 1), nabo(p, -1)].some((q) => { const x = verdi(q); return x !== null && tegn(x >> 8) && tegn(x & 255) && /[a-z0-9 ]/i.test(String.fromCharCode(x >> 8, x & 255)); }) && /^[\w .\-/]{2}$/.test(String.fromCharCode(c1, c2))) ut.push({p: 70, tekst: `«${tekstFra(p)}»`, hva: T('tekst', 'text'), felter: null});
    if (v !== 0 && v !== 65535 && v !== 32768) {
      const t = s / 10;
      if (s >= -400 && s <= 1300 && Math.abs(s) >= 45) ut.push({p: s % 10 ? 66 : 48, tekst: tall(t, 1), hva: T('delt på 10, som de fleste temperaturer', 'divided by 10, as most temperatures are'), felter: {type: 's16', scale: .1, ...(t > -40 && t < 95 ? {unit: '°C'} : {})}});
      if (Math.abs(s) >= 500 && Math.abs(s) <= 12000 && s % 10) ut.push({p: 40, tekst: tall(s / 100, 2), hva: T('delt på 100', 'divided by 100'), felter: {type: 's16', scale: .01}});
      if (v > 32768 && v < 65535) ut.push({p: 64, tekst: tall(s, 0), hva: T('med fortegn', 'signed'), felter: {type: 's16', scale: 1}});
      if (v <= 100) ut.push({p: 38, tekst: `${tall(v, 0)} %`, hva: T('prosent', 'percent'), felter: {type: 'u16', scale: 1, unit: '%'}});
    }
    return ut.sort((a, b) => b.p - a.p);
  }
  function tekstFra(p) { let a = p, s = ''; for (let i = 0; i < 16; i++) { const q = nabo(a, -1), x = verdi(q); if (x === null || (x >> 8) < 32 || (x >> 8) > 126) break; a = q; } for (let i = 0; i < 16 && a; i++) { const x = verdi(a); if (x === null || (x >> 8) < 32) break; s += String.fromCharCode(x >> 8, (x & 255) || 32); a = nabo(a, 1); } return s.trim(); }

  /* A telegram says how long it is, and the length says which kinds it can be. */
  function tolkKnx(p) {
    const v = p.value, ut = []; if (typeof v !== 'number') return p.type === 'binary-value' ? [{p: 90, tekst: '', hva: T('av eller på', 'on or off'), felter: {dpt: '1.001'}}] : [];
    if (p.knx.lengde === 2) {
      if (v > 4 && v < 40) ut.push({p: 90, tekst: `${tall(v, 1)} °C`, hva: T('temperatur', 'temperature'), felter: {dpt: '9.001'}});
      if (v >= 300 && v <= 3000) ut.push({p: 80, tekst: `${tall(v, 0)} ppm`, hva: T('CO₂', 'CO₂'), felter: {dpt: '9.008'}});
      if (v >= 0 && v < 100000 && (v >= 40 || v < 4)) ut.push({p: 60, tekst: `${tall(v, 0)} lx`, hva: T('lysstyrke', 'brightness'), felter: {dpt: '9.004'}});
      if (v >= 10 && v <= 100) ut.push({p: 50, tekst: `${tall(v, 0)} %`, hva: T('luftfuktighet', 'humidity'), felter: {dpt: '9.007'}});
    } else if (p.knx.lengde === 1) {
      ut.push({p: 80, tekst: `${tall(v / 2.55, 0)} %`, hva: T('pådrag, dimming eller persienne', 'output, dimming or blinds'), felter: {dpt: '5.001'}}, {p: 40, tekst: tall(v, 0), hva: T('et tall fra 0 til 255', 'a number from 0 to 255'), felter: {dpt: '5.010'}});
    }
    return ut;
  }

  // What stands in the table instead of a description that says nothing.
  function tekst(p) {
    if (!raa(p) && !raaKnx(p)) return null;
    const l = tolk(p), b = l[0], fra = p.knx && p.knx.fra ? T(`, sagt av ${p.knx.fra}`, `, said by ${p.knx.fra}`) : '';
    if (!b) return p.knx ? T('hørt på bussen', 'heard on the bus') + fra : '';
    return (b.felter ? T('kan være ', 'may be ') : '') + (b.tekst ? b.tekst + (b.felter && b.felter.unit === '°C' ? ' °C' : '') : b.hva) + fra;
  }

  function boks() {
    const p = S.pointIndex && S.pointIndex.get(S.selected), rot = $('inspector'); if (!p || !rot || !(raa(p) || raaKnx(p)) || rot.querySelector('.rg-sect')) return;
    const l = tolk(p), etterEl = rot.querySelector('.ting-fakta') || rot.querySelector('.insp-sub'); if (!l.length || !etterEl) return;
    const d = document.createElement('div'); d.className = 'rg-sect';
    d.innerHTML = `<h4>${T('Hva kan det være', 'What it may be')}</h4>${l.map((x, i) => `<div class="rg-rad">${x.tekst ? `<b>${esc(x.tekst)}</b>` : ''}<span>${esc(x.hva)}</span>${x.felter ? `<button type="button" class="btn" data-rg="${i}">${T('Bruk', 'Use')}</button>` : ''}</div>`).join('')}`;
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rg]'); if (!b) return; b.disabled = true;
      const adr = S.activeDev.address, knx = !!p.knx, r = await api(knx ? '/api/knx/punkt' : '/api/modbus/punkt', {address: adr, objid: p.objid, felter: l[+b.dataset.rg].felter}).catch((x) => ({status: 'error', error: x.message}));
      if (r.status !== 'done') { toast(r.error || T('Fikk ikke lagret', 'Could not save'), true); b.disabled = false; return; }
      toast(T('Lagret i registerkartet. Gi punktet et navn med Rediger.', 'Saved in the register map. Give the point a name with Edit.'));
      if (window.nabeOrientering) window.nabeOrientering.maal.delete(`${adr}|${p.objid}`);
      delete S.cache[adr]; if (!staarPaa(adr)) return; const objid = p.objid; await selectDevice(adr, {force: true}); if (typeof selectPoint === 'function') selectPoint(objid);
    });
    etterEl.after(d);
  }
  if (typeof etter === 'function') etter('renderInspector', boks);

  /* KNX talks when it wants to, so how long ago it said something is half of what it says. */
  setInterval(() => {
    if (document.hidden || !S.activeDev || S.activeDev.protocol !== 'knx') return;
    for (const td of document.querySelectorAll('#pointsWrap td.c-sist')) { const p = S.pointIndex.get(td.parentElement.dataset.o), t = p && p.sist ? siden(p.sist) : ''; if (td.textContent !== t) td.textContent = t; }
  }, 2000);
  const siden = (t) => { const s = Math.max(0, Date.now() / 1000 - t); return s < 3 ? T('nå', 'now') : s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : s < 129600 ? `${Math.round(s / 3600)} ${T('t', 'h')}` : `${Math.round(s / 86400)} ${T('d', 'd')}`; };

  window.nabeRegister = {tolk, tekst, raa, raaKnx, siden};
})();
