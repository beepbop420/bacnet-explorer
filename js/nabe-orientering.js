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
  const MAAL = new Map();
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

  function tegnForrige() {
    const d = S.activeDev;
    const v = document.querySelector('#inspector .insp-val');
    if (!d || !v || !S.selected) return;
    const nest = v.nextElementSibling;
    if (nest && nest.classList.contains('insp-forrige')) nest.remove();
    const f = forrige(d.address, S.selected);
    if (!f) return;
    const enhet = (document.querySelector('#inspector .insp-val small') || {}).textContent || '';
    const flyttet = Math.abs(f.d) < 0.005 ? T('uendret', 'unchanged')
      : `${f.d > 0 ? '+' : '−'}${tallTekst(Math.abs(f.d))}`;
    const el = document.createElement('div');
    el.className = 'insp-forrige';
    el.innerHTML = `<span>${esc(T('Forrige lesning', 'Previous reading'))}</span><b>${esc(tallTekst(f.v))} ${esc(enhet)}</b><em>${esc(flyttet)}</em><small>${esc(aldersord(f.siden))}</small>`;
    v.insertAdjacentElement('afterend', el);
  }
  etter('renderInspector', tegnForrige);

  /* ------------------------------------------------------ enhetshodet */
  function anleggsNavn() {
    const H = window.nabeHjem;
    return H && H.tittel ? H.tittel() : T('Anlegget', 'The plant');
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
      ok.innerHTML = `<small>${esc(T('Tilstand', 'State'))}</small><b>${esc(T('Ingen avvik', 'No deviations'))}</b>`;
      ok.title = T('Ingen alarm, feil eller overstyringer, og klokka stemmer.', 'No alarms, faults or overrides, and the clock is right.');
      under.appendChild(ok);
    }
  }
  etter('renderCtx', tilEnhetshodet);

  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('.ctx-sti-a');
    if (a) { const l = document.getElementById('brandLink'); if (l) l.click(); return; }
    const k = e.target.closest && e.target.closest('.ctx-sys-k');
    if (k && window.nabeSkjema) window.nabeSkjema.aapneKort({dataset: {ip: k.dataset.ip, fane: k.dataset.fane, key: k.dataset.key}});
  });

  /* The plant page has nothing to inspect: with no device open and nothing watched, the inspector
     gives its third of the window to the cards, and comes back with the first device or watched point. */
  let paaVei = null;
  function inspektorPlass() {
    // No device, or a drawing where nothing is chosen: then there is nothing for the panel to say, and the room is better used.
    const b = document.body.classList, vil = () => !S.watch.length && (!S.activeDev || (b.contains('viser-skjema') && !S.selected)), uten = vil();
    if (paaVei === uten || (paaVei === null && b.contains('uten-inspektor') === uten)) return;
    const bytt = () => { paaVei = null; b.toggle('uten-inspektor', vil()); };
    // Chosen or let go in the drawing: the drawing makes room for it on the way. When the whole page changes, the page has its own way in.
    if (window.nabeVei && window.nabeVei.plass && document.readyState === 'complete') { paaVei = uten; window.nabeVei.plass(bytt, !uten); } else bytt();
  }
  for (const navn of ['renderDevices', 'renderInspector', 'renderWatch', 'selectDevice']) etter(navn, inspektorPlass);
  inspektorPlass();

  window.nabeOrientering = {forrige, aldersord, maal: MAAL, inspektorPlass};
})();
