/* NABE - flow. The device list is drawn anew each time, so nothing in it can
   move by itself: a row that changes place would jump. Here each row starts
   from where it stood and glides to where it landed. The window's title bar
   takes the app's colours. */
(function flyt() {
  /* ---- rows that change place. Measuring the list costs, so it is only done when the order is another one than before. */
  const liste = $('devList');
  const rader = () => [...liste.querySelectorAll('.dev[data-ip]')];
  const aapen = (b) => !b.closest('.vgroup.av, .fold.av');
  const steder = (alle) => { const topp = liste.getBoundingClientRect().top - liste.scrollTop; return new Map(alle.filter(aapen).map(b => [b.dataset.ip, b.getBoundingClientRect().top - topp])); };
  let forrige = null, rekke = '';
  foer('renderDevices', () => {
    forrige = null;
    if (bevegelseAv() || document.hidden) return;
    const alle = rader();
    rekke = alle.map(b => b.dataset.ip).join();
    // Past a few hundred rows the measuring costs more than the glide gives.
    if (alle.length && alle.length <= 300) forrige = () => steder(alle);
    if (forrige) forrige = forrige();
  });
  etter('renderDevices', () => {
    if (!forrige) return;
    const alle = rader();
    if (alle.length > 300 || alle.map(b => b.dataset.ip).join() === rekke) return;
    const naa = steder(alle);
    for (const b of alle) {
      const fra = forrige.get(b.dataset.ip), til = naa.get(b.dataset.ip);
      if (fra === undefined || til === undefined) continue;
      const dy = fra - til;
      if (Math.abs(dy) < 2 || Math.abs(dy) > liste.clientHeight) continue;
      b.animate([{transform: `translateY(${dy}px)`}, {transform: 'none'}], {duration: 280, easing: 'cubic-bezier(.22,1,.36,1)'});
    }
  });

  /* ---- the title bar, in the desktop window only */
  const tittellinje = () => {
    const api = window.pywebview && window.pywebview.api;
    if (!api || !api.tittellinje) return;
    const s = getComputedStyle(document.documentElement);
    api.tittellinje(s.getPropertyValue('--bg').trim(), s.getPropertyValue('--fg').trim(),
                    s.getPropertyValue('--line').trim(), document.documentElement.dataset.theme !== 'light');
  };
  /* ---- full screen: the window's own in the app, the browser's otherwise.
     Coming back the title bar has lost its colours, so they go on again. */
  const fullVist = (paa) => {
    $('fullBtn').classList.toggle('paa', paa);
    $('fullBtn').setAttribute('aria-pressed', String(paa));
    $('fullBtn').title = paa ? T('Avslutt fullskjerm (F11)', 'Exit full screen (F11)') : T('Fullskjerm (F11)', 'Full screen (F11)');
  };
  window.byttFullskjerm = async () => {
    const api = window.pywebview && window.pywebview.api;
    if (api && api.fullskjerm) {
      const paa = await api.fullskjerm();
      fullVist(paa);
      if (!paa) tittellinje();
    } else if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  };
  document.addEventListener('fullscreenchange', () => fullVist(!!document.fullscreenElement));
  $('fullBtn').onclick = byttFullskjerm;
  document.addEventListener('keydown', (e) => { if (e.key === 'F11') { e.preventDefault(); byttFullskjerm(); } });

  etter('applyTheme', tittellinje);
  window.addEventListener('pywebviewready', tittellinje);
  tittellinje();
})();
