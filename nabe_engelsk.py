"""What went wrong, in English.

The modules below server.py know nothing about who is asking, so they say what is wrong in Norwegian. When the page asks for
English, the sentence is put into English at the door, on its way out. One table in one place, so a sentence is not in English
from one page and in Norwegian from another. The self test reads the modules and says when a sentence is missing here.

{} is whatever was filled in: a name, a number, a file.
"""
import re
from typing import Any, List, Tuple

PAR: List[Tuple[str, str]] = [
    # telefonen og delingen
    ("Ikke tillatt fra mobil", "Not allowed from the phone"),
    ("Ikke tillatt", "Not allowed"),
    ("Avvist", "Refused"),
    ("Ikke innlogget", "Not signed in"),
    ("For stor", "Too large"),
    ("Ugyldig JSON", "Not valid JSON"),
    ("Skriving fra mobil er av. Slå den på i NABE på PC-en.", "Writing from the phone is off. Turn it on in NABE on the PC."),
    ("Telefonen får bare overstyre en stund. Tillat å sette punkter fast i NABE på PC-en.", "The phone may only override for a while. Allow setting points for good in NABE on the PC."),
    ("Bare present-value kan settes fra mobil", "Only present-value can be set from the phone"),
    ("Mellom 1 og 8 trinn", "Between 1 and 8 steps"),
    ("Testen tar lengre tid enn grensen på {} min. Færre trinn eller kortere pause.", "The test takes longer than the limit of {} min. Fewer steps, or a shorter pause."),
    ("For mange forsøk. Vent ett minutt.", "Too many attempts. Wait one minute."),
    ("Feil kode, eller koden er utløpt.", "Wrong code, or the code has expired."),
    ("Fant ikke telefonen. Den må være koblet til nå.", "Did not find the phone. It has to be connected now."),
    ("Slå på mobiltilgang først. Den delte visningen åpnes på samme port.", "Turn on mobile access first. The shared view opens on the same port."),
    ("Delingen er ikke på", "Sharing is not on"),
    ("Ugyldig bilde", "Not a valid picture"),
    ("Bildet er for stort", "The picture is too large"),
    ("NABE svarer ikke: {}", "NABE does not answer: {}"),
    ("Porten {} er opptatt eller kunne ikke åpnes.", "Port {} is taken or could not be opened."),
    ("Bare Windows har hotspot", "Only Windows has a hotspot"),
    ("Fikk ikke noe svar fra Windows", "Got no answer from Windows"),
    ("Windows svarte ikke i tide", "Windows did not answer in time"),
    # nettverkskortet
    ("ukjent modus", "unknown mode"),
    ("Bare Windows kan endre kortet herfra. Bruk kommandoen i stedet.", "Only Windows can change the adapter from here. Use the command instead."),
    ("Tok for lang tid. Godkjenningen kan ha blitt stående bak et annet vindu.", "It took too long. The approval may have ended up behind another window."),
    # enheter og logger
    ("Loggen er tom", "The log is empty"),
    ("Loggen svarte ikke", "The log did not answer"),
    ("Fikk ingen poster fra loggen", "Got no records from the log"),
    ("Enheten oppga ingen device-instans", "The device gave no device instance"),
    ("Fant ikke enheten: {}", "Did not find the device: {}"),
    ("Kunne ikke tolke verdien {}: {}", "Could not read the value {}: {}"),
    ("Ukeprogrammet må ha sju dager", "A weekly schedule has to have seven days"),
    # ukeprogram og kalender
    ("Datoen {} må være ÅÅÅÅ-MM-DD", "The date {} has to be YYYY-MM-DD"),
    ("Året i {} er utenfor det BACnet kan lagre", "The year in {} is outside what BACnet can store"),
    ("Måneden i {} finnes ikke", "There is no such month as in {}"),
    ("Dagen i {} finnes ikke", "There is no such day as in {}"),
    ("Uka må være 1-5, last eller *", "The week has to be 1-5, last or *"),
    ("Ukjent type unntak: {}", "Unknown kind of exception: {}"),
    ("Klokkeslettet {} lar seg ikke lese", "The time {} cannot be read"),
    ("Verdien {} passer ikke i dette uret", "The value {} does not fit in this schedule"),
    ("Uret sier ikke hva slags verdi det tar imot", "The schedule does not say what kind of value it takes"),
    ("Prioriteten må være 1-16", "The priority has to be 1-16"),
    # oppdatering og nyhetsbrev
    ("Uventet adresse for oppdatering", "Unexpected address for the update"),
    ("Pakken mangler installasjonen", "The package has no installation in it"),
    ("Oppdatering i appen virker bare på Windows med den vanlige installasjonen", "Updating from the app works only on Windows with the ordinary installation"),
    ("Oppdatering i appen virker bare for installert NABE", "Updating from the app works only when NABE is installed"),
    ("Du har allerede den nyeste versjonen", "You already have the newest version"),
    ("Utgivelsen har ingen signatur, så den installeres ikke av appen", "The release is not signed, so the app does not install it"),
    ("Nedlastingen ble sendt til en uventet adresse", "The download was sent to an unexpected address"),
    ("Filen er større enn forventet", "The file is larger than expected"),
    ("Signaturen stemmer ikke. Ingenting er installert.", "The signature does not match. Nothing is installed."),
    ("Fikk ikke hentet oppdateringen: {}", "Could not fetch the update: {}"),
    ("Pakken inneholder en filsti utenfor mappa. Ingenting er installert.", "The package has a path outside its folder. Nothing is installed."),
    ("Huk av for samtykke først", "Tick the box for consent first"),
    ("Det ser ikke ut som en e-postadresse", "That does not look like an email address"),
    ("Nyhetsbrevet er ikke satt opp ennå", "The newsletter is not set up yet"),
    ("E-posttjenesten tok ikke imot adressen", "The email service did not accept the address"),
    ("Fikk ikke kontakt med e-posttjenesten: {}", "Could not reach the email service: {}"),
    # filer
    ("Fant ingen BACnet-enheter med punkter i fila. Eksporter mappa som har enhetene i seg, som BacnetNetwork.", "Found no BACnet devices with points in the file. Export the folder that holds the devices, such as BacnetNetwork."),
    ("Fila er ikke hel. Eksporter den på nytt.", "The file is not complete. Export it again."),
    ("Dette er ikke en eksport fra Niagara, eller så er den ikke hel ({}).", "This is not an export from Niagara, or it is not complete ({})."),
    ("Ikke en gyldig bog-fil: {}", "Not a valid bog file: {}"),
    ("det ligger ingen file.xml i den", "there is no file.xml in it"),
    ("Zip-fila er ødelagt.", "The zip file is damaged."),
]

FELT = ("error", "feil", "melding")
_MONSTER = [(re.compile(re.escape(no).replace(r"\{\}", "(.+?)"), re.S), en) for no, en in PAR]


def engelsk(tekst: str) -> str:
    """The sentence in English, or as it is when it is not one of ours: what a device answered is already in English."""
    for monster, en in _MONSTER:
        m = monster.fullmatch(tekst)
        if m:
            return en.format(*(engelsk(g) for g in m.groups()))
    return tekst


def svar(d: Any) -> Any:
    """The same answer, with what went wrong in English."""
    if not isinstance(d, dict) or not any(isinstance(d.get(k), str) for k in FELT):
        return d
    return {k: engelsk(v) if k in FELT and isinstance(v, str) else v for k, v in d.items()}
