/* NABE - the scan box, rebuilt around one field.

   You type an address, a range or the name of a building. The sites you have
   been to stand under the field with a dot that says whether a route goes
   there right now, so the list answers "can I get there" before you click.
   Adapter and mode are one line you rarely touch; when Windows would have
   picked the wrong way NABE says so and takes the right one.

   The box also keeps an eye on things while you do something else: a tunnel
   coming up, a site you left overridden, a building with fewer controllers
   than last time. NABE and NABO react to it, briefly and in their own way.
   Loaded after nabe-finn.js and shares its globals. */
'use strict';

const SK = {
  anlegg: [], rader: [], valgt: -1, apen: false, rute: null, ruteFor: '',
  naabar: new Map(), forste: true, tastatur: false, skannIDag: {}, svar: 0,
  forrigeSvar: 0, t0: 0, sistSkrevet: 0,
};

/* ------------------------------------------------------------ the parts */
(function bygg() {
  const boks = document.querySelector('.scanbox');
  const ri = $('rangeInput');
  if (!boks || !ri) return;
  boks.classList.add('skann-ny');
  // The list under the field replaces the browser's own suggestion popup.
  ri.removeAttribute('list');
  ri.placeholder = T('IP, område eller navn', 'IP, range or name');
  ri.setAttribute('aria-controls', 'anleggListe');
  ri.setAttribute('aria-autocomplete', 'list');

  const lag = (tag, id, cls, html = '') => {
    const el = document.createElement(tag);
    if (id) el.id = id;
    if (cls) el.className = cls;
    el.innerHTML = html;
    return el;
  };
  const fremdrift = lag('span', 'feltFremdrift', 'felt-fremdrift');
  fremdrift.setAttribute('aria-live', 'polite');
  const vei = lag('div', 'veiLinje', 'vei-linje');
  const vakt = lag('div', 'rutevakt', 'rutevakt');
  vakt.hidden = true;
  const bbmd = lag('div', 'bbmdSeg', 'bbmd-seg seg', `
    <button type="button" data-m="auto">Auto</button>
    <button type="button" data-m="bbmd">${T('Via BBMD', 'Via BBMD')}</button>`);
  bbmd.hidden = true;
  const panel = lag('div', 'kortPanel', 'kort-panel');
  panel.hidden = true;
  panel.innerHTML = `<div class="scan-pop-t">${T('Nettverkskort', 'Network adapters')}</div><div class="kp-kort" id="kpKort"></div>
    <div class="scan-pop-t">${T('Måte', 'Way')}</div>
    <div class="seg kp-maate" role="group" aria-label="${T('Måte', 'Way')}"><button type="button" data-maate="auto">${T('Automatisk', 'Automatic')}</button><button type="button" data-maate="bbmd" title="${T('Skriv IP-en til byggets BBMD, så kommer hele anlegget, også det som står bak rutere', 'Type the IP of the building’s BBMD and the whole plant comes, also what stands behind routers')}">${T('Via BBMD', 'Via BBMD')}</button><button type="button" data-maate="broadcast" title="${T('Bare ett rop til alle på nettet', 'Only one call to everybody on the network')}">Who-Is</button></div>
    <label class="kp-modus" hidden><span>${T('Modus', 'Mode')}</span></label>
    <div class="kp-handlinger">
      <button type="button" class="menu-item" data-kp="koble" title="${T('Binder hvert kort som er i bruk på nytt, uten å miste de andre anleggene', 'Binds every adapter in use again, without losing the other sites')}">${T('Koble til på nytt', 'Reconnect')}</button>
      <button type="button" class="menu-item" data-kp="sok" title="${T('Spør de kjente enhetene om de svarer nå', 'Asks the known devices whether they answer now')}">${T('Spør kjente enheter', 'Ask known devices')}</button>
      <button type="button" class="menu-item" data-kp="kabel" title="${T('Når du står rett på kabelen og må sette IP selv', 'When you are plugged straight in and must set the IP yourself')}">${T('Koble direkte med kabel', 'Connect directly by cable')}</button>
    </div>`;
  panel.querySelector('.kp-modus').appendChild($('modeSel'));
  panel.appendChild($('localAddr'));
  const liste = lag('div', 'anleggListe', 'anlegg-liste');
  liste.setAttribute('role', 'listbox');

  // The field and its button are one thing: what you write, and go.
  const felt = lag('div', null, 'sk-felt');
  ri.before(felt);
  felt.append(ri, fremdrift, $('scanBtn'));
  const velg = lag('div', null, 'sk-velg');
  felt.after(velg);
  // BBMD and "check one" are the two small tools for a single address.
  const verktoy = lag('div', null, 'sk-verktoy');
  verktoy.append(bbmd, $('diagKjapp'));
  velg.after(vakt, verktoy, liste);
  // How it goes out, and what is seldom touched, stands behind «Valg» (nabe-protokoller.js puts it there).
  panel.prepend(vei);
  velg.append(panel);

  vei.addEventListener('click', (e) => { if (e.target.closest('.vei-gjenkoble')) kobleTilPaaNytt(); });
  vei.addEventListener('click', (e) => { if (e.target.closest('.vei-endre, .kort-brikke')) settApen(!SK.apen); });
  bbmd.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    $('modeSel').value = b.dataset.m;
    $('modeSel').dispatchEvent(new Event('change'));
    tegnVei();
    if (b.dataset.m === 'bbmd') nabeSier(T('Via BBMD. Da får vi hele anlegget, også MS/TP bak ruterne.',
      'Via BBMD. That gets the whole plant, MS/TP behind the routers too.'), 'fornoyd', 'bbmd-valgt');
  });
  panel.addEventListener('click', async (e) => {
    const h = e.target.closest('[data-kp]');
    if (h) {
      if (h.dataset.kp === 'koble') kobleTilPaaNytt();
      else if (h.dataset.kp === 'kabel') document.dispatchEvent(new CustomEvent('nabe-kabel'));
      else rescanOnce(true);
      return;
    }
    const m = e.target.closest('[data-maate]');
    if (m) { $('modeSel').value = m.dataset.maate; $('modeSel').dispatchEvent(new Event('change')); tegnMaate(); return; }
    const k = e.target.closest('.kp-rad');
    if (!k || k.classList.contains('i-bruk')) return;
    k.classList.add('plugg');
    figur('klem', 400);
    await connectTo(k.dataset.cidr);
    if (S.connected && kortLaast()) laasKort(true);
    nabeSier(T(`Hovedkort: ${k.dataset.navn}.`, `Main adapter: ${k.dataset.navn}.`), 'fornoyd');
    tegnKort(); tegnVei();
  });
  liste.addEventListener('click', (e) => {
    const r = e.target.closest('.an-rad');
    if (r) bruk(SK.rader[+r.dataset.i], {skann: true});
  });
  liste.addEventListener('mouseover', (e) => {
    if (e.target.closest('.an-over')) nabeKlasse('nervos', 1200);
  });
})();

