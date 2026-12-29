/* NABE - what stands on the rail.

   A bus coupler has no system and no rooms. It has terminals, side by side in the order somebody clicked them on, and each of them has a few
   channels with a wire in. That is how it looks in the cabinet, and that is how it is drawn: the coupler first, then the terminals, and on
   every channel what is on it now. A contact is a contact that opens and closes, a signal has its level, and a channel with nothing in it says
   so and keeps quiet.

   It is made from the points alone. `klemme` on a point is which terminal, which channel, what is printed on the terminal and where the scale of
   the signal ends. So it is the same drawing whether they were read now, in the background or on a visit last spring. */
'use strict';

(function klemmer() {
  const har = (pts) => !!pts && pts.some((p) => p.klemme);
  const SLAG = {'analog-input': 'ai', 'analog-output': 'ao', 'binary-input': 'di', 'binary-output': 'do'};
  const GITT = /^(AI|AO|DI|DO|X)\d+\.[IO]?\d+$/;                  // the names NABE gives. Anything else is what somebody has called it.

  /* The terminals in their order. One that is missing between two others is on the rail all the same: nothing could be read of it. */
  function rekke(pts, antall = 0) {
    const l = new Map();
    for (const p of pts || []) {
      if (!p.klemme) continue; const [nr, , navn] = p.klemme, k = l.get(nr) || {nr, navn: '', kan: []};
      k.navn = k.navn || navn || ''; k.kan.push(p); l.set(nr, k);
    }
    const siste = Math.max(antall || 0, 0, ...l.keys());
    return Array.from({length: siste}, (_, i) => {
      const k = l.get(i + 1) || {nr: i + 1, navn: '', kan: []}, s = new Set(k.kan.map((p) => SLAG[p.type] || 'x'));
      k.slag = s.size === 1 ? [...s][0] : s.has('di') && s.has('do') ? 'dio' : 'x';
      k.kan.sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.klemme[1] - b.klemme[1])); return k;
    });
  }
  const antall = (k, t) => k.kan.filter((p) => p.type === t).length;
  // Which digital terminal it is, the coupler does not say. How many channels it has, it does.
  const hva = (k) => (k.kan.length && window.nabeTolk.klemmeNavn(k.kan)) || T('ukjent', 'unknown');
  const paa = (p) => p.value === 'active' || p.value === true;
  const ord = (p) => window.nabeTolk.kanalOrd(p);
  const feil = (p) => hasFlag(p, 'fault');
  const tall = (p) => (p.unit_symbol ? visTall(p.value, 1) : visTall(p.value));
  const nivaa = (p) => { const e = p.klemme[3]; return e && typeof p.value === 'number' ? Math.max(0, Math.min(1, p.value / e)) : null; };
  const eget = (p) => (GITT.test(p.name || '') ? (p.til ? p.til.n : '') : p.name || '');

  function kanal(p) {
    const nr = p.klemme[1], navn = eget(p), dig = /^binary/.test(p.type), o = dig ? '' : ord(p), n = nivaa(p), tekst = dig ? (p.unread ? '' : paa(p) ? T('på', 'on') : T('av', 'off')) : o || (typeof p.value === 'number' ? `${tall(p)} ${p.unit_symbol || ''}`.trim() : '');
    return `<button type="button" class="kl-kanal${dig ? ' dig' : ''}${dig && paa(p) ? ' paa' : ''}${o ? ' tom' : ''}${feil(p) ? ' feil' : ''}${navn ? ' navn' : ''}" data-o="${esc(p.objid)}" title="${esc([navn ? `${navn}, ` : '', p.description || p.name].join(''))}" aria-label="${esc(`${navn || p.name}, ${tekst || T('ikke lest', 'not read')}`)}"><i>${nr}</i>`
      + (dig ? '<svg viewBox="0 0 38 16" aria-hidden="true"><path d="M1 11h9M28 11h9"/><path class="arm" d="M10 11h18"/></svg>'
        : o ? `<em>${esc(o)}</em>` : typeof p.value === 'number' ? `<b>${esc(tall(p))}<small>${esc(p.unit_symbol || '')}</small></b>` : '<em>–</em>')
      + (n === null ? '' : `<s style="--n:${n.toFixed(3)}"></s>`) + (navn ? `<span>${esc(navn)}</span>` : '') + '</button>';
  }
  // Another bus on the terminal (DALI, M-Bus, a serial port): what goes through it is words, and they say nothing one by one. Which bus it is, does.
  const buss = (k) => { const b = /^(.+?), (?=[KE][A-Z]\d{4}|750-)/.exec((k.kan[0] || {}).description || ''), inn = antall(k, 'analog-input'), n = k.kan.length - inn; return `<div class="kl-buss">${b ? `<b>${esc(b[1])}</b>` : ''}<em>${T(`${inn} ord inn`, `${inn} words in`)}<br>${T(`${n} ord ut`, `${n} words out`)}</em></div>`; };
  const klemme = (k, i) => `<section class="kl-m kl-${k.slag}" style="--i:${Math.min(i + 1, 24)}" aria-label="${esc(T(`Klemme ${k.nr}, ${hva(k)}`, `Terminal ${k.nr}, ${hva(k)}`))}"><div class="kl-kropp"><header><b>${esc(hva(k))}</b><small title="${esc(T('Plassen på skinna, regnet fra kobleren', 'The place on the rail, counted from the coupler'))}">${k.nr}</small></header>${k.kan.some((p) => /^X\d/.test(p.name)) ? buss(k) : k.kan.map(kanal).join('')}</div></section>`;
  /* The coupler itself, with its network sockets: one or two, as on the thing itself. */
  function kobler(d, pts) {
    const wd = pts.find((p) => p.name === 'Status.WD'), modell = d.model_name || d.object_name || '', fw = ((S.identity || {})[d.address] || {})['firmware-revision'] || '', lev = d.vendor_name || '', to = /^(BK9100|BK9053|BK9103|BC91|EK|750)/.test(modell);
    const av = wd && wd.value === 0;
    return `<section class="kl-m kl-kobler" style="--i:0" aria-label="${esc(T('Kobleren', 'The coupler'))}"><div class="kl-kropp"><header>${lev && typeof levLogo === 'function' ? `<span class="kl-lev">${levLogo(lev)}</span>` : ''}<b>${esc(modell)}</b>${fw ? `<small title="${esc(T('Programvaren i kobleren', 'The firmware of the coupler'))}">${esc(fw)}</small>` : ''}</header>
      <svg class="kl-porter" viewBox="0 0 ${to ? 64 : 30} 26" aria-hidden="true">${(to ? [0, 34] : [0]).map((x) => `<path d="M${x + 1.5} 3a2 2 0 0 1 2-2h23a2 2 0 0 1 2 2v20a2 2 0 0 1-2 2h-23a2 2 0 0 1-2-2z"/><path d="M${x + 7} 19v-9h4V6h8v4h4v9z"/>`).join('')}</svg>
      ${wd && typeof wd.value === 'number' ? `<button type="button" class="kl-vakt${av ? ' feil' : ''}" data-o="${esc(wd.objid)}" title="${esc(av ? T('Utgangene blir stående som de er hvis PLS-en forsvinner', 'The outputs stay as they are if the controller disappears') : wd.description || '')}"><i>${T('Vakthund', 'Watchdog')}</i><b>${av ? T('av', 'off') : `${esc(visTall(wd.value))}<small>s</small>`}</b></button>` : ''}</div></section>`;
  }
  // What is wrong stands over the rail in words, as it does over every drawing: what the coupler says of itself, and the sensors that are gone.
  function galt(pts) { return pts.filter((p) => (p.varsel && window.nabeTolk.alarmstand(p) === true) || (p.klemme && feil(p))); }
  const GALT = {'no-sensor': [': føleren er borte', ': the sensor is gone'], 'register-access': [' står i registermodus og gir ingen måling', ' is in register mode and gives no reading']};
  function sier(p) {
    if (!p.klemme) return window.nabeTolk.alarmNavn(p);
    const e = eget(p), hvem = e ? `${e}, ${T(`klemme ${p.klemme[0]} kanal ${p.klemme[1]}`, `terminal ${p.klemme[0]} channel ${p.klemme[1]}`)}` : T(`Klemme ${p.klemme[0]}, kanal ${p.klemme[1]}`, `Terminal ${p.klemme[0]}, channel ${p.klemme[1]}`), g = GALT[p.reliability];
    return [hvem + (g ? g[T(0, 1)] : `: ${ord(p) || T('melder feil', 'reports a fault')}`), window.nabeTolk.varSist(p)].filter(Boolean).join(', ');
  }
  // The same where there is little room: what is wrong first, for that is what must not be cut off
  const kort = (p) => { const o = ord(p) || T('melder feil', 'reports a fault'), e = eget(p); return e ? `${e}: ${o}` : `${o}, ${T(`klemme ${p.klemme[0]} kanal ${p.klemme[1]}`, `terminal ${p.klemme[0]} channel ${p.klemme[1]}`)}`; };
  function html(d, pts, n) {
    const l = rekke(pts, n), g = galt(pts);
    return `<div class="sk-alarmer"${g.length ? '' : ' hidden'}>${g.slice(0, 8).map((p) => `<button type="button" data-o="${esc(p.objid)}" title="${esc(p.name || '')}"><i class="bjelle" aria-hidden="true"></i><b>${esc(sier(p))}</b></button>`).join('')}${g.length > 8 ? `<span>${T(`og ${g.length - 8} til`, `and ${g.length - 8} more`)}</span>` : ''}</div>
      <div class="kl-skap"><div class="kl-rekke">${kobler(d, pts)}${l.map(klemme).join('')}</div></div>
      <div class="sk-under-tegning"><div class="sk-fot">${T('Klemmene står i den rekkefølgen kobleren melder dem. Mating, avstand og endeklemme melder seg ikke, og er ikke med.', 'The terminals stand in the order the coupler reports them. Power feeds, spacers and the end terminal do not report themselves, and are left out.')}${pts.some((p) => p.til) ? ` ${T('Navnene på kanalene er funnet: de har samme tall samtidig som punktene i regulatoren.', 'The names on the channels have been found: they have the same numbers at the same time as the points in the controller.')}` : ''}</div></div>`;
  }

  /* The same rail small, for the front page: which coupler it is can be seen by its shape. A mark for every channel, and it is strong where
     something is on: a sensor that reads, a contact that is closed. */
  function mini(pts) {
    const l = rekke(pts).slice(0, 40), H = 46, B = 11, kropp = [`M1.5 5a3 3 0 0 1 3-3h17a3 3 0 0 1 3 3v${H - 10}a3 3 0 0 1-3 3h-17a3 3 0 0 1-3-3zM6 ${H - 9}v-8h14v8z`], svak = [], sterk = [];
    l.forEach((k, i) => {
      const x = 27 + i * (B + 2); kropp.push(`M${x} 4a2 2 0 0 1 2-2h${B - 4}a2 2 0 0 1 2 2v${H - 8}a2 2 0 0 1-2 2h-${B - 4}a2 2 0 0 1-2-2z`);
      const steg = Math.min(4.6, (H - 12) / Math.max(1, k.kan.length)); k.kan.slice(0, 16).forEach((p, j) => ((/^binary/.test(p.type) ? paa(p) : typeof p.value === 'number') ? sterk : svak).push(`M${x + 3} ${(7 + j * steg).toFixed(1)}h${B - 6}`));
    });
    const b = 27 + l.length * (B + 2);
    return `<svg class="kl-mini" viewBox="0 0 ${b} ${H}" style="--b:${b}px" aria-hidden="true"><path class="skinne" d="M0 ${H / 2 - 5}H${b}M0 ${H / 2 + 5}H${b}"/><path class="kropp" d="${kropp.join('')}"/><path class="svak" d="${svak.join('')}"/><path class="sterk" d="${sterk.join('')}"/></svg>`;
  }
  /* What there is to say of a coupler in one line. */
  function linje(pts) {
    if (!har(pts)) {
      const n = (re) => pts.filter((p) => re.test(p.name || '')).length, l = [[n(/^(AI|IW)\d+$/), T('analoge inn', 'analog in')], [n(/^(AO|QW)\d+$/), T('analoge ut', 'analog out')], [n(/^DI\d+$/), T('digitale inn', 'digital in')], [n(/^DO\d+$/), T('digitale ut', 'digital out')]].filter(([a]) => a).map(([a, o]) => `${a} ${o}`);
      return [l.join(', '), T('Kobleren svarte ikke på hvilke klemmer den har.', 'The coupler did not say which terminals it has.')].filter(Boolean).join('. ');
    }
    const l = rekke(pts), f = pts.filter((p) => p.klemme && p.type === 'analog-input' && p.unit_symbol === '°C'), inne = f.filter((p) => typeof p.value === 'number').length;
    // Which part of the plant it is, when that has been found out
    const sys = [...new Set(pts.filter((p) => p.til).map((p) => String(p.til.n).split(' ')[0]).filter((s) => /\d/.test(s)))].sort((a, b) => NORSK.compare(a, b)), hvem = sys.length > 3 ? T(`${sys.length} systemer`, `${sys.length} systems`) : sys.join(', ');
    return [hvem, `${l.length} ${l.length === 1 ? T('klemme', 'terminal') : T('klemmer', 'terminals')}`, f.length ? T(`${inne} av ${f.length} følere i bruk`, `${inne} of ${f.length} sensors in use`) : ''].filter(Boolean).join(', ');
  }
  // A coupler has a watchdog, and nothing else that NABE reads has a point of that name.
  const er = (pts) => har(pts) || (!!pts && pts.some((p) => p.modbus && (p.name === 'Status.WD' || p.name === 'Status.KB')));
  window.nabeKlemmer = {har, er, rekke, html, mini, linje, galt, sier, kort};
})();

