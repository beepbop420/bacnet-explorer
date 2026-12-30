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
  const HJ = {eldre: Infinity, filter: '', rediger: false, visning: null, lukket: new Set(), lest: {}, anlegg: ''};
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
    const navn = enhNavn(d);
    const likt = S.devices.filter((x) => enhNavn(x) === navn).length > 1;
    const adr = utenPrefiks(ip);
    const m = /^\d+\.\d+\.\d+\.(\d+)/.exec(adr);
    return likt || !navn ? `${navn || T('Enhet', 'Device')} ${m ? '.' + m[1] : adr}` : navn;
  }
  const GENERISK = new Set(['Aggregat', 'Air handling', 'Varme', 'Heating', 'Kjøling', 'Cooling']);
  const systemer = enGang(() => {
    const sk = window.nabeSkjema;
    if (!sk) return [];
    return sk.oversiktKort().map((k) => {
      // A system nobody gave a number is known by its controller: four rows that all say «Aggregat» tell nothing. Nor do three machines that all say «Varmepumpe».
      const nr = k.s.id || k.avEnhet || '', hel = GENERISK.has(k.navn) || !!k.s.maskin, id = nr || (hel ? merke(k.ip) : k.navn), hva = nr ? !GENERISK.has(k.navn) : hel && !id.toLowerCase().includes(k.navn.toLowerCase());
      return {
      key: `${k.ip}|${k.s.type}|${k.s.id || k.navn}`, ip: k.ip, hus: k.hus || '', type: k.s.type, id, nr,
      fane: k.s.type === 'ventilasjon' ? 'v:' + k.s.id : k.s.type,
      navn: hva ? k.navn : '', enhet: merke(k.ip), tall: k.tall, hoved: k.hoved, hoved2: k.hoved2,
      alarm: k.alarm, alarmO: k.alarmO, haand: k.haand, gaar: k.gaar, drift: k.drift, fart: k.fart, deler: k.deler, rom: k.rom, alder: alder(k.ip), gjv: k.gjv, samtidig: k.samtidig, status: k.status, staar: k.staar, folere: k.folere, stille: !!window.nabeKontakt && window.nabeKontakt.borte(k.ip),
      };
    });
  });
  /* What stands in alarm, point by point. Most of them belong to a card. The rest (a common alarm, a system nothing is drawn of) are known by their controller. */
  const alarmene = enGang(() => S.devices.filter((d) => !erTvilling(d)).flatMap((d) => (S.cache[d.address] || []).filter((p) => hasFlag(p, 'in-alarm')).map((p) => ({ip: d.address, p, sys: window.nabeSkjema ? window.nabeSkjema.tolkPunkt(p).sys : ''}))));
  // The part it is, as it is marked in the plant: three of them can be called «Spjeldposisjon ikke oppnådd innen tidsgrense». Its whole tag where that says no code.
  const alarmTagg = (p) => { const k = window.nabeSkjema.tolkPunkt(p).kode, n = window.nabeSkjema.alarmNavn(p); return k ? (n.includes(k) ? '' : k) : n === p.name ? '' : p.name || ''; };
  const alarmSiden = (ip, o) => (window.nabeFolg ? window.nabeFolg.sidenTekst(ip, o) : '');
  const alarmHer = (ips) => (ips ? alarmene().filter((a) => ips.has(a.ip)) : alarmene());
  const fmtT = (v) => visTall(v, Math.abs(v) >= 100 ? 0 : 1);
  const lesAv = (av = S.devices) => {
    const med = av.filter(telles);
    const lest = med.filter((d) => S.cache[d.address]).length;
    const feilet = med.filter((d) => PRE.failed.has(d.address) && !S.cache[d.address]).length;
    return {total: med.length, lest, feilet, halve: med.filter((d) => S.cache[d.address] && ikkeFerdigLest(d.address)).length, leser: PRE.on && lest + feilet < med.length && !S.scanJob};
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

  /* Several plants open: the street they stand in, and under it one line for each. */
  function oversikt(alle, liste) {
    const antAlarm = alarmene().length, les = lesAv(), M = window.nabeModerne, MA = window.nabeMaaler, rommene = M ? M.rom() : [], antHaand = alle.reduce((n, k) => n + k.haand, 0) + rommene.reduce((n, r) => n + r.haand, 0);
    const deler = [`<span>${liste.length} ${T('anlegg', 'sites')}</span>`, `<span>${alle.length} ${T(alle.length === 1 ? 'system' : 'systemer', 'systems')}</span>`];
    if (antAlarm) deler.push(`<span>${antAlarm} ${T('i alarm', 'in alarm')}</span>`);
    if (antHaand) deler.push(`<span>${antHaand} ${T('i hånd', 'in hand')}</span>`);
    if (les.lest < les.total) deler.push(`<span>${T(`${les.lest} av ${les.total} enheter lest`, `${les.lest} of ${les.total} devices read`)}</span>`);
    const hode = `<div class="hj-hode"><div class="hj-topprad"><div class="hj-overskrift"><h2>${T('Alle anlegg', 'All sites')}</h2><p class="hj-ord">${deler.join('')}</p></div></div></div>${window.nabeGata && window.nabeKart ? '<div class="al-gate" data-levende="gate"></div>' : ''}`;
    const rader = liste.map((r) => {
      const enheter = stedEnheter(r).filter((d) => !erTvilling(d)), ips = new Set(enheter.map((d) => d.address)), sys = alle.filter((k) => ips.has(k.ip)), romHer = rommene.filter((x) => ips.has(x.ip)), rom = romHer.length, maal = MA ? MA.maalere(ips).length : 0;
      const alarm = alarmHer(ips).length, haand = sys.reduce((n, k) => n + k.haand, 0) + romHer.reduce((n, r) => n + r.haand, 0), galt = sys.filter((k) => funn(k).length).length, l = lesAv(enheter), borte = window.nabeKontakt ? enheter.filter((d) => window.nabeKontakt.borte(d.address)).length : 0;
      // A fault in a device no system is drawn of, such as a terminal that has lost its sensor, is said here too: the list beside says it.
      const sagt = new Set(sys.filter((k) => funn(k).length).map((k) => k.ip)), feil = enheter.reduce((n, d) => n + (sagt.has(d.address) || erTvilling(d) ? 0 : (S.cache[d.address] || []).filter((p) => hasFlag(p, 'fault')).length), 0);
      const hva = [sys.length ? `${sys.length} ${sys.length === 1 ? T('system', 'system') : T('systemer', 'systems')}` : '', rom ? `${rom} ${T('rom', rom === 1 ? 'room' : 'rooms')}` : '', maal ? `${maal} ${maal === 1 ? T('måler', 'meter') : T('målere', 'meters')}` : ''].filter(Boolean).join(', ');
      return `<button type="button" class="hj-rad al-linje" data-anlegg="${esc(r)}"><span class="hj-r-hvem"><b class="hj-r-id">${esc(stedNavn(r))}</b><span class="hj-r-navn">${enheter.length} ${enheter.length === 1 ? T('enhet', 'device') : T('enheter', 'devices')}${stedNavn(r) !== r ? `, ${esc(r)}` : ''}</span></span>
        <span class="al-hva">${l.leser ? T(`leser, ${l.lest} av ${l.total}`, `reading, ${l.lest} of ${l.total}`) : hva || (l.lest < l.total ? T(`${l.lest} av ${l.total} lest`, `${l.lest} of ${l.total} read`) : '')}</span>
        <span class="hj-r-st">${borte ? `<em>${window.nabeKontakt.tegn('borte')} ${borte} ${T('svarer ikke', 'silent')}</em>` : ''}${alarm ? `<em class="a"><i class="bjelle" aria-hidden="true"></i> ${alarm} ${T('i alarm', 'in alarm')}</em>` : ''}${haand ? `<em class="h">${haand} ${T('i hånd', 'in hand')}</em>` : ''}${galt ? `<em>${galt} ${T('å se på', 'to look at')}</em>` : ''}${feil ? `<em class="a">${feil} ${T('feil', feil === 1 ? 'fault' : 'faults')}</em>` : ''}${!borte && !alarm && !haand && !galt && !feil && l.lest === l.total && !l.halve ? `<em class="rolig">${T('alt i orden', 'all fine')}</em>` : ''}${!borte && l.halve && !l.leser ? `<em>${T('ikke lest ferdig', 'not read to the end')}</em>` : ''}</span></button>`;
    }).join('');
    HJ.bygg = null;
    return {hode, steg: window.nabeLesing ? window.nabeLesing.html() : '', opp: '', siden: '', rekke: '', midt: `<div class="hj-liste al-liste">${rader}</div>`, ulestHtml: ''};
  }
  /* The street is drawn by its own script, and there is one picture of it: here when neither the topology nor a search has it. */
  let gateT = 0;
  function settGate() {
    const rot = document.querySelector('#pointsWrap .al-gate'), GA = window.nabeGata, KA = window.nabeKart, kart = document.getElementById('kartOverlay'); clearTimeout(gateT);
    if (!rot || !GA || (kart && !kart.hidden) || (window.nabeLete && window.nabeLete.paa())) return;
    if (GA.tilstand.rot !== rot) { GA.paaNytt(); GA.koble(rot, {hus: (k) => { const r = k.split(' ').find((o) => steder().includes(o)); if (r) aapneSted(r); else if (KA.leggTil) { rot.closest('#pointsWrap').scrollTop = 0; KA.leggTil(k, (MINNE[k] || {}).modus || ''); } }, enhet: (id) => selectDevice(id), kort: () => {}, tomt: () => {}, aapne: (id) => selectDevice(id)}); GA.inn({t: 56, b: 4, h: 0, v: 0, z: 1.7, tid: 0}); KA.hent().then(() => { if (GA.tilstand.rot === rot) GA.sett(KA.gateData(), {folg: true}); }); }
    GA.sett(KA.gateData()); gateT = setTimeout(() => { if (rot.isConnected && !document.hidden) KA.hent().then(settGate); else gateT = setTimeout(settGate, 4000); }, 2500);
  }
  const flere = () => steder().length > 1;
  /* From a device or from the topology and back to the front page of the plant it belongs to. */
  function tilSted(r) { document.getElementById('brandLink').click(); if (flere() && steder().includes(r)) aapneSted(r); }
  function aapneSted(r) { HJ.anlegg = r; HJ.filter = ''; oppdater(); document.getElementById('pointsWrap').scrollTop = 0; }
  document.addEventListener('nabe-kart-lukket', () => setTimeout(settGate, 0));

  /* ---------------------------------------------------------- line drawings */
  const GATEN = '<svg viewBox="0 0 26 14" width="26" height="14" aria-hidden="true"><path d="M2.5 13V6.500h5V13M9.500 13V2h6.500v11M18 13V5h5.500v8M.5 13h25"/></svg>';
  const STR = (gaar) => `<path class="hj-str${gaar ? ' gaar' : ''}" d="M5 9.5h54M5 26.5h54"/>`;
  const GLYF = {
    ventilasjon: (gaar) => `<svg class="hj-glyf" viewBox="0 0 64 36" aria-hidden="true"><rect x="1.5" y="5.5" width="61" height="25" rx="4"/>${STR(gaar)}<path d="M11 5.5v25M16 5.5v25"/><path d="M23 11l9 14M32 11l-9 14"/><path d="M38 12l4.5 6-4.5 6"/><g class="hj-snurr${gaar ? ' gaar' : ''}" style="transform-origin:52px 18px"><circle cx="52" cy="18" r="7.5" class="hj-fyll"/><path d="M52 18v-6.5M52 18l5.6 3.3M52 18l-5.6 3.3"/></g></svg>`,
    varme: (gaar) => `<svg class="hj-glyf" viewBox="0 0 64 36" aria-hidden="true"><path class="hj-rør" d="M9 6h46a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"/><path class="hj-str${gaar ? ' gaar' : ''}" d="M9 6h46a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"/><path d="M42 12v12M47 12v12M52 12v12"/><g class="hj-snurr${gaar ? ' gaar' : ''}" style="transform-origin:20px 30px"><circle cx="20" cy="30" r="6" class="hj-fyll"/><path d="M20 30v-4.6M20 30l4 2.3M20 30l-4 2.3"/></g></svg>`,
    kjoling: (gaar) => `<svg class="hj-glyf" viewBox="0 0 64 36" aria-hidden="true"><path class="hj-rør" d="M9 6h46a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"/><path class="hj-str${gaar ? ' gaar' : ''}" d="M9 6h46a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"/><path d="M47 11v14M41 14.5l12 7M41 21.5l12-7"/><g class="hj-snurr${gaar ? ' gaar' : ''}" style="transform-origin:20px 30px"><circle cx="20" cy="30" r="6" class="hj-fyll"/><path d="M20 30v-4.6M20 30l4 2.3M20 30l-4 2.3"/></g></svg>`,
  };

  /* ------------------------------------------------------------- one system */
  function tilstand(k) {
    if (k.stille) return window.nabeKontakt.linje(k.ip);
    // Who decides, or what it does, belongs to it: a unit that stands because of the clock is another matter than one somebody has switched off.
    const q = k.status, liten = (t) => t.charAt(0).toLowerCase() + t.slice(1), mer = !q || q.stans ? '' : q.hvem ? liten(q.hvem) : /^(normal( drift| run)?|på|on|av|off|stopp?(et|ped)?)$/i.test(q.ord) ? '' : liten(q.ord);
    if (!k.drift) return mer;
    return (k.gaar ? T('i drift', 'running') : T('står', 'stopped')) + (mer ? `, ${mer}` : '');
  }
  function linjal(k) {
    const h = k.hoved;
    if (!h || h.sp === null) return '';
    // What stands still has a target, and is not on its way to it.
    if (k.drift && !k.gaar) return `<span class="hj-maal"><span class="hj-sp">${esc(T('mål', 'target'))} ${esc(fmtT(h.sp))}</span></span>`;
    const d = h.v - h.sp;
    const pos = Math.max(0, Math.min(1, 0.5 + d / 10));
    const ute = Math.abs(d) > 5;
    const ord = Math.abs(d) <= 0.5 ? T('på mål', 'on target') : `${fmtT(Math.abs(d))} ${d > 0 ? T('over', 'above') : T('under', 'below')}`;
    return `<span class="hj-maal"><span class="hj-linje${ute ? ' ute' : ''}"><b class="hj-band"></b><i style="left:${(pos * 100).toFixed(1)}%"></i></span><span class="hj-sp">${esc(T('mål', 'target'))} ${esc(fmtT(h.sp))} <em>${esc(ord)}</em></span></span>`;
  }
  function stor(k, h, del) {
    const f = h && window.nabeBygget && /°|c/i.test(h.u || '°') ? ` style="--f:${window.nabeBygget.farge(h.v)}"` : '';
    return h ? `<b class="hj-tall"${f} data-k="${esc(k.key + del)}" data-v="${h.v}">${esc(fmtT(h.v))}<small>${esc(h.u)}</small></b>` : '';
  }
  // «mål 19,0, 6,4 over»: the setpoint, and the distance to it in words when there is one.
  function maalTekst(h, staar) {
    if (!h || h.sp === null) return '';
    const d = h.v - h.sp;
    if (staar) return `${T('mål', 'target')} ${fmtT(h.sp)}`;
    return `${T('mål', 'target')} ${fmtT(h.sp)}${Math.abs(d) <= 0.5 ? '' : `, ${fmtT(Math.abs(d))} ${d > 0 ? T('over', 'above') : T('under', 'below')}`}`;
  }
  function tekstLinje(k) { return [k.navn, tilstand(k)].filter(Boolean).join(', '); }

  // Det anlegget selv ikke melder som alarm, men som koster penger. Sies med ord.
  function funn(k) {
    const ut = [], q = k.status;
    if (q && q.stans) ut.push({o: q.p.objid, kort: q.ord.charAt(0).toLowerCase() + q.ord.slice(1), lang: q.ord,
      tittel: T('Aggregatet er stoppet av en feil, og starter ikke før den er borte. Se hvilke alarmer som står.', 'The unit is stopped by a fault, and does not start until that is gone. See which alarms stand.')});
    for (const x of (k.staar || []).slice(0, 2)) ut.push({o: x.o, kort: T(`${x.navn} skal gå, og står`, `${x.navn} told to run, and stands`),
      lang: T(`${x.navn} har fått start og går ikke`, `${x.navn} has been started and does not run`), tittel: T('Startsignalet er på, og driftssignalet er av. Se på sikring, vern og bryteren ved motoren.', 'The start signal is on, and the running signal is off. Look at the fuse, the overload relay and the switch at the motor.')});
    if (k.samtidig) ut.push({o: k.samtidig.o, kort: T('varmer og kjøler', 'heating and cooling'),
      lang: T(`Varmer og kjøler samtidig, ${k.samtidig.varme} % og ${k.samtidig.kjol} %`, `Heating and cooling at once, ${k.samtidig.varme}% and ${k.samtidig.kjol}%`),
      tittel: T('Begge ventilene står åpne. Avfukting kan forklare det, ellers motarbeider de hverandre.', 'Both valves are open. Dehumidification can explain it, otherwise they work against each other.')});
    // Far from its setpoint while it runs. A part that stands still has no setpoint to keep.
    const h = k.hoved, d = h && h.sp ? h.v - h.sp : 0;
    if (Math.abs(d) >= 5 && (k.gaar || !k.drift)) ut.push({o: h.o, kort: `${fmtT(Math.abs(d))} ${d > 0 ? T('grader over målet', 'degrees above target') : T('grader under målet', 'degrees below target')}`,
      lang: `${h.n}, ${fmtT(Math.abs(d))} ${d > 0 ? T('grader over målet', 'degrees above the target') : T('grader under målet', 'degrees below the target')}`, tittel: T(`${h.n} ${fmtT(h.v)}, målet er ${fmtT(h.sp)}.`, `${h.n} ${fmtT(h.v)}, the target is ${fmtT(h.sp)}.`)});
    if (k.gjv && k.gjv.lav) ut.push({o: k.gjv.o, kort: T('lav gjenvinning', 'low recovery'),
      lang: T(`Lav gjenvinning, ${k.gjv.pst} %`, `Low heat recovery, ${k.gjv.pst}%`), tittel: gjvTittel(k)});
    for (const f of (window.nabeModerne ? window.nabeModerne.dode(k) : []).slice(0, 2)) ut.push({o: f.o, kort: T('død føler', 'dead sensor'),
      lang: T(`${f.navn} har ikke rørt seg på et døgn, ${f.v}`, `${f.navn} has not moved in a day, ${f.v}`),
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
    const gammel = k.alder !== null && k.alder > GAMMEL_S && k.alder > HJ.eldre;
    const handlinger = (k.alarm ? `<em class="a"><i class="bjelle" aria-hidden="true"></i> ${k.alarm} ${T('i alarm', 'in alarm')}</em>` : '')
      + (k.haand ? `<em class="h">${k.haand} ${T('i hånd', 'in hand')}</em>` : '');
    return `<button type="button" class="hj-kort${k.stille ? ' stille' : ''}${k.alarm ? ' alarm' : ''}${gammel ? ' gammel' : ''}" style="--i:${Math.min(i, 12)}" data-key="${esc(k.key)}" data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}">
      <span class="hj-topp">${window.nabeBygget ? window.nabeBygget.symbol(k) : GLYF[gl](k.gaar)}<b>${esc(k.id)}</b></span>
      <span class="hj-navn">${esc(tekstLinje(k))}</span>
      ${h ? `<span class="hj-par"><span class="hj-hoved"><i>${esc(h.n)}</i>${stor(k, h, '')}</span>${h2 ? `<span class="hj-hoved"><i>${esc(h2.n)}</i>${stor(k, h2, '|2')}</span>` : ''}</span>${linjal(k)}${window.nabeModerne ? window.nabeModerne.trend(k) : ''}` : ''}${window.nabeModerne ? window.nabeModerne.pendling(k) + window.nabeModerne.kurve(k) + window.nabeModerne.dagsband(k) : ''}
      ${rest.map(([n, v, sp]) => `<span class="ov-rad"><i>${esc(n)}</i><b>${esc(v)}</b>${sp ? `<u>${esc(sp)}</u>` : ''}</span>`).join('')}
      ${k.gjv && !k.gjv.lav ? `<span class="ov-rad"><i>${T('Gjenvinner', 'Recovery')}</i><b>${k.gjv.pst} %</b></span>` : ''}
      ${funn(k).map((f) => `<span class="hj-funn" title="${esc(f.tittel)}">${esc(f.lang)}</span>`).join('')}
      <span class="hj-fot"><span class="hj-merk">${handlinger}</span><span class="hj-sted">${flereEnheter && k.enhet !== k.id ? esc(k.enhet) : ''}</span>${k.alder !== null && k.alder > HJ.eldre ? `<span class="hj-alder">${esc(alderTekst(k.alder))}</span>` : ''}</span></button>`;
  }
  function rad(k, flereEnheter) {
    const h = k.hoved, h2 = k.hoved2;
    const gammel = k.alder !== null && k.alder > GAMMEL_S && k.alder > HJ.eldre;
    const celle = (x, del) => x ? `<span class="hj-r-v"><i>${esc(x.n)}</i>${stor(k, x, del)}${x.sp !== null ? `<u>${esc(maalTekst(x, k.drift && !k.gaar))}</u>` : ''}</span>` : '<span class="hj-r-v"></span>';
    return `<button type="button" class="hj-rad${k.stille ? ' stille' : ''}${k.alarm ? ' alarm' : ''}${gammel ? ' gammel' : ''}" data-key="${esc(k.key)}" data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}">
      ${window.nabeBygget ? window.nabeBygget.symbol(k) : ''}<span class="hj-r-hvem"><b class="hj-r-id">${esc(k.id)}</b><span class="hj-r-navn">${esc(tekstLinje(k))}${flereEnheter && k.enhet !== k.id ? `<span class="hj-r-paa">${tekstLinje(k) ? ', ' : ''}${esc(k.enhet)}</span>` : ''}</span></span>
      ${celle(h, '')}${celle(h2, '|2')}
      <span class="hj-r-st">${k.alarm ? `<em class="a"><i class="bjelle" aria-hidden="true"></i> ${k.alarm} ${T('i alarm', 'in alarm')}</em>` : ''}${k.haand ? `<em class="h">${k.haand} ${T('i hånd', 'in hand')}</em>` : ''}</span>
      <span class="hj-r-sted">${flereEnheter && k.enhet !== k.id ? `<span>${esc(k.enhet)}</span>` : ''}${k.alder !== null && k.alder > HJ.eldre ? `<span class="hj-r-alder">${esc(alderTekst(k.alder))}</span>` : ''}</span></button>`;
  }

  /* ------------------------------------------------------------- the page */
  function tittel() {
    let n = typeof asNavn === 'function' ? asNavn() : '';
    const k = typeof asNokkel === 'function' ? asNokkel() : '';
    if (k && n.endsWith(`(${k})`)) n = k;
    return (n === k ? k.split(' ').join(', ') : n) || T('Anlegget nå', 'The plant now');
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
    const alle = ips ? hele.filter((k) => ips.has(k.ip)) : hele; HJ.alarmer = new Map(alle.map((k) => [k.key, k.alarm]));
    const enheterHer = ips ? stedEnheter(HJ.anlegg) : S.devices;
    const les = lesAv(enheterHer);
    const flereEnheter = new Set(alle.map((k) => k.ip)).size > 1;
    const treff = (k) => (!HJ.filter || (HJ.filter === 'alarm' ? k.alarm > 0 : k.haand > 0));
    const visning = HJ.visning || (alle.length > 18 ? 'liste' : 'kort');
    const staar = alarmHer(ips), antAlarm = staar.length, romIHaand = window.nabeModerne ? window.nabeModerne.rom().filter((r) => r.haand && (!ips || ips.has(r.ip))) : [], antHaand = alle.reduce((n, k) => n + k.haand, 0) + romIHaand.reduce((n, r) => n + r.haand, 0);
    // The last alarm went while only the alarms were shown: then there is nothing to choose between, and the page shows everything again.
    if ((HJ.filter === 'alarm' && !antAlarm) || (HJ.filter === 'haand' && !antHaand)) HJ.filter = '';
    const sys = alle.length;

    // The head: the name with what can be done beside it, then one sentence. The age is said here once, and in a row only when
    // that row is older than the rest.
    const aldre = S.devices.filter((d) => S.cache[d.address] && (!ips || ips.has(d.address))).map((d) => alder(d.address)).filter((a) => a !== null);        // of the devices: a plant with nothing but meters is read too
    const eldst = aldre.length ? Math.max(...aldre) : null, yngst = aldre.length ? Math.min(...aldre) : null;
    HJ.eldre = yngst === null ? Infinity : Math.max(yngst + 90, 60);
    const paaNytt = typeof PRE !== 'undefined' && (PRE.igjen.size || (PRE.jobs.size && les.lest === les.total));
    const M0 = window.nabeModerne, bygg = window.nabeBygget;
    // The building under the name of the plant. Nothing to draw it from, or put away: only the name.
    const rommene = M0 ? M0.rom().filter((r) => !ips || ips.has(r.ip)) : [];
    const maalerne = window.nabeMaaler ? window.nabeMaaler.maalere(ips) : [];
    const hva = [sys || !(rommene.length || maalerne.length) ? `${sys} ${sys === 1 ? T('system', 'system') : T('systemer', 'systems')}` : '', maalerne.length ? `${maalerne.length} ${maalerne.length === 1 ? T('måler', 'meter') : T('målere', 'meters')}` : '', rommene.length ? `${rommene.length} ${rommene.length === 1 ? T('rom', 'room') : T('rom', 'rooms')}` : ''].filter(Boolean).reduce((s, x, i, l) => s + (i ? i === l.length - 1 ? T(' og ', ' and ') : ', ' : '') + x, '');
    const omfang = les.lest < les.total ? T(`${les.lest} av ${les.total} enheter lest`, `${les.lest} of ${les.total} devices read`)
      : `${sys || rommene.length || maalerne.length ? `${hva} ${T('på', 'on')} ` : ''}${les.total} ${les.total === 1 ? T('enhet', 'device') : T('enheter', 'devices')}`;
    // Read round and round by nabe-folg.js: then it is not a matter of how old it is.
    const folges = eldst !== null && !!window.nabeFolg && window.nabeFolg.fersk(ips);
    const ute = M0 && les.lest ? M0.utetemp() : null;
    const deler = [`<span>${esc(omfang)}</span>`];
    if (les.halve && !les.leser && !iFortid()) deler.push(`<span title="${esc(T('Noen av punktene fikk ikke svar. Les på nytt tar dem en gang til', 'Some of the points got no answer. Read again tries them once more'))}">${T(`${les.halve} ikke lest ferdig`, `${les.halve} not read to the end`)}</span>`);
    if (iFortid()) deler.push(`<span>${esc(T(`slik det var ${window.nabeTid.klokka()}`, `as it was at ${window.nabeTid.klokka()}`))}</span>`);
    else if (eldst !== null && les.lest >= les.total) deler.push(folges ? `<span title="${esc(T(`Alt som står på denne siden leses på nytt hele tiden, hver enhet omtrent hvert ${Math.round(window.nabeFolg.tilstand.runde)}. sekund.`, `All that stands on this page is read again all the time, each device about every ${Math.round(window.nabeFolg.tilstand.runde)} seconds.`))}">${T('følger med', 'keeping watch')}</span>` : `<span>${esc(alderTekst(yngst))}</span>`);
    if (ute !== null) deler.push(`<span>${esc(`${fmtT(ute)} °C ${T('ute', 'outdoors')}`)}</span>`);
    if (les.lest && !iFortid()) deler.push(paaNytt ? `<span class="hj-igjen gaar">${T('Leser på nytt', 'Reading again')}</span>` : `<button type="button" class="hj-igjen${eldst !== null && eldst > GAMMEL_S && !folges ? ' gammel' : ''}" data-lesigjen="1">${T('Les på nytt', 'Read again')}</button>`);
    // Every plant NABE knows is a house in the street, and the way out to it is over the name, whichever plant one is in.
    const ut = window.nabeGata && window.nabeKart ? `<button type="button" class="al-tilbake al-gata" data-gata="1" title="${esc(T('Alle anleggene NABE kjenner, side om side', 'All the plants NABE knows, side by side'))}">${GATEN}${T('Gata med alle anlegg', 'The street with all sites')}</button>` : '';
    const overskrift = ips
      ? `<button type="button" class="al-tilbake" data-anlegg="">${T('Alle anlegg', 'All sites')}</button><h2>${esc(stedNavn(HJ.anlegg))}</h2>`
      : simNavn() ? `${ut}<h2>${esc(simNavn())}</h2>` : `${ut}<h2><button type="button" class="hj-navnknapp" data-rediger="1" title="${esc(T('Gi anlegget et navn', 'Give the plant a name'))}">${esc(tittel())}</button>${tittel() === (typeof asNokkel === 'function' ? asNokkel().split(' ').join(', ') : '') ? `<button type="button" class="hj-gi" data-rediger="1">${esc(T('Gi navn', 'Name it'))}</button>` : ''}</h2>`;
    const harBygg = !!bygg && (sys > 0 || rommene.length > 0 || les.leser), byggAv = byggSkjult();
    HJ.bygg = harBygg && !byggAv ? {navn: HJ.anlegg || (typeof asNokkel === 'function' ? asNokkel() : '') || 'nabe', rom: rommene, sy: alle, ute} : null;
    // What the windows say. Only what the rooms of this plant have, and only when there is something to choose between.
    const mod = HJ.bygg && rommene.length ? bygg.modus(rommene) : null;
    const vindu = mod && mod.har.length > 1 ? `<span class="hj-veksle" role="group" aria-label="${esc(T('I vinduene', 'In the windows'))}">${mod.har.map((m) => `<button type="button" data-modus="${m}" aria-pressed="${m === mod.valgt}">${esc(bygg.MODI[m][0]())}</button>`).join('')}</span>` : '';
    const verktoy = `${vindu}${harBygg ? `<button type="button" class="hj-stille" data-bygg="${byggAv ? 'vis' : 'skjul'}">${esc(byggAv ? T('Vis bygget', 'Show the building') : T('Skjul bygget', 'Hide the building'))}</button>` : ''}${sys ? `<button type="button" class="hj-stille" data-visfram="1">${esc(T('Fullskjerm', 'Full screen'))}</button>` : ''}`;
    const hode = `<div class="hj-hode"><div class="hj-topprad">
      <div class="hj-overskrift">${overskrift}<p class="hj-ord">${deler.join('')}</p></div>
      ${verktoy ? `<div class="hj-verktoy">${verktoy}</div>` : ''}</div></div>${HJ.bygg ? '<div class="by-rot" data-levende="bygget"></div>' : '<div class="by-tom"></div>'}`;

    // Right over the list: what of it to see, and how.
    const velger = (navn, liste) => `<span class="hj-veksle" role="group" aria-label="${esc(navn)}">${liste.map(([attr, verdi, paa, inni]) => `<button type="button" data-${attr}="${verdi}" aria-pressed="${paa}">${inni}</button>`).join('')}</span>`;
    const bjelle = '<i class="bjelle" aria-hidden="true"></i>';
    const utvalg = antAlarm || antHaand ? velger(T('Utvalg', 'Selection'), [['filter', '', !HJ.filter, `${T('Alle', 'All')} ${sys}`],
      ...(antAlarm ? [['filter', 'alarm', HJ.filter === 'alarm', `<span class="a">${bjelle} ${antAlarm} ${T('i alarm', 'in alarm')}</span>`]] : []),
      ...(antHaand ? [['filter', 'haand', HJ.filter === 'haand', `<span class="h">${antHaand} ${T('i hånd', 'in hand')}</span>`]] : [])]) : '';
    const visRom = sys ? visning : HJ.visning || (rommene.length > 40 ? 'liste' : 'kort');
    const rekke = sys || rommene.length ? `<div class="hj-rekke">${utvalg}<span class="hj-luft"></span>${M0 && sys ? `<button type="button" class="hj-stille" data-detaljer="1" aria-pressed="${M0.detaljer}">${esc(M0.detaljer ? T('Skjul kurver og program', 'Hide curves and schedules') : T('Kurver og program', 'Curves and schedules'))}</button>` : ''}${
      velger(T('Bredde', 'Width'), [['smal', T('Smal', 'Narrow')], ['normal', T('Normal', 'Normal')], ['full', T('Full', 'Full')]].map(([k, n]) => ['bredde', k, hjBredde() === k, n]))}${
      sys > 6 || rommene.length > 12 ? velger(T('Visning', 'View'), [['visning', 'kort', visRom === 'kort', T('Kort', 'Cards')], ['visning', 'liste', visRom === 'liste', T('Liste', 'List')]]) : ''}</div>` : '';

    // What needs a hand: first, before anything is sorted into groups.
    const trenger = alle.filter((k) => k.alarm || k.haand || funn(k).length).sort((a, b) => (b.alarm - a.alarm) || (b.haand - a.haand) || NORSK.compare(a.id, b.id) || NORSK.compare(a.ip, b.ip));
    const KO = window.nabeKontakt, tause = KO ? KO.tilstand.samlet.filter((x) => !ips || x.enheter.some((a) => ips.has(a))) : [];
    const tausH = tause.map((x) => { const p = KO.problem(x); return `<button type="button" class="hj-chip taus" data-taus="${esc(`${x.hva}|${x.id}|${x.gruppe}`)}" title="${esc(p.raad)}">${KO.tegn('borte')}<b>${esc(p.kort)}</b><em>${esc(p.lang)}</em><small></small></button>`; }).join('');
    // The alarms no card has: a common alarm, a system nothing is drawn of. Their controller is named, and opens with just those points.
    // What stands in a room is known by the room.
    const paaKort = new Set(alle.flatMap((k) => k.alarmO || [])), romIAlarm = window.nabeModerne ? window.nabeModerne.rom().filter((r) => r.alarmO.some((o) => !paaKort.has(o)) && (!ips || ips.has(r.ip))) : [], iRom = new Set(romIAlarm.flatMap((r) => r.alarmO));
    const paaEnhet = new Map(); staar.forEach((a) => { const o = `${a.ip}|${a.p.objid}`; if (!paaKort.has(o) && !iRom.has(o)) paaEnhet.set(a.ip, (paaEnhet.get(a.ip) || 0) + 1); });
    const loese = [...paaEnhet].map(([ip, n]) => ({ip, n}));
    // A fault in a device nothing is drawn of here, such as a terminal that has lost its sensor. One is said in words, more of them are counted.
    const dekket = new Set([...alle.map((k) => k.ip), ...rommene.map((r) => r.ip), ...maalerne.map((m) => m.ip)]), KL = window.nabeKlemmer;
    const feilHer = S.devices.filter((d) => (!ips || ips.has(d.address)) && !dekket.has(d.address) && !erTvilling(d)).map((d) => ({d, l: (S.cache[d.address] || []).filter((p) => hasFlag(p, 'fault'))})).filter((x) => x.l.length);
    const chip = (kl, attr, tegn, hvem, hva, hvor) => `<button type="button" class="hj-chip ${kl}" ${attr} title="${esc(hvem)}: ${hva}">${tegn}<b>${esc(hvem)}</b><em>${hva}</em><small>${esc(hvor)}</small></button>`;
    const H = '<i class="hj-haand" aria-hidden="true">H</i>';
    const alarmOrd = (k) => { const p = k.alarm === 1 && k.alarmO && (S.cache[k.ip] || []).find((q) => `${k.ip}|${q.objid}` === k.alarmO[0]); return p ? esc(window.nabeSkjema.alarmNavn(p)) : `${k.alarm} ${T('i alarm', 'in alarm')}`; };
    // One that a fault has stopped comes before one that somebody has a hand on.
    const stanset = (k) => !k.alarm && !!k.status && k.status.stans, bareFunn = (k) => stanset(k) || (!k.alarm && !k.haand);
    const chips = [...trenger.map((k) => [k.alarm ? 100 + k.alarm : stanset(k) ? 90 : k.haand ? 50 : 0, chip(k.alarm || stanset(k) ? 'a' : 'h', `data-ip="${esc(k.ip)}" data-fane="${esc(k.fane)}" data-key="${esc(k.key)}"${bareFunn(k) && funn(k)[0].o ? ` data-se="${esc(funn(k)[0].o)}"` : ''}`, k.alarm ? bjelle : !bareFunn(k) ? H : '<i class="hj-lupe" aria-hidden="true"></i>', k.id,
      k.alarm ? alarmOrd(k) : !bareFunn(k) ? `${k.haand} ${T('i hånd', 'in hand')}` : esc(funn(k)[0].kort), flereEnheter && k.enhet !== k.id ? k.enhet : '')]),
    // A few rooms are named, many are counted: then the press shows them all.
    ...(romIAlarm.length > 3 ? [[100 + romIAlarm.reduce((n, r) => n + r.alarm, 0), chip('a', 'data-filter="alarm"', bjelle, `${romIAlarm.length} ${T('rom', 'rooms')}`, T('i alarm', 'in alarm'), '')]] : romIAlarm.map((r) => [100 + r.alarm, chip('a', `data-ip="${esc(r.ip)}" data-rom="${esc(r.rom)}" data-hus="${esc(r.hus)}"`, bjelle, `${T('Rom', 'Room')} ${[r.rom, r.navn].filter(Boolean).join(', ')}`, `${r.alarm > 1 ? r.alarm + ' ' : ''}${T('i alarm', 'in alarm')}`, r.hus ? `${T('Bygg', 'Building')} ${r.hus}` : flereEnheter ? merke(r.ip) : '')])),
    ...(romIHaand.length > 3 ? [[40, chip('h', 'data-filter="haand"', H, `${romIHaand.length} ${T('rom', 'rooms')}`, T('i hånd', 'in hand'), '')]] : romIHaand.map((r) => [40, chip('h', `data-ip="${esc(r.ip)}" data-rom="${esc(r.rom)}" data-hus="${esc(r.hus)}"`, H, `${T('Rom', 'Room')} ${[r.rom, r.navn].filter(Boolean).join(', ')}`, `${T('i hånd', 'in hand')}${r.avvik ? `, ${r.avvik < 0 ? T('for kaldt', 'too cold') : T('for varmt', 'too warm')}` : ''}`, r.hus ? `${T('Bygg', 'Building')} ${r.hus}` : flereEnheter ? merke(r.ip) : '')])),
    ...loese.map((x) => [100 + x.n, chip('a', `data-alarmer="${esc(x.ip)}"`, bjelle, merke(x.ip), `${x.n} ${T('i alarm', 'in alarm')}`, '')]),
    ...feilHer.map(({d, l}) => [60 + Math.min(l.length, 30), chip('a', `data-alarmpunkt="${esc(d.address)}" data-o="${esc(l[0].objid)}"`, bjelle, merke(d.address), l.length > 1 ? `${l.length} ${T('feil', 'faults')}` : esc(KL && l[0].klemme ? KL.kort(l[0]) : `${l[0].description || l[0].name || l[0].objid}: ${T('melder feil', 'reports a fault')}`), '')])].sort((a, b) => b[0] - a[0]).map(([, h]) => h);
    // Flagged by the controller for being switched on. Left out of the count, and told of: the number was another one yesterday.
    const nVanlig = window.nabeFlagg ? window.nabeFlagg.vanlige(ips).reduce((n, x) => n + x.l.length, 0) : 0;
    const vanligLinje = nVanlig ? `<button type="button" class="hj-opp-mer" data-flagget="1">${T(`${nVanlig} ${nVanlig === 1 ? 'vanlig signal er' : 'vanlige signaler er'} også flagget som alarm av regulatorene, og er ikke talt med`, `${nVanlig} ordinary ${nVanlig === 1 ? 'signal is' : 'signals are'} flagged as an alarm by the controllers too, and ${nVanlig === 1 ? 'is' : 'are'} not counted`)}</button>` : '';
    const opp = (chips.length || tause.length || (nVanlig && !HJ.filter)) && !HJ.filter
      ? `<div class="hj-opp">${chips.length || tause.length ? `<h3 class="hj-opp-t">${T('Trenger oppmerksomhet', 'Needs attention')}</h3>` : ''}<div class="hj-opp-liste">${tausH}${chips.slice(0, HJ.alleChips ? 99 : 8).join('')}</div>${chips.length > 8 ? `<button type="button" class="hj-opp-mer" data-allechips="1" aria-expanded="${!!HJ.alleChips}">${HJ.alleChips ? T('Vis færre', 'Show fewer') : T(`og ${chips.length - 8} til`, `and ${chips.length - 8} more`)}</button>` : ''}${vanligLinje}</div>` : '';
    // Only the alarms are asked for: first what stands, point by point, and then the systems it stands in.
    const alarmListe = HJ.filter !== 'alarm' ? '' : `<div class="hj-gruppe hj-alarmer"><div class="hj-ghode"><h3>${T('I alarm nå', 'In alarm now')}<small>${antAlarm}</small></h3>${window.nabeFolg ? `<button type="button" class="hj-stille" data-alarmvarsel="1" aria-pressed="${window.nabeFolg.varsel()}" title="${esc(T('Et varsel på skjermen når noe nytt går i alarm mens du er i et annet program.', 'A notification on the screen when something new goes into alarm while you are in another program.'))}">${T('Si fra når vinduet ligger bak', 'Tell me when the window is behind')}</button>` : ''}</div><div class="hj-liste">${staar.slice().sort((a, b) => NORSK.compare(a.sys || 'å', b.sys || 'å') || NORSK.compare(a.ip, b.ip)).slice(0, 60).map(({ip, p, sys: nr}) =>
      `<button type="button" class="hj-alarm" data-alarmpunkt="${esc(ip)}" data-o="${esc(p.objid)}" title="${esc(p.name || p.objid)}">${bjelle}<b>${esc(window.nabeSkjema.alarmNavn(p))}<small>${esc(alarmTagg(p))}</small></b><span>${esc(nr)}</span><span>${esc(merke(ip))}</span><span>${window.nabeFolg ? window.nabeFolg.sidenHtml(ip, p.objid) : ''}</span><i>${typeof p.value === 'number' ? esc(`${visTall(p.value)} ${p.unit_symbol || ''}`) : ''}</i></button>`).join('')}</div>${antAlarm > 60 ? `<p class="hj-opp-mer">${T(`og ${antAlarm - 60} til`, `and ${antAlarm - 60} more`)}</p>` : ''}${vanligLinje}</div>`;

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
      return `<div class="hj-gruppe${lukket ? ' lukket' : ''}"><div class="hj-ghode"><button type="button" class="hj-gt" data-grupper="${t}" aria-expanded="${!lukket}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3"/></svg><span>${navn}</span><small>${tell}</small></button>${knapp}</div>${kropp}</div>`;
    }).join('') + (window.nabeMaaler && !HJ.filter ? window.nabeMaaler.gruppe(ips, alle, HJ.lukket.has('maaler'), visning) : '') + (window.nabeModerne && !HJ.filter ? window.nabeModerne.romvegg('', HJ.lukket.has('rom'), ips, HJ.visning || (alle.length > 18 || rommene.length > 40 ? 'liste' : 'kort')) : '') + (HJ.filter === 'haand' && romIHaand.length ? window.nabeModerne.romvegg('', false, ips, HJ.visning || 'kort', (r) => r.haand > 0) : '')
      + (window.nabeMaaler && !HJ.filter ? window.nabeMaaler.andre(ips, dekket, HJ.lukket.has('andre')) : '');

    let midt = alarmListe + grupper;
    if (!alle.length && !grupper && !alarmListe) {
      // Nothing the names can be drawn from (yet).
      if (les.leser) {
        midt = `<div class="hj-skjelett" aria-hidden="true">${'<span class="hj-sk"><i></i><i></i><i></i></span>'.repeat(3)}</div>`;
      } else if (!les.lest) {
        midt = `<div class="hj-ingen"><b>${T('Ingen enheter er lest ennå.', 'No devices have been read yet.')}</b><span>${T('Åpne en enhet i listen til venstre, så tegnes anlegget etter hvert som enhetene leses.', 'Open a device in the list on the left, and the plant is drawn as the devices are read.')}</span></div>`;
      } else {
        midt = `<div class="hj-ingen"><b>${T('Fant ingen aggregater eller varmekurser i navnene.', 'Found no air handling units or heating circuits in the names.')}</b><span>${T('Åpne en enhet i listen til venstre, eller søk i hele anlegget med Ctrl F.', 'Open a device in the list on the left, or search the whole plant with Ctrl F.')}</span></div>`;
      }
    } else if (!vist && !grupper && !alarmListe) {
      midt = `<div class="hj-ingen"><b>${T('Ingen systemer passer.', 'No systems match.')}</b><span>${T('Fjern søket eller filteret for å se alle.', 'Clear the search or the filter to see all.')}</span></div>`;
    }

    const ulest = enheterHer.filter((d) => d && d.address && !S.cache[d.address] && !erTvilling(d)).slice(0, 8);
    const ulestHtml = ulest.length && !(window.nabeLesing && window.nabeLesing.html().includes('ls-hode')) ? `<div class="hj-ulest"><span>${T('Ikke lest ennå', 'Not read yet')}</span>${ulest.map((d) => `<button type="button" class="tom-valg" data-adr="${esc(d.address)}"><b>${esc(navnPaaEnhet(d))}</b><small>${esc(utenPrefiks(d.address))}</small></button>`).join('')}</div>` : '';

    const steg = window.nabeLesing ? window.nabeLesing.html() : '';
    return {hode, steg, opp, siden: sidenSist(), rekke, midt, ulestHtml};
  }

  function side() {
    const alle = systemer();
    const d = innhold(alle);
    return {html: `${HJ.rediger ? '<div class="hj-hode"></div>' : d.hode}${d.steg}${d.opp ? d.opp : '<div class="hj-opp tom"></div>'}${d.siden || '<div class="sd-rot tom"></div>'}${d.rekke || '<div class="hj-rekke tom"></div>'}<div class="hj-midt">${d.midt}</div>${d.ulestHtml}<div class="tom-hint">${esc(T('Ctrl F søker i hele anlegget', 'Ctrl F searches the whole plant'))}</div>`};
  }

  /* --------------------------------------------------- drawn and redrawn */
  window.nabeHjemSide = function () {
    if (!S.devices.length || S.activeDev) return null;
    const s = side();
    return `<div class="empty tom-hjem">${s.html}</div>`;
  };

  /* The page is kept while a device is open, as it stood: the building, how far down it was read, a list that was folded. Going back
     is going back to it, and only what has changed meanwhile moves. */
  let gjemt = null;
  const stempel = () => [HJ.anlegg, SPRAAK, (S.scanRanges || []).join(), S.devices.map((d) => d.address).join()].join('|');
  function gjem(wrap) {
    const rot = wrap && wrap.querySelector(':scope > .tom-hjem'); if (!rot) return;
    gjemt = {rot, stempel: stempel(), rull: wrap.scrollTop, bredde: wrap.clientWidth}; rot.remove();
  }
  function fram(wrap) {
    const g = gjemt; gjemt = null;
    if (!g || S.activeDev || HJ.rediger || g.stempel !== stempel()) return false;
    wrap.replaceChildren(g.rot); wrap.scrollTop = g.rull;
    clearTimeout(tid); tid = setTimeout(oppdater, bevegelseAv() ? 0 : 520);            // the numbers move when the page has landed
    return true;
  }

  /* The building is drawn by its own script, in the place the page keeps for it. */
  const byggSkjult = () => { try { return localStorage.getItem('nabe_bygg_skjult') === '1'; } catch { return false; } };
  function settBygg() {
    const rot = document.querySelector('#pointsWrap .by-rot');
    if (rot && HJ.bygg) window.nabeBygget.koble(rot, HJ.bygg);
    settGate();
  }
  etter('renderPoints', settBygg);

  /* How wide the overview is: narrow, normal or the whole window. It follows the window either way. */
  const BREDDER = {smal: '1000px', normal: '1500px', full: '100%'};
  function hjBredde(sett) {
    if (sett && BREDDER[sett]) { try { localStorage.setItem('nabe_hj_bredde', sett); } catch { /* private window */ } }
    let k = 'full';
    try { k = localStorage.getItem('nabe_hj_bredde') || 'full'; } catch { /* private window */ }
    if (!BREDDER[k]) k = 'full';
    document.getElementById('pointsWrap')?.style.setProperty('--hj-bredde', BREDDER[k]);
    return k;
  }
  hjBredde();
  let tid = null;
  function planlegg() { clearTimeout(tid); tid = setTimeout(oppdater, 400); }
  function oppdater() {
    const wrap = document.getElementById('pointsWrap');
    if (!wrap || S.activeDev || !S.devices.length || document.hidden) return;
    if (window.nabePopupAapen && window.nabePopupAapen()) { window.__hjemStale = true; return; }       // nobody sees it behind NABO, NABU or a popup
    const rot = wrap.querySelector('.tom-hjem');
    if (!rot) { if (wrap.querySelector('.empty')) renderPoints(); return; }          // the page as it was loaded has the plain line
    if (HJ.rediger) return;
    // What the numbers were, so that those that moved can roll.
    const for_ = new Map();
    rot.querySelectorAll('[data-v]').forEach((e) => for_.set(e, {k: e.dataset.k, v: e.dataset.v}));
    const varslet = HJ.alarmer; morfInn(rot, side().html);
    settBygg();
    // One that has come since the last time: its bell swings, in the list as on the drawing.
    if (varslet && !bevegelseAv()) for (const [k, n] of HJ.alarmer) if (varslet.has(k) && n > varslet.get(k)) rot.querySelectorAll(`[data-key="${CSS.escape(k)}"] .bjelle`).forEach((b) => { b.style.transformOrigin = '50% 10%'; b.animate({rotate: ['0deg', '24deg', '-20deg', '15deg', '-10deg', '6deg', '-3deg', '0deg']}, {duration: 1400, easing: 'ease-in-out'}); });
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
  if (window.nabeKontakt) { let foer = ''; window.nabeKontakt.lytt((K) => { const n = K.samlet.map((x) => x.hva + x.id).join(); if (n !== foer) { foer = n; oppdater(); } }); }
  // The logo leads all the way out: to all the sites.
  document.getElementById('brandLink')?.addEventListener('click', () => { HJ.anlegg = ''; planlegg(); });

  /* ---------------------------------------------------------------- doing */
  document.addEventListener('click', (e) => {
    const rot = e.target.closest && e.target.closest('.tom-hjem');
    if (!rot) return;
    if (e.target.closest('[data-gata]')) { if (typeof aapneKart === 'function') aapneKart(); return; }
    const ta = e.target.closest('[data-taus]');
    if (ta) { const [hva, id, gruppe] = ta.dataset.taus.split('|'); if (typeof aapneKart === 'function') aapneKart().then(() => window.nabeKart.visProblem({hva, id, gruppe})); return; }
    const ap = e.target.closest('[data-alarmpunkt]');
    if (ap) { const {alarmpunkt: ip, o} = ap.dataset; window.nabeVei.enhet(ap, ip, () => gaaTilPunkt(ip, o)); return; }
    const ae = e.target.closest('[data-alarmer]');
    if (ae) { aapneAlarmer(ae, ae.dataset.alarmer); return; }
    // A plant in the list of all of them looks like a row of the other kind, and is a door of its own.
    const al = e.target.closest('[data-anlegg]');
    if (al) { window.nabeVei.inn(al, () => aapneSted(al.dataset.anlegg)); return; }
    const kortEl = e.target.closest('.hj-kort, .hj-rad, .hj-chip');
    if (kortEl && window.nabeSkjema && !kortEl.dataset.rom && !kortEl.dataset.filter) { window.nabeSkjema.aapneKort(kortEl); return; }          // a room has a door of its own
    const sd = e.target.closest('[data-siden]');
    if (sd) {
      if (sd.dataset.siden === 'alt') window.aapneBesok();
      else { sidenLukket = window.besokSiden()?.t || 0; oppdater(); }
      return;
    }
    // Another choice of the same things: they go to their new places, so each can be followed
    const stokk = (gjor) => window.nabeVei.omstokk('.tom-hjem :is(.hj-hode,.by-rot,.hj-opp,.hj-rekke,.hj-ghode,.hj-kort,.hj-rad)', gjor);
    const f = e.target.closest('[data-filter]');
    if (f) { HJ.filter = HJ.filter === f.dataset.filter ? '' : f.dataset.filter; stokk(oppdater); return; }
    const br = e.target.closest('[data-bredde]');
    if (br) { stokk(() => { hjBredde(br.dataset.bredde); oppdater(); }); return; }
    const v = e.target.closest('[data-visning]');
    if (v) { HJ.visning = v.dataset.visning; savePrefs({hjemVisning: HJ.visning}); stokk(oppdater); return; }
    const g = e.target.closest('[data-grupper]');
    if (g) {
      const t = g.dataset.grupper;
      if (HJ.lukket.has(t)) HJ.lukket.delete(t); else HJ.lukket.add(t);
      savePrefs({hjemLukket: [...HJ.lukket]});
      stokk(oppdater);
      return;
    }
    if (e.target.closest('[data-flagget]')) { window.aapneForslag('flagget'); return; }
    if (e.target.closest('[data-allechips]')) { HJ.alleChips = !HJ.alleChips; stokk(oppdater); return; }
    const mo = e.target.closest('[data-modus]');
    if (mo) { window.nabeBygget.velgModus(mo.dataset.modus); oppdater(); return; }
    const by = e.target.closest('[data-bygg]');
    if (by) { try { localStorage.setItem('nabe_bygg_skjult', by.dataset.bygg === 'skjul' ? '1' : '0'); } catch { /* private window */ } stokk(() => { gjemt = null; renderPoints(); }); return; }
    if (e.target.closest('[data-alarmvarsel]')) { window.nabeFolg.settVarsel(!window.nabeFolg.varsel()); oppdater(); return; }
    if (e.target.closest('[data-lesigjen]')) { lesAnleggetIgjen(); oppdater(); return; }
    if (e.target.closest('[data-rediger]')) giNavn(rot);
  });

  /* A controller with nothing but its alarms showing. They are in no drawing, so it is the table that has them. */
  const aapneAlarmer = (el, ip) => window.nabeVei.enhet(el, ip, () => {
    if (!S.activeDev || S.activeDev.address !== ip) return;
    window.nabeSkjema.visTabell();
    S.filters.q = ''; $('q').value = '';
    settFlaggfilter('in-alarm');
    const staar = S.points.filter((p) => hasFlag(p, 'in-alarm')); if (staar.length === 1) selectPoint(staar[0].objid);          // the only one is what was pressed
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

  /* Out to the rooms of the plant a device belongs to, with the rooms at the top of the page. */
  function tilRommene(adr) {
    const d = S.devices.find((x) => x.address === adr); HJ.lukket.delete('rom');
    Promise.resolve(window.nabeModerne.tilbake(() => { slippEnheten(); if (d && steder().length > 1) HJ.anlegg = d._range; oppdater(); })).then(() => {
      const w = document.getElementById('pointsWrap'), r = w && w.querySelector('.hj-rom'); if (r) w.scrollTo({top: w.scrollTop + r.getBoundingClientRect().top - w.getBoundingClientRect().top - 24, behavior: bevegelseAv() ? 'auto' : 'smooth'});
    });
  }
  window.nabeHjem = {tilSted, flere, stedNavn, tilRommene, tilstand: HJ, side, systemer, alderTekst, tittel, oppdater, gjem, fram};
})();
