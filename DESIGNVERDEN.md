# NABE: designet

NABE er et verktøy en tekniker har oppe hele dagen, som regel i mørk modus, ofte på en bærbar i et teknisk rom. Alt under er
valg gjort for det, og hvert av dem har en grunn. Skal noe se annerledes ut, er det grunnen som må endres først.

## Ideen

Det er kveld, og du ser på et hus. Et vindu lyser når noen er der. Vifta på taket går når den går i anlegget, vannet renner bare
der pumpa går, og røret har fargen til temperaturen i det. Den samme gata står på startsiden, i søket, i topologien, på telefonen
og på delesiden. Den er ikke pynt: hvert vindu, hver vifte og hvert rør er noe NABE har lest.

- **Mørkt er kveld, ikke svart.** Flatene er blå som himmelen over gata. Lyst er papir.
- **Varmt lys betyr kontakt, drift eller nytt.** Live-knappen, ukeprogrammene, historikken til av og på, framdrift, og det som
  er nytt i en tagg som nettopp ble endret. Ingenting annet er gult.
- **Fargen tilhører anlegget.** Knapper, faner og det som er valgt er blekk. Farge er temperatur, tilstand, leverandør eller buss.

## Regler

1. Ett ark per side. Grupper skilles av luft og en tynn strek. Aldri kort inni kort.
2. Samme venstrekant hele veien ned, og et rutenett på 8 px. Luft går foran tetthet.
3. Fire skriftstørrelser i bruk på en side (12, 13, 15 og en overskrift), vekt 400, 500 og 600. Ett tegnsett, med tall som er like brede.
4. Runde hjørner, og innsiden er alltid utsiden minus avstanden inn.
5. Skygge betyr høyde. Ligger noe på arket, har det ingen.
6. Ett ord gjør én jobb. Konklusjonen står først, grunnene under.
7. Tilstand sies med ord, form eller plass, aldri med farge alene. **Ingen fargede prikker.** En kollega er fargeblind.
8. En tilstand heter det enheten selv kaller den, med tallet stille ved siden av.
9. Ingen piller, chips eller omriss som pynt. En knapp ser ut som en knapp, resten er tekst.
10. Ett sett med ikoner: én strek, blekk (`strek(navn)` i app.js).
11. Det punktene ikke kan fortelle, er et synlig valg («Tegnet som …»), aldri en stille gjetning.
12. Det som bare prøves i NABU er stiplet og fiolett, sier det selv, og sendes aldri noe sted.
13. Lister over tid har samme venstrekant for klokkeslettet, så én hånd kan følge den nedover.
14. NABE, NABO og NABU står på samme pult: enhetene til venstre, saken i midten, det som skal gjøres til høyre. Bare innholdet byttes.
15. Innstillinger er rader: hva den bestemmer, hvordan den står nå, og valget når raden åpnes.
16. Ett forslag åpent om gangen. Når det er brukt, hakes det av, og det neste åpner seg.
17. Når flere heter det samme, står det som skiller dem ved siden av navnet. Har brukeren gitt enheten et eget navn, vises det overalt,
    og enhetens eget navn står på enhetssiden (`enhNavn`, `navnPaaEnhet`).
18. Svarer en enhet ikke, sier NABE hva adressen fortsatt svarer på, og hvor man skal se. «Svarer ikke» alene er ikke nok.
19. «I alarm» betyr ett i hele programmet: flagget enheten setter, eller et alarmpunkt som står på. Spør med `hasFlag(p, 'in-alarm')`,
    aldri rett i `p.status`. En vakt uten ord for hvilken vei den går (frost, filter, strømning) påstås ikke å være i alarm.
20. Et tall som teller noe, fører til en liste over nettopp det. «14 i alarm» er 14 punkter, og alle kan åpnes derfra.
21. En tom side sier hva som skal til for å få noe på den, eller lar deg velge det der. «Åpne en enhet først» er en blindvei.

## Bevegelse

Bevegelse forteller hva som skjedde. Kan den fjernes uten at noe blir borte, skal den det.

- **En side bygges opp i den rekkefølgen den leses**, og glir over i den neste. Ingen side bare står der, og ingen side bytter med et klipp.
- **Det du trykker på er en dør** (`js/nabe-vei.js`). Den nye siden ses gjennom kortet, vinduet eller aggregatet som åpner seg, og på vei
  ut folder siden seg inn igjen samme sted. `inn`, `ut` og `enhet` tar seg av det. Topologi er døren ut: anlegget blir sitt eget hus i gata.
