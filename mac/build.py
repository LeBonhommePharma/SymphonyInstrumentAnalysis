#!/usr/bin/env python3
"""The Mac app and the iPad app around the Play page.

    python3 mac/build.py OUT      writes OUT/page.html (docs/play/ as one file, with mac/host.js in front), OUT/mpk-play-along.sh (the Mac's installer)
                                  OUT/PlayAlong.swiftpm (the iPad app, ready to open in Xcode, the page in it) and OUT/mpk-on-ipad.sh (which puts it on an iPad)

The installer is one text file. It carries the page and the source, and builds the program with Apple's own compiler on the Mac it runs on.
"""
import base64, pathlib, re, shutil, sys

HERE = pathlib.Path(__file__).resolve().parent
DOCS = HERE.parent / "docs"
IOS = HERE.parent / "ios"
SITE = "https://thebonhomme.com/SymphonyInstrumentAnalysis/"
SCRIPTS = ["../i18n.js", "words.js", "midi.js", "score.js", "sound.js", "stage.js", "hear.js", "climb.js", "deck.js", "follow.js", "app.js"]
# The page holds everything it needs, so it is allowed nothing from outside. blob: is its own sound program.
CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'"
# What the finished program must not be able to do, by the names of the Mac's own calls: press keys, move the mouse, look at screens or into other
# programs, use a network, or write sound or anything else to a file.
BANNED = (r"(^|[^A-Za-z_$0-9])_(CGEvent|CGPost|CGWarp|CGWindow|CGDisplay|CGPreflight|CGRequest|AXIs|AXUI|AXObserver|IOHID|IOConnect|SCStream|task_for_pid|mach_vm|vm_read|proc_pidinfo|ptrace|socket|connect|getaddrinfo|CFSocket|CFNetwork|nw_|OSAKit|AudioFile|ExtAudioFile|AudioQueue|fopen|fwrite|open|creat|write|system|popen|posix_spawn|fork|exec|pread|pwrite|send|recv|CFWriteStream|CFReadStream|CFHTTP|CFHost|CFURLWrite|CGImageDestination|NSClassFromString)[A-Za-z_$0-9]*$"
          r"|_OBJC_CLASS_._(NSURLSession|NSURLConnection|NSAppleScript|OSAScript|SCStream|NSTask|NWConnection|NSFileHandle|NSOutputStream|AVAudioFile|AVAudioRecorder|AVCapture|AVAssetWriter|CGEvent)")

# and the names of things it could ask for by name while it runs: messages to objects, and functions looked up by their name
WORDS = ("CGEvent|CGPost|CGWindowList|CGDisplayCreate|AXUIElement|AXIsProcess|IOHID|SCStream|SCShareable|NSURLSession|NSURLConnection|NSAppleScript|OSAScript|NSTask|NSFileHandle|NSOutputStream|AVAudioFile|AVAudioRecorder|AVCapture|AVAssetWriter"
         "|writeToFile|writeToURL|createFileAtPath|dataTaskWith|uploadTaskWith|downloadTaskWith|posix_spawn|getaddrinfo|CFWriteStream|CGImageDestination")

def read(path):
    return path.read_text(encoding="utf8")


def data(path, kind):
    return f"data:{kind};base64," + base64.b64encode(path.read_bytes()).decode()


def script(src):
    assert "</script" not in src.lower(), "a script would close its own tag"
    return "<script>\n" + src + "\n</script>"


def once(h, old, new):
    assert h.count(old) == 1, (h.count(old), old[:80])
    return h.replace(old, new)


