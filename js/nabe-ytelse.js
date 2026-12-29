/* NABE - hold the pace when much happens at once.

   While a site is being scanned or read in the background, the device list is asked to redraw many times a second.
   With a dozen rows on a slow PC, or a few hundred on a fast one, that is the whole frame, and the window stutters. Then it is drawn at most twice a second,
   with the last request always carried out. Right after a click or a key, and when nothing is being read, it is
   drawn at once, as before. Loaded last, so it sits outside every other wrapping of the function. */
'use strict';

(function ytelse() {
  const MELLOM_MS = 500, ETTER_BRUKER_MS = 700;
  let sist = 0, bruker = 0, venter = 0;
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { bruker = performance.now(); }, true);
  const travelt = () => S.devices.length > 6 && (!!S.scanJob || PRE.jobs.size > 0);
  const tegn = window.renderDevices;
  window.renderDevices = function () {
    const na = performance.now();
    if (venter) { clearTimeout(venter); venter = 0; }
    if (!travelt() || na - bruker < ETTER_BRUKER_MS || na - sist >= MELLOM_MS) { sist = na; return tegn.apply(this, arguments); }
    venter = setTimeout(() => { venter = 0; sist = performance.now(); tegn.apply(this, arguments); }, MELLOM_MS - (na - sist));
  };
})();
