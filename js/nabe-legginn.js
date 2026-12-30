/* NABE - legg inn enheter for hånd.
   Skannet finner det som svarer på Who-Is. En enhet bak en ruter eller på et nett
   Who-Is ikke når, legges inn med adresse (IP, eller nettnummer og MAC) og
   instans. Har anlegget en Niagara-stasjon, står hele enhetslista der allerede:
   en BQL-spørring gir den, og linjene limes inn her. Hver enhet spørres før den
   havner i lista, så det som ikke svarer, vises som det. */
'use strict';

(function leggInn() {
  const BQL = "station:|slot:/Drivers|bql:select parent.displayName as 'folder', displayName as 'name', address, config.deviceObject.objectId as 'id' from bacnet:BacnetDevice";

  /* "10.0.0.5", "10.0.0.5:47809", "5:12", "5:0x0c" eller seks hex-byte (IP og port). Ellers null: aldri gjett. */
  function tolkAdresse(raa) {
    let s = String(raa || '').trim().replace(/^"|"$/g, '');
    if (!s) return null;
    const hex = s.split(/[\s:.-]+/);
    if (hex.length === 6 && hex.every(h => /^[0-9a-f]{2}$/i.test(h))) {
      const b = hex.map(h => parseInt(h, 16));
      const port = b[4] * 256 + b[5];
      return b.slice(0, 4).join('.') + (port === 47808 ? '' : ':' + port);
    }
    let m = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(0x[0-9a-f]{1,4}|\d{1,5}))?$/i.exec(s);
    if (m) {
      if (m[1].split('.').some(x => +x > 255)) return null;
      const port = m[2] ? Number(m[2]) : 47808;
      if (port < 1 || port > 65535) return null;
      return m[1] + (port === 47808 ? '' : ':' + port);
    }
    m = /^(\d{1,5}):(0x[0-9a-f]+|\d{1,3})$/i.exec(s);
    if (m && +m[1] >= 1 && +m[1] <= 65534) return `${+m[1]}:${m[2].toLowerCase()}`;
    return null;
  }
  const tolkInstans = (raa) => {
    const m = /(\d+)\s*"?\s*$/.exec(String(raa || ''));
    return m && +m[1] < 4194303 ? +m[1] : null;
  };

  function delLinje(linje, skille) {
    const ut = [''];
    let i = 0, sitat = false;
    for (; i < linje.length; i++) {
      const c = linje[i];
      if (c === '"') { sitat = !sitat; continue; }
      if (c === skille && !sitat) ut.push(''); else ut[ut.length - 1] += c;
    }
    return ut.map(x => x.trim());
  }
  /* Linjer "mappe;navn;adresse;id" (også komma eller tabulator, slik Niagara eksporterer). */
  function tolkNiagara(tekst) {
    const enheter = [], uforstatt = [];
    for (const linje of String(tekst || '').split(/\r?\n/)) {
      if (!linje.trim()) continue;
      const skille = ['\t', ';', ','].find(s => delLinje(linje, s).length >= 4);
      const f = skille ? delLinje(linje, skille) : null;
      if (f && /^folder$/i.test(f[0])) continue;
      const adresse = f && tolkAdresse(f[2]);
      const instans = f && tolkInstans(f[3]);
      if (!adresse || instans === null) { uforstatt.push(linje.trim()); continue; }
      enheter.push({mappe: f[0], navn: f[1], address: adresse, device_instance: instans});
    }
    return {enheter, uforstatt};
  }

  /* Where in the list it lands: the /24, or for a network behind a router the plant the router stands in. With one plant open it is that
     one. A key has no spaces, for a plant of several ranges is written with them between, and says the same in both languages. */
  function omraadeFor(adresse) {
    const m = /^(\d+\.\d+\.\d+)\.\d+/.exec(adresse);
    if (m) return m[1] + '.0/24';
    const nett = adresse.split(':')[0], r = (S.rutere || []).find((x) => x.nett.map(String).includes(nett)), d = r && S.devices.find((x) => x.address === r.ruter);
    const samme = S.devices.find((x) => x._range && String(x.address).startsWith(nett + ':')), apne = new Set(S.devices.map((x) => x._range).filter(Boolean));
    return (samme && samme._range) || (d && d._range) || (apne.size === 1 ? [...apne][0] : `${nett}:*`);
  }

  const lag = document.createElement('div');
  lag.id = 'leggInnOverlay';
  lag.className = 'gs-overlay';
  lag.setAttribute('role', 'dialog');
  lag.setAttribute('aria-modal', 'true');
  lag.hidden = true;
  document.body.append(lag);

  let fane = 'en', limt = '', av = new Set(), opptatt = false;
  const lukk = () => { lag.hidden = true; };

  function skjelett() {
    lag.innerHTML = `<div class="gs-modal li-modal"><div class="gs-head"><span class="gd-tittel">${T('Legg inn enhet', 'Add device')}</span>
        <button type="button" class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="ur-faner"><button type="button" data-f="en">${T('Én enhet', 'One device')}</button><button type="button" data-f="niagara">${T('Fra Niagara', 'From Niagara')}</button></div>
      <div class="ek-innhold" id="liKropp"></div></div>`;
    lag.querySelector('.gs-close').onclick = lukk;
    lag.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { fane = b.dataset.f; tegn(); });
  }

  function tegn() {
    lag.querySelectorAll('[data-f]').forEach(b => b.classList.toggle('sel', b.dataset.f === fane));
    const k = $('liKropp');
    if (fane === 'en') {
      k.innerHTML = `<div class="ur-note">${T('IP-adresse, eller nettnummer og MAC for en enhet bak en BACnet-ruter (MS/TP og lignende).',
        'IP address, or network number and MAC for a device behind a BACnet router (MS/TP and the like).')}</div>
        <label class="ur-felt">${T('Adresse', 'Address')}<input class="field" id="liAdr" placeholder="10.0.0.25  /  5:12" spellcheck="false"></label>
        <label class="ur-felt">${T('Enhetsinstans', 'Device instance')}<input class="field" id="liInst" inputmode="numeric" placeholder="${T('Kan stå tom for en IP-adresse', 'May be empty for an IP address')}"></label>
        <div id="liSvar" class="li-svar"></div>
        <div class="op-knapper"><button type="button" class="btn primary" id="liKjor">${T('Spør og legg inn', 'Ask and add')}</button></div>`;
      $('liKjor').onclick = () => {
        const adresse = tolkAdresse($('liAdr').value);
        const tekst = $('liInst').value.trim();
        const inst = tekst ? tolkInstans(tekst) : null;
        if (!adresse) return toast(T('Skjønner ikke adressen. Skriv 10.0.0.25 eller 5:12.', 'Cannot read the address. Write 10.0.0.25 or 5:12.'), 'err');
        if (tekst && inst === null) return toast(T('Instansen må være et tall under 4194303.', 'The instance must be a number below 4194303.'), 'err');
        if (inst === null && !/^\d+\.\d+/.test(adresse)) return toast(T('Bak en ruter må du oppgi instansen.', 'Behind a router the instance is required.'), 'err');
        spor([{address: adresse, device_instance: inst}]);
      };
      return;
    }
    k.innerHTML = `<div class="ur-note">${T('Kjør spørringen i Niagara (høyreklikk stasjonen, Go To, lim inn), eksporter resultatet som CSV eller kopier radene, og lim dem inn her.',
        'Run the query in Niagara (right-click the station, Go To, paste), export the result as CSV or copy the rows, and paste them here.')}</div>
      <div class="li-bql"><code>${esc(BQL)}</code><button type="button" class="btn" id="liKopier">${T('Kopier', 'Copy')}</button></div>
      <textarea class="field li-lim" id="liLim" spellcheck="false" placeholder="mappe;navn;10.0.0.25;device:1001"></textarea>
      <div id="liListe"></div><div id="liSvar" class="li-svar"></div>
      <div class="op-knapper"><button type="button" class="btn primary" id="liKjor"></button></div>`;
    $('liLim').value = limt;
    $('liKopier').onclick = () => navigator.clipboard.writeText(BQL)
      .then(() => toast(T('Spørringen er kopiert', 'Query copied'))).catch(() => toast(T('Kunne ikke kopiere. Merk teksten for hånd.', 'Could not copy. Select the text by hand.'), 'err'));
    $('liLim').oninput = () => { limt = $('liLim').value; av = new Set(); liste(); };
    $('liKjor').onclick = () => spor(valgte());
    liste();
  }

  const valgte = () => tolkNiagara(limt).enheter.filter(e => !av.has(e.mappe));
  function liste() {
    const r = tolkNiagara(limt);
    const mapper = new Map();
    for (const e of r.enheter) mapper.set(e.mappe, (mapper.get(e.mappe) || 0) + 1);
    $('liListe').innerHTML = (mapper.size ? `<div class="li-mapper">` + [...mapper].map(([m, n]) =>
        `<label class="ek-valg"><input type="checkbox" data-m="${esc(m)}"${av.has(m) ? '' : ' checked'}><span>${esc(m || T('Uten mappe', 'No folder'))} <small style="display:inline">${n}</small></span></label>`).join('') + '</div>' : '')
      + (r.uforstatt.length ? `<div class="ur-note">${r.uforstatt.length === 1 ? T('1 linje ble ikke forstått og tas ikke med:', '1 line was not understood and is left out:') : T(`${r.uforstatt.length} linjer ble ikke forstått og tas ikke med, f.eks.`, `${r.uforstatt.length} lines were not understood and are left out, e.g.`)} <code>${esc(r.uforstatt[0].slice(0, 80))}</code></div>` : '');
    $('liListe').querySelectorAll('[data-m]').forEach(c => c.onchange = () => {
      if (c.checked) av.delete(c.dataset.m); else av.add(c.dataset.m);
      knapp();
    });
    knapp();
  }
  function knapp() {
    const n = valgte().length;
    $('liKjor').disabled = !n || opptatt;
    $('liKjor').textContent = n ? `${T('Spør og legg inn', 'Ask and add')} ${n}` : T('Spør og legg inn', 'Ask and add');
  }

  async function spor(alle) {
    if (opptatt || !alle.length) return;
    opptatt = true;
    $('liKjor').disabled = true;
    const boks = () => $('liSvar');
    const nye = [], stille = [];
    try {
      for (let i = 0; i < alle.length; i += 20) {
        if (boks()) boks().textContent = `${T('Spør', 'Asking')} ${Math.min(i + 20, alle.length)} / ${alle.length}…`;
        const r = await api('/api/device/check', {enheter: alle.slice(i, i + 20)});
        if (!r || r.status !== 'done') throw new Error((r && r.error) || T('Ukjent feil', 'Unknown error'));
        for (const d of r.enheter) (d.svarer ? nye : stille).push(d);
      }
      leggTil(nye);
      if (boks()) {
        boks().innerHTML = `<b>${nye.length} ${T('lagt inn', 'added')}</b>` + (stille.length
          ? `, ${stille.length} ${T('svarte ikke:', 'did not answer:')} ` + stille.slice(0, 12).map(d => esc(navnPaaEnhet(d))).join(', ')
            + (stille.length > 12 ? '…' : '') : '');
      }
    } catch (e) {
      if (boks()) boks().textContent = e.message || String(e);
    } finally {
      opptatt = false;
      if ($('liKjor')) $('liKjor').disabled = false;
    }
  }

  function leggTil(enheter) {
    if (!enheter.length) return;
    const grupper = new Map();
    for (const d of enheter) {
      const o = omraadeFor(d.address);
      if (!grupper.has(o)) grupper.set(o, []);
      const {svarer, ...ren} = d;
      grupper.get(o).push(ren);
    }
    for (const [o, liste_] of grupper) {
      mergeDevices(liste_, o);
      husk([o], S.devices.filter(d => d._range === o));
    }
    window.__tegnNaa = true;
    try { renderDevices(); } finally { window.__tegnNaa = false; }
  }

  async function sporOgLeggTil(enheter) {
    const r = await api('/api/device/check', {enheter});
    if (!r || r.status !== 'done') return toast((r && r.error) || T('Ukjent feil', 'Unknown error'), 'err');
    const nye = r.enheter.filter(d => d.svarer);
    leggTil(nye);
    toast(`${nye.length} / ${enheter.length} ${T('lagt inn', 'added')}`);
  }

  window.nabeLeggInn = {tolkAdresse, tolkNiagara, omraadeFor, leggTil, sporOgLeggTil, aapne: (hvilken) => {
    fane = hvilken || 'en';
    skjelett();
    tegn();
    lag.hidden = false;
  }};
  if ($('leggInnBtn')) $('leggInnBtn').onclick = () => { closeMenus(); window.nabeLeggInn.aapne(); };
})();
