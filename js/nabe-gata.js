/* NABE - the street: the network as a place.

   Every plant is a house and every controller a window, lit when it answers. The cables lie under the ground: from this PC,
   through its network adapters, to the houses. You move through it with the wheel and the hand, from the street to a house and
   on to one controller, and it is the same picture all the way: what a window can say grows with the window.

   It is always evening here, so that a light means something.

   Two canvases. The street itself is drawn when something has moved, and on top of it lies what runs: the light in the cables
   and the fans on the roofs. Nothing in here knows about the network. `sett` is given what there is, and the callbacks tell what
   was pressed. */
'use strict';

(function gata() {
  const N = {
    himmel: ['#0f162b', '#1a2647', '#2a3963'], as1: '#212e55', as2: '#1b2749', vegg: '#34466f', veggV: '#42568c', veggFjern: '#263459', innen: '#2d3d66',
    mork: '#1a2543', strek: '#cfdaee', jord: '#121a2f', jord2: '#0a0f1c', tekst: '#f3f6ff', under: '#aab7d4', svak: '#7b8aae',
    ror: '#2a385e', rorK: '#0d1424', skap: '#1f2b4b', lys: ['#ffd07a', '#ffdc93'], blekk: '#2b2210', blekk2: '#6b5526', err: '#ff7a66', errL: '#b3240f', warn: '#f2c230', ustabil: '#ff9d52', treg: '#d8a65e',
    bacnet: '#62b3f2', modbus: '#f0ab35', knx: '#34cf98', mbus: '#e58fc3', nett: '#9fb0d6',
  };
  // World units: a window, the space around it, the wall, the yard between two houses, the pipes under the ground.
  const V = {b: 34, h: 26, gx: 9, gy: 10, px: 13, topp: 15, sokkel: 12, fuge: 8}, GAARD = 66, PCB = 150, SKAP = {b: 208, h: 36}, SPOR0 = 66, SPOR = 48, R = 15, ZMAX = 13;
  const klem = (a, x, b) => Math.max(a, Math.min(b, x)), bland = (a, b, u) => a + (b - a) * u, glid = (a, b, x) => { const u = klem(0, (x - a) / (b - a), 1); return u * u * (3 - 2 * u); };
  const SKRIFT = '"NABE Tall","Lexend","Segoe UI",sans-serif';
  const rolig = () => document.body.classList.contains('uten-bevegelse') || (typeof bevegelseAv === 'function' && bevegelseAv());
  const fro = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };

  // One street at a time. K is the camera: the point in the middle of the picture, and how many pixels a world unit is.
  const G = {rot: null, hel: false, hus: new Map(), rekke: [], kort: [], ks: new Map(), K: {x: 0, y: -40, z: 1}, B: 0, H: 0, tur: null, zoomMot: 0, anker: null, fart: null, over: null, valgt: '', treff: null, marg: {v: 0, h: 0, t: 66, b: 14}, raf: 0, sist: 0, skitten: true, brukt: 0, paa: {}, foerste: true};

  /* ------------------------------------------------------------ the houses */
  /* How a house is built. An open plant has a window for every controller, one wing for each kind of line in to it. A plant that is
     only remembered has the shape it had the last time, or one that fits how many it was. */
  function form(h, hoyde = 1.8) {
    const fl = [];
    if (h.slag === 'inne' && h.enheter.length) {
      const gr = new Map();
      for (const d of h.enheter) { if (!gr.has(d.gruppe)) gr.set(d.gruppe, []); gr.get(d.gruppe).push(d); }
      let l = [...gr].sort((a, b) => a[1][0].rang - b[1][0].rang || String(a[0]).localeCompare(String(b[0]), 'no', {numeric: true}));
      if (l.length > 7) { const vis = l.slice(0, 6), rest = l.slice(6).flatMap(([, e]) => e); l = [...vis, [vis[0][0] + '+', rest]]; }
      for (const [id, e] of l) {
        const n = e.length, kol = Math.max(n < 3 ? n : 2, klem(1, Math.round(Math.sqrt(n * hoyde)), 15)), rad = Math.ceil(n / kol);
        fl.push({id, navn: e[0].gruppenavn || '', nettId: e[0].nettId || '', prot: e[0].prot, w: Math.max(kol * (V.b + V.gx) - V.gx + 2 * V.px, n < 3 ? 92 : 0), h: V.topp + rad * (V.h + V.gy) - V.gy + V.sokkel, kol, rad, e});
      }
    } else {
      const r = fro(h.key), n = Math.max(1, h.antall || 1), v = h.form && h.form.length ? h.form.slice(0, 4) : [[klem(4, Math.round(3 + Math.sqrt(n) * 1.3 + r() * 2), 11), 1 + Math.round(r() * 1.6) + (n > 14 ? 1 : 0)], ...(n > 12 ? [[3 + Math.round(r() * 3), 1 + Math.round(r())]] : [])];
      v.forEach(([kol, rad], i) => { kol = klem(2, kol, 12); rad = klem(1, rad, 9); fl.push({id: 'f' + i, prot: 'nett', w: kol * (V.b + V.gx) - V.gx + 2 * V.px, h: V.topp + rad * (V.h + V.gy) - V.gy + V.sokkel, kol, rad, e: null}); });
    }
    return fl;
  }

  /* A tube that is switched on: it strikes, drops out, strikes again, and then it is on. */
  const ROER = [[0, 0], [.05, .85], [.09, .06], [.2, .06], [.23, .7], [.27, .12], [.43, .1], [.47, .95], [.51, .35], [.57, .45], [1, 1]];
  function roer(u) { let i = 1; while (i < ROER.length - 1 && u > ROER[i][0]) i++; const [a, x] = ROER[i - 1], [b, y] = ROER[i]; return x + (y - x) * klem(0, (u - a) / (b - a), 1); }

  /* `rett`: the street is there at once, and only the light is on its way. `tid`: it is shown as it was, so nobody comes home now. */
  function sett(data, valg = {}) {
    const nye = new Map(), naa = performance.now(), stille = valg.tid || G.varTid || rolig(); let nr = 0; G.varTid = valg.tid;
    G.kort = data.kort || []; G.pc = data.pc || {}; skuffer(naa);
    // High houses or low ones: what gives the largest windows with this many plants in a picture of this shape. Decided again only when
    // what is open has changed, so the houses stand still while they are read.
    const spor0 = data.hus.filter((h) => h.slag === 'inne').map((h) => `${h.key}:${Math.ceil(h.enheter.length / 4)}`).join() + `|${Math.round(G.B / 120)}|${Math.round(G.H / 120)}`;
    if (spor0 !== G.asp0) {
      G.asp0 = spor0; let best = 0;
      for (const a of [2.6, 1.8, 1.25, .85, .6]) {
        const f = data.hus.filter((h) => h.slag === 'inne' && h.enheter.length).map((h) => form(h, a)); if (!f.length) { G.asp = 1.8; break; }
        const b = [0, 0]; for (const w of f.map((l) => l.reduce((s, x) => s + x.w + V.fuge, GAARD))) b[b[0] <= b[1] ? 0 : 1] += w;
        const z = Math.min((G.B - 60) / (2 * PCB + b[0] + b[1]), (G.H - 130) / (Math.max(110, ...f.flat().map((x) => x.h)) + 74 + SPOR0 + G.kort.filter((k) => !k.hvile).length * SPOR)); if (z > best * 1.03) { best = z; G.asp = a; }
      }
    }
    for (const h of data.hus) {
      const q = G.hus.get(h.key) || {key: h.key, x: null, syn: 0, side: 0, fl: new Map(), vin: new Map()};
      q.h = h; q.rang = h.skanner ? 0 : {inne: 0, innen: 1, ute: 2}[h.slag]; q.nr = nr++;
      const f = form(h, G.asp || 1.8); let x = 0; const fl = new Map(), vin = new Map(), r = fro(h.key + 'v'), arv = q.fl.size && !f.some((w) => q.fl.has(w.id)) ? [...q.fl.values()] : null;
      for (const w of f) {
        // Taken for another house when the first one answered, it fell flat and rose again.
        const fra = q.fl.get(w.id) || (arv && arv[fl.size]) || {x, w: w.w, h: q.x === null || !G.foerste ? 0 : w.h}, g = fra;
        const n = {...w, x: g.x, bw: g.bw ?? g.w, bh: g.bh ?? g.h, tx: x, ww: w.w, wh: w.h}; fl.set(w.id, n);
        const venstre = (w.w - (w.kol * (V.b + V.gx) - V.gx)) / 2;
        for (let i = 0; i < (w.e ? w.e.length : w.kol * w.rad); i++) {
          const d = w.e ? w.e[i] : null, k = d ? d.id : `${w.id}|${i}`, moerkt = arv && fra.id && q.vin.get(`${fra.id}|${i}`), gml = q.vin.get(k) || (moerkt ? {...moerkt, d: null, tenn: 0, tent: 0, moerk: 0, tid: naa + 40 + (i * 37 % 11) * 38} : undefined), t = r(), tx = venstre + (i % w.kol) * (V.b + V.gx), ty = -(w.h - V.topp - Math.floor(i / w.kol) * (V.h + V.gy)), g0 = gml && gml.d, moerk = d && (d.stille || d.kt === 'borte') && !d.venter ? (gml && gml.moerk) || naa : 0,
            // The tube that strikes is for one that has really been away. One that comes and goes only gets its light back.
            igjen = g0 && d && !stille && gml.moerk && !moerk && !d.venter && !d.ukjent && naa - gml.moerk > 45000 && naa - (gml.tent || -1e9) > 600000;
          vin.set(k, {k, d, tenn: igjen ? naa + t * 420 : gml ? gml.tenn : 0, tent: igjen ? naa : gml ? gml.tent : 0, moerk, uf: gml ? gml.uf : '', ua: gml ? gml.ua : 0, f: n, tx, ty, x: gml ? gml.x + (gml.f.x - n.x) : tx, y: gml ? gml.y : ty, t, varm: r(), s: gml ? gml.s : 0, lys: gml ? gml.lys : 0, tid: gml ? gml.tid : naa + (G.foerste ? 260 + t * 700 : Math.min(i * 14, 420))});
        }
        x += w.w + V.fuge;
      }
      q.fl = fl; q.vin = vin; q.nb = undefined; q.tw = Math.max(40, x - V.fuge); q.th = Math.max(...f.map((w) => w.h)); if (q.w === undefined) { q.w = q.tw; }
      nye.set(h.key, q);
    }
    G.hus = nye;
    G.rekke = [...nye.values()].sort((a, b) => a.rang - b.rang || a.nr - b.nr);
    const ut = {'1': PCB, '-1': PCB};
    for (const q of G.rekke) {
      if (!q.side) q.side = ut['1'] <= ut['-1'] ? 1 : -1;
      q.tx = q.side > 0 ? ut['1'] + GAARD / 2 : -(ut['-1'] + GAARD / 2 + q.tw); ut[q.side] += q.tw + GAARD;
      if (q.x === null) q.x = q.tx + (G.foerste ? 0 : q.side * 40);
    }
    G.ende = [-ut['-1'], ut['1']]; G.dyp = Math.max(SPOR0, ...[...G.ks.values()].filter((s) => s.am).map((s) => skapY(s.m))) + SKAP.h / 2 + (G.pc.flere && !G.kort.some((k) => k.hvile) ? 46 : 26);
    if (rolig()) for (const q of G.rekke) { q.x = q.tx; q.w = q.tw; q.syn = 1; for (const f of q.fl.values()) { f.x = f.tx; f.bw = f.ww; f.bh = f.wh; } for (const v of q.vin.values()) { v.x = v.tx; v.y = v.ty; v.s = 1; v.lys = lysAv(q, v); } }
    if (valg.rett && !rolig()) for (const q of G.rekke) { q.x = q.tx; q.w = q.tw; q.syn = 1; for (const f of q.fl.values()) { f.x = f.tx; f.bw = f.ww; f.bh = f.wh; } for (const v of q.vin.values()) { v.x = v.tx; v.y = v.ty; v.s = 1; v.lys = 0; v.tid = naa + 330 + v.t * 560; } }
    if (G.foerste && G.B) { G.K = heleBildet(); G.hel = true; if (!rolig() && !valg.rett) { const m = {...G.K}; G.K = {x: m.x, y: m.y - 26 / m.z, z: m.z * .9}; fly(m, 1100, true); } G.foerste = false; }
    else if (valg.folg) tilpass();
    blikk(); G.skitten = true; be();
  }
  // One that answers badly has a light of its own colour, and the unsteady one has the blind partly down as well: a shape, and still.
  // It used to flicker, and a plant where ten of them live was no place to look at for long.
  const UTYDELIG = {ustabil: N.ustabil, treg: N.treg};
  // How much light there is in a window: all of it where the controller answers, some in a plant that can be reached, none elsewhere.
  function lysAv(q, v) { return v.d ? (v.d.stille || v.d.venter ? 0 : v.d.ukjent ? .32 : 1) : q.h.slag === 'innen' && !q.h.skanner ? (v.t < .5 ? .42 : 0) : 0; }

  /* Everything glides to where it belongs. True as long as something is on its way. */
  function steg(dt, naa) {
    const k = 1 - Math.exp(-dt / 170), kl = 1 - Math.exp(-dt / 120); let i = false;
    const mot = (o, f, m, a, tak) => { const d = m - o[f]; if (Math.abs(d) > tak) { o[f] += d * a; i = true; } else o[f] = m; };
    for (const [ip, s] of G.ks) { if (naa < s.fra) { i = true; continue; } mot(s, 'y', s.m, k, .05); mot(s, 'a', s.am, kl, .006); mot(s, 'h', s.k.hvile ? 1 : 0, k, .01); mot(s, 'o', G.over && G.over.kort === ip ? 1 : 0, kl, .01); if (!s.am && s.a < .02) G.ks.delete(ip); }
    for (const q of G.rekke) {
      mot(q, 'x', q.tx, k, .05); mot(q, 'w', q.tw, k, .05); mot(q, 'syn', 1, k, .004); if (q.tk === undefined) { q.tk = q.vilK || 0; q.tn = q.vilN || 0; } mot(q, 'tk', q.vilK || 0, kl, .01); mot(q, 'tn', q.vilN || 0, kl, .01);
      for (const f of q.fl.values()) { mot(f, 'x', f.tx, k, .05); mot(f, 'bw', f.ww, k, .05); mot(f, 'bh', f.wh, k, .05); }
      for (const v of q.vin.values()) { if (naa < v.tid) { i = true; continue; } mot(v, 'x', v.tx, k, .05); mot(v, 'y', v.ty, k, .05); mot(v, 's', 1, kl, .004); if (v.tenn) { const u = (naa - v.tenn) / 1250; i = true; if (u >= 1) v.tenn = 0; else { if (u > 0) v.lys = roer(u); continue; } } mot(v, 'lys', lysAv(q, v), kl, .004); const u = v.d && UTYDELIG[v.d.kt]; if (u) v.uf = u; mot(v, 'ua', u ? 1 : 0, kl, .01); }
    }
    return i;
  }

  /* ------------------------------------------------------------ the camera */
  const X = (x) => (x - G.K.x) * G.K.z + G.B / 2, Y = (y) => (y - G.K.y) * G.K.z + G.H / 2;
  const verden = (sx, sy) => ({x: (sx - G.B / 2) / G.K.z + G.K.x, y: (sy - G.H / 2) / G.K.z + G.K.y});
  // The part of the world that is to fill the picture, as a camera. `luft` is how much of the picture is left around it.
  // What lies over the picture (the head, the panel on the right) is left out of it, so what you go to lands in the free part.
  function midt(x, y, z) { const m = G.marg; return {x: x + (m.h - m.v) / 2 / z, y: y + (m.b - m.t) / 2 / z, z}; }
  function kameraTil(b, zmaks = ZMAX, luft = 30) { const m = G.marg, z = klem(.08, Math.min((G.B - m.v - m.h - 2 * luft) / (b[2] - b[0]), (G.H - m.t - m.b - 2 * luft) / (b[3] - b[1])), zmaks); return midt((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, z); }
  function heleGata() {
    const inne = G.rekke.filter((q) => q.rang === 0), l = inne.length ? inne : G.rekke.slice(0, 6), hoy = Math.max(110, ...l.map((q) => q.th));
    // The next house on each side looks in, so one can see that the street goes on.
    const x0 = Math.min(-SKAP.b / 2 - 30, ...l.map((q) => q.tx - 30)), x1 = Math.max(SKAP.b / 2 + 30, ...l.map((q) => q.tx + q.tw + 30));
    return [x0 - (G.ende[0] < x0 - 40 ? 74 : 0), -(hoy + 74), x1 + (G.ende[1] > x1 + 40 ? 74 : 0), G.dyp];
  }
  /* Out, over and in again, the way a camera on a crane does it (van Wijk and Nuij): the picture moves equally fast all the way. */
  function tur(p, q) {
    const rho = 1.32, r2 = rho * rho, r4 = r2 * r2, dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy, w0 = G.B / p.z, w1 = G.B / q.z; let i, S;
    if (d2 < 1e-3) { S = Math.log(w1 / w0) / rho; i = (t) => ({x: p.x + t * dx, y: p.y + t * dy, z: G.B / (w0 * Math.exp(rho * t * S))}); S = Math.abs(S); } else {
      const d1 = Math.sqrt(d2), b0 = (w1 * w1 - w0 * w0 + r4 * d2) / (2 * w0 * r2 * d1), b1 = (w1 * w1 - w0 * w0 - r4 * d2) / (2 * w1 * r2 * d1), r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), rr = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
      S = (rr - r0) / rho; const cr = Math.cosh(r0), sr = Math.sinh(r0);
      i = (t) => { const s = t * S, u = w0 / (r2 * d1) * (cr * Math.tanh(rho * s + r0) - sr); return {x: p.x + u * dx, y: p.y + u * dy, z: G.B * Math.cosh(rho * s + r0) / (w0 * cr)}; };
    }
    return {i, ms: klem(380, S * 620, 1500)};
  }
  function fly(til, ms, hel) {
    G.zoomMot = 0; G.fart = null; G.hel = !!hel;           // the whole street, and nobody has moved it: then it follows the window
    if (rolig() || !G.B) { G.K = til; G.tur = null; G.skitten = true; be(); return; }
    const t = tur(G.K, til); G.tur = {...t, ms: ms || t.ms, t0: performance.now(), til}; if (G.mus) pek(...G.mus); be();
  }
  const EASE = (u) => (u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  // What is left over of the height goes to the sky: it is the better part of the picture.
  function heleBildet() {
    const b = heleGata(), k = kameraTil(b, G.marg.z || 1.7), igjen = (G.H - G.marg.t - G.marg.b) / k.z - (b[3] - b[1]); let {z} = k, y = k.y - Math.max(0, igjen) * .24;
    // What lies in the ground stands clear of the line of time at the foot of the window, also where the window is low.
    if (G.marg.tid) { z = Math.min(z, (G.H - G.marg.tid - G.marg.t) / (b[3] - b[1])); y = Math.max(y, b[3] - (G.H / 2 - G.marg.tid) / z); }
    return {...k, z, y};
  }
  const tilpass = () => fly(heleBildet(), 0, true);
  // Down to the cabinet, with NABE's feet over it so one knows where one is.
  function flySkap() { const bunn = Math.max(...[...G.ks.values()].map((s) => skapY(s.m))) + 34; fly(kameraTil([-SKAP.b / 2 - 90, -92, SKAP.b / 2 + 90, bunn + (G.marg.tid ? (G.marg.tid - G.marg.b) / 1.5 : 0)], 1.75, 14)); }
  function flyHus(key) { const q = G.hus.get(key); if (q) fly(kameraTil([q.tx - 26, -(q.th + 62), q.tx + q.tw + 26, 34], 5)); }
  function flyEnhet(id) {
    for (const q of G.rekke) { const v = q.vin.get(id); if (!v || !v.d) continue; const x = q.tx + v.f.tx + v.tx, y = v.ty, b = klem(200, G.B * .24, 330) / V.b; fly(midt(x + V.b / 2, y + V.h / 2, Math.min(b, ZMAX))); return true; }
    return false;
  }
  function zoom(f, sx = G.B / 2, sy = G.H / 2) {
    const naa = G.tur ? G.K.z : G.zoomMot || G.K.z; if (G.tur) G.tur = null; G.hel = false;
    G.zoomMot = klem(zmin(), naa * f, ZMAX); const w = verden(sx, sy); G.anker = {sx, sy, x: w.x, y: w.y}; G.fart = null; be();
  }
  const zmin = () => Math.min(.5, .8 * G.B / Math.max(400, (G.ende ? G.ende[1] - G.ende[0] : 400) + 300));
  function innenfor() {               // the street has an end, and so has the ground under it
    if (!G.ende) return;
    G.K.x = klem(G.ende[0] - 60, G.K.x, G.ende[1] + 60); G.K.y = klem(-Math.max(260, ...G.rekke.map((q) => q.th + 120)), G.K.y, Math.max(40, G.dyp || 0));
  }

  /* ------------------------------------------------------------ the picture */
  function lerret(c) {
    const D = Math.min(2, window.devicePixelRatio || 1), b = Math.round(G.B * D), h = Math.round(G.H * D);
    if (c.width !== b || c.height !== h) { c.width = b; c.height = h; c.style.width = `${G.B}px`; c.style.height = `${G.H}px`; }
    const x = c.getContext('2d'); x.setTransform(D, 0, 0, D, 0, 0); return x;
  }
  const rund = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
  const BREDDE = new Map();
  function bredde(c, t, f) { const k = f + t; let b = BREDDE.get(k); if (b === undefined) { if (BREDDE.size > 6000) BREDDE.clear(); c.font = f; b = c.measureText(t).width; BREDDE.set(k, b); } return b; }
  function skriv(c, t, x, y, farge, vekt, stor, sted, maks) {
    if (!t) return 0; const f = `${vekt} ${stor.toFixed(1)}px ${SKRIFT}`; t = String(t);
    // The width is measured once, at ten pixels, and grows with the letters: measuring at every size on the way in stops the flight.
    const f10 = `${vekt} 10px ${SKRIFT}`, b = (s) => bredde(c, s, f10) * stor / 10;
    if (maks && b(t) > maks) { let n = Math.max(1, Math.floor(t.length * maks / b(t))); while (n > 1 && b(t.slice(0, n).trimEnd() + '…') > maks) n--; if (n < 2) return 0; t = t.slice(0, n).trimEnd() + '…'; }
    c.font = f; c.textAlign = sted || 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = farge; c.fillText(t, x, y); return b(t);
  }
  const gloed = (() => { const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'), g = x.createRadialGradient(48, 48, 6, 48, 48, 48); g.addColorStop(0, 'rgba(255,206,122,.5)'); g.addColorStop(.42, 'rgba(255,198,108,.2)'); g.addColorStop(1, 'rgba(255,190,100,0)'); x.fillStyle = g; x.fillRect(0, 0, 96, 96); return c; })();
  const BJELLE = new Path2D('M8 1.1a1 1 0 0 1 1 1v.4c1.9.4 3.2 2.1 3.2 4v2.4l1.5 2.2v.9H2.3v-.9l1.5-2.2V6.5c0-1.9 1.3-3.6 3.2-4v-.4a1 1 0 0 1 1-1zM6.2 13.4h3.6a1.8 1.8 0 0 1-3.6 0z');
  function tegnet(c, slag, x, y, s, farge) {      // the state has a shape: a bell, a diamond for a fault, H for by hand, a dash for silence
    c.save(); c.translate(x - s / 2, y - s / 2); c.scale(s / 16, s / 16); c.fillStyle = farge; c.strokeStyle = farge;
    if (slag === 'alarm') c.fill(BJELLE);
    else if (slag === 'feil') { c.beginPath(); c.moveTo(8, 1); c.lineTo(15, 8); c.lineTo(8, 15); c.lineTo(1, 8); c.closePath(); c.fill(); }
    else if (slag === 'over') { rund(c, 1.5, 1.5, 13, 13, 4); c.fill(); c.fillStyle = '#17213a'; c.font = `700 11px ${SKRIFT}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText('H', 8, 12); }
    else if (slag === 'borte') { c.lineWidth = 2.6; c.lineCap = 'round'; c.beginPath(); c.moveTo(3.4, 3.4); c.lineTo(12.6, 12.6); c.moveTo(12.6, 3.4); c.lineTo(3.4, 12.6); c.stroke(); }
    else if (slag === 'ustabil') { c.lineWidth = 2.2; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(1, 9); c.lineTo(4.2, 9); c.lineTo(6.2, 3); c.lineTo(9.4, 13.4); c.lineTo(11.4, 9); c.lineTo(15, 9); c.stroke(); }
    else if (slag === 'treg') { c.lineWidth = 1.9; c.lineCap = 'round'; c.beginPath(); c.arc(8, 8, 6, 0, 7); c.moveTo(8, 4.6); c.lineTo(8, 8); c.lineTo(10.4, 9.6); c.stroke(); }
    else if (slag === 'stille') { c.lineWidth = 2.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(3, 8); c.lineTo(13, 8); c.stroke(); }
    c.restore();
  }

  function aas(c, y, hoyde, par, f, a, b, p) {     // hills far off: they move slower than the street, and that is what makes them far off
    c.fillStyle = f; c.beginPath(); c.moveTo(-2, y + 2); const o = G.K.x * Math.min(G.K.z, 1.6) * par;
    for (let sx = -2; sx <= G.B + 24; sx += 22) { const u = sx + o; c.lineTo(sx, y - hoyde * (.52 + .26 * Math.sin(u * a + p) + .2 * Math.sin(u * b + p * 2.3) + .07 * Math.sin(u * a * 3.7))); }
    c.lineTo(G.B + 26, y + 2); c.closePath(); c.fill();
  }

  /* One cable, from the cabinet under the PC along its lane and up into the house. */
  /* The boxes keep a size that can be read when the street is far away, and the room between them has to keep up: two adapters in use lay
     on top of each other in a small window. */
  const skapY = (y) => SPOR0 + (y - SPOR0) * klem(1, 37 / (SPOR * G.K.z), 2.2);
  const spor = (q) => { const s = G.ks.get(q.h.kort); return s ? skapY(s.y) : SPOR0; };
  /* The drawers of the cabinet. Those in use have a lane each. Under them, when asked for, come those that are not: they slide out from
     under the last one, a little after each other, and in again the same way. One that is taken into use glides up among the others. */
  // Where the line about the other adapters stands: always the same air under the last drawer, which is drawn larger than its place when the street is far away.
  const flereY = () => { const z = G.K.z; return Y(nederst()) + SKAP.h / 2 * z * Math.max(1, .82 / z) + 20; };
  const bunnM = () => SPOR0 + Math.max(0, G.kort.filter((k) => !k.hvile).length - 1) * SPOR, nederst = () => skapY(bunnM());
  function skuffer(naa) {
    const bunn = bunnM(), bruk = G.kort.filter((k) => !k.hvile).length, na = rolig(), n = G.kort.length;
    G.kort.forEach((k, i) => {
      const m = k.hvile ? bunn + 38 + (i - bruk + 1) * 42 : SPOR0 + i * SPOR, s = G.ks.get(k.ip) || {y: k.hvile && !na ? bunn : m, a: k.hvile && !na ? 0 : 1, h: k.hvile ? 1 : 0, o: 0, fra: k.hvile ? naa + (i - bruk) * 42 : 0};
      Object.assign(s, {k, m, am: 1}); if (na) { s.y = m; s.a = 1; s.h = k.hvile ? 1 : 0; } G.ks.set(k.ip, s);
    });
    const her = new Set(G.kort.map((k) => k.ip)); let j = 0; for (const [ip, s] of [...G.ks].reverse()) if (!her.has(ip)) { if (na) { G.ks.delete(ip); continue; } if (s.am) s.fra = naa + j++ * 26; s.m = bunn; s.am = 0; } G.antKort = n;
  }
  function kabel(q, f, i) { const x = q.x + f.x + f.bw / 2, s = x < 0 ? -1 : 1, y = spor(q) + (i - (q.fl.size - 1) / 2) * 3.4, kant = SKAP.b / 2 * Math.max(1, .82 / G.K.z); return {s, x, y, x0: s * kant, l1: Math.max(0, Math.abs(x) - kant - R), l2: R * Math.PI / 2, l3: y - R}; }
  /* Where a line is cut, as a length along it: by the cabinet when it is the adapter, just under the ground when it is the house or
     one wing of it. That is where to go and look. */
  function brudd(q, f, k) { const kort = G.kort.find((x) => x.ip === q.h.kort); return kort && kort.brudd ? 30 : q.h.brudd || (q.h.bruddFl && q.h.bruddFl.has(f.id)) ? k.l1 + k.l2 + k.l3 - 30 : 0; }
  function sti(c, k) { c.beginPath(); c.moveTo(X(k.x0), Y(k.y)); c.lineTo(X(k.x - k.s * R), Y(k.y)); c.arcTo(X(k.x), Y(k.y), X(k.x), Y(k.y - R), R * G.K.z); c.lineTo(X(k.x), Y(-1)); }
  function punkt(k, l) {
    if (l < k.l1) return [k.x0 + k.s * l, k.y, 0];
    if (l < k.l1 + k.l2) { const a = (l - k.l1) / R; return [k.x - k.s * R + k.s * Math.sin(a) * R, k.y - R + Math.cos(a) * R, a]; }
    return [k.x, k.y - R - (l - k.l1 - k.l2), Math.PI / 2];
  }

  // Below zero at the plant's own outdoor sensor: snow on its roofs, and nobody else's.
  const kaldt = (h) => !!window.nabeLiv && window.nabeLiv.kaldt(h.ute ?? NaN);
  function navnebredde(c, q) { const l = [...q.vin.values()].filter((v) => v.d).map((v) => bredde(c, v.d.kort, `500 10px ${SKRIFT}`)).sort((a, b) => a - b); return l.length ? l[Math.floor((l.length - 1) * .85)] : 0; }
  function hus(c, q) {
    const z = G.K.z, h = q.h, x0 = X(q.x), b = q.w * z; if (x0 > G.B + 120 || x0 + b < -120) return;
    const over = G.over && G.over.key === q.key, merket = G.valgt === 's:' + q.key, borte = G.treff && !G.treff.has(q.key), av = q.syn * (borte ? .3 : 1), a = av, hs = V.h * z;
    const vegg = (over || merket) && hs < 40 ? N.veggV : h.slag === 'ute' ? N.veggFjern : h.slag === 'innen' && !h.skanner ? N.innen : N.vegg;
    c.globalAlpha = a;
    for (const f of q.fl.values()) {
      const fx = X(q.x + f.x), fy = Y(-f.bh), fb = f.bw * z, fh = f.bh * z, r = klem(2, 9 * z, 22); if (fh < 1) continue;
      rund(c, fx, fy, fb, fh + 1, [r, r, 0, 0]); c.fillStyle = vegg; c.fill();
      if (h.slag !== 'ute') { rund(c, fx + r * .8, fy - klem(1, 1.8 * z, 5), fb - r * 1.6, klem(1.2, 2.8 * z, 8), klem(.6, 1.4 * z, 4)); c.fillStyle = N.strek; c.globalAlpha = a * (h.slag === 'inne' ? .95 : .5); c.fill(); c.globalAlpha = a; }
      if (kaldt(h) && fh > 14) window.nabeLiv.kappe(c, fx + r * .6, fy + 1.5 * z, fb - r * 1.2, klem(2.5, 5 * z, 26), (f.id.length * 37 + q.nr * 11) % 97, '#eef3ff');
    }
    // What stands on the roof of the widest wing: the air handling units, as many as the plant has, up to five.
    if (h.slag === 'inne' && h.vifter && z > .28) {
      const tak = [...q.fl.values()].reduce((m, f) => (f.bw > m.bw ? f : m)), n = Math.min(5, h.vifter, Math.floor(tak.bw / 40)), s = tak.bw / Math.max(1, n); q.tak = [];
      for (let i = 0; i < n; i++) { const tx = q.x + tak.x + s * (i + .5) - 15, ty = -tak.bh - 17; rund(c, X(tx), Y(ty), 30 * z, 14 * z, klem(1, 4 * z, 12)); c.fillStyle = '#8c9cbc'; c.fill(); q.tak.push([tx + 22, ty + 7]); c.beginPath(); c.arc(X(tx + 22), Y(ty + 7), 5.1 * z, 0, 7); c.fillStyle = '#1c2743'; c.fill(); }
    } else q.tak = null;
    // The windows. First the light that falls out of them, all of it under all of them.
    // While a wall is being built there is a window only where it has come up to.
    const inni = (v) => klem(0, (v.f.bh + v.y - 3) / 12, 1);
    if (hs > 7) for (const v of q.vin.values()) if (v.lys > .05 && v.s > .05 && inni(v) > .9 && !(v.d && G.treffE && !G.treffE.has(v.d.id))) { const w = V.b * z * 2.5, gh = hs * 2.7, cx = X(q.x + v.f.x + v.x + V.b / 2), cy = Y(v.y + V.h / 2); c.globalAlpha = a * v.lys * .8 * v.s * (1 - glid(60, 200, hs) * .85); c.drawImage(gloed, cx - w / 2, cy - gh / 2, w, gh); }
    // The names when nearly all of them have room, and otherwise the end of the address for all, so a house is never half labelled. They come in time and not in zoom:
    // however the picture is left standing, a word is there or it is not.
    const st0 = klem(8.5, hs * .3, 13), plassN = q.nb === undefined ? (q.nb = navnebredde(c, q)) : q.nb; q.vilK = hs > 55 ? 1 : 0; q.nr = V.b * z - 7 < plassN * st0 / 10; q.vilN = !q.vilK && hs > 17 ? 1 : 0;
    const kort = q.tk || 0, navn = (q.tn || 0) * (1 - kort);
    for (const v of q.vin.values()) {
      const paaVegg = inni(v); if (v.s < .02 || paaVegg < .02) continue;
      const vx = X(q.x + v.f.x + v.x), vy = Y(v.y), vb = V.b * z, r = klem(1, 3.4 * z, 16), d = v.d; if (vx > G.B + 20 || vx + vb < -20 || vy > G.H + 20 || vy + hs < -20) continue;
      const w = vb * v.s, hh = hs * v.s, ix = vx + (vb - w) / 2, iy = vy + (hs - hh) / 2;
      const a = av * paaVegg * (d && G.treffE && !G.treffE.has(d.id) ? .22 : 1);
      c.globalAlpha = a; rund(c, ix, iy, w, hh, r); c.fillStyle = N.mork; c.fill();
      if (v.lys > .01) {
        const ned = v.uf === N.ustabil ? v.ua * .28 * (1 - kort) : 0; if (ned > .01) rund(c, ix, iy + hh * ned, w, hh * (1 - ned), [1, 1, r, r]);
        c.globalAlpha = a * v.lys; c.fillStyle = v.varm > .5 ? N.lys[1] : N.lys[0]; if (v.ua < .99) c.fill(); if (v.ua > .01) { c.globalAlpha = a * v.lys * v.ua; c.fillStyle = v.uf; c.fill(); }
      }
      if (d && d.kt === 'borte' && !d.felles) { c.globalAlpha = a * (1 - v.lys); rund(c, ix + .75, iy + .75, Math.max(1, w - 1.5), Math.max(1, hh - 1.5), r); c.lineWidth = klem(1.2, .9 * z, 4); c.strokeStyle = N.err; c.stroke(); }
      c.globalAlpha = a;
      if (!d) continue;
      const lyst = v.lys > .5, F = lyst ? N.blekk : d.venter ? N.svak : N.tekst, F2 = lyst ? N.blekk2 : d.venter ? N.svak : N.under;
      if (d.venter) { c.globalAlpha = a * .5; rund(c, ix + .5, iy + .5, Math.max(1, w - 1), Math.max(1, hh - 1), r); c.lineWidth = 1; c.strokeStyle = N.svak; c.stroke(); c.globalAlpha = a; }
      else if (hs > 15) { c.save(); rund(c, ix, iy, w, hh, r); c.clip(); c.fillStyle = d.farge; c.fillRect(ix, iy, klem(2, 1.7 * z, 7), hh); c.restore(); }     // whose it is
      const merke = d.felles ? '' : d.kt === 'borte' || d.kt === 'ustabil' || d.kt === 'treg' ? d.kt : d.stille && !d.venter ? 'stille' : d.feil ? 'feil' : d.alarm ? 'alarm' : d.over ? 'over' : '';
      if (merke && hs > 8) {
        const s = klem(7, hs * .36, 19), ned = merke === 'ustabil' ? v.ua * (1 - kort) : 0, M = {alarm: lyst ? N.errL : N.err, feil: lyst ? N.errL : N.err, over: lyst ? '#8a6200' : N.warn, stille: N.svak, borte: N.err, ustabil: ned > .5 ? N.ustabil : '#5a2300', treg: '#4a3208'}[merke];
        if (merke === 'stille' || (merke === 'borte' && kort < .5)) { if (kort < .5) tegnet(c, merke, vx + vb / 2, vy + hs * (navn > .4 ? .74 : .5), Math.min(s, vb * .5), M); else tegnet(c, merke, vx + vb - s * .9, vy + s * .9, s, M); }
        else if (ned > .5) tegnet(c, merke, vx + vb - hs * .2 - 2, vy + hs * .145, klem(6, hs * .27, 15), M);           // in the dark of the blind
        else tegnet(c, merke, vx + vb - s * .72 - 1, vy + s * .72 + 1, s, M);
      }
      if (navn > .02) { c.globalAlpha = a * navn * v.s; const st = st0, t = q.nr || bredde(c, d.kort, `500 10px ${SKRIFT}`) * st / 10 > vb - 5 ? d.nr || '' : d.kort; if (t && bredde(c, t, `500 10px ${SKRIFT}`) * st / 10 <= vb - 5) skriv(c, t, vx + vb / 2 + 1, vy + hs / 2 + (merke ? 5.5 : 3.8), F, 500, st, 'center'); }
      if (kort > .02) {
        const fs = klem(11, hs * .135, 17), pad = klem(6, vb * .075, 22), rom = vb - pad * 2 - (merke ? klem(7, hs * .36, 19) : 0), f10 = `600 10px ${SKRIFT}`, helt = bredde(c, d.navn, f10) * fs * .108 <= rom || bredde(c, d.kort, f10) * fs * .108 > rom, ll = [[helt ? d.navn : d.kort, 600, 1.08, F], [d.lev, 400, .92, F2], [d.adr, 400, .92, F2], [d.tekst, 400, .92, F2]].filter(([t]) => t), n = Math.max(1, Math.min(ll.length, Math.floor((hs - pad * 1.5) / (fs * 1.42)))); let y = vy + pad * .75 + fs;
        c.globalAlpha = a * kort * v.s;
        const igjen = Math.floor((hs - pad * 1.5) / (fs * 1.42)) - ll.length - .4;
        for (let i = 0; i < n; i++) { const [t, vekt, st, ff] = ll[i]; skriv(c, t, vx + pad + 2, y, ff, vekt, fs * st, 'left', vb - pad * 2 - (i === 0 && merke ? klem(7, hs * .36, 19) : 0)); y += fs * 1.42; }
        if (d.linjer && d.linjer.length && igjen >= 1) { y += fs * .5; c.fillStyle = F2; c.globalAlpha = a * kort * .35; c.fillRect(vx + pad + 2, y - fs * .95, vb - pad * 2, 1); c.globalAlpha = a * kort; y += fs * .25; for (const [t, tall, m] of d.linjer.slice(0, Math.floor(igjen))) { const tb = tall ? skriv(c, tall, vx + vb - pad, y, F, 500, fs * .92, 'right') : 0; if (m) tegnet(c, m, vx + pad + 2 + fs * .5, y - fs * .32, fs, lyst ? (m === 'over' ? '#8a6200' : N.errL) : N.err); skriv(c, t, vx + pad + 2 + (m ? fs * 1.35 : 0), y, F2, 400, fs * .92, 'left', vb - pad * 2 - tb - 8 - (m ? fs * 1.35 : 0)); y += fs * 1.42; } }
      }
      if (G.valgt === 'e:' + d.id || (G.over && G.over.id === d.id)) { c.globalAlpha = a; rund(c, vx - 2.5, vy - 2.5, vb + 5, hs + 5, r + 2.5); c.lineWidth = 2; c.strokeStyle = N.tekst; c.stroke(); }
    }
    // The name over the house, in the same size however far off it is, as long as there is room: out to the middle of the gap to the next one,
    // or to where NABE stands. A small house with open sky on both sides has its whole name.
    const m0 = x0 + b / 2, nabe = 54 * klem(.45, z, 2.4); let v = 8, hh = G.B - G.marg.h - 8;
    for (const o of G.rekke) { if (o === q) continue; const ov = X(o.x), oh = X(o.x + o.w); if (oh <= x0 + 1) v = Math.max(v, (oh + x0) / 2 + 4); else if (ov >= x0 + b - 1) hh = Math.min(hh, (ov + x0 + b) / 2 - 4); }
    if (q.x > 0) v = Math.max(v, Math.min(x0, X(0) + nabe)); else hh = Math.min(hh, Math.max(x0 + b, X(0) - nabe));
    const plass = Math.min(340, Math.max(b + GAARD * z - 10, m0 > v && m0 < hh ? 2 * Math.min(m0 - v, hh - m0) : 0)), topp = Y(-q.th) - (q.tak && q.tak.length ? 17 * z : 0) - klem(7, 7 * z, 16), v0 = Math.max(x0, 0), v1 = Math.min(x0 + b, G.B - G.marg.h), hoyest = [...q.fl.values()].reduce((m, f) => (f.bh > m.bh ? f : m)), hm = X(q.x + hoyest.x + hoyest.bw / 2), halv = Math.min(plass, 170) / 2, mx = b > (G.B - G.marg.h) * .6 ? klem(v0 + 60, hm, v1 - 60) : b > 170 ? klem(x0 + halv, hm, x0 + b - halv) : x0 + b / 2;
    if (plass > 44 && v1 - v0 > Math.min(b, 90) * .6) {
      const under = h.under && plass > 64;
      // Gone before it gets in behind the buttons at the top, as when the view goes down to the adapters
      c.globalAlpha = a * klem(0, (topp - (under ? 16 : 0) - G.marg.t + 6) / 18, 1);
      skriv(c, h.navn, mx, topp - (under ? 16 : 0), h.slag === 'ute' ? N.under : N.tekst, 600, 14, 'center', plass);
      if (under) {
        const m = h.slag === 'inne' ? [['borte', h.borte], ['ustabil', h.ustabile], ['feil', h.feil], ['alarm', h.alarm]].filter(([, n]) => n) : [], bx = m.reduce((s, [, n]) => s + 27 + String(n).length * 7, 0);
        const ub = skriv(c, h.under, mx - bx / 2, topp, h.slag === 'ute' ? N.svak : N.under, 400, 12, 'center', plass - bx); let x = mx - bx / 2 + ub / 2 + 15;
        for (const [s, n] of m) { tegnet(c, s, x, topp - 4, s === 'feil' ? 10 : 12, s === 'ustabil' ? N.ustabil : N.err); x += 9 + skriv(c, String(n), x + 9, topp, N.tekst, 500, 12) + 18; }
      }
    }
    c.globalAlpha = 1;
  }

  function tegn() {
    if (G.rot.dataset.naert !== (G.K.z > 2.1 ? '1' : '')) G.rot.dataset.naert = G.K.z > 2.1 ? '1' : '';
    const c = lerret(G.c), z = G.K.z, bakke = Y(0), B = G.B, H = G.H;
    const hg = c.createLinearGradient(0, Math.min(0, bakke - H), 0, Math.max(60, bakke)); hg.addColorStop(0, N.himmel[0]); hg.addColorStop(.55, N.himmel[1]); hg.addColorStop(1, N.himmel[2]); c.fillStyle = hg; c.fillRect(0, 0, B, H);
    if (bakke > 0) { const s = klem(.7, Math.pow(z, .35), 1.8); aas(c, bakke, 150 * s, .1, N.as1, .0041, .0093, .8); aas(c, bakke, 84 * s, .22, N.as2, .0062, .0151, 2.6); }
    if (bakke < H) { const g = c.createLinearGradient(0, bakke, 0, bakke + Math.max(120, G.dyp * z)); g.addColorStop(0, N.jord); g.addColorStop(1, N.jord2); c.fillStyle = g; c.fillRect(0, Math.max(0, bakke), B, H); }
    // The cables: the pipe first for all of them, the deepest lane first, then the line of the protocol inside it.
    c.lineCap = 'round'; const l = G.rekke.filter((q) => q.h.slag !== 'ute' || q.h.skanner).sort((a, b) => spor(b) - spor(a));
    for (const q of l) { const fjern = G.treff && !G.treff.has(q.key), T = (G.kort.find((k) => k.ip === q.h.kort) || {}).tunnel; let i = 0; c.globalAlpha = q.syn * (fjern ? .3 : 1);
      for (const f of q.fl.values()) { const k = kabel(q, f, i++); sti(c, k); c.lineWidth = klem(3, (T ? 13 : 9) * z, 60); c.strokeStyle = N.rorK; c.stroke(); c.lineWidth = klem(2, (T ? 11 : 7) * z, 52); c.strokeStyle = N.ror; c.stroke(); if (T) { c.lineWidth = klem(1, 7 * z, 40); c.strokeStyle = N.rorK; c.stroke(); } } }
    for (const q of l) { if (q.h.slag !== 'inne' && !q.h.skanner) continue; let i = 0; const v = G.valgt === 's:' + q.key || (G.over && G.over.key === q.key); for (const f of q.fl.values()) { const k = kabel(q, f, i++); sti(c, k); c.lineWidth = klem(1, 1.9 * z, 12); c.globalAlpha = q.syn * (G.treff && !G.treff.has(q.key) ? .2 : v ? .95 : .55); c.strokeStyle = N[f.prot] || N.nett; c.stroke(); } }
    c.globalAlpha = 1;
    for (const q of l) { let i = 0, foerst = true; for (const f of q.fl.values()) {
      const k = kabel(q, f, i++), L = brudd(q, f, k); if (!L) continue; const p = punkt(k, L), sx = X(p[0]), sy = Y(p[1]), lodd = p[2] > 1.5, s = klem(5, 9 * z, 46);
      c.fillStyle = N.jord; if (lodd) c.fillRect(sx - s * .9, sy - s * .75, s * 1.8, s * 1.5); else c.fillRect(sx - s * .75, sy - s * .9, s * 1.5, s * 1.8);
      c.strokeStyle = N.err; c.lineWidth = klem(1.4, 1.7 * z, 8); c.lineCap = 'round'; c.beginPath(); for (const e of [-1, 1]) for (const o of [-.32, 0, .32]) { if (lodd) { c.moveTo(sx + o * s * .8, sy + e * s * .8); c.lineTo(sx + o * s * 1.7, sy + e * s * (.36 + Math.abs(o) * .5)); } else { c.moveTo(sx + e * s * .8, sy + o * s * .8); c.lineTo(sx + e * s * (.36 + Math.abs(o) * .5), sy + o * s * 1.7); } } c.stroke();
      if (foerst && G.bruddtekst && z > .5) { skriv(c, G.bruddtekst(q.h), lodd ? sx + s * 1.5 : sx + k.s * s, lodd ? sy + 4 : sy - s * 1.6, N.err, 500, 12, lodd || k.s > 0 ? 'left' : 'right'); foerst = false; }
    } }
    for (const q of G.rekke) if (q.h.slag === 'ute' && !q.h.skanner) { const x = X(q.x + q.w / 2), y1 = Y(26); c.lineWidth = klem(2, 7 * z, 40); c.strokeStyle = N.ror; c.globalAlpha = q.syn * .7; c.beginPath(); c.moveTo(x, bakke); c.lineTo(x, y1); c.stroke(); c.globalAlpha = 1; }       // the line in is there, and goes nowhere now
    for (const q of G.rekke) hus(c, q);
    // What a line in to a wing is called, by the cable: the networks behind a router have a number.
    if (z > .75) for (const q of G.rekke) if (q.h.slag === 'inne') for (const f of q.fl.values()) if (f.navn) skriv(c, f.navn, X(q.x + f.x + f.bw / 2) + 9 * Math.min(z, 2), bakke + 17, N.under, 400, 11.5, 'left', f.bw * z * .5 + 26);
    c.fillStyle = N.strek; c.fillRect(0, bakke - klem(1, 1.6 * z, 3), B, klem(2, 3 * z, 6));
    skap(c, z);
  }

  /* The cabinet under the PC: one drawer for each adapter, with how fast the answers come through it. */
  function skap(c, z) {
    const s = Math.max(1, .82 / z);
    const bunn = nederst(), hvil = [...G.ks.values()].filter((q) => q.h > .02 && q.a > .02);
    // Down to those that are not in use there is a shaft and no cable.
    if (hvil.length) { const y1 = Math.max(...hvil.map((q) => skapY(q.y))); c.globalAlpha = Math.max(...hvil.map((q) => q.a * q.h)); c.lineWidth = klem(1.4, 2.4 * z, 14); c.lineCap = 'round'; c.setLineDash([klem(.1, .1 * z, 1), klem(5, 7.5 * z, 44)]); c.strokeStyle = N.ror; c.beginPath(); c.moveTo(X(0), Y(bunn + SKAP.h / 2 + 30)); c.lineTo(X(0), Y(y1)); c.stroke(); c.setLineDash([]); c.globalAlpha = 1; }
    if (G.pc.flere) { const over = G.over && G.over.kort === '+'; skriv(c, G.pc.flere, X(0), flereY(), over ? N.tekst : N.svak, 400, 12, 'center'); }
    for (const q of hvil) tomSkuff(c, z, s, q);
    if (G.kort.length) { const y0 = Y(0), y1 = Y(bunn); c.lineWidth = klem(2, 7 * z, 40); c.strokeStyle = N.ror; c.beginPath(); c.moveTo(X(0), y0); c.lineTo(X(0), y1); c.stroke(); }
    if (z > .8) skriv(c, G.pc.navn, X(0) + 12, Y(0) + klem(16, 24 * z, 34), N.under, 400, 12);
    G.ks.forEach((q) => {
      const k = q.k; if (q.h > .5) return;
      const b = SKAP.b * z * s, h = SKAP.h * z * s, x = X(0) - b / 2, y = Y(skapY(q.y)) - h / 2, over = G.over && G.over.kort === k.ip, v = G.valgt === 'k:' + k.ip;
      rund(c, x, y, b, h, klem(5, 10 * z * s, 24)); c.fillStyle = over || v ? '#2d3d68' : N.skap; c.globalAlpha = k.igang ? 1 : .7; c.fill(); c.lineWidth = 1; c.strokeStyle = v ? N.tekst : 'rgba(207,218,238,.22)'; c.stroke();
      const p = 12 * Math.max(1, z * s * .8), tall = k.svar || ''; const tb = tall ? skriv(c, tall, x + b - p, y + h / 2 + 4, N.under, 400, 11.5, 'right') : 0;
      skriv(c, k.navn, x + p, y + h / 2 - 2.5, N.tekst, 500, 12.5, 'left', b - 2 * p - tb - 8); skriv(c, k.under, x + p, y + h / 2 + 11.5, N.svak, 400, 11, 'left', b - 2 * p - tb - 8); c.globalAlpha = 1;
    });
  }

  /* An adapter that is not in use: an outline with nothing in it, and its plug hanging beside the socket. Pointed at, the plug lifts
     towards it, and that is what a press will do. */
  function tomSkuff(c, z, s, q) {
    const k = q.k, u = z * s, b = SKAP.b * u, h = 31 * u, x = X(0) - b / 2, y = Y(skapY(q.y)) - h / 2, valgt = G.valgt === 'k:' + k.ip, o = Math.max(q.o, valgt ? 1 : 0), p = 12 * Math.max(1, u * .8); if (y > G.H + 40 || y + h < -40) return;
    c.save(); c.globalAlpha = q.a * q.h; rund(c, x, y, b, h, klem(5, 9 * u, 22)); c.fillStyle = N.jord2; c.fill(); c.globalAlpha = q.a * q.h * o * .55; c.fillStyle = N.skap; c.fill(); c.globalAlpha = q.a * q.h;
    c.setLineDash([klem(2.5, 3.2 * u, 12), klem(3, 4 * u, 14)]); c.lineCap = 'butt'; c.lineWidth = klem(1, 1.1 * u, 3); c.strokeStyle = o > .5 ? N.under : '#3a4a78'; c.stroke(); c.setLineDash([]);
    skriv(c, k.navn, x + p, y + h / 2 - 1.5, o > .5 ? N.tekst : N.under, 500, 12.5, 'left', b - 2 * p); skriv(c, k.under, x + p, y + h / 2 + 11.5, N.svak, 400, 11, 'left', b - 2 * p);
    // The socket in the edge of the drawer, and the plug on its bit of cable: it hangs, and comes up when it is asked for.
    const sx = x + b, sy = y + h / 2, v = (1 - o) * 1.28, l = 17 * u, kx = sx + 7 * u + Math.cos(v) * l * .8, ky = sy + Math.sin(v) * l; c.fillStyle = N.jord; c.fillRect(sx - 1.6 * u, sy - 3.4 * u, 3.2 * u, 6.8 * u); c.strokeStyle = '#3a4a78'; c.lineWidth = klem(1, 1 * u, 3); c.strokeRect(sx - 1.6 * u, sy - 3.4 * u, 3.2 * u, 6.8 * u);
    c.lineCap = 'round'; c.lineWidth = klem(1.6, 2.6 * u, 12); c.strokeStyle = N.ror; c.beginPath(); c.moveTo(kx + Math.cos(v) * 4 * u, ky + Math.sin(v) * 4 * u); c.quadraticCurveTo(kx + 16 * u, ky + (9 + 7 * (1 - o)) * u, kx + 30 * u, ky + (4 + 12 * (1 - o)) * u); c.stroke();
    c.translate(kx, ky); c.rotate(v); c.fillStyle = o > .5 ? N.under : '#55679a'; rund(c, -1 * u, -3.3 * u, 7.5 * u, 6.6 * u, 1.8 * u); c.fill(); c.fillRect(-4.6 * u, -2.1 * u, 3.8 * u, 1.2 * u); c.fillRect(-4.6 * u, .9 * u, 3.8 * u, 1.2 * u); c.restore();
  }

  /* ------------------------------------------------------------ what runs
     The light in a cable is traffic: a question goes out from the PC and the answer comes back.
     A plant that is being read has many of them; one that is only open has a slow pulse, enough to see that the line is alive. */
  const FARTEN = 460, GNIST = {};
  function gnist(f) { if (GNIST[f]) return GNIST[f]; const c = document.createElement('canvas'); c.width = c.height = 48; const x = c.getContext('2d'), g = x.createRadialGradient(24, 24, 1, 24, 24, 24); g.addColorStop(0, f + 'cc'); g.addColorStop(.35, f + '55'); g.addColorStop(1, f + '00'); x.fillStyle = g; x.fillRect(0, 0, 48, 48); return (GNIST[f] = c); }
  /* NABE looks for who is home: a torch along the wall, floor by floor, and back again. */
  function lykt(c, q, naa) {
    const z = G.K.z, u = naa / 1000, veg = .5 - .5 * Math.cos(u * 1.05), etg = .5 + .34 * Math.sin(u * .41 + 1), hoy = Math.max(30, q.th), wx = q.x + q.w * (.06 + .88 * veg), wy = -hoy * etg;
    const lx = X(0), ly = Y(0) - 46 * klem(.45, z, 2.4), tx = X(wx), ty = Y(wy), R = klem(26, 44 * z, 190), len = Math.hypot(tx - lx, ty - ly) || 1, nx = -(ty - ly) / len, ny = (tx - lx) / len;
    c.save(); c.globalAlpha = q.syn; c.globalCompositeOperation = 'lighter';
    const s = c.createLinearGradient(lx, ly, tx, ty); s.addColorStop(0, 'rgba(255,236,190,.20)'); s.addColorStop(.75, 'rgba(255,236,190,.05)'); s.addColorStop(1, 'rgba(255,236,190,.015)'); c.fillStyle = s;
    c.beginPath(); c.moveTo(lx + nx * 2, ly + ny * 2); c.lineTo(tx + nx * R * .8, ty + ny * R * .8); c.lineTo(tx - nx * R * .8, ty - ny * R * .8); c.lineTo(lx - nx * 2, ly - ny * 2); c.closePath(); c.fill();
    // On the wall and nowhere else: a light that hangs in the air is not a torch.
    c.beginPath(); for (const f of q.fl.values()) c.rect(X(q.x + f.x), Y(-f.bh), f.bw * z, f.bh * z); c.clip();
    const g = c.createRadialGradient(tx, ty, 0, tx, ty, R); g.addColorStop(0, 'rgba(255,238,196,.42)'); g.addColorStop(.5, 'rgba(255,232,180,.17)'); g.addColorStop(1, 'rgba(255,232,180,0)'); c.fillStyle = g; c.fillRect(tx - R, ty - R, R * 2, R * 2); c.restore();
  }
  function liv(naa, dt) {
    const c = lerret(G.l), z = G.K.z; c.clearRect(0, 0, G.B, G.H); if (rolig()) return;
    for (const q of G.rekke) if (q.h.skanner && q.syn > .3) lykt(c, q, naa);
    if (Y(0) > 30 && G.rekke.some((q) => q.h.slag === 'inne' && kaldt(q.h))) {        // behind the houses, down to the ground
      c.save(); c.beginPath(); c.rect(0, 0, G.B, Y(0) - 2); for (const q of G.rekke) for (const f of q.fl.values()) { const x = X(q.x + f.x), b = f.bw * z; if (x < G.B && x + b > 0) c.rect(x, Y(-f.bh), b, f.bh * z); } c.clip('evenodd');
      window.nabeLiv.sno(c, {W: G.B, H: Math.min(G.H, Y(0)), al: .8, inn: 60, f: '#eaf0ff', px: G.K.x * Math.min(z, 1.6)}, naa); c.restore();
    }
    c.lineCap = 'round';
    for (const q of G.rekke) {
      if (q.h.slag !== 'inne' && !q.h.skanner) continue;
      let i = 0;
      for (const f of q.fl.values()) {
        const k = kabel(q, f, i++), kutt = brudd(q, f, k), L = kutt || k.l1 + k.l2 + k.l3, P = f.puls || (f.puls = []), takt = klem(.22, .22 + (q.h.trafikk || 0) * .22, q.h.skanner ? 4 : 2.6) / Math.sqrt(q.fl.size);
        f.akk = (f.akk ?? fro(q.key + f.id)()) + takt * dt / 1000; if (f.akk > 1) { f.akk %= 1; if (P.length < 14) P.push({l: 0, ut: true}); }
        const farge = N[f.prot] || N.nett, g = gnist(farge);
        for (const p of P) {
          p.l += (p.ut ? 1 : -1) * FARTEN * dt / 1000;
          if (p.ut && p.l >= L && kutt) { p.l = -1; p.ut = false; f.gnist = naa; continue; }          // it goes no further than this
          if (p.ut && p.l >= L) { p.ut = false; p.l = L; }
          const n = Math.max(7, 6 / z) * (p.ut ? 1 : .8), a = punkt(k, klem(0, p.l - n, L)), b = punkt(k, klem(0, p.l + n, L)), m = punkt(k, klem(0, p.l, L)), kant = klem(0, Math.min(p.l, L - p.l) / 24, 1), sx = X(m[0]), sy = Y(m[1]);
          if (sx < -40 || sx > G.B + 40 || sy < -40 || sy > G.H + 40) continue;
          const s = klem(16, 26 * z, 120); c.globalAlpha = q.syn * (.25 + .75 * kant) * (p.ut ? .9 : .7); c.drawImage(g, sx - s / 2, sy - s / 2, s, s);
          c.beginPath(); c.moveTo(X(a[0]), Y(a[1])); if (m[2] > 0 && m[2] < 1.6) c.quadraticCurveTo(sx, sy, X(b[0]), Y(b[1])); else c.lineTo(X(b[0]), Y(b[1])); c.lineWidth = klem(1.8, 2.6 * z, 15); c.strokeStyle = p.ut ? '#eaf4ff' : farge; c.stroke();
        }
        f.puls = P.filter((p) => p.ut || p.l > 0);
        if (kutt && f.gnist && naa - f.gnist < 340) { const u = (naa - f.gnist) / 340, m = punkt(k, L), sx = X(m[0]), sy = Y(m[1]), s = klem(20, 44 * z, 180) * (.5 + u * .7); c.globalAlpha = (1 - u) * .5; c.drawImage(gnist('#ffb060'), sx - s / 2, sy - s / 2, s, s); }
      }
      const hz = V.h * z;
      if (hz > 6) for (const v of q.vin.values()) {
        const d = v.d; if (!d || d.felles || !d.nyss || v.s < .9) continue; const vx = X(q.x + v.f.x + v.x), vy = Y(v.y), vb = V.b * z, r = klem(1, 3.4 * z, 16); if (vx > G.B || vx + vb < 0 || vy > G.H || vy + hz < 0) continue;
        if (hz > 10) {
          // Dark just now, and somebody is in there with a torch: NABE is looking for it. After a couple of minutes it is only dark.
          const u = naa / 1000 + v.t * 11, tx = vx + vb * (.5 + .4 * Math.sin(u * 1.35)), ty = vy + hz * (.52 + .2 * Math.sin(u * 2.1 + 1)), R = hz * .62; c.save(); rund(c, vx + 1, vy + 1, vb - 2, hz - 2, r); c.clip(); const lg = c.createRadialGradient(tx, ty, 0, tx, ty, R); lg.addColorStop(0, 'rgba(255,240,205,.5)'); lg.addColorStop(.45, 'rgba(255,232,180,.17)'); lg.addColorStop(1, 'rgba(255,232,180,0)'); c.globalAlpha = q.syn * (hz > 55 ? .55 : 1); c.fillStyle = lg; c.fillRect(vx, vy, vb, hz); c.restore();
        }
      }
      if (q.tak && z > .4) for (const [fx, fy] of q.tak) { const x = X(fx), y = Y(fy), r = 4.6 * z; c.globalAlpha = q.syn; c.save(); c.translate(x, y); c.rotate(naa / 260 + fx); c.fillStyle = '#e8eefa'; for (let j = 0; j < 5; j++) { c.rotate(Math.PI * 2 / 5); c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(r * .5, -r * .24, r * .6, -r * .66, r * .18, -r * .8); c.bezierCurveTo(r * .02, -r * .56, -r * .02, -r * .28, 0, 0); c.fill(); } c.restore(); }
    }
    c.globalAlpha = 1;
  }

  /* ------------------------------------------------------------ the clock */
  function ramme(naa) {
    G.raf = 0;
    // Whether the street is on the screen is asked a few times a second: the question makes the browser lay out the whole page there and then.
    const spor = !G.sist || naa - (G.sett || 0) > 160; if (spor) G.sett = naa;
    if (!G.rot || !G.rot.isConnected || !G.B || document.hidden || (spor && !G.rot.getClientRects().length)) { G.sist = 0; return; }
    const dt = G.sist ? Math.min(48, naa - G.sist) : 16; G.sist = naa; let rort = false;
    if (G.tur) { const u = klem(0, (naa - G.tur.t0) / G.tur.ms, 1); if (u >= 1) { G.K = {...G.tur.til}; G.tur = null; } else G.K = G.tur.i(EASE(u)); rort = true; }
    else if (G.zoomMot) {             // the wheel: the point under the hand stays under the hand
      const d = Math.log(G.zoomMot / G.K.z), k = 1 - Math.exp(-dt / 85), a = G.anker; G.K.z = Math.abs(d) < .0012 ? G.zoomMot : G.K.z * Math.exp(d * k);
      G.K.x = a.x - (a.sx - G.B / 2) / G.K.z; G.K.y = a.y - (a.sy - G.H / 2) / G.K.z; if (G.K.z === G.zoomMot) G.zoomMot = 0; innenfor(); rort = true;
    } else if (G.fart) { G.hel = false; const s = Math.exp(-dt / 330); G.K.x -= G.fart.x * dt / G.K.z; G.K.y -= G.fart.y * dt / G.K.z; G.fart.x *= s; G.fart.y *= s; if (Math.hypot(G.fart.x, G.fart.y) < .012) G.fart = null; innenfor(); rort = true; }
    if (G.mus && !G.tur && !G.zoomMot && rort) pek(...G.mus);
    const vokser = steg(dt, naa); if (rort || vokser || G.skitten) { G.skitten = false; tegn(); figur(); if (G.rekke.some((q) => q.h.slag === 'inne' && ((q.tk || 0) !== (q.vilK || 0) || (q.tn || 0) !== (q.vilN || 0)))) { G.skitten = true; be(); } }
    const ivrig = rort || vokser || naa - G.brukt < 12000; liv(naa, dt);
    if (rort || vokser || G.tur || G.zoomMot || G.fart || (!rolig() && G.rekke.some((q) => q.h.slag === 'inne' || q.h.skanner))) be(!ivrig);
  }
  // Nobody has touched it for a while: the light in the cables does well with every other picture, and then the page has only that to do.
  function be(ro) {
    if (!G.rot || G.raf) return;
    if (ro) { if (!G.vent) G.vent = setTimeout(() => { G.vent = 0; if (!G.raf) G.raf = requestAnimationFrame(ramme); }, 20); return; }
    clearTimeout(G.vent); G.vent = 0; G.raf = requestAnimationFrame(ramme);
  }
  /* He looks at what is pointed at, and when nothing is, at what is wrong. */
  function oyne() {
    const p = G.fig && G.fig.querySelector('.nabe-pupiller'); if (!p) return; const m = G.fig.firstElementChild.classList; let x = Number(G.fig.dataset.blikk || 0) * 1.5, y = 0;
    if (m.contains('sover') || m.contains('svimmel')) { p.style.transform = ''; return; }
    if (G.mus) { const vx = G.mus[0] - X(0), vy = G.mus[1] - Y(0) + 38 * klem(.45, G.K.z, 2.4), l = Math.hypot(vx, vy) || 1, s = Math.min(2.2, l / 40); x = vx / l * s; y = vy / l * s; }
    p.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px)`;
  }
  /* What he says while the street is open comes from where he stands, and goes with him when the street is moved. Which side of him it is
     on and how wide it is are decided when he opens his mouth. They used to be decided anew for every picture, in whole pixels, and on
     the way in and out the words jumped from side to side and shook. When he has left the picture they come from the top of it. */
  const BO = {her: true, motsatt: false, midt: false, b: 0, r: null};
  function boble(b) {
    const lag = G.rot && G.rot.isConnected ? G.rot.closest('#kartOverlay') : null, vis = !!lag && !lag.hidden && G.rot.getClientRects().length > 0;           // hidden, and still fading: he is not in the street any more
    b.classList.toggle('i-gata', vis); if (!vis) { b.classList.remove('hale', 'motsatt', 'midt'); b.style.top = b.style.bottom = b.style.right = b.style.translate = ''; return false; }
    const r = BO.r = G.rot.getBoundingClientRect(), K = G.tur ? G.tur.til : G.K, sx = (x) => (x - K.x) * K.z + G.B / 2, sy = (y) => (y - K.y) * K.z + G.H / 2, z = klem(.45, K.z, 2.4), x = r.left + sx(0), y = r.top + sy(0) - 74 * z, bred = 320;
    BO.her = x > r.left + 40 && x < r.right - 60 && y > r.top + 120 && y < r.bottom;
    // On the side where no windows and no name of a plant are behind the words, and on the right when it is the same. With a house close by on
    // both sides there is room over his head.
    const dekkes = (a, c) => G.rekke.filter((q) => q.h.slag === 'inne').reduce((n, q) => { const m = r.left + sx(q.x + q.w / 2), h = Math.max(q.w * K.z / 2, 76); return n + (r.top + sy(-q.th) - 62 < y - 6 ? Math.max(0, Math.min(m + h, c) - Math.max(m - h, a)) : 0); }, 0);
    const hoyre = x + 20 * z + bred > r.right - 8 ? 1e9 : dekkes(x + 20 * z, x + 20 * z + bred), bredV = Math.min(bred, Math.round(x - 20 * z - r.left - 10)), venstre = bredV < 210 ? 1e9 : dekkes(x - 20 * z - bredV, x - 20 * z); BO.midt = BO.her && Math.min(hoyre, venstre) > 0 && x - bred / 2 > r.left + 8 && x + bred / 2 < r.right - 8 && dekkes(x - bred / 2, x + bred / 2) < Math.min(hoyre, venstre);
    // As wide as the gap he stands in: the words go over three lines before they go over a window.
    let halv = bred / 2; if (BO.midt) while (halv > 105 && dekkes(x - halv, x + halv) > 0) halv -= 8; const breddeM = Math.round(halv * 2);
    BO.motsatt = BO.her && !BO.midt && venstre < hoyre;
    b.classList.toggle('hale', BO.her); b.classList.toggle('motsatt', BO.motsatt); b.classList.toggle('midt', BO.midt); b.classList.remove('i-felt'); Object.assign(b.style, {maxWidth: `${BO.midt ? breddeM : BO.motsatt ? bredV : bred}px`, width: '', minHeight: '', top: 'auto', bottom: '0', left: BO.motsatt ? 'auto' : '0', right: BO.motsatt ? '0' : 'auto'});
    BO.b = 0; bobleSted(b); return true;
  }
  function bobleSted(b) {
    const r = BO.r, z = klem(.45, G.K.z, 2.4), x = r.left + X(0), y = r.top + Y(0) - 74 * z, m = BO.her ? 0 : 60, her = x > r.left + 40 + m && x < r.right - 60 - m && y > r.top + 120 + m && y < r.bottom - m, bytt = her !== BO.her, iFart = !!(G.tur || G.zoomMot || G.fart);
    if (!BO.b) BO.b = b.offsetWidth || 1; if (bytt) { BO.her = her; b.classList.toggle('hale', her); } else if (!her && b.style.translate) return;
    const px = !her ? r.left + r.width / 2 - BO.b / 2 : BO.midt ? klem(r.left + 8, x - BO.b / 2, r.right - BO.b - 8) : BO.motsatt ? Math.max(r.left + 10, x - 20 * z - BO.b) : Math.min(x + 20 * z, r.right - BO.b - 8), tx = BO.motsatt ? px + BO.b - innerWidth : px, ty = her ? y - 4 - innerHeight : r.top + 128 - innerHeight, foer = b.style.translate;
    b.style.translate = iFart && her ? `${tx.toFixed(2)}px ${ty.toFixed(2)}px` : `${Math.round(tx)}px ${Math.round(ty)}px`;
    if (bytt && foer && !rolig()) b.animate([{translate: foer}, {translate: b.style.translate}], {duration: 320, easing: 'cubic-bezier(.22,1,.36,1)'});
  }
  function blikk() { const q = G.rekke.find((x) => x.h.brudd || x.h.borte || (x.h.bruddFl && x.h.bruddFl.size)) || G.rekke.find((x) => x.h.ustabile), d = q ? Math.sign(q.tx) : 0; if (G.fig && G.fig.dataset.blikk !== String(d)) { G.fig.dataset.blikk = String(d); oyne(); } }
  function figur() { const z = klem(.45, G.K.z, 2.4), f = G.fig; if (f) f.style.transform = `translate(${X(0).toFixed(2)}px,${(Y(0) - klem(1, 1.6 * G.K.z, 3)).toFixed(2)}px) scale(${z.toFixed(4)})`; const b = document.getElementById('nabeBoble'); if (b && BO.r && b.classList.contains('i-gata') && b.classList.contains('inne')) bobleSted(b); }

  /* ------------------------------------------------------------ the hand */
  function treffer(sx, sy) {
    const w = verden(sx, sy), s = Math.max(1, .82 / G.K.z), n = klem(.45, G.K.z, 2.4) / G.K.z;
    if (Math.abs(w.x) < 34 * n && w.y < 0 && w.y > -70 * n) return {slag: 'nabe', key: 'nabe'};
    for (const [ip, q] of G.ks) if (q.am && w.x > -SKAP.b / 2 * s && w.x < (SKAP.b / 2 + 34 * q.h) * s && Math.abs(w.y - skapY(q.y)) < SKAP.h / 2 * s) return {slag: 'kort', kort: ip};
    if (G.pc.flere && Math.abs(w.x) < 100 * s && Math.abs(Y(w.y) - flereY() + 4) < 13) return {slag: 'kort', kort: '+'};
    for (const q of G.rekke) {
      const m = 10 / G.K.z; if (w.x < q.x - m || w.x > q.x + q.w + m || w.y < -q.th - 44 / G.K.z || w.y > 30 / G.K.z) continue;
      if (q.h.slag === 'inne' && V.h * G.K.z > 7) for (const v of q.vin.values()) { const vx = q.x + v.f.x + v.x, g = 3; if (v.d && w.x > vx - g && w.x < vx + V.b + g && w.y > v.y - g && w.y < v.y + V.h + g) return {slag: 'enhet', key: q.key, id: v.d.id, v, q}; }
      return {slag: 'hus', key: q.key, q};
    }
    return null;
  }
  function pek(sx, sy) {
    G.mus = sx === undefined ? null : [sx, sy]; oyne();
    const t = sx === undefined || G.tur || G.zoomMot ? null : treffer(sx, sy), n = t ? (t.id || t.kort || t.key) : '', g = G.over ? (G.over.id || G.over.kort || G.over.key) : '';
    if (n === g) return;
    G.over = t; G.rot.style.cursor = t ? 'pointer' : ''; G.skitten = true; be(); vink();
  }
  function vink() {                   // what a window says when it is too small to say it itself
    const t = G.over, e = G.tips; if (!e) return;
    const vis = t && ((t.slag === 'enhet' && V.h * G.K.z < 54) || (t.slag === 'hus' && t.q.w * G.K.z < 150)) && !G.tur;
    e.classList.toggle('vis', !!vis); if (!vis) return;
    const d = t.slag === 'enhet' ? t.v.d : t.q.h;
    e.innerHTML = t.slag === 'enhet' ? `<b>${esc(d.navn)}</b><span>${esc([d.lev, d.adr].filter(Boolean).join(', '))}</span>${d.tekst ? `<small>${esc(d.tekst)}</small>` : ''}` : `<b>${esc(d.navn)}</b><span>${esc(d.under || '')}</span>`;
    const x = t.slag === 'enhet' ? X(t.q.x + t.v.f.x + t.v.x + V.b / 2) : X(t.q.x + t.q.w / 2), y0 = t.slag === 'enhet' ? Y(t.v.y) : Y(-t.q.th), b = e.offsetWidth, h = e.offsetHeight, oppe = y0 - h - 12 > 8;
    e.style.transform = `translate(${klem(8, x - b / 2, G.B - b - 8).toFixed(1)}px,${(oppe ? y0 - h - 12 : (t.slag === 'enhet' ? Y(t.v.y + V.h) : Y(0)) + 12).toFixed(1)}px)`;
  }
  function hand(rot) {
    const P = new Map(); let drar = null, knip = null;
    const pos = (e) => { const r = rot.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    rot.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button,input,a')) return; const [x, y] = pos(e); P.set(e.pointerId, [x, y]); G.brukt = performance.now(); G.fart = null; if (G.tur) G.tur = null; G.zoomMot = 0;
      try { rot.setPointerCapture(e.pointerId); } catch { /* the pointer is gone already */ }
      if (P.size === 1) drar = {x, y, x0: x, y0: y, t: performance.now(), vx: 0, vy: 0, dratt: false};
      if (P.size === 2) { const [a, b] = [...P.values()]; knip = {d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: G.K.z}; drar = null; }
    });
    rot.addEventListener('pointermove', (e) => {
      const [x, y] = pos(e); G.brukt = performance.now(); if (!P.has(e.pointerId)) { pek(x, y); return; } P.set(e.pointerId, [x, y]);
      if (knip && P.size === 2) { G.hel = false; const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, w = verden(mx, my); G.K.z = klem(zmin(), knip.z * d / knip.d, ZMAX); G.K.x = w.x - (mx - G.B / 2) / G.K.z; G.K.y = w.y - (my - G.H / 2) / G.K.z; innenfor(); G.skitten = true; be(); return; }
      if (!drar) return;
      if (!drar.dratt && Math.hypot(x - drar.x0, y - drar.y0) < 5) return;
      if (!drar.dratt) { drar.dratt = true; rot.classList.add('drar'); pek(); }
      const n = performance.now(), dt = Math.max(1, n - drar.t), dx = x - drar.x, dy = y - drar.y; G.hel = false; G.K.x -= dx / G.K.z; G.K.y -= dy / G.K.z; const s = Math.min(1, dt / 40); drar.vx = bland(drar.vx, dx / dt, s); drar.vy = bland(drar.vy, dy / dt, s); drar.x = x; drar.y = y; drar.t = n; innenfor(); G.skitten = true; be();
    });
    const slipp = (e) => {
      if (!P.has(e.pointerId)) return; P.delete(e.pointerId); knip = null; rot.classList.remove('drar'); const d = drar; drar = null; if (!d) return;
      if (d.dratt) { if (performance.now() - d.t < 60 && !rolig()) { G.fart = {x: d.vx, y: d.vy}; be(); } return; }      // let go while it moves: it runs on
      if (e.type === 'pointercancel') return; const [x, y] = pos(e), t = treffer(x, y);
      if (!t) G.paa.tomt && G.paa.tomt(); else if (t.slag === 'nabe') { figur_('klem', 380); G.paa.nabe && G.paa.nabe(); } else if (t.slag === 'kort') G.paa.kort && G.paa.kort(t.kort);
      else if (t.slag === 'enhet' && (V.h * G.K.z > 17 || G.valgt === 's:' + t.key)) G.paa.enhet && G.paa.enhet(t.id); else G.paa.hus && G.paa.hus(t.key);
    };
    rot.addEventListener('pointerup', slipp); rot.addEventListener('pointercancel', slipp); rot.addEventListener('pointerleave', () => { if (!P.size) pek(); });
    rot.addEventListener('dblclick', (e) => { const [x, y] = pos(e), t = treffer(x, y); if (t && t.slag === 'enhet' && G.paa.aapne) G.paa.aapne(t.id); });
    // On the first page the street is a picture on a page that rolls, and the wheel belongs to the page. With Ctrl it is the street's.
    rot.addEventListener('wheel', (e) => { if (rot.classList.contains('al-gate') && !e.ctrlKey && !e.metaKey) return; e.preventDefault(); G.brukt = G.hjul = performance.now(); const [x, y] = pos(e), d = klem(-140, e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY, 140); if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { G.hel = false; G.K.x += (e.deltaX || d) / G.K.z; innenfor(); G.skitten = true; be(); } else zoom(Math.exp(-d * .0026), x, y); G.tips.classList.remove('vis'); }, {passive: false});
  }
  // The arrows go from house to house, and inside a house from window to window.
  function tast(k) {
    const r = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[k]; if (!r) return false;
    const v = String(G.valgt || ''), inni = v.startsWith('e:');
    if (inni || (v.startsWith('s:') && r[1] && G.hus.get(v.slice(2)) && G.hus.get(v.slice(2)).h.slag === 'inne')) {
      const q = inni ? G.rekke.find((h) => h.vin.has(v.slice(2))) : G.hus.get(v.slice(2)), alle = [...q.vin.values()].filter((w) => w.d); if (!inni) { G.paa.enhet && G.paa.enhet(alle[0].d.id); return true; }
      const n = q.vin.get(v.slice(2)), nx = n.f.tx + n.tx, ny = n.ty; let best = null, min = Infinity;
      for (const w of alle) { const dx = w.f.tx + w.tx - nx, dy = w.ty - ny, langs = dx * r[0] + dy * r[1], paa = Math.abs(dx * r[1]) + Math.abs(dy * r[0]); if (langs > 1 && langs + paa * 2.5 < min) { min = langs + paa * 2.5; best = w; } }
      if (best) G.paa.enhet && G.paa.enhet(best.d.id); else if (r[1] < 0 || r[1] > 0) G.paa.hus && G.paa.hus(q.key); return true;
    }
    const l = [...G.rekke].sort((a, b) => a.tx - b.tx), i = v.startsWith('s:') ? l.findIndex((q) => 's:' + q.key === v) : -1, n = i < 0 ? (r[0] > 0 ? l.findIndex((q) => q.tx > 0) : l.length - 1 - [...l].reverse().findIndex((q) => q.tx < 0)) : i + r[0];
    if (r[0] && l[n]) G.paa.hus && G.paa.hus(l[n].key); return true;
  }

  function koble(rot, paa) {
    if (G.rot !== rot) {
      rot.innerHTML = `<canvas aria-hidden="true"></canvas><canvas aria-hidden="true"></canvas><div class="ga-fig" aria-hidden="true"><span>${typeof NABE_SVG === 'string' ? NABE_SVG.replace('width="26" height="26"', 'width="72" height="72"') : ''}</span></div><div class="ga-tips" role="tooltip"></div>`;
      const [c, l, fig, tips] = rot.children; Object.assign(G, {rot, c, l, fig, tips, hus: new Map(), rekke: [], over: null, valgt: '', treff: null, tur: null, zoomMot: 0, fart: null, foerste: true, B: rot.clientWidth, H: rot.clientHeight});
      hand(rot); nabeSpeil(fig.firstElementChild);
      new ResizeObserver(() => { if (G.rot !== rot || !rot.clientWidth) return; const foer = G.B; if (BO.r) BO.r = rot.getBoundingClientRect(); G.B = rot.clientWidth; G.H = rot.clientHeight; if (foer && G.tur) { G.K = G.tur.til; G.tur = null; }
        if (foer && G.hel) G.K = heleBildet();
        G.skitten = true; be(); }).observe(rot);
    }
    G.paa = paa || {}; G.brukt = performance.now(); G.sist = 0; G.skitten = true; be();
  }
  const figur_ = (k, ms) => { if (typeof window.figur === 'function') window.figur(k, ms); };        // the look on his face, not where he stands
  // Drawn at once, for the one who is about to look at it.
  function tegnNaa() { if (!G.rot || !G.rot.clientWidth) return; G.B = G.rot.clientWidth; G.H = G.rot.clientHeight; steg(0, performance.now()); tegn(); figur(); G.skitten = true; be(); }
  const paaNytt = () => { G.foerste = true; G.hus = new Map(); G.ks = new Map(); G.rekke = []; G.valgt = ''; G.over = null; G.treff = null; G.treffE = null; G.asp0 = ''; };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { G.skitten = true; be(); } });
  window.nabeGata = {bruddtekst: (f) => { G.bruddtekst = f; }, inn: (o) => Object.assign(G.marg, o), koble, sett, paaNytt, tegnNaa, boble, tilpass, flySkap, flyHus, flyEnhet, zoom, tast, velg: (v) => { G.valgt = v || ''; G.skitten = true; be(); }, treff: (s, e) => { G.treff = s; G.treffE = e && e.size ? e : null; G.skitten = true; be(); },
    // Where one or more houses stand on the screen, as one door.
    rutHus: (keys) => { const l = G.rekke.filter((q) => keys.includes(q.key)), r = G.rot && G.rot.getBoundingClientRect(); if (!l.length || !r) return null; const x = Math.min(...l.map((q) => X(q.x))), x2 = Math.max(...l.map((q) => X(q.x + q.w))), y = Math.min(...l.map((q) => Y(-q.th))); return {x: r.left + x, y: r.top + y, w: x2 - x, h: Y(0) - y}; },
    get fig() { return G.fig; }, get iFart() { return !!(G.tur || G.zoomMot || G.fart) || performance.now() - (G.hjul || -1e9) < 220 || !!(G.rot && G.rot.classList.contains('drar')); },
    rutAv: (id) => { for (const q of G.rekke) { const v = q.vin.get(id); if (v) { const r = G.rot.getBoundingClientRect(); return {x: r.left + X(q.x + v.f.x + v.x), y: r.top + Y(v.y), w: V.b * G.K.z, h: V.h * G.K.z}; } } return null; }, bilde: () => { const c = document.createElement('canvas'); c.width = G.c.width; c.height = G.c.height; const x = c.getContext('2d'); x.drawImage(G.c, 0, 0); x.drawImage(G.l, 0, 0); return c; }, tilstand: G, FARGER: N};
})();
