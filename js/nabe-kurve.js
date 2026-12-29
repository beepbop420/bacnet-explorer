/* Utekompenseringskurven: knekkpunktene X1/Y1, X2/Y2 ... tegnet etter gradene sine, bundet sammen med streker, og et blått merke der anlegget er nå.
   Vises i inspektøren når et punkt i kurven er valgt (og i oversikten over regulatoren), og på anleggssiden. Leser bare. */
(function () {
  'use strict';
  /* Navnet deles i «hvilken kurve» og «hva i kurven»: A_320.001_IV001_Utekomp_X1, _rAkt (utregnet settpunkt), _r_X_Akt (styrende ute). */
  const DEL = /^(.*?(?:(?:utekomp|kompkurve|kurve)[a-zæøå]*|rt\d{3}_u|system[._]k))[._ -]+(?:([xy])(\d)|(r?[._ ]?x[._ ]?akt)|(r?akt)|r?min|r?max|offset|offnatt)(?![0-9a-z])/i;

  // Some curves are only X and Y on the sensor they serve: RT400_X1, RT400_Y1_MAX.
  const DELRT = /^(.*?(?<![a-zæøå])rt4\d\d)[._]([xy])(\d)(?:[._](?:max|min))?$/i;

  const SPNAVN = /^(.*?)[._ ](?:akt?[._ ]?w?sp|sp[._ ]?akt|w?sp|settpunkt|setpoint)$/i;

  /* Det brukeren har satt opp selv, husket per regulator (adresse og enhetsnummer) */
  let ver = 0;
  const enhet = (ip) => { const d = (S.devices || []).find((x) => x.address === ip); return `${ip}|${d && d.device_instance != null ? d.device_instance : ''}`; };
  const lagret = (ip) => ((loadPrefs().kurver || {})[enhet(ip)]) || {};
  function lagre(ip, id, cfg) {
    const alle = Object.assign({}, loadPrefs().kurver), mine = Object.assign({}, alle[enhet(ip)]);
    if (cfg) mine[id] = cfg; else delete mine[id];
    alle[enhet(ip)] = mine;
    savePrefs({kurver: alle});
    ver++;
  }

  const punktliste = (par) => par.filter(([x, y]) => x && y && typeof x.value === 'number' && typeof y.value === 'number' && x.value > -100 && y.value > -100) /* ubrukte står på -273 */
    .map(([x, y], n) => ({i: n + 1, x: x.value, y: y.value, objid: y.objid, xid: x.objid})).sort((a, b) => a.x - b.x);

  /* Punktene i samme system som kurven: samme navn til og med systemnummeret (A_360_001), ellers samme nummer */
  const flat = (n) => String(n || '').toLowerCase().replace(/[_\- ]/g, '.');
  function isystem(k, punkter) {
    const m = /^.*?\d{3}[._]\d{3}/.exec(k.navn);
    if (!m) return [];
    const stamme = `${flat(m[0])}.`, nr = flat(m[0]).slice(-7);
    const egne = punkter.filter((q) => flat(q.name).startsWith(stamme));
    return egne.some((q) => !k.ider.includes(q.objid) && !/utekomp/i.test(q.name)) ? egne : punkter.filter((q) => flat(q.name).includes(nr));
  }
  const aktivtSp = (k, punkter) => isystem(k, punkter).find((q) => /[._]AktSpTill$/i.test(q.name || '')) || null;

  /* Hvem får settpunktet sitt fra kurven? Systemskjemaet vet det for turføleren; ellers et settpunkt i samme system med samme navnestamme og samme tall. */
  function autoMaal(k, punkter) {
    const ut = new Set();
    for (const q of punkter) if (/rt4\d\d$/i.test(k.navn) && (q.name || '').toLowerCase() === k.navn.toLowerCase()) ut.add(q.objid);
    if (!k.akt) return ut;
    if (window.nabeSkjema) {
      try {
        for (const sys of window.nabeSkjema.byggSystemer(punkter)) {
          for (const c of sys.komp) if (c.pkt.sp && c.pkt.sp.objid === k.akt.objid && c.pkt.pv) ut.add(c.pkt.pv.objid);
        }
      } catch { /* skjemaet er en hjelp, ikke et krav */ }
    }
    /* Turføleren i en kurs og tilluftsføleren i et aggregat, etter navn og beskrivelse, og aggregatets aktive tilluftssettpunkt */
    for (const q of isystem(k, punkter)) {
      const d = q.description || '';
      if (/^analog/.test(q.type) && /(^|[._\- ])RT4\d/i.test(q.name || '') && /tilluft|\btur\b|supply|flow temp/i.test(d) && !/retur|return|inntak|etter/i.test(d)) ut.add(q.objid);
    }
    if (k.aktivt) ut.add(k.aktivt.objid);
    const v = tallAv(k.akt);
    if (v === null) return ut;
    const nr = /\d{3}[._]\d{3}/.exec(k.navn);
    for (const q of punkter) {
      const m = SPNAVN.exec(q.name || '');
      if (!m || k.ider.includes(q.objid) || (nr && !flat(q.name).includes(flat(nr[0]))) || typeof q.value !== 'number' || Math.abs(q.value - v) > 0.05) continue;
      const stamme = m[1].toLowerCase();
      ut.add(q.objid);
      const foler = punkter.find((x) => [stamme, `${stamme}_pv`, `${stamme}_mv`].includes((x.name || '').toLowerCase()));
      if (foler) ut.add(foler.objid);
    }
    return ut;
  }

  function les(punkter, ip) {
    const ut = new Map();
    for (const p of punkter || []) {
      const m = DEL.exec(p.name || '') || DELRT.exec(p.name || '');
      if (!m) continue;
      const n = m[1].toLowerCase();
      if (!ut.has(n)) ut.set(n, {nokkel: n, navn: m[1], x: {}, y: {}, ute: null, akt: null, ider: []});
      const k = ut.get(n);
      k.ider.push(p.objid);
      if (m[2]) k[m[2].toLowerCase()][m[3]] = p;
      else if (m[4]) k.ute = p;
      else if (m[5]) k.akt = p;
    }
    for (const k of ut.values()) k.par = Object.keys(k.x).filter((i) => k.y[i]).sort((a, b) => a - b).map((i) => [k.x[i], k.y[i]]);
    const egne = Object.entries(lagret(ip));
    if (egne.length) {
      const id = new Map((punkter || []).map((p) => [p.objid, p]));
      for (const [nokkel, c] of egne) {
        const par = c.par.map(([x, y]) => [id.get(x), id.get(y)]).filter(([x, y]) => x && y);
        const andre = [id.get(c.ute), id.get(c.sp)].filter(Boolean);
        ut.set(nokkel, {nokkel, navn: c.navn, par, ute: id.get(c.ute) || null, akt: id.get(c.sp) || null, egen: true, vis: c.vis,
          ider: par.flat().concat(andre).map((p) => p.objid)});
      }
    }
    for (const k of ut.values()) { k.punkter = punktliste(k.par); k.aktivt = aktivtSp(k, punkter || []); }
    return [...ut.values()].filter((k) => k.punkter.length >= 2);
  }

  function paaKurven(l, x) {
    if (x <= l[0].x) return l[0].y;
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1], b = l[i];
      if (x <= b.x) return b.x === a.x ? b.y : a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
    }
    return l[l.length - 1].y;
  }

  const tallAv = (p) => (p && typeof p.value === 'number' ? p.value : null);
  const grader = (v) => visTall(v, 1);

  /* Runde steg på aksen: 1, 2, 5, 10, 20 ... så det blir høyst `flest` mellomrom */
  function skala(min, max, flest) {
    let steg = 1;
    for (let tier = 1; ; tier *= 10) {
      const s = [1, 2, 5].map((f) => f * tier).find((f) => (max - min) / f <= flest);
      if (s) { steg = s; break; }
    }
    const lo = Math.floor(min / steg) * steg, hi = Math.max(Math.ceil(max / steg) * steg, lo + steg);
    const merker = [];
    for (let v = lo; v <= hi + steg / 2; v += steg) merker.push(v);
    return {lo, hi, merker};
  }

  function tegn(k, ip, valgt) {
    const l = k.punkter;
    let ute = tallAv(k.ute);
    if (ute === null && window.nabeModerne) ute = window.nabeModerne.utetemp(ip, new Set(k.par.flat().filter(Boolean).map((p) => p.objid)));
    const lest = tallAv(k.akt), sp = lest !== null ? lest : (ute === null ? null : paaKurven(l, ute));
    const xs = l.map((p) => p.x).concat(ute === null ? [] : [ute]), ys = l.map((p) => p.y).concat(sp === null ? [] : [sp]);
    const X = skala(Math.min(...xs), Math.max(...xs), 7), Y = skala(Math.min(...ys), Math.max(...ys), 5);
    const V = 34, H = 292, O = 8, N = 168;
    const px = (v) => +(V + (v - X.lo) / (X.hi - X.lo) * (H - V)).toFixed(1), py = (v) => +(N - (v - Y.lo) / (Y.hi - Y.lo) * (N - O)).toFixed(1);
    const rute = X.merker.map((v) => `<line x1="${px(v)}" x2="${px(v)}" y1="${O}" y2="${N}"/>`).join('')
      + Y.merker.map((v) => `<line x1="${V}" x2="${H}" y1="${py(v)}" y2="${py(v)}"/>`).join('');
    const merker = X.merker.map((v) => `<text x="${px(v)}" y="${N + 12}" text-anchor="middle">${v}</text>`).join('')
      + Y.merker.map((v) => `<text x="${V - 5}" y="${py(v) + 3}" text-anchor="end">${v}</text>`).join('');
    const prikker = l.map((p) => {
      const tekst = `X${p.i} ${grader(p.x)} °C, Y${p.i} ${grader(p.y)} °C`;
      return `<g class="ku-pkt${valgt === p.objid || valgt === p.xid ? ' valgt' : ''}" data-kupkt="${esc(p.objid)}"><title>${esc(tekst)}</title>`
        + `<circle class="ku-treff" cx="${px(p.x)}" cy="${py(p.y)}" r="10"/><circle class="ku-prikk" cx="${px(p.x)}" cy="${py(p.y)}" r="3"/></g>`;
    }).join('');
    let na = '';
    if (ute !== null && sp !== null) {
      const x = px(ute), y = py(sp);
      na = `<path class="ku-ned" d="M${x} ${N}V${y}H${V}"/><path class="ku-na" d="M${x} ${y - 7}L${x + 4.5} ${y}L${x} ${y + 7}L${x - 4.5} ${y}Z"/>`;
    }
    const spTekst = sp === null ? T('Aktuelt SP ukjent', 'Current SP unknown') : `${lest !== null ? T('Aktuelt SP', 'Current SP') : T('Kurven gir', 'The curve gives')} ${grader(sp)} °C`;
    const uteTekst = ute === null ? T('Utetemperaturen er ikke funnet', 'Outdoor temperature not found') : `${T('Styrende utetemperatur', 'Controlling outdoor temperature')} ${grader(ute)} °C`;
    /* Står aggregatet i en annen modus, kommer det aktive settpunktet et annet sted fra. Da skal kurven ikke late som. */
    const aktivt = tallAv(k.aktivt), annet = aktivt !== null && sp !== null && Math.abs(aktivt - sp) > 0.2
      ? `<span class="ku-annet">${T('Aktivt settpunkt er', 'The active setpoint is')} ${grader(aktivt)} °C, ${T('ikke fra kurven nå', 'not from the curve now')}</span>` : '';
    const punktliste = l.map((p) => `${grader(p.x)}: ${grader(p.y)}`).join(', ');
    return `<div class="ku-tall"><b>${esc(spTekst)}</b><span>${esc(uteTekst)}</span>${annet}</div>`
      + `<svg viewBox="0 0 300 196" role="img" aria-label="${esc(`${k.navn}. ${spTekst}. ${uteTekst}. ${T('Punkter ute og settpunkt', 'Points outdoor and setpoint')} ${punktliste}`)}">`
      + `<g class="ku-rute">${rute}</g><path class="ku-akse" d="M${V} ${O}V${N}H${H}"/><g class="ku-merke">${merker}`
      + `<text x="${(V + H) / 2}" y="193" text-anchor="middle">${T('Utetemperatur °C', 'Outdoor temperature °C')}</text>`
      + `<text transform="translate(9 ${(O + N) / 2}) rotate(-90)" text-anchor="middle">${T('Settpunkt °C', 'Setpoint °C')}</text></g>`
      + `<path class="ku-linje" d="${l.map((p, i) => `${i ? 'L' : 'M'}${px(p.x)} ${py(p.y)}`).join('')}"/>${na}${prikker}</svg>`;
  }

  /* Leses for hver rad i tabellen, så svaret gjenbrukes i et par sekunder */
  let husk = null;
  function kurver(punkter, ip) {
    const na = Date.now();
    if (!husk || husk.punkter !== punkter || husk.n !== punkter.length || husk.ver !== ver || husk.ip !== ip || na - husk.t > 2000) {
      const liste = les(punkter, ip);
      for (const k of liste) k.maal = k.vis ? new Set(k.vis) : autoMaal(k, punkter);
      husk = {punkter, n: punkter.length, ver, ip, t: na, liste, maal: new Set(liste.flatMap((k) => [...k.maal]))};
    }
    return husk;
  }
  function merke(p) {
    if (!S.activeDev || !kurver(S.points, S.activeDev.address).maal.has(p.objid)) return '';
    return ` <span class="ku-tagg" title="${T('Settpunktet kommer fra utekompensering', 'The setpoint comes from weather compensation')}">utekomp</span>`;
  }

  const boks = (k, ip, valgt, tittel) => `<div class="ku" data-ip="${esc(ip)}" data-ku="${esc(k.nokkel)}">`
    + `${tittel ? `<h4>${esc(k.navn)}</h4>` : ''}<div class="ku-inn">${tegn(k, ip, valgt)}</div></div>`;

  /* Inspektøren: kurven det valgte punktet hører til, eller henter settpunktet sitt fra. Ellers bare knappen for å sette den opp. */
  const seksjon = (innhold) => `<div class="sect ku-sect"><div class="sect-head">${T('Utekompensering', 'Weather compensation')}</div><div class="sect-body">${innhold}</div></div>`;
  /* Hva er dette punktet i kurven, og hvor brukes den? */
  function rolle(k, p) {
    for (let n = 0; n < k.par.length; n++) {
      const [x, y] = k.par[n];
      if (x === p || x.objid === p.objid) return `X${n + 1}: ${T('utetemperatur for punkt', 'outdoor temperature of point')} ${n + 1}`;
      if (y === p || y.objid === p.objid) return `Y${n + 1}: ${T('settpunkt for punkt', 'setpoint of point')} ${n + 1}`;
    }
    if (k.akt && k.akt.objid === p.objid) return T('utregnet settpunkt', 'calculated setpoint');
    if (k.ute && k.ute.objid === p.objid) return T('styrende utetemperatur', 'controlling outdoor temperature');
    return T('innstilling i kurven', 'a setting of the curve');
  }
  const kortNavn = (q) => (typeof shortName === 'function' && shortName(q)) || q.name || q.objid;
  const gaaTil = (q, merkelapp) => `<button type="button" class="ku-gaa" data-kugaa="${esc(q.objid)}" title="${esc(`${q.name || q.objid}${q.description ? `, ${q.description}` : ''}`)}">${esc(merkelapp || kortNavn(q))}</button>`;
  function hva(k, p) {
    const brukere = [...k.maal].filter((o) => o !== p.objid).map((o) => S.pointIndex.get(o)).filter(Boolean);
    let ut = '';
    if (k.ider.includes(p.objid)) ut += `<p class="ku-fra"><b>${esc(rolle(k, p))}</b><br>${esc(k.navn)}</p>`;
    else ut += `<p class="ku-fra">${T('Settpunktet her kommer fra utekompenseringen.', 'The setpoint here comes from weather compensation.')}<br>${esc(k.navn)}</p>`;
    const knapper = brukere.map((q) => gaaTil(q))
      .concat(k.akt && k.akt.objid !== p.objid ? [gaaTil(k.akt, T('Utregnet settpunkt', 'Calculated setpoint'))] : []);
    return ut + (knapper.length ? `<div class="ku-gaalinje"><span>${T('Gå til', 'Go to')}</span>${knapper.join('')}</div>` : '');
  }

  function forPunkt(p) {
    if (!S.activeDev || !p) return '';
    const ip = S.activeDev.address, treff = kurver(S.points, ip).liste.filter((k) => k.ider.includes(p.objid) || k.maal.has(p.objid));
    if (!treff.length) return '';
    return seksjon(treff.slice(0, 2).map((k) => hva(k, p) + boks(k, ip, p.objid) + `<button type="button" class="ku-knapp" data-kuoppsett="${esc(k.nokkel)}">${T('Velg punkter', 'Choose points')}</button>`).join(''));
  }
  /* Om et punkt skal ha kurve er som regel bestemt i programmet, så valget om å sette den opp selv ligger nederst og stille. */
  function nederst(p) {
    if (!S.activeDev || !p || p.klemme || !/^analog/.test(p.type)) return '';
    // A curve is made of temperatures, and nobody makes one of a meter or of a number that has no name yet.
    if (p.mbus || (p.unit_symbol && !/^(°C|°F|K)$/.test(p.unit_symbol)) || (window.nabeRegister && (window.nabeRegister.raa(p) || window.nabeRegister.raaKnx(p)))) return '';
    const k = kurver(S.points, S.activeDev.address);
    if (k.liste.some((x) => x.ider.includes(p.objid) || x.maal.has(p.objid))) return '';
    return `<div class="sect ku-sect ku-stille"><button type="button" class="ku-knapp" data-kuoppsett="">${T('Sett opp utekompensering', 'Set up weather compensation')}</button></div>`;
  }
  /* Fra punktets handlingsmeny: rediger kurven punktet hører til, ellers en ny */
  function oppsett(p) {
    if (!S.activeDev) return;
    const k = kurver(S.points, S.activeDev.address).liste.find((x) => x.ider.includes(p.objid) || x.maal.has(p.objid));
    aapne(k ? k.nokkel : '', p);
  }

  /* Anleggssiden: kurvene som hører til ett system, funnet på systemnummeret i navnet */
  function forSystem(ip, passer) {
    return les(S.cache[ip] || [], ip).filter((k) => passer(k.navn) || k.par.some(([x]) => passer(x.name || ''))).slice(0, 3).map((k) => boks(k, ip, null, true)).join('');
  }

  function friskOpp() {
    for (const el of document.querySelectorAll('#inspector .ku')) {
      if (!S.activeDev || el.dataset.ip !== S.activeDev.address) continue;
      const k = les(S.points, el.dataset.ip).find((x) => x.nokkel === el.dataset.ku);
      if (!k) continue;
      const html = tegn(k, el.dataset.ip, S.selected);
      const inn = el.querySelector('.ku-inn');
      if (inn && el._html !== html) { el._html = html; inn.innerHTML = html; }
    }
  }

  /* Uten valgt punkt: kurvene i regulatoren, under sammendraget */
  etter('renderInspector', () => {
    if (S.selected || !S.activeDev) return;
    const el = $('inspector'), alle = les(S.points, S.activeDev.address).slice(0, 4);
    if (!el || !alle.length || el.querySelector('.ku-sect')) return;
    el.insertAdjacentHTML('beforeend', seksjon(alle.map((k) => boks(k, S.activeDev.address, null, true)).join('')));
  });
  etter('updateInspectorLive', friskOpp);
  /* Kurven skal stå riktig selv om punktene i den ikke er synlige i tabellen: les dem med i samme runde */
  etter('pollTargets', (mal) => {
    if (!S.activeDev || !document.querySelector('#inspector .ku')) return;
    const ip = S.activeDev.address, liste = mal[ip] = mal[ip] || [];
    for (const k of les(S.points, ip)) for (const id of k.ider) if (!liste.includes(id)) liste.push(id);
  });
  document.addEventListener('click', (e) => {
    const g = e.target.closest && e.target.closest('#inspector [data-kupkt]');
    if (g && S.activeDev && g.closest('.ku').dataset.ip === S.activeDev.address) selectPoint(g.dataset.kupkt);
  });

  /* ------------------------------------------------------------------ eget oppsett */
  const lag = document.createElement('div');
  lag.id = 'kurveOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);
  let ark = null; // det som redigeres: {ip, id, lagretFra, rader: [[navnX, navnY]], ute, sp, vis: [navn], autoVis}

  const navnAv = (p) => (p ? p.name || p.objid : '');
  const finn = (navn) => S.points.find((p) => navnAv(p) === navn) || null;

  function aapne(id, p) {
    if (!S.activeDev) return;
    const ip = S.activeDev.address, k = kurver(S.points, ip).liste.find((x) => x.nokkel === id);
    const vis = k ? [...k.maal].map((o) => navnAv(S.points.find((x) => x.objid === o))).filter(Boolean) : (p ? [navnAv(p)] : []);
    ark = {ip, id: k ? k.nokkel : `egen:${Date.now()}`, egen: !!(k && k.egen), navn: k ? k.navn : '', vis, autoVis: k && !k.vis ? vis.join('\n') : null,
      rader: k ? k.par.map(([x, y]) => [navnAv(x), navnAv(y)]) : [['', ''], ['', '']], ute: k ? navnAv(k.ute) : '', sp: k ? navnAv(k.akt) : ''};
    const tall = S.points.filter((q) => typeof q.value === 'number' && /^analog/.test(q.type));
    const felt = (merkelapp, attr, verdi) => `<label class="ku-felt"><span>${merkelapp}</span><input class="field" list="kuPunkter" ${attr} value="${esc(verdi)}" autocomplete="off" spellcheck="false"></label>`;
    ark.felt = felt;
    lag.innerHTML = `<div class="gs-modal sp-modal ku-modal"><div class="gs-head"><span class="gd-tittel">${T('Utekompensering', 'Weather compensation')}</span>
      <button class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="sp-kropp"><datalist id="kuPunkter">${tall.map((q) => `<option value="${esc(navnAv(q))}">`).join('')}</datalist>
        <div class="sp-meta">${T('Velg punktene for utetemperatur og settpunkt. Følger navnene en nummerserie, fylles resten ut av seg selv.', 'Choose the points for outdoor temperature and setpoint. If the names are numbered, the rest is filled in.')}</div>
        <div class="ku-to"><div class="ku-valg"><div class="ku-rader"></div>
          <button type="button" class="ku-knapp" data-ku="flere">${T('Legg til punkt', 'Add point')}</button>
          ${felt(T('Utregnet settpunkt', 'Calculated setpoint'), 'data-en="sp"', ark.sp)}
          ${felt(T('Styrende utetemperatur', 'Controlling outdoor temperature'), 'data-en="ute"', ark.ute)}
          ${felt(T('Vis også på', 'Also show on'), 'data-en="vis"', '')}<div class="ku-brikker"></div></div>
        <div class="ku ku-prove"><div class="ku-inn"></div></div></div>
        <div class="op-knapper"><button type="button" class="btn primary" data-ku="lagre">${T('Lagre', 'Save')}</button>
          ${ark.egen ? `<button type="button" class="btn" data-ku="auto">${T('Fjern mitt oppsett', 'Remove my setup')}</button>` : ''}<span class="sp-meta ku-svar" role="status"></span></div></div></div>`;
    tegnRader(); tegnBrikker(); prove();
    lag.hidden = false;
  }
  function tegnRader() {
    lag.querySelector('.ku-rader').innerHTML = ark.rader.map(([x, y], n) => `<div class="ku-rad">${ark.felt(`X${n + 1}, ${T('ute', 'outdoor')}`, `data-rad="${n}" data-akse="0"`, x)}
      ${ark.felt(`Y${n + 1}, ${T('settpunkt', 'setpoint')}`, `data-rad="${n}" data-akse="1"`, y)}
      <button type="button" class="ku-bort" data-bort="${n}" aria-label="${T('Fjern punkt', 'Remove point')} ${n + 1}">✕</button></div>`).join('');
  }
  function tegnBrikker() {
    lag.querySelector('.ku-brikker').innerHTML = ark.vis.map((n, i) => `<span class="ku-brikke">${esc(n)}<button type="button" data-fjernvis="${i}" aria-label="${T('Fjern', 'Remove')} ${esc(n)}">✕</button></span>`).join('');
  }
  const somKurve = () => {
    const par = ark.rader.map(([x, y]) => [finn(x), finn(y)]);
    return {nokkel: ark.id, navn: ark.navn || T('Egen kurve', 'Own curve'), punkter: punktliste(par), ute: finn(ark.ute), akt: finn(ark.sp), par};
  };
  function prove() {
    const k = somKurve();
    lag.querySelector('.ku-prove .ku-inn').innerHTML = k.punkter.length >= 2 ? tegn(k, ark.ip, null) : `<div class="fo-tom">${T('Kurven vises når to punkter er valgt.', 'The curve shows once two points are chosen.')}</div>`;
  }
  /* Valgte du første X og Y, leter vi etter 2, 3, 4 ... etter samme mønster: siste tall i navnet byttes ut */
  function fyllUt() {
    const [x, y] = ark.rader[0];
    if (!finn(x) || !finn(y) || ark.rader.slice(1).some(([a, b]) => a || b)) return;
    const neste = (navn, i) => navn.replace(/(\d+)(?!.*\d)/, String(i));
    const flere = [];
    for (let i = 2; i <= 12; i++) {
      const a = neste(x, i), b = neste(y, i);
      if (a === x || b === y || !finn(a) || !finn(b)) break;
      flere.push([a, b]);
    }
    if (flere.length) { ark.rader = [[x, y], ...flere]; tegnRader(); }
  }
  lag.addEventListener('change', (e) => {
    const i = e.target;
    if (!ark || !i.matches('input')) return;
    if (i.dataset.rad !== undefined) { ark.rader[+i.dataset.rad][+i.dataset.akse] = i.value.trim(); if (+i.dataset.rad === 0) fyllUt(); }
    else if (i.dataset.en === 'vis') { const n = i.value.trim(); if (finn(n) && !ark.vis.includes(n)) { ark.vis.push(n); tegnBrikker(); i.value = ''; } }
    else ark[i.dataset.en] = i.value.trim();
    prove();
  });
  lag.addEventListener('click', (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) { lag.hidden = true; return; }
    const b = e.target.closest('button');
    if (!b || !ark) return;
    if (b.dataset.bort !== undefined) { ark.rader.splice(+b.dataset.bort, 1); tegnRader(); prove(); }
    else if (b.dataset.fjernvis !== undefined) { ark.vis.splice(+b.dataset.fjernvis, 1); tegnBrikker(); }
    else if (b.dataset.ku === 'flere') { ark.rader.push(['', '']); tegnRader(); }
    else if (b.dataset.ku === 'auto') { lagre(ark.ip, ark.id, null); ferdig(); }
    else if (b.dataset.ku === 'lagre') {
      const k = somKurve(), ok = k.par.filter(([x, y]) => x && y);
      if (ok.length < 2) { lag.querySelector('.ku-svar').textContent = T('Velg minst to punkter med både X og Y.', 'Choose at least two points with both X and Y.'); return; }
      const cfg = {navn: k.navn, par: ok.map(([x, y]) => [x.objid, y.objid]), ute: k.ute ? k.ute.objid : null, sp: k.akt ? k.akt.objid : null};
      if (ark.vis.join('\n') !== ark.autoVis) cfg.vis = ark.vis.map(finn).filter(Boolean).map((p) => p.objid);
      lagre(ark.ip, ark.id, cfg);
      ferdig();
    }
  });
  function ferdig() { lag.hidden = true; renderPoints(); renderInspector(); }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-kuoppsett]');
    if (b) aapne(b.dataset.kuoppsett, S.pointIndex.get(S.selected));
  });

  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-kugaa]');
    if (b) selectPoint(b.dataset.kugaa);
  });

  window.nabeKurve = {les, tegn, forPunkt, nederst, oppsett, forSystem, merke, aapne};
})();
