# NABE – Not Another BACnet Explorer

Yes, another one. YABE was taken.

NABE is a BACnet/IP scanner and point browser for building automation work.
It runs on your own machine, talks straight to the plant, and was built for
the awkward cases: plants you only reach through a VPN, buildings that share
one VPN with fifty others, and controllers that refuse to answer a Who-Is.

It also has a small, deeply unimpressed controller for a mascot. It watches
your mouse, falls asleep when you leave, and has opinions about priority 1.

## ⬇ Download

**[Download NABE for Windows](https://github.com/beepbop420/bacnet-explorer/releases/latest/download/NABE-Installasjon.zip)** (≈20 MB)

1. Right-click the zip and choose **Extract All**.
2. Double-click **Installer NABE** in the folder that appears.
3. Done - NABE is in the Start menu.

No administrator rights needed. Everything else in the zip is tucked away;
**Installer NABE** is the only thing you see.

> The interface is in English by default, with Norwegian one click away.
> Code comments are in English, with some Norwegian where the trade speaks it.

---

## What it does

### Find the plant
- Real BACnet broadcast on your own subnet, patient unicast sweep over VPN, or
  through the building's BBMD to see one building on a shared network.
- Ranges as you think of them: `10.0.1.0/24`, one IP, or `10.0.1.10-40`.
- Several network adapters at once: VPN tunnels and the cable side by side.
- One scan for BACnet, Modbus TCP and KNXnet/IP, and M-Bus meters behind a converter.

### Read it
- Values, descriptions, state texts, units, priority arrays, schedules, trend
  logs and active alarms. Live by COV where the controller allows it.
- Drawings of air handling units and heating and cooling circuits, and a system
  picture of the whole plant, made from the point names.
- Modbus (TCP and RTU), KNX and M-Bus are **read only**: there is no code that writes.

### Find what is wrong
- Alarms, faults, overridden points, clocks that disagree, devices that share a
  name, and loops that hunt.
- Says why a device is silent: port conflict, wrong adapter, firewall.

### Change it, carefully
- Writes ask first, show the priority, can release by themselves, and end up in
  a write log for handover.

### Hand it over
- **NABO** turns the points into tags for Niagara: a «Variabel» file for import,
  EDE 2.3 and CSV, with find and replace and a comparison with the last file.

### Live with it
- Remembers sites, notes and pinned points.
- A simulator that runs a site you have read, so you can practise without it.
- No site at hand? There is a practice building inside: a small office block that
  exists on your PC only, with a couple of faults to find.
- Colour-blind palettes, and shapes beside every colour.
- Updates itself, after checking the release signature.

---

## Getting it

### The app (Windows)

```
python lag_installasjon.py
```

builds `dist/NABE-Installasjon.zip` (and a copy with the version in the
name). Unzip it and double-click **Installer NABE** - the only file in it
you can see; the rest sits in a hidden folder next to it. It installs for the current user only - no administrator
rights - with Start menu and desktop shortcuts, an entry in *Apps*, and an
uninstaller that keeps your site memory. The terms and conditions are worth
reading. Nobody does.

NABE runs in its own window (WebView2, already part of Windows 10 and 11).

### In the browser

```
start.bat
```

sets up a virtual environment the first time (from the bundled `pakker/`
folder, so it works offline) and opens NABE at `http://127.0.0.1:8092`.

### Portable

```
python lag_portabel.py
```

builds `dist/NABE-portabel-<version>.zip` with its own Python. Unzip anywhere,
double-click `NABE.bat` (window) or `NABE i nettleser.bat` (browser). Made for
the remote desktop that is the only machine able to reach the plant.

Built and tested with Python 3.14 on Windows 11. `pakker/` holds the exact
package versions NABE is tested with.

---

## Before you change anything

```
python selvtest.py
```

starts three simulated BACnet devices on `127.0.0.2-4` and runs what a
technician does - connect, scan, read, write, release, live, alarms, routers,
diagnostics - against them. Green means go.

`git config core.hooksPath hooks` makes every commit run it first.

---

## Releasing

`venv\Scripts\python.exe lag_release.py` builds the installer and publishes it as
a GitHub release. The release is signed with the maintainer's private key
(`%LOCALAPPDATA%\NABE-signering\privat.key`, made once with
`python nabe_signatur.py ny-nokkel`; keep a backup, it cannot be recreated).
Every NABE carries the public key in `nabe_signatur.py` and installs only what
verifies. This is not a Windows code-signing certificate: it does not change what
SmartScreen or a virus scanner thinks of a file, it makes the self-update
trustworthy. The installer is a zip with a script rather than an unsigned
.exe for that reason; a real certificate would allow a signed .exe later.

---

## Files

| | |
|---|---|
| `server.py` | FastAPI backend: scanning, reading, writing, COV, diagnostics |
| `bacnet_core.py` | BACnet helpers on top of bacpypes3 |
| `index.html`, `nabe.css`, `app.js` | The interface, one page |
| `js/` | The rest of it: start screen, tools, field safety, and the jokes |
| `nabe_app.py` | The desktop window around it |
| `installasjon/` | The installer, uninstaller, icon and the terms |
| `lag_installasjon.py`, `lag_portabel.py` | Build scripts |
| `nabe_sim.py` | The simulator: a scanned site as BACnet devices on 127.0.0.x |
| `nabe_modbus.py`, `nabe_modbus_sim.py` | Modbus TCP (read only) and a Modbus server for testing |
| `nabe_knx.py`, `nabe_knx_sim.py` | KNXnet/IP (read only) and a KNX gateway for testing |
| `nabe_oppdater.py`, `nabe_signatur.py` | Self-update and the Ed25519 signature it checks |
| `selvtest.py` | The self-test |

---

## License

MIT - see [LICENSE](LICENSE). © Martin Lillebø.
Complaints go to YABE.
