# Symphony Instrument Analysis

Standalone Python spectral-analysis toolkit plus a crayon piano (native iOS/iPadOS/Mac app, a static web viewer, and a terminal UI).
See [`README.md`](README.md), [`ios/README.md`](ios/README.md), and [`web/README.md`](web/README.md).

- **iOS/iPadOS/Mac app** (`ios/CrayonPiano.swiftpm`): SwiftUI + AVAudioEngine, packaged as a
  Swift Playgrounds App (`.iOSApplication`). Tap keys, live mic, built-in demo, scrolling
  waveform. **No HTTP server, no ports.** Runs on iPadOS 27 in Swift Playgrounds (no Mac) or on
  macOS 27 via Xcode / Swift Playgrounds — open the `.swiftpm` directly (there is no `.xcodeproj`).
- **CLI pipeline** (`scripts/*.py`): numpy/scipy FFT analysis of recorded audio → instrument
  families + note sequences, chord visualizations (matplotlib), and resynthesis.
- **♩ BPM counter** on every surface (web piano, tutorial, TUI, iOS): one estimator,
  `scripts/bpm_tracker.py` is the reference, `web/bpm_tracker.js` and
  `ios/CrayonPiano.swiftpm/BpmTracker.swift` are ports; constants live in
  `piano/dsp_contract.json` → `bpm`. Each port has a self-test on the same synthetic beats
  (`--self-test`, `node web/bpm_tracker.js`, `scripts/run_bpm_selftest.swift` via swiftc).
- **Following what is playing**: `scripts/stream_bpm.py --pls/--url/--wav` decodes a station
  or file with ffmpeg; `scripts/crayon_piano.py --pls/--url` makes Écouter read that stream,
  `--follow` (macOS) starts Écouter on Spotify / Apple Music player state (osascript, loopback
  device first); the web piano has **Suivre le flux**; iOS has **Suivre**
  (`AVAudioSession.isOtherAudioPlaying`). Helpers: `scripts/now_playing.py`.
  A DI.FM `.pls` carries a premium listen key: `*.pls` / `*.m3u` are gitignored, URLs are
  printed masked, never commit or log one.
- **Web viewer** (`web/keyboard.html`): self-contained Web Audio page. Open the file directly
  (`file://`) — replay synthesizes a demo if the WAV is missing. Live mic on iPhone still
  needs the native app (Safari will not grant `getUserMedia` to `file://`).
- **Terminal piano** (`scripts/crayon_piano.py`): Textual TUI matching the HTML layout
  (`piano/ui_contract.json`). On this Mac in Ghostty: `bash scripts/install_macos.sh` then
  `bash scripts/run_tui.sh` (AVFoundation mic). `--self-test` needs no mic.
  Device runbook: [`docs/INSTALL_AND_TEST.md`](docs/INSTALL_AND_TEST.md).
- **Public silent tutorial** (`docs/`): GitHub Pages. Live listen of the device’s current audio.
  Track discrimination uses the same float-dB peak-picker + density cluster as the crayon piano
  (27.5–5000 Hz; vocals and dense highs included).
  Canonical URL: `https://thebonhomme.com/SymphonyInstrumentAnalysis/tutorial/`.
