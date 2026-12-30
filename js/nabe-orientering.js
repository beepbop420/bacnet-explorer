/* NABE - hvor er jeg, hva er her, og hva var verdien sist.

   Tre små ting rundt enheten som er åpen:
   - en vei tilbake til anlegget med anleggets navn (hjemmesiden), øverst i enhetshodet
   - systemene på enheten som snarveier til tegningene (360.001, 320.012 ...)
   - tilstanden i ord: «Ingen avvik» når det ikke er noe å melde, i stedet for at tomrommet sier det
   - under tallet i inspektøren: forrige lesning og hvor mye det har flyttet seg, uten at Live må være på.

   Alt er lagt oppå det som allerede tegnes (etter renderCtx og renderInspector), slik at de to funksjonene
   ikke trenger å vite om det. Ingen farge alene: alt står i ord. */
'use strict';

(function orientering() {
  /* ------------------------------------------------------ forrige lesning */
  const MAAL = perAdr(new Map());
  const MIN_AVSTAND_MS = 4000, MAKS_PER_PUNKT = 20, MAKS_PUNKTER = 8000;

  etter('cachePoints', function (_r, ip, points) {
    if (!Array.isArray(points)) return;
    const nu = Date.now();
    for (const p of points) {
      if (!p || typeof p.value !== 'number' || p.unread) continue;
      const k = ip + '|' + p.objid;
      let a = MAAL.get(k);
      if (!a) { a = []; MAAL.set(k, a); }
      const s = a[a.length - 1];
      if (s && nu - s.t < MIN_AVSTAND_MS) { s.v = p.value; continue; }
      a.push({t: nu, v: p.value});
      if (a.length > MAKS_PER_PUNKT) a.shift();
    }
    if (MAAL.size > MAKS_PUNKTER) {
      for (const k of MAAL.keys()) { MAAL.delete(k); if (MAAL.size <= MAKS_PUNKTER * 0.9) break; }
    }
  });

  function aldersord(ms) {
    const s = Math.round(ms / 1000);
    if (s < 90) return T(`${s} s siden`, `${s} s ago`);
    const m = Math.round(s / 60);
    if (m < 90) return T(`${m} min siden`, `${m} min ago`);
    const t = Math.round(m / 60);
    return T(`${t} t siden`, `${t} h ago`);
  }
  const tallTekst = (v) => visTall(v, Math.abs(v) >= 100 ? 1 : 2);

  /* The reading before the one on screen, from the reads this session has already made. */
  function forrige(ip, objid) {
    const a = MAAL.get(ip + '|' + objid);
    if (!a || a.length < 2) return null;
    const naa = a[a.length - 1], f = a[a.length - 2];
    return {v: f.v, d: naa.v - f.v, ms: naa.t - f.t, siden: Date.now() - f.t};
  }

  /* ------------------------------------------------------ enhetshodet */
  // With several plants open the way back is to the one this device stands in, not to the page with all of them.
  function anleggsNavn() {
    const H = window.nabeHjem, r = S.activeDev && S.activeDev._range;
    return H && H.flere() && r ? H.stedNavn(r) : H && H.tittel ? H.tittel() : T('Anlegget', 'The plant');
  }

  function tilEnhetshodet() {
    const d = S.activeDev;
    const bar = document.getElementById('ctxBar');
    if (!d || !bar) return;
    const tittel = bar.querySelector('.ctx-tittel');
    if (!tittel || tittel.querySelector('.ctx-sti')) return;

    // 1. the way back
    const sti = document.createElement('div');
    sti.className = 'ctx-sti';
    sti.innerHTML = `<button type="button" class="ctx-sti-a" data-hjem="1" title="${esc(T('Tilbake til anlegget', 'Back to the plant'))}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M6.5 2L3.5 5l3 3"/></svg>${esc(anleggsNavn())}</button>`;
    tittel.insertBefore(sti, tittel.firstChild);

    // 2. the systems of this device
    const sk = window.nabeSkjema;
    let sys = [];
    try { sys = sk ? sk.oversiktKort().filter((k) => k.ip === d.address) : []; } catch { sys = []; }
    if (sys.length) {
      const rad = document.createElement('div');
      rad.className = 'ctx-sys';
      rad.innerHTML = `<span>${esc(T('Tegninger', 'Drawings'))}</span>${sys.map((k) => {
        const fane = k.s.type === 'ventilasjon' ? 'v:' + k.s.id : k.s.type;
        const slag = k.s.type === 'ventilasjon' ? T('ventilasjon', 'ventilation') : k.s.type === 'kjoling' ? T('kjøling', 'cooling') : T('varme', 'heating');
        return `<button type="button" class="ctx-sys-k${k.alarm ? ' alarm' : ''}" data-ip="${esc(k.ip)}" data-fane="${esc(fane)}" data-key="${esc(`${k.ip}|${k.s.type}|${k.s.id || ''}`)}" title="${esc(slag)}"><b>${esc(k.s.id || k.navn)}</b>${k.alarm ? `<i class="bjelle" aria-hidden="true"></i><em>${k.alarm} ${esc(T('i alarm', 'in alarm'))}</em>` : ''}</button>`;
      }).join('')}`;
      tittel.appendChild(rad);
    }

    // 3. the state in words
    const under = tittel.querySelector('.ctx-under');
    if (under && S.points.length && !bar.querySelector('.ctx-stat')) {
      const ok = document.createElement('span');
      ok.className = 'tf ctx-ingen';
      const ulest = S.points.filter((p) => ikkeSett(p, d.address)).length;
      ok.innerHTML = `<small>${esc(T('Tilstand', 'State'))}</small><b>${esc(ulest ? T(`${ulest} ikke lest`, `${ulest} not read`) : T('Ingen avvik', 'No deviations'))}</b>`;
      ok.title = ulest ? T(`Ingen alarm, feil eller overstyringer på de ${S.points.length - ulest} punktene som er lest.`, `No alarms, faults or overrides on the ${S.points.length - ulest} points that have been read.`) : clockDrift(d.address) === null ? T('Ingen alarm, feil eller overstyringer. Klokka er ikke lest.', 'No alarms, faults or overrides. The clock has not been read.') : T('Ingen alarm, feil eller overstyringer, og klokka stemmer.', 'No alarms, faults or overrides, and the clock is right.');
      under.appendChild(ok);
    }
    kontakten();
  }
  etter('renderCtx', tilEnhetshodet);

  // 4. whether it answers. Of one that does not, nothing else can be claimed: what is known of it is what it said last.
  function kontakten() {
    const d = S.activeDev, KO = window.nabeKontakt, under = document.querySelector('#ctxBar .ctx-under'); if (!d || !KO || !under) return;
    const s = KO.stand(d.address), ord = KO.linje(d.address), ingen = under.querySelector('.ctx-ingen'); let felt = under.querySelector('.ctx-kontakt');
    if (ingen) ingen.hidden = s === 'borte';
    if (!ord) { if (felt) felt.remove(); return; }
    const h = `<small>${esc(T('Kontakt', 'Contact'))}</small><b>${KO.tegn(s)}<span>${esc(ord)}</span></b>`;
    if (!felt) { felt = document.createElement('span'); felt.className = 'tf ctx-kontakt'; under.insertBefore(felt, ingen); }
    if (felt.dataset.h !== h) { felt.innerHTML = h; felt.dataset.h = h; }
    felt.title = KO.raad(d.address);
  }
  document.addEventListener('DOMContentLoaded', () => { if (window.nabeKontakt) window.nabeKontakt.lytt(kontakten); });          // it is loaded further down

  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('.ctx-sti-a');
    if (a) { if (window.nabeHjem) window.nabeHjem.tilSted(S.activeDev && S.activeDev._range); return; }
    const k = e.target.closest && e.target.closest('.ctx-sys-k');
    if (k && window.nabeSkjema) window.nabeSkjema.aapneKort({dataset: {ip: k.dataset.ip, fane: k.dataset.fane, key: k.dataset.key}});
  });

  /* The plant page has nothing to inspect: with no device open and nothing watched, the inspector
     gives its third of the window to the cards, and comes back with the first device or watched point. */
  let paaVei = null, sto = '';
  function inspektorPlass() {
    const her = S.activeDev ? S.activeDev.address : '', annen = her !== sto; sto = her;
    // No device, or a drawing where nothing is chosen: then there is nothing for the panel to say, and the room is better used.
    const b = document.body.classList, vil = () => !S.watch.length && (!S.activeDev || (b.contains('viser-skjema') && !S.selected)), uten = vil();
    if (paaVei === uten || (paaVei === null && b.contains('uten-inspektor') === uten)) return;
    const bytt = () => { paaVei = null; b.toggle('uten-inspektor', vil()); };
    // Chosen or let go in the drawing: the drawing makes room for it on the way. When the whole page changes, the page has its own way in.
    if (!annen && window.nabeVei && window.nabeVei.plass && document.readyState === 'complete') { paaVei = uten; window.nabeVei.plass(bytt, !uten); } else bytt();
  }
  for (const navn of ['renderDevices', 'renderInspector', 'renderWatch', 'selectDevice']) etter(navn, inspektorPlass);
  inspektorPlass();

  window.nabeOrientering = {forrige, aldersord, maal: MAAL, inspektorPlass};
})();
