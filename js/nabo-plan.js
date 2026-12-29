/* NABU: floor plans. Drop in the drawing from the architect, and every room is where its number stands.
   A PDF is read as it is: the words with their places, and the drawing anew without them. A picture is read by Windows. What
   has no numbers on it is suggested the old way: the light areas inside the walls, in reading order, and said to be a guess.
   A mark is kept where it is on the sheet, so turning and cropping the drawing never moves a room.
   The editor is one node that lives outside the redraws of the panel, so a drag never makes anything flicker. */
'use strict';

const PLAN = {planer: [], aktiv: 0, rot: null, rom: [], leser: null, klipp: null, zoom: 1, angre: [], hentet: ''};

function planRom() {
  const a = BOG.svar && BOG.svar.anbefalt;
  PLAN.rom = (a && a.romliste) || [];
  return PLAN.rom;
}
const planNaa = () => PLAN.planer[PLAN.aktiv];
const planEtasjer = () => [...new Set(planRom().map(r => r.plan))];

/* ------------------------------------------------------------ the sheet */
const planImg = (src) => new Promise((ok, feil) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => feil(new Error('bilde')); i.src = src; });
const planUrl = (blob) => new Promise((ok, feil) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => feil(new Error('les')); f.readAsDataURL(blob); });

/* The sheet as something to draw with, k dots to one of its own. A hairline on an A1 sheet is nothing on a screen, so no line is thinner than one can see. */
const PLAN_IMG = new WeakMap();
async function planArkImg(ark, k) {
  const min = ark.svg ? Math.ceil(27 / k) : 0, har = PLAN_IMG.get(ark);
  if (har && har.min === min) return har.img;
  let img;
  if (ark.svg) {
    const url = URL.createObjectURL(new Blob([ark.svg.replace(/stroke-width="(\d+)"/g, (m, b) => (+b < min ? `stroke-width="${min}"` : m))], {type: 'image/svg+xml'}));
    try { img = await planImg(url); } finally { URL.revokeObjectURL(url); }
  } else img = await planImg(ark.bilde);
  PLAN_IMG.set(ark, {min, img}); return img;
}
/* A part of the sheet, turned with the clock, on white paper. */
function planLerret(img, ark, boks, snu, k) {
  const w = (boks[2] - boks[0]) * ark.w * k, h = (boks[3] - boks[1]) * ark.h * k, c = document.createElement('canvas'), paa = snu % 180 !== 0;
  c.width = Math.max(1, Math.round(paa ? h : w)); c.height = Math.max(1, Math.round(paa ? w : h));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.save();
  if (snu === 90) { g.translate(c.width, 0); g.rotate(Math.PI / 2); } else if (snu === 180) { g.translate(c.width, c.height); g.rotate(Math.PI); } else if (snu === 270) { g.translate(0, c.height); g.rotate(-Math.PI / 2); }
  const nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height; g.drawImage(img, boks[0] * nw, boks[1] * nh, (boks[2] - boks[0]) * nw, (boks[3] - boks[1]) * nh, 0, 0, w, h); g.restore();
  return c;
}
/* From a place on the sheet to the same place in the picture, and back. Both are parts of the whole, 0 to 1. */
function planTil(p, x, y) {
  const b = p.boks, u = (x - b[0]) / (b[2] - b[0]), v = (y - b[1]) / (b[3] - b[1]);
  return p.snu === 90 ? [1 - v, u] : p.snu === 180 ? [1 - u, 1 - v] : p.snu === 270 ? [v, 1 - u] : [u, v];
}
function planFra(p, x, y) {
  const b = p.boks, [u, v] = p.snu === 90 ? [y, 1 - x] : p.snu === 180 ? [1 - x, 1 - y] : p.snu === 270 ? [1 - y, x] : [x, y];
  return [b[0] + u * (b[2] - b[0]), b[1] + v * (b[3] - b[1])];
}
const planInne = (p, m) => { const [x, y] = planTil(p, m.x, m.y); return x >= 0 && x <= 1 && y >= 0 && y <= 1; };

/* The picture the page gets: cropped, turned, and without the words when they had to be read out of the picture itself. */
async function planFerdig(p) {
  const a = p.ark, langs = Math.max((p.boks[2] - p.boks[0]) * a.w, (p.boks[3] - p.boks[1]) * a.h), k = a.svg ? 3200 / langs : Math.min(1, 3600 / langs);
  const c = planLerret(await planArkImg(a, k), a, p.boks, p.snu, k);
  if (p.uten) planDekk(c, p, k);
  let d = c.toDataURL('image/png'); if (d.length > 9e6) d = c.toDataURL('image/jpeg', .9);
  Object.assign(p, {bilde: d, w: c.width, h: c.height, img: null, snuM: 0});
}
/* Paper over the words: the colour is the one that stands round them. */
function planDekk(c, p, k) {
  const g = c.getContext('2d', {willReadFrequently: true});
  for (const [x, y, l, h, v] of p.ark.ord) {
    const [lx, ly] = v ? [h * .62, l / 2 + h * .2] : [l / 2 + h * .2, h * .62], a = planTil(p, (x - lx) / p.ark.w, (y - ly) / p.ark.h), b = planTil(p, (x + lx) / p.ark.w, (y + ly) / p.ark.h);
    const x0 = Math.round(Math.min(a[0], b[0]) * c.width), y0 = Math.round(Math.min(a[1], b[1]) * c.height), w = Math.round(Math.abs(a[0] - b[0]) * c.width), hh = Math.round(Math.abs(a[1] - b[1]) * c.height);
    if (x0 < 0 || y0 < 0 || w < 2 || hh < 2 || x0 + w > c.width || y0 + hh > c.height) continue;
    const kant = [...g.getImageData(x0, y0, w, 1).data, ...g.getImageData(x0, y0 + hh - 1, w, 1).data], tell = new Map();
    for (let i = 0; i < kant.length; i += 4) { const f = `rgb(${kant[i] & 0xfc},${kant[i + 1] & 0xfc},${kant[i + 2] & 0xfc})`; tell.set(f, (tell.get(f) || 0) + 1); }
    const f = [...tell].sort((a1, b1) => b1[1] - a1[1])[0][0]; g.fillStyle = f === 'rgb(252,252,252)' ? '#fff' : f; g.fillRect(x0, y0, w, hh);
  }
}

/* ------------------------------------------------------------ reading */
async function planSend(slag, data, ark = 0) {
  const d = await (await fetch('/api/nabo/bog/plan', {method: 'POST', body: data, headers: {'Content-Type': 'application/octet-stream', 'X-Nabu': BOG.token || '', 'X-Slag': slag, 'X-Ark': String(ark)}})).json();
  if (d.error === 'laast') { bogStengSeg(); throw new Error('laast'); }
  if (d.status !== 'done') throw new Error(d.error || 'lest');
  return d;
}
/* Walls out, letters left: what is dark for longer than any letter is a line, and a number inside a box of lines is not seen for a word. */
function planUtenStreker(c, langt) {
  const g = c.getContext('2d', {willReadFrequently: true}), w = c.width, h = c.height, im = g.getImageData(0, 0, w, h), d = new Uint32Array(im.data.buffer), m = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) { const v = d[i]; m[i] = (v & 255) + ((v >> 8) & 255) + ((v >> 16) & 255) < 600 ? 1 : 0; }
  for (let y = 0; y < h; y++) for (let x = 0, s = 0; x <= w; x++) { if (x < w && m[y * w + x]) continue; if (x - s > langt) d.fill(0xffffffff, y * w + s, y * w + x); s = x + 1; }
  for (let x = 0; x < w; x++) for (let y = 0, s = 0; y <= h; y++) { if (y < h && m[y * w + x]) continue; if (y - s > langt) for (let q = s; q < y; q++) d[q * w + x] = 0xffffffff; s = y + 1; }
  g.putImageData(im, 0, 0); return c;
}
/* The words in a picture. The sheet is looked over once, as it stands and from the right, which is how drawings are written. Then every
   word that was found is cut out, laid on one board with air round it, as large as Windows likes to read, and read once more. */
