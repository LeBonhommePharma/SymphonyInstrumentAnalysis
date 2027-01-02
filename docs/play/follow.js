/**
 * Any song: one that is playing now, or one in a file.
 *
 * deck.js brings the sound in, hear.js says which chord is on which beat, and
 * climb.js turns that into notes, one step harder at a time. This file holds
 * them together: it lays the notes on the road and decides, phrase by phrase,
 * what comes next. app.js draws, keeps time and judges, as it does for a lesson.
 *
 * A source: { kind: mac | tab | room | sound | midi | kept, name, chart, and what it plays with }
 *   chart: { beats, spb, bpm, key, rhythm, bars: [[{ at, d, c }]] }
 */
(function (global) {
  "use strict";

  function make(A) {
    var S = A.S, H = PLAY_HEAR, C = PLAY_CLIMB, D = PLAY_DECK, P = PLAY_SCORE, t = A.t, $ = A.$, kept = A.kept, BARS = C.PHRASE, host = global.HOST || null; // host: the Mac app around the page, mac/host.js
    var F = { src: null, pin: undefined, climb: new C.Climb(kept.climb), runs: [], now: 0, shut: 0, chart: null, busy: null, from: 0 }; // now: the last phrase whose step is settled. shut: the first one not graded yet
    kept.heard = kept.heard || [];

    /* ───────── Words ───────── */
    F.chordName = function (c) { return c > 23 ? "–" : A.noteName(c % 12) + (c > 11 ? (A.noteName(0) === "C" ? "m" : " m") : ""); };
    F.stepName = function (s) { return t(s === "line" && F.src && F.src.tune ? "playStep_tune" : "playStep_" + s); };
    function keyName(k) { return t(k < 12 ? "playMajor" : "playMinor", { k: A.noteName(k % 12) }); }
    function day() { return Math.floor(Date.now() / 864e5); }
    /** What a source is, in a line: key, tempo, and the round its chords go in. */
    F.about = function (src) { var c = src.chart; if (!c) return ""; if (c.drums) return t("playAboutDrums", { bpm: Math.round(c.bpm) }); var l = C.loop(c.bars); return t("playAbout", { key: keyName(c.key), bpm: Math.round(c.bpm), chords: l.chords.map(F.chordName).join(" ") || "–" }); };

    /* ───────── The road of a song that is known ───────── */
    function laid(runs) { var out = []; runs.forEach(function (r, i) { out = out.concat(C.phrase(F.chart, r.bar, r.plan, F.src.tune, runs[i + 1] && runs[i + 1].bar)); }); return out; }
    /** The road if every phrase goes well from here, as climb c sees it. */
    function rest(c, first, n, now) { return [now].concat(c.ahead(now, n - 1)).map(function (p, i) { return { bar: first + i * BARS, plan: p }; }); }
    var DRUMS = ["beat", "drum", "line"]; // what a song without a single chord can teach
    /** To the step this song starts on. A step that was pointed at stays, unless the song cannot teach it. */
    function enter() { var c = F.src && F.src.chart, steps = c && c.drums ? DRUMS : null; if (steps && F.pin !== undefined && steps.indexOf(C.STEPS[F.pin]) < 0) F.pin = undefined; F.climb.enter(day(), F.pin, steps); }
    F.song = function (src) {
      var c = F.chart = src.chart, s; F.src = src; F.now = F.shut = 0; enter(); F.from = F.climb.level;
      if (src.live) { F.runs = []; s = { id: "any", part: "any", follow: src, live: true, title: src.name, bpm: 100, beats: 4, voice: "ep", low: P.LOW, notes: [], auto: [], length: 64, bars: 16, hasKeys: true, hasPads: true }; return s; }
      F.runs = rest(F.climb, 0, Math.ceil(c.bars.length / BARS), F.climb.next());
      s = P.finish({ id: "any", part: "any", follow: src, title: src.name, bpm: c.bpm, beats: c.beats, voice: "ep", low: src.low === undefined ? P.LOW : src.low, notes: laid(F.runs), auto: src.pcm ? [] : src.auto || (src.auto = C.band(c)), length: c.bars.length * c.beats });
      s.hasKeys = s.hasPads = true; return s;
    };
    /** Where a beat of the page is in the recording, in seconds. A loop jumps back. */
    F.seconds = function (src, loop) {
      var T = src.times, n = T.length - 1, M = src.chart.beats; return function (b) {
        if (loop && b >= 0) b = b % ((loop[1] - loop[0]) * M); if (loop) b += loop[0] * M; b += src.first;
        if (b <= 0) return T[0] + b * src.chart.spb; if (b >= n) return T[n] + (b - n) * src.chart.spb; var i = Math.floor(b); return T[i] + (b - i) * (T[i + 1] - T[i]);
      };
    };

    /* ───────── Phrase by phrase ───────── */
    function ends(i) { var r = F.runs[i], n = F.runs[i + 1]; return (n ? Math.min(n.bar, r.bar + BARS) : r.bar + BARS) * S.song.beats; }
    /** What phrase i came to so far: right, of all that was judged, and how many are left. Plain notes are waited for, not counted. */
    function judged(i) {
      var run = F.runs[i], k = S.take, a = run.bar * S.song.beats - 1e-6, b = ends(i) - 1e-6, x = { right: 0, all: 0, left: 0 }; if (!k) return x;
      function add(n, done, good) { if (!done) x.left++; else if (!S.song.notes[n.i].plain) { x.all++; if (good) x.right++; } }
      if (k.mode === "wait") k.groups.forEach(function (g) { if (g.t < a || g.t >= b) return; var done = g.notes.every(function (n) { return n.state; }); g.notes.forEach(function (n) { add(n, done, g.clean); }); });
      else k.notes.forEach(function (n) { if (n.t >= a && n.t < b) add(n, n.state, n.state === "hit"); });
      return x;
    }
    /** A phrase is graded once, when it is over: all of it judged, or, where the road breaks off on beat `by`, its end before that. by Infinity: the take is over, so the phrase it stopped in is too. */
    function grade(by) {
      for (; F.shut < F.runs.length; F.shut++) { var x = judged(F.shut); if (by === undefined ? x.left || (!x.all && S.run.pos < ends(F.shut)) : by < Infinity && ends(F.shut) > by) return; F.climb.mark(F.runs[F.shut].plan, x.right, x.all); }
    }
    function put(from, list) { P.relay(S.song, S.take, from, list); A.notes(); }
    /** Phrase i is about to come into sight and needs a step, often before the one in front of it is over. So its step is a
        guess from how that one goes so far, on a copy: only a grade moves the climb, and the phrase after it goes by the grade. */
    function turn(i) {
      grade(); var c = F.guess = F.climb.copy(); for (var j = F.shut; j < i; j++) { var x = judged(j); c.mark(F.runs[j].plan, x.right, x.all); }
      var plan = c.next(); F.climb.since = c.since; kept.climb = F.climb.save(day()); F.now = i; return plan;
    }
    /** Called on every frame of a take. */
    F.steer = function (r) {
      var s = S.song, M = s.beats, far = A.span() * 1.25; if (s.loop || r.mode === "listen") return; if (s.live) return;
      while (F.now + 1 < F.runs.length && r.pos + far >= F.runs[F.now + 1].bar * M) {
        var i = F.now + 1, was = F.runs[i].plan, plan = turn(i); if (plan.step === was.step && plan.back === was.back) continue;
        F.runs = F.runs.slice(0, i).concat(rest(F.guess, F.runs[i].bar, F.runs.length - i, plan)); put(F.runs[i].bar * M, laid(F.runs.slice(i)));
      }
    };
    /** Easier or harder, by hand: from the next bar on. Outside a take it points at a step. */
    F.turn = function (d) {
      var r = S.run, s = S.song; if (r && !s.loop) grade(); var to = F.climb.toward(F.climb.level, d); if (to === F.climb.level) return;
      if (!r) { F.point(to); return; }
      if (F.pin !== undefined) F.pin = to; F.climb.level = to; F.climb.since = 0; if (s.loop) return; var plan = { step: C.STEPS[to], back: false };
      if (s.live && (!r.locked || r.gap || !F.src.live.at)) { if (F.runs.length) F.runs[F.runs.length - 1].plan = plan; return; } // it is listening for the beat: the road starts again on this step
      var M = s.beats, bar = Math.ceil(r.pos / M + 0.6), keep = F.runs.filter(function (r) { return r.bar < bar; }); F.now = keep.length;
      if (s.live) { F.runs = keep.concat([{ bar: bar, plan: plan }]); lay(r.pos, true); return; }
      var left = Math.ceil((F.chart.bars.length - bar) / BARS); if (left < 1) return; F.runs = keep.concat(rest(F.climb, bar, left, plan)); put(bar * M, laid(F.runs.slice(keep.length)));
    };
    /** Stay on one step, or let go of it and climb again. */
    F.point = function (i) { F.pin = F.pin === i ? undefined : i; if (F.src) A.choose(F.song(F.src)); else { enter(); A.paint(); } };

    /* ───────── While it plays ───────── */
    /** Two notes with one name are the same to the player and to the grade: the same key at the same time, standing for its step or not. */
    function name(n) { return n.t + "," + (n.k === undefined ? "p" + n.p : n.k) + (n.plain ? "-" : ""); }
    function lay(pos, force) {
      var s = S.song, L = F.src.live, M = L.beats, far = A.span() * 1.25, last = F.runs[F.runs.length - 1];
      while (pos + far >= (last.bar + BARS) * M) { var plan = turn(F.runs.length); last = { bar: last.bar + BARS, plan: plan }; F.runs.push(last); force = true; }
      var c = F.chart = { beats: M, spb: L.at.spb, bpm: 60 / L.at.spb, key: L.key, rhythm: L.rhythm, bars: L.chart(last.bar + BARS + 1) }, cut = (Math.floor((pos + 0.5) / M) + 1) * M;
      var list = laid(F.runs.filter(function (r) { return (r.bar + BARS) * M > cut; })).filter(function (n) { return n.t >= cut - 1e-6; }), id = list.map(name).join(" "), is = s.notes.filter(function (n) { return n.t >= cut - 1e-6; }).map(name).join(" ");
      s.bpm = c.bpm; s.beats = M; s.length = Math.ceil((pos + 24) / (16 * M)) * 16 * M; s.bars = s.length / M; if (id !== is) put(cut, list); else if (force) A.notes();
    }
    /** One frame of a song that is playing now. Returns false while there is no beat to follow: the road waits and nothing is judged. */
    F.live = function (r, ms) {
      var src = F.src, L = src.live, s = S.song, k = S.take, away = r.locked && (r.left || ms - r.last > 1000), news = L.think(3, function () { return performance.now(); }), sec = src.second(ms); r.last = ms; r.left = false; // away: the page was out of sight
      if (src.look) src.look(ms);
      r.hold = L.still > 0 || !!src.dry || !!S.out; // the song may have stopped: until it sounds again or the silence is known for one, no note is called missed. Nor while the MPK is unplugged
      if (!L.at || L.quiet) { // a pause, the end of a song, or the person said the beat is wrong: what was due since then is nobody's miss
        if (r.locked && !r.gap) { var from = L.at ? Math.min(r.pos, L.pos(L.ear.seconds - L.still)) : r.pos; P.only(s, k, function (n) { return n.state; }); grade(from); F.shut = F.runs.length; A.notes(); r.gap = true; }
        return false;
      }
      var p = L.pos(sec), M = L.beats, d = r.locked ? L.shifted - r.shift : 0, anew = r.locked && (r.gap || away || d || M !== s.beats || Math.abs(Math.log2(L.at.spb / r.spb)) > 0.06);
      if (!r.locked || anew) {
        if (anew) { // the beat or the bar was counted anew: what was played keeps its place on the road, what was to come is laid again
          if (!r.gap) { P.only(s, k, function (n) { return n.state; }); grade(r.pos); } s.notes.forEach(function (n, j) { n.t += d; k.notes[j].t += d; });
        }
        var plan = anew ? F.runs[F.runs.length - 1].plan : F.pin !== undefined ? { step: C.STEPS[F.pin], back: false } : { step: "beat", back: F.climb.level > 0 };
        r.locked = true; r.gap = false; r.shift = L.shifted; r.pos = p; s.beats = M; F.now = F.shut = 0; F.runs = [{ bar: Math.floor(p / M) + (p % M > M - 1.5 ? 2 : 1), plan: plan }]; lay(p, true);
      }
      k.spb = r.spb = L.at.spb; r.pos = Math.max(r.pos, p); if (news || r.pos + A.span() * 1.25 >= (F.runs[F.runs.length - 1].bar + BARS) * M) lay(r.pos);
      return true;
    };
    /** The person's word on the beat (q 2: half as fast) or on the bar (three beats or four). A file is read once more with it. */
    F.fold = function (q) { var s = F.src; if (!s) return; if (s.live) s.live.fold(q); else if (s.ear) reread({ say: s.chart.spb * q, count: s.asked && s.asked.count }); };
    F.meter = function (M) { var s = F.src; if (!s) return; if (s.live) s.live.meter(M); else if (s.ear) reread({ count: M }); };
    F.beats = function () { var s = F.src; return !s ? 0 : s.live ? s.live.at ? s.live.beats : 0 : s.ear ? s.chart.beats : 0; };
    function reread(o) { var s = F.src, r = H.read(s.ear, o), c = r && F.chartOf(r); if (!c || c.bars.length < 2) return; s.chart = c; s.times = r.times; s.first = r.first; s.asked = o; ready(s); }
    F.one = function (ms) { if (F.src && F.src.live && F.src.live.at) F.src.live.one(F.src.second(ms)); };

    /* ───────── What the road and the corners say ───────── */
    /** A beat of a loop as a beat of the song it was cut from. */
    function home(beat) { var l = S.song.loop, M = S.song.beats; return l ? (beat >= 0 ? beat % ((l[1] - l[0]) * M) : beat) + l[0] * M : beat; }
    F.chordAt = function (beat) {
      var c = F.chart; if (!c) return null; beat = home(beat); var bar = c.bars[Math.floor(beat / c.beats)]; if (!bar || beat < 0) return null; var at = beat - Math.floor(beat / c.beats) * c.beats;
      return bar.filter(function (x) { return x.at <= at + 1e-6; }).pop() || null;
    };
    F.runAt = function (pos) { var M = S.song.beats, out = null; pos = home(pos); F.runs.forEach(function (r) { if (r.bar * M <= pos + 1e-6) out = r; }); return out || F.runs[0] || null; };
    F.next = function (pos) { var now = F.chordAt(Math.max(0, pos)), M = S.song.beats; for (var b = Math.floor(Math.max(0, pos)) + 1; b < pos + 8 * M; b++) { var x = F.chordAt(b); if (x && now && x.c !== now.c && x.c < 24) return x.c; } return null; };
    /** For the stage: a name where a chord starts, a gate where a step starts. */
    F.dress = function (V) {
      V.chord = function (beat) { var x = F.chordAt(beat), y = F.chordAt(beat - 1); if (!x || x.c > 23 || (beat % V.beats && y && y.c === x.c)) return null; return { text: F.chordName(x.c), pc: x.c % 12, sure: x.p === undefined ? 1 : x.p }; };
      V.gates = S.song.loop ? [] : F.runs.filter(function (r, i) { return !i || r.plan.step !== F.runs[i - 1].plan.step; }).map(function (r) { return { t: r.bar * V.beats, text: F.stepName(r.plan.step), back: r.plan.back }; });
    };
    /** The button that says what to count in instead: it always names the other one. */
    F.count = function () { var M = F.beats(); ["inThree", "countIn"].forEach(function (id) { var b = $(id), say = t("playCount", { n: M === 3 ? 4 : 3 }); if (b.textContent !== say) b.textContent = say; b.dataset.n = M === 3 ? 4 : 3; }); };
    F.hud = function (pos) {
      if (S.song.live) F.count();
      var run = F.runAt(pos), x = F.chordAt(Math.max(0, pos)), n = F.next(pos); $("songS").textContent = run ? F.stepName(run.plan.step) : S.song.title; $("chord").textContent = x ? F.chordName(x.c) : "–"; $("chordN").textContent = n === null ? "–" : F.chordName(n);
      var say = run ? t(run.plan.back ? "playBackAgain" : "playHow_" + (run.plan.step === "line" && F.src.tune ? "tune" : run.plan.step)) : ""; if (say !== F.said) { F.said = say; A.coach(say); }
    };

    /* ───────── Opening one ───────── */
    /** job: what was being opened. If the person has moved on since, there is nothing to say. */
    function fail(e, job) { if (job && F.busy !== job) return; F.busy = null; var n = e && e.name; A.coach(""); $("fileSay").textContent = e && e.say ? t(e.say) : n === "NotAllowedError" ? t("playNoShare") : n === "NoSound" ? t("playNoTabSound") : n === "NotFoundError" ? t("playNoMic") : t("playFileBad", { why: e && e.why ? t(e.why) : n === "EncodingError" ? t("playNoDecode") : (e && e.message) || "?" }); A.paint(); }
    function ready(src) { F.busy = null; $("fileSay").textContent = ""; A.coach(""); A.choose(F.song(src)); return src; }
    function trim(bars) { var n = bars.length; while (n > 1 && bars[n - 1].every(function (x) { return x.c > 23; })) n--; return bars.slice(0, n); }
    /** whole: the length is written down, so quiet bars at the end are bars too. */
    F.chartOf = function (r, whole) { var bars = []; for (var b = r.first; b + r.beats <= r.chords.length; b += r.beats) bars.push(H.bar(r.chords, b, r.beats)); return { beats: r.beats, spb: r.spb, bpm: 60 / r.spb, key: r.key, rhythm: r.rhythm, bars: whole ? bars : trim(bars) }; };
    /** Read a whole recording, a few milliseconds at a time, so the page stays alive. */
    function hear(buf, job) {
      return new Promise(function (ok, no) {
        var ear = new H.Ear(buf.sampleRate), ch = [], at = 0, n = buf.length, step = 8192, work = null, c; for (c = 0; c < buf.numberOfChannels; c++) ch.push(buf.getChannelData(c));
        (function go() {
          if (F.busy !== job) return; var end = performance.now() + 14; try {
            do {
              if (at < n) { var m = Math.min(step, n - at), x = new Float32Array(m); ch.forEach(function (y) { for (var i = 0; i < m; i++) x[i] += y[at + i] / ch.length; }); ear.push(x); at += m; }
              else { work = work || H.reading(ear); var g = work.next(); if (g.done) { if (g.value) g.value.ear = ear; ok(g.value); return; } }
            } while (performance.now() < end);
          } catch (e) { no(e); return; }
          A.coach(t("playReading", { n: Math.round(100 * Math.min(0.99, at / n * 0.95)) })); setTimeout(go, 0);
        })();
      });
    }
    function named(file) { return file.name.replace(/\.[^.]+$/, "").slice(0, 60); }
    F.sound = function (file) {
      A.empty(); var job = F.busy = { name: named(file) }; $("fileSay").textContent = ""; A.coach(t("playReading", { n: 0 })); A.paint();
      return Promise.all([A.wake(), file.arrayBuffer()]).then(function (x) { if (!x[0]) throw new Error(t("playNoSound")); return x[0].ctx.decodeAudioData(x[1]); }).then(function (buf) {
        return hear(buf, job).then(function (r) { if (F.busy !== job) return null; if (!r) throw new Error(t("playNoBeat")); var c = F.chartOf(r); if (c.bars.length < 2) throw new Error(t("playNoBeat")); return ready({ kind: "sound", name: job.name, chart: c, times: r.times, first: r.first, ear: r.ear, pcm: buf }); });
      }).catch(function (e) { fail(e, job); });
    };
    F.midi = function (file, part) {
      A.empty(); var job = F.busy = { name: file.smf ? file.name : named(file) }; return Promise.resolve(file.smf || file.arrayBuffer().then(function (b) { return P.parseSmf(new Uint8Array(b)); })).then(function (smf) {
        if (F.busy !== job) return null; var i = part === undefined ? P.bestTrack(smf) : part, own = P.fromSmf(smf, i, "", true), M = Math.max(2, Math.round(own.beats)), tones = own.auto.filter(function (n) { return n.n !== undefined; });
        var c = F.chartOf(H.written(tones, Math.ceil(own.length / M) * M, M), true); c.spb = 60 / smf.bpm; c.bpm = smf.bpm;
        c.drums = !tones.length;
        return ready({ kind: "midi", name: job.name, smf: smf, part: i, chart: c, low: own.low, tune: own.notes, auto: own.auto });
      }).catch(function (e) { fail(e, job); });
    };
    F.open = function (file) { return /\.midi?$/i.test(file.name) || /midi/.test(file.type || "") ? F.midi(file) : F.sound(file); };
    /** A song that comes in while it plays. rate: samples a second. ear(ms): the second of that sound in your ears at a moment of the page. */
    function coming(kind, name, rate, ear) {
      var off = null, hole = kind === "mac" ? 0.01 : 0.1, src = { kind: kind, name: name, live: new H.Live(rate) }; // hole: seconds of sound that never came, from where on they are put back as silence, so the beats after it stay where they are. The Mac's stamps are exact; a browser's can jump about
      src.got = function (y, end) { var L = src.live; if (!src.on) return; var gap = off === null ? 0 : end - off - (L.ear.seconds + y.length / rate); if (gap > hole && gap < 5) L.push(new Float32Array(Math.round(gap * rate))); L.push(y); off = end - L.ear.seconds; if ((global.document || {}).hidden) L.think(8, function () { return performance.now(); }); }; // no frames are drawn on a hidden page, but the ear goes on
      src.second = function (ms) { return ear(ms) - (off === null ? 0 : off); };
      src.begin = function () { src.live = new H.Live(rate); off = null; src.on = true; };
      src.rest = function () { src.on = false; src.gone = true; if (src.close) src.close(); }; // Stop means stop: to go on, the page asks again
      return src;
    }
    /**
     * In the Mac app: whatever app is playing, as it is in your headphones. The app says who plays and, for Spotify and Music, which song, so a new song is
     * a new start at once. Anything else is noticed by its silence, or by a beat that disagrees.
     */
    F.hearMac = function () {
      if (S.run || F.busy) return Promise.resolve();
      A.empty(); $("fileSay").textContent = ""; var job = F.busy = { name: t("playNowMac") }, src = coming("mac", job.name, host.rate, function (ms) { return ms / 1000 - host.late; }), fed = 0, patience = 15, tried = 0, ear = null, calm = 0;
      A.paint(); src.who = null; src.id = src.title = "";
      function named(s) { return s.title ? s.title + (s.by ? ", " + s.by : "") : s.key ? s.name || t("playThisMac") : t("playNowMac"); }
      var mine = host.onsound = function (x, end) { if (F.src !== src && F.busy !== job) return; fed = performance.now(); src.got(x, end); };
      host.onsong = function (s) {
        var was = src.who, anew = was && was.key && ((s.key && s.key !== was.key) || (s.id && s.id !== src.id)); if (!s.key && was) s.name = was.name; // it fell silent: its name stays until another one sounds
        if (anew && src.on && src.live.ear.seconds > src.live.start) { if (src.live.at) F.keep(); src.live.begin(); } src.id = s.id || (was && was.key === s.key ? src.id : ""); src.who = s; src.title = s.title || (was && !s.id && (!s.key || s.key === was.key) ? src.title : ""); src.name = named(s);
        if (F.src === src && S.song) { S.song.title = src.name; F.hud(S.run ? S.run.pos : 0); } F.apps();
      };
      /** Is this a song? It has a beat, and most of its last sixteen beats have a chord. A game's noise can look like a beat for a while, but not like chords. */
      function song(L) { var G = L.G.slice(-16); return !!L.at && G.reduce(function (s, g) { return s + g[H.NONE]; }, 0) < G.length / 2; }
      /** Once a frame: an app that was closed sends nothing at all, which is silence too. And where no song is found for long while another app sounds, it may be over there. */
      src.look = function (ms) {
        var L = src.live, o = src.who && src.who.others || []; if (!fed) fed = ms; src.dry = ms - fed > 250; if (ms - fed > 1500 && !L.quiet) L.push(new Float32Array(Math.round(1.6 * host.rate)));
        if (L !== ear) { ear = L; calm = L.start; } if (song(L) || (L.at && src.id)) { patience = 15; calm = L.ear.seconds; } // also a beat in an app that names its song: a drum solo has no chords
        else if (!L.quiet && o.length && !src.hand && L.ear.seconds - Math.max(L.start, calm) > patience) { patience *= 2; host.lookIn(o[tried++ % o.length].key); }
      };
      src.pick = function (key) { src.hand = true; host.pick(key); };
      src.close = function () { host.onsound = host.onsong = null; host.rest(); F.apps(); };
      return Promise.all([host.listen(), A.wake()]).then(function (x) {
        if (F.busy !== job) { if (host.onsound === mine) src.close(); return null; } if (!x[1]) { src.close(); throw new Error(t("playNoSound")); } ready(src); return A.start();
      }).catch(function (e) { if (e && e.name === "DeafMac") { if (F.busy === job) { F.busy = null; F.deaf = true; A.paint(); } return; } fail(e, job); });
    };
    if (host) host.onmay = function (m) { if (m === "asking" && F.busy) A.coach(t("playMacAsk")); if (m === "yes" && F.deaf) { F.deaf = false; if (S.shelf === "any" && !F.src) F.hearMac(); else A.paint(); } if (m === "no" && S.run && F.src && F.src.kind === "mac") { A.end(); F.hearMac(); } }; // taken back in the middle of a song: what was played counts, and the card says what to switch on
    /** The apps that sound right now, the one that is followed pressed in. */
    F.apps = function () {
      var box = $("from"), src = F.src, s = src && src.kind === "mac" && !src.gone && src.who; box.hidden = !(s && (s.key && host.kind === "mac" || s.others.length)); if (box.hidden) { box.replaceChildren(); return; }
      var all = (s.key ? [{ key: s.key, name: s.name, on: true }] : []).concat(s.others).sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }), had = global.document.activeElement && global.document.activeElement.dataset.app;
      box.replaceChildren.apply(box, all.map(function (a) { var b = A.html("button", "", a.name || t("playThisMac")); b.type = "button"; b.dataset.app = a.key; b.setAttribute("aria-pressed", String(!!a.on)); b.onclick = function () { if (!a.on) src.pick(a.key); }; return b; }));
      if (had) Array.prototype.forEach.call(box.children, function (b) { if (b.dataset.app === had) b.focus(); });
    };
    /** What to say while there is no beat to follow. */
    F.hearing = function () { var src = F.src, q = src.live.quiet; if (src.kind !== "mac") return t(q ? "playQuiet" : "playHearing"); return q || !src.who || !src.who.key ? src.who && src.who.call ? t("playMacCall", { name: src.who.call }) : t("playMacQuiet") : t("playMacHearing", { name: src.name }); };
    /** A tab, a screen or the room. The question to the person goes first: browsers only allow it right after a click. */
    F.listen = function (kind) {
      if (kind === "mac") return F.hearMac();
      var hand = (global.navigator || {}).userActivation; if (kind === "tab" && hand && !hand.isActive) { A.coach(t("playClickTab")); return Promise.resolve(); } // a pad on the MPK is no click
      A.empty(); $("fileSay").textContent = ""; var ask = kind === "tab" ? D.tab() : D.room(), job = F.busy = { name: t(kind === "tab" ? "playNowTab" : "playNowRoom") };
      function drop(s) { s.getTracks().forEach(function (q) { q.stop(); }); }
      return Promise.all([ask, A.wake()]).then(function (x) {
        if (F.busy !== job) { drop(x[0]); return null; } // the yes came after the person had moved on: nothing of theirs stays open
        if (!x[1]) { drop(x[0]); throw new Error(t("playNoSound")); } var ctx = x[1].ctx, track = x[0].getAudioTracks()[0], set = track.getSettings ? track.getSettings() : {}, late = kind === "room" ? (set.latency || 0) : 0;
        var src = coming(kind, job.name, ctx.sampleRate, function (ms) { return kind === "room" ? ctx.currentTime + (ms - performance.now()) / 1000 + late : A.heardAt(ms); });
        return Promise.resolve().then(function () { return D.listen(ctx, x[0], src.got); }).catch(function (e) { drop(x[0]); throw e; }).then(function (close) { if (F.busy !== job) { close(); return null; } src.close = close; track.onended = function () { src.gone = true; if (S.run && F.src === src) A.end(); }; ready(src); return A.start(); });
      }).catch(function (e) { fail(e, job); });
    };
    F.close = function () { if (F.deaf) { F.deaf = false; host.rest(); } F.busy = null; if (F.src && F.src.rest) F.src.rest(); F.src = null; F.runs = []; F.chart = null; };

    /* ───────── Songs it has heard, kept as chords ───────── */
    /** Only what was heard goes in, on a count that stands: not what the page filled in, and nothing while the beat is being looked for. */
    F.keep = function () {
      var L = F.src.live, M = L.beats, n = Math.floor(L.G.length / M), bars = []; if (!L.at) return null; for (var b = Math.ceil(L.known / M); b < n; b++) bars.push(H.bar(L.G, b * M, M)); bars = trim(bars); while (bars.length && bars[0].every(function (x) { return x.c > 23; })) bars.shift();
      if (bars.length < 8) return null; var one = { at: Date.now(), beats: M, spb: +L.at.spb.toFixed(4), name: F.src.title || undefined, key: L.key, rhythm: L.rhythm.map(function (v) { return +v.toFixed(2); }), bars: bars.map(function (b) { return b.map(function (x) { return [x.at, x.d, x.c]; }); }) };
      kept.heard = [one].concat(kept.heard.filter(function (k) { return F.nameOf(k) !== F.nameOf(one) || Math.abs(Math.log2(k.spb / one.spb)) > 0.03; })).slice(0, 5); A.keep(); return one;
    };
    F.heard = function (k) { var bars = k.bars.map(function (b) { return b.map(function (x) { return { at: x[0], d: x[1], c: x[2] }; }); }), c = { beats: k.beats, spb: k.spb, bpm: 60 / k.spb, key: k.key, rhythm: k.rhythm, bars: bars }; return { kind: "kept", name: F.nameOf(k), chart: c }; };
    F.nameOf = function (k) { return k.name || C.loop(k.bars.map(function (b) { return b.map(function (x) { return { c: x[2] }; }); })).chords.slice(0, 4).map(F.chordName).join(" "); };

    /* ───────── The shelf ───────── */
    F.path = function (row) {
      C.STEPS.forEach(function (s, i) {
        var b = A.html("button", "stone"), g = F.climb.still(s), part = Math.max(0, 2 * g - 1), ring = A.svg("svg", { viewBox: "0 0 44 44", "aria-hidden": "true" }); ring.append(A.svg("circle", { cx: 22, cy: 22, r: 20 })); if (part > 0.02) ring.append(A.svg("circle", { cx: 22, cy: 22, r: 20, pathLength: 1, "stroke-dasharray": part.toFixed(3) + " 2", class: "on" }));
        b.type = "button"; b.dataset.step = s; b.title = F.stepName(s); b.setAttribute("aria-current", String(i === F.climb.level)); b.setAttribute("aria-pressed", String(F.pin === i)); b.setAttribute("aria-label", F.stepName(s) + ". " + t("playHave", { n: Math.round(100 * part) })); b.append(ring, A.html("span", "", String(i + 1))); b.disabled = !!F.src && !F.climb.fits(s); b.onclick = function () { F.point(i); }; row.append(b);
      });
    };
    F.paint = function () {
      var src = F.src, busy = F.busy, lv = F.climb.level, s = C.STEPS[lv]; if (!src && !S.run) enter(), lv = F.climb.level, s = C.STEPS[lv];
      $("songT").textContent = busy ? busy.name : src ? src.name : t("playAnyT"); $("tip").textContent = busy ? "" : (src ? (src.live ? t("playLiveTip") : F.about(src)) + " " : t("playAnyTip") + " ") + (src ? t(F.pin === undefined ? "playFrom" : "playPinned", { n: lv + 1, step: F.stepName(s) }) : "");
      F.apps(); $("ways").hidden = !!src || !!busy; $("wayMac").hidden = !host; $("wayMac").dataset.deaf = F.deaf ? "yes" : ""; $("wayMac").querySelector("b").textContent = t(F.deaf ? "playMacDeaf" : "playWayMac"); $("wayMac").querySelector("small").textContent = t(F.deaf ? "playMacDeafS" : "playWayMacS"); $("wayTab").hidden = !!host || !D.canTab(); $("wayRoom").hidden = (!!host && host.kind === "mac") || !D.canRoom(); $("start").hidden = !src; $("stage").dataset.song = src ? "yes" : "no"; $("how").hidden = $("other").hidden = !src; $("mode").hidden = $("pace").hidden = !!src && !!src.live; $("fix").hidden = !(src && src.ear); F.count();
      var row = $("heard"); row.replaceChildren(); row.hidden = !!src || !!busy || !kept.heard.length; if (!row.hidden) { row.append(A.html("span", "label", t("playHeard"))); kept.heard.forEach(function (k) { var b = A.html("button", "act", F.nameOf(k)); b.type = "button"; b.onclick = function () { F.close(); ready(F.heard(k)); }; row.append(b); }); }
      var box = $("partBox"), sel = $("part"), smf = src && src.smf; box.hidden = !(smf && smf.tracks.length > 1); if (!box.hidden) { sel.replaceChildren(); smf.tracks.forEach(function (tr, i) { var o = A.html("option", "", (tr.drums ? t("playFileDrums") : tr.name || t("playFileTrack", { n: i + 1 })) + " (" + tr.notes.length + ")"); o.value = i; sel.append(o); }); sel.value = src.part; }
    };
    F.partTo = function (i) { var src = F.src; return F.midi({ smf: src.smf, name: src.name }, i); };

    /* ───────── After a take ───────── */
    F.done = function () { if (S.song.loop) return; grade(Infinity); kept.climb = F.climb.save(day()); A.keep(); };
    F.story = function () { if (S.song.loop || F.pin !== undefined) return ""; var a = F.from, b = F.climb.level; return b > a ? t("playClimbed", { a: F.stepName(C.STEPS[a]), b: F.stepName(C.STEPS[b]) }) : t("playStayed", { a: F.stepName(C.STEPS[b]) }); };
    F.again = function () { A.choose(F.song(F.src)); return A.start(); };
    return F;
  }

  global.PLAY_FOLLOW = { make: make };
})(typeof window !== "undefined" ? window : globalThis);