/* ---------------------------------------------------------- the road */
SK.kort = [];
function kortNavn(ip) {
  const liste = (KORTVAKT.liste || []).length ? KORTVAKT.liste : SK.kort;
  return (liste.find(i => i.ip === ip) || {}).interface || '';
}
fetch('/api/interfaces').then(r => r.json()).then(d => { SK.kort = d.interfaces || []; tegnVei(); }).catch(() => {});

const gjenkobleKnapp = () => `<button type="button" class="vei-gjenkoble" id="gjenkobleBtn" title="${T('Binder kortene på nytt og søker igjen. Bruk den når et anlegg ikke dukker opp eller har sluttet å svare.', 'Binds the adapters again and looks once more. Use it when a site does not turn up or has stopped answering.')}"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5"/></svg>${T('Koble på nytt', 'Reconnect')}</button>`;

function tegnVei() {
  const el = $('veiLinje');
  if (!el) return;
  // The field may have been filled by the app, not typed: "check one" follows what is in it now
  if (typeof oppdaterDiagKjapp === 'function') oppdaterDiagKjapp();
  const las = kortLaast() ? String(loadPrefs().kortLast).split(/[/:]/)[0] : '';
  const ip = las || SK.rute?.ip || String(S.localAddr || '').split(/[/:]/)[0];
  const navn = las ? kortNavn(ip) : (SK.rute?.interface || kortNavn(ip));
  const modus = $('modeSel').value;
  const mtekst = modus === 'auto' ? '' : $('modeSel').selectedOptions[0]?.textContent.toLowerCase();
  // Every adapter in use as a chip, not just the main one: with two sites open, one
  // name would be wrong half of the time. The one the typed range will go through
  // is underlined, the main one is brighter.
  const aktive = S.connected ? (S.kort || []) : [];
  el.classList.toggle('flere', aktive.length > 0);
  if (aktive.length) {
    const ms = S.kortMs || {};
    // An adapter with nothing behind it is not worth a chip: only the ones the plant
    // is on, the main one and the one the typed range goes through.
    const vis = aktive.filter(k => k.primary || k.enheter || k.ip === (SK.rute && SK.rute.ip));
    const skjult = aktive.length - vis.length;
    const chips = vis.map(k => {
      const tips = [k.local_address, k.primary ? T('hovedkort', 'main adapter') : '', ms[k.ip] >= 300 ? T('treg lenke', 'slow link') : '', k.enheter ? `${k.enheter} ${T('enheter', 'devices')}` : '',
                    k.ip === (SK.rute && SK.rute.ip) ? T('området i feltet går hit', 'the range in the field goes here') : ''].filter(Boolean).join(', ');
      return `<button type="button" class="kort-brikke${k.primary ? ' hoved' : ''}${k.ip === (SK.rute && SK.rute.ip) ? ' rute' : ''}${ms[k.ip] >= 300 ? ' treg' : ''}" data-ip="${esc(k.ip)}" title="${esc(tips)}"><span>${esc(k.interface || k.ip)}</span>${ms[k.ip] ? `<em>${ms[k.ip]} ms</em>` : ''}</button>`;
    }).join('');
    const rest = skjult ? `<span class="kort-rest" title="${esc(aktive.filter(k => !vis.includes(k)).map(k => k.interface || k.ip).join(', ') + ': ' + T('åpent, ingen enheter', 'open, no devices'))}">+${skjult}</span>` : '';
    settRolig(el, `<div class="kort-rad">${chips}${rest}<span class="vei-tekst">${esc([mtekst, las ? T('låst', 'locked') : ''].filter(Boolean).join(', '))}</span>
      ${gjenkobleKnapp()}
      <button type="button" class="vei-endre">${SK.apen ? T('lukk', 'close') : T('endre', 'change')}</button></div>`);
    tegnBbmd();
    return;
  }
  settRolig(el, ip
    ? `<span class="vei-tekst">via <b>${esc(navn || ip)}</b>${navn ? ` <span class="mono">${esc(ip)}</span>` : ''} ${mtekst ? `, ${esc(mtekst)}` : ''}${las ? `, ${T('låst', 'locked')}` : ''}</span>
       ${S.connected ? gjenkobleKnapp() : ''}<button type="button" class="vei-endre">${SK.apen ? T('lukk', 'close') : T('endre', 'change')}</button>`
    : `<span class="vei-tekst">${T('Ingen nettverkskort i bruk', 'No adapter in use')}</span>
       <button type="button" class="vei-endre">${T('velg', 'pick')}</button>`);
  tegnBbmd();
}