async function planLesBilde(ark) {
  const RUTE = 2560, OVER = 160, langs = Math.max(ark.w, ark.h), ka = ark.svg ? 9000 / langs : 1, img = await planArkImg(ark, ka), flate = ark.svg ? planLerret(img, ark, [0, 0, 1, 1], 0, ka) : img;
  const png = (c) => new Promise(ok => planUtenStreker(c, 64).toBlob(ok, 'image/png'));
  const send = async (liste, biter) => { const hode = new TextEncoder().encode(JSON.stringify(liste)), n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, hode.length); return planSend('ruter', new Blob([n, hode, ...biter])); };
  const over = async (k, v) => {
    const W = ark.w * k, H = ark.h * k, rw = v ? H : W, rh = v ? W : H, liste = [], biter = [];
    for (let y = 0; y === 0 || y + OVER < rh; y += RUTE - OVER) for (let x = 0; x === 0 || x + OVER < rw; x += RUTE - OVER) {
      const tw = Math.min(RUTE, rw - x), th = Math.min(RUTE, rh - y), b = v === 90 ? [y, H - x - tw, y + th, H - x] : v === 270 ? [W - y - th, x, W - y, x + tw] : [x, y, x + tw, y + th]; if (tw < 40 || th < 40) continue;
      const blob = await png(planLerret(flate, ark, [b[0] / W, b[1] / H, b[2] / W, b[3] / H], v, k)); liste.push({n: blob.size, v, x, y, s: k, w: ark.w, h: ark.h}); biter.push(blob);
    }
    return send(liste, biter);
  };
  const k1 = ark.svg ? 7000 / langs : Math.max(1, Math.min(3, 4600 / langs)), [en, to] = await Promise.all([over(k1, 0), over(k1, 90)]); let ord = en.ord.concat(to.ord);
  if (!en.kan) return en;
  const tall = (l) => l.filter(o => /\d\d/.test(o[5]));
  if (tall(ord).length < 3) ord = ord.concat((await over(k1, 270)).ord);
  // Small letters are looked at once more from nearer by, the way most of the numbers stand.
  const flest = [0, 90, 270].map(v => [tall(ord.filter(o => o[4] === v)), v]).sort((a, b) => b[0].length - a[0].length)[0], hoyde = flest[0].map(o => o[3] * k1).sort((a, b) => a - b)[flest[0].length >> 1];
  const k2 = hoyde < 22 ? Math.min(k1 * 27 / hoyde, Math.sqrt(6e7 / (ark.w * ark.h))) : 0;
  if (k2 > k1 * 1.25) ord = ord.concat((await over(k2, flest[1])).ord);
  return {ord: ord.length ? planEnGang(await planBrett(ark, flate, planEnGang(ord), png, send)) : [], kan: true};
}
/* One reading for each place: the one with the most in it, and of two alike the one with a number. */
function planEnGang(ord) {
  const verdt = (o) => (/^\W*\w*\d[\w.\-\/ ]*\W*$/.test(o[5]) ? 100 : 0) + Math.min(40, o[5].length), ut = [];
  for (const o of [...ord].sort((a, b) => verdt(b) - verdt(a))) if (!ut.some(p => p[4] === o[4] && Math.abs(p[0] - o[0]) < (o[4] ? .7 * Math.max(p[3], o[3]) : (p[2] + o[2]) * .35) && Math.abs(p[1] - o[1]) < (o[4] ? (p[2] + o[2]) * .35 : .7 * Math.max(p[3], o[3])))) ut.push(o);
  return ut;
}
async function planBrett(ark, flate, ord, png, send) {
  const B = 2560, STOR = 30, ut = []; let c = null, g, x, y, celler = [];
  const les = async () => {
    if (!celler.length) return; const l = celler; celler = []; const blob = await png(c), d = await send([{n: blob.size, v: 0, x: 0, y: 0, s: 1, w: B, h: B}], [blob]);
    for (const q of l) { const o = d.ord.filter(r => r[0] > q.x && r[0] < q.x + q.w && r[1] > q.y && r[1] < q.y + q.h).sort((a, b) => a[0] - b[0]), t = o.map(r => r[5]).join(' '), ord = o.filter(r => /[\p{L}\d]{2}/u.test(r[5])), hoye = (ord.length ? ord : o).map(r => r[3]); ut.push([q.o[0], q.o[1], q.o[2], o.length ? Math.round(Math.max(...hoye) / q.k * 10) / 10 : q.o[3], q.o[4], t || q.o[5]]); }
    c = null;
  };
  for (const o of ord.slice(0, 2400)) {
    const [X, Y, l, h, v] = o, k = STOR / h, lx = l / 2 + h * 1.1, ly = h * 1.05, w = Math.round(2 * lx * k), hh = Math.round(2 * ly * k); if (w > B - 80) continue;
    if (c && x + w + 40 > B) { x = 30; y += hh + 26; } if (c && y + hh + 30 > B) await les();
    if (!c) { c = document.createElement('canvas'); c.width = c.height = B; g = c.getContext('2d', {willReadFrequently: true}); g.fillStyle = '#fff'; g.fillRect(0, 0, B, B); x = y = 30; }
    const [bx, by] = v ? [ly, lx] : [lx, ly]; g.drawImage(planLerret(flate, ark, [(X - bx) / ark.w, (Y - by) / ark.h, (X + bx) / ark.w, (Y + by) / ark.h], v, k), x, y); celler.push({o, x, y, w, h: hh, k}); x += w + 56;
  }
  await les(); return ut;
}
const planFinnAlle = (ark, rom, fil) => planFinn(ark.ord, rom, {w: ark.w, h: ark.h, fil, bilde: ark.lest === 'bilde'});

/* Light areas enclosed by walls, found on a small copy of the picture. Returns {x, y} in 0..1, in reading order. */
function planFinnRom(img) {
  const B = 900, s = Math.min(1, B / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(20, Math.round(img.naturalWidth * s)), h = Math.max(20, Math.round(img.naturalHeight * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', {willReadFrequently: true});
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const lys = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) lys[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) > 205 ? 1 : 0;
  const merk = new Int32Array(w * h).fill(-1);
  const biter = [];
  for (let start = 0; start < w * h; start++) {
    if (!lys[start] || merk[start] >= 0) continue;
    const id = biter.length, ko = [start]; merk[start] = id;
    let n = 0, sx = 0, sy = 0, kant = false;
    const piksler = [];
    while (ko.length) {
      const p = ko.pop(), x = p % w, y = (p / w) | 0;
      n++; sx += x; sy += y; piksler.push(p);
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) kant = true;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && lys[q] && merk[q] < 0) { merk[q] = id; ko.push(q); }
      }
    }
    biter.push({n, cx: sx / n, cy: sy / n, kant, piksler});
  }
  const tot = w * h;
  const rom = biter.filter(b => b.n > tot * 0.0015 && b.n < tot * 0.25 && !(b.kant && b.n > tot * 0.04));
  // the point inside the room nearest its centre (an L-shaped room has its centre in the wall)
  const pkt = rom.map(b => {
    let best = b.piksler[0], bd = 1e12;
    for (let i = 0; i < b.piksler.length; i += Math.max(1, (b.piksler.length / 400) | 0)) {
      const p = b.piksler[i], dx = (p % w) - b.cx, dy = ((p / w) | 0) - b.cy, dd = dx * dx + dy * dy;
      if (dd < bd) { bd = dd; best = p; }
    }
    return {x: ((best % w) + 0.5) / w, y: (((best / w) | 0) + 0.5) / h};
  });
  const bånd = 0.07;
  pkt.sort((a, b) => Math.abs(a.y - b.y) < bånd ? a.x - b.x : a.y - b.y);
  // bands: a row of rooms is taken left to right even when the centres differ a little in height
  const ut = []; let rad = [];
  for (const p of pkt) {
    if (rad.length && Math.abs(p.y - rad[0].y) > bånd) { ut.push(...rad.sort((a, b) => a.x - b.x)); rad = []; }
    rad.push(p);
  }
  ut.push(...rad.sort((a, b) => a.x - b.x));
  return ut;
}

