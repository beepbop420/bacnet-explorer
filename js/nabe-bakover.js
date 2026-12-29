/* NABE - look back.

   The points you pin to Watch are read quietly in the background by the server,
   whatever the page is doing, and the last two hours are kept. When something
   happens - a valve that will not settle, an alarm you only just noticed - the
   answer to "what was it doing before?" is already there, without having
   started a recording first.

   This file sends the watch list to the server, shows what it has recorded as one
   small chart per point, and speaks up when the hunting detector finds a loop
   that is swinging: "RT401 has been hunting since 14:10". */
'use strict';

(function bakover() {
  const MIN = [30, 60, 120];
  let minutter = 60, data = null, varsler = [], sykluser = [], virkning = [], sendt = null, klar = false, tidtaker = 0;
  const rader = new Map();         // key -> {t, v, enhet}, for the pointer on the charts

  const lag = document.createElement('div');
  lag.id = 'bakoverOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);

  const chip = document.createElement('button');
  chip.type = 'button';
  chip.id = 'sbVakt';
  chip.className = 'sb-item sb-vakt';
  chip.hidden = true;
  chip.onclick = () => window.aapneBakover();
  document.querySelector('.statusbar')?.append(chip);

  const kl = (t) => new Date(t * 1000).toLocaleTimeString(SPRAAK === 'en' ? 'en-GB' : 'no', {hour: '2-digit', minute: '2-digit'});
  const per = (s) => s < 120 ? `${Math.round(s)} s` : `${medKomma((s / 60).toFixed(1))} min`;
  const tall = (v) => typeof v === 'number' ? tallMed(v, '') : (v === 'active' ? T('på', 'on') : v === 'inactive' ? T('av', 'off') : '–');
  const numerisk = (v) => typeof v === 'number' ? v : v === 'active' ? 1 : v === 'inactive' ? 0 : null;
  const utenEnhet = (n) => String(n).replace(/ \([^)]*\)$/, '');
  /* The valve at 100 % and the room that does not follow. */
  const virkTekst = (x) => {
    const u = (/\(([^)]*)\)$/.exec(x.maling) || [])[1] || '', sp = x.settpunkt != null ? T(` mot settpunkt ${String(x.settpunkt).replace('.', ',')}`, ` against setpoint ${x.settpunkt}`) : '';
    return T(`${utenEnhet(x.padrag)} har stått på 100 % i ${per(x.siden_s)}, men ${utenEnhet(x.maling)} er ${String(x.verdi).replace('.', ',')} ${u}${sp} og følger ikke.`,
             `${utenEnhet(x.padrag)} has stood at 100 % for ${per(x.siden_s)}, but ${utenEnhet(x.maling)} is ${x.verdi} ${u}${sp} and does not follow.`);
  };
  /* A pump that starts nine times an hour. The numbers come from the readings the server has kept. */
  const sykTekst = (x) => T(`${utenEnhet(x.navn)} starter ${String(x.per_time).replace('.', ',')} ganger i timen${x.snitt_pa_s ? `, i snitt ${per(x.snitt_pa_s)} på om gangen` : ''}.`,
    `${utenEnhet(x.navn)} starts ${x.per_time} times an hour${x.snitt_pa_s ? `, ${per(x.snitt_pa_s)} on at a time on average` : ''}.`);

  /* A line for the series, broken where nothing was read for a while, so a gap
     is shown as a gap and not drawn across. */
  function bane(t, v, fra, til, w, h, lo, hi) {
    const dx = w / Math.max(1, til - fra), dy = h / Math.max(1e-9, hi - lo);
    let d = '', sist = null;
    for (let i = 0; i < t.length; i++) {
      const y = numerisk(v[i]);
      if (y === null) continue;
      const x = (t[i] - fra) * dx, yy = h - (y - lo) * dy;
      d += `${sist !== null && t[i] - sist <= 45 ? 'L' : 'M'}${x.toFixed(1)} ${yy.toFixed(1)}`;
      sist = t[i];
    }
    return d;
  }

  /* ----------------------------------------------- to the server */
  // The limits set with the bell on a pinned point go along, so the server can watch them
  const gr = (w) => (window.nabeGrenser && window.nabeGrenser.hent(w.ip, w.objid)) || {};
  const lim = (v) => (typeof v === 'number' ? v : null);
  const REGLER = ['lav', 'hoy', 'paa', 'stille', 'fart'];
  const sig = () => S.watch.map(w => w.ip + '~' + w.objid + '~' + REGLER.map(k => lim(gr(w)[k])).join('~')).join(';');
  async function send() {
    const s = sig();
    if (s === sendt) return S.watch.length;
    sendt = s;
    try {
      const r = await apiOk('/api/vakt/sett', {punkter: S.watch.map(w => ({address: w.ip, instans: w.inst ?? instansFor(w.ip), objid: w.objid, navn: w.name, enhet: w.unit || '',
        lav: lim(gr(w).lav), hoy: lim(gr(w).hoy), paa: lim(gr(w).paa), stille: lim(gr(w).stille), fart: lim(gr(w).fart)}))});
      return r.punkter;                                // how many of them it follows
    } catch { sendt = null; return null; }
  }
  /* Only what you change is sent. An empty list at start-up, before the saved
     one has come back, must not empty what the server has been recording. */
  etter('renderWatch', () => {
    if (!klar || sig() === sendt) return;
    clearTimeout(tidtaker);
    tidtaker = setTimeout(send, 600);
  });
  setTimeout(() => {
    klar = true;
    if (S.watch.length) send(); else sendt = '';
  }, 2600);

  /* ----------------------------------------------- hunting, announced */
  const SAGT = 'nabe_vakt_sagt';
  const sagt = () => { try { return JSON.parse(localStorage.getItem(SAGT)) || {}; } catch { return {}; } };
  async function sjekk() {
    let d;
    try { d = await (await fetch('/api/vakt', {cache: 'no-store'})).json(); } catch { return; }
    if (!d || d.status !== 'done') return;
    varsler = d.varsler || [];
    sykluser = d.sykluser || [];
    virkning = d.virkning || [];
    chip.hidden = !varsler.length && !sykluser.length && !virkning.length;
    if (!chip.hidden) {
      chip.textContent = [varsler.length ? T(`${varsler.length} pendler`, `${varsler.length} hunting`) : '',
        sykluser.length ? T(`${sykluser.length} starter ofte`, `${sykluser.length} starting often`) : '',
        virkning.length ? T(`${virkning.length} uten effekt`, `${virkning.length} with no effect`) : ''].filter(Boolean).join(', ');
      chip.title = varsler.map(v => `${utenEnhet(v.navn)}${v.siden_t ? ', ' + T('siden ', 'since ') + kl(v.siden_t) : ''}, ${per(v.periode_s)}`)
        .concat(sykluser.map(sykTekst), virkning.map(virkTekst)).join('\n');
    }
    const s = sagt();
    // An actuator that stands full and gets nowhere: said once, and again after six hours if it still does
    for (const x of virkning) {
      const k = 'virk:' + x.maling, nu = Date.now() / 1000;
      if (s[k] && nu - s[k] < 6 * 3600) continue;
      s[k] = nu;
      nabeSier(virkTekst(x), 'nervos', k);
    }
    // Switching on and off too often: said once, and again only if it is still going on six hours later
    for (const x of sykluser) {
      const k = 'syk:' + x.address + '|' + x.objid, nu = Date.now() / 1000;
      if (x.dom !== 'mange' || (s[k] && nu - s[k] < 6 * 3600)) continue;
      s[k] = nu;
      nabeSier(sykTekst(x), 'nervos', k);
    }
    for (const v of varsler) {
      // Said once per swing: the same loop, started at about the same time, is not announced again.
      if (s[v.navn] && Math.abs((s[v.navn] || 0) - (v.siden_t || 0)) < 1800) continue;
      s[v.navn] = v.siden_t || Date.now() / 1000;
      nabeSier(T(`${utenEnhet(v.navn)} pendler${v.siden_t ? ' siden ' + kl(v.siden_t) : ''}. Periode ${per(v.periode_s)}.`,
                 `${utenEnhet(v.navn)} is hunting${v.siden_t ? ' since ' + kl(v.siden_t) : ''}. Period ${per(v.periode_s)}.`), 'nervos', 'pendler:' + v.navn);
    }
    try { localStorage.setItem(SAGT, JSON.stringify(s)); } catch { /* private window */ }
  }
  setInterval(sjekk, 30000);
  setTimeout(sjekk, 5000);

  /* ----------------------------------------------- the rows
     Every point on the same time from left to right, and one hand that is moved over all of them. A measured value is a curve in its
     own colour, and what goes on and off is a light, the same as in the schedules. The rows stay while new readings come in. */
  const punktFor = (s) => ((S.cache || {})[s.address] || []).find(p => p.objid === s.objid);
  const ord = (s, v) => { const p = punktFor(s); return p ? verdiOrd({...p, value: v, unread: false}) : `${tall(v)}${typeof v === 'number' && s.enhet ? ' ' + s.enhet : ''}`; };
  const trinnvis = (s, nums) => /^(binary|multi)/.test(s.objid) || nums.every(v => v === 0 || v === 1);
  /* The stretches a light was on, broken where nothing was read. */
  function lys(t, v, fra, til) {
    const ut = []; let start = null, sist = null, maks = Math.max(1, ...v.map(numerisk).filter(x => x !== null));
    const lukk = (x) => { if (start !== null && x > start[0]) ut.push([start[0], x, start[1]]); start = null; };
    for (let i = 0; i < t.length; i++) {
      const y = numerisk(v[i]); if (y === null) continue;
      if (sist !== null && t[i] - sist > 45) lukk(sist);
      if (start !== null && start[1] !== y) lukk(t[i]);
      if (y && start === null) start = [t[i], y];
      sist = t[i];
    }
    lukk(sist);
    return ut.map(([a, c, y]) => `<i style="left:${((Math.max(a, fra) - fra) / (til - fra) * 100).toFixed(2)}%;width:${((c - Math.max(a, fra)) / (til - fra) * 100).toFixed(2)}%;--l:${(y / maks).toFixed(2)}"></i>`).join('');
  }
  function sagtOm(s) {
    const vars = varsler.find(x => utenEnhet(x.navn) === utenEnhet(s.navn) || x.navn === s.navn), syk = sykluser.find(x => x.address === s.address && x.objid === s.objid);
    const virk = virkning.find(x => (x.address === s.address && x.objid === s.objid) || utenEnhet(x.padrag) === utenEnhet(s.navn));
    return [vars && `<em>${T('Pendler', 'Hunting')}${vars.siden_t ? ' ' + T('siden ', 'since ') + kl(vars.siden_t) : ''}, ${T('periode', 'period')} ${esc(per(vars.periode_s))}</em>`,
      syk && `<em title="${esc(sykTekst(syk))}">${T('Starter', 'Starts')} ${esc(medKomma(syk.per_time))} ${T('ganger i timen', 'times an hour')}</em>`, virk && `<em title="${esc(virkTekst(virk))}">${T('Uten effekt', 'No effect')}</em>`].filter(Boolean).join('');
  }
  function radHtml(s) {
    const p = punktFor(s);
    return `<div class="bak-rad" data-k="${esc(s.address + '|' + s.objid)}"><div class="bak-navn" title="${esc(s.navn)}, ${esc(utenPrefiks(s.address))}"><b>${esc(utenEnhet(s.navn))}</b><span>${esc((p && p.description) || utenPrefiks(s.address))}</span><div class="bak-om"></div></div>
      <div class="bak-graf"></div><div class="bak-verdi"><b></b><small></small></div></div>`;
  }
  function oppdaterRad(el, s) {
    const key = s.address + '|' + s.objid, t = s.t, v = s.v, nums = v.map(numerisk).filter(x => x !== null), graf = el.querySelector('.bak-graf'), sm = el.querySelector('small');
    rader.set(key, {t, v, s, fra: data.fra, nu: data.nu});
    el.querySelector('.bak-om').innerHTML = sagtOm(s);
    if (!nums.length) { el.querySelector('.bak-verdi b').textContent = ''; sm.textContent = T('ingen målinger ennå', 'no readings yet'); graf.innerHTML = ''; return; }
    if (trinnvis(s, nums)) {
      const h = lys(t, v, data.fra, data.nu), st = graf.querySelector('.ur-stripe');
      if (!st) graf.innerHTML = `<span class="ur-stripe">${h}</span>`; else st.innerHTML = h;
      sm.textContent = '';
    } else {
      let [lo, hi] = minMaks(nums); const f = kurveFarger({unit: s.enhet}, hi, lo), lo0 = lo, hi0 = hi;
      if (hi - lo < 1e-9) { lo -= .5; hi += .5; } else { const pad = (hi - lo) * .1; lo -= pad; hi += pad; }
      const d = bane(t, v, data.fra, data.nu, 1000, 60, lo, hi); let p = graf.querySelector('path');
      if (!p) { graf.innerHTML = '<svg viewBox="0 0 1000 60" preserveAspectRatio="none" aria-hidden="true"><path/></svg>'; p = graf.querySelector('path'); }
      p.setAttribute('d', d); p.style.stroke = f[1];
      sm.textContent = hi0 - lo0 < 1e-9 ? T('uendret', 'unchanged') : T(`${visTall(lo0)} til ${visTall(hi0)}`, `${visTall(lo0)} to ${visTall(hi0)}`);
    }
  }
  /* What each row says at the time the hand points to, or now when it points nowhere. */
  let hand = null;
  function visTid() {
    const liste = $('bkListe'); if (!liste || !data) return;
    liste.style.setProperty('--h', hand === null ? 1 : hand); liste.classList.toggle('hand', hand !== null);
    const tid = hand === null ? data.nu : data.fra + hand * (data.nu - data.fra), min = Math.round((data.nu - tid) / 60);
    const lapp = $('bkTid'); if (lapp) lapp.textContent = hand === null ? '' : `${kl(tid)}${min ? T(`, for ${min} min siden`, `, ${min} min ago`) : ''}`;
    liste.querySelectorAll('.bak-rad').forEach(el => {
      const r = rader.get(el.dataset.k); if (!r || !r.t.length) return;
      let i = r.t.length - 1; if (hand !== null) { i = 0; while (i < r.t.length - 1 && r.t[i + 1] <= tid) i++; }
      // Nothing read lately, or a hole in the readings where the hand is: the last value is not the one of that moment
      const sm = el.querySelector('small'), hull = tid - r.t[i] > Math.max(45, 3 * (data.sek || 10)); if (r.sm === undefined) r.sm = sm.textContent;
      el.querySelector('.bak-verdi b').textContent = hull || hand !== null && r.t[0] > tid + 20 ? '–' : ord(r.s, r.v[i]);
      sm.textContent = hull && hand === null ? T(`sist lest ${kl(r.t[i])}`, `last read ${kl(r.t[i])}`) : r.sm;
    });
  }
  function tegnRader() {
    const el = $('bkListe');
    if (!el || !data) return;
    // With nothing followed there is nothing to export and nothing to look through.
    lag.querySelector('.bak-knapper').hidden = lag.querySelector('.bak-fot').hidden = !data.serier.length;
    if (!data.serier.length) {
      el.innerHTML = `<div class="fo-tom">${T('Ingen punkter følges ennå. Fest punkter med ☆ eller mellomrom, så begynner NABE å ta dem opp av seg selv.',
                                'No points are followed yet. Pin points with ☆ or space and NABE starts recording them by itself.')}</div>`;
      return;
    }
    const n = data.serier.map(s => s.address + '|' + s.objid).join(';');
    if (el.dataset.n !== n) { el.dataset.n = n; rader.clear(); el.innerHTML = data.serier.map(radHtml).join('') + '<div class="bak-hand" aria-hidden="true"><b id="bkTid"></b></div>'; }
    data.serier.forEach((s, i) => oppdaterRad(el.children[i], s));
    // Whole minutes and hours a clock would choose.
    const spenn = data.nu - data.fra, steg = [60, 300, 600, 900, 1800, 3600].find(x => spenn / x <= 6) || 7200, l = [];
    for (let t = Math.ceil(data.fra / steg) * steg; t < data.nu - spenn * .04; t += steg) if (t > data.fra + spenn * .03) l.push(t);
    $('bkAkse').innerHTML = l.map(t => `<span style="left:${((t - data.fra) / spenn * 100).toFixed(2)}%">${esc(kl(t))}</span>`).join('') + `<span class="naa">${T('nå', 'now')}</span>`;
    visTid();
  }

  async function hent() {
    const spurt = minutter, r = await apiSvar('/api/vakt/serier', {minutter}).catch((x) => ({status: 'error', error: x.message}));
    if (spurt !== minutter) return;                    // another span was chosen meanwhile
    data = r.status === 'done' ? r : null;
    // The curves of another span must not stand under this one
    if (!data) { const l = $('bkListe'); if (l) { l.innerHTML = `<p class="op-tekst">${esc(r.error || T('Fikk ikke lest kurvene.', 'Could not read the curves.'))}</p>`; lag.querySelector('.bak-knapper').hidden = lag.querySelector('.bak-fot').hidden = true; } return; }
    // The axis starts where the recording does when that is later than the range
    // asked for, so a few minutes of data fill the chart instead of crowding its edge.
    if (data) {
      const forste = data.serier.filter(s => s.t.length).map(s => s.t[0]);
      data.fra = Math.max(data.nu - minutter * 60, forste.length ? Math.min(...forste) : data.nu - 60);
      if (data.nu - data.fra < 60) data.fra = data.nu - 60;
    }
    tegnRader();
  }

  function tegn() {
    lag.innerHTML = `<div class="gs-modal bak-modal"><div class="gs-head"><span class="gd-tittel">${T('Se bakover', 'Look back')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="bak-topp"><div class="seg" role="radiogroup">${MIN.map(m => `<button type="button" role="radio" aria-checked="${m === minutter}" data-bkmin="${m}">${m < 60 ? `${m} min` : T(`${m / 60} t`, `${m / 60} h`)}</button>`).join('')}</div>
        <span>${T('Festede punkter leses i bakgrunnen, og de siste to timene er alltid her.', 'Pinned points are read in the background, and the last two hours are always here.')}</span></div>
      <div class="bak-kropp"><div id="bkListe" class="bak-liste ny"></div><div class="bak-rad bak-fot"><span></span><div class="bak-akse" id="bkAkse"></div><span></span></div><div id="bkRes"></div></div>
      <div class="bak-knapper"><button type="button" class="btn" data-bk="eksport">${T('Åpne som CSV', 'Open as CSV')}</button>
          <button type="button" class="btn primary" data-bk="pendling">${T('Se etter pendling', 'Look for hunting')}</button></div></div>`;
    hand = null;
  }

  /* One hand over all the rows: where the pointer is, is the time they all show. */
  lag.addEventListener('pointermove', (e) => {
    const g = lag.querySelector('.bak-graf'), inne = g && e.target.closest?.('#bkListe'); if (!g) return;
    const b = g.getBoundingClientRect(), f = (e.clientX - b.left) / b.width, ny = inne && f >= 0 && f <= 1 ? f : null;
    if (ny !== hand) { hand = ny; visTid(); }
  });
  lag.addEventListener('pointerleave', () => { if (hand !== null) { hand = null; visTid(); } });

  lag.addEventListener('click', async (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lag.hidden = true; clearInterval(timer); return; }
    const m = e.target.closest('[data-bkmin]');
    if (m) { minutter = Number(m.dataset.bkmin); lag.querySelectorAll('[data-bkmin]').forEach(x => x.setAttribute('aria-checked', x === m)); hent(); return; }
    const k = e.target.closest('[data-bk]')?.dataset.bk;
    if (k === 'pendling') {
      const r = await api('/api/vakt/pendling', {minutter});
      if (r.status !== 'done') { toast(r.error || T('Fikk ikke analysert', 'Could not analyse'), true); return; }
      $('bkRes').innerHTML = window.nabePendling ? window.nabePendling.pendlingHtml(r).replace(/<div class="op-knapper">.*$/s, '') : '';
    } else if (k === 'eksport') {
      const r = await api('/api/vakt/eksport', {minutter});
      if (r.status !== 'done') { toast(r.error || T('Fikk ikke eksportert', 'Could not export'), true); return; }
      api('/api/vis-fil', {sti: r.fil});
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !lag.hidden) { lag.hidden = true; clearInterval(timer); e.stopPropagation(); }
  }, true);

  let timer = 0;
  window.aapneBakover = async () => {
    try { await api('/api/vakt/sykluser', {}); await api('/api/vakt/virkning', {}); } catch { /* the five-minute round will do */ }
    await sjekk();
    tegn();
    lag.hidden = false;
    await hent();
    clearInterval(timer);
    // New readings come in while it is open.
    timer = setInterval(() => { if (!lag.hidden) hent(); }, 10000);
  };
  window.nabeVakt = {bane, kl, send: () => { sendt = null; return send(); }};       // for the self-test, and for the limits

  // A way in from the watch list itself.
  const verktoy = document.querySelector('.watch-verktoy');
  if (verktoy) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-icon';
    b.id = 'watchBakover';
    b.innerHTML = strek('tilbake');
    b.title = T('Se bakover: de siste to timene', 'Look back: the last two hours');
    b.onclick = () => window.aapneBakover();
    verktoy.prepend(b);
  }
})();

if (document.getElementById('bakoverBtn')) document.getElementById('bakoverBtn').onclick = () => { closeMenus(); window.aapneBakover(); };
