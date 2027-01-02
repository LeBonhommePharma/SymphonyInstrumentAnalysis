# Symphony Instrument Analysis

Standalone mic-capture + spectral analysis project (**not** related to FlexAIDdS).

**iOS / iPadOS / Mac (no ports):** the app ships as a Swift Playgrounds package [`ios/CrayonPiano.swiftpm`](ios/CrayonPiano.swiftpm) — run it directly on **iPadOS 27** in Swift Playgrounds (no Mac needed) or on **macOS 27** in Xcode / Swift Playgrounds. Tap keys, listen through the mic, or replay the built-in demo on the scrolling waveform. See [`ios/README.md`](ios/README.md).

**Web, also no server:** open [`web/keyboard.html`](web/keyboard.html) in Safari (or Chrome). Hold piano keys or type the computer keyboard — **Z = Do3**, **D = Do4**, **Q = La4** — to play crayon notes; **Rejouer** uses a built-in demo if `samples/final_song.wav` is missing. **En cours** follows tab audio in **Chrome** (headphones, no echo into the page). **Safari cannot** capture tab/system audio — use a loopback device as **Micro** then **Écouter**, or play out loud. Live mic on **iPhone 15 Pro** / **iPad A16**: use the HTTPS piano (Safari blocks `getUserMedia` on `file://`). Details in [`web/README.md`](web/README.md).

**Terminal (same layout):** `bash scripts/run_tui.sh` in Ghostty, or `.venv/bin/python scripts/crayon_piano.py` — Listen / Rejouer, density lanes, chroma, keyboard, play-along score. Optional `--wav` 16-bit PCM.

Records from the best available macOS mic, denoises, then estimates:

- clustered sources and note sequences (same 27.5–5000 Hz peak-picker as the crayon piano; vocals and dense highs included)
- play-along scoring: held / need / hit on US or Canadian French CSA keys

**Install + test on this Mac (Ghostty), iPhone 15 Pro, and iPad A16:** [docs/INSTALL_AND_TEST.md](docs/INSTALL_AND_TEST.md). macOS one-shot: `bash scripts/install_macos.sh` then `bash scripts/run_tui.sh`.

## Public live listen (phone on 5G, any network)

The tutorial is a static HTTPS page. Open it **on the device that is making sound**. It uses that device’s microphone (audio only). Soft auto-gain lifts quiet rooms and headphone bleed. It does not play music. `127.0.0.1` and LAN IPs are not reachable on cellular. The public UI is **English and French** first (EN / FR). Live tracks: **density-clustered** — lane count follows the sound.

**Canonical URL** after GitHub Pages is switched on for this repo (Settings → Pages → Source: **GitHub Actions**). Project Pages then appear under the existing `thebonhomme.com` user-site domain. Do **not** attach a CNAME of `thebonhomme.com` to this repo, or the homepage would be stolen:

- Hub: https://thebonhomme.com/SymphonyInstrumentAnalysis/
- Live listen: https://thebonhomme.com/SymphonyInstrumentAnalysis/tutorial/
- Crayon piano (US or Canadian French): https://thebonhomme.com/SymphonyInstrumentAnalysis/piano/
- Play-along for the AKAI MPK mini: https://thebonhomme.com/SymphonyInstrumentAnalysis/play/ (keys and pads over Web MIDI in Chrome, Edge or Firefox; Safari has no Web MIDI, so there it plays from the computer keyboard and the mouse)
- Play-along for the Mac (macOS 15 or newer): `python3 mac/build.py build && bash build/mpk-play-along.sh` puts an app in your own Applications folder that plays along with whatever is playing, in any app, as you hear it in your headphones. The Mac asks once whether it may hear the other apps; the sound stays in memory and is never saved or sent
- ELI5: https://thebonhomme.com/SymphonyInstrumentAnalysis/how-to.html

