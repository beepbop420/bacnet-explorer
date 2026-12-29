/* NABE - kopier unntak, kalendere og uke fra ett ur til andre.
   Mange like aggregater skal ha samme ferie og helligdager. Her velger du målene, ser hva som blir erstattet i hvert av dem,
   og bekrefter én gang. Verdiene skrives i målets egen verdityper, slik et vanlig ukeprogram gjør, og kalenderreferanser som
   ikke finnes i målet hoppes over og sies fra om. */
'use strict';

(function kopier() {
  const ren = (u) => { const {_apen, ...x} = u; return x; };

  /* Hva som kan kopieres til et bestemt mål. Rent regnestykke, uten å røre noe. */
  function klargjor(kilde, mal, valg) {
    // `ulest`: what one of the two did not answer about. It is not written: a list nobody has read is not an empty list.
    const ut = {unntak: null, hoppet: 0, kalendere: [], mangler: [], periode: null, ulest: []}, ikke = (d, k) => (d.ulest || []).includes(k);
    if (valg.unntak) {
      if (ikke(kilde, 'unntak') || ikke(mal, 'unntak')) ut.ulest.push(T('unntakene', 'the exceptions'));
      else if (mal.unntak === null || mal.unntak === undefined) ut.unntakSkip = true;
      else {
        const finnes = new Set((mal.kalendere || []).map((k) => k.objid));
        ut.unntak = [];
        for (const u of kilde.unntak || []) {
          if (u.type === 'kalender' && !finnes.has(u.kalender)) { ut.hoppet++; continue; }
          ut.unntak.push(ren(u));
        }
      }
    }
    if (valg.kalendere) {
      const finnes = new Map((mal.kalendere || []).map((k) => [k.objid, k]));
      for (const k of kilde.kalendere || []) {
        if (!Array.isArray(k.datoer)) ut.ulest.push(k.navn || k.objid);
        else if (finnes.has(k.objid)) ut.kalendere.push({objid: k.objid, datoer: k.datoer.map(ren), navn: k.navn || k.objid});
        else ut.mangler.push(k.navn || k.objid);
      }
    }
    if (valg.periode && (ikke(kilde, 'periode') || ikke(mal, 'periode'))) ut.ulest.push(T('perioden', 'the period'));
    else if (valg.periode && kilde.periode && mal.periode) ut.periode = kilde.periode;
    return ut;
  }

  const lag = document.createElement('div');
  lag.id = 'kopierOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);
  let opptatt = false;
  const lukk = () => { if (!opptatt) lag.hidden = true; };

  function aapne(kilde, d) {
    const mal = (S.schedules || []).filter((s) => !(s._adr === kilde._adr && s.objid === kilde.objid));
    if (!mal.length) return toast(T('Ingen andre ur å kopiere til. Les flere enheter først.', 'No other schedules to copy to. Read more devices first.'), 'err');
    const lagMal = (s, i) => `<label class="ko-mal"><input type="checkbox" data-i="${i}"><span>${esc(s.name || s.objid)}<small>${esc(s._dev || s._adr)}, ${esc(s.objid)}</small></span></label>`;
    lag.innerHTML = `<div class="gs-modal ko-modal"><div class="gs-head"><span class="gd-tittel">${T('Kopier fra', 'Copy from')} ${esc(kilde.name || kilde.objid)}</span>
        <button type="button" class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="ek-innhold">
        <div class="ur-note">${T('Velg hva som kopieres og hvilke ur det skal til. Du ser hva som erstattes før noe skrives.', 'Choose what is copied and which schedules it goes to. You see what is replaced before anything is written.')}</div>
        <label class="ek-valg"><input type="checkbox" id="koUnntak" checked><span>${T('Unntak', 'Exceptions')} <small>${(d.unntak || []).length} ${T('i dette uret. Listen i målet erstattes', 'in this schedule. The list in the target is replaced')}</small></span></label>
        <label class="ek-valg"><input type="checkbox" id="koKal"><span>${T('Kalendere med samme objekt-id', 'Calendars with the same object id')} <small>${(d.kalendere || []).length} ${T('her. Datolisten i målet erstattes', 'here. The date list in the target is replaced')}</small></span></label>
        <label class="ek-valg"><input type="checkbox" id="koPeriode"><span>${T('Gyldighetsperiode', 'Effective period')}</span></label>
        <label class="ek-valg"><input type="checkbox" id="koUke"><span>${T('Ukeprogram', 'Weekly schedule')} <small>${T('Dette endrer når anlegget går. Verdiene må passe målet', 'This changes when the plant runs. The values must suit the target')}</small></span></label>
        <div class="sp-rull" style="max-height:260px">${mal.map(lagMal).join('')}</div>
        <div id="koRes" class="ko-res"></div>
        <div class="op-knapper"><button type="button" class="btn primary" id="koKjor">${T('Se over og kopier', 'Review and copy')}</button></div></div></div>`;
    lag.querySelector('.gs-close').onclick = lukk;
    $('koKjor').onclick = () => kjor(kilde, d, mal);
    lag.hidden = false;
  }

  async function kjor(kilde, d, alle) {
    const valg = {unntak: $('koUnntak').checked, kalendere: $('koKal').checked, periode: $('koPeriode').checked, uke: $('koUke').checked};
    const maal = [...lag.querySelectorAll('input[data-i]:checked')].map((c) => alle[+c.dataset.i]);
    if (!maal.length) return toast(T('Velg minst ett ur', 'Choose at least one schedule'), 'err');
    if (!Object.values(valg).some(Boolean)) return toast(T('Velg hva som skal kopieres', 'Choose what to copy'), 'err');
    if (valg.uke && (kilde.weekly || []).length !== 7) return toast(T('Ukeprogrammet i dette uret er ikke lest, og kan ikke kopieres', 'The week of this schedule has not been read, and cannot be copied'), 'err');
    opptatt = true;
    $('koKjor').disabled = true;
    $('koRes').textContent = T('Leser målene…', 'Reading the targets…');
    try {
      const planer = [];
      for (const m of maal) {
        const r = await api('/api/schedule/detail', {address: m._adr, objid: m.objid, kalendere: ((S.urCache || {})[m._adr] || {}).calendars || [], uke: m.weekly || []});
        planer.push({m, r, p: r.status === 'done' ? klargjor(d, r, valg) : null});
      }
      const linje = ({m, r, p}) => {
        const navn = `${m._dev || m._adr}, ${m.name || m.objid}`;
        if (!p) return `${navn}: ${T('kunne ikke leses', 'could not be read')}`;
        const biter = [];
        if (p.ulest.length) biter.push(T(`${p.ulest.join(', ')} kunne ikke leses, hoppes over`, `${p.ulest.join(', ')} could not be read, skipped`));
        if (valg.unntak && (p.unntak || p.unntakSkip)) biter.push(p.unntakSkip ? T('har ikke unntak', 'has no exceptions') : T(`unntak ${(r.unntak || []).length} → ${p.unntak.length}`, `exceptions ${(r.unntak || []).length} → ${p.unntak.length}`));
        if (valg.unntak && p.hoppet) biter.push(T(`${p.hoppet} følger en kalender som ikke finnes der, hoppes over`, `${p.hoppet} follow a calendar that is not there, skipped`));
        if (valg.kalendere) biter.push(T(`kalendere ${p.kalendere.length}`, `calendars ${p.kalendere.length}`) + (p.mangler.length ? T(` (${p.mangler.length} finnes ikke der)`, ` (${p.mangler.length} not there)`) : ''));
        if (valg.periode && !p.ulest.includes(T('perioden', 'the period'))) biter.push(p.periode ? T('periode', 'period') : T('ingen periode', 'no period'));
        if (valg.uke) biter.push(T('ukeprogram', 'weekly schedule'));
        return `${navn}: ${biter.join(', ')}`;
      };
      const lesbare = planer.filter((x) => x.p);
      if (!lesbare.length) { $('koRes').textContent = planer.map(linje).join('\n'); return; }
      const noeAaSkrive = (p) => p.unntak || p.periode || p.kalendere.length || valg.uke;
      if (!lesbare.some((x) => noeAaSkrive(x.p))) { $('koRes').textContent = T('Ingenting å skrive.', 'Nothing to write.') + '\n' + planer.map(linje).join('\n'); return; }
      if (!await nabeBekreft(T('Skrive til disse ur?\n\n', 'Write to these schedules?\n\n') + planer.map(linje).join('\n'), {hold: true})) { $('koRes').textContent = ''; return; }
      const dager = valg.uke ? (kilde.weekly || []).map((x) => (x.entries || []).slice().sort((a, b) => timeToMin(a.time) - timeToMin(b.time))
        .map((e) => ({time: e.time, value: e.value === null ? null : String(e.value ?? '')}))) : null;
      const res = [];
      let hele = 0;
      for (const {m, p} of lesbare) {
        const feil = [];
        const skriv = async (sti, body) => { const r = await api(sti, body).catch((e) => ({status: 'error', error: e.message})); if (r.status !== 'done') feil.push(r.error || '?'); };
        for (const k of p.kalendere) await skriv('/api/calendar/write', {address: m._adr, objid: k.objid, datoer: k.datoer});
        if (p.unntak) await skriv('/api/schedule/exceptions/write', {address: m._adr, objid: m.objid, unntak: p.unntak});
        if (p.periode) await skriv('/api/schedule/period/write', {address: m._adr, objid: m.objid, fra: p.periode.fra, til: p.periode.til});
        if (dager) await skriv('/api/schedule/write', {address: m._adr, objid: m.objid, dager});
        if (!feil.length && !p.ulest.length) hele++;
        res.push(`${m._dev || m._adr}, ${m.name || m.objid}: ${feil.length ? T('feilet, ', 'failed, ') + feil[0] : p.ulest.length ? T(`ferdig, uten ${p.ulest.join(', ')}`, `done, without ${p.ulest.join(', ')}`) : T('ferdig', 'done')}`);
      }
      $('koRes').innerHTML = res.map(esc).join('<br>');
      toast(`${hele} / ${planer.length} ${T('ur oppdatert', 'schedules updated')}`, hele === planer.length ? undefined : 'err');
    } catch (e) {
      $('koRes').textContent = e.message || String(e);
    } finally {
      opptatt = false;
      if ($('koKjor')) $('koKjor').disabled = false;
    }
  }

  window.nabeKopier = {aapne, klargjor};
})();
