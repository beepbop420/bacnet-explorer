/* NABE - the building: the plant as a drawing that is alive.

   An elevation with what lies under it, drawn the way a technician draws: one weight of line, no shading, a grid that everything
   stands on. Every part of it is something NABE has read. A window is a room with its temperature written in it. The air
   handling units stand on the roof, and their fans turn as fast as the plant says. The circuits hang under the ground, and the
   water moves only where a pump runs. An empty window is a room nobody has told NABE about.

   The colour belongs to the plant. A room that is where it should be is white; one that is not takes colour, blue or orange, by
   how far off it is. A pipe has the colour of its water. Nothing else in the drawing, or around it, has any.

   Two layers: what stands still is drawn here, once. What moves is drawn over it by nabe-liv.js, for itself, apart from the page.
   The model (where everything is) is worked out apart from the drawing of it. Nothing here writes to the plant. */
'use strict';

(function bygget() {
  /* ---------------------------------------------------------------- colour
     One scale for temperature all over NABE. Blue to red over sand, so that it can be told apart by everyone, and there is
     always a number beside it. */
  const TRINN = [[-25, 52, 74, 138], [-5, 58, 108, 188], [6, 88, 148, 212], [13, 140, 184, 220], [18, 186, 198, 192], [22, 214, 192, 138], [28, 226, 174, 96],
    [38, 228, 146, 62], [50, 220, 114, 52], [65, 204, 80, 48], [80, 180, 54, 46], [100, 140, 36, 46]];
  const bland = (a, b, t) => a + (b - a) * t;
  const klem = (a, x, b) => Math.max(a, Math.min(b, x));
  function rgb(t) {
    if (!Number.isFinite(t)) return [158, 160, 164];
    let i = 0;
    while (i < TRINN.length - 2 && t > TRINN[i + 1][0]) i++;
    const a = TRINN[i], b = TRINN[i + 1], u = klem(0, (t - a[0]) / (b[0] - a[0]), 1);
    return [1, 2, 3].map((n) => Math.round(bland(a[n], b[n], u)));
  }
  const farge = (t) => `rgb(${rgb(t)})`;

  const mork = () => document.documentElement.dataset.theme !== 'light';
  // The same scale for a thin line, which has to be seen against the sheet it is drawn on: three to one, dark on white and light on the night.
  const lyshet = (c) => c.map((v) => (v / 255 <= .03928 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  function strek(t) {
    let c = rgb(t); const natt = mork();
    for (let i = 0; i < 24 && (natt ? lyshet(c) < .135 : lyshet(c) > .295); i++) c = c.map((v) => Math.round(natt ? v + (255 - v) * .06 : v * .96));
    return `rgb(${c})`;
  }
  const LYST = {blekk: '#17181a', tekst: '#5d6065', svak: '#8b8e93', linje: '#d5d5d1', flate: '#f3f3f0', ark: '#ffffff', varm: [246, 172, 108], kald: [142, 184, 238], lys: '#fff3cd', lysKant: '#e6cf8c', gloed: '#ffe7a0', gloedKant: '#dfbd63'};
  /* In the dark it is the house from the street, close up: the same wall, the same light in the windows, and the pipes down in the
     ground. A lit window is bright, so what stands in it is ink. */
  const MORKT = {natt: true, blekk: '#f1f4fc', tekst: '#b4c1de', svak: '#8493b8', linje: 'rgba(186,204,250,.2)', flate: '#2f4068', ark: '#1c2748', varm: [233, 138, 76], kald: [74, 134, 220], lys: '#ffd98a', lysKant: '#ffe5ad', gloed: '#ffd98a', gloedKant: '#ffe9bb', strek: '#d3ddf2', maskin: '#22315a', paaLys: '#2b2210'};
  // How far a room is from where it should be: nothing at one and a half degree, full colour at five.
  function avviksfarge(r, p = mork() ? MORKT : LYST) {
    const d = r.sp === null || r.sp === undefined ? (r.avvik > 0 ? r.t - 23 : r.t - 20.5) : r.t - r.sp;
    const u = klem(0, (Math.abs(d) - 1) / 4, 1), til = d > 0 ? p.varm : p.kald, fra = p === LYST ? [255, 255, 255] : [28, 39, 72];
    return `rgb(${til.map((c, i) => Math.round(bland(fra[i], c, .35 + .65 * u)))})`;
  }

  // What can be read on it: ink or white, the one that stands out the most. A room far too warm is orange, and white on orange is a guess.
  function blekkPaa(f) {
    const [r, g, b] = f.match(/[\d.]+/g).slice(0, 3).map((x) => { const c = x / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }), l = .2126 * r + .7152 * g + .0722 * b;
    return (l + .05) / .0545 > 1.05 / (l + .05) ? '#0b1020' : '#ffffff';
  }

  /* ------------------------------------------------------------- the model */
  const slagAv = (k) => {
    if (k.type === 'sprinkler') return 'sprinkler';
    const t = `${k.id} ${k.navn}`.toLowerCase(), d = k.deler || {}, har = (x) => x !== null && x !== undefined;
    if (/kjel\b|kjele\b|boiler/.test(t)) return 'kjel';
    if (/bereder|varmtvann|tappevann|akkumulator|\btank/.test(t)) return 'tank';
    if (/varmepumpe|\bvp\s?\d|\bik\s?\d|kj[øo]lemaskin|chiller|heat pump/.test(t)) return 'maskin';
    if (/m[åa]ler\b|meter\b/.test(t) && !har(d.pumpe) && !har(d.ventil)) return 'maaler';
    if (/fjernvarme|fjernkj[øo]l|district/.test(t)) return 'veksler';
    return 'kurs';
  };
  const deler = (k) => { const d = k.deler || {}; return [d.gjv, d.varme, d.kjol, d.til, d.fra].filter((x) => x !== null && x !== undefined).length + (d.filter ? 1 : 0); };
  // A number that has nothing but the room sensors it cools by is no circuit: it stood there as a grey pipe with nothing on it.
  const harRor = (k) => { const d = k.deler || {}, har = (x) => x !== null && x !== undefined; return slagAv(k) !== 'kurs' || har(d.pumpe) || har(d.ventil) || har(d.tur) || har(d.retur) || d.maaler || d.fjern || d.trykk; };
  // 32.01 is the short way of writing 320.01, and stands with the others of its kind.
  const nrAv = (id) => { const m = /^(\d{3})[._-](\d{2,3})$/.exec(String(id)), k = !m && /^(3[1-7])[._](\d{2})$/.exec(String(id)); return m ? [m[1], m[2]] : k ? [k[1] + '0', k[2]] : ['', String(id)]; };
  const romNokkel = (r) => `${r.hus || ''}|${r.rom}`;
  const ANDRE = '￿';

  /* data: {rom: the rooms, sy: the systems, both as the home page has them}. Gives every part its place.

     Everything stands on the left edge of the page, like the text over it and the list under it. The houses stand side by side on
     one ground, each with its own floors, and the floors that lie under the ground lie under it. The air handling units share
     the roofs. The circuits stand in rows under all of it, each kind of system for itself. */
  function modell(d, W) {
    const rom = d.rom || [], sy = d.sy || [], sted = window.nabeRom.plasser(rom.map((r) => ({key: romNokkel(r), rom: r.rom, hus: r.hus}))), fl = new Map();
    const flereHus = new Set([...sted.values()].map((p) => p.hus)).size > 1;
    for (const r of rom) {
      const p = sted.get(romNokkel(r)), hus = flereHus && !p.hus ? ANDRE : p.hus, etg = p.etg === null ? 1 : p.etg;
      if (!fl.has(hus)) fl.set(hus, new Map());
      const e = fl.get(hus);
      if (!e.has(etg)) e.set(etg, []);
      e.get(etg).push({...r, etgNavn: p.etg === null ? '' : p.etgNavn, romnr: p.nr});
    }
    const uten = !fl.size;
    if (uten) fl.set('', new Map([[1, []], [2, []]]));
    const antall = (e) => [...e.values()].flat().length, flest = (e) => Math.max(...[...e.values()].map((l) => l.length)), sum = (l) => l.reduce((a, b) => a + b, 0);
    let vinger = [...fl];
    const maksHus = klem(3, Math.floor(W / 105), 10);
    if (vinger.length > maksHus) {          // more houses than there is room for side by side: the big ones, and the rest as one
      vinger.sort((a, b) => (a[0] === ANDRE) - (b[0] === ANDRE) || antall(b[1]) - antall(a[1]));
      const rest = new Map(); for (const [, e] of vinger.splice(maksHus - 1)) for (const [n, l] of e) rest.set(n, (rest.get(n) || []).concat(l));
      vinger.push([ANDRE, rest]);
    }
    vinger.sort((a, b) => (a[0] === ANDRE) - (b[0] === ANDRE) || String(a[0]).localeCompare(String(b[0]), 'no', {numeric: true}));
    // The floors that are there, seen over the whole plant, so the same floor is at the same height in every house.
    const nivaa = [...new Set(vinger.flatMap(([, e]) => [...e.keys()]))].sort((a, b) => a - b), over = nivaa.filter((n) => n >= 0), under = nivaa.filter((n) => n < 0).reverse();
    if (!over.length) over.push(1);
    const navn = new Map(); for (const [, e] of vinger) for (const [n, l] of e) for (const r of l) if (r.etgNavn && !navn.has(n)) navn.set(n, r.etgNavn);

    /* Who stands on which roof. A unit stands on the house whose rooms it blows air to, where the tags of the dampers tell; the
       others share the roofs by how large the houses are. */
    const RENNE = 24, PAD = 7, MELLOM = 14;                    // the gutter with the floor numbers, the wall, and the way between two houses
    const agg = sy.filter((k) => k.type === 'ventilasjon').slice(0, 60), kurs = sy.filter((k) => k.type !== 'ventilasjon' && harRor(k)), antEtg = over.length + under.length;
    const H = vinger.map(([hn, e]) => ({hn, e, navn: hn === ANDRE ? T('Andre', 'Other') : hn, flest: klem(uten ? 14 : 2, flest(e), 140), agg: []}));
    for (const q of agg) {
      // Where the tag names the building, that is the building.
      const eget = q.hus && H.find((h) => h.hn === q.hus); if (eget) { eget.agg.push(q); continue; }
      const n = `${q.ip}|${q.nr || q.id}`, t = H.map((h) => [...h.e.values()].flat().filter((r) => r.syser && r.syser.includes(n)).length), m = Math.max(...t);
      (m ? H[t.indexOf(m)] : H.reduce((a, b) => ((b.flest + 2) / (b.agg.length + 1) > (a.flest + 2) / (a.agg.length + 1) ? b : a))).agg.push(q);
    }
    // A house is as wide as its rooms, or as what stands on its roof.
    const merkeW = (h) => (H.length > 1 && h.navn ? 18 + h.navn.length * 8 : 0), ledig = W - MELLOM * (H.length - 1), steg0 = agg.length ? klem(24, (ledig - sum(H.map(merkeW)) - 4) / agg.length, 146) : 0;
    const plassPaaTak = (steg) => { for (const h of H) h.min = h.agg.length * steg + (h.agg.length ? merkeW(h) : 0); };

    /* A floor with many rooms gets more than one line of windows. The number in a window wants 27 by 20; where that is not to be
       had by any number of lines, the one that gives the largest windows of a window's shape. Never a barcode. */
    const HOY = klem(230, 190 + rom.length * .35, 300), storst = uten ? 46 : 62, bred = (h, n, p) => Math.max(Math.ceil(h.flest / n) * p + 2 * PAD + RENNE, h.min);
    const prov = (n) => {
      let p = storst, w; while ((w = sum(H.map((h) => bred(h, n, p)))) > ledig && p > 4) p -= .5;
      const cH = klem(9, HOY / (antEtg * n), p >= 52 ? 42 : 32);
      // What does not fit is cut off at the edge of the picture, and a house nobody sees is the worst there is.
      return {n, p, cH, god: w > ledig ? -w : p >= 27 && cH >= 20 ? 100 - n : Math.min(p - klem(2, p * .2, 6), cH - (cH > 18 ? 6 : cH > 12 ? 4 : 3))};
    };
    // The units on the roofs are drawn smaller before anything has to go.
    let valgt = null; const proev = (steg) => { plassPaaTak(steg); valgt = [1, 2, 3, 4, 5, 6, 8, 10].map(prov).reduce((a, b) => (b.god > a.god + .5 ? b : a)); return valgt.god > 0; };
    // Sixteen units on one roof in a narrow window: those that want something are shown, and how many more there are.
    if (![steg0, 64, 44, 28].filter((s, i) => !i || s < steg0).some(proev)) {
      const h = H.reduce((a, b) => (b.agg.length > a.agg.length ? b : a)), bort = Math.min(h.agg.length - 1, Math.ceil((-valgt.god - ledig + 30) / 28));
      if (bort > 0) { h.agg = h.agg.sort((a, b) => (b.alarm > 0) - (a.alarm > 0) || (b.haand > 0) - (a.haand > 0)).slice(0, h.agg.length - bort); h.navn += ` +${bort}`; proev(28); }
    }
    const {n: linjer, p, cH} = valgt, etgH = cH * linjer + (linjer > 1 ? Math.min(7, cH * .4) : 0);
    const topp = agg.length ? (steg0 < 112 ? 56 : 70) : 24, bakke = Math.round(topp + over.length * etgH + 8), GAP = p < 9 ? 2 : p < 16 ? 3 : p < 30 ? 4 : 6, GAPY = cH > 18 ? 6 : cH > 12 ? 4 : 3;
    const yEtg = (n) => (n >= 0 ? bakke - 3 - (over.indexOf(n) + 1) * etgH : bakke + 4 + under.indexOf(n) * etgH);
    let x = 0, bunn = bakke;
    const hus = H.map((h) => {
      const {hn, e} = h, har = [...e.keys()], mineO = over.filter((n) => n <= Math.max(...har, over[0])), mineU = under.filter((n) => n >= Math.min(...har)), y = Math.round(bakke - mineO.length * etgH - 8);
      const w = Math.round(bred(h, linjer, p)), inni = w - 2 * PAD - RENNE, kol = Math.max(Math.ceil(h.flest / linjer), Math.floor(inni / p + .02)), bX = Math.round(x), X = (k) => Math.round(bX + RENNE + PAD + k * inni / kol + GAP / 2);
      const b = {key: 'h' + hn, navn: h.navn, x: bX, y, w, h: bakke - y, ned: Math.round(mineU.length * etgH + (mineU.length ? 8 : 0)), vindu: [], agg: h.agg, merkeW: merkeW(h)};
      b.etg = [...mineO, ...mineU].map((n) => ({navn: hn === ANDRE && !(e.get(n) || []).some((r) => r.etgNavn) ? '' : navn.get(n) || (uten ? '' : String(n)), y: yEtg(n) + etgH / 2}));
      for (const n of [...mineO, ...mineU]) for (let k = 0; k < kol * linjer; k++) {
        const r = (e.get(n) || [])[k], i = k % kol;
        b.vindu.push({key: r ? 'r|' + romNokkel(r) : `v${hn}|${n}|${k}`, x: X(i), y: Math.round(yEtg(n) + Math.floor(k / kol) * cH + GAPY / 2), w: X(i + 1) - X(i) - GAP, h: Math.round(cH - GAPY), rom: r || null});
      }
      bunn = Math.max(bunn, bakke + b.ned); x += w + MELLOM;
      return b;
    });
    const ut = [];
    for (const b of hus) {
      const n = b.agg.length; if (!n) continue;
      const l = b.agg.sort((a, c) => String(a.id).localeCompare(String(c.id), 'no', {numeric: true})), v = b.x + b.merkeW, steg = Math.min((b.x + b.w - v) / n, 210);
      const stor = steg >= 112 && l.some((z) => deler(z) > 2), w = stor ? klem(98, steg - 22, 132) : klem(20, steg - 14, 74), h = stor ? 40 : 26;
      l.forEach((k, i) => ut.push({key: k.key, k, x: Math.round(v + steg * i), y: b.y - h - 6, w: Math.round(w), h, steg, stor}));
    }
    // The circuits, in rows. A sprinkler system is one system, however many valves and controllers it is spread over.
    const grupper = new Map(), samlet = new Map();
    for (const q of kurs.filter((z) => z.type === 'sprinkler')) { const f = samlet.get(q.id); if (!f) samlet.set(q.id, {...q, antall: 1}); else { f.antall++; f.alarm += q.alarm; f.haand += q.haand; } }
    for (const q of [...kurs.filter((z) => z.type !== 'sprinkler'), ...samlet.values()]) { const g = q.type === 'sprinkler' ? '33' : nrAv(q.nr ?? q.id)[0]; if (!grupper.has(g)) grupper.set(g, []); grupper.get(g).push(q); }
    const orden = [...grupper].sort((a, b) => (a[0] === '') - (b[0] === '') || a[0].localeCompare(b[0])).map(([g, l]) => [g, l.sort((a, b) => String(a.id).localeCompare(String(b.id), 'no', {numeric: true}))]);
    const perRad = Math.max(1, Math.floor((W + 10) / 92)), alleK = orden.flatMap(([, l]) => l), mange = alleK.length > perRad * 4;
    // More than four rows of pipes is a wallpaper and no picture: three rows, the ones that need a hand first, and the rest when asked for.
    if (mange && !B.alleKurser) {
      const med = new Set(alleK.map((q, i) => [q.alarm || q.haand || q.stille ? 0 : 1, i, q]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, perRad * 3).map((z) => z[2]));
      for (const o of orden) o[1] = o[1].filter((q) => med.has(q));
      orden.splice(0, orden.length, ...orden.filter(([, l]) => l.length));
    }
    const trengs = sum(orden.map(([, l]) => l.length)) + (orden.length - 1) * .3, en = trengs <= perRad, steg = en ? klem(92, W / trengs, 148) : W / perRad, RAD = 178;
    const kurser = [], merker = [], y0 = bunn + (hus.some((b) => b.ned) ? 12 : 0); let rad = 0, kx = 0;
    for (const [nr, l] of orden) {
      let m = null;
      for (const q of l) {
        if (kx + steg > W + 6) { rad++; kx = 0; m = null; }
        if (!m) merker.push(m = {key: `g${nr}${rad}`, x: Math.round(kx), w: 0, nr, y: y0 + rad * RAD + 153, fort: merker.some((z) => z.nr === nr)});
        kurser.push({k: q, key: q.key, slag: slagAv(q), x: Math.round(kx + steg / 2 + 1), y: y0 + rad * RAD, w: 0, h: 0, steg}); kx += steg; m.w = Math.round(kx - m.x - 14);
      }
      if (en) kx += steg * .3;
    }
    return {W, H: kurser.length ? y0 + (rad + 1) * RAD - 8 + (mange ? 40 : 0) : bunn + 12, mange, antallK: alleK.length, bakke, bunn, y0, hus, agg: ut, kurser, merker, uten, etgH, p};
  }

  /* ------------------------------------------------------ what stands still */
  function rund(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
  const SKRIFT = '"NABE Tall","Lexend","Segoe UI",sans-serif';
  const skriv = (c, t, x, y, f, vekt, stor, sted) => { c.font = `${vekt} ${stor}px ${SKRIFT}`; c.textAlign = sted || 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = f; c.fillText(t, x, y); };
  const fmt = (v) => (Number.isFinite(v) ? visTall(v, Math.abs(v) >= 99.5 ? 0 : 1) : '');
  const kortTil = (c, t, w) => { if (c.measureText(t).width <= w) return t; while (t.length > 2 && c.measureText(t + '…').width > w) t = t.slice(0, -1); return t.trim() + '…'; };
  const iAvvik = (r) => (r.sp === null || r.sp === undefined || r.t === null ? null : r.t - r.sp);

  /* What a window says. The colour and the light say the rest, whichever of these is chosen. */
  const MODI = {
    temp: [() => T('Temperatur', 'Temperature'), (r) => (r.t === null ? null : fmt(r.t))],
    avvik: [() => T('Avvik', 'Deviation'), (r) => { const d = iAvvik(r); return d === null ? null : (d > 0 ? '+' : '') + fmt(d); }],
    luft: [() => T('Luft', 'Air'), (r) => (r.luft !== null ? `${Math.round(r.luft)}%` : r.mengde !== null ? String(Math.round(r.mengde)) : r.spj ? (r.spj.apent === null ? T('ulikt', 'mixed') : r.spj.tekst) : null)],
    co2: [() => 'CO2', (r) => (r.co2 === null ? null : String(Math.round(r.co2)))],
    rom: [() => T('Rom', 'Room'), (r) => r.romnr || r.rom],
  };
  function modus(rom) {
    const har = Object.keys(MODI).filter((m) => (m === 'rom' ? rom.length : rom.some((r) => MODI[m][1](r) !== null)));
    return {har, valgt: har.includes(B.modus) ? B.modus : har[0] || 'rom'};
  }

  function vindu(c, v, p) {
    const al = v.synlig ?? 1, r = Math.min(6, v.w * .24, v.h * .3), R = v.rom;
    if (al <= 0) return;
    c.globalAlpha = al;
    rund(c, v.x + .5, v.y + .5, v.w - 1, v.h - 1, r);
    if (!R) { c.strokeStyle = p.linje; c.globalAlpha = al * .7; c.lineWidth = 1; c.stroke(); return; }
    if (R.stille) {                    // the controller does not answer: the shutters are down, and there is no number that looks like now
      c.fillStyle = p.ark; c.fill(); c.save(); c.clip(); c.strokeStyle = p.svak; c.globalAlpha = al * .55; c.lineWidth = 1; c.beginPath(); for (let yy = v.y + 3; yy < v.y + v.h; yy += Math.max(3, v.h / 6)) { c.moveTo(v.x + 2, yy); c.lineTo(v.x + v.w - 2, yy); } c.stroke(); c.restore();
      c.globalAlpha = al; rund(c, v.x + .5, v.y + .5, v.w - 1, v.h - 1, r); c.strokeStyle = p.linje; c.lineWidth = 1; c.stroke(); return;
    }
    /* Two kinds of plants. With room control on a bus of its own (KNX) the light, the blinds and the motion are known each for
       itself, and then the window is lit when the light is. Where the rooms hang on the inputs of the controller there is a
       motion sensor and no light, and somebody being there is what turns it on. */
    const lys = R.lys !== null && R.lys !== undefined ? R.lys : R.folk === true;
    const gloed = lys && (v.w < 23 || v.h < 16);              // too small for a number: then the light may shine
    c.fillStyle = gloed ? p.gloed : lys ? p.lys : p.ark; c.fill();
    if (R.avvik) {                    // over the target it fills from the top, under it from the bottom, by how far off it is
      const d = iAvvik(R) ?? (R.avvik > 0 ? R.t - 23 : R.t - 20.5), liten = v.h < 16 || v.w < 15, n = Math.round((v.h - 1) * (liten ? .55 : klem(.34, Math.abs(d) / 5, 1)));
      c.save(); c.clip(); c.fillStyle = avviksfarge(liten ? {...R, t: 20 + Math.sign(d) * Math.max(3.5, Math.abs(d)), sp: 20} : R, p); c.fillRect(v.x, d > 0 ? v.y : v.y + v.h - n, v.w, n); c.restore();
      rund(c, v.x + .5, v.y + .5, v.w - 1, v.h - 1, r);
    }
    if (R.persienne > 2 && v.w >= 12 && v.h >= 13) {   // the blinds, as far down as they are
      c.save(); c.clip(); c.strokeStyle = p.svak; c.globalAlpha = al * .5; c.lineWidth = 1; c.beginPath();
      for (let yy = v.y + 2.5; yy < v.y + v.h * R.persienne / 100; yy += 3) { c.moveTo(v.x, yy); c.lineTo(v.x + v.w, yy); } c.stroke(); c.restore(); c.globalAlpha = al;
      rund(c, v.x + .5, v.y + .5, v.w - 1, v.h - 1, r);
    }
    c.strokeStyle = gloed ? p.gloedKant : lys ? p.lysKant : p.linje; c.lineWidth = 1; c.stroke();
    const nivaa = B.vist === 'luft' ? R.luft / 100 : B.vist === 'co2' && R.co2 !== null ? klem(0, (R.co2 - 400) / 1000, 1) : 0;
    if (nivaa > .05) { c.save(); c.clip(); c.fillStyle = p.linje; c.globalAlpha = al * .75; const n = Math.round(v.h * nivaa); c.fillRect(v.x, v.y + v.h - n, v.w, n); c.restore(); c.globalAlpha = al; }
    const paaLys = p.natt && lys, blekk = paaLys ? p.paaLys : p.blekk, tekst = paaLys ? '#5a4717' : p.tekst;
    const t = MODI[B.vist || 'temp'][1](R), x = v.x + v.w / 2, y = v.y + v.h / 2, vekt = R.avvik ? 600 : paaLys ? 500 : 400;
    if (v.w >= 46 && v.h >= 32 && B.vist !== 'rom') {        // room for its number too
      skriv(c, t === null ? '–' : t, x, y + 1, R.avvik || paaLys ? blekk : t === null ? p.svak : tekst, vekt, 13, 'center');
      c.font = `400 10px ${SKRIFT}`; skriv(c, kortTil(c, String(R.rom), v.w - 6), x, y + 13, paaLys ? '#7a632a' : R.avvik ? p.tekst : p.svak, 400, 10, 'center');
    } else if (v.w >= 20 && v.h >= 15 && t !== null) { let st = 11; c.font = `${vekt} 11px ${SKRIFT}`; if (c.measureText(t).width > v.w - 2) { st = 9.5; c.font = `${vekt} 9.5px ${SKRIFT}`; } if (c.measureText(t).width <= v.w) skriv(c, t, x, y + st * .36, R.avvik || paaLys ? blekk : tekst, vekt, st, 'center'); }
    else if (R.avvik && v.w >= 15 && v.h >= 16) trekant(c, x, y, R.avvik, Math.min(4, v.w * .24), blekk);
  }
  function trekant(c, x, y, opp, s, f) { const q = opp > 0 ? -s : s; c.fillStyle = f; c.beginPath(); c.moveTo(x, y + q); c.lineTo(x - s * 1.1, y - q * .8); c.lineTo(x + s * 1.1, y - q * .8); c.closePath(); c.fill(); }

  /* It is the outdoor sensor of the plant itself that says so: below zero there is snow on the roofs, and a little in the air. */
  const kaldt = () => !!(B.d && window.nabeLiv && window.nabeLiv.kaldt(B.d.ute ?? NaN)), SNO = '#eef3ff', froAv = (s) => { let h = 7; for (const t of String(s)) h = (h * 31 + t.charCodeAt(0)) % 997; return h; };
  function kappe(c, x, y, w, h, n, p) {
    if (!kaldt() || w < 12) return;
    window.nabeLiv.kappe(c, x, y, w, h, froAv(n), p.natt ? SNO : '#ffffff'); if (!p.natt) { c.strokeStyle = '#b3b8c4'; c.lineWidth = 1; c.stroke(); }        // on white paper it has an outline
  }

  let skinnet = null;
  function skinn() { if (skinnet) return skinnet; const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'), g = x.createRadialGradient(48, 48, 6, 48, 48, 48); g.addColorStop(0, 'rgba(255,206,122,.5)'); g.addColorStop(.42, 'rgba(255,198,108,.2)'); g.addColorStop(1, 'rgba(255,190,100,0)'); x.fillStyle = g; x.fillRect(0, 0, 96, 96); return (skinnet = c); }
  function hus(c, b, p, alene) {
    c.globalAlpha = 1; const r = Math.min(10, b.w / 5);
    rund(c, b.x, b.y, b.w, b.h + b.ned + .5, [r, r, b.ned ? r : 0, b.ned ? r : 0]); c.fillStyle = p.flate; c.fill();
    if (p.natt) {                     // the edge of the roof, and the light that falls out of the windows
      if (!kaldt()) { rund(c, b.x + 7, b.y - 1.5, b.w - 14, 3, 1.5); c.fillStyle = p.strek; c.fill(); }
      for (const v of b.vindu) { const R = v.rom; if (R && !R.stille && (R.lys !== null && R.lys !== undefined ? R.lys : R.folk === true)) { c.globalAlpha = (v.synlig ?? 1) * .75; c.drawImage(skinn(), v.x - v.w * .75, v.y - v.h * .85, v.w * 2.5, v.h * 2.7); } } c.globalAlpha = 1;
    }
    kappe(c, b.x + 5, b.y + 2, b.w - 10, 6, b.key, p);
    for (const e of b.etg) if (e.navn) skriv(c, e.navn, b.x + 15, e.y + 4, p.svak, 400, 11, 'center');
    if (!alene && b.navn) skriv(c, b.navn, b.x + 8, b.y - 7, p.blekk, 600, 13);
    for (const v of b.vindu) vindu(c, v, p);
    c.globalAlpha = 1;
  }

  /* An air handling unit, seen from the side, with the parts it has in the order the air meets them: in through the filter,
     through the recovery, the heating and the cooling, and out with the fan. The extract air goes the other way on top. */
  function aggregat(c, a, p) {
    const al = (a.synlig ?? 1) * (a.k.stille ? .42 : 1); if (al <= 0) return;
    c.globalAlpha = al;
    const {x, w, h} = a, y = a.y - (1 - (a.vekst ?? 1)) * 18, d = a.k.deler || {}, F = a.vifter = a.vifter || {};
    const strek = (f) => { c.beginPath(); f(); c.stroke(); };
    c.lineWidth = 1.25; c.strokeStyle = p.natt ? p.strek : p.tekst; c.fillStyle = p.maskin || p.ark; c.lineJoin = 'round';
    const kx = x + w * .62; strek(() => { c.moveTo(kx, y + h); c.lineTo(kx, y + h + 6); c.moveTo(kx + 9, y + h); c.lineTo(kx + 9, y + h + 6); });
    rund(c, x + .5, y + .5, w - 1, h - 1, a.stor ? 9 : 7); c.fill(); c.stroke(); kappe(c, x + 6, y + 1.5, w - 12, 3.6, a.key, p); c.globalAlpha = al; c.lineWidth = 1.25; c.strokeStyle = p.natt ? p.strek : p.tekst;
    const vifte = (navn, vx, vy, r) => { F[navn] = Object.assign(F[navn] || {}, {x: vx, y: vy, r}); strek(() => c.arc(vx, vy, r, 0, 7)); };
    if (!a.stor) {
      delete F.fra; a.rotor = null;
      vifte('til', w > 34 ? x + w - 14 : x + w / 2, y + h / 2, Math.min(9, h * .35, w * .36));
      if (w > 46) { strek(() => { for (let i = 0; i < 4; i++) c[i ? 'lineTo' : 'moveTo'](x + (i % 2 ? 15 : 9), y + 6 + i * (h - 12) / 3); }); rund(c, x + 22, y + 6, 6, h - 12, 2); c.fillStyle = farge(a.k.hoved ? a.k.hoved.v : NaN); c.fill(); }
    } else {
      const yA = y + 12, yT = y + 28.5, g = x + Math.round(w * .36);
      c.strokeStyle = p.linje; c.lineWidth = 1; strek(() => { c.moveTo(x + 7, y + 20); c.lineTo(d.gjv ? g - 8 : x + w - 7, y + 20); if (d.gjv) { c.moveTo(g + 8, y + 20); c.lineTo(x + w - 7, y + 20); } });
      c.strokeStyle = p.natt ? p.strek : p.tekst; c.lineWidth = 1.25;
      if (d.gjv === 'kryss') strek(() => { c.moveTo(g, y + 6); c.lineTo(g + 12, y + 20); c.lineTo(g, y + 34); c.lineTo(g - 12, y + 20); c.closePath(); c.moveTo(g - 6, y + 13); c.lineTo(g + 6, y + 27); c.moveTo(g + 6, y + 13); c.lineTo(g - 6, y + 27); });
      else if (d.gjv === 'vaeske') { for (const yy of [yA, yT]) { rund(c, g - 4, yy - 7, 8, 14, 2.5); c.stroke(); } strek(() => { c.moveTo(g, yA + 7); c.lineTo(g, yT - 7); }); }
      else if (d.gjv) { rund(c, g - 5, y + 5, 10, 30, 5); c.stroke(); a.rotor = {x: g - 5, y: y + 5, w: 10, h: 30}; }
      if (d.filter) strek(() => { for (let i = 0; i < 4; i++) c[i ? 'lineTo' : 'moveTo'](x + (i % 2 ? 17 : 10), yT - 6.5 + i * 4.3); });
      let bx = g + (d.gjv ? 19 : 10);
      for (const [v, f, minus] of [[d.varme, 52, 0], [d.kjol, 4, 1]]) {
        if (v === null || v === undefined) continue;
        rund(c, bx - 4.5, yT - 7.5, 9, 15, 2.5); c.fillStyle = v > 1 ? farge(f) : p.ark; c.fill(); c.stroke();
        c.strokeStyle = v > 1 ? '#fff' : p.tekst; strek(() => { c.moveTo(bx - 2.2, yT); c.lineTo(bx + 2.2, yT); if (!minus) { c.moveTo(bx, yT - 2.2); c.lineTo(bx, yT + 2.2); } }); c.strokeStyle = p.tekst; bx += 15;
      }
      if (d.til !== null) vifte('til', x + w - 13, yT, 6.5);
      if (d.fra !== null && d.fra !== undefined) vifte('fra', x + 14, yA, 6.5);
    }
    // Over the unit: its number, then what is wrong with it, then the supply air, as far as there is room.
    const ved = a.steg > w + 24, merket = a.k.alarm || a.k.haand || a.k.stille;
    if (a.steg > 58) {
      c.font = `500 12px ${SKRIFT}`; const t = kortTil(c, String(a.k.id), a.steg - (merket && !ved ? 28 : 12)); skriv(c, t, x, y - 7, p.blekk, 500, 12);
      let b = x + c.measureText(t).width + 7;
      if (merket && !ved) { merke(c, a.k, b + 6, y - 11, p, a); b += 18; }
      if (a.k.hoved && b + 27 < x + a.steg - 6) skriv(c, fmt(a.k.hoved.v), b, y - 7, p.tekst, 400, 12);
    } else if (!ved) merke(c, a.k, x + w / 2, y - 9, p, a);
    if (ved) merke(c, a.k, x + w + 9, y + (a.stor ? 12 : h / 2), p, a);
    c.globalAlpha = 1;
  }

  // What needs a hand: a bell for an alarm, a letter in a square for what somebody has set by hand. The shape says it.
  const BJELLE_D = 'M8 1.1a1 1 0 0 1 1 1v.4c1.9.4 3.2 2.1 3.2 4v2.4l1.5 2.2v.9H2.3v-.9l1.5-2.2V6.5c0-1.9 1.3-3.6 3.2-4v-.4a1 1 0 0 1 1-1zM6.2 13.4h3.6a1.8 1.8 0 0 1-3.6 0z', BJELLE = new Path2D(BJELLE_D);
  function merke(c, k, x, y, p, e) {
    e.mx = x; e.my = y; if (e.skjul) return;
    if (k.stille) { const g = c.globalAlpha; c.globalAlpha = 1; c.strokeStyle = p === LYST ? '#c22412' : '#ff7a66'; c.lineWidth = 2; c.lineCap = 'round'; c.beginPath(); c.moveTo(x - 4, y - 4); c.lineTo(x + 4, y + 4); c.moveTo(x + 4, y - 4); c.lineTo(x - 4, y + 4); c.stroke(); c.globalAlpha = g; c.lineCap = 'butt'; return; }
    if (k.alarm) { c.save(); c.translate(x - 6, y - 6.5); c.scale(.8, .8); c.fillStyle = p === LYST ? '#c22412' : '#ff7a66'; c.fill(BJELLE); c.restore(); }
    else if (k.haand) { rund(c, x - 6.5, y - 6.5, 13, 13, 4); c.fillStyle = p === LYST ? '#7d5c00' : '#e9b93a'; c.fill(); skriv(c, 'H', x, y + 3.6, p.ark, 700, 10, 'center'); }
  }

  /* A circuit as in a piping diagram: the flow goes up on the left, the return comes down on the right. On the flow, from below:
     the valve, the pump, and the sensor. With both a pump and a valve the circuit mixes, and then the return has a way across to
     the valve. The pump is a circle with an arrow the way it pushes; the arrow is filled when it runs. */
  function kurs(c, q, m, p) {
    const al = (q.synlig ?? 1) * (q.k.stille ? .42 : 1); if (al <= 0) return;
    c.globalAlpha = al; c.lineJoin = 'round'; c.lineCap = 'butt';
    const s = 12, y0 = q.y, yb = y0 + 82 * (q.vekst ?? 1), x = q.x, d = q.k.deler || {}, L = x - s, R = x + s, har = (v) => v !== null && v !== undefined;
    const T1 = d.tur ?? NaN, T2 = d.retur ?? NaN, tur = Number.isFinite(T1) ? T1 : T2, ret = Number.isFinite(T2) ? T2 : tur, fT = farge(tur), fR = farge(ret);
    const strek = (f, w, a) => { c.strokeStyle = f; c.lineWidth = w; c.beginPath(); a(); c.stroke(); };
    q.ror = {s, y0: y0 + 5, yb, x}; q.hull = [];
    if (q.slag === 'sprinkler') {
      strek(p.tekst, 4, () => { c.moveTo(x, y0); c.lineTo(x, y0 + 62); });
      strek(p.tekst, 1.5, () => { c.moveTo(x - 9, y0 + 67); c.lineTo(x + 9, y0 + 67); for (const dx of [-8, 0, 8]) { c.moveTo(x + dx * .7, y0 + 71); c.lineTo(x + dx * 1.3, y0 + 80); } });
      q.ror = null;
    } else {
      strek(fT, 4, () => { c.moveTo(L, y0); c.lineTo(L, yb); c.arc(x, yb, s, Math.PI, Math.PI / 2, true); });
      strek(fR, 4, () => { c.arc(x, yb, s, Math.PI / 2, 0, true); c.lineTo(R, y0); });
      const boks = (w, h, yy, r) => { rund(c, x - w / 2, yy, w, h, r); c.fillStyle = p.ark; c.fill(); c.lineWidth = 1.25; c.strokeStyle = p.tekst; c.stroke(); q.hull.push([yy - 2, 9e9]); };
      if (q.slag === 'kjel') { boks(28, 34, yb - 16, 7); q.flamme = {x, y: yb + 11}; }
      else if (q.slag === 'maskin') { boks(30, 30, yb - 12, 7); q.vifter = q.vifter || {}; q.vifter.v = Object.assign(q.vifter.v || {}, {x, y: yb + 3, r: 10}); strek(p.tekst, 1.25, () => c.arc(x, yb + 3, 10, 0, 7)); }
      else if (q.slag === 'tank') { boks(24, 42, yb - 24, 11); c.fillStyle = fR; rund(c, x - 8, yb - 8, 16, 22, [3, 3, 7, 7]); c.fill(); }
      else if (q.slag === 'veksler') { boks(28, 28, yb - 10, 6); strek(p.tekst, 1.25, () => { c.moveTo(x - 14, yb + 18); c.lineTo(x + 14, yb - 10); }); }
      else if (q.slag === 'maaler') { boks(24, 24, yb - 9, 12); strek(p.tekst, 1.25, () => { c.arc(x, yb + 5, 6.5, Math.PI * 1.1, Math.PI * 1.9); c.moveTo(x, yb + 6); c.lineTo(x + 3.5, yb); }); }
      const harV = har(d.ventil), harP = har(d.pumpe), kilde = q.hull.length > 0, kryss = harV && harP && !kilde, vy = kilde ? y0 + 47 : y0 + 66, py = harV ? (kilde ? y0 + 26 : y0 + 40) : y0 + 44;
      if (harV) {
        if (kryss) strek(fR, 4, () => { c.moveTo(R, vy); c.lineTo(L + 7, vy); });
        // the bow tie; with a way across, a third wing towards it
        c.beginPath(); c.moveTo(L - 6.5, vy - 9); c.lineTo(L + 6.5, vy - 9); c.lineTo(L, vy); c.closePath(); c.moveTo(L - 6.5, vy + 9); c.lineTo(L + 6.5, vy + 9); c.lineTo(L, vy); c.closePath();
        if (kryss) { c.moveTo(L + 9, vy - 6.5); c.lineTo(L + 9, vy + 6.5); c.lineTo(L, vy); c.closePath(); }
        c.fillStyle = d.ventilLest && d.ventil > 1 ? p.blekk : p.ark; c.fill(); c.lineWidth = 1.35; c.strokeStyle = p.blekk; c.stroke();
        q.hull.push([vy - 11, vy + 11]);
        // The first circuit stands at the edge of the sheet: «100%» is a little smaller there, and ends a little closer to the valve.
        if (d.ventilLest) { const t = `${Math.round(d.ventil)}%`; c.font = `400 11px ${SKRIFT}`; const st = c.measureText(t).width > L - 11 ? 10 : 11; c.font = `400 ${st}px ${SKRIFT}`; skriv(c, t, Math.max(L - 11, c.measureText(t).width + 1), vy + 4, p.tekst, 400, st, 'right'); }
      }
      if (harP) {
        c.beginPath(); c.arc(L, py, 8.5, 0, 7); c.fillStyle = p.ark; c.fill(); c.lineWidth = 1.5; c.strokeStyle = p.blekk; c.stroke();
        c.beginPath(); c.moveTo(L, py - 6.2); c.lineTo(L + 5.3, py + 3.4); c.lineTo(L - 5.3, py + 3.4); c.closePath(); if (d.pumpe > 0) { c.fillStyle = p.blekk; c.fill(); } else { c.lineWidth = 1.25; c.stroke(); }
        q.hull.push([py - 10, py + 10]);
      }
      if (Number.isFinite(T1)) skriv(c, fmt(tur), L - 8, y0 + 18, p.blekk, 500, 11, 'right');
      if (Number.isFinite(T2)) skriv(c, fmt(ret), R + 8, y0 + 18, p.tekst, 400, 11, 'left');
    }
    const [nr, siste] = nrAv(q.k.id);
    c.font = `500 12px ${SKRIFT}`; skriv(c, kortTil(c, siste, q.steg - 10), x, y0 + 113, p.blekk, 500, 12, 'center');
    const navn = q.slag === 'sprinkler' ? (q.k.antall > 1 ? T(`${q.k.antall} ventiler`, `${q.k.antall} valves`) : T('Sprinkler', 'Sprinkler')) : String(q.k.navn || '').replace(/^[\s.,:\-]+/, '');
    if (nr && navn) { c.font = `400 11px ${SKRIFT}`; skriv(c, kortTil(c, navn, q.steg - 8), x, y0 + 129, p.tekst, 400, 11, 'center'); }
    merke(c, q.k, R + 16, y0 + 42, p, q);
    c.globalAlpha = 1;
  }

  /* The evening behind it, in the dark theme: over the whole width of the sheet, from the top of the page to the ground, and the
     ground down past the last of the pipes, where it goes over in the sheet. */
  function tegnBak() {
    const el = B.bak, side = B.rot && B.rot.closest('.tom-hjem'); if (!el || !side) return;
    // The sky goes from edge to edge of the pane, also when what stands under it is kept narrow.
    const natt = mork(), ramme = B.rot.closest('#pointsWrap') || side, r = B.rot.getBoundingClientRect(), s = {left: ramme.getBoundingClientRect().left, top: side.getBoundingClientRect().top}, W = B.bakW = ramme.clientWidth, opp = Math.round(r.top - s.top), H = opp + B.m.H + 40, g = opp + B.m.bakke;
    // The snow falls behind the houses and in front of the sky, from the top of the page and down to the ground.
    const snor = natt && kaldt() && !rolig(); B.sno.hidden = !snor;          // a drawing on white paper has no weather
    if (B.snoK) { if (snor) Object.assign(B.sno.style, {left: `${Math.round(s.left - r.left)}px`, top: `${-opp}px`, width: `${W}px`, height: `${g}px`}); B.snoK.synlig(snor && B.ute); if (snor) B.snoK.sett({W, H: g, D: Math.min(2, window.devicePixelRatio || 1), f: {}, sno: {W, H: g - 2, al: .85, inn: opp + 40, f: '#eaf0ff'}}); }
    el.hidden = !natt; side.classList.toggle('natt', natt); if (!natt) return;
    el.style.left = `${Math.round(s.left - r.left)}px`; el.style.top = `${-opp}px`; const c = lerret(el, W, H); c.clearRect(0, 0, W, H);
    const hg = c.createLinearGradient(0, 0, 0, g); hg.addColorStop(0, '#111930'); hg.addColorStop(.5, '#1b2849'); hg.addColorStop(1, '#2b3b66'); c.fillStyle = hg; c.fillRect(0, 0, W, g);
    const aas = (hoyde, f, a, k, q) => { c.fillStyle = f; c.beginPath(); c.moveTo(0, g); for (let x = 0; x <= W + 20; x += 20) c.lineTo(x, g - hoyde * (.52 + .26 * Math.sin(x * a + q) + .2 * Math.sin(x * k + q * 2.3) + .07 * Math.sin(x * a * 3.7))); c.lineTo(W, g); c.closePath(); c.fill(); };
    const h = Math.min(150, (g - opp) * .9); aas(h, '#243259', .0041, .0093, .8); aas(h * .56, '#1e2b4f', .0062, .0151, 2.6);
    const jg = c.createLinearGradient(0, g, 0, H); jg.addColorStop(0, '#0f1628'); jg.addColorStop(.72, '#111a2e'); jg.addColorStop(1, '#141b30'); c.fillStyle = jg; c.fillRect(0, g, W, H - g);
    c.fillStyle = MORKT.strek; c.fillRect(0, g - .5, W, 2.5);
  }

  /* c is scaled to css pixels. */
  function tegnFast(c, m, p) {
    const {W, bakke} = m, typer = typeof SYSTEMTYPE !== 'undefined' ? SYSTEMTYPE : {};
    for (const b of m.hus) hus(c, b, p, m.hus.length < 2);
    for (const a of m.agg) aggregat(c, a, p);
    for (const q of m.kurser) kurs(c, q, m, p);
    // The ground: one line, a little heavier than the rest, with the mark for earth where no house stands on it.
    if (p.natt) { for (const g of m.merker) { c.fillStyle = p.linje; c.fillRect(g.x, g.y - 12, g.w, 1); } } else { c.fillStyle = p.blekk; c.fillRect(0, bakke, W, 1.5); }
    c.strokeStyle = p.natt ? 'transparent' : p.svak; c.lineWidth = 1; c.beginPath();
    const fri = []; let x0 = 0; for (const b of m.hus) { if (b.x - x0 > 8) fri.push([x0, b.x]); x0 = b.x + b.w; } if (W - x0 > 8) fri.push([x0, W]);
    const henger = m.y0 - bakke < 20 && m.kurser.length ? Math.max(...m.kurser.filter((q) => q.til ? q.til.y === m.y0 : q.y === m.y0).map((q) => q.x + 40)) : 0;
    for (const [a, b] of fri) for (let x = Math.max(a, henger) + 7; x < b; x += 7) { c.moveTo(x, bakke + 2); c.lineTo(x - 5, bakke + 7); }
    c.stroke();
    for (const g of m.merker) {
      if (!p.natt) { c.fillStyle = p.linje; c.fillRect(g.x, g.y - 12, g.w, 1); }
      if (g.fort) continue;
      const n = typer[g.nr], t = !g.nr ? T('Uten nummer', 'No number') : g.nr === '33' ? 'Sprinkler' : `${g.nr}${n ? ' ' + T(n[0], n[1]) : ''}`;
      c.font = `400 12px ${SKRIFT}`; skriv(c, kortTil(c, t, Math.max(g.w + 10, 60)), g.x, g.y + 5, p.tekst, 400, 12);
    }
  }

  /* The window of one room as a small sign, for the list: lit when the light is, the blinds as far down as they are, and the
     deviation from the top or the bottom, as in the drawing. */
  function rute(r) {
    const lys = r.lys !== null && r.lys !== undefined ? r.lys : r.folk === true, d = iAvvik(r) ?? (r.avvik > 0 ? 3 : -3), n = r.avvik ? Math.round(18 * klem(.34, Math.abs(d) / 5, 1)) : 0;
    const linjer = r.persienne > 2 ? Array.from({length: Math.floor(17 * r.persienne / 100 / 3)}, (_, i) => `M1 ${3.5 + i * 3}h20`).join('') : '';
    return `<svg class="by-rute${lys ? ' lys' : ''}" viewBox="0 0 22 18" aria-hidden="true"><rect x=".5" y=".5" width="21" height="17" rx="4.5"/>${n ? `<path class="av" style="--f:${avviksfarge(r)}" d="${d > 0 ? `M1 ${n}V5a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v${n - 5}z` : `M1 ${18 - n}h20v${n - 5}a4 4 0 0 1-4 4H5a4 4 0 0 1-4-4z`}"/>` : ''}${linjer ? `<path class="pe" d="${linjer}"/>` : ''}</svg>`;
  }

  /* ------------------------------------------------------------ what moves */
  function rotor(c, v, vinkel, blad, f) {
    c.save(); c.translate(v.x, v.y); c.rotate(vinkel); c.fillStyle = f;
    for (let i = 0; i < blad; i++) {
      c.rotate(2 * Math.PI / blad); c.beginPath(); c.moveTo(0, 0);
      c.bezierCurveTo(v.r * .5, -v.r * .24, v.r * .6, -v.r * .66, v.r * .18, -v.r * .78); c.bezierCurveTo(v.r * .02, -v.r * .56, -v.r * .02, -v.r * .28, 0, 0); c.fill();
    }
    c.beginPath(); c.arc(0, 0, v.r * .16, 0, 7); c.fill(); c.restore();
  }
  /* What moves is drawn by nabe-liv.js. It is told where things stand and how fast they go, and nothing else: a controller that
     does not answer stands still and faint, for nobody knows whether its fans turn. */
  function livData(m, p) {
    const vifter = [], hjul = [], vann = [], flammer = [], stille = rolig();
    const legg = (n, v, fart, vei, al) => vifter.push({n, x: v.x, y: v.y, r: v.r, fart: stille ? 0 : fart || 0, vei, al, start: !!B.t0});
    for (const a of m.agg) {
      if ((a.synlig ?? 1) < 1 || !a.vifter) continue;
      const d = a.k.deler || {}, taus = a.k.stille, til = taus ? 0 : d.til ?? a.fart, al = taus ? .42 : 1;
      if (a.vifter.til) legg(`${a.key}|t`, a.vifter.til, til, 1, al);
      if (a.vifter.fra) legg(`${a.key}|f`, a.vifter.fra, taus ? 0 : d.fra ?? 0, -1, al);
      if (a.rotor) hjul.push({...a.rotor, gaar: til > 0 && !stille, al});
    }
    for (const q of m.kurser) {
      if ((q.synlig ?? 1) < 1) continue;
      const fart = q.k.stille || stille ? 0 : q.fart || 0, al = q.k.stille ? .42 : 1;
      if (q.ror && fart) vann.push({...q.ror, hull: q.hull, fart});
      if (q.vifter && q.vifter.v) legg(`${q.key}|v`, q.vifter.v, fart, .73, al);
      if (q.flamme) flammer.push({...q.flamme, gaar: fart > 0, al});
    }
    return {W: m.W, H: m.H, D: Math.min(3, window.devicePixelRatio || 1), f: {blekk: p.blekk, svak: p.svak, tekst: p.tekst, flamme: farge(40)}, vifter, hjul, vann, flammer, stille};
  }
  function liv() {
    if (!B.livK || !B.m || !B.p) return;
    const l = B.liv.style; if (l.width !== `${B.m.W}px`) l.width = `${B.m.W}px`; if (l.height !== `${B.m.H}px`) l.height = `${B.m.H}px`;
    B.livK.sett(livData(B.m, B.p));
  }

  /* --------------------------------------------------------- on the page
     One building at a time. The page gives it a place (data-levende="bygget") and the numbers; it keeps itself up to date. */
  const B = {rot: null, fast: null, liv: null, livK: null, sno: null, snoK: null, merk: null, tips: null, m: null, fra: null, t0: 0, d: null, p: null, sett: new Map(), valgt: null, ute: true};
  const MYK = (u) => 1 - Math.pow(1 - u, 4), HOPP = (u) => 1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2);
  const VARER = 620;
  const rolig = () => document.body.classList.contains('uten-bevegelse') || (typeof bevegelseAv === 'function' && bevegelseAv());
  const alleDeler = (m) => [...m.hus, ...m.hus.flatMap((b) => b.vindu), ...m.agg, ...m.kurser];
  const viser = () => (mork() ? MORKT : LYST);
  B.modus = (() => { try { return localStorage.getItem('nabe_bygg_modus') || 'temp'; } catch { return 'temp'; } })();
  function velgModus(m) { B.modus = m; try { localStorage.setItem('nabe_bygg_modus', m); } catch { /* private window */ } if (B.rot && B.rot.isConnected) tegnNaa(true); }

  // Between how it was and how it is: what moved glides, what is new lands.
  function mellom(naa) {
    const m = B.m;
    if (!B.t0) return false;
    let igjen = false;
    for (const e of alleDeler(m)) {
      const f = e.fra, u = klem(0, (naa - e.start) / VARER, 1);
      if (u < 1) igjen = true;
      const k = MYK(u);
      for (const n of ['x', 'y', 'w', 'h']) e[n] = f ? bland(f[n], e.til[n], k) : e.til[n];
      e.synlig = f ? 1 : klem(0, u * 2.4, 1); e.vekst = f ? 1 : Math.max(0, HOPP(u));
    }
    if (!igjen) B.t0 = 0;
    return true;
  }

  /* A mark that changes says so where it stands. A new alarm rings, one that is over gets its tick, and where somebody has let go of
     what was held by hand the H turns to an A. Then it is quiet again. */
  const HEND = {alarm: [1500, `<svg viewBox="0 0 16 16"><path d="${BJELLE_D}"/></svg>`], klar: [2300, '<svg viewBox="0 0 16 16"><path d="m3 8.6 3.3 3.3L13 4.8" pathLength="1"/></svg>'], auto: [2300, '<b>H</b><b>A</b>']};
  function hendelse(e, slag) {
    const i = document.createElement('i'); i.className = `by-hend ${slag}`; i.setAttribute('aria-hidden', 'true'); i.innerHTML = HEND[slag][1]; i.style.left = `${e.mx}px`; i.style.top = `${e.my}px`; e.skjul = 1; B.rot.append(i);
    setTimeout(() => { i.remove(); const n = B.m && [...B.m.agg, ...B.m.kurser].find((x) => x.key === e.key); if (n) { n.skjul = 0; tegnNaa(true); } }, HEND[slag][0]);
  }
  function hendt(gml, m) {
    if (rolig() || document.hidden || !B.ute) return; const l = [];
    for (const e of [...m.agg, ...m.kurser]) { const g = gml.get(e.key); if (!g || !g.k || g.skjul || g.k.stille || e.k.stille) continue; const s = e.k.alarm > g.k.alarm ? 'alarm' : g.k.alarm && !e.k.alarm && !e.k.haand ? 'klar' : g.k.haand && !e.k.haand && !e.k.alarm ? 'auto' : ''; if (s && e.mx) l.push([e, s]); }
    if (!l.length) return; for (const [e, s] of l.slice(0, 8)) hendelse(e, s); tegnNaa(true);
  }

  function byggPaaNytt() {
    const W = B.rot.clientWidth;
    if (!W || !B.d) return;
    const for_ = B.m, naa = performance.now(), m = modell(B.d, W);
    if (B.rot.style.height !== `${m.H}px`) { B.rot.style.height = `${m.H}px`; B.rot.style.minHeight = "0"; }
    const gml = new Map(for_ ? alleDeler(for_).map((e) => [e.key, e]) : []), foerste = !for_ || for_.W !== W && !rolig();
    let nye = 0;
    for (const e of alleDeler(m)) {
      e.til = {x: e.x, y: e.y, w: e.w, h: e.h}; e.synlig = 1; e.vekst = 1;
      const g = gml.get(e.key), kjent = B.sett.has(e.key);
      e.fra = g ? {x: g.x, y: g.y, w: g.w, h: g.h} : kjent || foerste && for_ ? e.til : null;
      if (g && g.vifter) e.vifter = g.vifter; if (g) { e.mx = g.mx; e.my = g.my; e.skjul = g.skjul; }
      e.start = e.fra ? naa : naa + Math.min(nye++ * 9, 700);
      B.sett.set(e.key, 1);
    }
    const endret = for_ && alleDeler(m).some((e) => !e.fra || Math.abs(e.fra.x - e.til.x) > .5 || Math.abs(e.fra.y - e.til.y) > .5);
    for (const e of [...m.agg, ...m.kurser]) e.fart = klem(0, e.k.fart || 0, 1);
    B.m = m; B.t0 = (endret || !for_) && !rolig() ? naa : 0;
    B.flere.hidden = !m.mange; if (m.mange) B.flere.textContent = B.alleKurser ? T('Vis færre kurser', 'Show fewer circuits') : T(`Vis alle ${m.antallK} kursene`, `Show all ${m.antallK} circuits`);
    if (!B.t0) for (const e of alleDeler(m)) { Object.assign(e, e.til); }
    tegnNaa(true); start(); if (for_ && !foerste) hendt(gml, m);
  }

  function lerret(c, W, H) {
    const D = Math.min(3, window.devicePixelRatio || 1);
    if (c.width !== Math.round(W * D) || c.height !== Math.round(H * D)) { c.width = Math.round(W * D); c.height = Math.round(H * D); c.style.width = `${W}px`; c.style.height = `${H}px`; }
    const x = c.getContext('2d'); x.setTransform(D, 0, 0, D, 0, 0); x._d = D;
    return x;
  }
  function tegnNaa(alt) {
    if (!B.m || !B.rot || !B.rot.isConnected) return;
    const m = B.m, flytter = mellom(performance.now());
    if (alt || flytter) {
      B.p = viser(); B.vist = modus(B.d.rom).valgt;
      const x = lerret(B.fast, m.W, m.H); x.clearRect(0, 0, m.W, m.H);
      tegnFast(x, m, B.p); const nb = `${m.W}|${m.H}|${m.bakke}|${B.rot.closest('#pointsWrap')?.clientWidth}|${B.rot.offsetTop}|${mork()}|${kaldt()}|${rolig()}`; if (nb !== B.nb) { B.nb = nb; tegnBak(); }
      liv();
    }
    settMerk(flytter);
  }

  // The page draws only while something in the building is on its way to a new place. What runs all the time runs by itself.
  let lokke = 0;
  function gaa() {
    lokke = 0;
    if (!B.rot || !B.rot.isConnected || document.hidden || !B.t0) return;
    tegnNaa(false); start();
  }
  function start() { if (!lokke && B.t0) lokke = requestAnimationFrame(gaa); }

  /* ------------------------------------------------------- point and read */
  function treff(x, y) {
    const m = B.m; if (!m) return null;
    const i = (e, r = 4) => x >= e.x - r && x <= e.x + e.w + r && y >= e.y - r && y <= e.y + e.h + r;
    const a = m.agg.find((e) => i(e, 6)); if (a) return {slag: 'agg', e: a};
    for (const b of m.hus) for (const v of b.vindu) if (v.rom && i(v, 2)) return {slag: 'rom', e: v};
    if (y > m.y0) { const q = m.kurser.find((e) => Math.abs(x - e.x) < e.steg / 2 && y > e.y && y < e.y + 138); if (q) return {slag: 'kurs', e: q}; }
    return null;
  }
  function flate(v) { const e = v.e; return v.slag === 'kurs' ? {x: e.x - e.steg / 2 + 3, y: e.y + 4, w: e.steg - 6, h: 132} : {x: e.x - 1.5, y: e.y - 1.5, w: e.w + 3, h: e.h + 3}; }
  // The frame round what is pointed at glides from the one to the next.
  function settMerk(straks) {
    const e = B.merk, v = B.valgt; if (!e) return;
    if (!v) { e.classList.remove('vis'); return; }
    const f = flate(v), nytt = !e.classList.contains('vis') || straks;
    if (nytt) e.style.transition = 'none';
    Object.assign(e.style, {width: `${f.w}px`, height: `${f.h}px`, borderRadius: `${v.slag === 'rom' ? 7 : v.slag === 'agg' ? 9 : 10}px`, transform: `translate(${f.x}px,${f.y}px)`});
    if (nytt) { void e.offsetWidth; e.style.transition = ''; }
    e.classList.add('vis');
  }
  const tall = (v) => (Number.isFinite(v) ? visTall(v, Math.abs(v) >= 100 ? 0 : 1) + ' °C' : '');
  const stor = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  function fortell(v) {
    if (v.slag === 'rom') {
      const r = v.e.rom, d = iAvvik(r), pr = (n, x) => (x === null || x === undefined ? '' : `${n} ${Math.round(x)} %`);
      if (r.stille) return [`${T('Rom', 'Room')} ${[r.rom, r.navn].filter(Boolean).join(', ')}`, `${T('Regulatoren', 'The controller')} ${window.nabeKontakt.linje(r.ip)}${r.t !== null ? `. ${T('Sist lest', 'Last read')} ${tall(r.t)}` : ''}`, r.enhet];
      return [`${T('Rom', 'Room')} ${[r.rom, r.navn].filter(Boolean).join(', ')}`, [
        r.t !== null ? `${tall(r.t)}${r.sp === null ? '' : `, ${T('mål', 'target')} ${visTall(r.sp, 1)}`}${d !== null && Math.abs(d) >= .1 ? `, ${visTall(Math.abs(d), 1)} ${d > 0 ? T('over', 'above') : T('under', 'below')}` : ''}` : '',
        [pr(T('luft', 'air'), r.luft), r.spj ? (r.spj.apent === null ? r.spj.tekst : `${T('spjeld', 'dampers')} ${r.spj.tekst}`) : '', r.mengde !== null ? `${Math.round(r.mengde)} m³/h` : '', r.co2 !== null ? `${Math.round(r.co2)} ppm CO2` : '', pr(T('varme', 'heat'), r.varme), pr(T('kjøling', 'cooling'), r.kjol), pr(T('persienne nede', 'blinds down'), r.persienne)].filter(Boolean).join(', '),
        [r.vindu === true ? T('Vinduet er åpent', 'The window is open') : '', r.lys === true ? T('Lyset er på', 'The light is on') : r.lys === false ? T('Lyset er av', 'The light is off') : '', r.folk === true ? T('noen er der', 'somebody is there') : r.folk === false ? T('ingen der', 'nobody there') : ''].filter(Boolean).join(', ')].filter(Boolean).map(stor).join('. '), r.enhet];
    }
    const k = v.e.k, del = [k.hoved, k.hoved2].filter(Boolean).map((h, i) => `${i ? h.n.charAt(0).toLowerCase() + h.n.slice(1) : h.n} ${tall(h.v)}`).join(', ');
    const dl = k.deler || {}, dt = [dl.ventilLest ? `${T('ventil', 'valve')} ${Math.round(dl.ventil)} %` : '', dl.pumpe !== null && dl.pumpe !== undefined ? (dl.pumpe > 0 ? T('pumpa går', 'the pump runs') : T('pumpa står', 'the pump stands')) : '',
      dl.varme > 1 ? `${T('varme', 'heating')} ${Math.round(dl.varme)} %` : '', dl.kjol > 1 ? `${T('kjøling', 'cooling')} ${Math.round(dl.kjol)} %` : ''].filter(Boolean).join(', ');
    if (k.stille) return [[k.id, k.navn].filter(Boolean).join(' '), `${window.nabeKontakt.linje(k.ip)}${del ? `. ${T('Sist lest', 'Last read')} ${del}` : ''}`, k.enhet];
    const st = [k.alarm ? `${k.alarm} ${T('i alarm', 'in alarm')}` : '', k.haand ? `${k.haand} ${T('i hånd', 'in hand')}` : '', k.drift ? (k.gaar ? T('i drift', 'running') : T('står', 'stopped')) : ''].filter(Boolean).join(', ');
    return [[k.id, k.navn].filter(Boolean).join(' '), [del, dt, st].filter(Boolean).map(stor).join('. '), k.enhet];
  }
  function velg(v) {
    const samme = B.valgt && v && B.valgt.e.key === v.e.key;
    if (samme) return;
    B.valgt = v; B.rot.style.cursor = v ? 'pointer' : '';
    document.querySelectorAll('.hj-rad.pekt,.hj-kort.pekt').forEach((e) => e.classList.remove('pekt'));
    if (v) {
      const [a, b, c] = fortell(v), f = flate(v), t = B.tips;
      t.innerHTML = `<b>${esc(a)}</b>${b ? `<span>${esc(b)}</span>` : ''}${c ? `<small>${esc(c)}</small>` : ''}`;
      const w = t.offsetWidth, h = t.offsetHeight, over = f.y - h - 10 > 6;
      t.style.transform = `translate(${klem(8, f.x + f.w / 2 - w / 2, B.m.W - w - 8)}px,${over ? f.y - h - 10 : f.y + f.h + 10}px)`;
      if (v.slag !== 'rom') for (const e of document.querySelectorAll(`#pointsWrap :is(.hj-rad,.hj-kort)[data-key="${CSS.escape(v.e.key)}"]`)) e.classList.add('pekt');
    }
    B.tips.classList.toggle('vis', !!v);
    settMerk();
  }
  async function trykk(v) {
    const sk = window.nabeSkjema; if (!v || !sk) return;
    // The thing that was pressed is the door, and what lights it up is the light one goes in through.
    const o = {dor: paaSkjermen(v), hjorne: v.slag === 'rom' ? 7 : 10, finn: () => { const e = B.m && alleDeler(B.m).find((x) => x.key === v.e.key); return e ? paaSkjermen({slag: v.slag, e}) : null; }};
    if (v.slag === 'rom') { const lys = v.e.rom.folk || v.e.rom.lys ? '#ffdc93' : ''; await sk.aapneKort({dataset: {ip: v.e.rom.ip, fane: 'rom'}}, {...o, lys}); sk.aapneRom(v.e.rom.rom, v.e.rom.hus); return; }
    sk.aapneKort({dataset: {ip: v.e.k.ip, fane: v.e.k.fane, key: v.e.k.key}}, o);
  }
  const paaSkjermen = (v) => { const r = B.rot && B.rot.isConnected && B.rot.getBoundingClientRect(), f = flate(v); return r ? {x: r.x + f.x, y: r.y + f.y, w: f.w, h: f.h} : null; };

  const ser = new IntersectionObserver((l) => { B.ute = l[l.length - 1].isIntersecting; if (B.livK) B.livK.synlig(B.ute); if (B.snoK) B.snoK.synlig(B.ute && !B.sno.hidden); });
  // The pane can get wider without the building doing so, when the page is kept narrow: then it is only the sky that is too short.
  const maal = new ResizeObserver(() => { if (!B.rot || !B.m || !B.rot.clientWidth) return; const r = B.rot.closest('#pointsWrap'); if (B.rot.clientWidth !== B.m.W) byggPaaNytt(); else if (r && r.clientWidth !== B.bakW) tegnBak(); });
  function koble(rot, data) {
    if (rot !== B.rot) {
      ser.disconnect(); maal.disconnect(); if (B.livK) B.livK.slipp(); if (B.snoK) B.snoK.slipp();
      rot.innerHTML = '<canvas class="by-bak" aria-hidden="true"></canvas><canvas class="by-bak by-sno" aria-hidden="true" hidden></canvas><canvas aria-hidden="true"></canvas><canvas aria-hidden="true"></canvas><div class="by-merk" aria-hidden="true"></div><div class="by-tips" role="tooltip"></div><button type="button" class="by-flere" hidden></button>';
      Object.assign(B, {rot, flere: rot.children[6], bak: rot.children[0], sno: rot.children[1], fast: rot.children[2], liv: rot.children[3], merk: rot.children[4], tips: rot.children[5], m: null, valgt: null, nb: '', livK: window.nabeLiv ? window.nabeLiv.koble(rot.children[3]) : null, snoK: window.nabeLiv ? window.nabeLiv.koble(rot.children[1]) : null});
      ser.observe(rot); maal.observe(rot); if (rot.closest('#pointsWrap')) maal.observe(rot.closest('#pointsWrap'));
      rot.addEventListener('pointermove', (e) => { const r = rot.getBoundingClientRect(); velg(treff(e.clientX - r.left, e.clientY - r.top)); });
      rot.addEventListener('pointerleave', () => velg(null)); rot.addEventListener('pointerdown', () => B.merk.classList.add('trykk')); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) rot.addEventListener(n, () => B.merk.classList.remove('trykk'));
      rot.addEventListener('click', (e) => { if (e.target.closest('.by-flere')) { B.alleKurser = !B.alleKurser; velg(null); byggPaaNytt(); return; } const r = rot.getBoundingClientRect(); trykk(treff(e.clientX - r.left, e.clientY - r.top)); });
    }
    const spor = JSON.stringify([data.navn, data.ute, data.rom.map((r) => [r.rom, r.hus, r.stille, Math.round(r.t * 5), r.avvik, r.folk, r.lys, Math.round(r.persienne / 5), Math.round(r.luft), r.spj && r.spj.tekst, Math.round(r.co2 / 20)]), data.sy.map((k) => [k.key, k.hoved && Math.round(k.hoved.v * 3), k.hoved2 && Math.round(k.hoved2.v * 3), k.alarm, k.haand, k.gaar, k.stille, k.deler])]);
    if (B.m && spor === B.spor && B.m.W === rot.clientWidth) { for (const e of [...B.m.agg, ...B.m.kurser]) { const n = data.sy.find((k) => k.key === e.key); if (n) { e.k = n; e.fart = klem(0, n.fart || 0, 1); } } liv(); return; }
    if (B.d && B.d.navn !== data.navn) B.sett.clear();
    B.spor = spor; B.d = data;
    clearTimeout(B.huskT); B.huskT = setTimeout(husk, 1500, data);          // for the street on the first page; there is no hurry
    const v = B.valgt && B.valgt.e.key;
    byggPaaNytt();
    if (v) { const e = alleDeler(B.m).find((x) => x.key === v); if (e) B.valgt.e = e; else velg(null); }
  }
  /* ------------------------------------------------------------ the street
     On the first page every plant you have been to is a house, the latest one nearest to the three of them. How it looks is
     kept from the last time it was read; a plant that has not been read since is drawn from how many devices it has. */
  const GATE = 'nabe.gate';
  const gatehus = () => { try { return JSON.parse(localStorage.getItem(GATE) || '{}'); } catch { return {}; } };
  function husk(d) {
    if (!d.rom.length && !d.sy.length) return;
    const m = modell(d, 1200), g = gatehus();
    g[d.navn] = {v: m.hus.slice(0, 5).map((b) => { const e = new Set(b.vindu.map((v) => v.y)).size; return [Math.min(14, Math.round(b.vindu.length / Math.max(1, e))), e, b.vindu.map((v) => (v.rom ? 1 : 0)).slice(0, 70)]; }), a: Math.min(6, m.agg.length), u: Number.isFinite(d.ute) ? d.ute : null, t: Date.now()};
    const n = Object.entries(g).sort((a, b) => b[1].t - a[1].t).slice(0, 40);
    try { localStorage.setItem(GATE, JSON.stringify(Object.fromEntries(n))); } catch { /* full or private: the house is drawn from the number of devices */ }
  }
  const frø = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };
  const G = {rot: null, lyst: new Map()};
  /* It is always evening in the street, so that a light means something: the plants that answer have it on. */
  const KVELD = {as1: '#212f56', as2: '#1b2748', vegg: '#34466f', skygge: '#293960', valgt: '#51679b', mork: '#1a2543', strek: '#cfdaee', jord: '#141c30', jord2: '#0c1220', navn: 'rgba(255,255,255,.92)', under: 'rgba(212,222,243,.66)'};
  const GH = 330, BAND = 74;
  function gate(rot, steder) {
    if (G.rot !== rot) {
      rot.innerHTML = '<canvas aria-hidden="true"></canvas><canvas aria-hidden="true"></canvas>';
      Object.assign(G, {rot, c: rot.children[0], liv: rot.children[1], t0: 0, merket: '', vis: null, l: [], ned: [], rekke: [], sider: new Map(), W: 0, side: null, bakNk: ''});
      new ResizeObserver(() => { if (rot.isConnected && rot.clientWidth !== G.W) { leggUt(); tegnGate(); } }).observe(rot);
    }
    const g = gatehus(), naa = performance.now();
    G.steder = iRekke(steder.map((s) => ({...s, hus: g[s.key] || null})));
    // The light comes on the moment a plant answers, one window after the other.
    for (const s of steder) { if (s.svarer && !G.lyst.has(s.key)) G.lyst.set(s.key, G.t0 ? naa : naa + 700); if (!s.svarer) G.lyst.delete(s.key); }
    if (steder.length && !G.t0) G.t0 = naa;
    G.til = Math.max(G.til || 0, naa + (rolig() ? 0 : 2600));
    leggUt(); tegnGate(); gaaGate();
  }
  /* A house stays where it was built. The list beside it is sorted by who answers, and when the street was too, everybody changed
     sides each time one more was found. Only when there is no room for one that answers does it take the place of the outermost dark one. */
  function iRekke(steder) {
    const m = new Map(steder.map((s) => [s.key, s])), r = (G.rekke || []).filter((k) => m.has(k)), W = G.rot.clientWidth; for (const s of steder) if (!r.includes(s.key)) r.push(s.key);
    G.rekke = r; if (!W) return steder;
    for (let n = 0; n < 6; n++) {
      G.steder = r.map((k) => m.get(k)); const plan = planlegg(W), inne = new Set(plan.map((q) => q.s.key)), k = r.find((x) => m.get(x).svarer && !inne.has(x)), i = r.reduce((x, y, j) => (inne.has(y) && !m.get(y).svarer ? j : x), -1); if (!k || i < 0) break;
      const j = r.indexOf(k); G.sider.set(k, plan.find((q) => q.s.key === r[i]).x < W / 2 ? 0 : 1); G.sider.delete(r[i]); r[j] = r[i]; r[i] = k;
    }
    return r.map((k) => m.get(k));
  }
  let gLokke = 0;
  let gRaskt = false;
  function gaaGate(straks) {
    if (gLokke) { if (!straks || gRaskt) return; clearTimeout(gLokke); gLokke = 0; }
    const bilde = () => {
      gLokke = 0;
      if (!G.rot || !G.rot.isConnected || document.hidden) return;
      if (performance.now() < G.til || !G.ro) tegnGate(); else livGate();
      if (performance.now() < G.til || !G.ro || (!rolig() && G.l.some((q) => q.s.svarer))) gaaGate();
    };
    // Every picture while the houses rise and the lights come on, then every other: only the fans are turning.
    gRaskt = performance.now() < G.til || !G.ro;
    gLokke = gRaskt ? requestAnimationFrame(bilde) : setTimeout(() => requestAnimationFrame(bilde), 20);
  }
  function aas(c, W, y, hoyde, r, f) {
    const p = []; for (let i = 0; i <= 9; i++) p.push([W * i / 9, y - hoyde * (.35 + r() * .65)]);
    c.fillStyle = f; c.beginPath(); c.moveTo(-2, y + 2); c.lineTo(-2, p[0][1]);
    for (let i = 1; i < p.length; i++) { const mx = (p[i - 1][0] + p[i][0]) / 2; c.bezierCurveTo(mx, p[i - 1][1], mx, p[i][1], p[i][0], p[i][1]); }
    c.lineTo(W + 2, y + 2); c.closePath(); c.fill();
  }
  function gateModell(W, bakke, p) {
    const midt = 270, ledig = (W - midt) / 2 - 24, sider = [{x: W / 2 - midt / 2, ret: -1, igjen: ledig}, {x: W / 2 + midt / 2, ret: 1, igjen: ledig}], ut = [], LUFT = 38;
    const plassTil = Math.max(118, ledig / Math.ceil(klem(1, G.steder.length, 10) / 2) - LUFT);          // a street has room for ten
    G.steder.forEach((s, i) => {
      const r = frø(s.key), h = s.hus, vinger = h ? h.v.map((v) => [...v]) : [[Math.round(klem(5, 4 + Math.sqrt(s.n || 1) * 1.4 + r() * 3, 13)), 1 + Math.floor(r() * 3), []]].concat((s.n || 1) > 12 ? [[4 + Math.floor(r() * 4), 1 + Math.floor(r() * 2), []]] : []);
      const bred = vinger.reduce((a, v) => a + v[0] * p + 14, 0) + (vinger.length - 1) * 7;
      if (bred > plassTil) for (const v of vinger) v[0] = Math.max(3, Math.floor(v[0] * plassTil / bred));
      const e = Math.round(p * 1.14), hb = vinger.reduce((a, v) => a + v[0] * p + 14, 0) + (vinger.length - 1) * 7, w = Math.max(hb, 118), vant = G.sider.has(s.key) ? G.sider.get(s.key) : i % 2, side = sider[vant].igjen >= w + LUFT ? sider[vant] : sider[1 - vant];
      if (side.igjen < w + LUFT) return;
      const x0 = side.ret > 0 ? side.x + LUFT : side.x - w - LUFT; let x = x0 + (w - hb) / 2;
      const del = [];
      for (const [kol, etg] of vinger) {
        const hh = Math.round(etg * e + 9), b = {x, w: kol * p + 14, h: hh, y: bakke - hh, vindu: []};
        for (let f = 0; f < etg; f++) for (let k = 0; k < kol; k++) { const t = r(); b.vindu.push({x: x + 7 + k * p + 2, y: bakke - (f + 1) * e + 1, w: p - 4, h: e - 5, t, varm: r()}); }
        del.push(b); x += b.w + 7;
      }
      const tak = del.reduce((a, b) => (b.w > a.w ? b : a)), n = Math.max(1, Math.min(h ? h.a : 1 + Math.floor(r() * 2), Math.floor((tak.w - 10) / 44))), steg = tak.w / n, agg = [];
      for (let k = 0; k < n; k++) agg.push({x: tak.x + steg * (k + .5) - 14, y: tak.y - 16, w: 28, h: 13});
      side.igjen -= w + LUFT; side.x += side.ret * (w + LUFT);
      ut.push({s, x: x0, w, hus: del, agg, y: Math.min(...del.map((b) => b.y)) - 20});
    });
    return ut;
  }
  /* Where everybody stands. Counted once each time somebody comes or goes, and not for every picture. Who was here already glides
     from where it was seen last, a new one comes up out of the ground, and one that has to go sinks into it. */
  // as many of the houses as there is room for, drawn a little smaller when they are many
  function planlegg(W) { let l = []; for (const st of [18, 16, 14, 12]) { l = gateModell(W, GH - BAND, st); if (l.length >= Math.min(10, G.steder.length)) break; } return l; }
  function leggUt() {
    const W = G.rot.clientWidth; if (!W) return;
    const bakke = GH - BAND, naa = performance.now(), foer = new Map((G.l || []).map((q) => [q.s.key, q])), ro = rolig(), bredt = G.W !== W;
    const l = planlegg(W); let nye = 0; for (const q of l) G.sider.set(q.s.key, q.x < W / 2 ? 0 : 1);
    for (const q of l) {
      const f = foer.get(q.s.key); foer.delete(q.s.key);
      if (f) { const dx = gateX(f, naa) - q.x; Object.assign(q, {fodt: f.fodt, dx: bredt || ro || Math.abs(dx) < .5 ? 0 : dx, tx: naa, borte: f.borte, valgt: f.valgt, bilde: f.bilde, bildeV: f.bildeV, bildeNk: f.bildeNk, M: f.M, kort: f.w === q.w ? f.kort : null}); }
      else Object.assign(q, {fodt: ro ? -1e9 : Math.max(naa, G.t0 + 80) + nye++ * 70, dx: 0, tx: naa, borte: G.vis && !G.vis.has(q.s.key) ? 1 : 0, valgt: 0});
    }
    G.ned = ro ? [] : [...(G.ned || []).filter((q) => naa - q.dod < 420), ...[...foer.values()].map((q) => ({...q, x: gateX(q, naa), x0: q.x, dx: 0, dod: naa}))];
    G.l = l; G.bakke = bakke; G.W = W; G.forrige = 0;
  }
  const GLI = (u) => 1 - Math.pow(1 - u, 3), gateX = (q, naa) => q.x + (q.dx ? q.dx * (1 - GLI(klem(0, (naa - q.tx) / 620, 1))) : 0);
  /* Every house is drawn once and moved as a picture after that. The lamps are one small picture each, so that they can come on
     softly without the glow being worked out again for every window. */
  const nyttLerret = (w, h, D) => { const e = document.createElement('canvas'); e.width = Math.ceil(w * D); e.height = Math.ceil(h * D); const c = e.getContext('2d'); c.scale(D, D); c._d = D; return [e, c]; };
  function husBilde(q, D) {
    const p = KVELD, sno = q.s.hus && window.nabeLiv && window.nabeLiv.kaldt(q.s.hus.u ?? NaN) && Date.now() - q.s.hus.t < 432e5, nk = [D, q.w, q.y, q.s.haand ? 1 : 0, sno ? 1 : 0, q.hus.map((b) => [b.w, b.h, b.vindu.length])].join();
    for (const a of q.agg) a.vifte = a.vifte || {x: a.x + a.w - 7, y: a.y + a.h / 2, r: 4.6};
    if (q.bilde && q.bildeNk === nk) return;
    const xb = q.x0 ?? q.x, M = 12, h = G.bakke - q.y + 14, tegn = (vegg) => { const [e, c] = nyttLerret(q.w + M * 2, h, D); c.translate(M - xb, 14 - q.y);
      for (const b of q.hus) {
        rund(c, b.x, b.y, b.w, b.h + 1, [9, 9, 0, 0]); c.fillStyle = vegg; c.fill();
        for (const v of b.vindu) { rund(c, v.x, v.y, v.w, v.h, 2.5); c.fillStyle = p.mork; c.fill(); }
        // It was below zero there half a day ago or less: then there is still snow on the roof.
        if (sno) window.nabeLiv.kappe(c, b.x + 4, b.y, b.w - 8, 4.6, froAv(q.s.key + b.w), SNO); else { rund(c, b.x + 5, b.y - 3, b.w - 10, 4, 2); c.fillStyle = p.strek; c.fill(); }
      }
      for (const a of q.agg) { rund(c, a.x, a.y, a.w, a.h, 4); c.fillStyle = '#8c9cbc'; c.fill(); c.beginPath(); c.arc(a.x + a.w - 7, a.y + a.h / 2, 4.8, 0, 7); c.fillStyle = '#1c2743'; c.fill(); }
      if (q.s.haand) { const hx = xb + q.w - 8, hy = q.y - 2; rund(c, hx - 8, hy - 8, 16, 16, 5); c.fillStyle = '#ffd07a'; c.fill(); skriv(c, 'H', hx, hy + 4, '#17213a', 700, 11, 'center'); }
      return e; };
    Object.assign(q, {bilde: tegn(p.vegg), bildeV: tegn(p.valgt), bildeNk: nk, M});
  }
  const lamper = new Map();
  function lampe(w, h, varm, D) {
    const nk = `${w},${h},${varm},${D}`; let e = lamper.get(nk);
    if (!e) { const [k, c] = nyttLerret(w + 20, h + 20, D); c.shadowColor = 'rgba(255,205,120,.5)'; c.shadowBlur = 7 * D; rund(c, 10, 10, w, h, 2.5); c.fillStyle = varm ? '#ffdc93' : '#ffd07a'; c.fill(); if (lamper.size > 60) lamper.clear(); lamper.set(nk, e = k); }
    return e;
  }
  function gateBak(W, D) {
    const nk = `${W},${D}`; if (G.bakNk === nk) return; G.bakNk = nk;
    const [e, c] = nyttLerret(W, GH, D), p = KVELD, bakke = GH - BAND, r = frø('gata'); aas(c, W, bakke, 150, r, p.as1); aas(c, W, bakke, 78, r, p.as2);
    const gr = c.createLinearGradient(0, bakke, 0, GH); gr.addColorStop(0, p.jord); gr.addColorStop(1, p.jord2); c.fillStyle = gr; c.fillRect(0, bakke, W, BAND); G.bakBilde = e;
  }
  function tegnGate() {
    const W = G.rot.clientWidth, topp = G.rot.clientHeight - GH; if (!W || topp < -GH) return;
    G.topp = topp; if (G.W !== W || !G.l) leggUt();
    const bakke = G.bakke, c = lerret(G.c, W, GH), D = c._d, p = KVELD, naa = performance.now(), ro = rolig(), dt = G.forrige ? Math.min(60, naa - G.forrige) : 16; G.forrige = naa;
    gateBak(W, D); c.clearRect(0, 0, W, GH); c.drawImage(G.bakBilde, 0, 0, W, GH);
    let ferdig = true; const mot = (x, m) => { const y = ro ? m : x + (m - x) * (1 - Math.exp(-dt / 90)); if (Math.abs(y - m) < .01) return m; ferdig = false; return y; };
    for (const q of [...(G.ned || []), ...G.l]) {
      const u = q.dod ? 1 - klem(0, (naa - q.dod) / 400, 1) : klem(0, (naa - q.fodt) / 620, 1); if (u < 1 && (!q.dod || u > 0)) ferdig = false; q.u = u; if (u <= 0) continue;
      husBilde(q, D); const x = gateX(q, naa), hoy = bakke - q.y + 14, ned = (1 - MYK(u)) * hoy, xb = q.x0 ?? q.x; q.xNaa = x; if (q.dx && naa - q.tx < 620) ferdig = false;
      q.borte = mot(q.borte || 0, G.vis && !G.vis.has(q.s.key) ? 1 : 0); q.valgt = mot(q.valgt || 0, q.s.key === G.merket ? 1 : 0);
      const syn = klem(0, u * 2, 1) * (1 - .78 * q.borte), paa = G.lyst.get(q.s.key);
      c.save(); c.beginPath(); c.rect(x - q.M - 8, 0, q.w + q.M * 2 + 16, bakke); c.clip(); c.translate(x - xb, ned);
      const bilde = (e, a) => { if (a > .004) { c.globalAlpha = a; c.drawImage(e, xb - q.M, q.y - 14, e.width / D, e.height / D); } };
      bilde(q.bilde, syn); bilde(q.bildeV, syn * q.valgt);
      if (paa !== undefined) for (const b of q.hus) for (const v of b.vindu) { if (v.t >= .46) continue; const f = ro ? 1 : klem(0, (naa - paa - v.t * 1500) / 380, 1); if (f < 1) ferdig = false; if (f > 0) { c.globalAlpha = syn * GLI(f); c.drawImage(lampe(v.w, v.h, v.varm > .5 ? 1 : 0, D), v.x - 10, v.y - 10, v.w + 20, v.h + 20); } }
      c.restore();
      const kort = (t, vekt, stor) => { const nk = t + stor; q.kort = q.kort || {}; if (q.kort[nk]) return q.kort[nk]; c.font = `${vekt} ${stor}px ${SKRIFT}`; let k = t; if (c.measureText(k).width > q.w + 30) { while (k.length > 3 && c.measureText(k + '…').width > q.w + 30) k = k.slice(0, -1); k = k.trim() + '…'; } return (q.kort[nk] = k); };
      c.globalAlpha = syn; skriv(c, kort(q.s.navn, 500, 13), x + q.w / 2, bakke + 27, q.valgt > .5 ? '#ffffff' : p.navn, 500, 13, 'center'); if (q.s.under) skriv(c, kort(q.s.under, 400, 12), x + q.w / 2, bakke + 45, p.under, 400, 12, 'center');
    }
    c.globalAlpha = 1; rund(c, -4, bakke - 2, W + 8, 4, 2); c.fillStyle = p.strek; c.fill();
    const side = G.rot.closest('.startskjerm'); if (side && G.side !== side) { G.side = side; side.style.setProperty('--bakke', `${BAND}px`); }
    G.ro = ferdig; livGate();
  }
  function livGate() {
    const c = lerret(G.liv, G.W || 1, GH), t = performance.now(); c.clearRect(0, 0, G.W, GH);
    for (const q of G.l || []) { if (q.u < 1 || !q.bilde) continue; c.globalAlpha = 1 - .78 * (q.borte || 0); const dx = (q.xNaa ?? q.x) - q.x; for (const a of q.agg) if (a.vifte) rotor(c, dx ? {...a.vifte, x: a.vifte.x + dx} : a.vifte, q.s.svarer && !rolig() ? t / 190 + a.x : .4, 5, q.s.svarer ? '#e8eefa' : '#6f7fa3'); }
    c.globalAlpha = 1;
  }
  const roer = () => { if (G.rot && G.rot.isConnected) { G.forrige = 0; tegnGate(); G.til = Math.max(G.til || 0, performance.now() + (rolig() ? 0 : 420)); gaaGate(true); } };
  function gateMerk(key) { if (!G.rot || G.merket === key) return; G.merket = key; roer(); }
  function gateVis(sett) { const f = (x) => (x ? [...x].sort().join() : ''); if (f(sett) === f(G.vis)) return; G.vis = sett; roer(); }
  const gateTreff = (x, y0) => { const y = y0 - (G.topp || 0); return (G.l || []).find((q) => x >= (q.xNaa ?? q.x) - 8 && x <= (q.xNaa ?? q.x) + q.w + 8 && y >= q.y - 8 && y <= G.bakke + 52)?.s.key || ''; };

  document.addEventListener('visibilitychange', () => { if (!document.hidden && B.rot) { tegnNaa(true); start(); } });
  // The page moves under a hand that is still: what was pointed at is not there any more.
  document.addEventListener('scroll', (e) => { if (B.valgt && !B.liste && B.rot && e.target.contains && e.target.contains(B.rot)) velg(null); }, {capture: true, passive: true});
  new MutationObserver(() => { if (B.rot && B.rot.isConnected) tegnNaa(true); }).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
  // Pointing at a line in the list shows where it is in the building.
  document.addEventListener('pointerover', (e) => {
    const r = e.target.closest && e.target.closest('.hj-rad[data-key],.hj-kort[data-key]');
    if (!B.m || !B.rot || !B.rot.isConnected || (!r && !B.liste)) return;
    const f = r && [...B.m.agg.map((x) => ({slag: 'agg', e: x})), ...B.m.kurser.map((x) => ({slag: 'kurs', e: x}))].find((x) => x.e.key === r.dataset.key);
    B.liste = !!f; if (B.valgt && f && B.valgt.e.key === f.e.key) return;
    B.valgt = f || null; settMerk();
  });
  /* The same parts as a small sign, for the lists: a fan for air, a pump as it is drawn in a piping diagram, a flame for a boiler.
     The fan turns and the arrow of the pump is filled when it runs. */
  const BLAD = 'M0-1C5-2.8 6.2-7.2 1.6-8.4.2-6-.2-3 0 0z';
  const hjul = (n) => `<svg class="by-hjul" viewBox="-12 -12 24 24" aria-hidden="true">${Array.from({length: n}, (_, i) => `<path d="${BLAD}" transform="rotate(${360 / n * i})"/>`).join('')}<circle r="1.9"/></svg>`;
  const TEGN = {
    kjel: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.6 3c.8 3.4 5.4 5.7 5.4 10.6A6 6 0 0 1 12 20a6 6 0 0 1-6-6.2c0-2.7 1.5-4.2 2.5-5.6.3 1.4.9 2.2 1.8 2.7C10.2 8 10.9 5 12.6 3z"/></svg>',
    tank: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="3" width="11" height="18" rx="5"/></svg>',
    maaler: '<svg class="strek" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 16a8 8 0 1 1 15 0M12 13.5l3.5-4"/></svg>',
    pumpe: '<svg class="strek" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.6"/><path class="pil" d="M12 5.4l5.4 9.6H6.6z"/></svg>',
    ventil: '<svg class="strek" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.5h12L12 12zM6 19.5h12L12 12z"/></svg>',
    ror: '<svg class="strek" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 3.5V14a4.5 4.5 0 0 0 9 0V3.5"/></svg>',
    spr: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3.5 4.3 6 7.2 6 10.8A6 6 0 0 1 12 20a6 6 0 0 1-6-6.2C6 10.2 8.5 7.3 12 3z"/></svg>',
  };
  function symbol(k) {
    const slag = k.type === 'ventilasjon' ? 'luft' : k.type === 'sprinkler' ? 'spr' : slagAv(k), gaar = k.gaar && k.fart > 0;
    const d = k.deler || {}, har = (x) => x !== null && x !== undefined, inni = slag === 'luft' ? hjul(5) : slag === 'maskin' ? hjul(5) : TEGN[slag] || (har(d.pumpe) ? TEGN.pumpe : har(d.ventil) ? TEGN.ventil : TEGN.ror), v = k.hoved ? k.hoved.v : NaN;
    return `<span class="by-tegn ${slag}${gaar ? ' gaar' : ''}" style="--f:${farge(v)}${gaar ? `;--tid:${(3.4 - k.fart * 2.4).toFixed(1)}s` : ''}">${inni}</span>`;
  }
  // Built up from the ground again, as the first time: when the search gives way to the page.
  function fraGrunnen() { B.m = null; B.spor = ''; B.sett.clear(); }
  const gatePlass = (key) => { const q = (G.l || []).find((x) => x.s.key === key); return q ? {x: (q.xNaa ?? q.x) + q.w / 2, y: (G.topp || 0) + G.bakke - 20} : null; };
  window.nabeBygget = {fraGrunnen, gatePlass, farge, strek, rgb, avviksfarge, blekkPaa, rute, modell, slagAv, modus, MODI, velgModus, tegnFast, livData, koble, symbol, gate, gateMerk, gateVis, gateTreff, tilstand: B};
})();
