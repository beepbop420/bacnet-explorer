/* NABE - verktøymenyen uten rot.
   Tretti knapper i to kolonner ble en vegg. Nå er menyen ett smalt løp: et søkefelt øverst, det du brukte sist, og tre
   grupper som foldes ut én om gangen. Knappene er de samme som før (samme id og samme handlere), de er bare flyttet. */
(function () {
  const pop = document.getElementById('toolsPop');
  if (!pop || pop.dataset.meny) return;
  pop.dataset.meny = '1';
  const T = (typeof window.T === 'function') ? window.T : (a) => a;
  const kols = [...pop.querySelectorAll('.menu-kol')];
  const fot = pop.querySelector('.menu-fot');
  const grupper = [];
  for (const kol of kols) {
    let na = null;
    for (const ch of [...kol.children]) {
      if (ch.classList.contains('menu-gruppe')) { na = {tittel: ch, items: []}; grupper.push(na); }
      else if (na) na.items.push(ch);
    }
  }
  if (!grupper.length) return;

  const sok = document.createElement('input');
  sok.type = 'search'; sok.className = 'field mt-sok'; sok.autocomplete = 'off'; sok.spellcheck = false;
  sok.placeholder = T('Søk i verktøy', 'Search tools');
  sok.setAttribute('aria-label', sok.placeholder);

  const sist = document.createElement('section');
  sist.className = 'mt-g mt-sist'; sist.hidden = true;
  const sistHode = document.createElement('div'); sistHode.className = 'menu-gruppe mt-hode-fast';
  sistHode.textContent = T('Brukt sist', 'Used last');
  const sistListe = document.createElement('div'); sistListe.className = 'mt-fast';
  sist.append(sistHode, sistListe);

  const rot = document.createElement('div');
  rot.className = 'mt-rot'; rot.dataset.ingen = T('Ingen treff', 'No match');
  const secs = grupper.map((g, i) => {
    const s = document.createElement('section');
    s.className = 'mt-g';
    g.tittel.setAttribute('role', 'button'); g.tittel.tabIndex = 0;
    const liste = document.createElement('div'); liste.className = 'mt-liste';
    const inn = document.createElement('div'); inn.className = 'mt-inn';
    g.items.forEach((b) => inn.append(b));
    liste.append(inn);
    s.append(g.tittel, liste);
    const antall = document.createElement('small'); antall.className = 'mt-n'; antall.textContent = g.items.length;
    g.tittel.append(antall);
    return s;
  });
  rot.append(sist, ...secs);
  kols.forEach((k) => k.remove());
  pop.prepend(sok, rot);

  const LAGRET = 'nabe.menyBrukt';
  const hent = () => { try { return JSON.parse(localStorage.getItem(LAGRET) || '[]'); } catch { return []; } };
  const tekstAv = (b) => [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();

  function folde(s, apen) {
    s.classList.toggle('open', apen);
    const h = s.querySelector(':scope > .menu-gruppe');
    if (h) h.setAttribute('aria-expanded', String(apen));
  }
  function apneEn(s) { secs.forEach((x) => folde(x, x === s)); }
  secs.forEach((s) => {
    const h = s.querySelector(':scope > .menu-gruppe');
    const vekk = () => { if (sok.value) return; apneEn(s.classList.contains('open') ? null : s); };
    h.addEventListener('click', vekk);
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); vekk(); } });
  });

  function tegnSist() {
    sistListe.textContent = '';
    const ider = hent().filter((id) => document.getElementById(id)).slice(0, 4);
    ider.forEach((id) => {
      const orig = document.getElementById(id);
      const k = document.createElement('button');
      k.type = 'button'; k.className = 'menu-item'; k.dataset.orig = id; k.textContent = tekstAv(orig);
      k.addEventListener('click', () => orig.click());
      sistListe.append(k);
    });
    sist.hidden = !ider.length || !!sok.value;
    const h = ider.length && secs.find((s) => s.contains(document.getElementById(ider[0])));
    apneEn(h || secs[0]);
  }
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('.menu-item[id]');
    if (!b) return;
    const l = hent().filter((x) => x !== b.id); l.unshift(b.id);
    try { localStorage.setItem(LAGRET, JSON.stringify(l.slice(0, 8))); } catch { /* privat vindu: det huskes til siden lukkes */ }
  });
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('.menu-item[data-orig]');
    if (!b) return;
    const l = hent().filter((x) => x !== b.dataset.orig); l.unshift(b.dataset.orig);
    try { localStorage.setItem(LAGRET, JSON.stringify(l.slice(0, 8))); } catch { /* som over */ }
  });

  function filtrer() {
    const ord = sok.value.toLowerCase().split(/\s+/).filter(Boolean);
    rot.classList.toggle('soker', !!ord.length);
    sist.hidden = !!ord.length || !sistListe.children.length;
    let forste = null;
    for (const s of secs) {
      let treff = 0;
      s.querySelectorAll('.menu-item').forEach((b) => {
        const t = tekstAv(b).toLowerCase();
        const ok = !ord.length || ord.every((o) => t.includes(o));
        b.hidden = !ok; if (ok) { treff++; if (!forste) forste = b; }
      });
      s.hidden = !!ord.length && !treff;
      if (ord.length) folde(s, true);
    }
    if (fot) {
      let ft = 0;
      fot.querySelectorAll('.menu-item').forEach((b) => {
        const ok = !ord.length || ord.every((o) => tekstAv(b).toLowerCase().includes(o));
        b.hidden = !ok; if (ok) { ft++; if (!forste) forste = b; }
      });
      fot.hidden = !ft;
    }
    if (!ord.length) tegnSist();
    pop.classList.toggle('mt-ingen', !!ord.length && !forste);
    sok._forste = forste;
  }
  sok.addEventListener('input', filtrer);
  sok.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && sok._forste) { e.preventDefault(); sok._forste.click(); }
    else if (e.key === 'ArrowDown') { const f = pop.querySelector('.menu-item:not([hidden])'); if (f) { e.preventDefault(); f.focus(); } }
    else if (e.key === 'Escape' && sok.value) { e.preventDefault(); e.stopPropagation(); sok.value = ''; filtrer(); }
  });
  pop.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const v = [...pop.querySelectorAll('.menu-item')].filter((b) => b.offsetParent);
    const i = v.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i === 0) sok.focus(); else (v[Math.min(v.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))] || v[0]).focus();
  });
  const knapp = document.getElementById('toolsBtn');
  if (knapp) knapp.addEventListener('click', () => {
    sok.value = ''; sok.placeholder = T('Søk i verktøy', 'Search tools'); sok.setAttribute('aria-label', sok.placeholder); sistHode.textContent = T('Brukt sist', 'Used last'); rot.dataset.ingen = T('Ingen treff', 'No match');
    filtrer(); tegnSist();
    if (!window.matchMedia('(pointer:coarse)').matches) setTimeout(() => { if (!pop.hidden) sok.focus({preventScroll: true}); }, 60);
  });
  tegnSist();
})();