/* What of the sheet is the plan: the part with the rooms in it, out to the white round the walls. The frame and the title block stay outside. */
async function planUtsnitt(p, funn) {
  const m = [...funn.sted.values()]; if (m.length < 3) return [0, 0, 1, 1];
  const alle = funn.boks, mine = [Math.min(...m.map(q => q[0])), Math.min(...m.map(q => q[1])), Math.max(...m.map(q => q[0])), Math.max(...m.map(q => q[1]))];
  const helt = mine[2] - mine[0] > .5 * (alle[2] - alle[0]) && mine[3] - mine[1] > .5 * (alle[3] - alle[1]), b = helt ? [...alle] : [...mine];
  for (const [i, min] of [[0, .16], [1, .16]]) if (b[i + 2] - b[i] < min) { const midt = (b[i] + b[i + 2]) / 2; b[i] = midt - min / 2; b[i + 2] = midt + min / 2; }
  const k = 900 / Math.max(p.ark.w, p.ark.h), c = planLerret(await planArkImg(p.ark, k), p.ark, [0, 0, 1, 1], 0, k), w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data;
  const moerk = (x, y) => { const i = (y * w + x) * 4; return d[i] + d[i + 1] + d[i + 2] < 660; };
  const px = [Math.round(b[0] * w), Math.round(b[1] * h), Math.round(b[2] * w), Math.round(b[3] * h)], luft = Math.round(.012 * Math.max(w, h));
  const tom = (loddrett, q) => { const fra = Math.max(0, (loddrett ? px[1] : px[0]) - luft), til = Math.min((loddrett ? h : w) - 1, (loddrett ? px[3] : px[2]) + luft); let n = 0; for (let i = fra; i <= til; i++) if (loddrett ? moerk(q, i) : moerk(i, q)) n++; return n <= (til - fra) * .004; };
  const ramme = (loddrett, q) => { const n = loddrett ? h : w; let m = 0; for (let i = 0; i < n; i++) if (loddrett ? moerk(q, i) : moerk(i, q)) m++; return m > .72 * n; };          // the frame of the sheet goes nearly all the way
  const mur = (loddrett, q) => { const fra = loddrett ? px[1] : px[0], til = loddrett ? px[3] : px[2]; let n = 0; for (let i = fra; i <= til; i++) if (loddrett ? moerk(q, i) : moerk(i, q)) n++; return n / Math.max(1, til - fra); };
  const ut = [0, 1, 2, 3].map((s) => {                                  // each side goes out past the last wall, to where there is nothing drawn, but not off into the garden
    const loddrett = s % 2 === 0, retn = s < 2 ? -1 : 1, N = loddrett ? w : h, bredt = loddrett ? px[2] - px[0] : px[3] - px[1], maks = Math.min(.22 * N, Math.max(.3 * bredt, .05 * N, funn.nabo * k * 1.4)), inni = (q) => Math.max(0, Math.min(N, q)); let blank = 0, sist = 0, vegg = 0, mest = .3;
    for (let i = 1; i <= maks; i++) {
      const q = px[s] + retn * i; if (q <= 0 || q >= N - 1 || ramme(loddrett, q)) return inni(q - retn * 2);
      if (tom(loddrett, q)) { if (++blank >= 8 && sist) return inni(px[s] + retn * (sist + luft)); } else { blank = 0; sist = i; const m = mur(loddrett, q); if (m >= mest) { mest = m; vegg = i; } }
    }
    return inni(px[s] + retn * Math.round(vegg ? vegg + luft : sist && blank ? sist + luft : Math.min(maks, .055 * N)));
  });
  return [ut[0] / w, ut[1] / h, ut[2] / w, ut[3] / h];
}

/* Where the rooms of the floor go: at their numbers. Without a number on the whole sheet, a guess. */
async function planForeslaa(p, funn) {
  const alle = planRom(), mine = alle.filter(r => r.plan === p.plan); funn = funn === undefined ? planFinnAlle(p.ark, mine, '') : funn;
  const andre = PLAN.planer.filter(q => q !== p), opptatt = new Set(andre.flatMap(q => q.mark.filter(m => m.plassert && (m.sikker || q.plan === m.plan)).map(m => m.id)));
  p.lest = funn ? funn.antall : 0; p.gjettet = 0;
  if (funn) {
    const steg = .04 * (p.boks[2] - p.boks[0]);
    p.mark = mine.map(r => { const s = funn.sted.get(r.id), f = funn.felles.get(r.id) || [0, 0]; return s && !opptatt.has(r.id) ? {id: r.id, plan: r.plan, x: s[0] + f[0] * steg, y: s[1] + f[1] * steg * p.ark.w / p.ark.h, sikker: !funn.tvil.has(r.id), plassert: true} : {id: r.id, plan: r.plan, x: 0, y: 0, sikker: false, plassert: false}; });
    for (const [id, s] of funn.andre) if (!opptatt.has(id)) p.mark.push({id, plan: alle.find(r => r.id === id).plan, x: s[0], y: s[1], sikker: true, plassert: true});
    return;
  }
  const pkt = p.ark.lest ? [] : planFinnRom(p.img || (p.img = await planImg(p.bilde))); p.gjettet = pkt.length; let i = 0;
  p.mark = mine.map(r => { const q = opptatt.has(r.id) ? null : pkt[i++], s = q && planFra(p, q.x, q.y); return {id: r.id, plan: r.plan, x: s ? s[0] : 0, y: s ? s[1] : 0, sikker: false, plassert: !!s}; });
}
/* A room that stands on the drawing of its own floor is not needed on another one as well. */
function planRydd(ny) {
  for (const q of PLAN.planer) if (q !== ny) q.mark = q.mark.filter(m => !(m.plassert && m.plan !== q.plan && ny.plan === m.plan && ny.mark.some(x => x.id === m.id && x.plassert)));
}
const planGjett = (fil) => { const et = planEtasjer(), m = /(?:plan|etasje|etg|floor|level)[ ._-]*0*(\w{1,3})|(?:^|[^\d])0*(\d{1,2})[. _-]*(?:etg|etasje)/i.exec(fil), n = m && (m[1] || m[2]), brukt = new Set(PLAN.planer.map(q => q.plan)); return et.find(x => x === n) || et.find(x => !brukt.has(x)) || et[0] || '1'; };

async function planTaInn(ark, fil, funn) {
  const p = {id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, fil, plan: funn ? funn.plan : planGjett(fil), ark, snu: 0, boks: [0, 0, 1, 1], uten: ark.lest === 'bilde', mark: [], lest: 0, gjettet: 0, nytt: true};
  p.navn = 'Plan_' + p.plan;
  if (funn) {
    p.boks = await planUtsnitt(p, funn); const w = (p.boks[2] - p.boks[0]) * ark.w, h = (p.boks[3] - p.boks[1]) * ark.h;
    if (funn.vei && h > w * 1.15) p.snu = funn.vei;                     // a long house drawn standing, with the words lying down: turned so that they are upright, it fills a screen
  }
  await planFerdig(p);
  // The same floor once more, a newer drawing: it takes the place of the old one.
  const gml = funn && PLAN.planer.find(q => q.plan === p.plan && q.mark.filter(m => m.plassert).length && q.mark.filter(m => m.plassert && funn.sted.has(m.id)).length >= .8 * q.mark.filter(m => m.plassert).length), i = PLAN.planer.indexOf(gml);
  if (gml) { PLAN.planer.splice(i, 1); p.navn = gml.navn; planGlem(gml); }
  await planForeslaa(p, funn || null);
  if (gml) { PLAN.planer.splice(i, 0, p); planRydd(p); PLAN.aktiv = i; PLAN.zoom = 1; planHusk(p, true); PLAN.byttet = {ny: p, gml}; return funn.navn; }
  PLAN.planer.push(p); planRydd(p); PLAN.aktiv = PLAN.planer.length - 1; PLAN.zoom = 1; planHusk(p, true);
  return funn ? funn.navn : new Map();
}
/* What the architect calls the rooms, for those the plant has no name for. It is what the room list and the room pages say. */
function planNavn(navn) {
  const uten = planRom().filter(r => !r.navn && navn.get(r.id) && !(BOG.valg.romnavn || {})[r.id]); if (!uten.length) return 0;
  const for_ = structuredClone(BOG.valg.romnavn || {}); BOG.valg.romnavn = Object.assign({}, for_, Object.fromEntries(uten.map(r => [r.id, navn.get(r.id)]))); bogLagreValg(); PLAN.vist = '';
  toast(T(`${uten.length} rom har fått navnet som står på tegningen`, `${uten.length} ${uten.length === 1 ? 'room has' : 'rooms have'} got the name that stands on the drawing`), false, {gjor: () => { BOG.valg.romnavn = for_; bogLagreValg(); PLAN.vist = ''; }});
  return uten.length;
}