async function tegnKort() {
  const boks = $('kpKort');
  if (!boks) return;
  let liste = KORTVAKT.liste || [];
  if (!liste.length) {
    try { liste = (await (await fetch('/api/interfaces')).json()).interfaces || []; } catch {}
  }
  const bundet = String(S.localAddr || '').split(/[/:]/)[0];
  const iBruk = new Set((S.kort || []).map(k => k.ip));
  boks.innerHTML = liste.map(k => `
    <button type="button" class="kp-rad${k.ip === bundet ? ' i-bruk' : ''}${iBruk.has(k.ip) ? ' aktiv' : ''}" data-cidr="${esc(k.cidr)}" data-navn="${esc(k.interface)}" title="${esc(k.cidr)}">
      <b>${esc(k.interface)}</b><span class="mono">${esc(k.ip)}</span>
      <span class="kp-merke">${k.ip === bundet ? T('hovedkort', 'main') : iBruk.has(k.ip) ? T('i bruk', 'in use') : (k.prefix === 32 ? 'VPN' : '')}</span>
    </button>`).join('') || `<div class="lite">${T('Fant ingen nettverkskort', 'No adapters found')}</div>`;
}

/* Round-trip time per adapter, from what NABE has already sent. Quiet when there is
   not enough traffic to say anything. */
async function hentKortMs() {
  if (!S.connected || document.hidden || (S.kort || []).length < 1) return;
  try {
    const d = await (await fetch('/api/trafikk?etter=999999999', {cache: 'no-store'})).json();
    const ut = {};
    // Only what the answers took: a timed-out request is no answer, and showing "8003 ms" for a silent plant misleads.
    for (const [ip, o] of Object.entries(d.kort || {})) {
      const svar = o.svar ?? o.antall, ms = o.svartid ?? o.snitt;
      if (svar >= 5 && ms != null) ut[ip] = Math.round(ms);
    }
    if (JSON.stringify(ut) !== JSON.stringify(S.kortMs || {})) { S.kortMs = ut; tegnVei(); }
  } catch { /* the next round tries again */ }
}
setInterval(() => { if (!document.hidden) hentKortMs(); }, 8000);

function tegnMaate() {
  const m = $('modeSel').value, vis = m === 'bbmd' || m === 'broadcast' ? m : 'auto';
  document.querySelectorAll('.kp-maate [data-maate]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.maate === vis)));
}
function settApen(apen) {
  SK.apen = apen;
  $('kortPanel').hidden = false;
  document.querySelector('.scanbox')?.classList.toggle('apen', apen);
  if (apen) { tegnKort(); tegnMaate(); }
  tegnVei();
}

/* BBMD only when it could matter: one bare address in the field, a site
   that was scanned that way, or the mode already set to it. */
function tegnBbmd() {
  const seg = $('bbmdSeg');
  if (!seg) return;
  const omr = parseRanges($('rangeInput').value);
  const enIp = omr.length === 1 && /^\d+\.\d+\.\d+\.\d+$/.test(omr[0]) && !!window.nabeStedsok.omraade(omr[0]);
  const modus = $('modeSel').value;
  const site = SK.anlegg.find(a => a.key === omr.slice().sort().join(' '));
  const vis = enIp || modus === 'bbmd' || site?.modus === 'bbmd';
  const var_ = !seg.hidden;
  seg.hidden = !vis;
  seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === (modus === 'bbmd' ? 'bbmd' : 'auto'))));
  if (vis && !var_ && enIp && modus !== 'bbmd') {
    nabeSier(T('Én IP. Er det BBMD-en, gir «Via BBMD» deg hele anlegget.',
      'One IP. If it is the BBMD, "Via BBMD" gets you all of it.'), null, 'bbmd-tips');
  }
}

/* -------------------------------------------------------- route guard
   kort_for already sends from the right adapter. This says when that was
   not what Windows would have done, because then "no answers" would have
   been a routing fault and not the plant. */
let ruteTimer = 0;
function sjekkRute() {
  clearTimeout(ruteTimer);
  ruteTimer = setTimeout(async () => {
    const omr = parseRanges($('rangeInput').value)[0] || '';
    if (!/^\d+\.\d+\.\d+\.\d+/.test(omr)) { SK.rute = null; SK.ruteFor = ''; visVakt(null); tegnVei(); return; }
    if (omr === SK.ruteFor) return;
    let r = null;
    try { r = await (await fetch('/api/route?target=' + encodeURIComponent(omr))).json(); } catch {}
    SK.ruteFor = omr;
    SK.rute = r && r.status === 'done' ? r : null;
    tegnVei();
    const las = kortLaast() ? String(loadPrefs().kortLast).split(/[/:]/)[0] : '';
    if (SK.rute && las && SK.rute.ip !== las) {
      visVakt('advar', T(
        `Kortet er låst til <b>${esc(kortNavn(las) || las)}</b>, men ${esc(omr)} rutes via <b>${esc(SK.rute.interface || SK.rute.ip)}</b>. Slå på automatisk valg i innstillinger om det ikke svarer.`,
        `The adapter is locked to <b>${esc(kortNavn(las) || las)}</b>, but ${esc(omr)} is routed via <b>${esc(SK.rute.interface || SK.rute.ip)}</b>. Turn automatic choice on in Settings if nothing answers.`));
      return;
    }
    const site = SK.anlegg.find(a => a.key.split(' ').includes(omr));
    if (SK.rute && SK.rute.windows && SK.rute.windows !== SK.rute.ip) {
      visVakt('advar', T(
        `Windows ville gått via <b>${esc(SK.rute.windows_interface || SK.rute.windows)}</b>. NABE bruker <b>${esc(SK.rute.interface || SK.rute.ip)}</b> i stedet.`,
        `Windows would have gone via <b>${esc(SK.rute.windows_interface || SK.rute.windows)}</b>. NABE uses <b>${esc(SK.rute.interface || SK.rute.ip)}</b> instead.`));
      nabeSier(T('Windows ville tatt feil vei. Ikke i dag.', 'Windows wanted the wrong way. Not today.'), 'skvatt', 'rute:' + omr);
    } else if (site && !site.naabar) {
      visVakt('av', T('Ingen kabel eller VPN går dit nå. Er tunnelen oppe?',
        'No cable or VPN goes there right now. Is the tunnel up?'));
    } else visVakt(null);
  }, 350);
}

