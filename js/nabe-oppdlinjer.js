/* What the update window says while the bar moves. Taken in a shuffled order that goes through all of them before any
   comes again, and remembered from one update to the next, so the first line is a new one every time. */
'use strict';

const OPPD_LINJER = {
  laster: () => [
    T('Henter pakken. Den er tyngre enn den ser ut', 'Fetching the package. It is heavier than it looks'),
    T('Teller bytes, en etter en', 'Counting bytes, one at a time'),
    T('Venter på at GitHub finner den frem', 'Waiting for GitHub to find it'),
    T('Dette er den delen der man får seg en kaffe', 'This is the part where you get a coffee'),
    T('Raskere enn MS/TP. Det er ikke mye skryt', 'Faster than MS/TP. That is not much of a boast'),
    T('Pakken har fått egen IP-adresse. Den er stolt', 'The package has its own IP address. It is proud'),
    T('Leter etter en ledig stikkontakt i tavla', 'Looking for a free socket in the panel'),
    T('Spør pent på port 443', 'Asking nicely on port 443'),
    T('Kabelen er ikke for kort. Den er bare optimistisk', 'The cable is not too short. It is only optimistic'),
    T('Bærer nullene først. De veier minst', 'Carrying the zeros first. They weigh the least'),
    T('Sorterer enere og nuller i hver sin bøtte', 'Sorting ones and zeros into separate buckets'),
    T('Noen har parkert foran varemottaket', 'Someone has parked in front of the loading bay'),
    T('Filteret bør byttes. Ikke her, men et sted', 'The filter should be changed. Not here, but somewhere'),
    T('Ringer vaktmesteren. Han er på vei', 'Calling the caretaker. They are on their way'),
    T('Venter på grønt lys fra en rød lampe', 'Waiting for a green light from a red lamp'),
    T('Lufter ut litt mellom pakkene', 'Letting in some air between the packets'),
    T('Dette hadde gått fortere med vifta i høy', 'This would go faster with the fan on high'),
    T('Pakken står i kø bak en alarm fra 2014', 'The package is queueing behind an alarm from 2014'),
    T('Rusler gjennom brannmuren med hendene synlige', 'Strolling through the firewall with hands visible'),
    T('Kurven peker oppover. Det er et godt tegn', 'The curve points upwards. That is a good sign'),
    T('Holder pusten. Det hjelper ikke, men det føles riktig', 'Holding its breath. It does not help, but it feels right'),
    T('Snart halvveis, uansett når du leser dette', 'Nearly halfway, whenever you read this'),
    T('Ingen målere ble skadet under nedlastingen', 'No meters were harmed during this download'),
    T('Sender en mann med tralle', 'Sending someone with a trolley'),
    T('Sjekker om noen har merket kablene. Nei', 'Checking whether anyone labelled the cables. No'),
    T('Romføler melder 21,4. Det har ingenting med saken å gjøre', 'Room sensor says 21.4. It has nothing to do with this'),
    T('Pakken ble stoppet av en dørpumpe', 'The package was stopped by a door closer'),
    T('Drar i den andre enden', 'Pulling at the other end'),
    T('Prøver trappa. Heisen er på service', 'Trying the stairs. The lift is being serviced'),
    T('Dette er normalt. Det sto det i forrige rapport også', 'This is normal. The last report said so too'),
    T('Tar med litt ekstra i tilfelle', 'Bringing a little extra, just in case'),
    T('Følger røret. Det må komme ut et sted', 'Following the pipe. It has to come out somewhere'),
    T('Bruker prioritet 16. Vi har ikke dårlig tid', 'Using priority 16. We are in no hurry'),
    T('Kvitterer for mottatt. Kvitterer for kvitteringen', 'Acknowledging. Acknowledging the acknowledgement'),
  ],
  'sjekker': () => [
    T('Holder signaturen opp mot lyset', 'Holding the signature up to the light'),
    T('Vi stoler ikke på hvem som helst', 'We do not trust just anyone'),
    T('Sammenligner med nøkkelen i NABE', 'Comparing with the key inside NABE'),
    T('Ber om legitimasjon. Den hadde med seg pass', 'Asking for ID. It brought a passport'),
    T('Leser det med liten skrift', 'Reading the small print'),
    T('Banker på og hører etter om det er hult', 'Knocking and listening for hollow spots'),
    T('Nøkkelen passer. Den pleier å gjøre det', 'The key fits. It usually does'),
    T('NABO kikker over skulderen. Han nikker', 'NABO looks over the shoulder. He nods'),
  ],
  'pakker ut': () => [
    T('Skrur sammen de nye delene', 'Screwing the new parts together'),
    T('Legger filene på plass, pent og ryddig', 'Putting the files in place, neat and tidy'),
    T('Sjekker at ingenting havner utenfor mappa', 'Making sure nothing lands outside the folder'),
    T('Tre skruer til overs. Det er visst meningen', 'Three screws left over. Apparently that is intended'),
    T('Leser bruksanvisningen etterpå, som alle andre', 'Reading the manual afterwards, like everyone else'),
    T('Støvsuger der de gamle filene sto', 'Vacuuming where the old files stood'),
    T('Tørker av DIN-skinna før det nye settes på', 'Wiping the DIN rail before the new goes on'),
    T('Bretter esken. Den kan komme til nytte', 'Folding the box. It might come in handy'),
  ],
  'starter': () => [
    T('Slår av lyset og slår det på igjen', 'Turning the light off and on again'),
    T('NABO holder deg i hånden til vi er tilbake', 'NABO holds your hand until we are back'),
    T('Anlegg og innstillinger er i trygg avstand', 'Sites and settings are at a safe distance'),
    T('Retter på antennen', 'Straightening the antenna'),
    T('Teller til tre. Så teller vi en gang til', 'Counting to three. Then counting once more'),
    T('Hoster diskret og begynner på nytt', 'A discreet cough, and starting over'),
    T('Finner plassen sin på skrivebordet', 'Finding its place on the desktop'),
    T('Ses om et øyeblikk', 'See you in a moment'),
  ],
};
const oppdHusk = (() => { try { return JSON.parse(localStorage.getItem('nabe_oppd_linjer') || '{}'); } catch { return {}; } })();
/* The next line for a step of the update. */
function oppdLinje(steg) {
  const l = (OPPD_LINJER[steg] || OPPD_LINJER.laster)();
  let ko = (oppdHusk[steg] || []).filter(i => i < l.length);
  if (!ko.length) {
    ko = l.map((_, i) => i);
    for (let i = ko.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ko[i], ko[j]] = [ko[j], ko[i]]; }
  }
  const i = ko.shift(); oppdHusk[steg] = ko;
  try { localStorage.setItem('nabe_oppd_linjer', JSON.stringify(oppdHusk)); } catch { /* full */ }
  return l[i];
}