const PLAN_FEIL = {stor: ['er for stor', 'is too large'], kryptert: ['er låst med passord', 'is locked with a password'], tom: ['har ingenting tegnet på seg', 'has nothing drawn on it'], pdf: ['er ikke en PDF', 'is not a PDF'], bilde: ['lar seg ikke åpne', 'can not be opened']};
async function planLeggTil(filer) {
  if (PLAN.leser || !filer.length) return;
  const navn = new Map(); let nye = 0, uten = 0;
  const si = (o) => { PLAN.leser = Object.assign({}, PLAN.leser, o); planTegn(); };
  try {
    for (const f of filer) {
      const pdf = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
      if (!pdf && !/^image\//.test(f.type)) { toast(T(`${f.name} er verken PDF eller bilde`, `${f.name} is neither a PDF nor a picture`), true); continue; }
      try {
        si({fil: f.name, ark: 0, av: 0, bilde: false, naa: Date.now()});
        const ta = async (ark, funn) => { for (const [k, v] of await planTaInn(ark, f.name, funn)) navn.set(k, v); nye++; };
        const lesSom = async (ark) => { if (ark.lest) return; si({bilde: true}); const d = await planLesBilde(ark); PLAN.kanLese = d.kan; if (d.ord.length) { ark.ord = d.ord; ark.lest = d.ord.some(o => /\d\d/.test(o[5])) ? 'bilde' : ''; } };
        if (!pdf) {
          let b = await planUrl(f), i = await planImg(b);
          if (!/^data:image\/(png|jpeg)/.test(b)) { const c = planLerret(i, {w: i.naturalWidth || 2400, h: i.naturalHeight || 1600}, [0, 0, 1, 1], 0, Math.max(1, Math.min(4, 3200 / Math.max(i.naturalWidth || 2400, i.naturalHeight || 1600)))); b = c.toDataURL('image/png'); i = await planImg(b); }
          const ark = {bilde: b, w: i.naturalWidth, h: i.naturalHeight, ord: [], lest: ''}; await lesSom(ark); await ta(ark, planFinnAlle(ark, planRom(), f.name)); continue;
        }
        const ark = []; let av = 1;
        for (let nr = 0; nr < av; nr++) {
          const d = await planSend('pdf', f, nr); av = d.sider || 1; si({ark: nr + 1, av});
          ark.push({...(d.svg ? {svg: d.svg} : {bilde: 'data:image/png;base64,' + d.bilde}), w: d.w, h: d.h, ord: d.ord, lest: d.lest});
          const a = ark[nr]; if (!a.svg && !a.w) { const i = await planImg(a.bilde); a.w = i.naturalWidth; a.h = i.naturalHeight; }
        }
        let funn = ark.map(a => (a.lest ? planFinnAlle(a, planRom(), f.name) : null));
        if (!funn.some(Boolean)) for (const [i, a] of ark.entries()) if (!a.lest && i < 6) { await lesSom(a); funn[i] = a.lest ? planFinnAlle(a, planRom(), f.name) : null; }
        if (funn.some(Boolean)) { for (const [i, a] of ark.entries()) if (funn[i]) await ta(a, funn[i]); else uten++; } else await ta(ark[0], null);
      } catch (e) {
        if (e.message === 'laast') return;
        const o = PLAN_FEIL[e.message] || ['lar seg ikke lese', 'can not be read']; toast(`${f.name} ${T(...o)}`, true);
      }
    }
  } finally { PLAN.leser = null; planTegn(true); bogTegnFaner(); }
  const b = PLAN.byttet; PLAN.byttet = null;
  if (b) { planNavn(navn); toast(T(`${planTittel(b.ny)} er byttet ut med den nye tegningen`, `${planTittel(b.ny)} is replaced by the new drawing`), false, {gjor: () => { const i = PLAN.planer.indexOf(b.ny); if (i < 0) return; PLAN.planer.splice(i, 1, b.gml); planGlem(b.ny); planHusk(b.gml, true); planTegn(true); }}); bogForhand(naboResultatVist()); }
  else if (nye) { if (!planNavn(navn) && uten) toast(T(`${uten} ark hadde ingen rom fra dette anlegget`, `${uten} ${uten === 1 ? 'sheet' : 'sheets'} had no rooms of this plant`)); bogForhand(naboResultatVist()); }
}

/* ------------------------------------------------------------ kept until next time */
/* Marks and choices in one box, the drawings in another: only the drawings of the plant that is open are taken out. */
let PLAN_DB = null;
const planDb = () => PLAN_DB || (PLAN_DB = new Promise((ok, feil) => { const r = indexedDB.open('nabe-nabu', 1); r.onupgradeneeded = () => { r.result.createObjectStore('plan', {keyPath: 'id'}); r.result.createObjectStore('ark', {keyPath: 'id'}); }; r.onsuccess = () => ok(r.result); r.onerror = () => feil(r.error); }));
const planBoks = async (navn, skriv, gjor) => { const db = await planDb(); return new Promise((ok, feil) => { const t = db.transaction(navn, skriv ? 'readwrite' : 'readonly'), s = gjor(...[].concat(navn).map(n => t.objectStore(n))); t.oncomplete = () => ok(s && s.result); t.onerror = t.onabort = () => feil(t.error); }); };
const planPakk = async (s) => new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).blob(), planUt = async (b) => new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).text();
const PLAN_VENT = new Map();
function planHusk(p, ark) {
  clearTimeout(PLAN_VENT.get(p.id));
  PLAN_VENT.set(p.id, setTimeout(async () => {
    try {
      const {ark: a, bilde, img, nytt, ...rest} = p, nr = PLAN.planer.indexOf(p); if (nr < 0) return;
      if (ark) { const pk = a.svg ? await planPakk(a.svg) : null; await planBoks('ark', true, s => s.put({id: p.id, w: a.w, h: a.h, ord: a.ord, lest: a.lest, svg: pk, bilde: a.svg ? null : a.bilde})); }
      await planBoks('plan', true, s => s.put({...rest, nr, enheter: ANL.aktiv, brukt: Date.now()}));
    } catch { /* no room, or no database: the plans last as long as the window */ }
  }, ark ? 30 : 350));
}
const planGlem = (p) => { clearTimeout(PLAN_VENT.get(p.id)); planBoks(['plan', 'ark'], true, (a, b) => { a.delete(p.id); b.delete(p.id); }).catch(() => {}); };
/* The plans of this plant from the last time. A plant is known by its controllers, like the other choices. */
async function planHent(navn) {
  const nokkel = ANL.aktiv.join('|'); if (PLAN.hentet === nokkel) return;
  PLAN.hentet = nokkel;
  try {
    const alle = await planBoks('plan', false, s => s.getAll()), mine = alle.filter(x => (x.enheter || []).some(n => navn.includes(n)) && !PLAN.planer.some(p => p.id === x.id)).sort((a, b) => a.nr - b.nr), ut = [];
    for (const x of mine) {
      const a = await planBoks('ark', false, s => s.get(x.id)); if (!a) continue;
      const p = Object.assign(x, {ark: {w: a.w, h: a.h, ord: a.ord, lest: a.lest, ...(a.svg ? {svg: await planUt(a.svg)} : {bilde: a.bilde})}}); await planFerdig(p); ut.push(p);
    }
    if (PLAN.hentet === nokkel && ut.length) { PLAN.planer.unshift(...ut); planTegn(true); bogTegnFaner(); }
    for (const x of alle.sort((a, b) => b.brukt - a.brukt).slice(80)) planGlem(x);
  } catch { /* nothing kept */ }
}