function visVakt(type, html) {
  const el = $('rutevakt');
  if (!el) return;
  if (!type) { el.hidden = true; return; }
  el.className = 'rutevakt ' + type;
  el.innerHTML = html;
  if (el.hidden) { el.hidden = false; spill(el, 'inn', 400); }
}

/* What was typed is not an address. It is said under the field with what was probably meant already filled in, so Enter once
   more is a yes. The plant on screen stays: a slip of the finger used to take it away, look for nothing twice, and be
   remembered as a place. */
function mente(t) {
  const o = window.nabeStedsok.omraade;
  let m = /^(\d{1,3}(?:\.\d{1,3}){2})(?:\.(?:[*xX]|0)?)?\/?$/.exec(t);
  if (m && o(`${m[1]}.0/24`)) return `${m[1]}.0/24`;
  m = /^((?:\d{1,3}\.){3})(\d{1,3})-(?:\1)?(\d{1,3})$/.exec(t);
  return m && o(`${m[1]}${m[3]}-${m[2]}`) ? `${m[1]}${m[3]}-${m[2]}` : '';
}
window.nabeOmraadeGalt = function (liste) {
  const galt = liste.find((x) => !window.nabeStedsok.omraade(x));
  if (!galt) return false;
  const ny = mente(galt), felt = $('rangeInput');
  clearTimeout(ruteTimer);                              // the look at the route that is on its way would have taken the message with it
  visVakt('advar', ny
    ? T(`<b>${esc(galt)}</b> er ikke et helt område. Mente du <b>${esc(ny)}</b>? Enter skanner det.`, `<b>${esc(galt)}</b> is not a whole range. Did you mean <b>${esc(ny)}</b>? Enter scans it.`)
    : T(`<b>${esc(galt)}</b> er ikke en adresse. Skriv for eksempel 10.1.2.5, 10.1.2.0/24 eller 10.1.2.10-40.`, `<b>${esc(galt)}</b> is not an address. Type for example 10.1.2.5, 10.1.2.0/24 or 10.1.2.10-40.`));
  if (ny) felt.value = liste.map((x) => (x === galt ? ny : x)).join(', ');
  felt.focus(); felt.select();
  return true;
};
/* Asked before anything starts, and so put on last: every module that wraps itself around runScan has done so by now. */
window.addEventListener('load', () => {
  const _skann = runScan;
  runScan = function () {
    const t = medPunktum($('rangeInput').value.trim()), p = /^(\d+(?:\.\d+){3}):(\d{1,5})$/.exec(t);
    // An address with a port of its own is one device. A range has no port, and the scan found nothing there without saying why.
    if (p && window.nabeStedsok.omraade(p[1])) { if (p[2] !== '502') { diagApne(t, true); return Promise.resolve(); } $('rangeInput').value = p[1]; }
    if (t && !S._kunOmraade && !S._autoNeste && erIpTekst(t) && $('modeSel').value !== 'bbmd' && window.nabeOmraadeGalt(parseRanges(t))) return Promise.resolve();
    return _skann.apply(this, arguments);
  };
});

/* --------------------------------------------------------- the sites */
function naarKort(ts) {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const dager = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  if (dager <= 0) return T('i dag', 'today');
  if (dager === 1) return T('i går', 'yesterday');
  if (dager < 14) return T(`${dager} dager siden`, `${dager} days ago`);
  return d.toLocaleDateString(SPRAAK === 'en' ? 'en-GB' : 'no', {day: 'numeric', month: 'short'});
}

// The first range in the field, for the windows that search on their own. A name or half an address is not a range, and is not offered as one.
const forsteOmraade = () => { const x = ($('rangeInput') ? $('rangeInput').value : '').trim().split(/[\s,;]+/)[0]; return /^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2}|-\d{1,3}(\.\d{1,3}){0,3})?$/.test(x) ? x : ''; };
function erIpTekst(s) { return /^(?:[\d.\/\-\s,;*xX]+|\d+(?:\.\d+){3}:\d{1,5})$/.test(s); }

function treffAnlegg(q) {
  const ord = q.toLowerCase().split(/\s+/).filter(Boolean);
  return SK.anlegg.filter(a => {
    const tekst = [a.navn, a.key, ...(a.leverandorer || []).map(l => l[0]), ...(a.navnliste || [])]
      .join(' ').toLowerCase();
    return ord.every(o => tekst.includes(o));
  });
}

function byggRader() {
  const q = medPunktum($('rangeInput').value).trim();
  const ql = q.toLowerCase();
  const rader = [];
  if (ql === 'nabo') rader.push({type: 'nabo'});
  if (ql === '?') { rader.push({type: 'tips'}); return rader; }
  if (!q) {
    for (const a of SK.anlegg.slice(0, 5)) rader.push({type: 'anlegg', a});
    // Routes of the adapter in use that are not a site yet: usually the
    // building you have not scanned before.
    for (const r of (FORSLAG.data?.ruter || [])) {
      if (rader.length >= 7) break;
      if (SK.anlegg.some(a => a.key.split(' ').includes(r.cidr))) continue;
      rader.push({type: 'rute', r});
    }
    return rader;
  }
  const treff = erIpTekst(q)
    ? SK.anlegg.filter(a => a.key.includes(q.replace(/[\s,;]+$/, '')))
    : treffAnlegg(q);
  for (const a of treff.slice(0, 6)) rader.push({type: 'anlegg', a});
  if (!rader.length && !erIpTekst(q)) rader.push({type: 'ingen', q});
  return rader;
}

