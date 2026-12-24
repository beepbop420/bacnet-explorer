/* NABE - two ways of giving the middle of the screen more room.

   The device list as a strip. A list of controllers is needed to move
   between them, not while working in one. Folded, it is a narrow column with
   one tile per device: the end of its address, coloured by its state, its
   name when you point at it. One button folds it and unfolds it.

   The point panel in tabs. Properties, the priority array, every property
   the object has, and the write form used to follow each other down one long
   panel that had to be scrolled on a laptop. Now the value stays on top and
   the rest sits behind tabs, and the panel remembers which one you use.

   Loaded after app.js and nabe-skjema.js. */
'use strict';

(function flater() {
  /* ------------------------------------------------------------ the strip */
  const hode = document.querySelector('.pane-devices .pane-head');
  const knapp = document.createElement('button');
  knapp.type = 'button';
  knapp.id = 'listeSmalBtn';
  knapp.className = 'liste-smal-btn';
  if (hode) hode.prepend(knapp);
  const smal = () => document.body.classList.contains('liste-smal') || document.body.classList.contains('sk-stor');
  // Klassen står på selve lista: på body ville hvert klikk gitt hele siden ny stil.
  const paaLista = () => document.querySelector('.pane-devices')?.classList.toggle('smal', smal());
  window.listeSmalNaa = () => synk();
  let varSmal = null;
  function synk() {
    const s = smal(); paaLista();
    // What was hidden could not be measured.
    if (varSmal && !s && window.nabeProtFilterTegn) window.nabeProtFilterTegn();
    varSmal = s;
    knapp.textContent = s ? '»' : '«';
    knapp.title = s ? T('Vis enhetslista', 'Show the device list') : T('Fold enhetslista til en stripe', 'Fold the device list into a strip');
    knapp.setAttribute('aria-label', knapp.title);
    knapp.setAttribute('aria-expanded', String(!s));
  }
  // Beside a drawing the list moves and the drawing follows. Beside anything else the page goes over from the one to the other.
  const bytt = (gjor) => (window.nabeVei && document.querySelector('#skjemaWrap:not([hidden]) .sk-lerret') ? window.nabeVei.liste(gjor) : sideBytte(gjor));
  knapp.onclick = () => bytt(() => {
    if (document.body.classList.contains('sk-stor')) {
      // the schematic asked for the room: giving the list back is a choice about the schematic
      savePrefs({skjemaStor: false, listeSmal: false});
      document.body.classList.remove('sk-stor', 'liste-smal');
      if (typeof renderPoints === 'function' && S.activeDev) renderPoints();
    } else {
      const ny = !document.body.classList.contains('liste-smal');
      savePrefs({listeSmal: ny});
      document.body.classList.toggle('liste-smal', ny);
    }
    synk();
  });
  try { document.body.classList.toggle('liste-smal', !!loadPrefs().listeSmal); } catch { /* unfolded */ }
  synk();
  etter('renderPoints', synk);

  /* The tile's text: the last part of the address, which is what tells devices apart on a site. A port does not. Behind a gateway it is
     the unit that does, and on a routed network the address there. */
  const DEL = /^\d+\.\d+\.\d+\.(\d+)(?::\d+)?(?:\/(\d+))?$/;
  function kortAdr(ip, perVert) {
    const a = utenPrefiks(ip), m = DEL.exec(a);
    if (!m) return /^\d+:\d+$/.test(a) ? a.replace(/^\d+/, '') : a.slice(-4);
    const n = m[2] && perVert[a.replace(/[:/].*$/, '')] > 1 ? `.${m[1]}/${m[2]}` : `.${m[1]}`;
    return n.length > 6 ? '/' + m[2] : n;
  }
  etter('renderDevices', () => {
    const perVert = {};
    for (const d of S.devices) if (!erBacnet(d)) { const v = utenPrefiks(d.address).replace(/[:/].*$/, ''); perVert[v] = (perVert[v] || 0) + 1; }
    document.querySelectorAll('#devList .dev').forEach(b => {
      if (b.querySelector('.dev-smal')) return;
      const ip = b.dataset.ip || '';
      const s = document.createElement('span');
      s.className = 'dev-smal';
      s.setAttribute('aria-hidden', 'true');
      s.textContent = kortAdr(ip, perVert);
      b.append(s);
      if (!b.title) b.title = (b.querySelector('.dev-name')?.textContent || '').trim() + ', ' + adrVis(ip);
    });
  });

  /* ------------------------------------------------------------- the tabs */
  const FANER = [['uke', 'Uke', 'Week'], ['egenskaper', 'Egenskaper', 'Properties'], ['skriv', 'Skriv', 'Write'], ['mer', 'Historikk', 'History']];
  function hvilken(sect) {
    if (sect.classList.contains('uke-sect')) return 'uke';
    if (sect.querySelector('.wf, #writeVal') || /^(Skriv verdi|Write value)/.test(sect.querySelector('.sect-head')?.textContent.trim() || '')) return 'skriv';
    if (sect.id === 'alleSect' || sect.classList.contains('ku-sect') || /^(Egenskaper|Properties|Prioritetsarray|Priority array)/.test(sect.querySelector('.sect-head')?.textContent.trim() || '')) return 'egenskaper';
    return 'mer';
  }
  function faner() {
    const el = $('inspector');
    if (!el || !S.selected || !S.pointIndex.get(S.selected)) return;
    // Kurven står over fanene: velger du et kurvepunkt mens «Skriv» er husket, skal den ikke gjemmes.
    const sekter = [...el.querySelectorAll(':scope > .sect')].filter(s => !s.hidden && s.textContent.trim() && !s.matches('.ku-sect:not(.ku-stille)'));
    if (sekter.length < 2 || el.querySelector('.insp-faner')) return;
    const per = {};
    sekter.forEach(s => { const f = hvilken(s); s.dataset.fane = f; (per[f] = per[f] || []).push(s); });
    const finnes = FANER.filter(([id]) => per[id]);
    if (finnes.length < 2) { sekter.forEach(s => delete s.dataset.fane); return; }
    let valgt = loadPrefs().inspFane;
    if (String(S.pointIndex.get(S.selected).type).startsWith('trend-log')) valgt = 'mer';
    // What a schedule is about is its week.
    if (per.uke) valgt = 'uke';
    // Nothing can be written while the lock is on: the tab says so, but it is not the first thing to meet.
    if (!per[valgt] || (valgt === 'skriv' && S.readOnly)) valgt = finnes[0][0];
    const rad = document.createElement('div');
    rad.className = 'insp-faner';
    rad.setAttribute('role', 'tablist');
    rad.innerHTML = finnes.map(([id, nb, en]) => `<button type="button" role="tab" data-if="${id}">${T(nb, en)}</button>`).join('');
    sekter[0].before(rad);
    const vis = (id) => {
      rad.querySelectorAll('button').forEach(b => { const s = b.dataset.if === id; b.classList.toggle('sel', s); b.setAttribute('aria-selected', s); });
      sekter.forEach(s => s.classList.toggle('skjult-fane', s.dataset.fane !== id));
      // The tab has just said what this is. The heading right under it does not say it again.
      sekter.forEach(s => s.classList.toggle('fane-foerst', s === per[id][0]));
    };
    rad.onclick = (e) => { const b = e.target.closest('[data-if]'); if (!b) return; savePrefs({inspFane: b.dataset.if}); vis(b.dataset.if); };
    vis(valgt);
  }
  etter('renderInspector', faner);
  window.nabeFlater = {faner, synk};
})();