/* ------------------------------------------------------------ the editor */
const planKort = (m) => { const r = PLAN.rom.find(x => x.id === m.id); return r ? r.nr : ''; };
const planTittel = (p) => (p.navn === 'Plan_' + p.plan ? T('Plan ', 'Floor ') + p.plan : p.navn.replace(/_/g, ' '));
function planHtml() {
  const rom = planRom();
  if (!rom.length) {
    return `<div class="nabo-bog-tom"><b>${T('Ingen rom funnet', 'No rooms found')}</b>
      <p>${T('Planbildene plasserer rommene fra romlista. NABU fant ingen rom i punktene, så her er det ingenting å plassere ennå.', 'Floor plans place the rooms from the room list. NABU found no rooms among the points, so there is nothing to place yet.')}</p></div>`;
  }
  const p = planNaa(), l = PLAN.leser;
  const ny = (tekst, klasse = '') => `<label class="btn plan-ny${klasse}" tabindex="0" role="button">${tekst}<input type="file" accept="application/pdf,.pdf,image/*" multiple hidden data-planfil="1"></label>`;
  if (l) {
    return `<div class="plan-tom"><div class="nabo-tom stor plan-leser">${NS_TEGNER}<b>${l.bilde ? T('Leser tallene i bildet', 'Reading the numbers in the picture') : T('Leser tegningen', 'Reading the drawing')}</b>
      <p>${esc(l.fil)}${l.av > 1 ? T(`, ark ${Math.min(l.ark + 1, l.av)} av ${l.av}`, `, sheet ${Math.min(l.ark + 1, l.av)} of ${l.av}`) : ''}</p><small>${T('Arkitekten har tegnet hver eneste dørvrider.', 'The architect has drawn every single door handle.')}</small></div></div>`;
  }
  if (!p) {
    return `<div class="plan-tom"><div class="nabo-tom stor">${NABU_SVG}<b>${T('Slipp plantegningene her', 'Drop the floor plans here')}</b>
      <p>${T(`NABU leser romnumrene på dem og setter de ${rom.length} rommene der de hører til.`, `NABU reads the room numbers on them and puts the ${rom.length} rooms where they belong.`)}</p>
      <div class="nabo-tom-valg">${ny(T('Velg filer', 'Choose files'), ' primary')}</div><small>${T('PDF fra arkitekten, eller bilder. Ta gjerne alle etasjene på én gang.', 'PDF from the architect, or pictures. All the floors at once is fine.')}</small></div></div>`;
  }
  const faner = PLAN.planer.map((q, i) => `<button type="button" role="tab" aria-selected="${i === PLAN.aktiv}" class="${i === PLAN.aktiv ? 'sel' : ''}" data-planfane="${i}" title="${T('Dobbeltklikk for å gi nytt navn', 'Double-click to rename')}">${esc(planTittel(q))}</button>`).join('');
  const etasje = `<select class="field" data-planetasje="1" aria-label="${T('Hvilken etasje', 'Which floor')}">${planEtasjer().map(x => `<option value="${esc(x)}"${x === p.plan ? ' selected' : ''}>${esc(T('Rommene på plan ', 'The rooms on floor ') + x)}</option>`).join('')}</select>`;
  const topp = `<div class="plan-linje"><div class="faner" role="tablist">${faner}</div>${etasje}<button type="button" class="btn" data-planfjern="1">${T('Fjern', 'Remove')}</button>${ny(T('Legg til', 'Add'))}</div>`;
  if (PLAN.klipp) {
    return `${topp}<div class="plan-flate"><div class="plan-scene klipper" data-planscene="1"></div></div>
      <div class="plan-fot"><p>${T('Dra en ramme rundt det som skal være med.', 'Drag a frame round what is to be in the picture.')}</p><span class="plan-knapper"><button type="button" class="btn" data-planhelt="1">${T('Ta med hele arket', 'Take the whole sheet')}</button><button type="button" class="btn" data-planavbryt="1">${T('Avbryt', 'Cancel')}</button></span></div>`;
  }
  const andre = new Set(PLAN.planer.filter(q => q !== p).flatMap(q => q.mark.filter(m => m.plassert).map(m => m.id))), uplassert = p.mark.filter(m => !m.plassert && planKort(m) && !andre.has(m.id)), utenfor = p.mark.filter(m => m.plassert && planKort(m) && !planInne(p, m)).length;
  const knapp = (d, o, tips) => `<button type="button" class="btn" data-${d}="1" title="${tips}">${o}</button>`;
  return `${topp}<div class="plan-flate"><div class="plan-scene" data-planscene="1"></div></div>
    <div class="plan-fot"><p>${esc(planSier(p, uplassert.length, utenfor))}<span class="plan-naer" hidden> ${T('Dobbeltklikk der du vil se nærmere.', 'Double-click where you want a closer look.')}</span></p><span class="plan-knapper">${p.lest && planUsikre(p).length > 1 ? knapp('planstemmer', T('Alle stemmer', 'All are right'), T('De stiplede rommene står riktig', 'The dashed rooms are in the right place')) : ''}${knapp('planforeslaa', T('Plasser på nytt', 'Place again'), T('Setter rommene tilbake der NABU fant dem', 'Puts the rooms back where NABU found them'))}
      ${p.ark.lest === 'bilde' ? `<button type="button" class="btn" data-planuten="1" aria-pressed="${!p.uten}">${T('Vis teksten', 'Show the words')}</button>` : ''}${knapp('plansnu', T('Snu', 'Turn'), T('En kvart omgang med klokka', 'A quarter turn with the clock'))}${knapp('planklipp', T('Klipp', 'Crop'), T('Velg hvilken del av arket som skal være med', 'Choose which part of the sheet to take'))}</span>
      ${uplassert.length ? `<div class="plan-uplassert"><b>${T('Dra dem inn', 'Drag them in')}</b>${uplassert.map(m => `<button type="button" data-planplasser="${esc(m.id)}"${planHvem(m) ? ` title="${esc(planHvem(m))}"` : ''}>${esc(planKort(m))}${planTo(m) ? ` <small>${esc(planTo(m))}</small>` : ''}</button>`).join('')}</div>` : ''}</div>`;
}
/* What came of it, in one sentence, and what is left to do. */
const planUsikre = (p) => p.mark.filter(m => m.plassert && !m.sikker && planKort(m));
function planSier(p, igjen, utenfor) {
  const n = p.mark.filter(m => m.plassert && planKort(m)).length, g = planUsikre(p).length, gt = g ? ' ' + (g === 1 ? T('Ett av dem er gjettet og stiplet. Klikk på det hvis det stemmer.', 'One of them is a guess with a dashed edge. Click it if it is right.') : T(`${g} av dem er gjettet og stiplet. Klikk på dem som stemmer.`, `${g} of them are guesses with a dashed edge. Click those that are right.`)) : '', u = utenfor ? ' ' + T(`${utenfor} rom står utenfor utsnittet og kommer ikke med.`, `${utenfor} ${utenfor === 1 ? 'room is' : 'rooms are'} outside the cropped part and not included.`) : '';
  if (p.lest && !n) return T(`Rommene på plan ${p.plan} står på en av de andre tegningene.`, `The rooms on floor ${p.plan} are on one of the other drawings.`);
  if (p.lest) return (n === 1 ? T('Ett rom står der nummeret står på tegningen.', 'One room is where its number stands on the drawing.') : igjen ? T(`${n} rom står der numrene deres står på tegningen.`, `${n} rooms are where their numbers stand on the drawing.`) : T(`Alle de ${n} rommene står der numrene deres står på tegningen.`, `All ${n} rooms are where their numbers stand on the drawing.`)) + gt + (igjen ? ' ' + T(`${igjen} fant NABU ikke.`, `NABU did not find ${igjen}.`) : '') + u;
  if (p.ark.lest) return T(`Ingen av numrene på tegningen er rom på plan ${p.plan}. Velg en annen etasje, eller dra rommene inn selv.`, `None of the numbers on the drawing are rooms on floor ${p.plan}. Choose another floor, or drag the rooms in yourself.`);
  return (PLAN.kanLese === false ? T('Denne PC-en har ikke tekstlesing, så numrene i bildet er ikke lest.', 'This PC has no text reading, so the numbers in the picture have not been read.') : T('Det står ingen romnumre på tegningen.', 'There are no room numbers on the drawing.')) + ' ' + (p.gjettet ? T('Rommene er lagt i leserekkefølge på gjetning, så dra det som står feil.', 'The rooms are laid in reading order as a guess, so drag what is wrong.') : T('Dra rommene inn der de hører til.', 'Drag the rooms in where they belong.')) + u;
}
const planTo = (m) => { const r = PLAN.rom.find(x => x.id === m.id); return r && r.hus && PLAN.rom.some(x => x !== r && x.nr === r.nr) ? T(`i ${r.hus}`, `in ${r.hus}`) : ''; };          // the same number in two buildings
const planHvem = (m) => { const r = PLAN.rom.find(x => x.id === m.id); return r ? [planTo(m), (BOG.valg.romnavn || {})[r.id] || r.navn].filter(Boolean).join(', ') : ''; };

