/* NABE - the search as a place.

   While a plant is being looked for there is nothing to show of it yet, and an empty page says that nothing is happening. So the
   middle of the screen is the street outside it (nabe-gata.js). The house stands dark with a window for everybody who was home the
   last time, NABE shines a torch along the wall, and a window is lit the moment somebody answers. A plant that is new is built as
   it is found. Those who do not answer are seen for what they are: windows that stay dark.

   Before any plant is chosen it is the same street, further off: the houses are the plants NABE knows, lit where somebody can be
   reached, and a press on one goes there.

   The name stands where it will stand on the page of the plant, so when the search is over the wall comes closer, the page is built
   behind it, and the name has not moved. If nobody answers, this is where it says why, and what can be done. */
'use strict';

(function lete() {
  const L = {rot: null, paa: false, hviler: false, mot: '', omr: [], key: '', kjente: [], like: new Set(), t0: 0, slutt: 0, timer: 0, tom: false, runde: 0};
  const pane = () => document.querySelector('.pane-main');
  const iOmr = (ip) => L.omr.some((o) => o === ip || ipIOmraade(ip, o));
  const vert = (d) => (erBacnet(d) ? String(d.address).split(':')[0] : d.ip || '');
  const funnet = () => S.devices.filter((d) => L.omr.includes(d._range) || iOmr(vert(d)));

  function lag() {
    if (L.rot && L.rot.isConnected) return;
    L.rot = document.createElement('section'); L.rot.id = 'leteScene'; L.rot.className = 'le-scene'; L.rot.hidden = true;
    L.rot.innerHTML = `<div class="le-gate"></div><div class="le-hud"><h2></h2><p class="le-sum" role="status"></p><ul class="le-prot"></ul><p class="le-oving" hidden>${T('Ingen anlegg i nærheten?', 'No plant within reach?')} <button type="button" data-oving="1">${T('Prøv øvingsbygget', 'Try the practice building')}</button></p><div class="le-spill"></div></div><div class="le-tom" hidden></div>`;
    pane().append(L.rot);
  }
  const G = () => window.nabeGata, el = (s) => L.rot.querySelector(s);
  // The street has one picture at a time. When the topology is open it is there.
  const ledig = () => { const k = document.getElementById('kartOverlay'); return !k || k.hidden; };
  function koble() { G().paaNytt(); G().koble(el('.le-gate'), {enhet: (id) => { if (S.devices.some((d) => d.address === id)) window.nabeVei.inn(G().rutAv(id), () => { skjul(); return selectDevice(id); }, {ip: id, lys: '#ffdc93', hjorne: 10}); }, hus: (k) => { if (L.hviler) gaaTil(k); }, kort: () => {}, tomt: () => {}, aapne: () => {}}); G().inn({t: 150, h: 0, v: 0, b: 6, z: L.hviler ? 1.7 : 2.5, tid: 0}); L.koblet = true; }
  // A house in the street is a plant to go to. One that nobody can reach says so, and the way there is looked for all the same.
  function gaaTil(k) { if (!S.connected || document.body.classList.contains('skanner')) return; $('rangeInput').value = k.split(' ').join(', '); const m = (MINNE[k] || {}).modus; if (m && [...$('modeSel').options].some((o) => o.value === m)) $('modeSel').value = m; runScan(); }

  function start(omraader) {
    if (!omraader || !omraader.length || !pane()) return;
    const key = omraader.slice().sort().join(' '), igjen = L.paa && !L.hviler && L.key === key; Object.assign(L, {omr: omraader.slice(), key, t0: igjen ? L.t0 : performance.now(), slutt: 0, tom: false}); const runde = ++L.runde;
    // The second try at a plant that was silent is the same search, seen from the same place.
    if (igjen) { el('.le-tom').hidden = true; el('.le-hud').hidden = false; if (window.nabeKart) window.nabeKart.tilstandNaa.skann = nokler().length > 1 ? null : {key}; clearInterval(L.timer); L.timer = setInterval(tikk, 260); return; }
    const m = (typeof MINNE !== 'undefined' && MINNE) || {}, sted = m[L.key] || Object.values(m).find((s) => (s.ranges || []).length && L.omr.every((o) => s.ranges.includes(o)));
    L.kjente = (sted && sted.enheter || []).filter((e) => e.address && iOmr(utenPrefiks(e.address).split(/[:/]/)[0])).slice(0, 400);
    const tall = new Map(); for (const e of L.kjente) tall.set(e.object_name, (tall.get(e.object_name) || 0) + 1); L.like = new Set([...tall].filter(([, n]) => n > 1).map(([n]) => n));
    // The scan clears the list a moment after it has begun. Until then the plant that was open is still the page.
    const vent = () => { if (runde !== L.runde || L.slutt) return; if (document.body.classList.contains('skanner') && kanVises()) { vis(); return; } if (performance.now() - L.t0 < 4000) setTimeout(vent, 90); };
    if (L.paa && L.hviler) { vis(); return; }           // the street is there already: the camera goes to the house
    setTimeout(vent, 60);
  }
  /* Only where there is nothing else to look at: no device open, and no plant on the page that has been read. */
  const kanVises = () => !S.activeDev && ledig() && !document.hidden && !S.devices.some((d) => S.cache[d.address]) && !S.devices.some((d) => !L.omr.includes(d._range) && !iOmr(vert(d)));

  function vis() {
    const her = L.paa && L.koblet; L.mot = ''; lag(); if (el('.le-oving')) el('.le-oving').hidden = true; L.paa = true; L.hviler = false; L.rot.hidden = false; L.rot.classList.remove('ut', 'hviler'); el('.le-tom').hidden = true; el('.le-hud').hidden = false; document.body.classList.add('leter');
    if (her) G().inn({z: 2.5}); else koble(); L.antall = -1; if (typeof tunnelVakt === 'function') tunnelVakt(); if (window.nabeKart) window.nabeKart.tilstandNaa.skann = nokler().length > 1 ? null : {key: L.key}; if (!S.devices.length) renderDevices();
    (window.nabeKart && window.nabeKart.hent ? window.nabeKart.hent() : Promise.resolve()).then(tikk); tikk();
    clearInterval(L.timer); L.timer = setInterval(tikk, 260);
  }
  /* No plant yet: the street itself. */
  const kanHvile = () => !S.devices.length && !S.activeDev && !S.tomtSkann && ledig() && !document.body.classList.contains('skanner') && !!window.nabeKart;
  function hvile(mot) {
    // Chosen on the first page: the name is up before the search has begun.
    if (mot) { L.mot = mot; clearTimeout(L.motT); L.motT = setTimeout(() => { L.mot = ''; hvil(); }, 7000); }
    if (L.paa) { hvil(); return; } if (!kanHvile() || !pane()) return; lag(); L.paa = L.hviler = true; L.koblet = false; L.rot.hidden = false; L.rot.classList.remove('ut'); L.rot.classList.add('hviler'); el('.le-tom').hidden = true; el('.le-hud').hidden = false; document.body.classList.add('leter');
    koble(); window.nabeKart.hent().then(() => { if (L.hviler) { G().paaNytt(); hvil(); } }); hvil(); clearInterval(L.timer); L.timer = setInterval(() => { if (document.hidden) return; if (!kanHvile()) { if (!document.body.classList.contains('skanner')) skjul(); return; } window.nabeKart.hent().then(hvil); }, 3000);
  }
  function hvil() {
    if (!L.paa || !L.hviler) return; const d = window.nabeKart.gateData(), naes = d.hus.filter((h) => h.slag !== 'ute').length; if (G().tilstand.rot !== el('.le-gate')) koble();
    G().sett(d, {folg: L.antall !== (L.antall = d.hus.length)});
    const h = L.mot ? (MINNE[L.mot] && MINNE[L.mot].navn) || L.mot.split(' ').join(', ') : d.hus.length ? T('Hvor skal vi?', 'Where to?') : T('Tom gate', 'An empty street'), p = L.mot ? T('Kobler til', 'Connecting') : !d.hus.length ? T('Skriv et område i feltet til venstre, så blir det første anlegget et hus her.', 'Write a range in the field on the left, and the first plant becomes a house here.') : naes ? T('Lys i vinduene betyr at anlegget kan nås nå. Trykk på et hus for å gå dit.', 'Light in the windows means the plant can be reached now. Press a house to go there.') : T('Ingen av anleggene kan nås herfra nå. Koble til VPN-en eller en kabel, så tennes lysene.', 'None of the plants can be reached from here now. Connect the VPN or a cable, and the lights come on.');
    const ov = !L.mot && !d.hus.length && !!window.nabeOving; if (el('.le-oving')) el('.le-oving').hidden = !ov;
    if (el('h2').textContent !== h) el('h2').textContent = h; if (el('.le-sum').textContent !== p) el('.le-sum').textContent = p; if (el('.le-prot').innerHTML) { el('.le-prot').innerHTML = ''; el('.le-prot')._h = ''; }
  }
  setInterval(() => { if (!document.hidden && !L.paa && !document.querySelector('.startskjerm:not(.ut)') && kanHvile()) hvile(); }, 700);

  function skjul() { if (!L.paa) return; L.paa = L.hviler = false; clearInterval(L.timer); L.timer = 0; L.rot.hidden = true; document.body.classList.remove('leter'); L.koblet = false; }

  /* A window for each one who was home the last time, until it says something itself. */
  function data() {
    const K = window.nabeKart, d = K.gateData(), har = new Set(S.devices.map((x) => x.address)), venter = L.kjente.filter((e) => !har.has(e.address)).map((e) => {
      const v = vendorOf(e.vendor || '', null), prot = {mb: 'modbus', mr: 'modbus', ms: 'modbus', kx: 'knx', mu: 'mbus'}[String(e.address).slice(0, 2)] || 'bacnet', adr = utenPrefiks(e.address), navn = e.object_name || adr, siste = /^\d+\.\d+\.\d+\.(\d+)/.exec(adr);
      return {id: e.address, navn, kort: siste && (navn.length > 9 || L.like.has(navn)) ? '.' + siste[1] : navn, nr: siste ? '.' + siste[1] : '', adr, lev: LEV_GENERISK.test(v.label) ? '' : v.label, farge: '#6f7fa8', prot, kt: '', stille: !!L.slutt, venter: true, tekst: L.slutt ? T('svarte ikke', 'did not answer') : T('ikke svart ennå', 'no answer yet'), mer: '', linjer: [], gruppe: prot, nettId: '', gruppenavn: '', rang: prot === 'bacnet' ? 0 : PROT_RANG[prot] + 1};
    });
    // One house for a plant, also one of several ranges. Several ranges that are no plant NABE knows are a house each.
    const ut = [...new Set(nokler().map((k) => { let h = d.hus.find((x) => x.key === k || x.key.split(' ').includes(k)); if (!h) { h = {key: k, navn: navnFor(k), slag: 'innen', kort: (d.kort[0] || {}).ip || '', enheter: [], alarm: 0, feil: 0, vifter: 0}; d.hus.unshift(h); } return h; }))];
    for (const x of ut) {
      const v = ut.length > 1 ? venter.filter((e) => { const ip = e.adr.split(/[:/]/)[0]; return x.key.split(' ').some((o) => o === ip || ipIOmraade(ip, o)); }) : venter;
      x.enheter = [...x.enheter, ...v].sort((p, q) => p.rang - q.rang || p.adr.localeCompare(q.adr, 'no', {numeric: true}));
      if (x.enheter.length) x.slag = 'inne'; else { x.form = [[4, 2]]; x.antall = 1; }
      for (const e of x.enheter) if (e.kt === 'treg' || e.kt === 'ustabil') e.kt = '';
      if (new Set(x.enheter.map((e) => e.gruppe)).size < 2) x.enheter.forEach((e) => { e.gruppenavn = ''; });
      x.skanner = !L.slutt; x.under = ''; x.trafikk = L.slutt ? 0 : 6; if (ut.length === 1) x.navn = '';
    }
    // The neighbours look in from each side, but this is about one plant.
    d.hus = [...ut, ...d.hus.filter((x) => !ut.includes(x) && x.slag !== 'inne').slice(0, 6)]; return d;
  }
  const navnFor = (k) => (S.sim && S.sim.kjorer && S.sim.navn && k === S.sim.omrade ? S.sim.navn : '') || (typeof MINNE !== 'undefined' && MINNE[k] && MINNE[k].navn) || (typeof nettNavn === 'function' && nettNavn(k)) || k.split(' ').join(', ');
  const nokler = () => (L.omr.length > 1 && !(typeof MINNE !== 'undefined' && MINNE[L.key]) ? L.omr : [L.key]);
  const navnet = () => { const l = nokler().map(navnFor); return l.length > 3 ? T(`${l.length} områder`, `${l.length} ranges`) : l.length > 1 ? l.slice(0, -1).join(', ') + T(' og ', ' and ') + l[l.length - 1] : l[0]; };

  function hud() {
    const n = funnet().length, kj = L.kjente.length, navn = navnet(), h = el('h2'), p = el('.le-sum'), u = el('.le-prot'); if (h.textContent !== navn) h.textContent = navn;
    const sek = L.slutt ? visTall((L.slutt - L.t0) / 1000, 1) : '', av = Math.max(n, kj);
    const t = L.slutt ? (n ? T(`${n === av ? (n === 1 ? 'Den ene' : `Alle ${n}`) : `${n} av ${av}`} svarte på ${sek} s`, `${n === av ? (n === 1 ? 'The one' : `All ${n}`) : `${n} of ${av}`} answered in ${sek} s`) : '') : n ? (kj ? T(`${n} av ${av} har svart`, `${n} of ${av} have answered`) : T(`${n} har svart`, `${n} ${n === 1 ? 'has' : 'have'} answered`)) : T('Leter', 'Looking');
    if (p.textContent !== t) p.textContent = t;
    const A = window.nabeAdressekart && window.nabeAdressekart.tilstand(), S2 = window.nabeProtStatus ? window.nabeProtStatus() : {}, rad = [];
    for (const [k, navn_] of Object.entries(PROT_NAVN)) {
      const ant = funnet().filter((d) => protAv(d) === k).length;
      if (k === 'bacnet') { if (window.nabeProtPaa && !window.nabeProtPaa(k)) continue; const gaar = !L.slutt && document.body.classList.contains('skanner') && !!S.scanJob, d = A && A.deler.find((x) => x.andel < 1); rad.push([k, navn_, ant, gaar, gaar && A ? (d && d.runde > 1 ? d.fase : T(`spør ${A.n} ${A.n === 1 ? 'adresse' : 'adresser'}`, `asking ${A.n} ${A.n === 1 ? 'address' : 'addresses'}`)) : '']); continue; }
      const s = S2[k]; if (!s && !ant && !(window.nabeProtPaa && window.nabeProtPaa(k))) continue; rad.push([k, navn_, ant, !!s, s ? s.fase : '']);
    }
    // «none» is an answer, and nobody has given it before the search is over.
    const html = rad.map(([k, n_, ant, gaar, fase]) => `<li class="p-${k}${gaar ? ' gaar' : ''}"><b>${n_}</b><span>${ant ? `${ant} ${k === 'mbus' ? (ant === 1 ? T('måler', 'meter') : T('målere', 'meters')) : k === 'knx' ? 'gateway' : ant === 1 ? T('enhet', 'device') : T('enheter', 'devices')}` : gaar || !L.slutt ? '' : T('ingen', 'none')}</span><small>${esc(gaar ? fase : '')}</small><i></i></li>`).join('');
    if (u._h !== html) { u._h = html; morfInn(u, html); }
  }
  function tikk() {
    if (!L.paa || L.hviler) return;
    if (!L.slutt && (S.activeDev || !ledig())) { if (S.activeDev) skjul(); return; }
    if (L.koblet && G().tilstand.rot !== el('.le-gate')) koble();
    G().sett(data(), {folg: L.antall !== (L.antall = Math.ceil(Math.max(funnet().length, L.kjente.length) / 3))}); hud();
  }

  /* It is over. The last lights get a moment, then in through the wall: the page of the plant is built behind the picture. */
  function slutt() {
    if (!L.t0 || L.slutt || L.hviler) return; L.slutt = performance.now(); if (window.nabeKart) window.nabeKart.tilstandNaa.skann = null;
    if (!L.paa) return; const runde = L.runde, n = funnet().length;
    // Silent the first time: another try follows by itself in a moment, and the torch keeps looking until then.
    if (!n) { const forst = S._tomtForsok && !L.proevd; L.proevd = forst; if (forst) L.slutt = 0; tikk(); setTimeout(() => { if (runde === L.runde && L.paa && !funnet().length) { L.slutt = L.slutt || performance.now(); tikk(); ingen(); } }, forst ? 2600 : 500); return; }
    L.proevd = false;
    tikk(); setTimeout(() => { if (runde === L.runde) forlat(); }, bevegelseAv() ? 0 : Math.max(500, 1500 - (L.slutt - L.t0)));
  }
  function forlat() {
    if (!L.paa) return; clearInterval(L.timer); L.timer = 0; if (bevegelseAv()) { skjul(); renderPoints(); return; }
    const h = [...G().tilstand.hus.keys()].find((k) => k === L.key || L.omr.some((o) => k.split(' ').includes(o)));
    if (h) G().flyHus(h);
    setTimeout(() => { if (!L.paa) return; L.rot.classList.add('ut'); document.body.classList.remove('leter'); if (window.nabeBygget && window.nabeBygget.fraGrunnen) window.nabeBygget.fraGrunnen(); renderPoints(); setTimeout(skjul, 620); }, 330);
  }

  /* Nobody answered. Why that can be, and what to try, in the middle where there is room for it. */
  function ingen() { if (!L.paa) return; L.tom = true; el('.le-hud').hidden = true; const t = el('.le-tom'); t.hidden = false; if (!t.childElementCount && S.tomtSkann) tomtSkannResultat(S.tomtSkann.mode, S.tomtSkann.omraader); }

  /* The search tells about itself through the map of addresses; this listens in on the same. */
  const AK = window.nabeAdressekart;
  if (AK) { const s0 = AK.start, e0 = AK.slutt; AK.start = (o) => { s0(o); if (!S._kunOmraade && !S._kunProt) start(o); }; AK.slutt = () => { e0(); slutt(); }; }
  document.addEventListener('nabe-kart-lukket', () => { if (L.paa) { koble(); if (L.hviler) hvil(); } });
  // A device can come in without a search, by its address. It was found behind the empty street for as much as three seconds.
  etter('renderDevices', () => { if (L.paa && L.hviler && S.devices.length && !document.body.classList.contains('skanner')) skjul(); if (L.paa && L.tom && S.devices.length) { L.tom = false; el('.le-tom').hidden = true; el('.le-hud').hidden = false; tikk(); setTimeout(forlat, 700); } });

  window.nabeLete = {hvile, spillplass: () => (L.paa && L.hviler ? el('.le-spill') : null), paa: () => L.paa, plassTom: () => (L.paa ? el('.le-tom') : null), skjul, tilstand: L};
})();