One-click: [Pages settings](https://github.com/LeBonhommePharma/SymphonyInstrumentAnalysis/settings/pages). The deploy workflow is `.github/workflows/pages.yml`. `GITHUB_TOKEN` cannot create the Pages site from this agent; that toggle is the missing step.

Fastest 5G path that already has HTTPS: copy this `docs/` folder to `symphony/` on `lebonhommepharma.github.io` (this bot cannot push that repo). Then open https://thebonhomme.com/symphony/tutorial/ on the phone.

On an iPhone, tap **Listen with the mic** and allow Microphone. Tab/window capture is a desktop feature.

Local-only fallback (this computer, not 5G):

```bash
python3 scripts/serve_tutorial.py
```

## ♩ BPM counter, and following what is already playing

Every listening surface now counts the tempo of whatever it is analysing — mic, **En cours**, a station stream, or **Rejouer** — and shows it next to the clock as **♩ 140** (**♩ …** while it settles, **♩ —** when idle). One estimator, three ports that pass the same synthetic beats: [`scripts/bpm_tracker.py`](scripts/bpm_tracker.py) (reference), [`web/bpm_tracker.js`](web/bpm_tracker.js), [`ios/CrayonPiano.swiftpm/BpmTracker.swift`](ios/CrayonPiano.swiftpm/BpmTracker.swift). Constants are pinned in [`piano/dsp_contract.json`](piano/dsp_contract.json) → `bpm`.

How it counts: SuperFlux onset strength on log-spaced bands (100 Hz grid), a comb-enhanced autocorrelation over the last 8 s with a mild prior around 128 BPM, then a **Shannon energy-collapse** gate — the onset energy is folded on the candidate period into 16 beat-phase bins, and the tempo is only reported when that fold's entropy collapses (a held tone or a room hum passes the autocorrelation and fails the fold). Confidence and collapse ride along in the tooltip / JSON.

Reroute what is playing into the active tool — honest per platform:

| What is playing | Route | Command / control |
| --- | --- | --- |
| **DI.FM** (any Icecast / Shoutcast / HLS URL) | decode the stream itself | `python3 scripts/stream_bpm.py --pls "DI.FM - Progressive Psy.pls"` · TUI: `python3 scripts/crayon_piano.py --pls …` (Écouter follows the station) · web: **Micro · loopback · Flux → Suivre le flux** (URL or the `.pls`) |
| **Spotify / Apple Music** on this Mac | player state via AppleScript; audio through BlackHole / Loopback when present, else the mic | `python3 scripts/crayon_piano.py --follow` (starts Écouter when they play, stops when they pause; the header names the track) |
| **Anything** in a Chrome tab (Spotify web, Apple Music web, DI.FM web) | tab share | **En cours** on the crayon piano |
| **Anything** on iPhone / iPad (DI.FM app, Spotify, Apple Music) | `AVAudioSession.isOtherAudioPlaying` + the mic (`mixWithOthers` keeps the other app playing) | **Suivre** toggle in the native app |
| A file | ffmpeg decode | `python3 scripts/stream_bpm.py --wav song.wav` |

`stream_bpm.py` prints one live line (`DI.FM - Progressive Psy · ♩ 140 BPM · conf 0.61 · collapse 0.38 · 0:42`) or, with `--json`, one object per half second.

**The DI.FM `.pls` carries your premium listen key in the URL.** It is a credential: `*.pls` / `*.m3u` are gitignored, every tool masks the query string when it prints a URL, and the web page never stores it. Safari cannot capture other tabs or apps (see [`web/README.md`](web/README.md)); on iOS no app can read another app's audio except through the mic — the tools say so instead of pretending.

## How-to (ELI5)

Sound is air wiggling. We count the wiggles per second (**Hz**), then name the instruments and notes.

![Figure 1. Play a song, the mic listens, look at the wiggles, name the sounds.](docs/howto-eli5.png)

Full walkthrough: [docs/HOW_TO_ELI5.md](docs/HOW_TO_ELI5.md) or [docs/how-to.html](docs/how-to.html). Live page: [docs/tutorial/index.html](docs/tutorial/index.html).

### Homepage card (layout-safe)

This bot cannot push `lebonhommepharma.github.io`. Add **one object** to the existing `footerLinks` and `products` arrays in the bundled `index.html` (same card grid, no header/nav/CSS changes). Point at the Pages URL above, or at `/symphony/` if you copy `docs/` into that folder on the homepage repo.

`footerLinks` (after Shannon):

```js
{ name: "Symphony", role: "live listen", glyph: "Hz", c: "var(--cyan)", href: "https://thebonhomme.com/SymphonyInstrumentAnalysis/tutorial/", target: "", rel: "" },
```

`products` (after Shannon):

```js
{ name: "Symphony", kind: "Instrument Analysis", glyph: "Hz", c: "var(--cyan)", href: "https://thebonhomme.com/SymphonyInstrumentAnalysis/tutorial/", cta: "Live listen", desc: "Silent live-listen: see the Hertz of whatever this device is already playing. No background music." },
```

### Flawless HTTPS (`thebonhomme.com` + `www`)

`https://thebonhomme.com` is already a valid GitHub Pages / Let's Encrypt cert (`SAN: thebonhomme.com`).

`https://www.thebonhomme.com` is **not**. GoDaddy has `www` as a CNAME to the apex (`thebonhomme.com`). That lands on GitHub's IPs, but GitHub has not put `www` on the Pages certificate, so TLS presents `*.github.io` and browsers abort before the HTTP 301 to the apex.

GitHub only mints one cert covering **both** names when DNS is:

| Type | Name | Value |
| --- | --- | --- |
| A | `@` | `185.199.108.153` `109.153` `110.153` `111.153` (already correct — keep) |
| CNAME | `www` | `lebonhommepharma.github.io` (**not** `thebonhomme.com`) |
| AAAA | `@` | `2606:50c0:8000::153` … `8003::153` (optional, recommended) |

Do **not** delete MX, SPF, Apple, Microsoft 365, or ENS TXT records.

**Panel (one edit):** [GoDaddy DNS for thebonhomme.com](https://dcc.godaddy.com/control/thebonhomme.com/dns) → CNAME `www` → `lebonhommepharma.github.io` → save. Wait for GitHub to re-issue Let's Encrypt (minutes, sometimes up to an hour). Confirm:

```bash
python3 scripts/https_cert.py
```

You want `FLAWLESS` (www SAN includes `www.thebonhomme.com`). If DNS is right but the cert is still `*.github.io`, on [homepage Pages settings](https://github.com/LeBonhommePharma/lebonhommepharma.github.io/settings/pages) remove and re-add custom domain `thebonhomme.com` (apex stays primary; GitHub then certifies www automatically).

**API:** production key at [developer.godaddy.com/keys](https://developer.godaddy.com/keys), then:

```bash
export GODADDY_API_KEY=...
export GODADDY_API_SECRET=...
python3 scripts/https_cert.py --apply-dns
```

Or repo Actions secrets `GODADDY_API_KEY` + `GODADDY_API_SECRET` and run workflow **Fix www HTTPS (GoDaddy)**. The script only PUTs `CNAME www` and missing apex `AAAA`; it will not replace the rest of the zone.

Do **not** add a `_github-pages-challenge-…` TXT until GitHub shows the token (Pages → Custom domain → Verify). Domain state is currently `unverified`; that does not block the apex cert, but verifying is still a good idea.

If GitHub Pages is not on for this repo yet: **Settings → Pages → Source: GitHub Actions** ([open](https://github.com/LeBonhommePharma/SymphonyInstrumentAnalysis/settings/pages)). The workflow is `.github/workflows/pages.yml`. Actions cannot create the site until that source is selected.

## Setup

macOS (Homebrew + Ghostty):

```bash
bash scripts/install_macos.sh
bash scripts/run_tui.sh
```

Debian/Ubuntu (install OS packages first; `python3-venv` matches the default `python3`):

```bash
sudo apt-get update
sudo apt-get install -y python3-venv ffmpeg
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Cloud / repeatable install:

```bash
bash .cursor/install.sh
```

Verify the analysis path (works without a microphone):

```bash
python3 scripts/smoke_test.py
```

## Usage

```bash
# list mics
python3 scripts/list_mics.py

# probe which mic has best signal / least noise
python3 scripts/probe_mics.py

# record (auto-picks best mic; play music while it runs)
python3 scripts/record_mic.py --seconds 90

# analyze (crayon-piano peak-picker; vocals and highs included)
python3 scripts/analyze_instruments.py captures/<file>.wav

# live BPM of a station, a URL, or a file (ffmpeg decodes; the listen key stays masked)
python3 scripts/stream_bpm.py --pls "DI.FM - Progressive Psy.pls"
python3 scripts/stream_bpm.py --wav captures/<file>.wav --json
```

Outputs land in `analysis_out/` (Markdown + JSON). Raw WAVs stay local in `captures/` (gitignored).

`list_mics.py` / `probe_mics.py` / `record_mic.py` use macOS AVFoundation. Without a capture device they exit 1 with `No AVFoundation audio devices found.` On Linux, use `smoke_test.py` or feed a 16-bit PCM WAV to `analyze_instruments.py`.
