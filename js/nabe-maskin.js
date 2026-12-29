/* NABE - a chiller or a heat pump, drawn as the machine it is.

   Heat goes from left to right: the cold side stands to the left and the warm one to the right, whichever of them the building has the use of.
   In the winter the house stands to the right and is given the heat, in the summer it stands to the left and has it taken away. Between the two
   sides the refrigerant goes round, a loop for each circuit, and only in the ones that say they run.

   With water on both sides the machine stands in the plant room. One that has the air on the other side stands outside.

   The first half sorts out the parts: which side it is that delivers, which circuits and compressors there really are, and what the machine is doing.
   A controller has a name for everything that can be had, also for the two compressors nobody bought. The second half draws. */
'use strict';

(function maskin() {
  const tk = () => window.nabeTolk;
  const tall = (p) => (p && typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null);
  const alt = (k) => (k ? Object.values(k.pkt).flat().filter(Boolean) : []);
  const noe = (p) => !!p && (tk().paa(p) || (tall(p) || 0) > 0);
  // What a state reads, in the words of the machine.
  const sier = (p) => {
    if (!p) return ''; const k = tk().kodeOrd(p); if (k) return k[1].toLowerCase(); const v = p.value, st = tk().tilstander(p), i = typeof v === 'number' ? (String(p.type).startsWith('multi') ? v - 1 : v) : v === 'active' || v === true ? 1 : v === 'inactive' || v === false ? 0 : -1;
    return String(st[i] ?? (v === 0 ? p.tekst0 : '') ?? '').trim().toLowerCase();
  };
  const KRETSTRINN = [[/^(off|av|0)$|^stopp?ed/, 'av'], [/^pre-?\s?open|^start/, 'start'], [/^run|^on$/, 'gaar'], [/^pump(ing)?[-\s]*down/, 'ned']];
  const MASKINTRINN = [[/^off/, 'av'], [/^start/, 'start'], [/^run/, 'gaar'], [/shut-?\s?down|^stop/, 'stopp'], [/service|test/, 'service'], [/^trip/, 'feil'], [/^waiting/, 'venter'], [/^ready/, 'klar'], [/^defrost/, 'rimer']];
  const iGang = (t) => ['gaar', 'stopp', 'rimer'].includes(t);
  // 0 °F is what a Carrier answers for a sensor that is not there.
  const foler = (k) => (k && tall(k.pkt.pv) !== null && Math.abs(k.pkt.pv.value + 17.778) > .01 ? k : null);

  /* ------------------------------------------------------------ the parts */
  function ordne(s) {
    const alle = [...s.komp.values()], finn = (f) => alle.find(f) || null, nr = (k) => String(k.nokkel).split(':')[4] || '', bort = (k) => { if (k) k.sluk = true; };
    const kjent = (k) => { for (const p of alt(k)) { const f = tk().fabrikknavn(p); if (f) return f; } return {}; };
    const pumpene = (hvor) => {
      const l = alle.filter((k) => k.art === 'pumpe' && k.hvor === hvor).sort((a, b) => nr(a) - nr(b)), gaatt = l.filter((k) => [k.pkt.timer, k.pkt.start, k.pkt.drift, k.pkt.paadrag].some(noe) || (!k.valgfri && !k.pkt.timer)), igjen = gaatt.length ? gaatt : l.slice(0, 1);
      for (const k of l) if (!igjen.includes(k)) bort(k);
      for (const k of igjen) k.kalt = igjen.length > 1 ? [`Pumpe ${nr(k)}`, `Pump ${nr(k)}`] : ['Pumpe', 'Pump'];
      return igjen;
    };
    const side = (hvor, ut = 'ut', inn = 'inn') => ({hvor, ut: foler(finn((k) => k.art === 'temp' && k.sted === ut && k.hvor === hvor)), inn: foler(finn((k) => k.art === 'temp' && k.sted === inn && k.hvor === hvor)),
      strom: finn((k) => k.art === 'strom' && k.hvor === hvor && k.pkt.drift), mengde: hvor ? null : finn((k) => k.art === 'mengde' && k.pkt.pv), pumper: pumpene(hvor)});
    const kald = side('kald'), varm = side('varm'), den = side('', 'tur', 'retur'), maalt = (x) => !!(x.ut || x.inn), brukes = (x) => maalt(x) || (!!x.strom && noe(x.strom.pkt.drift)) || x.pumper.some((k) => alt(k).some(noe));
    // A pump that stands while the water runs, and has never run, is not the one that moves it: the building has its own.
    for (const x of [kald, varm, den]) if (x.strom && noe(x.strom.pkt.drift) && x.pumper.every((k) => { const p = k.pkt.drift || k.pkt.start; return p && !noe(p) && !noe(k.pkt.timer); })) { x.pumper.forEach(bort); x.pumper = []; }
    const hode = finn((k) => k.art === 'varmepumpe'), en = [kald, varm, den].filter(maalt); if (!en.length) return null;
    const to = maalt(den) ? false : brukes(kald) && brukes(varm), eneste = to ? null : en[0];

    /* Does it make heat or cold? It says so itself when it has a mode. Else it is what it is to keep that tells: with water on both sides, the side the
       setpoint is nearest to. */
    const ord = sier(hode && hode.pkt.modus), sp = tall(hode && hode.pkt.maal) ?? tall(eneste && eneste.ut && eneste.ut.pkt.sp), v = (k) => tall(k && k.pkt.pv), naer = (x) => Math.abs(sp - (v(x.ut) ?? v(x.inn) ?? 1e6));
    const varmer = /heat|varm|defrost|avrim/.test(ord) ? true : /cool|ice|kj[øo]l|kald/.test(ord) ? false : to ? (sp === null ? (v(varm.ut) ?? 0) > 30 : naer(varm) < naer(kald)) : sp !== null && (sp > 25 || sp < 20) ? sp > 25 : v(eneste.ut) !== null && v(eneste.inn) !== null && Math.abs(v(eneste.ut) - v(eneste.inn)) > .3 ? v(eneste.ut) > v(eneste.inn) : (v(eneste.ut) ?? v(eneste.inn)) > 25;
    const lever = to ? (varmer ? varm : kald) : eneste, kilde = to ? (varmer ? kald : varm) : null;
    for (const x of [kald, varm, den]) if (x !== lever && x !== kilde) [x.ut, x.inn, x.strom, x.mengde, ...x.pumper].forEach(bort);
    for (const k of alle) if (k.art === 'temp' && k.sted !== 'ute' && ![lever, kilde].some((x) => x && (x.ut === k || x.inn === k))) bort(k);
    const ute = foler(finn((k) => k.art === 'temp' && k.sted === 'ute')); if (!ute) bort(finn((k) => k.art === 'temp' && k.sted === 'ute'));

    // What the building gets is the flow, and what comes back is the return. On the other side it only goes in and out.
    const navngi = (k, sted, nb, eng) => { if (k) { k.sted = sted; k.kalt = [nb, eng]; } };
    navngi(lever.ut, 'tur', 'Tur', 'Flow'); navngi(lever.inn, 'retur', 'Retur', 'Return'); if (kilde) { navngi(kilde.ut, 'kilde', 'Ut', 'Out'); navngi(kilde.inn, 'kilde', 'Inn', 'In'); }
    for (const x of [lever, kilde]) if (x) { if (x.strom) x.strom.kalt = ['Vannstrøm', 'Water flow']; if (x.mengde) x.mengde.kalt = ['Vannmengde', 'Flow rate']; }
    if (lever.ut && !lever.ut.pkt.sp && hode && hode.pkt.maal) lever.ut.pkt.sp = hode.pkt.maal;

    /* ---- the circuits and the compressors in them */
    const paaNaa = (c) => [c.pkt.drift, c.pkt.sier].some((p) => p && (tk().paa(p) || /^(on|run)/.test(sier(p)))) || [c.pkt.paadrag, c.pkt.turtall, c.pkt.ampere, c.pkt.effekt].some((p) => (tall(p) || 0) > 1);
    const kr = new Map(), den1 = (n) => { if (!kr.has(n)) kr.set(n, {nr: n, navn: n, k: null, komp: []}); return kr.get(n); };
    for (const k of alle) if (k.art === 'kuldekrets') Object.assign(den1(nr(k)), {k, navn: kjent(k).navn || nr(k)}); else if (k.art === 'kompressor') { const [n, m] = nr(k).split('.'); k.mnr = m; k.navnet = kjent(k).navn || ''; den1(n).komp.push(k); }
    const teller = (c) => c.pkt.timer || c.pkt.starter, finnes = (c) => paaNaa(c) || noe(c.pkt.timer) || noe(c.pkt.starter), harGaatt = [...kr.values()].some((x) => x.komp.some(finnes));
    let kretser = [...kr.values()].sort((a, b) => a.nr - b.nr);
    for (const x of kretser) { x.komp.sort((a, b) => a.mnr - b.mnr); if (harGaatt) x.komp = x.komp.filter((c) => (finnes(c) || !teller(c) ? true : (bort(c), false))); }
    // A circuit with no compressor that has ever run, on a machine where others have, was never built in.
    kretser = kretser.filter((x) => { const er = x.komp.some((c) => !harGaatt || finnes(c)) || (!x.komp.length && !harGaatt && !!x.k) || (!!x.k && [x.k.pkt.paadrag, x.k.pkt.hTrykk, x.k.pkt.lTrykk].some(noe)); if (!er) { bort(x.k); x.komp.forEach(bort); } return er; });
    for (const x of kretser) {
      x.trinn = () => tk().slaa(KRETSTRINN, sier(x.k && x.k.pkt.tilstand)) || (x.komp.some(paaNaa) || (tall(x.k && x.k.pkt.paadrag) || 0) > 0 ? 'gaar' : x.komp.some((c) => c.pkt.drift || c.pkt.sier || c.pkt.paadrag) ? 'av' : null);
      const naa = () => { const t = x.trinn(); return t === null ? null : t !== 'av' && t !== 'start'; };
      if (x.k) { x.k.kalt = [`Krets ${x.navn}`, `Circuit ${x.navn}`]; x.k.gaar = naa; }
      for (const c of x.komp) {
        c.kalt = c.navnet ? [`Kompressor ${c.navnet}`, `Compressor ${c.navnet}`] : x.komp.length > 1 ? [`Kompressor ${c.mnr}`, `Compressor ${c.mnr}`] : ['Kompressor', 'Compressor'];
        // The status of a compressor says off on some of them while it runs. With one in the circuit the circuit says it, with more of them it is known only when one of them tells.
        c.gaar = () => { const g = naa(); return paaNaa(c) ? true : g ? (x.komp.length === 1 ? true : x.komp.some(paaNaa) ? false : null) : g; };
      }
    }

    const M = {varmer, is: /ice/.test(ord), lever, kilde, kretser, hode, ute, sider: {kald: varmer ? kilde : lever, varm: varmer ? lever : kilde}};
    // Some say it in the mode, while the status goes on saying that it runs. It then takes heat out of the water, so «heating» would be the opposite of true.
    const rimer = () => /defrost|avrim/.test(sier(hode && hode.pkt.modus));
    M.trinn = () => { const t = trinnet(); return t === 'gaar' && rimer() ? 'rimer' : t; };
    const trinnet = () => tk().slaa(MASKINTRINN, sier(hode && hode.pkt.status)) || (kretser.some((x) => x.trinn() === 'gaar') || (tall(hode && hode.pkt.paadrag) || 0) > 0 ? 'gaar' : kretser.length || (hode && hode.pkt.paadrag) ? 'av' : null);
    if (hode) { hode.kalt = ['Maskinen', 'The machine']; hode.gaar = () => { const t = M.trinn(); return t === null ? null : iGang(t); }; }
    /* The faults of a machine have a circuit in them. The bell stands on the circuit that has it, and is still told of over the drawing. */
    const erFeil = new Set((s.alle || []).filter((p) => { const f = tk().fabrikknavn(p); return f && f.rolle === 'alarm' && !f.art; }).map((p) => p.objid));
    for (const x of kretser) if (x.k || x.komp[0]) (x.k || x.komp[0]).iAlarm = () => (s.alle || []).some((p) => erFeil.has(p.objid) && (() => { const f = tk().fabrikknavn(p); return f.feil ? tk().staarIAlarm(p) && tk().maskinfeil(p).some((o) => o.krets === +x.nr) : String(f.krets) === x.nr && tk().staarIAlarm(p); })());
    return M;
  }

  /* What it is doing, in a word, and why it does no more than that. A machine that stands still is what one most often comes to look at, and it knows
     itself which of the five reasons it is. */
  function gjor(M) { const t = M.trinn(); return t === 'gaar' ? (M.is ? T('Lager is', 'Making ice') : M.varmer ? T('Varmer', 'Heating') : T('Kjøler', 'Cooling')) : {start: T('Starter', 'Starting'), stopp: T('Stopper', 'Stopping'), service: T('I service', 'In service'), feil: T('Stoppet på feil', 'Tripped'), venter: T('Venter', 'Waiting'), klar: T('Klar til start', 'Ready to start'), rimer: T('Avrimer', 'Defrosting'), av: T('Står', 'Stopped')}[t] || T('Vet ikke', 'Not known'); }
  function hvorfor(M) {
    const p = M.hode ? M.hode.pkt : {}, av = (q) => !!q && !tk().paa(q), l = [], t = M.trinn();
    if (['av', 'venter', 'klar'].includes(t)) {
      if (av(p.slattPaa) || av(p.start)) l.push(T('slått av', 'switched off'));
      else if (av(p.klar)) l.push(T('har ikke lov til å gå', 'not allowed to run'));
      else if (M.lever.strom && av(M.lever.strom.pkt.drift)) l.push(T('ingen vannstrøm', 'no water flow'));
      else if (av(p.behov)) l.push(T('termostaten ber ikke om mer', 'the thermostat does not call for more'));
    } else if (t === 'gaar') {
      if (M.lever.strom && av(M.lever.strom.pkt.drift)) l.push(T('ingen vannstrøm', 'no water flow'));
      if ((p.holdt && tk().paa(p.holdt)) || /held back/.test(sier(p.status))) l.push(T('kapasiteten holdes igjen', 'capacity is held back'));
    }
    if (/local|lokal|at the machine/.test(sier(p.kilde))) l.push(T('styres på maskinen selv', 'controlled at the machine itself'));
    const u = l.join(', '); return u ? u[0].toUpperCase() + u.slice(1) : '';
  }
  const KRETSORD = {av: ['av', 'off'], start: ['starter', 'starting'], gaar: ['går', 'running'], ned: ['pumper ned', 'pumping down']};
  const kretsOrd = (x) => { const t = KRETSORD[x.trinn()]; return t ? T(...t) : T('sier ikke', 'does not say'); };
  /* The list under the drawing, in words. The heading of a group says which circuit it is, so the rows need not, and a yes is read faster
     than «RunAllowed». What the machine wrote itself is there when the pointer rests on the row. */
  /* A machine with air on its other side has one heat exchanger with water in it, and its maker calls it the evaporator the year round. While it
     heats a house that is the warm side, and the word says the opposite of what it does. */
  const uSnudd = (t) => t.replace(/ (av|på|gjennom) fordamperen/, ' $1 maskinen').replace(/Fordamperpumpe/, 'Pumpe').replace(/fordamperpumpe/, 'pumpe').replace(/ through the evaporator/, ' through the machine').replace(/Evaporator water/, 'Water').replace(/Evaporator pump/, 'Pump').replace(/evaporator pump/, 'pump');
  const iOrd = (p, hvor, snudd) => { const t0 = tk().sagt(tk().tolkPunkt(p)) || p.description || p.name || '', t = snudd ? uSnudd(t0) : t0, n = t.replace(new RegExp(`(,| i| in) ${hvor}$`, 'i'), ''); return n.toLowerCase() === hvor.toLowerCase() ? T('Tilstand', 'State') : n; };
  function iSvar(M, k, p) {
    const f = tk().fabrikknavn(p) || {}, r = f.rolle, paa = tk().paa(p), ja = (a, b) => T(...(paa ? a : b));
    if (r === 'alarm') return !f.feil && String(p.type).startsWith('binary') ? (tk().staarIAlarm(p) ? T('feil', 'fault') : 'ok') : tk().verdi(p);
    if (tk().kodeOrd(p)) return tk().verdi(p); if (k.art === 'mengde' && M.lever.strom && !p.value && noe(M.lever.strom.pkt.drift)) return T('måles ikke', 'not measured');
    if (k.art === 'strom') return ja(['strømmer', 'flowing'], ['står', 'none']); if (k.art === 'pumpe' && ['start', 'drift'].includes(r)) return ja(['går', 'running'], ['står', 'stopped']);
    if (k.art === 'kuldekrets' && r === 'tilstand') return kretsOrd(M.kretser.find((x) => x.k === k)); if (k.art === 'kompressor' && ['sier', 'drift'].includes(r)) return ja(['på', 'on'], k.gaar && k.gaar() ? ['av, men kretsen går', 'off, but the circuit runs'] : ['av', 'off']);
    if (k.art !== 'varmepumpe') return tk().verdi(p); const s = sier(p);
    if (['slattPaa', 'klar', 'holdt', 'start'].includes(r)) return ja(['ja', 'yes'], ['nei', 'no']); if (r === 'behov') return ja(['ber om mer', 'calls for more'], ['er fornøyd', 'is satisfied']);
    if (r === 'status') return M.trinn() ? gjor(M).toLowerCase() : tk().verdi(p); if (r === 'modus') return /defrost|avrim/.test(s) ? T('avriming', 'defrosting') : /ice/.test(s) ? T('is', 'ice') : M.varmer ? T('varme', 'heating') : T('kjøling', 'cooling');
    if (r === 'kilde') return /local|lokal/.test(s) ? T('på maskinen', 'at the machine') : /network|remote|nett|fjern/.test(s) ? T('fra SD-anlegget', 'by the BMS') : s ? tk().verdi(p) : T('sier ikke', 'does not say');   // 0 is the network on some of them and the machine on others
    return tk().verdi(p);
  }

  /* ------------------------------------------------------------ for a page in a station
     The same knowledge for whoever draws the machine without us: which part of it a point belongs to, what it is called there and at full length, what
     each of its states is in words, and when it tells of a fault. The machine itself writes RunAllowed and PumpOnRequest. */
  const STATER = [[/^no$/, ['Nei', 'No']], [/^yes$/, ['Ja', 'Yes']], [/^(off|av|disabled?|stopp?ed)$/, ['Av', 'Off']], [/^(on|på|enabled?)$/, ['På', 'On']], [/^start(ing)?$/, ['Starter', 'Starting']], [/^run(ning)?$/, ['I drift', 'Running']], [/^(pre-?\s?shut-?\s?down|stopping)$/, ['Stopper', 'Stopping']],
    [/^service$/, ['Service', 'Service']], [/^ice$/, ['Is', 'Ice']], [/^cool(ing)?$/, ['Kjøling', 'Cooling']], [/^heat(ing)?$/, ['Varme', 'Heating']], [/^defrost(ing)?$/, ['Avriming', 'Defrosting']], [/^pre-?\s?open$/, ['Starter', 'Starting']], [/^pump(ing)?[-\s]*down$/, ['Pumper ned', 'Pumping down']],
    [/^clear(\s?alarms?)?$|^reset$/, ['Kvitter', 'Acknowledge']], [/^local$/, ['På maskinen', 'At the machine']], [/^(network|remote)$/, ['Fra SD-anlegget', 'By the BMS']], [/^not used$/, ['Ikke i bruk', 'Not used']]];
  const JA = [['Nei', 'No'], ['Ja', 'Yes']], TO = {slattPaa: JA, klar: JA, holdt: JA, start: JA, behov: [['Fornøyd', 'Satisfied'], ['Ber om mer', 'Calls for more']]}, GAAR = [['Står', 'Stopped'], ['Går', 'Running']];
  function tilNabu(s) {
    const M = s.maskin, snudd = !M.kilde && M.varmer, sett = new Set(), rader = [], stor = (t) => (t ? t[0].toUpperCase() + t.slice(1) : ''), feil = {}, hode = M.hode ? M.hode.pkt : {};
    const ordene = (k, rolle, p, f, al) => {
      const b = String(p.type).startsWith('binary'), st = tk().tilstander(p);
      if (!b && f.kode) return Object.fromEntries(Object.entries(f.kode).map(([n, o]) => [n, stor(o[T(0, 1)])]));
      if (b && al) { const o = [T('Normal', 'Normal'), /^(alarm|varsel)/i.test((f.si || f.al || [''])[0]) ? 'Alarm' : T('Feil', 'Fault')]; return {0: o[al === 'active' ? 0 : 1], 1: o[al === 'active' ? 1 : 0]}; }
      const to = !b ? null : k && k.art === 'strom' ? [['Står', 'None'], ['Strømmer', 'Flowing']] : k && k.art === 'pumpe' ? GAAR : k && k.art === 'kompressor' ? [['Av', 'Off'], ['På', 'On']] : (k && TO[rolle]) || null;
      if (to) return {0: T(...to[0]), 1: T(...to[1])};
      const ut = {}; st.forEach((t, i) => { const v = String(t ?? '').trim(); if (v) ut[b ? i : i + 1] = (tk().slaa(STATER, v.toLowerCase()) || [v, v])[T(0, 1)]; });
      const kv = Object.keys(ut).find((n) => ut[n] === T('Kvitter', 'Acknowledge'));                   // a button to press: it is pressed or it is not
      if (kv && Object.keys(ut).length === 2) for (const n in ut) if (n !== kv) ut[n] = T('Nei', 'No');
      return ut;
    };
    const legg = (gruppe, k, rolle, p, hvor = '') => {
      if (!p || sett.has(p)) return; sett.add(p); const f = tk().fabrikknavn(p) || {}, al = tk().alarmVed(p), r = {p, gruppe, del: k ? k.art : '', nr: k && k.art === 'kompressor' ? k.navnet || k.mnr : k && k.art === 'pumpe' ? nr(k) : '', rolle};
      r.helt = tk().sagt(tk().tolkPunkt(p)) || p.name; r.ord = hvor ? iOrd(p, hvor, snudd && !(k && k.krets) && ['temp', 'pumpe', 'strom', 'mengde'].includes(k && k.art)) : r.helt;
      const o = ordene(k, rolle, p, f, al); if (Object.keys(o).length) r.stater = o; if (al) r.al = al; if (tk().sumTrinn(p) >= 0) r.sum = 1; if (f.krets) r.krets = String(f.krets);
      const fl = tk().feilliste(p); if (fl) { feil[fl.navn] = fl.liste; r.feil = [fl.slag, fl.navn]; } if (Math.abs((tall(p) ?? 0) + 17.778) < .01) r.tom = 1;
      rader.push(r);
    };
    const nr = (k) => String(k.nokkel).split(':')[4] || '', del = (gruppe, k, hvor) => { for (const [rolle, q] of Object.entries(k ? k.pkt : {})) for (const p of [q].flat()) legg(gruppe, k, rolle, p, hvor); };
    del('maskin', M.hode, T('Maskinen', 'The machine'));
    for (const x of [M.lever, M.kilde]) if (x) { const g = !M.kilde ? 'vann' : x === M.sider.varm ? 'varm' : 'kald'; for (const k of [x.ut, x.inn, x.strom, x.mengde, ...x.pumper]) del(g, k, g === 'vann' ? T('Vann', 'Water') : g === 'varm' ? T('Varm side', 'Warm side') : T('Kald side', 'Cold side')); }
    for (const x of M.kretser) { const t = T(`Krets ${x.navn}`, `Circuit ${x.navn}`); del(`krets ${x.navn}`, x.k, t); for (const k of x.komp) del(`komp ${x.navn}`, k, t); }
    del('ute', M.ute, T('Uteluft', 'Outdoor air'));
    // The rest of what it is known what is. What was never bought is left where it lies.
    const slukt = new Set(s.komp instanceof Map || Array.isArray(s.komp) ? [...s.komp.values()].filter((k) => k.sluk).flatMap(alt) : []);
    for (const p of s.alle || []) { const f = tk().fabrikknavn(p); if (f && !sett.has(p) && !slukt.has(p) && !f.art) legg(f.rolle === 'alarm' ? 'alarm' : 'annet', null, f.rolle || '', p); }
    const st = hode.status, lest = st ? ordene(M.hode, 'status', st, tk().fabrikknavn(st) || {}, null) : {}, fk = st ? tk().fabrikknavn(st) || {} : {}, gir = (t) => (st ? Object.keys(lest).map(Number).filter((n) => t.includes(tk().slaa(MASKINTRINN, String((fk.kode && fk.kode[n] ? fk.kode[n][1] : tk().tilstander(st)[n - 1]) || '').toLowerCase()))) : []);
    return {lev: tk().fabrikk((s.alle || []).find((p) => p._fab) || {}), varmer: M.varmer, luft: !M.kilde, kretser: M.kretser.map((x) => x.navn), status: st ? st.objid : '', gaar: gir(['gaar', 'rimer', 'stopp']), stoppet: gir(['feil']), rader, feil};
  }

  /* ------------------------------------------------------------ the drawing */
  function tegn(s, H, W0) {
    const {klem, farge, f1, tx, bredde, kutt, felt, merk, pumpeR, ventilH, maalerH, vifte, himmel, defs, BJELLE} = window.nabeTegning.deler, M = s.maskin;
    const flest = Math.max(1, ...M.kretser.map((x) => x.komp.length)), W = Math.max(W0, 900 + (flest > 1 ? 60 : 0) + Math.max(0, flest - 2) * 70), nK = Math.max(1, M.kretser.length), t = M.trinn(), gaar = iGang(t), luft = !M.kilde, hoyre = M.varmer;
    const hus = Math.round(klem(118, W * .135, 184)), ror = Math.round(klem(190, W * .2, 262)), xa = hoyre ? ror : hus + ror, xb = hoyre ? W - hus - ror : W - ror;
    const y0 = luft ? 58 : 30, HH = 86, KH = nK === 1 ? 150 : 140, yK = y0 + HH, y1 = yK + nK * KH + 10, yG = y1 + 16, HT = yG + (luft ? 30 : 26), yUt = yK + 32, yInn = y1 - 48, kap = tall(M.hode && M.hode.pkt.paadrag), fart = gaar ? klem(.25, (kap === null ? 60 : kap) / 100, 1) : 0;
    const brukt = [], sett = new Set(), bok = (hvor, ...l) => { for (const k of l.flat()) if (k) for (const p of alt(k)) if (!sett.has(p)) { sett.add(p); brukt.push({k, p, hvor, ord: iOrd(p, hvor, luft && hoyre && !k.krets), v: iSvar(M, k, p)}); } };
    let d = '', grad = '';

    /* Where it stands. */
    if (luft) d += himmel(W, yG, 2.4) + `<rect class="tg-jord" x="-4" y="${yG}" width="${W + 8}" height="${HT - yG + 6}"/><rect class="tg-tak" x="-4" y="${yG - 2}" width="${W + 8}" height="4"/>`;
    else d += `<rect class="tg-jord" x="-4" y="-4" width="${W + 8}" height="${HT + 8}"/><rect class="mk-gulv" x="-4" y="${yG}" width="${W + 8}" height="${HT - yG + 6}"/>`;
    const hx = hoyre ? W - hus : 0, hy = luft ? 40 : -4, lys = gaar, xv = hoyre ? hx + hus * .56 : hx + hus * .44, vb = Math.min(104, hus - 44), vy = yUt + 24, vh = Math.max(36, yInn - yUt - 48);
    d += `<rect class="tg-hus" x="${hoyre ? hx : -4}" y="${hy}" width="${hus + 4}" height="${yG - hy}"/>${luft ? `<rect class="tg-tak" x="${hoyre ? hx - 9 : -4}" y="${hy - 3}" width="${hus + 13}" height="5"/>` : ''}`;
    for (let y = vy - 74; y > hy + 14 && vh < 400; y -= 62) d += `<rect class="tg-rute" x="${f1(xv - vb / 2)}" y="${y}" width="${f1(vb / 2 - 7)}" height="36" rx="7"/><rect class="tg-rute" x="${f1(xv + 7)}" y="${y}" width="${f1(vb / 2 - 7)}" height="36" rx="7"/>`;
    const til = M.varmer ? T('Varme', 'Heat') : T('Kjøling', 'Cooling');
    d += `<rect class="tg-rute${lys ? (M.varmer ? ' lys' : ' lys kald') : ''}" x="${f1(xv - vb / 2)}" y="${vy}" width="${f1(vb)}" height="${vh}" rx="11"/>${tx(xv, vy + vh / 2 + 5, til, lys ? 'tg-v paalys' : 'tg-v')}`;

    /* The box, and what it says of itself. */
    d += `<rect class="tg-kasse" x="${xa}" y="${y0}" width="${xb - xa}" height="${y1 - y0}" rx="20"/><rect class="tg-tak" x="${xa + 18}" y="${y0 - 3}" width="${xb - xa - 36}" height="4" rx="2"/>${[xa + 40, xb - 64].map((x) => `<rect class="tg-fot" x="${f1(x)}" y="${y1}" width="24" height="${yG - y1}"/>`).join('')}`;
    /* The water, in through the wall of the box and out again. Nothing measures the way back on some of them, and then it has the colour of the way out, paler. */
    const vei = (navn) => (q) => (navn === 'kald' ? xa - q * ror : xb + q * ror), renner = (x) => (x.strom ? tk().paa(x.strom.pkt.drift) : x.mengde ? tall(x.mengde.pkt.pv) > .05 : x.pumper.length ? x.pumper.some((k) => H.iDrift(k)) : gaar), temp = (k) => tall(k && k.pkt.pv);
    for (const navn of ['kald', 'varm']) {
      const x = M.sider[navn]; if (!x) continue;
      const her = x === M.lever, ye = navn === 'kald' ? xa + 18 : xb - 18, ut = temp(x.ut), inn = temp(x.inn), cU = farge(ut ?? inn ?? NaN), cI = farge(inn ?? ut ?? NaN), langt = navn === 'kald' ? -6 : W + 6;
      const ned = `H${f1(xv + (hoyre ? -9 : 9))}a9 9 0 0 ${hoyre ? 1 : 0} ${hoyre ? 9 : -9} 9V${vy}`, opp = `M${f1(xv)} ${vy + vh}V${yInn - 9}a9 9 0 0 ${hoyre ? 1 : 0} ${hoyre ? -9 : 9} 9H${f1(ye)}`;
      const dU = her ? `M${f1(ye)} ${yUt}${ned}` : `M${f1(ye)} ${yUt}H${langt}`, dI = her ? opp : `M${langt} ${yInn}H${f1(ye)}`, g = renner(x) ? `style="--tid:${(1.9 - fart * .9).toFixed(2)}s"` : '';
      d += `<path class="tg-ror${ut === null ? ' retur' : ''}" d="${dU}" style="--f:${cU}"/><path class="tg-ror${inn === null ? ' retur' : ''}" d="${dI}" style="--f:${cI}"/>${g ? `<path class="tg-vann" d="${dU}" ${g}/><path class="tg-vann" d="${dI}" ${g}/>` : ''}`;
    }
    const lufta = luft ? (M.varmer ? 'kald' : 'varm') : '', tU = temp(M.ute);
    if (lufta) {                      // the outdoor air, through the coil at the end of the machine
      const a = lufta === 'kald', x0 = a ? 8 : xb - 8, x2 = a ? xa + 8 : W - 8, ym = (yUt + yInn) / 2; grad += `<linearGradient id="mkLuft" gradientUnits="userSpaceOnUse" x1="${f1(x0)}" y1="0" x2="${f1(x2)}" y2="0"><stop offset="0" stop-color="${farge(tU ?? NaN)}" stop-opacity="${a ? .1 : 1}"/><stop offset="1" stop-color="${farge(tU ?? NaN)}" stop-opacity="${a ? 1 : .1}"/></linearGradient>`;
      for (const [i, q] of [-46, -23, 0, 23, 46].entries()) d += gaar ? `<path class="tg-luft" d="M${f1(x0)} ${f1(ym + q)}H${f1(x2)}" stroke="url(#mkLuft)" style="--tid:${(2.6 - fart * 1.5).toFixed(2)}s;animation-delay:-${(i * .37).toFixed(2)}s"/>` : `<path class="mk-luft" d="M${f1(a ? xa - 86 : xb + 10)} ${f1(ym + q)}h76" stroke="${farge(tU ?? NaN)}"/>`;
    }

    {
      const h = M.hode, hp = h ? h.pkt : {}, ord = gjor(M), grunn = hvorfor(M), kv = kap === null ? '' : H.verdi(hp.paadrag), gr = tall(hp.grense), bv = Math.max(110, Math.min(170, (xb - xa) * .26)), xh = xb - 26;
      let inni = `${felt(xa + 12, y0 + 9, xb - xa - 24, HH - 20)}${tx(xa + 26, y0 + 38, ord, 'mk-stor', 'start')}${grunn ? tx(xa + 26, y0 + 58, kutt(grunn, xb - xa - 60 - (kv ? bv + 20 : 0), 12), 'tg-navn', 'start') : ''}`;
      if (kv) { const x2 = xh - bv; inni += `${tx(xh, y0 + 38, kv, 'mk-stor', 'end')}<rect class="mk-spor" x="${f1(x2)}" y="${y0 + 49}" width="${f1(bv)}" height="6" rx="3"/><rect class="mk-fyll" x="${f1(x2)}" y="${y0 + 49}" width="${f1(bv * klem(0, kap / 100, 1))}" height="6" rx="3"/>${gr !== null && gr < 99.5 && gr >= 0 ? `<path class="tg-strek" d="M${f1(x2 + bv * klem(0, gr / 100, 1))} ${y0 + 46}v12"/>${tx(xh, y0 + 70, `${T('grense', 'limit')} ${H.verdi(hp.grense)}`, 'tg-sp', 'end')}` : ''}`; }
      d += h ? H.gruppe(h, 'hode', inni) : inni;
      // The heat it gives, what it draws from the mains and what comes of it, where it knows them and there is room.
      const mer = [['avgitt', T('Avgitt', 'Delivered')], ['tilfort', T('Strøm inn', 'Power input')], ['virkning', T('Effektfaktor', 'Efficiency')]].filter(([r]) => (tall(hp[r]) || 0) > 0).map(([r, n]) => ({p: hp[r], n, v: H.verdi(hp[r])})); let x = xa + 26 + Math.max(bredde(ord, 20, 600), grunn ? Math.min(bredde(grunn, 12), 190) : 0) + 34; const slutt = xh - (kv ? bv + 26 : 0);
      for (const m of mer) { const b = Math.max(bredde(m.n, 12), bredde(m.v, 15, 600)); if (x + b > slutt) break; d += `<g class="sk-k" data-o="${esc(m.p.objid)}" tabindex="0" role="button" aria-label="${esc(`${m.n} ${m.v}`)}">${felt(x - 9, y0 + 14, b + 18, 40)}${tx(x, y0 + 28, m.n, 'tg-navn', 'start')}${tx(x, y0 + 46, m.v, 'tg-v', 'start')}</g>`; x += b + 28; }
    }

    /* The circuits. The compressor lifts the gas from the low pressure to the high, so the way into it lies below the way out. */
    const xL = xa + 66, xR = xb - 66, tK = temp(M.sider.kald && (M.sider.kald.ut || M.sider.kald.inn)) ?? tU, tV = temp(M.sider.varm && (M.sider.varm.ut || M.sider.varm.inn)) ?? tU;
    M.kretser.forEach((x, i) => {
      const y = yK + i * KH, yD = y + 20, yC = y + 46, yS = y + 72, yL = y + 122, P = x.k ? x.k.pkt : {}, tr = x.trinn(), paa = tr === 'gaar' || tr === 'ned', n = Math.max(1, x.komp.length), hT = tall(P.hTemp), lT = tall(P.lTemp);
      const kaldF = paa ? farge(lT ?? (tK === null ? 0 : tK - 5)) : 'var(--mk-ro)', varmF = paa ? farge(tall(P.trykkgass) ?? Math.max(hT ?? 0, (tV ?? 40) + 18)) : 'var(--mk-ro)', vaeskeF = paa ? farge(hT ?? (tV === null ? 40 : tV + 3)) : 'var(--mk-ro)';
      const luke = Math.min(88, (xR - xL - 196) / Math.max(1, n - 1)), midt = xL + (xR - xL) * .5, xs = Array.from({length: n}, (_, j) => midt + (j - (n - 1) / 2) * luke), xf = xs[0], xl = xs[n - 1], xV = xL + (xf - xL) * .56 + (n > 2 ? -14 : 0), rom = n < 2 || (xf - 38 > xL + 84 && xl + 38 < xR - 84);
      const suge = `M${f1(xL)} ${yS}H${f1(xl - 9)}a9 9 0 0 0 9 -9V${yC + 12}`, trykk = `M${f1(xf)} ${yC - 12}V${yD + 9}a9 9 0 0 1 9 -9H${f1(xR)}`;
      d += `<g class="mk-krets${paa ? '' : ' stille'}"><path class="tg-ror tynn" d="${suge}" style="--f:${kaldF}"/>${xs.slice(0, -1).map((q) => `<path class="tg-ror tynn" d="M${f1(q)} ${yS}V${yC + 12}" style="--f:${kaldF}"/>`).join('')}<path class="tg-ror tynn" d="${trykk}" style="--f:${varmF}"/>${xs.slice(1).map((q) => `<path class="tg-ror tynn" d="M${f1(q)} ${yC - 12}V${yD}" style="--f:${varmF}"/>`).join('')}<path class="tg-ror tynn" d="M${f1(xR)} ${yL}H${f1(xV)}" style="--f:${vaeskeF}"/><path class="tg-ror tynn" d="M${f1(xV)} ${yL}H${f1(xL)}" style="--f:${kaldF}"/></g>`;
      if (paa) { const g = `style="--tid:${(1.8 - fart * .8).toFixed(2)}s"`; d += x.komp.map((c, j) => [H.iDrift(c), j]).filter(([g1]) => g1 || n === 1).map(([, j]) => `<path class="tg-vann" d="M${f1(xL)} ${yS}H${f1(xs[j])}V${yD}H${f1(xR)}" ${g}/>`).join('') + `<path class="tg-vann" d="M${f1(xR)} ${yL}H${f1(xL)}" ${g}/>`; }
      // The state of it, to the left of the compressors, and how hot and cold the refrigerant is at the two ends.
      const kk = x.k || x.komp[0], om = [tx(xL + 18, y + 31, T(`Krets ${x.navn}`, `Circuit ${x.navn}`), 'tg-navn', 'start'), tx(xL + 18, y + 50, kretsOrd(x), 'tg-v', 'start')].join(''), bn = bredde(T(`Krets ${x.navn}`, `Circuit ${x.navn}`), 12);
      if (kk) d += H.gruppe(x.k || kk, 'krets', `${felt(xL + 8, y + 15, Math.max(70, Math.min(xf - xL - 40, Math.max(bn, bredde(kretsOrd(x), 15, 600)) + 44)), 46)}${om}${H.iAlarm(kk) ? `<path class="tg-bjelle" transform="translate(${f1(xL + 18 + bn + 6)} ${y + 19.5}) scale(.9)" d="${BJELLE}"/>` : ''}`);
      const ende = (q, xx, anker, navn, rolle) => (q === null ? '' : `<g class="sk-k" data-o="${esc(P[rolle].objid)}" tabindex="0" role="button" aria-label="${esc(`${navn} ${H.verdi(P[rolle])}`)}">${felt(anker === 'start' ? xx - 6 : xx - 78, yS + 7, 84, 32)}${tx(xx, yS + 20, H.verdi(P[rolle]), 'tg-v liten', anker)}${tx(xx, yS + 34, navn, 'tg-sp', anker)}</g>`);
      d += ende(lT, xL + 18, 'start', T('fordamper', 'evaporates'), 'lTemp') + ende(hT, xR - 18, 'end', T('kondenserer', 'condenses'), 'hTemp');
      const stilling = tall(P.stilling), vent = `${ventilH(xV, yL, paa)}${stilling !== null ? tx(xV + 17, yL + 15, H.verdi(P.stilling), 'tg-sp', 'start') : ''}`;
      d += stilling !== null ? `<g class="sk-k" data-o="${esc(P.stilling.objid)}" tabindex="0" role="button" aria-label="${esc(T('Ekspansjonsventil', 'Expansion valve') + ' ' + H.verdi(P.stilling))}">${felt(xV - 16, yL - 13, 66, 34)}${vent}</g>` : vent;
      const rund = (q, g) => `<circle class="tg-maskin" cx="${f1(q)}" cy="${yC}" r="16"/><path class="${g ? 'tg-fyll' : 'tg-tynn'}" d="M${f1(q - 11.5)} ${yC + 8}L${f1(q - 4.6)} ${yC - 13}h9.200L${f1(q + 11.5)} ${yC + 8}z"/>`;
      if (!x.komp.length) d += rund(xf, paa);
      x.komp.forEach((c, j) => {
        const q = xs[j], tim = H.timer(c.pkt.timer), st = c.pkt.starter ? `${H.verdi(c.pkt.starter)} ${T('starter', 'starts')}` : '', b = Math.max(40, Math.min(luke - 4, 86));
        d += H.gruppe(c, 'kompressor', `${felt(q - b / 2, y + 26, b, 86)}${rund(q, H.iDrift(c))}${n > 1 ? tx(q, yS + 20, c.navnet || c.mnr, 'tg-navn') : tim ? tx(q, yS + 20, tim, 'tg-v liten') : ''}${n > 1 ? (tim && rom && luke > 56 ? tx(q, yS + 34, tim, 'tg-sp') : '') : st ? tx(q, yS + 34, st, 'tg-sp') : ''}`);
      });
    });

    /* The two ends of it: where the water, or the air, meets the refrigerant. In at the bottom and out at the top. */
    for (const navn of ['kald', 'varm']) {
      const x = M.sider[navn], xe = navn === 'kald' ? xa + 18 : xb - 66, ye = yK + 2, h = y1 - 16 - ye, ut = temp(x && x.ut), inn = temp(x && x.inn), id = navn === 'kald' ? 'mkK' : 'mkV';
      grad += `<linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${farge((x ? inn ?? ut : tU) ?? NaN)}"/><stop offset="1" stop-color="${farge((x ? ut ?? inn : tU) ?? NaN)}"/></linearGradient>`;
      const antall = Math.floor((h - 18) / 13), ri = Array.from({length: antall}, (_, i) => { const y = ye + 13 + i * 13; return x ? `M${xe + 9} ${y}l15 7 15 -7` : `M${xe + 9} ${y}h30`; }).join('');
      d += `<rect class="tg-maskin" x="${xe}" y="${ye}" width="48" height="${h}" rx="12"/><rect class="mk-tone${gaar ? ' gaar' : ''}" x="${xe}" y="${ye}" width="48" height="${h}" rx="12" fill="url(#${id})"/><path class="tg-tynn svak" d="${ri}"/>`;
    }

    /* What sits on the pipes. The pump pushes the water in, and the flow is told of on the way out. */
    for (const navn of ['kald', 'varm']) {
      const x = M.sider[navn], q = vei(navn), ank = navn === 'kald' ? 'start' : 'end', xo = navn === 'kald' ? (x === M.lever ? hus + 16 : 22) : (x === M.lever ? W - hus - 16 : W - 22), tittel = navn === 'kald' ? T('Kald side', 'Cold side') : T('Varm side', 'Warm side');
      const under = x ? (navn === 'kald' ? T('fordamper', 'evaporator') : T('kondensator', 'condenser')) : T('uteluft', 'outdoor air'), yt = luft ? 34 : 34;
      d += `<text x="${xo}" y="${yt}" class="tg-tittel" text-anchor="${ank}">${esc(tittel)}<tspan class="tg-navn" dx="8">${esc(under)}</tspan></text>`;
      if (!x) {
        const ym = (yUt + yInn) / 2;
        d += `<g class="mk-vifte">${vifte(q(.2), ym, 27, fart)}</g>`;
        if (M.ute) d += H.gruppe(M.ute, 'foler', `${felt(q(.64) - 46, ym - 92, 92, 44)}${merk(H, M.ute, q(.64), ym - 88, {navn: T('Ute', 'Outdoor'), uten: true})}`);
        continue;
      }
      const maal = (k, xx, y, opp) => { const ny = opp ? y - 11 : y + 11; return H.gruppe(k, 'foler', `${opp ? felt(xx - 43, y - 70, 86, 66) : felt(xx - 43, y + 5, 86, 56)}<path class="tg-stilk" d="M${f1(xx)} ${y}V${ny}"/><circle class="tg-prikk" cx="${f1(xx)}" cy="${ny}" r="3.200"/>${merk(H, k, xx, opp ? y - 12 : y + 12, {opp})}`); };
      const to = x.pumper.length > 1;
      const flyt = x.mengde && tall(x.mengde.pkt.pv) > .05;          // how much, where it is measured, and else that it runs
      // What sits nearest the box stands clear of it with its hours written out, and the sensor stands clear of that.
      const n1 = .28, n2 = .75;
      if (x.strom && !flyt) { const p = x.strom.pkt.drift, xx = q(n1); d += H.gruppe(x.strom, 'maaler', `${felt(xx - 40, yUt - 58, 80, 74)}${maalerH(xx, yUt)}${merk(H, x.strom, xx, yUt - 14, {v: tk().paa(p) ? T('strømmer', 'flowing') : T('står', 'none'), opp: true, uten: true})}`); }
      else if (x.mengde) { const xx = q(n1); d += H.gruppe(x.mengde, 'maaler', `${felt(xx - 44, yUt - 58, 88, 74)}${maalerH(xx, yUt)}${merk(H, x.mengde, xx, yUt - 14, {opp: true, uten: true})}`); }
      if (x.ut) d += maal(x.ut, q(x.strom || x.mengde ? n2 : .5), yUt, true);
      x.pumper.slice(0, 2).forEach((k, i) => { const xx = q(to ? .22 : n1) + (navn === 'kald' ? -1 : 1) * i * 62, tim = H.timer(k.pkt.timer), g = H.iDrift(k), v = g && noe(k.pkt.paadrag) ? H.verdi(k.pkt.paadrag) : tim || (g ? T('går', 'running') : T('står', 'stopped')); const pb = Math.max(64, bredde(v, 15, 600) + 16); d += H.gruppe(k, 'pumpe', `${felt(xx - pb / 2, yInn - 20, pb, 74)}${pumpeR(xx, yInn, 16, H.iDrift(k) ? 1 : 0, navn === 'kald' ? 90 : -90)}${merk(H, k, xx, yInn + 18, {v, uten: true, maks: 62})}`); });
      if (x.inn) d += maal(x.inn, q(to ? .82 : n2), yInn, false);
    }
    bok(T('Maskinen', 'The machine'), M.hode);
    for (const [navn, t] of [['kald', T('Kald side', 'Cold side')], ['varm', T('Varm side', 'Warm side')]]) { const x = M.sider[navn]; if (x) bok(t, x.ut, x.inn, x.strom, x.mengde, x.pumper); }
    for (const x of M.kretser) bok(T(`Krets ${x.navn}`, `Circuit ${x.navn}`), x.k, x.komp);
    if (M.ute) bok(T('Uteluft', 'Outdoor air'), M.ute);
    const i = new Set(brukt.map((b) => b.k)); return {svg: defs(grad) + d, bredde: Math.round(W), hoyde: Math.round(HT), topp: 0, brukt, rest: s.komp.filter((k) => !i.has(k))};
  }

  window.nabeMaskin = {ordne, tegn, gjor, hvorfor, sier, svar: iSvar, kretsOrd, tilNabu};
})();
