/* NABE - topology.

   The street NABE lives in (nabe-gata.js draws it): every plant a house, every controller a window, and the cables from this PC
   under the ground. This file knows the network. It gathers what is open, what can be reached and what is only remembered, says
   what a window is to tell, and takes care of what happens when one is pressed. A second view says the same as a list, for the
   one who wants to read it. Opened from the ⋯ menu or the palette. */
'use strict';

(function topologi() {
  const KT = {kort: [], anlegg: [], perKort: {}, trafikk: {}, seq: 0, sist: 0, timer: 0, valgt: '', skann: null, tid: null, hist: null, spenn: 60, visning: 'gate', sy: {t: -1e9, l: []}};

  const lag = document.createElement('div');
  lag.id = 'kartOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);

  const ipSuff = (d) => { const a = utenPrefiks(d.address), m = a.match(/(\d+)(?::\d+)?(?:\/\d+)?$/); return /^\d+\.\d+\.\d+\.\d+/.test(a) && m ? '.' + m[1] : ''; };
  const dupl = (d) => !!(KT.dupe && enhNavn(d) && KT.dupe.get(enhNavn(d)) > 1);
  const ent = (n) => (n === 1 ? T('enhet', 'device') : T('enheter', 'devices'));
  const kBruk = (n) => (n === 1 ? T('kort i bruk', 'adapter in use') : T('kort i bruk', 'adapters in use'));
  const ip0 = (cidr) => String(cidr || '').split(/[\/:]/)[0];
  const kort0 = utenPrefiks;
  const PROT = Object.keys(PROT_NAVN);
  const stedKey = (k) => k.split(' ');
  const msTekst = (v) => (typeof v !== 'number' ? '' : v >= 1000 ? `${visTall(v / 1000, 1)} s` : `${visTall(v, v < 10 ? 1 : 0)} ms`);

  async function hent() {
    const j = async (u) => { try { return await (await fetch(u, {cache: 'no-store'})).json(); } catch { return {}; } };
    const [i, a, t] = await Promise.all([j('/api/interfaces'), j('/api/anlegg'), j(`/api/trafikk?etter=${KT.seq || 999999999}`)]);
    KT.kort = i.interfaces || KT.kort;
    KT.anlegg = a.anlegg || KT.anlegg;
    KT.perKort = t.kort || {};
    // What has been asked since the last time, a second, for each device: that is what the light in the cables shows.
    const n = performance.now(); KT.trafikk = {};
    if (KT.seq && KT.sist) for (const r of t.rader || []) KT.trafikk[r.til] = (KT.trafikk[r.til] || 0) + 1000 / Math.max(300, n - KT.sist);
    KT.seq = t.seq || KT.seq; KT.sist = n;
  }

  /* What is open right now: the loaded devices grouped by range, each tied to the adapter that reads it. */
  function aapne() {
    const g = new Map();
    for (const d of S.devices || []) {
      // One added by hand may have no range. It belongs to what is open, and has a window there like the others.
      const r = d._range || (d._range = (S.scanRanges || [])[0] || utenPrefiks(d.address).split(/[:/]/)[0]);
      const e = g.get(r) || {omr: r, antall: 0, kort: ''};
      e.antall++;
      e.kort = e.kort || (S.via && S.via[d.address]) || '';
      g.set(r, e);
    }
    return g;
  }

  /* One list of sites, each with the adapter it goes through. */
  function steder() {
    const lastet = aapne();
    const brukt = new Set();
    const ut = [];
    // Smallest first: a site remembered as one range wins over one remembered as
    // several that happen to include it, so nothing is drawn twice.
    const sortert = KT.anlegg.slice().sort((x, y) => x.key.split(' ').length - y.key.split(' ').length);
    for (const a of sortert) {
      const omr = a.key.split(' ');
      const l = omr.map(r => lastet.get(r)).filter(Boolean);
      if (l.length && omr.filter(r => lastet.has(r)).every(r => brukt.has(r))) continue;
      omr.forEach(r => { if (lastet.has(r)) brukt.add(r); });
      const kortIp = (l[0] && l[0].kort) || (a.naabar && a.naabar.ip) || '';
      const inne = !!l.length;
      // Scanned together and remembered as one, but read through different adapters, or ranges in
      // different parts of the address space (to anlegg bak samme VPN, 10.42.x.x og 158.149.x.x):
      // each range is its own building on the map.
      const nettdel = (r) => String(r).split('.').slice(0, 2).join('.');
      if (l.length > 1 && (new Set(l.map(x => x.kort)).size > 1 || new Set(l.map(x => nettdel(x.omr))).size > 1)) {
        for (const x of l) {
          brukt.add(x.omr);
          ut.push({key: x.omr, navn: '', antall: x.antall, lastet: true, kort: x.kort, svarer: true, overstyrt: 0, modus: a.modus});
        }
        continue;
      }
      if (!inne && !(a.naabar && a.svarer !== false)) continue;
      ut.push({key: a.key, navn: a.navn || '', antall: inne ? l.reduce((s, x) => s + x.antall, 0) : a.enheter,
               lastet: inne, kort: kortIp, svarer: a.svarer, overstyrt: a.overstyrt, modus: a.modus});
    }
    for (const [omr, e] of lastet) {
      if (brukt.has(omr)) continue;
      ut.push({key: omr, navn: '', antall: e.antall, lastet: true, kort: e.kort, svarer: true, overstyrt: 0, modus: ''});
    }
    // Remembered, and not to be reached from here now: the far end of the street.
    const med = new Set(ut.map(x => x.key)), borte = KT.anlegg.filter(a => !med.has(a.key) && !a.key.split(' ').some(r => lastet.has(r))).slice(0, 40);
    return {ut: ut.slice(0, 40), borte, ute: borte.length};
  }

  /* ------------------------------------------------------------ what a device is */
  const SLAG = [
    ['aggregat', /(^|[-_. /])(lb|la|ta|ll|agg|aggr|ahu|vent\w*|lufta\w*|ventilasjon\w*)[-_. 0-9]|^\d{3}[.\-]\d+[-_ ]?(lb|ta|ll)/i, ['Ventilasjonsaggregat', 'Air handling unit']],
    ['kjoler', /30r[ab]|chill|kj[øo]l|kulde|varmepumpe|heat ?pump|\bvp\d/i, ['Kjøle- eller varmepumpe', 'Chiller or heat pump']],
    ['energi', /energy|energi|\bem\d|kwh|m[åa]ler|\bmeter|\bnrg|valve/i, ['Energi eller ventil', 'Energy or valve']],
    ['sentral', /jace|\bnae|\bnie|niagara|metasys|server|supervis|station/i, ['Sentral eller server', 'Station or server']],
    ['rom', /(^|[-_. ])(rt|rr|rom|room|vav|fcu)[-_. 0-9]|^\d{2}-\d{2,4}\b/i, ['Romregulering', 'Room control']],
  ];
  function slag(d) {
    const p = protAv(d);
    if (p === 'knx') return {k: 'knx', t: T('KNX-gateway', 'KNX gateway')};
    if (p === 'mbus') return {k: 'energi', t: d.model_name || T('Måler', 'Meter')};
    if (p === 'modbus' && window.nabeMbHjelp && window.nabeMbHjelp.erKobler(d.address)) return {k: 'kobler', t: T('Busskobler', 'Bus coupler')};
    // What the points say it is comes before what the name lets one guess.
    const f = window.nabeTolk.fabrikkSlag((S.cache[d.address] || []).find((q) => q && q._fab));
    if (f) return {k: f === 'maskin' ? 'kjoler' : f, t: f === 'maskin' ? hvaDenEr(d) || T('Kjøle- eller varmepumpe', 'Chiller or heat pump') : f === 'energi' ? T('Energi eller ventil', 'Energy or valve') : T('Ventilasjonsaggregat', 'Air handling unit')};
    const navn = [d.object_name, d.model_name, d.description].filter(Boolean).join(' ');
    if (/^\d+\.\d+\.\d+\.\d+$/.test(d.object_name || '')) return p === 'modbus' ? {k: 'modul', t: T('Modbus-enhet', 'Modbus device')} : {k: 'regulator', t: T('Regulator', 'Controller')};
    for (const [k, re, t] of SLAG) if (re.test(navn)) return {k, t: T(t[0], t[1])};
    if (p === 'modbus') return {k: 'modul', t: T('Modbus-enhet', 'Modbus device')};
    return {k: 'regulator', t: T('Regulator', 'Controller')};
  }
  /* Who made it, as one more level inside a bus: Beckhoff, Regin, Distech ... KNX has no vendor to speak of, and a Modbus device that has
     not said who made it is Unknown. */
  const levAv = (d) => {
    if (protAv(d) === 'knx') return '';
    const l = (gruppeFor(d).label || '').replace(/^(Modbus|M-Bus),\s*/, '');
    return !l || /^(ukjent|unknown|modbus|m-bus)$/i.test(l) ? T('Ukjent', 'Unknown') : l;
  };
  /* Leverandøren som logo der NABE har en, ellers navnet. Merket er HTML (CSS-maske), så det ligger i SVG-en via foreignObject. */
  const levMerke = (lv) => (lv && typeof levLogo === 'function' ? levLogo(lv) : esc(lv));
  const IK = {
    aggregat: '<circle cx="8" cy="8" r="1.5"/><path d="M8 6.5C7 3.5 8.5 2 10 2.6 11.5 3.3 10.5 5.5 8 6.5Z"/><path d="M9.3 8.7C12 10.3 12 12.4 10.4 13 8.8 13.5 8.2 11 9.3 8.7Z"/><path d="M6.7 8.7C4 10.3 3 9 3.3 7.5 3.7 6 5.8 6.4 6.7 8.7Z"/>',
    kjoler: '<path d="M8 2v12M2.8 5l10.4 6M2.8 11l10.4-6"/><path d="M6.5 2.8 8 4.3l1.5-1.5M6.5 13.2 8 11.7l1.5 1.5"/>',
    energi: '<path d="M2.5 11.5a5.5 5.5 0 1 1 11 0"/><path d="M8 11.5 10.8 6.5"/><circle cx="8" cy="11.5" r=".8"/>',
    sentral: '<rect x="2.5" y="3" width="11" height="4" rx="1"/><rect x="2.5" y="9" width="11" height="4" rx="1"/><path d="M5 5h.01M5 11h.01"/>',
    rom: '<rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M2.5 7h11"/><circle cx="8" cy="10" r="1"/>',
    knx: '<path d="M2.5 8 8 3l5.5 5"/><path d="M4 7.2V13h8V7.2"/>',
    kobler: '<rect x="2" y="3" width="4.200" height="10" rx="1"/><path d="M8 3v10M10.700 3v10M13.400 3v10M3.500 10h1.200"/>',
    modul: '<rect x="2.5" y="3.5" width="11" height="9" rx="1"/><path d="M5 6.5h6M5 9.5h4"/>',
    regulator: '<rect x="4.5" y="4.5" width="7" height="7" rx="1"/><path d="M6.5 2.5v2M9.5 2.5v2M6.5 11.5v2M9.5 11.5v2M2.5 6.5h2M2.5 9.5h2M11.5 6.5h2M11.5 9.5h2"/>',
    pc: '<rect x="2.5" y="3" width="11" height="7.5" rx="1"/><path d="M5.5 13h5M8 10.5V13"/>',
    kort: '<rect x="2.5" y="5" width="11" height="6" rx="1"/><path d="M5 8h.01M8 8h.01M11 8h.01M4.5 11v2M11.5 11v2"/>',
  };
  const ikon = (k) => `<svg class="tp-ik" viewBox="0 0 16 16" aria-hidden="true">${IK[k] || IK.regulator}</svg>`;

  /* Colour and shape together: a triangle for alarm, a diamond for a fault, a ring for an override,
     a dash for one that has gone quiet and a filled circle for one that is simply fine. */
  function tilstand(d) {
    const c = d.address in S.cache ? flagCounts(S.cache[d.address]) : null;
    // Alarms are a count on the device and no state of their own: a controller that only has alarms is otherwise fine,
    // and the alarms are a small mark beside it. Fault, override and silence are the states that colour a device.
    d._alm = c ? c['in-alarm'] || 0 : 0;
    const KO = KT.tid === null && window.nabeKontakt;                 // gone since the scan is gone as well
    return BORTE_NAA.has(d.address) || (KO && KO.borte(d.address)) ? 'stille' : c && c['fault'] ? 'feil' : c && (c['overridden'] || c['out-of-service']) ? 'over' : 'ok';
  }
  const GLYF = {
    ok: '<path d="M2.4 6.4 5 9l4.6-5.2" class="hake"/>',
    alarm: '<path d="M6 .8a.8.8 0 0 1 .8.8v.3c1.4.3 2.4 1.5 2.4 3v1.9l1.1 1.6v.7H1.7v-.7l1.1-1.6V4.9c0-1.5 1-2.7 2.4-3v-.3A.8.8 0 0 1 6 .8zM4.6 10.1h2.8a1.4 1.4 0 0 1-2.8 0z"/>',
    feil: '<path d="M6 1 11 6 6 11 1 6Z"/>',
    over: '<circle cx="6" cy="6" r="3.2" class="ring"/>',
    stille: '<path d="M2 6h8" class="line"/>',
  };
  const glyf = (s) => `<svg class="tp-gl s-${s}" viewBox="0 0 12 12" aria-hidden="true">${GLYF[s]}</svg>`;
  const STAT_TXT = () => ({ok: T('i orden', 'fine'), alarm: T('alarm', 'alarm'), feil: T('feil', 'fault'), over: T('overstyrt', 'overridden'), stille: T('stille', 'quiet')});
  const RANG = {alarm: 0, feil: 1, over: 2, stille: 3, ok: 4};

  const siden = (ts) => {
    if (!ts) return '';
    const d = Math.floor((Date.now() / 1000 - ts) / 86400);
    return d < 1 ? T('i dag', 'today') : d === 1 ? T('i går', 'yesterday') : T(`for ${d} dager siden`, `${d} days ago`);
  };

  function sted(st) {
    const omr = stedKey(st.key);
    st.dev = st.lastet ? (S.devices || []).filter(d => omr.includes(d._range) && !erTvilling(d)) : [];           // a machine that answers on two buses is one machine, with one window
    st.per = Object.fromEntries(PROT.map((p) => [p, []]));
    st.tell = {ok: 0, alarm: 0, feil: 0, over: 0, stille: 0}; st.ulest = 0;
    for (const d of st.dev) {
      const s = tilstand(d);
      d._tp = s;
      st.tell[s]++;
      if (s === 'ok' && !(d.address in S.cache)) st.ulest++;            // nothing wrong is known of it, and nothing else either
      if (d._alm) st.tell.alarm++;
      st.per[protAv(d)].push(d);
    }
    for (const p of PROT) st.per[p].sort((a, b) => String(enhNavn(a) || a.address).localeCompare(String(enhNavn(b) || b.address), undefined, {numeric: true}));
    return st;
  }


  /* ------------------------------------------------------------ the street */
  // The word in a window that is only just large enough for one: what tells this controller from the one beside it.
  function kortnavn(d) {
    if (dupl(d) && ipSuff(d)) return ipSuff(d);
    const n = String(enhNavn(d) || kort0(d.address)), del = n.split(/[._\s\-/]+/).filter(Boolean), s = del[del.length - 1] || n;
    return n.length <= 8 ? n : /\d/.test(s) && s.length >= 2 && s.length <= 9 ? s : n;
  }
  const FARGEN = {'var(--prot-modbus)': '#f0ab35', 'var(--prot-knx)': '#34cf98', 'var(--prot-mbus)': '#e58fc3'};
  const anleggene = () => { if (performance.now() - KT.sy.t > 8000) { let l = []; try { l = window.nabeHjem ? window.nabeHjem.systemer() : []; } catch { /* the street stands without them */ } KT.sy = {t: performance.now(), l}; } return KT.sy.l; };
  // What stands on a device, counted. `tilstand` has been asked first, and has the alarms.
  const teltTekst = (d, c) => [d._alm ? `${d._alm} ${T('i alarm', 'in alarm')}` : '', c && c.fault ? `${c.fault} ${T('med feil', 'faulty')}` : '', c && c.overridden ? `${c.overridden} ${T('overstyrt', 'overridden')}` : ''].filter(Boolean).join(', ');
  function vinduAv(d) {
    const pts = S.cache[d.address], c = pts ? flagCounts(pts) : null, p = protAv(d), g = gruppeFor(d), nett = p === 'bacnet' && window.nabeNett ? window.nabeNett.nettAv(d.address) : null, mstp = nett && window.nabeNett.erMstp(nett.mac), s = tilstand(d);
    // Close up there is room for what it looks after: what is wrong first, then its systems with the number each is known by.
    const KO = window.nabeKontakt, st = KT.tid !== null ? foer(d.address) : KO ? KO.stand(d.address) : 'ok', kt = ['borte', 'ustabil', 'treg'].includes(st) ? st : '', taus = kt === 'borte' || (KT.tid === null && s === 'stille' && st === 'ukjent');
    const sys = anleggene().filter((k) => k.ip === d.address), galt = pts ? pts.filter((q) => flaggKlasse(q)).slice(0, 4).map((q) => [q.description || q.name, '', hasFlag(q, 'in-alarm') ? 'alarm' : 'feil']) : [];
    const linjer = [...galt, ...sys.sort((a, b) => (b.alarm - a.alarm) || (b.haand - a.haand) || String(a.id).localeCompare(String(b.id), 'no', {numeric: true})).slice(0, 9).map((k) => [[k.id, k.navn].filter(Boolean).join(' '), k.hoved ? `${visTall(k.hoved.v, 1)} °C` : k.drift ? (k.gaar ? T('i drift', 'running') : T('står', 'stopped')) : '', k.alarm ? 'alarm' : k.haand ? 'over' : ''])];
    const stat = teltTekst(d, c);
    return {id: d.address, navn: enhNavn(d) || kort0(d.address), kort: kortnavn(d), nr: p === 'mbus' || (p === 'modbus' && S.devices.some((x) => x !== d && x.protocol === 'modbus' && x.ip === d.ip)) ? '#' + String(d.unit ?? '').slice(-4) : ipSuff(d), adr: kort0(d.address), lev: levAv(d) || slag(d).t, farge: FARGEN[g.color] || g.color || '#9aa6c0', prot: p, kt, stille: taus, nyss: kt === 'borte' && KT.tid === null && !!KO && KO.naa() - ((KO.tilstand.enheter[d.address] || {}).siden || 0) < 150, ukjent: KT.tid !== null && st === 'ukjent', feil: s === 'feil', over: s === 'over', alarm: d._alm,
      tekst: kt && KT.tid === null && KO ? KO.linje(d.address) : taus ? T('svarer ikke', 'does not answer') : pts ? stat || `${pts.length} ${T('punkter', 'points')}` : T('ikke lest ennå', 'not read yet'), mer: sys.map((k) => k.id).join(' '), linjer,
      gruppe: nett ? 'n' + nett.nett : p, nettId: nett ? String(nett.nett) : '', gruppenavn: nett ? (mstp ? `MS/TP ${nett.nett}` : `${T('Nett', 'Network')} ${nett.nett}`) : PROT_NAVN[p], rang: p === 'bacnet' ? (nett ? 1 : 0) : PROT_RANG[p] + 1};
  }
  const TUNNEL = /wire\s?guard|forti|vpn|tailscale|\btap\b|\btun\b|ppp|anyconnect|zerotier|netbird/i;
  function gateData() {
    const {ut, borte} = steder(), hoved = ((S.kort || []).find((x) => x.primary) || {}).ip || (KT.kort[0] || {}).ip || '', skanner = document.body.classList.contains('skanner');
    KT.dupe = new Map(); for (const d of S.devices) { const n = enhNavn(d); if (n) KT.dupe.set(n, (KT.dupe.get(n) || 0) + 1); }
    let former = {}; try { former = JSON.parse(localStorage.getItem('nabe.gate') || '{}'); } catch { /* they get a shape anyway */ }
    if (KT.skann && skanner && !ut.some((x) => x.key === KT.skann.key)) { const a = KT.anlegg.find((x) => x.key === KT.skann.key) || {}; ut.push({key: KT.skann.key, navn: a.navn || '', antall: 0, lastet: false, kort: hoved, svarer: true}); }
    const hus = ut.map((st) => {
      sted(st); const sk = !!(KT.skann && skanner && st.key === KT.skann.key), inne = st.lastet || (sk && st.dev.length > 0), dev = sk && !st.lastet ? (S.devices || []).filter((d) => stedKey(st.key).includes(d._range)) : st.dev, ips = new Set(dev.map((d) => d.address));
      const navn = st.navn || nettNavn(st.key) || stedKey(st.key).join(', '), n = inne ? dev.length : st.antall;
      return {key: st.key, navn, slag: inne ? 'inne' : 'innen', skanner: sk, kort: st.kort || hoved, antall: st.antall, under: sk ? T(`skanner, ${dev.length} funnet`, `scanning, ${dev.length} found`) : inne ? `${n} ${ent(n)}` : T('i rekkevidde', 'in reach'),
        alarm: inne ? st.tell.alarm : 0, feil: inne ? st.tell.feil : 0, vifter: inne ? anleggene().filter((k) => k.type === 'ventilasjon' && ips.has(k.ip)).length : 0, trafikk: [...ips].reduce((s, ip) => s + (KT.trafikk[ip] || 0), 0), form: (former[st.key] || {}).v, ute: inne && window.nabeModerne ? window.nabeModerne.utetemp('', null, ips) : null, enheter: inne ? dev.map(vinduAv).sort((a, b) => a.rang - b.rang || NORSK.compare(a.adr, b.adr)) : []};
    });
    for (const a of borte) hus.push({key: a.key, navn: a.navn || stedKey(a.key).join(', '), slag: 'ute', kort: '', antall: a.enheter, under: a.sist ? T(`sist ${siden(a.sist)}`, `last ${siden(a.sist)}`) : `${a.enheter} ${ent(a.enheter)}`, form: (former[a.key] || {}).v, enheter: []});
    // One wing has its name when there is another to tell it from.
    // Who has gone, and where the line is cut: at the adapter, at the house, or at the wing behind a router.
    const brudd = KT.tid === null && window.nabeKontakt ? window.nabeKontakt.tilstand.samlet : [];
    for (const h of hus) {
      h.borte = h.enheter.filter((e) => e.kt === 'borte').length; h.ustabile = h.enheter.filter((e) => e.kt === 'ustabil' || e.kt === 'treg').length; const omr = stedKey(h.key);
      const b = brudd.find((x) => x.hva === 'anlegg' && omr.includes(x.id)); h.brudd = b ? b.siden : KT.tid !== null && h.enheter.length > 1 && h.borte >= h.enheter.length * .8 ? 1 : 0;
      h.bruddFl = new Set(brudd.filter((x) => x.hva === 'nett' && omr.includes(x.gruppe)).map((x) => 'n' + x.id));
      // When they went together it is the cut that tells it, once. The windows are only dark.
      const alt = h.brudd || brudd.some((x) => x.hva === 'kort' && x.id === h.kort); for (const e of h.enheter) e.felles = e.kt === 'borte' && (!!alt || h.bruddFl.has(e.gruppe));
    }
    for (const h of hus) if (new Set(h.enheter.map((e) => e.gruppe)).size < 2) h.enheter.forEach((e) => { if (e.rang !== 1) e.gruppenavn = ''; });
    const aktive = new Set((S.kort || []).map((x) => x.ip)), brukt = new Set(hus.map((h) => h.kort));
    const kort = KT.kort.map((k) => { const m = KT.perKort[k.ip], s = (S.kort || []).find((x) => x.ip === k.ip) || {}, igang = aktive.has(k.ip); return {ip: k.ip, navn: k.interface || k.ip, under: k.ip + (s.bbmd ? ', BBMD' : ''), svar: igang ? (m && m.svartid ? msTekst(m.svartid) : '') : T('ikke i bruk', 'not in use'), igang, brudd: brudd.some((x) => x.hva === 'kort' && x.id === k.ip), tunnel: TUNNEL.test(`${k.interface} ${k.description || ''}`)}; })
      .sort((a, b) => b.igang - a.igang);
    // Only what is in use has a drawer. The others are one line under it, and a press brings them out under the ground.
    const i_bruk = kort.filter((x) => x.igang || brukt.has(x.ip)).slice(0, 6), vis = i_bruk.length ? i_bruk : kort.slice(0, 1), hvil = kort.filter((x) => !vis.includes(x)), rest = hvil.length;
    return {hus, kort: KT.alleKort ? [...vis, ...hvil.map((x) => ({...x, hvile: true}))] : vis, pc: {navn: T('Denne PC-en', 'This PC'), flere: !rest ? '' : KT.alleKort ? T('Ikke i bruk. Skjul', 'Not in use. Hide') : T(`${rest} kort til på PC-en`, rest === 1 ? '1 more adapter' : `${rest} more adapters`)}};
  }

  // The same text again is no change, and a change is only what differs. Compared with what was put there: the browser writes it in its own way.
  const legg = (el, h) => { if (el._h === h) return; if (el._h === undefined) el.innerHTML = h; else morfInn(el, h); el._h = h; };
  function tegn(valg) {
    if (!$('tpGate')) return;
    const data = gateData(), liste = KT.visning === 'status';
    lag.classList.toggle('tp-liste-vis', liste); $('tpStatus').hidden = !liste;
    if (liste) statusTegn(steder().ut.map((s) => (sted(s), s)));
    window.nabeGata.sett(data, {...valg, tid: KT.tid !== null}); KT.data = data; sti();
    const har = new Set(data.hus.flatMap((h) => h.enheter.map((e) => e.prot))), h = `<span><i class="tl lyser"></i>${T('svarer', 'answers')}</span><span><i class="tl morkt"></i>${T('stille', 'quiet')}</span>${PROT.filter((p) => har.has(p)).map((p) => `<span><i class="tl kabel p-${p}"></i>${PROT_NAVN[p]}</span>`).join('')}`;
    legg($('tpTegn'), h);
  }
  /* What is wrong right now, in words, by the name of who it is about. A press goes there. A line stands where it stands for as long as
     it is about the same: only the words in it change. A new one comes in from the side, one that is over lets go, and the rest close up. */
  function trobbel() {
    const el = $('tpTrobbel'), KO = window.nabeKontakt; if (!el || !KO) return;
    const ujevn = KO.tilstand.ujevne, paaLinja = new Set(ujevn.flatMap((x) => x.enheter)), stedet = (x) => 's:' + (husFor(x.gruppe || x.id) || '');
    const alle = KT.tid !== null ? [] : [
      ...KO.tilstand.samlet.map((x) => { const p = KO.problem(x), en = x.hva === 'enhet'; return {n: x.hva + x.id, r: 0, s: 'borte', v: en ? 'e:' + x.id : x.hva === 'kort' ? 'k:' + x.id : stedet(x), t: p.kort, u: `${p.lang}, ${KO.gammelt(KO.naa() - x.siden)}`, raad: en ? '' : p.raad}; }),
      ...ujevn.map((x) => { const p = KO.ujevnt(x); return {n: 'linje' + x.hva + x.id, r: 1, s: 'ustabil', v: stedet(x), t: p.kort, u: p.lang, raad: p.raad}; }),
      ...Object.entries(KO.tilstand.enheter).filter(([a, e]) => (e.s === 'ustabil' || e.s === 'treg') && !paaLinja.has(a)).map(([a, e]) => ({n: 'enhet' + a, r: 2, s: e.s, v: 'e:' + a, t: KO.navnAv(a), u: KO.linje(a), raad: ''}))].filter((x) => x.v !== KT.valgt);      // the one you stand in front of says it itself
    // Those that stand there keep their order. One that is gone goes in over those that only are unsteady, and there is room for five, or three beside each other.
    const har = new Map([...el.querySelectorAll('button[data-n]:not(.ut)')].map((b) => [b.dataset.n, b])), med = new Map(alle.map((x) => [x.n, x])), vis = [...har.keys()].filter((n) => med.has(n)).map((n) => med.get(n));
    for (const x of alle) if (!har.has(x.n)) { const i = vis.findIndex((y) => y.r > x.r); vis.splice(i < 0 ? vis.length : i, 0, x); }
    const ant = lag.clientWidth > 1180 ? 5 : 3; while (vis.length > ant) { const m = Math.max(...vis.map((x) => x.r)); vis.splice(vis.findLastIndex((x) => x.r === m), 1); }
    const sig = JSON.stringify([vis, alle.length]); if (el._h === sig) return; el._h = sig;
    const topp = new Map([...har].map(([n, b]) => [n, [b.offsetLeft, b.offsetTop, b.offsetWidth]])), stille = bevegelseAv();
    for (const [n, b] of har) if (!vis.some((x) => x.n === n)) { if (stille) b.remove(); else { const [x, y, w] = topp.get(n); Object.assign(b.style, {left: `${x}px`, top: `${y}px`, width: `${w}px`}); b.classList.add('ut'); b.tabIndex = -1; setTimeout(() => b.remove(), 260); } }
    let foer = null; const slutt = el.querySelector('p');
    for (const x of vis) {
      let b = har.get(x.n); if (!b) { b = document.createElement('button'); b.type = 'button'; b.dataset.tp = 'problem'; b.dataset.n = x.n; }
      b.className = `tb-${x.s}`; b.dataset.v = x.v; legg(b, `${KO.tegn(x.s)}<span><b>${esc(x.t)}</b><small>${esc(x.u)}</small>${x.raad && !vis.slice(0, vis.indexOf(x)).some((y) => y.raad === x.raad) ? `<small class="r">${esc(x.raad)}</small>` : ''}</span>`);
      if (foer ? foer.nextElementSibling !== b : el.firstElementChild !== b) el.insertBefore(b, foer ? foer.nextElementSibling : el.firstElementChild); foer = b;
    }
    const mer = alle.length - vis.length, p = slutt || document.createElement('p'); p.textContent = mer > 0 ? T(`og ${mer} til`, `and ${mer} more`) : ''; p.hidden = mer <= 0; el.append(p);
    if (!stille) for (const [n, b] of har) if (!b.classList.contains('ut')) { const x = topp.get(n)[0] - b.offsetLeft, y = topp.get(n)[1] - b.offsetTop; if (x || y) b.animate([{transform: `translate(${x}px,${y}px)`}, {transform: 'none'}], {duration: 340, easing: 'cubic-bezier(.22,1,.36,1)'}); }
  }
  // Asked how it is going, he says it.
  function siHvordan() {
    if (typeof nabeSnakk !== 'function') return; const KO = window.nabeKontakt, l = KO ? KO.tilstand.samlet : [], ust = KO ? Object.keys(KO.tilstand.enheter).filter((a) => ['ustabil', 'treg'].includes(KO.stand(a))) : [], n = S.devices.length, hjemme = KO ? S.devices.filter((d) => KO.stand(d.address) === 'ok').length : 0;
    nabeKlasse(l.length || ust.length ? 'nervos' : 'kos', 1500);
    nabeSnakk(!n ? T('Ingen hjemme ennå. Skann et anlegg, så tenner jeg lyset.', 'Nobody home yet. Scan a plant and I will turn the light on.')
      : l.length ? `${KO.problem(l[0]).kort}. ${KO.problem(l[0]).raad}` : ust.length ? T(`${KO.navnAv(ust[0])} ${KO.linje(ust[0])}.`, `${KO.navnAv(ust[0])} ${KO.linje(ust[0])}.`)
        : hjemme < n ? T(`${hjemme} av ${n} har svart så langt. Resten banker jeg på hos om litt.`, `${hjemme} of ${n} have answered so far. I will knock on the rest in a moment.`) : n === 1 ? T('Den ene er hjemme.', 'The one is home.') : T(`Alle ${n} er hjemme. Slik liker jeg det.`, `All ${n} are home. That is how I like it.`));
  }
  const husFor = (omr) => (KT.data.hus.find((h) => stedKey(h.key).includes(omr)) || {}).key;

  /* ------------------------------------------------------------ how it was
     The last hour or the last day, minute by minute. Drawn back in it, the windows are as they were then: who was gone at twelve
     minutes past three is seen, not looked up. */
  function foer(adr) { const s = KT.hist && KT.hist.enheter[adr], t = s ? s[Math.max(0, Math.min(s.length - 1, KT.tid))] : '0'; return {1: 'ok', 2: 'ustabil', 3: 'borte'}[t] || 'ukjent'; }
  async function hentHistorie() {
    try { const r = await (await fetch(`/api/kontakt/historie?min=${KT.spenn}`, {cache: 'no-store'})).json(); if (r.status !== 'done' || lag.hidden) return; const foerN = KT.hist && KT.hist.slutt; if (KT.tid !== null && foerN && KT.hist.n === r.n) KT.tid -= Math.round((r.slutt - foerN) / 60); KT.hist = r; if (KT.tid !== null && KT.tid < 0) KT.tid = 0; const da = fraTid(); if (KT.tid === null && da !== null) { KT.tid = da; tidTegn(); tegn(); } else tidTegn(); } catch { /* the line stands as it was */ }
  }
  function tidTegn() {
    const el = $('tpTidBane'), H = KT.hist; if (!el || !H) return;
    const rader = Object.values(H.enheter), n = H.n, bolker = n > 200 ? 144 : n, per = n / bolker, tot = Math.max(1, rader.length), B = 480 / bolker; let ut = '';
    for (let b = 0; b < bolker; b++) {
      let borte = 0, ust = 0, kjent = 0;
      for (const s of rader) { let v = 0; for (let i = Math.floor(b * per); i < Math.floor((b + 1) * per); i++) { const c = +s[i]; if (c > v) v = c; } if (v) kjent++; if (v === 3) borte++; else if (v === 2) ust++; }
      const x = (b * B + .5).toFixed(1), w = Math.max(1, B - 1).toFixed(1), h = (m) => (m ? Math.max(4, Math.sqrt(m / tot) * 26) : 0), hb = h(borte), hu = h(ust);
      ut += `<rect class="t${kjent ? 1 : 0}" x="${x}" y="31" width="${w}" height="3"/>${hb ? `<rect class="t3" x="${x}" y="${(29 - hb).toFixed(1)}" width="${w}" height="${hb.toFixed(1)}"/>` : ''}${hu ? `<rect class="t2" x="${x}" y="${(29 - hb - hu).toFixed(1)}" width="${w}" height="${hu.toFixed(1)}"/>` : ''}`;
    }
    el.querySelector('svg').innerHTML = ut; tidMerk();
  }
  function tidMerk() {
    const H = KT.hist, KO = window.nabeKontakt; if (!H || !KO || !$('tpTidNaa')) return;
    const i = KT.tid === null ? H.n - 1 : KT.tid, t = H.slutt - (H.n - 1 - i) * 60, borte = KT.tid === null ? [] : Object.keys(H.enheter).filter((a) => H.enheter[a][i] === '3'), ust = KT.tid === null ? [] : Object.keys(H.enheter).filter((a) => H.enheter[a][i] === '2');
    $('tpTidHer').style.left = `${((i + .5) / H.n * 100).toFixed(2)}%`; $('tpTid').classList.toggle('foer', KT.tid !== null);
    $('tpTidNaa').textContent = KT.tid === null ? T('Nå', 'Now') : KO.kl(t);
    $('tpTidHva').textContent = KT.tid === null ? '' : borte.length ? (borte.length === 1 ? T(`${KO.navnAv(borte[0])} svarte ikke`, `${KO.navnAv(borte[0])} did not answer`) : T(`${borte.length} svarte ikke`, `${borte.length} did not answer`)) : ust.length ? T(`${ust.length} ustabil${ust.length === 1 ? '' : 'e'}`, `${ust.length} unsteady`) : Object.values(H.enheter).some((s) => s[i] !== '0') ? T('alle svarte', 'all answered') : T('NABE fulgte ikke med da', 'NABE was not watching then');
    $('tpTidFra').textContent = KO.kl(H.slutt - (H.n - 1) * 60); $('tpTidBane').setAttribute('aria-valuenow', String(i)); $('tpTidBane').setAttribute('aria-valuemax', String(H.n - 1)); $('tpTidBane').setAttribute('aria-valuetext', `${$('tpTidNaa').textContent} ${$('tpTidHva').textContent}`);
  }
  function tidTil(i) { const H = KT.hist; if (!H) return; const n = i === null || i >= H.n - 1 ? null : Math.max(0, Math.round(i)); if (n === KT.tid) return; KT.tid = n; tidMerk(); tegn(); tilTid(n); }
  /* There is one time in the whole program (nabe-tid.js). Turned back here, the plant behind the map is turned back with it, and stands there when the map is closed. */
  const tilTid = (n) => { const H = KT.hist, A = window.nabeTid; if (!A || !H) return; if (n === null) A.fraKart(null); else A.fraKart(H.slutt - (H.n - 1 - n) * 60); };
  function fraTid() { const H = KT.hist, A = window.nabeTid; if (!H || !A || A.t === null) return null; const i = Math.round(H.n - 1 - (H.slutt - A.t) / 60); return i >= H.n - 1 ? H.n - 2 : Math.max(0, i); }
  function tidFelt() {
    const el = $('tpTidBane'); let drar = false; const fra = (e) => { const r = el.getBoundingClientRect(); tidTil((e.clientX - r.left) / r.width * KT.hist.n - .5); };
    el.addEventListener('pointerdown', (e) => { if (!KT.hist) return; stopp(); drar = true; el.setPointerCapture(e.pointerId); fra(e); });
    el.addEventListener('pointermove', (e) => { if (drar) fra(e); }); el.addEventListener('pointerup', () => { drar = false; }); el.addEventListener('pointercancel', () => { drar = false; });
    el.addEventListener('keydown', (e) => { const n = KT.hist && KT.hist.n, i = KT.tid === null ? n - 1 : KT.tid, s = e.shiftKey ? 10 : 1; if (!n) return; if (e.key === 'ArrowLeft') tidTil(i - s); else if (e.key === 'ArrowRight') tidTil(i + s); else if (e.key === 'Home') tidTil(0); else if (e.key === 'End') tidTil(null); else return; e.preventDefault(); e.stopPropagation(); });
  }
  // The whole stretch played through: an hour in six seconds, a day in twelve.
  let spiller = 0;
  function stopp() { if (spiller) cancelAnimationFrame(spiller); spiller = 0; $('tpTid')?.classList.remove('spiller'); }
  function spill() {
    if (spiller) { stopp(); return; } if (!KT.hist) return; const n = KT.hist.n, ms = n > 200 ? 12000 : 6000, t0 = performance.now(), fra = KT.tid === null || KT.tid > n - 4 ? 0 : KT.tid; $('tpTid').classList.add('spiller');
    const f = (t) => { const i = fra + (t - t0) / ms * n; if (i >= n - 1 || lag.hidden) { stopp(); tidTil(null); return; } tidTil(i); spiller = requestAnimationFrame(f); }; spiller = requestAnimationFrame(f);
  }

  // Where you are: the street, the house, the window. Each is a way back to it.
  function sti() {
    const v = KT.valgt, e = v.startsWith('e:') ? S.devices.find((d) => d.address === v.slice(2)) : null, k = v.startsWith('s:') ? v.slice(2) : e ? (KT.data.hus.find((h) => h.enheter.some((x) => x.id === e.address)) || {}).key : '', s = k ? KT.data.hus.find((h) => h.key === k) : null;
    const h = `<button type="button" data-tp="gata">${T('Hele gata', 'The whole street')}</button>${s ? `<i aria-hidden="true"></i><button type="button" data-tp="hus" data-key="${esc(s.key)}">${esc(s.navn)}</button>` : ''}${e ? `<i aria-hidden="true"></i><span>${esc(enhNavn(e) || kort0(e.address))}</span>` : ''}`;
    legg($('tpSti'), h);
    lag.querySelector('.tp-modal').classList.toggle('tp-inne', !!s); trobbel();
  }

  /* The same as a list: one line per plant with its worst state, and the routers with what they carry. */
  function statusTegn(ut) {
    const alle = {ok: 0, alarm: 0, feil: 0, over: 0, stille: 0}, lastede = ut.filter(x => x.lastet);
    for (const st of lastede) for (const k in alle) alle[k] += st.tell[k] || 0;
    const sum = lastede.reduce((a, x) => a + x.dev.length, 0), verst = (t) => (t.feil ? 'feil' : t.alarm ? 'alarm' : t.over ? 'over' : t.stille ? 'stille' : 'ok');
    const ulest = lastede.reduce((a, x) => a + x.ulest, 0);
    const paa = (n, en, flere) => (n === 1 ? en : flere.replace('#', n)), hoved = sum ? verst(alle) : '';
    const tekst = {feil: paa(alle.feil, T('Feil på 1 enhet', 'A fault on 1 device'), T('Feil på # enheter', 'Faults on # devices')), alarm: paa(alle.alarm, T('Alarm på 1 enhet', 'An alarm on 1 device'), T('Alarm på # enheter', 'Alarms on # devices')),
      over: paa(alle.over, T('Overstyrt på 1 enhet', 'Overridden on 1 device'), T('Overstyrt på # enheter', 'Overridden on # devices')), stille: paa(alle.stille, T('1 enhet er stille', '1 device is quiet'), T('# enheter er stille', '# devices are quiet')),
      ok: ulest >= sum ? T('Ikke lest ennå', 'Not read yet') : ulest ? T(`Alt i orden på de ${sum - ulest} som er lest`, `All fine on the ${sum - ulest} that have been read`) : T('Alt i orden', 'All fine'), '': T('Ingen anlegg åpne', 'No sites open')};
    const chips = (t) => ['feil', 'alarm', 'over', 'stille'].filter(k => t[k]).map(k => `<span class="tp-merke s-${k}">${glyf(k)}${t[k]}<em>${esc(STAT_TXT()[k])}</em></span>`).join('');
    /* The devices themselves, where they are few enough to be read down: who it is, how fast it answers and how it stands. The worst first. */
    const KO = window.nabeKontakt, medEnheter = sum <= 80, borte = (d) => !!KO && ['borte', 'ustabil', 'treg'].includes(KO.stand(d.address));
    const slik = (d) => { const s = tilstand(d); return s === 'ok' && d._alm ? 'alarm' : s; };
    const enhetRad = (d) => {
      const s = slik(d), k = borte(d), e = (KO && KO.tilstand.enheter[d.address]) || {}, v = gruppeFor(d).label, c = d.address in S.cache ? flagCounts(S.cache[d.address]) : null;
      return `<button type="button" class="tp-srad tp-erad" data-tp="problem" data-v="e:${esc(d.address)}"><span class="tp-lys">${k ? KO.tegn(KO.stand(d.address)) : s === 'ok' ? '' : glyf(s)}</span>
        <span class="tp-tekst"><b>${esc(enhNavn(d) || kort0(d.address))}</b><small>${esc([kort0(d.address), v].filter(Boolean).join(', '))}</small></span>
        <span class="tp-sprot">${e.s === 'ok' && e.ms ? T(`svarer på ${Math.max(1, Math.round(e.ms))} ms`, `answers in ${Math.max(1, Math.round(e.ms))} ms`) : ''}</span><span class="tp-sstat">${k ? esc(KO.linje(d.address)) : esc(teltTekst(d, c) || (c ? STAT_TXT()[s] : T('ikke lest ennå', 'not read yet')))}</span></button>`;
    };
    const enhRader = (l) => [...l].sort((a, b) => borte(b) - borte(a) || RANG[slik(a)] - RANG[slik(b)] || cmpAdr(a.address, b.address)).map(enhetRad).join('');
    const rader = lastede.sort((a, b) => RANG[verst(a.tell)] - RANG[verst(b.tell)] || (b.tell.alarm || 0) - (a.tell.alarm || 0)).map(st => {
      const navn = st.navn || nettNavn(st.key) || stedKey(st.key).join(', '), omr = stedKey(st.key).join(', '), pr = PROT.filter(q => st.per[q].length).map(q => `<span>${PROT_NAVN[q]} ${st.per[q].length}</span>`).join('');
      return `<button type="button" class="tp-srad${KT.valgt === 's:' + st.key ? ' valgt' : ''}" data-tp="hus" data-key="${esc(st.key)}"><span class="tp-lys">${glyf(verst(st.tell))}</span>
        <span class="tp-tekst"><b>${esc(navn)}</b><small>${st.dev.length} ${ent(st.dev.length)}${omr === navn ? '' : `, ${esc(omr)}`}</small></span>
        <span class="tp-sprot">${pr}</span><span class="tp-sstat">${chips(st.tell) || `<span class="tp-merke s-ok">${esc(st.ulest ? T(`${st.ulest} ikke lest`, `${st.ulest} not read`) : STAT_TXT().ok)}</span>`}</span></button>${medEnheter ? enhRader(st.dev) : ''}`;
    }).join('');
    const r = ruterData(), rr = [...r.rutere.map((x) => [x.ruter, x.ruter, `${x.nett.length} ${x.nett.length === 1 ? T('nett', 'network') : T('nett', 'networks')}, ${x.total} ${ent(x.total)}`, x.niva]),
      ...r.utenRuter.map((n) => ['n:' + n.nett, T(`Nett ${n.nett}`, `Network ${n.nett}`), `${n.antall} ${ent(n.antall)}, ${T('ruter ikke funnet', 'router not found')}`, n.niva])];
    const h = `<div class="tp-sum">${hoved ? `<span class="tp-lys stor">${glyf(hoved)}</span>` : ''}<div class="tp-tekst"><b>${esc(tekst[hoved])}</b><small>${sum ? `${sum} ${ent(sum)} ${T('på', 'on')} ${lastede.length} ${lastede.length === 1 ? T('anlegg', 'site') : T('anlegg', 'sites')}, ` : ''}${(S.kort || []).length} ${kBruk((S.kort || []).length)}</small></div></div>
      ${rader ? `<div class="tp-srader">${rader}</div>` : `<div class="tp-tomt">${T('Skann et anlegg, så vises status her.', 'Scan a site and its status shows here.')}</div>`}
      ${rr.length ? `<h3 class="tp-sh">${T('Rutere og MS/TP', 'Routers and MS/TP')}</h3><div class="tp-srader">${rr.map(([id, n, u, niva]) => `<button type="button" class="tp-srad${KT.valgt === 'r:' + id ? ' valgt' : ''}" data-tp="ruter" data-ruter="${esc(id)}"><span></span><span class="tp-tekst"><b>${esc(n)}</b><small>${esc(u)}</small></span><span></span><span class="tp-sstat">${esc(NIVA_TXT()[niva])}</span></button>`).join('')}</div>` : ''}`;
    legg($('tpStatus'), h);
  }

  /* ------------------------------------------------------------ routers and MS/TP
     A router puts the devices behind it on a network of its own. One MS/TP trunk takes 32 devices without a repeater, and a router that
     carries many networks is the first to stall, so the list says how much each carries and marks the ones near or over. */
  const ruterData = () => (window.nabeNett ? window.nabeNett.ruterBelastning(Array.isArray(S.rutere) ? S.rutere : [], S.devices || []) : {rutere: [], utenRuter: [], maks: 32});
  const NIVA_TXT = () => ({over: T('over grensen', 'over the limit'), tung: T('tung', 'heavy'), naer: T('nær grensen', 'near the limit'), ok: ''});
  function ruterDetalj(id) {
    const r = ruterData();
    const ruter = id.startsWith('n:') ? null : r.rutere.find((x) => x.ruter === id);
    const nett = ruter ? ruter.nett : r.utenRuter.filter((n) => 'n:' + n.nett === id);
    if (!nett.length) return '';
    const niva = ruter ? ruter.niva : nett[0].niva;
    const RAAD = () => ({
      over: T(`Mer enn ${r.maks} enheter på ett MS/TP-nett er mer enn et segment tar uten repeater. Del det med en repeater eller en ekstra ruter.`, `More than ${r.maks} devices on one MS/TP network is more than a segment takes without a repeater. Split it with a repeater or an extra router.`),
      tung: T('Mange enheter bak én ruter. Den er den første som stopper når trafikken øker.', 'Many devices behind one router. It is the first to stall when the traffic grows.'),
      naer: T(`Nær grensen på ${r.maks} enheter for ett MS/TP-segment.`, `Close to the limit of ${r.maks} devices for one MS/TP segment.`),
      ok: T('Ingen grenser er nær.', 'No limit is close.'),
    });
    const verst = nett.slice().sort((a, b) => b.mstp - a.mstp || b.antall - a.antall).find((n) => n.forste) || {};
    const rad = (n, v) => `<tr><td>${n}</td><td>${v}</td></tr>`;
    return `<div class="tp-d-h"><span class="tp-ikon stor">${ikon('sentral')}</span><div class="tp-tekst"><b>${esc(ruter ? ruter.ruter : T(`Nett ${nett[0].nett}`, `Network ${nett[0].nett}`))}</b><small>${ruter ? T('Ruter', 'Router') : T('Ruter ikke funnet', 'Router not found')}</small></div>
        <button type="button" class="tp-x" data-tp="lukk-d" aria-label="${esc(T('Lukk', 'Close'))}">✕</button></div>
      <div class="tp-d-stat n-${niva}"><span>${esc(NIVA_TXT()[niva] || T('i orden', 'fine'))}${ruter ? `, ${ruter.total} ${ent(ruter.total)}` : ''}</span></div>
      <table class="tp-d-tab"><tbody>${nett.map((n) => rad(T(`Nett ${n.nett}`, `Network ${n.nett}`),
        `${n.antall} ${ent(n.antall)}${n.mstp ? ` <span class="sp-meta">, ${n.mstp} MS/TP ${T('av', 'of')} ${r.maks}</span>` : ''}`)).join('')}</tbody></table>
      <p class="sp-meta">${esc(RAAD()[niva])}</p>
      ${verst.forste ? `<div class="tp-d-knapper"><button type="button" class="btn" data-tp="aapne-e" data-adr="${esc(verst.forste)}">${T('Åpne en enhet på nettet', 'Open a device on the network')}</button></div>` : ''}`;
  }

  /* ------------------------------------------------------------ the details */
  function enhetDetalj(d) {
    const k = slag(d), g = gruppeFor(d), p = protAv(d), s0 = tilstand(d), s = s0 === 'ok' && d._alm ? 'alarm' : s0;
    const c = d.address in S.cache ? flagCounts(S.cache[d.address]) : null;
    const rad = (n, v) => (v === '' || v === undefined || v === null ? '' : `<tr><td>${n}</td><td>${v}</td></tr>`);
    const tall = c && s !== 'stille' ? [teltTekst(d, c), c['out-of-service'] ? `${c['out-of-service']} ${T('ute av drift', 'out of service')}` : ''].filter(Boolean).join(', ') : '';
    const adr = p === 'bacnet' ? d.address : (d.ip || kort0(d.address));
    return `<div class="tp-d-h"><span class="tp-ikon stor p-${p}">${ikon(k.k)}</span><div class="tp-tekst"><b>${esc(enhNavn(d) || kort0(d.address))}</b><small>${esc(k.t)}</small></div>
        <button type="button" class="tp-x" data-tp="lukk-d" aria-label="${esc(T('Lukk', 'Close'))}">✕</button></div>
      ${window.nabeKontakt && window.nabeKontakt.linje(d.address) ? `<div class="tp-d-stat kt">${window.nabeKontakt.tegn(window.nabeKontakt.stand(d.address))}<span>${esc(window.nabeKontakt.linje(d.address))}</span></div>${window.nabeKontakt.raad(d.address) ? `<p class="tp-raad">${esc(window.nabeKontakt.raad(d.address))}</p>` : ''}` : `<div class="tp-d-stat s-${s}">${glyf(s)}<span>${esc(tall || (c ? STAT_TXT()[s] : T('ikke lest ennå', 'not read yet')))}</span></div>`}
      <div class="kt-stripe" data-stripe="${esc(d.address)}" data-levende="${esc(d.address)}"></div>
      <table class="tp-d-tab"><tbody>
        ${rad(T('Adresse', 'Address'), `<code>${esc(adr)}</code>`)}
        ${rad(T('Protokoll', 'Protocol'), `<span class="tp-prot p-${p}"><i></i>${PROT_NAVN[p]}</span>${p === 'bacnet' && S.devices.some((x) => x.ip === String(d.address).split(':')[0] && erTvilling(x)) ? ` <span class="tp-prot p-modbus"><i></i>${PROT_NAVN.modbus}</span>` : ''}`)}
        ${rad(T('Leverandør', 'Vendor'), g.label ? esc(g.label) + (g.grunn ? ` <small>(${esc(g.grunn)})</small>` : '') : '')}
        ${rad(T('Modell', 'Model'), esc(d.model_name || ''))}
        ${rad(T('Instans', 'Instance'), d.instance !== undefined && p === 'bacnet' ? esc(String(d.instance)) : '')}
        ${rad('MAC', d.mac ? `<code>${esc(d.mac)}</code>${d.mac_vendor ? ' ' + esc(d.mac_vendor) : ''}` : '')}
        ${rad(T('Nettside', 'Web page'), d.web && d.web.tittel ? esc(d.web.tittel) : '')}
        ${rad(T('Svartid', 'Response'), d.rtt_ms ? msTekst(d.rtt_ms) : '')}
        ${rad(T('Område', 'Range'), esc(d._range || ''))}
      </tbody></table>
      <div class="tp-d-knapper"><button type="button" class="btn primary" data-tp="aapne-e" data-adr="${esc(d.address)}">${T('Åpne enheten', 'Open the device')}</button>
        <button type="button" class="btn" data-tp="les-e" data-adr="${esc(d.address)}">${T('Les på nytt', 'Read again')}</button>
        <button type="button" class="btn" data-tp="web-e" data-adr="${esc(d.address)}">${T('Nettside', 'Web page')}</button>
        <button type="button" class="btn" data-tp="kopi-e" data-adr="${esc(adr)}">${T('Kopier adresse', 'Copy address')}</button></div>`;
  }

  function stedDetalj(key) {
    const a = KT.anlegg.find(x => x.key === key) || {key, navn: '', enheter: 0};
    const st = sted({key, lastet: stedKey(key).some(r => aapne().has(r))});
    const navn = a.navn || stedKey(key).join(', ');
    const per = PROT.filter(p => st.per[p].length).map(p => `<span class="tp-prot p-${p}"><i></i>${PROT_NAVN[p]} ${st.per[p].length}</span>`).join(' ');
    const inne = st.lastet, innen = !!a.naabar && a.svarer !== false;
    const rad = (n, v) => (v ? `<tr><td>${n}</td><td>${v}</td></tr>` : '');
    const lev = (a.leverandorer || []).filter(([n]) => n && !/^(ukjent|unknown)$/i.test(n)).map(([n, c]) => `${levMerke(n)} ${c}`).join(', ');
    const tell = inne ? ['alarm', 'feil', 'over', 'stille'].filter(s => st.tell[s]).map(s => `${st.tell[s]} ${s === 'alarm' ? T('i alarm', 'in alarm') : s === 'feil' ? T('med feil', 'faulty') : STAT_TXT()[s]}`).join(', ') : '';
    return `<div class="tp-d-h"><span class="tp-ikon stor">${ikon('sentral')}</span><div class="tp-tekst"><b>${esc(navn)}</b><small>${inne ? T('Åpent nå', 'Open now') : innen ? T('Innen rekkevidde', 'Within reach') : T('Utenfor rekkevidde', 'Out of reach')}</small></div>
        <button type="button" class="tp-x" data-tp="lukk-d" aria-label="${esc(T('Lukk', 'Close'))}">✕</button></div>
      <table class="tp-d-tab"><tbody>
        ${rad(T('Områder', 'Ranges'), esc(stedKey(key).join(', ')))}
        ${rad(T('Enheter', 'Devices'), inne ? st.dev.length + (per ? '<br>' + per : '') : a.enheter || '')}
        ${rad(T('Status', 'Status'), esc(tell))}
        ${rad(T('Leverandører', 'Vendors'), lev)}
        ${rad(T('Overstyrt', 'Overridden'), a.overstyrt ? String(a.overstyrt) : '')}
        ${rad(T('Sist besøkt', 'Last visit'), a.sist ? esc(siden(a.sist)) : '')}
        ${rad(T('Skannet', 'Scanned'), a.ganger ? (a.ganger === 1 ? T('1 gang', 'once') : T(`${a.ganger} ganger`, `${a.ganger} times`)) : '')}
        ${rad(T('Via kort', 'Through adapter'), a.naabar ? esc(a.naabar.interface + ', ' + a.naabar.ip) : '')}
      </tbody></table>
      ${!inne && !innen ? `<p class="sp-meta">${T('Utenfor rekkevidde nå. Koble til anlegget (nettverk eller VPN), så kan du legge det til her.', 'Out of reach now. Connect to the site (network or VPN) and you can add it here.')}</p>` : ''}
      <div class="tp-d-knapper">${inne ? `<button type="button" class="btn primary" data-tp="anleggsside" data-key="${esc(key)}">${T('Åpne anlegget', 'Open the plant')}</button>` : ''}
        ${inne || innen ? `<button type="button" class="btn${inne ? '' : ' primary'}" data-tp="skann" data-key="${esc(key)}" data-modus="${esc(a.modus || '')}">${inne ? T('Skann på nytt', 'Scan again') : T('Skann og legg til', 'Scan and add')}</button>` : ''}
        ${inne ? `<button type="button" class="btn" data-tp="fjern" data-key="${esc(key)}">${T('Lukk anlegget', 'Close the plant')}</button>` : ''}</div>`;
  }

  // The adapters that are not in use come out under those that are, and in again.
  function kortene() {
    KT.alleKort = !KT.alleKort; if (KT.valgt) { KT.valgt = ''; detalj(); sti(); window.nabeGata.velg(''); window.nabeGata.inn({h: 0, t: KT.topp, b: 14, v: KT.plass, z: 0, tid: 140}); }
    tegn(); if (KT.alleKort) window.nabeGata.flySkap(); else window.nabeGata.tilpass();
  }
  function kortDetalj(ip) {
    const k = KT.kort.find(x => x.ip === ip);
    if (!k) return '';
    const igang = (S.kort || []).some(x => x.ip === ip), m = KT.perKort[ip];
    const rad = (n, v) => (v ? `<tr><td>${n}</td><td>${v}</td></tr>` : '');
    return `<div class="tp-d-h"><span class="tp-ikon stor">${ikon('kort')}</span><div class="tp-tekst"><b>${esc(k.interface)}</b><small>${igang ? T('I bruk', 'In use') : T('Ikke i bruk', 'Not in use')}</small></div>
        <button type="button" class="tp-x" data-tp="lukk-d" aria-label="${esc(T('Lukk', 'Close'))}">✕</button></div>
      <table class="tp-d-tab"><tbody>
        ${rad('IP', `<code>${esc(k.cidr)}</code>`)}
        ${rad(T('Forespørsler', 'Requests'), m && m.antall ? String(m.antall) : '')}
        ${rad(T('Svarer på', 'Answers in'), m && m.svartid ? msTekst(m.svartid) : '')}
        ${rad(T('Uten svar', 'No answer'), m && m.antall ? String(m.feil) : '')}
      </tbody></table>
      ${igang ? '' : `<div class="tp-d-knapper"><button type="button" class="btn primary" data-tp="bruk-k" data-cidr="${esc(k.cidr)}">${T('Bruk dette kortet', 'Use this adapter')}</button></div>`}`;
  }

  function detalj() {
    const el = $('tpDetalj');
    if (!el) return;
    let h = '';
    const v = KT.valgt || '';
    if (v.startsWith('e:')) { const d = S.devices.find(x => x.address === v.slice(2)); h = d ? enhetDetalj(d) : ''; }
    else if (v.startsWith('s:')) h = stedDetalj(v.slice(2));
    else if (v.startsWith('k:')) h = kortDetalj(v.slice(2));
    else if (v.startsWith('r:')) h = ruterDetalj(v.slice(2));
    if (h && el._v !== v) { el.innerHTML = h; el._h = h; el._v = v; } else if (h) legg(el, h);
    const stripe = el.querySelector('.kt-stripe'); if (stripe && window.nabeKontakt && performance.now() - (stripe._t || -1e9) > 15000) { stripe._t = performance.now(); window.nabeKontakt.stripe(stripe, stripe.dataset.stripe).catch(() => {}); }
    lag.classList.toggle('tp-medDetalj', !!h);
    if (!h) el._v = '';
  }

  /* ------------------------------------------------------------ the frame */
  function skjelett() {
    lag.innerHTML = `<div class="gs-modal tp-modal">
      <section id="tpGate" class="tp-gate" tabindex="0" role="application" aria-label="${esc(T('Gata: hvert hus er et anlegg, hvert vindu en enhet. Piltastene går fra hus til hus. Lista sier det samme med ord.', 'The street: every house is a site, every window a device. The arrow keys go from house to house. The list says the same in words.'))}"></section>
      <section id="tpStatus" class="tp-status" hidden></section>
      <header class="tp-topp"><div class="tp-hvem"><h2>${T('Topologi', 'Topology')}</h2><nav id="tpSti" class="tp-sti" aria-label="${esc(T('Hvor du er', 'Where you are'))}"></nav></div>
        <div class="tp-sokrot"><input id="tpSok" class="tp-sok" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(T('Finn anlegg eller enhet', 'Find a site or a device'))}" aria-label="${esc(T('Finn anlegg eller enhet', 'Find a site or a device'))}"><div id="tpTreff" class="tp-treff" role="listbox" hidden></div></div>
        <span class="tp-visning" role="group" aria-label="${esc(T('Visning', 'View'))}"><button type="button" data-tp="v-gate" aria-pressed="${KT.visning === 'gate'}">${T('Gata', 'Street')}</button><button type="button" data-tp="v-status" aria-pressed="${KT.visning === 'status'}">${T('Liste', 'List')}</button></span>
        <button type="button" class="btn tp-eksport" data-tp="eksport" title="${esc(T('Lagre et bilde av anlegget som SVG eller PNG, til dokumentasjon', 'Save a picture of the plant as SVG or PNG, for documentation'))}">${T('Eksporter', 'Export')}</button>
        <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span></button></header>
      <aside id="tpDetalj" class="tp-detalj"></aside>
      <div class="tp-verktoy" role="toolbar" aria-label="${esc(T('Zoom', 'Zoom'))}"><button type="button" data-tp="z-pluss" title="${esc(T('Nærmere (+)', 'Closer (+)'))}" aria-label="${esc(T('Nærmere', 'Closer'))}">+</button><button type="button" data-tp="z-minus" title="${esc(T('Lenger ut (-)', 'Further out (-)'))}" aria-label="${esc(T('Lenger ut', 'Further out'))}">−</button><button type="button" data-tp="z-fit" title="${esc(T('Hele gata (0)', 'The whole street (0)'))}" aria-label="${esc(T('Hele gata', 'The whole street'))}"><svg viewBox="0 0 16 16" class="tp-ik"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/></svg></button></div>
      <div id="tpTrobbel" class="tp-trobbel" aria-live="polite"></div>
      <div id="tpTid" class="tp-tid"><div class="tp-tid-topp"><button type="button" class="tp-spill" data-tp="t-spill" aria-label="${esc(T('Spill av', 'Play'))}" title="${esc(T('Spill av hvordan det har vært', 'Play how it has been'))}"></button><button type="button" id="tpTidNaa" class="tp-tid-naa" data-tp="t-naa" title="${esc(T('Tilbake til nå', 'Back to now'))}"></button><span id="tpTidHva"></span><span class="tp-visning"><button type="button" data-tp="t-60" aria-pressed="${KT.spenn === 60}">${T('1 time', '1 hour')}</button><button type="button" data-tp="t-1440" aria-pressed="${KT.spenn === 1440}">${T('1 døgn', '1 day')}</button></span></div>
        <div id="tpTidBane" class="tp-tid-bane" tabindex="0" role="slider" aria-label="${esc(T('Tidslinje: dra for å se hvem som svarte da', 'Time line: drag to see who answered then'))}" aria-valuemin="0"><svg viewBox="0 0 480 34" preserveAspectRatio="none" aria-hidden="true"></svg><i id="tpTidHer"></i></div><div class="tp-tid-akse"><span id="tpTidFra"></span><span>${T('nå', 'now')}</span></div></div>
      <div id="tpTegn" class="tp-tegn" aria-hidden="true"></div></div>`;
    // What is wrong is written on the left, and then the whole street stands clear of it. Decided when the street opens: the picture is not to
    // move because somebody stopped answering.
    // In a narrow window they stand beside each other under the head instead, and it is the sky that gives them room.
    const KO = window.nabeKontakt, noe = !!KO && !!(KO.tilstand.samlet.length || KO.tilstand.ujevne.length || Object.values(KO.tilstand.enheter).some((e) => e.s === 'ustabil' || e.s === 'treg')); KT.plass = noe && lag.clientWidth > 1180 ? 320 : 0; KT.topp = noe && !KT.plass ? 126 : 66;
    const G = window.nabeGata; G.paaNytt(); G.inn({t: KT.topp, b: 14, v: KT.plass, h: 0, z: 0, tid: 140});
    G.koble($('tpGate'), {hus: (k) => velg('s:' + k), enhet: (id) => (KT.valgt === 'e:' + id ? aapneEnhet(id) : velg('e:' + id)), kort: (ip) => (ip === '+' ? kortene() : velg('k:' + ip)), nabe: siHvordan, aapne: aapneEnhet, tomt: () => { if (KT.valgt) velg(''); }});
    if (window.nabeKontakt) G.bruddtekst((h) => { const s = h.brudd > 1 ? h.brudd : (window.nabeKontakt.tilstand.samlet.find((x) => x.hva !== 'enhet' && (stedKey(h.key).includes(x.gruppe) || x.hva === 'kort')) || {}).siden; return KT.tid !== null ? T('borte', 'gone') : s ? T(`brudd siden ${window.nabeKontakt.kl(s)}`, `cut since ${window.nabeKontakt.kl(s)}`) : T('brudd', 'cut'); });
    sokFelt(); tidFelt();
  }

  async function tikk() {
    if (lag.hidden) { clearInterval(KT.timer); KT.timer = 0; return; }
    if (document.hidden) return;
    await hent();
    // New numbers wait until the picture stands still: to gather them takes longer than one picture of a flight.
    for (let i = 0; i < 12 && window.nabeGata.iFart && !lag.hidden; i++) await new Promise((r) => setTimeout(r, 200));
    if (!lag.hidden) { tegn(); detalj(); }
  }
  function lukk() { if (lag.hidden) return; const b = $('nabeBoble'); if (b && b.classList.contains('i-gata')) { nabeTie(); b.classList.remove('i-gata', 'hale', 'motsatt', 'midt', 'ut'); b.style.bottom = b.style.top = b.style.right = b.style.translate = ''; } lag.hidden = true; document.dispatchEvent(new Event('nabe-kart-lukket')); clearInterval(KT.timer); KT.timer = 0; stopp(); KT.tid = null; clearInterval(KT.histT); }

  /* Adds a site to the scan without leaving the street: the lights come on one by one as the devices answer. */
  async function leggTil(key, modus) {
    if (document.body.classList.contains('skanner')) { toast(T('Et skann pågår, vent til det er ferdig.', 'A scan is running, wait until it is done.'), true); return; }
    if (!S.connected) { toast(T('Koble til et kort først.', 'Connect an adapter first.'), true); return; }
    $('rangeInput').value = key.split(' ').join(', ');
    if (modus && [...$('modeSel').options].some(o => o.value === modus)) $('modeSel').value = modus;
    savePrefs({range: $('rangeInput').value, mode: $('modeSel').value});
    KT.skann = {key};
    clearInterval(KT.timer);
    KT.timer = setInterval(tikk, 500);
    const p = runScan();
    setTimeout(() => { tegn(); velg('s:' + key); }, 80);
    try { await p; } finally {
      KT.skann = null;
      await hent();
      if (!lag.hidden) { tegn(); velg('s:' + key); clearInterval(KT.timer); KT.timer = setInterval(tikk, 2000); }
    }
  }

  /* Choosing is going there. The panel tells the rest, and the camera leaves room for it. */
  function velg(v, uroert) {
    const foer = KT.valgt; KT.valgt = v || '';
    detalj(); sti();
    const G = window.nabeGata, slag = v ? v[0] : '', id = v ? v.slice(2) : '';
    G.inn({h: lag.classList.contains('tp-medDetalj') ? 344 : 0, t: v ? 66 : KT.topp, b: 14, v: v ? 0 : KT.plass, z: 0, tid: 140}); G.velg(v);
    if (KT.visning === 'status') { tegn(); return; }
    if (uroert) return;
    if (slag === 's') G.flyHus(id); else if (slag === 'e') G.flyEnhet(id); else if (!v && foer) G.tilpass();
  }
  /* The street is what lies outside the plant one stands in. Out to it the page folds into its own house, or into the window of the
     device that was open, and the same way in again. NABE jumps down from the corner, since this is where he works. */
  function doren() {
    if (KT.visning !== 'gate' || !KT.data) return null; const G = window.nabeGata, d = S.activeDev && G.rutAv(S.activeDev.address); if (d) return d;
    const inne = KT.data.hus.filter((h) => h.slag === 'inne'), her = window.nabeHjem && window.nabeHjem.tilstand.anlegg, en = her && inne.filter((h) => stedKey(h.key).includes(her));
    return G.rutHus((en && en.length ? en : inne).map((h) => h.key));
  }
  function lukkVei() {
    const r = lag.hidden ? null : doren(), V = window.nabeVei; if (!r || !V.rekt(r)) { lukk(); return; }
    const fra = V.nabe(window.nabeGata.fig); if (fra) fra.s.style.opacity = '0'; lag.classList.add('gjennom');
    V.inn(r, () => { lukk(); V.hopp(fra, $('brandMark')); }, {hel: true, lys: S.activeDev ? '#ffdc93' : '', hjorne: 10}).then(() => lag.classList.remove('gjennom'));
  }
  /* Opening a controller is going in through its window: the window grows until it is the page. */
  function aapneEnhet(id) {
    const r = KT.visning === 'gate' ? window.nabeGata.rutAv(id) : null; if (!S.devices.some((x) => x.address === id)) return;
    window.nabeVei.inn(r, () => { lukk(); return selectDevice(id); }, {ip: id, lys: BORTE_NAA.has(id) ? '#1a2543' : '#ffdc93', hjorne: 10});
  }

  /* ------------------------------------------------------------ finding
     Plants and devices in one field. The houses that have it stay lit, the rest of the street steps back. */
  let treffene = [], paaNr = 0;
  function finn(q) {
    const o = q.toLowerCase().split(/\s+/).filter(Boolean), ok = (s) => { const t = s.toLowerCase(); return o.every((w) => t.includes(w)); }, ut = [];
    for (const h of KT.data.hus) if (ok(`${h.navn} ${h.key}`)) ut.push({v: 's:' + h.key, navn: h.navn, meta: h.slag === 'inne' ? `${h.enheter.length} ${ent(h.enheter.length)}` : h.under, key: h.key});
    for (const h of KT.data.hus) for (const e of h.enheter) if (ok(`${e.navn} ${e.adr} ${e.lev} ${e.mer}`)) ut.push({v: 'e:' + e.id, navn: e.navn, meta: `${h.navn}, ${e.adr}`, key: h.key});
    return ut;
  }
  function sokFelt() {
    const f = $('tpSok'), l = $('tpTreff'), merk = () => l.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-selected', String(i === paaNr)));
    const vis = () => {
      const q = f.value.trim(); treffene = q && KT.data ? finn(q) : []; paaNr = 0; window.nabeGata.treff(q ? new Set(treffene.map((t) => t.key)) : null, new Set(treffene.some((t) => t.v[0] === 's') ? [] : treffene.map((t) => t.v.slice(2)))); l.hidden = !q;
      l.innerHTML = treffene.slice(0, 8).map((t) => `<button type="button" role="option" data-tp="treff" data-v="${esc(t.v)}"><b>${esc(t.navn)}</b><small>${esc(t.meta)}</small></button>`).join('') || (q ? `<p>${T('Ingen treff. Er anlegget nytt, så skann det fra feltet øverst til venstre i NABE.', 'No match. A new site is scanned from the field at the top left of NABE.')}</p>` : ''); merk();
    };
    const ta = (t) => { f.value = ''; vis(); f.blur(); if (KT.visning === 'status') bytt('gate'); velg(t.v); };
    f.addEventListener('input', vis); f.addEventListener('focus', () => { if (f.value) vis(); }); f.addEventListener('blur', () => setTimeout(() => { l.hidden = true; }, 160));
    f.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); paaNr = Math.max(0, Math.min(Math.min(7, treffene.length - 1), paaNr + (e.key === 'ArrowDown' ? 1 : -1))); merk(); }
      else if (e.key === 'Enter' && treffene[paaNr]) { e.preventDefault(); ta(treffene[paaNr]); }
      else if (e.key === 'Escape' && f.value) { e.preventDefault(); e.stopPropagation(); f.value = ''; vis(); }
    });
    l.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-v]'); if (b) { e.preventDefault(); ta({v: b.dataset.v}); } });
  }

  function bytt(v) {
    KT.visning = v;                                  // for as long as it is open: it is the street that opens the next time
    lag.querySelectorAll('.tp-topp .tp-visning button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tp === 'v-' + v))); tegn();
  }
  async function kopi(t) { try { await navigator.clipboard.writeText(t); toast(T('Kopiert', 'Copied')); } catch { toast(t); } }

  lag.addEventListener('click', async (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lukkVei(); return; }
    const n = e.target.closest('[data-tp]');
    if (!n) return;
    const t = n.dataset.tp, G = window.nabeGata;
    if (t === 'v-gate' || t === 'v-status') bytt(t.slice(2));
    else if (t === 'gata') { if (KT.valgt) velg(''); G.tilpass(); }
    else if (t === 'lukk-d') velg('');
    else if (t === 'hus' || t === 'sted') { if (KT.visning === 'status') bytt('gate'); velg('s:' + n.dataset.key); }
    else if (t === 'problem') { const v = n.dataset.v; if (KT.visning === 'status') bytt('gate'); if (v.length > 2) velg(v); }
    else if (t === 't-spill') spill(); else if (t === 't-naa') { stopp(); tidTil(null); }
    else if (t === 't-60' || t === 't-1440') { stopp(); KT.spenn = +t.slice(2); KT.tid = null; KT.hist = null; lag.querySelectorAll('.tp-tid .tp-visning button').forEach((b) => b.setAttribute('aria-pressed', String(b === n))); tegn(); hentHistorie(); }
    else if (t === 'z-pluss') G.zoom(1.5); else if (t === 'z-minus') G.zoom(1 / 1.5); else if (t === 'z-fit') G.tilpass();
    else if (t === 'ruter') velg('r:' + n.dataset.ruter, true);
    else if (t === 'anleggsside') { lukk(); window.nabeHjem.tilSted(n.dataset.key.split(' ')[0]); }
    else if (t === 'skann') leggTil(n.dataset.key, n.dataset.modus);
    else if (t === 'fjern') { const omr = n.dataset.key.split(' '), l = S.devices.filter(d => omr.includes(d._range)); velg(''); fjernEnheter(l, T(`Anlegget er lukket, ${l.length} ${l.length === 1 ? 'enhet' : 'enheter'}`, `The plant is closed, ${l.length} ${l.length === 1 ? 'device' : 'devices'}`), () => { if (!lag.hidden) tegn(); }); }
    else if (t === 'aapne-e') aapneEnhet(n.dataset.adr);
    else if (t === 'les-e') { delete S.cache[n.dataset.adr]; lukk(); selectDevice(n.dataset.adr, {force: true}); }
    else if (t === 'web-e') {
      const d = S.devices.find(x => x.address === n.dataset.adr);
      if (!d) return;
      const r = await api('/api/webside', {address: webAdr(d)});
      if (r.status === 'done') toast(T(`Åpner ${r.url}`, `Opening ${r.url}`)); else toast(r.error || T('Fant ingen webside', 'Found no web page'), true);
    } else if (t === 'kopi-e') kopi(n.dataset.adr);
    else if (t === 'bruk-k') { await connectTo(n.dataset.cidr, {quiet: true}); await refreshStatus(); await hent(); tegn(); detalj(); }
  });
  // Back the way you came in: the window, the house, the street, out.
  document.addEventListener('keydown', (e) => {
    if (lag.hidden) return;
    const skriver = /INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || ''), G = window.nabeGata;
    if (e.key === 'Escape') {
      if (skriver && e.target.value) return;
      e.stopPropagation(); e.preventDefault();
      stopp();                                                               // the time stays turned back, for the plant behind the map stands there too
      if (KT.valgt.startsWith('e:')) { const h = KT.data.hus.find((x) => x.enheter.some((y) => y.id === KT.valgt.slice(2))); velg(h ? 's:' + h.key : ''); } else if (KT.valgt) velg(''); else lukkVei();
      return;
    }
    if (skriver || KT.visning !== 'gate' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') G.zoom(1.5); else if (e.key === '-') G.zoom(1 / 1.5); else if (e.key === '0') G.tilpass();
    else if (e.key === 'Enter' && KT.valgt.startsWith('e:') && !(e.target && e.target.closest && e.target.closest('button'))) aapneEnhet(KT.valgt.slice(2));
    else if (e.key === '/' ) $('tpSok').focus();
    else if (!/^Arrow/.test(e.key) || !G.tast(e.key)) return;
    e.preventDefault(); e.stopPropagation();
  }, true);

  // The adapters are asked for while nobody is waiting, so the street is whole the first time it is opened as well.
  etter('renderDevices', () => { if (!KT.kort.length && !KT.spurt && S.devices.length) { KT.spurt = true; setTimeout(() => { if (lag.hidden) hent(); }, 1500); } });

  window.aapneKart = async () => {
    KT.valgt = ''; KT.sy.t = -1e9; KT.seq = 0; KT.sist = 0; if (lag.hidden) { KT.visning = 'gate'; KT.alleKort = false; }
    // What is known already is on the screen at once; the rest of the street comes when the server has answered.
    const kjent = KT.anlegg.length || S.devices.length, V = window.nabeVei, vei = lag.hidden && S.devices.length && KT.visning === 'gate', fra = vei && V.nabe($('brandMark'));
    const vis = () => { lag.hidden = false; skjelett(); if (kjent) tegn({rett: vei}); if (vei) { window.nabeGata.tegnNaa(); V.hopp(fra, window.nabeGata.fig); } };
    if (vei) await new Promise((klar) => { if (fra) fra.s.style.opacity = '0'; lag.classList.add('gjennom'); V.ut(() => { try { vis(); } finally { klar(); } }, doren, {hel: true}).then(() => lag.classList.remove('gjennom')); });
    else vis();
    await hent();
    if (lag.hidden) return;
    if (!KT.data || !KT.data.hus.length || (!KT.sett && !vei)) window.nabeGata.paaNytt();
    tegn({folg: vei}); KT.sett = true;
    $('tpGate').focus({preventScroll: true});
    KT.tid = null; if (window.nabeTid && window.nabeTid.t !== null && Date.now() / 1000 - window.nabeTid.t > 3500) KT.spenn = 1440;
    hentHistorie(); clearInterval(KT.histT); KT.histT = setInterval(() => { if (!lag.hidden && !document.hidden) hentHistorie(); }, 20000);
    // The routers are asked for once, the first time the picture is opened, unless a scan has already done it
    if (!S.rutere && S.connected && S.devices.length && typeof visRutere === 'function') visRutere().then(() => { if (!lag.hidden) { tegn(); detalj(); } });
    clearInterval(KT.timer);
    KT.timer = setInterval(tikk, document.body.classList.contains('skanner') ? 500 : 2000);
  };
  /* A site name typed in the scan field stands for its ranges: "Nordbygget" becomes 10.20.30.0/24. Whole names, or the start of
     one when only one site starts that way. Anything that looks like an address is left alone. */
  let NAVN = [];
  async function lastNavn() {
    try {
      const a = (await (await fetch('/api/anlegg', {cache: 'no-store'})).json()).anlegg || [];
      NAVN = a.filter(x => x.navn).map(x => ({navn: x.navn, key: x.key}));
      const dl = $('kjenteOmrader');
      if (dl) for (const n of NAVN) if (![...dl.options].some(o => o.value === n.navn)) { const o = document.createElement('option'); o.value = n.navn; dl.append(o); }
    } catch {}
  }
  window.nabeNavnTilOmraade = function (tekst) {
    if (!NAVN.length) return {tekst, byttet: []};
    const byttet = [];
    const ut = String(tekst || '').split(/[,;]/).map(del => {
      const t = del.trim(), lav = t.toLowerCase();
      if (!t || /^[\d.\/:\- ]+$/.test(t) || t.length < 3) return t;
      let treff = NAVN.filter(n => n.navn.toLowerCase() === lav);
      if (!treff.length) treff = NAVN.filter(n => n.navn.toLowerCase().startsWith(lav));
      if (treff.length !== 1) return t;
      byttet.push(`${treff[0].navn} → ${treff[0].key.split(' ').join(', ')}`);
      return treff[0].key.split(' ').join(', ');
    }).filter(Boolean).join(', ');
    return {tekst: ut, byttet};
  };
  setTimeout(lastNavn, 2500);
  // The language was switched while the page is open: build it again in the new language
  window.nabeKartSprak = () => { if (!lag.hidden) { const v = KT.valgt; skjelett(); tegn(); if (v) velg(v); } };
  if (window.nabeKontakt) window.nabeKontakt.lytt(() => { if (!lag.hidden && KT.tid === null && KT.data) { tegn(); detalj(); } });
  window.nabeKart = {aapent: () => !lag.hidden, visProblem: (x) => { if (!x) return; velg(x.hva === 'enhet' ? 'e:' + x.id : x.hva === 'kort' ? 'k:' + x.id : 's:' + (husFor(x.gruppe || x.id) || '')); }, finn, hent, gateData, tilstandNaa: KT, steder, ip0, leggTil, lastNavn, sted, levAv, protAv, tilstand, slag, kortListe: () => KT.kort, STAT_TXT, ruterData};
  if ($('kartBtn')) $('kartBtn').onclick = () => { closeMenus(); window.aapneKart(); };
})();