function planMerkePaa(p, m, i) {
  const b = document.createElement('button'), [x, y] = planTil(p, m.x, m.y), hvem = planHvem(m), nr = planKort(m);
  b.type = 'button'; b.className = 'plan-mark' + (m.sikker ? ' sikker' : ''); b.dataset.rom = m.id; b.textContent = nr;
  b.title = [hvem, m.sikker ? '' : T('Gjettet. Klikk hvis det stemmer, eller dra det dit det hører til.', 'A guess. Click if it is right, or drag it to where it belongs.')].filter(Boolean).join('\n');
  b.style.left = `${x * 100}%`; b.style.top = `${y * 100}%`; b.style.setProperty('--n', i);
  b.setAttribute('aria-label', T(`Rom ${nr}${hvem ? ', ' + hvem : ''}${m.sikker ? '' : ', gjettet, Enter hvis det stemmer'}. Flytt med piltastene.`, `Room ${nr}${hvem ? ', ' + hvem : ''}${m.sikker ? '' : ', a guess, Enter if it is right'}. Move with the arrow keys.`));
  return b;
}
function planScene(el) {
  const p = planNaa();
  if (!p || !el) return;
  el.replaceChildren();
  if (PLAN.klipp) { el.append(PLAN.klipp.lerret, PLAN.klipp.ramme); planMaal(); return; }
  const bilde = document.createElement('img');
  bilde.src = p.bilde; bilde.alt = planTittel(p); bilde.draggable = false;
  el.append(bilde, ...p.mark.filter(m => m.plassert && planKort(m) && planInne(p, m)).map((m, i) => planMerkePaa(p, m, i)));
  el.classList.toggle('nytt', !!p.nytt); p.nytt = false; planMaal();
}
/* As large as there is room for, times how far one has gone in. */
function planMaal() {
  const fl = PLAN.rot && PLAN.rot.querySelector('.plan-flate'), sc = fl && fl.firstElementChild, p = planNaa(); if (!sc || !p || !fl.clientWidth) return;
  const [w, h] = PLAN.klipp ? [PLAN.klipp.lerret.width, PLAN.klipp.lerret.height] : [p.w, p.h], b = Math.round(Math.max(120, Math.min(fl.clientWidth - 44, (fl.clientHeight - 44) * w / h)) * (PLAN.klipp ? 1 : PLAN.zoom));
  sc.style.width = `${b}px`;
  // Where it is crowded a mark is only a spot, and opens up with its number when one comes nearer.
  const mk = [...sc.querySelectorAll('.plan-mark')].map(k => ({k, x: parseFloat(k.style.left) * b / 100, y: parseFloat(k.style.top) * b * h / w / 100, l: k.textContent.length * 4.1 + 11})); let smaa = 0;
  for (const a of mk) { const trangt = mk.some(o => o !== a && Math.abs(o.x - a.x) < a.l + o.l && Math.abs(o.y - a.y) < 27); a.k.classList.toggle('liten', trangt); if (trangt) smaa++; }
  sc.classList.toggle('flere', smaa > 2); const tips = PLAN.rot.querySelector('.plan-naer'); if (tips) tips.hidden = !(smaa > 2 && PLAN.zoom < 1.05);
}
/* Nearer or further away, with the place under the hand standing still. */
function planZoom(til, e, mykt) {
  const fl = PLAN.rot.querySelector('.plan-flate'), sc = fl && fl.firstElementChild; if (!sc || PLAN.klipp) return;
  til = Math.min(8, Math.max(1, til)); const r = sc.getBoundingClientRect(), u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height, fra = PLAN.zoom, t0 = performance.now(), tid = mykt && !bevegelseAv() ? 260 : 0;
  const steg = (naa) => {
    const t = tid ? Math.min(1, (naa - t0) / tid) : 1, m = 1 - (1 - t) ** 3; PLAN.zoom = fra * (til / fra) ** m; planMaal();
    const q = sc.getBoundingClientRect(); fl.scrollLeft += q.left + u * q.width - e.clientX; fl.scrollTop += q.top + v * q.height - e.clientY; if (t < 1) requestAnimationFrame(steg);
  };
  if (tid) requestAnimationFrame(steg); else steg(t0);
}

const planFokusSti = (el) => { const a = [...el.attributes].find(x => /^data-(plan|rom)/.test(x.name)); return a ? `[${a.name}="${CSS.escape(a.value)}"]` : el.matches('.plan-ny') ? '.plan-ny' : null; };
function planTegn(helt) {
  if (!PLAN.rot) {
    const r = PLAN.rot = document.createElement('div');
    r.className = 'plan-rot';
    r.addEventListener('click', planKlikk); r.addEventListener('change', planEndre); r.addEventListener('pointerdown', planDra); r.addEventListener('keydown', planTast); r.addEventListener('dblclick', planDobbelt);
    r.addEventListener('wheel', (e) => { if (e.ctrlKey && e.target.closest('.plan-flate')) { e.preventDefault(); planZoom(PLAN.zoom * Math.exp(-e.deltaY * .0016), e); } }, {passive: false});
    r.addEventListener('dragover', (e) => { e.preventDefault(); r.classList.add('over'); });
    r.addEventListener('dragleave', (e) => { if (!r.contains(e.relatedTarget)) r.classList.remove('over'); });
    r.addEventListener('drop', (e) => { e.preventDefault(); r.classList.remove('over'); planLeggTil([...e.dataTransfer.files]); });
    new ResizeObserver(planMaal).observe(r);
  }
  const html = planHtml();
  if (PLAN.leser && PLAN.rot.querySelector('.plan-leser')) { PLAN.rot._html = html; settRolig(PLAN.rot, html); return PLAN.rot; }
  if (helt || PLAN.rot._html !== html) {
    const fl = PLAN.rot.querySelector('.plan-flate'), rull = fl && PLAN.zoom > 1 ? [fl.scrollLeft, fl.scrollTop] : null;
    const holdt = PLAN.rot.contains(document.activeElement) ? planFokusSti(document.activeElement) : null;
    PLAN.rot._html = html;
    PLAN.rot.innerHTML = html;
    planScene(PLAN.rot.querySelector('[data-planscene]'));
    if (rull) PLAN.rot.querySelector('.plan-flate')?.scrollTo(...rull);
    if (holdt) (PLAN.rot.querySelector(holdt) || PLAN.rot.querySelector('.plan-knapper button'))?.focus({preventScroll: true});          // the page is new, the hand is where it was
  }
  return PLAN.rot;
}

