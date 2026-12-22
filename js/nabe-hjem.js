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
  const HJ = {filter: '', rediger: false, visning: null, lukket: new Set(), lest: {}, anlegg: ''};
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
      alarm: k.alarm, haand: k.haand, gaar: k.gaar, drift: k.drift, rom: k.rom, alder: alder(k.ip), gjv: k.gjv, samtidig: k.samtidig, folere: k.folere,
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

  /* ----------------------------------------------------------- the sites */
  /* With more than one network scanned the front page starts with all of them, and one site is a click further in. */
  const steder = () => {
    const alle = [...new Set(S.devices.map((d) => d._range).filter(Boolean))];
    const plass = (r) => { const i = (S.scanRanges || []).indexOf(r); return i < 0 ? 1e6 : i; };
    return alle.sort((a, b) => plass(a) - plass(b) || NORSK.compare(a, b));
  };
  const stedNavn = (r) => (typeof nettNavn === 'function' && nettNavn(r)) || r;
  const stedEnheter = (r) => S.devices.filter((d) => d._range === r);

  function flis(k, flere) {
    const h = k.hoved;
    const st = k.alarm ? `<i class="bjelle" aria-hidden="true"></i> ${k.alarm} ${T('i alarm', 'in alarm')}`
      : k.haand ? `${k.haand} ${T('i hånd', 'in hand')}` : esc(tilstand(k));
    return `<button type="button" class="hj-chip al-flis${k.alarm ? ' a' : k.haand ? ' h' : ''}" data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}" title="${esc([k.id, k.navn, k.enhet].filter(Boolean).join(' · '))}">
      <b>${esc(k.id && !/^(ventilasjon|varme|kjoling)$/.test(k.id) ? k.id : k.enhet)}</b><span>${h ? `${esc(fmtT(h.v))} ${esc(h.u)}` : '—'}</span><em>${st}</em>${flere ? `<small>${esc(k.enhet)}</small>` : ''}</button>`;
  }
  function oversikt(alle, liste) {
    const GRUPPER = [['ventilasjon', T('Ventilasjon', 'Ventilation')], ['varme', T('Varme', 'Heating')], ['kjoling', T('Kjøling', 'Cooling')]];
    const antAlarm = alle.reduce((n, k) => n + k.alarm, 0), antHaand = alle.reduce((n, k) => n + k.haand, 0);
    const les = lesAv();
    const deler = [`<span>${liste.length} ${T('anlegg', 'sites')}</span>`, `<span>${alle.length} ${T(alle.length === 1 ? 'system' : 'systemer', 'systems')}</span>`];
    if (antAlarm) deler.push(`<span><i class="bjelle" aria-hidden="true"></i> ${antAlarm} ${T('i alarm', 'in alarm')}</span>`);
    if (antHaand) deler.push(`<span>${antHaand} ${T('i hånd', 'in hand')}</span>`);
    deler.push(`<span>${T(`${les.lest} av ${les.total} enheter lest`, `${les.lest} of ${les.total} devices read`)}</span>`);
    const hode = `<div class="hj-hode"><h2>${T('Alle anlegg', 'All sites')}</h2><p>${deler.join('<span class="hj-skille"></span>')}</p></div>`;
    const felt = liste.map((r) => {
      const enheter = stedEnheter(r), ips = new Set(enheter.map((d) => d.address));
      const sys = alle.filter((k) => ips.has(k.ip));
      const alarm = sys.reduce((n, k) => n + k.alarm, 0), haand = sys.reduce((n, k) => n + k.haand, 0);
      const lest = enheter.filter((d) => S.cache[d.address]).length;
      // Several controllers have their own 360.001: then the tile says which one.
      const antall = new Map(); sys.forEach((k) => antall.set(`${k.type}|${k.id}`, (antall.get(`${k.type}|${k.id}`) || 0) + 1));
      const rader = GRUPPER.map(([t, navn]) => {
        const l = sys.filter((k) => k.type === t).sort((a, b) => (b.alarm - a.alarm) || (b.haand - a.haand) || NORSK.compare(a.id, b.id) || NORSK.compare(a.ip, b.ip));
        if (!l.length) return '';
        return `<div class="al-rad"><span class="al-type">${navn}<small>${l.length}</small></span><div class="al-fliser">${l.slice(0, 12).map((k) => flis(k, antall.get(`${k.type}|${k.id}`) > 1)).join('')}${l.length > 12 ? `<button type="button" class="al-mer" data-anlegg="${esc(r)}">+${l.length - 12}</button>` : ''}</div></div>`;
      }).join('');
      const tom = les.leser && lest < enheter.length ? T('Leser enhetene …', 'Reading the devices …') : T('Ingen aggregater eller kurser funnet i navnene.', 'No air handling units or circuits found in the names.');
      return `<section class="al-sted"><button type="button" class="al-hode" data-anlegg="${esc(r)}">
        <b>${esc(stedNavn(r))}</b><span>${enheter.length} ${T('enheter', 'devices')} · ${lest} ${T('lest', 'read')}${stedNavn(r) !== r ? ` · ${esc(r)}` : ''}</span>
        <span class="al-merk">${alarm ? `<em class="a"><i class="bjelle" aria-hidden="true"></i> ${alarm} ${T('i alarm', 'in alarm')}</em>` : ''}${haand ? `<em class="h">${haand} ${T('i hånd', 'in hand')}</em>` : ''}</span>
        <span class="al-aapne">${T('Åpne anlegget', 'Open site')} ›</span></button>${rader || `<p class="al-tom">${tom}</p>`}</section>`;
    }).join('');
    const steg = window.nabeLesing ? window.nabeLesing.html() : '';
    return {hode, steg, opp: '', siden: '', verktoy: '', midt: felt, ulestHtml: ''};
  }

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

  // Det anlegget selv ikke melder som alarm, men som koster penger. Sies med ord.
  function funn(k) {
    const ut = [];
    if (k.samtidig) ut.push({kort: T('varmer og kjøler', 'heating and cooling'),
      lang: T(`Varmer og kjøler samtidig · ${k.samtidig.varme} % og ${k.samtidig.kjol} %`, `Heating and cooling at once · ${k.samtidig.varme}% and ${k.samtidig.kjol}%`),
      tittel: T('Begge ventilene står åpne. Avfukting kan forklare det, ellers motarbeider de hverandre.', 'Both valves are open. Dehumidification can explain it, otherwise they work against each other.')});
    if (k.gjv && k.gjv.lav) ut.push({kort: T('lav gjenvinning', 'low recovery'),
      lang: T(`Lav gjenvinning · ${k.gjv.pst} %`, `Low heat recovery · ${k.gjv.pst}%`), tittel: gjvTittel(k)});
    for (const f of (window.nabeModerne ? window.nabeModerne.dode(k) : []).slice(0, 2)) ut.push({kort: T('død føler', 'dead sensor'),
      lang: T(`${f.navn} har ikke rørt seg på et døgn · ${f.v}`, `${f.navn} has not moved in a day · ${f.v}`),
      tittel: T('Enhetens egen trendlogg viser nøyaktig samme verdi hele døgnet. Sjekk kabel og føler.', "The controller's own trend log shows exactly the same value all day. Check cable and sensor.")});
    return ut;
  }
  const gjvTittel = (k) => { const g = (v) => (Math.round(v * 10) / 10).toLocaleString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO');
    return T(`Ute ${g(k.gjv.ute)}, etter gjenvinner ${g(k.gjv.etter)}, avtrekk ${g(k.gjv.avtrekk)}. Står på fullt, så sjekk rotor, reim, ising og bypass.`,
      `Outdoor ${g(k.gjv.ute)}, after recovery ${g(k.gjv.etter)}, extract ${g(k.gjv.avtrekk)}. It is at full output, so check rotor, belt, icing and bypass.`); };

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
      ${h ? `<span class="hj-par"><span class="hj-hoved"><i>${esc(h.n)}</i>${stor(k, h, '')}</span>${h2 ? `<span class="hj-hoved"><i>${esc(h2.n)}</i>${stor(k, h2, '|2')}</span>` : ''}</span>${linjal(k)}${window.nabeModerne ? window.nabeModerne.trend(k) : ''}` : ''}${window.nabeModerne ? window.nabeModerne.pendling(k) + window.nabeModerne.kurve(k) + window.nabeModerne.dagsband(k) : ''}
      ${rest.map(([n, v, sp]) => `<span class="ov-rad"><i>${esc(n)}</i><b>${esc(v)}</b>${sp ? `<u>${esc(sp)}</u>` : ''}</span>`).join('')}
      ${k.gjv && !k.gjv.lav ? `<span class="ov-rad"><i>${T('Gjenvinner', 'Recovery')}</i><b>${k.gjv.pst} %</b></span>` : ''}
      ${funn(k).map((f) => `<span class="hj-funn" title="${esc(f.tittel)}">${esc(f.lang)}</span>`).join('')}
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

  /* Siden du var her sist: noen få linjer, i ord. Hele listen ligger bak knappen. */
  let sidenLukket = 0;
  function sidenSist() {
    const s = typeof window.besokSiden === 'function' ? window.besokSiden() : null;
    if (!s || sidenLukket === s.t || HJ.filter) return '';
    const d = s.diff;
    const DELER = [
      ['alarmNy', T('ny alarm', 'new alarm'), T('nye alarmer', 'new alarms')],
      ['feilNy', T('ny feil', 'new fault'), T('nye feil', 'new faults')],
      ['borte', T('enhet svarer ikke lenger', 'device no longer answers'), T('enheter svarer ikke lenger', 'devices no longer answer')],
      ['overNy', T('ny overstyring', 'new override'), T('nye overstyringer', 'new overrides')],
      ['verdi', T('settpunkt endret', 'setpoint changed'), T('settpunkt endret', 'setpoints changed')],
      ['alarmBorte', T('alarm er borte', 'alarm is gone'), T('alarmer er borte', 'alarms are gone')],
    ].filter(([k]) => d[k].length);
    if (!DELER.length) return '';
    const eksempel = (k) => {
      const x = d[k][0];
      if (!x.objid) return x.enhet;
      return `${x.navn}${k === 'verdi' && typeof x.fra === 'number' && typeof x.til === 'number' ? ` ${fmtT(x.fra)} → ${fmtT(x.til)}` : ''}`;
    };
    return `<div class="sd-rot"><div class="sd-hode"><span>${esc(T('Siden du var her sist', 'Since you were last here'))}</span><small>${esc(s.naar)}</small><button type="button" class="sd-lukk" data-siden="lukk" aria-label="${esc(T('Skjul', 'Hide'))}">✕</button></div>
      ${DELER.slice(0, 4).map(([k, en, flere]) => `<div class="sd-rad"><b>${d[k].length}</b><span>${esc(d[k].length === 1 ? en : flere)}</span><u>${esc(eksempel(k))}${d[k].length > 1 ? ` +${d[k].length - 1}` : ''}</u></div>`).join('')}
      <button type="button" class="sd-alt" data-siden="alt">${esc(T('Se alt', 'See all'))}</button></div>`;
  }

  function innhold(hele) {
    const liste = steder();
    if (HJ.anlegg && !liste.includes(HJ.anlegg)) HJ.anlegg = '';
    if (liste.length > 1 && !HJ.anlegg) return oversikt(hele, liste);
    const ips = HJ.anlegg ? new Set(stedEnheter(HJ.anlegg).map((d) => d.address)) : null;
    const alle = ips ? hele.filter((k) => ips.has(k.ip)) : hele;
    const enheterHer = ips ? stedEnheter(HJ.anlegg) : S.devices;
    const les = ips ? {...lesAv(), total: enheterHer.length, lest: enheterHer.filter((d) => S.cache[d.address]).length} : lesAv();
    const flereEnheter = new Set(alle.map((k) => k.ip)).size > 1;
    const treff = (k) => (!HJ.filter || (HJ.filter === 'alarm' ? k.alarm > 0 : k.haand > 0));
    const visning = HJ.visning || (alle.length > 18 ? 'liste' : 'kort');
    const antAlarm = alle.reduce((n, k) => n + k.alarm, 0), antHaand = alle.reduce((n, k) => n + k.haand, 0);
    const sys = alle.length;

    // The head: name, then one sentence whose numbers can be pressed.
    const deler = [`<span>${sys} ${T(sys === 1 ? 'system' : 'systemer', 'systems')}</span>`];
    if (antAlarm) deler.push(`<button type="button" class="hj-teller a${HJ.filter === 'alarm' ? ' valgt' : ''}" data-filter="alarm" aria-pressed="${HJ.filter === 'alarm'}"><i class="bjelle" aria-hidden="true"></i> ${antAlarm} ${T('i alarm', 'in alarm')}</button>`);
    if (antHaand) deler.push(`<button type="button" class="hj-teller h${HJ.filter === 'haand' ? ' valgt' : ''}" data-filter="haand" aria-pressed="${HJ.filter === 'haand'}">${antHaand} ${T('i hånd', 'in hand')}</button>`);
    deler.push(`<span>${T(`${les.lest} av ${les.total} enheter lest`, `${les.lest} of ${les.total} devices read`)}</span>`);
    const overskrift = ips
      ? `<button type="button" class="al-tilbake" data-anlegg="">‹ ${T('Alle anlegg', 'All sites')}</button><h2>${esc(stedNavn(HJ.anlegg))}</h2>`
      : `<h2><button type="button" class="hj-navnknapp" data-rediger="1" title="${esc(T('Gi anlegget et navn', 'Give the plant a name'))}">${esc(tittel())}</button>${tittel() === (typeof asNokkel === 'function' ? asNokkel() : '') ? `<button type="button" class="hj-gi" data-rediger="1">${esc(T('Gi navn', 'Name it'))}</button>` : ''}</h2>`;
    const hode = `<div class="hj-hode">
      ${overskrift}
      <p>${deler.join('<span class="hj-skille"></span>')}${alle.length ? `<button type="button" class="vf-start" data-visfram="1">${esc(T('Fullskjerm', 'Full screen'))}</button>` : ''}${alle.length && window.nabeModerne ? `<button type="button" class="vf-start" data-detaljer="1" aria-pressed="${window.nabeModerne.detaljer}">${esc(window.nabeModerne.detaljer ? T('Skjul kurver og program', 'Hide curves and schedules') : T('Vis kurver og program', 'Show curves and schedules'))}</button>` : ''}</p></div>`;

    // What needs a hand: first, before anything is sorted into groups.
    const trenger = alle.filter((k) => k.alarm || k.haand || funn(k).length).sort((a, b) => (b.alarm - a.alarm) || (b.haand - a.haand) || NORSK.compare(a.id, b.id) || NORSK.compare(a.ip, b.ip));
    const idTall = new Map(); alle.forEach((k) => idTall.set(k.id, (idTall.get(k.id) || 0) + 1));
    const opp = trenger.length && !HJ.filter
      ? `<div class="hj-opp"><span class="hj-opp-t">${T('Trenger oppmerksomhet', 'Needs attention')}</span><div class="hj-opp-liste">${trenger.slice(0, 8).map((k) => `<button type="button" class="hj-chip${k.alarm ? ' a' : ' h'}" title="${esc(k.enhet)}" data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}"><b>${esc(k.id)}</b>${idTall.get(k.id) > 1 ? `<small>${esc(k.enhet)}</small>` : ''}<em>${k.alarm ? `<i class="bjelle" aria-hidden="true"></i> ${k.alarm} ${T('i alarm', 'in alarm')}` : k.haand ? `${k.haand} ${T('i hånd', 'in hand')}` : esc(funn(k)[0].kort)}</em></button>`).join('')}${trenger.length > 8 ? `<span class="hj-opp-mer">+${trenger.length - 8}</span>` : ''}</div></div>` : '';

    // The groups.
    const GRUPPER = [['ventilasjon', T('Ventilasjon', 'Ventilation')], ['varme', T('Varme', 'Heating')], ['kjoling', T('Kjøling', 'Cooling')]];
    let i = 0, vist = 0;
    const grupper = GRUPPER.filter(([t]) => alle.some((k) => k.type === t)).map(([t, navn]) => {
      const liste = alle.filter((k) => k.type === t).sort((a, b) => (b.alarm - a.alarm) || (b.haand - a.haand) || NORSK.compare(a.id, b.id) || NORSK.compare(a.ip, b.ip));
      const synlige = liste.filter(treff);
      if (!synlige.length) return '';
      vist += synlige.length;
      const lukket = HJ.lukket.has(t) && !HJ.filter;
      const tell = synlige.length === liste.length ? `${liste.length}` : `${synlige.length} / ${liste.length}`;
      const M = window.nabeModerne;
      const jevnfor = M && M.sammen.has(t);
      const knapp = M && !lukket && synlige.length > 1 ? `<button type="button" class="sm-knapp" data-sammen="${t}" aria-pressed="${jevnfor}">${T('Sammenlign', 'Compare')}</button>` : '';
      const kropp = lukket ? '' : jevnfor && synlige.length > 1 ? M.sosken(t, synlige) : visning === 'liste'
        ? `<div class="hj-liste">${synlige.map((k) => rad(k, flereEnheter)).join('')}</div>`
        : `<div class="ov-gitter hj-gitter">${synlige.map((k) => kort(k, i++, flereEnheter)).join('')}</div>`;
      return `<div class="hj-gruppe${lukket ? ' lukket' : ''}"><button type="button" class="hj-gt" data-grupper="${t}" aria-expanded="${!lukket}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3"/></svg><span>${navn}</span><small>${tell}</small></button>${knapp}${kropp}</div>`;
    }).join('') + (window.nabeModerne && !HJ.filter ? window.nabeModerne.romvegg('', HJ.lukket.has('rom'), ips) : '');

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
    } else if (!vist && !grupper) {
      midt = `<div class="hj-ingen"><b>${T('Ingen systemer passer.', 'No systems match.')}</b><span>${T('Fjern søket eller filteret for å se alle.', 'Clear the search or the filter to see all.')}</span></div>`;
    }

    const ulest = enheterHer.filter((d) => d && d.address && !S.cache[d.address]).slice(0, 8);
    const ulestHtml = ulest.length && !(window.nabeLesing && window.nabeLesing.html().includes('ls-hode')) ? `<div class="hj-ulest"><span>${T('Ikke lest ennå', 'Not read yet')}</span>${ulest.map((d) => `<button type="button" class="tom-valg" data-adr="${esc(d.address)}"><b>${esc(d.object_name || ('Enhet ' + d.device_instance))}</b><small>${esc(String(d.address).replace(/^mb:|^kx:/, ''))}</small></button>`).join('')}</div>` : '';

    const bredde = `<span class="hj-veksle" role="group" aria-label="${esc(T('Bredde', 'Width'))}">${[['smal', T('Smal', 'Narrow')], ['normal', T('Normal', 'Normal')], ['full', T('Full', 'Full')]].map(([k, n]) => `<button type="button" data-bredde="${k}" aria-pressed="${hjBredde() === k}">${n}</button>`).join('')}</span>`;
    const verktoy = sys > 0 ? `<div class="hj-verktoy">${bredde}
      ${sys > 6 ? `<span class="hj-veksle" role="group" aria-label="${esc(T('Visning', 'View'))}"><button type="button" data-visning="kort" aria-pressed="${visning === 'kort'}">${T('Kort', 'Cards')}</button><button type="button" data-visning="liste" aria-pressed="${visning === 'liste'}">${T('Liste', 'List')}</button></span>` : ''}</div>` : '';
    const steg = window.nabeLesing ? window.nabeLesing.html() : '';
    return {hode, steg, opp, siden: sidenSist(), verktoy, midt, ulestHtml};
  }

  function side() {
    const alle = systemer();
    const d = innhold(alle);
    return {html: `${HJ.rediger ? '<div class="hj-hode"></div>' : d.hode}${d.steg}${d.opp ? d.opp : '<div class="hj-opp tom"></div>'}${d.siden || '<div class="sd-rot tom"></div>'}${d.verktoy}<div class="hj-midt">${d.midt}</div>${d.ulestHtml}<div class="tom-hint">${esc(T('Ctrl F søker i hele anlegget', 'Ctrl F searches the whole plant'))}</div>`};
  }

  /* --------------------------------------------------- drawn and redrawn */
  window.nabeHjemSide = function () {
    if (!S.devices.length || S.activeDev) return null;
    const s = side();
    return `<div class="empty tom-hjem">${s.html}</div>`;
  };

  /* How wide the overview is: narrow, normal or the whole window. It follows the window either way. */
  const BREDDER = {smal: '1000px', normal: '1500px', full: '100%'};
  function hjBredde(sett) {
    if (sett && BREDDER[sett]) { try { localStorage.setItem('nabe_hj_bredde', sett); } catch { /* private window */ } }
    let k = 'full';
    try { k = localStorage.getItem('nabe_hj_bredde') || 'full'; } catch { /* private window */ }
    if (!BREDDER[k]) k = 'full';
    document.documentElement.style.setProperty('--hj-bredde', BREDDER[k]);
    return k;
  }
  hjBredde();
  let tid = null;
  function planlegg() { clearTimeout(tid); tid = setTimeout(oppdater, 400); }
  function oppdater() {
    const wrap = document.getElementById('pointsWrap');
    if (!wrap || S.activeDev || !S.devices.length || document.hidden) return;
    const rot = wrap.querySelector('.tom-hjem');
    if (!rot) { if (wrap.querySelector('.empty')) renderPoints(); return; }          // the page as it was loaded has the plain line
    if (HJ.rediger) return;
    // What the numbers were, so that those that moved can roll.
    const for_ = new Map();
    rot.querySelectorAll('[data-v]').forEach((e) => for_.set(e, {k: e.dataset.k, v: e.dataset.v}));
    morfInn(rot, side().html);
    // Står musa over en trend, skal avlesningen overleve at siden tegnes på nytt.
    if (window.nabeModerne) window.nabeModerne.visPeker();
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
  // The logo leads all the way out: to all the sites.
  document.getElementById('brandLink')?.addEventListener('click', () => { HJ.anlegg = ''; planlegg(); });

  /* ---------------------------------------------------------------- doing */
  document.addEventListener('click', (e) => {
    const rot = e.target.closest && e.target.closest('.tom-hjem');
    if (!rot) return;
    const kortEl = e.target.closest('.hj-kort, .hj-rad, .hj-chip');
    if (kortEl && window.nabeSkjema) { window.nabeSkjema.aapneKort(kortEl); return; }
    const al = e.target.closest('[data-anlegg]');
    if (al) { HJ.anlegg = al.dataset.anlegg; HJ.filter = ''; oppdater(); document.getElementById('pointsWrap').scrollTop = 0; return; }
    const sd = e.target.closest('[data-siden]');
    if (sd) {
      if (sd.dataset.siden === 'alt') window.aapneBesok();
      else { sidenLukket = window.besokSiden()?.t || 0; oppdater(); }
      return;
    }
    const f = e.target.closest('[data-filter]');
    if (f) { HJ.filter = HJ.filter === f.dataset.filter ? '' : f.dataset.filter; oppdater(); return; }
    const br = e.target.closest('[data-bredde]');
    if (br) { hjBredde(br.dataset.bredde); oppdater(); return; }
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

  window.nabeHjem = {tilstand: HJ, side, systemer, alderTekst, tittel, oppdater};
})();