- **Samme ting i ny orden flytter seg** (`omstokk`): kort til rader, en gruppe som brettes, bygget av og på. Samme side med andre ord
  toner over (`mykt`). Ingenting blinker, for det som er likt i begge bildene står stille.
- **Det finnes én NABE.** Han hopper med dit du går (`hopp`), har samme ansikt og samme lue alle steder (`nabeSpeil`), og snakker fra der
  han står. I gata svarer han på hvordan det går når du trykker på ham.
- Anleggssiden blir stående når du går inn i en enhet, så veien tilbake er å se den igjen, ikke å bygge den på nytt.
- Navnet på anlegget står på samme sted i søket og på siden som kommer etter, så øyet slipper å lete.
- Det som kommer, kommer fort og faller til ro (`--vf-inn`). Det som går, går kortere enn det kom.
- 110, 170, 280 og 420 ms (`--vf-t1` til `--vf-t4`). Ingenting du venter på varer lenger.
- Et tall som endrer seg ruller den veien det gikk. En kurve bøyer seg over i den nye formen.
- **Moroa kommer fra anlegget.** Er det kuldegrader på uteføleren, ligger det snø på taket. Kommer en enhet tilbake, tennes vinduet som et
  gammelt lysrør. En ny alarm ringer der den står, en som er over får haken sin, og en H som slippes blir til A. Ingenting av det er pynt
  som går av seg selv.
- En animasjon som er ferdig skal slippe taket. `both` på en rad lar den ligge i sitt eget lag, og da glir radene over gruppenavnet som
  skal stå stille. Bruk `backwards`, og `cancel()` på det som er laget med `animate`.
- Alt kan slås av under Innstillinger, og følger «reduser bevegelse» i Windows. Da mangler ingenting.

## Papir og små vinduer

- Det som skrives ut ligger på sitt eget ark: `skrivPapir(html)` i `app.js` legger det i `#arkUt` og skriver ut bare det. Hvitt, ett
  blekk, og hver rad ikke høyere enn ordene i den. Siden står i lyst tema så lenge, for de fleste har appen mørk.
- Ingenting på arket får bygge seg opp. Ellers skrives tegningen ut halvferdig.
- En komponent nevnes én gang, og en kolonne ingen har noe i skrives ikke ut.
- Minste vindu er 960 x 600. Alt nytt prøves der og på 1366 x 768, ikke bare på en stor skjerm.
- En bærbar med 150 % har 1280 x 720. Der gir sidefeltene etter før tabellen (`clampPanes`), dialogen bruker høyden, og hodet på en
  enhet er to linjer.

## Så den er rask

- Det som går hele tiden, går ikke på siden. Vifter og vann i bygget tegnes av `nabe-liv.js` i en egen tråd. Løpende animasjoner i
  stilarket er bare `transform` og `opacity`, på et element for seg, så skjermkortet tar dem alene.
- En klasse på `body` må aldri treffe `*` eller `> *`. Da får hvert element på siden ny stil hver gang den slås av og på. Sett den
  på det den gjelder.
- En egenskap som `--w-devices` settes på ruta den gjelder, ikke på `:root`.
- `:is(.a,.b)` som siste ledd i en velger prøves mot alt på siden. Skriv `.a, .b`.
- Det som ikke har endret seg regnes ikke ut på nytt: `systemeneI` i `nabe-skjema.js`, `enGang` og `iBiter` i `app.js`.
- Lange lister får radene sine mens hånda hviler, langt foran det som ses.
- Mål i en fersk nettleser og fra en tom side. En gammel økt og en tung side før den nye gjør at alt ser tregt ut.

## Stilarket

`nabe.css` har tre deler: verdiene øverst (farger, skrift, hjørner, høyder, tider), reglene for hver del av appen i laget `deler`,
og språket nederst utenfor laget (knapper, felt, faner, lister, dialoger). Det som står utenfor laget vinner alltid. En ny side får
utseendet sitt ved å bruke delene som finnes, og bare plasseringen i laget.

Bjella (`--bjelle`) er en form og ikke en farge. Animasjonen når en gruppe i enhetslista foldes (`nabeGlatt.eske`) skal ikke fjernes
uten å spørre.
