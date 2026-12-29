/* NABE - hand a site to a colleague, and read the controller's own tree.

   The site file holds what NABE remembers about one site: name, ranges, the
   controllers, tag settings and your notes. No point values and nothing about
   your PC. Opening it only adds: your own name, settings and newer notes stay.

   Structured View objects are the folder tree the programmer made in the
   controller. Where a device has them, they can be browsed here. */
'use strict';

(function anleggsfil() {
  const overlegg = (id) => {
    const l = document.createElement('div');
    l.id = id;
    l.className = 'gs-overlay';
    l.setAttribute('role', 'dialog');
    l.setAttribute('aria-modal', 'true');
    l.hidden = true;
    document.body.append(l);
    return l;
  };
  const lag = overlegg('anleggsfilOverlay');
  const tre = overlegg('strukturOverlay');
  const skall = (l, tittel, kropp) => {
    l.innerHTML = `<div class="gs-modal li-modal"><div class="gs-head"><span class="gd-tittel">${tittel}</span>
      <button type="button" class="gs-close"><span class="lbl">${T('Lukk', 'Close')}</span> ✕</button></div>
      <div class="ek-innhold">${kropp}</div></div>`;
    l.querySelector('.gs-close').onclick = () => { l.hidden = true; };
    l.hidden = false;
  };
  const filnavn = (s) => String(s || 'anlegg').replace(/[^\wæøåÆØÅ.-]+/g, '_').slice(0, 60);

  async function aapne() {
    skall(lag, T('Anleggsfil', 'Site file'), `<div class="ur-note">${T('Gi kollegaen det NABE husker om et anlegg: navn, områder, regulatorer, tagg-oppsett og notatene dine. Ingen verdier og ingenting om din PC. Å åpne en fil legger bare til.',
        'Hand a colleague what NABE remembers about a site: name, ranges, controllers, tag settings and your notes. No values and nothing about your PC. Opening a file only adds.')}</div>
      <div id="afListe">${T('Henter…', 'Loading…')}</div>
      <div class="op-knapper"><button type="button" class="btn" id="afAapne">${T('Åpne anleggsfil…', 'Open site file…')}</button><input type="file" id="afFil" accept=".json,application/json" hidden></div>`);
    $('afAapne').onclick = () => $('afFil').click();
    $('afFil').onchange = async () => {
      const f = $('afFil').files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        const r = await api('/api/anlegg/fil', {data});
        if (r.status !== 'done') throw new Error(r.error);
        toast(`${r.navn}: ${r.nye_enheter} ${T('nye regulatorer', 'new controllers')}, ${r.notater} ${T('notater', 'notes')}`);
        if (typeof lastNotater === 'function') lastNotater();
        aapne();
      } catch (e) {
        toast(e instanceof SyntaxError ? T('Dette er ikke en anleggsfil', 'This is not a site file') : (e.message || String(e)), 'err');
      }
    };
    const d = await apiSvar('/api/sites').catch((x) => ({status: 'error', error: x.message}));
    if (d.status === 'error') { $('afListe').innerHTML = `<div class="ur-note">${esc(d.error)}</div>`; return; }
    const steder = Object.entries(d.sites || {}).sort((a, b) => (b[1].sist || 0) - (a[1].sist || 0));
    $('afListe').innerHTML = steder.length ? steder.map(([k, s]) => `<div class="af-rad"><span><b>${esc(s.navn || k)}</b><small>${(s.enheter || []).length} ${T('regulatorer', 'controllers')}${s.navn ? ', ' + esc(k) : ''}</small></span>
        <button type="button" class="btn" data-k="${esc(k)}">${T('Lagre fil', 'Save file')}</button></div>`).join('')
      : `<div class="ur-note">${T('Ingen anlegg husket ennå.', 'No sites remembered yet.')}</div>`;
    $('afListe').querySelectorAll('[data-k]').forEach(b => b.onclick = async () => {
      const r = await apiSvar('/api/anlegg/fil?key=' + encodeURIComponent(b.dataset.k));
      if (r.status !== 'done') return toast(r.error, 'err');
      downloadText(JSON.stringify(r.data, null, 1), `NABE-${filnavn(r.data.site.navn || r.data.key)}.json`);
    });
  }

  /* ---------------------------------------------------- Structured View */
  const harVisninger = () => !!(S.activeDev && (S.typeCounts || {})['structured-view']);

  /* Røttene er visningene ingen andre visning peker på. En ring stoppes av «sett». */
  function byggTre(views) {
    const brukt = new Set();
    for (const v of Object.values(views)) for (const b of v.barn) brukt.add(b.objid);
    let rot = Object.keys(views).filter(o => !brukt.has(o));
    if (!rot.length) rot = Object.keys(views).slice(0, 1);
    const node = (objid, notat, sett) => {
      const v = views[objid];
      if (!v || sett.has(objid)) return {objid, notat, barn: null};
      const neste = new Set(sett).add(objid);
      return {objid, notat, barn: v.barn.map(b => node(b.objid, b.notat, neste))};
    };
    return rot.map(o => node(o, '', new Set()));
  }

  async function struktur() {
    const dev = S.activeDev;
    if (!dev || !harVisninger()) return toast(T('Enheten har ingen Structured View', 'The device has no Structured View'));
    skall(tre, T('Struktur i regulatoren', 'Structure in the controller'), `<div id="stTre">${T('Leser…', 'Reading…')}</div>`);
    const r = await api('/api/device/views', {address: dev.address, device_instance: dev.device_instance});
    if (r.status !== 'done') { $('stTre').textContent = r.error || ''; return; }
    const navn = (n) => {
      const p = S.pointIndex.get(n.objid), v = r.visninger[n.objid];
      return n.notat || (v && v.navn) || (p && (p.name || p.description)) || n.objid;
    };
    const tegn = (n, dybde) => {
      const p = S.pointIndex.get(n.objid);
      if (n.barn) return `<details${dybde < 1 ? ' open' : ''}><summary>${esc(navn(n))} <small>${n.barn.length}</small></summary><div>${n.barn.map(b => tegn(b, dybde + 1)).join('')}</div></details>`;
      return p ? `<button type="button" class="st-punkt" data-o="${esc(n.objid)}"><span>${esc(navn(n))}</span><b>${esc(p.value === null || p.value === undefined ? '' : verdiOrd(p))}</b></button>`
        : `<div class="st-punkt st-borte"><span>${esc(navn(n))}</span></div>`;
    };
    $('stTre').innerHTML = byggTre(r.visninger).map(n => tegn(n, 0)).join('');
    $('stTre').querySelectorAll('[data-o]').forEach(b => b.onclick = () => { tre.hidden = true; selectPoint(b.dataset.o); });
  }

  const knapp = () => { const b = $('strukturBtn'); if (b) b.hidden = !harVisninger(); };
  etter('renderPoints', knapp);
  if ($('strukturBtn')) $('strukturBtn').onclick = () => { closeMenus(); struktur(); };
  if ($('anleggsfilBtn')) $('anleggsfilBtn').onclick = () => { closeMenus(); aapne(); };

  window.nabeAnleggsfil = {aapne, struktur, byggTre};
})();