function planBilder(filer) {
  const l = planTilFil(); PLAN.vist = planMerke();
  for (const p of l) { const t = /^data:image\/(\w+)/.exec(p.bilde), n = `Planbilder/${p.navn.replace(/[^\wæøåÆØÅ-]/g, '_')}.${{jpeg: 'jpg', svg: 'svg'}[t && t[1]] || (t && t[1]) || 'png'}`; filer[n] = p.bilde; filer['maal:' + n] = [p.w, p.h]; }
}
/* What the pages were last made from: a plan that was moved, turned or added since is a reason to make them again. */
const planMerke = () => JSON.stringify(PLAN.planer.map(p => [p.id, p.plan, p.navn, p.snu, p.boks, p.uten, p.mark.filter(m => m.plassert).map(m => [m.id, m.x, m.y])]));
const planEndret = () => (PLAN.vist || '[]') !== planMerke();

/* One step back at a time, for everything done by hand on this page. */
function planForAngre() { const p = planNaa(); if (p) { PLAN.angre.push({id: p.id, mark: structuredClone(p.mark), plan: p.plan, navn: p.navn, snu: p.snu, boks: p.boks, uten: p.uten, lest: p.lest, gjettet: p.gjettet}); if (PLAN.angre.length > 60) PLAN.angre.shift(); } }
async function planAngre() {
  while (PLAN.angre.length) {
    const f = PLAN.angre.pop(), i = PLAN.planer.findIndex(q => q.id === f.id); if (i < 0) continue;
    const p = PLAN.planer[i], nytt = p.snu !== f.snu || p.uten !== f.uten || p.boks.some((x, j) => x !== f.boks[j]); Object.assign(p, f); PLAN.aktiv = i; PLAN.klipp = null;
    if (nytt) await planFerdig(p); planHusk(p); planTegn(true); return true;
  }
  return false;
}
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && PLAN.klipp && BOG.fane === 'plan' && bogOppe()) { e.preventDefault(); e.stopPropagation(); PLAN.klipp = null; planTegn(true); } }, true);
window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && BOG.fane === 'plan' && bogOppe() && !TOAST_VEI && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '') && PLAN.angre.length) { e.preventDefault(); planAngre(); } });

