/* NABE: the step list on the plant page. Which controller is being read, which are waiting, which answered and how
   long it took, in words. It replaces the single «reading the plant» bar: on a plant with many controllers that bar
   says something is happening, not where it is stuck. */
(function lesing() {
  'use strict';
  const START = new Map(), TID = new Map(), PST = new Map();
  const LS = {apen: false};
  const na = () => performance.now();

  const begynn = (ip) => { if (ip && !START.has(ip) && !S.cache[ip]) START.set(ip, na()); };
  foer('prefetchOne', (dev) => begynn(dev && dev.address));
  foer('kortFramdrift', (ip, pst, ukjent) => { begynn(ip); PST.set(ip, ukjent ? null : Math.max(0, Math.min(100, pst))); });
  etter('cachePoints', (r, ip) => {
    if (START.has(ip)) { TID.set(ip, na() - START.get(ip)); START.delete(ip); }
    PST.delete(ip);
  });

  const tekstTid = (ms) => {
    const s = ms / 1000;
    if (s >= 90) return T(`${Math.floor(s / 60)} min ${Math.round(s % 60)} s`, `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);
    const t = s < 10 ? s.toFixed(1) : String(Math.round(s));
    return T(t.replace('.', ',') + ' s', t + ' s');
  };

  function rader() {
    const med = S.devices.filter((d) => S.cache[d.address] || skalForhaandsleses(d));
    return med.map((d) => {
      const ip = d.address;
      let tilstand = 'venter';
      if (S.cache[ip]) tilstand = 'lest';
      else if (PRE.failed.has(ip)) tilstand = 'feilet';
      else if (PRE.jobs.has(ip) || (S._lastere && S._lastere[ip])) tilstand = 'leser';
      if (tilstand === 'feilet') START.delete(ip);
      return {d, ip, tilstand};
    });
  }

  const ORD = {venter: ['venter', 'waiting'], leser: ['leser', 'reading'], lest: ['lest', 'read'], feilet: ['svarte ikke', 'no answer']};
  const MERKE = {
    venter: '<path d="M4 8h8"/>',
    leser: '<circle cx="8" cy="8" r="5.5" class="ls-spor"/><path d="M8 2.5a5.5 5.5 0 0 1 5.5 5.5" class="ls-bue"/>',
    lest: '<path d="M3 8.5l3.2 3.2L13 4.8" class="ls-hake" pathLength="1"/>',
    feilet: '<path d="M4 4l8 8M12 4l-8 8"/>',
  };

  function rad(r) {
    const ip = r.ip, navn = r.d.object_name || T('Enhet ', 'Device ') + r.d.device_instance;
    const adr = String(ip).replace(/^(mb|kx):/, '');
    let hoyre = '';
    if (r.tilstand === 'lest') {
      const n = (S.cache[ip] || []).length;
      hoyre = `${n} ${T(n === 1 ? 'punkt' : 'punkter', n === 1 ? 'point' : 'points')}${TID.has(ip) ? ' · ' + tekstTid(TID.get(ip)) : ''}`;
    } else if (r.tilstand === 'leser') {
      const p = PST.get(ip);
      hoyre = `${typeof p === 'number' ? Math.round(p) + ' % · ' : ''}${START.has(ip) ? tekstTid(na() - START.get(ip)) : ''}`;
    }
    const p = PST.get(ip);
    return `<li class="ls-rad ${r.tilstand}" data-nokkel="${esc(ip)}">
      <button type="button" class="ls-valg" data-les-aapne="${esc(ip)}"><svg class="ls-merke" viewBox="0 0 16 16" aria-hidden="true">${MERKE[r.tilstand]}</svg><b>${esc(navn)}</b><small>${esc(adr)}</small><em>${T(ORD[r.tilstand][0], ORD[r.tilstand][1])}</em><u>${hoyre}</u></button>
      ${r.tilstand === 'feilet' ? `<button type="button" class="ls-igjen" data-les-igjen="${esc(ip)}">${T('Prøv igjen', 'Try again')}</button>` : ''}
      ${r.tilstand === 'leser' && typeof p === 'number' ? `<i class="ls-strek" style="transform:scaleX(${(p / 100).toFixed(3)})"></i>` : ''}</li>`;
  }

  let ferdigSiden = 0;
  function inne() {
    const alle = rader();
    if (!alle.length) return '';
    const ant = (t) => alle.filter((r) => r.tilstand === t).length;
    const lest = ant('lest'), feilet = ant('feilet'), leser = ant('leser'), venter = ant('venter');
    const gaar = leser > 0 || (PRE.on && venter > 0 && !S.scanJob);
    // Nothing left to say: one controller, or all read without this session having timed any of them.
    if (!gaar && !feilet && (alle.length < 2 || !TID.size)) return '';
    // Alt lest og ingen feil: raden har sagt sitt, og viker plassen etter et halvt minutt.
    if (gaar || feilet || LS.apen) ferdigSiden = 0;
    else if (!ferdigSiden) ferdigSiden = Date.now();
    else if (Date.now() - ferdigSiden > 30000) return '';
    const sum = [...TID.values()].reduce((a, b) => Math.max(a, b), 0);
    const tittel = gaar ? T('Leser anlegget', 'Reading the plant') : feilet ? T(`${feilet} svarte ikke`, `${feilet} did not answer`) : T(`${lest} enheter lest`, `${lest} devices read`);
    const under = gaar ? T(`${lest} av ${alle.length} lest`, `${lest} of ${alle.length} read`) : sum ? T(`tregeste brukte ${tekstTid(sum)}`, `slowest took ${tekstTid(sum)}`) : '';
    const vis = gaar || LS.apen;
    let liste = '';
    if (vis) {
      // On a big plant: the ones at work and the ones that failed, the latest read, and how many are waiting.
      let utvalg = alle, resten = 0;
      if (gaar && alle.length > 10) {
        const viktig = alle.filter((r) => r.tilstand === 'leser' || r.tilstand === 'feilet');
        const ferdige = alle.filter((r) => r.tilstand === 'lest').slice(-3);
        const neste = alle.filter((r) => r.tilstand === 'venter').slice(0, 3);
        utvalg = alle.filter((r) => viktig.includes(r) || ferdige.includes(r) || neste.includes(r));
        resten = alle.length - utvalg.length;
      }
      liste = `<ol class="ls-liste">${utvalg.map(rad).join('')}</ol>${resten ? `<p class="ls-resten">${T(`og ${resten} til`, `and ${resten} more`)}</p>` : ''}`;
    }
    return `<div class="ls-hode"><b>${tittel}</b><span>${under}</span>${gaar ? '' : `<button type="button" data-les-vis aria-expanded="${vis}">${vis ? T('Skjul', 'Hide') : T('Vis', 'Show')}</button>`}</div>${liste}`;
  }

  window.nabeLesing = {
    html: () => `<div class="ls-rot">${inne()}</div>`,
    tider: TID,
  };

  let sist = '';
  function frisk() {
    if (document.hidden) return;
    const el = document.querySelector('.tom-hjem .ls-rot');
    if (!el) return;
    const ny = inne();
    if (ny === sist && el.firstChild) return;
    sist = ny;
    morfInn(el, ny);
  }
  setInterval(frisk, 500);

  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('.ls-rot [data-les-aapne], .ls-rot [data-les-igjen], .ls-rot [data-les-vis]');
    if (!t) return;
    if (t.hasAttribute('data-les-vis')) { LS.apen = !LS.apen; frisk(); return; }
    if (t.dataset.lesIgjen) { PRE.failed.delete(t.dataset.lesIgjen); prefetchTick(); frisk(); return; }
    selectDevice(t.dataset.lesAapne);
  });
})();
