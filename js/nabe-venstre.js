/* NABE - venstresiden: ett felt som finner alt, og anlegget øverst.

   Feltet øverst tar fortsatt IP og område. Skriver du noe annet, kommer
   enheter, punkter og anlegg i samme liste, og Enter åpner det øverste.
   Overskriften over enhetene sier hvilket anlegg du står på og bytter til
   et annet. Lastes etter nabe-skann.js, nabe-anlegg.js og nabe-lev.js. */
'use strict';

(function venstre() {
  const ri = $('rangeInput');
  const boks = document.querySelector('.scanbox');
  const liste = $('anleggListe');
  if (!ri || !boks || !liste) return;

  const rolig = () => typeof bevegelseAv === 'function' && bevegelseAv();
  const erSok = (q) => !!q && !erIpTekst(q) && q.toLowerCase() !== 'nabo' && q !== '?';
  let omradeFoer = erSok(ri.value.trim()) ? '' : ri.value;

  /* ------------------------------------------------------------ treffene */
  function enhetTreff(ord) {
    return S.devices.filter(d => {
      const t = `${egetNavn(d)} ${d.object_name || ''} ${d.address} ${d.device_instance ?? ''} ${d.vendor_name || ''}`.toLowerCase();
      return ord.every(o => t.includes(o));
    }).slice(0, 4);
  }
  function punktTreff(ord, maks) {
    const ut = [];
    let alle = 0;
    for (const d of S.devices) {
      const navn = `${egetNavn(d)} ${d.object_name || ''}`.toLowerCase();
      for (const p of S.cache[d.address] || []) {
        // Minst ett ord må treffe selve punktet, ellers gir enhetsnavnet alene hundrevis av treff.
        if (!ord.some(o => punktHar(o, p)) || !ord.every(o => punktHar(o, p) || navn.includes(o))) continue;
        alle++;
        if (ut.length < maks) ut.push({d, p});
      }
    }
    return {ut, alle};
  }

  const _byggRader = byggRader;
  byggRader = function () {
    const q = medPunktum(ri.value).trim();
    const rader = _byggRader();
    if (q.length < 2 || q === '?' || q.toLowerCase() === 'nabo') return rader;
    const ord = q.toLowerCase().split(/\s+/).filter(Boolean);
    const enheter = enhetTreff(ord).map(d => ({type: 'enhet', d}));
    if (erIpTekst(q)) return rader.concat(enheter);
    const {ut, alle} = punktTreff(ord, 6);
    const punkter = ut.map(x => ({type: 'punkt', d: x.d, p: x.p}));
    if (alle > ut.length) punkter.push({type: 'alle', q, n: alle});
    const anlegg = rader.filter(r => r.type === 'anlegg').slice(0, 3);
    const funnet = enheter.concat(punkter, anlegg);
    return funnet.length ? funnet : [{type: 'ingen-treff', q}];
  };

  const GRUPPE = {enhet: ['Enheter', 'Devices'], punkt: ['Punkter', 'Points'], anlegg: ['Anlegg', 'Sites']};
  const nokkel = (r) => r.type === 'enhet' ? 'e:' + r.d.address
    : r.type === 'punkt' ? 'p:' + r.d.address + '|' + r.p.objid
    : r.a ? 'a:' + r.a.key : r.type;

  const _radHtml = radHtml;
  radHtml = function (r, i) {
    const sok = erSok(ri.value.trim());
    const forrige = i ? SK.rader[i - 1].type : '';
    const g = sok && GRUPPE[r.type] && r.type !== forrige ? `<div class="an-hode sok-hode">${T(...GRUPPE[r.type])}</div>` : '';
    const valgt = i === SK.valgt ? ' valgt' : '';
    const rad = (tittel, under, hoyre = '') => `${g}<button type="button" class="an-rad sok-rad${valgt}" data-i="${i}" data-k="${esc(nokkel(r))}" role="option">
      <span class="an-navn"><span class="an-tittel">${tittel}</span><span class="an-under">${under}</span></span>${hoyre}</button>`;
    if (r.type === 'enhet') return rad(esc(navnPaaEnhet(r.d)), esc(erBacnet(r.d) ? `${r.d.address}, ${r.d.device_instance ?? ''}` : `${utenPrefiks(r.d.address).split('/')[0]}, ${PROT_NAVN[protAv(r.d)]}`));
    if (r.type === 'punkt') {
      return rad(esc(r.p.name || r.p.objid), esc(navnPaaEnhet(r.d) + (r.p.description ? ', ' + r.p.description : '')),
        `<span class="an-ip">${esc(verdiOrd(r.p))}</span>`);
    }
    if (r.type === 'alle') return `<button type="button" class="an-rad sok-alle${valgt}" data-i="${i}" data-k="alle" role="option">${T(`Se alle ${r.n} punkter`, `See all ${r.n} points`)}</button>`;
    if (r.type === 'ingen-treff') return `<div class="an-tips">${T(
      `Ingen treff på «${esc(r.q)}». Søket ser i enheter som er lest, og i anlegg du har vært på.`,
      `Nothing matches "${esc(r.q)}". The search looks in devices that are read, and sites you have visited.`)}</div>`;
    return g + _radHtml(r, i).replace('class="an-rad', `data-k="${esc(nokkel(r))}" class="an-rad`);
  };

  /* Rader som ikke sto der sist, glir inn. De andre står urørt. */
  let sett = new Set();
  const _tegnListe = tegnListe;
  tegnListe = function () {
    _tegnListe();
    const sok = erSok(ri.value.trim()) && SK.rader.some(r => r.type === 'enhet' || r.type === 'punkt');
    boks.classList.toggle('soker', sok);
    if (sok) { liste.hidden = ferdigSkrevet(); $('scanBtn').dataset.sok = T('Åpne', 'Open'); }
    const naa = new Set([...liste.querySelectorAll('[data-k]')].map(e => e.dataset.k));
    if (!rolig()) {
      let n = 0;
      liste.querySelectorAll('[data-k]').forEach(e => {
        if (sett.has(e.dataset.k)) return;
        e.animate([{opacity: 0, transform: 'translateY(-4px)'}, {opacity: 1, transform: 'none'}],
          {duration: 200, delay: 22 * n++, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards'});
      });
    }
    sett = naa;
  };

  /* -------------------------------------------------------------- åpne */
  function ryddFeltet() {
    ri.value = omradeFoer;
    ri.dispatchEvent(new Event('change'));
    ri.dispatchEvent(new Event('input'));
    ri.blur();
  }
  function blink(ip) {
    const k = document.querySelector(`#devList .dev[data-ip="${CSS.escape(ip)}"]`);
    if (!k) return;
    k.scrollIntoView({block: 'nearest'});
    if (!rolig()) k.animate([{boxShadow: 'inset 0 0 0 2px var(--accent)'}, {boxShadow: 'inset 0 0 0 2px transparent'}], {duration: 1100, easing: 'ease-out'});
  }
  async function aapne(r) {
    if (r.type === 'alle') {
      const q = r.q;
      ryddFeltet();
      openGlobal();
      const felt = document.activeElement;
      if (felt && felt.tagName === 'INPUT') { felt.value = q; felt.dispatchEvent(new Event('input')); }
      return;
    }
    const ip = r.d.address;
    ryddFeltet();
    if (!S.activeDev || S.activeDev.address !== ip) await selectDevice(ip);
    blink(ip);
    if (r.type !== 'punkt') return;
    for (let i = 0; i < 60 && !(S.activeDev?.address === ip && S.pointIndex?.get(r.p.objid)); i++) await new Promise(f => setTimeout(f, 150));
    if (!S.pointIndex?.get(r.p.objid)) return;
    selectPoint(r.p.objid);
    document.querySelector(`#pointsWrap tr[data-o="${CSS.escape(r.p.objid)}"]`)?.scrollIntoView({block: 'center'});
  }

  const _bruk = bruk;
  bruk = function (r, valg) {
    if (r && (r.type === 'enhet' || r.type === 'punkt' || r.type === 'alle')) { aapne(r); return; }
    return _bruk(r, valg);
  };

  const forsteTreff = () => {
    if (!erSok(ri.value.trim())) return null;
    const klikk = SK.rader.filter(r => r.type !== 'ingen-treff');
    const r = klikk[SK.valgt >= 0 ? SK.valgt : 0];
    return r && (r.type === 'enhet' || r.type === 'punkt' || r.type === 'alle') ? r : null;
  };
  // Før feltets egen Enter og Skann-knappen: et søk skal ikke bli til et skann.
  document.addEventListener('keydown', (e) => {
    if (e.target !== ri) return;
    if (e.key === 'Escape' && erSok(ri.value.trim()) && !S.scanJob) { e.preventDefault(); e.stopPropagation(); ri.value = omradeFoer; ri.dispatchEvent(new Event('input')); return; }
    const r = e.key === 'Enter' && forsteTreff();
    if (r) { e.preventDefault(); e.stopPropagation(); aapne(r); }
  }, true);
  document.addEventListener('click', (e) => {
    if (!e.target.closest?.('#scanBtn')) return;
    const r = forsteTreff();
    if (r) { e.preventDefault(); e.stopPropagation(); aapne(r); }
  }, true);
  ri.addEventListener('input', () => { if (!erSok(ri.value.trim())) omradeFoer = ri.value; });
  ri.addEventListener('change', () => {
    const q = ri.value.trim();
    if (!erSok(q)) { omradeFoer = ri.value; return; }
    if (!treffAnlegg(q).length) savePrefs({range: omradeFoer.trim()});
  });

  const merkelapp = () => {
    ri.placeholder = T('Søk, eller skriv IP-område', 'Search, or type an IP range');
    ri.setAttribute('aria-label', T('Søk etter enhet, punkt eller anlegg, eller skriv et IP-område', 'Search for a device, point or site, or type an IP range'));
  };

  /* ------------------------------------------------- anlegget øverst */
  const velger = $('anleggVelger');
  const meny = document.createElement('div');
  meny.id = 'anleggMeny';
  meny.className = 'anlegg-meny';
  meny.hidden = true;
  meny.setAttribute('role', 'menu');
  document.body.append(meny);

  const herNokkel = () => S.devices.length && typeof asNokkel === 'function' ? asNokkel() : '';
  const navnPaa = (a) => (a && (a.navn || MINNE[a.key]?.navn)) || '';

  function tegnVelger() {
    if (!velger) return;
    const k = herNokkel();
    const navn = k ? (flereSteder(true) || navnPaa(SK.anlegg.find(a => a.key === k)) || MINNE[k]?.navn || '') : '';
    const tekst = navn || T('Enheter', 'Devices');
    const span = velger.querySelector('span');
    if (span.textContent !== tekst) {
      span.textContent = tekst;
      if (!rolig()) span.animate([{opacity: 0, transform: 'translateY(5px)'}, {opacity: 1, transform: 'none'}], {duration: 240, easing: 'ease-out'});
    }
    velger.classList.toggle('kan', !!SK.anlegg.length);
    velger.disabled = !SK.anlegg.length;
    velger.title = SK.anlegg.length ? T('Bytt anlegg', 'Switch site') + (k ? ', ' + (flereSteder() || k) : '') : '';
  }

  function lukkMeny() {
    if (meny.hidden) return;
    meny.hidden = true;
    velger.setAttribute('aria-expanded', 'false');
  }
  function aapneMeny() {
    const her = herNokkel();
    const rader = SK.anlegg.slice(0, 8);
    const aapne = new Set(S.devices.map(d => d._range));
    const erHer = (a) => a.key === her || (!!her && a.key.split(' ').every(r => aapne.has(r)));
    meny.innerHTML = rader.map((a, i) => {
      const deler = [`${a.enheter} ${a.enheter === 1 ? T('enhet', 'device') : T('enheter', 'devices')}`,
        erHer(a) ? T('du er her', 'you are here') : a.naabar ? T('nåbar', 'in reach') : a.svarer === null ? T('spør anlegget', 'asking the site') : T('ingen rute nå', 'no route now')];
      return `<button type="button" role="menuitem" class="am-rad${erHer(a) ? ' her' : ''}${a.naabar || erHer(a) ? '' : ' av'}" data-i="${i}">
        <span class="an-tittel">${esc(navnPaa(a) || a.key)}</span><span class="an-under">${esc(deler.join(', '))}</span></button>`;
    }).join('') + `<button type="button" role="menuitem" class="am-rad am-ny">${T('Skann et nytt område', 'Scan a new range')}</button>`;
    meny.querySelectorAll('.am-rad').forEach(b => b.onclick = () => {
      lukkMeny();
      if (b.classList.contains('am-ny')) { ri.focus(); ri.select(); return; }
      const a = rader[+b.dataset.i];
      if (!erHer(a)) _bruk({type: 'anlegg', a}, {skann: true});
    });
    const p = velger.getBoundingClientRect();
    meny.style.left = Math.max(6, p.left) + 'px';
    meny.style.top = p.bottom + 4 + 'px';
    meny.hidden = false;
    velger.setAttribute('aria-expanded', 'true');
    if (!rolig()) {
      meny.animate([{opacity: 0, transform: 'translateY(-6px) scale(.98)'}, {opacity: 1, transform: 'none'}], {duration: 180, easing: 'cubic-bezier(.2,.8,.3,1)'});
      meny.querySelectorAll('.am-rad').forEach((r, i) => r.animate([{opacity: 0, transform: 'translateX(-6px)'}, {opacity: 1, transform: 'none'}],
        {duration: 200, delay: 30 + 25 * i, easing: 'ease-out', fill: 'backwards'}));
    }
    meny.querySelector('.am-rad')?.focus();
  }
  if (velger) {
    velger.onclick = () => meny.hidden ? aapneMeny() : lukkMeny();
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#anleggMeny, #anleggVelger')) lukkMeny(); });
    meny.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); lukkMeny(); velger.focus(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const alle = [...meny.querySelectorAll('.am-rad')];
      const i = alle.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1);
      alle[(i + alle.length) % alle.length].focus();
    });
    window.addEventListener('resize', lukkMeny);
  }

  etter('renderDevices', tegnVelger);
  etter('hentAnlegg', tegnVelger);
  etter('settSprak', () => { merkelapp(); tegnVelger(); });
  merkelapp();
  tegnVelger();
})();
