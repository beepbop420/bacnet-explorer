/* NABE - contact: who answers now, who is unsteady, and who has stopped.

   The server keeps the account (nabe_kontakt.py). This tells it which devices are open, listens to what it finds, and says it in
   the places where it matters: a word in the bottom bar, a mark in the device list, a line from NABE when somebody goes or comes
   back, and the state of every window in the street. When several go at once it is said once, about what they have in common.

   A state is a word and a shape, never only a colour. */
'use strict';

(function kontakt() {
  const K = {enheter: {}, samlet: [], ujevne: [], logg: [], nr: -1, t: 0, forskjell: 0, sendt: '', sagt: new Map(), nevnt: new Map(), lyttere: new Set()};
  const kl = (t) => new Date(t * 1000).toLocaleTimeString(SPRAAK === 'en' ? 'en-GB' : 'nb-NO', {hour: '2-digit', minute: '2-digit'});
  const naa = () => Date.now() / 1000 + K.forskjell;
  const varighet = (s) => (s < 90 ? `${Math.max(1, Math.round(s))} s` : s < 5400 ? `${Math.round(s / 60)} min` : s < 129600 ? `${Math.round(s / 3600)} ${T('t', 'h')}` : `${Math.round(s / 86400)} ${T('dager', 'days')}`);
  // How long ago, for a line that stands there and is read: minutes, and never a number that ticks.
  const gammelt = (s) => (s < 60 ? T('nå nettopp', 'just now') : varighet(Math.max(90, s)));
  const nettet = (d) => { const n = window.nabeNett && erBacnet(d) ? window.nabeNett.nettAv(d.address) : null; return n ? String(n.nett) : ''; };
  const enhet = (adr) => (S.devices || []).find((d) => d.address === adr);
  const navnAv = (adr) => { const d = enhet(adr); return d ? navnPaaEnhet(d) : adr; };
  const stedNavn = (r) => { const a = typeof MINNE !== 'undefined' && MINNE && MINNE[r]; return (a && a.navn) || (typeof nettNavn === 'function' && nettNavn(r)) || r; };

  // The plant a device belongs to. One that came in without a range belongs to the one that covers its address, or two
  // devices with a range would be a whole plant by themselves, and the plant gone when those two are.
  const stedAv = (d) => d._range || (S.scanRanges || []).find((r) => ipIOmraade(utenPrefiks(d.address), r)) || '';
  /* ------------------------------------------------------------ who is open */
  async function folg() {
    const l = (S.devices || []).filter((d) => d.address).map((d) => ({adr: d.address, navn: d.object_name || '', instans: typeof d.device_instance === 'number' ? d.device_instance : null, gruppe: stedAv(d), nett: nettet(d)}));
    const sig = l.map((x) => x.adr + x.gruppe).join();
    if (sig === K.sendt || document.body.classList.contains('skanner')) return;
    K.sendt = sig;
    try { await fetch('/api/kontakt/folg', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({enheter: l})}); } catch { K.sendt = ''; }
  }
  let holder = 0;
  async function hent() {
    if (holder || !(S.devices || []).length) return;
    holder = 1;
    try {
      await folg();
      const r = await (await fetch(`/api/kontakt?etter=${Math.max(0, K.nr)}`, {cache: 'no-store'})).json();
      if (r.status !== 'done') return;
      if (K.sendt && !Object.keys(r.enheter).length) K.sendt = '';               // the server has started again and follows nobody
      if (K.nu) Object.assign(K.nu, {enheter: r.enheter, samlet: r.samlet, ujevne: r.ujevne || []}); else { K.enheter = r.enheter; K.samlet = r.samlet; K.ujevne = r.ujevne || []; }
      K.t = r.t; K.forskjell = r.t - Date.now() / 1000;
      const nye = r.logg || [], foerste = K.nr < 0; K.logg = K.logg.concat(nye).slice(-400); if (nye.length) K.nr = nye[nye.length - 1].nr; else if (foerste) K.nr = 0;
      if (K.nu) return;
      si(foerste ? [] : nye); merk();
      for (const f of K.lyttere) { try { f(K); } catch { /* one that listens badly does not stop the others */ } }
    } catch { /* the next round tries again */ } finally { holder = 0; }
  }
  setInterval(() => { if (!document.hidden) hent(); }, 3000);
  setInterval(() => { if (document.hidden) hent(); }, 20000);
  etter('renderDevices', () => setTimeout(() => { folg(); merk(); }, 60));

  /* ------------------------------------------------------------ in words */
  // The language a device is read in, and what its address still says when that has gone quiet.
  const spraak_ = (adr) => (/^m[brs]:/.test(adr) ? 'Modbus' : adr.startsWith('kx:') ? 'KNX' : adr.startsWith('mu:') ? 'M-Bus' : 'BACnet');
  const ANNET = {ads: 'TwinCAT', fox: 'Niagara', opcua: 'OPC UA'};
  function raadFor(x) {
    const p = spraak_(x.id);
    if (ANNET[x.annet]) return T(`${ANNET[x.annet]} svarer på adressen, ${p} gjør det ikke. Strøm og nett er i orden. ${x.annet === 'ads' ? 'Se om PLS-en kjører.' : 'Se på programmet i enheten.'}`,
      `${ANNET[x.annet]} answers at the address, ${p} does not. Power and network are fine. ${x.annet === 'ads' ? 'See whether the PLC is running.' : 'Look at the program in the device.'}`);
    if (x.annet === 'ping') return T(`Svarer på ping, men ikke på ${p}. Strøm og nett er i orden, se på programmet i enheten.`, `Answers a ping, but not ${p}. Power and network are fine, look at the program in the device.`);
    if (x.annet === 'ingen') return T('Ingenting svarer på adressen. Sjekk strøm og nettkabel på enheten.', 'Nothing answers at the address. Check its power and its network cable.');
    return T('Bare denne er borte. Sjekk strøm og nettkabel på enheten.', 'Only this one is gone. Check its power and its network cable.');
  }
  // What went, said about what they have in common, and where to look.
  function problem(x) {
    const siden = x.siden, tid = `${T('siden', 'since')} ${kl(siden)}`;
    if (x.hva === 'enhet') return {kort: T(`${navnAv(x.id)} svarer ikke`, `${navnAv(x.id)} does not answer`), lang: tid, raad: raadFor(x)};
    if (x.hva === 'nett') return {kort: T(`Nett ${x.id}: ${x.antall} svarer ikke`, `Network ${x.id}: ${x.antall} do not answer`), lang: tid, raad: T('Alle bak ruteren forsvant samtidig. Se på ruteren og bussen, ikke på enhetene.', 'All behind the router went at once. Look at the router and the bus, not at the devices.')};
    if (x.hva === 'anlegg') return {kort: T(`${stedNavn(x.id)}: ingen svarer`, `${stedNavn(x.id)}: nobody answers`), lang: tid, raad: x.annet && x.annet !== 'ingen' ? T(`Alle sluttet å svare samtidig, men ${utenPrefiks(x.annet_hos || '')} er på nettet. Linja er oppe, så se på BACnet-porten eller brannmuren.`, `They all stopped answering at the same time, but ${utenPrefiks(x.annet_hos || '')} is on the network. The line is up, so look at the BACnet port or the firewall.`)
      : T('Hele anlegget forsvant samtidig. Se på VPN, internettlinja eller hovedsvitsjen.', 'The whole plant went at once. Look at the VPN, the internet line or the main switch.')};
    return {kort: T('Alle anlegg på samme kort er borte', 'Every plant on the same adapter is gone'), lang: tid, raad: T('Alt som går gjennom dette nettkortet forsvant samtidig. Feilen er på denne PC-en eller VPN-en.', 'All that goes through this adapter went at once. The fault is on this PC or in the VPN.')};
  }
  /* A line that is up and loses answers for most of those who are on it. That is one thing to look at, and not one for each of them. */
  function ujevnt(x) {
    const navn = x.hva === 'nett' ? T(`Nett ${x.id}`, `Network ${x.id}`) : stedNavn(x.id);
    return {kort: T(`${navn} har ujevn kontakt`, `${navn} has unsteady contact`), lang: x.fall > 1 ? T(`falt ut ${x.fall} ganger siste time`, `dropped out ${x.fall} times in the last hour`) : T(`${x.antall} av ${x.av} enheter mister svar`, `${x.antall} of ${x.av} devices lose answers`),
      raad: x.hva === 'nett' ? T('Når så mange mister svar samtidig, er det oftest ruteren eller bussen og ikke enhetene.', 'When so many lose answers at once, it is usually the router or the bus and not the devices.') : T('Når så mange mister svar samtidig, er det oftest linja og ikke enhetene. Se på VPN og samband.', 'When so many lose answers at once, it is usually the line and not the devices. Look at the VPN and the connection.')};
  }
  /* How much it loses, said the way one would say it. The word stands until it is clearly wrong: a share that swings between a third
     and a fourth is not news every third second. The exact count is in the panel of the device. */
  const ANDEL = [[.08, () => T('mister et svar i ny og ne', 'loses an answer now and then')], [.17, () => T('mister hvert tiende svar', 'loses one answer in ten')], [.29, () => T('mister hvert fjerde svar', 'loses one answer in four')], [.42, () => T('mister hvert tredje svar', 'loses one answer in three')], [.6, () => T('mister annethvert svar', 'loses every other answer')], [.84, () => T('mister to av tre svar', 'loses two answers in three')], [2, () => T('svarer nesten aldri', 'hardly ever answers')]];
  const sagtOm = new Map();
  function andel(adr, e) {
    if (e.spurt < 20) return T('mister svar', 'loses answers');          // two of four is not «every other», it is two
    const r = e.tap / Math.max(1, e.spurt), i = ANDEL.findIndex(([g]) => r < g), f = sagtOm.get(adr), t = Date.now();
    const b = f && f.i !== i && (t - f.t < 45000 || (r > (f.i ? ANDEL[f.i - 1][0] : 0) - .05 && r < ANDEL[f.i][0] + .05)) ? f.i : i;
    if (!f || f.i !== b) sagtOm.set(adr, {i: b, t}); return ANDEL[b][1]();
  }
  const ORD = {borte: () => T('svarer ikke', 'does not answer'), ustabil: () => T('ustabil', 'unsteady'), treg: () => T('svarer tregt', 'answers slowly')};
  /* Who answered then, while the plant stands as it was (nabe-tid.js): only the state, for that is all that was kept. null is now. */
  function fortid(da) {
    if (da) { K.nu = K.nu || {enheter: K.enheter, samlet: K.samlet, ujevne: K.ujevne}; K.enheter = da; K.samlet = []; K.ujevne = []; } else if (K.nu) { Object.assign(K, K.nu); K.nu = null; }
    merk();
  }
  /* One device in one line: what it is, and what that is built on. */
  function linje(adr) {
    const e = K.enheter[adr]; if (!e || !ORD[e.s]) return ''; if (e.da && e.s !== 'borte') return ORD[e.s]();
    if (e.s === 'borte') return `${T('har ikke svart siden', 'has not answered since')} ${kl(e.siden)}${ANNET[e.annet] ? `, ${ANNET[e.annet]} ${T('svarer', 'answers')}` : e.annet === 'ping' ? T(', svarer på ping', ', answers a ping') : ''}`;
    if (e.s === 'treg') return T(`svarer tregt, ${Math.round(e.ms)} ms mot vanlig ${Math.round(e.normal)}`, `answers slowly, ${Math.round(e.ms)} ms against its usual ${Math.round(e.normal)}`);
    // What it does in general says nothing about right now, when it has not been heard for a while.
    if (e.sist && naa() - e.sist > 40) return `${ORD.ustabil()}, ${T('stille siden', 'silent since')} ${kl(e.sist)}`;
    return e.tap > 1 ? `${ORD.ustabil()}, ${andel(adr, e)}` : e.fall > 1 ? T(`ustabil, falt ut ${e.fall} ganger`, `unsteady, dropped out ${e.fall} times`) : e.mist ? T(`ustabil, mistet svar ${kl(e.mist)}`, `unsteady, lost answers at ${kl(e.mist)}`) : ORD.ustabil();
  }

  /* NABE says it when it happens, a few seconds after, so that twenty-eight going at once is one sentence. */
  function si(nye) {
    if (typeof nabeSier !== 'function' || document.body.classList.contains('skanner')) return;
    const t = naa();
    for (const x of K.samlet) {
      const k = `${x.hva}|${x.gruppe}|${x.id}|${Math.round(x.siden / 30)}`;
      if (K.sagt.has(k) || t - x.siden < 4 || t - x.siden > 180) { if (!K.sagt.has(k) && t - x.siden > 180) K.sagt.set(k, 1); continue; }
      // One that has been spoken of within the hour comes and goes. That is said once, and then it is left to the street to show it.
      K.sagt.set(k, 1); const hvem = `${x.hva}|${x.id}`, n = (K.nevnt.get(hvem) || []).filter((y) => t - y < 3600); n.push(t); K.nevnt.set(hvem, n); if (n.length > 2) continue;
      if (n.length === 2) { nabeSier(T(`${x.hva === 'enhet' ? navnAv(x.id) : x.hva === 'anlegg' ? stedNavn(x.id) : problem(x).kort} kommer og går. Jeg har den i øyekroken.`, `${x.hva === 'enhet' ? navnAv(x.id) : x.hva === 'anlegg' ? stedNavn(x.id) : problem(x).kort} comes and goes. I am keeping an eye on it.`), 'nervos', 'kontakt:g' + k, true); continue; }
      const p = problem(x); nabeSier(`${p.kort}. ${x.hva === 'enhet' ? '' : p.raad}`.trim(), 'nervos', 'kontakt:' + k, true);
    }
    for (const r of nye) if (r.hva === 'tilbake' && !r.felles && r.varte > 20 && (K.nevnt.get(`${r.slag || 'enhet'}|${r.adr || r.navn}`) || []).length < 2) nabeSier(r.slag ? T(`${r.antall} enheter er tilbake etter ${varighet(r.varte)}.`, `${r.antall} devices are back after ${varighet(r.varte)}.`) : T(`${r.navn} er tilbake etter ${varighet(r.varte)}.`, `${r.navn} is back after ${varighet(r.varte)}.`), 'kos', 'kontakt:t' + r.nr, true), typeof figur === 'function' && figur('hopp', 550);
  }

  /* ------------------------------------------------------------ the marks */
  const GLYF = {borte: '<path d="M3.6 3.6 12.4 12.4M12.4 3.6 3.6 12.4"/>', ustabil: '<path d="M1.5 8.5h3l1.8-5 3 9 1.9-4h3.3"/>', treg: '<circle cx="8" cy="8" r="6"/><path d="M8 4.6V8l2.4 1.6"/>'};
  const tegn = (s) => `<svg class="kt-g ${s}" viewBox="0 0 16 16" aria-hidden="true">${GLYF[s] || ''}</svg>`;
  function merk() {
    document.querySelectorAll('#devList .dev[data-ip]').forEach((rad) => {
      const e = K.enheter[rad.dataset.ip], s = e && ORD[e.s] ? e.s : '', m = rad.querySelector('.dev-kt');
      rad.classList.toggle('kt-borte', s === 'borte');
      if (!s) { if (m) m.remove(); return; }
      const h = `${tegn(s)}<span>${esc(linje(rad.dataset.ip))}</span>`;
      if (m) { if (m.dataset.h !== h) { morfInn(m, h); m.dataset.h = h; } return; }
      const n = document.createElement('div'); n.className = 'dev-kt'; n.innerHTML = h; n.dataset.h = h; rad.append(n);
    });
    const b = $('sbKontakt'); if (!b) return;
    const l = K.samlet, ust = Object.values(K.enheter).filter((e) => e.s === 'ustabil' || e.s === 'treg').length, kjent = S.devices.filter((d) => (K.enheter[d.address] || {}).s === 'ok').length;
    const h = l.length ? `${tegn('borte')}<span>${esc(l.length === 1 ? `${problem(l[0]).kort}, ${gammelt(naa() - l[0].siden)}` : T(`${l.reduce((n, x) => n + x.antall, 0)} svarer ikke`, `${l.reduce((n, x) => n + x.antall, 0)} do not answer`))}</span>`
      : ust ? `${tegn('ustabil')}<span>${T(`${ust} ustabil${ust === 1 ? '' : 'e'}`, `${ust} unsteady`)}</span>` : kjent ? `<span>${kjent < S.devices.length ? T(`${kjent} av ${S.devices.length} har svart`, `${kjent} of ${S.devices.length} have answered`) : T('Alle svarer', 'All answer')}</span>` : '';
    b.hidden = !h; b.classList.toggle('galt', !!l.length); if (b.dataset.h !== h) { morfInn(b, h); b.dataset.h = h; }
    b.title = l.length ? l.map((x) => { const p = problem(x); return `${p.kort}, ${p.lang}. ${p.raad}`; }).join('\n') : T('Hvem som svarer nå. Trykk for å se det i gata.', 'Who answers now. Press to see it in the street.');
  }
  (function knapp() {
    const etter_ = $('sbSnap') || $('sbMsg'); if (!etter_) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'sbKontakt'; b.className = 'sb-item sb-kontakt'; b.hidden = true;
    b.onclick = async () => { if (typeof aapneKart !== 'function') return; await aapneKart(); const x = K.samlet[0]; if (window.nabeKart && window.nabeKart.visProblem) window.nabeKart.visProblem(x); };
    etter_.before(b);
  })();

  /* ------------------------------------------------------------ the last hour of one device, a bar a minute
     As high as the answer took long. Where some fell there is a gap in the bar, and where none came it is only an outline. */
  async function stripe(el, adr, min = 60) {
    const r = await (await fetch(`/api/kontakt/historie?min=${min}&adr=${encodeURIComponent(adr)}`, {cache: 'no-store'})).json();
    if (!el.isConnected || r.status !== 'done') return;
    const t = r.enheter[adr] || '', ms = r.ms || [], topp = Math.max(120, ...ms) * 1.05, B = 300 / r.n, v = (x) => Math.max(2.5, Math.sqrt(x / topp) * 34);
    const kjent = [...t].filter((x) => x !== '0').length, svar = ms.filter((x) => x > 0), tap = [...t].filter((x) => x > '1').length;
    el.innerHTML = `<svg viewBox="0 0 300 38" preserveAspectRatio="none" role="img" aria-label="${esc(T('Kontakt siste time', 'Contact the last hour'))}">${[...t].map((x, i) => { const kl_ = kl(r.slutt - (r.n - 1 - i) * 60), h = v(ms[i] || 0), X = (i * B + .6).toFixed(1), W = (B - 1.2).toFixed(1); return x === '0' ? `<rect class="ks-0" x="${X}" y="36.5" width="${W}" height="1.5"/>` : x === '3' ? `<rect class="ks-3" x="${X}" y="2" width="${W}" height="36"><title>${kl_}, ${T('ingen svar', 'no answer')}</title></rect>` : `<rect class="ks-${x}" x="${X}" y="${(38 - h).toFixed(1)}" width="${W}" height="${h.toFixed(1)}"><title>${kl_}, ${ms[i]} ms${x === '2' ? `, ${T('noen uten svar', 'some unanswered')}` : ''}</title></rect>`; }).join('')}</svg>
      <small>${kjent < 2 ? esc(T('Følges fra nå. Stripa fylles minutt for minutt.', 'Followed from now on. The strip fills minute by minute.')) : esc(`${T('Siste time', 'The last hour')}: ${svar.length ? T(`svarer på ${Math.round(svar.reduce((a, b) => a + b, 0) / svar.length)} ms`, `answers in ${Math.round(svar.reduce((a, b) => a + b, 0) / svar.length)} ms`) + (tap ? T(`, ${tap} min med utfall`, `, ${tap} min with gaps`) : T(', ingen utfall', ', no gaps')) : T('ingen svar', 'no answer')}`)}</small>`;
  }

  // Where to look for the one that is gone. When it went with others, it is what they have in common that is said.
  const raad = (adr) => { const x = (K.enheter[adr] || {}).s === 'borte' && K.samlet.find((y) => y.enheter && y.enheter.includes(adr)); return x ? problem(x).raad : ''; };
  window.nabeKontakt = {hent, fortid, stedAv, stedNavn, linje, problem, ujevnt, gammelt, raad, tegn, varighet, kl, naa, stripe, navnAv, stand: (adr) => (K.enheter[adr] || {}).s || 'ukjent', borte: (adr) => (K.enheter[adr] || {}).s === 'borte', lytt: (f) => { K.lyttere.add(f); return () => K.lyttere.delete(f); }, tilstand: K};
})();
