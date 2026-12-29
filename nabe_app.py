"""
NABE som eget program: serveren og et eget vindu i én prosess.

Vinduet er WebView2, motoren som allerede ligger i Windows, så det er den
samme siden som i nettleseren - bare uten adresselinje og faner, med NABE
sitt eget ikon og navn på oppgavelinja. Lukker du vinduet, stopper NABE.

Startes av snarveien installasjonsprogrammet lager:
    python\\pythonw.exe -s nabe_app.py
"""
import ctypes
import json
import os
import socket
import sys
import threading
import time
from pathlib import Path

HER = Path(__file__).parent
APP_ID = "Lillebo.NABE"


def ledig_port(foretrukket: int = 8092) -> int:
    """8092 hvis den er ledig, ellers hva som helst - nettleserversjonen kan
    godt kjøre samtidig."""
    for port in (foretrukket, 0):
        s = socket.socket()
        try:
            s.bind(("127.0.0.1", port))
            return s.getsockname()[1]
        except OSError:
            continue
        finally:
            s.close()
    return foretrukket


def sett_tittellinje(tittel: str, bak: str, tekst: str, kant: str, mork: bool):
    """Paint Windows' own title bar in the app's colours, so the window reads
    as one surface. Colours the system takes are hex; anything else is left."""
    try:
        def ref(f):
            f = f.strip().lstrip("#")
            return int(f[4:6] + f[2:4] + f[0:2], 16) if len(f) == 6 else None
        u = ctypes.windll.user32
        u.FindWindowW.restype = ctypes.c_void_p
        hwnd = u.FindWindowW(None, tittel)
        if not hwnd:
            return
        dwm = ctypes.windll.dwmapi
        dwm.DwmSetWindowAttribute.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_void_p, ctypes.c_uint]
        # 20 dark mode, 34 border, 35 caption, 36 caption text.
        for attr, verdi in ((20, 1 if mork else 0), (34, ref(kant)), (35, ref(bak)), (36, ref(tekst))):
            if verdi is not None:
                v = ctypes.c_int(verdi)
                dwm.DwmSetWindowAttribute(hwnd, attr, ctypes.byref(v), 4)
    except Exception:
        pass


def lys_opp_knappen(tittel: str) -> bool:
    """The button on the taskbar blinks three times and stays lit until the window is looked at, the way Windows says that a program
    wants something. It asks for nobody's permission and makes no sound."""
    class Blink(ctypes.Structure):
        _fields_ = [("cbSize", ctypes.c_uint), ("hwnd", ctypes.c_void_p), ("dwFlags", ctypes.c_uint), ("uCount", ctypes.c_uint), ("dwTimeout", ctypes.c_uint)]
    try:
        u = ctypes.windll.user32
        u.FindWindowW.restype = ctypes.c_void_p
        u.GetForegroundWindow.restype = ctypes.c_void_p
        hwnd = u.FindWindowW(None, tittel)
        if not hwnd or hwnd == u.GetForegroundWindow():
            return False
        b = Blink(ctypes.sizeof(Blink), hwnd, 2, 3, 0)           # 2: the button on the taskbar, and not the window itself
        u.FlashWindowEx.argtypes = [ctypes.c_void_p]
        u.FlashWindowEx(ctypes.byref(b))
        return True
    except Exception:
        return False


