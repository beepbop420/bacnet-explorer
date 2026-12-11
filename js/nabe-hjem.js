/* NABE - the home: the plant itself in the middle of the screen when no device is open.

   The systems the names of the points tell about (air handling units, heating and cooling circuits) as cards,
   each with a line drawing of what it is, one large number and a short ruler to the setpoint, or as a list
   when there are many. What needs a hand sits in a row at the top. Every number says how old it is.

   It is redrawn in place: the nodes that are the same stay (the search field keeps its focus, a running fan
   keeps turning), a number that changed rolls to its new value, and the ruler dot slides. Nothing here
   states a condition by colour alone: alarm has a bell and a word, a stopped fan says so in text. */
'use strict';

(function hjem() {
  const FERSK_S = 10, GAMMEL_S = 180;
  const HJ = {sok: '', filter: '', rediger: false, visning: null, lukket: new Set(), lest: {}};
  try { const p = loadPrefs(); HJ.visning = p.hjemVisning || null; HJ.lukket = new Set(p.hjemLukket || []); } catch { /* defaults */ }

  /* ----------------------------------------------------------- when was it read */
  etter('cachePoints', function (_r, ip) { HJ.lest[ip] = Date.now(); planlegg(); });

  function alder(ip) {
    const t = HJ.lest[ip];
    if (!t) return null;
    return Math.max(0, Math.round((Date.now() - t) / 1000));
  }
  function alderTekst(s) {
    if (s === null) return '';
    if (s < FERSK_S) return T('lest nå', 'read now');
    const n = s < 90 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} ${T('t', 'h')}`;
    return T(`lest for ${n} siden`, `read ${n} ago`);
  }

  /* ---------------------------------------------------------------- the data */
  /* Controllers often carry the same name (Beckhoff_0): then the last part of the address tells them apart. */
  function merke(ip) {
    const d = S.devices.find((x) => x.address === ip);
    const navn = (d && d.object_name) || '';
    const likt = S.devices.filter((x) => (x.object_name || '') === navn).length > 1;
    const adr = String(ip).replace(/^(mb|kx):/, '');
    const m = /^\d+\.\d+\.\d+\.(\d+)/.exec(adr);
    return likt || !navn ? `${navn || T('Enhet', 'Device')} ${m ? '.' + m[1] : adr}` : navn;
  }
  const GENERISK = new Set(['Aggregat', 'Air handling', 'Varme', 'Heating', 'Kjøling', 'Cooling']);
  function systemer() {
    const sk = window.nabeSkjema;
    if (!sk) return [];
    return sk.oversiktKort().map((k) => ({
      key: `${k.ip}|${k.s.type}|${k.s.id || k.navn}`, ip: k.ip, type: k.s.type, id: k.s.id || k.navn,
      fane: k.s.type === 'ventilasjon' ? 'v:' + k.s.id : k.s.type,
      navn: GENERISK.has(k.navn) ? '' : (k.s.id ? k.navn : ''), enhet: merke(k.ip), tall: k.tall, hoved: k.hoved, hoved2: k.hoved2,
      alarm: k.alarm, haand: k.haand, gaar: k.gaar, drift: k.drift, rom: k.rom, alder: alder(k.ip),
    }));
  }
  const fmtT = (v) => {
    const t = Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1);
    return T(t.replace('.', ','), t);
  };
  const lesAv = () => {
    const med = S.devices.filter((d) => S.cache[d.address] || (typeof skalForhaandsleses === 'function' ? skalForhaandsleses(d) : true));
    const lest = med.filter((d) => S.cache[d.address]).length;
    const feilet = med.filter((d) => PRE.failed.has(d.address) && !S.cache[d.address]).length;
    return {total: med.length, lest, feilet, leser: PRE.on && lest + feilet < med.length && !S.scanJob};
  };

  /* ---------------------------------------------------------- line drawings */
  const STR = (gaar) => `<path class="hj-str${gaar ? ' gaar' : ''}" d="M5 9.5h54M5 26.5h54"/>`;
  const GLYF = {
    ventilasjon: (gaar) => `<svg class="hj-glyf" viewBox="0 0 64 36" aria-hidden="true"><rect x="1.5" y="5.5" width="61" height="25" rx="4"/>${STR(gaar)}<path d="M11 5.5v25M16 5.5v25"/><path d="M23 11l9 14M32 11l-9 14"/><path d="M38 12l4.5 6-4.5 6"/><g class="hj-snurr${gaar ? ' gaar' : ''}" style="transform-origin:52px 18px"><circle cx="52" cy="18" r="7.5" class="hj-fyll"/><path d="M52 18v-6.5M52 18l5.6 3.3M52 18l-5.6 3.3"/></g></svg>`,
    varme: (gaar) => `<svg class="hj-glyf" viewBox="0 0 64 36" aria-hidden="true"><path class="hj-rør" d="M9 6h46a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"/><path class="hj-str${gaar ? ' gaar' : ''}" d="M9 6h46a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"/><path d="M42 12v12M47 12v12M52 12v12"/><g class="hj-snurr${gaar ? ' gaar' : ''}" style="transform-origin:20px 30px"><circle cx="20" cy="30" r="6" class="hj-fyll"/><path d="M20 30v-4.6M20 30l4 2.3M20 30l-4 2.3"/></g></svg>`,
    kjoling: (gaar) => `<svg class="hj-glyf" viewBox="0 0 64 36" aria-hidden="true"><path class="hj-rør" d="M9 6h46a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"/><path class="hj-str${gaar ? ' gaar' : ''}" d="M9 6h46a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"/><path d="M47 11v14M41 14.5l12 7M41 21.5l12-7"/><g class="hj-snurr${gaar ? ' gaar' : ''}" style="transform-origin:20px 30px"><circle cx="20" cy="30" r="6" class="hj-fyll"/><path d="M20 30v-4.6M20 30l4 2.3M20 30l-4 2.3"/></g></svg>`,
  };

  /* ------------------------------------------------------------- one system */
  function tilstand(k) {
    if (!k.drift) return '';
    return k.gaar ? T('i drift', 'running') : T('står', 'stopped');
  }
  function linjal(k) {
    const h = k.hoved;
    if (!h || h.sp === null) return '';
    const d = h.v - h.sp;
    const pos = Math.max(0, Math.min(1, 0.5 + d / 10));
    const ute = Math.abs(d) > 5;
    const ord = Math.abs(d) <= 0.5 ? T('på mål', 'on target') : `${fmtT(Math.abs(d))} ${d > 0 ? T('over', 'above') : T('under', 'below')}`;
    return `<span class="hj-maal"><span class="hj-linje${ute ? ' ute' : ''}"><b class="hj-band"></b><i style="left:${(pos * 100).toFixed(1)}%"></i></span><span class="hj-sp">${esc(T('mål', 'target'))} ${esc(fmtT(h.sp))} <em>${esc(ord)}</em></span></span>`;
  }
  function stor(k, h, del) {
    return h ? `<b class="hj-tall" data-k="${esc(k.key + del)}" data-v="${h.v}">${esc(fmtT(h.v))}<small>${esc(h.u)}</small></b>` : '';
  }
  // «mål 19,0 · 6,4 over»: the setpoint and the distance to it, in words.
  function maalTekst(h) {
    if (!h || h.sp === null) return '';
    const d = h.v - h.sp;
    return `${T('mål', 'target')} ${fmtT(h.sp)} · ${Math.abs(d) <= 0.5 ? T('på mål', 'on target') : `${fmtT(Math.abs(d))} ${d > 0 ? T('over', 'above') : T('under', 'below')}`}`;
  }
  function tekstLinje(k) { return [k.navn, tilstand(k)].filter(Boolean).join(' · '); }

  function kort(k, i, flereEnheter) {
    const gl = k.type === 'ventilasjon' ? 'ventilasjon' : k.type === 'kjoling' ? 'kjoling' : 'varme';
    const h = k.hoved;
    const h2 = k.hoved2;
    const rest = k.tall.filter(([n]) => (!h || n !== h.n) && (!h2 || n !== h2.n));
    const gammel = k.alder !== null && k.alder > GAMMEL_S;
    const handlinger = (k.alarm ? `<em class="a"><i class="bjelle" aria-hidden="true"></i> ${k.alarm} ${T('i alarm', 'in alarm')}</em>` : '')
      + (k.haand ? `<em class="h">${k.haand} ${T('i hånd', 'in hand')}</em>` : '');
    return `<button type="button" class="hj-kort${k.alarm ? ' alarm' : ''}${gammel ? ' gammel' : ''}" style="--i:${Math.min(i, 12)}" data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}">
      <span class="hj-topp"><b>${esc(k.id)}</b>${GLYF[gl](k.gaar)}</span>
      <span class="hj-navn">${esc(tekstLinje(k))}</span>
      ${h ? `<span class="hj-par"><span class="hj-hoved"><i>${esc(h.n)}</i>${stor(k, h, '')}</span>${h2 ? `<span class="hj-hoved"><i>${esc(h2.n)}</i>${stor(k, h2, '|2')}</span>` : ''}</span>${linjal(k)}` : ''}
      ${rest.map(([n, v, sp]) => `<span class="ov-rad"><i>${esc(n)}</i><b>${esc(v)}</b>${sp ? `<u>${esc(sp)}</u>` : ''}</span>`).join('')}
      <span class="hj-fot"><span class="hj-merk">${handlinger}</span><span class="hj-sted">${flereEnheter ? esc(k.enhet) : ''}</span><span class="hj-alder">${esc(alderTekst(k.alder))}</span></span></button>`;
  }
  function rad(k, flereEnheter) {
    const h = k.hoved, h2 = k.hoved2;
    const gammel = k.alder !== null && k.alder > GAMMEL_S;
    const celle = (x, del) => x ? `<span class="hj-r-v"><i>${esc(x.n)}</i>${stor(k, x, del)}${x.sp !== null ? `<u>${esc(maalTekst(x))}</u>` : ''}</span>` : '<span class="hj-r-v"></span>';
    return `<button type="button" class="hj-rad${k.alarm ? ' alarm' : ''}${gammel ? ' gammel' : ''}" data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}">
      <b class="hj-r-id">${esc(k.id)}</b><span class="hj-r-navn">${esc(tekstLinje(k))}</span>
      ${celle(h, '')}${celle(h2, '|2')}
      <span class="hj-r-st">${k.alarm ? `<em class="a"><i class="bjelle" aria-hidden="true"></i> ${k.alarm} ${T('i alarm', 'in alarm')}</em>` : ''}${k.haand ? `<em class="h">${k.haand} ${T('i hånd', 'in hand')}</em>` : ''}</span>
      <span class="hj-r-sted">${flereEnheter ? `<span>${esc(k.enhet)}</span>` : ''}<span>${esc(alderTekst(k.alder))}</span></span></button>`;
  }

  /* ------------------------------------------------------------- the page */
  function tittel() {
    let n = typeof asNavn === 'function' ? asNavn() : '';
    const k = typeof asNokkel === 'function' ? asNokkel() : '';
    if (k && n.endsWith(`(${k})`)) n = k;
    return n || T('Anlegget nå', 'The plant now');
  }

  function innhold(alle) {
    const les = lesAv();
    const flereEnheter = new Set(alle.map((k) => k.ip)).size > 1;
    const sok = HJ.sok.trim().toLowerCase();
    const treff = (k) => (!sok || `${k.id} ${k.navn} ${k.enhet} ${k.ip}`.toLowerCase().includes(sok))
      && (!HJ.filter || (HJ.filter === 'alarm' ? k.alarm > 0 : k.haand > 0));
    const visning = HJ.visning || (alle.length > 18 ? 'liste' : 'kort');
    const antAlarm = alle.reduce((n, k) => n + k.alarm, 0), antHaand = alle.reduce((n, k) => n + k.haand, 0);
    const sys = alle.length;

    // The head: name, then one sentence whose numbers can be pressed.
    const deler = [`<span>${sys} ${T(sys === 1 ? 'system' : 'systemer', 'systems')}</span>`];
    if (antAlarm) deler.push(`<button type="button" class="hj-teller a${HJ.filter === 'alarm' ? ' valgt' : ''}" data-filter="alarm" aria-pressed="${HJ.filter === 'alarm'}"><i class="bjelle" aria-hidden="true"></i> ${antAlarm} ${T('i alarm', 'in alarm')}</button>`);
    if (antHaand) deler.push(`<button type="button" class="hj-teller h${HJ.filter === 'haand' ? ' valgt' : ''}" data-filter="haand" aria-pressed="${HJ.filter === 'haand'}">${antHaand} ${T('i hånd', 'in hand')}</button>`);
    deler.push(`<span>${T(`${les.lest} av ${les.total} enheter lest`, `${les.lest} of ${les.total} devices read`)}</span>`);
    const bar = les.leser ? `<span class="hj-lese" role="progressbar" aria-valuemin="0" aria-valuemax="${les.total}" aria-valuenow="${les.lest}"><span><i style="width:${Math.round(100 * les.lest / Math.max(1, les.total))}%"></i></span>${T('leser anlegget', 'reading the plant')}</span>` : '';
    const hode = `<div class="hj-hode">
      <h2><button type="button" class="hj-navnknapp" data-rediger="1" title="${esc(T('Gi anlegget et navn', 'Give the plant a name'))}">${esc(tittel())}</button>${tittel() === (typeof asNokkel === 'function' ? asNokkel() : '') ? `<button type="button" class="hj-gi" data-rediger="1">${esc(T('Gi navn', 'Name it'))}</button>` : ''}</h2>
      <p>${deler.join('<span class="hj-skille"></span>')}</p>${bar}</div>`;

    // What needs a hand: first, before anything is sorted into groups.
    const trenger = alle.filter((k) => k.alarm || k.haand).sort((a, b) => (b.alarm - a.alarm) || (b.haand - a.haand) || NORSK.compare(a.id, b.id) || NORSK.compare(a.ip, b.ip));
    const idTall = new Map(); alle.forEach((k) => idTall.set(k.id, (idTall.get(k.id) || 0) + 1));
    const opp = trenger.length && !HJ.filter && !sok
      ? `<div class="hj-opp"><span class="hj-opp-t">${T('Trenger oppmerksomhet', 'Needs attention')}</span><div class="hj-opp-liste">${trenger.slice(0, 8).map((k) => `<button type="button" class="hj-chip${k.alarm ? ' a' : ' h'}" title="${esc(k.enhet)}" data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}"><b>${esc(k.id)}</b>${idTall.get(k.id) > 1 ? `<small>${esc(k.enhet)}</small>` : ''}<em>${k.alarm ? `<i class="bjelle" aria-hidden="true"></i> ${k.alarm} ${T('i alarm', 'in alarm')}` : `${k.haand} ${T('i hånd', 'in hand')}`}</em></button>`).join('')}${trenger.length > 8 ? `<span class="hj-opp-mer">+${trenger.length - 8}</span>` : ''}</div></div>` : '';

    // The groups.
    const GRUPPER = [['ventilasjon', T('Ventilasjon', 'Ventilation')], ['varme', T('Varme', 'Heating')], ['kjoling', T('Kjøling', 'Cooling')]];
    let i = 0, vist = 0;
    const grupper = GRUPPER.filter(([t]) => alle.some((k) => k.type === t)).map(([t, navn]) => {
      const liste = alle.filter((k) => k.type === t).sort((a, b) => (b.alarm - a.alarm) || (b.haand - a.haand) || NORSK.compare(a.id, b.id) || NORSK.compare(a.ip, b.ip));
      const synlige = liste.filter(treff);
      if (!synlige.length) return '';
      vist += synlige.length;
      const lukket = HJ.lukket.has(t) && !sok && !HJ.filter;
      const tell = synlige.length === liste.length ? `${liste.length}` : `${synlige.length} / ${liste.length}`;
      const kropp = lukket ? '' : visning === 'liste'
        ? `<div class="hj-liste">${synlige.map((k) => rad(k, flereEnheter)).join('')}</div>`
        : `<div class="ov-gitter hj-gitter">${synlige.map((k) => kort(k, i++, flereEnheter)).join('')}</div>`;
      return `<div class="hj-gruppe${lukket ? ' lukket' : ''}"><button type="button" class="hj-gt" data-grupper="${t}" aria-expanded="${!lukket}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3"/></svg><span>${navn}</span><small>${tell}</small></button>${kropp}</div>`;
    }).join('');

    let midt = grupper;
    if (!alle.length) {
      // Nothing the names can be drawn from (yet).
      if (les.leser) {
        midt = `<div class="hj-skjelett" aria-hidden="true">${'<span class="hj-sk"><i></i><i></i><i></i></span>'.repeat(3)}</div>`;
      } else if (!les.lest) {
        midt = `<div class="hj-ingen"><b>${T('Ingen enheter er lest ennå.', 'No devices have been read yet.')}</b><span>${T('Åpne en enhet i listen til venstre, så tegnes anlegget etter hvert som enhetene leses.', 'Open a device in the list on the left, and the plant is drawn as the devices are read.')}</span></div>`;
      } else {
        midt = `<div class="hj-ingen"><b>${T('Fant ingen aggregater eller varmekurser i navnene.', 'Found no air handling units or heating circuits in the names.')}</b><span>${T('Åpne en enhet i listen til venstre, eller søk i hele anlegget med Ctrl F.', 'Open a device in the list on the left, or search the whole plant with Ctrl F.')}</span></div>`;
      }
    } else if (!vist) {
      midt = `<div class="hj-ingen"><b>${T('Ingen systemer passer.', 'No systems match.')}</b><span>${T('Fjern søket eller filteret for å se alle.', 'Clear the search or the filter to see all.')}</span></div>`;
    }

    const ulest = S.devices.filter((d) => d && d.address && !S.cache[d.address]).slice(0, 8);
    const ulestHtml = ulest.length ? `<div class="hj-ulest"><span>${T('Ikke lest ennå', 'Not read yet')}</span>${ulest.map((d) => `<button type="button" class="tom-valg" data-adr="${esc(d.address)}"><b>${esc(d.object_name || ('Enhet ' + d.device_instance))}</b><small>${esc(String(d.address).replace(/^mb:|^kx:/, ''))}</small></button>`).join('')}</div>` : '';

    const verktoy = sys > 6 ? `<div class="hj-verktoy"><label class="hj-sok"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg><input type="search" id="hjSok" autocomplete="off" spellcheck="false" placeholder="${esc(T('Søk i systemene', 'Search the systems'))}" aria-label="${esc(T('Søk i systemene', 'Search the systems'))}" value="${esc(HJ.sok)}"></label>
      <span class="hj-veksle" role="group" aria-label="${esc(T('Visning', 'View'))}"><button type="button" data-visning="kort" aria-pressed="${visning === 'kort'}">${T('Kort', 'Cards')}</button><button type="button" data-visning="liste" aria-pressed="${visning === 'liste'}">${T('Liste', 'List')}</button></span></div>` : '';
    return {hode, opp, verktoy, midt, ulestHtml};
  }

  function side() {
    const alle = systemer();
    const d = innhold(alle);
    return {html: `${HJ.rediger ? '<div class="hj-hode"></div>' : d.hode}${d.opp ? d.opp : '<div class="hj-opp tom"></div>'}${d.verktoy}<div class="hj-midt">${d.midt}</div>${d.ulestHtml}<div class="tom-hint">${esc(T('Ctrl F søker i hele anlegget', 'Ctrl F searches the whole plant'))}</div>`};
  }

  /* --------------------------------------------------- drawn and redrawn */
  window.nabeHjemSide = function () {
    if (!S.devices.length || S.activeDev) return null;
    const s = side();
    return `<div class="empty tom-hjem">${s.html}</div>`;
  };

  let tid = null;
  function planlegg() { clearTimeout(tid); tid = setTimeout(oppdater, 400); }
  function oppdater() {
    const wrap = document.getElementById('pointsWrap');
    if (!wrap || S.activeDev || !S.devices.length || document.hidden) return;
    const rot = wrap.querySelector('.tom-hjem');
    if (!rot) { if (wrap.querySelector('.tom-midt')) renderPoints(); return; }
    if (HJ.rediger) return;
    // What the numbers were, so that those that moved can roll.
    const for_ = new Map();
    rot.querySelectorAll('[data-v]').forEach((e) => for_.set(e, {k: e.dataset.k, v: e.dataset.v}));
    morfInn(rot, side().html);
    for_.forEach((gml, e) => {
      if (!e.isConnected || e.dataset.k !== gml.k || e.dataset.v === gml.v) return;
      const opp = Number(e.dataset.v) > Number(gml.v);
      e.classList.remove('hj-rull-opp', 'hj-rull-ned');
      void e.offsetWidth;
      e.classList.add(opp ? 'hj-rull-opp' : 'hj-rull-ned');
      setTimeout(() => e.classList.remove('hj-rull-opp', 'hj-rull-ned'), 500);
    });
  }
  setInterval(() => { if (!document.hidden) oppdater(); }, 5000);
  etter('renderDevices', () => planlegg());

  /* ---------------------------------------------------------------- doing */
  document.addEventListener('click', (e) => {
    const rot = e.target.closest && e.target.closest('.tom-hjem');
    if (!rot) return;
    const kortEl = e.target.closest('.hj-kort, .hj-rad, .hj-chip');
    if (kortEl && window.nabeSkjema) { window.nabeSkjema.aapneKort(kortEl); return; }
    const f = e.target.closest('[data-filter]');
    if (f) { HJ.filter = HJ.filter === f.dataset.filter ? '' : f.dataset.filter; oppdater(); return; }
    const v = e.target.closest('[data-visning]');
    if (v) { HJ.visning = v.dataset.visning; savePrefs({hjemVisning: HJ.visning}); oppdater(); return; }
    const g = e.target.closest('[data-grupper]');
    if (g) {
      const t = g.dataset.grupper;
      if (HJ.lukket.has(t)) HJ.lukket.delete(t); else HJ.lukket.add(t);
      savePrefs({hjemLukket: [...HJ.lukket]});
      oppdater();
      return;
    }
    if (e.target.closest('[data-rediger]')) giNavn(rot);
  });
  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'hjSok') { HJ.sok = e.target.value; oppdater(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && e.target && e.target.id === 'hjSok' && HJ.sok) { HJ.sok = ''; e.target.value = ''; e.stopPropagation(); oppdater(); }
  }, true);

  /* Naming the plant, in place: the heading turns into a field. */
  function giNavn(rot) {
    const hode = rot.querySelector('.hj-hode');
    if (!hode || HJ.rediger) return;
    HJ.rediger = true;
    const gml = tittel();
    const h2 = hode.querySelector('h2');
    h2.innerHTML = `<input type="text" class="hj-navnfelt" maxlength="60" value="${esc(gml)}" aria-label="${esc(T('Navn på anlegget', 'Name of the plant'))}">`;
    const felt = h2.querySelector('input');
    felt.focus(); felt.select();
    let ferdig = false;
    const slutt = async (lagre) => {
      if (ferdig) return;
      ferdig = true;
      const ny = felt.value.trim().replace(/\s+/g, ' ');
      if (lagre && ny && ny !== gml) {
        try {
          const r = await api('/api/sites', {ranges: S.scanRanges, devices: [], name: ny});
          if (r && r.status === 'error') toast(r.error);
          else {
            const k = asNokkel();
            const a = SK.anlegg.find((x) => x.key === k);
            if (a) a.navn = ny; else SK.anlegg.push({key: k, navn: ny});
            toast(T('Navnet er lagret', 'The name is saved'));
          }
        } catch { toast(T('Fikk ikke lagret navnet', 'Could not save the name')); }
      }
      HJ.rediger = false;
      renderPoints();
    };
    felt.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); slutt(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); slutt(false); }
    });
    felt.addEventListener('blur', () => slutt(true));
  }

  window.nabeHjem = {tilstand: HJ, side, systemer, alderTekst, tittel};
})();
