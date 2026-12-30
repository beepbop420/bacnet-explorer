/* NABE - the meters, and the devices that are nothing NABE draws.

   A plant has more in it than units, circuits and rooms. An energy meter is a cluster of points that belong together, whichever bus
   it is on: what it has counted, what goes through it now, how much flows and how warm it is on the way in and out. Here they are
   gathered to one, and shown as what they are, with a counter that turns. Between two readings the counter goes on at the rate the
   meter says it goes at, and is put right at the next one.

   A device that has none of this (a small controller on Modbus, a gateway nobody has named the points of) still has something to
   say. It gets a card with the values that tell the most. */
'use strict';

(function maaler() {
  /* ------------------------------------------------------------ gathering */
  const TAGG = /^(.*?)[._\-/ ]?\b((?:OE|OF|EM|XP|KM|VM)\d+[A-Z]?|energi ?m[aå]ler\w*|varmem[aå]ler\w*|str[oø]mm[aå]ler\w*|vannm[aå]ler\w*)(?:kwh)?[._\-/](?:data[._])?(.+)$/i;
  const ROLLE = [['effekt', /^(power|effekt|sumwatt|kw|aktiveffekt|p_?tot\w*)$/i], ['energi', /^(energy|energi|kwhtot|kwh|mwh|total|totenergi)$/i], ['flow', /^(flow|mengde|gjennomstr\w*|vannmengde)$/i], ['volum', /^(volume?|m3)$/i], ['tur', /^(turtemp\w*|tempf|tur|t1)$/i], ['retur', /^(returtemp\w*|tempr|retur|t2)$/i], ['dt', /^(difftemp\w*|dt|deltat\w*)$/i],
    ['dag', /^aktdag$/i], ['uke', /^aktuke$/i], ['mnd', /^aktmnd$/i], ['forUke', /^foruke$/i], ['forMnd', /^formnd$/i], ['volt', /^(volt|spenning)\w*(\.\w+)?$/i], ['amp', /^(amp\w*|l\d\.a|str[oø]m\w*)$/i], ['cos', /^cosphi(sum)?$/i], ['hz', /^hz$/i], ['feil', /^(feil|err|error|komfeil)\w*$/i]];
  /* The other way round: what is read comes first and which meter it is last, «avEnergyHeat01», or the name says nothing and it is the
     description that does, «Målerstand måler 1». */
  const BAK = /^(?:.*[._])?(?:av|ai|al|r|real)?_?(energy|energi|power|effekt|volume?|flow|mengde|f(?:low)?_?temp|turtemp|r(?:eturn)?_?temp|returtemp|d(?:iff|elta)?_?temp|error|feil[a-zæøå]*)_?(?:heat|cool(?:ing)?|el|water|gas|varme|kj[oø]ling|vann)?_?0*(\d{1,3})$/i;
  const SIST = /^(.+?)\s+((?:energi|varme|kj[oø]le|str[oø]m|vann)?m[aå]ler)\s+0*(\d{1,3})$/i;
  const HVA = [['tur', /^(f(low)?[_ ]?temp\w*|tur\w*)/i], ['retur', /^(r(eturn)?[_ ]?temp\w*|retur\w*|return\w*)/i], ['dt', /^(d(iff|elta)?[_ ]?temp\w*|delta\b|diff\w*)/i], ['energi', /^(energy|energi\w*|m[aå]lerstand|teller\w*)/i], ['effekt', /^(power|((aktuell|øyeblikks) ?)?effekt)$/i], ['volum', /^volum/i], ['flow', /^(flow|mengde|vannmengde|gjennomstr\w*)$/i], ['feil', /^(error|feil\w*)/i]];
  function omvendt(p) {
    const b = SIST.exec(String(p.description || '').trim()), n = BAK.exec(p.name || ''), hva = b ? b[1] : n ? n[1] : ''; if (!hva) return null;
    const r = HVA.find(([, re]) => re.test(hva)); return r ? {rolle: r[0], nr: b ? b[3] : n[2], slag: /cool|kj[oø]l/i.test(`${p.name} ${b ? b[2] : ''}`) ? 'kjol' : /heat|varme/i.test(`${p.name} ${b ? b[2] : ''}`) ? 'varme' : /str[oø]m/i.test(b ? b[2] : '') ? 'el' : /vann|water/i.test(`${p.name} ${b ? b[2] : ''}`) ? 'vann' : ''} : null;
  }
  /* «Energimåler - Aktiv effekt»: where the tail of the tag is only a number (OE001_MV2) it is the description that says which of its values it is. */
  const ETTER = /(?:energi|varme|kj[oø]le|str[oø]m|vann)?m[aå]ler\w*\s*[-:,]\s*(.+)$/i;
  const VERDIORD = [['tur', /^(turtemp|tur\b|flow temp|supply temp)/i], ['retur', /^(returtemp|retur\b|return temp)/i], ['dt', /^(temp\w*\s*(diff|forskj)|delta|diff)/i], ['energi', /^(total\w*\s+)?(energi|energy|varmemengde|m[aå]lerstand)/i], ['effekt', /^((aktiv|aktuell|[oø]yeblikks|active|current)\w*\s+)?(effekt|power)/i],
    ['volum', /^(total\w*\s+)?volum/i], ['flow', /^(gjennomstr[oø]mning|vannmengde|mengde|flow)/i], ['feil', /^(feil|error|fault)/i]];
  const iOrd = (p) => { const m = ETTER.exec(String(p.description || '')); return m ? VERDIORD.find(([, re]) => re.test(m[1].trim())) || null : null; };
  /* In the buildings of the state the seven values of a meter have numbers and no names, 100501_3200_001_04_OEA01_MV1, and what is read on the
     flow and on the return stands under those pipes: 04, 05, and 00 for the rest. RFB is the meter for the water that is filled on. */
  const PA = /(?:^|[\s.\/])\d{6}[._](\d{4})[._](\d{3})[._](?:\d\d[._])?((?:OE|RF)[A-Z]\d\d)[._](.+)$/;
  const PA_OE = {mv1: 'energi', mv2: 'effekt', mv3: 'volum', mv4: 'flow', mv5: 'tur', mv6: 'retur', mv7: 'dt', kwh: 'energi', kwh_el: 'energi', w: 'effekt', l1l2: 'volt', a1: 'amp', a2: 'amp', a3: 'amp', a: 'feil', al: 'feil'};
  const PA_RF = {mv: 'volum', total: 'volum', mv_ed: 'dag', aktdag: 'dag', mv_eu: 'uke', aktuke: 'uke', mv_efu: 'forUke', foruke: 'forUke', mv_em: 'mnd', aktmnd: 'mnd', mv_efm: 'forMnd', formnd: 'forMnd', flow: 'flow', err: 'feil', al: 'feil', a: 'feil'};
  function statens(p) {
    const m = PA.exec(p.name || ''); if (!m || (m[3][0] === 'R' && !m[3].startsWith('RFB'))) return null;
    const rolle = (m[3][0] === 'O' ? PA_OE : PA_RF)[m[4].toLowerCase().replace(/^vannforbruk[._]/, '')], sys = `${/[01]$/.test(m[1]) ? m[1].slice(0, 3) : m[1]}.${m[2]}`;
    return {rolle: rolle || '', id: `${sys} ${m[3]}`, sys, tag: `${m[1]}_${m[2]} ${m[3]}`, vann: m[3][0] === 'R'};
  }
  const MBUS = {energi: 'energi', effekt: 'effekt', mengde: 'flow', volum: 'volum', tur: 'tur', retur: 'retur', dt: 'dt', spenning: 'volt', strom: 'amp', frekvens: 'hz'};
  const FAKTOR = {W: .001, kW: 1, MW: 1000, 'BTU/h': 2.93071e-4, 'kBTU/h': .293071, ton: 3.51685, J: 2.77778e-7, kJ: 2.77778e-4, MJ: .277778, GJ: 277.778, Wh: .001, kWh: 1, MWh: 1000, BTU: 2.93071e-4, kBTU: .293071, 'ton h': 3.51685,
    'l/s': 3.6, 'l/min': .06, 'l/h': .001, 'm³/s': 3600, 'm3/s': 3600, gpm: .227125, cfm: 1.69901, l: .001, gal: .00378541, 'ft³': .0283168};
  const paa = (p) => p.value === 'active' || p.value === true || p.value === 1;
  const lest = new WeakMap();

  /* An energy valve from Belimo is a valve and a meter in one, and says nowhere in words that it is. It counts heat and cold each for itself: a coil
     that is used for both has two counters, and one that has counted a little the wrong way while it stood still has one. The sensor in the
     valve can sit on the flow or on the return, so it is the heat that tells which is which. */
  function belimo(d, pts) {
    const p = Object.fromEntries(pts.map((x) => [x.name, x])), v = (n) => tallAv(p[n]) || 0, varme = v('HeatingEnergy_UnitSel'), kjol = v('CoolingEnergy_UnitSel');
    const naa = v('CoolingPower_UnitSel') > 0 || (!v('HeatingPower_UnitSel') && kjol > varme) ? 'kjol' : 'varme', t = [p.T1_UnitSel, p.T2_UnitSel].filter((x) => x && typeof x.value === 'number' && x.value > -50).sort((a, b) => (naa === 'varme' ? b.value - a.value : a.value - b.value));
    const l = [['varme', 'Heating', varme, kjol], ['kjol', 'Cooling', kjol, varme]].filter(([slag, , e, andre]) => slag === naa || e > andre / 10).sort((a) => (a[0] === naa ? -1 : 1));
    // Fully open and still thirsty: there is nothing wrong with the valve, and it is worth knowing
    const si = () => { const flow = v('AbsFlow_UnitSel'), vil = v('SpAbsFlow_UnitSel'), n = Math.round(flow / vil * 100); return p.SummaryStatus && p.SummaryStatus.value === 3 ? T('melder feil', 'reports a fault') : v('RelPos') >= 95 && vil > 0 && n < 70 ? T(`helt åpen, og får ${n} % av vannet den vil ha`, `fully open, and gets ${n} % of the water it wants`) : ''; };
    return l.map(([slag, hva], i) => ({key: `${d.address}|${l.length > 1 ? hva : ''}`, ip: d.address, tag: hva, id: navnPaaEnhet(d), navn: '', er: slag, fjes: !i, r: {effekt: p[hva + 'Power_UnitSel'], energi: p[hva + 'Energy_UnitSel'], ...(i ? {} : {flow: p.AbsFlow_UnitSel, volum: p.Volume_UnitSel, tur: t[0], retur: t[1]})},
      get merknad() { return i ? '' : si(); }}));
  }

  function avEnhet(d) {
    const pts = S.cache[d.address]; if (!pts || !pts.length) return [];
    const h = lest.get(pts); if (h) return h;
    const ut = new Map();
    if (d.protocol === 'mbus') {
      const m = {key: `${d.address}|`, ip: d.address, tag: '', id: d.serienummer || d.object_name, navn: d.model_name || '', medium: d.medium, r: {}};
      for (const p of pts) { const s = p.mbus || {}; if (s.slag === 'status') { if (p.value === 'active') m.merknad = p.name; continue; } const k = MBUS[s.slag]; if (!k || s.lager || s.art || s.tariff || m.r[k]) { if (k && (s.lager === 1) && !s.art && k === 'energi') m.r.lagret = p; continue; } m.r[k] = p; }
      if (Object.keys(m.r).length) ut.set('', m);
      m.fjes = true;
    } else if (window.nabeTolk.fabrikkAv(pts) === 'belimo') {
      for (const m of belimo(d, pts)) ut.set(m.key, m);
    } else {
      for (const p of pts) {
        const s = statens(p);
        if (s) {
          if (!s.rolle) continue; const m = ut.get(s.id) || {key: `${d.address}|${s.id}`, ip: d.address, tag: s.tag, sys: s.sys, id: s.id, navn: '', r: {}, ...(s.vann ? {er: 'vann'} : {})};
          if (!m.r[s.rolle]) m.r[s.rolle] = p; else if (s.rolle === 'amp') (m.amper = m.amper || [m.r.amp]).push(p);
          const nv = /m[aå]ler\s+(.+?)\s*[-,:]\s/i.exec(p.description || ''); if (nv && !m.navn) m.navn = nv[1];
          ut.set(s.id, m); continue;
        }
        const x = TAGG.exec(p.name || ''), rolle = x && (ROLLE.find(([, re]) => re.test(x[3])) || iOrd(p));
        if (!rolle) {
          const o = omvendt(p); if (!o) continue; const tag = `${T('Måler', 'Meter')} ${o.nr}`, m = ut.get(tag) || {key: `${d.address}|${tag}`, ip: d.address, tag: /m[aå]ler\s+\d/i.test(p.description || '') ? (p.description.match(/m[aå]ler\s+\d+$/i) || [''])[0] : '', id: tag, navn: '', r: {}, bak: true};
          if (!m.r[o.rolle]) m.r[o.rolle] = p; if (o.slag) m.er = o.slag; ut.set(tag, m); continue;
        }
        const tag = [x[1].replace(/[._\-/ ]+$/, ''), x[2].toUpperCase()].filter(Boolean).join(' '), m = ut.get(tag) || {key: `${d.address}|${tag}`, ip: d.address, tag: `${x[1]}${x[2]}`, sys: x[1], id: tag, navn: '', r: {}};
        if (!m.r[rolle[0]]) m.r[rolle[0]] = p; else if (rolle[0] === 'volt' || rolle[0] === 'amp') (m[rolle[0] + 'er'] = m[rolle[0] + 'er'] || [m.r[rolle[0]]]).push(p);
        const nv = /^(?:energi|varme|kj[oø]le|str[oø]m|vann)?m[aå]ler\s+(.+?)\s+-\s/i.exec(p.description || ''); if (nv) m.navn = nv[1];
        ut.set(tag, m);
      }
    }
    // One point is not a meter. It has to have counted something, or say what goes through it.
    const l = [...ut.values()].filter((m) => (m.r.energi || m.r.volum || (m.r.effekt && !m.bak)) && Object.keys(m.r).length > 1);
    for (const m of l) m.slag = slagAv(m); lest.set(pts, l); return l;
  }
  function slagAv(m) {
    if (m.er) return m.er;
    if (m.medium !== undefined) return [2].includes(m.medium) ? 'el' : [10, 11].includes(m.medium) ? 'kjol' : [6, 7, 21, 22, 23].includes(m.medium) ? 'vann' : 'varme';
    if (m.r.volt || m.r.amp || m.r.cos || /^(XP|EM)/i.test(m.id.split(' ').pop()) || /\b4[36]\d\b/.test(m.sys || '')) return 'el';
    if (/\b3[57]\d\b/.test(m.sys || '') || /kj[oø]l/i.test(m.navn)) return 'kjol';
    return m.r.energi || m.r.effekt ? 'varme' : 'vann';
  }
  const tallAv = (p, naken) => { if (!p || typeof p.value !== 'number' || p.unread) return null; const u = p.unit_symbol || ''; return p.value * (FAKTOR[u] || (!u && naken) || 1); };
  /* One meter as numbers in the units it is read in: kW, kWh, m³, m³/h, °C. */
  function lesAv(m) {
    const r = m.r, watt = r.effekt && (/watt/i.test(r.effekt.name || '') || (/[._]W$/.test(r.effekt.name || '') && r.effekt.value >= 100)) ? .001 : 1, o = {effekt: tallAv(r.effekt, watt), energi: tallAv(r.energi), volum: tallAv(r.volum), flow: r.flow && r.flow.value < 0 ? null : tallAv(r.flow), tur: tallAv(r.tur), retur: tallAv(r.retur), dag: tallAv(r.dag), uke: tallAv(r.uke), mnd: tallAv(r.mnd), forMnd: tallAv(r.forMnd), hz: tallAv(r.hz), cos: tallAv(r.cos)};
    o.amp = (m.amper || (r.amp ? [r.amp] : [])).map((p) => tallAv(p)).filter((v) => v !== null); o.volt = tallAv(r.volt); o.feil = !!r.feil && paa(r.feil); return o;
  }
  // Which meter a point belongs to when that is only said last in its name or its description.
  const nummer = (p) => { const o = omvendt(p); return o && o.nr ? o.nr : ''; };
  const maalere = (ips) => S.devices.filter((d) => (!ips || ips.has(d.address)) && !erTvilling(d)).flatMap(avEnhet);

  /* ------------------------------------------------------------ the counter */
  const ML = perAdr(new Map());                       // key -> {v, kw, t}: what was counted, at what rate it goes on, and when that was
  function telle(m, o) { const v = o.energi !== null ? o.energi : o.volum, g = ML.get(m.key); const kw = o.energi !== null ? o.effekt : o.flow; if (v === null) return null; if (!g || g.v !== v) ML.set(m.key, {v, kw: kw || 0, t: performance.now()}); else g.kw = kw || 0; return o.energi !== null ? 'kWh' : 'm³'; }
  function verk(m, o, stor) {
    const u = telle(m, o); if (!u) return ''; const v = ML.get(m.key).v, n = Math.max(5, String(Math.floor(Math.max(0, v))).length);
    return `<span class="ml-verk${stor ? ' stor' : ''}" role="img" aria-label="${esc(`${visTall(v, 1)} ${u}`)}"><span class="ml-cifre" data-levende="verk-${esc(m.key)}-${n}" data-ml="${esc(m.key)}">${Array.from({length: n + 1}, (_, i) => `${i && (n - i) % 3 === 0 && i < n ? '<s></s>' : ''}<i class="${i === n ? 'des' : ''}" style="--d:0"></i>`).join('')}</span><small>${u}</small></span>`;
  }
  /* The digits are put where the count is now. A nine goes on up to nought, it does not run back. */
  function snurr() {
    if (document.hidden) return;
    for (const rot of document.querySelectorAll('.ml-cifre')) {
      const g = ML.get(rot.dataset.ml); if (!g) continue; const v = Math.max(0, g.v + (iFortid() ? 0 : Math.min(120, (performance.now() - g.t) / 1000)) * g.kw / 3600), c = [...rot.querySelectorAll('i')], s = String(Math.floor(v * 10 + 1e-6)).padStart(c.length, '0').slice(-c.length); let ledende = true;
      c.forEach((e, i) => {
        const n = +s[i], f = e._d === undefined ? 0 : e._d; if (n || i >= c.length - 2) ledende = false; e.classList.toggle('null', ledende); if (e._d === n) return; e._d = n;
        if (f === 9 && n === 0) { e.style.setProperty('--d', 10); setTimeout(() => { if (e._d !== 0) return; e.classList.add('hopp'); e.style.setProperty('--d', 0); void e.offsetWidth; e.classList.remove('hopp'); }, 700); } else e.style.setProperty('--d', n);
      });
    }
  }
  setInterval(snurr, 1000);
  const etterTegning = () => requestAnimationFrame(() => requestAnimationFrame(snurr));

  /* ------------------------------------------------------------ on the page of the plant */
  const NAVN = {varme: () => T('Varme', 'Heat'), kjol: () => T('Kjøling', 'Cooling'), el: () => T('Strøm', 'Electricity'), vann: () => T('Vann', 'Water')};
  // The disc in the old meters turned as fast as the power went. This one does the same.
  function skive(o, stille) { const p = Math.max(o.effekt || 0, (o.flow || 0) * 10), s = stille || p <= 0 ? 0 : Math.max(.9, 9 / (.4 + Math.log10(1 + p) * 1.6)); return `<span class="ml-skive${s ? ' gaar' : ''}"${s ? ` style="--tid:${s.toFixed(1)}s"` : ''} aria-hidden="true"><svg viewBox="0 0 22 22"><circle cx="11" cy="11" r="8.600"/><path d="M11 2.400v4.200M11 11l0 0"/><circle cx="11" cy="11" r="1.600" class="nav"/></svg></span>`; }
  const f = (v, u, d) => (v === null || v === undefined ? '' : `${esc(visTall(v, d ?? (Math.abs(v) >= 100 ? 0 : 1)))} ${u}`);
  // A main can have a meter of each kind; the number of its system alone does not tell which this is.
  function navnFor(m, systemer) { if (m.navn) return m.navn; const s = systemer && systemer.find((k) => k.ip === m.ip && k.nr && m.sys && m.sys.includes(k.nr) && k.hoved); return s && s.navn ? s.navn : NAVN[m.slag](); }
  const temp = (o) => (o.retur === null && o.tur !== null ? `<span class="ml-ror"><b${window.nabeBygget ? ` style="--f:${window.nabeBygget.farge(o.tur)}"` : ''}>${f(o.tur, '°', 1).replace(' ', '')}</b></span>` : o.tur !== null || o.retur !== null ? `<span class="ml-ror"><b${window.nabeBygget && o.tur !== null ? ` style="--f:${window.nabeBygget.farge(o.tur)}"` : ''}>${f(o.tur, '°', 1).replace(' ', '')}</b><svg viewBox="0 0 34 8" aria-hidden="true"><path d="M1 4h30M27.500 1l3.500 3-3.500 3"/></svg><b${window.nabeBygget && o.retur !== null ? ` style="--f:${window.nabeBygget.farge(o.retur)}"` : ''}>${f(o.retur, '°', 1).replace(' ', '')}</b></span>` : '');
  function linje(o, slag) { const u = slag === 'vann' ? 'm³' : 'kWh'; return [slag !== 'el' && o.flow !== null ? f(o.flow, 'm³/h', 2) : '', o.amp.length ? `${o.amp.map((a) => visTall(a, a >= 100 ? 0 : 1)).join(', ')} A` : '', o.volt !== null && slag === 'el' ? f(o.volt, 'V', 0) : '', o.dag !== null && o.dag >= 0 ? `${T('i dag', 'today')} ${f(o.dag, u)}` : '', o.mnd !== null && o.mnd >= 0 ? `${T('denne måneden', 'this month')} ${f(o.mnd, u)}` : ''].filter(Boolean); }
  const borte = (ip) => !!window.nabeKontakt && window.nabeKontakt.borte(ip);
  function kort(m, sys, i) {
    const o = lesAv(m), st = borte(m.ip), naa = o.effekt !== null ? [visTall(o.effekt, o.effekt >= 100 ? 0 : 1), 'kW'] : o.flow !== null ? [visTall(o.flow, 2), 'm³/h'] : null, l = linje(o, m.slag).filter((x) => !naa || !x.startsWith(`${naa[0]} ${naa[1]}`));
    return `<button type="button" class="hj-kort ml-kort s-${m.slag}${st ? ' stille' : ''}" style="--i:${Math.min(i, 12)}" data-maaler="${esc(m.key)}"><span class="hj-topp">${skive(o, st)}<b>${esc(m.id)}</b></span><span class="hj-navn">${esc(navnFor(m, sys))}</span>${naa ? `<span class="ml-naa"><b>${esc(naa[0])}</b><small>${naa[1]}</small></span>` : ''}${verk(m, o)}${temp(o)}${l.length ? `<span class="ml-linje">${l.map((x) => `<span>${x}</span>`).join('')}</span>` : ''}${o.feil || m.merknad ? `<span class="hj-funn">${esc(m.merknad || T('måleren melder feil', 'the meter reports a fault'))}</span>` : ''}</button>`;
  }
  function rad(m, sys) {
    const o = lesAv(m), st = borte(m.ip), l = linje(o, m.slag).filter((x) => o.effekt !== null || !x.includes('m³/h'));
    return `<button type="button" class="hj-rad ml-rad${st ? ' stille' : ''}" data-maaler="${esc(m.key)}">${skive(o, st)}<span class="hj-r-hvem"><b class="hj-r-id">${esc(m.id)}</b><span class="hj-r-navn">${esc(navnFor(m, sys))}</span></span><span class="ml-naa"><b>${o.effekt !== null ? esc(visTall(o.effekt, o.effekt >= 100 ? 0 : 1)) : o.flow !== null ? esc(visTall(o.flow, 2)) : ''}</b><small>${o.effekt !== null ? 'kW' : o.flow !== null ? 'm³/h' : ''}</small></span>${verk(m, o) || '<span></span>'}${temp(o) || '<span></span>'}<span class="ml-linje">${(m.merknad || o.feil ? [`<em>${esc(m.merknad || T('melder feil', 'reports a fault'))}</em>`] : []).concat(l.slice(0, 2)).map((x) => `<span>${x}</span>`).join('')}</span></button>`;
  }
  const RANG = {varme: 0, kjol: 1, el: 2, vann: 3};
  function gruppe(ips, systemer, lukket, visning) {
    const l = maalere(ips); if (!l.length) return ''; l.sort((a, b) => RANG[a.slag] - RANG[b.slag] || NORSK.compare(a.id, b.id) || NORSK.compare(a.ip, b.ip)); etterTegning();
    const liste = visning === 'liste' || l.length > 24;
    return `<div class="hj-gruppe${lukket ? ' lukket' : ''}"><div class="hj-ghode"><button type="button" class="hj-gt" data-grupper="maaler" aria-expanded="${!lukket}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3"/></svg><span>${T('Målere', 'Meters')}</span><small>${l.length}</small></button></div>${lukket ? '' : liste ? `<div class="hj-liste">${l.map((m) => rad(m, systemer)).join('')}</div>` : `<div class="ov-gitter hj-gitter">${l.map((m, i) => kort(m, systemer, i)).join('')}</div>`}</div>`;
  }

  /* ------------------------------------------------------------ the rest */
  const VEKT = [[/romtemp|temperatur|\btemp\b/i, 30], [/p[aå]drag|output|ventil|valve/i, 22], [/settpunkt|setpoint|b[oø]rverdi/i, 18], [/trykk|pressure/i, 22], [/niv[aå]|level/i, 22], [/effekt|power/i, 24], [/co2|fukt|humid/i, 20], [/luftmengde|flow|mengde/i, 20], [/drift|status|running/i, 14]];
  // Which points a device is known by is a matter of what they are called, so it is found once and looked up after that.
  const VALGT = new WeakMap();
  function verdier(pts, n = 4) {
    const h = VALGT.get(pts), naa = performance.now(); if (h && h.n === n && naa < h.til) return h.l;
    const l = velgUt(pts, n); VALGT.set(pts, {n, l, til: naa + 30000}); return l;
  }
  function velgUt(pts, n) {
    const l = [];
    for (const p of pts) {
      if (p.unread || p.value === null || p.value === undefined || p.value === '' || Math.abs(p.value) > 1e13) continue; const t = `${p.name || ''} ${p.description || ''}`, num = typeof p.value === 'number';
      let s = num ? (p.unit_symbol ? 26 : 2) : p.type && p.type.startsWith('binary') ? 6 : -20; for (const [re, w] of VEKT) if (re.test(t)) { s += w; break; }
      if (/alarm|grense|limit|min|maks|max|delay|forsink|pid|k_?p\b/i.test(t)) s -= 26; l.push([s, p]);
    }
    const sett = new Set(); return l.sort((a, b) => b[0] - a[0]).filter(([s, p]) => { const k = (p.description || p.name || p.objid).toLowerCase(); if (s < 6 || sett.has(k)) return false; sett.add(k); return true; }).slice(0, n).map(([, p]) => p);
  }
  function andre(ips, dekket, lukket) {
    const l = S.devices.filter((d) => (!ips || ips.has(d.address)) && (S.cache[d.address] || []).length && !dekket.has(d.address) && !erTvilling(d)); if (!l.length) return '';
    return `<div class="hj-gruppe${lukket ? ' lukket' : ''}"><div class="hj-ghode"><button type="button" class="hj-gt" data-grupper="andre" aria-expanded="${!lukket}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3"/></svg><span>${T('Andre enheter', 'Other devices')}</span><small>${l.length}</small></button></div>${lukket ? '' : `<div class="ov-gitter hj-gitter">${l.map((d, i) => {
      const pts = S.cache[d.address], KL = window.nabeKlemmer, skinne = KL && KL.er(pts), R = window.nabeRegister, raa = R ? pts.filter((p) => R.raa(p) || R.raaKnx(p)) : [], v = skinne || raa.length > pts.length / 2 ? [] : verdier(pts), v0 = v[0] && typeof v[0].value === 'number' ? v[0] : null, g = gruppeFor(d);
      const hva = raa.length > pts.length / 2 ? (d.protocol === 'knx' ? T(`${pts.length} adresser hørt på bussen, ingen har navn ennå. Importer ETS-lista, eller gi dem navn selv.`, `${pts.length} addresses heard on the bus, none has a name yet. Import the ETS list, or name them yourself.`) : T(`${pts.length} registre svarer, ingen har navn ennå. NABE har forslag til hva de kan være.`, `${pts.length} registers answer, none has a name yet. NABE has ideas about what they may be.`)) : '';
      return `<button type="button" class="hj-kort an-kort${borte(d.address) ? ' stille' : ''}" style="--i:${Math.min(i, 12)}" data-enhet="${esc(d.address)}"><span class="hj-topp"><b>${esc(navnPaaEnhet(d))}</b></span><span class="hj-navn">${esc([g.label, skinne ? '' : `${pts.length} ${pts.length === 1 ? T('punkt', 'point') : T('punkter', 'points')}`].filter(Boolean).join(', '))}</span>${skinne ? `${KL.har(pts) ? KL.mini(pts) : ''}<span class="an-hva">${esc(KL.linje(pts))}</span>${KL.galt(pts).slice(0, 2).map((p) => `<span class="an-galt"><i class="bjelle" aria-hidden="true"></i>${esc(KL.sier(p))}</span>`).join('')}` : ''}${v0 ? `<span class="hj-hoved"><i>${esc(v0.description || v0.name || v0.objid)}</i><b class="hj-tall">${esc(visTall(v0.value, 1))}<small>${esc(v0.unit_symbol || '')}</small></b></span>` : ''}${v.slice(v0 ? 1 : 0).map((p) => `<span class="ov-rad"><i>${esc(p.description || p.name || p.objid)}</i><b>${tusen(esc(verdiOrd(p)))}</b></span>`).join('')}${hva ? `<span class="an-hva">${esc(hva)}</span>` : ''}</button>`;
    }).join('')}</div>`}</div>`;
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.tom-hjem [data-maaler],.tom-hjem [data-enhet]'); if (!b) return;
    const igjen = (n, v) => ({finn: () => document.querySelector(`.tom-hjem [data-${n}="${CSS.escape(v)}"]`)});
    if (b.dataset.enhet) { window.nabeVei.enhet(b, b.dataset.enhet, null, igjen('enhet', b.dataset.enhet)); return; }
    const [ip, tag] = [b.dataset.maaler.slice(0, b.dataset.maaler.lastIndexOf('|')), b.dataset.maaler.slice(b.dataset.maaler.lastIndexOf('|') + 1)], m = maalere(new Set([ip])).find((x) => x.key === b.dataset.maaler);
    // A meter inside a controller: the controller is opened with only the meter's own points in the list.
    window.nabeVei.enhet(b, ip, () => { if (tag && m && $('q')) { $('q').value = m.tag; S.filters.q = m.tag; renderPoints(); } }, igjen('maaler', b.dataset.maaler));
  });

  /* ------------------------------------------------------------ on its own page: the meter itself, beside its name */
  function fjes() {
    const el = $('ctxBar'), d = S.activeDev; if (!el || !d || el.querySelector('.ml-fjes')) return;
    const m = avEnhet(d).find((x) => x.fjes); if (!m) return; const o = lesAv(m), b = document.createElement('div'); b.className = `ml-fjes s-${m.slag}`;
    b.innerHTML = `<div class="ml-f-topp">${skive(o, borte(d.address))}<span class="ml-naa"><b>${esc(o.effekt !== null ? visTall(o.effekt, o.effekt >= 100 ? 0 : 1) : o.flow !== null ? visTall(o.flow, 2) : '')}</b><small>${o.effekt !== null ? 'kW' : o.flow !== null ? 'm³/h' : ''}</small></span>${temp(o)}</div>${verk(m, o, true)}`;
    el.append(b); etterTegning();
  }
  if (typeof etter === 'function') etter('renderCtx', fjes);

  window.nabeMaaler = {nummer, maalere, lesAv, gruppe, andre, verdier, dekker: (d) => avEnhet(d).length > 0, slagAv, avEnhet};
})();
