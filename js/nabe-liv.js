/* NABE - what moves all the time: the fans, the wheel of the recovery, the water in the pipes, the air in the ducts and the flame.

   It is drawn apart from the page. This file is read twice: by the page, which gets the drawing out of it, and by a worker, which
   is handed the canvas and draws on it for itself. Then the water runs just as evenly while the page is reading two thousand
   points, and the page has nothing to do for sixty pictures a second that nobody has touched.

   What comes in is only where things stand and how fast they go (sett). Nothing here knows about points, or about BACnet. The
   building (nabe-bygget.js) gives fans, pipes and flames; the drawing of a system (nabe-skjema.js) gives the lines it has in its
   own picture, to be run along. */
'use strict';

(function liv(rot) {
  // How long a fan uses on getting up to speed, and how far it turns a second at full speed. Thirty pictures a second and five
  // blades: any faster than this and it looks as if it goes backwards.
  const OPP = 700, RUNDT = 9;

  /* Snow. Each flake is worked out from the time alone, so there is nothing to keep, and it goes on from where it was when the
     picture is drawn again. The far ones are small, slow and faint. `px` moves them when the street is moved, the near ones most. */
  const slump = (i, n) => { const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return x - Math.floor(x); };
  const FNUGG = Array.from({length: 110}, (_, i) => { const n = slump(i + 1, 1) ** 1.6; return {n, x: slump(i + 1, 2), y: slump(i + 1, 3), v: 11 + n * 21, r: .85 + n * 1.65, al: .3 + n * .55, a: 5 + slump(i + 1, 4) * 15, s: .25 + slump(i + 1, 5) * .5, p: slump(i + 1, 6) * 6.3}; });
  function sno(c, s, t) {
    const n = Math.min(FNUGG.length, Math.round(s.W * s.H / 7600)), h = s.H + 10; c.fillStyle = s.f;
    for (let i = 0; i < n; i++) {
      const q = FNUGG[i], y = (q.y * h + t * q.v / 1000) % h - 5, x = (((q.x * s.W + t * q.v / 4600 + Math.sin(t / 1000 * q.s + q.p) * q.a - (s.px || 0) * (.12 + q.n * .3)) % s.W) + s.W) % s.W;
      c.globalAlpha = q.al * s.al * Math.max(0, Math.min(1, (y + 5) / s.inn)); c.beginPath(); c.arc(x, y, q.r, 0, 7); c.fill();
    }
    c.globalAlpha = 1;
  }
  // What has settled on a roof: a soft blanket, no two alike, that hangs a little over the edge here and there. One line all the way
  // round through the middles of its corners, so there is not a sharp point on it.
  function kappe(c, x, y, w, h, fro, f) {
    const r = (i) => slump(i + 3, fro + .37), nt = Math.max(2, Math.round(w / (h * 6))), nb = Math.max(2, Math.round(w / (h * 2.1))), P = [];
    for (let i = 0; i <= nt; i++) P.push([x + w * (i + (i && i < nt ? (r(i + 60) - .5) * .5 : 0)) / nt, y - h * (i && i < nt ? .82 + .5 * r(i) : .9)]);
    P.push([x + w + h * .45, y - h * .2], [x + w + h * .1, y + h * .75]);
    for (let i = nb - 1; i > 0; i--) P.push([x + w * (i + (r(i + 90) - .5) * .5) / nb, y + h * (i % 2 ? -.02 : .28 + .75 * r(i + 120))]);
    P.push([x - h * .1, y + h * .75], [x - h * .45, y - h * .2]);
    const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], n = P.length; c.fillStyle = f; c.beginPath(); c.moveTo(...m(P[n - 1], P[0]));
    for (let i = 0; i < n; i++) c.quadraticCurveTo(P[i][0], P[i][1], ...m(P[i], P[(i + 1) % n]));
    c.closePath(); c.fill();
  }

  function tegner(lerret) {
    const c = lerret.getContext('2d'), fart = new Map();
    let d = null, sist = 0;

    const rund = (x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
    function hjul(x, y, r, vinkel, f) {
      c.save(); c.translate(x, y); c.rotate(vinkel); c.fillStyle = f;
      for (let i = 0; i < 5; i++) {
        c.rotate(2 * Math.PI / 5); c.beginPath(); c.moveTo(0, 0);
        c.bezierCurveTo(r * .5, -r * .24, r * .6, -r * .66, r * .18, -r * .78); c.bezierCurveTo(r * .02, -r * .56, -r * .02, -r * .28, 0, 0); c.fill();
      }
      c.beginPath(); c.arc(0, 0, r * .16, 0, 7); c.fill(); c.restore();
    }
    // Up to speed and down again the way a motor does, not from one picture to the next.
    function vifte(v, dt) {
      const s = fart.get(v.n) || {f: v.start ? 0 : v.fart, a: .4};
      s.f += (v.fart - s.f) * (1 - Math.exp(-dt / OPP)); if (Math.abs(v.fart - s.f) < .004) s.f = v.fart;
      s.a = (s.a + s.f * v.vei * RUNDT * dt / 1000) % (2 * Math.PI); fart.set(v.n, s);
      c.globalAlpha = v.al; hjul(v.x, v.y, v.r, s.a, d.f.blekk); c.globalAlpha = 1;
    }
    function kryssveksler(r, t) {                   // the wheel between the two: its marks travel when the air does
      const o = r.gaar ? (t / 70) % 8 : 0;
      c.save(); c.globalAlpha = r.al; rund(r.x + .8, r.y + .8, r.w - 1.6, r.h - 1.6, 4.3); c.clip(); c.strokeStyle = d.f.svak; c.lineWidth = 1.2; c.beginPath();
      for (let y = r.y - 10 + o; y < r.y + r.h + 10; y += 8) { c.moveTo(r.x, y); c.lineTo(r.x + r.w, y - 6); }
      c.stroke(); c.restore();
    }
    function vann(R, t) {                           // gaps that travel along the pipe: up the flow, round, and down the return
      const lang = R.yb - R.y0, bue = Math.PI * R.s, sum = 2 * lang + bue, n = Math.max(2, Math.round(sum / 30));
      c.fillStyle = 'rgba(255,255,255,.92)';
      for (let i = 0; i < n; i++) {
        const u = (t * (.01 + R.fart * .022) + i * sum / n) % sum;
        let x, y, v = 0;
        if (u < lang) { x = R.x + R.s; y = R.y0 + u; } else if (u < lang + bue) { v = (u - lang) / R.s; x = R.x + Math.cos(v) * R.s; y = R.yb + Math.sin(v) * R.s; } else { x = R.x - R.s; y = R.yb - (u - lang - bue); }
        if (R.hull.some(([a, b]) => y > a && y < b && (b > 1e9 || x < R.x))) continue;      // behind the pump, the valve or the boiler
        c.globalAlpha = Math.min(1, u / 8, (sum - u) / 8);
        c.save(); c.translate(x, y); c.rotate(v); c.beginPath(); c.roundRect(-1, -3, 2, 6, 1); c.fill(); c.restore();
      }
      c.globalAlpha = 1;
    }
    function flamme(q, t) {
      const h = q.gaar ? 17 + Math.sin(t / 130) * 1.4 + Math.sin(t / 57) * .8 : 16;
      c.globalAlpha = q.al; c.beginPath(); c.moveTo(q.x + .5, q.y - h); c.bezierCurveTo(q.x + 8, q.y - h * .5, q.x + 7, q.y, q.x, q.y); c.bezierCurveTo(q.x - 7, q.y, q.x - 7.5, q.y - h * .45, q.x + .5, q.y - h);
      if (q.gaar) { c.fillStyle = d.f.flamme; c.fill(); } else { c.strokeStyle = d.f.tekst; c.lineWidth = 1.25; c.stroke(); }
      c.globalAlpha = 1;
    }

    // A dashed line that runs along a path from the drawing. What stands on the pipe or in the duct is cut out afterwards.
    function linjer(t) {
      for (const s of d.linjer) {
        c.setTransform(d.D * s.m[0], d.D * s.m[1], d.D * s.m[2], d.D * s.m[3], d.D * s.m[4], d.D * s.m[5]);
        c.globalAlpha = s.al; c.strokeStyle = s.f; c.lineWidth = s.b; c.lineCap = 'round'; c.setLineDash(s.dash); c.lineDashOffset = -((t * s.fart + s.fase) % s.sum); c.stroke(s.p);
      }
      c.setTransform(d.D, 0, 0, d.D, 0, 0); c.setLineDash([]); c.globalAlpha = 1; c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000';
      for (const [x, y, w, h, r] of d.hull) { c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); }
      c.globalCompositeOperation = 'source-over';
    }
    function farge(s) {                             // one colour, or the colours from the one end of a duct to the other
      if (!s.toner) return s.f;
      const g = c.createLinearGradient(...s.toner.fra, ...s.toner.til); for (const [o, f] of s.toner.stopp) g.addColorStop(o, f); return g;
    }

    return {
      sett(ny) {
        d = {vifter: [], hjul: [], vann: [], flammer: [], linjer: [], hull: [], ...ny}; for (const s of d.linjer) { s.p = new Path2D(s.d); s.f = farge(s); s.sum = s.dash.reduce((a, b) => a + b, 0); }
        const B = Math.round(d.W * d.D), H = Math.round(d.H * d.D);
        if (lerret.width !== B || lerret.height !== H) { lerret.width = B; lerret.height = H; }
        const har = new Set(d.vifter.map((v) => v.n)); for (const n of [...fart.keys()]) if (!har.has(n)) fart.delete(n);
      },
      ramme(t) {
        if (!d) return;
        const dt = sist ? Math.min(100, t - sist) : 16; sist = t;
        c.setTransform(d.D, 0, 0, d.D, 0, 0); c.clearRect(0, 0, d.W, d.H);
        for (const v of d.vifter) vifte(v, d.stille ? 0 : dt);
        for (const r of d.hjul) kryssveksler(r, t);
        for (const R of d.vann) if (R.fart) vann(R, t);
        for (const q of d.flammer) flamme(q, t);
        if (d.linjer.length) linjer(t);
        if (d.sno) sno(c, d.sno, t);
      },
      hvil() { sist = 0; },
      gaar: () => !!d && !d.stille && (!!d.sno || d.linjer.length > 0 || d.vann.some((r) => r.fart > 0) || d.hjul.some((r) => r.gaar) || d.flammer.some((q) => q.gaar) || d.vifter.some((v) => v.fart > 0 || ((fart.get(v.n) || {f: 0}).f > .01))),
    };
  }

  /* The clock. Every picture while somebody is there, every other one when nobody has touched it for a while, and none at all
     when nothing moves or nobody can see it. */
  function klokke(be) {
    let T = null, venter = false, sett = false, annen = false, ivrig = 0, synlig = true;
    const naa = () => performance.now();
    function slag(t) {
      venter = false; if (!T || !synlig) { if (T) T.hvil(); return; }
      annen = !annen;
      if (sett || annen || t < ivrig) { sett = false; T.ramme(t); }
      if (T.gaar()) spoer(); else T.hvil();
    }
    function spoer() { if (!venter) { venter = true; be(slag); } }
    return {
      lerret(l) { T = l ? tegner(l) : null; },
      sett(d) { if (!T) return; T.sett(d); sett = true; spoer(); },
      brukt() { ivrig = naa() + 8000; },
      synlig(s) { synlig = s; if (s) { sett = true; spoer(); } },
    };
  }

  if (typeof document === 'undefined') {            // the worker: one clock for each canvas it has been handed
    const alle = new Map();
    rot.onmessage = (e) => {
      const m = e.data; if (m.lerret) { const k = klokke((f) => rot.requestAnimationFrame(f)); k.lerret(m.lerret); alle.set(m.id, k); }
      const k = alle.get(m.id); if (!k) return;
      if (m.slipp) { k.lerret(null); alle.delete(m.id); return; }
      if (m.d) k.sett(m.d); if (m.brukt) k.brukt(); if ('synlig' in m) k.synlig(m.synlig);
    };
    return;
  }

  /* The page's side of it: the same few words whether it is a worker or the page itself that draws. */
  const adresse = (document.currentScript || {}).src, alle = new Set();
  let arb = null, prov = true, nr = 0, ro = false, meldt = -1e9;
  function arbeider() {
    if (arb || !prov) return arb;
    try {
      if (!adresse || typeof Worker === 'undefined' || !HTMLCanvasElement.prototype.transferControlToOffscreen) throw new Error('');
      arb = new Worker(adresse); arb.onerror = () => { prov = false; arb = null; };
    } catch { prov = false; arb = null; }
    return arb;
  }
  /* A canvas is handed over and never comes back: give each one its own, and let it go (slipp) when it leaves the page. */
  function koble(lerret) {
    const a = arbeider(), id = ++nr; let k;
    if (a) {
      const l = lerret.transferControlToOffscreen(); a.postMessage({id, lerret: l}, [l]);
      k = {sett: (d) => a.postMessage({id, d}), brukt: () => a.postMessage({id, brukt: 1}), synlig: (s) => a.postMessage({id, synlig: s}), lerret: () => a.postMessage({id, slipp: 1})};
    } else { k = klokke((f) => setTimeout(() => requestAnimationFrame(f), 14)); k.lerret(lerret); }
    const h = {vises: true, sett: k.sett, brukt: k.brukt, naa: () => k.synlig(h.vises && !ro && !document.hidden), synlig: (s) => { h.vises = s; h.naa(); }, slipp: () => { alle.delete(h); k.lerret(null); }};
    alle.add(h); k.brukt(); return h;
  }
  for (const n of ['pointermove', 'keydown', 'wheel', 'pointerdown']) addEventListener(n, () => { const t = performance.now(); if (t - meldt < 2000) return; meldt = t; for (const h of alle) if (h.vises) h.brukt(); }, {passive: true});
  document.addEventListener('visibilitychange', () => { for (const h of alle) h.naa(); });
  // Behind a popup nothing runs.
  window.nabeLiv = {koble, tegner, sno, kappe, kaldt: (t) => Number.isFinite(t) && t < .5 && t > -55, stille: (s) => { if (ro === s) return; ro = s; for (const h of alle) h.naa(); }};
})(typeof self !== 'undefined' ? self : this);
