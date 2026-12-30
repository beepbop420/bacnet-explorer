/* NABE - commissioning check (SAT).

   A list of the points that have to be right before the plant is handed over, each with the range it should be in.
   NABE finds every point in the plant, reads it, and ticks off the ones that answer, are not faulty, overridden or out
   of service, and sit inside their range. What is left is what someone has to look at, and can be approved by hand with
   a note. The result is a report to print or save as PDF, and a CSV.

   The list is a paste or a file with the columns Device; Point; Min; Max; Note (the last three are optional), or it is made
   from the selected points or the open device. It is kept in this browser, per plant. Nothing is written to the plant:
   the check only reads. */
'use strict';

(function sat() {
  const NOKKEL = 'nabe_sat';
  const lagre0 = () => { try { return JSON.parse(localStorage.getItem(NOKKEL)) || {}; } catch { return {}; } };
  let LAGER = lagre0(), lagreT = 0, MOTT = '';
  const lagre = () => { clearTimeout(lagreT); lagreT = setTimeout(() => { try { localStorage.setItem(NOKKEL, JSON.stringify(LAGER)); } catch { /* private window */ } }, 500); };
  const plant = () => (typeof asNokkel === 'function' && asNokkel()) || 'ukjent';
  const liste = () => (LAGER[plant()] = LAGER[plant()] || {navn: '', av: '', rader: [], kjort: 0});

  /* ------------------------------------------------------------ the list in */
  const tallEller = (v) => { const x = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.'); return x !== '' && isFinite(Number(x)) ? Number(x) : null; };
  const FELT = [['enhet', /^(enhet|device|regulator|controller)$/i], ['punkt', /^(punkt|point|tag|navn|name)$/i], ['lav', /^(min|under|lav|low|nedre)$/i],
                ['hoy', /^(maks|max|over|h[oø]y|high|[oø]vre)$/i], ['merknad', /^(merknad|kommentar|note|notat|comment)$/i]];
  function parsPunktliste(tekst) {
    const linjer = String(tekst || '').replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    if (!linjer.length) return [];
    const skille = linjer.some((l) => l.includes(';')) ? ';' : linjer.some((l) => l.includes('\t')) ? '\t' : ',';
    const celler = linjer.map((l) => csvCeller(l, skille));
    let kol = ['enhet', 'punkt', 'lav', 'hoy', 'merknad'], start = 0;
    const hode = celler[0].map((c) => (FELT.find(([, re]) => re.test(c)) || [''])[0]);
    if (hode.filter(Boolean).length >= 2 && hode.includes('punkt')) { kol = hode; start = 1; }
    else if (celler.every((c) => c.length === 1)) kol = ['punkt'];
    return celler.slice(start).map((c) => {
      const r = {enhet: '', punkt: '', lav: null, hoy: null, merknad: ''};
      kol.forEach((k, i) => {
        if (!k || c[i] === undefined) return;
        if (k !== 'lav' && k !== 'hoy') { r[k] = c[i]; return; }
        r[k] = tallEller(c[i]);
        // «ca 20» is no limit NABE can hold a value against. It is kept in the note, or the point would be approved without one.
        if (r[k] === null && /\d/.test(c[i])) (r.uklar = r.uklar || []).push(`${k === 'lav' ? 'min' : 'maks'}: ${c[i].trim()}`);
      });
      if (r.uklar) r.merknad = [r.merknad, ...r.uklar].filter(Boolean).join(', ');
      return r;
    }).filter((r) => r.punkt);
  }

  /* --------------------------------------------------------------- finding it */
  const norm = (t) => String(t || '').toLowerCase().replace(/[\s_\-.]/g, '');
  function finnEnhet(enhet, devices) {
    const e = String(enhet || '').trim();
    if (!e) return {alle: true};
    const el = e.toLowerCase();
    let treff = devices.filter((d) => String(d.device_instance) === e);
    if (!treff.length) treff = devices.filter((d) => d.address === e || String(d.address).startsWith(e + ':') || utenPrefiks(d.address) === e);
    if (!treff.length) treff = devices.filter((d) => String(d.object_name || '').toLowerCase() === el);
    if (!treff.length) treff = devices.filter((d) => norm(d.object_name) === norm(e) && norm(e));
    return treff.length === 1 ? {d: treff[0]} : treff.length > 1 ? {flere: treff} : {ingen: true};
  }
  /* AI 10000, ai,10000 and ai10000 all mean analog-input,10000: what a drawing or an IO list says. */
  const TYPER = {ai: 'analog-input', ao: 'analog-output', av: 'analog-value', bi: 'binary-input', bo: 'binary-output', bv: 'binary-value',
                 mi: 'multi-state-input', mo: 'multi-state-output', mv: 'multi-state-value', msi: 'multi-state-input', mso: 'multi-state-output', msv: 'multi-state-value'};
  function objidFraKortform(t) {
    const m = /^(ai|ao|av|bi|bo|bv|msi|mso|msv|mi|mo|mv)[\s,_.\-]*(\d+)$/i.exec(String(t).trim());
    return m ? TYPER[m[1].toLowerCase()] + ',' + m[2] : '';
  }
  /* The point by its name, else by its object id, else by name with spaces, dashes and case ignored. */
  function finnPunkt(rad, devices, cache) {
    const kandidater = [];
    const e = finnEnhet(rad.enhet, devices);
    if (e.ingen) return {status: 'ingen-enhet'};
    if (e.flere) return {status: 'flere-enheter', antall: e.flere.length};
    const enheter = e.d ? [e.d] : devices;
    const navn = String(rad.punkt).trim(), nl = navn.toLowerCase(), nn = norm(navn);
    const kortObjid = objidFraKortform(navn);
    for (const d of enheter) {
      const pts = cache[d.address];
      if (!pts) { kandidater.push({d, ulest: true}); continue; }
      let p = pts.filter((q) => String(q.name || '') === navn);
      if (!p.length) p = pts.filter((q) => String(q.name || '').toLowerCase() === nl || String(q.objid) === navn);
      if (!p.length && nn) p = pts.filter((q) => norm(q.name) === nn);
      if (!p.length && kortObjid) p = pts.filter((q) => q.objid === kortObjid);
      p.forEach((q) => kandidater.push({d, p: q}));
    }
    const funnet = kandidater.filter((k) => k.p);
    if (funnet.length === 1) return {status: 'funnet', d: funnet[0].d, p: funnet[0].p};
    if (funnet.length > 1) return {status: 'flere-punkter', antall: funnet.length};
    const ulest = kandidater.filter((k) => k.ulest);
    if (ulest.length && e.d) return {status: 'ulest', d: ulest[0].d};
    return {status: 'ingen-punkt', ulest: ulest.length};
  }

  /* ---------------------------------------------------------------- the verdict */
  const TILSTANDER = {
    ok: 'ok', utenfor: 'avvik', urimelig: 'avvik', feil: 'avvik', ikke: 'avvik', 'ingen-enhet': 'avvik', 'ingen-punkt': 'avvik', 'flere-enheter': 'avvik',
    'flere-punkter': 'avvik', ulest: 'varsel', over: 'varsel', ute: 'varsel', alarm: 'varsel',
  };
  const STATUSTEKST = () => ({ok: T('OK', 'OK'), utenfor: T('Utenfor område', 'Out of range'), urimelig: T('Urimelig verdi', 'Impossible value'), feil: T('Feil', 'Fault'),
    ikke: T('Svarer ikke', 'No answer'), 'ingen-enhet': T('Enheten finnes ikke', 'No such device'), 'ingen-punkt': T('Punktet finnes ikke', 'No such point'),
    'flere-enheter': T('Flere enheter treffer', 'Several devices match'), 'flere-punkter': T('Flere punkter treffer', 'Several points match'),
    ulest: T('Enheten er ikke lest', 'Device not read'), over: T('Overstyrt', 'Overridden'), ute: T('Ute av drift', 'Out of service'), alarm: T('I alarm', 'In alarm')});
  function vurder(rad, p, verdi) {
    const v = verdi !== undefined ? verdi : p.value;
    if (v === null || v === undefined || p.unread) return {status: 'ikke'};
    const flagg = verdi !== undefined ? flaggene({...p, value: v}) : flaggene(p);
    if (flagg.includes('fault')) return {status: 'feil'};
    if (typeof v === 'number') {
      if (typeof rarGrunn === 'function' && rarGrunn({...p, value: v})) return {status: 'urimelig', grunn: rarGrunn({...p, value: v})};
      if ((rad.lav !== null && v < rad.lav) || (rad.hoy !== null && v > rad.hoy)) return {status: 'utenfor'};
    }
    if (flagg.includes('out-of-service')) return {status: 'ute'};
    if (flagg.includes('overridden')) return {status: 'over'};
    if (flagg.includes('in-alarm')) return {status: 'alarm'};
    return {status: 'ok'};
  }
  /* What you approved by hand is what you saw then. Another verdict is not approved with it. Gives true when an approval fell. */
  function doem(r, res) {
    const falt = r.godkjent === true && !!r.res && r.res.status !== res.status && res.status !== 'ok';
    if (falt) r.godkjent = false;
    r.res = res; return falt;
  }
  const ferdig = (r) => !!(r.res && (r.res.status === 'ok' || r.godkjent === true));
  function oppsummer(rader) {
    const ut = {total: rader.length, ok: 0, godkjent: 0, avvik: 0, varsel: 0, ikkeKjort: 0};
    for (const r of rader) {
      if (!r.res) { ut.ikkeKjort++; continue; }
      if (r.res.status === 'ok') ut.ok++;
      else if (r.godkjent === true) ut.godkjent++;
      else if (TILSTANDER[r.res.status] === 'varsel') ut.varsel++;
      else ut.avvik++;
    }
    ut.ferdige = ut.ok + ut.godkjent;
    return ut;
  }

  /* ----------------------------------------------------------------- reading */
  let KJORER = false;
  async function lesEnhet(d) {
    const ip = d.address;
    const startet = await api('/api/device/points', {address: ip, device_instance: d.device_instance, background: true});
    if (startet.status !== 'started') throw new Error('start');
    const r = await pollJob(startet.job_id, null, null);
    if (!r || !r.points || r.cancelled) throw new Error('lest');
    cachePoints(ip, r.points);
    S.cacheMeta[ip] = {type_counts: r.type_counts || {}, total_objects: r.total_objects || 0, hull: r.hull || 0, readAt: Date.now()};
    if (r.identity && Object.keys(r.identity).length) S.identity[ip] = r.identity;
  }
  async function kjor(fremdrift) {
    if (KJORER) return;
    KJORER = true;
    const L = liste(), lestNaa = new Set(); let falt = 0;
    try {
      const devices = S.devices || [];
      // Devices the list names that have not been read, or were read long ago: their status flags are what is judged
      const trenger = new Map();
      for (const r of L.rader) {
        const e = finnEnhet(r.enhet, devices);
        for (const d of e.d ? [e.d] : e.flere || (e.alle ? devices : [])) {
          const m = S.cacheMeta[d.address], lest = m && (m.heleAt || m.readAt);
          if (!S.cache[d.address] || (lest && Date.now() - lest > 600000)) trenger.set(d.address, d);
        }
      }
      let gjort = 0;
      const kø = [...trenger.values()];
      const arbeid = async () => {
        while (kø.length) {
          const d = kø.shift();
          try { await lesEnhet(d); lestNaa.add(d.address); } catch { PRE.failed.add(d.address); }
          gjort++;
          if (fremdrift) fremdrift(T(`Leser enheter ${gjort} av ${trenger.size}`, `Reading devices ${gjort} of ${trenger.size}`));
        }
      };
      await Promise.all([arbeid(), arbeid(), arbeid()]);
      // Fresh values for every point found: one poll, the same one Live uses
      const funn = L.rader.map((r) => ({r, f: finnPunkt(r, devices, S.cache)}));
      const mal = {};
      for (const {f} of funn) if (f.status === 'funnet') (mal[f.d.address] = mal[f.d.address] || []).push(f.p.objid);
      let ferske = {};
      if (Object.keys(mal).length) {
        try { const d = await api('/api/poll', {targets: mal, cov: false}); if (d.status === 'done') ferske = d.values || {}; } catch { /* judged below as not answering */ }
      }
      const nu = Date.now();
      for (const {r, f} of funn) {
        if (f.status !== 'funnet') { falt += doem(r, {status: f.status, t: nu}); r.verdi = null; continue; }
        const v = (ferske[f.d.address] || {})[f.p.objid];
        // No answer now is no answer. What was read some minutes ago approved points in a device that had gone.
        if (v === undefined && !lestNaa.has(f.d.address)) { falt += doem(r, {status: 'ikke', t: nu}); r.verdi = null; r.ord = ''; r.funnet = {ip: f.d.address, objid: f.p.objid, enhet: navnPaaEnhet(f.d), navn: f.p.name || f.p.objid}; continue; }
        const verdi = v !== undefined ? v : f.p.value;
        if (v !== undefined) { f.p.value = v; f.p._t = nu; }
        falt += doem(r, {...vurder(r, f.p, verdi), t: nu});
        r.verdi = typeof verdi === 'number' ? (Math.abs(verdi) < 1 ? +verdi.toPrecision(4) : Math.round(verdi * 1000) / 1000) : verdi;
        r.enh = f.p.unit_symbol || '';
        r.ord = typeof verdi === 'number' && !f.p.state_text ? '' : verdiOrd({...f.p, value: verdi});
        r.funnet = {ip: f.d.address, objid: f.p.objid, enhet: navnPaaEnhet(f.d), navn: f.p.name || f.p.objid};
      }
      L.kjort = nu;
      lagre();
      return falt;
    } finally { KJORER = false; }
  }

  /* ------------------------------------------------------------------ the view */
  const lag = document.createElement('div');
  lag.id = 'satOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);
  let visImport = false, msg = '';
  const tallTekst = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(v).replace('.', SPRAAK === 'en' ? '.' : ',') : String(v));
  // Which rows are shown: all of them, or only those that are left to do something about.
  let filter = '';
  const omrTekst = (r) => (r.lav === null && r.hoy === null ? '' : `${tallTekst(r.lav) || '–'} ${T('til', 'to')} ${tallTekst(r.hoy) || '–'}`);
  const klokke = (t) => new Date(t).toLocaleString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});

  function radHtml(r, i) {
    const s = r.res ? r.res.status : '', k = s ? TILSTANDER[s] : '';
    const verdi = r.res && r.res.status !== 'ingen-enhet' && r.res.status !== 'ingen-punkt' && r.verdi !== null && r.verdi !== undefined ? (r.ord || (typeof r.verdi === 'number' ? `${visTall(r.verdi)} ${r.enh || ''}` : String(r.verdi))) : '';
    const chip = r.res ? `<span class="sat-dom ${r.godkjent === true && s !== 'ok' ? 'ok' : k}">${esc(STATUSTEKST()[s] || s)}${r.res.grunn ? `<small>${esc(r.res.grunn)}</small>` : ''}</span>` : '';
    return `<tr data-i="${i}"><td><div class="sp-navn">${esc(r.punkt)}</div><div class="sp-meta">${esc(r.enhet || T('alle enheter', 'all devices'))}${r.merknad ? ', ' + esc(r.merknad) : ''}</div></td>
      <td class="t">${esc(verdi)}</td>
      <td class="t sat-omr"><input class="sat-in" data-felt="lav" value="${esc(tallTekst(r.lav))}" inputmode="decimal" aria-label="${esc(T('Nedre grense', 'Lower limit'))}"><span>–</span><input class="sat-in" data-felt="hoy" value="${esc(tallTekst(r.hoy))}" inputmode="decimal" aria-label="${esc(T('Øvre grense', 'Upper limit'))}"></td>
      <td>${chip}</td>
      <td class="t">${r.res && s !== 'ok' ? `<label class="sat-godkjenn" title="${esc(T('Godkjent for hånd', 'Approved by hand'))}"><input type="checkbox" data-felt="godkjent" ${r.godkjent === true ? 'checked' : ''}></label>` : r.res ? `<span class="sat-hake" role="img" aria-label="${T('godkjent', 'approved')}"></span>` : ''}</td>
      <td><input class="sat-in sat-kom" data-felt="kommentar" value="${esc(r.kommentar || '')}" placeholder="${esc(T('Kommentar', 'Comment'))}" aria-label="${esc(T('Kommentar', 'Comment'))}"></td>
      <td class="t">${r.funnet ? `<button type="button" class="sat-gaa" data-gaa="${i}" title="${esc(T('Gå til punktet', 'Go to the point'))}">›</button>` : ''}<button type="button" class="sat-x" data-fjern="${i}" aria-label="${esc(T('Fjern raden', 'Remove the row'))}">✕</button></td></tr>`;
  }

  function oppsummeringHtml() {
    const L = liste(), o = oppsummer(L.rader);
    if (!o.total) return '';
    return `<div class="sat-sum"><span><b>${o.ferdige}</b> ${T('av', 'of')} ${o.total} ${T('godkjent', 'approved')}</span>
      ${o.avvik ? `<button type="button" class="avvik" data-satf="avvik" aria-pressed="${filter === 'avvik'}">${o.avvik} ${T('avvik', o.avvik === 1 ? 'deviation' : 'deviations')}</button>` : ''}${o.varsel ? `<button type="button" class="varsel" data-satf="varsel" aria-pressed="${filter === 'varsel'}">${o.varsel} ${T('å se på', 'to look at')}</button>` : ''}${filter ? `<button type="button" data-satf="">${T('Vis alle', 'Show all')}</button>` : ''}
      ${o.ikkeKjort ? `<span>${o.ikkeKjort} ${T('ikke kontrollert', 'not checked')}</span>` : ''}${L.kjort ? `<span class="sp-meta">${T('kontrollert', 'checked')} ${esc(klokke(L.kjort))}</span>` : ''}</div>`;
  }
  function tegn() {
    const L = liste();
    const tom = !L.rader.length;
    if (filter && !L.rader.some((r) => r.res && r.godkjent !== true && TILSTANDER[r.res.status] === filter)) filter = '';
    lag.innerHTML = `<div class="gs-modal sp-modal sat-modal"><div class="gs-head"><span class="gd-tittel">${T('Punktkontroll', 'Point check')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="sp-kropp">
        <div class="sat-topp"><label>${T('Kontroll', 'Check')}<input class="field" id="satNavn" value="${esc(L.navn)}" placeholder="${esc(T('for eksempel SAT, 1. etasje', 'for example SAT, first floor'))}"></label>
          <label>${T('Utført av', 'Done by')}<input class="field" id="satAv" value="${esc(L.av)}"></label></div>
        <div id="satSum">${oppsummeringHtml()}</div>
        ${visImport || tom ? `<div class="sat-import"><div class="sp-meta">${T('Lim inn punktlista, eller velg en fil. Kolonner: Enhet; Punkt; Min; Maks; Merknad. Bare Punkt må være med.', 'Paste the point list, or choose a file. Columns: Device; Point; Min; Max; Note. Only Point is required.')}</div>
          <textarea id="satTekst" class="field" rows="6" spellcheck="false" placeholder="${T('Enhet;Punkt;Min;Maks', 'Device;Point;Min;Max')}&#10;RTU-1;RT401;19;23&#10;RTU-1;FS401;;;${T('Fjernes etter test', 'Remove after the test')}"></textarea>
          <div class="op-knapper"><input type="file" id="satFil" accept=".csv,.txt,.tsv" hidden>
            <button type="button" class="btn" data-sat="fil">${T('Velg fil…', 'Choose file…')}</button>
            <button type="button" class="btn" data-sat="valgte">${T('Fra valgte punkter', 'From selected points')}</button>
            <button type="button" class="btn" data-sat="enhet">${T('Fra åpen enhet', 'From the open device')}</button>
            <button type="button" class="btn primary" data-sat="legg">${T('Legg til', 'Add')}</button></div></div>` : ''}
        <div class="sp-rull sat-rull">${tom ? '' : `<table class="sp-tab sat-tab"><thead><tr><th>${T('Punkt', 'Point')}</th><th class="t">${T('Verdi', 'Value')}</th><th class="t">${T('Område', 'Range')}</th><th>${T('Resultat', 'Result')}</th><th class="t">${T('Godkjent', 'Approved')}</th><th>${T('Kommentar', 'Comment')}</th><th></th></tr></thead>
          <tbody id="satRader">${L.rader.map((r, i) => (!filter || (r.res && r.godkjent !== true && TILSTANDER[r.res.status] === filter) ? radHtml(r, i) : '')).join('')}</tbody></table>`}</div>
        <div class="sp-meta" id="satMsg">${esc(msg)}</div>
        <div class="op-knapper">${tom ? '' : `<button type="button" class="btn" data-sat="importer">${T('Legg til flere…', 'Add more…')}</button><button type="button" class="btn" data-sat="tom">${T('Tøm lista', 'Clear the list')}</button>
          <button type="button" class="btn" data-sat="csv">${T('Lagre som CSV', 'Save as CSV')}</button><button type="button" class="btn" data-sat="rapport">${T('Rapport…', 'Report…')}</button>
          <button type="button" class="btn primary" data-sat="kjor">${T('Kjør kontroll', 'Run the check')}</button>`}</div></div></div>`;
  }

  /* ----------------------------------------------------------------- the report */
  function rapportHtml() {
    const L = liste(), o = oppsummer(L.rader), S0 = STATUSTEKST();
    const dato = new Date().toLocaleDateString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO', {day: 'numeric', month: 'long', year: 'numeric'});
    const avvik = L.rader.filter((r) => r.res && r.res.status !== 'ok' && r.godkjent !== true);
    const rad = (r) => `<tr><td>${esc(r.funnet ? r.funnet.enhet : r.enhet || '')}</td><td>${esc(r.punkt)}</td><td class="t">${esc(r.res && r.verdi !== null && r.verdi !== undefined ? r.ord || tallTekst(r.verdi) + ' ' + (r.enh || '') : '')}</td>
      <td class="t">${esc(omrTekst(r))}</td><td>${esc(r.res ? S0[r.res.status] + (r.godkjent === true && r.res.status !== 'ok' ? ', ' + T('godkjent', 'approved') : '') : T('ikke kontrollert', 'not checked'))}</td><td>${esc([r.merknad, r.kommentar].filter(Boolean).join(', '))}</td></tr>`;
    const tab = (rader) => `<table class="rap-tab sat-rap-tab"><thead><tr><th>${T('Enhet', 'Device')}</th><th>${T('Punkt', 'Point')}</th><th class="t">${T('Verdi', 'Value')}</th><th class="t">${T('Område', 'Range')}</th><th>${T('Resultat', 'Result')}</th><th>${T('Merknad', 'Note')}</th></tr></thead><tbody>${rader.map(rad).join('')}</tbody></table>`;
    return `<div class="gs-modal sp-modal rap-modal sat-rap"><div class="gs-head rap-skjerm"><span class="gd-tittel">${T('Rapport', 'Report')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="sp-kropp"><div class="sp-rull rap-ark"><div class="rap-hode"><h1>${esc(L.navn || T('Punktkontroll', 'Point check'))}</h1>
        <div>${esc(asNavn() || asNokkel())}, ${esc(dato)}${L.av ? ', ' + esc(L.av) : ''}</div>
        <div>${T(`${o.ferdige} av ${o.total} punkter godkjent`, `${o.ferdige} of ${o.total} points approved`)}${o.avvik ? ', ' + T(`${o.avvik} avvik`, `${o.avvik} deviations`) : ''}${o.varsel ? ', ' + T(`${o.varsel} å se på`, `${o.varsel} to look at`) : ''}${o.ikkeKjort ? ', ' + T(`${o.ikkeKjort} ikke kontrollert`, `${o.ikkeKjort} not checked`) : ''}${L.kjort ? ', ' + T('kontrollert ', 'checked ') + esc(klokke(L.kjort)) : ''}</div></div>
        ${avvik.length ? `<h2>${T('Avvik og det som må sees på', 'Deviations and what needs a look')} <small>${avvik.length}</small></h2>${tab(avvik)}` : ''}
        <h2>${T('Alle punkter', 'All points')} <small>${L.rader.length}</small></h2>${tab(L.rader)}
        <div class="sat-signatur"><span>${T('Dato og signatur', 'Date and signature')}</span></div>
        <div class="rap-fot">NABE ${esc(typeof NABE_VERSJON !== 'undefined' ? NABE_VERSJON : '')}, ${T('lest fra anlegget, ingenting er endret av kontrollen', 'read from the plant, the check changed nothing')}</div></div>
      <div class="op-knapper rap-skjerm"><button type="button" class="btn" data-sat="tilbake">${T('Tilbake', 'Back')}</button>
        <button type="button" class="btn primary" data-sat="skriv">${T('Skriv ut eller lagre som PDF', 'Print or save as PDF')}</button></div></div></div>`;
  }
  function csvTekst() {
    const S0 = STATUSTEKST();
    const celle = (v) => { const x = filNavn(v); return /[;"\n]/.test(x) ? filCelle(v) : x; };
    const rader = [[T('Enhet', 'Device'), T('Punkt', 'Point'), T('Verdi', 'Value'), T('Enhet (måleenhet)', 'Unit'), 'Min', 'Maks', T('Resultat', 'Result'), T('Godkjent', 'Approved'), T('Merknad', 'Note'), T('Kommentar', 'Comment')]];
    for (const r of liste().rader) {
      rader.push([r.funnet ? r.funnet.enhet : r.enhet, r.punkt, tallTekst(r.verdi), r.enh || '', tallTekst(r.lav), tallTekst(r.hoy), r.res ? S0[r.res.status] : '',
        r.res ? (r.res.status === 'ok' ? T('ja', 'yes') : r.godkjent === true ? T('ja, for hånd', 'yes, by hand') : T('nei', 'no')) : '', r.merknad || '', r.kommentar || '']);
    }
    return rader.map((r) => r.map(celle).join(';')).join('\r\n');
  }

  /* -------------------------------------------------------------------- doing */
  function leggTil(nye) {
    const L = liste();
    const har = new Set(L.rader.map((r) => `${r.enhet}|${r.punkt}`));
    let n = 0;
    let uklar = 0;
    for (const {uklar: u, ...r} of nye) { const k = `${r.enhet}|${r.punkt}`; if (har.has(k)) continue; har.add(k); L.rader.push(r); n++; if (u) uklar++; }
    lagre();
    msg = nye.length ? T(`${n} lagt til${nye.length - n ? `, ${nye.length - n} fantes fra før` : ''}.`, `${n} added${nye.length - n ? `, ${nye.length - n} were already there` : ''}.`) : T('Fant ingen punkter å legge til.', 'Found no points to add.');
    if (uklar) msg += ' ' + (uklar === 1 ? T('Én grense lot seg ikke lese som tall. Den står i merknaden.', 'One limit could not be read as a number. It is in the note.') : T(`${uklar} punkter har en grense som ikke lot seg lese som tall. Den står i merknaden.`, `${uklar} points have a limit that could not be read as a number. It is in the note.`));
    visImport = false;
    tegn();
  }
  function gaaTil(r) {
    if (!r.funnet) return;
    lag.hidden = true;
    gaaTilPunkt(r.funnet.ip, r.funnet.objid);
  }
  const lesFelt = () => { const L = liste(); L.navn = ($('satNavn') || {}).value ?? L.navn; L.av = ($('satAv') || {}).value ?? L.av; };

  lag.addEventListener('click', async (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lesFelt(); lagre(); lag.hidden = true; return; }
    const L = liste();
    const fjern = e.target.closest('[data-fjern]'), gaa = e.target.closest('[data-gaa]');
    if (fjern) { lesFelt(); L.rader.splice(Number(fjern.dataset.fjern), 1); lagre(); tegn(); return; }
    if (gaa) { gaaTil(L.rader[Number(gaa.dataset.gaa)]); return; }
    const fk = e.target.closest('[data-satf]');
    if (fk) { lesFelt(); filter = filter === fk.dataset.satf ? '' : fk.dataset.satf; tegn(); return; }
    const k = e.target.closest('[data-sat]')?.dataset.sat;
    if (!k) return;
    lesFelt();
    if (k === 'fil') $('satFil').click();
    else if (k === 'legg') leggTil(parsPunktliste($('satTekst').value));
    else if (k === 'importer') { visImport = true; msg = ''; tegn(); }
    else if (k === 'valgte') {
      const nye = [...(S.sel || [])].map((key) => { const i = key.indexOf('|'), ip = key.slice(0, i), objid = key.slice(i + 1); const d = S.devices.find((x) => x.address === ip), p = (S.cache[ip] || []).find((q) => q.objid === objid); return p ? {enhet: (d && (d.object_name || d.address)) || ip, punkt: p.name || p.objid, lav: null, hoy: null, merknad: ''} : null; }).filter(Boolean);
      leggTil(nye);
    } else if (k === 'enhet') {
      const d = S.activeDev, pts = d ? (S.cache[d.address] || S.points || []) : [];
      // What has a value to look at. Schedules, logs and the device itself are not on a point list.
      leggTil(pts.filter((p) => p.name && (p.modbus || p.knx || p.mbus || /^(analog|binary|multi-state|loop|accumulator|integer|positive-integer|large-analog|lighting)/.test(p.type))).map((p) => ({enhet: d.object_name || d.address, punkt: p.name, lav: null, hoy: null, merknad: ''})));
    } else if (k === 'tom') {
      if (!await nabeBekreft(T('Tømme punktlista og resultatene for dette anlegget?', 'Clear the point list and the results for this plant?'))) return;
      LAGER[plant()] = {navn: L.navn, av: L.av, rader: [], kjort: 0}; lagre(); msg = ''; tegn();
    } else if (k === 'kjor') {
      const b = e.target.closest('button');
      b.disabled = true;
      try {
        const n = await kjor((t) => { const m = $('satMsg'); if (m) m.textContent = t; });
        msg = !n ? '' : n === 1 ? T('Ett punkt du hadde godkjent, har fått et annet resultat og må ses på igjen.', 'One point you had approved has another result now and needs a new look.') : T(`${n} punkter du hadde godkjent, har fått et annet resultat og må ses på igjen.`, `${n} points you had approved have another result now and need a new look.`);
      } catch (x) { msg = T('Kontrollen ble ikke ferdig: ', 'The check did not finish: ') + (x.message || x); }
      tegn();
    } else if (k === 'csv') downloadText(csvTekst(), `idriftsettelse_${dagNaa()}.csv`);
    else if (k === 'rapport') { MOTT = 'rapport'; lag.innerHTML = rapportHtml(); }
    else if (k === 'tilbake') { MOTT = ''; tegn(); }
    else if (k === 'skriv') {
      skrivPapir(lag.querySelector('.rap-ark').innerHTML);
    }
  });
  lag.addEventListener('change', async (e) => {
    const L = liste();
    if (e.target.id === 'satFil' && e.target.files[0]) {
      try { $('satTekst').value = await lesTekstfil(e.target.files[0]); } catch { msg = T('Fikk ikke lest fila', 'Could not read the file'); }
      return;
    }
    const tr = e.target.closest('tr[data-i]'), f = e.target.dataset.felt;
    if (!tr || !f) return;
    const r = L.rader[Number(tr.dataset.i)];
    if (!r) return;
    if (f === 'godkjent') r.godkjent = e.target.checked;
    else if (f === 'kommentar') r.kommentar = e.target.value;
    else if (f === 'lav' || f === 'hoy') {
      r[f] = tallEller(e.target.value);
      // The range changed: judged again from the value already read, so nothing has to be read again
      if (r.funnet) { const p = (S.cache[r.funnet.ip] || []).find((q) => q.objid === r.funnet.objid); if (p && r.verdi !== null && r.verdi !== undefined) doem(r, {...vurder(r, p, r.verdi), t: Date.now()}); }
    }
    lagre();
    // Only the result cells and the sum are replaced, so a Tab from one field to the next keeps its place
    if (f === 'godkjent' || f === 'lav' || f === 'hoy') {
      const ny = document.createElement('tbody');
      ny.innerHTML = radHtml(r, Number(tr.dataset.i));
      const nr = ny.firstElementChild;
      [3, 4].forEach((c) => { tr.children[c].innerHTML = nr.children[c].innerHTML; });
      $('satSum').innerHTML = oppsummeringHtml();
    }
  });
  lag.addEventListener('input', (e) => { if (e.target.id === 'satNavn' || e.target.id === 'satAv') { lesFelt(); lagre(); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lag.hidden) { lag.hidden = true; e.stopPropagation(); } }, true);

  window.aapneSat = () => {
    if (!S.devices.length) { toast(T('Skann et anlegg først', 'Scan a plant first')); return; }
    msg = ''; visImport = false; MOTT = '';
    tegn();
    lag.hidden = false;
  };
  window.nabeSat = {objidFraKortform, parsPunktliste, finnEnhet, finnPunkt, vurder, oppsummer, ferdig, csvTekst, liste, kjor, leggTil: (r) => { const L = liste(); r.forEach((x) => L.rader.push({...x})); }, tilbakestill: () => { LAGER = {}; }};
  if ($('satBtn')) $('satBtn').onclick = () => { closeMenus(); window.aapneSat(); };
})();
