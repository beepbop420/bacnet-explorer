/* NABE - the drawing of a system.

   The same house as on the page of the plant, closer up. An air handling unit stands on the roof: the sky is where its air comes
   from, and the building under it is where the air and the water go. A circuit is a pair of pipes from the plant room up to what
   it warms, and the window it ends in is lit while it runs.

   What moves is what moves in the plant. The air runs through the unit at the speed of its fan, in the colour of its temperature,
   so one can see it being warmed on its way. The recovery wheel turns, the pump that stands still stands still.

   Where things sit on the pipes follows the trade: from the main and up come the valve, the pump, the meter and the sensor of the
   flow; a return valve sits below the bypass and a meter in the return. What the points can not tell (two ways or three) is a
   choice, and it is said to be one.

   This file only draws. What the parts are and where in the air they belong is worked out in nabe-skjema.js. */
'use strict';

(function tegning() {
  const klem = (a, x, b) => Math.max(a, Math.min(b, x));
  const farge = (t) => (window.nabeBygget ? window.nabeBygget.farge(t) : 'rgb(158,160,164)');
  const tall = (p) => (p && typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null);
  const f1 = (n) => Math.round(n * 10) / 10;
  const maaler = document.createElement('canvas').getContext('2d'), HUSK = new Map();
  function bredde(t, px, vekt = 400) { if (!t) return 0; const k = `${px}|${vekt}|${t}`; let b = HUSK.get(k); if (b === undefined) { if (HUSK.size > 4000) HUSK.clear(); maaler.font = `${vekt} ${px}px "NABE Tall","Lexend","Segoe UI",sans-serif`; HUSK.set(k, b = maaler.measureText(t).width); } return b; }
  function kutt(t, maks, px, vekt) { t = String(t || ''); if (bredde(t, px, vekt) <= maks) return t; while (t.length > 2 && bredde(t + '…', px, vekt) > maks) t = t.slice(0, -1); return t.trimEnd() + '…'; }
  const tx = (x, y, t, kl, anker = 'middle') => (t === '' || t === undefined || t === null ? '' : `<text x="${f1(x)}" y="${f1(y)}" class="${kl}" text-anchor="${anker}">${esc(t)}</text>`);

  /* ------------------------------------------------------------ the parts */
  const BLAD = 'M0-1C5-2.8 6.2-7.2 1.6-8.4.2-6-.2-3 0 0z', BJELLE = 'M8 1.1a1 1 0 0 1 1 1v.4c1.9.4 3.2 2.1 3.2 4v2.4l1.5 2.2v.9H2.3v-.9l1.5-2.2V6.5c0-1.9 1.3-3.6 3.2-4v-.4a1 1 0 0 1 1-1zM6.2 13.4h3.6a1.8 1.8 0 0 1-3.6 0z';
  // How fast something goes, 0 to 1: from its output when it has one, and a good half when it is only on.
  function fart(k, H) { if (!k) return 0; const p = tall(k.pkt.paadrag), u = k.pkt.paadrag && (k.pkt.paadrag.unit_symbol || ''); if (p !== null && (u === '%' || p <= 100)) return p > .5 ? klem(.12, p / 100, 1) : 0; return H.iDrift(k) ? .6 : 0; }
  const vifte = (x, y, r, f) => `<g transform="translate(${f1(x)} ${f1(y)})"><circle class="tg-maskin" r="${r}"/><g class="tg-hjul${f ? ' gaar' : ''}"${f ? ` style="--tid:${(2.5 - f * 1.9).toFixed(2)}s"` : ''}><circle r="${r - 3}" fill="none"/>${[0, 72, 144, 216, 288].map((v) => `<path class="tg-fyll" d="${BLAD}" transform="rotate(${v}) scale(${f1(r / 10.6)})"/>`).join('')}<circle class="tg-fyll" r="${f1(r * .16)}"/></g></g>`;
  // The arrow is filled while it runs, and points the way the water goes.
  const pumpe = (x, y, r, f, ned) => `<g transform="translate(${f1(x)} ${f1(y)})${ned ? ' rotate(180)' : ''}"><circle class="tg-maskin" r="${r}"/><path class="${f ? 'tg-fyll' : 'tg-tynn'}" d="M0 ${f1(-r * .72)}L${f1(r * .64)} ${f1(r * .42)}H${f1(-r * .64)}z"/></g>`;
  const ventil2 = (x, y, apen) => `<path class="${apen ? 'tg-fyll' : 'tg-maskin'} tg-kant" d="M${f1(x - 9)} ${f1(y - 12)}h18L${f1(x - 9)} ${f1(y + 12)}h18z"/>`;
  const ventil3 = (x, y, apen, side) => ventil2(x, y, apen) + `<path class="tg-maskin tg-kant" d="M${f1(x)} ${f1(y)}l${12 * side} -8v16z"/>`;
  function spjeld(x, y, h, pos) { const v = (1 - klem(0, pos, 1)) * 78, n = 3, d = h / n; return `<g class="tg-spjeld"><path class="tg-kant" d="M${x - 11} ${y - h / 2}h22M${x - 11} ${y + h / 2}h22"/>${Array.from({length: n}, (_, i) => `<g class="tg-blad" style="transform:translate(${x}px,${f1(y - h / 2 + d * (i + .5))}px) rotate(${f1(v)}deg)"><path class="tg-strek" d="M-10 0h20"/><circle class="tg-fyll" r="1.900"/></g>`).join('')}</g>`; }
  // It has a frame of its own, so the air is seen to go through it and not over it.
  const filter = (x, y, h) => `<rect class="tg-maskin svak" x="${x - 14}" y="${y - h / 2 - 2}" width="28" height="${h + 4}" rx="6"/><path class="tg-strek" d="M${x - 9} ${y - h / 2}${[1, 2, 3, 4, 5, 6].map((i) => `L${x + (i % 2 ? 9 : -9)} ${f1(y - h / 2 + h * i / 6)}`).join('')}"/>`;
  function spole(x, y, h, kald, paa) { const c = kald ? farge(6) : farge(58); return `<g class="tg-spole${paa ? ' paa' : ''}" style="--f:${c}"><rect class="tg-maskin" x="${x - 25}" y="${y - h / 2}" width="50" height="${h}" rx="9"/><path d="M${x - 15} ${y + h / 2 - 2}V${y - h / 2 + 13}a5 5 0 0 1 10 0V${y + h / 2 - 13}a5 5 0 0 0 10 0V${y - h / 2 + 13}a5 5 0 0 1 10 0V${y + h / 2 - 2}"/></g>`; }

  /* The name of a part and its number, the name first. A hand and a bell stand beside the name of the one they are about. */
  function merk(H, k, x, y, o = {}) {
    const p = o.p === undefined ? k.pkt.pv || k.pkt.paadrag : o.p, navn = kutt(o.navn || H.merke(k), o.maks || 92, 12), v = o.v !== undefined ? o.v : p ? H.verdi(p) : '', sp = o.uten ? '' : k.pkt.sp ? `${T('mål', 'target')} ${H.verdi(k.pkt.sp)}` : '', a = o.anker || 'middle';
    const n = [navn, v, sp].filter(Boolean).length, topp = o.opp ? y - (n - 1) * 16 - 7 : y + 13, t = k.art === 'temp' ? tall(p) : null, bn = bredde(navn, 12), bv = bredde(v, 15, 600);
    const xt = (b) => (a === 'middle' ? x - b / 2 : a === 'end' ? x - b : x);
    let s = '', m = xt(bn) + bn + 5; if (a === 'end') m = xt(bn) - 19;
    if (H.iHaand(k)) { s += `<g class="tg-haand" transform="translate(${f1(m)} ${f1(topp - 11)})"><rect width="14" height="14" rx="4.500"/><text x="7" y="10.800" text-anchor="middle">H</text></g>`; m += a === 'end' ? -18 : 18; }
    if (H.iAlarm(k)) s += `<path class="tg-bjelle" transform="translate(${f1(m)} ${f1(topp - 11.5)}) scale(.9)" d="${BJELLE}"/>`;
    return `${tx(x, topp, navn, 'tg-navn', a)}${s}${v ? `${t !== null ? `<rect class="tg-temp" x="${f1(xt(bv) - 8)}" y="${f1(topp + 5)}" width="3" height="13" rx="1.500" style="fill:${farge(t)}"/>` : ''}${tx(x, topp + 17, v, 'tg-v', a)}` : ''}${sp ? tx(x, topp + (v ? 32 : 16), sp, 'tg-sp', a) : ''}`;
  }
  const behov = (H, k, v) => Math.max(bredde(kutt(H.merke(k), 92, 12), 12) + (H.iHaand(k) || H.iAlarm(k) ? 38 : 0), bredde(v === undefined ? H.verdi(k.pkt.pv || k.pkt.paadrag) : v, 15, 600) + 12, k.pkt.sp ? bredde(`${T('mål', 'target')} ${H.verdi(k.pkt.sp)}`, 11.5) : 0) + 13;
  const felt = (x, y, b, h) => `<rect class="tg-felt" x="${f1(x)}" y="${f1(y)}" width="${f1(b)}" height="${f1(h)}" rx="12"/>`;

  // The evening behind it, and the hills. `y` is where the roof or the ground is.
  function himmel(W, y, seed) {
    const aas = (h, a, b, p) => { let d = `M-4 ${y + 2}`; for (let x = -4; x <= W + 30; x += 28) d += `L${x} ${f1(y - h * (.5 + .27 * Math.sin(x * a + p) + .2 * Math.sin(x * b + p * 2.1)))}`; return d + `L${W + 32} ${y + 2}z`; };
    return `<rect class="tg-himmel" x="-4" y="-4" width="${W + 8}" height="${y + 8}" fill="url(#tgHimmel)"/><path class="tg-as1" d="${aas(150, .0046, .0101, seed)}"/><path class="tg-as2" d="${aas(80, .0068, .0163, seed + 2)}"/>`;
  }
  const defs = (inni = '') => `<defs><linearGradient id="tgHimmel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="tg-h0"/><stop offset=".6" class="tg-h1"/><stop offset="1" class="tg-h2"/></linearGradient>${inni}</defs>`;

  /* ------------------------------------------------------------ the air handling unit */
  /* D: the parts in the order the air meets them. SL and SR are the supply before and after the recovery, EL and ER the extract
     the same way, all from left to right. */
  function aggregat(D, H, W0) {
    const {SL, EL, SR, ER, gj} = D, X0 = 66, X1 = 156, KH = 48, R = 32, yA = 156, yK0 = 66;
    // A unit that only blows out, or only in, has one deck.
    const harT = SL.length + SR.length > 0 || !!gj, harA = EL.length + ER.length > 0 || !!gj, yT = harA ? 286 : 166, yK1 = harT ? yT + 86 : yA + 56, yR = yK1 + 14;
    const verdien = (it) => { const k = it.k; if (it.typ === 'sensor') return H.verdi(k.pkt.pv) || (k.pkt.alarm.length ? (H.iAlarm(k) ? T('alarm', 'alarm') : 'ok') : ''); const p = k.pkt.paadrag || (it.typ === 'filter' ? k.pkt.pv : null) || (it.typ === 'spjeld' ? k.pkt.start || k.pkt.drift : null) || (it.typ === 'rotor' ? k.pkt.pv || k.pkt.drift || k.pkt.start : null); return p ? H.verdi(p) : k.pkt.alarm.length ? (H.iAlarm(k) ? T('alarm', 'alarm') : 'ok') : ''; };
    for (const l of [SL, EL, SR, ER]) for (const it of l) { it.v_ = verdien(it); it.b = Math.max({rotor: 72, varmebatteri: 72, kjolebatteri: 72, spjeld: 48, filter: 44}[it.typ] || 42, behov(H, it.k, it.v_)); }
    // Two coils beside each other need room between them for what hangs on the pipes under the roof.
    const medVann = SR.concat(SL).filter((it) => it.v && H.harV(it.v)); if (medVann.length > 1) for (const it of medVann) it.b = Math.max(it.b, 156);
    const sum = (l) => l.reduce((a, it) => a + it.b, 0), v = Math.max(sum(SL), sum(EL), 90), h = Math.max(sum(SR), sum(ER), 90), g = gj ? 122 : 26, min = X0 + 16 + v + g + h + 16 + X1, W = Math.max(W0, min), eks = W - min, vb = v + eks * v / (v + h), hb = h + eks * h / (v + h);
    const xK0 = X0, xV = xK0 + 16, xG = xV + vb + g / 2, xH = xG + g / 2, xK1 = xH + hb + 16, xS = xK1 + 46, xE = xK1 + 110;
    const plasser = (l, x, b) => { const lu = (b - sum(l)) / Math.max(1, l.length); let c = x; for (const it of l) { it.x = Math.round(c + (it.b + lu) / 2); it.bb = it.b + lu; c += it.b + lu; } };
    plasser(SL, xV, vb); plasser(EL, xV, vb); plasser(SR, xH, hb); plasser(ER, xH, hb);
    const spoler = medVann, dyp = spoler.length ? 208 : 124, HH = yR + dyp;

    // What the air is at along the way. Where nothing measures it the colour is that of what is not known.
    const temp = (l, stas) => { const alle = l.filter((q) => q.k.art === 'temp' && D.st.get(q.k) === stas && tall(q.k.pkt.pv) !== null), it = alle.find((q) => q.k.kode && /°|c$/i.test(q.k.pkt.pv.unit_symbol || '°')) || alle[0]; return it ? tall(it.k.pkt.pv) : null; };
    const tU = temp(SL, 'inntak'), tE = temp(SR, 'etter'), tT = temp(SR, 'tilluft'), tA = temp(ER, 'avtrekk'), tX = temp(EL, 'avkast'), bat = SR.find((it) => it.typ === 'varmebatteri' || it.typ === 'kjolebatteri');
    const stopp = (l) => l.map(([x, t]) => `<stop offset="${f1(klem(0, (x - 20) / (xE - 20), 1) * 1000) / 1000}" stop-color="${farge(t === null ? NaN : t)}"/>`).join(''), etter = tE !== null ? tE : tT;
    const grad = `<linearGradient id="tgTil" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="${f1(xE)}" y2="0">${stopp([[20, tU], [gj ? xG - 24 : (bat ? bat.x - 18 : xV), tU], [gj ? xG + 24 : (bat ? bat.x - 17 : xV + 1), etter], ...(bat && gj ? [[bat.x - 18, etter], [bat.x + 18, tT]] : [[xK1, tT]]), [xE, tT]])}</linearGradient>
      <linearGradient id="tgAvt" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="${f1(xE)}" y2="0">${stopp([[20, tX], [gj ? xG - 24 : xV, tX], [gj ? xG + 24 : xV + 1, tA], [xE, tA]])}</linearGradient>
      <linearGradient id="tgHjul" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${farge(tA === null ? 22 : tA)}"/><stop offset="1" stop-color="${farge(etter === null ? 14 : etter)}"/></linearGradient><clipPath id="tgHjulK"><rect x="${f1(xG - 25)}" y="${yA - 40}" width="50" height="${yT - yA + 80}" rx="16"/></clipPath>`;
    const yRom = yR + 40, xU = 10, til = (o) => `M${xU} ${yT + o}H${f1(xS - R)}A${R - o} ${R - o} 0 0 1 ${f1(xS - o)} ${yT + R}V${yRom}`, fra = (o) => `M${f1(xE - o)} ${yRom}V${yA + R}A${R - o} ${R - o} 0 0 0 ${f1(xE - R)} ${yA + o}H${xU}`;
    const fT = Math.max(0, ...SR.filter((it) => it.typ === 'rotor').map((it) => fart(it.k, H))), fA = Math.max(0, ...EL.concat(ER).filter((it) => it.typ === 'rotor').map((it) => fart(it.k, H)));
    const luft = (vei, id, f) => `<path class="tg-kanal ytre" d="${vei(0)}"/><path class="tg-kanal" d="${vei(0)}"/><path class="tg-tone${f ? ' gaar' : ''}" d="${vei(0)}" stroke="url(#${id})"/>${f ? [[-13, 0], [0, .42], [13, .71]].map(([o, s]) => `<path class="tg-luft" d="${vei(o)}" stroke="url(#${id})" style="--tid:${(3.2 - f * 2.2).toFixed(2)}s;animation-delay:-${(s * (3.2 - f * 2.2)).toFixed(2)}s"/>`).join('') : ''}`;

    let d = defs(grad) + himmel(W, yR, 1.3);
    // The building under the roof, with the rooms the unit serves behind the lit window.
    d += `<rect class="tg-hus" x="-4" y="${yR}" width="${W + 8}" height="${dyp + 8}"/>`;
    const opptatt = [...spoler.map((it) => [it.x - 150, it.x + 170]), [xS - 40, W + 10]]; for (let x = 34; x < W - 60; x += 86) if (!opptatt.some(([a, b]) => x + 52 > a && x < b)) d += `<rect class="tg-rute" x="${x}" y="${yR + 40}" width="50" height="38" rx="7"/>${dyp > 150 ? `<rect class="tg-rute" x="${x}" y="${yR + 102}" width="50" height="38" rx="7"/>` : ''}`;
    d += `<rect class="tg-kasse" x="${xK0}" y="${yK0}" width="${f1(xK1 - xK0)}" height="${yK1 - yK0}" rx="20"/><rect class="tg-tak" x="${xK0 + 16}" y="${yK0 - 3}" width="${f1(xK1 - xK0 - 32)}" height="4" rx="2"/>${[xK0 + 40, xK1 - 64].map((x) => `<rect class="tg-fot" x="${f1(x)}" y="${yK1}" width="24" height="${yR - yK1}"/>`).join('')}`;
    d += (harA ? luft(fra, 'tgAvt', fA) : '') + (harT ? luft(til, 'tgTil', fT) : '');
    let tx0 = -4; for (const x of [harT ? xS : null, harA ? xE : null].filter((q) => q !== null)) { d += `<rect class="tg-tak" x="${f1(tx0)}" y="${yR - 3}" width="${f1(x - 26 - tx0)}" height="5"/>`; tx0 = x + 26; } d += `<rect class="tg-tak" x="${f1(tx0)}" y="${yR - 3}" width="${f1(W - tx0 + 4)}" height="5"/>`;
    const rom = D.rom || 0, xW = (xS + xE) / 2; d += `<path class="tg-kant" d="${harT ? `M${f1(xS - 24)} ${yRom}h48` : ''}${harA ? `M${f1(xE - 24)} ${yRom}h48` : ''}"/><rect class="tg-rute${fT || fA ? ' lys' : ''}" x="${f1(xW - 58)}" y="${yRom + 14}" width="116" height="58" rx="10"/>${tx(xW, yRom + 48, rom ? `${rom} ${rom === 1 ? T('rom', 'room') : T('rom', 'rooms')}` : T('Bygget', 'The building'), fT || fA ? 'tg-v paalys' : 'tg-v')}`;
    if (harT) d += tx(8, yT - 32, T('Uteluft', 'Outdoor'), 'tg-sted', 'start') + tx(xK1 + 8, yT - 32, T('Tilluft', 'Supply'), 'tg-sted', 'start');
    if (harA) d += tx(8, yA - 32, T('Avkast', 'Exhaust'), 'tg-sted', 'start') + tx(xK1 + 8, yA - 32, T('Avtrekk', 'Extract'), 'tg-sted', 'start');
    d += `<path class="tg-rist" d="${harT ? `M${xU} ${yT - 22}v44` : ''}${harA ? `M${xU} ${yA - 22}v44` : ''}"/>`;

    /* The water side of a coil, down through the roof. From the plant and up: the valve, the bypass, the pump. */
    const vann = (it) => {
      const w = it.v, x = it.x, xt = x - 15, xr = x + 15, kald = it.t === 'kjol', y0 = yT + 27, y1 = HH + 4, tR = w.retur ? tall(w.retur.pkt.pv) : null, cT = farge(kald ? 7 : tR !== null ? Math.max(tR + 14, 45) : 58), cR = farge(tR !== null ? tR : kald ? 13 : 38), fP = w.pumpe ? fart(w.pumpe, H) : 0, aapen = w.ventil ? (tall(w.ventil.pkt.paadrag || w.ventil.pkt.pv) || 0) > .5 : true, gaar = fP > 0 || (!w.pumpe && aapen), pSide = w.pumpe && H.retningAv(w.pumpe) === 'retur' ? 'r' : 't', vSide = w.ventil && H.retningAv(w.ventil) === 'tur' ? 't' : 'r', yP = yR + 78, yB = yR + 126, yV = yR + 160, bland = !!(w.pumpe && w.ventil), tre = bland && D.ventil === '3';
      const yVe = tre ? yB : yV, vx = vSide === 't' ? xt : xr; let o = `<g class="tg-vannkrets"><path class="tg-ror" d="M${xt} ${y1}V${y0}" style="--f:${cT}"/><path class="tg-ror" d="M${xr} ${y0}V${y1}" style="--f:${cR}"/>${bland ? `<path class="tg-ror tynn" d="M${xr} ${yB}H${xt}" style="--f:${cR}"/>${tre ? '' : `<path class="tg-kant" d="M${x - 5} ${yB - 5}v10M${x + 5} ${yB - 5}v10"/>`}` : ''}${gaar ? `<path class="tg-vann" d="M${xt} ${bland && !aapen ? yB : y1}V${y0}" style="--tid:${(1.9 - fP).toFixed(2)}s"/><path class="tg-vann" d="M${xr} ${y0}V${bland && !aapen ? yB : y1}" style="--tid:${(1.9 - fP).toFixed(2)}s"/>` : ''}</g>`;
      if (w.retur) o += H.gruppe(w.retur, 'foler', `${felt(xr + 8, yR + 14, 118, 40)}<path class="tg-kant" d="M${xr} ${yR + 28}h12"/>${merk(H, w.retur, xr + 26, yR + 12, {anker: 'start', maks: 100})}`);
      if (w.frost) o += H.gruppe(w.frost, 'foler', `${felt(xt - 112, yR + 14, 104, 40)}<path class="tg-kant" d="M${xt} ${yR + 28}h-12"/>${merk(H, w.frost, xt - 18, yR + 12, {anker: 'end', v: H.iAlarm(w.frost) ? T('alarm', 'alarm') : 'ok', navn: T('Frost', 'Frost'), uten: true})}`);
      if (w.pumpe) { const px = pSide === 't' ? xt : xr, a = pSide === 't' ? 'end' : 'start', p = w.pumpe.pkt.paadrag || w.pumpe.pkt.start || w.pumpe.pkt.drift; o += H.gruppe(w.pumpe, 'rotor', `${felt(pSide === 't' ? px - 130 : px - 18, yP - 22, 148, 44)}${pumpe(px, yP, 14, fP, pSide === 'r')}${merk(H, w.pumpe, pSide === 't' ? px - 24 : px + 24, yP - 19, {anker: a, p, navn: H.merke(w.pumpe) === w.pumpe.eier ? T('Pumpe', 'Pump') : undefined})}`); }
      if (w.ventil) { const a = vSide === 't' ? 'end' : 'start'; o += H.gruppe(w.ventil, 'ventil', `${felt(vSide === 't' ? vx - 130 : vx - 16, yVe - 22, 146, 44)}${tre ? ventil3(vx, yVe, aapen, vSide === 't' ? 1 : -1) : ventil2(vx, yVe, aapen)}${merk(H, w.ventil, vSide === 't' ? vx - 22 : vx + 22, yVe - 19, {anker: a, p: w.ventil.pkt.paadrag || w.ventil.pkt.pv})}`); }
      return o;
    };
    const del = (it, y, ned) => {
      const k = it.k, x = it.x, b = it.bb - 6, x0 = x - b / 2, medVann = it.v && H.harV(it.v), p = k.pkt.paadrag;
      const kropp = it.typ === 'rotor' ? vifte(x, y, 27, fart(k, H)) : it.typ === 'spjeld' ? spjeld(x, y, KH, p && tall(p) !== null ? tall(p) / 100 : H.iDrift(k) ? 1 : 0) : it.typ === 'filter' ? filter(x, y, KH - 4) : it.typ === 'varmebatteri' || it.typ === 'kjolebatteri' ? spole(x, y, KH + 8, it.typ === 'kjolebatteri', p ? tall(p) > .5 : medVann && it.v.ventil ? (tall(it.v.ventil.pkt.paadrag || it.v.ventil.pkt.pv) || 0) > .5 : H.iDrift(k)) : `<path class="tg-stilk" d="M${x} ${ned ? y + KH / 2 : y - KH / 2}v${ned ? -15 : 15}"/><circle class="tg-prikk" cx="${x}" cy="${ned ? y + KH / 2 - 17 : y - KH / 2 + 17}" r="3.200"/>`;
      // A coil with water under it has its name in the space between the two decks, where there are no pipes.
      const opp = !ned || medVann, yy = opp ? y - KH / 2 - (it.typ === 'rotor' ? 6 : 2) : y + KH / 2 + (it.typ === 'rotor' ? 6 : 2);
      return H.gruppe(k, it.typ === 'sensor' ? 'foler' : it.typ, `${felt(x0, opp ? y - 88 : y - 28, b, 116)}${kropp}${merk(H, k, x, yy, {opp, v: it.v_, maks: b - (H.iHaand(k) || H.iAlarm(k) ? 36 : 4), uten: it.typ !== 'sensor'})}`);
    };
    for (const it of spoler) d += vann(it);
    if (gj) d += gjenvinner(D, H, xG, yA, yT, KH);
    for (const it of EL.concat(ER)) d += del(it, yA, false);
    for (const it of SL.concat(SR)) d += del(it, yT, true);
    return {svg: d, bredde: Math.round(W), hoyde: HH, topp: 0};
  }

  /* The recovery unit goes through both decks. Seen from the side the wheel is a band of thin plates that come down warm from the
     extract and go up again cold. */
  function gjenvinner(D, H, xG, yA, yT, KH) {
    const gj = D.gj, y0 = yA - 40, h = yT - yA + 80, ym = (yA + yT) / 2, p = tall(gj.pkt.paadrag), f = p !== null ? (p > .5 ? klem(.1, p / 100, 1) : 0) : H.iDrift(gj) ? .6 : 0, v = gj.pkt.virkningsgrad; let kropp;
    if (D.vtype === 'kryss') kropp = `<rect class="tg-maskin" x="${f1(xG - 25)}" y="${y0}" width="50" height="${h}" rx="16"/><path class="tg-tynn" d="M${f1(xG - 25)} ${yA}L${f1(xG + 25)} ${yT}M${f1(xG - 25)} ${yT}L${f1(xG + 25)} ${yA}"/>${[-18, -9, 9, 18].map((o) => `<path class="tg-tynn svak" d="M${f1(xG - 20)} ${yA + o + 12}L${f1(xG + 20)} ${yT + o - 12}"/>`).join('')}`;
    else if (D.vtype === 'vaeske') kropp = `${[yA, yT].map((y) => `<g class="tg-spole paa" style="--f:${farge(y === yA ? 24 : 12)}"><rect class="tg-maskin" x="${f1(xG - 24)}" y="${y - KH / 2 - 4}" width="48" height="${KH + 8}" rx="9"/><path d="M${f1(xG - 13)} ${y + 24}V${y - 14}a4.300 4.300 0 0 1 8.700 0V${y + 14}a4.300 4.300 0 0 0 8.700 0V${y - 14}a4.300 4.300 0 0 1 8.700 0V${y + 24}"/></g>`).join('')}<path class="tg-ror" d="M${f1(xG - 13)} ${yA + 28}V${yT - 28}" style="--f:${farge(22)}"/><path class="tg-ror" d="M${f1(xG + 13)} ${yA + 28}V${yT - 28}" style="--f:${farge(10)}"/>${pumpe(xG - 13, ym, 12, f, true)}`;
    else kropp = `<rect class="tg-maskin" x="${f1(xG - 25)}" y="${y0}" width="50" height="${h}" rx="16"/><g clip-path="url(#tgHjulK)"><g class="tg-lameller${f ? ' gaar' : ''}"${f ? ` style="--tid:${(1.5 - f * 1.15).toFixed(2)}s"` : ''}><path stroke="url(#tgHjul)" d="${Array.from({length: Math.ceil(h / 9) + 2}, (_, i) => `M${f1(xG - 19)} ${f1(y0 - 9 + i * 9)}h38`).join('')}"/></g></g><rect class="tg-ring" x="${f1(xG - 25)}" y="${y0}" width="50" height="${h}" rx="16"/>`;
    const navn = kutt(H.merke(gj), 76, 12), x = xG - 34, l = [[navn, 'tg-navn'], [gj.pkt.paadrag ? H.verdi(gj.pkt.paadrag) : '', 'tg-v'], [v ? `${H.verdi(v)} ${T('gjenvunnet', 'recovered')}` : '', 'tg-sp']].filter(([t]) => t); let y = ym - (l.length - 1) * 8 + 2, s = '';
    for (const [t, kl] of l) { s += tx(x, y, t, kl, 'end'); y += 16.5; }
    const m = x - bredde(navn, 12) - 19; if (H.iHaand(gj)) s += `<g class="tg-haand" transform="translate(${f1(m)} ${f1(ym - (l.length - 1) * 8 - 9)})"><rect width="14" height="14" rx="4.500"/><text x="7" y="10.800" text-anchor="middle">H</text></g>`; else if (H.iAlarm(gj)) s += `<path class="tg-bjelle" transform="translate(${f1(m)} ${f1(ym - (l.length - 1) * 8 - 9.5)}) scale(.9)" d="${BJELLE}"/>`;
    return H.gruppe(gj, 'gjenvinner', `${felt(xG - 28, y0 - 3, 56, h + 6)}${kropp}${s}`);
  }

  /* ------------------------------------------------------------ circuits */
  // What the water goes to, small enough to stand in a window.
  const FORBRUK = [[/gulv|floor/i, 'M-17 9h34M-17 9V1a4 4 0 0 1 8 0v4a4 4 0 0 0 8 0V1a4 4 0 0 1 8 0v4a4 4 0 0 0 8 0V-3'], [/tappe|vvb|bereder|varmtvann|\bvv\b|tank|akkumul/i, 'M-9-8a9 6 0 0 1 18 0V8a9 6 0 0 1-18 0zM-3-3c0 3 6 3 6 0M-3 3c0 3 6 3 6 0'], [/vent|luft|batteri|aggregat/i, 'M-18-9h36v18h-36zM-9-9v18M3 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0M8 0V-5M8 0l4 3M8 0l-4 3'], [/sn[oø]|bakke|ute/i, 'M0-11V11M-9.500-5.500L9.500 5.500M-9.500 5.500L9.500-5.500M-3-9l3 3 3-3M-3 9l3-3 3 3'], [/hoved|stokk|main|fordel/i, 'M-14 9V-4M-14-4l-4 5M-14-4l4 5M0 9v-13M0-4l-4 5M0-4l4 5M14 9V-4M14-4l-4 5M14-4l4 5'], [/veksler|exchang/i, 'M-12-10h24v20h-24zM-12 10L12-10'], [/varmepumpe|\bvp\b|heat ?pump|kj[oø]l|cool|chill|baffel/i, 'M-13-10h26v20h-26zM-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0M0 0V-6M0 0l5 3M0 0l-5 3'], [/./, 'M-17-9v18M17-9v18M-17-9h34M-17 9h34M-10-9v18M-3-9v18M4-9v18M11-9v18']];
  const KILDE = {kjel: 'M.6-10.500c.8 3.400 5.900 5.700 5.900 11A6.500 6.500 0 0 1 0 7a6.500 6.500 0 0 1-6.500-6.600c0-2.900 1.700-4.600 2.700-6 .4 1.500 1 2.400 2 2.900C-1.900-5.200-1.200-8.400.6-10.500z', elkjel: 'M2-11L-6 2h5l-2 9L7-3H1z', varmepumpe: 'M-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M0 0V-7M0 0l6 3.500M0 0l-6 3.500', veksler: 'M-10-11h20v22h-20zM-10 11L10-11', fjernvarme: 'M-10-11h20v22h-20zM-10 11L10-11'};

  function kurser(D, H, W0) {
    for (const s of D.kol) { const ven = s.ventiler[0], pum = s.pumper[0], p = ven && tall(ven.k.pkt.paadrag || ven.k.pkt.pv); s.gaar = s.pumper.some(({k}) => fart(k, H) > 0) || (!pum && !!ven && (p || 0) > .5); s.kar = s.symbol === 'ekspansjon' && !pum && !ven; }
    const kald = D.type === 'kjoling', XK = D.kilde ? 112 : 58, min = 236, n = D.kol.length, per = klem(1, Math.floor((W0 - XK - 20) / min), n), rader = Math.ceil(n / per), jevn = Math.ceil(n / rader), W = Math.max(W0, XK + min + 20), kb = klem(min, (W - XK - 20) / jevn, 380); let d = '', y0 = 0;
    for (let r = 0; r < rader; r++) {
      const l = D.kol.slice(r * jevn, (r + 1) * jevn), maks = Math.max(1, ...l.map((s) => Math.max(s.sL.length, s.sR.length + s.maal.length))), yV0 = y0 + 62, yG = y0 + 140, yS = yG + 26, yP = yS + maks * 48 + 34, pr = Math.max(1, ...l.map((s) => s.pumper.length)), yB = yP + (pr - 1) * 46 + 58, yV = yB + 40, yH = yV + 52, HR = yH + 74 - y0, xV = XK + Math.max(0, (W - XK - 20 - l.length * kb) / 2), xSl = xV + l.length * kb - kb / 2 + 40;
      d += `<g>${himmelRad(W, y0, yG, r)}<rect class="tg-jord" x="-4" y="${yG}" width="${W + 8}" height="${HR - (yG - y0) + 4}"/>`;
      const varm = D.tur !== null ? D.tur : kald ? 7 : 58, kjol = D.retur !== null ? D.retur : kald ? 13 : 42, xs = D.kilde ? 92 : 18;
      d += `<path class="tg-ror hoved" d="M${xs} ${yH}H${f1(xSl - 74)}" style="--f:${farge(varm)}"/><path class="tg-ror hoved" d="M${xs} ${yH + 34}H${f1(xSl - 6)}" style="--f:${farge(kjol)}"/>${l.some((s) => s.gaar) ? `<path class="tg-vann" d="M${xs} ${yH}H${f1(xSl - 74)}"/><path class="tg-vann" d="M${f1(xSl - 6)} ${yH + 34}H${xs}"/>` : ''}`;
      if (D.kilde) d += `<g transform="translate(52 ${yH + 17})"><rect class="tg-maskin" x="-32" y="-33" width="64" height="66" rx="14"/><path class="${D.kilde.art === 'kjel' || D.kilde.art === 'elkjel' ? 'tg-fyll' : 'tg-strek'}" d="${KILDE[D.kilde.art] || KILDE.veksler}"/></g>${tx(52, yH - 26, kutt(D.kilde.navn, 96, 12), 'tg-navn')}`;
      else d += tx(18, yH - 11, T('tur', 'flow'), 'tg-sted', 'start') + tx(18, yH + 54, T('retur', 'return'), 'tg-sted', 'start');
      l.forEach((s, i) => { d += krets(s, xV + kb * (i + .5), {yV0, yG, yS, yP, yB, yV, yH, kb, y0}, D, H); });
      d += `<rect class="tg-tak" x="-4" y="${yG - 3}" width="${W + 8}" height="5"/></g>`; y0 += HR;
    }
    return {svg: defs() + d, bredde: Math.round(W), hoyde: Math.round(y0), topp: 0};
  }
  // Every row of circuits is a stretch of the building, with the wall over the ground and the plant room under it.
  const himmelRad = (W, y0, yG, r) => (r ? `<rect class="tg-hus" x="-4" y="${y0}" width="${W + 8}" height="${yG - y0}"/>` : `<rect class="tg-hus" x="-4" y="${y0 - 4}" width="${W + 8}" height="${yG - y0 + 6}"/>`);

  /* An expansion vessel is no circuit: it hangs on the return, and what it has to say is the pressure. */
  function kar(s, cx, Y, D, H) {
    const k = s.sL.concat(s.sR)[0], y = Y.yS + 34; return `<g class="tg-krets">${tx(cx, Y.y0 + 26, kutt(s.t1, Y.kb - 16, 15, 600), 'tg-tittel')}${tx(cx, Y.y0 + 44, kutt(s.t2 || '', Y.kb - 16, 12), 'tg-navn')}<path class="tg-ror tynn" d="M${f1(cx)} ${Y.yH + 34}V${y + 40}" style="--f:${farge(D.type === 'kjoling' ? 13 : 38)}"/><circle class="tg-knute" cx="${f1(cx)}" cy="${Y.yH + 34}" r="4" style="--f:${farge(D.type === 'kjoling' ? 13 : 38)}"/>${k ? H.gruppe(k, 'foler', `${felt(cx - 34, y - 52, 180, 100)}<rect class="tg-maskin" x="${f1(cx - 26)}" y="${y - 44}" width="52" height="84" rx="26"/><path class="tg-tynn" d="M${f1(cx - 26)} ${y + 2}Q${f1(cx)} ${y - 16} ${f1(cx + 26)} ${y + 2}"/>${merk(H, k, cx + 36, y - 22, {anker: 'start'})}`) : `<rect class="tg-maskin" x="${f1(cx - 26)}" y="${y - 44}" width="52" height="84" rx="26"/>`}</g>`;
  }
  function krets(s, cx, Y, D, H) {
    if (s.kar) return kar(s, cx, Y, D, H);
    const kald = D.type === 'kjoling', xt = cx - 34, xr = cx + 34, tT = s.sL.map((k) => (k.art === 'temp' ? tall(k.pkt.pv) : null)).find((v) => v !== null), tR = s.sR.map((k) => (k.art === 'temp' ? tall(k.pkt.pv) : null)).find((v) => v !== null), cT = farge(tT !== undefined ? tT : kald ? 8 : 52), cR = farge(tR !== undefined ? tR : kald ? 13 : 38);
    const ven = s.ventiler[0], pum = s.pumper[0], fP = Math.max(0, ...s.pumper.map(({k}) => fart(k, H))), aapen = ven ? (tall(ven.k.pkt.paadrag || ven.k.pkt.pv) || 0) > .5 : true, bland = !!(ven && pum), tre = bland && D.ventil === '3', gaar = fP > 0 || (!pum && ven && aapen), tid = `--tid:${(2.1 - fP * 1.1).toFixed(2)}s`, b = Math.min(Y.kb / 2 - 58, 120);
    let o = `<g class="tg-krets${s.stille ? ' stille' : ''}">${tx(cx, Y.y0 + 26, kutt(s.t1, Y.kb - 16, 15, 600), 'tg-tittel')}${tx(cx, Y.y0 + 44, kutt(s.t2 || s.linje || '', Y.kb - 16, 12), 'tg-navn')}`;
    // Lit while it runs, as every window in NABE.
    o += `<rect class="tg-rute${gaar ? ' lys' : ''}" x="${f1(cx - 48)}" y="${Y.yV0 - 4}" width="96" height="56" rx="11"/><path class="tg-forbruk${gaar ? ' paalys' : ''}" transform="translate(${f1(cx)} ${Y.yV0 + 24})" d="${FORBRUK.find(([re]) => re.test(`${s.t1} ${s.t2} ${s.symbol || ''}`))[1]}"/>`;
    o += `<path class="tg-ror" d="M${f1(xt)} ${Y.yH}V${Y.yV0 + 52}" style="--f:${cT}"/><path class="tg-ror" d="M${f1(xr)} ${Y.yV0 + 52}V${Y.yH + 34}" style="--f:${cR}"/><circle class="tg-knute" cx="${f1(xt)}" cy="${Y.yH}" r="4" style="--f:${cT}"/><circle class="tg-knute" cx="${f1(xr)}" cy="${Y.yH + 34}" r="4" style="--f:${cR}"/>`;
    if (bland) o += `<path class="tg-ror tynn" d="M${f1(xr)} ${Y.yB}H${f1(xt)}" style="--f:${cR}"/>${tre ? '' : `<path class="tg-kant" d="M${f1(cx - 5)} ${Y.yB - 6}v12M${f1(cx + 5)} ${Y.yB - 6}v12"/>`}`;
    if (gaar) { const fraY = bland && !aapen ? Y.yB : Y.yH; o += `<path class="tg-vann" style="${tid}" d="${bland && !aapen ? `M${f1(xr)} ${Y.yB}H${f1(xt)}V${Y.yV0 + 52}` : `M${f1(xt)} ${fraY}V${Y.yV0 + 52}`}"/><path class="tg-vann" style="${tid}" d="M${f1(xr)} ${Y.yV0 + 52}V${bland && !aapen ? Y.yB : Y.yH + 34}"/>`; }
    const maal = (liste, x, v) => liste.forEach((k, i) => { const y = Y.yS + i * 48; o += H.gruppe(k, 'foler', `${felt(v ? x - 26 - b : x - 8, y - 5, b + 34, 44)}<path class="tg-kant" d="M${f1(x)} ${y + 13}h${v ? -12 : 12}"/>${k.art === 'energimaaler' ? `<circle class="tg-maskin" cx="${f1(x)}" cy="${y + 13}" r="11"/><path class="tg-tynn" d="M${f1(x - 5)} ${y + 16}a6 6 0 1 1 10 0M${f1(x)} ${y + 14}l3-4"/>` : ''}${merk(H, k, v ? x - 18 : x + 18, y - 5, {anker: v ? 'end' : 'start', maks: b})}`); });
    maal(s.sL, xt, true); maal(s.sR.concat(s.maal), xr, false);
    s.pumper.forEach(({k, side}, i) => { const t = side !== 'retur', x = t ? xt : xr, y = Y.yP + i * 46, p = k.pkt.paadrag || k.pkt.start || k.pkt.drift || k.pkt.pv; o += H.gruppe(k, 'rotor', `${felt(t ? x - 34 - b : x - 20, y - 23, b + 54, 46)}${pumpe(x, y, 17, fart(k, H), !t)}${merk(H, k, t ? x - 26 : x + 26, y - 19, {anker: t ? 'end' : 'start', p, maks: b - 8, uten: true})}`); });
    s.ventiler.forEach(({k, side}, i) => { const t = side === 'tur', x = t ? xt : xr, y = tre && !i ? Y.yB : Y.yV + i * 40, p = k.pkt.paadrag || k.pkt.pv, a = (tall(p) || 0) > .5; o += H.gruppe(k, 'ventil', `${felt(t ? x - 32 - b : x - 16, y - 22, b + 48, 44)}${tre && !i ? ventil3(x, y, a, t ? 1 : -1) : ventil2(x, y, a)}${merk(H, k, t ? x - 24 : x + 24, y - 19, {anker: t ? 'end' : 'start', p, maks: b - 8, uten: true})}`); });
    return o + '</g>';
  }

  /* ------------------------------------------------------------ the sprinkler
     No circuit, so nothing goes round: a main under the ceiling, the valves that are to stand open on it, and what keeps watch. */
  function sprinkler(l, H, W0) {
    const per = Math.max(1, Math.floor((W0 - 150) / 112)); let d = '', y0 = 0;
    for (const s of l) for (let r = 0; r * per < Math.max(1, s.deler.length); r++) {
      const del = s.deler.slice(r * per, (r + 1) * per), y = y0 + 84, st = Math.min(150, (W0 - 170) / Math.max(1, del.length)), slutt = 60 + del.length * st;
      d += `<rect class="tg-hus" x="-4" y="${y0}" width="${W0 + 8}" height="176"/><rect class="tg-tak" x="-4" y="${y0 - 3}" width="${W0 + 8}" height="5"/>${r ? '' : tx(28, y0 + 34, s.id, 'tg-tittel', 'start') + tx(28 + bredde(s.id, 15, 600) + 12, y0 + 34, kutt(s.navn, W0 / 2, 12), 'tg-navn', 'start')}<path class="tg-ror" d="M28 ${y}H${f1(W0 - 34)}" style="--f:var(--tg-brann)"/>${Array.from({length: Math.max(0, Math.floor((W0 - 60 - slutt) / 92))}, (_, i) => { const x = slutt + 40 + i * 92; return `<path class="tg-ror tynn" d="M${f1(x)} ${y}v16" style="--f:var(--tg-brann)"/><path class="tg-tynn" d="M${f1(x - 8)} ${y + 20}h16M${f1(x - 5)} ${y + 27}l-6 13M${f1(x)} ${y + 27}v14M${f1(x + 5)} ${y + 27}l6 13"/>`; }).join('')}`;
      del.forEach((q, i) => { const x = 60 + st * (i + .5) - st * .18, v = q.typ === 'ventil' ? (q.stengt === null ? H.verdi(q.p) : q.stengt ? T('stengt', 'closed') : T('åpen', 'open')) : q.k.pkt.pv ? H.verdi(q.k.pkt.pv) : H.iAlarm(q.k) ? T('alarm', 'alarm') : q.k.pkt.alarm.length ? 'ok' : H.verdi(q.p);
        d += H.gruppe(q.k, q.typ + (q.stengt ? ' stengt' : ''), `${felt(x - st / 2 + 4, y - 24, st - 8, 82)}${q.typ === 'ventil' ? `<path class="${q.stengt ? 'tg-varsel' : 'tg-fyll'} tg-kant" d="M${f1(x - 12)} ${y - 9}v18L${f1(x + 12)} ${y - 9}v18z"/>` : q.typ === 'pumpe' ? pumpe(x, y, 15, fart(q.k, H)) : `<path class="tg-stilk" d="M${f1(x)} ${y}v14"/><circle class="tg-prikk" cx="${f1(x)}" cy="${y + 15}" r="3.200"/>`}${merk(H, q.k, x, y + 18, {v, maks: st - 12, uten: true})}`); });
      y0 += 176;
    }
    return {svg: d, bredde: Math.round(W0), hoyde: Math.max(176, y0), topp: 0};
  }

  window.nabeTegning = {sprinkler, aggregat, kurser, bredde, kutt, fart};
})();
