/* NABE - glatt: glidende markør i fanene og glass på de flytende lagene.
   Alt er pynt over det som allerede virker. Brytes av i Oppsett (Glatt utseende), og står stille når systemet ber om
   mindre bevegelse. Av betyr at NABE ser ut som før: ingen klasse på body, ingen markør, ingenting å regne ut. */
'use strict';

(function glatt() {
  const KEY = 'glatt';
  const paa = () => loadPrefs()[KEY] !== false;
  const rolig = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Fanerader som får en markør som glir. 'linje' er streken under en fane, 'pille' er en fylt pille. */
  const RADER = [['.cmd-seg', '.cmd-segk', 'linje'], ['.sett-faner', '.sett-fane', 'linje'], ['.ur-faner', 'button[data-f]', 'pille']];
  const valgt = (k) => k.classList.contains('sel') || k.classList.contains('on') || k.getAttribute('aria-selected') === 'true';

  function plasser(rad, knapper, form) {
    const k = knapper.find(valgt);
    let m = rad.querySelector(':scope > .glid');
    if (!k || !k.offsetWidth) { if (m) m.remove(); return; }
    const x = k.offsetLeft, b = k.offsetWidth, h = k.offsetHeight, y = k.offsetTop;
    const forrige = rad._glid;
    if (!m) {
      m = document.createElement('i');
      m.className = 'glid glid-' + form;
      m.setAttribute('aria-hidden', 'true');
      rad.prepend(m);
      // En rad som tegnes på nytt får en ny markør. Den starter der den gamle sto, og glir derfra.
      if (forrige && !rolig()) { m.style.transition = 'none'; sett(m, forrige, form); void m.offsetWidth; m.style.transition = ''; }
    }
    const naa = {x, b, h, y};
    sett(m, naa, form);
    rad._glid = naa;
  }
  const sett = (m, p, form) => {
    m.style.transform = `translate(${p.x}px, ${form === 'linje' ? p.y + p.h - 2 : p.y}px)`;
    m.style.width = p.b + 'px';
    if (form === 'pille') m.style.height = p.h + 'px';
  };

  function oppdater() {
    for (const [rad, knapp, form] of RADER) {
      document.querySelectorAll(rad).forEach((r) => {
        if (!paa()) { const m = r.querySelector(':scope > .glid'); if (m) m.remove(); return; }
        if (getComputedStyle(r).position === 'static') r.style.position = 'relative';
        plasser(r, [...r.querySelectorAll(knapp)], form);
      });
    }
  }
  let venter = false;
  const snart = () => { if (venter) return; venter = true; requestAnimationFrame(() => { venter = false; oppdater(); }); };

  const iaktiv = new MutationObserver(snart);
  iaktiv.observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-selected', 'hidden']});
  addEventListener('resize', snart);

  /* ---------------------------------------------------------- bryter */
  function bruk() {
    document.body.classList.toggle('glatt', paa());
    const b = document.getElementById('glattBtn');
    if (b) { b.classList.toggle('on', paa()); b.setAttribute('aria-checked', paa() ? 'true' : 'false'); const s = b.querySelector('.menu-state'); if (s) s.textContent = paa() ? T('på', 'on') : T('av', 'off'); }
    snart();
  }
  function bygRad() {
    const gr = document.getElementById('settOppsett');
    if (!gr || document.getElementById('glattBtn')) return;
    const g = [...gr.querySelectorAll('.sett-gruppe')].find((x) => /^(Bevegelse|Motion)$/.test(((x.querySelector('.tema-tittel') || {}).textContent || '').trim()));
    if (!g) return;
    const b = document.createElement('button');
    b.id = 'glattBtn'; b.className = 'sett-rad bryter'; b.setAttribute('role', 'switch');
    b.innerHTML = `${T('Glatt utseende', 'Smooth look')}<small>${T('Fanene glir, og menyer og dialoger får glass. Slå av hvis maskinen er treg', 'Tabs glide, and menus and dialogs get glass. Turn off if the machine is slow')}</small><span class="menu-state"></span>`;
    b.onclick = () => { savePrefs({[KEY]: !paa()}); bruk(); };
    const tittel = g.querySelector('.tema-tittel');
    tittel.after(b);
    bruk();
  }
  bygRad();
  new MutationObserver(bygRad).observe(document.body, {childList: true, subtree: true});
  bruk();

  window.nabeGlatt = {paa, oppdater, bruk};
})();
