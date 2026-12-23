/* NABE - movement. Six things move by themselves, and each of them says something:

   1. A group that is folded: its cards go into the number in the heading, and come out of it again.
   2. A write that went through: a tick is drawn beside the value that was read back.
   3. A curve that gets a new value: it bends over to its new shape, it does not jump.
   4. A row that changes place in the device list (nabe-flyt.js): it glides to where it landed.
   5. The plant itself: fans and pumps that run, water that flows (nabe-bygget.js, nabe-skjema.js).
   6. A page that opens: it is built up in the order it is read, and never just stands there.

   Everything else is the answer to a hand and is done by the style sheet alone: a menu that unfolds, a tab that glides, a
   dialog that rises. No observer watches the whole page, nothing is cloned to fade away, and what is read is there at once.
   With movement switched off everything here stands still, and nothing is missing. */
'use strict';

(function glatt() {
  const paa = () => typeof bevegelseAv !== 'function' || !bevegelseAv();
  const rolig = () => !paa();
  const synlig = (e) => e.isConnected && (e.offsetWidth || e.offsetHeight || (e.getClientRects && e.getClientRects().length > 0));
  function bruk() { document.body.classList.toggle('glatt', paa()); }
  bruk();

  /* A short way in for something that is put on the page by hand, and a short way out. */
  function inn(el, forsinkelse = 0) {
    if (rolig() || !el || !el.animate) return;
    el.animate([{opacity: 0, transform: 'translateY(4px)'}, {opacity: 1, transform: 'none'}], {duration: 180, delay: forsinkelse, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards'});
  }
  function ut(el) {
    if (!el || !el.isConnected) return;
    if (rolig() || document.visibilityState !== 'visible') { el.remove(); return; }
    el.style.pointerEvents = 'none'; el.setAttribute('aria-hidden', 'true');
    const an = el.animate([{opacity: 1}, {opacity: 0}], {duration: 120, easing: 'ease-in', fill: 'forwards'});
    an.onfinish = () => el.remove();
    setTimeout(() => el.remove(), 300);
  }

  /* A number that counts its way to the new one, for the places that ask for it. */
  function tikk(el, fra, til, tekst) {
    cancelAnimationFrame(el._glRaf);
    const des = (String(tekst).split(/[.,]/)[1] || '').length, komma = String(tekst).includes(',');
    const t0 = performance.now(), varer = 520;
    const steg = (nu) => {
      const p = Math.min(1, (nu - t0) / varer), e = 1 - Math.pow(1 - p, 4);
      const v = p >= 1 ? til : fra + (til - fra) * e;
      const s = p >= 1 ? tekst : v.toFixed(des).replace('.', komma ? ',' : '.');
      el._glVent = s; el.textContent = s;
      if (p < 1) el._glRaf = requestAnimationFrame(steg);
    };
    el._glRaf = requestAnimationFrame(steg);
  }
  /* ---------------------------------------------------------- curves
     Smoothed without overshoot (monotone cubic), and the last shape bends over into the new one. Only the three places that
     have curves are watched. */
  const KURVE = '.trend-wrap polyline,.trend-wrap polygon,.spark polyline,.zoom-kurve polyline,.zoom-kurve polygon';
  // Enough points to be round where it is drawn: the small ones are a few hundred pixels wide, the large display is the whole screen.
  const M = (el) => (el.closest('.zoom-kurve') ? 260 : 72);
  const punkter = (s) => String(s || '').trim().split(/\s+/).map((p) => p.split(',').map(Number)).filter((a) => a.length === 2 && isFinite(a[0]) && isFinite(a[1]));
  function monoton(p) {
    const n = p.length, dx = [], dy = [], m = [], t = new Array(n);
    for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0] || 1e-6; dy[i] = p[i + 1][1] - p[i][1]; m[i] = dy[i] / dx[i]; }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
      if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
    }
    return (x) => {
      let i = 0; while (i < n - 2 && x > p[i + 1][0]) i++;
      const h = dx[i], s = Math.min(1, Math.max(0, (x - p[i][0]) / h)), s2 = s * s, s3 = s2 * s;
      return (2 * s3 - 3 * s2 + 1) * p[i][1] + (s3 - 2 * s2 + s) * h * t[i] + (-2 * s3 + 3 * s2) * p[i + 1][1] + (s3 - s2) * h * t[i + 1];
    };
  }
  function utled(el) {
    const nye = punkter(el.getAttribute('points'));
    const mid = el.tagName.toLowerCase() === 'polygon' ? nye.slice(1, -1) : nye;
    if (mid.length < 2) return null;
    const x0 = mid[0][0], x1 = mid[mid.length - 1][0];
    if (x1 - x0 < 1e-6) return null;
    const f = monoton(mid), n = M(el);
    return {nye, x0, x1, ys: Array.from({length: n}, (_, i) => f(x0 + (x1 - x0) * i / (n - 1)))};
  }
  function skriv(el, u, ys) {
    const pt = ys.map((y, i) => [u.x0 + (u.x1 - u.x0) * i / (ys.length - 1), y]);
    const alle = el.tagName.toLowerCase() === 'polygon' ? [u.nye[0], ...pt, u.nye[u.nye.length - 1]] : pt;
    const s = alle.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
    el._glSkrev = s; el.setAttribute('points', s);
  }
  function flyt(el) {
    if (!paa() || rolig() || el.getAttribute('points') === el._glSkrev) return;
    const u = utled(el);
    if (!u) return;
    const fra = el._glNu || el._glY;
    cancelAnimationFrame(el._glRaf); clearTimeout(el._glTid);
    el._glY = u.ys;
    if (!fra || fra.length !== u.ys.length || !synlig(el) || document.visibilityState !== 'visible') { el._glNu = u.ys; skriv(el, u, u.ys); return; }
    const t0 = performance.now(), D = 520;
    const slutt = () => { el._glNu = u.ys; skriv(el, u, u.ys); };
    const steg = (nu) => {
      const p = Math.min(1, (nu - t0) / D), e = 1 - Math.pow(1 - p, 3);
      if (p >= 1) { clearTimeout(el._glTid); slutt(); return; }
      const ys = fra.map((y, i) => y + (u.ys[i] - y) * e);
      el._glNu = ys; skriv(el, u, ys);
      el._glRaf = requestAnimationFrame(steg);
    };
    el._glRaf = requestAnimationFrame(steg);
    el._glTid = setTimeout(() => { cancelAnimationFrame(el._glRaf); slutt(); }, D + 120);
  }
  const kurver = new MutationObserver((liste) => {
    for (const m of liste) {
      if (m.type === 'attributes') { if (m.target.matches(KURVE)) flyt(m.target); continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches(KURVE)) flyt(n); n.querySelectorAll(KURVE).forEach(flyt); }
    }
  });
  for (const id of ['inspector', 'watchList', 'skjemaWrap', 'zoomKurve']) {
    const e = document.getElementById(id);
    if (e) { kurver.observe(e, {subtree: true, childList: true, attributes: true, attributeFilter: ['points']}); e.querySelectorAll(KURVE).forEach(flyt); }
  }

  /* Kvitteringen: når en skriving har gått gjennom, tegnes en hake med én strek ved siden av verdien, og en linje trekkes under den.
     Formen sier at det gikk bra, ikke fargen, så den leses likt av alle. Den dukker opp etter at inspektøren har lest tilbake
     det enheten faktisk har, ikke når knappen trykkes. */
  const SKREVET = /(er endret| changed$|er skrevet|is written|er frigitt| released$|frigitt)/i;
  foer('toast', (msg, feil) => {
    if (feil || !paa() || rolig() || document.visibilityState !== 'visible' || typeof msg !== 'string' || !SKREVET.test(msg)) return;
    setTimeout(() => {
      const v = document.querySelector('#inspector .insp-val');
      if (!v || !synlig(v)) return;
      const r = v.getBoundingClientRect();
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'gl-kvitt'); svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('width', 26); svg.setAttribute('height', 26); svg.setAttribute('viewBox', '0 0 26 26');
      svg.style.left = Math.min(innerWidth - 34, r.right - 30) + 'px'; svg.style.top = (r.top + r.height / 2 - 13) + 'px';
      const hake = document.createElementNS(NS, 'path');
      hake.setAttribute('d', 'M5 14 L11 20 L21 7');
      svg.appendChild(hake);
      document.body.appendChild(svg);
      hake.style.strokeDasharray = 30;
      const an = hake.animate([{strokeDashoffset: 30, opacity: 1}, {strokeDashoffset: 0, opacity: 1, offset: 0.4}, {strokeDashoffset: 0, opacity: 1, offset: 0.78}, {strokeDashoffset: 0, opacity: 0}],
        {duration: 1100, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'both'});
      an.onfinish = () => svg.remove();
      setTimeout(() => svg.remove(), 2000);
      const linje = document.createElement('i');
      linje.className = 'gl-kvitt-linje'; linje.setAttribute('aria-hidden', 'true');
      linje.style.left = r.left + 'px'; linje.style.top = (r.bottom + 1) + 'px'; linje.style.width = r.width + 'px';
      document.body.appendChild(linje);
      const a2 = linje.animate([{transform: 'scaleX(0)', opacity: 1}, {transform: 'scaleX(1)', opacity: 1, offset: 0.4}, {transform: 'scaleX(1)', opacity: 0}],
        {duration: 900, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'both'});
      a2.onfinish = () => linje.remove();
      setTimeout(() => linje.remove(), 1800);
    }, 380);
  });

  /* ---------------------------------------------------------- eska i sidelista
     Lukker du en gruppe, samles kortene i tallet i overskriften. Åpner du den, kommer de ut derfra igjen. Det er kopier som flyr, i et eget lag:
     selve lista folder seg i samme øyeblikk og venter ikke på dem, så ingenting hakker, hopper eller henger etter. */
  const ESKE_TID = 320, ESKE_MAKS = 10;
  function eske(boks, hode, lukker) {
    if (boks && boks._eske) { boks._eske(); boks._eske = null; }
    if (!paa() || rolig() || document.visibilityState !== 'visible' || !boks || !hode) return;
    const liste = document.getElementById('devList');
    const maal = hode.querySelector('.vgroup-n') || hode;
    if (!liste) return;
    const L = liste.getBoundingClientRect();
    // Only what can be seen flies: cards in a folded group inside this one, or scrolled away, are left out.
    const kort = [];
    for (const el of boks.querySelectorAll('.dev')) {
      if (kort.length >= ESKE_MAKS) break;
      const inni = el.parentElement.closest('.av');
      if (inni && inni !== boks && boks.contains(inni)) continue;
      const r = el.getBoundingClientRect();
      if (r.width && r.height && r.bottom > L.top && r.top < L.bottom) kort.push({el, r});
    }
    if (!kort.length) return;
    const m = maal.getBoundingClientRect(), mx = m.left + m.width / 2, my = m.top + m.height / 2;
    const steg = Math.min(20, 110 / kort.length);
    const lag = document.createElement('div');
    lag.className = 'gl-eske';
    lag.setAttribute('aria-hidden', 'true');
    lag.style.setProperty('--vc', getComputedStyle(kort[0].el).getPropertyValue('--vc'));
    const ekte = [];
    kort.forEach(({el, r}, i) => {
      const k = el.cloneNode(true);
      k.removeAttribute('data-ip');
      k.tabIndex = -1;
      k.style.cssText += `;position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;animation:none;transition:none;overflow:hidden;box-sizing:border-box`;
      lag.appendChild(k);
      const dx = mx - (r.left + r.width / 2), dy = my - (r.top + r.height / 2);
      // Halfway the card is already a small plate without text, so nothing is read through anything else while the list folds under it.
      const ute = {transform: 'none', opacity: 1};
      const halv = {transform: `translate(${dx * 0.4}px,${dy * 0.4}px) scale(.5,.42)`, opacity: 1, offset: lukker ? 0.45 : 0.55};
      const inne = {transform: `translate(${dx}px,${dy}px) scale(.08,.16)`, opacity: 0};
      const tid = {duration: ESKE_TID, delay: i * steg, easing: lukker ? 'cubic-bezier(.35,0,.6,1)' : 'cubic-bezier(.3,0,.2,1)', fill: 'both'};
      k.animate(lukker ? [ute, halv, inne] : [inne, halv, ute], tid);
      for (const del of k.children) {
        del.animate(lukker ? [{opacity: 1}, {opacity: 0, offset: 0.35}, {opacity: 0}] : [{opacity: 0}, {opacity: 0, offset: 0.6}, {opacity: 1}], tid);
      }
      if (!lukker) ekte.push(el.animate([{opacity: 0}, {opacity: 0, offset: 0.9}, {opacity: 1}], {duration: ESKE_TID + i * steg + 40, fill: 'backwards'}));
    });
    document.body.appendChild(lag);
    const ferdig = ESKE_TID + (kort.length - 1) * steg;
    // One quiet beat from the number as the cards arrive, or as they leave.
    maal.animate([{transform: 'scale(1)'}, {transform: 'scale(1.22)', offset: 0.4}, {transform: 'scale(1)'}],
      {duration: 260, delay: lukker ? ferdig - 110 : 0, easing: 'ease-out'});
    const slutt = () => { clearTimeout(tid); lag.remove(); ekte.forEach((a) => a.cancel()); };
    const tid = setTimeout(() => { slutt(); boks._eske = null; }, ferdig + 60);
    boks._eske = slutt;
  }

  /* A page that opens is built in the order it is read. Each part comes up a few pixels, one just after the other, and is there. */
  function bygg(deler, fra = 0, steg = 16) {
    if (rolig()) return;
    deler.forEach((e, i) => e.animate([{opacity: 0, transform: 'translateY(9px)'}, {opacity: 1, transform: 'none'}],
      {duration: 300, delay: fra + i * steg, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards'}));
  }
  window.nabeGlatt = {paa, bruk, inn, tikk, ut, eske, bygg, oppdater: () => {}};
})();
