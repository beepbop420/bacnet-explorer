/* NABE - the tools. All of them are in sight at once, sorted by what you want to do and not by what they are made of,
   with a field on top for the one who knows the name. The buttons are the ones from index.html (same id, same
   handlers); they are only given a place here, and a tool that is added there without a place ends up in the last group. */
(function () {
  const pop = document.getElementById('toolsPop');
  if (!pop || pop.dataset.meny) return;
  pop.dataset.meny = '1';
  const GRUPPER = [
    [() => T('Se på anlegget', 'Look at the plant'), ['oversiktBtn', 'kartBtn', 'kurverBtn', 'schBtn', 'avvikBtn', 'alarmhistBtn', 'bakoverBtn']],
    [() => T('Følge opp', 'Follow up'), ['forslagBtn', 'besokBtn', 'satBtn', 'igangBtn', 'opptakBtn', 'cmpBtn']],
    [() => T('Nett og utstyr', 'Network and devices'), ['leggInnBtn', 'rescanNow', 'reconnBtn', 'diagBtn', 'modbusBtn', 'mbTestBtn', 'knxBtn', 'mbusBtn', 'trafikkBtn']],
    [() => T('Dele', 'Share'), ['delBtn', 'rapportBtn', 'anleggsfilBtn', 'mobilBtn', 'stotteBtn']],
    [() => 'NABE', ['temaBtn', 'colsBtn', 'gardBtn', 'simBtn', 'wlogBtn', 'apiBtn']],
  ];
  const alle = [...pop.querySelectorAll('.menu-item')];

  const sok = document.createElement('input');
  sok.type = 'search'; sok.className = 'mt-sok'; sok.autocomplete = 'off'; sok.spellcheck = false;
  const rot = document.createElement('div');
  rot.className = 'mt-rot';
  const seksjoner = GRUPPER.map(([navn, ider]) => {
    const s = document.createElement('section'), h = document.createElement('h3');
    s.className = 'mt-g'; s._navn = navn; s._h = h; s.append(h);
    for (const id of ider) { const b = document.getElementById(id); if (b) s.append(b); }
    return s;
  });
  const siste = seksjoner[seksjoner.length - 1];
  for (const b of alle) if (!b.closest('.mt-g')) siste.append(b);
  // «…» says that a window follows. Said on every line it says nothing.
  for (const b of alle) for (const n of b.childNodes) if (n.nodeType === 3) n.nodeValue = n.nodeValue.replace(/…\s*$/, '');
  rot.append(...seksjoner);
  const ingen = document.createElement('p');
  ingen.className = 'mt-ingen'; ingen.hidden = true;
  pop.replaceChildren(sok, rot, ingen);

  const tekstAv = (b) => [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
  function navngi() {
    sok.placeholder = T('Finn et verktøy', 'Find a tool');
    sok.setAttribute('aria-label', sok.placeholder);
    ingen.textContent = T('Ingen verktøy heter det.', 'No tool has that name.');
    for (const s of seksjoner) s._h.textContent = s._navn();
  }
  let forste = null;
  function filtrer() {
    const ord = sok.value.toLowerCase().split(/\s+/).filter(Boolean);
    forste = null;
    for (const s of seksjoner) {
      let n = 0;
      s.querySelectorAll('.menu-item').forEach((b) => {
        const t = `${tekstAv(b)} ${b.title || ''}`.toLowerCase(), ok = ord.every((o) => t.includes(o));
        b.hidden = !ok;
        if (ok) { n++; if (!forste) forste = b; }
      });
      s.hidden = !n;
    }
    ingen.hidden = !!forste;
  }
  sok.addEventListener('input', filtrer);
  sok.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && forste && sok.value) { e.preventDefault(); forste.click(); }
    else if (e.key === 'ArrowDown' && forste) { e.preventDefault(); forste.focus(); }
    else if (e.key === 'Escape' && sok.value) { e.preventDefault(); e.stopPropagation(); sok.value = ''; filtrer(); }
  });
  // Up and down through a column, sideways to the same line in the next one.
  pop.addEventListener('keydown', (e) => {
    const b = document.activeElement;
    if (!/^Arrow/.test(e.key) || !b || !b.classList.contains('menu-item')) return;
    const synlige = (s) => [...s.querySelectorAll('.menu-item')].filter((x) => !x.hidden);
    const v = seksjoner.filter((s) => !s.hidden), s = b.closest('.mt-g'), i = synlige(s).indexOf(b);
    e.preventDefault();
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const rekke = v.flatMap(synlige), n = rekke.indexOf(b) + (e.key === 'ArrowDown' ? 1 : -1);
      if (n < 0) sok.focus(); else if (rekke[n]) rekke[n].focus();
    } else {
      const r = b.getBoundingClientRect(), til = rot.querySelectorAll('.menu-item:not([hidden])');
      let best = null, min = Infinity;
      for (const x of til) {
        const q = x.getBoundingClientRect(), dx = e.key === 'ArrowRight' ? q.left - r.right : r.left - q.right;
        if (dx < -2) continue;
        const d = dx * 3 + Math.abs(q.top - r.top);
        if (d < min) { min = d; best = x; }
      }
      (best || synlige(s)[i]).focus();
    }
  });
  const knapp = document.getElementById('toolsBtn');
  if (knapp) knapp.addEventListener('click', () => {
    sok.value = ''; navngi(); filtrer();
    if (!window.matchMedia('(pointer:coarse)').matches) setTimeout(() => { if (!pop.hidden) sok.focus({preventScroll: true}); }, 60);
  });
  navngi(); filtrer();
})();
