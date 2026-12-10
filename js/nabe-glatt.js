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

  /* ---------------------------------------------------------- flyt
     Alt som dukker opp får komme inn med en fjær, og alt som går bort får gli ut. Tre regler holder det rolig:
     lag med egen animasjon røres ikke, det som oppdateres hvert sekund animeres aldri, og vises noe titt og ofte
     i det samme feltet, blir det stille av seg selv. */
  const EGEN = '.gs-overlay,.gs-modal,.menu-pop,.zoom-overlay,.toast,.glid,.help-pop,#bgLag,#bgScrim,#linjelag,#flylag,#himmel';
  const HOPP = 'SCRIPT,STYLE,I,OPTION,DATALIST,TR,TBODY,THEAD,COL,COLGROUP,CANVAS,SVG,LINE,PATH,CIRCLE,RECT,G,TEXT';
  const synlig = (e) => e.isConnected && (e.offsetWidth || e.offsetHeight);

  const UTVID = !!(window.CSS && CSS.supports && CSS.supports('interpolate-size', 'allow-keywords'));
  function inn(el, forsinkelse, utvid) {
    if (!paa() || rolig() || !el.classList) return;
    el.classList.remove('gl-inn', 'gl-inn-o', 'gl-inn-h');
    el.style.setProperty('--gl-d', (forsinkelse || 0) + 'ms');
    void el.offsetWidth;
    el.classList.add(utvid && UTVID ? 'gl-inn-h' : getComputedStyle(el).transform === 'none' ? 'gl-inn' : 'gl-inn-o');
    const ferdig = () => { el.classList.remove('gl-inn', 'gl-inn-o', 'gl-inn-h'); el.style.removeProperty('--gl-d'); };
    el.addEventListener('animationend', ferdig, {once: true});
    setTimeout(ferdig, 900 + (forsinkelse || 0));
  }

  const merk = (e) => { if (e.nodeType === 1 && !e.matches(EGEN)) e.classList.add('gl-t'); };
  document.querySelectorAll('[hidden]').forEach(merk);

  const attr = new MutationObserver((liste) => {
    if (!paa() || rolig()) return;
    for (const m of liste) {
      const t = m.target;
      if (m.attributeName === 'hidden') {
        if (t.matches(EGEN)) continue;
        if (t.hasAttribute('hidden')) { t.classList.add('gl-t'); continue; }
        if (m.oldValue !== null && synlig(t)) inn(t, 0, true);
      } else if (m.attributeName === 'class' && m.oldValue && m.oldValue.includes('lukket') && !t.classList.contains('lukket') && t.matches('.sett-gruppe,.tema-gruppe')) {
        [...t.children].filter((x) => !x.classList.contains('tema-tittel')).forEach((x, i) => inn(x, Math.min(i, 8) * 28));
      }
    }
  });
  attr.observe(document.body, {subtree: true, attributes: true, attributeFilter: ['hidden', 'class'], attributeOldValue: true});

  const logg = new WeakMap();
  const barn = new MutationObserver((liste) => {
    if (!paa() || rolig()) return;
    const nu = performance.now(), grupper = new Map();
    for (const m of liste) {
      if (!m.addedNodes.length || m.target === document.body || m.target === document.documentElement) continue;
      if (m.target.closest && m.target.closest('.glid,.toast,tbody,table,.statusbar,[data-ingen-flyt],#devList,#anleggStatus,#anleggListe,.scanbox,.pane-devices .pane-head,#protFilter')) continue;
      (grupper.get(m.target) || grupper.set(m.target, []).get(m.target)).push(...m.addedNodes);
    }
    let igjen = 40;
    for (const [mal, noder] of grupper) {
      const hist = (logg.get(mal) || []).filter((t) => nu - t < 5000);
      if (hist.length >= 5) { logg.set(mal, hist); continue; }
      const nye = noder.filter((n) => n.nodeType === 1 && !HOPP.includes(n.tagName.toUpperCase()) && !n.matches(EGEN) && n.isConnected);
      if (!nye.length) continue;
      logg.set(mal, [...hist, nu]);
      nye.slice(0, igjen).forEach((n, i) => { if (synlig(n)) inn(n, Math.min(i, 10) * 22); });
      igjen -= nye.length;
      if (igjen <= 0) break;
    }
  });
  barn.observe(document.body, {subtree: true, childList: true});

  /* Ny drakt fra lys til mørk eller tilbake glir over, i stedet for å bytte i ett hakk. */
  new MutationObserver(() => {
    if (!paa() || rolig()) return;
    document.body.classList.add('gl-tema');
    clearTimeout(window.__glTema);
    window.__glTema = setTimeout(() => document.body.classList.remove('gl-tema'), 520);
  }).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});

  /* Meldingen som går bort sier fra før den forsvinner. */
  if (typeof etter === 'function' && typeof window.toast === 'function') {
    etter('toast', () => {
      const el = document.querySelector('.toast');
      if (!el) return;
      clearTimeout(window.__glToast);
      window.__glToast = setTimeout(() => { if (paa() && el.isConnected) el.classList.add('gl-ut'); }, 2850);
    });
  }

  /* ---------------------------------------------------------- krysstoning
     Det nye kommer inn med en fjær, men det gamle forsvant i ett hakk. Her blir det gamle stående som et spøkelse
     som toner ut mens det nye kommer. Bare når innholdet faktisk er et annet (en annen enhet, et annet punkt),
     så vanlige oppfriskninger hvert sekund ikke blinker. */
  const adr = () => (typeof S !== 'undefined' && S.activeDev && S.activeDev.address) || '';
  const REGIONER = [
    ['renderPoints', '#pointsWrap', () => adr()],
    ['renderInspector', '#inspector', () => adr() + '|' + (typeof S !== 'undefined' ? S.selected : '')],
  ];
  function spokelse(el) {
    const r = el.getBoundingClientRect(), p = el.offsetParent || el.parentElement;
    if (!p || !r.width || !r.height) return;
    const pr = p.getBoundingClientRect();
    const g = el.cloneNode(true);
    g.removeAttribute('id');
    g.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    g.classList.remove('gl-inn', 'gl-inn-o', 'gl-inn-h');
    Object.assign(g.style, {position: 'absolute', left: (r.left - pr.left + p.scrollLeft) + 'px', top: (r.top - pr.top + p.scrollTop) + 'px',
      width: r.width + 'px', height: r.height + 'px', margin: '0', pointerEvents: 'none', zIndex: '5', overflow: 'hidden'});
    g.setAttribute('aria-hidden', 'true');
    g.classList.add('gl-spok');
    if (el.matches('.fchip,.watch-row,.vis-rad')) g.classList.add('gl-bort');
    p.appendChild(g);
    g.scrollTop = el.scrollTop;
    const bort = () => g.remove();
    g.addEventListener('animationend', bort, {once: true});
    setTimeout(bort, 700);
  }
  for (const [navn, velger, nokkel] of REGIONER) {
    const f = window[navn];
    if (typeof f !== 'function') continue;
    let sist = null;
    window[navn] = function (...a) {
      let k = ''; try { k = nokkel(); } catch (e) { /* ingenting */ }
      if (paa() && !rolig() && sist !== null && k !== sist && !document.body.classList.contains('har-popup')) {
        const el = document.querySelector(velger);
        if (el && (el.offsetWidth || el.offsetHeight) && el.children.length) { try { spokelse(el); } catch (e) { /* pynt */ } }
      }
      sist = k;
      return f.apply(this, a);
    };
  }

  /* Kryssene: det som lukkes blir stående som et spøkelse som toner bort, i stedet for å forsvinne i ett hakk. */
  const KRYSS = [['.x', '.watch-row'], ['.fchip-x', '.fchip'], ['.vis-slett', '.vis-rad,li,div'], ['.as-skjul', '#anleggStatus,.as-linje,.anlegg-status'], ['.bw-lukk', '.backend-warn,.port-warn,.dup-warn,.omr-forslag']];
  document.addEventListener('click', (e) => {
    if (!paa() || rolig() || !e.target.closest) return;
    for (const [knapp, boks] of KRYSS) {
      const k = e.target.closest(knapp);
      if (!k) continue;
      const el = k.closest(boks);
      if (el && (el.offsetWidth || el.offsetHeight)) { try { spokelse(el); } catch (x) { /* pynt */ } }
      return;
    }
  }, true);

  /* Enhetslista som foldes til en stripe og tilbake: bredden glir. Bare ved selve klikket, ikke når du drar i skillet. */
  document.addEventListener('click', (e) => {
    if (!paa() || rolig() || !e.target.closest || !e.target.closest('#listeSmalBtn')) return;
    document.body.classList.add('gl-bredde');
    clearTimeout(window.__glBredde);
    window.__glBredde = setTimeout(() => { document.body.classList.remove('gl-bredde'); const l = document.getElementById('devList'); if (l) inn(l, 0); }, 460);
  }, true);

  /* Sortering og søk bytter radene på stedet. Raden-gruppen toner inn så det ikke hopper. */
  const radflyt = () => setTimeout(() => { const t = document.querySelector('#pointsWrap tbody'); if (t) inn(t, 0); }, 40);
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#pointsWrap thead th')) radflyt(); }, true);
  document.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('.filterbar input,#search,input[type=search]')) radflyt(); }, true);

  /* ---------------------------------------------------------- kryss
     Tegnet i stedet for en tegnsetting: to streker som kan dreie, tegnes inn når en dialog åpnes og spinner ut når den lukkes. */
  const KRYSSKNAPPER = '.gs-close,.zoom-x,.fchip-x,.vis-slett,button.x,#diagClose,#zoomClose';
  function xify(rot) {
    if (!rot.querySelectorAll) return;
    const liste = rot.matches && rot.matches(KRYSSKNAPPER) ? [rot] : [...rot.querySelectorAll(KRYSSKNAPPER)];
    for (const b of liste) {
      if (b.querySelector('.gl-x')) continue;
      for (const n of [...b.childNodes]) {
        if (n.nodeType === 3 && /[✕×]/.test(n.nodeValue)) {
          const i = document.createElement('i');
          i.className = 'gl-x';
          i.setAttribute('aria-hidden', 'true');
          n.nodeValue = n.nodeValue.replace(/\s*[✕×]\s*/, ' ');
          n.after(i);
          if (!b.textContent.trim() && !b.getAttribute('aria-label')) b.setAttribute('aria-label', T('Lukk', 'Close'));
          break;
        }
      }
    }
  }
  xify(document.body);
  new MutationObserver((l) => { for (const m of l) m.addedNodes.forEach((n) => { if (n.nodeType === 1) xify(n); }); }).observe(document.body, {childList: true, subtree: true});

  /* ---------------------------------------------------------- oppstart
     Områdene kommer inn etter hverandre, med et lett blur som skarpner. Bare én gang, ved start. */
  if (paa() && !rolig()) {
    [['.topbar', 0], ['.pane-devices', 90], ['.pane-main', 170], ['.pane-side', 250], ['.statusbar', 330]].forEach(([s, d]) => {
      document.querySelectorAll(s).forEach((e) => {
        e.classList.add('gl-boot');
        e.style.setProperty('--gl-d', d + 'ms');
        setTimeout(() => { e.classList.remove('gl-boot'); e.style.removeProperty('--gl-d'); }, 1400 + d);
      });
    });
  }

  window.nabeGlatt = {paa, oppdater, bruk, inn};
})();