def page(pad=False):
    play, h = DOCS / "play", read(DOCS / "play/index.html")
    css = "".join(read(DOCS / p) for p in ("ds/tokens.css", "ds/bonhomme.css", "play/play.css"))
    css = re.sub(r"url\(['\"]?(fonts/[^'\")]+)['\"]?\)", lambda m: "url(" + data(DOCS / "ds" / m.group(1), "font/woff2") + ")", css)
    css += "\n.mast .navlinks, .foot { display: none; }\n"  # the site's own ways around: an app has none
    h = re.sub(r'  <link rel="(?:stylesheet|apple-touch-icon|canonical|alternate|icon)"[^>]*>\n', "", h)
    h = re.sub(r'  <meta (?:property="og:|name="description")[^>]*>\n', "", h)
    h = once(h, '  <script src="../theme.js"></script>', f'  <meta http-equiv="Content-Security-Policy" content="{CSP}">\n  <style>\n{css}\n  </style>\n  {script(read(HERE / "host.js"))}\n  {script(read(DOCS / "theme.js"))}')
    for f in SCRIPTS:
        own = "\n  " + script(read(IOS / "words.js")) if pad and f == "words.js" else ""
        h = once(h, f'  <script src="{f}"></script>', "  " + script(read(DOCS / "i18n.js" if f.startswith("..") else play / f)) + own)
    for f in ("keys.webp", "pads.webp"):
        h = once(h, f'src="{f}"', f'src="{data(play / f, "image/webp")}"')
    h = once(h, 'href="mpk-map.jpg"', f'href="{data(play / "mpk-map.jpg", "image/jpeg")}"')
    h = h.replace('"../ds/brand/bonhomme-mark.svg"', f'"{data(DOCS / "ds/brand/bonhomme-mark.svg", "image/svg+xml")}"')
    h = re.sub(r'href="\.\./([^"]*)"', lambda m: f'href="{SITE}{m.group(1)}"', h).replace('href="./"', 'href="#"')
    left = re.findall(r'(?:src|href)="(?!data:|https:|#)[^"]*"', h)
    assert not left, left
    return h


def installer(h):
    parts = [("main.m", "$work/main.m", read(HERE / "main.m")), ("page.html", "$app/Resources/page.html", h), ("Info.plist", "$app/Info.plist", read(HERE / "Info.plist"))]
    doc = []
    for i, (name, to, text) in enumerate(parts):
        end = f"END_OF_FILE_{i + 1}"
        assert end not in text, name
        doc.append(f"cat > \"{to}\" <<'{end}'\n{text.rstrip(chr(10))}\n{end}")
    icon = base64.encodebytes((HERE / "icon.icns").read_bytes()).decode().rstrip("\n")
    doc.append(f"base64 --decode > \"$app/Resources/icon.icns\" <<'END_OF_ICON'\n{icon}\nEND_OF_ICON")
    assert "'" not in BANNED, "it stands between single quotes"
    return once(once(read(HERE / "install.sh"), "#FILES#", "\n".join(doc)), "#BANNED#", BANNED).replace("#WORDS#", WORDS)


def on_ipad(pad):
    doc = []
    for i, f in enumerate(sorted(p for p in pad.rglob("*") if p.is_file() and p.name != "Test.swift")):
        end, to = f"END_OF_FILE_{i + 1}", "$new/" + f.relative_to(pad).as_posix()
        if f.suffix == ".png":
            doc.append(f"base64 --decode > \"{to}\" <<'{end}'\n{base64.encodebytes(f.read_bytes()).decode().rstrip(chr(10))}\n{end}")
        else:
            assert end not in read(f), f
            doc.append(f"cat > \"{to}\" <<'{end}'\n{read(f).rstrip(chr(10))}\n{end}")
    return once(read(IOS / "install.sh"), "#FILES#", "\n".join(doc))


if __name__ == "__main__":
    out = pathlib.Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    h = page()
    (out / "page.html").write_text(h, encoding="utf8")
    (out / "mpk-play-along.sh").write_text(installer(h), encoding="utf8")
    pad = out / "PlayAlong.swiftpm"
    shutil.rmtree(pad, ignore_errors=True)
    shutil.copytree(IOS / "PlayAlong.swiftpm", pad)
    (pad / "page.html").write_text(page(pad=True), encoding="utf8")
    (out / "mpk-on-ipad.sh").write_text(on_ipad(pad), encoding="utf8")
    print(f"page {len(h) // 1024} KB, installer {(out / 'mpk-play-along.sh').stat().st_size // 1024} KB")
