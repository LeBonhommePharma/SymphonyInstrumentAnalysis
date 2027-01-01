/**
 * Any song: one that is playing now, or one in a file.
 *
 * deck.js brings the sound in, hear.js says which chord is on which beat, and
 * climb.js turns that into notes, one step harder at a time. This file holds
 * them together: it lays the notes on the road and decides, phrase by phrase,
 * what comes next. app.js draws, keeps time and judges, as it does for a lesson.
 *
 * A source: { kind: tab | room | sound | midi | kept, name, chart, and what it plays with }
 *   chart: { beats, spb, bpm, key, rhythm, bars: [[{ at, d, c }]] }
 */
(function (global) {
  "use strict";

  function make(A) {
    var S = A.S, H = PLAY_HEAR, C = PLAY_CLIMB, D = PLAY_DECK, P = PLAY_SCORE, t = A.t, $ = A.$, kept = A.kept, BARS = C.PHRASE;
    var F = { src: null, pin: undefined, climb: new C.Climb(kept.climb), runs: [], now: 0, chart: null, busy: null, from: 0 };
    kept.heard = kept.heard || [];

    /* ───────── Words ───────── */
    F.chordName = function (c) { return c > 23 ? "–" : A.noteName(c % 12) + (c > 11 ? (A.noteName(0) === "C" ? "m" : " m") : ""); };
    F.stepName = function (s) { return t(s === "line" && F.src && F.src.tune ? "playStep_tune" : "playStep_" + s); };
    function keyName(k) { return t(k < 12 ? "playMajor" : "playMinor", { k: A.noteName(k % 12) }); }
    function day() { return Math.floor(Date.now() / 864e5); }
    /** What a source is, in a line: key, tempo, and the round its chords go in. */
    F.about = function (src) { var c = src.chart; if (!c) return ""; var l = C.loop(c.bars); return t("playAbout", { key: keyName(c.key), bpm: Math.round(c.bpm), chords: l.chords.map(F.chordName).join(" ") || "–" }); };

    /* ───────── The road of a song that is known ───────── */
    function laid(runs) { var out = []; runs.forEach(function (r, i) { out = out.concat(C.phrase(F.chart, r.bar, r.plan, F.src.tune, runs[i + 1] && runs[i + 1].bar)); }); return out; }
    function rest(first, n, now) { return [now].concat(F.climb.ahead(now, n - 1)).map(function (p, i) { return { bar: first + i * BARS, plan: p }; }); }
    F.song = function (src) {
      var c = F.chart = src.chart, s; F.src = src; F.now = 0; F.climb.enter(day(), F.pin); F.from = F.climb.level;
      if (src.live) { F.runs = []; s = { id: "any", part: "any", follow: src, live: true, title: src.name, bpm: 100, beats: 4, voice: "ep", low: P.LOW, notes: [], auto: [], length: 64, bars: 16, hasKeys: true, hasPads: true }; return s; }
      F.runs = rest(0, Math.ceil(c.bars.length / BARS), F.climb.next());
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
    /** What was judged in run i since the last look, added to what the page knows of your steps. whole: the phrase is over. */
    function tally(i, whole) {
      var run = F.runs[i], k = S.take, M = S.song.beats, a = run.bar * M, b = (F.runs[i + 1] ? Math.min(F.runs[i + 1].bar, run.bar + BARS) : run.bar + BARS) * M, right = 0, all = 0; if (!k) return 0;
      function mine(n) { return n.t >= a - 1e-6 && n.t < b - 1e-6 && n.state && !n.told; }
      if (k.mode === "wait") k.groups.slice(0, k.at).forEach(function (g) { g.notes.filter(mine).forEach(function (n) { n.told = true; all++; if (g.clean) right++; }); });
      else k.notes.filter(mine).forEach(function (n) { n.told = true; all++; if (n.state === "hit") right++; });
      if (whole) return F.climb.mark(run.plan, right, all); if (all) F.climb.more(run.plan.step, right, all); return 0;
    }
    function put(from, list) { P.relay(S.song, S.take, from, list); A.notes(); }
    /** The next phrase is about to come into sight: say how this one goes, and choose. */
    function turn(i) {
      if (i > 1) tally(i - 2); var moved = tally(i - 1, true), plan = F.climb.next(); kept.climb = F.climb.save(day()); F.now = i; F.moved = moved; return plan;
    }
    /** Called on every frame of a take. */
    F.steer = function (r) {
      var s = S.song, M = s.beats, far = A.span() * 1.25; if (s.loop || r.mode === "listen") return; if (s.live) return;
      while (F.now + 1 < F.runs.length && r.pos + far >= F.runs[F.now + 1].bar * M) {
        var i = F.now + 1, was = F.runs[i].plan, plan = turn(i); if (plan.step === was.step && plan.back === was.back) continue;
        F.runs = F.runs.slice(0, i).concat(rest(F.runs[i].bar, F.runs.length - i, plan)); put(F.runs[i].bar * M, laid(F.runs.slice(i)));
      }
    };
    /** Easier or harder, by hand: from the next bar on. Outside a take it points at a step. */
    F.turn = function (d) {
      var to = Math.max(0, Math.min(C.STEPS.length - 1, F.climb.level + d)); if (to === F.climb.level) return;
      if (!S.run) { F.point(to); return; }
      if (F.pin !== undefined) F.pin = to; F.climb.level = to; F.climb.since = 0; if (S.song.live && !S.run.locked) return; var s = S.song, M = s.beats, bar = Math.ceil(S.run.pos / M + 0.6), plan = { step: C.STEPS[to], back: false };
      if (s.loop) return; var keep = F.runs.filter(function (r) { return r.bar < bar; }); if (keep.length) tally(keep.length - 1); F.now = keep.length;
      if (s.live) { F.runs = keep.concat([{ bar: bar, plan: plan }]); lay(S.run.pos, true); return; }
      var left = Math.ceil((F.chart.bars.length - bar) / BARS); if (left < 1) return; F.runs = keep.concat(rest(bar, left, plan)); put(bar * M, laid(F.runs.slice(keep.length)));
    };
    /** Stay on one step, or let go of it and climb again. */
    F.point = function (i) { F.pin = F.pin === i ? undefined : i; if (F.src) A.choose(F.song(F.src)); else { F.climb.enter(day(), F.pin); A.paint(); } };

    /* ───────── While it plays ───────── */
    function lay(pos, force) {
      var s = S.song, L = F.src.live, M = L.beats, far = A.span() * 1.25, last = F.runs[F.runs.length - 1];
      while (pos + far >= (last.bar + BARS) * M) { var plan = turn(F.runs.length); last = { bar: last.bar + BARS, plan: plan }; F.runs.push(last); force = true; }
      var c = F.chart = { beats: M, spb: L.at.spb, bpm: 60 / L.at.spb, key: L.key, rhythm: L.rhythm, bars: L.chart(last.bar + BARS + 1) }, cut = (Math.floor((pos + 0.5) / M) + 1) * M;
      var list = laid(F.runs.filter(function (r) { return (r.bar + BARS) * M > cut; })).filter(function (n) { return n.t >= cut - 1e-6; }), id = list.map(function (n) { return n.t + "," + (n.k === undefined ? "p" + n.p : n.k); }).join(" "), is = s.notes.filter(function (n) { return n.t >= cut - 1e-6; }).map(function (n) { return n.t + "," + (n.k === undefined ? "p" + n.p : n.k); }).join(" ");
      s.bpm = c.bpm; s.beats = M; s.length = Math.ceil((pos + 24) / (16 * M)) * 16 * M; s.bars = s.length / M; if (id !== is) put(cut, list); else if (force) A.notes();
    }
    /** One frame of a song that is playing now. Returns false while there is no beat to follow yet. */
    F.live = function (r, ms) {
      var src = F.src, L = src.live, s = S.song, news = L.think(3, function () { return performance.now(); }), sec = src.second(ms);
      F.quiet = L.still > 2; if (!L.at) { r.pos = r.locked ? r.pos + Math.min(0.1, (ms - r.last) / 1000) / r.spb : -1; r.last = ms; return !!r.locked; } r.last = ms;
      var p = L.pos(sec), M = L.beats, d = r.locked ? L.shifted - r.shift : 0, anew = r.locked && (d || M !== s.beats || Math.abs(Math.log2(L.at.spb / r.spb)) > 0.06);
      if (!r.locked || anew) {
        if (anew) { // the beat or the bar was counted anew: what was played keeps its place on the road, what was to come is laid again
          s.notes = s.notes.filter(function (n) { return S.take.notes[n.i].state; }); S.take.notes = S.take.notes.filter(function (n) { return n.state; }); S.take.next = s.notes.length;
          s.notes.forEach(function (n, j) { n.t += d; n.i = S.take.notes[j].i = j; S.take.notes[j].t += d; });
        }
        var plan = anew ? F.runs[F.runs.length - 1].plan : F.pin !== undefined ? { step: C.STEPS[F.pin], back: false } : { step: "beat", back: F.climb.level > 0 };
        r.locked = true; r.shift = L.shifted; r.pos = p; s.beats = M; F.now = 0; F.runs = [{ bar: Math.floor(p / M) + (p % M > M - 1.5 ? 2 : 1), plan: plan }]; lay(p, true);
      }
      S.take.spb = r.spb = L.at.spb; r.pos = Math.max(r.pos, p); if (news || r.pos + A.span() * 1.25 >= (F.runs[F.runs.length - 1].bar + BARS) * M) lay(r.pos);
      return true;
    };
    /** The person's word on the beat (q 2: half as fast) or on the bar (three beats or four). A file is read once more with it. */
    F.fold = function (q) { var s = F.src; if (!s) return; if (s.live) s.live.fold(q); else if (s.ear) reread({ say: s.chart.spb * q, count: s.asked && s.asked.count }); };
    F.meter = function (M) { var s = F.src; if (!s) return; if (s.live) s.live.meter(M); else if (s.ear) reread({ count: M }); };
    F.beats = function () { var s = F.src; return !s ? 0 : s.live ? s.live.at ? s.live.beats : 0 : s.ear ? s.chart.beats : 0; };
    function reread(o) { var s = F.src, r = H.read(s.ear, o), c = r && F.chartOf(r); if (!c || c.bars.length < 2) return; s.chart = c; s.times = r.times; s.first = r.first; s.asked = o; ready(s); }
    F.one = function (ms) { if (F.src && F.src.live && F.src.live.at) F.src.live.one(F.src.second(ms)); };

    /* ───────── What the road and the corners say ───────── */
    F.chordAt = function (beat) {
      var c = F.chart; if (!c) return null; var s = S.song; if (s.loop && beat >= 0) beat = beat % ((s.loop[1] - s.loop[0]) * c.beats); if (s.loop) beat += s.loop[0] * c.beats; var bar = c.bars[Math.floor(beat / c.beats)]; if (!bar || beat < 0) return null; var at = beat - Math.floor(beat / c.beats) * c.beats;
      return bar.filter(function (x) { return x.at <= at + 1e-6; }).pop() || null;
    };
    F.runAt = function (pos) { var M = S.song.beats, out = null; F.runs.forEach(function (r) { if (r.bar * M <= pos + 1e-6) out = r; }); return out || F.runs[0] || null; };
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
    function fail(e, job) { if (job && F.busy !== job) return; F.busy = null; var n = e && e.name; A.coach(""); $("fileSay").textContent = n === "NotAllowedError" ? t("playNoShare") : n === "NoSound" ? t("playNoTabSound") : n === "NotFoundError" ? t("playNoMic") : t("playFileBad", { why: (e && e.message) || "?" }); A.paint(); }
    function ready(src) { F.busy = null; $("fileSay").textContent = ""; A.coach(""); A.choose(F.song(src)); return src; }
    function trim(bars) { var n = bars.length; while (n > 1 && bars[n - 1].every(function (x) { return x.c > 23; })) n--; return bars.slice(0, n); }
    F.chartOf = function (r) { var bars = []; for (var b = r.first; b + r.beats <= r.chords.length; b += r.beats) bars.push(H.bar(r.chords, b, r.beats)); return { beats: r.beats, spb: r.spb, bpm: 60 / r.spb, key: r.key, rhythm: r.rhythm, bars: trim(bars) }; };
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
      F.close(); var job = F.busy = { name: named(file) }; $("fileSay").textContent = ""; A.coach(t("playReading", { n: 0 })); A.paint();
      return Promise.all([A.wake(), file.arrayBuffer()]).then(function (x) { if (!x[0]) throw new Error(t("playNoSound")); return x[0].ctx.decodeAudioData(x[1]); }).then(function (buf) {
        return hear(buf, job).then(function (r) { if (F.busy !== job) return null; if (!r) throw new Error(t("playNoBeat")); var c = F.chartOf(r); if (c.bars.length < 2) throw new Error(t("playNoBeat")); return ready({ kind: "sound", name: job.name, chart: c, times: r.times, first: r.first, ear: r.ear, pcm: buf }); });
      }).catch(function (e) { fail(e, job); });
    };
    F.midi = function (file, part) {
      F.close(); var job = F.busy = { name: file.smf ? file.name : named(file) }; return Promise.resolve(file.smf || file.arrayBuffer().then(function (b) { return P.parseSmf(new Uint8Array(b)); })).then(function (smf) {
        if (F.busy !== job) return null; var i = part === undefined ? P.bestTrack(smf) : part, own = P.fromSmf(smf, i, ""), M = Math.max(2, Math.round(own.beats)), all = own.auto.filter(function (n) { return n.n !== undefined; }).concat(own.notes.filter(function (n) { return n.k !== undefined; }).map(function (n) { return { t: n.t, d: n.d, n: own.low + n.k, v: 0.7 }; }));
        if (!all.length) throw new Error(t("playNoNotes")); var r = H.written(all, Math.ceil(own.length / M) * M, M), c = F.chartOf(r); c.spb = 60 / smf.bpm; c.bpm = smf.bpm;
        var auto = own.auto.concat(own.notes.map(function (n) { return n.k === undefined ? { t: n.t, d: n.d, p: n.p, v: 0.5 } : { t: n.t, d: n.d, n: own.low + n.k, v: 0.5, voice: "ep" }; })).sort(function (a, b) { return a.t - b.t; });
        return ready({ kind: "midi", name: job.name, smf: smf, part: i, chart: c, low: own.low, tune: own.notes, auto: auto });
      }).catch(function (e) { fail(e, job); });
    };
    F.open = function (file) { return /\.midi?$/i.test(file.name) || /midi/.test(file.type || "") ? F.midi(file) : F.sound(file); };
    /** A tab, a screen or the room. The question to the person goes first: browsers only allow it right after a click. */
    F.listen = function (kind) {
      F.close(); $("fileSay").textContent = ""; var ask = kind === "tab" ? D.tab() : D.room(), job = F.busy = { name: t(kind === "tab" ? "playNowTab" : "playNowRoom") };
      function drop(s) { s.getTracks().forEach(function (q) { q.stop(); }); }
      return Promise.all([ask, A.wake()]).then(function (x) {
        if (F.busy !== job) { drop(x[0]); return null; } // the yes came after the person had moved on: nothing of theirs stays open
        if (!x[1]) { drop(x[0]); throw new Error(t("playNoSound")); } var ctx = x[1].ctx, track = x[0].getAudioTracks()[0], set = track.getSettings ? track.getSettings() : {}, src = { kind: kind, name: job.name, live: new H.Live(ctx.sampleRate) }, off = null, late = kind === "room" ? (set.latency || 0) : 0;
        function got(y, end) { var L = src.live; if (!src.on) return; var gap = off === null ? 0 : end - off - (L.ear.seconds + y.length / ctx.sampleRate); if (gap > 0.1 && gap < 5) L.push(new Float32Array(Math.round(gap * ctx.sampleRate))); L.push(y); off = end - L.ear.seconds; }
        src.second = function (ms) { return (kind === "room" ? ctx.currentTime + (ms - performance.now()) / 1000 + late : A.heardAt(ms)) - (off === null ? 0 : off); };
        src.begin = function () { src.live = new H.Live(ctx.sampleRate); off = null; src.on = true; }; src.rest = function () { src.on = false; };
        return D.listen(ctx, x[0], got).then(function (close) { if (F.busy !== job) { close(); return null; } src.close = close; track.onended = function () { src.gone = true; if (S.run && F.src === src) A.end(); }; ready(src); return A.start(); });
      }).catch(function (e) { fail(e, job); });
    };
    F.close = function () { F.busy = null; if (F.src && F.src.close) F.src.close(); F.src = null; F.runs = []; F.chart = null; F.pin = undefined; };

    /* ───────── Songs it has heard, kept as chords ───────── */
    F.keep = function () {
      var L = F.src.live, M = L.beats, n = Math.floor(L.G.length / M), bars = []; for (var b = 0; b < n; b++) bars.push(H.bar(L.G, b * M, M)); bars = trim(bars); while (bars.length && bars[0].every(function (x) { return x.c > 23; })) bars.shift();
      if (bars.length < 8) return null; var one = { at: Date.now(), beats: M, spb: +L.at.spb.toFixed(4), key: L.key, rhythm: L.rhythm.map(function (v) { return +v.toFixed(2); }), bars: bars.map(function (b) { return b.map(function (x) { return [x.at, x.d, x.c]; }); }) };
      kept.heard = [one].concat(kept.heard.filter(function (k) { return F.nameOf(k) !== F.nameOf(one) || Math.abs(Math.log2(k.spb / one.spb)) > 0.03; })).slice(0, 5); A.keep(); return one;
    };
    F.heard = function (k) { var bars = k.bars.map(function (b) { return b.map(function (x) { return { at: x[0], d: x[1], c: x[2] }; }); }), c = { beats: k.beats, spb: k.spb, bpm: 60 / k.spb, key: k.key, rhythm: k.rhythm, bars: bars }; return { kind: "kept", name: F.nameOf(k), chart: c }; };
    F.nameOf = function (k) { return C.loop(k.bars.map(function (b) { return b.map(function (x) { return { c: x[2] }; }); })).chords.slice(0, 4).map(F.chordName).join(" "); };

    /* ───────── The shelf ───────── */
    F.path = function (row) {
      C.STEPS.forEach(function (s, i) {
        var b = A.html("button", "stone"), g = F.climb.still(s), part = Math.max(0, 2 * g - 1), ring = A.svg("svg", { viewBox: "0 0 44 44", "aria-hidden": "true" }); ring.append(A.svg("circle", { cx: 22, cy: 22, r: 20 })); if (part > 0.02) ring.append(A.svg("circle", { cx: 22, cy: 22, r: 20, pathLength: 1, "stroke-dasharray": part.toFixed(3) + " 2", class: "on" }));
        b.type = "button"; b.dataset.step = s; b.title = F.stepName(s); b.setAttribute("aria-current", String(i === F.climb.level)); b.setAttribute("aria-pressed", String(F.pin === i)); b.setAttribute("aria-label", F.stepName(s) + ". " + t("playHave", { n: Math.round(100 * part) })); b.append(ring, A.html("span", "", String(i + 1))); b.onclick = function () { F.point(i); }; row.append(b);
      });
    };
    F.paint = function () {
      var src = F.src, busy = F.busy, lv = F.climb.level, s = C.STEPS[lv]; if (!src && !S.run) F.climb.enter(day(), F.pin), lv = F.climb.level, s = C.STEPS[lv];
      $("songT").textContent = busy ? busy.name : src ? src.name : t("playAnyT"); $("tip").textContent = busy ? "" : (src ? (src.live ? t("playLiveTip") : F.about(src)) + " " : t("playAnyTip") + " ") + (src ? t(F.pin === undefined ? "playFrom" : "playPinned", { n: lv + 1, step: F.stepName(s) }) : "");
      $("ways").hidden = !!src || !!busy; $("wayTab").hidden = !D.canTab(); $("wayRoom").hidden = !D.canRoom(); $("start").hidden = !src; $("stage").dataset.song = src ? "yes" : "no"; $("how").hidden = $("other").hidden = !src; $("mode").hidden = $("pace").hidden = !!src && !!src.live; $("fix").hidden = !(src && src.ear); F.count();
      var row = $("heard"); row.replaceChildren(); row.hidden = !!src || !!busy || !kept.heard.length; if (!row.hidden) { row.append(A.html("span", "label", t("playHeard"))); kept.heard.forEach(function (k) { var b = A.html("button", "act", F.nameOf(k)); b.type = "button"; b.onclick = function () { F.close(); ready(F.heard(k)); }; row.append(b); }); }
      var box = $("partBox"), sel = $("part"), smf = src && src.smf; box.hidden = !(smf && smf.tracks.length > 1); if (!box.hidden) { sel.replaceChildren(); smf.tracks.forEach(function (tr, i) { var o = A.html("option", "", (tr.drums ? t("playFileDrums") : tr.name || t("playFileTrack", { n: i + 1 })) + " (" + tr.notes.length + ")"); o.value = i; sel.append(o); }); sel.value = src.part; }
    };
    F.partTo = function (i) { var src = F.src; return F.midi({ smf: src.smf, name: src.name }, i); };

    /* ───────── After a take ───────── */
    F.done = function () { var run = F.runs[F.now]; if (S.song.loop) return; if (F.now) tally(F.now - 1); if (run) tally(F.now, true); kept.climb = F.climb.save(day()); A.keep(); };
    F.story = function () { if (S.song.loop || F.pin !== undefined) return ""; var a = F.from, b = F.climb.level; return b > a ? t("playClimbed", { a: F.stepName(C.STEPS[a]), b: F.stepName(C.STEPS[b]) }) : t("playStayed", { a: F.stepName(C.STEPS[b]) }); };
    F.again = function () { A.choose(F.song(F.src)); return A.start(); };
    return F;
  }

  global.PLAY_FOLLOW = { make: make };
})(typeof window !== "undefined" ? window : globalThis);