function radHtml(r, i) {
  const valgt = i === SK.valgt ? ' valgt' : '';
  if (r.type === 'nabo') return `<button type="button" class="an-rad${valgt}" data-i="${i}" role="option">
      <span class="an-navn"><span class="an-tittel">NABO</span>
      <span class="an-under">${T('bor ved siden av, åpner NABO', 'lives next door, opens NABO')}</span></span><span class="an-ip">127.0.0.1</span></button>`;
  if (r.type === 'tips') return `<div class="an-tips">${T(
      'Skriv en IP, et område (10.1.2.0/24, 10.1.2.10-40) eller navnet på et anlegg. ↓ velger, Enter skanner, Esc stopper, Ctrl+L hopper hit.',
      'Type an IP, a range (10.1.2.0/24, 10.1.2.10-40) or a site name. ↓ picks, Enter scans, Esc stops, Ctrl+L jumps here.')}</div>`;
  if (r.type === 'ingen') return `<div class="an-tips">${T(
      `Ingen anlegg heter «${esc(r.q)}». Skriv en IP for et nytt.`,
      `No site called "${esc(r.q)}". Type an IP for a new one.`)}</div>`;
  if (r.type === 'rute') return `<button type="button" class="an-rad${valgt}" data-i="${i}" role="option">
      <span class="an-navn"><span class="an-tittel mono">${esc(r.r.cidr)}</span>
      <span class="an-under">${r.r.egen ? T('eget nett, ikke skannet før', 'own subnet, not scanned yet')
        : T('rute gjennom kortet, ikke skannet før', 'routed through the adapter, not scanned yet')}</span></span></button>`;
  const a = r.a;
  // A site whose devices are on screen answered, whatever the route table says.
  const her = anleggErApent(a);
  const n = a.naabar || (her ? {interface: T('skannet nå', 'scanned now'), ip: ''} : null);
  const deler = [`${a.enheter} ${a.enheter === 1 ? T('enhet', 'device') : T('enheter', 'devices')}`, naarKort(a.sist)];
  if (a.overstyrt) deler.push(`<span class="an-over">${a.overstyrt} ${T('overstyrt', 'overridden')}</span>`);
  if (!n) deler.push(a.svarer === null ? T('spør anlegget', 'asking the site') : T('ingen rute nå', 'no route now'));
  else if (a.leverandorer?.length) deler.push(esc(a.leverandorer.map(l => `${l[0]} ${l[1]}`).join(', ')));
  const tittel = n ? T(`Nåbar via ${n.interface} ${n.ip}`, `Reachable via ${n.interface} ${n.ip}`)
    : T('Ingen kabel eller VPN går dit nå', 'No cable or VPN goes there right now');
  return `<button type="button" class="an-rad${valgt}${n ? '' : ' av'}${SK.naabar.get(a.key) === 'ny' ? ' ny-naabar' : ''}" data-i="${i}" role="option" title="${esc(tittel)}">
      <span class="an-navn"><span class="an-tittel">${esc(a.navn || a.key)}</span><span class="an-under">${deler.join(', ')}</span></span>
      ${a.navn ? `<span class="an-ip">${esc(a.key.split(' ')[0])}${a.key.includes(' ') ? ' …' : ''}</span>` : ''}</button>`;
}

/* The one site in the list is the one on screen: its range is in the field and
   its devices are listed below, so the row would only say it a third time. It
   comes back when the field has focus, where its name and "forget" are reached. */
function bareDetteAnlegget() {
  if (!S.devices.length || document.activeElement === $('rangeInput')) return false;
  const her = typeof asNokkel === 'function' ? asNokkel() : '';
  if (!her) return false;
  const anlegg = SK.rader.filter(r => r.type === 'anlegg');
  return anlegg.length > 0 && anlegg.length === SK.rader.length && anlegg.every(r => r.a && r.a.key === her);
}

/* What a text finds is there while you write it. With devices on the page and the hand somewhere else, the same devices stood
   listed twice, right above each other. */
const ferdigSkrevet = () => S.devices.length > 0 && document.activeElement !== $('rangeInput') && !!$('rangeInput').value.trim();

function klikkbarRad(r) { return r.type !== 'tips' && r.type !== 'ingen' && r.type !== 'ingen-treff'; }

