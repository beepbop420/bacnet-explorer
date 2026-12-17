/* NABE - Systembilde: the whole plant on one drawing.

   Every air handling unit and every heating and cooling circuit NABE has read, on every device: circuits hang on a
   flow and return pipe (solid and dashed, so they are told apart without colour), air handlers are two ducts with
   their fans and heat recovery. What is wrong is written out on the part and listed on the side. A part opens the
   drawing of its own device. The values shown are read again while the picture is open. Reading only.

   It is drawn from the names of the points, like the drawings it is built on, not from the piping in the building.
   Loaded after nabe-skjema.js. */
'use strict';

(function () {
  const TAKT = 5000, AVVIK_GRADER = 3, BREDDE = 1120;
  const lag = document.createElement('div');
  lag.id = 'anleggsbildeLag';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);
  let tidtaker = 0, leser = false, sistLest = 0;

  const kort = () => (window.nabeSkjema ? window.nabeSkjema.oversiktKort() : []);
  const tallTekst = (v) => {
    const t = Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1);
    return T(t.replace('.', ','), t);
  };
  const enhetTegn = (u) => (/^(°c|c|degc|degreescelsius)?$/i.test(String(u || '')) ? '°C' : u);
  const kutt = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

  /* ------------------------------------------------------------ what is wrong */
  /* Shape and words for each, colour only on top: ▲ alarm, ■ in hand, ◆ a number that is off. */
  function avvik(k) {
    const ut = [];
    if (k.alarm) ut.push({art: 'alarm', form: '▲', tekst: `${k.alarm} ${T('i alarm', 'in alarm')}`});
    const h = k.hoved;
    // A part that stands still has no setpoint to keep. A setpoint of 0 is an input with nothing on it.
    if (h && h.sp && (k.gaar > 0 || !k.drift) && /c|°|deg/i.test(enhetTegn(h.u)) && Math.abs(h.v - h.sp) >= AVVIK_GRADER) {
      const d = tallTekst(Math.abs(h.v - h.sp));
      ut.push({art: 'tall', form: '◆', tekst: h.v < h.sp ? T(`${d}° under settpunkt`, `${d}° below setpoint`) : T(`${d}° over settpunkt`, `${d}° above setpoint`)});
    }
    if (k.samtidig) ut.push({art: 'tall', form: '◆', tekst: T('varmer og kjøler samtidig', 'heating and cooling at once')});
    if (k.gjv && k.gjv.lav) ut.push({art: 'tall', form: '◆', tekst: T(`lav gjenvinning, ${k.gjv.pst} %`, `low heat recovery, ${k.gjv.pst} %`)});
    if (k.haand) ut.push({art: 'haand', form: '■', tekst: `${k.haand} ${T('i hånd', 'in hand')}`});
    return ut;
  }
  const drift = (k) => (!k.drift ? '' : k.gaar ? T('går', 'running') : T('står', 'stopped'));
  const fane = (k) => (k.s.type === 'ventilasjon' ? 'v:' + k.s.id : k.s.type);
  const tittel = (k) => k.s.id || k.navn;

  /* --------------------------------------------------------------- the parts */
  const tekst = (x, y, t, kl, anker = 'start') => `<text x="${x}" y="${y}" class="${kl}" text-anchor="${anker}">${esc(t)}</text>`;
  const vifte = (x, y, gaar) => `<g class="ab-vifte${gaar ? ' gaar' : ''}" transform="translate(${x} ${y})"><circle r="13"/><g class="ab-blad"><path d="M0 0L-4-11A11 11 0 0 1 4-11ZM0 0L11.5 2A11 11 0 0 1 7.5 9ZM0 0L-7.5 9A11 11 0 0 1-11.5 2Z"/></g></g>`;
  const pumpe = (x, y, gaar) => `<g class="ab-pumpe${gaar ? ' gaar' : ''}" transform="translate(${x} ${y})"><circle r="12"/><path d="M-6 6L0-9L6 6Z"/></g>`;
  const merknader = (x, y, liste, maks) => liste.slice(0, maks).map((a, i) =>
    tekst(x, y + i * 16, `${a.form} ${a.tekst}${i === maks - 1 && liste.length > maks ? T(` · ${liste.length - maks} til`, ` · ${liste.length - maks} more`) : ''}`, `ab-merk ${a.art}`)).join('');
  const verdi = (x, y, h, etikett, anker = 'start') => (h
    ? tekst(x, y, etikett || h.n, 'ab-etikett', anker) + tekst(x, y + 21, `${tallTekst(h.v)} ${enhetTegn(h.u)}`, 'ab-tall', anker)
      + (h.sp !== null && h.sp !== undefined ? tekst(x, y + 36, `${T('settpunkt', 'setpoint')} ${tallTekst(h.sp)}`, 'ab-sp', anker) : '')
    : '');
  const ramme = (k, x, y, b, h, inni) => {
    const a = avvik(k);
    const les = [tittel(k), k.s.id ? k.navn : '', k.enhet, drift(k), ...a.map(z => z.tekst)].filter(Boolean).join(', ');
    return `<g class="ab-del${a.length ? ' har-avvik' : ''}" role="button" tabindex="0" data-ip="${esc(k.ip)}" data-fane="${esc(fane(k))}" aria-label="${esc(les)}">
      <title>${esc(les)}</title><rect class="ab-boks" x="${x}" y="${y}" width="${b}" height="${h}" rx="6"/>${inni}</g>`;
  };

  function kurs(k, x, y) {
    const b = 262, h = 158, a = avvik(k);
    return ramme(k, x, y, b, h,
      tekst(x + 12, y + 21, kutt(tittel(k), 22), 'ab-navn')
      + tekst(x + b - 12, y + 21, drift(k), 'ab-drift', 'end')
      + tekst(x + 12, y + 37, kutt([k.s.id ? k.navn : '', k.enhet].filter(Boolean).join(' · '), 38), 'ab-under')
      + verdi(x + 12, y + 57, k.hoved) + verdi(x + 118, y + 57, k.hoved2)
      + (k.drift ? pumpe(x + b - 28, y + 74, k.gaar > 0) : '')
      + merknader(x + 12, y + 122, a, 2));
  }

  function aggregat(k, x, y) {
    const b = 542, h = 166, a = avvik(k), til = y + 62, fra = y + 108;
    const kanal = (yy, retning) => `<path class="ab-kanal${retning > 0 ? '' : ' fra'}" d="M${x + 118} ${yy}H${x + b - 122}"/>
      <path class="ab-pil" d="M${x + 214 + (retning > 0 ? 0 : 8)} ${yy - 5}l${retning > 0 ? 8 : -8} 5l${retning > 0 ? -8 : 8} 5"/>`;
    const gj = k.gjv ? `<g class="ab-gjv"><rect x="${x + 250}" y="${til - 8}" width="48" height="62" rx="4"/><path d="M${x + 250} ${til - 8}l48 62M${x + 298} ${til - 8}l-48 62"/></g>`
      + tekst(x + 274, fra + 28, `${T('gjenvinning', 'recovery')} ${k.gjv.pst} %`, 'ab-under', 'middle') : '';
    return ramme(k, x, y, b, h,
      tekst(x + 12, y + 21, kutt(tittel(k), 26), 'ab-navn')
      + tekst(x + b - 12, y + 21, drift(k), 'ab-drift', 'end')
      + tekst(x + 12, y + 37, kutt([k.s.id ? k.navn : '', k.enhet].filter(Boolean).join(' · '), 70), 'ab-under')
      + kanal(til, 1) + kanal(fra, -1) + gj
      + (k.drift ? vifte(x + 370, til, k.gaar > 0) + vifte(x + 166, fra, k.gaar > 0) : '')
      + verdi(x + b - 110, y + 52, k.hoved, k.hoved && k.hoved.n)
      + verdi(x + 12, y + 92, k.hoved2, k.hoved2 && k.hoved2.n)
      + merknader(x + 12, y + 150, a, 1)
      + (a.length > 1 ? merknader(x + b / 2 + 20, y + 150, a.slice(1), 1) : ''));
  }

  /* One kind on one site: a heading, the pipes for a circuit, and the parts in rows. */
  function sone(type, navn, liste, y) {
    let d = tekst(12, y + 14, `${navn} · ${liste.length}`, 'ab-sone');
    y += 28;
    const luft = type === 'ventilasjon';
    const prRad = luft ? 2 : 4, b = luft ? 542 : 262, mellom = luft ? 12 : 16, hoyde = luft ? 166 : 158;
    for (let i = 0; i < liste.length; i += prRad) {
      const rad = liste.slice(i, i + prRad);
      if (!luft) {
        const siste = 12 + (rad.length - 1) * (b + mellom) + b - 30;
        const kl = type === 'kjoling' ? 'kjol' : 'varme';
        d += `<path class="ab-ror ${kl} tur" d="M12 ${y + 4}H${siste}"/><path class="ab-ror ${kl} retur" d="M12 ${y + 18}H${siste + 14}"/>`;
        if (!i) d += tekst(BREDDE - 8, y - 12, T('tur: hel linje · retur: stiplet', 'flow: solid line · return: dashed'), 'ab-under', 'end');
        rad.forEach((k, n) => {
          const x = 12 + n * (b + mellom);
          d += `<path class="ab-ror ${kl} tur" d="M${x + b - 44} ${y + 4}V${y + 32}"/><path class="ab-ror ${kl} retur" d="M${x + b - 30} ${y + 18}V${y + 32}"/>`;
          d += kurs(k, x, y + 32);
        });
        y += 32 + hoyde + 18;
      } else {
        rad.forEach((k, n) => { d += aggregat(k, 12 + n * (b + mellom), y); });
        y += hoyde + 14;
      }
    }
    return {d, y: y + 8};
  }

  function tegning(alle) {
    const steder = [...new Set(alle.map(k => (S.devices.find(x => x.address === k.ip) || {})._range || ''))];
    let d = '', y = 0;
    for (const sted of steder) {
      const her = alle.filter(k => ((S.devices.find(x => x.address === k.ip) || {})._range || '') === sted);
      if (steder.length > 1) {
        d += tekst(12, y + 22, (typeof nettNavn === 'function' && nettNavn(sted)) || sted || T('Anlegget', 'The plant'), 'ab-sted');
        y += 38;
      }
      for (const [type, navn] of [['varme', T('Varme', 'Heating')], ['ventilasjon', T('Ventilasjon', 'Ventilation')], ['kjoling', T('Kjøling', 'Cooling')]]) {
        const l = her.filter(k => k.s.type === type).sort((a, b) => NORSK.compare(tittel(a), tittel(b)) || NORSK.compare(a.ip, b.ip));
        if (!l.length) continue;
        const r = sone(type, navn, l, y);
        d += r.d; y = r.y;
      }
    }
    return `<svg class="ab-svg" viewBox="0 0 ${BREDDE} ${Math.max(y, 60)}" role="group" aria-label="${esc(T('Systembilde av anlegget', 'System picture of the plant'))}">${d}</svg>`;
  }

  function liste(alle) {
    const rang = {alarm: 0, tall: 1, haand: 2};
    const rader = alle.flatMap(k => avvik(k).map(a => ({k, a}))).sort((x, y) => rang[x.a.art] - rang[y.a.art] || NORSK.compare(tittel(x.k), tittel(y.k)));
    return `<div class="ab-t">${T('Avvik', 'Deviations')} <span>${rader.length}</span></div>` + (rader.length
      ? rader.map(({k, a}) => `<button type="button" class="ab-rad ${a.art}" data-ip="${esc(k.ip)}" data-fane="${esc(fane(k))}"><i aria-hidden="true">${a.form}</i><b>${esc(tittel(k))}</b><span>${esc(a.tekst)}</span><small>${esc(k.enhet)}</small></button>`).join('')
      : `<p class="ab-ingen">${T('Ingen avvik i det som er lest.', 'No deviations in what has been read.')}</p>`);
  }

  function meta(alle) {
    const lest = S.devices.filter(d => S.cache[d.address]).length;
    const naar = sistLest ? T('verdier lest ', 'values read ') + new Date(sistLest).toLocaleTimeString(T('nb-NO', 'en-GB')) : '';
    return [T(`${alle.length} systemer`, `${alle.length} systems`), T(`${lest} av ${S.devices.length} enheter lest`, `${lest} of ${S.devices.length} devices read`), naar].filter(Boolean).join(' · ');
  }

  /* Only what changed is touched, so the fans keep turning, the scroll stays and nothing flickers. */
  function flett(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
    if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return; }
    for (const n of [...a.attributes]) if (!b.hasAttribute(n.name)) a.removeAttribute(n.name);
    for (const n of b.attributes) if (a.getAttribute(n.name) !== n.value) a.setAttribute(n.name, n.value);
    const fra = [...a.childNodes], til = [...b.childNodes];
    til.forEach((c, i) => (fra[i] ? flett(fra[i], c) : a.append(c)));
    fra.slice(til.length).forEach(c => c.remove());
  }
  function settInn(el, html) {
    const ny = el.cloneNode(false);
    ny.innerHTML = html;
    flett(el, ny);
  }

  function tegn() {
    const alle = kort();
    settInn(lag.querySelector('.ab-meta'), esc(meta(alle)));
    settInn(lag.querySelector('.ab-kropp'), alle.length ? tegning(alle)
      : `<div class="gs-empty">${T('Fant ingen aggregater eller kurser i navnene på punktene som er lest. Åpne en enhet for å lese den.', 'Found no air handling units or circuits in the names of the points that have been read. Open a device to read it.')}</div>`);
    settInn(lag.querySelector('.ab-side'), liste(alle));
  }

  /* ------------------------------------------------------------ fresh values */
  async function les() {
    if (leser || lag.hidden || document.hidden || S.scanJob) return;
    const mal = {};
    for (const k of kort()) {
      if (typeof PRE !== 'undefined' && PRE.jobs.has(k.ip)) continue;
      for (const o of k.objider || []) (mal[k.ip] = mal[k.ip] || new Set()).add(o);
    }
    const targets = Object.fromEntries(Object.entries(mal).map(([ip, s]) => [ip, [...s].slice(0, 200)]));
    if (!Object.keys(targets).length) return;
    leser = true;
    try {
      const d = await api('/api/poll', {targets, behold: true});
      let noe = false;
      for (const [ip, verdier] of Object.entries(d.values || {})) {
        const punkter = new Map((S.cache[ip] || []).map(p => [p.objid, p]));
        for (const [o, v] of Object.entries(verdier)) {
          const p = punkter.get(o);
          if (p && v !== null && v !== undefined) { p.value = v; noe = true; }
        }
      }
      if (noe) { sistLest = Date.now(); if (!lag.hidden) tegn(); }
    } catch { /* the values already read stay, and the time of them says how old they are */ } finally { leser = false; }
  }

  function lukk() {
    if (lag.hidden) return;
    lag.hidden = true;
    clearInterval(tidtaker);
  }
  function aapne() {
    if (!S.devices.length) { toast(T('Skann et anlegg først', 'Scan a plant first')); return; }
    lag.innerHTML = `<div class="gs-modal ab-modal"><div class="gs-head"><span class="gd-tittel">${T('Systembilde', 'System picture')}</span><span class="ab-meta"></span>
      <button type="button" class="gs-close" style="margin-left:auto"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="ab-inni"><div class="ab-kropp"></div><aside class="ab-side"></aside></div>
      <div class="ab-fot">${T('Tegnet etter navn og beskrivelse på punktene, ikke etter rørføringen i bygget. Klikk en del for å åpne tegningen på enheten. Bare lesing.', 'Drawn from the names and descriptions of the points, not from the piping in the building. Click a part to open the drawing on its device. Read only.')}</div></div>`;
    sistLest = 0;
    lag.hidden = false;
    tegn();
    clearInterval(tidtaker);
    tidtaker = setInterval(les, TAKT);
    les();
    lag.querySelector('.gs-close').focus();
  }

  function velg(el) {
    const del = el.closest('[data-ip][data-fane]');
    if (!del) return false;
    lukk();
    window.nabeSkjema.aapneKort({dataset: {ip: del.dataset.ip, fane: del.dataset.fane}});
    return true;
  }
  lag.addEventListener('click', (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lukk(); return; }
    velg(e.target);
  });
  lag.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.ab-del')) { e.preventDefault(); velg(e.target); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lag.hidden) { lukk(); e.stopPropagation(); } }, true);
  // Something else may close every overlay at once; the reading stops with it.
  new MutationObserver(() => { if (lag.hidden) clearInterval(tidtaker); }).observe(lag, {attributes: true, attributeFilter: ['hidden']});

  if ($('anleggsbildeBtn')) $('anleggsbildeBtn').onclick = () => { closeMenus(); aapne(); };
  window.nabeAnleggsbilde = {aapne, lukk, avvik};
})();
