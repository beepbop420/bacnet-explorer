/* NABE - the way in and the way out.

   Whatever is pressed is a door. The page behind it is seen through the door as it opens, and on the way back the page folds into it
   again, so one always knows where one came from. One movement for all of it: a card, a line in a list, a system on the roof, a room
   behind a window, a device in the street.

   Two pictures and an opening between them. The browser keeps the page that was, the new one is drawn once, and only the opening moves.
   A press while it moves ends the movement, so nobody waits for it. With movement switched off the pages just change. */
'use strict';

(function vei() {
  const ROT = document.documentElement, INN = 460, UT = 400, MYK = 'cubic-bezier(.32,.72,0,1)', R = 22, HEL = `inset(${-R}px ${-R}px ${-R}px ${-R}px round ${R}px)`;
  const rolig = () => !document.startViewTransition || document.hidden || bevegelseAv();
  const klem = (a, x, b) => Math.max(a, Math.min(b, x));
  let naa = null;

  /* What can be seen of the door: half a card below the edge opens from the edge. */
  function rekt(d) {
    if (!d) return null;
    const r = d.getBoundingClientRect ? d.getBoundingClientRect() : d, w = r.width ?? r.w, h = r.height ?? r.h;
    const x = klem(0, r.x, innerWidth), y = klem(0, r.y, innerHeight), x2 = klem(0, r.x + w, innerWidth), y2 = klem(0, r.y + h, innerHeight);
    return x2 - x > 6 && y2 - y > 6 ? {x, y, w: x2 - x, h: y2 - y} : null;
  }
  const aapning = (r, hjorne = R) => `inset(${r.y}px ${innerWidth - r.x - r.w}px ${innerHeight - r.y - r.h}px ${r.x}px round ${hjorne}px)`;
  // What moved the pictures has to let go of them when they are gone, or it takes hold of the next pair as well.
  let lop = [];
  const flytt = (del, bilder, o) => lop.push(ROT.animate(bilder, {easing: MYK, fill: 'both', pseudoElement: `::view-transition-${del}(root)`, ...o}));
  function slipp() { if (naa) { try { naa.skipTransition(); } catch { /* it was over already */ } naa = null; } }
  addEventListener('pointerdown', slipp, {capture: true, passive: true});

  /* The bars at the top and the bottom are the same on both pages, and stay out of it. */
  const FASTE = [['.topbar', 'vei-topp'], ['.statusbar', 'vei-bunn']];
  function gaa(klasse, gjor, bevegelse, hel) {
    slipp();
    ROT.classList.add(klasse); const faste = (hel ? [] : FASTE).map(([v, n]) => [document.querySelector(v), n]).filter(([e]) => e); faste.forEach(([e, n]) => { e.style.viewTransitionName = n; });
    const vt = naa = document.startViewTransition(gjor), mine = [];
    vt.ready.then(() => { lop = mine; bevegelse(); }).catch(() => { /* ended before it began: the page is there */ });
    const slutt = () => { mine.forEach((a) => a.cancel()); if (naa === vt) naa = null; if (naa) return; ROT.classList.remove('vei-inn', 'vei-ut', 'vei-om', 'vei-mykt', 'vei-plass'); faste.forEach(([e]) => { e.style.viewTransitionName = ''; }); };
    return vt.finished.then(slutt, slutt);
  }

  /* In through `dor` (an element, or {x, y, w, h}). `lys` is the light in the window one goes in through: it fades as the eyes adjust.
     `ip` is the device that is behind the door, and `finn` where the door is found again from the inside. `hel` is for a page that
     fills the window, bars and all. */
  let sist = null;
  function inn(dor, gjor, o = {}) {
    sist = o.ip ? {ip: o.ip, finn: o.finn} : null;
    if (rolig()) return Promise.resolve(gjor());
    const r = rekt(dor);
    // No door to go in through, as when it was found by searching: then the one page goes over in the other.
    if (!r) return gaa('vei-mykt', async () => { await gjor(); ro(); }, () => {}, true);
    return gaa('vei-inn', async () => { await gjor(); if (o.lys) lys(o.lys); },
      () => { flytt('new', {clipPath: [aapning(r, o.hjorne), HEL]}, {duration: INN}); flytt('old', {opacity: [1, .45]}, {duration: 220, easing: 'ease-out'}); }, o.hel);
  }
  /* Out again. `finn` says where the door is on the page that comes back; without one the page just lets go. */
  function ut(gjor, finn, o = {}) {
    if (rolig()) return Promise.resolve(gjor());
    let r = null, dor = null;
    return gaa('vei-ut', async () => { await gjor(); dor = finn ? finn() : null; r = rekt(dor); }, () => {
      if (!r) { flytt('old', {opacity: [1, 0]}, {duration: 200, easing: 'ease-out'}); return; }
      flytt('old', {clipPath: [HEL, aapning(r)]}, {duration: UT});
      flytt('old', {opacity: [1, 1, 0]}, {duration: UT, easing: 'linear'}); flytt('new', {opacity: [.45, 1]}, {duration: UT, easing: 'ease-out'});
    }, o.hel).then(() => { if (dor && dor.animate && dor.isConnected) dor.animate([{transform: 'scale(.985)'}, {transform: 'none'}], {duration: 260, easing: 'cubic-bezier(.22,1,.36,1)'}); });
  }
  /* A device, through whatever was pressed to get to it. From one device to the next the page changes where it stands: that is not a way
     in. A device that has not been read yet has nothing to show through a door. `mer` is what is to be done there. */
  function enhet(dor, ip, mer, o = {}) {
    const gjor = async () => { await selectDevice(ip); if (mer) await mer(); };
    if (S.activeDev || !S.cache[ip]) { sist = null; return gjor(); }
    return inn(dor, gjor, {ip, ...o});
  }
  // Back to the plant: through the door one came by, or into the line the device has in the list.
  const rad = (ip) => () => document.querySelector(`#devList .dev[data-ip="${CSS.escape(ip)}"]`);
  function tilbake(bytt) {
    const ip = S.activeDev && S.activeDev.address, d = sist; sist = null;
    return ut(bytt, ip ? () => (d && d.ip === ip && d.finn && d.finn()) || rad(ip)() : null);
  }

  /* There is one NABE, and he comes along. When the page changes he jumps from where he stood to where he stands now: he gathers himself,
     goes in an arc, and lands a little hard. `fra` is where he was, found with nabe(), before the page changed; `til` holds him now.
     His brothers do the same. */
  function nabe(e) {
    const s = e && (e.matches('svg') ? e : e.querySelector('svg:is(.nabe,.nabo-fig,.nabu-fig)')), r = s && s.getBoundingClientRect();
    return r && r.width > 6 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth ? {x: r.x, y: r.y, w: r.width, h: r.height, s} : null;
  }
  const iLufta = new Map();
  const ER_NABE = {gate: 1, brandMark: 1}, FARGER = ['--fg', '--bg', '--warn'];
  function hopp(fra, til, ms = 640, vent = 0) {
    const hvem = til && til.id || 'gate', a = fra, b = nabe(til);
    // Called back before he has landed: he is where he was going, and jumps from there.
    for (const [k, land] of iLufta) if (k === hvem || ER_NABE[k] && ER_NABE[hvem]) land();
    if (!a || !b || bevegelseAv()) { if (a) a.s.style.opacity = ''; return; }
    const B = Math.max(a.w, b.w), e = document.createElement('span'), m = nabeMerke(), tegning = (a.w > b.w ? a.s : b.s).cloneNode(true); tegning.style.cssText = `display:block;width:${B}px;height:${B}px`;
    e.className = `${m && tegning.classList.contains('nabe') ? m.className.replace('brand-mark', '') : ''} vei-nabe`; e.setAttribute('aria-hidden', 'true'); e.style.width = e.style.height = `${B}px`; e.append(tegning);
    // White on the night sky and black in the line at the top: outside those places he had the colours of the page from the first moment.
    const fA = FARGER.map((f) => getComputedStyle(a.s).getPropertyValue(f)), fB = FARGER.map((f) => getComputedStyle(b.s).getPropertyValue(f)); FARGER.forEach((f, i) => tegning.style.setProperty(f, fA[i])); let ny = null;
    if (fA.join() !== fB.join()) { ny = tegning.cloneNode(true); FARGER.forEach((f, i) => ny.style.setProperty(f, fB[i])); ny.style.position = 'absolute'; ny.style.inset = '0'; e.append(ny); ny.animate([{opacity: 0}, {opacity: 0, offset: .45}, {opacity: 1, offset: .8}, {opacity: 1}], {duration: ms, delay: vent, fill: 'both'}); }
    const p = {x: a.x + a.w / 2, y: a.y + a.h, s: a.w / B}, q = {x: b.x + b.w / 2, y: b.y + b.h, s: b.w / B}, langt = Math.hypot(q.x - p.x, q.y - p.y), H = klem(26, langt * .24, 170), lut = Math.sign(q.x - p.x || 1) * klem(6, langt / 34, 17), N = 22, bilder = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, v = klem(0, (u - .13) / .67, 1), f = v < 1 ? v : 1, oppe = 4 * f * (1 - f), ned = klem(0, (u - .8) / .2, 1);
      const foran = u < .13 ? Math.sin(u / .13 * Math.PI / 2) : Math.max(0, 1 - f * 9), lander = ned > 0 && ned < 1 ? Math.sin(ned * Math.PI * 1.5) * (1 - ned) : 0;
      const hoy = 1 - .2 * foran + .09 * oppe - .3 * lander, bred = 1 + .14 * foran - .06 * oppe + .2 * lander, s = p.s + (q.s - p.s) * f;
      bilder.push({offset: u, transform: `translate(${(p.x + (q.x - p.x) * f - B / 2).toFixed(1)}px,${(p.y + (q.y - p.y) * f - H * oppe - B).toFixed(1)}px) rotate(${(lut * Math.sin(f * Math.PI * 2) * .6).toFixed(2)}deg) scale(${(s * bred).toFixed(4)},${(s * hoy).toFixed(4)})`});
    }
    a.s.style.opacity = b.s.style.opacity = '0'; document.body.append(e);
    const an = e.animate(bilder, {duration: ms, delay: vent, easing: 'linear', fill: 'both'}), ferdig = () => { if (iLufta.get(hvem) === ferdig) iLufta.delete(hvem); b.s.style.opacity = ''; a.s.style.opacity = ''; e.remove(); };
    iLufta.set(hvem, ferdig);
    // In a change of page he starts when the two pictures are there, not while the new one is being made.
    if (naa) { e.style.viewTransitionName = 'vei-nabe'; an.pause(); const start = () => an.play(); naa.ready.then(start, start); }
    // The street moves under him while he is in the air: he lands where he stands now, and not where he stood.
    const etter = () => { if (iLufta.get(hvem) !== ferdig) return; const r = b.s.isConnected && b.s.getBoundingClientRect(), u = klem(0, ((Number(an.currentTime) - vent) / ms - .13) / .67, 1); if (r && r.width) e.style.translate = `${((r.x + r.width / 2 - q.x) * u).toFixed(1)}px ${((r.y + r.height - q.y) * u).toFixed(1)}px`; requestAnimationFrame(etter); };
    if (hvem === 'gate') requestAnimationFrame(etter);
    an.finished.then(ferdig, ferdig); setTimeout(ferdig, ms + vent + 1600);
  }

  /* The same things in another order: cards that become lines, a group that is folded, a filter. Each thing goes to where it belongs now,
     so that it can be followed, and what is not wanted any more lets go where it stood. `velger` is what can be followed on the page. */
  function omstokk(velger, gjor) {
    if (rolig() || naa) { gjor(); return; }
    const navn = new Map(), satt = []; let n = 0;
    const merk = () => {
      const brukt = new Set(), topp = (document.querySelector('.pane-main') || document.body).getBoundingClientRect().top;
      for (const e of document.querySelectorAll(velger)) {
        const r = e.getBoundingClientRect(); if (!r.width || r.top < topp || r.top > innerHeight - 40) continue;      // half under the top bar it stays where it is
        const k = e.dataset.key || `${e.classList[0]} ${(e.querySelector('[data-grupper]') || {dataset: {}}).dataset.grupper || ''}`; if (brukt.has(k)) continue;
        if (!navn.has(k)) { if (n > 44) continue; navn.set(k, `ting-${n++}`); }
        brukt.add(k); e.style.viewTransitionName = navn.get(k); satt.push(e);
      }
    };
    const tom = () => satt.splice(0).forEach((e) => { e.style.viewTransitionName = ''; });
    merk(); gaa('vei-om', () => { tom(); gjor(); merk(); ro(); }, () => {}).then(tom);
  }
  /* A panel that comes in or goes out. Done at once it felt like a blow: the page became a third narrower from one picture to the next.
     Beside a drawing the panel moves for real, and the drawing is made anew for every width on the way. That takes a couple of
     milliseconds, so the parts move closer together and the ducts get shorter, sharp all the time and never two pictures at once.
     Beside anything else the browser moves the two pictures. */
  let glid = null;
  function plass(gjor, kommer) {
    if (glid) glid.ferdig();
    if (rolig() || naa || ROT.classList.contains('sidebytte')) { gjor(); return; }
    const side = document.querySelector('.pane-side'), felt = side && side.parentElement, sk = window.nabeSkjema, tegning = document.querySelector('#skjemaWrap:not([hidden]) .sk-lerret');
    if (!side || !tegning || !sk || !sk.nyBredde) { plassBilder(gjor); return; }
    if (kommer) gjor();
    const deler = [document.querySelector('.splitter[data-pane=side]'), side].filter((e) => e && e.getClientRects().length), d = deler.reduce((n, e) => n + e.getBoundingClientRect().width, 0);
    if (d < 8) { if (!kommer) gjor(); return; }
    felt.classList.add('glir');
    const inn = [{marginRight: `${-d}px`, opacity: 0}, {opacity: 1, offset: .55}, {marginRight: '0px', opacity: 1}], bev = side.animate(kommer ? inn : [inn[2], {opacity: 0, offset: .7}, {...inn[0]}], {duration: kommer ? 440 : 340, easing: 'cubic-bezier(.45,.05,.15,1)', fill: 'both'});
    let gaar = true; const ramme = () => { if (!gaar) return; sk.nyBredde(1); requestAnimationFrame(ramme); };
    glid = {ferdig: () => { if (!gaar) return; gaar = false; glid = null; if (!kommer) gjor(); bev.cancel(); sk.nyBredde(1); requestAnimationFrame(() => { if (!glid) felt.classList.remove('glir'); }); }};
    requestAnimationFrame(ramme); bev.finished.then(glid.ferdig, () => {}); setTimeout(glid.ferdig, 900);
  }
  /* The device list folds to a strip and out again: the same, from the other side. */
  function liste(gjor) {
    if (glid) glid.ferdig();
    const dev = document.querySelector('.pane-devices'), felt = dev && dev.parentElement, sk = window.nabeSkjema;
    if (rolig() || naa || ROT.classList.contains('sidebytte')) { gjor(); return; }
    if (!dev || !sk || !document.querySelector('#skjemaWrap:not([hidden]) .sk-lerret')) { plassBilder(gjor); return; }
    // The strip has a width that no animation is let past, so it is set by hand for each picture. It is held where it was while the page is
    // told, or the drawing would have been made for the new width a picture too early.
    const FELT = ['flex', 'min-width', 'max-width', 'width'], bred = (w) => FELT.forEach((n) => dev.style.setProperty(n, n === 'flex' ? `0 0 ${w}px` : `${w}px`, 'important')), fri = () => FELT.forEach((n) => dev.style.removeProperty(n));
    const a = dev.getBoundingClientRect().width; bred(a); gjor(); fri(); const b = dev.getBoundingClientRect().width; if (Math.abs(a - b) < 8) { sk.nyBredde(1); return; }
    felt.classList.add('glir'); const inni = document.getElementById('devList'); if (inni) inni.animate([{opacity: 0}, {opacity: 1}], {duration: 300, easing: 'ease-out'});
    const t0 = performance.now(), mykt = (u) => u * u * (3 - 2 * u) * .4 + (1 - Math.pow(1 - u, 3)) * .6;
    let gaar = true; const ramme = (t) => { if (!gaar) return; const u = klem(0, (t - t0) / 420, 1); if (u >= 1) { glid.ferdig(); return; } bred((a + (b - a) * mykt(u)).toFixed(1)); sk.nyBredde(1); requestAnimationFrame(ramme); };
    glid = {ferdig: () => { if (!gaar) return; gaar = false; glid = null; fri(); sk.nyBredde(1); requestAnimationFrame(() => { if (!glid) felt.classList.remove('glir'); }); }};
    bred(a); sk.nyBredde(1); requestAnimationFrame(ramme); setTimeout(glid.ferdig, 900);
  }
  const PLASS = [['.pane-main', 'plass-m'], ['.pane-side', 'plass-s'], ['.pane-devices', 'plass-v']];
  function plassBilder(gjor) {
    const satt = [], merk = () => PLASS.forEach(([v, n]) => { const e = document.querySelector(v); if (e && e.getClientRects().length) { e.style.viewTransitionName = n; satt.push(e); } }), tom = () => satt.splice(0).forEach((e) => { e.style.viewTransitionName = ''; });
    merk(); gaa('vei-plass', () => { tom(); gjor(); merk(); }, () => {}).then(tom);
  }
  // What is new on the page would have built itself up; here it has come from somewhere, and is there.
  const ro = () => { for (const a of (document.querySelector('.pane-main') || document.body).getAnimations({subtree: true})) { const t = a.effect && a.effect.getComputedTiming(); if (t && t.iterations !== Infinity) try { a.finish(); } catch { /* it has no end to go to */ } } };
  /* The same page said in another way: the one picture goes over in the other, and nothing else happens. */
  function mykt(gjor) { if (rolig() || naa) { gjor(); return; } gaa('vei-mykt', () => { gjor(); ro(); }, () => {}, true); }

  /* A window that opens comes from the side it was asked for from, and goes back that way. From the keyboard it comes from below. */
  const oppe = () => document.querySelector('.gs-overlay:not([hidden])');
  addEventListener('pointerdown', (e) => {
    if (e.button || oppe()) return;
    ROT.style.setProperty('--fra-x', `${Math.round((e.clientX - innerWidth / 2) * .09)}px`); ROT.style.setProperty('--fra-y', `${Math.round((e.clientY - innerHeight * .42) * .09)}px`);
  }, {capture: true, passive: true});
  addEventListener('keydown', (e) => { if (e.key !== 'Escape' && !oppe()) { ROT.style.removeProperty('--fra-x'); ROT.style.removeProperty('--fra-y'); } }, {capture: true, passive: true});

  function lys(farge) {
    const p = document.querySelector('.pane-main'); if (!p) return;
    const e = document.createElement('i'); e.className = 'vei-lys'; e.setAttribute('aria-hidden', 'true'); e.style.background = farge; p.append(e);
    const a = e.animate([{opacity: .9}, {opacity: 0}], {duration: 560, easing: 'cubic-bezier(.3,.1,.3,1)', fill: 'forwards'});
    a.finished.then(() => e.remove(), () => e.remove()); setTimeout(() => e.remove(), 1500);
  }

  window.nabeVei = {inn, ut, omstokk, mykt, plass, liste, nabe, hopp, enhet, tilbake, rekt, slipp, get gaar() { return !!naa; }};
})();
