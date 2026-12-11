/* NABE - tilgjengelighet i menyene.
   Lånt fra Base UI-mønstrene, men skrevet for NABE: ingen biblioteker, bare det som mangler.
   - Menyknappene sier at de åpner noe og om det er åpent (aria-haspopup, aria-expanded).
   - Piltaster, Home og End flytter mellom valgene i en åpen meny, og Esc lukker og tar fokus tilbake til knappen.
   - Åpnes en meny med tastaturet, havner fokus på første valg, så du slipper å tabbe deg dit.
   - En hopp-lenke øverst tar deg rett til punkttabellen, forbi alle knappene i verktøylinja.
   Ingenting her endrer utseendet unntatt hopp-lenka, som bare vises når den får fokus. */
'use strict';

(function tilgang() {
  const TT = (nb, en) => (typeof window.T === 'function' ? window.T(nb, en) : nb);
  const PAR = [['toolsBtn', 'toolsPop'], ['filtBtn', 'filtPop'], ['expBtn', 'expPop'], ['visBtn', 'visPop']];

  /* Valgene i en meny som er synlige akkurat nå: søkefeltet, gruppeoverskriftene og knappene i de gruppene som er åpne. */
  function valg(pop) {
    return [...pop.querySelectorAll('input.mt-sok, .menu-gruppe[role="button"], .menu-item, input[type="checkbox"], select')].filter((e) => {
      if (e.disabled || e.hidden || e.closest('[hidden]')) return false;
      const g = e.closest('.mt-g');
      if (g && !g.classList.contains('open') && !e.classList.contains('menu-gruppe') && !(pop.querySelector('.mt-rot.soker'))) return false;
      return !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    });
  }

  PAR.forEach(([bid, pid]) => {
    const knapp = document.getElementById(bid), pop = document.getElementById(pid);
    if (!knapp || !pop) return;
    knapp.setAttribute('aria-haspopup', 'true');
    knapp.setAttribute('aria-controls', pid);
    knapp.setAttribute('aria-expanded', String(!pop.hidden));
    pop.setAttribute('role', 'group');

    const navn = () => (knapp.getAttribute('title') || knapp.textContent || '').trim();
    new MutationObserver(() => {
      knapp.setAttribute('aria-expanded', String(!pop.hidden));
      if (pop.hidden) { if (pop.contains(document.activeElement)) knapp.focus(); }
      else pop.setAttribute('aria-label', navn());
    }).observe(pop, {attributes: true, attributeFilter: ['hidden']});

    // Åpnet med tastaturet (Enter, mellomrom eller pil ned): første valg får fokus.
    let tastatur = false;
    knapp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && pop.hidden) { e.preventDefault(); tastatur = true; knapp.click(); }
      else if (e.key === 'Enter' || e.key === ' ') tastatur = true;
      else if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); e.stopPropagation(); pop.hidden = true; }
    });
    knapp.addEventListener('click', (e) => {
      const fraTast = tastatur || e.detail === 0; tastatur = false;
      if (!fraTast) return;
      requestAnimationFrame(() => { if (!pop.hidden) { const v = valg(pop); const forst = v.find((x) => x.matches('.menu-item,input.mt-sok')) || v[0]; if (forst) forst.focus(); } });
    });

    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); pop.hidden = true; knapp.focus(); return; }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      // Verktøymenyen har sin egen pilnavigasjon (nabe-meny.js). To som flytter fokus ville hoppet over valg.
      if (pop.dataset.meny && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) return;
      const a = e.target;
      // Piltaster er tekstmarkør i et felt og endrer en liste: de to flytter ikke fokus.
      if (a.matches && a.matches('select') ) return;
      if (a.matches && a.matches('input[type="text"],input[type="number"],textarea')) return;
      const v = valg(pop); if (!v.length) return;
      const i = v.indexOf(a);
      let n;
      if (e.key === 'Home') n = 0;
      else if (e.key === 'End') n = v.length - 1;
      else if (e.key === 'ArrowDown') n = i < 0 ? 0 : (i + 1) % v.length;
      else n = i <= 0 ? v.length - 1 : i - 1;
      e.preventDefault();
      v[n].focus();
    });
  });

  // Et felt uten navn: typefilteret over tabellen.
  const ts = document.getElementById('typeSel');
  if (ts && !ts.getAttribute('aria-label')) ts.setAttribute('aria-label', TT('Objekttype', 'Object type'));

  // Hopp-lenka: første ting i tabrekkefølgen, synlig bare med fokus.
  const hopp = document.createElement('a');
  hopp.className = 'hopp-lenke'; hopp.href = '#pointsWrap';
  const tekst = () => { hopp.textContent = TT('Hopp til punkttabellen', 'Skip to the point table'); };
  tekst();
  hopp.addEventListener('focus', tekst);
  hopp.addEventListener('click', (e) => {
    e.preventDefault();
    const w = document.getElementById('pointsWrap');
    if (!w) return;
    if (!w.hasAttribute('tabindex')) w.setAttribute('tabindex', '-1');
    w.focus();
  });
  document.body.prepend(hopp);
})();
