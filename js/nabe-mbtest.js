/* NABE - Modbus-testeren.
   Ett vindu for å prøve seg fram mot en enhet uten registerkart: velg funksjon, enhet, start og antall, les én gang
   eller med jevne mellomrom, og se de samme registrene tolket på alle vanlige måter. Bare lesing. */
'use strict';

(function mbtest() {
  const FUNKSJONER = [
    [3, ['03 Holding-registre', '03 Holding registers'], 40001],
    [4, ['04 Input-registre', '04 Input registers'], 30001],
    [1, ['01 Coils', '01 Coils'], 1],
    [2, ['02 Diskrete innganger', '02 Discrete inputs'], 10001],
  ];
  const TOLK = [['u16', 'u16'], ['s16', 's16'], ['hex', 'hex'], ['bin', ['bit', 'bits']], ['u32', 'u32'], ['s32', 's32'], ['f32', ['flyttall', 'float']]];
  const ORDEN = ['ABCD', 'CDAB', 'BADC', 'DCBA'];
  const $$ = (s) => lag.querySelector(s);
  const V = Object.assign({host: '', port: 502, unit: 1, fn: 3, start: 0, antall: 10, framing: 'tcp', hvert: 1, tolk: 'u16'}, loadPrefs().mbTest || {});
  let gaar = false, tid = null, forrige = null, ord = null, tell = {sendt: 0, svar: 0, feil: 0, ms: null}, melding = '';

  const lag = document.createElement('div');
  lag.id = 'mbTestOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);

  const nokkel = () => `${V.host}:${V.port}/${V.unit}/${V.fn}`;
  const navnene = () => (loadPrefs().mbNavn || {})[nokkel()] || {};

  /* ---------------------------------------------------------- tolkingene */
  function tolk(words, i, type, orden) {
    if (type === 'u16' || type === 's16' || type === 'hex' || type === 'bin') {
      let w = words[i];
      if (orden === 'DCBA' || orden === 'BADC') w = ((w & 255) << 8) | (w >> 8);
      if (type === 'hex') return w.toString(16).toUpperCase().padStart(4, '0');
      if (type === 'bin') return w.toString(2).padStart(16, '0').replace(/(.{4})(?=.)/g, '$1 ');
      return String(type === 's16' && w > 32767 ? w - 65536 : w);
    }
    if (i + 1 >= words.length) return '';
    const a = words[i] >> 8, b = words[i] & 255, c = words[i + 1] >> 8, d = words[i + 1] & 255;
    const rekke = {ABCD: [a, b, c, d], CDAB: [c, d, a, b], BADC: [b, a, d, c], DCBA: [d, c, b, a]}[orden];
    const v = new DataView(new Uint8Array(rekke).buffer);
    if (type === 'u32') return String(v.getUint32(0));
    if (type === 's32') return String(v.getInt32(0));
    const f = v.getFloat32(0);
    if (!Number.isFinite(f)) return '—';
    const t = Math.abs(f) >= 1e9 || (f !== 0 && Math.abs(f) < 1e-4) ? f.toExponential(3) : String(+f.toFixed(4));
    return t.replace('.', T(',', '.'));
  }
  const bred = () => V.tolk === 'u32' || V.tolk === 's32' || V.tolk === 'f32';
  const kolonner = () => (V.fn < 3 ? [''] : bred() ? ORDEN : ['ABCD', 'DCBA']);
  const kolNavn = (o) => (V.fn < 3 ? T('Verdi', 'Value') : bred() ? o : o === 'ABCD' ? T('Verdi', 'Value') : T('Byttet byte', 'Bytes swapped'));
  const celle = (i, o) => (V.fn < 3 ? (ord[i] ? '1  ' + T('på', 'on') : '0  ' + T('av', 'off')) : tolk(ord, i, V.tolk, o));
  const modicon = (i) => String(FUNKSJONER.find((f) => f[0] === V.fn)[2] + V.start + i).padStart(5, '0');

  /* ---------------------------------------------------------- tegningen */
  function tabell() {
    if (!ord) return `<p class="sp-meta">${T('Ingenting lest ennå.', 'Nothing read yet.')}</p>`;
    const navn = navnene(), kol = kolonner(), steg = bred() && V.fn >= 3 ? 2 : 1;
    let rader = '';
    for (let i = 0; i < ord.length; i += steg) {
      const adr = V.start + i;
      const endret = forrige && (forrige[i] !== ord[i] || (steg === 2 && forrige[i + 1] !== ord[i + 1]));
      rader += `<tr${endret ? ' class="mt-endret"' : ''}><td>${adr}</td><td class="mt-dim">${modicon(i)}</td>${kol.map((o) => `<td class="mt-tall">${esc(celle(i, o))}</td>`).join('')}
        <td><input class="field mt-navn" data-adr="${adr}" value="${esc(navn[adr] || '')}" aria-label="${T('Navn på register', 'Name of register')} ${adr}" spellcheck="false"></td></tr>`;
    }
    return `<div class="sp-tab"><table class="mt-tab"><thead><tr><th>${T('Adresse', 'Address')}</th><th>${T('Register', 'Register')}</th>${kol.map((o) => `<th>${kolNavn(o)}</th>`).join('')}<th>${T('Navn', 'Name')}</th></tr></thead><tbody>${rader}</tbody></table></div>`;
  }
  function tellere() {
    return `<span>${T('Sendt', 'Sent')} <b>${tell.sendt}</b></span><span>${T('Svar', 'Replies')} <b>${tell.svar}</b></span><span>${T('Feil', 'Errors')} <b>${tell.feil}</b></span><span>${T('Svartid', 'Reply time')} <b>${tell.ms === null ? '—' : tell.ms + ' ms'}</b></span>`;
  }
  function oppdater() {
    $$('.mt-tellere').innerHTML = tellere();
    $$('.mt-melding').textContent = melding;
    $$('[data-mt="poll"]').textContent = gaar ? T('Stopp', 'Stop') : T('Les jevnlig', 'Poll');
    // A name being typed survives the next reading: the field is found again, with the cursor where it was.
    const skriver = document.activeElement?.classList.contains('mt-navn') ? document.activeElement : null;
    const hvor = skriver && [skriver.dataset.adr, skriver.selectionStart, skriver.selectionEnd];
    $$('.mt-svar').innerHTML = tabell();
    const igjen = hvor && $$(`.mt-navn[data-adr="${hvor[0]}"]`);
    if (igjen) { igjen.focus({preventScroll: true}); igjen.setSelectionRange(hvor[1], hvor[2]); }
  }
  const felt = (navn, html, kl = '') => `<label class="mt-felt ${kl}"><span>${navn}</span>${html}</label>`;
  const tall = (k, min, max) => `<input class="field" data-felt="${k}" type="number" min="${min}" max="${max}" value="${V[k]}">`;
  const valg = (k, l) => `<select class="field" data-felt="${k}">${l.map(([v, n]) => `<option value="${v}"${String(V[k]) === String(v) ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
  function tegn() {
    lag.innerHTML = `<div class="gs-modal sp-modal mt-modal"><div class="gs-head"><span class="gd-tittel">${T('Modbus-tester', 'Modbus tester')}</span>
      <button class="gs-close" style="margin-left:auto"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="sp-kropp">
        <div class="mt-skjema">
          ${felt(T('IP-adresse', 'IP address'), `<input class="field" data-felt="host" value="${esc(V.host)}" placeholder="192.168.1.50" spellcheck="false">`, 'mt-bred')}
          ${felt('Port', tall('port', 1, 65535))}
          ${felt(T('Overføring', 'Transport'), valg('framing', [['tcp', 'Modbus TCP'], ['rtu', T('RTU over TCP', 'RTU over TCP')]]))}
          ${felt(T('Enhet (slave)', 'Unit (slave)'), tall('unit', 0, 255))}
          ${felt(T('Funksjon', 'Function'), valg('fn', FUNKSJONER.map(([n, t]) => [n, T(...t)])), 'mt-bred')}
          ${felt(T('Startadresse', 'Start address'), tall('start', 0, 65535))}
          ${felt(T('Antall', 'Count'), tall('antall', 1, 125))}
          ${felt(T('Tolk som', 'Read as'), valg('tolk', TOLK.map(([v, n]) => [v, Array.isArray(n) ? T(...n) : n])))}
          ${felt(T('Sekunder mellom', 'Seconds between'), tall('hvert', 0.2, 60))}
        </div>
        <div class="mt-rad"><button type="button" class="btn primary" data-mt="les">${T('Les én gang', 'Read once')}</button>
          <button type="button" class="btn" data-mt="poll"></button>
          <button type="button" class="btn" data-mt="kopier">${T('Kopier tabellen', 'Copy table')}</button>
          <div class="mt-tellere"></div></div>
        <p class="mt-melding" role="status"></p>
        <div class="mt-svar"></div>
      </div></div>`;
    oppdater();
  }

  /* ---------------------------------------------------------- lesingen */
  async function les() {
    if (!String(V.host).trim()) { melding = T('Skriv inn IP-adressen til enheten.', 'Enter the IP address of the device.'); oppdater(); return false; }
    const spurt = nokkel() + V.start + V.antall;
    tell.sendt++;
    let d;
    try {
      d = await (await fetch('/api/modbus/test', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({host: V.host.trim(), port: +V.port, unit: +V.unit, funksjon: +V.fn, start: +V.start, antall: +V.antall, framing: V.framing})})).json();
    } catch { d = {status: 'error', error: T('Fikk ikke kontakt med NABE.', 'Could not reach NABE.')}; }
    if (lag.hidden || spurt !== nokkel() + V.start + V.antall) return true;
    if (d.status === 'done') {
      tell.svar++; tell.ms = d.ms; melding = '';
      forrige = ord && ord.length === d.verdier.length ? ord : null;
      ord = d.verdier;
    } else { tell.feil++; melding = d.error || T('Lesingen feilet.', 'The read failed.'); }
    oppdater();
    return true;
  }
  async function runde() {
    if (!gaar) return;
    if (!(await les())) gaar = false;
    if (gaar) tid = setTimeout(runde, Math.max(0.2, +V.hvert || 1) * 1000);
    oppdater();
  }
  function stopp() { gaar = false; clearTimeout(tid); }
  function slipp() {
    if (!tell.sendt) return;
    fetch('/api/modbus/test/slipp', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({host: V.host.trim(), port: +V.port, framing: V.framing})}).catch(() => {});
  }
  function lukk() { if (lag.hidden) return; stopp(); slipp(); lag.hidden = true; }

  lag.addEventListener('click', (e) => {
    if (e.target === lag || e.target.closest('.gs-close')) return lukk();
    const b = e.target.closest('[data-mt]');
    if (!b) return;
    if (b.dataset.mt === 'les') { stopp(); les(); }
    else if (b.dataset.mt === 'poll') { if (gaar) { stopp(); oppdater(); } else { gaar = true; runde(); } }
    else if (b.dataset.mt === 'kopier') {
      const t = lag.querySelector('.mt-tab');
      if (!t) return;
      const tekst = [...t.rows].map((r) => [...r.cells].map((c) => c.querySelector('input')?.value ?? c.textContent.trim()).join('\t')).join('\r\n');
      navigator.clipboard.writeText(tekst).then(() => toast(T('Tabellen er kopiert.', 'Table copied.')), () => toast(T('Kunne ikke kopiere.', 'Could not copy.')));
    }
  });
  lag.addEventListener('input', (e) => {
    const n = e.target.closest('.mt-navn');
    if (n) {
      const alle = loadPrefs().mbNavn || {};
      const her = alle[nokkel()] = alle[nokkel()] || {};
      if (n.value) her[n.dataset.adr] = n.value; else delete her[n.dataset.adr];
      savePrefs({mbNavn: alle});
    }
  });
  lag.addEventListener('change', (e) => {
    const f = e.target.closest('[data-felt]');
    if (!f) return;
    const k = f.dataset.felt;
    if (k === 'host' || k === 'port' || k === 'framing') slipp();
    let v = f.type === 'number' ? Math.min(+f.max, Math.max(+f.min, +f.value || 0)) : k === 'fn' ? +f.value : f.value.trim();
    V[k] = v;
    if (f.type === 'number') f.value = v;
    savePrefs({mbTest: V});
    // What is on screen belongs to the old question.
    if (k !== 'tolk' && k !== 'hvert') { ord = forrige = null; tell = {sendt: 0, svar: 0, feil: 0, ms: null}; melding = ''; }
    oppdater();
  });
  lag.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); lukk(); }
    else if (e.key === 'Enter' && e.target.matches('input[data-felt]')) { e.target.dispatchEvent(new Event('change', {bubbles: true})); stopp(); les(); }
  });
  // Other parts of NABE close an overlay by hiding it: the polling stops with it.
  new MutationObserver(() => { if (lag.hidden && gaar) { stopp(); slipp(); } }).observe(lag, {attributes: true, attributeFilter: ['hidden']});

  window.aapneModbusTester = () => {
    const d = S.activeDev && S.activeDev.protocol === 'modbus' && /^m([br]):([^:/]+):(\d+)\/(\d+)$/.exec(S.activeDev.address);
    if (d) Object.assign(V, {framing: d[1] === 'r' ? 'rtu' : 'tcp', host: d[2], port: +d[3], unit: +d[4]});
    ord = forrige = null; tell = {sendt: 0, svar: 0, feil: 0, ms: null}; melding = '';
    tegn();
    lag.hidden = false;
    $$('[data-felt="host"]').focus();
  };
  const knapp = document.getElementById('mbTestBtn');
  if (knapp) knapp.onclick = () => { closeMenus(); window.aapneModbusTester(); };
})();