/* ------------------------------------------------------------------ which sensor it is
   The coupler knows where a wire sits, and not what is at the other end of it. The controller knows what it is called, and not where it
   sits. Both of them read it, so at any moment both have the same number. One number alike is chance: a building is full of rooms at 21.5,
   and a coupler with thirty sensors finds three alike in some system or other every time. So it is asked how many there would be by
   chance, in this building and for this coupler: the same comparison is made with every channel a little off, a tenth, two tenths and on.
   Only when the real numbers fit clearly better than all of the wrong ones is anything said. The outputs follow when the system is known,
   by the percent they stand at. One that turns out to be wrong is taken back.

   It is asked to the hundredth first, which is what the terminal itself measures to: most controllers hand the number on as it is, and
   three sensors alike to the hundredth, round after round, are no chance. Those that filter it are found by the wider comparison.

   It is looked for only while somebody has the coupler up, a handful of times, and among what has been read of the controllers already. */
(function hvem() {
  const LIK = {t: 0.035, u: 0.15}, FINT = 0.006, ULIK = {t: 0.25, u: 1.5}, NAER = 1.5, MAKS = 900, PAUSER = [0, 9, 14, 25, 45, 75], LETER = new Map();
  const VED_SIDEN = Array.from({length: 12}, (_, i) => (i + 1) / 10).flatMap((x) => [x, -x]);
  const her = (adr) => !!S.activeDev && S.activeDev.address === adr && !document.hidden;
  const plass = (p) => `${p.klemme[0]}.${p.klemme[1]}`, erTall = (v) => typeof v === 'number' && Number.isFinite(v);
  const slag = (p) => (!p.klemme ? '' : p.type === 'analog-input' && p.unit_symbol === '°C' ? 't' : p.type === 'analog-output' && p.klemme[3] ? 'u' : '');
  const maal = (k, v) => (slag(k) === 'u' ? (v / k.klemme[3]) * 100 : v);          // an output is compared in percent
  const navnPaa = (x, p) => (x.kode ? [x.sys, x.kode].filter(Boolean).join(' ') : window.nabeTolk.utenNett(p.name || '')).slice(0, 60);
  const ordPaa = (x, p) => { const b = String(p.description || '').replace(/^SD\w{2}\s+/, '').trim(); return b && !navnPaa(x, p).includes(b) ? b.slice(0, 80) : ''; };

  /* What there is to compare with: the temperatures of the controllers that were near one of the channels when they were read. */
  function kandidater(kan, adr) {
    const alle = [];
    for (const d of S.devices) {
      const pts = d.address !== adr && (!d.protocol || d.protocol === 'bacnet') && S.cache[d.address]; if (!pts) continue;
      const l = [], dekket = new Set();
      for (const p of pts) {
        if (!erTall(p.value) || p.unit_symbol !== '°C' || !/^analog/.test(p.type)) continue;
        const naer = kan.filter((k) => Math.abs(k.value - p.value) <= NAER); if (!naer.length) continue;
        const x = window.nabeTolk.tolkPunkt(p); if (!x.sys || (x.rolle && !/^(pv|annet)$/.test(x.rolle))) continue;      // what somebody has set is not what a wire measures
        l.push({a: d.address, p, x}); naer.forEach((k) => dekket.add(k.objid));
      }
      if (dekket.size >= 2) alle.push({l, n: dekket.size, b: /beckhoff/i.test(d.vendor_name || '') ? 1 : 0});
    }
    alle.sort((a, b) => b.n - a.n || b.b - a.b); const ut = [];
    for (const e of alle) if (ut.length + e.l.length <= MAKS) ut.push(...e.l);
    return ut;
  }
  // Each round is kept as it was: what the channels had, and what the controllers had at the same time.
  const nk = (c) => `${c.a}|${c.p.objid}`;
  function noter(L, verdier, adr) { L.runder.push({k: verdier[adr] || {}, c: verdier}); }
  /* Whether a channel and a point have been alike all along, with the channel so much off, and whether they were so to the hundredth.
     One round may be a little out, where something moved between the two readings. */
  function like(L, k, c, av) {
    let n = 0, bom = 0, fin = 0, lo = Infinity, hi = -Infinity; const s = slag(k);
    for (const r of L.runder) {
      const kv = r.k[k.objid], v = (r.c[c.a] || {})[c.p.objid]; if (!erTall(kv) || !erTall(v)) continue;
      const m = maal(k, kv), d = Math.abs(m + av - v); if (d > ULIK[s]) return null; if (d > LIK[s]) { if (++bom > 1) return null; } else { n++; if (d <= FINT) fin++; lo = Math.min(lo, m); hi = Math.max(hi, m); }
    }
    return n >= 2 && n >= bom * 3 ? {k, c, n, gikk: hi - lo, fin: fin >= 2 && fin >= (n + bom - fin) * 3} : null;
  }
  // The same sensor can be in the controller as several points. It is one tag, and the point that is the measurement itself stands for it.
  const rang = (c) => (c.x.rolle === 'pv' || c.x.rolle === 'paadrag' ? 0 : 1) + (/^analog-(in|out)put$/.test(c.p.type) ? 0 : 0.5), gruppe = (c) => `${c.a}|${c.x.sys}`, tagg = (c) => `${gruppe(c)}|${c.x.kode || c.p.name}`;
  // What only follows the sensor, such as the outdoor compensation that shows the temperature it goes by, steps back for the sensor itself.
  function rene(l) {
    const best = new Map(), maalt = new Set(l.filter((b) => rang(b.c) < 1).map((b) => b.k.objid));
    for (const b of l) { if (rang(b.c) >= 1 && maalt.has(b.k.objid)) continue; const n = `${b.k.objid}|${tagg(b.c)}`, v = best.get(n); if (!v || rang(b.c) < rang(v.c)) best.set(n, b); }
    const u = [...best.values()], tell = (f) => { const m = new Map(); for (const b of u) m.set(f(b), (m.get(f(b)) || 0) + 1); return m; }, pk = tell((b) => b.k.objid), pt = tell((b) => tagg(b.c));
    return u.filter((b) => pk.get(b.k.objid) === 1 && pt.get(tagg(b.c)) === 1);
  }
  /* Every system with the channels that fit one tag in it, and a tag that fits one channel. The most of them first. Which one it is must be
     clear without the hundredths, for ten systems can have the same outdoor temperature. They only tell that it is no chance. */
  function rekke(L, kan, ut, av, fint) {
    const gr = new Map(); for (const c of ut) for (const k of kan) { const b = like(L, k, c, av); if (b) { const g = gruppe(c); if (!gr.has(g)) gr.set(g, []); gr.get(g).push(b); } }
    return [...gr].map(([g, l]) => ({g, a: l[0].c.a, alle: l, l: rene(l).filter((b) => !fint || b.fin)})).sort((x, y) => y.l.length - x.l.length);
  }
  const vedSlump = (L, kan, ut, fint) => VED_SIDEN.reduce((n, av) => Math.max(n, (rekke(L, kan, ut, av, fint)[0] || {l: []}).l.length), 0);
  /* The system most of the channels are in, when nothing is known. Null when it is no better than chance. */
  function foerste(L, kan, ut, fint) {
    const r = rekke(L, kan, ut, 0, fint), en = r[0]; if (!en || en.l.length < 3 || en.l.length < vedSlump(L, kan, ut, fint) + 2) return null;
    // Few of them, and only nearly alike: a couple of rounds more, and one of them has to have gone somewhere together with its own. What stands still can be alike by chance for hours.
    if (!fint && en.l.length < 7 && (L.runder.length < 8 - en.l.length || !en.l.some((b) => b.gikk >= 0.12))) return null;
    // The same sensors can stand in the controller twice, and then nobody can tell which of the two it is
    const ks = new Set(en.l.map((b) => b.k.objid)); if (r.slice(1).some((x) => rene(x.alle).filter((b) => ks.has(b.k.objid)).length >= en.l.length - 1)) return null;
    // And one controller reads the whole coupler. If much of it is nowhere to be found there, it was chance after all.
    return new Set(r.filter((x) => x.a === en.a).flatMap((x) => x.alle.map((b) => b.k.objid))).size < kan.length * 0.6 ? null : en;
  }
  /* The next system in a controller that is known already. A channel that is like something in a system that is known (med) belongs there,
     though nobody can tell to which of its tags. It is not given to the next one, but it still makes a tag there doubtful. */
  function neste(L, rest, hos, fint, med) {
    const r = (rest.length ? rekke(L, rest, hos, 0, fint) : []).map((x) => ({...x, l: x.l.filter((b) => !med.has(b.k.objid))})).sort((x, y) => y.l.length - x.l.length), en = r[0]; if (!en || en.l.length < 2 || en.l.length < vedSlump(L, rest, hos, fint) + 2) return null;
    return r[1] && r[1].l.length === en.l.length && r[1].l.every((b) => en.l.some((c) => c.k === b.k)) ? null : en;
  }
  // By the hundredths, unless more of them are alike in that system than are so to the hundredth: then the hundredths are noise there, and the wider one decides.
  const forst = (f) => { const x = f(true), y = x && rene(x.alle).length === x.l.length ? null : f(false); return y || x; };
  function avgjor(L, kan, ut) {
    const svar = new Map(), tatt = L.tatt = L.tatt || new Set(), ta = (l) => l.forEach((b) => { svar.set(b.k.objid, b); tatt.add(tagg(b.c)); }), igjen = () => kan.filter((k) => !svar.has(k.objid)); if (L.runder.length < 2) return [];
    if (!L.sys && kan.length >= 3) { const en = forst((fint) => foerste(L, kan, ut, fint)); if (en) { L.sys = new Set([en.g]); ta(en.l); } }
    if (!L.sys) return [];
    // The controller is known. What is left is looked for in it, one system at a time, among the tags no other channel has got.
    const a = [...L.sys][0].split('|')[0], hans = ut.filter((c) => c.a === a && !c.u), hos = () => hans.filter((c) => !tatt.has(tagg(c)));
    for (let i = 0; i < 12; i++) {
      const rest = igjen(), med = new Set(rekke(L, rest, hans.filter((c) => L.sys.has(gruppe(c))), 0).flatMap((x) => x.alle.map((b) => b.k.objid)));
      const en = forst((fint) => neste(L, rest, hos(), fint, med)); if (!en) break; L.sys.add(en.g); ta(en.l);
    }
    // One by itself, in a system that is known: it has to have gone somewhere, and the two together
    for (const x of rekke(L, igjen(), hos().filter((c) => L.sys.has(gruppe(c))), 0)) ta(x.l.filter((b) => b.gikk >= 0.5 && !svar.has(b.k.objid)));
    return [...svar.values()];
  }
  function avgjorUt(L, kan, ut) { return L.sys && L.runder.length >= 2 ? rekke(L, kan, ut, 0).flatMap((x) => x.l).filter((b, _, l) => l.filter((c) => c.k === b.k).length === 1) : []; }
  /* The outputs of the systems that are known, in percent. Those that stand at a round number are left: many things are at 50. */
  function utganger(L, pts) {
    const kan = pts.filter((p) => slag(p) === 'u' && erTall(p.value) && !p.til && (() => { const m = maal(p, p.value); return m > 2 && m < 98 && Math.abs(m - Math.round(m / 5) * 5) > 0.2; })()); if (!kan.length || !L.sys) return [kan, []];
    const ut = []; for (const g of L.sys) { const [a, sys] = g.split('|'); for (const p of S.cache[a] || []) { if (p.unit_symbol !== '%' || !/^analog/.test(p.type)) continue; const x = window.nabeTolk.tolkPunkt(p); if (x.sys === sys && x.rolle === 'paadrag') ut.push({a, p, x, u: true}); } }
    return [kan, ut.slice(0, 80)];
  }
  /* Those that are known already are looked at again in passing. A wire can have been moved since the last time. */
  function kontroller(L, pts, verdier, adr) {
    const ta = {};
    for (const p of pts) {
      if (!p.til || !slag(p)) continue; const v = (verdier[p.til.a] || {})[p.til.o], kv = (verdier[adr] || {})[p.objid]; if (!erTall(v) || !erTall(kv)) continue;
      const n = Math.abs(maal(p, kv) - v) > (slag(p) === 'u' ? 5 : 1) ? (L.feil.get(p.objid) || 0) + 1 : 0; L.feil.set(p.objid, n); if (n >= 3) ta[plass(p)] = null;
    }
    return ta;
  }
  async function lagre(adr, hvem) {
    const r = await api('/api/modbus/kobler/hvem', {address: adr, hvem}); if (r.status !== 'done') return false;
    const inn = (l) => { for (const p of l || []) { const q = r.punkter[p.objid]; if (!q) continue; if (q.til) p.til = q.til; else delete p.til; p.description = q.description; for (const k of ['_hay', '_ord', '_biter']) delete p[k]; } };
    inn(S.cache[adr]); if (S.activeDev && S.activeDev.address === adr && S.points !== S.cache[adr]) inn(S.points); if (S.cache[adr] && S.points !== S.cache[adr]) S.cache[adr] = [...S.cache[adr]];
    await window.nabeMbHjelp.hentKart(); if (S.activeDev && S.activeDev.address === adr) { renderPoints(); renderInspector(); } renderDevices(); return true;
  }
  async function let_(adr) {
    const lestNaa = S.devices.filter((d) => S.cache[d.address]).length, var_ = LETER.get(adr);
    // Looked for to the end, it is left alone for a while, unless more of the plant has been read in the meantime. One that was broken off goes on.
    if (var_ && (var_.gaar || (var_.lest >= lestNaa && Date.now() - var_.t < (var_.ferdig ? 600000 : 15000)))) return;
    const L = {gaar: true, t: Date.now(), lest: lestNaa, runder: [], feil: new Map(), sys: null}; LETER.set(adr, L);
    try {
      let ut = null, sagt = false;
      for (const s of PAUSER) {
        if (s) await new Promise((r) => setTimeout(r, s * 1000));
        while (her(adr) && (S.job || S.scanJob || iFortid())) await new Promise((r) => setTimeout(r, 1500));
        const pts = her(adr) && S.connected ? S.points : null; if (!pts) return;
        const alleT = pts.filter((p) => slag(p) === 't' && erTall(p.value)), kan = alleT.filter((p) => !p.til), kjent = pts.filter((p) => p.til && slag(p));
        // What was found before tells which systems it is about
        if (!L.sys) for (const p of kjent) if (slag(p) === 't') { const q = (S.cache[p.til.a] || []).find((x) => x.objid === p.til.o); if (q) { const c = {a: p.til.a, p: q, x: window.nabeTolk.tolkPunkt(q)}; (L.sys = L.sys || new Set()).add(gruppe(c)); (L.tatt = L.tatt || new Set()).add(tagg(c)); } }
        if (!ut) ut = kan.length && (L.sys || kan.length >= 3) ? kandidater(alleT, adr) : [];
        const [kanU, utU] = utganger(L, pts), alle = [...(kan.length ? ut : []), ...utU]; if (!alle.length && !kjent.length) break;
        const targets = {[adr]: [...new Set([...kan, ...kanU, ...kjent].map((p) => p.objid))]}, ta = (x, o) => { const l = targets[x] = targets[x] || []; if (!l.includes(o)) l.push(o); };
        alle.forEach((c) => ta(c.a, c.p.objid)); kjent.forEach((p) => { if (S.cache[p.til.a]) ta(p.til.a, p.til.o); });
        const r = await api('/api/poll', {targets, behold: true}); if (r.status !== 'done' || !her(adr)) return;
        noter(L, r.values, adr);
        const nye = [...avgjor(L, kan, ut), ...avgjorUt(L, kanU, utU)], hvem = kontroller(L, pts, r.values, adr);
        for (const b of nye) hvem[plass(b.k)] = {a: b.c.a, o: b.c.p.objid, n: navnPaa(b.c.x, b.c.p), b: ordPaa(b.c.x, b.c.p)};
        if (Object.keys(hvem).length && await lagre(adr, hvem) && nye.length && !sagt && her(adr)) {
          const d = S.devices.find((x) => x.address === nye[0].c.a), hos = d ? enhNavn(d) : nye[0].c.a, sy = nye[0].c.x.sys; sagt = true;
          toast(T(`Klemmene hører til ${sy} i ${hos}: samme tall samtidig på ${nye.length} kanaler.`, `The terminals belong to ${sy} in ${hos}: the same numbers at the same time on ${nye.length} channels.`));
        }
      }
      L.ferdig = true;
    } catch { /* it is a bonus, and nobody asked for it */ } finally { L.gaar = false; }
  }
  /* From a channel to the point in the controller, and back: the line in the panel. */
  function kobling(p, adr) {
    const til = p.til, fra = !til && adr && window.nabeMbHjelp && window.nabeMbHjelp.kanalFor && /^analog/.test(p.type) ? window.nabeMbHjelp.kanalFor(adr, p.objid) : null; if (!til && !fra) return '';
    const d = S.devices.find((x) => x.address === (til ? til.a : fra.adr)), hvor = d ? enhNavn(d) : til ? til.a : fra.navn, [nr, kanal] = fra ? fra.plass.split('.') : [];
    const o = til ? til.o : fra && ((S.cache[fra.adr] || []).find((q) => q.klemme && plass(q) === fra.plass && slag(q)) || {}).objid || '';
    return `<button type="button" class="insp-til" data-til="${esc(til ? til.a : fra.adr)}" data-til-o="${esc(o || '')}"${d ? '' : ' disabled'} title="${esc(til ? T('Funnet ved at tallene er like, samtidig. Trykk for å gå til punktet.', 'Found by the numbers being alike at the same time. Press to go to the point.') : T('Trykk for å gå til klemma', 'Press to go to the terminal'))}"><span>${esc(til ? T('Samme som', 'The same as') : T('Sitter på', 'Wired to'))}</span><b>${esc(til ? til.n : T(`klemme ${nr}, kanal ${kanal}`, `terminal ${nr}, channel ${kanal}`))}</b><span>${esc(T(til ? 'i' : 'på', til ? 'in' : 'on'))} ${esc(hvor)}</span></button>`;
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('.insp-til'); if (b && !b.disabled) gaaTilPunkt(b.dataset.til, b.dataset.tilO || undefined); });
  Object.assign(window.nabeKlemmer, {let: let_, kobling, _leter: LETER, _regel: {noter, avgjor}});
})();
