#!/usr/bin/env python3
"""Generate docs/piano/ — the published crayon piano — from web/.

web/keyboard.html is the SOURCE and the only hand-editable copy. This script
is the build step that turns it into the published page, injecting the
Pages-specific chrome (masthead, footer, canonical link) that only makes sense on
the public site.

docs/piano/ is therefore BUILD OUTPUT and is not tracked in git. pages.yml
runs this script and uploads docs/ as the Pages artifact (build_type:
workflow), so what is served is always this script's output and never a
committed copy. Tracking one only created a file that looked editable and
was not: PR #49 and PR #52 both edited it and both were silently discarded.

Enforced by scripts/check_piano_generated.py. Run this script to preview the
staged result locally; it is safe to re-run and overwrites docs/piano/.
"""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC_HTML = ROOT / "web" / "keyboard.html"
SRC_JS = ROOT / "web" / "dual_keyboard.js"
SRC_DSP = ROOT / "web" / "crayon_dsp.js"
SRC_NOW = ROOT / "web" / "now_playing.js"
SRC_BPM = ROOT / "web" / "bpm_tracker.js"
OUT = ROOT / "docs" / "piano"
CANONICAL = "https://thebonhomme.com/SymphonyInstrumentAnalysis/piano/"

# The shared Symphony masthead and footer (docs/ds/bonhomme.css, docs/index.html).
# Injected here because the links only resolve on the public site; the page
# opened from web/ on a laptop has no siblings to link to.
CRUMB = """  <header class="mast pages-crumb"><div class="frame">
    <a class="brand" href="https://thebonhomme.com/"><img class="on-dark" src="ds/brand/bonhomme-mark.svg" width="52" height="39" alt=""><img class="on-light" src="ds/brand/bonhomme-mark-light.svg" width="52" height="39" alt="">Le Bonhomme Pharma</a>
    <nav class="navlinks" aria-label="Symphony">
      <a href="../">Symphony</a>
      <a href="../tutorial/">Live listen</a>
      <a href="./" aria-current="page">Piano</a>
      <a href="../play/">Play</a>
      <a href="../how-to.html">ELI5</a>
    </nav>
  </div></header>
"""

FOOT = """  <footer class="foot"><div class="frame">
    <p>Source : <a href="https://github.com/LeBonhommePharma/SymphonyInstrumentAnalysis">GitHub</a> · fait partie de la famille Le Bonhomme Pharma</p>
  </div></footer>
"""

HEAD_INJECT = f"""  <link rel="canonical" href="{CANONICAL}">
  <meta name="description" content="Pick US ANSI or Canadian French CSA. One board remaps instantly. Ten fingers; extras only if well clustered.">
"""

# web/samples/*.wav is gitignored, so the public site never has the recording
# this line names. Left in, every visitor who pressed Rejouer asked for a file
# that is not there, and the site's daily link check failed on it.
SAMPLE_LINE = 'const SAMPLE_URL = "samples/final_song.wav";'
SAMPLE_NONE = 'const SAMPLE_URL = "";'


def stage() -> None:
    for src in (SRC_HTML, SRC_JS, SRC_DSP, SRC_NOW, SRC_BPM):
        if not src.is_file():
            raise SystemExit(
                "web/keyboard.html, dual_keyboard.js, crayon_dsp.js, now_playing.js, "
                f"and bpm_tracker.js are required (missing {src.name})"
            )
    html = SRC_HTML.read_text(encoding="utf-8")
    if "</head>" not in html or "<body>\n" not in html or "  </main>\n" not in html:
        raise SystemExit("keyboard.html is missing expected markers")
    if "pages-crumb" not in html:
        html = html.replace("</head>", HEAD_INJECT + "</head>", 1)
        html = html.replace("<body>\n", "<body>\n" + CRUMB, 1)
        html = html.replace("  </main>\n", "  </main>\n" + FOOT, 1)
    if html.count(SAMPLE_LINE) != 1:
        raise SystemExit("keyboard.html must set SAMPLE_URL exactly once, as SAMPLE_LINE spells it")
    html = html.replace(SAMPLE_LINE, SAMPLE_NONE)
    # web/ds is a link to docs/ds; the published page sits one level down from it.
    html = html.replace('="ds/', '="../ds/')
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "index.html").write_text(html, encoding="utf-8")
    (OUT / "dual_keyboard.js").write_text(SRC_JS.read_text(encoding="utf-8"), encoding="utf-8")
    (OUT / "crayon_dsp.js").write_text(SRC_DSP.read_text(encoding="utf-8"), encoding="utf-8")
    (OUT / "now_playing.js").write_text(SRC_NOW.read_text(encoding="utf-8"), encoding="utf-8")
    # The tutorial loads ../piano/bpm_tracker.js too, so it must be staged with the piano.
    (OUT / "bpm_tracker.js").write_text(SRC_BPM.read_text(encoding="utf-8"), encoding="utf-8")
    print(f"staged {OUT / 'index.html'}, dual_keyboard.js, crayon_dsp.js, now_playing.js, bpm_tracker.js")


def main() -> None:
    stage()


if __name__ == "__main__":
    main()
