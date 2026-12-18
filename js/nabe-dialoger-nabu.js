/* NABE, NABO and NABU: the third voice.

   NABU is the youngest. He packs what NABO tags into a .bog and the pictures that go with it.
   He talks in short lowercase lines, a little formal, like a label on a box, and he is very
   fond of the word "manifest". "U:" in front of a line means him; he types it on his terminal
   beside his tab, the way NABO does. Same rules as the other files: no dashes, no exclamation
   marks, dry. Added to the same tables. */
'use strict';

Object.assign(DIA_INNHOLD, {

  bogApnet: {pause: 420000, kans: 0.8, l: [
    ['N: Det er tre av oss nå. | There are three of us now.', 'U: jeg pakker | i pack', 'O: han pakker alt i bog | he packs everything in bog'],
    'U: tagger inn, bog ut | tags in, bog out',
    ['O: nabu. dette er nabe | nabu. this is nabe', 'N: Vi har møttes. | We have met.', 'U: dere står i manifestet | you are both in the manifest'],
    'U: ingen fallback. aldri fallback | no fallback. never fallback',
    ['U: skrivbare punkter uten fallback | writable points without fallback', 'N: Ellers skriver de til anlegget ved innliming. | Otherwise they write to the plant on paste.', 'U: nettopp | exactly'],
    ['O: har du lest det jeg tagget | have you read what i tagged', 'U: alt. noen navn er kreative | all of it. some names are creative', 'O: det er tagging | that is tagging'],
    'U: modulen først. egne bilder bare der den ikke passer | the module first. own pictures only where it does not fit',
    ['N: Pass på boksen. | Mind the box.', 'U: den er ikke skjør. den er presis | it is not fragile. it is precise'],
  ]},
  bogTom: {pause: 600000, kans: 0.9, l: [
    ['U: tom boks | empty box', 'O: skann først | scan first', 'U: jeg venter | i wait'],
    'U: ingen punkter. jeg har ingenting å pakke | no points. i have nothing to pack',
    ['N: Få noe inn i NABO først. | Get something into NABO first.', 'U: da pakker jeg | then i pack'],
  ]},
  bogFeilKode: {pause: 120000, kans: 1, l: [
    ['U: feil kode | wrong code', 'N: Han er streng. | He is strict.'],
    'U: nei | no',
    ['O: han husker ikke feil | he does not forget a wrong one', 'U: jeg noterer det | i make a note'],
    ['U: jeg kjenner deg ikke | i do not know you', 'N: Det gjør vi sjelden de første gangene. | We seldom do the first few times.'],
  ]},
  bogLaget: {pause: 90000, kans: 1, l: [
    ['U: ferdig. alt er logget | done. everything is logged', 'N: Ikke alt. Bare det vi sa. | Not everything. Only what we said.', 'U: korrekt | correct'],
    ['U: boksen er klar | the box is ready', 'O: ser den | see it', 'N: Slett testpunktene først. | Delete the test points first.'],
    ['N: Husk loggene. | Remember the histories.', 'U: slå dem på i batch editor | turn them on in batch editor', 'O: han har skrevet det på boksen | he wrote it on the box'],
    ['U: {n} filer. kontrollert | {n} files. checked', 'O: ingen feil | no errors', 'U: jeg sier det jeg ser | i say what i see'],
    ['U: pakket | packed', 'O: send den | send it', 'N: Han sender ikke. Du limer inn. | He does not send. You paste.'],
    ['N: Åpne ett bilde i Workbench før du tror på det. | Open one picture in Workbench before you believe in it.', 'U: jeg har aldri sett dem selv | i have never seen them myself', 'O: han er ærlig | he is honest'],
  ]},
  bogKontrollFeil: {pause: 60000, kans: 1, l: [
    ['U: kontrollen fant noe. les meldingen | the check found something. read the message', 'N: Les den. | Read it.'],
    ['U: boksen er pakket, men ikke godkjent | the box is packed, but not approved', 'O: hva sa kontrollen | what did the check say', 'U: les øverst | read the top one'],
    ['N: Ikke lim inn før kontrollen er ren. | Do not paste before the check is clean.', 'U: enig | agreed'],
  ]},
  naboTilNabu: {pause: 1200000, kans: 0.5, l: [
    ['O: sendte en fil til nabu | sent a file to nabu', 'U: mottatt | received'],
    ['U: ny variabel-fil | new variabel file', 'O: jeg har brukt tid på den | i put time into it'],
    ['U: jeg kan lage bog av den | i can make a bog of it', 'O: jeg vet. det er derfor jeg tagget | i know. that is why i tagged'],
    'U: takk for taggene, nabo | thanks for the tags, nabo',
  ]},
});

DIA_PRAT.push(
  ['N: Vi er tre nå. | There are three of us now.', 'O: nabu er minst | nabu is the smallest', 'U: jeg er mest presis | i am the most precise', 'O: jeg er den som skriver | i am the one who types'],
  ['U: hva heter dere i manifestet | what are you called in the manifest', 'N: NABE. | NABE.', 'O: nabo | nabo', 'U: da blir det en rekke | then it becomes a series'],
  ['O: nabu | nabu', 'U: ja | yes', 'O: jeg bare sjekket at du er der | i just checked you are there', 'U: jeg er alltid i neste fane | i am always in the next tab'],
  ['N: Hvem er eldst? | Who is oldest?', 'O: du | you', 'U: jeg er nyest. det teller også | i am newest. that counts too'],
  ['U: en boks, to punkter, ingen alarm | one box, two points, no alarm', 'N: Det er en dårlig boks. | That is a poor box.', 'U: den er tom for problemer | it is empty of problems'],
  ['O: skal jeg tagge det | should i tag it', 'U: skal jeg pakke det | should i pack it', 'N: Dere gjør alltid det samme etter hverandre. | You always do the same thing one after the other.', 'O: det er en pipeline | that is a pipeline'],
  ['U: kan jeg få en hatt | can i get a hat', 'N: Garderoben er min. | The wardrobe is mine.', 'U: jeg har lokk. det er nesten en hatt | i have a lid. that is almost a hat'],
  ['N: Jeg leser. | I read.', 'O: jeg tagger | i tag', 'U: jeg pakker | i pack', 'N: Og kunden bare bestiller. | And the client just orders.'],
);

const DIA_NABU_SOLO = [
  'U: pakker. ikke rist boksen | packing. do not shake the box',
  'U: manifest ok | manifest ok',
  'U: tape sjekket | tape checked',
  'U: ingen fallback i dag heller | no fallback today either',
  'U: lokket sitter | the lid is on',
  'U: 0 feil. det skjer | 0 errors. it happens',
  'U: bog er en zip. det er hele hemmeligheten | bog is a zip. that is the whole secret',
  'U: slotnavn: S, C, MV, A. mer trenger du ikke | slot names: S, C, MV, A. you need no more',
  'U: jeg sorterer i mapper. det er ikke en hobby | i sort into folders. it is not a hobby',
  'U: sudo pakk | sudo pack',
  'U: ikke ta fra meg boksen | do not take the box from me',
];