function tegnListe() {
  const el = $('anleggListe');
  if (!el) return;
  const forrige = SK.rader.map(r => r.a?.key || r.type).join('|');
  SK.rader = byggRader();
  const klikkbare = SK.rader.filter(klikkbarRad).length;
  if (SK.valgt >= klikkbare) SK.valgt = klikkbare - 1;
  el.hidden = !SK.rader.length || document.body.classList.contains('skanner') || bareDetteAnlegget() || ferdigSkrevet();
  settRolig(el, (!$('rangeInput').value.trim() && SK.anlegg.length
    ? `<div class="an-hode">${T('Anlegg', 'Sites')}</div>` : '') + SK.rader.map(radHtml).join(''));
  // Rows come in one after another the first time, not on every keystroke.
  const naa = SK.rader.map(r => r.a?.key || r.type).join('|');
  if (naa !== forrige && SK.forste && !bevegelseAv()) {
    SK.forste = false;
    el.querySelectorAll('.an-rad').forEach((r, i) => {
      r.animate([{opacity: 0, transform: 'translateY(4px)'}, {opacity: 1, transform: 'none'}],
        {duration: 260, delay: 40 * i, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards'});
    });
  }
}

$('rangeInput').addEventListener('focus', () => tegnListe());
// After the click that took the focus has landed on a row, not before it.
$('rangeInput').addEventListener('blur', () => setTimeout(tegnListe, 200));
etter('renderDevices', () => { const el = $('anleggListe'); if (el && el.hidden !== (!SK.rader.length || document.body.classList.contains('skanner') || bareDetteAnlegget() || ferdigSkrevet())) tegnListe(); });

/* The list refreshes on its own every few seconds. What changed is what the
   app has to say: a site that just became reachable, or one that dropped. */
function anleggErApent(a) {
  if (!a || !S.devices.length) return false;
  const r = new Set(S.devices.map(d => d._range));
  return a.key.split(' ').every(x => r.has(x));
}

async function hentAnlegg() {
  if (document.hidden || S.scanJob) return;
  let d;
  try { d = await (await fetch('/api/anlegg', {cache: 'no-store'})).json(); } catch { return; }
  if (!d || d.status !== 'done') return;
  const forste = !SK.anlegg.length && !SK.lastet;
  SK.lastet = true;
  const ble = [], borte = [];
  for (const a of d.anlegg) {
    const var_ = SK.naabar.get(a.key);
    if (var_ === undefined) { SK.naabar.set(a.key, a.naabar ? 'ja' : 'nei'); continue; }
    if (a.naabar && var_ === 'nei') { ble.push(a); SK.naabar.set(a.key, 'ny'); }
    else if (!a.naabar && var_ !== 'nei') { borte.push(a); SK.naabar.set(a.key, 'nei'); }
    else if (a.naabar && var_ === 'ny') SK.naabar.set(a.key, 'ja');
  }
  SK.anlegg = d.anlegg;
  tegnListe();
  tegnBbmd();
  if (forste) proaktivStart();
  const tomt = !$('rangeInput').value.trim();
  if (ble.length) {
    const a = ble[0];
    figur('hopp', 550);
    if (tomt) {
      const i = SK.rader.findIndex(r => r.a?.key === a.key);
      if (i >= 0) { SK.valgt = i; tegnListe(); }
    }
    nabeSier(T(`${a.navn || a.key} er innen rekkevidde nå.${tomt ? ' Enter i feltet skanner.' : ''}`,
      `${a.navn || a.key} is in reach now.${tomt ? ' Enter in the field scans it.' : ''}`), 'fornoyd');
  } else if (borte.length && borte.length < 4) {
    figur('dukk', 450);
    nabeSier(T(`Mistet veien til ${borte[0].navn || borte[0].key}.`, `Lost the way to ${borte[0].navn || borte[0].key}.`), 'trist');
  }
}
setInterval(() => { if (!document.hidden) hentAnlegg(); }, 6000);
setTimeout(hentAnlegg, 600);

/* On start, once: the site you can reach, and what you left overridden. */
function proaktivStart() {
  const naabare = SK.anlegg.filter(a => a.naabar);
  // Only a site that is in reach and answers: a reminder about a plant you cannot get to is noise.
  const igjen = SK.anlegg.find(a => a.overstyrt && a.naabar && a.svarer !== false);
  setTimeout(() => {
    if (igjen) {
      nabeSier(T(`${igjen.overstyrt} ${igjen.overstyrt === 1 ? 'punkt står' : 'punkter står'} fortsatt overstyrt på ${igjen.navn || igjen.key}.`,
        `${igjen.overstyrt} ${igjen.overstyrt === 1 ? 'point is' : 'points are'} still overridden at ${igjen.navn || igjen.key}.`), 'nervos', 'igjen:' + igjen.key);
      return;
    }
    if (naabare.length === 1 && !$('rangeInput').value.trim() && !S.devices.length) {
      SK.valgt = SK.rader.findIndex(r => r.a?.key === naabare[0].key);
      tegnListe();
      nabeSier(T(`${naabare[0].navn || naabare[0].key} er nåbar. Enter i feltet, så er vi i gang.`,
        `${naabare[0].navn || naabare[0].key} is reachable. Enter in the field and we are off.`), 'fornoyd', 'start-naabar');
    }
  }, 4200);
  // Nothing typed after a while: the field suggests the reachable site in
  // its placeholder, a letter at a time.
  setTimeout(() => {
    const a = SK.anlegg.find(x => x.naabar);
    const ri = $('rangeInput');
    if (!a || ri.value || S.devices.length || document.activeElement === ri || bevegelseAv()) return;
    skrivPlassholder(ri, (a.navn || a.key) + ' ↵');
  }, 22000);
}

function skrivPlassholder(ri, tekst) {
  let i = 0;
  const steg = () => {
    if (ri.value) { ri.placeholder = T('IP, område eller navn', 'IP, range or name'); return; }
    ri.placeholder = tekst.slice(0, ++i);
    if (i < tekst.length) setTimeout(steg, 55 + Math.random() * 60);
    else setTimeout(() => { if (!ri.value) ri.placeholder = T('IP, område eller navn', 'IP, range or name'); }, 9000);
  };
  steg();
}

/* --------------------------------------------------------- picking one */
function bruk(r, {skann = false} = {}) {
  if (!r) return;
  if (r.type === 'nabo') {
    $('rangeInput').value = '';
    tegnListe();
    if (typeof aapneNabo === 'function') aapneNabo();
    return;
  }
  const v = r.type === 'rute' ? r.r.cidr : r.a.key.split(' ').join(', ');
  brukOmrade(v);
  SK.valgt = -1;
  sjekkRute();
  tegnListe();
  if (r.type === 'anlegg') {
    const a = r.a;
    if (!a.naabar) {
      figur('dukk', 450);
      const rad = $('anleggListe').querySelector('.an-rad');
      spill(rad, 'nei', 420);
      nabeSier(T(`Ingen vei til ${a.navn || a.key} nå. VPN-en er nok nede.`,
        `No way to ${a.navn || a.key} right now. The VPN is probably down.`), 'trist', 'ingen-vei:' + a.key);
      $('scanBtn').focus();
      return;
    }
    const dager = a.sist ? (Date.now() / 1000 - a.sist) / 86400 : 0;
    if (dager > 180) {
      figur('nys', 900);
      nabeSier(T(`Støvete. ${Math.round(dager)} dager siden sist.`, `Dusty. ${Math.round(dager)} days since last time.`), null, 'stov:' + a.key);
    }
  }
  if (skann && r.type === 'anlegg' && !$('scanBtn').disabled && !document.body.classList.contains('skanner')) runScan();
  else $('scanBtn').focus();
}

/* A name in the field becomes its ranges before the scan, so «hopp» and
   Skann does what it looks like it does. */
/* Nothing written is also an answer: everywhere NABE can reach right now. The sites that are known and in reach, and the
   networks this PC stands on. Never what lies behind a route nobody has asked for: that can be somebody else's building. */
function altINarheten() {
  const ut = SK.anlegg.filter(a => a.naabar).flatMap(a => a.key.split(' '));
  for (const r of (FORSLAG.data?.ruter || [])) if (r.egen && +r.cidr.split('/')[1] >= 22 && !/^(127|169\.254)\./.test(r.cidr)) ut.push(r.cidr);
  return [...new Set(ut)].slice(0, 8);
}
function oversettFelt() {
  const ri = $('rangeInput');
  const q = medPunktum(ri.value).trim();
  if (!q) {
    const alt = altINarheten();
    if (!alt.length) { spill(ri, 'hint', 900); ri.focus(); toast(T('Fant ikke noe nett å se etter enheter på. Skriv en IP eller et område.', 'Found no network to look for devices on. Type an IP or a range.')); return false; }
    brukOmrade(alt.join(', '));
    return true;
  }
  if (erIpTekst(q)) return true;
  const a = treffAnlegg(q)[0];
  if (!a) {
    spill(ri, 'nei', 420);
    nabeSier(T(`Kjenner ikke «${q}». Skriv en IP, så husker jeg den etterpå.`,
      `I do not know "${q}". Type an IP and I will remember it afterwards.`), null);
    return false;
  }
  brukOmrade(a.key.split(' ').join(', '));
  return true;
}


/* ------------------------------------------------------- the keyboard */
$('rangeInput').onkeydown = (e) => {
  const klikkbare = SK.rader.filter(klikkbarRad);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!klikkbare.length) return;
    e.preventDefault();
    const ned = e.key === 'ArrowDown';
    SK.valgt = Math.max(-1, Math.min(klikkbare.length - 1, SK.valgt + (ned ? 1 : -1)));
    SK.tastatur = true;
    blikk(ned ? 0.6 : -0.6, ned ? 2.4 : 0.8, 700);
    tegnListe();
    $('anleggListe').querySelector('.an-rad.valgt')?.scrollIntoView({block: 'nearest'});
    return;
  }
  if (e.key === 'Escape') {
    if (S.scanJob) { e.preventDefault(); cancelScan(); figur('dukk', 450); return; }
    if (SK.valgt >= 0) { e.preventDefault(); SK.valgt = -1; tegnListe(); }
    return;
  }
  if (e.key !== 'Enter' || $('scanBtn').disabled) return;
  e.preventDefault();
  if (SK.tastatur && !loadPrefs().tastaturRos) {
    savePrefs({tastaturRos: true});
    setTimeout(() => nabeSier(T('Tastatur. Respekt.', 'Keyboard. Respect.'), 'fornoyd'), 400);
  }
  if (SK.valgt >= 0 && klikkbare[SK.valgt]) {
    const r = klikkbare[SK.valgt];
    bruk(r, {skann: true});
    if (r.type === 'rute') runScan();
    return;
  }
  runScan();
};

