/* NABE - the schematic: an air handling unit or a set of heating circuits
   drawn from what the points are called.

   Nobody draws anything. What each point is, is read from its name and
   description (nabe-tolk.js). The points are gathered into components (a fan
   with its signal, its run state and its alarm), the
   components into systems (360.001, 320.012), and a system is laid out the
   way such a plant is always laid out: outdoor air in on the left of the
   supply duct, extract air back along the duct above it, heat recovery
   between the two.

   It is a picture of the names, not of the building. A sensor NABE cannot
   place is still shown, in a row of its own under the drawing, so nothing a
   technician is looking for is hidden by a guess.

   Read-only. Clicking a component selects its point, and the inspector does
   the rest. Loaded after nabe-tolk.js. */
'use strict';

(function skjema() {
  const O = SKJEMA_ORDBOK;
  // What a point is and what it says is worked out in nabe-tolk.js. The phone asks there too.
  const {slaa, MAALT, utenNett, tolkNavn, tolkPunkt, paa, des, verdi, venderSier, haandPunkt, erAlarmpunkt, alarmstand, staarIAlarm, alarmNavn, meldtDrift, nyttRom, iRommet, romFerdig} = window.nabeTolk;

  /* Is this point something the plant reads or does right now, as opposed to a setting? */
  function levende(p, x) {
    const t = String(p.type || '');
    if (/second|minute|hour|day|ampere|volt|watt|revolutions|joule/.test(x.enhet)) return false;
    const inn = t === 'analog-input' || t === 'analog-output';
    // A status register that a controller keeps for each alarm (a number that says normal or active) is a state, not a part.
    if (x.rolle === 'alarm' && t.startsWith('analog')) return false;
    // A point the programmer never named ("Input (Float)") says nothing about the plant
    if (/^\s*(input|output)\s*\((float|int|bool)/i.test(String(p.description || '') + ' ' + String(p.name || '')) && !String(p.description || '').replace(/^\s*(input|output)\s*\([a-z]+\)\s*/i, '')) return false;
    // Read-only inputs have a narrower list of what is not live: their "RegSet" is a regulator's own setpoint.
    if (O.NAVN.some(([re]) => re.test(String(p.name || ''))) && inn) return true;
    if (inn ? O.INNSTILLING_AI.test(x.ord + ' ' + utenNett(p.name)) : O.INNSTILLING_ORD.test(x.ord + ' ' + utenNett(p.name))) return false;
    if (t === 'analog-input') return true;
    if (t === 'analog-output') return true;
    // A value whose description lists its choices ("0-m3/h, 1-l/s, 3-Pa") is a mode, not a reading
    if (t === 'analog-value' && /(^|,\s*)\d\s*-\s*[A-Za-z]/.test(String(p.description || ''))) return false;
    if (t === 'analog-value') return x.rolle === 'pv' || x.rolle === 'paadrag';
    // A yes/no point is a part of the plant only where it says something about a filter, a fan, a pump,
    // a damper or smoke. The rest of the alarms of such a device are events, not parts.
    if (t.startsWith('binary')) return ['filter', 'royk', 'vifte', 'pumpe', 'spjeld'].includes(x.art);
    return false;
  }

  /* ----------------------------------------------- points into systems */
  // The system a controller is named after: DK_14.360004 runs 360.004.
  const nrAvEnhet = (navn) => (/(?<!\d)(3[1-9]\d)[._-]?(\d{2,3})(?!\d)/.exec(navn || '') || []).slice(1).join('.');
  /* The controller has a name for every part that can be bought with the unit. A part that has only faults was not bought, one that can be had or
     not is there when it does something or has once done, or when there is a sensor in the water of it. A frost guard watches a coil that is
     there, and a duct where the fan runs and the pressure is nothing has no sensor in it. */
  function kjopt(alle) {
    const f = alle.filter(k => String(k.nokkel).startsWith('f:')), noe = (p) => !!p && (paa(p) || (typeof p.value === 'number' && p.value > 0)), ut = (k) => { k.sluk = true; };
    for (const k of f) {
      const l = [k.pkt.paadrag, k.pkt.start, k.pkt.drift, k.pkt.timer];
      if (k.uten && !l.some(noe)) ut(k);
      else if (MAAL.includes(k.art)) { if (!k.pkt.pv) ut(k); }
      else if (k.valgfri ? !l.some(noe) && !(k.hvor && f.some(z => z.art === 'temp' && z.hvor === k.hvor && z.pkt.pv)) : k.art !== 'frost' && k.art !== 'filter' && !l.some(Boolean) && !k.pkt.virkningsgrad) ut(k);
    }
    for (const k of f) {
      if (k.art === 'frost' && !f.some(z => z !== k && !z.sluk && z.hvor === k.hvor)) ut(k);
      if (k.art === 'filter' && !k.pkt.pv && f.some(z => z !== k && z.art === 'filter' && z.pkt.pv) && !k.pkt.alarm.some(paa)) ut(k);
      if (['trykk', 'mengde'].includes(k.art) && k.pkt.pv && k.pkt.pv.value <= 1 && f.some(z => z.art === 'vifte' && z.sted === k.sted && typeof (z.pkt.paadrag || {}).value === 'number' && z.pkt.paadrag.value > 5)) ut(k);
    }
    for (const k of f) if (k.pkt.timer) { k.pkt.annet.push(k.pkt.timer); delete k.pkt.timer; }
  }
  /* Over Modbus an older Corrigo says what each of its outputs is set to be. Then it is known which coils and pumps there are, and of what kind. */
  function corrigoUt(punkter, systemer) {
    const er = new Set(); for (const p of punkter) { const m = /^([AD])o\d$/.exec((p && p.name) || ''); if (m && p.value > 0) { er.add('noe'); for (const h of O.CORRIGO_UT[m[1]][p.value] || []) er.add(h); } }
    if (er.size) for (const s of systemer.values()) for (const k of s.komp.values()) if (['varmebatteri', 'kjolebatteri'].includes(k.hvor) && ['ventil', 'pumpe'].includes(k.art)) {
      k.uten = !er.has(k.art === 'pumpe' ? 'pumpe:' + k.hvor : k.hvor); if (k.art === 'ventil' && er.has(k.hvor === 'varmebatteri' ? 'el' : 'dx')) k.art = k.hvor;
    }
  }
  function byggSystemer(punkter, enhetsnavn) {
    // Every point belongs to a system, also the ones no drawing shows: a common alarm rings for its own plant.
    // Two buildings on one controller can have a system each with the same number (100501_3601_001 and 100502_3601_001).
    const bygget = new Map(), sysFor = (x) => { if (!x.bygg || !x.sys) return x.sys; const h = bygget.get(x.sys); if (!h) bygget.set(x.sys, x.bygg); return !h || h === x.bygg ? x.sys : `${x.sys} ${x.bygg}`; };
    const systemer = new Map(), hjemme = new Map(), hjem = (sk, p) => { const l = hjemme.get(sk); if (l) l.push(p); else hjemme.set(sk, [p]); };
    window.nabeTolk.naboer(punkter, enhetsnavn);
    const fabrikk = window.nabeTolk.fabrikkAv(punkter), F = O.FABRIKK[fabrikk] || {}, noe = (p) => !!p && (paa(p) || (typeof p.value === 'number' && p.value > 0));
    // What a factory-made controller answers on an input with nothing on it, and for a setpoint that is not in use.
    // Outside it can be 0 without anything being wrong, and on such a day in the exhaust and behind the recovery as well.
    let ute = null; if (F.null0) for (const p of punkter) { const x = p && typeof p.value === 'number' ? tolkPunkt(p) : null; if (x && x.fast && x.art === 'temp' && x.rolle === 'pv' && ['ute', 'inntak'].includes(x.sted)) { ute = p.value; break; } }
    const nullOk = (x) => !F.null0 || ['ute', 'inntak'].includes(x.sted) || (['avkast', 'ettergjenvinner'].includes(x.sted) && ute !== null && ute < 3);
    const brukt = (p, x) => (x.fast.over0 && !noe(p) ? false : x.rolle === 'sp' ? !!p.value : x.rolle !== 'pv' ? true : typeof p.value === 'number' && (x.art === 'temp' ? p.value > -60 && p.value < 150 && (p.value !== 0 || nullOk(x)) : !['co2', 'fukt'].includes(x.art) || p.value > 0));
    const ogsaa = [];
    for (const p of punkter || []) {
      // A folder can be called JV400, and is no fan. Three of them made an air handler with nothing in it.
      if (!p || /^(schedule|calendar|trend|structured-view|notification|event-|device|file|program)/.test(String(p.type))) continue;
      const x = tolkPunkt(p); x.sys = sysFor(x);
      if ((!x.art && !(x.rom && p._rom)) || (p.knx && !x.rom)) { hjem(x.sys, p); continue; }
      // Sprinkler points (a shut-off valve, a low-pressure switch, the word itself) are their own system,
      // so they do not pull a whole unnamed group of points with them into a drawing.
      const sprinkler = x.spr || x.art === 'stengeventil';
      const sk = sprinkler ? (x.sys || '-') + '|spr' : x.sys;
      hjem(sk, p);
      if (!systemer.has(sk)) systemer.set(sk, {id: x.sys, hus: x.bygg || '', komp: new Map(), rom: new Set(), romData: new Map(), type: sprinkler ? 'sprinkler' : ''});
      const s = systemer.get(sk);
      if (x.rom) {
        s.rom.add(x.rom);
        if (!s.romData.has(x.rom)) s.romData.set(x.rom, nyttRom(x));
        iRommet(s.romData.get(x.rom), p, x);
        continue;
      }
      if (x.art === 'lys') continue;                 // light outside a room is not a part of a plant with pipes or ducts
      const maaling = ['temp', 'trykk', 'difftrykk', 'mengde', 'fukt', 'co2'].includes(x.art);
      // The calculated flow setpoint of a circuit (Utekomp.rAkt) is a setting read as a value; it is kept for the flow sensor.
      if (!s.beregnetSp && typeof p.value === 'number' && /celsius|kelvin|fahrenheit/i.test(String(p.units || ''))
        && /(^|[._])rAkt$|utregnet\s+(settpunkt|setpoint)|calculated\s+setpoint|beregnet\s+settpunkt/i.test(`${p.name || ''} ${p.description || ''}`)) s.beregnetSp = p;
      // A device that names its points in words has hundreds of settings for every reading. Only a point that
      // is read live is a part of the plant, and each one is a part of its own.
      const uten = !x.kode && !x.under;
      if (uten && (fabrikk ? !x.fast || !brukt(p, x) : !levende(p, x))) continue;
      const nokkel = uten && fabrikk ? `f:${x.art}:${x.sted}:${x.hvor}${x.fast.nr ? ':' + x.fast.nr : ''}` : x.kode ? x.kode + (x.under ? '/' + x.under : '') : uten ? 'p:' + p.objid : x.art + ':' + (x.sted || (maaling ? x.hvor : '') || '');
      if (!s.komp.has(nokkel)) {
        s.komp.set(nokkel, {nokkel, sys: x.sys, kode: x.kode ? (x.under ? '' : x.kode) : '', eier: x.under ? x.kode : '',
          art: x.art, sted: '', hvor: '', beskr: '', pkt: {alarm: [], annet: []}});
        // The CO2 that stands under the name of the fans is not a fan, and it is not in the supply air because their number begins with a four.
        if (x.under && x.art === 'co2') Object.assign(s.komp.get(nokkel), {merkeTekst: 'CO2', sted: 'avtrekk'});
      }
      const k = s.komp.get(nokkel);
      if (x.fast && x.fast.ogsaa) ogsaa.push([s, x, p]);
      if (!k.sted && x.sted) k.sted = x.sted;
      if (!k.hvor && x.hvor) k.hvor = x.hvor;
      if (x.spr) k.spr = true;
      if (x.fast && x.rolle !== 'alarm') k.valgfri = k.valgfri !== false && !!(x.fast.valgfri || (x.fast.mb && p.modbus));
      if (x.fast && x.fast.type && noe(p)) k.vtype = x.fast.type;
      if (x.fast && x.fast.kalt) k.kalt = x.fast.kalt;
      // The part is named by its own reading or signal. A setting that happens to come first (a curve point under
      // a valve) must not name it, or the valve is read as a setting and left out of the drawing.
      // Texts are copied from point to point: the run signal of a pump can be called «Tur VP1». The one that says pump is the pump's.
      const rang = (x.rolle === 'pv' ? 3 : ['paadrag', 'drift', 'start'].includes(x.rolle) ? 2 : 1) + (x.art === 'pumpe' && /pump/i.test(x.beskr) ? 1.5 : 0);
      if (x.beskr && rang > (k.beskrRang || 0)) { k.beskr = x.beskr.split(' - ')[0].trim(); k.beskrRang = rang; }
      if (x.rolle === 'sp') (k.spAlle = k.spAlle || []).push({p, sted: x.sted});
      if (x.rolle === 'alarm') k.pkt.alarm.push(p);
      else if (x.rolle === 'annet' || x.rolle === 'innstilling') k.pkt.annet.push(p);
      else if (!k.pkt[x.rolle]) { k.pkt[x.rolle] = p; if (x.fast && x.fast.nest) (k.nest = k.nest || {})[x.rolle] = true; }
      // The regulator stands in for the output of the wheel in a unit that has no wheel, and nowhere else
      else if (k.nest && k.nest[x.rolle] ? noe(p) || !noe(k.pkt[x.rolle]) : x.fast && x.fast.nest && noe(p) && !noe(k.pkt[x.rolle])) { k.pkt.annet.push(k.pkt[x.rolle]); k.pkt[x.rolle] = p; k.nest = {...k.nest, [x.rolle]: !!x.fast.nest}; }
      else if (x.rolle === 'pv' && k.pkt.pv.type !== 'analog-input' && p.type === 'analog-input') { k.pkt.annet.push(k.pkt.pv); k.pkt.pv = p; }
      else k.pkt.annet.push(p);
    }
    // One point that speaks for two parts: the step both fans run at, and the air that says the fan is running
    for (const [s, x, p] of ogsaa) {
      const o = x.fast.ogsaa, n = `f:${o.art}:${o.sted}:`;
      if (!s.komp.has(n)) s.komp.set(n, {nokkel: n, sys: x.sys, kode: '', eier: '', art: o.art, sted: o.sted, hvor: '', beskr: '', pkt: {alarm: [], annet: []}});
      const k = s.komp.get(n); if (!k.pkt[o.rolle]) k.pkt[o.rolle] = p;
    }
    if (fabrikk === 'corrigo3') corrigoUt(punkter, systemer);
    for (const s of systemer.values()) { for (const r of s.romData.values()) romFerdig(r); for (const k of s.komp.values()) if (k.pkt.start && k.pkt.drift) window.nabeTolk.settPar(k.pkt.start, k.pkt.drift, () => gaarSelv(k)); }
    const ut = [];
    for (const [sk, s] of systemer) {
      s.alle = hjemme.get(sk) || [];
      const arter = new Set([...s.komp.values()].map(k => k.art));
      s.type = s.type || slaa(O.SYSTEM, s.id.replace('.', '')) || '';
      // 310 is water and drain in general; it is a sprinkler system only where a point says so (a shut-off valve, the word).
      if (s.type === 'sprinkler' && /^310/.test(s.id) && ![...s.komp.values()].some(k => k.spr || k.art === 'stengeventil')) s.type = 'sanitaer';
      const harVent = O.VENT.some(a => arter.has(a)) && arter.has('vifte');
      const harVarme = O.VARME.some(a => arter.has(a));
      if (s.type === 'ventilasjon' && !harVent) s.type = arter.has('spjeld') || arter.has('vav') ? 'ventilasjon-rom' : '';
      // Sprinkler is its own kind of system, by number (310, 33x) or by what the points say. A shut-off
      // valve (SM) belongs to it and never to a heating or cooling circuit.
      if (!s.type || s.type === 'sd' || s.type === 'el') s.type = harVent ? 'ventilasjon' : harVarme ? 'varme' : '';
      // A plant with no number in its tags that has pipes and pumps and only a relay or two for a fan (an emergency
      // fan in the same room) is not an air handler. No live air reading, no air handler: it is circuits.
      if (s.type === 'ventilasjon' && !s.id) {
        const alleK = [...s.komp.values()], luftSted = ['inntak', 'tilluft', 'avtrekk', 'avkast', 'etter'];
        const levendeLuft = alleK.some(k => (k.pkt.pv || k.pkt.paadrag) && (['vifte', 'filter', 'gjenvinner', 'spjeld'].includes(k.art) || (k.art === 'temp' && luftSted.includes(k.sted))));
        const rorDeler = alleK.filter(k => ['ekspansjon', 'ventil', 'pumpe'].includes(k.art) || (k.sted === 'tur' && (k.pkt.pv || k.pkt.paadrag))).length;
        if (!levendeLuft && rorDeler >= 3) {
          const kald = alleK.filter(k => /kj[øo]l|cool|chill|baffel/i.test(k.beskr || '')).length, varm = alleK.filter(k => /varme|heat|fjernvarme|radiator/i.test(k.beskr || '')).length;
          s.type = kald >= varm ? 'kjoling' : 'varme';
        }
      }
      // A machine that makes warm water in the winter and cold in the summer is what it makes now.
      if (F.maskin && !s.id && s.komp.size) { s.maskin = window.nabeMaskin.ordne(s); if (s.maskin) s.type = s.maskin.varmer ? 'varme' : 'kjoling'; }
      if (!s.id && enhetsnavn && !s.maskin && (s.type === 'varme' || s.type === 'kjoling')) { const nr = nrAvEnhet(enhetsnavn); if (/^3[57]/.test(nr)) s.type = 'kjoling'; else if (/^32/.test(nr)) s.type = 'varme'; }
      // A setpoint that hangs on the system itself, or on a fan, belongs to the sensor it is the setpoint for.
      const alle = [...s.komp.values()];
      // «SB401.JP_DO, Varmebatteri, JP401 Pumpestart»: in the program the pump hangs under the valve, and the words say what it is called.
      // Then it is called that, and what else stands under that tag (a switch, a reset) is about the same pump.
      for (const k of alle.filter(k => !k.kode && k.eier && O.KODE[String(k.nokkel).split('/')[1]] === k.art)) {
        const merker = new Set(Object.values(k.pkt).flat().filter(Boolean).flatMap(p => String(p.description || '').match(/\b[A-Z]{2}\d{2,4}\b/g) || []).filter(m => m !== k.eier && O.KODE[m.slice(0, 2)] === k.art));
        if (merker.size !== 1) continue;
        k.kode = [...merker][0];
        const i = alle.findIndex(z => z !== k && z.nokkel === k.kode), z = i < 0 ? null : alle.splice(i, 1)[0];
        for (const [r, q] of Object.entries(z ? z.pkt : {})) { if (Array.isArray(q)) k.pkt[r].push(...q); else if (!k.pkt[r]) k.pkt[r] = q; else k.pkt.annet.push(q); }
      }
      // «SK43.LX_AO», «SK43.Virkningsgrad»: the damper that leads the air past the plates is the recovery unit, and not a damper beside it.
      for (const k of alle.filter(k => k.art === 'gjenvinner' && k.eier && !k.kode)) {
        const i = alle.findIndex(z => z !== k && z.nokkel === k.eier && ['spjeld', 'omformer', 'vav'].includes(z.art)); if (i < 0) continue;
        const z = alle.splice(i, 1)[0]; k.kode = k.eier; k.eier = '';
        for (const [r, q] of Object.entries(z.pkt)) { if (Array.isArray(q)) k.pkt[r].push(...q); else if (!k.pkt[r]) k.pkt[r] = q; else k.pkt.annet.push(q); }
      }
      // LR400 beside JV400 is what turns that fan, and no recovery unit: that one has an output, or says how much it gives. Which way its contact
      // goes is not known, so it is shown with the fan and nothing is claimed by it.
      if (!s.hus) for (const k of alle.filter(k => /^LR[45]\d/.test(k.kode) && k.art === 'gjenvinner' && !k.pkt.paadrag && !k.pkt.virkningsgrad)) {
        k.art = 'omformer'; const v = alle.find(z => z.art === 'vifte' && z.kode === 'JV' + k.kode.slice(2)); if (!v) continue;
        v.pkt.annet.push(...Object.values(k.pkt).flat().filter(Boolean)); alle.splice(alle.indexOf(k), 1);
      }
      // Relays and other loose codes do not make a plant coded; only real parts (a fan, a sensor, a valve) do.
      const kodet = alle.filter(k => (k.kode || k.eier) && !['system', 'effekt', 'tank'].includes(k.art)).length >= 3;
      for (const k of alle) {
        const giver = k.art === 'system' || k.art === 'vifte' || (kodet && !k.kode && !k.eier);
        if (!giver) continue;
        for (const c of k.spAlle || []) {
          let m = slaa(MAALT, String(c.p.units || '').toLowerCase());
          // A fan that is to keep 500 degrees is to keep 500 pascals: somebody picked the wrong unit.
          if (m === 'temp' && k.art === 'vifte' && typeof c.p.value === 'number' && Math.abs(c.p.value) > 60) m = 'trykk';
          const maal = alle.find(z => z !== k && z.art === m && !z.pkt.sp && z.pkt.pv && (z.kode || !kodet)
            && (k.art === 'vifte' ? sideAv(z) === sideAv(k) : !!c.sted && z.sted === c.sted));
          if (maal) { maal.pkt.sp = c.p; if (k.pkt.sp === c.p) delete k.pkt.sp; }
        }
      }
      // A regulator's setpoint that is read as an input belongs to the reading it regulates: the same kind of
      // thing at the same place. Without a match it is left out, a setpoint alone is not a part of the plant.
      const spFoerst = [...alle].sort((a, b) => (b.pkt.sp && b.pkt.sp.value ? 1 : 0) - (a.pkt.sp && a.pkt.sp.value ? 1 : 0));
      for (const k of spFoerst) {
        if (!String(k.nokkel).startsWith('p:') || !k.pkt.sp || k.pkt.pv || k.pkt.paadrag) continue;
        if (!k.sted || !['temp', 'trykk', 'difftrykk', 'mengde', 'fukt', 'co2'].includes(k.art)) continue;
        if (k.art === 'temp' && k.pkt.sp.value === 0) { k.sluk = true; continue; }
        const kand = alle.filter(z => z !== k && String(z.nokkel).startsWith('p:') && z.art === k.art && z.sted === k.sted && z.pkt.pv && !z.pkt.sp);
        const maal = kand.find(z => typeof z.pkt.pv.value === 'number' && z.pkt.pv.value !== 0) || kand[0];
        if (maal) { maal.pkt.sp = k.pkt.sp; k.sluk = true; }
      }
      // Where the plant names its parts with codes, a point without one is a setting of the
      // program, not a part of the plant: it has given away its setpoint above and is left out.
      if (fabrikk && !s.maskin) kjopt(alle);
      s.komp = alle.filter(k => k.art !== 'system' && !k.sluk && (!kodet || k.kode || k.eier || /^[pf]:/.test(k.nokkel))
        && !(String(k.nokkel).startsWith('p:') && k.pkt.sp && !k.pkt.pv && !k.pkt.paadrag && !k.pkt.drift && !k.pkt.start && !k.pkt.alarm.length));
      // A heating or cooling circuit's valve often carries the calculated flow setpoint (Utekomp.rAkt, "Utregnet settpunkt"):
      // it is the setpoint of the flow sensor, so the flow sensor shows it.
      if (s.type === 'varme' || s.type === 'kjoling') {
        const beregnet = s.beregnetSp;
        const turK = s.komp.filter(k => k.art === 'temp' && k.pkt.pv && !k.pkt.sp && retningAv(k) === 'tur' && k.sted !== 'rom')
          .sort((a, b) => (b.kode ? 1 : 0) - (a.kode ? 1 : 0))[0];
        if (beregnet && turK) turK.pkt.sp = beregnet;
      }
      if (s.komp.length || s.rom.size) ut.push(s);
    }
    return ut.sort((a, b) => a.id.localeCompare(b.id, 'no', {numeric: true}));
  }

  /* What a point is does not change when its value does, and the parts hold on to the points themselves. So the systems of a device
     are worked out once and kept, and what they read is what was read last. Every half minute or so they are worked out again all
     the same: a few choices lean on a value (a setpoint of 0, a sensor with nothing on it). */
  const BYGD = new WeakMap();
  /* A device that has been read before has its names at once and its values a moment later. A factory-made unit is known by its values too: a sensor
     that reads nothing is one that is not there. Worked out in between, it had none, and was never drawn. */
  const medVerdi = (l) => { let n = 0; for (const p of l) if (p && p.value !== null && p.value !== undefined) n++; return n; };
  function systemeneI(punkter, enhetsnavn = '') {
    const h = BYGD.get(punkter), naa = performance.now();
    // Turned back in time (nabe-tid.js) there is much that is not known, and the plant is still built the way it is built.
    if (h && h.n === punkter.length && h.navn === enhetsnavn && (iFortid() || (naa < h.til && (h.med === h.n || medVerdi(punkter) <= h.med)))) return h.ut;
    const ut = byggSystemer(punkter, enhetsnavn);
    BYGD.set(punkter, {n: punkter.length, navn: enhetsnavn, til: naa + 20000 + Math.random() * 20000, med: medVerdi(punkter), ut});
    return ut;
  }

  /* The part a point belongs to, and where the drawing has put it. The table and the search ask here, so a sensor is called the same there
     as it is where it is drawn. `sys` is the system the controller is named after, for a tag that has none. */
  const DELER = new WeakMap(), INGEN_DEL = {k: null, plass: '', sys: ''};
  function delFor(p, ip) {
    const l = ip && typeof S !== 'undefined' ? S.cache[ip] : null, d = l && (DELER.sist && DELER.sist.address === ip && S.devices.includes(DELER.sist) ? DELER.sist : S.devices.find((x) => x.address === ip)); if (!d) return INGEN_DEL;
    DELER.sist = d; const sy = systemeneI(l, d.object_name); let m = DELER.get(sy);
    if (!m) {
      m = {per: new Map(), uten: {...INGEN_DEL, sys: nrAvEnhet(d.object_name)}}; DELER.set(sy, m);
      for (const s of sy) {
        const st = s.type === 'ventilasjon' ? stasjoner(s.komp, ip) : null, vann = s.type === 'varme' || s.type === 'kjoling';
        for (const k of s.komp) { const h = {k, plass: k.sted === 'batteriretur' ? k.sted : st ? st.get(k) || '' : vann && MAAL.includes(k.art) && !['ute', 'rom'].includes(k.sted) ? retningAv(k) : '', sys: s.id || m.uten.sys}; for (const q of Object.values(k.pkt).flat()) if (q) m.per.set(q, h); }
      }
    }
    return m.per.get(p) || m.uten;
  }

  /* Which duct, or which pipe. "4" and "5" are what the number says when no word does. */
  function sideAv(k) {
    if (['tilluft', 'inntak', 'ettergjenvinner', '4', 'tur'].includes(k.sted)) return 'til';
    if (['avtrekk', 'avkast', '5', 'retur'].includes(k.sted)) return 'fra';
    return '';
  }

  /* ====== tegning ======================================================
     Everything below draws. The interpreter above knows nothing about it. */

  const NAVN = {
    inntak: ['Inntak', 'Intake'], tilluft: ['Tilluft', 'Supply'], avtrekk: ['Avtrekk', 'Extract'], avkast: ['Avkast', 'Exhaust'],
    ettergjenvinner: ['Etter gjenvinner', 'After recovery'], batteriretur: ['Retur batteri', 'Coil return'],
    ute: ['Ute', 'Outdoor'], tur: ['Tur', 'Flow'], retur: ['Retur', 'Return'], rom: ['Rom', 'Room'],
  };
  const ART = {
    temp: ['Temperatur', 'Temperature'], trykk: ['Trykk', 'Pressure'], difftrykk: ['Difftrykk', 'Diff. pressure'], mengde: ['Mengde', 'Flow'],
    fukt: ['Fukt', 'Humidity'], co2: ['CO2', 'CO2'], vifte: ['Vifte', 'Fan'], pumpe: ['Pumpe', 'Pump'], ventil: ['Ventil', 'Valve'],
    spjeld: ['Spjeld', 'Damper'], filter: ['Filter', 'Filter'], gjenvinner: ['Gjenvinner', 'Recovery'], varmebatteri: ['Varmebatteri', 'Heating coil'],
    kjolebatteri: ['Kjølebatteri', 'Cooling coil'], royk: ['Røyk', 'Smoke'], frost: ['Frost', 'Frost'], varmepumpe: ['Varmepumpe', 'Heat pump'],
    elkjel: ['Elkjel', 'Electric boiler'], tank: ['Tank', 'Tank'], veksler: ['Veksler', 'Exchanger'], energimaaler: ['Energimåler', 'Energy meter'],
    bevegelse: ['Bevegelse', 'Motion'], vav: ['VAV', 'VAV'], kjel: ['Kjel', 'Boiler'], varmekabel: ['Varmekabel', 'Heating cable'],
    stengeventil: ['Stengeventil', 'Shutoff valve'], strom: ['Vannstrøm', 'Water flow'], kuldekrets: ['Kuldekrets', 'Refrigerant circuit'], ekspansjon: ['Ekspansjonskar', 'Expansion vessel'], avgasser: ['Avgasser', 'Degasser'], kompressor: ['Kompressor', 'Compressor'], radiator: ['Radiator', 'Radiator'], omformer: ['Omformer', 'Drive'], fjernvarme: ['Fjernvarme', 'District heating'],
  };
  const tn = (tabell, k) => tabell[k] ? T(tabell[k][0], tabell[k][1]) : k;
  // In a drawing the label has a few centimetres: the code when there is one, else a short word.
  const KORT = {temp: ['Temp', 'Temp'], varmebatteri: ['Varme', 'Heating'], kjolebatteri: ['Kjøling', 'Cooling'], difftrykk: ['ΔP', 'ΔP']};
  // The valve of a circuit that is called by name is the valve, and the name is the circuit's: it stands over it. The valve of a coil is known by its coil.
  const kursEier = (k) => (k.eier && ['ventil', 'pumpe'].includes(k.art) && !/\d|VB$|KB$|VGV$/.test(k.eier) ? k.eier : '');
  const merke = (k) => k.merkeTekst || (k.kalt ? T(...k.kalt) : '') || k.kode || (kursEier(k) ? '' : k.eier) || (['temp', 'fukt', 'co2'].includes(k.art) && k.sted && NAVN[k.sted] ? tn(NAVN, k.sted) : tn(KORT[k.art] ? KORT : ART, k.art));

  function iHaand(k) {
    return venderSier(k.pkt.vender) ?? Object.values(k.pkt).flat().some(p => p && (p.status || []).includes('overridden'));
  }
  // A valve or a damper in a room that somebody has taken over. It stands in no drawing, and is easily forgotten.
  const romHaand = (r) => (r.vendere || []).filter(p => venderSier(p) === true || (p.status || []).includes('overridden'));
  const romAlarm = (r) => (r.alle || []).filter(p => hasFlag(p, 'in-alarm'));
  const HAANDTEGN = '<i class="hj-haand" aria-hidden="true">H</i>';
  // What a part with nothing but alarm points is said to be: in alarm, ok, or what the contact reads where that is all there is to know.
  const vaktOrd = (k) => (iAlarm(k) ? T('alarm', 'alarm') : k.pkt.alarm.every(p => alarmstand(p) === false) ? 'ok' : verdi(k.pkt.alarm.find(p => alarmstand(p) !== false)));
  const iAlarm = (k) => (!!k.iAlarm && k.iAlarm()) || Object.values(k.pkt).flat().some(p => p && hasFlag(p, 'in-alarm'));
  // What stands in alarm in one system, and what such a point is called where there is room for words: its description, without the class in front.
  const alarmerI = (s) => s.alle.filter(p => hasFlag(p, 'in-alarm'));
  // How many of them the controller has set no flag for. Said where the number is explained.
  const alarmSignaler = (punkter) => (punkter || []).reduce((n, p) => n + (staarIAlarm(p) && !(p.status || []).includes('in-alarm') ? 1 : 0), 0);
  const iFeil = (k) => Object.values(k.pkt).flat().some(p => p && (p.status || []).includes('fault'));
  /* What a part reads of itself says more than a contact nobody has wired. A pump at 50 Hz that moves 1.2 m³ an hour runs, whatever its run
     signal says, and it was told of as one that had been started and stood still. */
  const LESER_AT = /(?:^|[._\s])(?:agg[ab]_)?(hz|power|effekt|rpm|turtall|flow|mengde|rel_?perf|str[øo]m|current)$/i;
  const gaarSelv = (k) => [...k.pkt.annet, k.pkt.pv, k.pkt.paadrag].some(p => p && typeof p.value === 'number' && LESER_AT.test(p.name || '') && p.value > (/flow|mengde/i.test(p.name) ? .05 : /^kw$/i.test(p.unit_symbol || '') ? .005 : 1));
  // The parts of a heat pump or a chiller know it from each other (nabe-maskin.js): a compressor runs when the circuit it sits in does.
  const delMeldt = (k) => { if (k.gaar) return k.gaar(); const m = meldtDrift(k.pkt.drift); return m === false && (k.art === 'pumpe' || k.art === 'vifte') && gaarSelv(k) ? true : m; };
  const iDrift = (k) => delMeldt(k) ?? (paa(k.pkt.start) || (!!k.pkt.paadrag && typeof k.pkt.paadrag.value === 'number' && k.pkt.paadrag.value > 0.5));
  // It has been told to run, on the output that starts it, and says that it does not.
  const skalGaa = (k) => (k.art === 'pumpe' || k.art === 'vifte') && !!k.pkt.start && k.pkt.start.type === 'binary-output' && paa(k.pkt.start) && delMeldt(k) === false;
  // The point a click lands on: the reading for a sensor, the signal for a machine.
  const MASKIN = ['vifte', 'pumpe', 'ventil', 'stengeventil', 'spjeld', 'gjenvinner', 'varmebatteri', 'kjolebatteri'];
  const hoved = (k) => (k.gaar && (k.pkt.status || k.pkt.tilstand)) || (MASKIN.includes(k.art) ? (k.pkt.paadrag || k.pkt.drift || k.pkt.start || k.pkt.pv) : (k.pkt.pv || k.pkt.paadrag || k.pkt.drift || k.pkt.start))
    || k.pkt.virkningsgrad || k.pkt.alarm[0] || k.pkt.vender || k.pkt.sp || k.pkt.annet[0] || (k.kalt && Object.values(k.pkt).flat().find(Boolean));
  const tittel = (k) => [k.kalt ? T(...k.kalt) : k.kode || k.eier, k.kalt ? '' : k.beskr, ...Object.entries(k.pkt).filter(([r, p]) => p && !Array.isArray(p))
    .map(([r, p]) => { const n = ROLLENAVN[r] ? T(...ROLLENAVN[r]) : window.nabeTolk.sagt(tolkPunkt(p)); return n ? `${n}: ${verdi(p)}` : ''; }).filter(Boolean),
    k.pkt.alarm.length ? `${k.pkt.alarm.length} ${T('alarmpunkt', k.pkt.alarm.length === 1 ? 'alarm point' : 'alarm points')}` : ''].filter(Boolean).join('\n');

  /* --- drawing primitives. All sizes in the drawing's own units. --- */
  const klasser = (k, mer) => `sk-k${iAlarm(k) ? ' alarm' : iFeil(k) ? ' feil' : ''}${iHaand(k) ? ' haand' : ''}${iDrift(k) ? ' drift' : ''}${mer ? ' ' + mer : ''}`;
  const gruppe = (k, mer, inni) => {
    const h = hoved(k);
    return `<g class="${klasser(k, mer)}" data-o="${esc(h ? h.objid : '')}" tabindex="0" role="button" aria-label="${esc(tittel(k) || merke(k))}">${inni}</g>`;
  };
  const tekst = (x, y, t, kl, anker) => `<text x="${x}" y="${y}" class="${kl}" text-anchor="${anker || 'middle'}">${esc(t)}</text>`;
  const haandMerke = (k, x, y) => iHaand(k) ? `<g class="sk-hm"><rect x="${x - 9}" y="${y - 8}" width="18" height="13" rx="3"/><text x="${x}" y="${y + 2}" text-anchor="middle">${T('H', 'H')}</text></g>` : '';
  const varsel = (k, x, y) => iAlarm(k) ? `<path class="sk-am" d="M${x} ${y - 7}l7 12h-14z"/>` : '';

  /* A sensor: a short stem off the duct or pipe, a small ring with its letter, and its numbers. */
  function foler(k, x, y, opp, bokstav) {
    const r = opp ? -1 : 1, cy = y + r * 28;
    const linjer = [k.pkt.pv ? verdi(k.pkt.pv) : (k.pkt.alarm.length ? vaktOrd(k) : ''), k.pkt.sp ? verdi(k.pkt.sp) : ''].filter(Boolean);
    const ty = opp ? cy - 18 - (linjer.length) * 16 : cy + 28;
    return gruppe(k, 'foler', `<line class="sk-stilk" x1="${x}" y1="${y}" x2="${x}" y2="${cy - r * 10}"/><circle class="sk-ring" cx="${x}" cy="${cy}" r="10"/>
      ${tekst(x, cy + 4, bokstav, 'sk-bok')}${tekst(x, ty, merke(k), 'sk-kode')}
      ${linjer[0] ? tekst(x, ty + 16, linjer[0], 'sk-v') : ''}${linjer[1] ? tekst(x, ty + 32, linjer[1], 'sk-sp') : ''}${varsel(k, x + 16, cy)}`);
  }

  /* A fan or a pump: a circle with the direction of flow in it. */
  function rotor(k, x, y, retning, r) {
    r = r || 20;
    const pil = retning === 'v' ? `M${x + r * .55} ${y - r * .62}L${x - r * .7} ${y}L${x + r * .55} ${y + r * .62}z`
      : retning === 'o' ? `M${x - r * .62} ${y + r * .55}L${x} ${y - r * .7}L${x + r * .62} ${y + r * .55}z`
      : `M${x - r * .55} ${y - r * .62}L${x + r * .7} ${y}L${x - r * .55} ${y + r * .62}z`;
    const p = k.pkt.paadrag || k.pkt.pv;
    return gruppe(k, 'rotor', `<circle class="sk-kropp" cx="${x}" cy="${y}" r="${r}"/><path class="sk-pil" d="${pil}"/>
      ${tekst(x, y - r - 25, merke(k), 'sk-kode')}${p ? tekst(x, y - r - 9, verdi(p), 'sk-v') : ''}${haandMerke(k, x + r, y + r - 2)}${varsel(k, x - r - 2, y - r + 4)}`);
  }
  /* A box across the duct, with what it is drawn inside. */
  function boks(k, x, y, h, type) {
    const b = 34, x0 = x - b / 2, y0 = y - h / 2;
    const inni = type === 'filter' ? `<path class="sk-strek" d="M${x0} ${y0}L${x0 + b} ${y0 + h / 3}L${x0} ${y0 + 2 * h / 3}L${x0 + b} ${y0 + h}"/>`
      : type === 'spjeld' ? `<line class="sk-strek" x1="${x}" y1="${y0 + 7}" x2="${x}" y2="${y0 + h - 7}" transform="rotate(${iDrift(k) ? 0 : 62} ${x} ${y})"/><circle class="sk-dot" cx="${x}" cy="${y}" r="2.4"/>`
      : `<line class="sk-strek" x1="${x - 7}" y1="${y}" x2="${x + 7}" y2="${y}"/>${type === 'varmebatteri' ? `<line class="sk-strek" x1="${x}" y1="${y - 7}" x2="${x}" y2="${y + 7}"/>` : ''}`;
    const p = k.pkt.paadrag || (type === 'filter' ? k.pkt.pv : null) || (type === 'spjeld' ? (k.pkt.start || k.pkt.drift) : null);
    const v = p ? verdi(p) : (k.pkt.alarm.length ? vaktOrd(k) : '');
    return gruppe(k, type, `<rect class="sk-kropp" x="${x0}" y="${y0}" width="${b}" height="${h}" rx="5"/>${inni}
      ${tekst(x, y0 - 24, merke(k), 'sk-kode')}${v ? tekst(x, y0 - 8, v, 'sk-v') : ''}${haandMerke(k, x0 + b, y0 + h - 2)}${varsel(k, x0 - 2, y0 + 4)}`);
  }
  function ventil(k, x, y, staaende) {
    const d = staaende ? `M${x - 8} ${y - 10}L${x + 8} ${y - 10}L${x - 8} ${y + 10}L${x + 8} ${y + 10}z` : `M${x - 10} ${y - 8}L${x - 10} ${y + 8}L${x + 10} ${y - 8}L${x + 10} ${y + 8}z`;
    const p = k.pkt.paadrag || k.pkt.pv;
    return gruppe(k, 'ventil', `<path class="sk-kropp" d="${d}"/>${tekst(x + 18, y - 2, merke(k), 'sk-kode', 'start')}${p ? tekst(x + 18, y + 14, verdi(p), 'sk-v', 'start') : ''}${haandMerke(k, x - 16, y + 2)}${varsel(k, x - 16, y - 12)}`);
  }

  /* ------------------------------------------------------------- the AHU */
  /* The air path is a row of stations: intake, after the recovery unit, supply
     on one duct, extract and exhaust on the other. Every part is put at the
     station its name and description name. A station holds as many parts as it
     has, each with room of its own; the drawing grows to fit, and neighbouring
     sensors take turns hanging outside the duct and in the gap between the two,
     so nothing is ever drawn on top of anything else. */
  const MAAL = ['temp', 'trykk', 'difftrykk', 'mengde', 'fukt', 'co2', 'royk', 'bevegelse'];
  const harLevende = (k) => !!(k.pkt.pv || k.pkt.paadrag || k.pkt.drift || k.pkt.start || k.pkt.alarm.length || k.pkt.virkningsgrad);
  const ARTRANG = {temp: 0, fukt: 1, trykk: 2, difftrykk: 2, mengde: 3, co2: 4, royk: 5, bevegelse: 6};

  /* Which station of the air path each part belongs to, and on what grounds. The words of the
     description come first, since that is what the plant says. Where there are none, the tag
     number does: 4xx sensors follow the supply air from intake to supply, 5xx follow the extract
     air from the room to the exhaust, 6xx are the room. And where the number alone leaves
     several sensors to place (RT50, RT51, RT52), what they read decides, the way a technician
     would: the exhaust lies between the outdoor and the extract temperature, a sensor far hotter
     than any air is the water of the coil, the supply is where the setpoint is.
     The grounds are kept in `basis` for the list of tags under the drawing. */

  /* What a number means in this plant. One builder calls the intake RT40, the next RT401 with the supply in RT400, and RT505 is the extract
     here and the water out of the heating coil there. In one unit the readings can fall together. Over all the units of a plant, on a day
     that is cold enough, they do not: the intake reads what it is outside, no air is 40 degrees, and the exhaust has given its heat away.
     Each reading that settles it by itself is a vote for its number, what the words say somewhere in the plant is worth three, and the
     number means the same in every unit. It is remembered with the plant, for on a warm day in May nothing can be told from anything. */
  const NUMRE = new Map(), NUMNAVN = 'nabe.numre';
  const nettet = (ip) => String(ip || '').split(':')[0].split('.').slice(0, 3).join('.');
  // Two builders in one plant number each in their own way, and write their tags each in their own way too: s36041.RT401 beside 360.001-RT401.
  const skrift = (navn) => String(navn || '').split('/').pop().replace(/\d+/g, '9').replace(/[A-Za-zÆØÅæøå]+/g, 'a');
  function numreneAv(enheter) {
    const stemt = new Map(), st = (nr, hva, n = 1) => { const m = stemt.get(nr) || {}; m[hva] = (m[hva] || 0) + n; stemt.set(nr, m); };
    const E = enheter.map((e) => { const ok = e.l.filter(([, v]) => v > -40 && v < 95 && v !== 0); return {...e, sider: ['4', '5'].map((s) => ok.filter(([nr]) => nr[0] === s))}; });
    // The water first. A number that reads it once in four units is the water in all of them: a coil that is shut has the water at 20 degrees too.
    // And where two units read more than 35 it is not air in any, for no extract is that warm. The supply can be, behind an electric coil and a fan that stands.
    for (const e of E) for (const l of e.sider) for (const x of l) { const til = x[0][0] === '4'; st(x[0], x[1] > (til ? 40 : 33) || (!til && x[1] >= 27 && l.every((y) => y === x || y[1] < x[1] - 5)) ? 'vann' : 'luft'); if (x[1] > (til ? 45 : 35)) st(x[0], 'hett'); }
    for (const e of E) for (const [nr, hva] of e.ord || []) st(nr, hva === 'vann' ? 'vann' : 'luft', 3);
    const vann = new Set([...stemt].filter(([, m]) => m.vann && (m.hett > 1 || m.vann >= (m.vann + (m.luft || 0)) / 4)).map(([nr]) => nr)), antall = new Map([...vann].map((nr) => [nr, stemt.get(nr).vann]));
    stemt.clear();
    for (const e of E) for (const [nr, hva] of e.ord || []) if (hva !== 'vann') st(nr, hva, 3);
    for (const e of E) {
      const [til, fra] = e.sider.map((l) => l.filter((x) => !vann.has(x[0]) && x[1] < 33).sort((a, b) => a[1] - b[1])), lav = Math.min(...til.concat(fra).map((x) => x[1]));
      const ute = e.ute !== null && e.ute <= lav + 6 ? e.ute : lav < 8 ? lav : null; if (ute === null || ute > 10) continue;
      const n = til.length, m = fra.length, gap = (i) => til[i + 1][1] - til[i][1];
      if (n > 1) {
        if (til[0][1] <= ute + 5 && gap(0) >= 4) st(til[0][0], 'inntak');
        if (til[n - 1][1] >= 14 && gap(n - 2) >= 3) st(til[n - 1][0], 'tilluft');
        til.forEach((x, i) => { if (i && i < n - 1 && gap(i - 1) >= 3 && gap(i) >= 3) st(x[0], 'etter'); });
      }
      // Two that both read what a room has: one is the extract, and the other can be the water of a coil that is hardly in use. That settles nothing.
      if (m > 1 && fra[m - 1][1] >= 15 && fra[m - 1][1] - fra[0][1] >= 4) { st(fra[0][0], 'avkast'); if (fra[m - 1][1] - fra[m - 2][1] >= 2 && fra[m - 2][1] < 17) st(fra[m - 1][0], 'avtrekk'); }
    }
    const ut = new Map([...vann].map((nr) => [nr, ['vann', antall.get(nr)]]));
    // One voice among many units is a unit that stood still, or a sensor that is wrong. In a plant with one or two it is what there is to go by.
    const har = new Map(); for (const e of E) for (const l of e.sider) for (const [nr] of l) har.set(nr, (har.get(nr) || 0) + 1);
    for (const [nr, m] of stemt) { const [hva, k] = Object.entries(m).sort((a, b) => b[1] - a[1])[0], alle = Object.values(m).reduce((a, x) => a + x, 0); if (k / alle >= .6 && (k > 1 || k * 3 > har.get(nr)) && !ut.has(nr)) ut.set(nr, [hva, k]); }
    return ut;
  }
  function numrene(ip, skr = '') {
    const net = nettet(ip) && `${nettet(ip)}|${skr}`, h = NUMRE.get(net), lest = !net || typeof S === 'undefined' ? [] : S.devices.filter((d) => nettet(d.address) === nettet(ip) && S.cache[d.address]);
    if (h && performance.now() < h.til && h.lest === lest.length) return h.ut;
    const ORD = {inntak: 'inntak', ettergjenvinner: 'etter', tilluft: 'tilluft', avtrekk: 'avtrekk', avkast: 'avkast', batteriretur: 'vann'}, enheter = [];
    for (const d of lest) {
      const per = new Map(); let ute = null;
      for (const p of S.cache[d.address]) {
        if (typeof p.value !== 'number' || !/^analog-(input|value)$/.test(p.type) || !/[A-Z]{2}[459]\d{1,2}(?!\d)/.test(p.name)) continue;
        const x = tolkPunkt(p), nr = String(x.kode).replace(/\D/g, ''); if (x.art !== 'temp' || x.rom || x.under || x.rolle !== 'pv' || !nr) continue;
        if (x.sted === 'ute') { if (p.value > -40 && p.value < 40) ute = Math.min(p.value, ute === null ? 99 : ute); continue; }
        if (!/^36/.test(x.sys) || !/^[45]/.test(nr) || skrift(p.name) !== skr) continue;
        if (!per.has(x.sys)) per.set(x.sys, {l: [], ord: []});
        const e = per.get(x.sys); if (!e.l.some((y) => y[0] === nr)) { e.l.push([nr, p.value]); if (ORD[x.sted]) e.ord.push([nr, ORD[x.sted]]); }
      }
      for (const e of per.values()) enheter.push({...e, ute});
    }
    const naa = numreneAv(enheter); let husket = {};
    try { husket = JSON.parse(localStorage.getItem(NUMNAVN) || '{}') || {}; } catch { }
    const gml = husket[net] || {}, ut = new Map(Object.entries(gml).map(([nr, [hva]]) => [nr, hva]));
    let nytt = false;
    // What was seen before stands until more units than then say something else. One unit alone is taken at its word today, and not kept.
    for (const [nr, [hva, n]] of naa) if (!gml[nr] || n >= gml[nr][1] || gml[nr][0] === hva) { ut.set(nr, hva); if (n > 1 && (!gml[nr] || n > gml[nr][1])) { gml[nr] = [hva, n]; nytt = true; } }
    if (nytt) { delete husket[net]; husket[net] = gml; const alle = Object.keys(husket); for (const k of alle.slice(0, Math.max(0, alle.length - 40))) delete husket[k]; try { localStorage.setItem(NUMNAVN, JSON.stringify(husket)); } catch { } }
    NUMRE.set(net, {til: performance.now() + 60000, lest: lest.length, ut});
    return ut;
  }

  function stasjoner(K, ip = SK.ip) {
    const ut = new Map(), basis = new Map();
    ut.basis = basis;
    const sett = (k, st, b) => { ut.set(k, st); basis.set(k, b); };
    const tall = (k) => parseInt(String(k.kode || '').replace(/\D/g, ''), 10) || 0;
    const v1 = (k) => { const p = k.pkt.pv; return p && typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null; };
    for (const k of K) {
      if (k.foer) { [k.sted, k.hvor] = k.foer; k.foer = null; }           // what the readings said the last time is not what the tag says
      const s = k.sted;
      const st = s === 'inntak' || s === 'ute' ? 'inntak' : s === 'ettergjenvinner' ? 'etter' : s === 'tilluft' ? 'tilluft' : s === 'avtrekk' ? 'avtrekk' : s === 'avkast' ? 'avkast' : '';
      if (st) sett(k, st, 'beskrivelse');
    }
    /* The number of a fan says which duct it is in, and nothing more. It used to take a place in the row with the sensors, and where the
       description only said «Vifte Start» a JV401 came out in the middle of it: after the recovery unit, where no fans are drawn. Then it
       was gone, and its neighbour JV501 was there. The same goes for the parts the air passes through: they are drawn by what they are. */
    const uplass = K.filter((k) => k.art === 'temp' && /^[45]$/.test(k.sted) && !ut.has(k) && k.pkt.pv), nummer = uplass.length ? numrene(ip, skrift(uplass[0].pkt.pv.name)) : new Map();
    for (const k of K) {
      const hva = k.art === 'temp' && /^[45]$/.test(k.sted) && !ut.has(k) && k.kode ? nummer.get(String(k.kode).replace(/\D/g, '')) : ''; if (!hva) continue;
      k.siffer = k.sted;
      if (hva === 'vann') { k.foer = [k.sted, k.hvor]; k.sted = 'batteriretur'; if (!k.hvor) k.hvor = 'varmebatteri'; } else sett(k, hva, 'anlegg');
    }
    const EGEN_PLASS = ['frost', 'gjenvinner', 'varmebatteri', 'kjolebatteri', 'radiator', 'ventil', 'stengeventil', 'pumpe', 'omformer'];
    for (const [siffer, orden] of [['4', ['inntak', 'etter', 'tilluft']], ['5', ['avtrekk', 'avtrekk', 'avkast']]]) {
      for (const k of K) if (k.sted === siffer && !ut.has(k) && k.art === 'vifte') { k.siffer = siffer; sett(k, siffer === '4' ? 'tilluft' : 'avtrekk', 'tall'); }
      // The temperatures in a row of their own: a filter with a higher number does not make the only sensor in the supply the one in the intake.
      const her = K.filter(k => k.sted === siffer && !ut.has(k) && !EGEN_PLASS.includes(k.art)).sort((a, b) => tall(a) - tall(b));
      // The ends of the duct are taken where the readings have settled them, and what is left is in between.
      // (What it is out of doors is no sensor in the duct, though it is shown at the intake.)
      const ende = (st) => K.some(k => k.art === 'temp' && k.sted !== 'ute' && ['anlegg', 'beskrivelse'].includes(basis.get(k)) && ut.get(k) === st);
      // The other kinds each by themselves: the damper that opens when the unit starts is in the intake, however low the number of the pressure sensor is.
      for (const l of [...new Set(her.map(k => k.art))].map(a => her.filter(k => k.art === a))) l.forEach((k, i) => {
        k.siffer = siffer;
        // What is read in the duct is read where it goes to the rooms, or comes from them. It is by the temperatures alone that the row is told.
        if (['trykk', 'mengde', 'fukt', 'co2', 'royk'].includes(k.art)) { sett(k, siffer === '4' ? 'tilluft' : 'avtrekk', 'tall'); return; }
        if (k.art === 'temp' && siffer === '5' && ende('avkast')) { sett(k, 'avtrekk', 'tall'); return; }
        if (k.art === 'temp' && siffer === '4' && ende('inntak') && (ende('tilluft') || i < l.length - 1)) { sett(k, 'etter', 'tall'); return; }
        sett(k, l.length === 1 ? (['spjeld', 'filter'].includes(k.art) && siffer === '4' ? 'inntak' : k.art === 'spjeld' ? 'avkast' : siffer === '4' ? 'tilluft' : 'avtrekk')
          : i === 0 ? orden[0] : i === l.length - 1 ? orden[2] : orden[1], 'tall');
      });
    }
    // The values. Reference temperatures come from the sensors the words placed.
    const snitt = (st) => { const v = K.filter(k => k.art === 'temp' && ut.get(k) === st && ['beskrivelse', 'anlegg'].includes(basis.get(k))).map(v1).filter(x => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const tInn = snitt('inntak');
    let tTil = snitt('tilluft');
    const spK = K.find(k => k.art === 'temp' && ut.get(k) === 'tilluft' && k.pkt.sp && typeof k.pkt.sp.value === 'number');
    if (tTil === null && spK) tTil = spK.pkt.sp.value;
    const tAvt = snitt('avtrekk');
    const luft = [tTil, tAvt, tInn].filter(x => x !== null);
    const varmest = luft.length ? Math.max(...luft) : null;
    for (const k of K.filter(k => k.art === 'temp' && basis.get(k) === 'tall')) {
      const v = v1(k);
      if (v === null) continue;
      // far hotter than any air in the unit: it is the water of the coil
      // (and above what supply air ever is: with only an outdoor sensor placed by words, a plain 19 degrees is not coil water)
      if (varmest !== null && v > varmest + 7 && v > 32) { k.foer = [k.sted, k.hvor]; k.sted = 'batteriretur'; if (!k.hvor) k.hvor = 'varmebatteri'; ut.delete(k); basis.delete(k); continue; }
      if (k.siffer === '4' && tInn !== null && tTil !== null) {
        const ny = Math.abs(v - tInn) <= 1.5 ? 'inntak' : Math.abs(v - tTil) <= 1.5 ? 'tilluft' : 'etter';
        if (ny !== ut.get(k)) sett(k, ny, 'verdi');
        else basis.set(k, 'verdi');
      } else if (k.siffer === '5' && tInn !== null && tAvt !== null) {
        // the exhaust has given its heat to the supply air: clearly cooler than the extract
        const ny = Math.abs(v - tAvt) <= 2 ? 'avtrekk' : 'avkast';
        if (ny !== ut.get(k)) sett(k, ny, 'verdi');
        else basis.set(k, 'verdi');
      }
    }
    // A damper that is read as a position and also as a relay: the position is the one to draw.
    for (const stas of new Set(K.filter(k => k.art === 'spjeld' && ut.has(k)).map(k => ut.get(k)))) {
      const her = K.filter(k => k.art === 'spjeld' && ut.get(k) === stas && String(k.nokkel).startsWith('p:'));
      if (her.some(k => k.pkt.paadrag)) for (const k of her) if (!k.pkt.paadrag) ut.delete(k);
    }
    // Parts with no word and no number. A damper or filter sits at the start of the air path,
    // unless it says it belongs to a room or to the recovery unit; fans go by number.
    const vifter = K.filter(k => k.art === 'vifte' && !ut.has(k) && !String(k.nokkel).startsWith('p:')).sort((a, b) => tall(a) - tall(b));
    vifter.forEach((k, i) => sett(k, i === 0 ? 'tilluft' : 'avtrekk', 'tall'));
    // Coded dampers and filters with nothing to go by are put at the start. Without a code, one damper
    // alone is taken for the outdoor air damper; several are not guessed at.
    const uplassert = K.filter(k => !ut.has(k) && (k.art === 'spjeld' || k.art === 'filter') && !k.sted && k.hvor !== 'gjenvinner');
    const utenKode = uplassert.filter(k => String(k.nokkel).startsWith('p:'));
    for (const k of uplassert) if (!String(k.nokkel).startsWith('p:') || (utenKode.length === 1 && k.art === 'spjeld')) sett(k, 'inntak', 'standard');
    // A fan that is read twice (a percentage and a voltage for the same motor): one drawing of it.
    const vifter2 = new Map();
    for (const k of K) if (k.art === 'vifte' && String(k.nokkel).startsWith('p:') && ut.has(k)) { if (!vifter2.has(ut.get(k))) vifter2.set(ut.get(k), k); else if (!vifter2.get(ut.get(k)).pkt.paadrag && k.pkt.paadrag) { ut.delete(vifter2.get(ut.get(k))); vifter2.set(ut.get(k), k); } else ut.delete(k); }
    // "Exhaust fan" is the extract fan and "outdoor air fan" the supply fan: a fan is never at the duct ends.
    for (const k of K) if (k.art === 'vifte') { if (ut.get(k) === 'avkast') ut.set(k, 'avtrekk'); else if (['inntak', 'etter'].includes(ut.get(k))) ut.set(k, 'tilluft'); }
    for (const k of K) if (k.art === 'filter' && String(k.nokkel).startsWith('p:') && k.pkt.pv && k.pkt.pv.value === 0) ut.delete(k);
    // The same reading twice (a plant that reports the outdoor temperature under two names): drawn once.
    const sett2 = new Set();
    for (const k of K) {
      if (!String(k.nokkel).startsWith('p:') || !ut.has(k)) continue;
      const p = k.pkt.pv || k.pkt.paadrag;
      if (!p) continue;
      const nok = ut.get(k) + ':' + k.art + ':' + JSON.stringify(p.value);
      if (sett2.has(nok)) ut.delete(k); else sett2.add(nok);
    }
    const stedArt = new Map();
    for (const k of K) if (String(k.nokkel).startsWith('p:') && ut.has(k) && MAAL.includes(k.art) && k.pkt.pv) {
      const n = ut.get(k) + ':' + k.art;
      if (!stedArt.has(n)) stedArt.set(n, []);
      stedArt.get(n).push(k);
    }
    for (const l of stedArt.values()) if (l.length > 1 && l.some(k => k.pkt.pv.value)) for (const k of l) if (!k.pkt.pv.value) ut.delete(k);
    // Two parts that name the same thing at the same station: the one with something to show wins.
    const grp = new Map();
    for (const k of K) if (MAAL.includes(k.art) && ut.has(k)) { const n = ut.get(k) + ':' + k.art; if (!grp.has(n)) grp.set(n, []); grp.get(n).push(k); }
    for (const l of grp.values()) if (l.length > 1 && l.some(harLevende)) for (const k of l) if (!harLevende(k)) ut.delete(k);
    return ut;
  }

  /* What kind of heat recovery an air handler has. The words of its points say it when they do; otherwise the
     technician picks, and the pick is remembered for that plant. */
  const VEKSLER = [['rotor', ['Roterende', 'Rotary']], ['kryss', ['Kryss', 'Cross-flow']], ['vaeske', ['Væskekoblet', 'Liquid-coupled']]];
  const maskinNavn = (s) => (s.type === 'varme' ? T('Varmepumpe', 'Heat pump') : T('Kjølemaskin', 'Chiller'));
  function vekslerGjetting(gj) {
    if (gj.vtype) return gj.vtype;
    const ord = [gj.beskr, ...Object.values(gj.pkt).flat().filter(Boolean).map(p => `${p.name || ''} ${p.description || ''}`)].join(' ').toLowerCase();
    if (/kryss|cross|plate|plateveksler|motstrøm|counter\s*flow/.test(ord)) return 'kryss';
    if (/væske|glykol|glycol|run[\s-]*around|batterigjenvinn|liquid/.test(ord)) return 'vaeske';
    return 'rotor';
  }
  const vekslerLagret = () => { try { return JSON.parse(localStorage.getItem('nabe.veksler') || '{}'); } catch { return {}; } };
  const vekslerNokkel = (s) => `${SK.ip}|${s.id || ''}`;
  function tegnAggregat(s, vtypeValgt, bareDelene) {
    const K = s.komp, tatt = new Set();
    const st = stasjoner(K);
    const en = (f) => { const k = K.find(k => !tatt.has(k) && f(k)); if (k) tatt.add(k); return k; };
    const alle = (f) => { const l = K.filter(k => !tatt.has(k) && f(k)); l.forEach(k => tatt.add(k)); return l; };
    const sorter = (a, b) => (ARTRANG[a.art] ?? 9) - (ARTRANG[b.art] ?? 9) || String(a.kode).localeCompare(String(b.kode), 'no', {numeric: true});
    const ved = (stas, f) => alle(k => st.get(k) === stas && f(k));
    // An unnamed temperature input that reads exactly zero is an input with nothing on it.
    const tom = (k) => String(k.nokkel).startsWith('p:') && k.pkt.pv && (
      (k.art === 'temp' && (k.pkt.pv.value === 0 || k.pkt.pv.value <= -40 || k.pkt.pv.value >= 200))
      || (['fukt', 'co2'].includes(k.art) && k.pkt.pv.value === 0));
    // A station has room for a handful of sensors: the ones with a reading, temperatures first. The rest are
    // listed under the drawing, not squeezed in.
    const topp6 = new Set();
    for (const stas of new Set([...st.values()])) {
      K.filter(k => st.get(k) === stas && MAAL.includes(k.art) && harLevende(k) && !tom(k))
        .sort((a, b) => ((b.pkt.pv && b.pkt.pv.value) ? 1 : 0) - ((a.pkt.pv && a.pkt.pv.value) ? 1 : 0) || (ARTRANG[a.art] ?? 9) - (ARTRANG[b.art] ?? 9))
        .slice(0, 6).forEach(k => topp6.add(k));
    }
    const maalFn = (k) => topp6.has(k);

    const gj = en(k => k.art === 'gjenvinner' && (k.pkt.paadrag || k.pkt.virkningsgrad || k.kode)) || en(k => k.art === 'gjenvinner');
    if (gj) for (const k of K) {
      if (k === gj || tatt.has(k) || k.art !== 'gjenvinner') continue;
      let tok = false;
      for (const rolle of ['virkningsgrad', 'paadrag', 'drift', 'start', 'vender']) if (!gj.pkt[rolle] && k.pkt[rolle]) { gj.pkt[rolle] = k.pkt[rolle]; tok = true; }
      if (tok) tatt.add(k);
    }
    const vtype = vtypeValgt || (gj ? vekslerGjetting(gj) : 'rotor');
    const spoler = [];
    // The water side of each coil: pump, valve, return temperature and frost, by what the words say about the coil.
    const vannFor = (h, forste) => {
      const mine = (k) => k.hvor === h || (forste && !k.hvor);
      return {pumpe: en(k => k.art === 'pumpe' && k.hvor === h) || (forste ? en(k => k.art === 'pumpe' && !k.hvor && harLevende(k)) : null),
              ventil: en(k => k.art === 'ventil' && mine(k)),
              retur: en(k => k.art === 'temp' && k.sted === 'batteriretur' && mine(k)),
              tur: en(k => k.art === 'temp' && k.sted === 'tur' && k.hvor === h && !!k.pkt.pv),
              frost: en(k => k.art === 'frost' && mine(k))};
    };
    const harV = (v) => v && (v.pumpe || v.ventil || v.retur || v.tur || v.frost);
    const MERKE = {forvarme: T('Forvarme', 'Preheat'), varmebatteri: T('Varme', 'Heating'), kjolebatteri: T('Kjøling', 'Cooling'), ettervarme: T('Ettervarme', 'Reheat')};
    // Air passes them in this order: preheater (before the recovery unit), heating, cooling, reheat.
    for (const [h, art, t, forste] of [['forvarme', 'varmebatteri', 'varme', false], ['varmebatteri', 'varmebatteri', 'varme', true], ['kjolebatteri', 'kjolebatteri', 'kjol', false], ['ettervarme', 'varmebatteri', 'varme', false]]) {
      const kropp = en(k => k.art === art && (k.hvor === h || (!k.hvor && (forste || art === 'kjolebatteri'))));
      const v = vannFor(h, forste);
      // Two coil components that are both drawn with a signal: a second one of the same kind is a spare, not a second coil.
      if (!kropp && !harV(v)) continue;
      const k = kropp || {kode: '', eier: '', art, beskr: '', pkt: {alarm: [], annet: []}};
      if (!k.kode && !k.eier) k.merkeTekst = MERKE[h];
      spoler.push({k, v, t, h});
    }

    // --- the parts of each of the four stretches, left to right, with how much room each needs
    const sens = (k) => ({k, typ: 'sensor', l: 24, r: 24});
    const boksIt = (k, typ) => ({k, typ, l: 42, r: 42});
    const rotIt = (k, retn) => ({k, typ: 'rotor', retn, l: 44, r: 44});
    const spoleIt = (sp) => ({k: sp.k, typ: sp.t === 'varme' ? 'varmebatteri' : 'kjolebatteri', v: sp.v, t: sp.t, l: harV(sp.v) ? (sp.v.tur ? 108 : 92) : 42, r: harV(sp.v) ? 118 : 42});
    const topp2 = (l) => l.slice(0, 2);
    // A fan of which nothing is known but how it is set stands beside one that runs. It is the settings of that one.
    const vifter = (stas) => { const l = ved(stas, k => k.art === 'vifte'), m = l.filter(harLevende); return m.length ? m : l; };
    // A filter read as a pressure and also as a change-filter relay is one filter: draw the pressure.
    const filt = (l) => topp2(l.some(k => k.pkt.pv) ? l.filter(k => k.pkt.pv) : l);
    const SL = [...topp2(ved('inntak', k => k.art === 'spjeld')).map(k => boksIt(k, 'spjeld')),
                ...ved('inntak', k => maalFn(k)).sort(sorter).map(sens),
                ...filt(ved('inntak', k => k.art === 'filter')).map(k => boksIt(k, 'filter')),
                ...spoler.filter(sp => sp.h === 'forvarme').map(spoleIt)];
    const EL = [...topp2(ved('avkast', k => k.art === 'spjeld')).map(k => boksIt(k, 'spjeld')),
                ...ved('avkast', k => maalFn(k)).sort(sorter).map(sens),
                ...filt(ved('avkast', k => k.art === 'filter')).map(k => boksIt(k, 'filter')),
                ...vifter('avtrekk').map(k => rotIt(k, 'v'))];
    const SR = [...ved('etter', k => maalFn(k)).sort(sorter).map(sens),
                ...filt(ved('etter', k => k.art === 'filter')).map(k => boksIt(k, 'filter')),
                ...filt(ved('tilluft', k => k.art === 'filter')).map(k => boksIt(k, 'filter')),
                ...spoler.filter(sp => sp.h !== 'forvarme').map(spoleIt),
                ...vifter('tilluft').map(k => rotIt(k, 'h')),
                ...topp2(ved('tilluft', k => k.art === 'spjeld')).map(k => boksIt(k, 'spjeld')),
                ...ved('tilluft', k => maalFn(k)).sort(sorter).map(sens)];
    const ER = [...filt(ved('avtrekk', k => k.art === 'filter')).map(k => boksIt(k, 'filter')),
                ...ved('avtrekk', k => maalFn(k)).sort(sorter).map(sens),
                ...topp2(ved('avtrekk', k => k.art === 'spjeld')).map(k => boksIt(k, 'spjeld'))];
    if (bareDelene) return {SL, EL, SR, ER, gj, vtype, st};

    const STAS = {inntak: ['Inntak', 'Intake'], etter: ['Etter gjenvinner', 'After recovery'], tilluft: ['Tilluft', 'Supply'], avtrekk: ['Avtrekk', 'Extract'], avkast: ['Avkast', 'Exhaust']};
    const brukt = [];
    const hvorFor = (k) => tn(STAS, st.get(k) || '') || '';
    for (const it of [...SL, ...EL, ...SR, ...ER]) brukt.push({k: it.k, hvor: it.typ === 'varmebatteri' || it.typ === 'kjolebatteri' ? T('Batteri', 'Coil') : (STAS[st.get(it.k)] ? hvorFor(it.k) : T('Luftveien', 'Air path')), basis: st.basis.get(it.k) || 'beskrivelse'});
    if (gj) brukt.push({k: gj, hvor: T('Gjenvinner', 'Recovery'), basis: 'beskrivelse'});
    for (const sp of spoler) for (const k of [sp.v.pumpe, sp.v.ventil, sp.v.tur, sp.v.retur, sp.v.frost]) if (k) brukt.push({k, hvor: sp.t === 'varme' ? T('Varmebatteri, vann', 'Heating coil, water') : T('Kjølebatteri, vann', 'Cooling coil, water'), basis: k.sted === 'batteriretur' && k.siffer ? 'verdi' : 'beskrivelse'});
    const vKrets = spoler.some(sp => sp.v.pumpe && sp.v.ventil), r = window.nabeTegning.aggregat({SL, EL, SR, ER, gj, vtype, st, rom: s.rom.size, dor: s.rom.size ? 'rom' : byggHarRom() ? 'bygg' : '', status: window.nabeTolk.systemstatus(s.alle || []), ventil: vKrets ? ventilValg(spoler.map(sp => sp.v.ventil).filter(Boolean)) : ''}, H, lerretBredde());
    return {...r, rest: K.filter(k => !tatt.has(k)), brukt, veksler: gj ? vtype : '', ventil: vKrets};
  }

  /* ----------------------------------------------------- heating circuits */
  /* What a plant calls the parts of a heating or cooling system is in the description, after the
     tag: "320.001-RT402 Tur fra fjernvarme", "Retur til VP veksler", "Trykkgiver ekspansjonskar".
     Take away the tag, the kind of sensor and the direction, and what is left is what the pipe
     goes to or comes from. Sensors with the same subject belong to the same part of the plant. */
  const STOPP = /(?<![\wæøå])(miscellaneous|temperature|pressure|flow|return|output|input|float|value|pådrag|sirk|pumper|diff|differansetrykk|ekspansjonstrykk|ventilposisjon|posisjon|plan|tur|retur|fra|til|mot|på|paa|ved|av|for|og|from|to|reg|regulering|temperaturføler|temperaturgiver|tempgiver|temperatur|temp|trykkgiver|trykk|føler|giver|ventilmotor|motor|ventil|reguleringsventil|veksleventil|shuntventil|sirkulasjonspumpe|pumpe|pumpa|pump|vifte|nr|kurs|krets|primærside|sekundærside|primær|sekundær)(?![\wæøå])\.?/gi;
  const SKRIV = {vp: 'VP', jp: 'JP', sb: 'SB', rt: 'RT', rp: 'RP', vv: 'VV', vvb: 'VVB', fv: 'FV'};
  const pen = (e) => String(e || '').split(' ').map((o, i) => SKRIV[o] || (i === 0 ? o.charAt(0).toUpperCase() + o.slice(1) : o)).join(' ');
  const retningAv = (k) => {
    const b = ' ' + String(k.beskr || '').toLowerCase() + ' ';
    if (/\bretur(\b|temp|vann|ledning)|\breturn\b/.test(b)) return 'retur';
    if (/\btur(\b|temp|vann|ledning)|\bflow temp/.test(b)) return 'tur';
    return k.sted === 'retur' || k.sted === '5' ? 'retur' : k.sted === 'tur' || k.sted === '4' ? 'tur' : '';
  };
  // The number of a pump says which pipe it sits on, 4xx in the flow and 5xx in the return. Where there is no such number, the words do.
  const pumpeSide = (k) => { const nr = String(k.kode || '').replace(/\D/g, ''); return /^5/.test(nr) ? 'retur' : /^4/.test(nr) ? 'tur' : retningAv(k) || 'tur'; };
  const emneAv = (k) => {
    const o = String(k.beskr || '').toLowerCase().replace(/^\s*[a-zæøå]{2}\d{2,4}\b/, ' ').replace(/\b(re)?tur(temperatur|trykk|temp)\b/g, ' ').replace(/\bakk(u|umulator)?[. ]*tank/g, 'akkutank').replace(STOPP, ' ').replace(/[^a-zæøå ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(x => x && !/^(åpne|åpen|lukke|lukket)$/.test(x));
    while (o.length > 1 && o[o.length - 1].length <= 2 && o[o.length - 1] !== 'vp') o.pop();
    return o.slice(0, 2).join(' ');
  };
  // One circuit under two spellings is one circuit: «ventilasjon» and «ventilasjonskurs», «energibrønn» and «energibrønner», «hovedkjølekurs» and «hovedkurs kjøling».
  const rotAv = (e) => String(e).replace(/\bhoved(kj[øo]le|varme)kurs\b/g, (m, a) => (a === 'varme' ? 'hovedkurs varme' : 'hovedkurs kjøling')).split(' ')
    .map(o => o.replace(/(?<=.{3})s?(kurs|krets)$/, '').replace(/(?<=.{4})(ene|er|e)$/, '')).join(' ');
  const SYMBOL = [[/ekspansjon|expansion/, 'ekspansjon'], [/\bvp\b|varmepumpe/, 'vp'], [/veksler/, 'veksler'], [/tank|akkumulator|beredder|bereder/, 'tank']];
  // What a circuit is not made of: a setpoint, a limit, a deviation, a text that says the part is not there.
  const INNST_KURS = /settpunkt|setpoint|hysterese|grense|avvik|differanse(?!trykk)|finnes ikke|forsinkelse|kurve\b|\b(høy|lav|laveste|høyeste)\b|1\s*=\s*av|=\s*manuell/i;
  const romDel = (k) => k.sted === 'rom' || /\brom\b/i.test(k.beskr || '');
  function delkretser(s) {
    const g = new Map();
    for (const k of s.komp) {
      if (!['temp', 'trykk', 'difftrykk', 'ekspansjon'].includes(k.art) || !k.pkt.pv) continue;
      if (INNST_KURS.test(k.beskr || '')) continue;
      // room sensors in a circuit are rooms, not a part of the pipe work
      if (k.sted === 'rom' || /\brom\b/i.test(k.beskr || '')) continue;
      if (!retningAv(k) && k.art !== 'ekspansjon') continue;
      const e = emneAv(k);
      if (!e) continue;
      const r = rotAv(e);
      if (!g.has(r)) g.set(r, {rot: r, del: e, komp: [], navn: new Map()});
      const x = g.get(r); x.komp.push(k); x.navn.set(e, (x.navn.get(e) || 0) + 1);
    }
    // Known by the spelling most of its parts have.
    for (const x of g.values()) x.del = [...x.navn].sort((a, b) => b[1] - a[1])[0][0];
    // One subject or none: the system is one circuit, as before. Several: a column each.
    if (g.size < 2) return [s];
    const standard = g.has('hovedstokk') ? 'hovedstokk' : [...g.values()].filter(x => x.komp.some(k => retningAv(k))).sort((a, b) => b.komp.length - a.komp.length)[0].rot;
    const tilordnet = new Set([...g.values()].flatMap(x => x.komp));
    // The words of a subject that a part's own words contain: "Pumpe gulvvarme sekundær" belongs with "gulvvarme".
    const treff = (e) => {
      const ord = new Set(rotAv(e).split(' '));
      let best = null;
      for (const x of g.values()) {
        const nok = x.rot.split(' ').filter(o => o.length > 2);
        if (nok.length && nok.every(o => ord.has(o)) && (!best || nok.length > best.n)) best = {x, n: nok.length};
      }
      return best && best.x;
    };
    for (const k of s.komp) {
      if (tilordnet.has(k)) continue;
      const e = emneAv(k);
      // A valve that says nothing of where it sits belongs to the circuit that lacks one, when there is one such: it has a flow
      // temperature and a pump, and something has to mix for it.
      const mangler = !e && k.art === 'ventil' && (k.pkt.paadrag || k.pkt.pv) ? [...g.values()].filter(x => !ER_HODE.test(x.del) && !/\bvp\b|varmepumpe|kjele?\b|fjernvarme|tank/i.test(x.del) && x.komp.some(q => q.art === 'temp' && retningAv(q) === 'tur') && !x.komp.some(q => q.art === 'ventil') && s.komp.some(q => q.art === 'pumpe' && treff(emneAv(q)) === x)) : [];
      const hit = g.get(rotAv(e)) || (e ? treff(e) : mangler.length === 1 ? mangler[0] : null);
      if (hit) hit.komp.push(k);
      else if (e && !INNST_KURS.test(k.beskr || '') && !romDel(k) && ((k.art === 'pumpe' && (k.pkt.paadrag || k.pkt.start || k.pkt.drift || k.pkt.pv)) || (k.art === 'ventil' && (k.pkt.paadrag || k.pkt.pv)))) g.set(rotAv(e), {rot: rotAv(e), del: e, komp: [k]});
      else g.get(standard).komp.push(k);
    }
    return [...g.values()].map(x => ({id: s.id, del: x.del, komp: x.komp, rom: s.rom, romData: s.romData, type: s.type,
      symbol: (SYMBOL.find(([re]) => re.test(x.del)) || [])[1] || ''}));
  }
  const GENERISK = /=|utgang|inngang|\bverdi\b|manuell|\bauto\b|\bstart\b|stopp|\bdrift\b|\bfeil|alarm|settpunkt|vender|grenseverdi|forvarsel|differanse|\bcs\b|\bh[øo]yt\b|\blavt\b|miscellaneous|\bmisc\b|\bcommand\b|momentan|målerstand|\bflow\b|\breturn\b/i;
  const TITTELSTOPP = new Set(['settpunkt', 'grenseverdi', 'alarm', 'temperatur', 'differansetrykk', 'differanse', 'trykk', 'trykkgiver', 'trykkvakt', 'forvarsel', 'regulering',
    'ventil', 'ventilmotor', 'pumpe', 'pådrag', 'paadrag', 'status', 'aktuell', 'aktuelt', 'arbeidende', 'manuell', 'manuelt', 'verdi', 'feilmelding', 'drift', 'start', 'startsignal',
    'sirkulasjonspumpe', 'temperaturføler', 'føler', 'giver', 'kommunikasjonsfeil', 'vender', 'auto', 'utgang', 'inngang', 'enum', 'høyt', 'lavt', 'høy', 'lav', 'temp', 'varme', 'fjernvarme',
    'miscellaneous', 'temperature', 'pressure', 'float', 'output', 'input', 'value', 'return', 'supply', 'setpoint']);
  /* The name that comes up most in what the points of a system say about themselves, with the words that
     describe kinds of points taken away: "tørrkjølekrets" from "Settpunkt tørrkjølekrets" and its alarms. */
  function systemTittel(s) {
    const tall = new Map();
    for (const k of s.komp) for (const p of Object.values(k.pkt).flat()) {
      if (!p || !p.description) continue;
      const ord = new Set(String(p.description).toLowerCase().replace(/^sd\w{2}\s+/, '').split(/[^a-zæøå]+/).filter(o => o.length >= 5 && !TITTELSTOPP.has(o)));
      for (const o of ord) tall.set(o, (tall.get(o) || 0) + (/krets|anlegg|kurs$|maskin|veksler|tank|baffel/.test(o) ? 3 : 1));
    }
    // Only a word that names a part of a plant is a title; the rest ("command", "alarm") is not.
    const best = [...tall].filter(([o]) => /krets|anlegg|kurs|veksler|tank|baffel|kj[øo]l|varme|gulv|radiator|batteri|aggregat|bereder|kjel|k[øo]lle/.test(o))
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0];
    return best ? best[0].charAt(0).toUpperCase() + best[0].slice(1) : '';
  }
  const utenKurs = (s) => s.komp.length > 0 && s.komp.every(k => k.art === 'energimaaler' || k.art === 'avgasser');
  function kursNavn(s) {
    // A meter and a degasser are no circuit: it is known by what it is, or by what the meter is said to measure («Energimåler radiatorer - Aktiv effekt»).
    if (utenKurs(s)) {
      const m = s.komp.every(z => z.art === 'energimaaler') && String(s.komp[0].beskr || '').split(/\s+[-–]\s+|:\s/)[0].trim();
      return m && /m[åa]ler/i.test(m) ? pen(m) : tn(ART, m === false ? 'avgasser' : 'energimaaler');
    }
    // "Flow temperature radiators" names the circuit "radiators", but "flow" alone is a generic word.
    const ren = (b) => String(b || '').replace(/\b(flow|return)\s+temp(erature)?\b\.?/gi, ' ').trim();
    const god = (z) => !GENERISK.test(ren(z.beskr)) && !/\bsetpoint\b|\bcalculated\b/i.test(z.beskr || '');
    const k = s.komp.find(z => z.art === 'temp' && z.sted === 'tur' && god(z)) || s.komp.find(z => z.beskr && god(z) && z.beskr.length > 7);
    const n = ren(k ? k.beskr : '').replace(/^\s*[A-Za-zÆØÅæøå]{2}\d{2,4}\b/, '').replace(/\b(re)?tur(temperatur|temp\.?)\b/gi, '').replace(/temperaturf[øo]ler|temperaturgiver|\btemperatur\b|tempgiver|turtemp\.?|\btemp\b\.?|trykkgiver|sirkulasjonspumpe|ventilmotor|\btur\b|\bretur\b/gi, '').replace(/\s+/g, ' ').trim().replace(/^[\s.,:;\-]+/, '');
    return n && !/^(f[øo]ler|sensor|temp\w*|verdi|m[åa]ling|oe|sp|rt\d*|ventil|pumpe)$/i.test(n) ? n[0].toUpperCase() + n.slice(1) : systemTittel(s) || eierNavn(s);
  }
  // s32041.Hovedstokk.SB_AO, RAD_SYD.JP_DO: what the valve and the pump hang under is what the circuit is called, when it is more than «Varmekurs».
  function eierNavn(s) {
    const l = [...new Set(s.komp.map(kursEier).filter((e) => e && !/^((varme|kj[øo]le?|rad|radiator)\s*)?kurs$/i.test(e)))];
    return l.length !== 1 ? '' : l[0] === l[0].toUpperCase() ? l[0][0] + l[0].slice(1).toLowerCase() : l[0];
  }
  /* The circuits of one kind, sorted out for the drawing: which sensor is on which pipe, where the pump and the valve sit, and what the
     circuit goes to. The words of the description decide, and the number where they say nothing.

     A main is not a circuit. It is the two pipes at the bottom that the circuits branch from, with its own sensors, pumps and valve on
     them, and what makes the heat or the cold at the far end. Several of a kind (VP1, VP2, VP3) stand beside each other, each with its own
     branch. A device with more than one main has more than one of these, and a circuit hangs on the main it is numbered after. */
  const ER_HODE = /hoved(stokk|kurs|krets|varme|kj[øo]l)|\bstokk\b|fordeler|\bmain (circuit|header|loop)|\bheader\b/i;
  const ER_KILDE = {varme: /\bvp\b|varmepumpe|kjele?\b|fjernvarme|boiler|heat ?pump|district heat/i, kjoling: /\bvp\b|varmepumpe|kj[øo]lemaskin|isvannsmaskin|kompressor|chiller/i};
  const KILDEART = {varme: ['varmepumpe', 'kjel', 'elkjel', 'fjernvarme', 'veksler'], kjoling: ['varmepumpe', 'kompressor']};
  /* An alarm that names a machine («Gasskjele alarm») has no part of its own to stand at, and is about the boiler. Looked for once. */
  const MASKINNR = /\b(?:vp|varmepumpe|kjele?|maskin|kompressor|ik|ie)\s*0*(\d{1,2})\b/i;
  function maskinalarmer(s) {
    if (!s.maskinalarm) s.maskinalarm = (s.alle || []).filter(erAlarmpunkt).map(p => [p.objid, tolkPunkt(p)]).filter(([, x]) => !x.kode && ['kjel', 'elkjel', 'varmepumpe', 'fjernvarme', 'kompressor'].includes(x.art))
      .map(([o, x]) => ({o, art: x.art === 'kompressor' ? 'varmepumpe' : x.art, nr: +((MASKINNR.exec(x.beskr) || [])[1] || 0), beskr: x.beskr}));
    return s.maskinalarm;
  }
  function tegnKurser(systemer, type, bareDelene) {
    const kol = systemer.flatMap(delkretser), rest = [], brukt = [], ut = [], tanker = [];
    const maal = ['temp', 'trykk', 'difftrykk', 'mengde', 'ekspansjon'], tur = (k) => retningAv(k) === 'tur', ret = (k) => retningAv(k) === 'retur', innst = (k) => INNST_KURS.test(k.beskr || '');
    const rang = (k) => (k.art === 'temp' ? 0 : 1), bareStokk = kol.every(utenKurs);
    for (const s of kol) {
      // What there is no room for is not taken: it stands in the list under the drawing, and does not count as drawn.
      const tatt = new Set(), ta = (f, n = 99, orden) => { let l = s.komp.filter(k => !tatt.has(k) && f(k)); if (orden) l.sort(orden); l = l.slice(0, n); l.forEach(k => tatt.add(k)); return l; };
      // What it is comes first, and its number under it.
      const kn = s.del ? '' : s.maskin ? maskinNavn(s) : bareStokk ? T(type === 'varme' ? 'Varmeanlegg' : 'Kjøleanlegg', type === 'varme' ? 'Heating plant' : 'Cooling plant') : kursNavn(s), t1 = s.del ? pen(s.del) : kn || s.id || T('Kurs', 'Circuit'), t2 = s.del || kn ? s.id || '' : '', navn = `${t1} ${t2}`, vis = s.del && /akku?tank|akkumulator|buffer ?tank|\btank\b/i.test(s.del) ? 'tank' : bareStokk || s.maskin || ER_HODE.test(navn) ? 'hode' : ER_KILDE[type].test(navn) ? 'kilde' : '', maks = vis ? 8 : 4;
      ta(k => k.art === 'temp' && k.sted === 'ute');
      // The levels of a tank: a sensor in it is on no pipe.
      const nivaa = ta(k => k.art === 'temp' && k.pkt.pv && !innst(k) && !retningAv(k) && /akk(u|umulator)?[. ]*tank|akkumulator|buffer ?tank/i.test(k.beskr || '')); if (nivaa.length) tanker.push(...nivaa);
      const orden = (a, b) => rang(a) - rang(b), sL = ta(k => maal.includes(k.art) && k.pkt.pv && tur(k) && !innst(k), maks, orden), sR = ta(k => maal.includes(k.art) && k.pkt.pv && ret(k) && !innst(k), maks, orden);
      // A pressure that names no side hangs on the side that has fewer.
      ta(k => (k.art === 'ekspansjon' || k.art === 'trykk' || k.art === 'difftrykk') && k.pkt.pv && !innst(k), 3).forEach(k => (sL.length <= sR.length ? sL : sR).push(k));
      // A pump with something to show, and a valve with a position: not a setting, not a mode switch, not a room's radiator valve.
      const pumper = ta(k => k.art === 'pumpe' && (k.pkt.paadrag || k.pkt.start || k.pkt.drift || k.pkt.pv), vis ? 8 : 3).map(k => ({k, side: pumpeSide(k)})), likt = (k) => String(k.beskr || '').toLowerCase().replace(/\d+/g, '').trim();
      // Two that are called the same and sit on the same pipe share the work: one runs, or both. Beside each other, not after each other.
      const par = !vis && pumper.length > 1 && pumper[0].side === pumper[1].side && likt(pumper[0].k) === likt(pumper[1].k);
      const ventiler = ta(k => k.art === 'ventil' && (k.pkt.paadrag || k.pkt.pv) && !innst(k) && !romDel(k), vis ? 4 : 3).map(k => ({k, side: retningAv(k) || (/^5/.test(String(k.kode || '').replace(/\D/g, '')) ? 'retur' : pumper.length ? 'tur' : 'retur')}));
      const maaler = ta(k => k.art === 'energimaaler' && k.pkt.pv && !innst(k), 1), avgassere = ta(k => k.art === 'avgasser', 2);
      const annet = ta(k => ['varmepumpe', 'elkjel', 'kjel', 'tank', 'veksler', 'energimaaler', 'fjernvarme', 'kompressor'].includes(k.art) && !innst(k)), tell = new Map();
      annet.forEach(k => tell.set(k.art, (tell.get(k.art) || 0) + 1));
      const linje = [...tell].map(([a, n]) => (n > 1 ? n + ' ' : '') + tn(ART, a).toLowerCase()).concat(s.rom.size ? [`${s.rom.size} ${s.rom.size === 1 ? T('rom', 'room') : T('rom', 'rooms')}`] : []).join(', ');
      ut.push({id: s.id, vis, t1, t2, linje, symbol: s.symbol || '', sL, sR, maal: maaler, avgassere, pumper, par, ventiler, annet});
      for (const k of tatt) brukt.push({k, hvor: t1 + (t2 ? ', ' + t2 : ''), basis: s.del ? 'beskrivelse' : (k.sted === '4' || k.sted === '5' ? 'tall' : 'beskrivelse')});
      rest.push(...s.komp.filter(k => !tatt.has(k)));
    }
    // One main for each number. A second one of the same system is a circuit like the others, and so is a main nothing is known of.
    const harNoe = (q) => q.sL.length + q.sR.length + q.pumper.length + q.ventiler.length + q.maal.length + q.avgassere.length > 0, hoder = [];
    for (const q of ut) if (q.vis === 'hode') { if (harNoe(q) && !hoder.some(h => h.id === q.id)) hoder.push(q); else q.vis = ''; }
    const grupper = (hoder.length ? hoder : [null]).map(h => ({id: h ? h.id : '', hode: h, kilder: [], tank: null, kar: [], kol: []})), nr = (id) => (/\.(\d+)$/.exec(id || '') || [, ''])[1];
    // 320.031 hangs on the main 320.030 and not on 320.012, and a system that has no main of its own on the nearest before it.
    const hjem = (id) => (grupper.length === 1 ? grupper[0] : grupper.find(g => g.id === id) || grupper.find(g => nr(id) && nr(g.id).slice(0, -1) === nr(id).slice(0, -1) && String(g.id).split('.')[0] === String(id).split('.')[0]) || grupper.filter(g => String(g.id) <= String(id)).pop() || grupper[0]);
    for (const q of ut) {
      // Nothing of it can be drawn: two empty pipes beside the others say that there is a circuit without telling anything of it. It is in the list under the drawing.
      if (!harNoe(q) && !q.annet.length && ut.some(harNoe)) continue;
      const g = hjem(q.id);
      // What takes the air out of the water hangs on the return of the main, whichever circuit it is numbered with.
      g.kar.push(...q.avgassere);
      if (q.vis === 'hode' || (q.avgassere.length && !harNoe({...q, avgassere: []}))) continue;
      if (q.vis === 'tank') { if (g.tank) g.kol.push(q); else g.tank = {...q, nivaa: []}; }
      else if (q.vis === 'kilde') g.kilder.push(...enhetene(q));
      else if (q.symbol === 'ekspansjon' && !q.pumper.length && !q.ventiler.length) g.kar.push(...q.sL, ...q.sR);
      else g.kol.push(q);
    }
    for (const k of tanker) { const g = hjem(k.sys); g.tank = g.tank || {t1: T('Akkutank', 'Buffer tank'), sL: [], sR: [], pumper: [], ventiler: [], maal: [], nivaa: []}; g.tank.nivaa = g.tank.nivaa || []; if (g.tank.nivaa.length < 5) g.tank.nivaa.push(k); }
    // What makes the heat, when it has a point of its own: the boiler with its output, the switch of the heat pump. It is the machine at the end of its branch.
    for (const k of systemer.flatMap(s => s.komp).filter(k => KILDEART[type].includes(k.art) && !innst(k)).sort((a, b) => KILDEART[type].indexOf(a.art) - KILDEART[type].indexOf(b.art))) {
      const g = hjem(k.sys), n = +((/(\d{1,2})$/.exec(String(k.kode || '')) || [])[1] || 0), art = k.art === 'kompressor' ? 'varmepumpe' : k.art, hit = g.kilder.find(u => !u.k && u.art === art && (!u.nr || u.nr === n));
      if (hit) hit.k = k; else if (!g.kilder.some(u => u.art === art)) g.kilder.push({id: k.sys, navn: tn(ART, k.art), art, nr: 0, sL: [], sR: [], pumper: [], ventiler: [], k});
    }
    for (const s of systemer) for (const a of maskinalarmer(s)) {
      const u = hjem(s.id).kilder.find(u => u.art === a.art && (!u.nr || u.nr === a.nr) && (!u.k || u.k.bareAlarm)), p = u && s.alle.find(x => x.objid === a.o); if (!p) continue;
      if (u.k) u.k.pkt.alarm.push(p); else u.k = {nokkel: 'a:' + a.o, sys: s.id, kode: '', eier: '', art: a.art, sted: '', hvor: '', beskr: a.beskr, bareAlarm: true, pkt: {alarm: [p], annet: []}};
    }
    const tv = (l) => { const k = l && l.find(x => x.art === 'temp' && x.pkt.pv && typeof x.pkt.pv.value === 'number'); return k ? k.pkt.pv.value : null; };
    // Sensors nobody has said anything about stand on the main, three of them. The rest are in the list under the drawing.
    for (const g of grupper) for (const u of g.kilder) if (u.felles && u.felles.length > 3) for (const k of u.felles.splice(3)) { rest.push(k); const i = brukt.findIndex(b => b.k === k); if (i >= 0) brukt.splice(i, 1); }
    for (const g of grupper) { g.kilder = g.kilder.slice(0, 6); g.tur = tv(g.hode && g.hode.sL) ?? tv(g.tank && g.tank.sL) ?? tv(g.kilder[0] && g.kilder[0].sL); g.retur = tv(g.hode && g.hode.sR) ?? tv(g.tank && g.tank.sR); }
    if (bareDelene) return grupper;
    const alleV = ut.flatMap(s => s.ventiler.map(v => v.k)), begge = ut.some(s => s.vis !== 'hode' && s.ventiler.length && s.pumper.length);
    const r = window.nabeTegning.kurser({type, grupper, ventil: begge ? ventilValg(alleV) : ''}, H, lerretBredde());
    return {...r, rest, brukt, ventil: begge, antall: grupper.reduce((n, g) => n + g.kol.length, 0)};
  }
  /* How many circuits there are is what the drawing says, and there a main is no circuit. Counted once for each list of systems. */
  const KRETSER = new WeakMap();
  function antKretser(l, type) {
    const m = KRETSER.get(SK.systemer) || {}; KRETSER.set(SK.systemer, m);
    if (m[type] === undefined) m[type] = tegnKurser(l, type).antall;
    return m[type];
  }
  /* Three heat pumps that come in one by one are three branches, each with its own sensor and its own pump. Which one a part belongs to
     is in its words (VP2, IK002), and else in the last figure of its number. What belongs to none of them is common to them all. */
  function enhetene(q) {
    const sagt = (k) => +((MASKINNR.exec(k.beskr || '') || [])[1] || 0), art = /\bvp\b|varmepumpe|heat ?pump|maskin|kompressor|chiller/i.test(q.t1 + ' ' + q.t2) ? 'varmepumpe' : /el-?kjel/i.test(q.t1) ? 'elkjel' : /kjel|boiler/i.test(q.t1) ? 'kjel' : 'fjernvarme';
    const alle = [...q.sL, ...q.sR, ...q.pumper.map(x => x.k), ...q.ventiler.map(x => x.k)], n = [...new Set(alle.map(sagt).filter(Boolean))].sort((a, b) => a - b), av = (k) => sagt(k) || +((/(\d)$/.exec(String(k.kode || '')) || [])[1] || 0), navn = q.t1.replace(/\s*\d+$/, '');
    if (n.length < 2) return [{...q, navn, art, nr: 0}];
    return n.map((i) => ({id: q.id, navn: navn.length < 4 ? navn + i : `${navn} ${i}`, art, nr: i, sL: q.sL.filter(k => av(k) === i), sR: q.sR.filter(k => av(k) === i), pumper: q.pumper.filter(x => av(x.k) === i), ventiler: q.ventiler.filter(x => av(x.k) === i), felles: i === n[0] ? alle.filter(k => !n.includes(av(k))) : []}));
  }
  /* Two ways or three: the points hardly ever say, and it is drawn either way. The words of the valves are listened to, a valve in the
     return is taken for a two-way one, and what somebody has chosen for this device stands above both. */
  const ventilLagret = () => { try { return JSON.parse(localStorage.getItem('nabe.ventil') || '{}'); } catch { return {}; } };
  function ventilValg(l) {
    const valgt = ventilLagret()[SK.ip]; if (valgt) return valgt;
    const ord = l.flatMap(k => [k.beskr, ...Object.values(k.pkt).flat().filter(Boolean).map(p => `${p.name || ''} ${p.description || ''}`)]).join(' ').toLowerCase();
    if (/tre-?veis|3-?veis|three-?way|3-?way|shunt/.test(ord)) return '3'; if (/to-?veis|2-?veis|two-?way|2-?way/.test(ord)) return '2';
    return l.some(k => retningAv(k) === 'retur' || /^5/.test(String(k.kode || '').replace(/\D/g, ''))) ? '2' : '3';
  }
  // How long something has run, whatever the unit it is counted in.
  const timer = (p) => (p && typeof p.value === 'number' ? `${String(Math.round(p.value)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')} ${T('timer', 'hours')}` : '');
  const H = {gruppe, merke, verdi, timer, vakt: vaktOrd, iHaand, iAlarm, iFeil, iDrift, retningAv, skalGaa, staar: (k) => delMeldt(k) === false, harV: (v) => !!(v && (v.pumpe || v.ventil || v.retur || v.frost))};
  // The drawing fills the room it has. Before the page has been laid out that is the pane it is going to be in.
  const lerretBredde = () => Math.max(720, Math.round((wrap.hidden ? 0 : wrap.clientWidth) || (document.querySelector('.pane-main') || document.body).clientWidth));

  /* ---------------------------------------------------------- sprinkler */
  /* Shut-off valves and pressure switches of a sprinkler system: not a circuit, so no flow and
     return, only the main with what sits on it and whether the valves stand open. */
  function stengt(k) {
    const ps = Object.values(k.pkt).flat().filter(Boolean);
    const tekst = [k.beskr, ...ps.map(p => p.description || '')].join(' ').toLowerCase();
    const p = k.pkt.alarm[0] || k.pkt.drift || k.pkt.start || k.pkt.pv;
    if (!p) return null;
    const aktiv = paa(p);
    if (/åpen|aapen|open/.test(tekst) && !/stengt|closed|lukket/.test(tekst)) return !aktiv;
    if (/stengt|closed|lukket/.test(tekst)) return aktiv;
    return null;
  }
  function tegnSprinkler(liste) {
    const rest = [], l = liste.map((s) => {
      const K = s.komp.filter(k => harLevende(k) || k.art === 'stengeventil');
      rest.push(...s.komp.filter(k => !K.includes(k)));
      return {id: s.id || T('Sprinkler', 'Sprinkler'), navn: kursNavn(s), deler: [...K.filter(k => k.art === 'stengeventil'), ...K.filter(k => k.art === 'pumpe'), ...K.filter(k => !['stengeventil', 'pumpe'].includes(k.art))].map(k => ({k, typ: k.art === 'stengeventil' ? 'ventil' : k.art === 'pumpe' ? 'pumpe' : 'annet', stengt: k.art === 'stengeventil' ? stengt(k) : null, p: k.pkt.alarm[0] || k.pkt.drift || k.pkt.start || k.pkt.pv}))};
    });
    return {...window.nabeTegning.sprinkler(l, H, lerretBredde()), rest};
  }

  /* ------------------------------------------------------------ the pane */
  const SK = {vis: false, valgt: {}, sist: '', med: 0, systemer: [], ip: ''};
  /* Two or three things that say on or off, and nothing that tells where in the air they are, make no air handler. It came out as an empty box. */
  const HAR_PLASS = new WeakMap(), harPlass = (s) => { if (s.id) return true; let h = HAR_PLASS.get(s); if (h === undefined) { const st = stasjoner(s.komp); HAR_PLASS.set(s, h = s.komp.filter(k => st.has(k) || ['gjenvinner', 'varmebatteri', 'kjolebatteri'].includes(k.art)).length >= 2); } return h; };
  const tegnbare = (s) => (s.type === 'ventilasjon' && s.komp.length >= 3 && harPlass(s)) || (s.type === 'sprinkler' && s.komp.length >= 1) ||
    // A circuit with no system number needs a sensor on it. Two valves on their own are not a circuit.
    ((s.type === 'varme' || s.type === 'kjoling') && s.komp.length >= 2 && (!!s.id || s.komp.some(k => k.art === 'temp')));

  const wrap = document.createElement('div');
  wrap.id = 'skjemaWrap';
  wrap.className = 'skjema';
  wrap.hidden = true;
  const bryter = document.createElement('div');
  bryter.className = 'sk-bryter';
  bryter.hidden = true;
  bryter.setAttribute('role', 'tablist');
  bryter.innerHTML = `<button type="button" data-v="tabell" role="tab">${T('Tabell', 'Table')}</button><button type="button" data-v="skjema" role="tab">${T('Skjema', 'Schematic')}</button>`;
  const pw = $('pointsWrap'), fb = document.querySelector('.filterbar');
  // Which system, and what can be done with the drawing: on the same line as the switch between table and drawing.
  const linje = document.createElement('div');
  linje.className = 'sk-linje'; linje.hidden = true;
  if (pw) pw.after(wrap);
  if (fb) { fb.prepend(bryter); bryter.after(linje); }

  // The temperature of a room is often in one system and its damper in another. It is one room all the same. Room 105 in house 1 and room 105 in
  // house 7 are two, and one that does not say its house belongs to the one there is.
  function samleRom(l) {
    const ut = new Map(), husene = new Map(), H = window.nabeTolk.husAv;
    for (const r of l) { const h = H(r.sys); if (h) husene.set(String(r.rom), (husene.get(String(r.rom)) || new Set()).add(h)); }
    for (const r of l.slice().sort((a, b) => !!b.temp - !!a.temp)) {
      const med = husene.get(String(r.rom)), hus = H(r.sys) || (med && med.size === 1 ? [...med][0] : ''), nk = `${hus}|${r.rom}`;
      const g = ut.get(nk); if (!g || (g.temp && r.temp)) { ut.set(g ? `${nk}|${r.sys}` : nk, {...r, hus}); continue; }
      if (g.vendere && r.vendere) g.vendere = [...new Set([...g.vendere, ...r.vendere])];
      for (const [k, v] of Object.entries(r)) if (v && !g[k]) g[k] = v; g.alle = [...new Set([...(g.alle || []), ...(r.alle || [])])]; if (r.sys && g.sys !== r.sys) g.sys = [g.sys, r.sys].filter(Boolean).join(', ');
    }
    return [...ut.values()].sort((a, b) => String(a.rom).localeCompare(String(b.rom), 'no', {numeric: true}) || String(a.hus).localeCompare(String(b.hus), 'no', {numeric: true}));
  }
  // A bus coupler is drawn as it stands in the cabinet, with its terminals beside it (nabe-klemmer.js).
  const skinnen = () => !!window.nabeKlemmer && window.nabeKlemmer.har(S.points);
  function faner() {
    const vent = SK.systemer.filter(s => s.type === 'ventilasjon' && tegnbare(s));
    const f = vent.map(s => ({id: 'v:' + s.id, navn: (s.id ? s.id + ' ' : '') + T('Aggregat', 'Air handling'), type: 'aggregat', s}));
    for (const [type, navn] of [['varme', T('Varme', 'Heating')], ['kjoling', T('Kjøling', 'Cooling')]]) {
      const l = SK.systemer.filter(s => s.type === type && tegnbare(s));
      const n = l.length ? antKretser(l, type) : 0;
      if (l.length === 1 && l[0].maskin) f.push({id: type, navn: maskinNavn(l[0]), type: 'maskin', kind: type, l});
      else if (l.length) f.push({id: type, navn: n ? `${navn}, ${n} ${T(n === 1 ? 'kurs' : 'kurser', n === 1 ? 'circuit' : 'circuits')}` : navn, type: 'kurser', kind: type, l});
    }
    const spr = SK.systemer.filter(s => s.type === 'sprinkler');
    if (spr.length) f.push({id: 'sprinkler', navn: `${T('Sprinkler', 'Sprinkler')}, ${spr.length}`, type: 'sprinkler', l: spr});
    const rom = samleRom(SK.systemer.flatMap(s => [...s.romData.values()]).filter(r => r.temp || r.co2 || r.varme || r.kjol || r.luft || r.lux || r.lys || r.mengde || r.bevegelse || r.spjeld));
    SK.romListe = rom;
    if (rom.length) f.push({id: 'rom', navn: `${T('Rom', 'Rooms')}, ${rom.length}${new Set(rom.map((r) => r.sys)).size === 1 && rom[0].sys ? T(` i ${rom[0].sys}`, ` in ${rom[0].sys}`) : ''}`, type: 'rom', l: rom});
    if (skinnen()) f.push({id: 'klemmer', navn: T('Klemmene', 'The terminals'), type: 'klemmer'});
    return f;
  }

  /* What the drawing that is shown is made of, for whoever keeps it fresh: the parts on the screen first, then the ones below, and then what the
     parts are judged by. Nothing when the table is shown. */
  function iBruk() {
    if (!SK.vis || wrap.hidden || !S.activeDev) return null;
    const f = faner(), v = f.find((x) => x.id === SK.valgt[SK.ip]) || f[0]; if (!v) return null;
    const ut = new Set(), siden = [], ta = (p) => { for (const q of [].concat(p)) if (q && q.objid) ut.add(q.objid); };
    if (v.type === 'klemmer') { ta(S.points); return [...ut]; }
    const r = wrap.getBoundingClientRect(), iSyn = (e) => { const b = e.getBoundingClientRect(); return b.bottom > r.top && b.top < r.bottom; };
    const rom = new Map((v.type === 'rom' ? v.l : []).map((x) => [`${x.hus || ''}|${x.rom}`, x])), romPkt = (x) => ['temp', 'tempSp', 'co2', 'varme', 'kjol', 'luft', 'bevegelse', 'lux', 'lys', 'mengde', 'spjeld'].map((k) => x[k]);
    for (const e of wrap.querySelectorAll('[data-rom],[data-o]')) {
      const x = rom.get(`${e.dataset.hus || ''}|${e.dataset.rom}`), l = x ? romPkt(x).filter(Boolean) : [{objid: e.dataset.o}];
      if (iSyn(e)) ta(l.flat()); else siden.push(...l.flat());
    }
    // What can raise an alarm is not drawn before it does. The common ones come first: they say it for all the others.
    const TK = window.nabeTolk, vist = v.s ? [v.s] : v.type === 'rom' ? [] : v.l || [], varsler = vist.flatMap((s) => s.alle.filter((p) => TK.alarmVed(p)));
    ta(varsler.filter((p) => TK.sumTrinn(p) >= 0)); ta(siden); for (const s of vist) for (const k of s.komp) Object.values(k.pkt).forEach(ta);
    ta(varsler);
    return [...ut];
  }
  function oppdater() {
    const ip = S.activeDev ? S.activeDev.address : '';
    // The names and descriptions are what the drawing is built from, and descriptions can arrive after the points do.
    const sig = ip + '|' + S.points.length + '|' + S.points.reduce((n, p) => n + (p.name || '').length + (p.description || '').length, 0);
    const med = medVerdi(S.points);
    if (sig !== SK.sist || med > SK.med) {
      SK.sist = sig; SK.ip = ip; SK.med = med;
      SK.systemer = ip ? systemeneI(S.points, S.activeDev.object_name).filter(s => tegnbare(s) || s.romData.size) : [];
    } else {
      // same device, new values: the components hold the point objects, which the poll may have replaced
      const naa = new Map(S.points.map(p => [p.objid, p]));
      for (const s of SK.systemer) for (const k of s.komp) {
        for (const [r, p] of Object.entries(k.pkt)) k.pkt[r] = Array.isArray(p) ? p.map(x => naa.get(x.objid) || x) : (naa.get(p.objid) || p);
      }
      for (const s of SK.systemer) for (const r of s.romData.values()) {
        for (const f of ['temp', 'tempSp', 'co2', 'co2Sp', 'varme', 'luft', 'bevegelse', 'lux', 'luxSp', 'lys', 'mengde']) if (r[f]) r[f] = naa.get(r[f].objid) || r[f];
        r.alle = (r.alle || []).map(x => naa.get(x.objid) || x); if (r.vendere) r.vendere = r.vendere.map(x => naa.get(x.objid) || x);
      }
      for (const s of SK.systemer) s.alle = s.alle.map(x => naa.get(x.objid) || x);
    }
    const har = SK.systemer.length > 0 || skinnen();
    bryter.hidden = !har;
    bryter.querySelector('[data-v="tabell"]').textContent = T('Tabell', 'Table');
    bryter.querySelector('[data-v="skjema"]').textContent = T('Skjema', 'Schematic');
    const vis = har && SK.vis;
    bryter.querySelectorAll('button').forEach(b => { const s = (b.dataset.v === 'skjema') === vis; b.classList.toggle('sel', s); b.setAttribute('aria-selected', s); });
    wrap.hidden = linje.hidden = !vis; if (!vis && livK) livK.synlig(false);
    if (pw) pw.hidden = vis; if (!vis) tabellenNaa();
    document.body.classList.toggle('viser-skjema', vis); document.querySelector('.filterbar')?.classList.toggle('i-skjema', vis); tegnFilterChips();
    if (window.nabeOrientering) window.nabeOrientering.inspektorPlass();                 // decided in one place, and it knows how to move
    // The drawing needs width. On a small screen it takes the room of the device list
    // unless the technician has said otherwise; the button in its heading gives the list back.
    const pref = loadPrefs().skjemaStor;
    const stor = vis && (pref === undefined ? window.innerWidth < 1500 : !!pref);
    document.body.classList.toggle('sk-stor', stor); if (window.listeSmalNaa) window.listeSmalNaa();
    if (vis) tegn(); else tabellPasser();
  }

  function tegn() {
    const f = faner();
    if (!f.length) { wrap.innerHTML = ''; return; }
    const valgt = f.find(x => x.id === SK.valgt[SK.ip]) || f[0];
    SK.kompVed = new Map();
    for (const s of SK.systemer) for (const k of s.komp) { const h = hoved(k); if (h) SK.kompVed.set(h.objid, k); }
    // A drawing that is opened draws itself once: pipes first, then what sits on them. A refresh of the same one does not.
    const nokkelNaa = `${SK.ip}|${valgt.id}`;
    const nyTegning = nokkelNaa !== SK.tegnet || !wrap.querySelector('.sk-lerret'); SK.tegnet = nokkelNaa;
    const ikon = {kurver: 'M2.5 12.500C5 12.500 5.500 5 8 5s3 5 7.500 5', mer: 'M4 9h.01M9 9h.01M14 9h.01', stor: 'M2.500 6.500v-4h4M15.500 6.500v-4h-4M2.500 11.500v4h4M15.500 11.500v4h-4', liten: 'M6.500 2.500v4h-4M11.500 2.500v4h4M6.500 15.500v-4h-4M11.500 15.500v-4h4'}, tegnet = (d) => `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="${d}"/></svg>`;
    const hode = (stor, ekstra = '') => `<div class="sk-faner" role="tablist">${f.map(x => `<button type="button" role="tab" data-fane="${esc(x.id)}" class="${x === valgt ? 'sel' : ''}" aria-selected="${x === valgt}">${esc(x.navn)}</button>`).join('')}</div>
        <div class="sk-verktoy2">${ekstra}${['rom', 'klemmer'].includes(valgt.type) ? '' : `<button type="button" class="btn btn-icon" data-kurver title="${esc(T('Trendloggene til punktene i tegningen, på samme tidsakse', 'The trend logs of the points in the drawing, on one time axis'))}" aria-label="${esc(T('Kurver', 'Curves'))}">${tegnet(ikon.kurver)}</button>`}
          <button type="button" class="btn btn-icon sk-utvid" data-utvid aria-pressed="${stor}" title="${esc(stor ? T('Vis hele enhetslista igjen', 'Show the whole device list again') : T('Gi skjemaet mer av bredden', 'Give the schematic more of the width'))}" aria-label="${esc(stor ? T('Vis enhetsliste', 'Show device list') : T('Utvid', 'Expand'))}">${tegnet(stor ? ikon.liten : ikon.stor)}</button>
          <span class="menu sk-mer"><button type="button" class="btn btn-icon" data-mer aria-haspopup="menu" aria-expanded="false" aria-label="${esc(T('Mer', 'More'))}">${tegnet(ikon.mer)}</button><span class="menu-pop" role="menu" hidden>${['rom', 'klemmer'].includes(valgt.type) ? '' : `<button type="button" class="menu-item" role="menuitem" data-ark title="${esc(T('Ett ark med tegningen, verdiene og merknadene, til servicerapporten. Kan lagres som PDF.', 'One sheet with the drawing, the values and what is flagged, for the service report. Can be saved as PDF.'))}">${T('Skriv ut ark', 'Print sheet')}</button>`}<button type="button" class="menu-item" role="menuitem" data-underlag title="${esc(T('Lagrer det skjemaet er tegnet fra (navn, beskrivelser og hva hver del ble tolket som) som en fil. Send den hvis noe ser feil ut, så kan det rettes.', 'Saves what the schematic is drawn from (names, descriptions and what each part was taken to be) as a file. Send it if something looks wrong so it can be fixed.'))}">${T('Lagre underlag', 'Save basis')}</button></span></span></div>`;
    if (valgt.type === 'klemmer') {
      const ny = nokkelNaa !== SK.skinne || !wrap.querySelector('.kl-rekke'); SK.skinne = nokkelNaa;
      settLinje(hode(document.body.classList.contains('sk-stor'))); settInn(tausTall() + window.nabeKlemmer.html(S.activeDev, S.points, (S.cacheMeta[SK.ip] || {}).klemmer), ny);
      if (ny) setTimeout(() => window.nabeKlemmer.let(SK.ip), 1600);          // which sensor each of them is, once it all stands there
      if (ny && !bevegelseAv()) { const r = wrap.querySelector('.kl-rekke'); r.classList.add('kl-inn'); setTimeout(() => r.classList.remove('kl-inn'), 1500); }
      return;
    }
    if (valgt.type === 'rom') { settLinje(hode(document.body.classList.contains('sk-stor'))); settInn(tausTall() + romHtml(valgt.l)); return; }
    SK.kompVed = SK.kompVed || new Map();
    const vValg = valgt.type === 'aggregat' ? (vekslerLagret()[vekslerNokkel(valgt.s)] || '') : '';
    const r = valgt.type === 'maskin' ? window.nabeMaskin.tegn(valgt.l[0], H, lerretBredde()) : valgt.type === 'aggregat' ? tegnAggregat(valgt.s, vValg) : valgt.type === 'sprinkler' ? tegnSprinkler(valgt.l) : tegnKurser(valgt.l, valgt.kind);
    for (const b of r.brukt || []) if (b.p && !SK.kompVed.has(b.p.objid)) SK.kompVed.set(b.p.objid, b.k);          // a number inside a part answers for the whole of it
    SK.arkListe = valgt.type === 'maskin' ? r.brukt : null;
    const harTall = (k) => { const h = hoved(k); return h && ((typeof h.value === 'number' && Number.isFinite(h.value)) || k.pkt.alarm.length || h.value === 'active'); };
    const aktuelle = r.rest.filter(k => k.art !== 'effekt' && hoved(k) && harTall(k));
    // The refrigerant circuit of a heat pump (evaporator, condenser, superheat, compressor) is not in the air path:
    // it gets a group of its own, with what each point is called, instead of being lost among the rest.
    const vp = aktuelle.filter(k => k.art === 'varmepumpe').slice(0, 16);
    const rest = aktuelle.filter(k => k.art !== 'varmepumpe').slice(0, 18);
    const brikke = (k) => { const h = hoved(k);
      return `<button type="button" class="${klasser(k, 'sk-brikke')}" data-o="${esc(h.objid)}" title="${esc(h.name || '')}"><b>${esc(k.kode || k.beskr || merke(k))}</b>${k.sted && NAVN[k.sted] ? `<i>${esc(tn(NAVN, k.sted))}</i>` : ''}<span>${esc(verdi(h))}</span></button>`; };
    const vpHtml = vp.length ? `<div class="sk-rest"><span class="sk-rest-t">${T('Varmepumpe, kuldekrets', 'Heat pump, refrigerant circuit')}</span>${vp.map(brikke).join('')}</div>` : '';
    const rom = valgt.type === 'aggregat' && valgt.s.rom.size ? `<span class="sk-rom">${valgt.s.rom.size} ${valgt.s.rom.size === 1 ? T('rom styres herfra', 'room is controlled from here') : T('rom styres herfra', 'rooms are controlled from here')}</span>` : '';
    // Text must stay readable: the drawing is never scaled below three quarters, it scrolls sideways instead.
    const stor = document.body.classList.contains('sk-stor');
    const velger = (navn, attr, l, na) => `<span class="sk-velger" role="group" aria-label="${esc(navn)}"><span>${esc(navn)}</span>${l.map(([id, n]) => `<button type="button" data-${attr}="${id}" aria-pressed="${na === id}">${esc(n)}</button>`).join('')}</span>`;
    const vekslerVelger = (r.veksler ? velger(T('Gjenvinner', 'Recovery'), 'veksler', VEKSLER.map(([id, n]) => [id, T(n[0], n[1])]), r.veksler) : '')
      + (r.ventil ? velger(T('Ventil', 'Valve'), 'ventil', [['3', T('3-veis', '3-way')], ['2', T('2-veis', '2-way')]], ventilValg((r.brukt || []).map(x => x.k).filter(k => k.art === 'ventil'))) : '');
    settLinje(hode(stor));
    // Over the drawing, in words: what the bells in it mean, and the alarms that sit on no part of it.
    const systemene = valgt.type === 'aggregat' ? [valgt.s] : valgt.l, staar = systemene.flatMap(s => alarmerI(s).map(p => ({s, p})));
    const under = (s, p) => [systemene.length > 1 ? esc(s.id) : '', window.nabeFolg ? window.nabeFolg.sidenHtml(SK.ip, p.objid) : ''].filter(Boolean).join(', ');
    const alarmHtml = `<div class="sk-alarmer"${staar.length || taus() ? '' : ' hidden'}>${tausLinje(T('Tegningen viser det som sist ble lest.', 'The drawing shows what was read last.'))}${staar.slice(0, 8).map(({s, p}) => `<button type="button" data-o="${esc(p.objid)}" title="${esc(p.name || '')}"><i class="bjelle" aria-hidden="true"></i><b>${esc(alarmNavn(p))}</b>${under(s, p) ? `<small>${under(s, p)}</small>` : ''}</button>`).join('')}${staar.length > 8 ? `<span>${T(`og ${staar.length - 8} til`, `and ${staar.length - 8} more`)}</span>` : ''}</div>`;
    const topp = valgt.type === 'aggregat' ? himmelBort(r.hoyde, r.himmel) : 0;
    const html = `${alarmHtml}<div class="sk-lerret${taus() ? ' taus' : ''}"><svg viewBox="0 ${topp} ${r.bredde} ${r.hoyde - topp}" style="min-width:${Math.round(r.bredde * .73)}px" role="img" aria-label="${esc(valgt.navn)}">${r.svg}</svg><div class="tg-livlag" data-levende="liv" aria-hidden="true"></div></div><div class="sk-under-tegning">${vekslerVelger ? `<div class="sk-tegnet"><span title="${esc(T('Punktene sier ikke hvilken type det er. Velg den som står der, så huskes det.', 'The points do not say which kind it is. Choose the one that is there, and it is remembered.'))}">${T('Tegnet som', 'Drawn as')}</span>${vekslerVelger}</div>` : ''}
      ${taggerHtml(r.brukt)}
      ${vpHtml}
      ${rest.length || rom ? `<div class="sk-rest"><span class="sk-rest-t">${T('Også i systemet', 'Also in the system')}</span>${rom}${rest.map(k => {
        const h = hoved(k);
        return `<button type="button" class="${klasser(k, 'sk-brikke')}" data-o="${esc(h.objid)}"><b>${esc(merke(k))}</b>${k.sted && NAVN[k.sted] ? `<i>${esc(tn(NAVN, k.sted))}</i>` : ''}<span>${esc(verdi(h))}</span></button>`;
      }).join('')}</div>` : ''}
      <div class="sk-fot">${T('Tegnet etter navn og beskrivelse på punktene, ikke etter rørføringen i bygget. Klikk en del for å se punktet, høyreklikk for å feste det i overvåkingen.', 'Drawn from the names and descriptions of the points, not from the piping in the building. Click a part to see its point, right-click to pin it to the watch list.')}</div></div>`;
    settInn(html, nyTegning);
    if (nyTegning) tegnInn();          // in the same breath: a moment later it stood there finished first, and then began to build
  }
  /* One system on paper for the service report: the drawing as it looks now, what is wrong with it, every point
     in it with its value and setpoint, and lines to write on. Printed from the page itself, so it can be saved as PDF. */
  function arkHtml() {
    const d = S.devices.find(x => x.address === SK.ip) || {};
    const valgt = linje.querySelector('.sk-faner .sel')?.textContent.trim() || '';
    const komp = [], sett = new Set();
    for (const el of wrap.querySelectorAll('[data-o]')) {
      const k = SK.kompVed && SK.kompVed.get(el.dataset.o);
      if (k && !sett.has(k)) { sett.add(k); komp.push(k); }
    }
    const merknad = (p) => [['in-alarm', T('i alarm', 'in alarm')], ['fault', T('feil', 'fault')], ['overridden', T('overstyrt', 'overridden')],
      ['out-of-service', T('ute av drift', 'out of service')]].filter(([f]) => hasFlag(p, f)).map(([, o]) => o).join(', ');
    // Which system a part belongs to: RT41 is in every circuit on the sheet, and says nothing without the number of its own.
    const eier = new Map();
    for (const s of SK.systemer || []) for (const k of s.komp) eier.set(k, s);
    const flere = new Set(komp.map((k) => eier.get(k))).size > 1, rader = [];
    const utenKlasse = (t) => String(t).replace(/^SD[0-9A-Z]{2}\s+/, '');
    // A machine has its list on the screen already, part by part and in words, and the sheet has the same one.
    const liste = SK.arkListe; if (liste) for (const b of liste) rader.push({s: eier.get(b.k) || null, kode: b.hvor, navn: b.ord, verdi: b.v, sp: b.p === b.k.pkt.pv && b.k.pkt.sp ? verdi(b.k.pkt.sp) : '', merk: merknad(b.p), uten: ikkeSett(b.p, SK.ip)});
    if (!liste) for (const s of new Set(komp.map((k) => eier.get(k)))) { const q = s && s.type === 'ventilasjon' && window.nabeTolk.systemstatus(s.alle || []); if (q) rader.push({s, kode: '', navn: T('Driftsstatus', 'Running status'), verdi: q.ord, sp: '', merk: q.hvem}); }
    for (const k of liste ? [] : komp) {
      const h = hoved(k);
      if (!h) continue;
      // The setpoint beside the reading it belongs to; alarm points and the rest of the part each get their own line.
      const sp = k.pkt.sp && k.pkt.sp !== h ? k.pkt.sp : null;
      for (const p of [h, ...Object.values(k.pkt).flat().filter(x => x && x !== h && x !== sp)]) {
        rader.push({s: eier.get(k) || null, kode: k.kode || merke(k), navn: utenKlasse((p._fab && window.nabeTolk.sagt(tolkPunkt(p))) || p.description || p.name || p.objid), verdi: verdi(p), sp: p === h && sp ? verdi(sp) : '',
          merk: merknad(p), uten: ikkeSett(p, SK.ip)});
      }
    }
    // An alarm that sits on no part of the drawing is still an alarm in the system.
    const med = new Set(liste ? liste.map((b) => b.p) : komp.flatMap((k) => Object.values(k.pkt).flat())), systemene = new Set(komp.map((k) => eier.get(k)).filter(Boolean));
    for (const s of systemene) for (const p of alarmerI(s)) if (!med.has(p)) rader.push({s, kode: tolkNavn(p.name, p.description).kode || '', navn: alarmNavn(p), verdi: verdi(p), sp: '', merk: merknad(p), uten: ikkeSett(p, SK.ip)});
    const nr = (r) => (r.s && r.s.id) || '';
    if (!liste) rader.sort((a, b) => nr(a).localeCompare(nr(b), 'nb', {numeric: true}) || a.kode.localeCompare(b.kode, 'nb', {numeric: true}));
    const feil = rader.filter(r => r.merk);
    // A part is named once, and a column nobody has anything in is not printed.
    const tab = (l) => {
      const kol = [[liste ? T('Del', 'Part') : T('Tag', 'Tag'), 'kode', 'k'], [T('Beskrivelse', 'Description'), 'navn', ''], [T('Verdi', 'Value'), 'verdi', 't'], [T('Settpunkt', 'Setpoint'), 'sp', 't'], [T('Merknad', 'Remark'), 'merk', '']].filter(([, f]) => l.some((r) => r[f]));
      let sys = null, kode = null;
      return `<table><thead><tr>${kol.map(([t, , c]) => `<th class="${c}">${t}</th>`).join('')}</tr></thead><tbody>${l.map((r) => {
        const nytt = flere && r.s !== sys, ny = nytt || r.kode !== kode; sys = r.s; kode = r.kode;
        return `${nytt && r.s ? `<tr class="ark-sys"><th colspan="${kol.length}">${esc([r.s.id, kursNavn(r.s)].filter(Boolean).join(' '))}</th></tr>` : ''}<tr class="${ny ? 'ny' : ''}">${kol.map(([, f, c]) => `<td class="${c}">${f === 'kode' && !ny ? '' : esc(r[f])}</td>`).join('')}</tr>`;
      }).join('')}</tbody></table>`;
    };
    const tegning = wrap.querySelector('.sk-lerret');
    // The time on the sheet is when it was printed. Values older than that say so.
    const meta = S.cacheMeta[SK.ip] || {}, da = meta.heleAt || meta.readAt, ulest = rader.filter((r) => r.uten).length, lestFoer = da && Date.now() - da > 15 * 60000 ? T('verdiene lest ', 'values read ') + new Date(da).toLocaleString(T('nb-NO', 'en-GB'), {dateStyle: 'medium', timeStyle: 'short'}) : '';
    return `<header><h1>${esc(valgt)}</h1>
        <p>${esc(enhNavn(d) || SK.ip)}, ${esc(SK.ip)}, ${esc(new Date().toLocaleString(T('nb-NO', 'en-GB'), {dateStyle: 'long', timeStyle: 'short'}))}${lestFoer ? `, ${esc(lestFoer)}` : ''}</p></header>
      ${tegning ? tegning.outerHTML : ''}
      <h2>${T('Merknader fra anlegget', 'Flagged in the plant')}</h2>${feil.length ? tab(feil) : `<p>${T('Ingen alarmer, feil eller overstyringer på punktene i dette systemet.', 'No alarms, faults or overrides on the points in this system.')}</p>`}${ulest ? `<p>${T(`${ulest} av ${rader.length} punkter er ikke lest, og kan ikke sies noe om.`, `${ulest} of ${rader.length} points have not been read, and nothing can be said about them.`)}</p>` : ''}
      <h2>${T('Notater', 'Notes')}</h2><div class="ark-linjer"><i></i><i></i><i></i></div>
      <div class="ark-signatur">${T('Utført av / dato', 'Done by / date')}</div>
      <h2>${T('Alle punkter i tegningen', 'Every point in the drawing')}</h2>${tab(rader)}`;
  }
  const skrivArk = () => skrivPapir(arkHtml());

  /* Every tag the drawing is built from, with what it was taken to mean and on what grounds:
     the words of the description, the number of the tag, or what the sensor reads. */
  function taggerHtml(brukt) {
    if (!brukt || !brukt.length) return '';
    // Where a part was put by the words of its description there is nothing more to say. The marks are for the less certain ones.
    const BAS = {beskrivelse: [],
                 tall: ['#', T('Plassert etter nummeret i taggen. Beskrivelsen sa ikke hvor', 'Placed by the number of the tag. The description did not say where')],
                 verdi: ['≈', T('Plassert etter hva føleren leser, siden ordene og nummeret ikke holdt', 'Placed by what the sensor reads, since neither words nor number were enough')],
                 anlegg: ['≈', T('Plassert etter hva følere med samme nummer leser i hele anlegget', 'Placed by what the sensors with this number read all over the plant')],
                 standard: ['?', T('Antatt: ingenting i navnet sa hvor', 'Assumed: nothing in the name said where')]};
    const grupper = new Map();
    for (const b of brukt) { const g = b.hvor || ''; if (!grupper.has(g)) grupper.set(g, []); grupper.get(g).push(b); }
    const rens = (k) => (k.art === 'avgasser' ? tn(ART, 'avgasser') : String(k.beskr || '')).replace(/\s+/g, ' ').slice(0, 46);
    const iOrd = !!brukt[0].p;
    return `<details class="sk-tagger" open><summary>${iOrd ? T('Punktene', 'The points') : T('Tagger brukt', 'Tags used')} <small>${brukt.length}</small></summary><div class="sk-taggrid${iOrd ? ' iord' : ''}">${
      [...grupper].map(([g, l]) => `<div class="sk-tagkol"><div class="sk-tagt">${esc(g)}</div>${l.map(b => {
        // A machine is read point by point: a circuit has a dozen of them, and each one says something of its own.
        if (b.p) return `<button type="button" class="sk-tagrad" data-o="${esc(b.p.objid)}" title="${esc(`${b.p.name || ''}\n${verdi(b.p)}`)}"><span>${esc(b.ord)}</span><em>${esc(b.v)}</em></button>`;
        const h = hoved(b.k), bs = BAS[b.basis] || BAS.beskrivelse;
        const navn = b.k.kode || b.k.eier || (h && h.name) || merke(b.k);
        return `<button type="button" class="sk-tagrad" data-o="${esc(h ? h.objid : '')}" title="${esc((h && h.name) || '')}"><b>${esc(navn)}</b><span>${esc(rens(b.k))}</span><em>${h ? esc(!b.k.pkt.pv && b.k.pkt.alarm.includes(h) ? vaktOrd(b.k) : verdi(h)) : ''}</em>${bs === BAS.beskrivelse ? '' : `<u class="${esc(b.basis)}" title="${esc(bs[1])}">${bs[0]}</u>`}</button>`;
      }).join('')}</div>`).join('')}</div></details>`;
  }
  /* Det som er tegnet flettes inn i det som står der, i stedet for å bytte det ut. Da beholder tegningen hover, fokus, rulling
     og det du har åpnet, og en live-oppdatering endrer bare tallene som faktisk er nye. */
  /* The pipes are drawn the way the water goes: out along the header, up into each circuit when the header has come that far, down again,
     and home along the return. A part comes when the pipe it sits on is there. Gives the time when all of it stands, or 0 when there is no header. */
  const ror0 = (e, t, tt, fra) => { e.style.setProperty('--t0', `${Math.round(t)}ms`); if (tt) e.style.setProperty('--tt', `${Math.round(tt)}ms`); if (fra) e.style.setProperty('--fra', fra); };
  /* And an air handling unit the way the air goes: in from outside, through the unit and down into the building, and then back up and out. */
  function luftTegnes(l) {
    const r = (e) => e.getBoundingClientRect(), til = l.querySelector('.tg-tone[stroke*="tgTil"]'), fra = l.querySelector('.tg-tone[stroke*="tgAvt"]'); if (!til && !fra) return 0;
    const T0 = 140, V = 420, a = til && r(til), b = fra && r(fra), T1 = til ? T0 + V * .8 : T0, klem = (v) => Math.max(0, Math.min(1, v)), naar = (u) => Math.acos(1 - 2 * klem(u)) / Math.PI;
    if (til) ror0(til, T0, V); if (fra) ror0(fra, T1, V);
    // The path goes on down into the building after the bend, so the end of the level part is reached a little before the end.
    const vedTil = (x) => T0 + V * naar((x - a.x) / Math.max(1, a.width) * .82), vedFra = (x) => T1 + V * naar(.18 + (b.right - x) / Math.max(1, b.width) * .82), ved = (x, y) => (til && (!fra || y > (a.y + b.y) / 2) ? vedTil(x) : vedFra(x));
    // What reaches over both ducts, the heat exchanger, is there when the first air comes to it.
    l.querySelectorAll('.sk-k').forEach((e) => { const q = r(e), begge = til && fra && q.y < b.y + 20 && q.bottom > a.y + 10; ror0(e, begge ? vedTil(q.x) : ved(q.x + q.width / 2, q.y + q.height / 2) + 30); });
    l.querySelectorAll('.tg-ror').forEach((e) => { const q = r(e); ror0(e, Math.max(T0, ved(q.x + q.width / 2, 1e5) - 120), 260); });
    const slutt = (fra ? T1 : T0) + V; l.style.setProperty('--tl', `${Math.round(slutt)}ms`); return slutt;
  }
  function vannTegnes(l) {
    const r = (e) => e.getBoundingClientRect(), tur = l.querySelector('.tg-ror.hoved:not(.retur)'), ret = l.querySelector('.tg-ror.hoved.retur'); if (!tur || !ret) return 0;
    const T0 = 160, H = 360, OPP = 170, HJEM = 260, a = r(tur), b = r(ret), klem = (v) => Math.max(0, Math.min(1, v));
    // The same curve as the line is drawn with, turned round: when has it come this far?
    const naar = (u) => Math.acos(1 - 2 * klem(u)) / Math.PI, vedTur = (x) => T0 + H * naar((x - a.x) / Math.max(1, a.width));
    const sett = ror0;
    const kretser = [...l.querySelectorAll('.tg-krets')].map((g) => { const p = [...g.querySelectorAll('.tg-ror')], o = p.find((e) => !e.classList.contains('retur')), n = p.find((e) => e.classList.contains('retur') && !e.classList.contains('tynn')); return o && n && {p, o, n, ro: r(o), rn: r(n), t: vedTur(r(o).x)}; }).filter(Boolean);
    const sist = Math.max(T0 + H, ...kretser.map((k) => k.t + 2 * OPP)), slutt = sist + HJEM, vedRet = (x) => sist + HJEM * naar((b.right - x) / Math.max(1, b.width));
    sett(tur, T0, H); sett(ret, sist, HJEM, '-1');
    const iKrets = new Map(); for (const k of kretser) for (const e of k.p) { iKrets.set(e, k); if (e === k.o) sett(e, k.t, OPP); else if (e === k.n) sett(e, k.t + OPP, OPP); else sett(e, k.t + OPP * 1.2, 140); }
    // Where in time a place on the drawing is reached.
    const vedSted = (x, y, bunn = y) => {
      if (y > b.y - 6) return vedRet(x); if (bunn > a.y - 14) return vedTur(x);
      const k = kretser.reduce((m, q) => { const d = Math.abs((q.ro.x + q.rn.x) / 2 - x); return !m || d < m[1] ? [q, d] : m; }, null); if (!k) return vedTur(x);
      const q = k[0], opp = klem((q.ro.bottom - y) / Math.max(1, q.ro.height)); return Math.abs(x - q.ro.x) <= Math.abs(x - q.rn.x) ? q.t + OPP * opp : q.t + OPP * (2 - opp);
    };
    l.querySelectorAll('.tg-ror').forEach((e) => { if (e !== tur && e !== ret && !iKrets.has(e)) { const q = r(e); sett(e, vedSted(q.x, q.bottom), 240); } });
    l.querySelectorAll('.tg-knute').forEach((e) => { const q = r(e); sett(e, vedSted(q.x + q.width / 2, q.y + q.height / 2)); });
    l.querySelectorAll('.sk-k').forEach((e) => { const q = r(e); sett(e, vedSted(q.x + q.width / 2, q.y + q.height / 2, q.bottom) + 40); });
    l.style.setProperty('--tl', `${Math.round(slutt)}ms`); return slutt;
  }
  function tegnInn() {
    const l = wrap.querySelector('.sk-lerret');
    if (!l || !document.body.classList.contains('glatt')) return;
    l.querySelectorAll('.tg-ror,.tg-tone').forEach((e) => e.setAttribute('pathLength', '1'));
    [...l.querySelectorAll('.sk-k')].map((e) => [e, e.getBoundingClientRect().x]).sort((a, b) => a[1] - b[1]).forEach(([e], i) => e.style.setProperty('--nr', i));
    l.style.removeProperty('--tl'); const slutt = vannTegnes(l) || luftTegnes(l);
    l.classList.add('sk-tegnes');
    setTimeout(() => { l.classList.remove('sk-tegnes'); l.querySelectorAll('.tg-ror,.tg-tone').forEach((e) => e.removeAttribute('pathLength')); l.querySelectorAll('[style*="--t0"]').forEach((e) => ['--t0', '--tt', '--fra'].forEach((v) => e.style.removeProperty(v))); }, Math.max(1700, slutt + 500));
  }
  function morf(a, b) {
    const bk = b.childNodes;
    for (let i = 0; i < bk.length; i++) {
      const x = a.childNodes[i], y = bk[i];
      if (!x) { a.appendChild(y.cloneNode(true)); continue; }
      if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName) { x.replaceWith(y.cloneNode(true)); continue; }
      if (y.nodeType !== 1) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; continue; }
      if ((x.dataset.levende && x.dataset.levende === y.dataset.levende) || x.isEqualNode(y)) continue;
      for (const at of [...x.attributes]) if (!y.hasAttribute(at.name) && !(x.nodeName === 'DETAILS' && at.name === 'open')) x.removeAttribute(at.name);
      for (const at of [...y.attributes]) if (x.getAttribute(at.name) !== at.value && !(x.nodeName === 'DETAILS' && at.name === 'open')) x.setAttribute(at.name, at.value);
      morf(x, y);
    }
    while (a.childNodes.length > bk.length) a.lastChild.remove();
  }
  function settLinje(html) { const apen = linje.querySelector('.menu-pop:not([hidden])'); if (apen) return; morfInn(linje, html); const v = linje.querySelector('.sk-faner .sel'); if (v && linje._valgt !== v.dataset.fane) { linje._valgt = v.dataset.fane; v.scrollIntoView({block: 'nearest', inline: 'nearest'}); } }
  /* The water and the air run apart from the page (nabe-liv.js). A dashed line that moves is a new picture of the whole drawing sixty
     times a second when the page does it for itself. The lines stand in the drawing all the same, for paper and for those who want it
     at rest, and are only hidden while the other ones run. */
  let livK = null, livLag = null;
  // Of a device that has stopped answering, nobody knows whether anything runs. Its drawing stands still.
  const taus = () => !!SK.ip && !!window.nabeKontakt && window.nabeKontakt.borte(SK.ip);
  const sagtTaus = () => { const t = window.nabeKontakt.linje(SK.ip); return t.charAt(0).toUpperCase() + t.slice(1); };
  const tausLinje = (hva) => { wrap.classList.toggle('taus', taus()); return taus() ? `<span class="sk-taus">${window.nabeKontakt.tegn('borte')}<b>${esc(sagtTaus())}</b><small>${hva}</small></span>` : ''; };
  // The rooms and the terminals say it in a line of their own, over the numbers.
  const tausTall = () => { const l = tausLinje(T('Tallene er de som sist ble lest.', 'The numbers are the ones read last.')); return l && `<div class="sk-alarmer">${l}</div>`; };
  document.addEventListener('DOMContentLoaded', () => { let foer = ''; if (window.nabeKontakt) window.nabeKontakt.lytt(() => { const n = taus() ? window.nabeKontakt.linje(SK.ip) : ''; if (n === foer) return; foer = n; if (!wrap.hidden) oppdater(); }); });
  function synkLiv() {
    const l = wrap.querySelector('.sk-lerret'), sv = l && l.querySelector(':scope > svg'), lag = l && l.querySelector('.tg-livlag'), paa = !!sv && !!lag && !wrap.hidden && !!window.nabeLiv && !bevegelseAv() && !taus();
    if (l) l.classList.toggle('med-liv', paa);
    if (!paa) { if (livK) livK.synlig(false); return; }
    if (livLag !== lag) { if (livK) livK.slipp(); lag.innerHTML = '<canvas></canvas>'; livLag = lag; livK = window.nabeLiv.koble(lag.firstChild); }
    const r = sv.getBoundingClientRect(), W = Math.round(r.width), H = Math.round(r.height); if (!W || !H) return;
    Object.assign(lag.firstChild.style, {width: `${W}px`, height: `${H}px`});
    const natt = document.documentElement.dataset.theme !== 'light', lysere = (f) => (natt ? f.replace(/\d+/g, (n) => Math.min(255, Math.round(n * 1.35))) : f);
    const toner = (e) => { const m = /url\(["']?#([^"')]+)/.exec(e.getAttribute('stroke') || ''), g = m && sv.querySelector(`#${CSS.escape(m[1])}`); if (!g) return null; const a = (n) => parseFloat(g.getAttribute(n)) || 0;
      return {fra: [a('x1'), a('y1')], til: [a('x2'), a('y2')], stopp: [...g.children].map((s) => [Math.max(0, Math.min(1, parseFloat(s.getAttribute('offset')) || 0)), lysere(s.getAttribute('stop-color') || '#fff')])}; };
    const linjer = [...sv.querySelectorAll('.tg-vann,.tg-luft')].map((e) => {
      const m = e.getCTM(), s = getComputedStyle(e), luft = e.classList.contains('tg-luft'), dash = luft ? [26, 70] : [7, 27], sum = dash[0] + dash[1], tid = 1000 * (parseFloat(s.getPropertyValue('--tid')) || (luft ? 2 : 1.5));
      return {d: e.getAttribute('d'), m: [m.a, m.b, m.c, m.d, m.e, m.f], toner: toner(e), f: s.stroke, b: parseFloat(s.strokeWidth) || 2, al: 1, dash, fart: sum / tid, fase: -1000 * (parseFloat(e.style.animationDelay) || 0) * sum / tid};
    });
    const hull = [...sv.querySelectorAll('.tg-maskin,.tg-kant.tg-fyll')].map((e) => { const b = e.getBoundingClientRect(), x = b.x - r.x, y = b.y - r.y, rx = parseFloat(e.getAttribute('rx')) || 0; return [x, y, b.width, b.height, e.nodeName === 'circle' ? b.width / 2 : rx * r.width / (sv.viewBox.baseVal.width || r.width)]; }).filter((h) => h[2] > 0);
    livK.sett({W, H, D: Math.min(3, window.devicePixelRatio || 1), f: {}, linjer, hull, stille: false}); livK.synlig(true);
  }

  /* An air handler has sky over its roof. In a low window that is what is given up, so the valves at the bottom are not cut in two. */
  const himmelBort = (h, ledig = 46) => Math.max(0, Math.min(ledig, Math.round(h + 298 - window.innerHeight)));
  let himmelTid = 0; window.addEventListener('resize', () => { clearTimeout(himmelTid); himmelTid = setTimeout(() => { if (!wrap.hidden) { tegn(); synkLiv(); } }, 120); });
  /* The same drawing with new numbers is changed where it stands. Another drawing is another drawing: parts of the old one that were made
     into parts of the new one slid and changed colour on the way. */
  let iGlid = false;
  function settInn(html, ny) {
    if (ny) { wrap.replaceChildren(); wrap._html = ''; }
    if (wrap._html === html && wrap.firstChild) return;
    wrap._html = html;
    const rull = wrap.querySelector('.sk-lerret');
    const rx = rull ? rull.scrollLeft : 0, ry = wrap.scrollTop;
    // Drawn for another width: every part glides from where it stood to where it stands now.
    const vb = () => { const v = wrap.querySelector('.sk-lerret svg'); return v ? v.viewBox.baseVal.width : 0; }, for_ = vb(), vh = () => { const v = wrap.querySelector('.sk-lerret svg'); return v ? v.viewBox.baseVal.height : 0; }, hFor = vh(), sto = new Map(); if (for_ && !bevegelseAv() && !wrap.querySelector('.sk-tegnes')) wrap.querySelectorAll('.sk-lerret .sk-k[data-o]').forEach(e => { const r = e.getBoundingClientRect(); sto.set(e.dataset.o, [r.x + r.width / 2, r.y + r.height / 2]); });
    if (wrap.firstChild) { const mal = document.createElement('template'); mal.innerHTML = html; morf(wrap, mal.content); }
    else wrap.innerHTML = html;
    const lerret = wrap.querySelector('.sk-lerret');
    if (lerret && rx) lerret.scrollLeft = rx;
    wrap.scrollTop = ry;
    if (sto.size && (iGlid ? Math.abs(vh() - hFor) > 20 : Math.abs(vb() - for_) > 2)) {
      const sv = wrap.querySelector('.sk-lerret svg'), m = sv ? vb() / Math.max(1, sv.clientWidth) : 0; if (!sv) { merkValgt(); synkLiv(); return; }
      sv.querySelectorAll('.sk-k[data-o]').forEach(e => { const g = sto.get(e.dataset.o); if (!g) return; const r = e.getBoundingClientRect(), dx = (g[0] - r.x - r.width / 2) * m, dy = (g[1] - r.y - r.height / 2) * m; if (Math.abs(dx) + Math.abs(dy) > 1) e.animate([{transform: `translate(${dx}px,${dy}px)`}, {transform: 'none'}], {duration: 420, easing: 'cubic-bezier(.22,1,.36,1)'}); });
      sv.querySelectorAll('.tg-kanal,.tg-tone,.tg-kasse,.tg-ror,.tg-rute').forEach(e => e.animate([{opacity: .25}, {}], {duration: 360, easing: 'ease'}));
    }
    merkValgt(); synkLiv();
  }

  /* Rooms: one card each, the ones furthest from their setpoint first. */
  /* How the rooms lie around their setpoints, on one line: a dot per room, the middle band is within half a degree.
     The words next to it say the same thing, so nothing depends on seeing the dots. */
  // How far a room is from its setpoint. Nought degrees is what a controller says when nobody has given it one, and no room is twenty over that.
  const avvikI = (r) => { const t = r.temp && r.temp.value, s = r.tempSp && r.tempSp.value; return typeof t === 'number' && typeof s === 'number' && s > 5 && s < 40 && t !== 0 ? t - s : null; };
  function romSpredning(rom) {
    const a = rom.map((r) => ({r, d: avvikI(r)})).filter((x) => x.d !== null);
    if (a.length < 3) return '';
    const inne = a.filter((x) => Math.abs(x.d) <= 0.5).length;
    const over = a.filter((x) => x.d > 0.5).length, under = a.filter((x) => x.d < -0.5).length;
    const pos = (d) => 50 + Math.max(-2, Math.min(2, d)) / 2 * 46;
    const dotter = a.map((x) => `<i style="left:${pos(x.d).toFixed(1)}%" title="${esc(x.r.rom)} ${x.d > 0 ? '+' : '−'}${des(Math.abs(x.d).toFixed(1))}"></i>`).join('');
    const ord = [T(`${inne} av ${a.length} rom innenfor ±0,5 grader`, `${inne} of ${a.length} rooms within ±0.5 degrees`)];
    if (over) ord.push(T(`${over} varmere`, `${over} warmer`));
    if (under) ord.push(T(`${under} kaldere`, `${under} colder`));
    return `<div class="sk-spredning"><span class="sp-skala"><b class="sp-band"></b>${dotter}</span><span class="sp-ord">${ord.join(', ')}</span><span class="sp-akse"><i>−2</i><i>${esc(T('settpunkt', 'setpoint'))}</i><i>+2</i></span></div>`;
  }

  const rensBeskr = (p) => String(p.description || p.name).replace(/^SD\w{2}\s+/, '').replace(/\s*\b1\s*=.*$/, '').replace(/\s*-\s*(auto-?\/?manuell )?vender$/i, '').trim() || p.name;
  // «Bryter 1=Av 2=Manuell 3=Auto» says what it can be set to and not what it is the switch of. That is in the tag: SB03 is a valve.
  const venderNavn = (p) => { const b = rensBeskr(p), x = tolkPunkt(p); return /^(bryter|vender|auto\S*|switch|mode|modus)?$/i.test(b) || b === p.name ? [tn(ART, x.art), x.kode].filter(Boolean).join(' ') || b : b; };
  // What stands large on a room: its temperature, or whether anybody is there where nobody measures one.
  const stor = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const romStort = (r) => { const f = r.temp ? null : window.nabeTolk.romFolk(r), s = window.nabeTolk.romSpjeld(r); return r.temp ? verdi(r.temp) : f !== null ? (f ? T('I bruk', 'In use') : T('Ledig', 'Vacant')) : s ? stor(s.apent === null ? T('ulikt', 'mixed') : s.tekst) : (romAndre(r) || ['–'])[0]; };
  // A room with nothing but its dampers, or its radiator: the air it gets, or what the valve is told. And what that is, under it.
  const romAndre = (r) => { const m = window.nabeTolk.romMengde(r), l = [[m !== null, () => [`${Math.round(m)} m³/h`, T('luftmengde', 'air flow')]], [r.co2, () => [verdi(r.co2), 'CO2']], [r.luft, () => [verdi(r.luft), T('luft', 'air')]], [r.varme, () => [verdi(r.varme), T('varme', 'heating')]], [r.kjol, () => [verdi(r.kjol), T('kjøling', 'cooling')]]].find(([har]) => har); return l ? l[1]() : null; };
  // And under it what the dampers do, where there is no setpoint to stand there.
  const romUnder = (r) => { const s = r.temp ? null : window.nabeTolk.romSpjeld(r); return r.temp ? '' : !s ? (window.nabeTolk.romFolk(r) === null && romAndre(r) || ['', ''])[1] : s.apent === null ? s.tekst : window.nabeTolk.romFolk(r) === null ? T('spjeld', 'dampers') : `${T('spjeld', 'dampers')} ${s.tekst}`; };
  // What a point is called in its own room: the words, or the part and what it is about. The room is said already.
  const iRomNavn = (p, r) => { if (p.description) return rensBeskr(p); const t = tolkNavn(p.name || '', ''); return [t.kode, String(t.hale || '').replace(/_/g, ' ')].filter(Boolean).join(' ') || p.name; };
  function romHtml(rom) {
    const tall = (p) => p && typeof p.value === 'number' ? p.value : null;
    const avvik = avvikI;
    const sortert = [...rom].sort((a, b) => Math.abs(avvik(b) ?? -1) - Math.abs(avvik(a) ?? -1) || a.rom.localeCompare(b.rom, 'no', {numeric: true}));
    const bar = (navn, p) => {
      const v = tall(p);
      return v === null ? '' : `<span class="rk-linje"><i>${navn}</i><span class="rk-bar"><b style="width:${Math.max(0, Math.min(100, v)).toFixed(0)}%"></b></span><em>${esc(verdi(p))}</em></span>`;
    };
    const ettSys = new Set(rom.map((r) => r.sys)).size === 1;                                   // said in the heading
    return `<div class="sk-romgitter">${sortert.map(r => {
      const a = avvik(r), h = r.temp || r.co2 || r.varme || r.kjol || r.luft || r.lux || r.lys || r.mengde || r.bevegelse || (r.spjeld || [{}])[0], sp = window.nabeTolk.romSpjeld(r), folk = window.nabeTolk.romFolk(r);
      const over = r.co2 && r.co2Sp && tall(r.co2) !== null && tall(r.co2Sp) !== null && tall(r.co2) > tall(r.co2Sp);
      const lyst = paa(r.lys) || (typeof (r.lys || {}).value === 'number' && r.lys.value > 0) || folk;
      return `<button type="button" class="sk-romkort${SK.klikket === h.objid ? ' valgt' : ''}${lyst ? ' lys' : ''}" data-rom="${esc(r.rom)}" data-hus="${esc(r.hus || '')}" data-o="${esc(h.objid)}">
        <span class="rk-topp"><b>${esc(r.rom)}</b>${window.nabeTolk.romKalt(r) ? `<span class="rk-navn" title="${esc(window.nabeTolk.romKalt(r))}">${esc(window.nabeTolk.romKalt(r))}</span>` : ''}${romAlarm(r).length ? `<span class="rk-haand" title="${esc(T('I alarm: ', 'In alarm: ') + romAlarm(r).map(p => alarmNavn(p)).join(', '))}"><i class="bjelle" aria-hidden="true"></i></span>` : ''}${romHaand(r).length ? `<span class="rk-haand" title="${esc(T('I hånd: ', 'In hand: ') + romHaand(r).map(p => `${venderNavn(p)}, ${verdi(p)}`).join('. '))}">${HAANDTEGN}</span>` : ''}${ettSys ? '' : `<i>${esc(r.sys)}</i>`}</span>
        <span class="rk-temp">${esc(romStort(r))}</span>
        <span class="rk-sp">${r.tempSp ? `${T('settpunkt', 'setpoint')} ${esc(verdi(r.tempSp))}` : esc(romUnder(r)) || '&nbsp;'}${a !== null && Math.abs(a) >= 0.05 ? `<em>${a > 0 ? '+' : '−'}${des(Math.abs(a).toFixed(1))}</em>` : ''}</span>
        ${bar(T('Varme', 'Heating'), r.varme)}${bar(T('Kjøling', 'Cooling'), r.kjol)}${bar(T('Luft', 'Air'), r.luft)}${sp && r.temp ? `<span class="rk-co2"><i>${T('Spjeld', 'Damper')}</i>${esc(sp.tekst)}</span>` : ''}
        ${r.bevegelse && (r.temp || folk === null) ? `<span class="rk-co2"><i>${T('Nærvær', 'Presence')}</i>${folk === null ? esc(verdi(r.bevegelse)) : folk ? T('noen der', 'someone there') : T('ingen', 'nobody')}</span>` : ''}${window.nabeTolk.romVindu(r) !== null ? `<span class="rk-co2"><i>${T('Vindu', 'Window')}</i>${window.nabeTolk.romVindu(r) ? T('åpent', 'open') : T('lukket', 'closed')}</span>` : ''}${r.lys ? `<span class="rk-co2"><i>${T('Lys', 'Light')}</i>${esc(verdi(r.lys))}</span>` : ''}${window.nabeTolk.romMengde(r) !== null && !romStort(r).endsWith('m³/h') ? `<span class="rk-co2"><i>${T('Mengde', 'Flow')}</i>${Math.round(window.nabeTolk.romMengde(r))} m³/h</span>` : ''}
        ${r.lux && tall(r.lux) !== null ? `<span class="rk-co2"><i>lux</i>${esc(verdi(r.lux))}${r.luxSp ? ` <small>/ ${esc(verdi(r.luxSp))}</small>` : ''}</span>` : ''}
        ${r.co2 ? `<span class="rk-co2${over ? ' over' : ''}"><i>CO2</i>${r.co2Sp && tall(r.co2) !== null && tall(r.co2Sp) !== null ? `${Math.round(tall(r.co2))} <small>/ ${esc(`${Math.round(tall(r.co2Sp))} ${r.co2.unit_symbol || 'ppm'}`)}</small>` : esc(verdi(r.co2))}</span>` : ''}
      </button>`;
    }).join('')}</div>${romSpredning(sortert)}
    <div class="sk-fot">${sortert.some(r => avvik(r) !== null) ? T('Rommene er funnet i navnene på punktene, og de som er lengst fra settpunktet står først.', 'The rooms are found in the names of the points, and those furthest from their setpoint come first.') : T('Rommene er funnet i navnene og beskrivelsene på punktene.', 'The rooms are found in the names and the descriptions of the points.')}</div>`;
  }


  // Whether the plant this device belongs to has any rooms to show. Asked for every picture of a drawing that moves, so it is remembered.
  let harRom = {ip: '', t: 0, svar: false};
  function byggHarRom() {
    const M = window.nabeModerne, d = S.devices.find(x => x.address === SK.ip), naa = performance.now(); if (!M || !M.rom || !d) return false;
    if (harRom.ip !== SK.ip || naa - harRom.t > 5000) { const ips = new Set(S.devices.filter(x => x._range === d._range).map(x => x.address)); harRom = {ip: SK.ip, t: naa, svar: M.rom().some(r => ips.has(r.ip))}; }
    return harRom.svar;
  }
  /* The rooms an air handling unit serves, from the box its ducts go down to. One room is a press further in. */
  const rommene = document.createElement('div');
  rommene.id = 'rommeneOverlay'; rommene.className = 'gs-overlay'; rommene.hidden = true;
  rommene.setAttribute('role', 'dialog'); rommene.setAttribute('aria-modal', 'true');
  document.body.append(rommene);
  function aapneRommene(s) {
    const alle = samleRom([...s.romData.values()]), l = alle.filter(r => r.temp || r.co2 || r.varme || r.kjol || r.luft || r.mengde || r.bevegelse || r.lys || r.spjeld);
    if (alle.length === 1 && l.length === 1) { aapneRom(l[0].rom, l[0].hus); return; }      // a list of one is a press for nothing
    rommene.innerHTML = `<div class="gs-modal rm-modal"><div class="gs-head"><span class="gd-tittel">${esc(T('Rom på ', 'Rooms on ') + (s.id || T('aggregatet', 'the unit')))}</span><span class="rp-sys">${alle.length} ${alle.length === 1 ? T('rom', 'room') : T('rom', 'rooms')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="rm-kropp">${l.length ? romHtml(l) : `<p class="rm-navn">${alle.map(r => `<button type="button" class="btn" data-rom="${esc(r.rom)}" data-hus="${esc(r.hus || '')}">${esc(r.rom)}</button>`).join('')}</p>`}</div></div>`;
    rommene.hidden = false;
  }
  rommene.addEventListener('click', (e) => {
    if (e.target === rommene || e.target.closest('.gs-close')) { rommene.hidden = true; return; }
    const k = e.target.closest('[data-rom]'); if (k) aapneRom(k.dataset.rom, k.dataset.hus);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !rommene.hidden && romLag.hidden) { rommene.hidden = true; e.stopPropagation(); } }, true);
  /* A room, opened: the reading with its distance from the setpoint on a scale, what the
     valve and the damper are asked to do, the air quality, and every point the room has. */
  const romLag = document.createElement('div');
  romLag.id = 'romOverlay';
  romLag.className = 'gs-overlay';
  romLag.setAttribute('role', 'dialog');
  romLag.setAttribute('aria-modal', 'true');
  romLag.hidden = true;
  document.body.append(romLag);
  function aapneRom(navn, hus) {
    const liste = SK.romListe || [], r = (hus !== undefined && liste.find(x => x.rom === navn && String(x.hus || '') === String(hus || ''))) || liste.find(x => x.rom === navn) || SK.systemer.flatMap(s => [...s.romData.values()]).find(x => x.rom === navn);
    if (!r) return;
    const tall = (p) => p && typeof p.value === 'number' ? p.value : null;
    const a = avvikI(r);
    const skala = a === null ? '' : `<div class="rp-skala" aria-hidden="true"><i></i><b style="left:${Math.max(3, Math.min(97, 50 + a / 3 * 50)).toFixed(1)}%"></b><span class="l">−3</span><span class="m">${esc(verdi(r.tempSp))}</span><span class="h">+3</span></div>`;
    const bar = (tittel, p) => tall(p) === null ? '' : `<div class="rp-linje"><i>${tittel}</i><span class="rk-bar"><b style="width:${Math.max(0, Math.min(100, tall(p))).toFixed(0)}%"></b></span><em>${esc(verdi(p))}</em></div>`;
    const co2 = r.co2 ? `<div class="rp-linje"><i>CO2</i><span class="rk-bar${r.co2Sp && tall(r.co2) > tall(r.co2Sp) ? ' over' : ''}"><b style="width:${Math.max(2, Math.min(100, tall(r.co2) / (tall(r.co2Sp) || 1000) * 60)).toFixed(0)}%"></b></span><em>${esc(verdi(r.co2))}${r.co2Sp ? ' / ' + esc(verdi(r.co2Sp)) : ''}</em></div>` : '';
    const lux = r.lux ? `<div class="rp-linje"><i>lux</i><em>${esc(verdi(r.lux))}${r.luxSp ? ' / ' + esc(verdi(r.luxSp)) : ''}</em></div>` : '';
    const rader = (r.alle || []).filter(p => p.type !== 'schedule').slice(0, 60);
    const spj = window.nabeTolk.romSpjeld(r), festet = r.temp && S.watch.some(w => w.ip === SK.ip && w.objid === r.temp.objid);
    romLag.innerHTML = `<div class="gs-modal rp-modal"><div class="gs-head"><span class="gd-tittel">${esc([T('Rom ', 'Room ') + r.rom, window.nabeTolk.romKalt(r)].filter(Boolean).join(', '))}</span><span class="rp-sys">${esc(r.sys || '')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="rp-kropp"><div class="rp-stor"><b>${esc(romStort(r))}</b><span>${r.tempSp ? T('settpunkt ', 'setpoint ') + esc(verdi(r.tempSp)) : esc(romUnder(r))}${a !== null && Math.abs(a) >= 0.05 ? ` <em>${a > 0 ? '+' : '−'}${des(Math.abs(a).toFixed(1))}</em>` : ''}</span></div>
        ${romAlarm(r).map(p => `<button type="button" class="rp-haand a" data-o="${esc(p.objid)}"><i class="bjelle" aria-hidden="true"></i><span>${esc(window.nabeTolk.alarmNavn(p).replace(`, ${r.rom}`, ''))}</span><b>${esc(flaggArsak(p) || (typeof p.value === 'number' && window.nabeTolk.staarIAlarm(p) ? `${T('kode', 'code')} ${p.value}` : T('i alarm', 'in alarm')))}</b></button>`).join('')}${romHaand(r).map(p => `<button type="button" class="rp-haand" data-o="${esc(p.objid)}">${HAANDTEGN}<span>${esc(venderNavn(p))}</span><b>${esc(verdi(p))}</b></button>`).join('')}${skala}${bar(T('Varme', 'Heating'), r.varme)}${bar(T('Kjøling', 'Cooling'), r.kjol)}${bar(T('Luft', 'Air'), r.luft)}${spj && r.temp ? `<div class="rp-linje"><i>${T('Spjeld', 'Dampers')}</i><em>${esc(spj.tekst)}</em></div>` : ''}${co2}${lux}
        <div class="rp-liste">${rader.map(p => `<button type="button" class="rp-rad" data-o="${esc(p.objid)}"><span>${esc(p.description ? String(p.description).replace(/^SD\w{2}\s+/, '') : iRomNavn(p, r))}</span><small>${esc(p.name)}</small><b>${esc(verdi(p))}</b></button>`).join('')}</div>
        <div class="op-knapper">${r.temp ? `<button type="button" class="btn" data-rp="fest">${festet ? T('Ta ut av overvåkingen', 'Remove from the watch list') : T('Fest temperaturen', 'Pin the temperature')}</button>` : ''}</div></div></div>`;
    romLag.hidden = false;
    romLag._rom = r;
  }
  romLag.addEventListener('click', async (e) => {
    if (e.target === romLag || e.target.closest('.gs-close')) { romLag.hidden = true; return; }
    const r = romLag._rom;
    if (e.target.closest('[data-rp="fest"]') && r && r.temp) {
      const var_ = S.watch.some(w => w.ip === SK.ip && w.objid === r.temp.objid);
      togglePin(r.temp.objid);
      toast(var_ ? T('Tatt ut av overvåkingen', 'Removed from the watch list') : T('Festet i overvåkingen', 'Pinned to the watch list'));
      aapneRom(r.rom, r.hus);
      return;
    }
    const k = e.target.closest('.rp-rad, .rp-haand');
    if (k) { romLag.hidden = true; rommene.hidden = true; SK.klikket = k.dataset.o; try { await selectPoint(k.dataset.o); } catch { /* the inspector says what went wrong */ } }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !romLag.hidden) { romLag.hidden = true; e.stopPropagation(); } }, true);

  /* A card that follows the pointer: everything the part has, in words. */
  const kort = document.createElement('div');
  kort.id = 'skKort';
  kort.className = 'sk-kort';
  kort.hidden = true;
  document.body.append(kort);
  const ROLLENAVN = {pv: ['Verdi', 'Value'], sp: ['Settpunkt', 'Setpoint'], paadrag: ['Pådrag', 'Signal'], drift: ['Drift', 'Running'], start: ['Start', 'Start'],
    vender: ['Vender', 'Switch'], manuell: ['Manuell verdi', 'Manual value'], virkningsgrad: ['Virkningsgrad', 'Efficiency'],
    // A heat pump or a chiller, its circuits and its compressors.
    status: ['Tilstand', 'State'], tilstand: ['Tilstand', 'State'], modus: ['Modus', 'Mode'], maal: ['Settpunkt nå', 'Setpoint now'], grense: ['Grense', 'Limit'], avgitt: ['Avgitt', 'Delivered'], tilfort: ['Strøm inn', 'Power input'],
    virkning: ['Effektfaktor', 'Efficiency'], timer: ['Driftstid', 'Run hours'], starter: ['Starter', 'Starts'], sier: ['Melder', 'Reports'], hTrykk: ['Trykk, kondensator', 'Condenser pressure'], hTemp: ['Kondenserer ved', 'Condenses at'],
    lTrykk: ['Trykk, fordamper', 'Evaporator pressure'], lTemp: ['Fordamper ved', 'Evaporates at'], trykkgass: ['Trykkgass', 'Discharge gas'], sugegass: ['Sugegass', 'Suction gas'], stilling: ['Ekspansjonsventil', 'Expansion valve'], overhet: ['Overheting', 'Superheat'],
    vaeske: ['Væskerør', 'Liquid line'], vifter: ['Vifter', 'Fans'], turtall: ['Turtall', 'Speed'], gass: ['Trykkgass', 'Discharge gas'], suge: ['Sugegass', 'Suction gas'], ampere: ['Strøm', 'Current'], volt: ['Spenning', 'Voltage'], effekt: ['Effekt', 'Power']};
  function visKort(el) {
    const k = SK.kompVed && SK.kompVed.get(el.dataset.o);
    if (!k) { kort.hidden = true; return; }
    const rader = Object.entries(k.pkt).filter(([r, p]) => p && !Array.isArray(p) && ROLLENAVN[r])
      .map(([r, p]) => `<span class="skk-rad"><i>${tn(ROLLENAVN, r)}</i><b>${esc(verdi(p))}</b></span>`);
    const al = k.pkt.alarm.map(p => `<span class="skk-rad${staarIAlarm(p) ? ' alarm' : ''}"><i>${esc(String(p.description || p.name || '').split(' - ').pop().slice(0, 30))}</i><b>${esc(verdi(p))}</b></span>`).slice(0, 4);
    const w = S.watch.find(x => x.ip === SK.ip && Object.values(k.pkt).flat().some(p => p && p.objid === x.objid));
    const linje = w && typeof sparkPunkter === 'function' ? sparkPunkter(w.hist) : null;
    // On a machine the part has its name from the drawing, and the water has one more: which exchanger it comes from.
    const mer = k.kalt && k.pkt.pv ? window.nabeTolk.sagt(tolkPunkt(k.pkt.pv)) : '';
    kort.innerHTML = `<b class="skk-t">${esc(k.kalt ? T(...k.kalt) : k.kode || k.eier || tn(ART, k.art))}</b>${k.kalt ? (k.art === 'temp' && k.sted !== 'ute' && mer ? `<span class="skk-u">${esc(mer)}</span>` : '') : `<span class="skk-u">${esc(k.beskr || tn(ART, k.art))}${k.sted && NAVN[k.sted] ? ', ' + esc(tn(NAVN, k.sted)) : ''}</span>`}
      ${rader.join('')}${al.join('')}
      ${linje ? `<svg class="skk-spark" viewBox="0 0 62 20" preserveAspectRatio="none"><polyline points="${linje}"/></svg>` : ''}
      <span class="skk-hint">${w ? T('Festet i overvåkingen', 'Pinned to the watch list') : T('Høyreklikk for å feste', 'Right-click to pin')}</span>`;
    kort.hidden = false;
    const r = el.getBoundingClientRect(), b = kort.offsetWidth, h = kort.offsetHeight;
    kort.style.left = Math.round(r.right + 14 + b > window.innerWidth - 8 ? Math.max(8, r.left - b - 14) : r.right + 14) + 'px';
    kort.style.top = Math.round(Math.max(8, Math.min(window.innerHeight - h - 8, r.top + r.height / 2 - h / 2))) + 'px';
  }
  wrap.addEventListener('mouseover', (e) => { const el = e.target.closest('.sk-k[data-o], .sk-brikke[data-o]'); if (el) visKort(el); else kort.hidden = true; });
  wrap.addEventListener('mouseleave', () => { kort.hidden = true; });
  wrap.addEventListener('focusin', (e) => { const el = e.target.closest('.sk-k[data-o]'); if (el) visKort(el); });
  wrap.addEventListener('focusout', () => { kort.hidden = true; });
  wrap.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('[data-o]');
    if (!el || !el.dataset.o || !S.pointIndex.get(el.dataset.o) || el.closest('[data-rom]')) return;
    e.preventDefault();
    const festet = S.watch.some(w => w.ip === SK.ip && w.objid === el.dataset.o);
    togglePin(el.dataset.o);
    toast(festet ? T('Tatt ut av overvåkingen', 'Removed from the watch list') : T('Festet i overvåkingen', 'Pinned to the watch list'));
    kort.hidden = true;
  });
  function merkValgt() {
    wrap.querySelectorAll('.valgt').forEach(e => e.classList.remove('valgt'));
    // What the panel is about, wherever it was chosen: pressed here, in the table, or found by searching. A point that is not drawn by itself is a part of one that is.
    const o = S.selected || SK.klikket, paa = (x) => [...wrap.querySelectorAll(`[data-o="${CSS.escape(x)}"]`)]; if (!o) return; let l = paa(o);
    if (!l.length) { const k = SK.systemer.flatMap((s) => s.komp || []).find((q) => iPkt(q, o)), h = k && hoved(k); l = h ? paa(h.objid) : []; }
    l.forEach((e) => e.classList.add('valgt'));
  }

  bryter.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (SK.vis === (b.dataset.v === 'skjema')) return;
    sideBytte(() => {
      SK.vis = b.dataset.v === 'skjema';
      savePrefs({skjemaVis: SK.vis});
      oppdater();
    });
  });
  const lukkMer = () => { const p = linje.querySelector('.menu-pop'), b = linje.querySelector('[data-mer]'); if (p) p.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); };
  document.addEventListener('click', (e) => { if (!e.target.closest('.sk-mer')) lukkMer(); });
  const velg = async (el) => {
    if (el.closest('[data-mer]')) { const p = linje.querySelector('.menu-pop'), apen = p.hidden; p.hidden = !apen; el.closest('[data-mer]').setAttribute('aria-expanded', String(apen)); return; }
    if (el.closest('.sk-mer .menu-item')) lukkMer();
    const ve = el.closest('[data-ventil]');
    if (ve) { const l = ventilLagret(); l[SK.ip] = ve.dataset.ventil; try { localStorage.setItem('nabe.ventil', JSON.stringify(l)); } catch { /* private window: the pick lasts until the page is closed */ } SK.tegnet = ''; tegn(); return; }
    if (el.closest('[data-underlag]')) {
      // Everything the drawing is built from, so a drawing that looks wrong can be reproduced and fixed from the file alone.
      const pkt = (p) => ({name: p.name, description: p.description || '', type: p.type, units: p.units || p.unit || '', value: p.value});
      const ut = {versjon: typeof NABE_VERSJON === 'string' ? NABE_VERSJON : '', enhet: SK.ip, systemer: SK.systemer.map(s => ({
        id: s.id, type: s.type, rom: [...s.rom],
        komp: s.komp.map(k => ({kode: k.kode, eier: k.eier, art: k.art, sted: k.sted, hvor: k.hvor, beskr: k.beskr,
          punkter: Object.fromEntries(Object.entries(k.pkt).map(([r, p]) => [r, Array.isArray(p) ? p.map(pkt) : pkt(p)]))}))}))};
      downloadText(JSON.stringify(ut, null, 1), `skjema-underlag-${String(SK.ip).replace(/[^\w.-]+/g, '_')}.json`, false);
      toast(T('Underlaget er lagret', 'The basis is saved'));
      return;
    }
    if (el.closest('[data-ark]')) { skrivArk(); return; }
    if (el.closest('[data-kurver]')) {
      // Every point of every part drawn: a log may sit on the setpoint or the valve, not only on the reading shown.
      const objider = [...wrap.querySelectorAll('[data-o]')].flatMap(x => Object.values(SK.kompVed?.get(x.dataset.o)?.pkt || {}).flat())
        .filter(Boolean).map(p => p.objid);
      window.nabeKurver?.aapne({ip: SK.ip, objider});
      return;
    }
    if (el.closest('[data-utvid]')) { const bytt = () => { savePrefs({skjemaStor: !document.body.classList.contains('sk-stor')}); oppdater(); }; if (window.nabeVei) window.nabeVei.liste(bytt); else bytt(); return; }
    const vv = el.closest('[data-veksler]');
    if (vv) {
      const f = faner(), valgt = f.find(x => x.id === SK.valgt[SK.ip]) || f[0];
      if (valgt && valgt.type === 'aggregat') {
        const l = vekslerLagret(); l[vekslerNokkel(valgt.s)] = vv.dataset.veksler;
        try { localStorage.setItem('nabe.veksler', JSON.stringify(l)); } catch { /* private window: the pick lasts until the page is closed */ }
        tegn();
      }
      return;
    }
    const fane = el.closest('[data-fane]');
    if (fane) { SK.valgt[SK.ip] = fane.dataset.fane; tegn(); return; }
    const rk = el.closest('[data-rom]');
    if (rk) { aapneRom(rk.dataset.rom, rk.dataset.hus); return; }
    const dor = el.closest('[data-dor]');
    if (dor) {
      const f = faner(), v = f.find(x => x.id === SK.valgt[SK.ip]) || f[0];
      if (dor.dataset.dor === 'rom' && v && v.s) aapneRommene(v.s); else if (window.nabeHjem && window.nabeHjem.tilRommene) window.nabeHjem.tilRommene(SK.ip);
      return;
    }
    const k = el.closest('[data-o]');
    if (!k || !k.dataset.o) {
      // Beside everything: the choice is let go, and the drawing gets the room back.
      if (S.selected && el.closest('.sk-lerret,.kl-skap')) { SK.klikket = ''; S.selected = null; S.detail = null; renderInspector(); oppdater(); }
      return;
    }
    SK.klikket = k.dataset.o;
    merkValgt();
    try { await selectPoint(k.dataset.o); } catch { /* the inspector says what went wrong */ }
  };
  wrap.addEventListener('click', (e) => velg(e.target));
  linje.addEventListener('click', (e) => velg(e.target));
  new MutationObserver(() => { if (!wrap.hidden) synkLiv(); }).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
  // The drawing is made for the width it has, so a new width is a new drawing. When it turned out the same it is still larger or smaller
  // than it was, and what runs in the pipes has to be told where they are now.
  let bGml = 0; new ResizeObserver(() => { const b = wrap.clientWidth; if (wrap.hidden || !b || b === bGml) return; const ny = Math.abs(b - bGml) >= 8; bGml = b; requestAnimationFrame(() => { if (wrap.hidden) return; if (ny) tegn(); synkLiv(); }); }).observe(wrap);
  // Asked for when somebody else decides the width and wants the drawing ready at once, not a picture later.
  // While a panel glides in beside it that is every picture, and then the parts are where they are to be without gliding on their own,
  // until the circuits need another row.
  const nyBredde = (minst = 8) => { const b = wrap.clientWidth; if (wrap.hidden || !b || Math.abs(b - bGml) < minst) return; bGml = b; iGlid = minst < 8; try { tegn(); synkLiv(); } finally { iGlid = false; } };
  wrap.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.sk-k,.sk-dor')) { e.preventDefault(); velg(e.target); } });

  try { SK.vis = !!loadPrefs().skjemaVis; } catch { /* default: the table */ }
  etter('renderPoints', oppdater);
  /* Poll og verdioppdatering kommer hver for seg etter hverandre. Tegningen lages én gang per runde, ikke to. */
  // A drawing that is asked for and is not there yet is waiting for the values.
  const venter = () => wrap.hidden && !SK.systemer.length && medVerdi(S.points) > SK.med;
  const planlegg = () => { if (!SK.vis || SK._p || (wrap.hidden && !venter())) return; SK._p = setTimeout(() => { SK._p = 0; if (SK.vis && (!wrap.hidden || venter())) oppdater(); }, 0); };
  if (typeof pollTick === 'function') etter('pollTick', planlegg);
  if (typeof updateValueCells === 'function') etter('updateValueCells', planlegg);


  /* -------------------------------------------- the whole plant at a glance
     Every air handling unit and every heating circuit NABE has read, on every
     device, each with the three or four numbers that say how it is doing. The
     plant page draws them, and a click opens the device with that drawing. */
  /* Temperaturvirkningsgraden på gjenvinneren: hvor stor del av varmen i avtrekket tilluften får igjen.
     Regnes bare når tallet betyr noe: viftene går, det er minst 5 grader mellom ute og avtrekk, gjenvinneren
     står på fullt (eller melder ikke pådrag), og temperaturen etter gjenvinneren ikke er varmet av et batteri. */
  const GJV_GRENSE = {rotor: 0.6, kryss: 0.45, vaeske: 0.35};
  const tallet = (p) => (p && typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null);
  // Hvor mye en ventil eller et batteri står på, i prosent. null når ingen punkt sier det.
  const opp = (k) => { const p = k.pkt.paadrag || (/percent|%/i.test(String((k.pkt.pv || {}).units || (k.pkt.pv || {}).unit_symbol || '')) ? k.pkt.pv : null); return window.nabeTolk.andel(p); };
  const BATTERI = {varmebatteri: 'varme', forvarme: 'varme', ettervarme: 'varme', kjolebatteri: 'kjol'};
  const sider = (s) => {
    const ut = {varme: [], kjol: []};
    for (const k of s.komp) {
      if (!['ventil', 'varmebatteri', 'kjolebatteri'].includes(k.art)) continue;
      const side = BATTERI[k.hvor] || BATTERI[k.art];
      if (side) ut[side].push(opp(k));
    }
    return ut;
  };
  function samtidigVarme(s) {
    const x = sider(s), v = Math.max(0, ...x.varme.filter(n => n !== null)), k = Math.max(0, ...x.kjol.filter(n => n !== null));
    if (!(v > 10 && k > 10)) return null;
    // The one to look at is the cooling: it is that which is not to be there when there is heat.
    const kj = s.komp.find(q => q.art === 'kjolebatteri' || /kj[øo]l|cool/i.test(q.beskr || '') && ['ventil', 'pumpe'].includes(q.art)); return {varme: Math.round(v), kjol: Math.round(k), o: kj && (hoved(kj) || {}).objid};
  }
  function gjenvinning(s, K, st, uteAnnet) {
    const gj = K.find(k => k.art === 'gjenvinner' && (k.pkt.paadrag || k.pkt.drift || k.pkt.start)) || K.find(k => k.art === 'gjenvinner');
    if (!gj) return null;
    const vifter = K.filter(k => k.art === 'vifte');
    if (vifter.length && !vifter.some(iDrift)) return null;
    const signal = opp(gj);
    if (signal !== null ? signal < 90 : (gj.pkt.drift || gj.pkt.start) && !iDrift(gj)) return null;
    const temp = (stasjon) => { const k = K.find(k => k.art === 'temp' && st.get(k) === stasjon && tallet(k.pkt.pv) !== null); return k ? k.pkt.pv.value : null; };
    let ute = temp('inntak');
    if (ute === null) ute = uteAnnet;
    const avt = temp('avtrekk');
    let etter = temp('etter');
    if (etter === null) {
      const x = sider(s), harVarme = x.varme.length || K.some(k => k.art === 'varmebatteri');
      const lukket = x.varme.every(n => n !== null && n <= 2) && x.kjol.every(n => n !== null && n <= 2);
      if (harVarme ? !(x.varme.length && lukket) : x.kjol.some(n => n === null || n > 2)) return null;
      etter = temp('tilluft');
    }
    if (ute === null || avt === null || etter === null || Math.abs(avt - ute) < 5) return null;
    const n = (etter - ute) / (avt - ute);
    if (!(n >= -0.1 && n <= 1.1)) return null;
    const pst = Math.round(Math.max(0, Math.min(1, n)) * 100);
    // «Lav» sies bare når gjenvinneren selv sier at den går for fullt.
    return {pst, lav: (signal !== null || iDrift(gj)) && n < GJV_GRENSE[vekslerGjetting(gj)], ute, etter, avtrekk: avt, o: (hoved(gj) || {}).objid};
  }

  function oversiktKort() {
    const ut = [];
    for (const d of S.devices) {
      const pkt = S.cache[d.address];
      if (!pkt || erTvilling(d)) continue;
      const systemene = systemeneI(pkt, d.object_name);
      // En utetemperatur et annet sted på samme regulator gjelder like godt.
      const uteK = systemene.flatMap(x => [...x.komp.values()]).find(k => k.art === 'temp' && (k.sted === 'ute' || k.sted === 'inntak') && tallet(k.pkt.pv) !== null && k.pkt.pv.value !== 0);
      const uteAnnet = uteK ? uteK.pkt.pv.value : null;
      for (const s of systemene) {
        if (!tegnbare(s)) continue;
        // Meters stand by themselves further down, with what they count.
        if (s.komp.every(k => k.art === 'energimaaler') && window.nabeMaaler && window.nabeMaaler.dekker(d)) continue;
        // A part with a code (RT401) is a sensor; a loose point whose description happens to say «avtrekk» can be a setting.
        const kodet = (a, b) => (b.kode ? 1 : 0) - (a.kode ? 1 : 0);
        // A temperature of exactly 0 is an input with nothing on it, and a regulator's, a limit's or a frost guard's
        // temperature is not the one the duct is known by.
        const tom = (k) => k.art === 'temp' && k.pkt.pv && k.pkt.pv.value === 0;
        const bipunkt = (k) => (/regulat|frost|retention|protect|min\/max|external|\bSD\b|PX\/CX|-D\b/i.test(k.pkt.pv.name || '') ? 1 : 0);
        const finn = (art, ...steder) => [...s.komp.values()].filter(k => k.art === art && steder.includes(k.sted) && k.pkt.pv && !tom(k)).sort((a, b) => bipunkt(a) - bipunkt(b) || kodet(a, b))[0];
        const tall = [];
        let stor1 = null, stor2 = null, gjv = null, kjolemaskin = false, turT = null, retT = null;
        if (s.type === 'ventilasjon') {
          // The words of the description first. Where there are none (standard tags: RT401 is supply, RT501 is extract),
          // the drawing's own reading of the stations decides, the same one that places the sensors in the picture.
          const K = [...s.komp.values()], st = stasjoner(K, d.address);
          const paaSted = (stasjon) => K.filter(k => k.art === 'temp' && k.pkt.pv && !tom(k) && st.get(k) === stasjon).sort((a, b) => (parseInt(String(a.kode).replace(/\D/g, ''), 10) || 0) - (parseInt(String(b.kode).replace(/\D/g, ''), 10) || 0))[0];
          // Last, the number alone, as a technician reads a standard tag: 4xx is the supply side, 5xx the extract side,
          // and the sensor that has the setpoint is the one that is regulated.
          // One that has a place is what that place says: the exhaust is not the extract because there is no sensor in the extract.
          const paaSiffer = (siffer) => K.filter(k => k.art === 'temp' && k.pkt.pv && !tom(k) && k.sted === siffer && !st.has(k))
            .sort((a, b) => (b.pkt.sp ? 1 : 0) - (a.pkt.sp ? 1 : 0) || (parseInt(String(a.kode).replace(/\D/g, ''), 10) || 0) - (parseInt(String(b.kode).replace(/\D/g, ''), 10) || 0))[0];
          const til = finn('temp', 'tilluft') || paaSted('tilluft') || paaSiffer('4'), avt = finn('temp', 'avtrekk') || paaSted('avtrekk') || paaSiffer('5');
          stor1 = storTall(til, T('Tilluft', 'Supply')); stor2 = storTall(avt, T('Avtrekk', 'Extract'));
          if (til) tall.push([T('Tilluft', 'Supply'), verdi(til.pkt.pv), til.pkt.sp ? verdi(til.pkt.sp) : '']);
          if (avt) tall.push([T('Avtrekk', 'Extract'), verdi(avt.pkt.pv), '']);
          gjv = gjenvinning(s, K, st, uteAnnet);
          // A fan is something that runs or is told to; a lone fan alarm is not one more fan.
          const vifter = s.komp.filter(k => k.art === 'vifte' && (k.pkt.drift || k.pkt.start || k.pkt.paadrag || k.pkt.pv));
          if (vifter.length) tall.push([T('Vifter', 'Fans'), `${vifter.filter(iDrift).length} ${T('av', 'of')} ${vifter.length} ${T('i drift', 'running')}`, '']);
        } else {
          // The brine of a heat pump stands among the sensors of the heating system, and is not what the system is known by.
          const varmt = (...steder) => { const l = [...s.komp.values()].filter(k => k.art === 'temp' && steder.includes(k.sted) && k.pkt.pv && !tom(k)).sort((a, b) => bipunkt(a) - bipunkt(b) || kodet(a, b)); return (s.type === 'varme' && l.find(k => k.pkt.sp || tallet(k.pkt.pv) >= 12)) || l[0]; };
          const tur = varmt('tur', '4'), ret = varmt('retur', '5');
          stor1 = storTall(tur, T('Tur', 'Flow')); stor2 = storTall(ret, T('Retur', 'Return'));
          turT = stor1 && stor1.v; retT = stor2 && stor2.v;
          // A machine with no sensor in the return has one on the other side of it, and that says as much of how it is.
          if (s.maskin && s.maskin.kilde && !stor2) stor2 = storTall(s.maskin.kilde.ut || s.maskin.kilde.inn, s.maskin.varmer ? T('Kald side', 'Cold side') : T('Varm side', 'Warm side'));
          // A chiller or heat pump says which side the water leaves: the condenser is the warm one, the evaporator the cold.
          if (!stor1 && !stor2) {
            const ut1 = (re) => [...s.komp.values()].find(k => k.art === 'temp' && k.pkt.pv && !tom(k) && re.test(k.pkt.pv.description || '') && /leaving/i.test(k.pkt.pv.description || ''));
            stor1 = storTall(ut1(/cond/i), T('Kondensator ut', 'Condenser out'));
            stor2 = storTall(ut1(/evap/i), T('Fordamper ut', 'Evaporator out'));
            kjolemaskin = !!(stor1 || stor2);
          }
          // A circuit without a flow and return sensor is known by what it does have: the first coded temperature, then a second one.
          const andre = [...s.komp.values()].filter(k => k.art === 'temp' && k.kode && k.pkt.pv && k.sted !== 'rom' && k !== tur && k !== ret).sort((a, b) => (a.kode > b.kode ? 1 : -1));
          const navnFra = (k) => k.sted === 'ute' ? T('Ute', 'Outdoor') : (k.beskr || k.kode || '').replace(/^(temperaturføler|temp\.?|føler|sensor|temperature sensor)\s+/i, '').slice(0, 40);
          if (!stor1 && andre[0]) { stor1 = storTall(andre[0], navnFra(andre[0])); if (stor1 && andre[0].sted !== 'ute' && retT === null) turT = stor1.v; }
          if (stor1 && !stor2) { const a2 = andre.find(k => storTall(k, '') && storTall(k, '').v !== stor1.v); if (a2) stor2 = storTall(a2, navnFra(a2)); }
          // A system of room sensors only (320.045): the rooms are the numbers.
          const romK = [...s.komp.values()].filter(k => k.art === 'temp' && k.sted === 'rom' && k.pkt.pv && typeof k.pkt.pv.value === 'number' && !tom(k));
          const romT = romK.map(k => k.pkt.pv.value);
          if (!stor1 && romT.length) {
            const snitt = romT.reduce((x, y) => x + y, 0) / romT.length, enh = romK[0].pkt.pv;
            stor1 = {n: T('Rom', 'Rooms') + ` (${romT.length})`, v: snitt, sp: null, u: enh.unit_symbol || enh.unit || '°C'};
            tall.push([T('Spredning', 'Range'), `${des(Math.min(...romT).toFixed(1))} – ${des(Math.max(...romT).toFixed(1))}`, '']);
          }
          if (tur) tall.push([T('Tur', 'Flow'), verdi(tur.pkt.pv), tur.pkt.sp ? verdi(tur.pkt.sp) : '']);
          if (ret) tall.push([T('Retur', 'Return'), verdi(ret.pkt.pv), '']);
          // No temperature to be known by: then what its parts read.
          if (!stor1) for (const k of s.komp.filter(k => k.art !== 'energimaaler' && k.pkt.pv).slice(0, 3)) tall.push([rensBeskr(k.pkt.pv), verdi(k.pkt.pv), k.pkt.sp ? verdi(k.pkt.sp) : '']);
          const pumper = s.komp.filter(k => k.art === 'pumpe');
          if (pumper.length) tall.push([T('Pumper', 'Pumps'), `${pumper.filter(iDrift).length} ${T('av', 'of')} ${pumper.length} ${T('i drift', 'running')}`, '']);
        }
        // Controllers often all carry the same name (Beckhoff_0): the address tells them apart.
        const navnet = enhNavn(d) || d.address;
        // Points with no system number, in a controller that is named after its system: DK_14.360004 runs 360.004.
        const avEnhet = s.id ? '' : nrAvEnhet(d.object_name);
        const hoerer = avEnhet && ({ventilasjon: /^36/, varme: /^3[12]/, kjoling: /^3[57]/}[s.type] || /^$/).test(avEnhet) && !systemene.some(z => z !== s && z.id === avEnhet) ? avEnhet : '';
        const likt = S.devices.filter(x => (enhNavn(x) || x.address) === navnet).length > 1;
        // Every point of every part, for whoever keeps the values fresh.
        const objider = s.komp.flatMap(k => Object.values(k.pkt).flat()).filter(Boolean).map(p => p.objid);
        ut.push({objider, avEnhet: hoerer, ip: d.address, hus: s.hus, enhet: likt ? `${navnet}, ${d.address}` : navnet, s, tall, navn: s.type === 'ventilasjon' ? T('Aggregat', 'Air handling') : s.maskin ? maskinNavn(s) : kjolemaskin ? T('Kjølemaskin', 'Chiller') : (kursNavn(s) || tn({varme: ['Varme', 'Heating'], kjoling: ['Kjøling', 'Cooling']}, s.type)),
          alarm: alarmerI(s).length, alarmO: alarmerI(s).map(p => `${d.address}|${p.objid}`), haand: s.komp.filter(iHaand).length, rom: s.rom.size,
          hoved: stor1 || stor2, hoved2: stor1 ? stor2 : null, gaar: s.komp.filter(k => driver(s).includes(k.art) && iDrift(k)).length,
          drift: s.komp.filter(k => driver(s).includes(k.art)).length, fart: fartAv(s), deler: {...(s._ip = d.address, delerAv(s)), tur: turT, retur: retT}, gjv, samtidig: s.type === 'ventilasjon' ? samtidigVarme(s) : null, status: s.type === 'ventilasjon' ? window.nabeTolk.systemstatus(s.alle || []) : null,
          staar: s.komp.filter(k => skalGaa(k) && !iAlarm(k)).map(k => ({o: k.pkt.drift.objid, navn: k.kode || k.eier || tn(ART, k.art)})),
          folere: [...s.komp.values()].filter(k => k.art === 'temp' && k.pkt.pv && k.pkt.pv.type === 'analog-input' && tallet(k.pkt.pv) !== null)
            .slice(0, 24).map(k => ({o: k.pkt.pv.objid, navn: k.kode || k.pkt.pv.name}))});
      }
    }
    return ut;
  }
  // Et aggregat går når viftene går; en sirkulasjonspumpe i batteriet alene er ikke drift.
  const driver = (s) => (s.maskin ? ['varmepumpe'] : s.type === 'ventilasjon' ? ['vifte'] : ['vifte', 'pumpe']);
  /* What the building shows of a system: which parts it has, and how much they give. null is a part it does not have. */
  function delerAv(s) {
    const K = s.komp, med = (...a) => K.filter(k => a.includes(k.art)), pst = (l) => { const v = l.map(opp).filter(n => n !== null); return v.length ? Math.max(0, Math.min(100, Math.max(...v))) : null; };
    const fart = (l) => (l.length ? Math.max(0, ...l.map(k => (iDrift(k) ? (opp(k) > 1 ? .25 + Math.min(100, opp(k)) / 133 : .7) : 0))) : null);
    if (s.type === 'ventilasjon') {
      const x = sider(s), gj = med('gjenvinner')[0], v = med('vifte'), til = v.filter(k => sideAv(k) !== 'fra'), fra = v.filter(k => sideAv(k) === 'fra');
      const batt = (side, art) => (x[side].length || med(art).length ? (x[side].filter(n => n !== null).length ? Math.max(...x[side].filter(n => n !== null)) : pst(med(art))) ?? 0 : null);
      return {gjv: gj ? vekslerLagret()[`${s._ip || ''}|${s.id || ''}`] || vekslerGjetting(gj) : null, varme: batt('varme', 'varmebatteri'), kjol: batt('kjol', 'kjolebatteri'), filter: med('filter').length > 0, til: fart(til.length ? til : v), fra: fart(fra)};
    }
    const p = med('pumpe'), v = med('ventil');
    return {pumpe: p.length ? fart(p) : null, ventil: v.length ? pst(v) ?? 0 : null, ventilLest: v.length ? pst(v) !== null : false, maaler: med('energimaaler').length > 0, fjern: med('fjernvarme', 'veksler').length > 0, trykk: med('trykk', 'difftrykk', 'ekspansjon').length > 0};
  }
  // How fast it goes, from 0 to 1: what the fans or the pumps are told, or a steady pace where they only say that they run.
  const fartAv = (s) => Math.max(0, ...s.komp.filter(k => driver(s).includes(k.art) && iDrift(k)).map(k => { const n = window.nabeTolk.andel(k.pkt.paadrag); return n !== null && n > 1 && n <= 100 ? .25 + n / 133 : .7; }));
  // The one number a system is known by: supply air for an air handling unit, flow temperature for a circuit,
  // with its setpoint when it has one. The home draws it large, with the distance to the setpoint as a short ruler.
  // A reading as the home draws it large: label, value, its setpoint when it has one, and the unit.
  function storTall(k, navn) {
    if (!k || !k.pkt.pv || typeof k.pkt.pv.value !== 'number') return null;
    const spP = k.pkt.sp, spE = String((spP || {}).units || '');
    // What a temperature is to be is a temperature too.
    const sp = spP && typeof spP.value === 'number' && (k.art !== 'temp' || (spP.value > -40 && spP.value < 130 && (!spE || /celsius|kelvin|fahrenheit|°|degree|no-?units/i.test(spE)))) ? spP.value : null;
    // A number that is not a temperature (a mode, a counter) is not what a card is known by.
    const enh = String(k.pkt.pv.units || k.pkt.pv.unit || k.pkt.pv.unit_symbol || '');
    // En temperaturføler uten enhet er fortsatt en temperaturføler; regulatoren har bare ikke sagt det.
    const uten = /^no-?units$/i.test(enh) && k.art === 'temp';
    if (enh && !uten && !/celsius|kelvin|fahrenheit|°|degrees/i.test(enh)) return null;
    return {n: navn, v: k.pkt.pv.value, sp, u: k.pkt.pv.unit_symbol || k.pkt.pv.unit || '', o: k.pkt.pv.objid};
  }
  async function aapneKort(k) {
    const {ip, fane, key, se} = k.dataset, sys = key ? key.split('|').slice(2).join('|') : '';
    SK.vis = true; savePrefs({skjemaVis: true});
    SK.valgt[ip] = fane;
    if (!S.activeDev || S.activeDev.address !== ip) await selectDevice(ip);
    else oppdater();
    if ((sys || se) && S.activeDev && S.activeDev.address === ip) pekPaa(sys, se);
  }
  /* Straight to the place. What was pressed outside was one circuit, or one pump that has failed, and in here it is one among twenty.
     The page has rolled there when it comes, what is wrong is chosen so the inspector has it open, and the rest of the drawing steps back
     for a moment. With nothing wrong the circuit is shown and nothing is chosen. */
  const iPkt = (k, o) => Object.values(k.pkt).flat().find(p => p && p.objid === o);
  function pekPaa(sys, objid) {
    const f = faner(), v = f.find(x => x.id === SK.valgt[SK.ip]) || f[0]; if (!v || v.type === 'rom') return false;
    const alle = (v.type === 'aggregat' ? [v.s] : v.l).filter(x => !sys || String(x.id) === sys).flatMap(x => x.komp), tegnetHer = (k) => { const h = k && hoved(k); return h && wrap.querySelector(`.sk-lerret [data-o="${CSS.escape(h.objid)}"]`); };
    const galt = [iAlarm, iFeil, iHaand], k = objid ? alle.find(q => iPkt(q, objid)) : galt.map(t => alle.find(q => t(q) && tegnetHer(q)) || alle.find(t)).find(Boolean), vises = !!tegnetHer(k);
    const stedet = () => { const el = vises ? tegnetHer(k) : null, kr = el ? el.closest('[data-sys]') : null; return {el, krets: kr ? [kr] : !el && sys ? [...wrap.querySelectorAll(`.sk-lerret [data-sys="${CSS.escape(sys)}"]`)] : []}; };
    if (!vises && !stedet().krets.length) return false;
    // Chosen first: the inspector takes its room, and the drawing is laid out anew for what is left. Where the place is, is seen after that.
    if (vises) {
      const p = objid ? iPkt(k, objid) : k.pkt.alarm.find(q => alarmstand(q) === true || hasFlag(q, 'in-alarm')) || Object.values(k.pkt).flat().find(q => q && (hasFlag(q, 'fault') || hasFlag(q, 'overridden'))) || hoved(k);
      SK.klikket = hoved(k).objid; merkValgt(); selectPoint(p.objid).catch(() => { /* the inspector says what went wrong */ });
    }
    nyBredde(1);
    const rull = (myk) => {
      const {el, krets} = stedet(), maal = krets[0] || el; if (!maal) return; const w = wrap.getBoundingClientRect(), r0 = maal.getBoundingClientRect(), r = r0.height > w.height - 40 && el ? el.getBoundingClientRect() : r0, y = r.top - w.top - Math.max(20, (w.height - r.height) / 2);
      if (Math.abs(y) > 6) wrap.scrollTo({top: wrap.scrollTop + y, behavior: myk ? 'smooth' : 'auto'});
    };
    rull(false); setTimeout(() => { if (S.activeDev && S.activeDev.address === SK.ip) rull(true); }, 620);          // the panel may have been on its way in
    if (bevegelseAv()) return true;
    setTimeout(() => {
      const {el, krets} = stedet(), andre = v.type === 'aggregat' ? [...wrap.querySelectorAll('.sk-lerret .sk-k')].filter(x => x !== el) : [...wrap.querySelectorAll('.sk-lerret [data-sys]')].filter(x => !krets.includes(x));
      for (const x of andre) x.animate([{opacity: 1}, {opacity: .2, offset: .15}, {opacity: .2, offset: .6}, {opacity: 1}], {duration: 2100, easing: 'ease'});
      const ring = el && el.querySelector(':scope > .tg-felt'); if (ring) ring.animate([{strokeWidth: '1.4px'}, {strokeWidth: '6px'}, {strokeWidth: '1.4px'}], {duration: 620, iterations: 3, delay: 160, easing: 'ease-in-out'});
    }, 320);
    return true;
  }
  /* To one point, wherever it is drawn: the tab it is on is opened first. False when no drawing has it, and then the table has. */
  function finnPunkt(objid, fraTabell) {
    if (fraTabell && !SK.vis) { sideBytte(() => { SK.vis = true; savePrefs({skjemaVis: true}); oppdater(); finnPunkt(objid); }); return true; }
    if (SK.vis && skinnen() && (S.pointIndex.get(objid) || {}).modbus) {          // on the rail of a coupler everything has its place
      if (SK.valgt[SK.ip] !== 'klemmer') { SK.valgt[SK.ip] = 'klemmer'; tegn(); }
      const el = wrap.querySelector(`.kl-skap [data-o="${CSS.escape(objid)}"]`); if (!el) return false;
      selectPoint(objid).catch(() => { /* the inspector says what went wrong */ }); const midt = () => { const e = wrap.querySelector(`.kl-skap [data-o="${CSS.escape(objid)}"]`); if (e) e.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: bevegelseAv() ? 'auto' : 'smooth'}); };
      midt(); setTimeout(midt, 620); return true;
    }
    if (!SK.vis || !SK.systemer.length) return false;
    const s = SK.systemer.find(x => tegnbare(x) && x.komp.some(k => iPkt(k, objid))); if (!s) return false;
    const fane = s.type === 'ventilasjon' ? 'v:' + s.id : s.type; if (SK.valgt[SK.ip] !== fane) { SK.valgt[SK.ip] = fane; tegn(); }
    return pekPaa(String(s.id), objid);
  }
  // The plant page shows every system already, so the tool is the way there.
  window.aapneOversikt = function () {
    if (!S.devices.length) { toast(T('Skann et anlegg først', 'Scan a plant first')); return; }
    $('brandLink').click();
  };
  if ($('oversiktBtn')) $('oversiktBtn').onclick = () => { closeMenus(); window.aapneOversikt(); };

  window.aapneSkjema = function () {
    if (!S.activeDev) { toast(T('Åpne en enhet først', 'Open a device first')); return; }
    if (!SK.systemer.length && !skinnen()) { toast(T('Fant ikke noe aggregat eller noen varmekurs i navnene på denne enheten', 'Found no air handling unit or heating circuit in the names on this device')); return; }
    SK.vis = true; savePrefs({skjemaVis: true}); oppdater();
  };
  // Whether the drawing lies over the table of the device that is open
  const dekker = () => SK.vis && !!S.activeDev && (skinnen() || systemeneI(S.points, S.activeDev.object_name).some((s) => tegnbare(s) || s.romData.size));
  /* The parts in the order the air and the water meet them, for whoever draws a piece of it (nabe-tingen.js). */
  const luftveien = (s) => tegnAggregat(s, vekslerLagret()[vekslerNokkel(s)] || '', true);
  const kretsene = (type, systemer) => tegnKurser((systemer || SK.systemer).filter((s) => s.type === type && tegnbare(s)), type, true);
  const romliste = () => { faner(); return SK.romListe || []; };
  window.nabeSkjema = {luftveien, kretsene, romliste, tegnbare, aapneRommene, H, hoved, iPkt, ROLLENAVN, ART, iBruk, oppdater, merk: merkValgt, haandPunkt, romHaand, romAlarm, nyBredde, dekker, finnPunkt, aapneKort, aapneRom, tolkNavn, tolkPunkt, byggSystemer, systemeneI, delFor, sideAv, stasjoner, numreneAv, tegnAggregat, tegnKurser, tegnSprinkler, romHtml, oversiktKort, alarmSignaler, alarmerI, alarmNavn, visTabell: () => { if (SK.vis) { SK.vis = false; oppdater(); } }, staarIAlarm, alarmstand, erAlarmpunkt, tilstand: SK};
})();
