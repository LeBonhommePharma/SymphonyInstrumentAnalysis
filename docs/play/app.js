/**
 * The page: what falls, what lights up, and what the keyboard says.
 *
 * midi.js names what a hand did, score.js judges it, sound.js plays it.
 * Two clocks meet here. The audio clock says which beat you are HEARING, output
 * delay included, and a Web MIDI event says when the key went down, both on the
 * same timeline, so a hit is compared with what was in your ears at that moment.
 */
(function () {
  "use strict";

  var M = PLAY_MIDI, P = PLAY_SCORE, t = I18N.t;
  function $(id) { return document.getElementById(id); }

  /* Pitch crayons, C to B: the same twelve as Piano-crayon and the Symphony ruler.
     Pinned by piano/palette_allowlist.json; scripts/check_palette.py reads this line. */
  var CRAYONS = [[251, 2, 7], [198, 64, 42], [253, 128, 8], [255, 255, 10], [128, 255, 8], [33, 255, 6], [52, 168, 88], [102, 255, 204], [102, 204, 255], [0, 0, 255], [128, 0, 255], [251, 2, 255]];
  var ABC = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  var DO = ["Do", "Do♯", "Ré", "Ré♯", "Mi", "Fa", "Fa♯", "Sol", "Sol♯", "La", "La♯", "Si"];
  var BLACK = { 1: 1, 3: 1, 6: 1, 8: 1, 10: 1 };
  function pc(n) { return ((n % 12) + 12) % 12; }
  function crayon(n) { return "rgb(" + CRAYONS[pc(n)].join(",") + ")"; }
  /** Ink or pale letters on a crayon, whichever reads better there. */
  function letters(n) {
    var l = CRAYONS[pc(n)].map(function (c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] > 0.16 ? "v-ink" : "v-pale";
  }

  /* ───────── What the page remembers, in this browser only ───────── */
  var KEEP = "symphony-play";
  var kept = (function () { try { return JSON.parse(localStorage.getItem(KEEP)) || {}; } catch (e) { return {}; } })();
  kept.songs = kept.songs || {};
  function keep() { try { localStorage.setItem(KEEP, JSON.stringify(kept)); } catch (e) { /* a private window: nothing is kept */ } }
  function log(id) { return kept.songs[id] = kept.songs[id] || { heard: 0, found: 0, time: 0, runs: [] }; }

  var SPEEDS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2];
  var S = {
    base: null, song: null, loop: null, file: null, hands: "both",
    mode: kept.mode || "wait", speed: kept.speed || 0.6, names: kept.names || (I18N.lang === "fr" ? "do" : "abc"), click: kept.click !== false, lag: kept.lag || 0,
    run: null, take: null, next: null, mine: 0.9, under: 0.7
  };
  var mpk = new M.Mpk(kept.mpk);

  /* ───────── Sound ───────── */
  var sound = null, waking = null, early = [], hearing = null;
  function wake() {
    if (sound) { if (sound.ctx.state !== "running") sound.ctx.resume(); return Promise.resolve(sound); }
    if (!waking) waking = PLAY_SOUND.open().then(function (s) {
      sound = s; if (!s) { coach(t("playNoSound")); return null; }
      s.send({ c: "level", mine: S.mine, under: S.under }); early.forEach(s.send); early = []; return s;
    }, function () { waking = null; early = []; coach(t("playNoSound")); return null; });
    return waking;
  }
  /** Browsers keep a page silent until it is clicked, and a pad on the MPK is no click. Say so, then go on. */
  function audible() {
    return hearing || (hearing = wake().then(function (s) {
      if (!s || s.ctx.state === "running") { hearing = null; return s; }
      return new Promise(function (ok) {
        var ask = setTimeout(function () { coach(t("playSayClick")); }, 300);
        function go() { if (s.ctx.state !== "running") return; clearTimeout(ask); s.ctx.removeEventListener("statechange", go); hearing = null; ok(s); }
        s.ctx.addEventListener("statechange", go); go();
      });
    }));
  }
  ["pointerdown", "keydown"].forEach(function (n) { window.addEventListener(n, function () { if (sound && sound.ctx.state !== "running") sound.ctx.resume(); }, true); });
  function send(m) { if (sound) sound.send(m); else if (waking) early.push(m); }
  /** The second of audio in your ears at a moment of the page's clock (ms). */
  function heardAt(ms) {
    if (!sound) return ms / 1000;
    var c = sound.ctx, o = c.getOutputTimestamp && c.getOutputTimestamp();
    if (o && o.performanceTime > 0 && o.contextTime > 0) return o.contextTime + (ms - o.performanceTime) / 1000;
    return c.currentTime - (c.outputLatency || c.baseLatency || 0) + (ms - performance.now()) / 1000;
  }
  /** How long a key takes to reach the ear, as the browser measures it, kept fresh while the page is open. */
  setInterval(function () { var c = sound && sound.ctx, d = c && ((c.baseLatency || 0) + (c.outputLatency || 0)); $("trail").textContent = d ? Math.round(1000 * d) + " ms" : "—"; }, 1000);
  function frameOf(sec) { return Math.round(sec * (sound ? sound.ctx.sampleRate : 48000)); }

  /* ───────── Names ───────── */
  function noteName(n, octave) { return (S.names === "abc" || (S.names === "finger" && I18N.lang !== "fr") ? ABC : DO)[pc(n)] + (octave ? Math.floor(n / 12) - 1 : ""); }
  function laneName(l) { return l >= 100 ? t("playPad" + (l - 100)) : noteName(low() + l); }
  function low() { return S.song ? S.song.low : P.LOW; }
  function songName(s) { return s.title || t("playSong_" + s.id); }

  /* ───────── Drawing helpers ───────── */
  var NS = "http://www.w3.org/2000/svg";
  function svg(tag, at, text) { var e = document.createElementNS(NS, tag); for (var k in at) if (at[k] !== undefined) e.setAttribute(k, at[k]); if (text !== undefined) e.textContent = text; return e; }
  function html(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function size(el, w, h) { var b = el.getBoundingClientRect(); return { w: Math.round(b.width) || w, h: Math.round(b.height) || h }; }
  function press(group, v) { group.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === v)); }); }
  function pct(x) { return Math.round(100 * x) + "%"; }

  /* ───────── The road ───────── */
  var road = $("road"), G = null, keyEls = {}, padEls = [], noteEls = [], held = {};
  function layout() {
    var b = size(road, 1080, 520), s = S.song, both = s.hasKeys && s.hasPads, g = { w: b.w, h: b.h };
    g.kh = Math.max(104, Math.min(170, b.h * 0.29)); g.y = b.h - g.kh; // where a note must be hit
    g.padW = s.hasPads ? (both ? Math.max(150, b.w * 0.27) : Math.min(b.w, 620)) : 0;
    g.padX = both ? 0 : (b.w - g.padW) / 2;
    g.keyX = both ? g.padW + 14 : 0; g.keyW = s.hasKeys ? b.w - g.keyX : 0;
    var spb = 60 / (s.bpm * S.speed); g.ppb = Math.max(46, Math.min(150, g.y * spb / 3.4)); // about three and a half seconds of road
    g.white = g.keyW / 15;
    return g;
  }
  function whiteIndex(k) { return Math.floor(k / 12) * 7 + [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][k % 12]; }
  function keyBox(k) { // x and width of a key; low is always a C, so key 0 is white
    var w = G.white, x = G.keyX + whiteIndex(k) * w;
    return BLACK[k % 12] ? { x: x + w * 0.69, w: w * 0.62, black: true } : { x: x, w: w, black: false };
  }
  function laneBox(l) { if (l < 100) return keyBox(l); var w = G.padW / 4; return { x: G.padX + (l - 100) * w, w: w, black: false }; }

  function drawRoad() {
    var s = S.song; if (!s) return;
    G = layout(); keyEls = {}; padEls = []; noteEls = [];
    road.setAttribute("viewBox", "0 0 " + G.w + " " + G.h);
    var back = svg("g"), flow = svg("g", { id: "flow" }), front = svg("g"), k, i;
    if (s.hasKeys) for (k = 0; k < P.KEYS; k++) {
      var b = keyBox(k);
      if (b.black) back.append(svg("rect", { x: b.x, y: 0, width: b.w, height: G.y, class: "v-dark" }));
      else if (k % 12 === 0 || k % 12 === 5) back.append(svg("line", { x1: b.x, x2: b.x, y1: 0, y2: G.y, class: "v-lane" }));
    }
    if (s.hasPads) for (i = 0; i <= 4; i++) back.append(svg("line", { x1: G.padX + i * G.padW / 4, x2: G.padX + i * G.padW / 4, y1: 0, y2: G.y, class: "v-lane" }));
    var x0 = s.hasPads && !s.hasKeys ? G.padX : 0, x1 = s.hasPads && !s.hasKeys ? G.padX + G.padW : G.w;
    for (var beat = 0; beat <= s.length + 1e-6; beat++) {
      var y = -beat * G.ppb, bar = beat % s.beats === 0;
      flow.append(svg("line", { x1: x0, x2: x1, y1: y, y2: y, class: bar ? "v-bar" : "v-beat" }));
      if (bar && beat < s.length) flow.append(svg("text", { x: x0 + 6, y: y - 6, class: "v-num" }, String((s.loop ? s.loop[0] + (beat / s.beats) % (s.loop[1] - s.loop[0]) : beat / s.beats) + 1)));
    }
    s.notes.forEach(function (n) {
      var l = P.lane(n), q = laneBox(l), tall = n.k === undefined ? Math.min(24, 0.4 * G.ppb) : Math.max(16, n.d * G.ppb - 4), g = svg("g");
      var r = svg("rect", { x: q.x + 2, y: -n.t * G.ppb - tall, width: Math.max(4, q.w - 4), height: tall, rx: 5, class: "v-note" + (n.k === undefined ? " pad" : "") });
      if (n.k !== undefined) r.style.fill = crayon(low() + n.k);
      g.append(r);
      var label = n.k === undefined ? String(n.p + 1) : S.names === "finger" ? (n.f ? String(n.f) : "") : noteName(low() + n.k);
      if (label && tall >= 15) g.append(svg("text", { x: q.x + q.w / 2, y: -n.t * G.ppb - Math.min(tall / 2, 16) + 5, class: "v-name " + (q.w < 34 ? "small " : "") + (n.k === undefined ? "v-ink" : letters(low() + n.k)) }, label));
      if (n.f && S.names !== "finger" && tall >= 46) g.append(svg("text", { x: q.x + q.w / 2, y: -n.t * G.ppb - tall + 18, class: "v-name small " + letters(low() + n.k) }, String(n.f)));
      noteEls[n.i] = r; flow.append(g);
    });
    front.append(svg("rect", { x: 0, y: G.y, width: G.w, height: G.kh, class: "v-black" }));
    if (s.hasKeys) [false, true].forEach(function (black) {
      for (var k = 0; k < P.KEYS; k++) {
        var b = keyBox(k); if (b.black !== black) continue;
        var e = svg("rect", { x: b.x, y: G.y, width: b.w, height: black ? G.kh * 0.6 : G.kh, rx: 4, class: "v-key " + (black ? "v-black" : "v-white"), "data-l": k });
        keyEls[k] = e; front.append(e);
        if (!black) front.append(svg("text", { x: b.x + b.w / 2, y: G.h - 12, class: "v-kname" + (k % 12 ? " dim" : ""), id: "kn" + k }, noteName(low() + k, k % 12 === 0)));
      }
    });
    if (s.hasPads) for (i = 0; i < 4; i++) {
      var w = G.padW / 4, e2 = svg("rect", { x: G.padX + i * w + 5, y: G.y + 10, width: w - 10, height: G.kh - 20, rx: 8, class: "v-key v-pad", "data-l": 100 + i });
      padEls[i] = e2; front.append(e2, svg("text", { x: G.padX + (i + 0.5) * w, y: G.y + G.kh / 2, class: "v-kname", id: "kn" + (100 + i) }, String(i + 1)), svg("text", { x: G.padX + (i + 0.5) * w, y: G.y + G.kh / 2 + 20, class: "v-kname dim", id: "kw" + i }, t("playPad" + i)));
    }
    front.append(svg("line", { x1: x0, x2: x1, y1: G.y, y2: G.y, class: "v-line" }), svg("g", { id: "hand" }), svg("g", { id: "verdict" }), svg("text", { id: "count", class: "v-count", x: G.w / 2, y: G.y * 0.55 }));
    road.replaceChildren(back, flow, front);
    if (S.take) S.take.notes.forEach(function (n) { if (n.state) noteEls[n.i].classList.add(n.state); });
    place(S.run ? S.run.pos : -0.25); lights();
  }
  function place(beat) { var f = $("flow"); if (f) f.setAttribute("transform", "translate(0 " + (G.y + beat * G.ppb).toFixed(2) + ")"); }

  /** The keys to press next light up in their crayon; the finger to use sits on them. */
  function lights() {
    var want = {}, r = S.run, s = S.song, hand = $("hand"); if (!s || !hand) return;
    if (!r) firstGroup(s.notes, 0).forEach(function (n) { want[P.lane(n)] = n; });
    else if (r.mode === "wait") { var g = S.take.groups[S.take.at]; if (g) g.notes.forEach(function (n) { if (!n.state) want[n.lane] = s.notes[n.i]; }); }
    else s.notes.forEach(function (n) { var on = S.take && S.take.notes[n.i].state; if (!on && n.t - r.pos < 0.5 && n.t - r.pos > -0.15) want[P.lane(n)] = n; else if (r.mode === "listen" && r.pos >= n.t && r.pos < n.t + n.d) want[P.lane(n)] = n; });
    // Sixty frames a second, a handful of changes: draw only when something did.
    var now = Object.keys(want).map(function (l) { return l + ":" + want[l].f; }).join() + "/" + Object.keys(held).join();
    if (hand.dataset.now === now) return; hand.dataset.now = now;
    hand.replaceChildren();
    allLanes(function (l, e) {
      var n = want[l], down = held[l], c = l < 100 ? crayon(low() + l) : "var(--magnesium)", lit = n || down;
      e.style.fill = lit ? c : ""; e.classList.toggle("held", !!down);
      var name = $("kn" + l); if (name) name.setAttribute("class", "v-kname " + (lit ? (l < 100 ? letters(low() + l) : "v-ink") : l < 100 && l % 12 ? "dim" : ""));
      if (l >= 100) $("kw" + (l - 100)).setAttribute("class", "v-kname " + (lit ? "v-ink" : "dim"));
      if (n && n.f) { var b = laneBox(l), cy = G.y + (b.black ? G.kh * 0.42 : G.kh * 0.72); hand.append(svg("text", { x: b.x + b.w / 2, y: cy, class: "v-name " + letters(low() + l) }, String(n.f))); }
    });
  }
  function allLanes(fn) { Object.keys(keyEls).forEach(function (k) { fn(+k, keyEls[k]); }); padEls.forEach(function (e, i) { fn(100 + i, e); }); }
  function firstGroup(notes, from) { var a = notes.filter(function (n) { return n.t >= from - 1e-6; }), t0 = a.length ? a[0].t : 0; return a.filter(function (n) { return n.t < t0 + 1e-6; }); }

  var verdictOff = 0;
  function verdict(l, text, ok) {
    var v = $("verdict"); if (!v) return; var b = laneBox(l), w = text.length * 9 + 20, x = Math.max(w / 2 + 2, Math.min(G.w - w / 2 - 2, b.x + b.w / 2));
    v.replaceChildren(svg("rect", { x: x - w / 2, y: G.y - 34, width: w, height: 26, rx: 13, class: "v-plate" }), svg("text", { x: x, y: G.y - 16, class: "v-verdict " + (ok ? "yes" : "no") }, text));
    verdictOff = performance.now() + 650;
    var e = l < 100 ? keyEls[l] : padEls[l - 100]; if (ok && e) { e.classList.add("right"); setTimeout(function () { e.classList.remove("right"); }, 180); }
  }

  /* ───────── Words on the page ───────── */
  function coach(text) { $("coach").textContent = text; }
  function reads() {
    var k = S.take, r = S.run;
    $("score").textContent = k ? k.points.toLocaleString(I18N.lang) : "0";
    $("streak").textContent = k ? k.streak + (k.multiplier() > 1 ? " ×" + k.multiplier() : "") : "0";
    var done = k ? k.notes.filter(function (n) { return n.state; }) : [];
    if (!done.length) $("right").textContent = "—";
    else if (k.mode === "wait") { var g = k.groups.slice(0, k.at); $("right").textContent = g.length ? pct(g.filter(function (x) { return x.clean; }).length / g.length) : "—"; }
    else $("right").textContent = pct(done.filter(function (n) { return n.state === "hit"; }).length / done.length);
    $("tempo").textContent = S.song ? "♩ " + Math.round(S.song.bpm * S.speed) : "—";
    $("start").setAttribute("aria-pressed", String(!!r)); $("startT").textContent = t(r ? "playStop" : "playStart");
  }
  function idle() { coach(t({ listen: "playSayListen", wait: "playSayWait", time: "playSayTime" }[S.mode])); }

  function paintPath() {
    var box = $("path"), part = ""; box.replaceChildren();
    P.SONGS.concat(S.file ? [S.file] : []).forEach(function (s) {
      if (s.part !== part) { part = s.part; box.append(html("h3", "", t("playPart_" + part))); }
      var b = html("button"), d = html("span", "dots"), g = kept.songs[s.id] || {}, ok = [g.heard, g.found >= 0.9, g.time >= 0.8];
      b.type = "button"; b.dataset.id = s.id; b.setAttribute("aria-current", String(S.base === s)); b.append(html("span", "", songName(s)));
      ok.forEach(function (on) { d.append(html("i", on ? "on" : "")); });
      d.setAttribute("role", "img"); d.setAttribute("aria-label", ok.map(function (on, i) { return t("playDot" + (i + 1)) + ": " + t(on ? "playDone" : "playToDo"); }).join(", "));
      b.append(d); b.onclick = function () { choose(s); }; box.append(b);
    });
  }
  function paint() {
    var s = S.song;
    $("songT").textContent = songName(S.base);
    $("tip").textContent = s.loop ? t("playLoop", { a: s.loop[0] + 1, b: s.loop[1] })
      : s.id === "file" ? t("playTip_file", { n: s.notes.length, rest: s.auto.length }) + (S.base.folded ? " " + t("playTip_fold", { n: S.base.folded }) : "") : t("playTip_" + s.id);
    press($("mode"), S.mode); press($("names"), S.names); press($("hands"), S.hands);
    $("hands").hidden = !(S.base.hasKeys && S.base.hasPads);
    $("speed").textContent = pct(S.speed); $("click").checked = S.click;
    paintPath(); reads(); drawRoad(); if (!S.run) idle();
  }

  /* ───────── Choosing what to play ───────── */
  /** One hand of a two-handed tune: the page takes the other. */
  function oneHand(song, which) {
    if (which === "both" || !(song.hasKeys && song.hasPads)) return song;
    var mine = [], auto = song.auto.slice();
    song.notes.forEach(function (n) {
      if ((n.k !== undefined) === (which === "keys")) mine.push(Object.assign({}, n));
      else auto.push(n.k !== undefined ? { t: n.t, d: n.d, n: song.low + n.k, v: 0.6, voice: song.voice } : { t: n.t, d: n.d, p: n.p, v: 0.7 });
    });
    var out = Object.assign({}, song, { notes: mine, auto: auto, hasKeys: which === "keys", hasPads: which === "pads" });
    mine.forEach(function (n, i) { n.i = i; }); return out;
  }
  function choose(song, loop) {
    stop(true); if (S.base !== song) { S.hands = "both"; $("reading").hidden = true; }
    S.base = song; S.loop = loop || null; S.take = null;
    var s = oneHand(song, S.hands); S.song = loop ? P.section(s, loop[0], loop[1], 4) : s;
    if (song.id !== "file") { kept.last = song.id; keep(); }
    paint();
  }
  function setMode(m) { stop(true); S.mode = kept.mode = m; S.take = null; keep(); paint(); }
  function setSpeed(v) { stop(true); S.speed = kept.speed = v; S.take = null; keep(); paint(); }
  function stepSpeed(d) { var i = 0; SPEEDS.forEach(function (v, j) { if (Math.abs(v - S.speed) < Math.abs(SPEEDS[i] - S.speed)) i = j; }); setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i + d))]); }
  function step(d) { var i = P.SONGS.indexOf(S.base); choose(P.SONGS[(i + d + P.SONGS.length) % P.SONGS.length]); }

  /* ───────── Starting, running, ending ───────── */
  function start() {
    stop(true); $("reading").hidden = true;
    var box = road.parentNode; if (box.scrollIntoView) box.scrollIntoView({ block: "nearest" }); // started from a pad, the page may be anywhere
    var token = S.starting = {};
    return audible().then(function () {
      if (S.starting !== token) return;
      S.starting = null;
      var s = S.song, spb = 60 / (s.bpm * S.speed), r = { mode: S.mode, spb: spb, pos: -0.25, last: performance.now() };
      S.take = S.mode === "listen" ? null : new P.Take(s, S.mode, S.speed, S.lag);
      if (r.mode !== "wait") {
        var now = sound ? sound.ctx.currentTime : performance.now() / 1000, bar = Math.max(2, s.beats), list = [], b;
        r.t0 = now + 0.2 + bar * spb; r.pos = -bar;
        for (b = -bar; b < (S.click ? s.length : 0); b++) list.push({ c: "tick", v: b < 0 ? 0.9 : 0.5, up: ((b % s.beats) + s.beats) % s.beats === 0, t: b });
        s.auto.forEach(function (a, i) { list.push(a.p !== undefined ? { c: "drum", p: a.p, v: a.v, auto: true, t: a.t } : { c: "on", n: a.n, v: a.v, voice: a.voice, d: a.d * spb, auto: true, id: "a" + i, t: a.t }); });
        if (r.mode === "listen") s.notes.forEach(function (n) { list.push(n.k === undefined ? { c: "drum", p: n.p, v: 0.8, t: n.t } : { c: "on", n: s.low + n.k, v: 0.75, voice: s.voice, d: n.d * spb * 0.92, auto: true, id: "n" + n.i, t: n.t }); });
        list.forEach(function (m) { m.at = frameOf(r.t0 + m.t * spb); delete m.t; });
        send({ list: list });
      }
      S.run = r; paintRun(); requestAnimationFrame(tick);
    });
  }
  function paintRun() { noteEls.forEach(function (e) { e.classList.remove("hit", "missed"); }); reads(); idle(); place(S.run ? S.run.pos : -0.25); lights(); }
  function stop(quiet) {
    S.starting = null; if (!S.run) return;
    S.run = null; send({ c: "clear" }); var c = $("count"); if (c) c.textContent = "";
    if (!quiet) { S.take = null; paintRun(); }
  }
  function toggle() { if (S.run || S.starting) stop(); else start(); }

  function tick(ms) {
    var r = S.run; if (!r) return;
    var now = performance.now(), s = S.song;
    if (r.mode === "wait") {
      // The road runs up to the next note and stands there until the right key goes down.
      var g = S.take.groups[S.take.at], to = g ? g.t : s.length, dt = Math.min(0.1, (now - r.last) / 1000), gap = to - r.pos;
      r.pos = Math.min(to, r.pos + dt / r.spb * Math.max(1, 2.5 * gap)); r.last = now; // the further behind your hand, the faster it runs
      if (!g && r.pos >= Math.min(s.length, S.take.groups[S.take.groups.length - 1].t + 1) - 1e-6) { finish(); return; }
    } else {
      r.pos = (heardAt(now) - r.t0) / r.spb;
      var c = r.pos < 0 ? String(Math.min(Math.max(2, s.beats), Math.ceil(-r.pos))) : ""; if ($("count").textContent !== c) $("count").textContent = c;
      if (S.take) { var gone = S.take.pass(r.pos); gone.forEach(function (n) { noteEls[n.i].classList.add("missed"); }); if (gone.length) { verdict(gone[0].lane, t("playMiss"), false); reads(); } }
      if (r.pos >= s.length + 0.25 / r.spb) { finish(); return; }
    }
    place(r.pos); lights();
    if (verdictOff && now > verdictOff) { verdictOff = 0; $("verdict").replaceChildren(); }
    requestAnimationFrame(tick);
  }

  function finish() {
    var r = S.run, k = S.take, s = S.song, g = log(S.base.id); if (k) k.pass(s.length + 100);
    S.run = null; send({ c: "clear" }); $("count").textContent = "";
    var whole = !s.loop && S.hands === "both", read = null;
    if (r.mode === "listen") g.heard = 1;
    else {
      read = P.reading(k);
      if (whole && r.mode === "wait") g.found = Math.max(g.found, read.right);
      if (whole && r.mode === "time") {
        if (S.speed >= 1 - 1e-9) g.time = Math.max(g.time, read.right);
        g.runs.push({ at: Date.now(), speed: S.speed, right: read.right, spread: read.spread, bits: read.bits }); g.runs = g.runs.slice(-40);
      }
    }
    if (S.base.id === "file") delete kept.songs.file;
    keep(); paintPath(); reads(); lights(); showReading(read, g);
    if (read && $("reading").scrollIntoView) $("reading").scrollIntoView({ behavior: "smooth" }); // the road comes back by itself on the next start
  }

  /* ───────── The reading ───────── */
  function button(text, fn, main) { var b = html("button", "act" + (main ? " go" : ""), text); b.type = "button"; b.onclick = fn; return b; }
  function number(term, value, unit, cls) { var d = html("div", cls), dd = html("dd", "", value + " "); d.append(html("dt", "label", term)); if (unit) dd.append(html("small", "", unit)); d.append(dd); return d; }
  function signed(ms) { return (ms > 0 ? "+" : ms < 0 ? "−" : "") + Math.abs(ms); }

  /** What to do next: the first thing that would help, then the others. */
  function advice(read) {
    var a = [], i = P.SONGS.indexOf(S.base), next = i >= 0 && P.SONGS[i + 1];
    function wait() { return { text: t("playDoWait"), go: function () { S.mode = kept.mode = "wait"; choose(S.base, S.loop); start(); } }; }
    function time(v) { return { text: t("playDoTime", { s: Math.round(v * 100) }), go: function () { S.mode = kept.mode = "time"; S.speed = kept.speed = v; choose(S.base, S.loop); start(); } }; }
    var again = { text: t("playDoAgain"), go: function () { start(); } };
    var loop = read && read.worst && !S.loop && S.song.bars > 2 && { text: t("playDoLoop", { a: read.worst[0] + 1, b: read.worst[1] }), go: function () { S.mode = kept.mode = "wait"; choose(S.base, read.worst); start(); } };
    var on = next && { text: t("playDoNext", { name: songName(next) }), go: function () { choose(next); } };
    var whole = S.loop && { text: songName(S.base), go: function () { choose(S.base); start(); } };
    function up() { return SPEEDS.filter(function (v) { return v > S.speed + 1e-9; })[0] || S.speed; }
    function down() { return SPEEDS.filter(function (v) { return v < S.speed - 1e-9; }).pop() || S.speed; }
    if (!read) a = [wait(), again];
    else if (read.mode === "wait") a = read.right >= 0.9 ? [time(S.loop ? S.speed : 0.6), whole, again] : [loop, again, time(0.6)];
    else if (read.right >= 0.9) a = S.speed >= 1 - 1e-9 ? [whole || on, again, loop] : [time(up()), whole, loop, again];
    else if (read.right >= 0.7) a = [loop, again, time(down())];
    else a = [S.speed > SPEEDS[0] ? time(down()) : wait(), loop, wait()];
    return a.filter(Boolean).slice(0, 3);
  }

  function showReading(read, g) {
    $("reading").hidden = false; S.lastRead = [read, g];
    var next = advice(read); S.next = next[0];
    $("readDo").replaceChildren.apply($("readDo"), next.map(function (a, i) { return button(a.text, a.go, i === 0); }));
    var grade = !read ? "heard" : read.right >= 0.9 ? "good" : read.right >= 0.7 ? "mid" : "low";
    $("readT").textContent = t("playReadT_" + grade);
    $("readSay").textContent = !read ? t("playReadHeard") : read.mode === "wait"
      ? t("playReadWait", { hit: S.take.groups.filter(function (x) { return x.clean; }).length, n: S.take.groups.length })
      : t("playReadTime", { hit: read.hit, n: read.notes, speed: Math.round(100 * S.speed) });
    coach($("readT").textContent + " " + (next[0] ? "7: " + next[0].text : ""));
    var nums = $("readNums"), timed = !!read && read.mode === "time"; nums.replaceChildren(); nums.hidden = !read; $("sheetBox").hidden = !read; $("timing").hidden = !timed || !read.slots; $("mix").replaceChildren();
    if (!read) return;
    nums.append(number(t("playRight"), pct(read.right)), number(t("playBest"), String(read.best)));
    if (timed && read.spread !== undefined) {
      var ms = Math.round(read.mean * 1000), sd = Math.round(read.spread * 1000);
      nums.append(number(t("playMean"), signed(ms), t("playMs") + (ms ? " " + t(ms < 0 ? "playEarlyW" : "playLateW") : "")), number(t("playSpread"), "±" + sd, t("playMs")));
      if (read.bits !== undefined) nums.append(number(t("playBits"), read.bits.toLocaleString(I18N.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), t("playBitsOf"), "bits"));
      // An average far outside its own error bar is a constant delay, not a shaky hand.
      if (read.hit > 7 && Math.abs(read.mean) > Math.max(0.015, 4 * read.spread / Math.sqrt(read.hit)) && Math.abs(read.mean) > read.spread) {
        var li = html("li", "", t("playLagWhy", { ms: Math.abs(ms), side: t(ms < 0 ? "playEarlyW" : "playLateW") }) + " ");
        li.append(button(t("playDoLag", { ms: Math.abs(ms) }), function () { S.lag += read.mean; kept.lag = S.lag; keep(); coach(t("playSayLag", { ms: Math.round(S.lag * 1000) })); li.remove(); })); $("mix").append(li);
      }
    }
    read.mix.slice(0, 3).forEach(function (m) { $("mix").append(html("li", "", t(m.n === 1 ? "playMix1" : "playMix", { played: laneName(m.played), wanted: laneName(m.wanted), n: m.n }))); });
    drawSheet(read); if (read.slots) { drawHist(read); drawTrend(g); }
    if (document.activeElement === document.body) $("readT").focus({ preventScroll: true });
  }

  function drawSheet(read) {
    var el = $("sheet"), b = size(el, 1240, 270), s = S.song, k = S.take, L = 8, R = 8, T = 26, B = 10, w = b.w - L - R, h = b.h - T - B;
    var lanes = k.notes.map(function (n) { return n.lane; }).concat(k.slips.map(function (x) { return x.played; })), keys = lanes.filter(function (l) { return l < 100; }), pads = lanes.filter(function (l) { return l >= 100; });
    var lo = keys.length ? Math.min.apply(null, keys) - 1 : 0, hi = keys.length ? Math.max.apply(null, keys) + 1 : -1, rows = (hi - lo + 1) + (pads.length ? 4 : 0), rh = h / rows;
    function y(l) { return l < 100 ? T + (hi - l) * rh : T + (hi - lo + 1) * rh + (l - 100) * rh; }
    function x(beat) { return L + Math.max(0, Math.min(s.length, beat)) / s.length * w; }
    el.setAttribute("viewBox", "0 0 " + b.w + " " + b.h); var out = [];
    if (read.worst) out.push(svg("rect", { x: x(read.worst[0] * s.beats), y: T - 4, width: x(read.worst[1] * s.beats) - x(read.worst[0] * s.beats), height: h + 8, class: "w-loop" }));
    for (var i = 0; i <= s.bars; i++) {
      out.push(svg("line", { x1: x(i * s.beats), x2: x(i * s.beats), y1: T - 4, y2: T + h + 4, class: "v-beat" }));
      if (i < s.bars && (w / s.bars > 26 || i % 4 === 0)) out.push(svg("text", { x: x(i * s.beats) + 4, y: 16, class: "w-axis" }, String((s.loop ? s.loop[0] + i % (s.loop[1] - s.loop[0]) : i) + 1)));
    }
    var half = Math.max(3, Math.min(rh, 16) / 2 - 1);
    k.notes.forEach(function (n) {
      var c = n.lane < 100 ? crayon(low() + n.lane) : "var(--magnesium)", r = svg("rect", { x: x(n.t), y: y(n.lane) + rh / 2 - half, width: Math.max(5, x(n.t + (n.lane < 100 ? n.d : 0.2)) - x(n.t) - 2), height: 2 * half, rx: 3, class: "w-note " + n.state });
      r.style.stroke = c; out.push(r);
      if (n.state === "hit") { var d = svg("circle", { cx: x(n.t + (n.err === null ? 0 : n.err / k.spb)), cy: y(n.lane) + rh / 2, r: Math.min(5.5, half + 1), class: "w-dot" }); d.style.fill = c; out.push(d); }
    });
    k.slips.forEach(function (q) { var cx = x(q.t), cy = y(q.played) + rh / 2, a = 4.5; out.push(svg("path", { d: "M" + (cx - a) + " " + (cy - a) + "l" + 2 * a + " " + 2 * a + "m0 " + -2 * a + "l" + -2 * a + " " + 2 * a, class: "w-cross" })); });
    el.replaceChildren.apply(el, out);
  }
  function drawHist(read) {
    var el = $("hist"), b = size(el, 600, 190), n = read.slots.length, top = Math.max.apply(null, read.slots), base = b.h - 26, w = b.w / n, out = []; // one bar per slot, the middle one on the beat
    read.slots.forEach(function (c, i) { var h = c / top * (base - 14); if (c) out.push(svg("rect", { x: i * w + 2, y: base - h, width: w - 4, height: h, rx: 3, class: "w-bar" })); });
    out.push(svg("line", { x1: 0, x2: b.w, y1: base, y2: base, class: "v-bar" }), svg("line", { x1: b.w / 2, x2: b.w / 2, y1: 4, y2: base, class: "w-zero" }));
    out.push(svg("text", { x: 0, y: b.h - 6, class: "w-axis" }, "−160 ms " + t("playEarlyW")), svg("text", { x: b.w / 2, y: b.h - 6, class: "w-axis mid" }, "0"), svg("text", { x: b.w, y: b.h - 6, class: "w-axis end" }, "+160 ms " + t("playLateW")));
    el.setAttribute("viewBox", "0 0 " + b.w + " " + b.h); el.replaceChildren.apply(el, out);
  }
  function drawTrend(g) {
    var el = $("trend"), b = size(el, 600, 190), runs = g.runs.filter(function (r) { return typeof r.bits === "number"; }).slice(-12), base = b.h - 26, L = 30, out = [];
    function y(v) { return base - v / 4 * (base - 14); }
    [0, 2, 4].forEach(function (v) { out.push(svg("line", { x1: L, x2: b.w, y1: y(v), y2: y(v), class: v ? "v-beat" : "v-bar" }), svg("text", { x: 0, y: y(v) + 4, class: "w-axis" }, String(v))); });
    if (runs.length < 2) out.push(svg("text", { x: b.w / 2, y: y(1) + 4, class: "w-axis mid" }, t("playTrendFew")));
    var x = function (i) { return L + 12 + (runs.length < 2 ? 0 : i / (runs.length - 1) * (b.w - L - 70)); };
    if (runs.length > 1) out.push(svg("path", { d: runs.map(function (r, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(r.bits).toFixed(1); }).join(""), class: "w-line" }));
    runs.forEach(function (r, i) { out.push(svg("circle", { cx: x(i), cy: y(r.bits), r: 5, class: "w-pt" }), svg("text", { x: x(i), y: b.h - 6, class: "w-axis mid" }, pct(r.speed))); });
    if (runs.length) { var z = runs[runs.length - 1]; out.push(svg("text", { x: x(runs.length - 1) + 10, y: y(z.bits) + 5, class: "w-now" }, z.bits.toLocaleString(I18N.lang, { maximumFractionDigits: 1, minimumFractionDigits: 1 }))); }
    el.setAttribute("viewBox", "0 0 " + b.w + " " + b.h); el.replaceChildren.apply(el, out);
  }

  /* ───────── What a hand does, whatever it came from ───────── */
  var pedal = false, ringing = {};
  function down(l, v, ms, n, id) {
    if (!sound || sound.ctx.state !== "running") audible().then(function (s) { if (s && !S.run && !S.starting) idle(); });
    if (l < 100) { held[l] = (held[l] || 0) + 1; ringing[id] = l; send({ c: "on", n: n, v: v, voice: S.song.voice, id: id }); }
    else { held[l] = 1; send({ c: "drum", p: l - 100, v: v }); setTimeout(function () { delete held[l]; lights(); }, 130); }
    judge(l, ms); lights();
  }
  function up(id) {
    var l = ringing[id]; if (l === undefined) return;
    if (held[l] > 1) held[l]--; else delete held[l];
    delete ringing[id]; if (pedal) pedalled.push(id); else send({ c: "off", id: id }); lights();
  }
  var pedalled = [];
  function judge(l, ms) {
    var r = S.run, k = S.take; if (!r || !k) return;
    if (l >= 100 ? !S.song.hasPads : !S.song.hasKeys) return; // the other hand is playing for fun
    if (r.mode === "time" && r.pos < -0.6) return;            // the count-in is not part of the tune
    var beat = r.mode === "wait" ? r.pos : (heardAt(ms) - r.t0) / r.spb, h = k.hit(l, beat);
    if (h.ok) { noteEls[h.note.i].classList.add("hit"); verdict(l, t(h.grade === "close" ? "playClose" : h.grade === "early" ? "playEarly" : h.grade === "late" ? "playLate" : "playFound"), true); }
    else if (h.slip) {
      verdict(l, h.slip.wanted === null || h.slip.wanted === l ? t("playExtra") : t("playNot", { played: laneName(l), wanted: laneName(h.slip.wanted) }), false);
      var off = k.octaveOff(); if (off) { mpk.base += off; saveMpk(); k.slips.splice(-2); if (r.mode === "wait" && k.groups[k.at]) k.groups[k.at].clean = true; coach(t("playSayOctave", { name: noteName(mpk.base, true) })); }
    }
    reads();
  }
  function saveMpk() { kept.mpk = mpk.save(); keep(); }

  /** The back row of pads runs the page, so the hands stay on the MPK. */
  function command(i) {
    if (i === 4) step(-1); else if (i === 5) step(1); else if (i === 7) toggle();
    else if (i === 6) { if (S.next && !$("reading").hidden) S.next.go(); else start(); }
  }
  var turned = 0;
  function knob(i, v) {
    if (i === 0) { var n = SPEEDS[Math.min(SPEEDS.length - 1, Math.floor(v * SPEEDS.length))]; if (n !== S.speed && !S.run) { clearTimeout(turned); $("speed").textContent = pct(n); turned = setTimeout(function () { setSpeed(n); }, 120); } }
    else if (i === 1) { S.mine = v; send({ c: "level", mine: v }); }
    else if (i === 2) { S.under = v; send({ c: "level", under: v }); }
    else if (i === 3) send({ c: "tone", v: v });
  }
  /** One Web MIDI message. e.timeStamp is when the key went down, on the page's own clock. */
  function onMidi(e) {
    var ms = e.timeStamp || performance.now();
    mpk.feed(e.data, ms).forEach(function (a) {
      switch (a.do) {
        case "key": down(a.i, a.v, ms, low() + a.i, "m" + a.note); break;
        case "up": up("m" + a.note); break;
        case "pad": if (a.i < 4) down(100 + a.i, a.v, ms); else command(a.i); break;
        case "knob": knob(a.i, a.v); break;
        case "bend": send({ c: "bend", v: a.v }); break;
        case "mod": send({ c: "mod", v: a.v }); break;
        case "pedal": pedal = a.down; if (!pedal) { pedalled.forEach(function (id) { send({ c: "off", id: id }); }); pedalled = []; } break;
        case "octave": saveMpk(); coach(t("playSayOctave", { name: noteName(a.base, true) })); break;
        case "first": saveMpk(); $("fixSay").textContent = t("playSayFirstOk", { name: noteName(a.base, true) }); break;
        case "taught": $("fixSay").textContent = a.n < 8 ? t("playSayTaught", { n: a.n }) : t("playSayTaughtAll"); if (a.n === 8) saveMpk(); break;
        case "stranger": coach(t("playSayStranger")); break;
        case "machine": coach(t("playSayMachine")); break;
      }
    });
  }

  /* ───────── The real keyboard, and every way it can be missing ───────── */
  var access = null, wired = [];
  function plug(state, text) { $("plug").dataset.state = state; S.plug = [state, text]; $("plugSay").textContent = text(); }
  /** Shown inside another page that keeps MIDI to itself: no permission prompt would ever come. */
  function framed() {
    var policy = document.permissionsPolicy || document.featurePolicy;
    try { return window.self !== window.top && !!policy && !policy.allowsFeature("midi"); } catch (e) { return false; }
  }
  function connect() {
    if (!window.isSecureContext) { plug("never", function () { return t("playPlugHttp"); }); return Promise.resolve(); }
    if (!navigator.requestMIDIAccess) { plug("never", function () { return t("playPlugSafari"); }); return Promise.resolve(); }
    if (framed()) { plug("never", function () { return t("playPlugFrame"); }); return Promise.resolve(); }
    return navigator.requestMIDIAccess().then(function (a) { access = a; a.onstatechange = look; look(); }, function (e) {
      var no = e && (e.name === "NotAllowedError" || e.name === "SecurityError"); plug("no", function () { return t(no ? "playPlugNo" : "playPlugBroke"); });
    });
  }
  function look() {
    var all = []; access.inputs.forEach(function (i) { if (i.state !== "disconnected") all.push(i); });
    var mine = all.filter(function (i) { return /mpk/i.test(i.name || ""); }); if (!mine.length) mine = all;
    var had = wired.length; wired.forEach(function (i) { if (mine.indexOf(i) < 0) i.onmidimessage = null; });
    mine.forEach(function (i) { i.onmidimessage = onMidi; }); wired = mine;
    if (!mine.length) {
      Object.keys(ringing).forEach(up); // a key held while the cable went would ring for ever
      if (had && S.run) stop();
      plug("ask", function () { return t(had ? "playPlugGone" : "playPlugNone"); });
    } else { var name = mine.map(function (i) { return i.name || "MIDI"; }).join(", "); plug("on", function () { return t("playPlugOn", { name: name }); }); }
  }
  function greet() {
    if (!window.isSecureContext || !navigator.requestMIDIAccess || framed()) return connect();
    plug("ask", function () { return t("playPlugAsk"); });
    // Already allowed on an earlier visit: no button needed.
    if (navigator.permissions && navigator.permissions.query) return navigator.permissions.query({ name: "midi" }).then(function (p) { if (p.state === "granted") return connect(); }, function () { });
  }

  /* ───────── Mouse, fingers, computer keys ───────── */
  var touches = {};
  road.addEventListener("pointerdown", function (e) {
    var l = e.target.getAttribute && e.target.getAttribute("data-l"); if (l === null || l === undefined) return;
    e.preventDefault(); l = +l; touches[e.pointerId] = l; down(l, 0.75, e.timeStamp, low() + l, "p" + e.pointerId);
  });
  ["pointerup", "pointercancel"].forEach(function (n) { window.addEventListener(n, function (e) { if (e.pointerId in touches) { delete touches[e.pointerId]; up("p" + e.pointerId); } }); });
  var ROW = ["KeyA", "KeyW", "KeyS", "KeyE", "KeyD", "KeyF", "KeyT", "KeyG", "KeyY", "KeyH", "KeyU", "KeyJ", "KeyK"];
  window.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    var k = ROW.indexOf(e.code), p = /^Digit([1-4])$/.exec(e.code);
    if (k >= 0) { k += e.shiftKey ? 0 : 12; down(k, 0.75, e.timeStamp, low() + k, "c" + e.code); }
    else if (p) { down(99 + +p[1], 0.8, e.timeStamp); }
    else if (e.code === "Space" && e.target.tagName !== "BUTTON" && e.target.tagName !== "A") { e.preventDefault(); toggle(); }
    else if (e.code === "Escape") stop();
  });
  window.addEventListener("keyup", function (e) { up("c" + e.code); });
  window.addEventListener("blur", function () { Object.keys(ringing).forEach(up); });
  document.addEventListener("visibilitychange", function () { if (document.hidden && S.run) { stop(); coach(t("playSayPaused")); } });

  /* ───────── Buttons ───────── */
  function pick(id, fn) { $(id).addEventListener("click", function (e) { var b = e.target.closest("button"); if (b && b.dataset.v) fn(b.dataset.v); }); }
  $("start").onclick = toggle; $("connect").onclick = function () { wake(); connect(); };
  pick("mode", setMode); pick("names", function (v) { S.names = kept.names = v; keep(); paint(); });
  pick("hands", function (v) { S.hands = v; choose(S.base); });
  $("slower").onclick = function () { stepSpeed(-1); }; $("faster").onclick = function () { stepSpeed(1); };
  $("click").onchange = function () { S.click = kept.click = $("click").checked; keep(); };
  $("askFirst").onclick = function () { mpk.ask("first"); $("fixSay").textContent = t("playSayFirst"); };
  $("askPads").onclick = function () { mpk.ask("pads"); $("fixSay").textContent = t("playSayTeach"); };
  $("noLag").onclick = function () { S.lag = kept.lag = 0; keep(); $("fixSay").textContent = t("playSet3Say"); };

  var smf = null, smfName = "";
  function useTrack(i) { S.file = P.fromSmf(smf, i, smfName); choose(S.file); }
  function openFile(file) {
    return file.arrayBuffer().then(function (buf) {
      smf = P.parseSmf(new Uint8Array(buf)); smfName = file.name.replace(/\.midi?$/i, ""); $("fileSay").textContent = "";
      var sel = $("part"), best = P.bestTrack(smf); sel.replaceChildren();
      smf.tracks.forEach(function (tr, i) { var o = html("option", "", (tr.drums ? t("playFileDrums") : tr.name || t("playFileTrack", { n: i + 1 })) + " (" + tr.notes.length + ")"); o.value = i; sel.append(o); });
      sel.value = best; $("partBox").hidden = smf.tracks.length < 2; useTrack(best); if (road.scrollIntoView) $("songT").scrollIntoView({ block: "center" });
    }).catch(function (e) { $("fileSay").textContent = t("playFileBad", { why: e.message }); });
  }
  $("file").onchange = function () { if (this.files[0]) openFile(this.files[0]); this.value = ""; };
  $("part").onchange = function () { useTrack(+this.value); };

  window.onSymphonyLangChange = function () { paint(); if (S.plug) $("plugSay").textContent = S.plug[1](); if (!$("reading").hidden && S.lastRead) showReading(S.lastRead[0], S.lastRead[1]); };
  if (window.ResizeObserver) { var seen = 0; new ResizeObserver(function () { var w = road.getBoundingClientRect().width; if (w && w !== seen) { seen = w; drawRoad(); if (!$("reading").hidden && S.lastRead && S.lastRead[0]) showReading(S.lastRead[0], S.lastRead[1]); } }).observe(road); }

  choose(P.SONGS.filter(function (s) { return s.id === kept.last; })[0] || P.SONGS[0]);
  greet();
  window.PLAY = { S: S, onMidi: onMidi, start: start, stop: stop, choose: choose, openFile: openFile, mpk: mpk, tick: tick }; // for the page test
})();