document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'l' || e.altKey) return;
  e.preventDefault();
  const ri = $('rangeInput');
  ri.focus(); ri.select();
  spill(ri, 'sveip', 600);
  blikk(-1, 2.4, 800);
});

/* ------------------------------------------------------- the field */
function spill(el, k, ms) {
  if (!el || bevegelseAv()) return;
  el.classList.remove(k);
  void el.offsetWidth;
  el.classList.add(k);
  setTimeout(() => el.classList.remove(k), ms);
}

(function koblFelt() {
  const ri = $('rangeInput');
  let forrigeTreff = '';
  ri.addEventListener('input', () => {
    SK.valgt = -1;
    SK.tastatur = false;
    // He watches you type, and nods when it turns into a site he knows.
    if (Date.now() - SK.sistSkrevet > 1500) blikk(-0.8, 2.4, 1400);
    SK.sistSkrevet = Date.now();
    tegnListe();
    sjekkRute();
    tegnBbmd();
    const q = ri.value.trim();
    const treff = q && !erIpTekst(q) ? treffAnlegg(q) : [];
    const n = treff.length === 1 ? treff[0].key : '';
    if (n && n !== forrigeTreff) figur('nikk', 520);
    if (!treff.length && q.length > 3 && !erIpTekst(q) && q.toLowerCase() !== 'nabo') figur('lurer', 900);
    forrigeTreff = n;
  });
  ri.addEventListener('paste', (e) => {
    const tekst = (e.clipboardData || window.clipboardData)?.getData('text') || '';
    const adr = hentAdresser(tekst);
    if (!adr || !adr.length) return;
    // nabe-finn has already cleaned it; this is only the reaction.
    setTimeout(() => {
      spill(ri, 'ryddet', 700);
      figur('hikk', 240);
      if (/255\.\d+\.\d+\.\d+/.test(tekst)) nabeSier(T('Spiste masken. Smakte 255.', 'Ate the mask. Tasted like 255.'), 'fornoyd', 'maske');
      else if (adr.length > 2) nabeSier(T(`${adr.length} adresser plukket ut av teksten.`, `${adr.length} addresses picked out of the text.`), 'fornoyd', 'plukk');
    }, 0);
  });
  const knappTips = () => { $('scanBtn').title = ri.value.trim() || S.scanJob ? '' : T('Tomt felt: ser etter enheter overalt der PC-en når', 'Empty field: looks for devices everywhere this PC can reach'); };
  $('scanBtn').addEventListener('mouseenter', knappTips);
  $('modeSel').addEventListener('change', tegnVei);
  // The routes are rows in the list now; the placeholder says what to type.
  const _forslag = tegnForslag;
  tegnForslag = function () {
    const r = _forslag.apply(this, arguments);
    if (!ri.placeholder.endsWith('↵')) ri.placeholder = T('IP, område eller navn', 'IP, range or name');
    tegnListe();
    return r;
  };
  const _sprak = settSprak;
  settSprak = function () {
    const r = _sprak.apply(this, arguments);
    ri.placeholder = T('IP, område eller navn', 'IP, range or name');
    tegnVei(); tegnListe();
    return r;
  };
  const _status = refreshStatus;
  refreshStatus = async function () {
    const r = await _status.apply(this, arguments);
    tegnVei();
    return r;
  };
  tegnVei();
})();

