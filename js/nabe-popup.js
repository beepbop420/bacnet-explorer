/* NABE - hver popup får en linje om hva den er til for.

   De fleste overlegg deler skallet (.gs-overlay og .gs-modal), men de er til helt ulike ting. Her får hvert
   av dem én linje under tittelen. Den er skrevet for hvert overlegg: den sier hva du kommer til å se, og når
   du skal bruke det. Et lite ikon foran tittelen har stått her før. Det sa ingenting tittelen ikke sa, og
   skjøv den ut av linje med det som står under.

   Overlegg bygges og tegnes på nytt av mange ulike filer, så dette legger seg på utsiden: en observatør ser
   etter nye overlegg og etter at et overlegg har fått nytt innhold, og pynter bare det som ikke allerede er
   pyntet. Overlegg uten oppføring her blir stående som de er. */
'use strict';

(function () {
  // id -> en linje om hva overlegget er til for. Funksjoner, så språket følger når det byttes.
  const IDENT = {
    kopierOverlay: () => T('Samme unntak, kalendere og uke på flere ur, etter forhåndsvisning.', 'The same exceptions, calendars and week on several schedules, after a preview.'),
    anleggsfilOverlay: () => T('Det NABE husker om anlegget, til en kollega.', 'What NABE remembers about the site, for a colleague.'),
    strukturOverlay: () => T('Mappene programmereren laget i regulatoren.', 'The folders the programmer made in the controller.'),
    covincOverlay: () => T('Hvor ofte punktene sier fra. For fint fyller nettet, for grovt skjuler det som skjer.', 'How often the points speak up. Too fine floods the network, too coarse hides what happens.'),
    leggInnOverlay: () => T('For enhetene skannet ikke finner. Hver enhet spørres før den havner i lista.', 'For the devices the scan cannot find. Each one is asked before it is listed.'),
    trafikkOverlay: () => T('Alt NABE har sagt til anlegget, og hva det svarte.', 'Everything NABE said to the plant, and what it answered.'),
    alarmhistOverlay: () => T('Punktene som har ropt høyest siden du kom.', 'The points that have shouted loudest since you arrived.'),
    avvikOverlay: () => T('Der målingen og ønsket verdi har sluttet å være venner.', 'Where the measurement and the setpoint have stopped being friends.'),
    bakoverOverlay: () => T('Det som skjedde mens du så en annen vei.', 'What happened while you were looking the other way.'),
    forslagOverlay: () => T('Det NABE la merke til, i den rekkefølgen det bør tas.', 'What NABE noticed, in the order it should be handled.'),
    gardOverlay: () => T('Plagg låses opp av å gjøre jobben, ikke av å lete.', 'Garments are unlocked by doing the job, not by looking.'),
    grenseOverlay: () => T('Si fra hvor mye som er for mye, så sier NABE fra til deg.', 'Say how much is too much, and NABE tells you.'),
    knxOverlay: () => T('Gruppeadresser på KNX. Bare lesing.', 'KNX group addresses. Read only.'),
    modbusOverlay: () => T('Registre på Modbus. Bare lesing.', 'Modbus registers. Read only.'),
    mbusOverlay: () => T('Energimålere på M-Bus. Bare lesing.', 'Energy meters on M-Bus. Read only.'),
    annetInfo: () => T('Svarer, men ikke på BACnet.', 'Answers, but not on BACnet.'),
    mbTestOverlay: () => T('Prøv deg fram mot et register og se det tolket på alle måter. Bare lesing.', 'Try your way to a register and see it read every way. Read only.'),
    oppdOverlay: () => T('Ny versjon, hentet og kontrollert mot signaturen først.', 'A new version, fetched and checked against the signature first.'),
    opptakOverlay: () => T('Se hva som skjer mens du gjør noe annet.', 'See what happens while you are doing something else.'),
    simOverlay: () => T('Et anlegg som ikke kan bli sint, til øving.', 'A plant that cannot get angry, for practice.'),
    stotteOverlay: () => T('Alt en kollega trenger for å hjelpe, uten passord.', 'Everything a colleague needs to help, without passwords.'),
    kurveOverlay: () => T('Hvilke punkter som er kurven, og hvor den skal vises. Skriver ingenting til anlegget.', 'Which points make the curve, and where it shows. Writes nothing to the plant.'),
    mobilOverlay: () => T('Telefonen som fjernkontroll for NABE.', 'The phone as a remote for NABE.'),
    lokalOverlay: () => T('Rett på kabelen, i samme nett som enheten.', 'Straight on the cable, in the same network as the device.'),
    kurverOverlay: () => T('Historikk fra flere trendlogger på samme tidsakse, også fra ulike enheter.', 'History from several trend logs on one time axis, from different devices too.'),
    cmpOverlay: () => T('To enheter ved siden av hverandre, og alt de er uenige om.', 'Two devices side by side, and everything they disagree on.'),
    colsOverlay: () => T('Vis det du bruker, skjul resten.', 'Show what you use, hide the rest.'),
    diagOverlay: () => T('Når du vet IP-en men enheten ikke svarer.', 'When you know the IP and the device does not answer.'),
    edeOverlay: () => T('Prosjektert punktliste mot det som faktisk svarer.', 'The designed point list against what actually answers.'),
    edeUtOverlay: () => T('Punktlista i formatet andre verktøy leser.', 'The point list in the format other tools read.'),
    raportOverlay: () => T('Hva som har flyttet seg mens du så på noe annet.', 'What has moved while you were looking at something else.'),
    schOverlay: () => T('Ukeprogram og unntak, slik enheten har dem.', 'Weekly schedule and exceptions, as the device has them.'),
    temaOverlay: () => T('Slik du vil ha NABE.', 'The way you want NABE.'),
    satOverlay: () => T('Punktlista mot det anlegget svarer, med kvittering for hvert punkt.', 'The point list against what the plant answers, with a receipt for every point.'),
    besokOverlay: () => T('Dette anlegget, slik det var sist du var her.', 'This plant, the way it was the last time you were here.'),
    delOverlay: () => T('Vis en kollega det du ser, på fil eller direkte.', 'Show a colleague what you see, as a file or live.'),
    igangOverlay: () => T('FastEL-protokollen, utfylt mens du går gjennom anlegget.', 'The FastEL protocol, filled in as you go through the plant.'),
    wlOverlay: () => T('Alt NABE har skrevet fra denne PC-en, nyeste først.', 'Everything NABE has written from this PC, newest first.'),
    rapOverlay: () => T('Besøket, ført i pennen for deg.', 'The visit, written up for you.'),
  };

  function pynt(lag) {
    if (!lag || lag.classList.contains('dlg-lag')) return;
    const def = IDENT[lag.id];
    const modal = lag.querySelector('.gs-modal');
    const hode = modal && modal.querySelector('.gs-head');
    if (!def || !hode || modal.querySelector('.gs-under')) return;
    const under = document.createElement('div');
    under.className = 'gs-under';
    under.textContent = def();
    hode.after(under);
  }

  function ettersyn(lag) {
    pynt(lag);
    if (lag._pyntet) return;
    lag._pyntet = true;
    // Direkte barn bare: overlegg som tegner seg på nytt bytter ut hele skallet, ikke bit for bit.
    new MutationObserver(() => pynt(lag)).observe(lag, {childList: true});
  }

  document.querySelectorAll('.gs-overlay').forEach(ettersyn);
  new MutationObserver((muts) => {
    for (const m of muts) m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.classList && n.classList.contains('gs-overlay')) ettersyn(n); });
  }).observe(document.body, {childList: true});

  /* Esc skal lukke det øverste overlegget, også når filen som bygde det ikke selv lytter etter Esc (Anleggsfil var slik).
     Øverste overlegg noteres før de andre lytterne får tasten. Står det fortsatt åpent like etterpå, har ingen tatt seg av
     det, og da trykkes Lukk. Overlegg uten Lukk-knapp, som en oppdatering på vei, røres ikke. */
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const apne = [...document.querySelectorAll('.gs-overlay')].filter(o => !o.hidden && getComputedStyle(o).display !== 'none');
    const topp = apne[apne.length - 1];
    if (!topp) return;
    // One that was closed by its own listener and opened again at once is open because somebody wants it, not because nobody took the key.
    let lukket = false; const ser = new MutationObserver((m) => { if (m.some((x) => x.oldValue === null)) lukket = true; }); ser.observe(topp, {attributes: true, attributeFilter: ['hidden'], attributeOldValue: true});
    setTimeout(() => {
      ser.disconnect();
      // A field further in may have taken the key after this listener saw it: cancelling a cell is not closing NABO.
      if (lukket || e.defaultPrevented || !topp.isConnected || topp.hidden) return;
      const lukk = topp.querySelector('.gs-close');
      if (lukk) lukk.click();
    }, 80);
  }, true);

  window.nabePopup = {pynt, ident: () => Object.keys(IDENT)};
})();
