/* NABE - to enheter ved siden av hverandre.

   To aggregater av samme slag skal ha de samme punktene og de samme innstillingene, og når det ene virker og det andre
   ikke, er spørsmålet hva som er ulikt. Punktene pares på det taggen sier når nettet, bygget og systemnummeret er tatt
   bort: A_360_001_RT401 og +B01=360.002-RT401 er det samme punktet to steder. Systemene pares først på nummer, så på hvor
   mange punkter de har til felles.

   Det som er stilt ulikt står øverst, for det er som regel det man leter etter. To målinger er alltid litt ulike, så de
   kommer etterpå. Et helt system som bare finnes det ene stedet er én linje, ikke førti. */
'use strict';

(function sammenlign() {
  const lag = document.getElementById('cmpOverlay');
  if (!lag) return;
  const MAKS = 400;
  const MAALT = new Set(['pv', 'paadrag', 'drift', 'start', 'alarm', 'virkningsgrad']);
  const tolk = (p) => (window.nabeSkjema ? window.nabeSkjema.tolkPunkt(p) : {sys: '', rolle: 'annet'});
  const erMaaling = (p) => { const r = tolk(p).rolle; return MAALT.has(r) || (r === 'annet' && !/-value$/.test(p.type || '')); };
  const nr = (s) => /^\d+\.\d+$/.test(s || '');
  /* Systemnummeret i navnet. Et rompunkt på et aggregat (A_360_001_A118_RT04) hører til aggregatet her, ikke bare til rommet. */
  const sysAv = (p) => {
    const s = tolk(p).sys; if (nr(s)) return s;
    const m = [...String(p.name || '').matchAll(/(?<![0-9A-Za-z])([2-7]\d\d)[._](\d{2,3})(?![0-9])/g)].pop();
    return m ? `${m[1]}.${m[2]}` : '';
  };

  /* Det som står etter systemnummeret i navnet. Uten systemnummer gjelder navnet, uten det alle på enheten begynner med. */
  function haleAv(p, sys, felles) {
    const n = String(p.name || '').trim(), stat = /\d{6}[._]\d{4}[._]\d{3}[._](.+)$/.exec(n);
    if (stat) return stat[1];                     // 100501_3601_001_04_RTA04_PV beside 100502_3601_001_04_RTA04_PV
    if (nr(sys)) {
      const [a, b] = sys.split('.'), re = new RegExp(`(?<!\\d)${a}[^0-9A-Za-z]{0,2}0*${Number(b)}(?!\\d)`, 'g');
      let m, slutt = -1;
      while ((m = re.exec(n))) slutt = m.index + m[0].length;
      const hale = slutt > 0 ? n.slice(slutt).replace(/^[^A-Za-zÆØÅæøå0-9]+/, '') : '';
      if (hale) return hale;
    }
    return (felles && n.startsWith(felles) ? n.slice(felles.length) : n) || p.objid;
  }

  const DELT = new WeakMap();
  function deler(ip) {
    const liste = S.cache[ip] || [];
    let d = DELT.get(liste);
    if (d && d.antall === liste.length) return d;
    d = new Map(); d.antall = liste.length; d.flat = new Set();
    const felles = commonNamePrefix(liste);
    for (const p of liste) {
      if (p.type === 'device') continue;
      const sys = sysAv(p), hale = haleAv(p, sys, felles);
      const del = d.get(sys) || d.set(sys, new Map()).get(sys), grunn = hale.toLowerCase().replace(/[^a-zæøå0-9]+/g, '.');
      let k = grunn, i = 1;
      while (del.has(k)) k = grunn + '#' + ++i;
      del.set(k, {p, hale});
      d.flat.add(sys.split('.')[0] + '|' + k);
    }
    DELT.set(liste, d);
    return d;
  }

  /* Hvilket system hører sammen med hvilket: samme nummer først, så det av samme slag som ligner mest. Rom hører til sitt eget
     nummer: rom 109 er ikke rom 210, selv om de har de samme punktene. */
  function par(A, B) {
    const ut = [], fri = new Set(B.keys()), tatt = new Set(), kand = [];
    for (const s of A.keys()) if (fri.has(s)) { ut.push([s, s]); fri.delete(s); tatt.add(s); }
    for (const a of A.keys()) {
      if (tatt.has(a) || !/^[34]\d\d\./.test(a)) continue;
      for (const b of fri) {
        if (b.split('.')[0] !== a.split('.')[0]) continue;
        const x = A.get(a), y = B.get(b);
        let n = 0;
        for (const k of x.keys()) if (y.has(k)) n++;
        if (n > 1 && n / Math.min(x.size, y.size) >= 0.3) kand.push([n, a, b]);
      }
    }
    kand.sort((p, q) => q[0] - p[0]);
    for (const [, a, b] of kand) if (!tatt.has(a) && fri.has(b)) { tatt.add(a); fri.delete(b); ut.push([a, b]); }
    for (const a of A.keys()) if (!tatt.has(a)) ut.push([a, null]);
    for (const b of fri) ut.push([null, b]);
    return ut.sort((p, q) => NORSK.compare(p[0] || p[1] || '', q[0] || q[1] || ''));
  }

  const likt = (a, b) => (typeof a.value === 'number' && typeof b.value === 'number' ? Math.abs(a.value - b.value) < 1e-9 : String(a.value) === String(b.value));

  function data(ipA, ipB) {
    const A = deler(ipA), B = deler(ipB), ut = {innst: [], maal: [], bareA: [], bareB: [], like: [], ulest: []}, tom = new Map();
    const alene = (liste, sys, del, ip) => {
      if (sys || del.size > 12) liste.push({sys: sys || T('Uten systemnummer', 'Without a system number'), n: del.size});
      else for (const v of del.values()) liste.push({sys, hale: v.hale, p: v.p, ip});
    };
    for (const [a, b] of par(A, B)) {
      if (a === null) { alene(ut.bareB, b, B.get(b), ipB); continue; }
      if (b === null) { alene(ut.bareA, a, A.get(a), ipA); continue; }
      const x = A.get(a) || tom, y = B.get(b) || tom, sys = a === b ? a : `${a} ${T('mot', 'against')} ${b}`;
      if (![...x.keys()].some((k) => y.has(k))) { alene(ut.bareA, a, x, ipA); alene(ut.bareB, b, y, ipB); continue; }   // samme nummer, men ikke det samme
      for (const [k, v] of x) {
        const w = y.get(k);
        if (!w) { ut.bareA.push({sys: a, hale: v.hale, p: v.p, ip: ipA}); continue; }
        // Two that were not read are not two alike
        (v.p.unread || w.p.unread ? ut.ulest : likt(v.p, w.p) ? ut.like : erMaaling(v.p) ? ut.maal : ut.innst).push({sys, hale: v.hale, a: v.p, b: w.p, ip: ipA});
      }
      for (const [k, w] of y) if (!x.has(k)) ut.bareB.push({sys: b, hale: w.hale, p: w.p, ip: ipB});
    }
    return ut;
  }

  const tall = (n, en, flere) => `${n} ${n === 1 ? en : flere}`;
  const verdi = (p) => esc(verdiOrd(p));
  const forskjell = (a, b) => {
    if (typeof a.value !== 'number' || typeof b.value !== 'number' || stateTextFor(a)) return '';
    const d = b.value - a.value;
    return esc((d > 0 ? '+' : '') + fmtVal(Math.abs(d) >= 100 ? Math.round(d) : Number(d.toPrecision(3))).t);
  };
  const navn = (r) => { const p = r.a || r.p, reg = p && p.modbus && punktNavn(p) !== p.name ? punktNavn(p) : ''; return `<span class="cmp-navn">${r.sys ? `<s>${esc(r.sys)}</s>` : ''}${esc(reg || r.hale || '')}</span>`; };
  const rad = (r, side) => {
    if (r.n) return `<div class="cmp-rad cmp-helt">${navn(r)}<span class="cmp-v">${side ? '' : esc(T(tall(r.n, 'punkt', 'punkter'), tall(r.n, 'point', 'points')))}</span><span class="cmp-v">${side ? esc(T(tall(r.n, 'punkt', 'punkter'), tall(r.n, 'point', 'points'))) : ''}</span><span></span></div>`;
    const p = r.a || r.p;
    return `<button type="button" class="cmp-rad" data-ip="${esc(r.ip)}" data-o="${esc(p.objid)}" title="${esc([punktNavn(p), p.description].filter(Boolean).join('\n'))}">${navn(r)}`
      + `<span class="cmp-v">${r.a ? verdi(r.a) : side ? '' : verdi(p)}</span><span class="cmp-v">${r.b ? verdi(r.b) : side ? verdi(p) : ''}</span>`
      + `<span class="cmp-merke">${r.a ? forskjell(r.a, r.b) : ''}</span></button>`;
  };
  const gruppe = (tittel, rader, side) => (rader.length ? `<div class="cmp-gr"><b>${esc(tittel)}</b><span>${rader.reduce((n, r) => n + (r.n || 1), 0)}</span></div>`
    + rader.slice(0, MAKS).map((r) => rad(r, side)).join('')
    + (rader.length > MAKS ? `<div class="gs-empty">${T(`${rader.length - MAKS} til`, `${rader.length - MAKS} more`)}</div>` : '') : '');

  function tegn() {
    const ipA = $('cmpA').value, ipB = $('cmpB').value, body = $('cmpBody'), meta = $('cmpMeta');
    if (!ipA || !ipB || ipA === ipB) {
      meta.textContent = '';
      body.innerHTML = `<div class="gs-empty">${T('Velg to forskjellige enheter.', 'Pick two different devices.')}</div>`;
      return;
    }
    const d = data(ipA, ipB), nA = navnPaaEnhet(ipA), nB = navnPaaEnhet(ipB), bare = $('cmpBareUlike').checked;
    const antall = (l) => l.reduce((n, r) => n + (r.n || 1), 0), felles = d.innst.length + d.maal.length + d.like.length, ul = d.ulest.length;
    const ulike = [d.innst.length && T(tall(d.innst.length, 'innstilling', 'innstillinger'), tall(d.innst.length, 'setting', 'settings')), d.maal.length && T(tall(d.maal.length, 'måling', 'målinger'), tall(d.maal.length, 'reading', 'readings'))].filter(Boolean).join(T(' og ', ' and '));
    meta.textContent = felles
      ? T(`${tall(felles, 'punkt', 'punkter')} finnes begge steder, ${ulike ? `av dem er ${ulike} ulike` : 'og alt er likt'}.`, `${tall(felles, 'point is', 'points are')} in both, ${ulike ? `of which ${ulike} differ` : 'and all of it is alike'}.`) + (ul ? T(` ${ul} til kan ikke sammenlignes, for verdien er ikke lest på begge.`, ` ${ul} more cannot be compared, as the value has not been read in both.`) : '')
      : ul ? T(`${tall(ul, 'punkt', 'punkter')} finnes begge steder, men verdien er ikke lest på begge.`, `${tall(ul, 'point is', 'points are')} in both, but the value has not been read in both.`) : T('De to har ingen punkter til felles. Velg to som styrer samme slags anlegg.', 'The two have no points in common. Pick two that run the same kind of plant.');
    const kropp = gruppe(T('Innstillinger som er ulike', 'Settings that differ'), d.innst)
      + gruppe(T('Målinger som er ulike', 'Readings that differ'), d.maal)
      + gruppe(T(`Bare i ${nA}`, `Only in ${nA}`), d.bareA, 0) + gruppe(T(`Bare i ${nB}`, `Only in ${nB}`), d.bareB, 1)
      + gruppe(T('Ikke lest på begge', 'Not read in both'), d.ulest) + (bare ? '' : gruppe(T('Like', 'Alike'), d.like));
    const kol = (n) => `<span class="cmp-v" title="${esc(n)}">${esc(n)}</span>`;
    body.innerHTML = kropp ? `<div class="cmp-rad cmp-hode"><span></span>${kol(nA)}${kol(nB)}<span class="cmp-merke">${T('Forskjell', 'Difference')}</span></div>${kropp}`
      : `<div class="gs-empty">${antall(d.like) ? T('Ingen forskjeller. De to er like.', 'No differences. The two are alike.') : T('Ingenting å sammenligne.', 'Nothing to compare.')}</div>`;
    body.scrollTop = 0;
  }

  /* Den som ligner mest på denne: hvor stor del av punktene de to har til felles. */
  function likest(ip, andre) {
    const mine = deler(ip).flat;
    let best = null;
    for (const d of andre) {
      if (d.address === ip) continue;
      const dens = deler(d.address).flat;
      let n = 0;
      for (const k of dens) if (mine.has(k)) n++;
      const lik = n / Math.max(1, mine.size + dens.size - n);
      if (!best || lik > best.lik) best = {ip: d.address, lik};
    }
    return best && best.ip;
  }

  function aapne(fra) {
    const lest = S.devices.filter((d) => (S.cache[d.address] || []).length);
    if (lest.length < 2) { toast(T('Åpne minst to enheter først. Sammenligningen bruker det som er lest.', 'Open at least two devices first. The comparison uses what has been read.'), true); return; }
    const a = (lest.find((d) => d.address === fra) || lest.find((d) => S.activeDev && d.address === S.activeDev.address) || lest[0]).address, b = likest(a, lest);
    for (const [id, valgt] of [['cmpA', a], ['cmpB', b]]) {
      $(id).innerHTML = lest.map((d) => `<option value="${esc(d.address)}">${esc([enhNavn(d), utenPrefiks(d.address)].filter(Boolean).join(', '))}</option>`).join('');
      $(id).value = valgt;
    }
    lag.hidden = false;
    tegn();
  }
  const lukk = () => { lag.hidden = true; };

  for (const id of ['cmpA', 'cmpB', 'cmpBareUlike']) $(id).addEventListener('change', tegn);
  $('cmpBody').addEventListener('click', (e) => { const r = e.target.closest('[data-o]'); if (r) { lukk(); gaaTilPunkt(r.dataset.ip, r.dataset.o); } });
  window.openSammenlign = aapne;
  window.closeSammenlign = lukk;
  window.nabeSammenlign = {data, likest, par, deler};
})();