/* ----------------------------------------------- progress in the field */
const _skannEtt = scanOneRange;
scanOneRange = function (subnet, mode, thorough, onProgress) {
  return _skannEtt.call(this, subnet, mode, thorough, (j) => {
    onProgress(j);
    if (!window.nabeAdressekart) return;
    window.nabeAdressekart.framdrift(subnet, j);
    window.nabeAdressekart.funn(j.devices);
  });
};

const _skannStart = runScan;
runScan = async function () {
  const ri = $('rangeInput');
  if (!oversettFelt()) return;
  SK.avbrutt = false;
  SK.svar = 0; SK.t0 = performance.now();
  const boks = document.querySelector('.scanbox');
  boks?.classList.add('skanner-na');
  $('anleggListe').hidden = true;
  if (window.nabeAdressekart) window.nabeAdressekart.start(parseRanges(ri.value));
  // Late scans: the lights are on next door too.
  const t = new Date().getHours();
  const hus = $('naboHus');
  if (hus && (t >= 22 || t < 5)) hus.classList.add('lys');
  const nokkel = parseRanges(ri.value).sort().join(' ');
  SK.skannIDag[nokkel] = (SK.skannIDag[nokkel] || 0) + 1;
  if (SK.skannIDag[nokkel] === 5) nabeSier(T('Femte gang på dette anlegget i dag. Glemt noe?', 'Fifth time at this site today. Forgot something?'), null, 'femte:' + nokkel);
  try { return await _skannStart.apply(this, arguments); }
  finally {
    boks?.classList.remove('skanner-na');
    hus?.classList.remove('lys');
    if (window.nabeAdressekart) { window.nabeAdressekart.funn(S.devices); window.nabeAdressekart.slutt(); }
    if (!S.devices.length) spill(ri, 'nei', 420);
    tegnListe();
  }
};
const _skannAvbryt = cancelScan;
cancelScan = function () { SK.avbrutt = true; return _skannAvbryt.apply(this, arguments); };

/* ------------------------------------------------ compared with last time
   The site memory has the controllers that answered last time. A building
   that comes back complete gets a nod, one with a controller missing gets
   named - that is the one to walk over to. */
const _skannHusk = husk;
husk = async function (omraader, enheter) {
  const key = (omraader || []).map(r => r.trim()).filter(Boolean).sort().join(' ');
  const foer = MINNE[key];
  const r = await _skannHusk.apply(this, arguments);
  const naa = enheter || [];
  if (naa.length && !SK.avbrutt) {
    if (!foer) {
      const hus = $('naboHus');
      if (hus && !bevegelseAv()) { hus.classList.add('puff'); setTimeout(() => hus.classList.remove('puff'), 1600); }
      nabeSier(T('Nytt anlegg. Naboen skriver det i boka.', 'A new site. The neighbour writes it down.'), 'fornoyd');
    } else {
      const gamle = new Set((foer.enheter || []).map(d => d.address));
      const nye = new Set(naa.map(d => d.address));
      const mangler = (foer.enheter || []).filter(d => !nye.has(d.address));
      const ekstra = naa.filter(d => !gamle.has(d.address));
      if (mangler.length && mangler.length <= 5) {
        nabeSier(T(`Mangler ${mangler.length} fra sist: ${mangler.map(d => enhNavn(d) || d.address).slice(0, 3).join(', ')}.`,
          `${mangler.length} missing since last time: ${mangler.map(d => enhNavn(d) || d.address).slice(0, 3).join(', ')}.`), 'nervos');
      } else if (ekstra.length && !mangler.length) {
        figur('dans', 1200);
        nabeSier(T(`+${ekstra.length} siden sist. Noen har vært her.`, `+${ekstra.length} since last time. Someone has been here.`), 'skvatt');
      } else if (!mangler.length && naa.length === gamle.size && naa.length > 1) {
        nabeSier(T(`Alle ${naa.length} er der. Som sist.`, `All ${naa.length} are there. Same as last time.`), 'fornoyd', 'komplett:' + key);
      }
    }
  }
  setTimeout(hentAnlegg, 300);
  return r;
};

tegnListe();

/* ----------------------------------------------- automatic adapter choice
   On: NABE moves to the adapter an address is routed through. Off: the one you
   picked by hand stays, whatever Windows prefers. */
function syncKortAuto() {
  const b = $('kortAutoBtn');
  if (!b) return;
  const auto = !kortLaast();
  b.classList.toggle('on', auto);
  $('kortAutoState').textContent = auto ? T('på', 'on') : T('av', 'off');
}
if ($('kortAutoBtn')) {
  $('kortAutoBtn').onclick = () => {
    if (kortLaast()) {
      savePrefs({kortLast: ''});
      toast(T('NABE velger kort etter hvor adressen rutes', 'NABE picks the adapter by where the address is routed'));
    } else if (S.connected) laasKort();
    syncKortAuto(); tegnVei();
  };
  etter('syncMenuStates', syncKortAuto);
  syncKortAuto();
}