class Varsel:
    """A notification from Windows, for somebody who has another window in front.

    The page cannot give one by itself: WebView2 answers «denied» before anybody has been asked, so in the window of NABE no
    notification was ever seen. The window gives it instead. There is an icon by the clock for as long as the notification stands, and
    not after. A press on it brings NABE forward, and `trykket` is told which it was."""

    class Data(ctypes.Structure):
        _fields_ = [("cbSize", ctypes.c_uint), ("hWnd", ctypes.c_void_p), ("uID", ctypes.c_uint), ("uFlags", ctypes.c_uint), ("uCallbackMessage", ctypes.c_uint), ("hIcon", ctypes.c_void_p),
                    ("szTip", ctypes.c_wchar * 128), ("dwState", ctypes.c_uint), ("dwStateMask", ctypes.c_uint), ("szInfo", ctypes.c_wchar * 256), ("uVersion", ctypes.c_uint),
                    ("szInfoTitle", ctypes.c_wchar * 64), ("dwInfoFlags", ctypes.c_uint), ("guidItem", ctypes.c_byte * 16), ("hBalloonIcon", ctypes.c_void_p)]

    def __init__(self, tittel: str, ikon: Path, trykket):
        self.tittel, self.ikon, self.trykket = tittel, ikon, trykket
        self.hwnd, self.merke, self.oppe, self.vist, self.klar = None, "", False, 0, threading.Event()
        self.neste = None
        self.laas = threading.Lock()

    def foran(self) -> bool:
        u = ctypes.windll.user32
        u.FindWindowW.restype = u.GetForegroundWindow.restype = ctypes.c_void_p
        return u.FindWindowW(None, self.tittel) == u.GetForegroundWindow()

    def vis(self, overskrift: str, tekst: str, merke: str = "") -> bool:
        """False when nothing is shown: somebody is looking at NABE already, or Windows would not."""
        try:
            if self.foran():
                return False
            with self.laas:
                if self.hwnd is None and not self.klar.is_set():
                    threading.Thread(target=self._traad, daemon=True).start()
                if not self.klar.wait(3) or not self.hwnd:
                    return False
            self.neste = (str(overskrift)[:63], str(tekst)[:255] or " ", str(merke)[:200])
            return bool(ctypes.windll.user32.PostMessageW(ctypes.c_void_p(self.hwnd), 0x8002, 0, 0))
        except Exception:
            return False

    def _navn(self):
        """What Windows calls the one who says it. Without a name of its own it is said by «Python»."""
        try:
            import winreg
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, rf"Software\Classes\AppUserModelId\{APP_ID}") as k:
                winreg.SetValueEx(k, "DisplayName", 0, winreg.REG_SZ, "NABE")
                winreg.SetValueEx(k, "IconUri", 0, winreg.REG_SZ, str(self.ikon))
        except OSError:
            pass

    def _traad(self):
        u, s = ctypes.windll.user32, ctypes.windll.shell32
        PROC = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_ssize_t)
        u.DefWindowProcW.restype, u.DefWindowProcW.argtypes = ctypes.c_ssize_t, [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_ssize_t]
        u.LoadImageW.restype = u.CreateWindowExW.restype = u.FindWindowW.restype = ctypes.c_void_p
        s.Shell_NotifyIconW.argtypes = [ctypes.c_uint, ctypes.c_void_p]
        u.PostMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_ssize_t]

        class Klasse(ctypes.Structure):
            _fields_ = [("style", ctypes.c_uint), ("proc", PROC), ("a", ctypes.c_int), ("b", ctypes.c_int), ("inst", ctypes.c_void_p), ("ikon", ctypes.c_void_p), ("peker", ctypes.c_void_p),
                        ("bak", ctypes.c_void_p), ("meny", ctypes.c_wchar_p), ("navn", ctypes.c_wchar_p)]

        def data(flagg):
            return self.Data(ctypes.sizeof(self.Data), self.hwnd, 1, flagg, 0x8001, liten, "NABE", hBalloonIcon=stor)

        def bort():
            if self.oppe:
                self.oppe = False
                s.Shell_NotifyIconW(2, ctypes.byref(data(0)))

        def proc(h, m, w, l):
            if m == 0x8002 and self.neste:
                (overskrift, tekst, self.merke), self.neste = self.neste, None
                bort()                                              # one at a time: the last that happened is what there is to know
                d = data(0x1 | 0x2 | 0x4 | 0x10)
                # NABE's own icon, no sound, and not at all while Windows is told to be quiet.
                d.szInfoTitle, d.szInfo, d.dwInfoFlags = overskrift, tekst, 0x4 | 0x20 | 0x10 | 0x80
                self.oppe = bool(s.Shell_NotifyIconW(0, ctypes.byref(d)))
                return 0
            if m == 0x8001:
                hva = l & 0xFFFF
                if hva == 0x402:                                    # it is on the screen
                    self.vist += 1
                elif hva in (0x405, 0x202):                         # pressed, it or the icon
                    merke = self.merke
                    bort()
                    v = u.FindWindowW(None, self.tittel)
                    if v:
                        if u.IsIconic(ctypes.c_void_p(v)):
                            u.ShowWindow(ctypes.c_void_p(v), 9)
                        u.SetForegroundWindow(ctypes.c_void_p(v))
                    threading.Thread(target=self.trykket, args=(merke,), daemon=True).start()
                elif hva in (0x403, 0x404):                         # gone, by itself or put away
                    bort()
                return 0
            return u.DefWindowProcW(h, m, w, l)

        try:
            self._navn()
            stor, liten = (u.LoadImageW(None, str(self.ikon), 1, n, n, 0x10) for n in (48, 16))
            self._proc = PROC(proc)                                 # kept: Windows calls it for as long as the window lives
            k = Klasse(0, self._proc, 0, 0, None, None, None, None, None, "NabeVarsel")
            u.RegisterClassW(ctypes.byref(k))
            self.hwnd = u.CreateWindowExW(0, "NabeVarsel", "NabeVarsel", 0, 0, 0, 0, 0, None, None, None, None)
        finally:
            self.klar.set()
        from ctypes import wintypes
        m = wintypes.MSG()
        while self.hwnd and u.GetMessageW(ctypes.byref(m), None, 0, 0) > 0:
            u.DispatchMessageW(ctypes.byref(m))


