/* NABE - unntak, kalendere og gyldighetsperiode.
   Det vanlige ukeprogrammet er bare halve sannheten. Gjelder et unntak i dag, sier NABE det over uka, og fanen
   «Neste 14 dager» viser hva uret faktisk gjør. Endringer samles i en kladd per ur og skrives når du ber om det. */
'use strict';

(function unntak() {
  const FANER = () => [['uke', T('Uke', 'Week')], ['unntak', T('Unntak', 'Exceptions')], ['dager', T('Neste 14 dager', 'Next 14 days')], ['kal', T('Kalendere', 'Calendars')]];
  const MND = () => T('jan feb mar apr mai jun jul aug sep okt nov des', 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec').split(' ');
  const DAG = () => T('mandag tirsdag onsdag torsdag fredag lørdag søndag', 'Monday Tuesday Wednesday Thursday Friday Saturday Sunday').split(' ');
  let fane = 'uke';
  const lager = new Map();          // nokkel -> {d, unntak, periode, kal: {objid: datoer}, feil}

  const nk = () => S.urValgtNokkel || '';
  const her = () => lager.get(nk());
  const ur = () => S.schedules[S.urValgt];
  const adr = () => (S.urDev || S.activeDev || {}).address;
  const kopi = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
  const lik = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // One that is only opened to be looked at has not been changed.
  const rene = (x) => (Array.isArray(x) ? x.map(({_apen, ...u}) => u) : x);
  const urort = (l) => !l || !l.d || (lik(rene(l.unntak), l.d.unntak) && lik(l.periode, l.d.periode)
    && (l.d.kalendere || []).every((k) => lik(rene(l.kal[k.objid]), k.datoer)));

  /* En dato eller periode helt bak oss. Mønstre og kalenderreferanser går ut aldri, så de røres ikke. */
  const fullDato = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
  const lokalIdag = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const utloept = (e, iDag) => (e.type === 'dato' && fullDato(e.dato) && e.dato < iDag) || (e.type === 'periode' && fullDato(e.til) && e.til < iDag);

  /* ---------------------------------------------------------- tekst */
  function datoTekst(s) {
    const [a, m, d] = String(s || '*-*-*').split('-');
    if (a === '*' && m === '*' && d === '*') return T('alltid', 'always');
    const mnd = m === '*' ? T('hver måned', 'every month') : m === 'odd' ? T('oddetallsmåneder', 'odd months') : m === 'even' ? T('partallsmåneder', 'even months') : MND()[+m - 1];
    const dag = d === '*' ? T('alle dager i', 'every day in') : d === 'last' ? T('siste dag i', 'last day of') : d === 'odd' ? T('oddetallsdager i', 'odd days in') : d === 'even' ? T('partallsdager i', 'even days in') : T(`${+d}.`, `${+d}`);
    return `${dag} ${mnd}${a === '*' ? T(' hvert år', ' every year') : ' ' + a}`;
  }
  function hvaTekst(e, kalendere) {
    if (e.type === 'dato') return datoTekst(e.dato) + (+e.ukedag && String(e.dato).includes('*') ? T(`, når det er ${DAG()[+e.ukedag - 1].toLowerCase()}`, `, when it is a ${DAG()[+e.ukedag - 1]}`) : '');
    if (e.type === 'periode') return T(`Fra ${datoTekst(e.fra)} til ${datoTekst(e.til)}`, `From ${datoTekst(e.fra)} to ${datoTekst(e.til)}`);
    if (e.type === 'kalender') { const k = (kalendere || []).find((x) => x.objid === e.kalender); return T('Kalender: ', 'Calendar: ') + ((k && k.navn) || e.kalender); }
    if (e.type === 'monster') {
      const uke = String(e.uke), d = String(e.ukedag);
      const u = uke === '*' ? T('hver', 'every') : uke.startsWith('last') ? (uke === 'last' ? T('siste', 'last') : T(`${+uke.split('-')[1] + 1}. siste`, `${+uke.split('-')[1] + 1} from last`)) : T(`${uke}.`, `week ${uke}`);
      const m = e.maaned === '*' ? T('hver måned', 'every month') : e.maaned === 'odd' ? T('oddetallsmåneder', 'odd months') : e.maaned === 'even' ? T('partallsmåneder', 'even months') : MND()[+e.maaned - 1];
      return `${u} ${d === '*' ? T('dag', 'day') : DAG()[+d - 1]} ${T('i', 'in')} ${m}`;
    }
    return T('Ukjent unntak', 'Unknown exception');
  }
  const verdiTekst = (v) => (v === null || v === undefined ? T('slipper', 'released') : String(v));
  const tiderTekst = (t) => (t && t.length ? t.map((x) => `${x.time} ${verdiTekst(x.value)}`).join(' ,  ') : T('ingen tider', 'no times'));

  /* ---------------------------------------------------------- skjelett */
  function skjelett() {
    if ($('urFaner')) return;
    const main = document.querySelector('#schOverlay .sch-main');
    const f = document.createElement('div');
    f.id = 'urFaner'; f.className = 'ur-faner';
    const v = document.createElement('div');
    v.id = 'urVarsel'; v.className = 'ur-varsel'; v.hidden = true;
    const p = document.createElement('div');
    p.id = 'urPanel'; p.className = 'ur-panel'; p.hidden = true;
    main.prepend($('schMeta'), f, v);
    main.appendChild(p);
    f.onclick = (e) => { const b = e.target.closest('button[data-f]'); if (!b) return; fane = b.dataset.f; tegn(); };
    v.onclick = (e) => { if (e.target.closest('button')) { fane = 'dager'; tegn(); } };
    p.addEventListener('click', klikk);
    p.addEventListener('change', endre);
  }

  async function last(tvang, kladd) {
    skjelett();
    const s = ur(), nokkel = nk();
    if (!s) return;
    let l = lager.get(nokkel);
    if (l && l.d && !tvang) { tegn(); return; }
    lager.set(nokkel, l = {d: null, unntak: null, periode: null, kal: {}, feil: ''});
    tegn();
    const r = await api('/api/schedule/detail', {address: s._adr, objid: s.objid, kalendere: ((S.urCache || {})[s._adr] || {}).calendars || [], uke: s.weekly || []})
      .catch((e) => ({status: 'error', error: e.message}));
    if (r.status !== 'done') { l.feil = r.error || T('Kunne ikke lese unntak', 'Could not read exceptions'); }
    else {
      l.d = r; l.unntak = kopi(r.unntak); l.periode = kopi(r.periode);
      for (const k of r.kalendere) l.kal[k.objid] = kopi(k.datoer);
      // Only one of the lists was saved. What is not saved yet in the others is still there.
      if (kladd) {
        if (kladd.unntak) l.unntak = kladd.unntak;
        if (kladd.periode) l.periode = kladd.periode;
        for (const [k, d] of Object.entries(kladd.kal)) if (l.kal[k]) l.kal[k] = d;
      }
    }
    if (nk() === nokkel) tegn();
  }

  /* ---------------------------------------------------------- tegning */
  function tegn() {
    skjelett();
    const l = her() || {}, d = l.d;
    const n = d && d.unntak ? d.unntak.length : 0;
    $('urFaner').innerHTML = FANER().map(([k, t]) => `<button type="button" data-f="${k}" class="${fane === k ? 'sel' : ''}">${t}${k === 'unntak' && n ? ` <i>${n}</i>` : ''}${k === 'kal' && d && d.kalendere.length ? ` <i>${d.kalendere.length}</i>` : ''}</button>`).join('')
      + (urort(l) ? '' : `<span class="ur-ulagret">${T('Ulagrede endringer', 'Unsaved changes')}</span>`);
    // Varselet over uka: det viktigste å vite er at uka ikke er det som skjer
    let varsel = '';
    if (d && ulestTekst(d)) varsel = T(`NABE fikk ikke lest ${ulestTekst(d)}. Uka under er kanskje ikke det som skjer.`, `NABE could not read ${ulestTekst(d)}. The week below may not be what happens.`);
    else if (d) {
      const idag = d.forlop[0] || {};
      const neste = d.forlop.find((x, i) => i > 0 && x.unntak.length);
      if (idag.utenfor_periode) varsel = T('Uret er utenfor gyldighetsperioden og gjør ingenting i dag.', 'The schedule is outside its effective period and does nothing today.');
      else if (idag.unntak && idag.unntak.length) varsel = T('Et unntak gjelder i dag. Uka under er ikke det som skjer.', 'An exception applies today. The week below is not what happens.');
      else if (neste) varsel = T(`Unntak ${datoKort(neste.dato)}.`, `Exception ${datoKort(neste.dato)}.`);
    }
    $('urVarsel').hidden = !varsel || fane !== 'uke';
    $('urVarsel').innerHTML = varsel ? `<span>${esc(varsel)}</span><button type="button" class="btn">${T('Vis dagene', 'Show the days')}</button>` : '';
    const uke = fane === 'uke';
    $('schBody').hidden = !uke;
    if (!uke) $('schEdit').hidden = true;
    const p = $('urPanel');
    p.hidden = uke;
    if (uke) { if (S.ukeKladd && Math.abs(ukeHoyde() - WK_H) > 2) tegnUke(); return; }
    if (!d) { p.innerHTML = `<div class="gs-empty">${l.feil ? esc(l.feil) : `<span class="spin"></span> ${T('Leser unntak…', 'Reading exceptions…')}`}</div>`; return; }
    p.innerHTML = fane === 'unntak' ? visUnntak(l) : fane === 'dager' ? visDager(l) : visKalendere(l);
  }

  const datoKort = (iso) => { const d = new Date(iso + 'T12:00'); return `${DAG()[(d.getDay() + 6) % 7].slice(0, 3)} ${d.getDate()}. ${MND()[d.getMonth()]}`; };

  // What the device did not answer about, in words. Empty when all of it was read.
  const ulestTekst = (d) => [...new Set((d.ulest || []).map((k) => ({uke: T('ukeprogrammet', 'the weekly schedule'), unntak: T('unntakene', 'the exceptions'),
    periode: T('gyldighetsperioden', 'the effective period'), standard: T('standardverdien', 'the default value')}[k] || T('en kalender', 'a calendar'))))].join(', ');
  const lesIgjen = () => `<button type="button" class="btn" data-u="les-igjen">${T('Les på nytt', 'Read again')}</button>`;

  function visDager(l) {
    if (ulestTekst(l.d)) return `<div class="gs-empty">${T(`NABE fikk ikke lest ${ulestTekst(l.d)}, og kan ikke si hva uret gjør de neste dagene.`, `NABE could not read ${ulestTekst(l.d)}, and cannot say what the schedule does the next days.`)}<p>${lesIgjen()}</p></div>`;
    const d = l.d, s = ur(), lys = urSkala(s), n = deviceNow(s && s._adr), min = n.getHours() * 60 + n.getMinutes();
    return `<div class="ur-note">${T('Slik går uret med unntak og gyldighetsperiode regnet inn, lest fra enheten.', 'What the schedule does with exceptions and effective period taken into account, as read from the device.')}</div>`
      + d.forlop.map((x, i) => `<div class="ur-dag${x.unntak.length ? ' avvik' : ''}">
        <b>${i === 0 ? T('i dag', 'today') : datoKort(x.dato)}</b>
        ${urStripe(s, x.utenfor_periode ? [] : x.skift, i === 0 ? min : null, lys)}
        <span>${x.utenfor_periode ? T('utenfor perioden', 'outside the period') : esc(urDagTekst(s, x.skift, lys))}</span>
        <i>${x.unntak.length ? esc(hvaTekst(d.unntak[x.unntak[0]], d.kalendere)) : ''}</i></div>`).join('');
  }

  const felt = (navn, verdi, type, ekstra) => `<label class="ur-felt"><span>${navn}</span><input class="field" type="${type || 'text'}" value="${esc(verdi ?? '')}" ${ekstra || ''}></label>`;
  const valg = (navn, attr, liste, verdi) => `<label class="ur-felt"><span>${navn}</span><select class="field" ${attr}>${liste.map(([k, t]) => `<option value="${esc(k)}"${String(k) === String(verdi) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const heltDato = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s : '');

  /* Feltene for en oppføring: det samme for unntak og kalenderlinjer. */
  function oppforingFelter(e, kalendere, medKalender) {
    const typer = [['dato', T('En dato', 'A date')], ['periode', T('En periode', 'A period')], ['monster', T('Et mønster', 'A pattern')]];
    if (medKalender && kalendere.length) typer.push(['kalender', T('Følg en kalender', 'Follow a calendar')]);
    let h = valg(T('Gjelder', 'Applies'), 'data-k="type"', typer, e.type);
    if (e.type === 'dato') {
      const aarlig = String(e.dato || '').startsWith('*-');
      h += felt(T('Dato', 'Date'), aarlig ? '2026' + e.dato.slice(1) : heltDato(e.dato), 'date', 'data-k="dato"')
        + `<label class="ur-hake"><input type="checkbox" data-k="aarlig" ${aarlig ? 'checked' : ''}> ${T('Hvert år', 'Every year')}</label>`;
    } else if (e.type === 'periode') {
      h += felt(T('Fra', 'From'), heltDato(e.fra), 'date', 'data-k="fra"') + felt(T('Til og med', 'Through'), heltDato(e.til), 'date', 'data-k="til"');
    } else if (e.type === 'monster') {
      h += valg(T('Uke', 'Week'), 'data-k="uke"', [['*', T('Hver', 'Every')], ['1', '1.'], ['2', '2.'], ['3', '3.'], ['4', '4.'], ['5', '5.'], ['last', T('Siste', 'Last')]], e.uke)
        + valg(T('Dag', 'Day'), 'data-k="ukedag"', [['*', T('Alle', 'All')], ...DAG().map((n, i) => [i + 1, n])], e.ukedag)
        + valg(T('Måned', 'Month'), 'data-k="maaned"', [['*', T('Alle', 'All')], ...MND().map((n, i) => [i + 1, n]), ['odd', T('Oddetall', 'Odd')], ['even', T('Partall', 'Even')]], e.maaned);
    } else if (e.type === 'kalender') {
      h += valg(T('Kalender', 'Calendar'), 'data-k="kalender"', kalendere.map((k) => [k.objid, k.navn || k.objid]), e.kalender);
    }
    return h;
  }

  // A value is chosen among those the schedule knows, by the word for it. Nothing chosen lets go of the point.
  function verdiValg(v, attr) {
    const s = ur(), kjente = new Set(typeof ukeVerdier === 'function' && S.ukeKladd ? ukeVerdier() : []);
    if (v !== null && v !== undefined) kjente.add(String(v));
    return `<select class="field ur-verdi" ${attr}><option value="">${T('Slipper', 'Releases')}</option>${[...kjente].map((x) => `<option value="${esc(x)}"${v !== null && v !== undefined && String(v) === x ? ' selected' : ''}>${esc(urOrd(s, x))}</option>`).join('')}</select>`;
  }

  function visUnntak(l) {
    const d = l.d;
    const periode = l.periode
      ? `<div class="ur-blokk"><div class="lk-etikett">${T('Gyldighetsperiode', 'Effective period')}</div><div class="ur-rad">
          ${felt(T('Fra', 'From'), heltDato(l.periode.fra), 'date', 'data-p="fra"')}${felt(T('Til og med', 'Through'), heltDato(l.periode.til), 'date', 'data-p="til"')}
          <button type="button" class="btn" data-u="alltid">${T('Alltid', 'Always')}</button>
          ${lik(l.periode, d.periode) ? '' : `<button type="button" class="btn primary" data-u="lagre-periode">${T('Lagre perioden', 'Save the period')}</button>`}</div>
          <div class="ur-note">${l.periode.fra === '*-*-*' && l.periode.til === '*-*-*' ? T('Uret gjelder alltid.', 'The schedule always applies.') : T('Utenfor perioden gjør uret ingenting.', 'Outside the period the schedule does nothing.')}</div></div>`
      : (d.ulest || []).includes('periode') ? `<div class="ur-note">${T('Gyldighetsperioden kunne ikke leses.', 'The effective period could not be read.')}</div>` : '';
    if (l.unntak === null && (d.ulest || []).includes('unntak')) return periode + `<div class="gs-empty">${T('Unntakene kunne ikke leses. Uret kan ha noen.', 'The exceptions could not be read. The schedule may have some.')}<p>${lesIgjen()}</p></div>`;
    if (l.unntak === null) return periode + `<div class="gs-empty">${T('Dette uret har ikke unntak (exception-schedule).', 'This schedule has no exception schedule.')}</div>`;
    const rader = l.unntak.map((u, i) => `<div class="ur-unntak" data-i="${i}">
        <div class="ur-hode"><b>${esc(hvaTekst(u, d.kalendere))}</b><span>${T('prioritet', 'priority')} ${u.prioritet}</span>
          <button type="button" class="btn" data-u="aapne">${u._apen ? T('Ferdig', 'Done') : T('Endre', 'Edit')}</button>
          <button type="button" class="btn" data-u="slett">${T('Fjern', 'Remove')}</button></div>
        <div class="ur-tider">${esc(urDagTekst(ur(), u.tider))}</div>
        ${u._apen ? `<div class="ur-rad">${oppforingFelter(u, d.kalendere, true)}${valg(T('Prioritet', 'Priority'), 'data-k="prioritet"', Array.from({length: 16}, (_, n) => [n + 1, n + 1]), u.prioritet)}</div>
          ${u.tider.map((t, j) => `<div class="ur-rad" data-j="${j}"><input class="field" type="time" data-t="time" value="${esc(t.time)}">${verdiValg(t.value, 'data-t="value"')}<button type="button" class="btn" data-u="fjern-tid">✕</button></div>`).join('')}
          <button type="button" class="btn" data-u="ny-tid">${T('Legg til tid', 'Add time')}</button>` : ''}</div>`).join('');
    const aar = new Date().getFullYear();
    const antUtloept = l.unntak.filter((u) => utloept(u, lokalIdag())).length;
    return periode + `<div class="ur-blokk"><div class="lk-etikett">${T('Unntak', 'Exceptions')}</div>
      ${rader || `<div class="ur-note">${T('Ingen unntak. Uka gjelder hver dag.', 'No exceptions. The week applies every day.')}</div>`}
      <div class="ur-rad"><button type="button" class="btn" data-u="nytt">${T('Nytt unntak', 'New exception')}</button>
        <button type="button" class="btn" data-u="hellig" data-aar="${aar}">${T(`Norske helligdager ${aar}`, `Norwegian holidays ${aar}`)}</button>
        <button type="button" class="btn" data-u="hellig" data-aar="${aar + 1}">${aar + 1}</button>
        ${antUtloept ? `<button type="button" class="btn" data-u="rydd">${T(`Fjern ${antUtloept} utløpte`, `Remove ${antUtloept} expired`)}</button>` : ''}
        ${window.nabeKopier ? `<button type="button" class="btn" data-u="kopier"${urort(l) ? '' : ' disabled title="' + T('Lagre eller forkast endringene først', 'Save or discard the changes first') + '"'}>${T('Kopier til andre ur…', 'Copy to other schedules…')}</button>` : ''}</div></div>
      ${lik(l.unntak && l.unntak.map(ren), d.unntak) ? '' : `<div class="ur-rad ur-lagre"><button type="button" class="btn primary" data-u="lagre">${T('Lagre unntak til kontroller', 'Save exceptions to the controller')}</button><button type="button" class="btn" data-u="forkast">${T('Forkast', 'Discard')}</button></div>`}`;
  }
  const ren = (u) => { const {_apen, ...x} = u; return x; };

  function visKalendere(l) {
    const d = l.d;
    if (!d.kalendere.length) return `<div class="gs-empty">${T('Enheten har ingen kalenderobjekter.', 'The device has no calendar objects.')}</div>`;
    return d.kalendere.map((k) => {
      const liste = l.kal[k.objid];
      if (!liste) return `<div class="ur-blokk"><div class="lk-etikett">${esc(k.navn || k.objid)}</div><div class="ur-note">${T('Datolisten kunne ikke leses.', 'The date list could not be read.')}</div></div>`;
      const gamle = liste.filter((x) => utloept(x, lokalIdag())).length;
      return `<div class="ur-blokk" data-kal="${esc(k.objid)}"><div class="lk-etikett">${esc(k.navn || k.objid)}${k.aktiv ? ', ' + T('aktiv i dag', 'active today') : ''}</div>
        ${liste.map((e, i) => `<div class="ur-unntak" data-i="${i}"><div class="ur-hode"><b>${esc(hvaTekst(e, d.kalendere))}</b>
          <button type="button" class="btn" data-u="k-aapne">${e._apen ? T('Ferdig', 'Done') : T('Endre', 'Edit')}</button><button type="button" class="btn" data-u="k-slett">${T('Fjern', 'Remove')}</button></div>
          ${e._apen ? `<div class="ur-rad">${oppforingFelter(e, [], false)}</div>` : ''}</div>`).join('') || `<div class="ur-note">${T('Tom kalender.', 'Empty calendar.')}</div>`}
        <div class="ur-rad"><button type="button" class="btn" data-u="k-ny">${T('Legg til', 'Add')}</button>
          <button type="button" class="btn" data-u="k-hellig">${T('Legg inn norske helligdager', 'Add Norwegian holidays')}</button>
          ${gamle ? `<button type="button" class="btn" data-u="k-rydd">${T(`Fjern ${gamle} utløpte`, `Remove ${gamle} expired`)}</button>` : ''}
          ${lik(liste.map(ren), k.datoer) ? '' : `<button type="button" class="btn primary" data-u="k-lagre">${T('Lagre kalenderen', 'Save the calendar')}</button>`}</div></div>`;
    }).join('');
  }

  /* ---------------------------------------------------------- endringer */
  const idag = () => dagNaa();
  function nyType(e, type, kalendere) {
    for (const k of ['dato', 'fra', 'til', 'uke', 'ukedag', 'maaned', 'kalender']) delete e[k];
    e.type = type;
    if (type === 'dato') e.dato = idag();
    else if (type === 'periode') { e.fra = idag(); e.til = idag(); }
    else if (type === 'monster') { e.uke = 'last'; e.ukedag = 5; e.maaned = '*'; }
    else e.kalender = (kalendere[0] || {}).objid;
  }

  function malet(el) {
    const l = her(), rad = el.closest('.ur-unntak'), kal = el.closest('[data-kal]');
    if (!rad) return {l, kal: kal && kal.dataset.kal};
    const i = +rad.dataset.i;
    return {l, i, kal: kal && kal.dataset.kal, e: kal ? l.kal[kal.dataset.kal][i] : l.unntak[i]};
  }

  function endre(ev) {
    const el = ev.target, {l, e} = malet(el);
    if (el.dataset.p) { l.periode[el.dataset.p] = el.value || '*-*-*'; tegn(); return; }
    if (!e) return;
    if (el.dataset.t) {
      const t = e.tider[+el.closest('[data-j]').dataset.j];
      if (el.dataset.t === 'time') t.time = el.value || '00:00';
      else t.value = el.value.trim() === '' ? null : (isNaN(+el.value) ? el.value : +el.value);
    } else if (el.dataset.k === 'type') nyType(e, el.value, l.d.kalendere);
    else if (el.dataset.k === 'aarlig') e.dato = el.checked ? '*' + (heltDato(e.dato) || idag()).slice(4) : (e.dato || '').replace('*', String(new Date().getFullYear()));
    else if (el.dataset.k === 'dato') e.dato = String(e.dato || '').startsWith('*-') ? '*' + el.value.slice(4) : el.value;
    else if (el.dataset.k === 'prioritet' || el.dataset.k === 'ukedag') e[el.dataset.k] = el.value === '*' ? '*' : +el.value;
    else if (el.dataset.k) e[el.dataset.k] = el.value;
    tegn();
  }

  async function skriv(sti, body, sporsmaal) {
    const nokkel = nk(), l = her();
    if (!await nabeBekreft(sporsmaal)) return;
    const send = (b) => api(sti, b).catch((e) => ({status: 'error', error: e.message}));
    let r = await send(body);
    if (r.endret && await skrivOver()) { const {lest, ...uten} = body; r = await send(uten); }
    if (r.status !== 'done') { toast(r.error || T('Skrivingen feilet', 'The write failed'), true); return; }
    toast(T('Skrevet til kontrolleren. Leser tilbake…', 'Written to the controller. Reading back…'));
    const rest = {unntak: null, periode: null, kal: {}};
    if (l && l.d) {
      if (!body.unntak && !lik(rene(l.unntak), l.d.unntak)) rest.unntak = l.unntak;
      if (!body.fra && !lik(l.periode, l.d.periode)) rest.periode = l.periode;
      for (const k of l.d.kalendere || []) if (k.objid !== body.objid && !lik(rene(l.kal[k.objid]), k.datoer)) rest.kal[k.objid] = l.kal[k.objid];
    }
    // Another schedule is open by now: its draft is its own. The one that was saved is read anew when it is opened.
    if (nk() !== nokkel) { if (!rest.unntak && !rest.periode && !Object.keys(rest.kal).length) lager.delete(nokkel); return; }
    await last(true, rest);
  }

  async function klikk(ev) {
    const b = ev.target.closest('button[data-u]');
    if (!b) return;
    const k = b.dataset.u, {l, i, e, kal} = malet(b), s = ur();
    const navn = s.name || s.objid;
    if (k === 'les-igjen') {
      const kal = Object.fromEntries(l.d.kalendere.filter((x) => l.kal[x.objid] && !lik(rene(l.kal[x.objid]), x.datoer)).map((x) => [x.objid, l.kal[x.objid]]));
      last(true, {unntak: lik(rene(l.unntak), l.d.unntak) ? null : l.unntak, periode: lik(l.periode, l.d.periode) ? null : l.periode, kal});
      return;
    }
    if (k === 'aapne' || k === 'k-aapne') e._apen = !e._apen;
    else if (k === 'slett') l.unntak.splice(i, 1);
    else if (k === 'k-slett') l.kal[kal].splice(i, 1);
    else if (k === 'nytt') l.unntak.push({type: 'dato', dato: idag(), prioritet: 10, tider: [{time: '00:00', value: l.d.standard}], _apen: true});
    else if (k === 'k-ny') l.kal[kal].push({type: 'dato', dato: idag(), _apen: true});
    else if (k === 'ny-tid') e.tider.push({time: '08:00', value: l.d.standard});
    else if (k === 'fjern-tid') e.tider.splice(+b.closest('[data-j]').dataset.j, 1);
    else if (k === 'alltid') l.periode = {fra: '*-*-*', til: '*-*-*'};
    else if (k === 'forkast') l.unntak = kopi(l.d.unntak);
    else if (k === 'rydd') { const n = l.unntak.length; l.unntak = l.unntak.filter((u) => !utloept(u, lokalIdag())); toast(T(`${n - l.unntak.length} utløpte fjernet fra kladden. Lagre for å skrive.`, `${n - l.unntak.length} expired removed from the draft. Save to write.`)); }
    else if (k === 'k-rydd') { const n = l.kal[kal].length; l.kal[kal] = l.kal[kal].filter((x) => !utloept(x, lokalIdag())); toast(T(`${n - l.kal[kal].length} utløpte fjernet fra kladden. Lagre for å skrive.`, `${n - l.kal[kal].length} expired removed from the draft. Save to write.`)); }
    else if (k === 'kopier') { window.nabeKopier.aapne(s, l.d); return; }
    else if (k === 'hellig' || k === 'k-hellig') {
      const aar = +(b.dataset.aar || new Date().getFullYear());
      const r = await apiSvar('/api/schedule/helligdager?aar=' + aar);
      if (r.status !== 'done' || !(r.dager || []).length) { toast(r.error || T('Fikk ikke hentet helligdagene.', 'Could not get the holidays.'), true); return; }
      const liste = k === 'hellig' ? l.unntak : l.kal[kal];
      const finnes = new Set(liste.filter((x) => x.type === 'dato').map((x) => x.dato));
      const nye = (r.dager || []).filter((x) => !finnes.has(x.dato));
      for (const x of nye) liste.push(k === 'hellig' ? {type: 'dato', dato: x.dato, prioritet: 10, tider: [{time: '00:00', value: l.d.standard}]} : {type: 'dato', dato: x.dato});
      toast(nye.length ? T(`${nye.length} helligdager lagt i kladden. Se over verdien, og lagre.`, `${nye.length} holidays added to the draft. Check the value, then save.`) : T('Helligdagene ligger der allerede.', 'The holidays are already there.'));
    } else if (k === 'lagre') {
      await skriv('/api/schedule/exceptions/write', {address: s._adr, objid: s.objid, unntak: l.unntak.map(ren), ...(l.d.unntak ? {lest: l.d.unntak} : {})},
        T(`Skrive ${l.unntak.length} unntak til ${navn}?\n\nListen i kontrolleren erstattes.`, `Write ${l.unntak.length} exceptions to ${navn}?\n\nThe list in the controller is replaced.`));
      return;
    } else if (k === 'lagre-periode') {
      await skriv('/api/schedule/period/write', {address: s._adr, objid: s.objid, fra: l.periode.fra, til: l.periode.til, ...(l.d.periode ? {lest: l.d.periode} : {})},
        T(`Endre gyldighetsperioden for ${navn}?\n\nUtenfor perioden gjør uret ingenting.`, `Change the effective period of ${navn}?\n\nOutside the period the schedule does nothing.`));
      return;
    } else if (k === 'k-lagre') {
      const kk = l.d.kalendere.find((x) => x.objid === kal);
      await skriv('/api/calendar/write', {address: s._adr, objid: kal, datoer: l.kal[kal].map(ren), ...(kk.datoer ? {lest: kk.datoer} : {})},
        T(`Skrive kalenderen ${kk.navn || kal}?\n\nAlle ur som følger den, endres.`, `Write the calendar ${kk.navn || kal}?\n\nEvery schedule that follows it changes.`));
      return;
    }
    tegn();
  }

  etter('showSchedule', () => { if (nk()) last(false); });
  const lukk = window.closeSchedules;
  window.closeSchedules = function () {
    if ([...lager.values()].every(urort)) { lager.clear(); return lukk.apply(this, arguments); }
    nabeBekreft(T('Ulagrede endringer i unntak eller kalender går tapt. Lukke likevel?', 'Unsaved changes to exceptions or calendars will be lost. Close anyway?'))
      .then((ja) => { if (ja) { lager.clear(); lukk(); } });
  };
  window.nabeUnntak = {datoTekst, hvaTekst, tiderTekst, utloept};
})();