- **Play-along** (`docs/play/`): learn the 25-key AKAI MPK mini. Plain scripts, no build:
  `midi.js` (what the hardware sends), `score.js` (lessons, judge, reading), `sound.js`,
  `stage.js` (draws one frame of the road and the keys), `words.js` (EN/FR), `app.js` (the page).
  The "Any song" shelf: `hear.js` (sound to beats, bars, chords and key; the same reading runs on a
  whole file or every beat on the last 40 s of a live stream), `climb.js` (a chord chart to notes
  for ten steps, and which step comes next), `deck.js` (plays a recording slower at its own pitch,
  takes the sound of a tab or the room), `follow.js` (that shelf's page). Sound is read in the page
  and never stored or sent: only the chords of the last five songs stay, in this browser.
  `keys.webp` and `pads.webp` are path-traced: five rows (up, white lit, black lit, both again
  pressed) and three pads (up, lit, pressed); the lit ones are neutral and take their crayon at
  runtime. Notes use the pinned pitch crayons (`check_palette.py` reads its list). Self-test, no install: `node scripts/play_selftest.js`.
- **Play-along for the Mac** (`mac/`): the same page in an app of its own, which hears whatever app is
  playing as it is in the headphones. `main.m` (Objective-C, one file: a Core Audio tap on the one app
  that plays a song, the MPK over Core MIDI, the page in a WKWebView), `host.js` (what the page gets from
  it, as `window.HOST`; a browser has none), `install.sh` (the template of the installer) and `build.py`
  (`python3 mac/build.py OUT` writes `OUT/mpk-play-along.sh`, one file with everything in it). It keeps
  and sends no sound, and the installer refuses a build that could: see `BANNED` and `WORDS` in
  `build.py`. Tests: `bash mac/test/install.sh OUT` (the installer in every state, on Linux) and
  `.github/workflows/mac-app.yml` (on macOS 26 and 27: installs it, answers the Mac's question, plays
  songs to it from other apps and from browsers, and measures a tap's time against the speaker's).

There is no database, backend service, build step, or test/lint framework configured.

## Setup

Debian/Ubuntu — install OS packages first (`python3-venv` matches the default `python3`), then
create the venv:

```bash
sudo apt-get update
sudo apt-get install -y python3-venv ffmpeg
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Or run `bash .cursor/install.sh` — the same commands as the Cloud Agent install script that
`.cursor/environment.json` invokes.

## Verify the environment

```bash
.venv/bin/python scripts/smoke_test.py
.venv/bin/python scripts/analyze_instruments.py --help
```

The smoke test checks ffmpeg, synthesizes tones for `analyze_instruments.py`, confirms the
capture scripts exit cleanly when no AVFoundation devices exist, checks public tutorial files,
runs `crayon_piano.py --self-test`, runs the three BPM self-tests, and drives the station
route end to end (a `.pls` over a local HTTP server → ffmpeg → `stream_bpm.py`, key masked).

## Cursor Cloud specific instructions

- The repo-managed `.cursor/environment.json` runs `bash .cursor/install.sh`, which creates
  `.venv` and installs `requirements.txt`. Use `.venv` before running Python (activate it or
  call `.venv/bin/python`).
- **matplotlib** is required by `scripts/visualize_chords.py`, `visualize_chord_layers.py`,
  `chord_pitch_colors.py`, and `resynth_from_chords.py`. It is pinned in `requirements.txt`, so
  the venv install covers it.
- **matplotlib is headless here:** run visualization scripts with `MPLBACKEND=Agg` (they
  `savefig` PNGs into `analysis_out/`; there is no display).
- `scripts/list_mics.py`, `scripts/probe_mics.py`, and `scripts/record_mic.py` use macOS
  AVFoundation via ffmpeg. On Linux they exit 1 with `No AVFoundation audio devices found.` —
  that is expected; do not treat it as a setup failure. Demonstrate the working path with
  `scripts/smoke_test.py` or by analyzing a 16-bit PCM WAV with `scripts/analyze_instruments.py`.
- **iOS app cannot be built on this Linux VM** (no Xcode/Swift toolchain). Edit Swift under
  `ios/CrayonPiano.swiftpm/` and verify the shared logic through the web piano at
  `file:///workspace/web/keyboard.html` (it mirrors the same crayon map, FFT peak-picker, and
  waveform transform).
- Public tutorial: `python3 scripts/serve_tutorial.py` locally. Do not set this repo’s Pages
  custom domain to `thebonhomme.com` (that domain belongs to `lebonhommepharma.github.io`).

### Input data is not committed
`captures/*.wav` and `web/samples/*.wav` are gitignored and **absent on a fresh checkout**.
The web replay button, the iOS **Rejouer** control, and the TUI all fall back to a built-in
8 s synth demo, so you do **not** need a WAV or a local server to demonstrate the piano.

- `scripts/analyze_instruments.py <file.wav>` requires a **16-bit PCM** WAV.
- `scripts/visualize_chords.py` takes `--wav` / `--chords` / `--out-dir`
  (defaults: `captures/final_song.wav`, `analysis_out/final_song_chords.json`).
  A missing default WAV skips the chroma heatmap; a missing explicit `--wav` is
  an error.
- `scripts/visualize_chord_layers.py` and `scripts/resynth_from_chords.py` take
  `--chords` / `--out-dir` (same default chords JSON).

If no real capture is available, generate a synthetic 16-bit PCM WAV with `wave` + `numpy` to
exercise the Python pipeline.

### Web viewer (no port)
Open the file directly (no server):

```bash
xdg-open web/keyboard.html   # or in Chrome/Safari: file:///workspace/web/keyboard.html
```

Hold piano keys or type the computer keyboard (Z = Do3, D = Do4, Q = La4) to play notes. **Rejouer** runs the built-in demo.
Do not start `python3 -m http.server` unless you are specifically testing a WAV fetch.