def sett_ikon(tittel: str, ikon: Path):
    """Put NABE's own icon on the window and its taskbar button. WebView2
    windows otherwise carry the icon of the program that opened them -
    here that is Python's."""
    try:
        u = ctypes.windll.user32
        u.FindWindowW.restype = ctypes.c_void_p
        u.LoadImageW.restype = ctypes.c_void_p
        u.SendMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_void_p, ctypes.c_void_p]
        hwnd = u.FindWindowW(None, tittel)
        if not hwnd:
            return
        stor = u.LoadImageW(None, str(ikon), 1, 48, 48, 0x10)
        liten = u.LoadImageW(None, str(ikon), 1, 16, 16, 0x10)
        u.SendMessageW(hwnd, 0x80, 1, stor)
        u.SendMessageW(hwnd, 0x80, 0, liten)
    except Exception:
        pass


def allerede_aapen() -> bool:
    """One NABE at a time. A second window would share the same WebView2
    profile, which the first holds locked - the second then opens nothing.
    So a second start brings the first one forward instead."""
    try:
        u = ctypes.windll.user32
        u.FindWindowW.restype = ctypes.c_void_p
        hwnd = u.FindWindowW(None, "NABE")
        if not hwnd:
            return False
        u.ShowWindow(ctypes.c_void_p(hwnd), 9)          # SW_RESTORE
        u.SetForegroundWindow(ctypes.c_void_p(hwnd))
        return True
    except Exception:
        return False


