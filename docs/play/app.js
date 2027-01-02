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
  function pc(n) { return ((n % 12) + 12) % 12; }
  function crayon(n) { return "rgb(" + CRAYONS[pc(n)].join(",") + ")"; }

  /* ───────── What the page remembers, in this browser only ───────── */
  var KEEP = "symphony-play";
  var kept = (function () { try { return JSON.parse(localStorage.getItem(KEEP)) || {}; } catch (e) { return {}; } })();
  kept.songs = kept.songs || {}; kept.any = kept.any || { mode: "time", speed: 1 };
  function keep() { try { localStorage.setItem(KEEP, JSON.stringify(kept)); } catch (e) { /* a private window: nothing is kept */ } }
  function log(id) { return kept.songs[id] = kept.songs[id] || { heard: 0, found: 0, time: 0, runs: [] }; }

  var SPEEDS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2];
  var S = {
    shelf: "tunes", base: null, song: null, loop: null, hands: "both",
    mode: kept.mode || "wait", speed: kept.speed || 0.6, names: kept.names || (I18N.lang === "fr" ? "do" : "abc"), click: kept.click !== false,
    run: null, take: null, next: null, mine: 0.9, under: 0.7
  };
  var mpk = new M.Mpk(kept.mpk), F; // F: any song, follow.js
  /** The two shelves keep their own mode and speed, and a song caught from outside its own delay. */
  function mine() { return S.shelf === "any" ? kept.any : kept; }
  /** A song that plays by itself is played in time and at its own speed, whatever a file was left on. */
  function mode() { return S.song && S.song.live ? "time" : S.mode; }
  function rate() { return S.song && S.song.live ? 1 : S.speed; }
  function lagOf() { return S.song && S.song.live ? "lagLive" : "lag"; }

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

  /* ───────── The stage ───────── */
  var box = $("stage"), road = $("road"), ribbon = $("ribbon"), stage = null, held = {}, sparks = [], word = null, V = null, awake = false;
  var calm = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches), typed = !window.matchMedia || window.matchMedia("(hover: hover)").matches;
  function token(name) { var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(getComputedStyle(document.documentElement).getPropertyValue("--" + name).trim()); return m ? [1, 2, 3].map(function (i) { return parseInt(m[i], 16); }) : [128, 128, 128]; }
  function picture(id) { var p = $(id); return p.complete && p.naturalWidth ? p : null; }
  function blank(w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
  /** Fit the stage to the window. Nothing is stretched: the road, the keys and the names are laid out again. */
  function layout() {
    var b = size(box, 1080, 760), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!stage) stage = new PLAY_STAGE.Stage(road, blank, { ink: { ground: token("bg"), fg: token("fg"), muted: token("fg-muted"), mint: token("mint"), violet: token("violet"), fail: token("state-fail-text"), pad: token("magnesium") }, crayons: CRAYONS });
    stage.look.keys = picture("pixKeys"); stage.look.pads = picture("pixPads");
    var L = stage.layout(b.w, b.h, dpr, { keys: !S.song || S.song.hasKeys, pads: !S.song || S.song.hasPads }, Math.min(96, b.h * 0.14));
    box.style.setProperty("--keys", L.kh + "px");
    ribbon.width = Math.round(b.w * dpr); ribbon.height = Math.round(24 * dpr);
  }
  /** What is on the road: one entry per note, in the words the person chose. */
  function notes() {
    if (!S.song) { V = { beats: 4, length: 64, span: 6, calm: calm, notes: [], bar: function () { return ""; }, say: function (l) { return l >= 100 ? t("playPad" + (l - 100)) : noteName(P.LOW + l, l % 12 === 0); } }; return; }
    var s = S.song, spb = 60 / (s.bpm * rate()), from = s.live ? Math.max(0, s.length - 64 * s.beats) : 0; // live, a song may run for hours: the last 64 bars stay in view
    V = { beats: s.beats, from: from, length: s.length, calm: calm, span: Math.max(2.5, Math.min(12, 3.4 / spb)), // about three and a half seconds of road
      bar: function (i) { return (s.loop ? s.loop[0] + i % (s.loop[1] - s.loop[0]) : i) + 1; }, say: function (l) { return l >= 100 ? t("playPad" + (l - 100)) : noteName(low() + l, l % 12 === 0); },
      notes: (from ? s.notes.filter(function (n) { return n.t >= from; }) : s.notes).map(function (n) { var pad = n.k === undefined; return { lane: P.lane(n), t: n.t, d: pad ? 0 : n.d, i: n.i, state: "", name: pad ? String(n.p + 1) : S.names === "finger" ? (n.f ? String(n.f) : "") : noteName(low() + n.k), finger: n.f && S.names !== "finger" ? String(n.f) : "" }; }) };
    if (s.follow) F.dress(V);
  }
  /** The keys to press next, and the finger for each. */
  function wanted() {
    var want = {}, r = S.run, s = S.song; if (!s) return want;
    function put(n) { want[P.lane(n)] = n.f || 0; }
    if (!r) { if (box.dataset.state !== "done") firstGroup(s.notes, 0).forEach(put); }
    else if (r.mode === "wait") { var g = S.take.groups[S.take.at]; if (g) g.notes.forEach(function (n) { if (!n.state) put(s.notes[n.i]); }); }
    else (S.take ? s.notes.slice(S.take.next) : s.notes).forEach(function (n) { var on = S.take && S.take.notes[n.i].state; if ((!on && n.t - r.pos < 0.5 && n.t - r.pos > -0.15) || (r.mode === "listen" && r.pos >= n.t && r.pos < n.t + n.d)) put(n); });
    return want;
  }
  function firstGroup(all, from) { var a = all.filter(function (n) { return n.t >= from - 1e-6; }), t0 = a.length ? a[0].t : 0; return a.filter(function (n) { return n.t < t0 + 1e-6; }); }
  function paintStage() {
    if (!stage || !V) return;
    var r = S.run, k = S.take, now = performance.now();
    V.pos = r ? r.pos : box.dataset.state === "done" ? S.song.length : -0.25; V.now = now; V.running = !!r; V.held = held; V.lit = wanted(); V.word = word; V.heat = k ? k.multiplier() - 1 : 0;
    V.notes.forEach(function (n) { n.state = k ? k.notes[n.i].state || "" : r && r.pos > n.t ? "hit" : ""; });
    sparks = sparks.filter(function (e) { return now - e.at < 520; }); V.sparks = sparks; if (word && now - word.at > 700) word = null;
    V.dim = r ? 0 : 0.78; V.hint = !r && typed && box.dataset.mpk !== "on" ? hint : null;
    V.count = r && r.mode !== "wait" && !S.song.live && r.pos < 0 ? String(Math.min(Math.max(2, S.song.beats), Math.ceil(-r.pos))) : ""; V.beat = r ? r.pos - Math.floor(r.pos) : 0;
    stage.draw(V); stage.ribbon(ribbon.getContext("2d"), stage.size.w, 24, stage.size.dpr, V);
  }
  /** While nothing runs, draw only as long as something still glows. */
  function stir() {
    if (awake || S.run) return; awake = true;
    requestAnimationFrame(function () { awake = false; if (S.run) return; paintStage(); if (sparks.length || word) stir(); });
  }
  function drawRoad() { layout(); notes(); paintStage(); }
  function verdict(l, text, ok) { word = { lane: l, text: text, ok: ok, at: performance.now() }; if (ok) sparks.push({ lane: l, at: word.at, ok: true }); stir(); }
  function show(state) { box.dataset.state = state; box.dataset.live = S.song && S.song.live ? "on" : "off"; $("hearing").hidden = true; box.dataset.hears = ""; box.dataset.mode = mode(); if (state !== "ready") panel(false); }

  /* ───────── Words on the page ───────── */
  function coach(text) { box.querySelectorAll(".coach").forEach(function (e) { e.textContent = text; }); }
  function reads() {
    var k = S.take;
    $("score").textContent = k ? k.points.toLocaleString(I18N.lang) : "0";
    $("streak").textContent = k ? k.streak + (k.multiplier() > 1 ? " ×" + k.multiplier() : "") : "0";
    var done = k ? k.notes.filter(function (n) { return n.state; }) : [];
    if (!done.length) $("right").textContent = "—";
    else if (k.mode === "wait") { var g = k.groups.slice(0, k.at); $("right").textContent = g.length ? pct(g.filter(function (x) { return x.clean; }).length / g.length) : "—"; }
    else $("right").textContent = pct(done.filter(function (n) { return n.state === "hit"; }).length / done.length);
  }
  function idle() { if (!S.song || S.song.follow) { F.said = ""; if (!F.busy) coach(F.deaf ? t("playMacDeafT") : ""); return; } var pads = !S.song.hasKeys; coach(t({ listen: "playSayListen", wait: pads ? "playSayWaitPads" : "playSayWait", time: pads ? "playSayTimePads" : "playSayTime" }[S.mode])); }

  /** The way in: one stone per tune, its ring closing as the tune is heard, found, then played in time. On the other shelf, one per step. */
  function paintPath() {
    var row = $("path"), part = ""; row.replaceChildren(); if (S.shelf === "any") { F.path(row); return; }
    P.SONGS.forEach(function (s, i) {
      var b = html("button", "stone" + (part && s.part !== part ? " new" : "")), g = kept.songs[s.id] || {}, ok = [g.heard, g.found >= 0.9, g.time >= 0.8], ring = svg("svg", { viewBox: "0 0 44 44", "aria-hidden": "true" }); part = s.part;
      ok.forEach(function (on, j) { ring.append(svg("circle", { cx: 22, cy: 22, r: 20, pathLength: 3, "stroke-dasharray": "0.86 2.14", "stroke-dashoffset": -j - 0.07, class: on ? "on" : "" })); });
      b.type = "button"; b.dataset.id = s.id; b.title = songName(s); b.setAttribute("aria-current", String(S.base === s));
      b.setAttribute("aria-label", songName(s) + ". " + ok.map(function (on, j) { return t("playDot" + (j + 1)) + ": " + t(on ? "playDone" : "playToDo"); }).join(", "));
      b.append(ring, html("span", "", String(i + 1))); b.onclick = function () { choose(s); }; row.append(b);
    });
  }
  function paint() {
    var s = S.song, any = S.shelf === "any"; box.dataset.shelf = S.shelf; press($("shelf"), S.shelf); $("path").setAttribute("aria-label", t(any ? "playSteps" : "playPath")); $("back").lastElementChild.textContent = t(any ? "playBackSong" : "playBack");
    press($("mode"), S.mode); press($("names"), S.names); press($("hands"), S.hands); $("speed").textContent = pct(S.speed); $("click").checked = S.click;
    ["ways", "heard", "other", "partBox", "fix"].forEach(function (id) { $(id).hidden = true; }); ["start", "how", "mode", "pace"].forEach(function (id) { $(id).hidden = false; }); $("hands").hidden = true;
    if (any) F.paint();
    else {
      $("songT").textContent = $("songS").textContent = songName(S.base);
      $("tip").textContent = s.loop ? t("playLoop", { a: s.loop[0] + 1, b: s.loop[1] }) : t("playTip_" + s.id); $("hands").hidden = !(S.base.hasKeys && S.base.hasPads);
    }
    if (any && s && s.loop) $("tip").textContent = t("playLoop", { a: s.loop[0] + 1, b: s.loop[1] });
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
  /** A take and its reading go together: nothing may redraw a report whose take is gone. */
  function forget() { S.take = null; S.lastRead = null; $("reading").hidden = true; }
  function choose(song, loop) {
    stop(true); show("ready"); forget(); if (S.base !== song) S.hands = "both";
    S.base = song; S.loop = loop || null;
    var s = song.follow ? song : oneHand(song, S.hands); S.song = loop ? P.section(s, loop[0], loop[1], 4) : s;
    if (song.follow) { S.song.hasKeys = S.song.hasPads = true; if (loop && song.follow.pcm) S.song.auto = []; } else { kept.last = song.id; keep(); }
    paint();
  }
  /** Lessons, or any song. */
  function shelf(name) {
    if (name === S.shelf) return; stop(true); show("ready"); forget(); S.shelf = kept.shelf = name; S.mode = mine().mode || "wait"; S.speed = mine().speed || 0.6; $("fileSay").textContent = ""; keep();
    if (name === "tunes") { F.close(); F.pin = undefined; choose(lesson()); } else { S.base = S.song = S.loop = null; paint(); }
  }
  /** No song on the stage: the ways in. */
  function empty() { stop(true); F.close(); S.base = S.song = S.loop = null; show("ready"); forget(); paint(); }
  function lesson() { return P.SONGS.filter(function (s) { return s.id === kept.last; })[0] || P.SONGS[0]; }
  /** A song that was played is laid out anew before the next take: whole again, and from the step you have reached. A loop keeps the notes it was cut from. */
  function renew() { if (S.song && S.song.follow && S.song.used) choose(S.loop ? S.base : F.song(F.src), S.loop); }
  function setMode(m) { stop(true); show("ready"); S.mode = mine().mode = m; forget(); keep(); renew(); paint(); }
  function setSpeed(v) { stop(true); show("ready"); S.speed = mine().speed = v; forget(); keep(); renew(); paint(); }
  function stepSpeed(d) { var i = 0; SPEEDS.forEach(function (v, j) { if (Math.abs(v - S.speed) < Math.abs(SPEEDS[i] - S.speed)) i = j; }); setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i + d))]); }
  function step(d) { if (S.shelf === "any") { F.turn(d); return; } var i = P.SONGS.indexOf(S.base); choose(P.SONGS[(i + d + P.SONGS.length) % P.SONGS.length]); }

  /* ───────── Starting, running, ending ───────── */
  function start() {
    if (!S.song) { if (window.HOST) return F.listen("mac"); coach(t("playAnyFirst")); return Promise.resolve(); }
    if (S.starting && S.song.live) return Promise.resolve(); // it is on its way
    stop(true); renew(); var s = S.song, src = s.follow; if (src && src.gone) return F.listen(src.kind);
    forget(); sparks = []; word = null; if (box.dataset.state === "done") { show("ready"); idle(); paintStage(); }
    if (box.scrollIntoView) box.scrollIntoView({ block: "end" }); // started from a pad, the page may be anywhere
    var token = S.starting = {}; S.out = false; s.used = true; if (s.live) leash();
    return audible().then(function () {
      if (S.starting !== token) return;
      S.starting = null;
      var live = !!s.live, way = mode(), speed = rate(), spb = 60 / (s.bpm * speed), r = { mode: way, spb: spb, pos: live ? -1 : -0.25, last: performance.now() };
      S.take = way === "listen" ? null : new P.Take(s, way, speed, kept[lagOf()] || 0);
      if (src && src.pcm && sound) { r.deck = new PLAY_DECK.Deck(sound.ctx, src.pcm, F.seconds(src, s.loop)); r.deck.volume(S.under); }
      if (live) src.begin();
      else if (r.mode !== "wait") {
        var now = sound ? sound.ctx.currentTime : performance.now() / 1000, bar = Math.max(2, s.beats), list = [], b;
        r.t0 = now + 0.2 + bar * spb; r.pos = -bar;
        for (b = -bar; b < (S.click && !src ? s.length : 0); b++) list.push({ c: "tick", v: b < 0 ? 0.9 : 0.5, up: ((b % s.beats) + s.beats) % s.beats === 0, t: b }); // a song brings its own beat
        s.auto.forEach(function (a, i) { list.push(a.p !== undefined ? { c: "drum", p: a.p, v: a.v, auto: true, t: a.t } : { c: "on", n: a.n, v: a.v, voice: a.voice, d: a.d * spb, auto: true, id: "a" + i, t: a.t }); });
        if (r.mode === "listen") s.notes.forEach(function (n) { list.push(n.k === undefined ? { c: "drum", p: n.p, v: 0.8, t: n.t } : { c: "on", n: s.low + n.k, v: 0.75, voice: s.voice, d: n.d * spb * 0.92, auto: true, id: "n" + n.i, t: n.t }); });
        list.forEach(function (m) { m.at = frameOf(r.t0 + m.t * spb); delete m.t; });
        send({ list: list }); if (r.deck) r.deck.play(-bar, r.t0 - bar * spb, spb);
      }
      S.run = r; if (live) $("songS").textContent = s.title; show("playing"); reads(); idle(); paintStage(); requestAnimationFrame(tick);
    });
  }
  function hush(r) { if (r.deck) r.deck.stop(); if (S.song && S.song.live) S.song.follow.rest(); send({ c: "clear" }); }
  function stop(quiet) {
    var held = S.starting; S.starting = null; if (!S.run) { if (held && S.song.live) S.song.follow.rest(); return; }
    var r = S.run; if (!quiet && S.song.follow && S.take && S.take.notes.some(function (n) { return n.state; })) { end(); return; } // a song is long: what was played of it still counts
    S.run = null; hush(r); word = null; sparks = []; show("ready");
    if (!quiet) { forget(); reads(); idle(); paintStage(); }
  }
  /** Stop a song here and read what was played of it. */
  function end() {
    var r = S.run, s = S.song, k = S.take; if (!r) return; if (!k || !k.notes.some(function (n) { return n.state; })) { stop(true); leave(); return; }
    s = S.song = k.song = Object.assign({}, s, { notes: s.notes.map(function (n) { return Object.assign({}, n); }) }); P.cut(s, k, r.pos); notes(); finish(); // a copy: the whole song is still there for a loop
  }
  /** From a result back to the tunes. */
  function leave() { forget(); show("ready"); if (S.song && S.song.follow) { choose(F.song(F.src)); } reads(); idle(); paintStage(); $("start").focus({ preventScroll: true }); }
  function toggle() { if (S.run || S.starting) stop(); else start(); }

  function tick(ms) {
    var r = S.run; if (!r) return;
    var now = performance.now(), s = S.song;
    if (s.live) {
      var on = F.live(r, now); $("hearing").hidden = on; box.dataset.hears = on ? "yes" : "no"; if (!on) { var say = F.hearing(); if ($("hearS").textContent !== say) $("hearS").textContent = say; } if (!V) notes();
      if (on) { if (!r.hold) passed(r); F.hud(r.pos); }
    } else if (r.mode === "wait") {
      // The road runs up to the next note and stands there until the right key goes down. A recording runs and stands with it.
      var g = S.take.groups[S.take.at], to = g ? g.t : s.length, dt = Math.min(0.1, (now - r.last) / 1000), gap = to - r.pos, d = r.deck; r.last = now;
      if (d) {
        if (gap > 1e-3 && !d.on) { r.t0 = sound.ctx.currentTime + 0.03 - r.pos * r.spb; d.play(r.pos, r.t0 + r.pos * r.spb, r.spb); }
        if (d.on) { r.pos = Math.max(r.pos, Math.min(to, (heardAt(now) - r.t0) / r.spb)); if (r.pos >= to - 1e-3) { r.pos = to; if (g) d.stop(); } else d.pump(); }
      } else r.pos = Math.min(to, r.pos + dt / r.spb * Math.max(1, 2.5 * gap)); // the further behind your hand, the faster it runs
      var z = S.take.groups[S.take.groups.length - 1]; if (!g && r.pos >= Math.min(s.length, z && !s.follow ? z.t + 1 : s.length) - 1e-6) { finish(); return; }
    } else {
      r.pos = (heardAt(now) - r.t0) / r.spb; if (r.deck) r.deck.pump();
      if (S.take) passed(r);
      if (r.pos >= s.length + 0.25 / r.spb) { finish(); return; }
    }
    if (s.follow && !s.live) { F.steer(r); F.hud(r.pos); }
    paintStage(); requestAnimationFrame(tick);
  }
  function passed(r) { var gone = S.take.pass(r.pos); if (gone.length) { verdict(gone[0].lane, t("playMiss"), false); reads(); } }

  function finish() {
    var r = S.run, k = S.take, s = S.song, src = s.follow, g = src ? src.log = src.log || { runs: [] } : log(S.base.id); if (k) k.pass(s.length + 100);
    S.run = null; hush(r); word = null; show("done"); if (src) F.done();
    var whole = !s.loop && S.hands === "both", read = null;
    if (r.mode === "listen") g.heard = 1;
    else {
      read = P.reading(k);
      if (whole && r.mode === "wait") g.found = Math.max(g.found || 0, read.right);
      if (whole && r.mode === "time") {
        if (rate() >= 1 - 1e-9) g.time = Math.max(g.time || 0, read.right);
        g.runs.push({ at: Date.now(), speed: rate(), right: read.right, spread: read.spread, bits: read.bits }); g.runs = g.runs.slice(-40);
      }
    }
    S.caught = s.live ? F.keep() : null; keep(); paintPath(); reads(); paintStage(); showReading(read, g);
  }

  /* ───────── The reading ───────── */
  function button(text, fn, main) { var b = html("button", main ? "go" : "act"); b.type = "button"; b.append(html("span", "", text)); if (main) b.append(html("kbd", "pad8", t("playPad7"))); b.onclick = fn; return b; }
  function number(term, value, unit, cls) { var d = html("div", cls), dd = html("dd", "", value + " "); d.append(html("dt", "label", term)); if (unit) dd.append(html("small", "", unit)); d.append(dd); return d; }
  function signed(ms) { return (ms > 0 ? "+" : ms < 0 ? "−" : "") + Math.abs(ms); }

  /** What to do next: the first thing that would help, then the others. */
  function advice(read) {
    if (S.base.follow) return songAdvice(read);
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

  function songAdvice(read) {
    var live = S.song.live, a = [], again = { text: t(live ? "playDoGoOn" : "playDoAgain"), go: F.again };
    function at(v, mode) { return { text: t(mode === "wait" ? "playDoWait" : "playDoTime", { s: Math.round(v * 100) }), go: function () { S.mode = kept.any.mode = mode; S.speed = kept.any.speed = v; keep(); F.again(); } }; }
    function slower() { return SPEEDS.filter(function (v) { return v < S.speed - 1e-9; }).pop() || S.speed; }
    function faster() { return SPEEDS.filter(function (v) { return v > S.speed + 1e-9; })[0] || S.speed; }
    var caught = S.caught, own = caught && { text: t("playDoKept"), go: function () { F.close(); choose(F.song(F.heard(caught))); start(); } };
    var loop = read && read.worst && !S.loop && S.song.bars > 2 && !live && { text: t("playDoLoop", { a: read.worst[0] + 1, b: read.worst[1] }), go: function () { S.mode = kept.any.mode = "wait"; var w = read.worst; choose(S.base, w); start(); } };
    var whole = { text: S.song.title, go: F.again }, round = { text: t("playDoAgain"), go: start };
    if (live) a = [again, own]; else if (S.loop) a = read && read.right < 0.9 ? [round, whole] : [whole, round]; else if (!read) a = [at(S.speed, "time"), at(S.speed, "wait")];
    else if (read.mode === "wait") a = read.right >= 0.9 ? [at(S.speed, "time"), again] : [again, loop, at(S.speed, "time")];
    else if (read.right >= 0.85) a = [S.speed < 1 - 1e-9 ? at(faster(), "time") : again, loop, S.speed < 1 - 1e-9 ? again : null];
    else a = [read.right >= 0.6 ? again : S.speed > SPEEDS[0] ? at(slower(), "time") : at(S.speed, "wait"), loop, at(S.speed, "wait")];
    return a.filter(Boolean).slice(0, 3);
  }

  function showReading(read, g) {
    $("reading").hidden = !read; $("more").hidden = !read; S.lastRead = [read, g];
    var next = advice(read); S.next = next[0];
    $("readDo").replaceChildren.apply($("readDo"), next.map(function (a, i) { return button(a.text, a.go, i === 0); }));
    var grade = !read ? "heard" : read.right >= 0.9 ? "good" : read.right >= 0.7 ? "mid" : "low";
    $("readT").textContent = t("playReadT_" + grade); $("result").dataset.grade = grade; $("readBig").textContent = read ? pct(read.right) : ""; $("readBig").hidden = !read;
    $("readSay").textContent = !read ? t("playReadHeard") : read.mode === "wait"
      ? t("playReadWait", { hit: S.take.groups.filter(function (x) { return x.clean; }).length, n: S.take.groups.length })
      : t("playReadTime", { hit: read.hit, n: read.notes, speed: Math.round(100 * read.speed) }); if (read && S.base.follow) $("readSay").textContent += " " + F.story();
    var nums = $("readNums"), timed = !!read && read.mode === "time"; nums.replaceChildren(); nums.hidden = !read; $("timing").hidden = !timed || !read.slots; $("mix").replaceChildren();
    if (!read) return;
    nums.append(number(t("playBest"), String(read.best)));
    if (timed && read.spread !== undefined) {
      var ms = Math.round(read.mean * 1000), sd = Math.round(read.spread * 1000);
      nums.append(number(t("playMean"), signed(ms), t("playMs") + (ms ? " " + t(ms < 0 ? "playEarlyW" : "playLateW") : "")), number(t("playSpread"), "±" + sd, t("playMs")));
      if (read.bits !== undefined) nums.append(number(t("playBits"), read.bits.toLocaleString(I18N.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), t("playBitsOf"), "bits"));
      // An average far outside its own error bar is a constant delay, not a shaky hand.
      if (read.hit > 7 && Math.abs(read.mean) > Math.max(0.015, 4 * read.spread / Math.sqrt(read.hit)) && Math.abs(read.mean) > read.spread) {
        var li = html("li", "", t("playLagWhy", { ms: Math.abs(ms), side: t(ms < 0 ? "playEarlyW" : "playLateW") }) + " ");
        li.append(button(t("playDoLag", { ms: Math.abs(ms) }), function () { var l = lagOf(); kept[l] = (kept[l] || 0) + read.mean; keep(); coach(t("playSayLag", { ms: Math.round(kept[l] * 1000) })); li.remove(); })); $("mix").append(li);
      }
    }
    read.mix.slice(0, 2).forEach(function (m) { $("mix").append(html("li", "", t(m.n === 1 ? "playMix1" : "playMix", { played: laneName(m.played), wanted: laneName(m.wanted), n: m.n }))); });
    drawSheet(read); if (read.slots) { drawHist(read); drawTrend(g); }
    if (document.activeElement === document.body || $("stop").contains(document.activeElement) || $("off").contains(document.activeElement)) $("readT").focus({ preventScroll: true });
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
    if (l < 100) { held[l] = (held[l] || 0) + 1; ringing[id] = l; pedalled = pedalled.filter(function (x) { return x !== id; }); send({ c: "on", n: n, v: v, voice: S.song ? S.song.voice : "ep", id: id }); }
    else { held[l] = 1; send({ c: "drum", p: l - 100, v: v }); setTimeout(function () { delete held[l]; stir(); }, 130); }
    judge(l, ms); stir();
  }
  function up(id) {
    var l = ringing[id]; if (l === undefined) return;
    if (held[l] > 1) held[l]--; else delete held[l];
    delete ringing[id]; if (pedal) pedalled.push(id); else send({ c: "off", id: id }); stir();
  }
  var pedalled = [];
  function judge(l, ms) {
    var r = S.run, k = S.take; if (!r || !k) return;
    if (l >= 100 ? !S.song.hasPads : !S.song.hasKeys) return; // the other hand is playing for fun
    if (r.mode === "time" && r.pos < -0.6) return;            // the count-in is not part of the tune
    if (S.song.live && (r.gap || r.left || document.hidden || !k.notes.length)) return; // nothing to play against, or nobody looking at the road: for fun too
    var beat = r.mode === "wait" ? r.pos : S.song.live ? r.pos + (ms - r.last) / 1000 / r.spb : (heardAt(ms) - r.t0) / r.spb, h = k.hit(l, beat);
    if (h.ok) { if (box.dataset.mpk !== "on") box.dataset.hand = "yes"; verdict(l, t(h.grade === "close" ? "playClose" : h.grade === "early" ? "playEarly" : h.grade === "late" ? "playLate" : "playFound"), true); }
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
    else if (i === 6) { if (S.run && S.song.live) F.one(performance.now()); else if (S.next && box.dataset.state === "done") S.next.go(); else start(); }
  }
  var turned = 0;
  function knob(i, v) {
    if (i === 0) { var n = SPEEDS[Math.min(SPEEDS.length - 1, Math.floor(v * SPEEDS.length))]; if (n !== S.speed && !S.run) { clearTimeout(turned); $("speed").textContent = pct(n); turned = setTimeout(function () { setSpeed(n); }, 120); } }
    else if (i === 1) { S.mine = v; send({ c: "level", mine: v }); }
    else if (i === 2) { S.under = v; send({ c: "level", under: v }); if (S.run && S.run.deck) S.run.deck.volume(v); }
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
  /** short: why the keyboard can never get through here, in a few words. elsewhere: another browser can, so offer the address. */
  function plug(state, text, short, elsewhere) {
    if (state === "on") { S.told = false; delete box.dataset.hand; } // pulled out later, its keys go dead again, and the road must say so again
    $("plug").dataset.state = box.dataset.mpk = state; S.plug = { text: text, short: short, elsewhere: !!elsewhere, copied: null }; plugged(); stir();
  }
  /** The same thing in both places: in full before a take, and in a line over the road during one. Pressing keys that do nothing must never be a riddle. */
  function plugged() {
    var p = S.plug; if (!p) return;
    $("plugSay").textContent = p.text(); $("plugT").hidden = !p.short; $("plugT").textContent = p.short ? p.short() : ""; $("offT").textContent = p.short ? p.short() : S.told ? p.text() : t("playOff"); $("off").dataset.told = S.told && !p.short ? "yes" : "";
    $("copy").hidden = !p.elsewhere; $("offDo").hidden = !!p.short && !p.elsewhere; $("copy").textContent = t(p.copied || "playCopy"); $("offDo").textContent = p.elsewhere ? t(p.copied || "playCopy") : t("playConnect");
  }
  function copy() {
    var p = S.plug; function say(k) { p.copied = k; plugged(); }
    return Promise.resolve().then(function () { return navigator.clipboard.writeText(location.origin + location.pathname); }).then(function () { say("playCopied"); }, function () { say("playCopyNo"); });
  }
  function safari() { var a = navigator.userAgent || ""; return /Safari\//.test(a) && !/Chrom|CriOS|FxiOS|Edg|Android/.test(a); }
  /** Shown inside another page that keeps MIDI to itself: no permission prompt would ever come. */
  function framed() {
    var policy = document.permissionsPolicy || document.featurePolicy;
    try { return window.self !== window.top && !!policy && !policy.allowsFeature("midi"); } catch (e) { return false; }
  }
  function connect() {
    if (!window.isSecureContext) { plug("never", function () { return t("playPlugHttp"); }, function () { return t("playNoPage"); }); return Promise.resolve(); }
    if (!navigator.requestMIDIAccess) { plug("never", function () { return t("playPlugSafari"); }, function () { return t(safari() ? "playNoSafari" : "playNoBrowser"); }, true); return Promise.resolve(); }
    if (framed()) { plug("never", function () { return t("playPlugFrame"); }, function () { return t("playNoPage"); }); return Promise.resolve(); }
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
      if (had && S.run) { if (S.song.live) S.told = S.out = true; else stop(); } // a song in another app plays on, so its road does too, and says what happened
      plug("ask", function () { return t(had || S.out ? "playPlugGone" : "playPlugNone"); });
    } else { if (S.out && S.run) S.run.left = true; S.out = false; var name = mine.map(function (i) { return i.name || "MIDI"; }).join(", "); plug("on", function () { return t("playPlugOn", { name: name }); }); }
  }
  function greet() {
    if (window.HOST) return connect(); // the Mac app hands the MPK over by itself
    if (!window.isSecureContext || !navigator.requestMIDIAccess || framed()) return connect();
    plug("ask", function () { return t("playPlugAsk"); });
    // Already allowed on an earlier visit: no button needed.
    if (navigator.permissions && navigator.permissions.query) return navigator.permissions.query({ name: "midi" }).then(function (p) { if (p.state === "granted") return connect(); }, function () { });
  }

  /* ───────── Mouse, fingers, computer keys ───────── */
  var touches = {};
  road.addEventListener("pointerdown", function (e) {
    var b = road.getBoundingClientRect(), l = stage ? stage.at(e.clientX - b.left, e.clientY - b.top) : -1; if (l < 0) return;
    e.preventDefault(); touches[e.pointerId] = l; down(l, 0.75, e.timeStamp, low() + l, "p" + e.pointerId);
  });
  ["pointerup", "pointercancel"].forEach(function (n) { window.addEventListener(n, function (e) { if (e.pointerId in touches) { delete touches[e.pointerId]; up("p" + e.pointerId); } }); });
  var ROW = ["KeyA", "KeyW", "KeyS", "KeyE", "KeyD", "KeyF", "KeyT", "KeyG", "KeyY", "KeyH", "KeyU", "KeyJ", "KeyK"];
  var CAPS = "AWSEDFTGYHUJK";
  function hint(l) { return l >= 12 && l < 25 ? CAPS[l - 12] : ""; }
  window.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    var k = ROW.indexOf(e.code), p = /^Digit([1-4])$/.exec(e.code);
    if (k >= 0) { k += e.shiftKey ? 0 : 12; down(k, 0.75, e.timeStamp, low() + k, "c" + e.code); }
    else if (p) { down(99 + +p[1], 0.8, e.timeStamp); }
    else if (e.code === "Space" && e.target.tagName !== "BUTTON" && e.target.tagName !== "A") { e.preventDefault(); toggle(); }
    else if (e.code === "Escape") { if (!$("panel").hidden) panel(false); else if (box.dataset.state === "done") leave(); else stop(); }
  });
  window.addEventListener("keyup", function (e) { up("c" + e.code); });
  window.addEventListener("blur", function () { Object.keys(ringing).forEach(up); });
  /** Leaving the page stops a song, except one that plays by itself: you may be in its tab, pressing play. But nobody is listened to for long behind their back, however the take began. */
  var gone = 0, back = false; // back: the Mac app takes the song up again once you can see it
  function pause() { if (!S.run && !(S.starting && S.song && S.song.live)) return; back = !!window.HOST && !!S.song.live; stop(); coach(t("playSayPaused")); }
  function leash() { clearTimeout(gone); if (document.hidden) gone = setTimeout(pause, 180000); }
  document.addEventListener("visibilitychange", function () { leash(); if (!document.hidden && sound && sound.ctx.state !== "running") sound.ctx.resume(); // a phone or an iPad may have silenced it while you were away
    if (document.hidden && S.run) S.run.left = true; if (document.hidden && S.run && !S.song.live) pause(); if (!document.hidden && back) { back = false; if (S.shelf === "any" && !S.run) F.listen("mac"); } });

  /* ───────── Buttons ───────── */
  function pick(id, fn) { $(id).addEventListener("click", function (e) { var b = e.target.closest("button"); if (b && b.dataset.v) fn(b.dataset.v); }); }
  /** The settings slide over the road; the keys stay playable under them. */
  function panel(open) { $("panel").hidden = !open; $("gear").setAttribute("aria-expanded", String(open)); }
  $("gear").onclick = function () { panel($("panel").hidden); }; $("shut").onclick = function () { panel(false); $("gear").focus(); };
  $("more").onclick = function () { if ($("reading").scrollIntoView) $("reading").scrollIntoView({ behavior: calm ? "auto" : "smooth" }); };
  $("start").onclick = start; $("stop").onclick = function () { stop(); }; $("back").onclick = leave; $("connect").onclick = function () { wake(); connect(); }; $("copy").onclick = copy;
  $("offDo").onclick = function () { if (S.plug.elsewhere) { copy(); return; } wake(); connect().then(function () { if (box.dataset.mpk !== "on") { S.told = true; plugged(); } }); };
  pick("mode", setMode); pick("names", function (v) { S.names = kept.names = v; keep(); paint(); });
  pick("hands", function (v) { S.hands = v; choose(S.base); });
  $("slower").onclick = function () { stepSpeed(-1); }; $("faster").onclick = function () { stepSpeed(1); };
  $("click").onchange = function () { S.click = kept.click = $("click").checked; keep(); };
  $("askFirst").onclick = function () { mpk.ask("first"); $("fixSay").textContent = t("playSayFirst"); };
  $("askPads").onclick = function () { mpk.ask("pads"); $("fixSay").textContent = t("playSayTeach"); };
  $("noLag").onclick = function () { kept.lag = kept.lagLive = 0; keep(); $("fixSay").textContent = t("playSet3Say"); };

  /** A file, from the button or dropped on the page. */
  function openFile(file) { if (S.shelf !== "any") shelf("any"); return F.open(file); }
  $("file").onchange = function () { if (this.files[0]) openFile(this.files[0]); this.value = ""; };
  $("part").onchange = function () { F.partTo(+this.value); };
  pick("shelf", shelf); $("wayFile").onclick = function () { $("file").click(); }; $("wayTab").onclick = function () { F.listen("tab"); }; $("wayRoom").onclick = function () { F.listen("room"); }; $("wayMac").onclick = function () { if (F.deaf) window.HOST.allow(); else F.listen("mac"); };
  $("other").onclick = function () { F.pin = undefined; empty(); };
  $("easier").onclick = function () { step(-1); }; $("harder").onclick = function () { step(1); }; $("slowBeat").onclick = $("halfBeat").onclick = function () { F.fold(2); }; $("fastBeat").onclick = $("twiceBeat").onclick = function () { F.fold(0.5); }; $("inThree").onclick = $("countIn").onclick = function () { F.meter(+this.dataset.n); }; $("oneHere").onclick = function () { F.one(performance.now()); };
  box.addEventListener("dragover", function (e) { e.preventDefault(); }); box.addEventListener("drop", function (e) { e.preventDefault(); var f = e.dataTransfer && e.dataTransfer.files[0]; if (f) openFile(f); });

  window.onSymphonyLangChange = function () { paint(); plugged(); if (S.lastRead) showReading(S.lastRead[0], S.lastRead[1]); };
  function relay() { layout(); paintStage(); if (S.lastRead && S.lastRead[0]) showReading(S.lastRead[0], S.lastRead[1]); }
  if (window.ResizeObserver) { var seen = ""; new ResizeObserver(function () { var b = size(box, 0, 0), now = b.w + "x" + b.h; if (b.w && now !== seen) { seen = now; relay(); } }).observe(box); }
  ["pixKeys", "pixPads"].forEach(function (id) { if (!picture(id)) $(id).addEventListener("load", relay); });
  if (document.fonts && document.fonts.load) Promise.all(["700 16px 'JetBrains Mono'", "700 64px 'Space Grotesk'"].map(function (f) { return document.fonts.load(f); })).then(paintStage, function () { });

  F = PLAY_FOLLOW.make({ S: S, t: t, $: $, kept: kept, keep: keep, html: html, svg: svg, coach: coach, noteName: noteName, wake: wake, heardAt: heardAt, choose: choose, empty: empty, start: start, end: end, paint: paint, notes: notes, span: function () { return V.span; } });
  if (kept.shelf === "any" || window.HOST) shelf("any"); else choose(lesson());
  greet();
  if (window.HOST) window.HOST.open().then(function () { if (window.HOST.kind === "mac" && !S.run && S.shelf === "any" && !F.src && !F.busy) F.listen("mac"); }); // opened to play along: it listens at once
  window.PLAY = { S: S, view: function () { paintStage(); return V; }, stage: function () { return stage; }, onMidi: onMidi, start: start, stop: stop, choose: choose, openFile: openFile, mpk: mpk, tick: tick, follow: F, shelf: shelf, step: step }; // for the page test
})();
