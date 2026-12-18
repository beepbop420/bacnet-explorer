/* NABE - glatt: glidende markør i fanene og glass på de flytende lagene.
   Alt er pynt over det som allerede virker. Brytes av i Oppsett (Glatt utseende), og står stille når systemet ber om
   mindre bevegelse. Av betyr at NABE ser ut som før: ingen klasse på body, ingen markør, ingenting å regne ut. */
'use strict';

(function glatt() {
  const KEY = 'glatt';
  const paa = () => loadPrefs()[KEY] !== false;
  const roligMQ = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const rolig = () => !!(roligMQ && roligMQ.matches);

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

  /* Bare endringer som angår fanerader eller dialoger setter i gang en ny plassering. Tabellen, enhetslista og inspektøren
     endrer seg hele tiden og har ingen faner, og hver plassering leser layout (det er det som tok tiden ved enhetsbytte). */
  const RADVELGER = RADER.map((r) => r[0]).join(',');
  const VARME = '#naboOverlay,#pointsWrap,#devList,#inspector,#watchList,.toast,.gl-ghost,.gl-flyer,#filterChips';
  const iaktiv = new MutationObserver((liste) => {
    for (const m of liste) {
      const t = m.target;
      if (!t || t.nodeType !== 1) continue;
      if (m.type === 'attributes' && m.attributeName === 'hidden') { snart(); return; }
      if (t.closest(VARME)) continue;
      if (t.closest(RADVELGER)) { snart(); return; }
      if (m.type === 'childList') {
        for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches(RADVELGER) || n.querySelector(RADVELGER))) { snart(); return; }
      } else if (t.querySelector(RADVELGER)) { snart(); return; }
    }
  });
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
  const synlig = (e) => e.isConnected && (e.offsetWidth || e.offsetHeight || (e.getClientRects && e.getClientRects().length > 0));

  const UTVID = !!(window.CSS && CSS.supports && CSS.supports('interpolate-size', 'allow-keywords'));
  /* Innkomstene samles og gjøres i tre trinn (først alt som leses, så alt som skrives, så starten), slik at ti elementer
     koster én layout-beregning og ikke ti. */
  let innKo = [], innPlanlagt = false;
  function inn(el, forsinkelse, utvid) {
    if (!paa() || rolig() || !el.classList || el.closest('#naboOverlay')) return;   // NABO does not fade or slide in
    innKo.push([el, forsinkelse || 0, utvid]);
    if (innPlanlagt) return;
    innPlanlagt = true;
    queueMicrotask(() => {
      const kø = innKo; innKo = []; innPlanlagt = false;
      const gjor = [];
      for (const [el2, d, u] of kø) {
        if (!el2.isConnected) continue;
        const cs = getComputedStyle(el2);
        const egen = cs.animationName;
        if (egen && egen !== 'none' && !/gl-/.test(egen)) continue;
        gjor.push([el2, d, u && UTVID ? 'gl-inn-h' : cs.transform === 'none' ? 'gl-inn' : 'gl-inn-o']);
      }
      for (const [el2, d] of gjor) {
        el2.classList.remove('gl-inn', 'gl-inn-o', 'gl-inn-h');
        el2.style.setProperty('--gl-d', d + 'ms');
      }
      if (gjor.length) void document.body.offsetWidth;
      for (const [el2, d, kl] of gjor) {
        el2.classList.add(kl);
        const ferdig = () => { el2.classList.remove('gl-inn', 'gl-inn-o', 'gl-inn-h'); el2.style.removeProperty('--gl-d'); };
        el2.addEventListener('animationend', ferdig, {once: true});
        setTimeout(ferdig, 900 + d);
      }
    });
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
      if (m.target.closest && m.target.closest('.glid,.toast,tbody,table,.statusbar,#skjemaWrap,#ctxBar,.ctx-bar,.filterbar,.trend-wrap,.trend-meta,.watch-val,.watch-r2,.watch-row,#watchList,.insp-val,.insp-sub,.hist-wrap,.logg,[data-live],[data-ingen-flyt],#anleggStatus,#dupWarn,#anleggsbildeLag,#anleggListe,.scanbox,.pane-devices .pane-head,#protFilter')) continue;
      /* Enhetslista tegnes på nytt hele tiden og animerer selv. Bare veiledningen og forklaringene når den er tom, animeres her. */
      const liste = m.target.id === 'devList' || (m.target.closest && m.target.closest('#devList'));
      const noder = liste ? [...m.addedNodes].filter((n) => n.nodeType === 1 && n.matches && n.matches('.tomt-skann,.ctx-empty')) : [...m.addedNodes];
      if (!noder.length) continue;
      (grupper.get(m.target) || grupper.set(m.target, []).get(m.target)).push(...noder);
    }
    let igjen = 40;
    for (const [mal, noder] of grupper) {
      const hist = (logg.get(mal) || []).filter((t) => nu - t < 5000);
      if (hist.length >= 5) { logg.set(mal, hist); continue; }
      const nye = noder.filter((n) => n.nodeType === 1 && !HOPP.includes(n.tagName.toUpperCase()) && !n.matches(EGEN) && n.isConnected);
      if (!nye.length) continue;
      logg.set(mal, [...hist, nu]);
      const synlige = nye.slice(0, igjen).filter((n) => synlig(n));
      synlige.forEach((n, i) => inn(n, Math.min(i, 10) * 22));
      igjen -= nye.length;
      if (igjen <= 0) break;
    }
  });
  barn.observe(document.body, {subtree: true, childList: true});

  /* Lag, menyer og dialoger som koden fjerner med remove() har ingen utgang selv. Det som er fjernet fra siden settes tilbake som et speilbilde
     som toner og glir bort, og blir borte for godt når det er ferdig. */
  const UTVALG = /overlay|startskjerm|[a-z]Lag\b|(^|[\s_-])lag($|[\s_-])|(^|[\s_-])pop|meny|menu|panel|modal|dialog|sheet|drawer|ss-|dlg/i;
  const UTSKIP = /(^|\s)(ut|toast|glid|gl-ghost|gl-flyer|gl-sel|gl-spok|spokelse|sg-)(\s|$)/;
  new MutationObserver((liste) => {
    if (!paa() || rolig() || document.visibilityState !== 'visible') return;
    for (const m of liste) {
      if (m.target !== document.body) continue;
      m.removedNodes.forEach((n) => {
        if (n.nodeType !== 1 || n.dataset.glUt) return;
        const kl = String(n.className || ''), rolle = n.getAttribute('role') || '';
        if (UTSKIP.test(kl) || !(UTVALG.test(kl) || UTVALG.test(n.id || '') || /dialog|menu|listbox/.test(rolle))) return;
        n.dataset.glUt = '1';
        n.classList.add('gl-ghost');
        n.style.pointerEvents = 'none';
        n.removeAttribute('id');
        document.body.appendChild(n);
        const cs = getComputedStyle(n);
        if (cs.position !== 'fixed' && cs.position !== 'absolute') { n.remove(); return; }
        const flate = /overlay|startskjerm|(^|[\s_-])lag($|[\s_-])|ss-/.test(kl);
        const gammel = cs.transform === 'none' ? 'none' : cs.transform;
        const an = n.animate(flate
          ? [{opacity: +cs.opacity || 1}, {opacity: 0}]
          : [{opacity: +cs.opacity || 1, transform: gammel}, {opacity: 0, transform: (gammel === 'none' ? '' : gammel + ' ') + 'translateY(-10px) scale(.94)'}],
        {duration: flate ? 420 : 340, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards'});
        an.onfinish = () => n.remove();
        setTimeout(() => n.remove(), 1000);
      });
    }
  }).observe(document.body, {childList: true});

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
    g.classList.add('gl-spok', 'gl-ghost');
    if (el.matches('.fchip,.watch-row,.vis-rad')) g.classList.add('gl-bort');
    p.appendChild(g);
    g.scrollTop = el.scrollTop;
    const bort = () => g.remove();
    g.addEventListener('animationend', bort, {once: true});
    setTimeout(bort, 700);
  }
  /* Enhetsbytte: en skannelinje i leverandørens farge fører den nye tabellen inn fra venstre mot høyre, som en radar som leser av en ny regulator. */
  function sveip(el) {
    if (!el) return;
    let c = '';
    try { const kort = document.querySelector('#devList .dev.sel'); c = kort ? getComputedStyle(kort).getPropertyValue('--vc').trim() : ''; } catch (e) { /* ingenting */ }
    el.style.setProperty('--sv', c || 'var(--accent)');
    el.classList.remove('gl-sveip'); void el.offsetWidth; el.classList.add('gl-sveip');
    clearTimeout(el._glSv); el._glSv = setTimeout(() => el.classList.remove('gl-sveip'), 900);
  }
  for (const [navn, velger, nokkel] of REGIONER) {
    const f = window[navn];
    if (typeof f !== 'function') continue;
    let sist = null;
    window[navn] = function (...a) {
      let k = ''; try { k = nokkel(); } catch (e) { /* ingenting */ }
      const skiftet = paa() && !rolig() && sist !== null && k !== sist && !document.body.classList.contains('har-popup');
      if (skiftet) {
        const el = document.querySelector(velger);
        /* Tabellen har skannelinja som overgang. Et spøkelse i tillegg ga to overgangsbilder på rad, som så ut som at den lastet to ganger. */
        if (el && navn !== 'renderPoints' && (el.offsetWidth || el.offsetHeight) && el.children.length) { try { spokelse(el); } catch (e) { /* pynt */ } }
      }
      sist = k;
      const ut = f.apply(this, a);
      if (skiftet && navn === 'renderPoints' && adr()) sveip(document.querySelector(velger));
      return ut;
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

  /* ---------------------------------------------------------- tall og tekst
     Et tall som endrer seg teller seg dit i stedet for å hoppe, og tekst som byttes toner over i stedet for å knekke. */
  const TALL = '.count,.sum-card b,.sb-item b';
  const BYTT = '.menu-state,.cmd-segk,.sett-rad small';
  const num = (t) => (/^-?\d+([.,]\d+)?$/.test(String(t).trim()) ? parseFloat(String(t).replace(',', '.')) : null);
  function tikk(el, fra, til, tekst) {
    cancelAnimationFrame(el._glRaf);
    const des = (String(tekst).split(/[.,]/)[1] || '').length, komma = String(tekst).includes(',');
    const t0 = performance.now(), varer = 520;
    const steg = (nu) => {
      const p = Math.min(1, (nu - t0) / varer), e = 1 - Math.pow(1 - p, 4);
      const v = p >= 1 ? til : fra + (til - fra) * e;
      const s = p >= 1 ? tekst : v.toFixed(des).replace('.', komma ? ',' : '.');
      el._glVent = s; el.textContent = s;
      if (p < 1) el._glRaf = requestAnimationFrame(steg);
    };
    el._glRaf = requestAnimationFrame(steg);
  }
  const bytteLogg = new WeakMap();
  new MutationObserver((liste) => {
    if (!paa() || rolig()) return;
    const sett = new Set();
    for (const m of liste) {
      const t = m.target.nodeType === 3 ? m.target.parentElement : m.target;
      if (t && t.closest && !t.closest('#naboOverlay')) sett.add(t);   // NABO's numbers just change
    }
    for (const t of sett) {
      const tall = t.closest(TALL);
      if (tall) {
        const na = tall.textContent;
        if (tall._glVent === na) continue;
        const til = num(na), fra = tall._glNum;
        tall._glNum = til;
        if (til !== null && fra !== undefined && fra !== null && fra !== til && Math.abs(til - fra) < 1e6 && synlig(tall)) tikk(tall, fra, til, na.trim());
        continue;
      }
      const byttet = t.closest(BYTT);
      if (!byttet || !synlig(byttet) || num(byttet.textContent) !== null) continue;
      const tekst = byttet.textContent.trim();
      const logg = bytteLogg.get(byttet) || {};
      if (logg.tekst === tekst) continue;
      const nu = performance.now();
      bytteLogg.set(byttet, {tekst, tid: nu});
      if (logg.tekst !== undefined && nu - (logg.tid || 0) > 1500) {
        byttet.classList.remove('gl-bytt'); void byttet.offsetWidth; byttet.classList.add('gl-bytt');
        setTimeout(() => byttet.classList.remove('gl-bytt'), 400);
      }
    }
  }).observe(document.body, {subtree: true, characterData: true, childList: true});
  document.querySelectorAll(TALL).forEach((e) => { e._glNum = num(e.textContent); });

  /* ---------------------------------------------------------- strøm
     En tynn linje løper under topplinjen hver gang nye verdier kommer inn. Ingen prikk: bare strømmen. */
  const topp = document.querySelector('.topbar');
  if (topp) {
    topp.classList.add('gl-topp');
    /* Ingen strek ved hver live-oppdatering: den ble en blå strek som gikk over skjermen hele tiden. */
  }
  /* Logoen kommer inn med en fjær et øyeblikk etter resten. */
  if (paa() && !rolig()) { const mrk = document.getElementById('brandMark'); if (mrk) { mrk.classList.add('gl-logo'); setTimeout(() => mrk.classList.remove('gl-logo'), 1400); } }

  /* ---------------------------------------------------------- kurver som flyter
     Kurvene i inspektøren, overvåkingen og skjemaet var rette streker som hoppet til ny form hver gang en verdi kom.
     Nå glattes de (monoton kubikk, ingen overskyting), og forrige form glir over i den nye. */
  const KURVE = '.trend-wrap polyline,.trend-wrap polygon,.spark polyline';
  const M = 72;
  const punkter = (s) => String(s || '').trim().split(/\s+/).map((p) => p.split(',').map(Number)).filter((a) => a.length === 2 && isFinite(a[0]) && isFinite(a[1]));
  function monoton(p) {
    const n = p.length, dx = [], dy = [], m = [], t = new Array(n);
    for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0] || 1e-6; dy[i] = p[i + 1][1] - p[i][1]; m[i] = dy[i] / dx[i]; }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
      if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
    }
    return (x) => {
      let i = 0; while (i < n - 2 && x > p[i + 1][0]) i++;
      const h = dx[i], s = Math.min(1, Math.max(0, (x - p[i][0]) / h)), s2 = s * s, s3 = s2 * s;
      return (2 * s3 - 3 * s2 + 1) * p[i][1] + (s3 - 2 * s2 + s) * h * t[i] + (-2 * s3 + 3 * s2) * p[i + 1][1] + (s3 - s2) * h * t[i + 1];
    };
  }
  function utled(el) {
    const nye = punkter(el.getAttribute('points'));
    const mid = el.tagName.toLowerCase() === 'polygon' ? nye.slice(1, -1) : nye;
    if (mid.length < 2) return null;
    const x0 = mid[0][0], x1 = mid[mid.length - 1][0];
    if (x1 - x0 < 1e-6) return null;
    const f = monoton(mid);
    return {nye, x0, x1, ys: Array.from({length: M}, (_, i) => f(x0 + (x1 - x0) * i / (M - 1)))};
  }
  function skriv(el, u, ys) {
    const pt = ys.map((y, i) => [u.x0 + (u.x1 - u.x0) * i / (M - 1), y]);
    const alle = el.tagName.toLowerCase() === 'polygon' ? [u.nye[0], ...pt, u.nye[u.nye.length - 1]] : pt;
    const s = alle.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
    el._glSkrev = s; el.setAttribute('points', s);
  }
  function flyt(el) {
    if (!paa() || rolig() || el.getAttribute('points') === el._glSkrev) return;
    const u = utled(el);
    if (!u) return;
    const fra = el._glNu || el._glY;
    cancelAnimationFrame(el._glRaf); clearTimeout(el._glTid);
    el._glY = u.ys;
    if (!fra || fra.length !== M || !synlig(el) || document.visibilityState !== 'visible') { el._glNu = u.ys; skriv(el, u, u.ys); return; }
    const t0 = performance.now(), D = 520;
    const slutt = () => { el._glNu = u.ys; skriv(el, u, u.ys); };
    const steg = (nu) => {
      const p = Math.min(1, (nu - t0) / D), e = 1 - Math.pow(1 - p, 3);
      if (p >= 1) { clearTimeout(el._glTid); slutt(); return; }
      const ys = fra.map((y, i) => y + (u.ys[i] - y) * e);
      el._glNu = ys; skriv(el, u, ys);
      el._glRaf = requestAnimationFrame(steg);
    };
    el._glRaf = requestAnimationFrame(steg);
    el._glTid = setTimeout(() => { cancelAnimationFrame(el._glRaf); slutt(); }, D + 120);
  }
  new MutationObserver((liste) => {
    for (const m of liste) {
      if (m.type === 'attributes') { if (m.target.matches && m.target.matches(KURVE)) flyt(m.target); continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches(KURVE)) flyt(n); n.querySelectorAll && n.querySelectorAll(KURVE).forEach(flyt); }
    }
  }).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['points']});
  document.querySelectorAll(KURVE).forEach(flyt);

  /* ---------------------------------------------------------- nedtrekkslister
     Nettleserens egen liste kan ikke animeres. Under Glatt utseende tegnes den i stedet av appen selv, og glir ut fra feltet. */
  let sel = null;
  function lukkSel(rask) {
    if (!sel) return;
    const {pop, felt} = sel; sel = null;
    felt.setAttribute('aria-expanded', 'false');
    pop.classList.remove('inn');
    setTimeout(() => pop.remove(), rask ? 0 : 300);
  }
  function aapneSel(felt) {
    if (sel && sel.felt === felt) { lukkSel(); return; }
    lukkSel(true);
    const pop = document.createElement('div');
    pop.className = 'gl-sel'; pop.setAttribute('role', 'listbox');
    const velg = (o) => {
      if (felt.value !== o.value) { felt.value = o.value; felt.dispatchEvent(new Event('input', {bubbles: true})); felt.dispatchEvent(new Event('change', {bubbles: true})); }
      lukkSel(); felt.focus();
    };
    const lag = (o) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'gl-sel-v' + (o.selected ? ' on' : ''); b.setAttribute('role', 'option'); b.textContent = o.textContent;
      b.disabled = o.disabled; b.onclick = () => velg(o);
      return b;
    };
    for (const k of felt.children) {
      if (k.tagName === 'OPTGROUP') { const g = document.createElement('div'); g.className = 'gl-sel-g'; g.textContent = k.label; pop.append(g); [...k.children].forEach((o) => pop.append(lag(o))); }
      else pop.append(lag(k));
    }
    document.body.append(pop);
    const r = felt.getBoundingClientRect();
    pop.style.minWidth = Math.max(r.width, 140) + 'px';
    const h = Math.min(pop.scrollHeight, 340);
    const under = window.innerHeight - r.bottom, opp = r.top > under && under < h + 12;
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
    pop.style.top = (opp ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
    pop.style.maxHeight = (opp ? r.top - 12 : under - 12) + 'px';
    pop.style.transformOrigin = opp ? 'bottom left' : 'top left';
    felt.setAttribute('aria-expanded', 'true');
    sel = {pop, felt};
    void pop.offsetWidth; pop.classList.add('inn');
    const paa1 = pop.querySelector('.on'); if (paa1) paa1.scrollIntoView({block: 'nearest'});
  }
  document.addEventListener('mousedown', (e) => {
    const f = e.target.closest && e.target.closest('select.field:not([multiple]):not([size])');
    if (f && paa() && !rolig() && e.button === 0 && !f.disabled) { e.preventDefault(); f.focus(); aapneSel(f); return; }
    if (sel && !e.target.closest('.gl-sel')) lukkSel();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!sel) return;
    const v = [...sel.pop.querySelectorAll('.gl-sel-v:not(:disabled)')];
    const na = document.activeElement && v.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); lukkSel(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const i = na >= 0 ? na + (e.key === 'ArrowDown' ? 1 : -1) : Math.max(0, v.findIndex((x) => x.classList.contains('on'))); (v[Math.max(0, Math.min(v.length - 1, i))] || v[0]).focus(); }
  }, true);
  window.addEventListener('blur', () => lukkSel(true));
  window.addEventListener('resize', () => lukkSel(true));

  /* ---------------------------------------------------------- lister som flettes
     Enhetslista og overvåkingen tegnes på nytt. Før så en ny liste ut som en ny side: alt hoppet. Nå sammenlignes den gamle og den nye,
     element for element etter nøkkel: det som er nytt kommer inn med fjær og forskyvning, det som var der glir til sin nye plass, og det som
     forsvant blir stående et øyeblikk og glir ut. Veiledningen i en tom liste regnes som ett element den også. */
  /* ---------------------------------------------------------- delt element
     Punktet du klikker på reiser fra raden til inspektøren. Det er selve punktet du ser reise, ikke bare en markering som skifter plass. */
  let sistRad = null;
  document.addEventListener('click', (ev) => {
    const tr = ev.target.closest && ev.target.closest('#pointsWrap tbody tr');
    if (!tr) return;
    const n = tr.querySelector('td.c-name'), v = tr.querySelector('td.c-val');
    const info = (c) => c && {r: c.getBoundingClientRect(), t: c.textContent.trim(), fs: getComputedStyle(c).fontSize};
    sistRad = {t: performance.now(), n: info(n), v: info(v)};
  }, true);
  /* Overleveringen: punktet du velger løftes fra raden og glir i en rolig bue til tittelen i inspektøren, mens en tynn strek
     tegnes etter det. Ett element, ikke tre: navnet er det som reiser, og strekken viser hvor det har vært. Det tar 580 ms med
     myk start og myk landing, slik at øyet rekker å følge det over. Når det er framme tones den ekte tittelen inn på samme
     sted og i samme størrelse, verdien ruller opp rett etter, og resten av inspektøren kommer til syne uten å flytte seg.
     Inspektøren venter ikke: den er allerede tegnet. Et nytt valg avbryter turen i stedet for å stable dem, og et valg som
     kommer rett etter forrige tur får ingen ny tur (rask gjennomgang av en rad etter rad skal ikke bli en parade). */
  let flyAktiv = [], sistTur = 0;
  function avbrytFly() { flyAktiv.forEach((e) => { try { e.remove(); } catch (x) {} }); flyAktiv = []; }
  const TUR_MS = 580;
  function sveve(fra, ti) {
    if (!fra || !fra.t || !ti || !synlig(ti)) return false;
    const rt = ti.getBoundingClientRect();
    if (!rt.width || !fra.r.width) return false;
    const f = document.createElement('div');
    f.className = 'gl-flyer gl-token';
    f.textContent = fra.t;
    f.setAttribute('aria-hidden', 'true');
    f.style.fontSize = fra.fs;
    document.body.appendChild(f);
    flyAktiv.push(f);
    const fb = f.getBoundingClientRect();
    const mal = parseFloat(getComputedStyle(ti).fontSize) || parseFloat(fra.fs) || 12;
    const s = Math.max(0.9, Math.min(1.5, mal / (parseFloat(fra.fs) || mal)));
    const sx = fra.r.left + fb.width / 2, sy = fra.r.top + fra.r.height / 2;
    const ex = rt.left + (fb.width * s) / 2, ey = rt.top + rt.height / 2;
    const dx = ex - sx, dy = ey - sy;
    if (Math.abs(dx) + Math.abs(dy) < 40) { f.remove(); return false; }
    const lift = -Math.min(64, Math.hypot(dx, dy) * 0.13);
    const d = 'M' + sx.toFixed(1) + ' ' + sy.toFixed(1)
      + ' C' + (sx + dx * 0.34).toFixed(1) + ' ' + (sy + lift).toFixed(1)
      + ' ' + (ex - dx * 0.34).toFixed(1) + ' ' + (ey + lift * 0.8).toFixed(1)
      + ' ' + ex.toFixed(1) + ' ' + ey.toFixed(1);
    const D = TUR_MS, glid = 'cubic-bezier(.55,.05,.2,1)';
    f.style.offsetPath = "path('" + d + "')";
    f.style.offsetRotate = '0deg';
    const tur = f.animate([
      {offsetDistance: '0%', transform: 'scale(1)'},
      {offsetDistance: '100%', transform: 'scale(' + s + ')'},
    ], {duration: D, easing: glid, fill: 'both'});
    f.animate([{opacity: 0}, {opacity: 1, offset: 0.12}, {opacity: 1, offset: 0.84}, {opacity: 0}],
      {duration: D, easing: 'linear', fill: 'both'});
    tur.onfinish = () => f.remove();
    setTimeout(() => f.remove(), D + 400);

    // Strekken som følger etter: tegnes med samme fart som navnet, og blekner når det er framme.
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'gl-ledning'); svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', innerWidth); svg.setAttribute('height', innerHeight);
    const sti = document.createElementNS(NS, 'path');
    sti.setAttribute('d', d); sti.setAttribute('pathLength', '1');
    sti.style.strokeDasharray = '1';
    svg.appendChild(sti);
    document.body.appendChild(svg);
    flyAktiv.push(svg);
    const an = sti.animate([
      {strokeDashoffset: 1, opacity: 0.55},
      {strokeDashoffset: 0, opacity: 0.55, offset: 0.62},
      {strokeDashoffset: 0, opacity: 0},
    ], {duration: D * 1.6, easing: glid, fill: 'both'});
    an.onfinish = () => svg.remove();
    setTimeout(() => svg.remove(), D * 1.6 + 400);
    return D;
  }
  etter('renderInspector', () => {
    if (!paa() || rolig() || !sistRad || performance.now() - sistRad.t > 700) return;
    const g = sistRad; sistRad = null;
    avbrytFly();
    const ti = document.querySelector('#inspector .insp-title span');
    const vi = document.querySelector('#inspector .insp-val');
    const rask = performance.now() - sistTur < 900;
    const D = rask ? 0 : sveve(g.n, ti);
    sistTur = performance.now();
    if (D) {
      // Den ekte tittelen kommer til syne akkurat når navnet er framme; verdien ruller opp rett etter.
      if (ti) ti.animate([{opacity: 0}, {opacity: 1}], {duration: 160, delay: D - 110, fill: 'backwards', easing: 'ease-out'});
      if (vi) vi.animate([{opacity: 0, transform: 'translateY(6px)'}, {opacity: 1, transform: 'none'}],
        {duration: 300, delay: D - 40, fill: 'backwards', easing: 'cubic-bezier(.2,.8,.2,1)'});
    }
    // Resten av inspektøren tones inn uten å flytte seg, i takt med at navnet nærmer seg.
    const resten = [...document.querySelectorAll('#inspector > *')].filter((e) => ti && !e.contains(ti) && !e.contains(vi) && e !== vi);
    resten.slice(0, 8).forEach((e, i) => e.animate([{opacity: 0}, {opacity: 1}],
      {duration: 260, delay: (D ? D * 0.5 : 0) + i * 40, fill: 'backwards', easing: 'ease-out'}));
  });

  /* Kvitteringen: når en skriving har gått gjennom, tegnes en hake med én strek ved siden av verdien, og en linje trekkes under den.
     Formen sier at det gikk bra, ikke fargen, så den leses likt av alle. Den dukker opp etter at inspektøren har lest tilbake
     det enheten faktisk har, ikke når knappen trykkes. */
  const SKREVET = /(er endret| changed$|er skrevet|is written|er frigitt| released$|frigitt)/i;
  foer('toast', (msg, feil) => {
    if (feil || !paa() || rolig() || document.visibilityState !== 'visible' || typeof msg !== 'string' || !SKREVET.test(msg)) return;
    setTimeout(() => {
      const v = document.querySelector('#inspector .insp-val');
      if (!v || !synlig(v)) return;
      const r = v.getBoundingClientRect();
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'gl-kvitt'); svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('width', 26); svg.setAttribute('height', 26); svg.setAttribute('viewBox', '0 0 26 26');
      svg.style.left = Math.min(innerWidth - 34, r.right - 30) + 'px'; svg.style.top = (r.top + r.height / 2 - 13) + 'px';
      const hake = document.createElementNS(NS, 'path');
      hake.setAttribute('d', 'M5 14 L11 20 L21 7');
      svg.appendChild(hake);
      document.body.appendChild(svg);
      hake.style.strokeDasharray = 30;
      const an = hake.animate([{strokeDashoffset: 30, opacity: 1}, {strokeDashoffset: 0, opacity: 1, offset: 0.4}, {strokeDashoffset: 0, opacity: 1, offset: 0.78}, {strokeDashoffset: 0, opacity: 0}],
        {duration: 1100, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'both'});
      an.onfinish = () => svg.remove();
      setTimeout(() => svg.remove(), 2000);
      const linje = document.createElement('i');
      linje.className = 'gl-kvitt-linje'; linje.setAttribute('aria-hidden', 'true');
      linje.style.left = r.left + 'px'; linje.style.top = (r.bottom + 1) + 'px'; linje.style.width = r.width + 'px';
      document.body.appendChild(linje);
      const a2 = linje.animate([{transform: 'scaleX(0)', opacity: 1}, {transform: 'scaleX(1)', opacity: 1, offset: 0.4}, {transform: 'scaleX(1)', opacity: 0}],
        {duration: 900, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'both'});
      a2.onfinish = () => linje.remove();
      setTimeout(() => linje.remove(), 1800);
    }, 380);
  });

  /* ---------------------------------------------------------- eska i sidelista
     Lukker du en gruppe, samles kortene i tallet i overskriften. Åpner du den, kommer de ut derfra igjen. Det er kopier som flyr, i et eget lag:
     selve lista folder seg i samme øyeblikk og venter ikke på dem, så ingenting hakker, hopper eller henger etter. */
  const ESKE_TID = 320, ESKE_MAKS = 10;
  function eske(boks, hode, lukker) {
    if (boks && boks._eske) { boks._eske(); boks._eske = null; }
    if (!paa() || rolig() || document.visibilityState !== 'visible' || !boks || !hode) return;
    const liste = document.getElementById('devList');
    const maal = hode.querySelector('.vgroup-n') || hode;
    if (!liste) return;
    const L = liste.getBoundingClientRect();
    // Only what can be seen flies: cards in a folded group inside this one, or scrolled away, are left out.
    const kort = [];
    for (const el of boks.querySelectorAll('.dev')) {
      if (kort.length >= ESKE_MAKS) break;
      const inni = el.parentElement.closest('.av');
      if (inni && inni !== boks && boks.contains(inni)) continue;
      const r = el.getBoundingClientRect();
      if (r.width && r.height && r.bottom > L.top && r.top < L.bottom) kort.push({el, r});
    }
    if (!kort.length) return;
    const m = maal.getBoundingClientRect(), mx = m.left + m.width / 2, my = m.top + m.height / 2;
    const steg = Math.min(20, 110 / kort.length);
    const lag = document.createElement('div');
    lag.className = 'gl-eske';
    lag.setAttribute('aria-hidden', 'true');
    lag.style.setProperty('--vc', getComputedStyle(kort[0].el).getPropertyValue('--vc'));
    const ekte = [];
    kort.forEach(({el, r}, i) => {
      const k = el.cloneNode(true);
      k.removeAttribute('data-ip');
      k.tabIndex = -1;
      k.style.cssText += `;position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;animation:none;transition:none;overflow:hidden;box-sizing:border-box`;
      lag.appendChild(k);
      const dx = mx - (r.left + r.width / 2), dy = my - (r.top + r.height / 2);
      // Halfway the card is already a small plate without text, so nothing is read through anything else while the list folds under it.
      const ute = {transform: 'none', opacity: 1};
      const halv = {transform: `translate(${dx * 0.4}px,${dy * 0.4}px) scale(.5,.42)`, opacity: 1, offset: lukker ? 0.45 : 0.55};
      const inne = {transform: `translate(${dx}px,${dy}px) scale(.08,.16)`, opacity: 0};
      const tid = {duration: ESKE_TID, delay: i * steg, easing: lukker ? 'cubic-bezier(.35,0,.6,1)' : 'cubic-bezier(.3,0,.2,1)', fill: 'both'};
      k.animate(lukker ? [ute, halv, inne] : [inne, halv, ute], tid);
      for (const del of k.children) {
        del.animate(lukker ? [{opacity: 1}, {opacity: 0, offset: 0.35}, {opacity: 0}] : [{opacity: 0}, {opacity: 0, offset: 0.6}, {opacity: 1}], tid);
      }
      if (!lukker) ekte.push(el.animate([{opacity: 0}, {opacity: 0, offset: 0.9}, {opacity: 1}], {duration: ESKE_TID + i * steg + 40, fill: 'backwards'}));
    });
    document.body.appendChild(lag);
    const ferdig = ESKE_TID + (kort.length - 1) * steg;
    // One quiet beat from the number as the cards arrive, or as they leave.
    maal.animate([{transform: 'scale(1)'}, {transform: 'scale(1.22)', offset: 0.4}, {transform: 'scale(1)'}],
      {duration: 260, delay: lukker ? ferdig - 110 : 0, easing: 'ease-out'});
    const slutt = () => { clearTimeout(tid); lag.remove(); ekte.forEach((a) => a.cancel()); };
    const tid = setTimeout(() => { slutt(); boks._eske = null; }, ferdig + 60);
    boks._eske = slutt;
  }

  const FLETT = [
    ['renderDevices', '#devList', '.dev,.guide', (e) => (e.dataset.ip ? 'd:' + e.dataset.ip : 'g:' + String(e.className).split(' ')[0])],
    ['renderWatch', '#watchList', '.watch-row,.watch-tom', (e) => (e.classList.contains('watch-tom') ? 't' : 'w:' + ((e.querySelector('.watch-name') || {}).title || '') + '|' + ((e.querySelector('.watch-ip') || {}).textContent || ''))],
  ];
  const FJAER = 'cubic-bezier(.32,.72,0,1)';
  function flett(navn, velger, deler, nokkel) {
    const f = window[navn];
    if (typeof f !== 'function') return;
    window[navn] = function (...a) {
      const c0 = document.querySelector(velger);
      if (!paa() || rolig() || !c0 || !synlig(c0) || document.visibilityState !== 'visible') return f.apply(this, a);
      const fer = new Map();
      const els = [...c0.querySelectorAll(deler)];
      if (els.length > 120) return f.apply(this, a);
      for (const e of els) { const k = nokkel(e); if (k && !fer.has(k)) fer.set(k, {r: e.getBoundingClientRect(), kl: e.cloneNode(true)}); }
      const ut = f.apply(this, a);
      const c1 = document.querySelector(velger);
      if (!c1) return ut;
      const brukt = new Set();
      let n = 0;
      for (const e of c1.querySelectorAll(deler)) {
        const k = nokkel(e);
        if (!k) continue;
        brukt.add(k);
        const g = fer.get(k);
        if (g) {
          const r1 = e.getBoundingClientRect(), dx = g.r.left - r1.left, dy = g.r.top - r1.top;
          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) e.animate([{transform: 'translate(' + dx + 'px,' + dy + 'px)'}, {transform: 'none'}], {duration: 520, easing: FJAER});
        } else if (n < 12) {
          e.animate([{opacity: 0, transform: 'translateX(-18px) scale(.97)', filter: 'blur(5px)'}, {opacity: 1, transform: 'none', filter: 'blur(0)'}],
            {duration: 560, delay: n * 45, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards'});
          n++;
        }
      }
      let m = 0;
      for (const [k, g] of fer) {
        if (brukt.has(k) || m >= 12 || !g.r.width || !g.r.height) continue;
        m++;
        const sp = g.kl;
        sp.removeAttribute('id'); sp.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
        Object.assign(sp.style, {position: 'fixed', left: g.r.left + 'px', top: g.r.top + 'px', width: g.r.width + 'px', height: g.r.height + 'px', margin: '0', zIndex: '4', pointerEvents: 'none', overflow: 'hidden'});
        sp.setAttribute('aria-hidden', 'true'); sp.classList.add('gl-ghost');
        document.body.appendChild(sp);
        const an = sp.animate([{opacity: 1, transform: 'none', filter: 'blur(0)'}, {opacity: 0, transform: 'translateX(22px) scale(.97)', filter: 'blur(5px)'}], {duration: 380, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards'});
        an.onfinish = () => sp.remove();
        setTimeout(() => sp.remove(), 900);
      }
      return ut;
    };
  }
  FLETT.forEach((x) => flett(...x));

  /* Et element som skal bort får en utgang først: det glir og toner ut, og blir fjernet når det er borte. */
  function ut(el) {
    if (!el || !el.isConnected) return;
    if (!paa() || rolig() || document.visibilityState !== 'visible') { el.remove(); return; }
    el.style.pointerEvents = 'none'; el.dataset.glUt = '1';
    el.setAttribute('aria-hidden', 'true');
    const an = el.animate([{opacity: 1, transform: getComputedStyle(el).transform === 'none' ? 'none' : getComputedStyle(el).transform}, {opacity: 0, transform: 'translateY(-10px) scale(.92)'}],
      {duration: 340, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards'});
    an.onfinish = () => el.remove();
    setTimeout(() => el.remove(), 700);
  }

  window.nabeGlatt = {paa, oppdater, bruk, inn, tikk, ut, eske};
})();