async function planKlikk(e) {
  const sikre = e.target.closest('[data-planstemmer]') ? planUsikre(planNaa()) : !e.detail && e.target.closest('.plan-mark:not(.sikker)') ? planNaa().mark.filter(m => m.id === e.target.closest('.plan-mark').dataset.rom) : [];
  if (sikre.length) { planForAngre(); for (const m of sikre) m.sikker = true; planHusk(planNaa()); planTegn(); return; }
  const f = e.target.closest('[data-planfane]'), p = planNaa(), har = (n) => e.target.closest(`[data-${n}]`);
  if (f) { if (+f.dataset.planfane !== PLAN.aktiv) { PLAN.aktiv = +f.dataset.planfane; PLAN.zoom = 1; PLAN.klipp = null; planTegn(true); } return; }
  if (har('planforeslaa')) { planForAngre(); await planForeslaa(p); planRydd(p); planHusk(p); planTegn(true); return; }
  if (har('planfjern')) {
    const i = PLAN.aktiv; PLAN.planer.splice(i, 1); PLAN.aktiv = Math.max(0, i - 1); PLAN.klipp = null; PLAN.zoom = 1; planGlem(p); planTegn(true); bogTegnFaner();
    toast(T(`${planTittel(p)} er fjernet`, `${planTittel(p)} is removed`), false, {gjor: () => { PLAN.planer.splice(i, 0, p); PLAN.aktiv = i; planHusk(p, true); planTegn(true); bogTegnFaner(); }}); return;
  }
  if (har('plansnu')) { planForAngre(); planSnu(p); return; }
  if (har('planuten')) { planForAngre(); p.uten = !p.uten; await planFerdig(p); planHusk(p); planTegn(true); return; }
  if (har('planklipp')) { planKlippAapne(p); return; }
  if (har('planavbryt')) { PLAN.klipp = null; planTegn(true); return; }
  if (har('planhelt')) { planKlippTil(p, [0, 0, 1, 1]); return; }
  const pl = har('planplasser');
  if (pl) { const m = p.mark.find(x => x.id === pl.dataset.planplasser); if (m) { planForAngre(); m.plassert = true; [m.x, m.y] = planFra(p, .5, .5); planHusk(p); planTegn(true); [...PLAN.rot.querySelectorAll('.plan-mark')].find(k => k.dataset.rom === m.id)?.focus(); } }
}
/* The paper is turned under the hand, and lies there turned. */
async function planSnu(p) {
  const sc = PLAN.rot.querySelector('.plan-scene'), r = sc && sc.getBoundingClientRect(), fl = sc && sc.parentElement; p.snu = (p.snu + 90) % 360; PLAN.zoom = 1;
  const klar = planFerdig(p);
  if (sc && !bevegelseAv()) { sc.classList.add('snur'); const k = Math.min((fl.clientWidth - 44) / r.height, (fl.clientHeight - 44) / r.width); try { await sc.animate([{transform: 'none'}, {transform: `rotate(90deg) scale(${k})`}], {duration: 420, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards'}).finished; } catch { /* gone */ } }
  await klar; planHusk(p); planTegn(true);
}
async function planKlippAapne(p) {
  const a = p.ark, k = Math.min(2200 / Math.max(a.w, a.h), a.svg ? 9 : 1), lerret = planLerret(await planArkImg(a, k), a, [0, 0, 1, 1], p.snu, k), ramme = document.createElement('i'), hel = {snu: p.snu, boks: [0, 0, 1, 1]};
  const [x0, y0] = planTil(hel, p.boks[0], p.boks[1]), [x1, y1] = planTil(hel, p.boks[2], p.boks[3]);
  ramme.className = 'plan-ramme'; PLAN.klipp = {lerret, ramme, hel}; planRamme(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)); planTegn(true);
}
const planRamme = (a, b, c, d) => Object.assign(PLAN.klipp.ramme.style, {left: `${a * 100}%`, top: `${b * 100}%`, width: `${(c - a) * 100}%`, height: `${(d - b) * 100}%`});
/* What was inside the frame grows to fill the page. */
async function planKlippTil(p, boks) {
  const fra = PLAN.klipp && PLAN.klipp.ramme.getBoundingClientRect(); planForAngre(); p.boks = boks; await planFerdig(p); PLAN.klipp = null; PLAN.zoom = 1; planHusk(p); planTegn(true);
  const sc = PLAN.rot.querySelector('.plan-scene'), r = sc.getBoundingClientRect();
  if (fra && fra.width && r.width && !bevegelseAv()) sc.animate([{transform: `translate(${fra.left + fra.width / 2 - r.left - r.width / 2}px,${fra.top + fra.height / 2 - r.top - r.height / 2}px) scale(${fra.width / r.width},${fra.height / r.height})`}, {transform: 'none'}], {duration: 420, easing: 'cubic-bezier(.22,1,.36,1)'});
}
async function planEndre(e) {
  if (e.target.dataset.planfil) { const l = [...e.target.files]; e.target.value = ''; planLeggTil(l); return; }
  if (e.target.dataset.planetasje) {
    const p = planNaa(); planForAngre(); if (p.navn === 'Plan_' + p.plan) p.navn = 'Plan_' + e.target.value; p.plan = e.target.value;
    await planForeslaa(p); planRydd(p); planHusk(p); planTegn(true);
  }
}
function planDobbelt(e) {
  const f = e.target.closest('[data-planfane]');
  if (f) { planDoep(f, PLAN.planer[+f.dataset.planfane]); return; }
  if (e.target.closest('.plan-flate') && !e.target.closest('.plan-mark') && !PLAN.klipp) planZoom(PLAN.zoom > 1.05 ? 1 : 2.6, e, true);
}
/* The name is the heading of the page and the name of its file. */
function planDoep(f, p) {
  const i = document.createElement('input'); i.className = 'plan-navn'; i.value = planTittel(p); i.maxLength = 40; i.setAttribute('aria-label', T('Navnet på planen', 'The name of the plan')); i.style.width = `${Math.max(7, i.value.length + 2)}ch`; f.replaceWith(i); i.focus(); i.select();
  let ferdig = false;
  const slutt = (ta) => { if (ferdig) return; ferdig = true; const n = i.value.trim().replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '_'); if (ta && n && n !== p.navn) { planForAngre(); p.navn = n; planHusk(p); } planTegn(true); };
  i.addEventListener('blur', () => slutt(true)); i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') slutt(true); else if (e.key === 'Escape') slutt(false); });
}

/* A marker follows the pointer by changing its own position only. Nothing else is drawn again until it is let go. */
function planDra(e) {
  const mk = e.target.closest('.plan-mark'), brikke = e.target.closest('[data-planplasser]'), p = planNaa(), sc = e.target.closest('.plan-scene'), fl = e.target.closest('.plan-flate');
  if (e.button) return;
  if (PLAN.klipp) { if (sc) planKlippDra(e, sc, p); return; }
  if (mk) { const m = p.mark.find(x => x.id === mk.dataset.rom); if (m) { e.preventDefault(); mk.focus({preventScroll: true}); planForAngre(); planFoelg(mk, m, e.pointerId); } return; }
  if (!brikke) {                                             // gone in close: the paper itself is what is moved
    if (!fl || PLAN.zoom <= 1.01) return;
    e.preventDefault(); const x0 = e.clientX + fl.scrollLeft, y0 = e.clientY + fl.scrollTop, dra = (v) => fl.scrollTo(x0 - v.clientX, y0 - v.clientY), av = () => { fl.classList.remove('drar'); window.removeEventListener('pointermove', dra); window.removeEventListener('pointerup', av); };
    fl.classList.add('drar'); window.addEventListener('pointermove', dra); window.addEventListener('pointerup', av); return;
  }
  // A room that has no place yet is dragged from the line under the drawing straight to where it is.
  const m = p.mark.find(x => x.id === brikke.dataset.planplasser), x0 = e.clientX, y0 = e.clientY; if (!m) return;
  const av = () => { window.removeEventListener('pointermove', dra); window.removeEventListener('pointerup', av); };
  const dra = (v) => {
    if (Math.hypot(v.clientX - x0, v.clientY - y0) < 5) return;
    av(); planForAngre(); m.plassert = true; [m.x, m.y] = planFra(p, .5, .98); planTegn(true);
    const ny = [...PLAN.rot.querySelectorAll('.plan-mark')].find(k => k.dataset.rom === m.id); if (ny) planFoelg(ny, m, v.pointerId, v);
  };
  window.addEventListener('pointermove', dra); window.addEventListener('pointerup', av);
}
/* Let go on the drawing, and that is where the room is. Let go below it, and it is back among those without a place. */
function planFoelg(mk, m, id, naa) {
  const scene = mk.parentElement, p = planNaa(); let flyttet = !!naa, ute = false;
  mk.setPointerCapture(id);
  mk.classList.add('dras');
  const flytt = (ev) => {
    const r = scene.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height; flyttet = true;
    ute = !!document.elementsFromPoint(ev.clientX, ev.clientY).find(q => q.classList.contains('plan-fot')); mk.classList.toggle('ute', ute);
    const q = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]; [m.x, m.y] = planFra(p, ...q); mk.style.left = `${q[0] * 100}%`; mk.style.top = `${q[1] * 100}%`;
  };
  const slipp = () => {
    mk.removeEventListener('pointermove', flytt); mk.removeEventListener('pointerup', slipp); mk.removeEventListener('pointercancel', slipp);
    mk.classList.remove('dras'); if (!flyttet) { if (m.sikker) PLAN.angre.pop(); else { m.sikker = true; planHusk(p); planTegn(); } return; }          // a click on a guess says that it is right
    if (ute) { m.plassert = m.sikker = false; planHusk(p); planTegn(true); return; }
    if (!m.sikker) { m.sikker = true; mk.classList.add('sikker'); mk.title = planHvem(m); }
    planHusk(p); planTegn();
  };
  mk.addEventListener('pointermove', flytt); mk.addEventListener('pointerup', slipp); mk.addEventListener('pointercancel', slipp);
  if (naa) flytt(naa);
}
function planKlippDra(e, sc, p) {
  e.preventDefault(); const kl = PLAN.klipp, r = sc.getBoundingClientRect(), del = (v) => [Math.min(1, Math.max(0, (v.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (v.clientY - r.top) / r.height))], a = del(e); let b = a;
  const dra = (v) => { b = del(v); planRamme(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])); };
  const slipp = () => {
    window.removeEventListener('pointermove', dra); window.removeEventListener('pointerup', slipp); if (PLAN.klipp !== kl) return;
    if (Math.abs(a[0] - b[0]) * r.width < 24 || Math.abs(a[1] - b[1]) * r.height < 24) { const [x0, y0] = planTil(kl.hel, p.boks[0], p.boks[1]), [x1, y1] = planTil(kl.hel, p.boks[2], p.boks[3]); planRamme(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)); return; }
    const q = planFra(kl.hel, ...a), s = planFra(kl.hel, ...b); planKlippTil(p, [Math.min(q[0], s[0]), Math.min(q[1], s[1]), Math.max(q[0], s[0]), Math.max(q[1], s[1])]);
  };
  window.addEventListener('pointermove', dra); window.addEventListener('pointerup', slipp);
}
function planTast(e) {
  const f = e.target.closest('[data-planfane]'); if (f && e.key === 'F2') { e.preventDefault(); planDoep(f, PLAN.planer[+f.dataset.planfane]); return; }
  const mk = e.target.closest('.plan-mark'), p = planNaa(), bort = e.key === 'Delete' || e.key === 'Backspace';
  if (!mk || !(bort || /^Arrow/.test(e.key))) return;
  e.preventDefault(); e.stopPropagation();
  const m = p.mark.find(x => x.id === mk.dataset.rom); if (!m) return;
  if (!e.repeat) planForAngre();
  if (bort) { m.plassert = m.sikker = false; planHusk(p); planTegn(true); return; }
  const t = e.shiftKey ? 0.02 : 0.005, [x, y] = planTil(p, m.x, m.y), q = [Math.min(1, Math.max(0, x + (e.key === 'ArrowLeft' ? -t : e.key === 'ArrowRight' ? t : 0))), Math.min(1, Math.max(0, y + (e.key === 'ArrowUp' ? -t : e.key === 'ArrowDown' ? t : 0)))];
  [m.x, m.y] = planFra(p, ...q); m.sikker = true; mk.classList.add('sikker'); mk.style.left = `${q[0] * 100}%`; mk.style.top = `${q[1] * 100}%`; planHusk(p);
}

/* What goes to the file maker: only the plans that have something placed. */
function planTilFil(lett) {
  const brukt = {};                                        // two buildings with a first floor: Plan_1 and Plan_1_2
  const navn = (p) => { brukt[p.navn] = (brukt[p.navn] || 0) + 1; return brukt[p.navn] > 1 ? `${p.navn}_${brukt[p.navn]}` : p.navn; };
  planRom();
  // For the preview the picture stays here: only its kind goes along, and the page gets the picture back from planBilder.
  return PLAN.planer.map(p => ({plan: p.plan, navn: navn(p), w: p.w, h: p.h, bilde: lett ? p.bilde.slice(0, p.bilde.indexOf(',') + 1) + 'AAAA' : p.bilde,
    markorer: p.mark.filter(m => m.plassert && planInne(p, m)).map(m => { const [x, y] = planTil(p, m.x, m.y); return {rom: m.id, x, y, ...(m.sikker ? {} : {gjettet: true})}; })})).filter(p => p.markorer.length);
}
