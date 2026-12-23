/* NABE - the search, seen: one small window for each address.

   A range is a street of addresses, and most of them have nobody home. While they are asked, the squares go from light to
   grey, and the one that answers takes the colour of its maker. So it is plain how far the search has come, where in the
   range the controllers sit, and that something is happening. When it is over the ones that answered are left standing for a
   moment, and then the map folds away. More than 256 addresses share the squares between them, and a handful share the whole width:
   seven small squares in seven colours looked like seven lamps that said something was wrong. */
'use strict';

(function adressekart() {
  const KOL = 32, MAKS = 256, STEG = 8.4, STR = 6.4;
  let rot = null, lerret = null, tekst = null, A = null, raf = 0, bort = 0;

  function adresser(omr) {
    const tall = (a) => a.split('.').reduce((s, x) => s * 256 + (+x), 0);
    let m = /^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/.exec(omr);
    if (m) { const n = 2 ** (32 - +m[2]), fra = Math.floor(tall(m[1]) / n) * n; return n > 2 ? [fra + 1, n - 2] : [fra, n]; }
    m = /^(\d+\.\d+\.\d+\.)(\d+)-(\d+)$/.exec(omr);
    if (m) return [tall(m[1] + m[2]), Math.max(1, +m[3] - +m[2] + 1)];
    m = /^(\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)$/.exec(omr);
    if (m) return [tall(m[1]), Math.max(1, tall(m[2]) - tall(m[1]) + 1)];
    m = /^(\d+\.\d+\.\d+\.\d+)(:\d+)?$/.exec(omr);
    return m ? [tall(m[1]), 1] : null;
  }

  function lag() {
    const boks = document.querySelector('.scanbox');
    if (rot || !boks) return;
    rot = document.createElement('div');
    rot.id = 'adrKart'; rot.className = 'adr-kart'; rot.hidden = true;
    rot.innerHTML = '<canvas aria-hidden="true"></canvas><p role="status"><b></b><span></span></p>';
    lerret = rot.firstElementChild; tekst = rot.lastElementChild;
    (document.getElementById('protValg')?.parentElement || boks.firstElementChild).after(rot);
  }

  function start(omraader) {
    lag();
    if (!rot) return;
    clearTimeout(bort);
    let n = 0;
    const deler = omraader.map((o) => { const a = adresser(o); if (!a) return null; const d = {omr: o, fra: a[0], n: a[1], ved: n, spurt: 0, runde: 0, fase: ''}; n += a[1]; return d; }).filter(Boolean);
    const k = Math.max(1, Math.ceil(n / MAKS)), celler = Math.ceil(n / k);
    const kol = Math.min(KOL, celler), sx = Math.min(56, KOL * STEG / kol);
    A = {deler, n, k, funn: new Map(), t0: performance.now(), slutt: 0, celler, rader: Math.ceil(celler / KOL), kol, sx, bx: sx - (STEG - STR)};
    rot.hidden = false; rot.classList.remove('bort');
    rot.style.setProperty('--h', `${(celler > 1 ? A.rader * STEG : 0) + 26}px`);
    lerret.style.display = celler > 1 ? '' : 'none';
    si();
    if (!raf) raf = requestAnimationFrame(tegn);
  }
  function framdrift(omr, j) {
    const d = A && A.deler.find((x) => x.omr === omr);
    if (!d) return;
    const fase = j.phase || '';
    if (fase !== d.fase || (j.done || 0) < d.sist) { d.fase = fase; d.runde += 1; d.rt = performance.now(); }
    d.sist = j.done || 0;
    d.andel = j.total ? j.done / j.total : 0;
    if (d.runde <= 1) d.spurt = d.andel; else d.spurt = 1;
    si();
  }
  function funn(enheter) {
    if (!A) return;
    const tall = (a) => a.split('.').reduce((s, x) => s * 256 + (+x), 0);
    for (const e of enheter || []) {
      const ip = String(e.address).split(':')[0];
      const alt = A.funn.get(e.address); if (alt) { alt.e = e; continue; }
      if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) continue;
      const n = tall(ip), d = A.deler.find((x) => n >= x.fra && n < x.fra + x.n);
      A.funn.set(e.address, {celle: d ? Math.floor((d.ved + n - d.fra) / A.k) : -1, t: performance.now(), e});
    }
    si();
  }
  // Counted in the list, not here: Modbus and KNX come in the same list.
  function si() {
    if (!A) return;
    const n = Math.max(S.devices.length, A.funn.size), [b, s] = tekst.children;
    b.textContent = n ? T(`${n} ${n === 1 ? 'enhet' : 'enheter'}`, `${n} ${n === 1 ? 'device' : 'devices'}`) : A.slutt ? T('Ingen svarte', 'Nobody answered') : T('Ingen svar ennå', 'No answer yet');
    const d = A.deler.find((x) => x.andel < 1) || A.deler[A.deler.length - 1];
    s.textContent = A.slutt ? T(`${A.sek} s`, `${A.sek} s`) : d ? (d.runde <= 1 ? T(`spør ${A.n} ${A.n === 1 ? 'adresse' : 'adresser'}`, `asking ${A.n} ${A.n === 1 ? 'address' : 'addresses'}`) : d.fase) : '';
  }
  function slutt() {
    if (!A || A.slutt) return;
    A.slutt = performance.now(); A.sek = visTall((A.slutt - A.t0) / 1000, 1);
    si();
    clearTimeout(bort);
    bort = setTimeout(() => { rot.classList.add('bort'); bort = setTimeout(() => { rot.hidden = true; A = null; }, 420); }, S.devices.length ? 2600 : 6000);
    if (!raf) raf = requestAnimationFrame(tegn);
  }

  function tegn(t) {
    raf = 0;
    if (!A || !rot || rot.hidden) return;
    const D = Math.min(3, devicePixelRatio || 1), W = KOL * STEG, H = A.rader * STEG, lyst = document.documentElement.dataset.theme === 'light';
    if (A.celler > 1) {
      if (lerret.width !== Math.round(W * D) || lerret.height !== Math.round(H * D)) { lerret.width = Math.round(W * D); lerret.height = Math.round(H * D); lerret.style.width = `${W}px`; lerret.style.height = `${H}px`; }
      const c = lerret.getContext('2d'); c.setTransform(D, 0, 0, D, 0, 0); c.clearRect(0, 0, W, H);
      const lys = lyst ? [232, 232, 229] : [38, 49, 82], graa = lyst ? [192, 192, 188] : [82, 98, 142], tom = A.slutt ? Math.min(1, (t - A.slutt) / 500) : 0;
      const svar = new Map([...A.funn.values()].filter((x) => x.celle >= 0).map((x) => [x.celle, x]));
      for (const d of A.deler) {
        const fra = Math.floor(d.ved / A.k), til = Math.min(A.celler, Math.ceil((d.ved + d.n) / A.k)), front = fra + (til - fra) * (d.andel || 0);
        for (let i = fra; i < til; i++) {
          if (svar.has(i)) continue;
          // asked is grey; in the later rounds a darker stretch runs through, for the ones that are asked again
          let u = d.runde <= 1 ? (i < fra + (til - fra) * d.spurt ? 1 : 0) : 1;
          if (d.runde > 1 && !A.slutt) { const av = front - i; u = .55 + (av > 0 && av < 18 ? .45 * (1 - av / 18) : 0); }
          u *= 1 - tom;
          c.fillStyle = `rgb(${lys.map((x, n) => Math.round(x + (graa[n] - x) * u))})`;
          c.beginPath(); c.roundRect((i % A.kol) * A.sx + 1, Math.floor(i / A.kol) * STEG + 1, A.bx, STR, 2); c.fill();
        }
      }
      for (const [i, x] of svar) {
        const u = Math.min(1, (t - x.t) / 420), mer = STR * Math.sin(u * Math.PI) * .55, s = STR + mer, b = A.bx + mer, mx = (i % A.kol) * A.sx + 1 + A.bx / 2, my = Math.floor(i / A.kol) * STEG + 1 + STR / 2;
        const v = vendorOf(x.e.vendor_name, x.e.vendor_id), f = v.color && v.color !== VENDOR_GREY ? v.color : lyst ? '#17181a' : '#f0f0ee';
        c.fillStyle = f; c.beginPath(); c.roundRect(mx - b / 2, my - s / 2, b, s, 2 + s * .06); c.fill();
      }
    }
    if (!A.slutt || t - A.slutt < 700) raf = requestAnimationFrame(tegn);
  }

  // Said when the list says it, not a moment later.
  etter('renderDevices', () => { if (A) si(); });

  window.nabeAdressekart = {start, framdrift, funn, slutt, adresser, tilstand: () => A};
})();
