/* NABE - giving the middle of the screen more room.

   The device list as a strip. A list of controllers is needed to move
   between them, not while working in one. Folded, it is a narrow column with
   one tile per device: the end of its address, coloured by its state, its
   name when you point at it. One button folds it and unfolds it.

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

  window.nabeFlater = {synk};
})();