def main():
    if allerede_aapen():
        return
    data = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "NABE"
    data.mkdir(parents=True, exist_ok=True)
    port = ledig_port()
    base = f"http://127.0.0.1:{port}"
    os.environ["NABE_DATA"] = str(data)
    os.environ.setdefault("NABE_ALLOWED_ORIGINS", base)

    # Without its own id, Windows files the window under python.exe and shows
    # the Python icon on the taskbar. With one, it takes the shortcut's.
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_ID)
    except Exception:
        pass

    # A console-less pythonw has no stdout; uvicorn's logger must not trip on it.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w")
    if sys.stderr is None:
        sys.stderr = open(data / "nabe.log", "a", encoding="utf-8")

    sys.path.insert(0, str(HER))
    os.chdir(HER)
    import uvicorn
    # A folder unpacked from a downloaded zip carries Windows' "from the internet" mark on its files, and .NET then
    # refuses to load WebView2's DLL. Take the mark off the DLLs before webview asks for them.
    for dp, _, filer in os.walk(HER / "python" / "Lib" / "site-packages" / "webview"):
        for f in filer:
            if f.lower().endswith((".dll", ".exe", ".pyd")):
                try:
                    os.remove(os.path.join(dp, f) + ":Zone.Identifier")
                except OSError:
                    pass
    import webview

    config = uvicorn.Config("server:app", host="127.0.0.1", port=port,
                            log_level="warning", lifespan="on")
    server = uvicorn.Server(config)
    traad = threading.Thread(target=server.run, daemon=True)
    traad.start()

    # The window comes back where it was left - maximised if it was, and
    # maximised the first time. A position Windows gives a minimised window
    # (-32000) or one off every screen is no place to come back to.
    geo_fil = data / "vindu.json"
    try:
        geo = json.loads(geo_fil.read_text(encoding="utf-8"))
    except Exception:
        geo = {}
    if not isinstance(geo.get("x"), int) or not isinstance(geo.get("y"), int) or min(geo["x"], geo["y"]) < -2000:
        geo.pop("x", None); geo.pop("y", None)
    if geo.get("b", 0) < 960 or geo.get("h", 0) < 600:
        geo.pop("b", None); geo.pop("h", None)
    TILSTAND = {"maks": geo.get("maks", True), "min": False}

    class Api:
        """What the page can ask of the window."""
        tillat_lukking = False
        full = False
        var_maks = False

        def lukk(self):
            Api.tillat_lukking = True
            vindu.destroy()

        def fullskjerm(self):
            """Full screen and back; says which it became."""
            if not Api.full:
                Api.var_maks = TILSTAND["maks"]
            vindu.toggle_fullscreen()
            Api.full = not Api.full
            # Back it is a normal window at the old size: a maximised one
            # has to be told, or it stays that with the wrong button.
            if not Api.full and Api.var_maks:
                vindu.maximize()
            return Api.full

        def tittellinje(self, bak, tekst, kant, mork):
            sett_tittellinje("NABE", bak, tekst, kant, bool(mork))

        def lys_opp(self):
            return lys_opp_knappen("NABE")

        def varsle(self, overskrift, tekst, merke=""):
            return varsel.vis(overskrift, tekst, merke)

        def velg_mappe(self, start=""):
            """Windows' folder dialog, owned by this window."""
            valgt = vindu.create_file_dialog(webview.FOLDER_DIALOG, directory=start or "")
            return valgt[0] if valgt else None

    varsel = Varsel("NABE", HER / "nabe.ico", lambda merke: vindu.evaluate_js(f"window.nabeVarselTrykk && window.nabeVarselTrykk({json.dumps(merke)})"))
    vindu = webview.create_window(
        "NABE", html="<body style='background:#111113'></body>", width=geo.get("b", 1440), height=geo.get("h", 900),
        x=geo.get("x"), y=geo.get("y"), min_size=(960, 600), maximized=TILSTAND["maks"],
        background_color="#111113", text_select=True, js_api=Api())

    # Whether it is maximised or minimised now, from the window's own events.
    def _maks():
        TILSTAND["maks"] = True; TILSTAND["min"] = False

    def _min():
        TILSTAND["min"] = True

    def _vanlig():
        TILSTAND["maks"] = False; TILSTAND["min"] = False
    for navn, f in (("maximized", _maks), ("minimized", _min), ("restored", _vanlig)):
        ev = getattr(vindu.events, navn, None)
        if ev is not None:
            ev += f

    def lukker():
        """
        The plug that will not come out. Closing with points still commanded
        by this NABE is how a plant gets left in manual - so the page is
        asked to show what is still overridden, and closes itself once you
        have chosen. With nothing outstanding the window simply closes.
        """
        try:
            ny = dict(geo)
            # Full screen says nothing about the window you came from.
            if not Api.full:
                ny["maks"] = TILSTAND["maks"]
            # Minimised or maximised, the size and place are not the window's
            # own: the last normal ones are kept.
            if not Api.full and not TILSTAND["min"] and not TILSTAND["maks"] and min(vindu.x, vindu.y) > -2000:
                ny.update({"b": vindu.width, "h": vindu.height, "x": vindu.x, "y": vindu.y})
            json.dump(ny, geo_fil.open("w", encoding="utf-8"))
        except Exception:
            pass
        if Api.tillat_lukking:
            return True
        try:
            import urllib.request
            with urllib.request.urlopen(base + "/api/mine", timeout=1) as r:
                mine = json.loads(r.read())["overstyrt"]
            Api.usikker = 0.0
        except Exception:
            # No answer is not «nothing is overridden». The page asks once more and says so; pressed again soon after, the window
            # closes whatever the state is, so that it can never be stuck.
            if time.monotonic() - getattr(Api, "usikker", 0.0) < 20 and getattr(Api, "usikker", 0.0):
                return True
            Api.usikker = time.monotonic()
            mine = [{"naabar": True}]
        # Only what can be released from here stops the window: a point on a
        # network you have left waits for the next visit, where NABE reminds
        # you on start.
        if not any(o.get("naabar", True) for o in mine):
            return True
        # Asked from another thread, after this handler has returned. Called
        # here, evaluate_js waits for the window's own thread - which is the
        # one sitting in this handler waiting for it: Windows then marks NABE
        # "not responding" and the guard never shows. Seen with one point
        # still overridden at pri 8.
        threading.Thread(target=lambda: vindu.evaluate_js(
            "typeof visLukkVakt === 'function' ? visLukkVakt() : window.pywebview.api.lukk()"),
            daemon=True).start()
        return False

    vindu.events.closing += lukker
    vindu.events.closed += lambda: setattr(server, "should_exit", True)
    vindu.events.shown += lambda: sett_ikon("NABE", HER / "nabe.ico")

    # The window and the server take about a second each, so they start side by
    # side, and the page is loaded as soon as both are there.
    def side():
        for _ in range(400):
            if server.started:
                break
            time.sleep(0.03)
        vindu.load_url(base)
    vindu.events.shown += lambda: threading.Thread(target=side, daemon=True).start()
    # Without this, WebView2 in pywebview drops every download from the page
    # without a word - the EDE and CSV exports would go nowhere.
    webview.settings["ALLOW_DOWNLOADS"] = True
    # The page keeps its settings, site memory in the browser and theme
    # between runs only if WebView2 is told where to keep them.
    webview.start(gui="edgechromium", private_mode=False,
                  storage_path=str(data / "webview"))
    server.should_exit = True
    traad.join(timeout=3)
    # Gone when the window is gone. Python would otherwise wait at exit for
    # every worker thread still in a call - a ping to a dead address, a read
    # from a controller behind a tunnel that dropped - and NABE would hang
    # on with no window. Everything worth keeping is written as it happens.
    try:
        sys.stderr.flush()
    except Exception:
        pass
    os._exit(0)


if __name__ == "__main__":
    main()
