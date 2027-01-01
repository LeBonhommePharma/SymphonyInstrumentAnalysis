/**
 * One song, ten steps: from tapping its beat to playing its chords with both hands.
 *
 * This file turns a chord chart into notes for 25 keys and 4 pads, one way per
 * step, and decides which step comes next. No browser in here:
 * scripts/play_selftest.js runs all of it.
 *
 * A song is cut in phrases of four bars. A step that went well makes room for
 * the next one. Every third phrase an old step comes back: the one the page is
 * least sure you still have, which is the one whose outcome carries the most
 * bits. A step you keep getting right comes back half as often each time.
 */
(function (global) {
  "use strict";

  var KEYS = 25, PHRASE = 4, MID = 12; // key 12 is the middle C of an MPK mini
  var STEPS = ["beat", "root", "drum", "bass", "two", "three", "comp", "broken", "hands", "line"];

  /* ───────── Shapes ───────── */
  function pc(c) { return c % 12; }
  function third(c) { return c < 12 ? 4 : 3; }
  /** The one place a chord's first note lives: as near the middle C as it can be, so the hand hardly moves. */
  function rootKey(c) { var r = pc(c); return r >= 6 ? r : r + 12; }
  /** The one shape a chord has here: the turn of its three notes that sits closest to the middle C. Fingers 1 3 5, or 1 2 5 when the gap is on top. */
  function shape(c) {
    var t = [pc(c), pc(c) + third(c), pc(c) + 7], best = null;
    for (var turn = 0; turn < 3; turn++) for (var o = -12; o <= 12; o += 12) {
      var k = t.map(function (x, i) { return x + o + (i < turn ? 12 : 0); }).sort(function (a, b) { return a - b; }); if (k[0] < 0 || k[2] >= KEYS) continue;
      var off = Math.abs((k[0] + k[1] + k[2]) / 3 - MID - 2) + 0.01 * turn; if (!best || off < best.off) best = { off: off, keys: k, turn: turn };
    }
    return { keys: best.keys, fingers: best.turn === 1 ? [1, 2, 5] : [1, 3, 5] };
  }
  var DEGREES = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10]];
  /** The seven keys of a song's key that fit, as places on the keyboard. */
  function scale(key) { var d = DEGREES[key < 12 ? 0 : 1], out = []; for (var k = 0; k < KEYS; k++) if (d.indexOf(((k - key) % 12 + 12) % 12) >= 0) out.push(k); return out; }

  /* ───────── One bar of one step ─────────
     bar: { n: number of the bar, chords: [{at, d, c}], next: chord the next bar starts on }
     song: { beats, spb (seconds a beat), key, rhythm (how hard it leans on each half beat) } */
  function play(step, bar, song) {
    var M = song.beats, out = [], real = bar.chords.filter(function (x) { return x.c < 24; });
    function pad(t, p) { out.push({ t: t, d: 0.25, p: p }); }
    function key(t, d, k, f) { out.push({ t: t, d: d, k: k, f: f || 0 }); }
    function drums(hat) { for (var b = 0; b < M; b++) { pad(b, M === 4 ? b % 2 : b ? 1 : 0); if (hat) pad(b, 2); } }
    if (step === "drum") { drums(); return out; }
    if (step === "beat" || !real.length) { for (var b = 0; b < M; b++) pad(b, 0); return out; } // no chord to play there: the beat always fits
    var half = song.spb >= 0.44; // half beats only where a learner has a quarter of a second or so for each
    if (step === "hands") drums();
    real.forEach(function (x, i) {
      var r = rootKey(x.c), s = shape(x.c), t, j;
      switch (step) {
        case "root": key(x.at, x.d, r, 1); break;
        case "bass": (x.d === 3 ? [[0, 1, 0], [1, 1, 1], [2, 1, 1]] : [[0, x.d / 2, 0], [x.d / 2, x.d / 2, 1]]).forEach(function (q) { key(x.at + q[0], q[1], q[2] ? r + 7 : r, q[2] ? 5 : 1); }); break;
        case "two": key(x.at, x.d, r, 1); key(x.at, x.d, r + third(x.c), 3); break;
        case "three": case "hands": s.keys.forEach(function (k, j) { key(x.at, x.d, k, s.fingers[j]); }); break;
        case "comp": {
          var hits = lean(song.rhythm, M, half).filter(function (h) { return h >= x.at && h < x.at + x.d; }); if (hits[0] !== x.at) hits.unshift(x.at);
          hits.forEach(function (h, j) { var end = j + 1 < hits.length ? hits[j + 1] : x.at + x.d; s.keys.forEach(function (k, q) { key(h, Math.min(1, end - h), k, s.fingers[q]); }); }); break;
        }
        case "broken": { var w = half ? 0.5 : 1, turn = [0, 1, 2, 1]; for (t = 0, j = 0; t < x.d - 1e-9; t += w, j++) { var q = M === 3 ? [0, 1, 2, 1, 2, 1][j % 6] : turn[j % 4]; key(x.at + t, w, s.keys[q], s.fingers[q]); } break; }
        case "line": line(x, i + 1 < real.length ? real[i + 1].c : bar.next, bar.n + i, song, key); break;
      }
    });
    return out;
  }
  /** The song's own rhythm, thinned to what two seconds of practice can hold: the strongest half beats, the first beat always in. */
  function lean(rhythm, M, half) {
    var all = []; for (var i = 1; i < 2 * M; i++) if (half || i % 2 === 0) all.push({ at: i / 2, v: (rhythm && rhythm[i]) || 0 });
    all.sort(function (a, b) { return b.v - a.v || a.at - b.at; }); var mean = all.reduce(function (s, x) { return s + x.v; }, 0) / all.length;
    return [0].concat(all.slice(0, M - 1).filter(function (x) { return x.v >= mean; }).map(function (x) { return x.at; })).sort(function (a, b) { return a - b; });
  }
  /** A small tune of its own over the chords: a note of the chord on the first beat, then steps of the scale towards the next chord's note. */
  function line(x, next, n, song, key) {
    var s = scale(song.key); function tones(c) { return [0, third(c), 7].map(function (d) { return (pc(c) + d) % 12; }); }
    function goal(c, n) { var want = 14 + [0, 4, 7, 3][n % 4], best = -1; for (var k = MID - 1; k < KEYS; k++) if (tones(c).indexOf(k % 12) >= 0 && (best < 0 || Math.abs(k - want) < Math.abs(best - want))) best = k; return best; }
    var from = goal(x.c, n), to = goal(next === undefined || next > 23 ? x.c : next, n + 1), at = from;
    for (var t = 0; t < x.d; t++) {
      key(x.at + t, 1, at, 0); var left = x.d - t - 1; if (!left) break;
      var road = s.filter(function (k) { return to > at ? k > at && k < to : k < at && k > to; }); if (to < at) road.reverse();
      if (road.length >= left) at = road[Math.floor(road.length / (left + 1))]; // still far: a bigger step
      else { var near = s.filter(function (k) { return k !== at && k >= MID - 1; }).sort(function (a, b) { return Math.abs(a - at) - Math.abs(b - at) || (to >= at ? b - a : a - b); }); at = near[0]; }
    }
  }

  /* ───────── What you have, and what comes next ───────── */
  function fresh() { return { right: 0, all: 0, seen: -1, hold: 3 }; } // notes right and played, when it was last played, phrases it keeps
  /** saved: what an earlier visit left, or nothing. */
  function Climb(saved) { saved = saved || {}; this.clock = saved.clock || 0; this.day = saved.day || 0; this.know = {}; var me = this; STEPS.forEach(function (s) { var k = saved.know && saved.know[s]; me.know[s] = k ? { right: k.right, all: k.all, seen: k.seen, hold: k.hold } : fresh(); }); this.level = 0; this.since = 0; this.pin = false; this.steps = null; }
  Climb.prototype.save = function (day) { return { clock: this.clock, day: day === undefined ? this.day : day, know: JSON.parse(JSON.stringify(this.know)) }; };
  /** How likely the next note of this step is right, as far as the last times tell. Never 0 or 1. */
  Climb.prototype.got = function (s) { var k = this.know[s]; return (k.right + 1) / (k.all + 2); };
  /** The same, after the time that went by: it slides back to a coin toss, slower each time the step came back well. */
  Climb.prototype.still = function (s) { var k = this.know[s]; if (k.seen < 0) return 0.5; return 0.5 + (this.got(s) - 0.5) * Math.pow(2, -(this.clock - k.seen) / k.hold); };
  function bits(p) { return p <= 0 || p >= 1 ? 0 : -p * Math.log2(p) - (1 - p) * Math.log2(1 - p); }
  Climb.prototype.sure = function (s) { return this.got(s) >= 0.8; };
  /** The next step up (d 1) or down (-1) from step i that this song can teach, or i itself. */
  Climb.prototype.toward = function (i, d) { for (var k = i + d; k >= 0 && k < STEPS.length; k += d) if (this.fits(STEPS[k])) return k; return i; };
  Climb.prototype.fits = function (s) { return !this.steps || this.steps.indexOf(s) >= 0; };
  /** A new song starts at the first step you don't have yet. A step you point at stays until you let go of it. A few days away count as a few phrases. steps: the ones this song can teach, when it is not all of them. */
  Climb.prototype.enter = function (day, at, steps) {
    this.steps = steps || null;
    if (this.day && day > this.day) this.clock += Math.min(30, 2 * (day - this.day)); this.day = day; this.since = 0;
    var me = this; this.pin = at !== undefined; if (this.pin) this.level = at; else { this.level = this.toward(-1, 1); while (me.sure(STEPS[me.level]) && me.toward(me.level, 1) !== me.level) this.level = this.toward(this.level, 1); }
    return this.level;
  };
  /** The step of the next phrase: { step, back } where back says an old one returned. Calling it moves the plan on. */
  Climb.prototype.next = function () {
    var me = this, old = STEPS.slice(0, this.level).filter(function (s) { return me.know[s].seen >= 0 && me.fits(s); });
    this.since++; if (!this.pin && this.since % 3 === 0 && old.length) { var pick = old.reduce(function (a, b) { return bits(me.still(b)) > bits(me.still(a)) ? b : a; }); return { step: pick, back: true }; }
    return { step: STEPS[this.level], back: false };
  };
  /** How a phrase went: right of all its notes. Climbs, stays or goes back one. */
  Climb.prototype.mark = function (plan, right, all) {
    if (!all) return 0; var k = this.know[plan.step], w = Math.min(1, 12 / all), part = right / all; k.right = 0.6 * k.right + w * right; k.all = 0.6 * k.all + w * all;
    this.clock++; if (plan.back || k.seen >= 0) k.hold = part >= 0.85 ? Math.min(64, k.hold * (plan.back ? 2 : 1.25)) : Math.max(2, k.hold / 2); k.seen = this.clock;
    if (this.pin || plan.back || plan.step !== STEPS[this.level]) return 0;
    var d = this.sure(plan.step) ? 1 : part < 0.5 && this.got(plan.step) < 0.5 ? -1 : 0, to = d ? this.toward(this.level, d) : this.level; if (to === this.level) return 0; this.level = to; return d;
  };
  Climb.prototype.copy = function () { var c = new Climb(this.save()); c.level = this.level; c.since = this.since; c.pin = this.pin; c.steps = this.steps; return c; };
  /** The road ahead if every phrase goes well, after the one that is planned now: what the page lays out before you get there. */
  Climb.prototype.ahead = function (now, n) { var c = this.copy(), out = []; for (var i = 0; i < n; i++) { c.mark(now, 12, 12); now = c.next(); out.push(now); } return out; };

  /* ───────── A whole chart ───────── */
  /** Notes of the phrase that starts on bar `from` and ends before bar `to`, for a plan. chart: { beats, spb, key, rhythm, bars: [[{at, d, c}]] }. tune: notes of a written tune, in beats.
      plain: a note that says nothing about its step: the beat, where a bar has no chord for the step to use, and a drum part where the step is a tune. */
  function phrase(chart, from, plan, tune, to) {
    var out = [], M = chart.beats; for (var b = from; b < Math.min(chart.bars.length, from + PHRASE, to === undefined ? Infinity : to); b++) {
      var list; if (plan.step === "line" && tune) list = tune.filter(function (n) { return n.t >= b * M - 1e-6 && n.t < (b + 1) * M - 1e-6; }).map(function (n) { return { t: n.t - b * M, d: n.d, k: n.k, p: n.p, f: n.f || 0 }; });
      else { var nx = chart.bars[b + 1]; list = play(plan.step, { n: b, chords: chart.bars[b], next: nx && nx[0].c }, chart); }
      var own = plan.step === "line" && tune, bare = plan.step !== "beat" && plan.step !== "drum" && !chart.bars[b].some(function (x) { return x.c < 24; });
      list.forEach(function (n) { n.t += b * M; n.step = plan.step; n.back = !!plan.back; n.plain = own ? n.k === undefined : bare; if (n.k === undefined) delete n.k; if (n.p === undefined) delete n.p; out.push(n); });
    }
    return out;
  }

  /** What plays underneath when there is no recording: a kick and a hat, the bass, and the chord held softly. */
  function band(chart) {
    var out = [], M = chart.beats; chart.bars.forEach(function (bar, b) {
      for (var i = 0; i < M; i++) { out.push({ t: b * M + i, d: 0.2, p: M === 4 ? (i % 2 ? 1 : 0) : i ? 2 : 0, v: i % 2 ? 0.45 : 0.6 }); out.push({ t: b * M + i + 0.5, d: 0.2, p: 2, v: 0.18 }); }
      bar.forEach(function (x) { if (x.c > 23) return; var r = 36 + pc(x.c) - (pc(x.c) > 7 ? 12 : 0); out.push({ t: b * M + x.at, d: x.d * 0.9, n: r, v: 0.7, voice: "bass" }); shape(x.c).keys.forEach(function (k) { out.push({ t: b * M + x.at, d: x.d * 0.95, n: 60 + k - (k > 14 ? 12 : 0), v: 0.32, voice: "ep" }); }); });
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }
  /** The round a song goes in: the fewest bars that come back, and their chords. */
  function loop(bars) {
    var n = bars.length, best = { L: Math.min(4, n), v: 0 }; function same(a, b) { return bars[a].length === bars[b].length && bars[a].every(function (x, i) { return x.c === bars[b][i].c; }); }
    for (var L = 1; L <= Math.min(16, n >> 1); L++) { var s = 0; for (var i = L; i < n; i++) s += same(i, i - L) ? 1 : 0; var v = s / (n - L) - 0.012 * L; if (v > best.v + 1e-9) best = { L: L, v: v }; }
    var tally = {}, top = null; for (i = 0; i + best.L <= n; i += best.L) { var w = bars.slice(i, i + best.L).map(function (b) { return b.map(function (x) { return x.c; }); }), id = JSON.stringify(w); tally[id] = tally[id] || { n: 0, w: w }; tally[id].n++; if (!top || tally[id].n > top.n) top = tally[id]; }
    var out = []; (top ? top.w : []).forEach(function (b) { b.forEach(function (c) { if (c < 24 && out[out.length - 1] !== c) out.push(c); }); }); return { bars: best.L, chords: out.slice(0, 8) };
  }

  var api = { STEPS: STEPS, PHRASE: PHRASE, Climb: Climb, shape: shape, rootKey: rootKey, scale: scale, play: play, phrase: phrase, band: band, loop: loop, bits: bits };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else global.PLAY_CLIMB = api;
})(typeof window !== "undefined" ? window : globalThis);
