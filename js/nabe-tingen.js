/* NABE - one thing, and what it is a part of.

   The panel to the right is about the one that was picked. What it says and what it was told to hold stand first, then how it got there,
   and then the thing itself: a piece of the same drawing, stood on end, with the parts along the duct or the pipe in the order the air or
   the water meets them. Every part is a way to the next one, so a plant can be walked through from the air intake to the room without
   letting go of it, and the strand stays where it is while the page about it changes.

   The curve is made of what NABE has kept since the device was opened (nabe_historie.py), so it is there at once. A press on it turns the
   whole plant back to that moment.

   Which parts there are and where in the air they sit is worked out in nabe-skjema.js, and drawn with the symbols of nabe-tegning.js.
   Nothing is read from a device here, but for the trend log a controller has of the very point that is looked at. */
'use strict';

(function tingen() {
  const tk = () => window.nabeTolk, sk = () => window.nabeSkjema, tg = () => window.nabeTegning.deler;
  const tall = (p) => (p && typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null);
  const stor = (t) => (t ? t[0].toUpperCase() + t.slice(1) : '');
  const farge = (t) => tg().farge(typeof t === 'number' ? t : NaN);
  const klem = (a, x, b) => Math.max(a, Math.min(b, x));
  const adr = () => (S.activeDev ? S.activeDev.address : '');
  const valgt = () => (S.selected && S.pointIndex ? S.pointIndex.get(S.selected) : null);
  const UTEN = /^(trend-log|event-log|notification-class|device|file|program|structured-view|schedule|calendar|event-enrollment|averaging|group|global-group|network-port|characterstring|date|time-|bitstring|octetstring|binary-lighting|life-safety|access-door|load-control|channel)/;

  /* ------------------------------------------------------------ what a part is called
     «Pådrag tilluftsvifte» is what the point is. The thing itself is the supply fan. */
  const ROLLEORD = /^(pådrag|driftssignal|driftsmelding|driftstatus|drift|start|vender|feil|trykkfall|trykktap|signal|styring|utgang|stilling|posisjon|status|output|running|run|command|position)\s+(for |til |på |of |to )?(?=\p{L})/iu;
  const TALLISTE = /(^|[\s,;(])\d{1,2}\s*=\s*\S/;                         // «1=Av 2=På 3=Auto» tells what it can say, and not what it is
  const beskr = (p) => { const t = String((p && p.description) || '').replace(/^SD[0-9A-Z]{2}\s+/, '').trim(); return TALLISTE.test(t) ? '' : t; };
  // What a part is called: by the plant, else by what its tag says, else by the tag.
  const ROLLESLUTT = /(?<=\p{L})\s+(output|run(ning)?( status)?|start|status|signal|command|position|feedback|switch|fault)$/iu;    // «Heat recovery output», the other way about
  const rent = (t) => stor(String(t || '').replace(ROLLEORD, '').replace(ROLLESLUTT, '').trim());
  const tagNavn = (p) => { const d = sk().delFor(p, adr()); return tk().sagt(tk().tolkPunkt(p), d ? d.plass : '', d ? d.sys : ''); };
  const delNavn = (k) => { const h = sk().hoved(k), A = sk().ART[k.art]; return k.merkeTekst || (k.kalt ? T(...k.kalt) : '') || rent(TALLISTE.test(k.beskr || '') ? '' : String(k.beskr || '').replace(/^SD[0-9A-Z]{2}\s+/, '')) || (h && !(k.pkt.alarm || []).includes(h) ? rent(tagNavn(h)) : A ? T(...A) : '') || sk().H.merke(k); };
  const ordFor = (p) => { const x = tk().tolkPunkt(p), R = sk().ROLLENAVN[x.rolle]; return tk().sagt(x) || beskr(p) || (R ? T(...R) : punktNavn(p)); };
  /* Everything that is known of a part, each with what it is to the part and not with its whole name: that is already said above it. */
  // «Feil på spjeld rom B214» is «Feil» where the damper of that room is what stands over it.
  const uten = (n, ...vekk) => {
    let t = String(n || ''); for (const v of vekk) if (v && v.length > 1) t = t.replace(new RegExp(`(^|[\\s,])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s,])`, 'i'), '$1');
    for (let f = ''; f !== t;) { f = t; t = t.replace(/\s+(?=[\s,])/g, '').replace(/^[\s,.:-]+|[\s,.:-]+$/g, '').replace(/\s+(på|i|for|til|av|of|on|in|the)$/i, ''); } return stor(t.length > 2 ? t : String(n || ''));
  };
  function punktene(k) {
    const R = sk().ROLLENAVN, ut = [], tatt = new Set(), legg = (p, n) => { if (p && p.objid && !tatt.has(p.objid)) { tatt.add(p.objid); ut.push({p, n: n || ordFor(p)}); } };
    for (const [r, v] of Object.entries(k.pkt || {})) if (v && !Array.isArray(v)) legg(v, R[r] ? T(...R[r]) : '');
    for (const p of (k.pkt && k.pkt.alarm) || []) legg(p, tk().alarmNavn(p));
    for (const l of Object.values(k.pkt || {})) if (Array.isArray(l)) for (const p of l) legg(p);
    return ut;
  }
  const harPunkt = (k, o) => !!k && Object.values(k.pkt || {}).flat().some((p) => p && p.objid === o);

  /* ------------------------------------------------------------ the symbols, small enough to stand on a line */
  const X = 28, Y = 23;
  const FOLER = '<path class="tg-kant" d="M25 23H46"/>';                      // a sensor is a pin through the wall of the pipe
  function hjul(vtype, f) {
    if (vtype === 'kryss') return `<path class="tg-maskin tg-kant" d="M28 6L45 23 28 40 11 23z"/><path class="tg-tynn svak" d="M19.500 14.500L36.500 31.500M36.500 14.500L19.500 31.500"/>`;
    if (vtype === 'vaeske') return `<g transform="translate(28 23) scale(.6)">${tg().spole(0, 0, 48, false, f > 0)}</g>`;
    const pl = Array.from({length: 8}, (_, i) => `M22 ${-7 + i * 9}l12 -4`).join('');
    return `<g transform="rotate(90 28 23)"><rect class="tg-maskin" x="19" y="1" width="18" height="44" rx="8"/><g clip-path="url(#tiHjul)"><g class="tg-lameller${f ? ' gaar' : ''}"${f ? ` style="--tid:${(1.5 - f * 1.15).toFixed(2)}s"` : ''}><path stroke="var(--tg-strek)" d="${pl}"/></g></g></g>`;
  }
  const RAMME = '<rect class="tg-maskin" x="12" y="9" width="32" height="28" rx="9"/>';
  const SMAA = {
    energimaaler: '<rect class="tg-maskin" x="13" y="12" width="30" height="22" rx="7"/><path class="tg-tynn" d="M19 26v-6M24 26v-3M28 26v-8M33 26v-4M37 26v-6"/>',
    kompressor: '<circle class="tg-maskin" cx="28" cy="23" r="14"/><path class="tg-tynn" d="M17 14.500L40.500 18M17 31.500L40.500 28"/>',
    kuldekrets: `${RAMME}<path class="tg-tynn" d="M20 22v-1a4 4 0 0 1 4-4h9M30 14l3 3-3 3M36 24v1a4 4 0 0 1-4 4h-9M26 26l-3 3 3 3"/>`,
    bevegelse: '<path class="tg-tynn" d="M20 33a11 11 0 0 1 0-20M20 28.500a6 6 0 0 1 0-11M27 23h.1M34 17.500a6 6 0 0 1 0 11M34 13a11 11 0 0 1 0 20"/>',
    lys: '<path class="tg-tynn" d="M28 9.500a9 9 0 0 1 5 16.500v3.500h-10V26a9 9 0 0 1 5-16.500zM24.500 34h7"/>',
    vindu: '<path class="tg-tynn" d="M17 11h22v24H17zM28 11v24M17 23h22"/>',
    rom: '<rect class="tg-rute lys" x="11" y="11" width="34" height="24" rx="6"/>', ute: '<path class="tg-tynn" d="M15 28a6 6 0 0 1 2-11.600 8.500 8.500 0 0 1 16.400 1.600A5.300 5.300 0 0 1 38 28z"/>',
  };
  function symbol(l) {
    const k = l.k, D = tg(), H = sk().H, f = k ? window.nabeTegning.fart(k, H) : 0, a = l.art || (k && k.art), p = k && k.pkt ? k.pkt.paadrag : null, aapen = p ? (tall(p) || 0) > .5 : k ? H.iDrift(k) : false;
    if (l.tegn) return `${RAMME}<path class="tg-forbruk" transform="translate(28 23) scale(.78)" d="${l.tegn}"/>`;
    if (l.lys !== undefined && !SMAA[a]) return `<rect class="tg-rute${l.lys ? ' lys' : ''}" x="7" y="8" width="42" height="30" rx="8"/><path class="tg-forbruk${l.lys ? ' paalys' : ''}" transform="translate(28 23) scale(.78)" d="${l.forbruk}"/>`;
    if (a === 'vifte') return D.vifte(X, Y, 16, f);
    if (a === 'pumpe') return D.pumpe(X, Y, 13, f, true);
    if (a === 'ventil' || a === 'stengeventil') return D.ventil2(X, Y, aapen);
    if (a === 'spjeld') return `<g transform="rotate(90 28 23)">${D.spjeld(X, Y, 26, p && tall(p) !== null ? (tk().andel(p) || 0) / 100 : k && H.iDrift(k) ? 1 : 0)}</g>`;
    if (a === 'filter' && !l.vakt) return `<g transform="rotate(90 28 23)">${D.filter(X, Y, 32)}</g>`;
    if (a === 'varmebatteri' || a === 'kjolebatteri') { const v = l.vann || {}, paa = p ? tall(p) > .5 : v.ventil && v.ventil.pkt.paadrag ? (tall(v.ventil.pkt.paadrag) || 0) > .5 : v.pumpe ? H.iDrift(v.pumpe) : false; return `<g transform="translate(28 23) scale(.64)">${D.spole(0, 0, 48, a === 'kjolebatteri', paa)}</g>`; }
    if (a === 'gjenvinner') { const n = tk().andel(p); return hjul(l.vtype, n !== null ? (n > .5 ? klem(.1, n / 100, 1) : 0) : f); }
    if (SMAA[a]) return SMAA[a];
    if (D.KILDE[a]) return `${RAMME}<path class="${a === 'kjel' || a === 'elkjel' ? 'tg-fyll' : 'tg-strek'}" transform="translate(28 23) scale(.72)" d="${D.KILDE[a]}"/>`;
    return l.ror === null ? '' : FOLER;
  }

  /* ------------------------------------------------------------ the strands
     A strand is {nk, tittel, faner, fane, fart, ledd}. A link in it is {id, k, navn, kode, p, ror, f: [colour in, colour out], under, dor}.
     `ror` is what it hangs on: 'luft', 'vann' or nothing. */
  // A coil is known by the valve that feeds it. A guard on it is a part of it, and is not what it does.
  const vises = (k) => (['varmebatteri', 'kjolebatteri'].includes(k.art) && !k.pkt.pv && !k.pkt.paadrag && !k.pkt.drift && !k.pkt.start ? null : sk().hoved(k) || (k.pkt.alarm || [])[0] || null);
  const ledd = (k, mer = {}) => { const navn = mer.navn || delNavn(k), kode = mer.kode !== undefined ? mer.kode : k.kode || k.eier || ''; return {k, id: k.nokkel || kode || navn, navn, kode: kode === navn ? '' : kode, p: vises(k), ...mer}; };
  const inneholder = (l, o) => (!l.dor && !!l.p && l.p.objid === o) || harPunkt(l.k, o) || (l.under || []).some((u) => inneholder(u, o)) || (l.egne || []).some((q) => q.p.objid === o);

  // What the air or the water is at along the way: it changes in the machines, and holds between them.
  function farger(l, bytter, foerst) {
    const seg = [[]]; for (const x of l) { if (bytter(x)) seg.push([]); if (x.k && x.k.art === 'temp' && !bytter(x) && !x.utenom && tall(x.k.pkt.pv) !== null) seg[seg.length - 1].push(tall(x.k.pkt.pv)); }
    const g = seg.map((q, i) => (q.length ? q[0] : i === 0 && foerst !== undefined ? foerst : null)); let i = 0;
    for (const x of l) { if (bytter(x)) { x.f = [farge(g[i]), farge(g[i + 1])]; i++; } else x.f = [farge(g[i]), farge(g[i])]; }
  }

  function luft(s, o, side) {
    const L = sk().luftveien(s), H = sk().H, lag = (it) => { const v = it.v ? {pumpe: it.v.pumpe, ventil: it.v.ventil, tur: it.v.tur, retur: it.v.retur, frost: it.v.frost} : {}, vann = ['ventil', 'pumpe', 'tur', 'retur', 'frost'].map((r) => v[r]).filter(Boolean);
      return ledd(it.k, {ror: 'luft', art: it.typ === 'sensor' ? it.k.art : it.typ === 'rotor' ? 'vifte' : it.typ, vann: v, vtype: L.vtype, under: vann.map((k) => ledd(k, {ror: 'vann'})), ...(it.typ === 'varmebatteri' || it.typ === 'kjolebatteri' ? {id: it.k.nokkel || it.typ + (it.h || ''), navn: it.k.kode || it.k.beskr ? undefined : it.typ === 'kjolebatteri' ? T('Kjølebatteri', 'Cooling coil') : T('Varmebatteri', 'Heating coil')} : {})}); };
    const rens = (x) => { if (x.navn === undefined) x.navn = delNavn(x.k); utenKurs(x.under, x.navn); if (!x.p) { const u = (x.under || []).find((q) => q.k.art === 'ventil') || (x.under || [])[0]; x.p = u ? u.p : sk().hoved(x.k) || null; } return x; };
    const gj = L.gj ? [{k: L.gj, typ: 'gjenvinner'}] : [], inn = [...L.SL, ...gj, ...L.SR].map(lag).map(rens), ut = [...[...L.ER].reverse(), ...gj, ...[...L.EL].reverse()].map(lag).map(rens);
    const iInn = inn.some((x) => inneholder(x, o)), iUt = ut.some((x) => inneholder(x, o)), fane = side || (iInn || !iUt ? 'inn' : 'ut'), l = (fane === 'inn' ? inn : ut).slice();
    if (!l.length) return null;
    farger(l, (x) => ['gjenvinner', 'varmebatteri', 'kjolebatteri'].includes(x.art));
    const rom = s.rom ? s.rom.size : 0, gaar = Math.max(0, ...l.filter((x) => x.art === 'vifte').map((x) => window.nabeTegning.fart(x.k, H)));
    const dor = rom ? {id: 'rom', navn: rom === 1 ? T('Rommet', 'The room') : T(`${rom} rom`, `${rom} rooms`), kode: '', art: 'rom', ror: 'luft', f: fane === 'inn' ? [l[l.length - 1].f[1], l[l.length - 1].f[1]] : [l[0].f[0], l[0].f[0]], dor: () => sk().aapneRommene(s)} : null;
    if (dor) { if (fane === 'inn') l.push(dor); else l.unshift(dor); }
    // A point of the unit as a whole, a switch or a sum alarm, is on none of the ducts. It stands over them.
    const drivere = inn.flatMap((x) => ['varmebatteri', 'kjolebatteri'].includes(x.art) ? [{kald: x.art === 'kjolebatteri', ventil: x.k.pkt.paadrag || (x.vann.ventil && x.vann.ventil.pkt.paadrag), pumpe: x.vann.pumpe, etter: x.id}] : []);
    return {nk: `luft|${s.hus || ''}|${s.id}|${fane}`, slag: 'luft', tittel: s.id, fart: gaar, ledd: l, drivere, fane, faner: inn.length > 1 && ut.length > 1 ? [['inn', T('Tilluft', 'Supply')], ['ut', T('Avtrekk', 'Extract')]] : null, sys: s};
  }

  const delene = (q) => [...(q.sL || []), ...(q.sR || []), ...(q.maal || []), ...(q.avgassere || []), ...(q.annet || []), ...(q.nivaa || []), ...(q.felles || []), ...(q.pumper || []).map((x) => x.k), ...(q.ventiler || []).map((x) => x.k), ...(q.k ? [q.k] : [])];
  const har = (q, o) => !!q && delene(q).some((k) => harPunkt(k, o));
  const foerste = (l) => { const k = (l || []).find((x) => x.art === 'temp' && tall(x.pkt.pv) !== null); return k ? tall(k.pkt.pv) : null; };
  // Up from the main come the valve, the pump, the meter and the sensors of the flow; the way back has the same in the other order.
  function roret(q, tur) {
    const s = tur ? 'tur' : 'retur', v = q.ventiler.filter((x) => x.side === s).map((x) => x.k), p = q.pumper.filter((x) => (x.side === 'retur' ? 'retur' : 'tur') === s).map((x) => x.k), m = tur ? q.maal || [] : [];
    return (tur ? [...v, ...p, ...m, ...q.sL] : [...q.sR, ...p, ...v]).map((k) => ledd(k, {ror: 'vann', utenom: k.art === 'temp' && k.sted === 'ute'}));
  }
  const utenKurs = (l, navn) => { // what stands over a line is not said once more in it
     const re = navn && navn.length > 3 ? new RegExp(`(^|\\s+)${navn.replace(/[^\wæøåÆØÅ ]/g, '.')}(?=\\s|$)`, 'i') : null; if (re) for (const x of l) if (!x.dor && x.k) { const n = x.navn.replace(re, '').trim(); if (n.length > 2) x.navn = stor(n); } };
  function vann(s, o, systemer) {
    const H = sk().H, D = tg(), type = s.type, kald = type === 'kjoling';
    for (const g of sk().kretsene(type, systemer)) {
      const kurs = g.kol.find((q) => har(q, o)), stokk = !kurs && (har(g.hode, o) || har(g.tank, o) || g.kilder.some((u) => har(u, o)) || g.kar.some((k) => harPunkt(k, o)));
      if (kurs) {
        const q = kurs, t = roret(q, true), r = roret(q, false), tt = foerste(q.sL) ?? g.tur, tr = foerste(q.sR) ?? g.retur, gaar = Math.max(0, ...q.pumper.map((x) => window.nabeTegning.fart(x.k, H)), q.pumper.length ? 0 : tt !== null && (kald ? tt < 15 : tt > 26) ? .4 : 0);
        const til = {id: 'forbruk', navn: q.t1, kode: q.t2, ror: 'vann', lys: gaar > 0, forbruk: D.FORBRUK.find(([re]) => re.test(`${q.t1} ${q.t2} ${q.symbol || ''}${kald ? ' cool' : ''}`))[1], egne: q.annet.flatMap((k) => punktene(k))};
        const l = [...t, til, ...r]; utenKurs([...t, ...r], q.t1); let borte = false; for (const x of l) { if (x === til) { x.f = [farge(tt), farge(tr)]; borte = true; } else x.f = borte ? [farge(tr), farge(tr)] : [farge(tt), farge(tt)]; }
        if (g.hode) { const k = g.hode.sL.find((x) => x.art === 'temp' && x.pkt.pv) || delene(g.hode).find((x) => sk().hoved(x)); if (k) l.unshift({id: 'stokk', navn: g.hode.t1, kode: g.hode.t2, p: sk().hoved(k), ror: 'vann', tegn: D.FORBRUK.find(([re]) => re.test('hovedstokk'))[1], f: [farge(g.tur), farge(tt)], dor: () => velg(sk().hoved(k).objid)}); }
        return {nk: `vann|${q.id}|${q.t1}`, slag: 'vann', tittel: q.t1, under: q.t2, fart: gaar, ledd: l, drivere: q.ventiler.map((v) => ({kald, ventil: v.k.pkt.paadrag || v.k.pkt.pv, pumpe: q.pumper[0] && q.pumper[0].k})), sys: s};
      }
      if (stokk) {
        const h = g.hode || {t1: T('Hovedstokk', 'Main'), t2: '', sL: [], sR: [], pumper: [], ventiler: []}, l = [];
        for (const u of g.kilder) { const alle = delene(u).filter((k) => k !== u.k), k = u.k || {nokkel: `kilde:${u.id}:${u.nr}`, kode: '', art: u.art, pkt: {alarm: [], annet: []}}; l.push({...ledd(k, {navn: u.navn, kode: u.k ? u.k.kode || '' : u.id, art: u.art, ror: 'vann', under: [...new Set(alle)].map((x) => ledd(x, {ror: 'vann'}))}), f: [farge(foerste(u.sR) ?? g.retur), farge(foerste(u.sL) ?? g.tur)]}); }
        if (g.tank) l.push({id: 'tank', navn: g.tank.t1, kode: g.tank.t2 || '', art: 'tank', ror: 'vann', under: [...new Set([...(g.tank.nivaa || []), ...delene({...g.tank, nivaa: []})])].map((x) => ledd(x, {ror: 'vann'})), f: [farge(foerste(g.tank.sL) ?? g.tur), farge(g.tur)]});
        for (const x of l) if (!x.p) x.p = ((x.under || []).find((u) => u.k.art === 'temp') || (x.under || [])[0] || {}).p || null;
        l.push(...roret({...h, maal: h.maal || []}, true).map((x) => ({...x, f: [farge(g.tur), farge(g.tur)]})));
        // Out to the circuits, each with what it holds now.
        const ut = g.kol.filter((q) => delene(q).length); for (const q of ut.slice(0, 8)) { const k = q.sL.find((x) => x.art === 'temp') || q.pumper.map((x) => x.k)[0] || delene(q)[0], tt = foerste(q.sL) ?? g.tur, p = k && sk().hoved(k); if (!p) continue; const gaar = q.pumper.length ? q.pumper.some((x) => H.iDrift(x.k)) : true; l.push({id: 'kurs:' + q.id + q.t1, navn: q.t1, kode: q.t2, p, ror: 'vann', lys: gaar, forbruk: D.FORBRUK.find(([re]) => re.test(`${q.t1} ${q.t2} ${q.symbol || ''}${kald ? ' cool' : ''}`))[1], f: [farge(g.tur), farge(g.tur)], dor: () => velg(p.objid), tone: farge(tt)}); }
        l.push(...roret(h, false).map((x) => ({...x, f: [farge(g.retur), farge(g.retur)]})), ...g.kar.map((k) => ({...ledd(k, {ror: 'vann'}), f: [farge(g.retur), farge(g.retur)]}))); utenKurs(l, h.t1);
        return {nk: `stokk|${type}|${h.t2 || h.t1}`, slag: 'vann', tittel: h.t1, under: h.t2, fart: Math.max(.35, ...h.pumper.map((x) => window.nabeTegning.fart(x.k, H))), ledd: l, sys: s};
      }
    }
    return null;
  }

  // Heat is lifted from the one side to the other, so the strand goes from where it is taken to where it is given.
  function maskin(s, o) {
    const M = s.maskin, si = (k) => (p) => window.nabeMaskin.svar(M, k, p), side = (x, foerst) => (x ? [foerst ? x.inn : x.ut, ...x.pumper, x.strom, x.mengde, foerst ? x.ut : x.inn].filter(Boolean) : []), til = (k, f) => ({...ledd(k, {ror: 'vann', si: si(k)}), f: [farge(f), farge(f)]});
    const tK = M.kilde ? tall((M.kilde.inn || M.kilde.ut || {pkt: {}}).pkt.pv) : tall(M.ute && M.ute.pkt.pv), tL = tall((M.lever.ut || M.lever.inn || {pkt: {}}).pkt.pv), l = [];
    if (M.kilde) l.push(...side(M.kilde, true).map((k) => til(k, k.art === 'temp' ? tall(k.pkt.pv) : tK))); else if (M.ute) l.push({...ledd(M.ute, {art: 'ute', ror: null})});
    if (M.hode) l.push({...ledd(M.hode, {ror: 'vann', art: 'varmepumpe', si: si(M.hode), vist: M.trinn() ? stor(window.nabeMaskin.gjor(M)) : ''}), f: [farge(tK), farge(tL)]});
    for (const x of M.kretser) { const k = x.k || x.komp[0]; if (!k) continue; const under = x.k ? x.komp : x.komp.slice(1); l.push({...ledd(k, {ror: 'vann', si: si(k), vist: x.trinn() ? stor(window.nabeMaskin.kretsOrd(x)) : '', under: under.map((c) => ledd(c, {ror: 'vann', si: si(c)}))}), f: [farge(tL), farge(tL)]}); }
    l.push(...side(M.lever, false).map((k) => til(k, k.art === 'temp' ? tall(k.pkt.pv) : tL)));
    return {nk: `maskin|${s.id}`, slag: 'vann', tittel: M.varmer ? T('Varmepumpe', 'Heat pump') : T('Kjølemaskin', 'Chiller'), fart: M.hode && M.hode.gaar && M.hode.gaar() ? .5 : 0, ledd: l, sys: s};
  }

  /* The room: the air that comes in, what it is like in there, and what warms and cools it. */
  function rommet(r, o) {
    const en = (art, nb, eng, p, mer = {}) => { const l = (Array.isArray(p) ? p : [p]).filter(Boolean); if (!l.length) return []; const {sp, ...resten} = mer; return [{...ledd({nokkel: 'rom:' + art + nb, kode: '', art, kalt: [nb, eng], pkt: {[['spjeld', 'ventil'].includes(art) ? 'paadrag' : 'pv']: l[0], sp: sp || null, alarm: [], annet: l.slice(1)}}), ...resten}]; };
    const l = [...en('spjeld', 'Spjeld', 'Damper', [r.luft, ...(r.spjeld || [])], {ror: 'luft'}), ...en('mengde', 'Luftmengde', 'Air flow', [r.mengde, ...(r.mengder || [])], {ror: 'luft'}),
      ...en('temp', 'Temperatur', 'Temperature', r.temp, {sp: r.tempSp, ror: null, i: 1}), ...en('co2', 'CO₂', 'CO₂', r.co2, {sp: r.co2Sp, ror: null, i: 1}), ...en('bevegelse', 'Bevegelse', 'Movement', [r.bevegelse, ...(r.beveg || [])], {ror: null, i: 1}),
      ...en('lys', 'Lys', 'Light', [r.lys, ...(r.lysene || [])], {ror: null, i: 1}), ...en('lys', 'Lysnivå', 'Light level', r.lux, {ror: null, i: 1}), ...en('vindu', 'Vindu', 'Window', r.vindu, {ror: null, i: 1}),
      ...en('ventil', 'Varme', 'Heating', r.varme, {ror: 'vann', varm: 1}), ...en('ventil', 'Kjøling', 'Cooling', r.kjol, {ror: 'vann', kald: 1})];
    const med = new Set(l.flatMap((x) => punktene(x.k).map((q) => q.p.objid))), rest = (r.alle || []).concat(r.vendere || []).filter((p, i, a) => !med.has(p.objid) && a.indexOf(p) === i)
      .filter((p) => { const a = {vav: 'spjeld', radiator: 'ventil', lux: 'lys'}[tk().tolkPunkt(p).art] || tk().tolkPunkt(p).art, x = l.find((q) => q.k && q.k.art === a); if (x) x.k.pkt.annet.push(p); return !x; });
    if (rest.length) l.push({id: 'annet', navn: T('Annet i rommet', 'Also in the room'), kode: '', ror: null, i: 1, egne: rest.map((p) => ({p, n: ordFor(p)}))});
    for (const x of l) { const p = x.k && x.k.pkt.paadrag; x.f = x.kald ? [farge(8), farge(14)] : x.varm ? [farge(55), farge(35)] : [farge(null), farge(null)]; if (x.ror === 'vann' && p && !(tall(p) > .5)) x.f = [farge(null), farge(null)]; }
    if (l.length < 2) return null; const navn = tk().romKalt(r);
    return {nk: `rom|${r.hus || ''}|${r.rom}`, slag: 'rom', tittel: stor(navn) || T(`Rom ${r.rom}`, `Room ${r.rom}`), under: navn ? r.rom : '', fart: 0, ledd: l, aapne: () => sk().aapneRom(r.rom, r.hus), drivere: [{kald: false, ventil: r.varme}, {kald: true, ventil: r.kjol}].filter((x) => x.ventil)};
  }

  // The terminal it is wired to, and what else sits on it.
  function klemma(p) {
    const l = S.points.filter((q) => q.klemme && q.klemme[0] === p.klemme[0]); if (l.length < 2) return null; const kan = new Map(); for (const q of l) { if (!kan.has(q.klemme[1])) kan.set(q.klemme[1], []); kan.get(q.klemme[1]).push(q); }
    const rad = [...kan].map(([nr, q]) => { const h = q.find((x) => x.til) || q[0]; return {id: 'kanal:' + nr, navn: T(`Kanal ${nr}`, `Channel ${nr}`), kode: h.til ? h.til.n : /\b(kanal|channel) \d+/i.test(h.description || '') ? '' : h.description || '', p: h, ror: 'traad', art: '', egne: q.map((x) => ({p: x, n: ordFor(x)})), f: ['var(--tg-ytre)', 'var(--tg-ytre)']}; });
    return {nk: `klemme|${p.klemme[0]}`, slag: 'traad', tittel: T(`Klemme ${p.klemme[0]}`, `Terminal ${p.klemme[0]}`), under: String(p.klemme[2] || ''), fart: 0, ledd: rad};
  }

  // The rest of the same thing: a meter with its energy, its power and its two temperatures.
  function slekt(p) {
    const x = tk().tolkPunkt(p), kode = x.kode || x.eier; if (!kode) return null;
    const l = S.points.filter((q) => { if (!VERDITYPER.has(q.type)) return false; const y = tk().tolkPunkt(q); return (y.kode || y.eier) === kode && y.sys === x.sys && (y.hus || '') === (x.hus || ''); }); if (l.length < 2 || l.length > 40) return null;
    return {nk: `slekt|${x.sys}|${kode}`, slag: 'slekt', tittel: kode, under: x.sys || '', fart: 0, ledd: l.map((q) => ({id: q.objid, navn: ordFor(q), kode: '', p: q, ror: null, uten: true}))};
  }

  /* An M-Bus meter is one thing by itself: the water goes out warm and comes back colder, and what was let go of on the way has been counted.
     What it stored of earlier months, and the four signs it can give, are the meter's too. */
  function maaleren(p) {
    const alle = S.points.filter((q) => q.mbus), l = alle.filter((q) => q.mbus.slag !== 'status' && !q.mbus.lager && !q.mbus.art && !['tid', 'info', 'egen', ''].includes(q.mbus.slag)), rader = new Map(); if (l.length < 2) return null;
    for (const q of l) { if (!rader.has(q.mbus.slag)) rader.set(q.mbus.slag, []); rader.get(q.mbus.slag).push(q); }
    const med = (s) => rader.get(s), grad = (s) => (med(s) ? tall(med(s)[0]) : null), tur = grad('tur'), ret = grad('retur'), gaar = med('mengde') ? tall(med('mengde')[0]) : null, vann = !!med('mengde') || !!med('tur');
    const kort = (q) => String(q.name || '').split(',')[0], ledd1 = (s, mer = {}) => (med(s) ? [{id: 'mbus:' + s, navn: kort(med(s)[0]), kode: '', p: med(s)[0], ror: null, art: '', egne: med(s).slice(1).map((q) => ({p: q, n: String(q.name || '').split(', ').slice(1).join(', ') || q.name})), ...mer}] : []);
    const ror = (a, b) => ({ror: 'vann', f: [farge(a), farge(b === undefined ? a : b)]});
    const ut = vann ? [...ledd1('tur', ror(tur)), ...ledd1('mengde', {...ror(tur, ret === null ? tur : ret), art: 'energimaaler'}), ...ledd1('retur', ror(ret))] : [];
    for (const s of rader.keys()) if (!ut.some((x) => x.id === 'mbus:' + s)) ut.push(...ledd1(s));
    const tegn = alle.filter((q) => q.mbus.slag === 'status'), sier = tegn.filter((q) => q.value === 'active'); if (tegn.length) ut.push({id: 'mbus:status', navn: T('Målerens egen melding', 'What the meter reports'), kode: '', p: sier[0] || tegn[0], ror: null, art: '', vist: sier.length ? sier.map((q) => q.name).join(', ') : tegn.some((q) => q.value === null || q.value === undefined || q.value === '') ? T('Ikke lest', 'Not read') : T('Alt i orden', 'All in order'), egne: tegn.map((q) => ({p: q, n: q.name}))});
    if (!ut.some((x) => inneholder(x, p.objid))) ut.unshift({id: p.objid, navn: p.name || p.objid, kode: '', p, ror: null, uten: true});
    const n = /^(.*\S)\s+(\S*\d\S*)$/.exec(p.description || (S.activeDev && S.activeDev.object_name) || '');
    return {nk: 'mbus|' + adr(), slag: 'maaler', tittel: n ? n[1] : p.description || T('Måleren', 'The meter'), under: n ? n[2] : '', fart: gaar > 0 ? .45 : 0, ledd: ut};
  }

  const SIDE = {o: '', side: ''};
  function modell(p) {
    if (!p || !S.activeDev || !sk() || !S.points.length) return null; if (SIDE.o !== p.objid) { SIDE.o = p.objid; if (!SIDE.fast) SIDE.side = ''; SIDE.fast = false; }
    try {
      if (p.klemme) return klemma(p);
      if (p.mbus) return maaleren(p);
      const sy = sk().systemeneI(S.points, S.activeDev.object_name), r = sk().romliste().find((q) => (q.alle || []).some((x) => x.objid === p.objid)); if (r) { const m = rommet(r, p.objid); if (m) return m; }
      const s = sy.find((q) => q.komp.some((k) => harPunkt(k, p.objid))) || sy.find((q) => (q.alle || []).some((x) => x.objid === p.objid)); let m = null;
      if (s) m = s.maskin ? maskin(s, p.objid) : s.type === 'ventilasjon' ? luft(s, p.objid, SIDE.side) : s.type === 'varme' || s.type === 'kjoling' ? vann(s, p.objid, sy) : null;
      if (!m) return slekt(p);
      // Known to the system, but on none of its pipes: it stands over them, for it is about all of them.
      if (!m.ledd.some((l) => !l.dor && inneholder(l, p.objid)) && !SIDE.side) { const k = s.komp.find((q) => harPunkt(q, p.objid)); m.ledd.unshift(k ? {...ledd(k, {ror: null}), utenfor: true} : {id: p.objid, navn: ordFor(p), kode: '', p, ror: null, utenfor: true, uten: true}); }
      return m;
    } catch (e) { console.error('nabe-tingen', e); return null; }
  }

  /* ------------------------------------------------------------ drawn */
  const TILSTAND = {m: null, mer: new Set(), herfra: false};
  const verdi = (p, l) => (!p ? '' : l && l.si && !p.unread ? stor(l.si(p)) : tk().verdi(p));
  // A guard that has nothing to say is in order, whatever its contact is called.
  const staarDer = (l) => { const k = l.k; if (l.vist) return l.vist; if (!l.p) return ''; if (k && k.pkt && !l.si && !l.p.unread && (k.pkt.alarm || []).some((q) => q.objid === l.p.objid) && !k.pkt.pv && /^(av|på|off|on|nei|ja|no|yes|in ?active|active|\d)$/i.test(verdi(l.p))) { const a = tk().alarmstand(l.p); if (a === false) return 'ok'; if (a) return T('alarm', 'alarm'); } return verdi(l.p, l); };
  function merker(l) {
    const H = sk().H; if (!l.k || !l.k.pkt) return ''; const alle = [l.k, ...(l.under || []).map((u) => u.k)];
    return (alle.some((k) => H.iHaand(k)) ? `<i class="ting-h" title="${T('I hånd', 'In hand')}">H</i>` : '') + (alle.some((k) => H.iAlarm(k)) ? `<svg class="ting-bj" viewBox="0 0 16 16" role="img" aria-label="${T('Alarm', 'Alarm')}"><path d="${tg().BJELLE}"/></svg>` : '');
  }
  // The target stands on the row itself, but for a coil: there it is the water that has them.
  const spI = (l) => (l.k && l.k.pkt && l.k.pkt.sp && l.k.pkt.sp !== l.p && !(l.under && l.under.length) ? l.k.pkt.sp : null);
  const pRad = (p, n, o, l) => `<button type="button" class="ting-p" data-ting="punkt" data-o="${esc(p.objid)}"${p.objid === o ? ' aria-current="true"' : ''}><span>${esc(stor(n))}</span><b>${esc(verdi(p, l))}</b></button>`;
  function mer(l, o, m) {
    const TAK = 9, ut = [], sagt = [l.vist || (l.p && l.p.objid === o && (l.k ? l.k.pkt.alarm || [] : []).includes(l.p)) ? null : l.p, spI(l)].filter(Boolean), egne = (l.egne || (l.uten ? [] : punktene(l.k))).filter((q) => !sagt.includes(q.p)), under = l.under || [];
    if (egne.length) { const alle = TILSTAND.mer.has(l.id) || egne.length <= TAK, vis = alle ? egne : egne.filter((q, i) => i < TAK - 1 || q.p.objid === o); ut.push(...vis.map((q) => pRad(q.p, uten(q.n, m.tittel, l.navn, l.kode), o, l))); if (!alle) ut.push(`<button type="button" class="ting-p ting-flere" data-ting="flere" data-l="${esc(l.id)}">${T(`${egne.length - vis.length} til`, `${egne.length - vis.length} more`)}</button>`); }
    // The water side of a coil: its valve, its pump and what comes back from it, each a part of its own.
    for (const u of under) { const q = punktene(u.k); ut.push(`<div class="ting-u"><svg class="ting-us" viewBox="0 0 56 46" aria-hidden="true">${symbol(u)}</svg><div>${q.map((x, i) => pRad(x.p, i === 0 ? u.navn : uten(x.n, m.tittel, l.navn, l.kode, u.navn, u.kode), o, u)).join('')}</div></div>`); }
    return ut.join('');
  }
  function strengHtml(m, o) {
    const T1 = m.fart > 0 && !taus() ? (m.slag === 'luft' ? 2.6 - m.fart * 1.7 : 2 - m.fart * 1.2) : 0;
    const tegnet = document.body.classList.contains('viser-skjema'), kan = m.sys && sk().tegnbare && (sk().tegnbare(m.sys) || (m.sys.romData && m.sys.romData.size > 0));
    const rad = (l, i) => {
      const her = !l.dor && inneholder(l, o), p = l.p, sp = spI(l), rader = her ? mer(l, o, m) : '', f = l.f || ['transparent', 'transparent'];
      const v = l.dor && l.art === 'rom' ? '' : staarDer(l);
      return `<div class="ting-ledd${her ? ' valgt' : ''}${l.dor ? ' dor' : ''}${l.i ? ' inne' : ''}${l.ror ? ' paa-' + l.ror : ''}" data-l="${esc(l.id)}">${l.ror ? `<span class="ting-ror ${l.ror}" style="--a:${f[0]};--b:${f[1]}"></span>` : ''}
        <button type="button" class="ting-k" data-ting="${l.dor ? 'dor' : 'punkt'}" data-i="${i}"${p ? ` data-o="${esc(p.objid)}"` : ''}${her ? ' aria-current="true"' : ''}${!l.dor && !p && !rader ? ' disabled' : ''}>
          <svg class="ting-s" viewBox="0 0 56 46" aria-hidden="true">${symbol(l)}</svg><span class="ting-n"><b>${esc(l.navn)}${merker(l)}</b>${l.kode ? `<small>${esc(l.kode)}</small>` : ''}</span>${v ? `<span class="ting-v"><b>${esc(v)}</b>${sp ? `<small${sp.objid === o ? ' class="her"' : ''}>${T('mål', 'target')} ${esc(verdi(sp))}</small>` : ''}</span>` : ''}</button>
        ${rader ? `<div class="ting-mer">${rader}</div>` : ''}</div>`;
    };
    const medRor = m.ledd.some((l) => l.ror === 'luft' || l.ror === 'vann') && m.slag !== 'rom';
    return `<header class="ting-hode"><h3>${esc(m.tittel)}${m.under ? ` <small>${esc(m.under)}</small>` : ''}</h3>${m.faner ? `<span class="ting-fane" role="group">${m.faner.map(([id, n]) => `<button type="button" data-ting="fane" data-fane="${id}" aria-pressed="${id === m.fane}">${n}</button>`).join('')}</span>` : ''}${m.aapne ? `<button type="button" class="ting-vis" data-ting="aapne">${T('Hele rommet', 'The whole room')}</button>` : kan ? `<button type="button" class="ting-vis" data-ting="bytt">${tegnet ? T('I tabellen', 'In the table') : T('I tegningen', 'In the drawing')}</button>` : ''}</header>
      <div class="ting-l ${m.slag}${medRor ? ' renner' : ''}${T1 ? ' gaar' : ''}" style="--tid:${(T1 || 2).toFixed(2)}s"><svg width="0" height="0" aria-hidden="true"><defs><clipPath id="tiHjul"><rect x="19" y="1" width="18" height="44" rx="8"/></clipPath></defs></svg><span class="ting-ramme"></span>${medRor ? '<span class="ting-bunn"></span><span class="ting-strom"></span>' : ''}${m.ledd.map(rad).join('')}</div>`;
  }

  /* The strand is drawn once and then goes on running. When another part is picked, what opened closes and the other one opens, and
     everything between them moves there. */
  function maalOpp(el) {
    const m = new Map(), r = el.querySelector('.ting-ramme'); el.querySelectorAll('.ting-ledd').forEach((x) => m.set(x.dataset.l, x.getBoundingClientRect().top)); const h = el.querySelector('.ting-hode');
    return {rader: m, ramme: r && r.offsetHeight ? r.getBoundingClientRect() : null, hode: h ? h.getBoundingClientRect().top : null};
  }
  const FLYT = {duration: 380, easing: 'cubic-bezier(.22,1,.36,1)'};
  function plasser(el, foer) {
    const l = el.querySelector('.ting-l'), her = el.querySelector('.ting-ledd.valgt'), r = el.querySelector('.ting-ramme'); if (!l || !r) return;
    // The duct is one from end to end, also while its pieces are on their way. What runs in it stops where it does.
    const med = [...l.querySelectorAll('.ting-ledd')].filter((x) => /\bpaa-(luft|vann)\b/.test(x.className)); if (med.length) { const a = med[0], b = med[med.length - 1], fra = a.offsetTop + (l.classList.contains('luft') && !a.classList.contains('dor') ? 4 : 23), til = b.classList.contains('dor') ? b.offsetTop + 23 : b.offsetTop + b.offsetHeight; for (const s of l.querySelectorAll('.ting-bunn,.ting-strom')) { s.style.top = fra + 'px'; s.style.height = Math.max(0, til - fra) + 'px'; } }
    r.hidden = !her; if (her) { r.style.top = her.offsetTop + 'px'; r.style.height = her.offsetHeight + 'px'; }
    if (!foer || bevegelseAv() || !el.isConnected || document.hidden) return;
    el.querySelectorAll('.ting-ledd').forEach((x) => { const a = foer.rader.get(x.dataset.l); if (a === undefined) return; const d = a - x.getBoundingClientRect().top; if (Math.abs(d) > .5 && Math.abs(d) < 1200) x.animate([{transform: `translateY(${d}px)`}, {transform: 'none'}], FLYT); });
    const hd = el.querySelector('.ting-hode'); if (hd && foer.hode !== null) { const d = foer.hode - hd.getBoundingClientRect().top; if (Math.abs(d) > .5 && Math.abs(d) < 1200) hd.animate([{transform: `translateY(${d}px)`}, {transform: 'none'}], FLYT); }
    if (her && foer.ramme) { const n = r.getBoundingClientRect(), d = foer.ramme.top - n.top; if (Math.abs(d) > .5 || Math.abs(foer.ramme.height - n.height) > .5) r.animate([{transform: `translateY(${d}px)`, height: foer.ramme.height + 'px'}, {transform: 'none', height: n.height + 'px'}], FLYT); }
    const m = her && her.querySelector('.ting-mer'); if (m && foer.aapnet !== her.dataset.l) m.animate([{opacity: 0}, {opacity: 1}], {duration: 260, delay: 90, easing: 'ease', fill: 'backwards'});
  }
  // The row that was pressed stays under the pointer. What opens and closes does so around it.
  function hold(el, foer) { const r = el.querySelector('.ting-ledd.valgt'), a = r && foer.rader.get(r.dataset.l); if (a !== undefined) el.parentElement.scrollTop += r.getBoundingClientRect().top - a; }
  function tegnStreng(el, p, foer) {
    const m = modell(p); if (!m) { TILSTAND.m = null; el._nk = ''; if (el.firstChild) el.replaceChildren(); return; }
    const samme = el._nk === m.nk && el.firstElementChild, html = strengHtml(m, p.objid); TILSTAND.m = m;
    if (samme) { morfInn(el, html); if (foer && TILSTAND.herfra) hold(el, foer); TILSTAND.herfra = false; plasser(el, foer); return; }
    el._nk = m.nk; el.innerHTML = html; plasser(el, null);
    if (!bevegelseAv() && !document.hidden) { el.classList.remove('bygges'); void el.offsetWidth; el.classList.add('bygges'); }
  }

  /* ------------------------------------------------------------ the curve */
  const SERIER = perAdr(new Map()), SKREVET = perAdr(new Map()), LESETAKT = 15; let spenn = 3 * 3600;
  // One curve, in two sizes: in the panel, and across the room. The large one is there for somebody who has just turned a valve, so it sees a quarter of an hour.
  const LITEN = {id: 'ti', H: 104, akse: 20, marg: 46, pad: 20, skrift: 11, penn: .52}, STOR = {id: 'zk', H: 300, akse: 34, marg: 104, pad: 44, skrift: 17, penn: .84, spenn: 900};
  const TRINNTID = [60, 120, 300, 600, 1200, 1800, 3600, 7200, 10800, 21600];
  // A state that is kept as a number is one all the same: it stands still, and then it is another.
  const erTrinn = (p) => /^(binary|multi)/.test(p.type || '') || tk().statuspunkt(p) || !!(p._fab && (tk().fabrikknavn(p) || {}).kode);
  // How high it is drawn. The number from a start block says who and how in its bits, and its size says nothing: stopped, running and high are three steps.
  const hoyde = (p) => (tk().statuspunkt(p) ? (v) => (tk().driftsstatus({...p, levende: null, value: v}) || {}).nivaa || 0 : (v) => v);
  const somTall = (v) => (typeof v === 'number' ? v : v === 'active' || v === true ? 1 : v === 'inactive' || v === false ? 0 : null);
  async function hentSerier(ip, l) {
    const adr_ = encodeURIComponent(ip), hent = (u) => fetch(u, {cache: 'no-store'}).then((x) => x.json()), [r, w] = await Promise.all([hent(`/api/historie/punkt?adr=${adr_}&o=${encodeURIComponent(l.join(';'))}&min=1440`), hent(`/api/historie/skrevet?min=1440&adr=${adr_}`).catch(() => null)]); if (r.status !== 'done') return;
    if (w && w.skrevet) SKREVET.set(ip, w.skrevet);
    for (const o of l) SERIER.set(`${ip}|${o}`, {s: r.serier[o] || null, hentet: Date.now(), nye: []});
    if (SERIER.size > 400) for (const k of [...SERIER.keys()].slice(0, 200)) SERIER.delete(k);
  }
  /* A value stands until somebody has read another one, and the way over to it takes no longer than there was between two readings. What
     nobody read is a gap. The controller's own log comes first, up to where NABE began. */
  function linjer(ip, p, satt) {
    const e = SERIER.get(`${ip}|${p.objid}`), ut = [], trinn = satt || erTrinn(p); let l = null, sist = null;
    const nytt = (t, v) => { if (v === null) { if (l && sist) l.push([Math.max(t, sist[0]), sist[1]]); l = null; sist = null; return; } if (!l) ut.push(l = []); if (sist && t - sist[0] > LESETAKT) l.push([trinn ? t : t - LESETAKT, sist[1]]); else if (sist && trinn) l.push([t, sist[1]]); l.push(sist = [t, v]); };
    const s = e && e.s, fra = s && s.t.length ? s.t[0] : e && e.nye.length ? e.nye[0][0] : Infinity, h = !trinn && window.nabeModerne ? window.nabeModerne.historikk.get(`${ip}|${p.objid}`) : null;
    if (h) { const f = h.filter(([t]) => t / 1000 < fra).map(([t, v]) => [t / 1000, v]); if (f.length > 1) { ut.push(l = f); sist = f[f.length - 1]; if (fra - sist[0] > 3600) { l = null; sist = null; } } }
    if (s) { s.t.forEach((t, i) => nytt(t, somTall(s.v[i]))); if (sist && s.sist > sist[0]) { l.push(sist = [s.sist, sist[1]]); } }
    if (e) for (const [t, v] of e.nye) nytt(t, v);
    return ut;
  }
  const FLAT = 1e-9;
  // What was written, the way it stands on a curve: the pen, and which of the parts it was if it was another than this one.
  function skrevTekst(w, p) {
    const q = S.pointIndex.get(w.o); if (!q) return ''; const v = tk().verdi({...q, value: loggVerdi(q, w.v), status: [], reliability: null, unread: undefined}), n = w.o === p.objid ? '' : tk().tolkPunkt(q).kode || punktNavn(q);
    return w.slag === 'write' ? (n ? T(`${n} satt til ${v}`, `${n} set to ${v}`) : T(`Satt til ${v}`, `Set to ${v}`)) : n ? T(`${n} sluppet`, `${n} released`) : T('Sluppet', 'Released');
  }
  function grafen(p, sp, W, F = LITEN) {
    const ip = adr(), naa = Date.now() / 1000, L = linjer(ip, p, tk().tolkPunkt(p).rolle === 'sp'), Q = sp ? linjer(ip, sp, true) : [], trinn = erTrinn(p), alt = L.flat(); if (!alt.length) return null;
    // It begins where the reading began. A lone value from long before with nothing between would only be an empty sheet, until somebody asks for more with the wheel.
    let i = L.length - 1; while (!F.valgt && i > 0 && L[i][0][0] - L[i - 1][L[i - 1].length - 1][0] < Math.max(120, 3 * (naa - L[i][0][0]))) i--;
    const foerst = alt[0][0], fra = Math.max(naa - (F.spenn || spenn), Math.min(F.valgt ? foerst : L[Math.max(0, i)][0][0], naa - 12)), B = W - F.marg, x = (t) => (t - fra) / (naa - fra) * B;
    const skjaer = (l) => { const u = []; for (let i = 0; i < l.length; i++) { const [t, v] = l[i]; if (t < fra) { const n = l[i + 1]; if (n && n[0] >= fra) u.push([fra, n[0] - t > FLAT ? v + (n[1] - v) * (fra - t) / (n[0] - t) : v]); else if (!n && naa - t < 90) u.push([fra, v]); continue; } u.push([t, v]); } return u; };
    const A = L.map(skjaer).filter((l) => l.length), S_ = Q.map(skjaer).filter((l) => l.length), verdier = A.flat().map((q) => q[1]); if (!verdier.length) return null;
    // What stands now holds up to now.
    const siste = A[A.length - 1], e = siste[siste.length - 1]; if (naa - e[0] < 90 && e[0] < naa) siste.push([naa, e[1]]); const es = S_.length ? S_[S_.length - 1] : null; if (es && es[es.length - 1][0] < naa) es.push([naa, es[es.length - 1][1]]);
    const nv = hoyde(p), rekke = [...new Set(verdier)].sort((a, b) => nv(a) - nv(b)), hv = rekke[rekke.length - 1], lv = rekke[0], u = String(p.unit_symbol || ''); let hoy = nv(hv), lav = nv(lv);
    if (trinn) { const n = Array.isArray(p.state_text) ? p.state_text.length : 2; if (hoy === lav) { if (/^binary/.test(p.type)) { hoy = 1; lav = 0; } else { hoy += 1; lav -= 1; } } }
    else { for (const l of S_) for (const q of l) { hoy = Math.max(hoy, q[1]); lav = Math.min(lav, q[1]); } const minst = /°C|K$/.test(u) ? 1 : Math.max(Math.abs(hoy) * .02, 1e-6); if (hoy - lav < minst) { const m = (hoy + lav) / 2; hoy = m + minst / 2; lav = m - minst / 2; } }
    const y = (v) => 8 + (hoy - nv(v)) / (hoy - lav) * (F.H - 16);
    // Where somebody wrote, to this or to another part of the same thing. What comes after it is the answer.
    const iSamme = (o) => o === p.objid || (sp && o === sp.objid) || !!(TILSTAND.m && TILSTAND.m.ledd.some((l) => inneholder(l, o)));
    const skrev = (SKREVET.get(ip) || []).filter((w) => w.t >= fra && w.t <= naa && iSamme(w.o)).map((w) => ({t: w.t, x: x(w.t), tekst: skrevTekst(w, p), penn: w.slag === 'write'})).filter((w) => w.tekst);
    return {F, W, B, fra, naa, x, y, A, S_, hoy, lav, hv, lv, flat: nv(hv) === nv(lv), trinn, u, p, sp, foerst, skrev};
  }
  const vei = (g, l) => l.map(([t, v], i) => `${i ? 'L' : 'M'}${g.x(t).toFixed(1)} ${g.y(v).toFixed(1)}`).join('');
  const klokke = (t) => new Date(t * 1000).toLocaleTimeString(T('nb-NO', 'en-GB'), {hour: '2-digit', minute: '2-digit'});
  const sagtVerdi = (p, v) => tk().verdi({...p, value: /^binary/.test(p.type || '') ? (v > .5 ? 'active' : 'inactive') : v, status: [], reliability: null, unread: undefined});
  function grafHtml(g) {
    const F = g.F, id = F.id, C = kurveFarger(g.p, g.hoy, g.lav), HB = F.H + F.akse, flat = g.flat, steg = TRINNTID.find((s) => (g.naa - g.fra) / s <= 3.6) || 21600, off = new Date().getTimezoneOffset() * 60, ticks = []; for (let t = Math.ceil((g.fra - off) / steg) * steg + off; t < g.naa; t += steg) { const x = g.x(t); if (x > F.skrift * 1.5 && x < g.B - F.skrift * 3) ticks.push([x, klokke(t)]); }
    const kant = (v, y) => `<text class="ting-t" x="${g.W}" y="${y}" text-anchor="end">${esc(g.trinn ? tg().kutt(sagtVerdi(g.p, v), F.marg - 6, F.skrift, 400) : sagtVerdi(g.p, v).replace(g.u, '').trim())}</text>`;
    const tid = g.naa - g.fra, sagt = tid < 5400 ? T(`Siste ${Math.round(tid / 60)} minutter`, `Last ${Math.round(tid / 60)} minutes`) : T(`Siste ${Math.round(tid / 3600)} timer`, `Last ${Math.round(tid / 3600)} hours`);
    return `<svg class="ting-graf" width="${g.W}" height="${HB}" viewBox="0 0 ${g.W} ${HB}" role="img" aria-label="${esc(`${sagt}: ${g.trinn ? sagtVerdi(g.p, g.A[g.A.length - 1].slice(-1)[0][1]) : `${T('lavest', 'lowest')} ${visTall(g.lv)}, ${T('høyest', 'highest')} ${visTall(g.hv)} ${g.u}`}`)}">
      ${kurveDefs(id, C, 8, F.H - 8)}${flat && !(g.hv === 1 && /^binary/.test(g.p.type || '')) ? '' : g.A.map((l) => `<path class="ting-flate" d="${vei(g, l)}L${g.x(l[l.length - 1][0]).toFixed(1)} ${F.H}L${g.x(l[0][0]).toFixed(1)} ${F.H}z" fill="url(#${id}f)"/>`).join('')}
      ${g.skrev.map((w, i) => `<g class="ting-skrev" transform="translate(${w.x.toFixed(1)} 0)"><path d="M0 ${w.penn ? (22 * F.penn).toFixed(1) : F.H - 12}V${F.H}"/>${w.penn && !(i && w.x - g.skrev[i - 1].x < 22 * F.penn && g.skrev[i - 1].penn) ? `<path transform="translate(${(-4 * F.penn).toFixed(2)} ${(1.5 * F.penn).toFixed(2)}) scale(${F.penn})" d="M4 20l1.200-4.400L16.600 4.200a2.100 2.100 0 0 1 3 3L8.200 18.700z"/>` : ''}</g>`).join('')}
      ${g.S_.map((l) => `<path class="ting-sp" d="${vei(g, l)}"/>`).join('')}${g.A.map((l) => `<path class="ting-linje" d="${vei(g, l)}" stroke="${flat ? C[1] : `url(#${id}s)`}"/>`).join('')}
      ${flat ? (g.trinn ? kant(g.hv, g.y(g.hv) + 4) : '') : kant(g.hv, g.y(g.hv) + 4) + (Math.abs(g.y(g.lv) - g.y(g.hv)) > F.skrift + 4 ? kant(g.lv, g.y(g.lv) + 4) : '')}
      ${ticks.map(([x, t]) => `<text class="ting-t" x="${x.toFixed(1)}" y="${F.H + F.skrift + 4}" text-anchor="middle">${t}</text>`).join('')}<text class="ting-t" x="${g.B}" y="${F.H + F.skrift + 4}" text-anchor="end">${T('nå', 'now')}</text></svg><span class="ting-pek" hidden><i></i><b></b></span><span class="ting-da" hidden><i></i></span>`;
  }
  // What had been read by then, which is what the plant is shown with when it is turned back. The line glides from one reading to the next, and nobody knows what it was between them.
  const verdiVed = (g, t) => { for (const l of g.A) if (t >= l[0][0] - .5 && t <= l[l.length - 1][0] + 1) { let i = 0; while (i + 1 < l.length && l[i + 1][0] <= t) i++; return l[i][1]; } return null; };
  const spFor = (p) => (erTrinn(p) ? null : finnSettpunkt(p));

  function tegnKurve(el, p, ny, F = LITEN) {
    if (!p || UTEN.test(p.type)) { el.hidden = true; return; }
    const ip = adr(), e = SERIER.get(`${ip}|${p.objid}`), sp = spFor(p), W = Math.max(220, (el.clientWidth || 400) - 2 * F.pad), g = e ? grafen(p, sp, W, F) : null; el.hidden = !!e && !g && !iFortid();
    el._g = g && g.naa - g.foerst > 20 ? g : null; const html = el._g ? grafHtml(g) : g ? `<p class="ting-ny">${T('Kurven begynner nå', 'The curve begins now')}</p>` : '';
    if (el._html !== html) { const pek = el.querySelector('.ting-pek'), viste = pek && !pek.hidden; el._html = html; if (el.querySelector('.ting-graf') && html && !ny) { const t = document.createElement('template'); t.innerHTML = html; el.querySelector('.ting-graf').replaceWith(t.content.querySelector('.ting-graf')); } else el.innerHTML = html; if (viste && el._pekX !== undefined) pek_(el, el._pekX); }
    if (ny && el._g && !bevegelseAv()) el.querySelectorAll('.ting-linje,.ting-flate').forEach((x) => x.animate([{clipPath: 'inset(-10px 100% -10px 0)'}, {clipPath: 'inset(-10px 0 -10px 0)'}], {duration: 520, easing: 'cubic-bezier(.22,1,.36,1)'}));
    daTegn(el);
  }
  function daTegn(el) {
    const m = el.querySelector('.ting-da'), g = el._g, t = window.nabeTid ? window.nabeTid.t : null; if (!m) return; m.hidden = t === null || !g || t < g.fra; if (!m.hidden) m.style.transform = `translateX(${(g.F.pad + g.x(t)).toFixed(1)}px)`;
  }
  function pek_(el, px) {
    const m = el.querySelector('.ting-pek'), g = el._g; if (!m || !g) return; const P = g.F.pad, x = klem(0, px - P, g.B), t = g.fra + x / g.B * (g.naa - g.fra), v = verdiVed(g, t), w = g.skrev.find((q) => Math.abs(q.x - x) < 8); el._pekX = px; el._pekT = t;
    m.hidden = false; m.style.transform = `translateX(${(P + x).toFixed(1)}px)`; const b = m.querySelector('b'); b.textContent = w ? `${w.tekst}  ${klokke(w.t)}` : `${v === null ? T('ikke lest', 'not read') : sagtVerdi(g.p, v)}  ${g.naa - t < 4 ? T('nå', 'now') : klokke(t)}`; const h = b.offsetWidth / 2; b.style.transform = `translateX(${(klem(h + 6, x + P, el.clientWidth - h - 6) - x - P - h).toFixed(1)}px)`;
  }
  async function hentKurve(p, tvunget) {
    const ip = adr(), nk = `${ip}|${p.objid}`, e = SERIER.get(nk), sp = spFor(p), l = [p.objid, sp && sp.objid].filter((o) => o && (tvunget || !SERIER.has(`${ip}|${o}`) || Date.now() - SERIER.get(`${ip}|${o}`).hentet > 45000));
    if (!l.length || UTEN.test(p.type)) return; try { await hentSerier(ip, l); } catch { return; }
    if (adr() !== ip || S.selected !== p.objid) return; const el = document.querySelector('#inspector > .ting-kurve'); if (el) tegnKurve(el, p, !e); friskFakta(p); if (!$('zoomOverlay').hidden) avstand(p, !e);
    // The controller may have kept a log of its own of this point, from before NABE came.
    if (!e && !iFortid() && !erTrinn(p) && window.nabeModerne && window.nabeModerne.loggFor) { try { if (await window.nabeModerne.loggFor(ip, p.objid) && adr() === ip && S.selected === p.objid) { const k = document.querySelector('#inspector > .ting-kurve'); if (k) tegnKurve(k, p, true); } } catch { /* it is a bonus */ } }
  }

  // Written: the pen stands on the curve at once, and everything about the point is known anew.
  const skrev = (p) => (S.selected === p.objid ? hentKurve(p, true) : null);
  function avstand(p, ny) { const el = $('zoomKurve'); el.style.setProperty('--h', `${Math.max(90, el.clientHeight - STOR.akse)}px`); if (!SERIER.has(`${adr()}|${p.objid}`)) { hentKurve(p); return; } tegnKurve(el, p, ny, {...STOR, H: Math.max(90, el.clientHeight - STOR.akse)}); }

  /* ------------------------------------------------------------ what there is to say about it, and no more than is known */
  function siden(p) {
    const e = SERIER.get(`${adr()}|${p.objid}`), s = e && e.s, l = s ? s.t.map((t, i) => [t, s.v[i]]) : []; if (e) for (const [t, v] of e.nye) l.push([t, /^binary/.test(p.type) ? (v > .5 ? 'active' : 'inactive') : v]); const da = iFortid() ? window.nabeTid.t : Infinity, h = l.filter(([t]) => t <= da); if (!h.length) return null;
    // In a number made of bits, it is what it says that is to have stood, and not each bit of it.
    const lik = tk().statuspunkt(p) ? (v) => (typeof v === 'number' ? tk().verdi({...p, levende: null, value: v}) : v) : (v) => v;
    let i = h.length - 1; const v = lik(h[i][1]); while (i > 0 && lik(h[i - 1][1]) === v) i--; return {t: h[i][0], kjent: i > 0 && h[i - 1][1] !== null && h[i - 1][1] !== undefined};
  }
  function retning(p) {
    const L = linjer(adr(), p), l = L[L.length - 1], naa = iFortid() ? window.nabeTid.t : Date.now() / 1000; if (!l) return 0; const q = l.filter(([t]) => t <= naa), ved = (t) => { let v = null; for (const x of q) { if (x[0] > t) break; v = x[1]; } return v; }, a = ved(naa - 600) ?? (q.length && naa - q[0][0] > 170 ? q[0][1] : null), b = q.length ? q[q.length - 1][1] : null;
    return a === null || b === null ? 0 : b - a > .3 ? 1 : a - b > .3 ? -1 : 0;
  }
  function maalt(sp) { const l = S.points; for (const q of l) { if (q === sp || !/^analog/.test(q.type || '')) continue; if (finnSettpunkt(q) === sp) return q; } return null; }
  // A device that does not answer: the number is the last one that came, and nothing can be said of whether it holds its target.
  const taus = () => !!window.nabeKontakt && window.nabeKontakt.borte(adr());
  // The way to what something points to, here or in another device. What NABE has not read is called by its number.
  function dorTil(r) {
    if (!r || !r.objid) return null; const eget = r.enhet == null || (S.activeDev && +S.activeDev.device_instance === +r.enhet), d = eget ? S.activeDev : S.devices.find((x) => +x.device_instance === +r.enhet), ip = d && d.address;
    const q = !ip ? null : ip === adr() ? S.pointIndex.get(r.objid) : (S.cache[ip] || []).find((x) => x.objid === r.objid), navn = q ? (!/^(loop|averaging|trend-log)/.test(q.type) && tk().tolkPunkt(q).kode) || punktNavn(q) : r.objid.replace(',', ' ');
    return {p: q || null, html: q ? `<button type="button" class="ting-vei" data-ting="punkt" data-ip="${esc(ip)}" data-o="${esc(q.objid)}">${esc(navn)}</button>` : esc(navn) + (eget ? '' : esc(T(` i ${d ? navnPaaEnhet(d) : `enhet ${r.enhet}`}`, ` in ${d ? navnPaaEnhet(d) : `device ${r.enhet}`}`)))};
  }
  const mottaker = (m) => { const nr = m.enhet ? +String(m.enhet).split(',')[1] : null, d = nr === null ? null : S.devices.find((x) => +x.device_instance === nr); return d ? navnPaaEnhet(d) : nr !== null ? T(`enhet ${nr}`, `device ${nr}`) : String(m.adresse || T('ukjent', 'unknown')); };
  const ramse = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ${T('og', 'and')} ${l[l.length - 1]}` : l[0] || '');
  // A property that is more than a word: a reference, a day in a calendar, somebody who is told of alarms.
  function sagtObjekt(k, v) {
    if (v.objid) return dorTil(v).html; if (k === 'date-list' && window.nabeUnntak) return esc(window.nabeUnntak.hvaTekst(v)); if (k === 'recipient-list') return esc(mottaker(v));
    return esc(Object.entries(v).map(([a, b]) => `${a}: ${b !== null && typeof b === 'object' ? JSON.stringify(b) : b}`).join(', '));
  }

  /* What an object without a value is there for, in a sentence or two: who an alarm class tells, whether a program runs, what a log follows. */
  const utenVerdi = (t) => /^(trend-log|event-log|notification-class|device|file|program|structured-view|calendar|event-enrollment|averaging|group|global-group|network-port)/.test(t);
  const PROGRAM = {idle: ['Programmet står', 'The program is idle'], loading: ['Programmet lastes inn', 'The program is loading'], running: ['Programmet går', 'The program is running'], waiting: ['Programmet venter', 'The program is waiting'], halted: ['Programmet har stoppet', 'The program has stopped'], unloading: ['Programmet lastes ut', 'The program is being unloaded']};
  const STOPP = {'load-failed': ['det lot seg ikke laste', 'it could not be loaded'], internal: ['feil inne i programmet', 'a fault inside the program'], program: ['det stoppet seg selv', 'it stopped itself']};
  const PASSER = {'out-of-range': ['Sier fra når verdien går utenfor grensene', 'Tells when the value goes outside its limits'], 'change-of-state': ['Sier fra når tilstanden skifter', 'Tells when the state changes'], 'change-of-value': ['Sier fra når verdien endrer seg', 'Tells when the value changes'], 'floating-limit': ['Sier fra når verdien går for langt fra settpunktet', 'Tells when the value strays from its setpoint'], 'command-failure': ['Sier fra når svaret ikke følger kommandoen', 'Tells when the answer does not follow the command'], 'unsigned-range': ['Sier fra når tallet går utenfor grensene', 'Tells when the count goes outside its limits'], 'change-of-reliability': ['Sier fra når målingen ikke er til å stole på', 'Tells when the reading cannot be trusted']};
  const varer = (s) => (s < 90 ? T(`${s} sekunder`, `${s} seconds`) : s === 3600 ? T('én time', 'one hour') : s < 5400 ? T(`${visTall(Math.round(s / 60))} minutter`, `${visTall(Math.round(s / 60))} minutes`) : s % 3600 || s > 172800 ? T(`${visTall(Math.round(s / 360) / 10)} timer`, `${visTall(Math.round(s / 360) / 10)} hours`) : T(`${s / 3600} timer`, `${s / 3600} hours`));
  function objektHtml(p) {
    const d = S.detail || {}, ut = [], si = (nb, en) => ut.push(esc(T(nb, en))); if (!S.detail) return '';
    if (p.type === 'notification-class') {
      const m = d['recipient-list'], lytter = (m || []).filter((x) => (x.overganger || []).length), pri = d.priority, kv = d['ack-required'];
      if (Array.isArray(m)) { if (!m.length) si('Ingen mottakere, så alarmene herfra når ingen', 'No recipients, so the alarms from here reach nobody'); else if (!lytter.length) si('Mottakerne lytter ikke på noe, så alarmene herfra når ingen', 'The recipients listen for nothing, so the alarms from here reach nobody'); else { const n = [...new Set(lytter.map(mottaker))]; si(`Sender til ${ramse(n.length > 4 ? [...n.slice(0, 3), T(`${n.length - 3} til`, '')] : n)}`, `Sends to ${ramse(n.length > 4 ? [...n.slice(0, 3), `${n.length - 3} more`] : n)}`); } }
      if (Array.isArray(pri) && pri.length === 3) si(`Prioritet ${pri[0]} for alarm, ${pri[1]} for feil og ${pri[2]} når det er over`, `Priority ${pri[0]} for alarm, ${pri[1]} for fault and ${pri[2]} when it is over`);
      if (Array.isArray(kv)) { const n = [['to-offnormal', 'alarm', 'alarm'], ['to-fault', 'feil', 'fault'], ['to-normal', 'at det er over', 'that it is over']].filter(([x]) => kv.includes(x)); if (n.length) si(`${stor(ramse(n.map((x) => x[1])))} må kvitteres`, `${stor(ramse(n.map((x) => x[2])))} must be acknowledged`); else si('Ingenting trenger kvittering', 'Nothing needs acknowledging'); }
    } else if (p.type === 'device') {
      const ekte = (x) => (x && !/^(n\/?a|none|-)$/i.test(String(x).trim()) ? x : ''), n = [d['vendor-name'], d['model-name']].filter(ekte).join(' '), v = ekte(d['application-software-version']) || ekte(d['firmware-revision']); if (n) si(n + (v ? `, versjon ${v}` : ''), n + (v ? `, version ${v}` : '')); const s = startet(adr()); if (s) ut.push(esc(`${s.tekst} ${tk().klokka(s.t * 1000)}`));
    } else if (p.type === 'program') {
      const s = PROGRAM[d['program-state']], h = d['reason-for-halt'], hv = d['program-state'] === 'halted' ? (d['description-of-halt'] ? [d['description-of-halt'], d['description-of-halt']] : STOPP[h]) : null; if (s) si(s[0] + (hv ? `: ${hv[0]}` : ''), s[1] + (hv ? `: ${hv[1]}` : ''));
    } else if (p.type === 'file') {
      const n = d['file-size'], nr = typeof n !== 'number' ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${visTall(Math.round(n / 102.4) / 10)} kB` : `${visTall(Math.round(n / 104857.6) / 10)} MB`; if (nr) si(nr + (d['read-only'] === true ? ', kan bare leses' : ''), nr + (d['read-only'] === true ? ', read only' : ''));
      const t = d['modification-date'] && tk().datoOrd(String(d['modification-date']).slice(0, 16)); if (t) si(`Endret ${t}`, `Changed ${t}`);
    } else if (p.type === 'calendar') {
      const l = d['date-list']; if (typeof d['present-value'] === 'boolean') si(d['present-value'] ? 'Gjelder i dag' : 'Gjelder ikke i dag', d['present-value'] ? 'In force today' : 'Not in force today');
      if (Array.isArray(l) && window.nabeUnntak) { if (!l.length) si('Ingen dager er lagt inn', 'No days have been entered'); else { const n = l.map((e) => window.nabeUnntak.hvaTekst(e)), v = (n.length > 6 ? [...n.slice(0, 5), T(`${n.length - 5} til`, `${n.length - 5} more`)] : n).map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x)); ut.push(esc(ramse(v))); } }
    } else if (p.type === 'averaging') {
      const k = dorTil(d['object-property-reference']), som = (v) => (k && k.p ? tk().verdi({...k.p, value: v, status: [], unread: undefined}) : visTall(v)), w = d['window-interval'];
      if (typeof d['average-value'] === 'number') ut.push(T(`Snittet ${k ? `av ${k.html} ` : ''}er ${esc(som(d['average-value']))}${w ? ` over ${varer(w)}` : ''}`, `The mean ${k ? `of ${k.html} ` : ''}is ${esc(som(d['average-value']))}${w ? ` over ${varer(w)}` : ''}`)); if (typeof d['minimum-value'] === 'number' && typeof d['maximum-value'] === 'number') si(`Lavest ${som(d['minimum-value'])}, høyest ${som(d['maximum-value'])}`, `Lowest ${som(d['minimum-value'])}, highest ${som(d['maximum-value'])}`);
    } else if (p.type === 'event-enrollment') {
      const k = dorTil(d['object-property-reference']), h = PASSER[d['event-type']]; if (k) ut.push(T(`Passer på ${k.html}${k.p ? `, som er ${esc(tk().verdi(k.p))}` : ''}`, `Watches ${k.html}${k.p ? `, which is ${esc(tk().verdi(k.p))}` : ''}`)); if (h) si(h[0], h[1]);
      if (d['event-state'] && d['event-state'] !== 'normal') si('Har slått ut nå', 'Has gone off now'); if (Array.isArray(d['event-enable']) && !d['event-enable'].length) si('Er slått av, så ingen får vite det', 'Is switched off, so nobody gets to know'); if (typeof d['notification-class'] === 'number') { const n = S.points.find((q) => q.type === 'notification-class' && +q.instance === d['notification-class']); ut.push(T('Melder til ', 'Reports to ') + (n ? dorTil({objid: n.objid}).html : esc(T(`klasse ${d['notification-class']}`, `class ${d['notification-class']}`)))); }
    } else if (/^(structured-view|group|global-group)$/.test(p.type)) {
      const l = d['subordinate-list'] || d['list-of-group-members'] || d['group-members']; if (Array.isArray(l)) { if (!l.length) si('Ingenting er lagt inn her', 'Nothing has been put in here'); else { const n = l.map((x) => dorTil(x)).filter(Boolean).map((x) => x.html); ut.push(T('Samler ', 'Gathers ') + ramse(n.length > 12 ? [...n.slice(0, 11), T(`${n.length - 11} til`, `${n.length - 11} more`)] : n)); } }
    } else if (/^(trend-log|trend-log-multiple|event-log)$/.test(p.type)) {
      const i = d['log-interval'], fullt = d['stop-when-full'] === true && d['buffer-size'] && d['record-count'] >= d['buffer-size']; if (d.enable === false) si('Loggingen er slått av', 'The logging is switched off'); else if (fullt) si('Loggen er full og har stoppet', 'The log is full and has stopped');
      else if (d['logging-type'] === 'cov' || i === 0) si('Skriver når verdien endrer seg', 'Writes when the value changes'); else if (d['logging-type'] === 'triggered') si('Skriver når den blir bedt om det', 'Writes when it is asked to'); else if (i) si(`Skriver hvert ${i === 6000 ? 'minutt' : i % 360000 === 0 ? (i === 360000 ? 'time' : `${i / 360000}. time`) : i % 6000 === 0 ? `${i / 6000}. minutt` : `${visTall(i / 100)}. sekund`}`.replace('hvert time', 'hver time').replace(/hvert (\d+)\. time/, 'hver $1. time'), `Writes every ${i === 6000 ? 'minute' : i === 360000 ? 'hour' : varer(i / 100)}`);
    } else if (p.type === 'network-port') {
      const ip = d['ip-address'], m = d['ip-subnet-mask'], bit = m ? String(m).split('.').reduce((n, x) => n + (+x).toString(2).replace(/0/g, '').length, 0) : null, gw = d['ip-default-gateway']; if (ip && ip !== '0.0.0.0') si(`${ip}${bit ? '/' + bit : ''}${gw && gw !== '0.0.0.0' ? `, ut gjennom ${gw}` : ', uten gateway'}`, `${ip}${bit ? '/' + bit : ''}${gw && gw !== '0.0.0.0' ? `, out through ${gw}` : ', no gateway'}`);
      if (typeof d['ip-dhcp-enable'] === 'boolean') si(d['ip-dhcp-enable'] ? 'IP-en deles ut av nettet (DHCP)' : 'IP-en er satt fast', d['ip-dhcp-enable'] ? 'The IP is handed out by the network (DHCP)' : 'The IP is fixed'); if (d['bacnet-ip-udp-port'] && d['bacnet-ip-udp-port'] !== 47808) si(`BACnet på port ${d['bacnet-ip-udp-port']}`, `BACnet on port ${d['bacnet-ip-udp-port']}`); if (d['bacnet-ip-mode'] === 'bbmd') si('Er BBMD for nettet', 'Is the BBMD of its network'); else if (d['bacnet-ip-mode'] === 'foreign') si('Melder seg inn hos en BBMD', 'Registers with a BBMD');
      if (d['network-number']) si(`Nettnummer ${d['network-number']}`, `Network number ${d['network-number']}`); if (d['changes-pending'] === true) si('Har endringer som venter på omstart', 'Has changes waiting for a restart');
    }
    return ut.join('. ');
  }
  function faktaHtml(p) {
    if (utenVerdi(p.type)) return objektHtml(p);
    if (taus()) return esc(`${stor(window.nabeKontakt.linje(adr()))}. ${T('Verdien er den siste som kom', 'The value is the last one that came')}`);
    const ut = [], sp = spFor(p), v = tall(p), u = String(p.unit_symbol || ''), d = S.detail || {}, K = tk();
    if (sp && v !== null && !p.unread) {
      const a = v - sp.value, ppm = /ppm/i.test(u), t = /°C|^K$/.test(u), ok = t ? Math.abs(a) < .5 : Math.abs(a) <= Math.abs(sp.value) * .05;
      if (ppm) { if (a > 0) ut.push(T(`${verdi({...p, value: a})} over grensa`, `${verdi({...p, value: a})} over the limit`)); }
      else if (ok) ut.push(T('Holder målet', 'On target'));
      else {
        const r = t ? retning(p) : 0; ut.push(`${verdi({...p, value: Math.abs(a), status: []})} ${a < 0 ? T('under målet', 'below target') : T('over målet', 'above target')}${r ? `, ${r > 0 ? T('på vei opp', 'rising') : T('på vei ned', 'falling')}` : ''}`);
        // What is odd about the ones that are to mend it: the valve that has no more to give, and the pump that stands.
        for (const x of t && TILSTAND.m && TILSTAND.m.drivere || []) {
          const n = x.ventil ? K.andel(x.ventil) : null, navn = x.kald ? T('Kjøleventilen', 'The cooling valve') : T('Varmeventilen', 'The heating valve'), vil = x.kald ? a > 0 : a < 0;
          if (n !== null && vil && n >= 98) ut.push(T(`${navn} er helt åpen`, `${navn} is fully open`)); else if (n !== null && vil && n <= 1) ut.push(T(`${navn} er stengt`, `${navn} is shut`)); else if (n !== null && !vil && n >= 5 && !(x.kald ? a > 0 : a < 0)) ut.push(T(`${navn} står på ${Math.round(n)} %`, `${navn} stands at ${Math.round(n)} %`));
          if (vil && x.pumpe && sk().H.iDrift(x.pumpe) === false && (x.pumpe.pkt.drift || x.pumpe.pkt.start)) ut.push(T('Pumpa står', 'The pump is stopped'));
        }
      }
    }
    if (!sp && p.writable && typeof p.value === 'number') { const q = maalt(p); if (q && !q.unread) ut.push(`<button type="button" class="ting-vei" data-ting="punkt" data-o="${esc(q.objid)}">${esc(T(`${K.tolkPunkt(q).kode || punktNavn(q)} måler ${verdi(q)}`, `${K.tolkPunkt(q).kode || punktNavn(q)} reads ${verdi(q)}`))}</button>`); }
    const st = !p.unread && K.driftsstatus(p); if (st && st.hvem) ut.push(esc(st.hvem));
    if (erTrinn(p) && !p.unread && p.value !== null) {
      const s = siden(p), x = K.tolkPunkt(p), kl = s && window.nabeTolk.klokka(s.t * 1000), g = ['vifte', 'pumpe', 'kompressor'].includes(x.art) && ['drift', 'start'].includes(x.rolle) && /^binary/.test(p.type);
      if (s && s.kjent) ut.push(g ? (K.paa(p) ? T(`Har gått siden ${tidDor(s.t, kl)}`, `Has run since ${tidDor(s.t, kl)}`) : T(`Har stått siden ${tidDor(s.t, kl)}`, `Stopped since ${tidDor(s.t, kl)}`)) : T(`Slik siden ${tidDor(s.t, kl)}`, `Like this since ${tidDor(s.t, kl)}`)); else if (s) ut.push(T(`Uendret siden før ${kl}`, `Unchanged since before ${kl}`));
    }
    /* A loop knows what it reads, what it is to hold and what it does it with. It says so, and each of them is a way there. */
    if (p.type === 'loop') {
      const vei = (r) => { const x = dorTil(r); return x && x.p ? [x.p, x.html] : null; };
      const m = vei(d['controlled-variable-reference']), y = vei(d['manipulated-variable-reference']), maal = typeof d.setpoint === 'number' ? d.setpoint : null;
      if (m && maal !== null) ut.push(T(`Skal holde ${m[1]} på ${esc(verdi({...m[0], value: maal, status: []}))}, og den er ${esc(verdi(m[0]))}`, `Is to hold ${m[1]} at ${esc(verdi({...m[0], value: maal, status: []}))}, and it is ${esc(verdi(m[0]))}`)); else if (m) ut.push(T(`Går etter ${m[1]}, som er ${esc(verdi(m[0]))}`, `Goes by ${m[1]}, which is ${esc(verdi(m[0]))}`));
      if (y) ut.push(T(`Styrer ${y[1]}`, `Runs ${y[1]}`));
    }
    // A row of bits: which of them are on, by name where the device has given them names.
    if (p.type === 'bitstring-value' && /^[01]+$/.test(String(p.value))) {
      const navn = Array.isArray(d['bit-text']) ? d['bit-text'] : [], paa = [...String(p.value)].map((b, i) => (b === '1' ? String(navn[i] || '').trim() || i : null)).filter((x) => x !== null), og = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} ${T('og', 'and')} ${l[l.length - 1]}` : String(l[0]));
      ut.push(esc(!paa.length ? T('Ingen av bitene er på', 'None of the bits are on') : paa.every((x) => typeof x === 'number') ? T(`Bit ${og(paa)} er på. Den første er bit 0`, `Bit ${og(paa)} ${paa.length > 1 ? 'are' : 'is'} on. The first is bit 0`) : T(`På: ${og(paa.map((x) => (typeof x === 'number' ? `bit ${x}` : x)))}`, `On: ${og(paa.map((x) => (typeof x === 'number' ? `bit ${x}` : x)))}`)));
    }
    if (K.snudd(p)) ut.push(esc(T(`Ordene står omvendt i regulatoren: 1 heter ${p.state_text[1]} og 0 heter ${p.state_text[0]}`, `The words are the wrong way round in the controller: 1 is called ${p.state_text[1]} and 0 is called ${p.state_text[0]}`)));
    if (p.skala && v !== null) ut.push(esc(T(`Telleverket står på ${verdi({value: Math.round(v / p.skala)})}, og ett steg er ${visTall(p.skala)} ${u}`, `The counter stands at ${verdi({value: Math.round(v / p.skala)})}, and one step is ${visTall(p.skala)} ${u}`).trim()));
    const satt = !iFortid() && SATT.get(`${adr()}|${p.objid}`); // What was set for good from here, for as long as it is so, or who it was that took it back.
    const staar = satt && nesten(p.value, satt.v), tatt = satt && !staar && satt.tatt && nesten(p.value, satt.tatt.v) ? satt.tatt : null; if (staar || tatt) ut.push(esc(sattOrd(p, staar ? {...satt, tatt: null} : satt)));
    const pa = d['priority-array']; if (Array.isArray(pa) && !iFortid()) { const i = pa.findIndex((q) => q !== null && q !== undefined); if (i >= 0 && i < 15 && !(tatt && tatt.pri === i + 1)) {
      ut.push(T(`Holdes på prioritet ${i + 1}${PRI_NAVN[i + 1] ? `, ${PRI_NAVN[i + 1][0]}` : ''}`, `Held at priority ${i + 1}${PRI_NAVN[i + 1] ? `, ${PRI_NAVN[i + 1][1]}` : ''}`));
      const f = (d._slippes || []).find((q) => q.pri === i + 1 && q.t * 1000 > Date.now() - 60000); if (f) ut.push(T(`Slippes av seg selv ${K.klokka(f.t * 1000)}`, `Released by itself ${K.klokka(f.t * 1000)}`));
    } }
    return ut.join('. ');
  }
  const tidDor = (t, kl) => (window.nabeTid && !iFortid() ? window.nabeTid.dor(t, kl) : esc(kl));
  // The same without the ways out of it, for who only reads.
  function faktaTekst(p) { const e = document.createElement('div'), sp = spFor(p); e.innerHTML = faktaHtml(p); return [sp ? T(`Skal være ${verdi(sp)}`, `Should be ${verdi(sp)}`) : '', e.textContent].filter(Boolean).join('. '); }
  function friskFakta(p) { const e = document.querySelector('#inspector > .ting-fakta'); if (e) morfInn(e, faktaHtml(p)); }

  /* ------------------------------------------------------------ nothing picked: what has happened here
     A time is a way back to it, and what it was about is a way to that. */
  let sagtSist = 0;
  // Why a controller started again. One that hung and was let go of by its own guard has something wrong with it.
  const START = {coldstart: ['Enheten startet', 'The device started'], warmstart: ['Enheten startet på nytt', 'The device restarted'], 'detected-power-lost': ['Enheten startet igjen etter strømbrudd', 'The device started again after a power cut'], 'detected-powered-off': ['Enheten startet igjen etter å ha vært slått av', 'The device started again after being switched off'],
    'hardware-watchdog': ['Enheten hang og startet seg selv på nytt', 'The device hung and restarted itself'], 'software-watchdog': ['Programmet hang, og enheten startet seg selv på nytt', 'The program hung, and the device restarted itself'], 'activate-changes': ['Enheten startet på nytt for å ta i bruk endringer', 'The device restarted to put changes to use'], suspended: ['Enheten startet igjen etter en pause', 'The device started again after a pause']};
  const startet = (ip) => { const r = ((S.identity || {})[ip] || {}).restart; return r && r.t ? {t: r.t, tekst: T(...(START[r.hvorfor] || START.warmstart)), slag: 'start', hengt: /watchdog/.test(r.hvorfor)} : null; };
  async function enheten() {
    const el = $('sisteSect'), ip = adr(); if (!el || !ip || !window.nabeTid) return; sagtSist = Date.now();
    let r; try { r = await window.nabeTid.siste(ip, 7); } catch { return; } if (adr() !== ip || S.selected || !el.isConnected) return;
    const rolig = !r.liste.length && r.fra && Date.now() / 1000 - r.fra > 180;
    // The start stands in its place among what happened, for a fortnight, and in the past only once it has been.
    const st = startet(ip), naa = window.nabeTid.t || Date.now() / 1000; if (st && st.t <= naa && naa - st.t < 14 * 86400) { r.liste.push(st); r.liste.sort((a, b) => b.t - a.t); r.liste.length = Math.min(7, r.liste.length); }
    const html = r.liste.length ? `<h3>${T('Det siste', 'Lately')}</h3>${r.liste.map((h) => h.slag === 'start' ? `<div class="ting-hendt">${r.fra && h.t >= r.fra ? tidDor(h.t, tk().klokka(h.t * 1000)) : `<span class="ting-naar">${esc(tk().klokka(h.t * 1000))}</span>`}<span>${esc(h.tekst)}</span></div>` : `<div class="ting-hendt">${tidDor(h.t, tk().klokka(h.t * 1000))}<button type="button" data-ting="punkt" data-o="${esc(h.o)}">${h.slag === 'alarm' ? `<svg class="ting-bj" viewBox="0 0 16 16" role="img" aria-label="${T('Alarm', 'Alarm')}"><path d="${tg().BJELLE}"/></svg>` : ''}${esc(h.tekst)}</button></div>`).join('')}`
      : rolig ? `<h3>${T('Det siste', 'Lately')}</h3><p>${T(`Ingenting har hendt siden ${tk().klokka(r.fra * 1000)}.`, `Nothing has happened since ${tk().klokka(r.fra * 1000)}.`)}</p>` : '';
    if (el._html === html) return; const foerst = !el._html; el._html = html; if (foerst) el.innerHTML = html; else morfInn(el, html); el.hidden = !html;
    if (foerst && html && !bevegelseAv() && !document.hidden) el.classList.add('bygges');
  }

  /* ------------------------------------------------------------ the page of the thing */
  const aapen = (id) => !!(loadPrefs().tingAapne || {})[id];
  const fold = (id, vis, inni) => `<div class="ting-fold${vis ? ' aapen' : ''}" data-fold="${id}"${vis ? '' : ' inert'}><div>${inni}</div></div>`;
  function knapper(p, navn) {
    const f = S.watch.some((w) => w.ip === adr() && w.objid === p.objid);
    return `<button type="button" class="cp ting-fest" data-ting="fest" aria-pressed="${f}" title="${f ? T('Slutt å følge', 'Stop following') : T('Fest i overvåkingen', 'Pin to the watch list')}">${f ? '★' : '☆'}</button><button class="cp" data-cp="${esc(navn)}" title="${T('Kopier taggen', 'Copy the tag')}">${strek('kopi')}</button>`;
  }
  function maalHtml(p) {
    const sp = spFor(p), endre = p.writable && !iFortid() ? `<button type="button" class="btn ting-endre" data-ting="skriv" aria-expanded="${aapen('skriv')}">${T('Endre', 'Change')}</button>` : '';
    return (sp ? `<button type="button" class="ting-maal" data-ting="punkt" data-o="${esc(sp.objid)}">${T('skal være', 'should be')} <b>${esc(verdi(sp))}</b></button>` : '') + endre;
  }
  const kurveHtml = (p) => (UTEN.test(p.type) ? '' : '<div class="ting-kurve" data-levende="kurve"></div>');
  const strengPlass = '<section class="ting-streng" data-levende="streng"></section>';

  function foer(el) { const s = el.querySelector(':scope > .ting-streng'); return s && s.firstElementChild ? {...maalOpp(s), aapnet: (s.querySelector('.ting-ledd.valgt') || {dataset: {}}).dataset.l} : null; }
  // Everything around the strand is new. The strand itself is never taken out of the page, so what runs in it goes on.
  function bytt(el, html) {
    const gml = el.querySelector(':scope > .ting-streng'), mal = document.createElement('template'); mal.innerHTML = html; const l = [...mal.content.childNodes], i = l.findIndex((n) => n.nodeType === 1 && n.classList.contains('ting-streng'));
    if (!gml || i < 0) { el.replaceChildren(...l); return; }
    while (gml.previousSibling) gml.previousSibling.remove(); while (gml.nextSibling) gml.nextSibling.remove(); gml.before(...l.slice(0, i)); gml.after(...l.slice(i + 1));
  }
  function etterpaa(el, p, f, ny) {
    const s = el.querySelector(':scope > .ting-streng'), k = el.querySelector(':scope > .ting-kurve');
    if (s) tegnStreng(s, p, f); if (k && (ny || !k._html)) tegnKurve(k, p, true); friskFakta(p); if (k) hentKurve(p);
  }
  // A newer value, from the round that goes by itself or from Live. The write form is left alone, somebody may be typing in it.
  function oppdater(p) {
    p = p || valgt(); const el = $('inspector'); if (!p || !el || !el.querySelector(':scope > .ting-streng')) return; const ip = adr(), n = Date.now() / 1000;
    if (!iFortid()) for (const q of [p, spFor(p)]) { const e = q && SERIER.get(`${ip}|${q.objid}`), v = q && !q.unread ? somTall(q.value) : null; if (!e || v === null) continue; const sist = e.nye.length ? e.nye[e.nye.length - 1] : null; if (!sist || sist[1] !== v || n - sist[0] > 14) { e.nye.push([n, v]); if (e.nye.length > 900) e.nye.splice(0, 300); } }
    const s = el.querySelector(':scope > .ting-streng'), k = el.querySelector(':scope > .ting-kurve'); tegnStreng(s, p, null); if (k) tegnKurve(k, p, false); friskFakta(p); const m = el.querySelector('.ting-maal'), sp = spFor(p); if (m && sp) { const t = verdi(sp), b = m.querySelector('b'); if (b.textContent !== t) b.textContent = t; }
  }

  let VAR_TAUS = false;
  if (window.nabeKontakt) window.nabeKontakt.lytt(() => { const t = !!S.activeDev && taus(); if (t !== VAR_TAUS) { VAR_TAUS = t; oppdater(); } });

  function velg(o, herfra) { if (!S.pointIndex.get(o)) return; TILSTAND.herfra = !!herfra; selectPoint(o); }
  function brett(id) {
    const a = {...(loadPrefs().tingAapne || {})}; a[id] = !a[id]; savePrefs({tingAapne: a}); const f = document.querySelector(`#inspector .ting-fold[data-fold="${id}"]`), b = document.querySelector(`#inspector [data-ting="${id}"]`);
    if (f) { f.classList.toggle('aapen', a[id]); f.toggleAttribute('inert', !a[id]); } if (b) b.setAttribute('aria-expanded', String(a[id]));
    if (a[id] && f && id === 'skriv') setTimeout(() => { const i = f.querySelector('#wVal'); if (i) i.focus({preventScroll: true}); }, 60);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#inspector [data-ting]'); if (!b) return; const m = TILSTAND.m, h = b.dataset.ting;
    if (h === 'punkt') { if (b.dataset.ip && b.dataset.ip !== adr()) gaaTilPunkt(b.dataset.ip, b.dataset.o); else if (b.dataset.o) velg(b.dataset.o, !!b.closest('.ting-l')); } else if (h === 'dor') { const l = m && m.ledd[+b.dataset.i]; if (l && l.dor) l.dor(); }
    else if (h === 'fest') { togglePin(S.selected); const p = valgt(), t = p && b.closest('.insp-title'); if (t) { const i = document.createElement('template'); i.innerHTML = knapper(p, ''); b.replaceWith(i.content.querySelector('.ting-fest')); t.querySelector('.ting-fest').focus({preventScroll: true}); } }
    else if (h === 'skriv' || h === 'egenskaper') brett(h); else if (h === 'aapne') { if (m && m.aapne) m.aapne(); }
    else if (h === 'flere') { TILSTAND.mer.add(b.dataset.l); tegnStreng($('inspector').querySelector('.ting-streng'), valgt(), foer($('inspector'))); }
    else if (h === 'fane') { SIDE.side = b.dataset.fane; tegnStreng($('inspector').querySelector('.ting-streng'), valgt(), null); }
    else if (h === 'bytt') { const o = S.selected; if (document.body.classList.contains('viser-skjema')) { sk().visTabell(); setTimeout(() => { const r = document.querySelector(`#pointsWrap tr[data-o="${CSS.escape(o)}"]`); if (r) r.scrollIntoView({block: 'center'}); }, 80); } else sk().finnPunkt(o, true); setTimeout(() => { const p = valgt(); if (p) tegnStreng($('inspector').querySelector('.ting-streng'), p, null); }, 500); }
  });
  // Up and down along the strand, and Enter to go there. The list in the middle does not move along.
  $('inspector').addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !e.target.closest('.ting-l')) return; const l = [...$('inspector').querySelectorAll('.ting-l :is(.ting-k:not(:disabled),.ting-p)')], i = l.indexOf(e.target.closest('button')); if (i < 0) return;
    e.preventDefault(); e.stopPropagation(); const n = l[e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : klem(0, i + (e.key === 'ArrowDown' ? 1 : -1), l.length - 1)]; n.focus();
  }, true);

  /* On the curve: what it was, and a press to see all of the plant as it was then. */
  const kurven = (e) => (e.target.closest ? e.target.closest('#inspector > .ting-kurve, #zoomKurve') : null); let drar = null;
  document.addEventListener('pointermove', (e) => {
    const el = drar || kurven(e); if (!el) { const v = document.querySelector('.ting-pek:not([hidden])'); if (v) { v.hidden = true; v.parentElement._pekX = undefined; } return; }
    pek_(el, e.clientX - el.getBoundingClientRect().left); if (drar && window.nabeTid && el._pekT !== undefined && iFortid()) window.nabeTid.til(el._pekT);
  });
  document.addEventListener('pointerdown', (e) => { const el = kurven(e); if (!el || el.id === 'zoomKurve' || e.button || !el._g || !window.nabeTid) return; e.preventDefault(); pek_(el, e.clientX - el.getBoundingClientRect().left); drar = el; window.nabeTid.til(el._pekT); });
  for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { drar = null; });
  // The wheel over it takes in more time, or less.
  document.addEventListener('wheel', (e) => { const el = kurven(e); if (!el || !el._g || e.ctrlKey) return; e.preventDefault(); const p = valgt(), mest = Math.max(120, Date.now() / 1000 - el._g.foerst), nytt = (s) => klem(120, Math.min(s, mest) * (e.deltaY > 0 ? 1.25 : .8), 86400); if (el.id === 'zoomKurve') { STOR.valgt = true; STOR.spenn = nytt(STOR.spenn); if (p) avstand(p, false); return; } LITEN.valgt = true; spenn = nytt(spenn); if (p) tegnKurve(el, p, false); }, {passive: false});
  if (window.ResizeObserver) { let b = 0; new ResizeObserver(() => { const el = $('inspector'), k = el.querySelector(':scope > .ting-kurve'), p = valgt(); if (k && p && el.clientWidth !== b) { b = el.clientWidth; tegnKurve(k, p, false); } }).observe($('inspector')); }

  // The colours of a line go by the sheet it stands on.
  etter('applyTheme', () => { const p = valgt(), k = document.querySelector('#inspector > .ting-kurve'); if (!p || !S.activeDev) return; if (k) tegnKurve(k, p, false); if (!$('zoomOverlay').hidden) avstand(p, false); if (S.tlData) renderInspector(); });
  if (typeof etter === 'function') etter('updateValueCells', () => { if (S.selected && !document.hidden) updateInspectorLive(); });
  setInterval(() => { if (S.activeDev && !S.selected && !document.hidden && !iFortid() && Date.now() - sagtSist > 14000 && !(window.nabePopupAapen && window.nabePopupAapen())) enheten(); }, 3000);
  // What NABE was to let go of by now is looked at again, also without Live.
  setInterval(() => { if (S.selected && S.detail && !document.hidden && !iFortid() && (S.detail._slippes || []).some((q) => q.t * 1000 < Date.now() - 2000) && Date.now() - (S.detailNaar || 0) > 6000) { const o = S.selected; refreshOne(o).then(() => friskDetalj(o)); } }, 2000);
  addEventListener('resize', () => { const p = valgt(); if (p && !$('zoomOverlay').hidden) avstand(p, false); });
  setInterval(() => { const p = valgt(); if (!p || document.hidden || iFortid() || (window.nabePopupAapen && window.nabePopupAapen() && $('zoomOverlay').hidden)) return; hentKurve(p, false); if (!$('zoomOverlay').hidden) { avstand(p, false); return; } const k = document.querySelector('#inspector > .ting-kurve'); if (k && !drar) tegnKurve(k, p, false); }, 5000);

  /* Set for good, and is it? A program that writes its own value every second takes it back before anybody has looked away. NABE looks again four times in the
     first minute, and what it finds is said once, with who it was. */
  const SATT = new Map();
  const nesten = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= Math.max(.011, Math.abs(b) * 1e-4) : String(a) === String(b));
  async function voktSatt(p, v, a) {
    const nk = `${a}|${p.objid}`, min = {v: /^binary-(in|out|val)/.test(p.type) ? (/^(1|active|true)$/i.test(v) ? 'active' : 'inactive') : v, t: Date.now()}; SATT.set(nk, min);
    for (const ms of [2500, 6000, 15000, 35000]) {
      await new Promise((r) => setTimeout(r, ms)); if (SATT.get(nk) !== min || iFortid()) return;
      let d; try { d = await api('/api/poll', {targets: {[a]: [p.objid]}}); } catch { continue; }
      const naa = ((d.values || {})[a] || {})[p.objid]; if (naa === undefined || naa === null || nesten(naa, min.v)) continue;
      min.tatt = {v: naa, t: Date.now()};
      try { const x = await api('/api/object/detail', {address: a, objid: p.objid}), pa = (x.properties || {})['priority-array']; if (Array.isArray(pa)) min.tatt.pri = pa.findIndex((q) => q !== null && q !== undefined) + 1; } catch { /* then it is not said who */ }
      if (adr() === a && S.selected === p.objid) { const q = S.pointIndex.get(p.objid); if (q) q.value = naa; await friskDetalj(p.objid); renderPoints(); }
      toast(sattOrd(p, min), true); return;
    }
  }
  function sattOrd(p, x) {
    const som = (v) => verdi({...p, value: v, status: [], unread: false}), kl = window.nabeTolk.klokka(x.t);
    if (!x.tatt) return T(`Satt til ${som(x.v)} herfra ${kl}`, `Set to ${som(x.v)} from here ${kl}`);
    const sek = Math.max(1, Math.round((x.tatt.t - x.t) / 1000)), n = x.tatt.pri;
    return n && n < 16 ? T(`Satt til ${som(x.v)}, men prioritet ${n} holder punktet på ${som(x.tatt.v)}`, `Set to ${som(x.v)}, but priority ${n} holds the point at ${som(x.tatt.v)}`)
      : T(`Satt til ${som(x.v)}, men programmet i enheten skrev ${som(x.tatt.v)} etter ${sek} sekunder. Skal verdien stå, må den settes på en sterkere prioritet`, `Set to ${som(x.v)}, but the program in the device wrote ${som(x.tatt.v)} after ${sek} seconds. For the value to stay it must be set at a stronger priority`);
  }
  window.nabeTing = {
    // The thing by itself, as it stands on a line: what it is, and how far on it is, in percent
    rent, tegn: (art, andel) => symbol({art, ror: null, k: {art, pkt: andel === null ? {} : {paadrag: {value: andel, unit_symbol: '%', type: 'analog-output', status: []}}}, vtype: 'rotor'}),
    utenVerdi, objektHtml, sagtObjekt, dorTil, voktSatt, enheten, skrev, avstand, faktaTekst, knapper, maalHtml, kurveHtml, strengPlass, fold, aapen, foer, bytt, etterpaa, oppdater, modell, faktaHtml, linjer, verdiVed, serier: SERIER, hent: hentSerier};
})();
