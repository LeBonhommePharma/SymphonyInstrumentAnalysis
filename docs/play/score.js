/**
 * The lessons, the judge and the reading of a take. No browser in here, so
 * scripts/play_selftest.js runs all of it.
 *
 * Time is in beats. A key is its place on the MPK, 0 to 24 from the left, and
 * a pad is 0 to 3 (the front row). Octave buttons never change a lesson.
 */
(function (global) {
  "use strict";

  var KEYS = 25, LOW = 48; // key 0 sounds C3 unless a song says otherwise
  var STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  /* ───────── Writing a tune ─────────
     "E4*1^3" is E4 for one beat with finger 3, "A3+C4+E4*4^135" a chord,
     "R*2" a rest, "K S H O" the four pads, "|" a bar line. Every bar must add
     up, so a slip of the pen fails the self-test instead of teaching a wrong tune. */
  var PAD = { K: 0, S: 1, H: 2, O: 3 };
  function write(text, beats) {
    var notes = [], t = 0, bar = 0;
    text.trim().split(/\s+/).forEach(function (w) {
      if (w === "|") {
        if (Math.abs(t - bar - beats) > 1e-9) throw new Error("bar " + (bar / beats + 1) + " holds " + (t - bar) + " beats, not " + beats + ": " + text);
        bar = t; return;
      }
      var m = /^([A-GRKSHO0-9#+]+)\*([\d.]+)(?:\^(\d+))?$/.exec(w);
      if (!m) throw new Error("cannot read " + w);
      var d = +m[2], parts = m[1].split("+");
      parts.forEach(function (p, i) {
        if (p === "R") return;
        if (p in PAD) { notes.push({ t: t, d: d, p: PAD[p] }); return; }
        var n = /^([A-G])(#?)(\d)$/.exec(p);
        if (!n) throw new Error("cannot read " + p);
        var k = STEP[n[1]] + (n[2] ? 1 : 0) + 12 * (+n[3] - 3);
        if (k < 0 || k >= KEYS) throw new Error(p + " is not on 25 keys");
        notes.push({ t: t, d: d, k: k, f: m[3] ? +m[3][i] : 0 });
      });
      t += d;
    });
    if (Math.abs(t - bar - beats) > 1e-9) throw new Error("last bar holds " + (t - bar) + " beats: " + text);
    return { notes: notes, length: t };
  }
  /** Two hands: the same clock, two lines. */
  function both(a, b) {
    return { notes: a.notes.concat(b.notes).sort(function (x, y) { return x.t - y.t; }), length: Math.max(a.length, b.length) };
  }
  function times(text, n) { return Array(n + 1).join(text + " | ").slice(0, -3); }

  /* ───────── What plays underneath ───────── */
  function groove(kind, length) {
    var out = [], b, s;
    function drum(t, p, v) { if (t < length) out.push({ t: t, d: 0.2, p: p, v: v }); }
    function low(t, d, n, v) { if (t < length) out.push({ t: t, d: d, n: n, v: v, voice: "bass" }); }
    for (b = 0; b < length; b++) {
      if (kind === "west") {
        if (b % 4 === 0) { drum(b, 0, 0.9); drum(b + 1.75, 0, 0.6); drum(b + 2.5, 0, 0.8); low(b, 1.4, 33, 0.8); low(b + 1.75, 0.6, 36, 0.7); low(b + 2.5, 1.2, 38, 0.7); }
        if (b % 2 === 1) drum(b, 1, 0.75);
        drum(b, 2, 0.35); drum(b + 0.5, 2, 0.25);
      } else if (kind === "psy") {
        drum(b, 0, 0.95); drum(b + 0.5, 3, 0.4);
        for (s = 1; s < 4; s++) low(b + s / 4, 0.18, b % 16 > 14 && s === 3 ? 29 : 28, 0.8);
      } else if (kind === "slow") {
        if (b % 4 === 0) drum(b, 0, 0.8);
        if (b % 4 === 2) drum(b, 1, 0.6);
        drum(b, 2, 0.25); drum(b + 0.5, 2, 0.18);
      }
    }
    return out;
  }

  /* ───────── The way in ─────────
     Every melody here is out of copyright or was written for this page.
     Au clair de la lune and Frère Jacques: traditional, 18th century.
     Ode to Joy: Beethoven, 1824. In the Hall of the Mountain King: Grieg, 1875.
     The West Coast line, the prog psy riff and the pad grooves: this page. */
  var KING = "A3*.5^1 B3*.5^2 C4*.5^3 D4*.5^4 E4*.5^5 C4*.5^3 E4*1^5 | D#4*.5^4 B3*.5^2 D#4*1^4 D4*.5^4 A#3*.5^1 D4*1^4 | A3*.5^1 B3*.5^2 C4*.5^1 D4*.5^2 E4*.5^3 C4*.5^1 E4*.5^3 A4*.5^5 | G4*.5^4 E4*.5^2 C4*.5^1 E4*.5^2 G4*2^4";
  var ODE = "E4*1^3 E4*1^3 F4*1^4 G4*1^5 | G4*1^5 F4*1^4 E4*1^3 D4*1^2 | C4*1^1 C4*1^1 D4*1^2 E4*1^3 | ";
  var LUNE = "C4*1^1 C4*1^1 C4*1^1 D4*1^2 | E4*2^3 D4*2^2 | C4*1^1 E4*1^3 D4*1^2 D4*1^2 | C4*4^1";
  var SOURCE = [
    { id: "five", part: "keys", bpm: 72, voice: "ep",
      keys: "C4*1^1 D4*1^2 E4*1^3 F4*1^4 | G4*2^5 R*2 | G4*1^5 F4*1^4 E4*1^3 D4*1^2 | C4*2^1 R*2 | C4*1^1 E4*1^3 D4*1^2 F4*1^4 | E4*1^3 G4*1^5 C4*2^1" },
    { id: "lune", part: "keys", bpm: 84, voice: "ep",
      keys: LUNE + " | " + LUNE },
    { id: "ode", part: "keys", bpm: 96, voice: "ep",
      keys: ODE + "E4*1.5^3 D4*.5^2 D4*2^2 | " + ODE + "D4*1.5^2 C4*.5^1 C4*2^1 | " +
        "D4*1^2 D4*1^2 E4*1^3 C4*1^1 | D4*1^2 E4*.5^3 F4*.5^4 E4*1^3 C4*1^1 | D4*1^2 E4*.5^3 F4*.5^4 E4*1^3 D4*1^2 | C4*1^1 D4*1^2 G3*2^1 | " +
        ODE + "D4*1.5^2 C4*.5^1 C4*2^1" },
    { id: "jacques", part: "keys", bpm: 100, voice: "ep",
      keys: times("C4*1^1 D4*1^2 E4*1^3 C4*1^1", 2) + " | " + times("E4*1^3 F4*1^4 G4*2^5", 2) + " | " +
        times("G4*.5^4 A4*.5^5 G4*.5^4 F4*.5^3 E4*1^2 C4*1^1", 2) + " | " + times("C4*1^4 G3*1^1 C4*2^4", 2) },
    { id: "floor", part: "pads", bpm: 120, voice: "ep",
      pads: times("K*1 K*1 K*1 K*1", 2) + " | " + times("K*.5 H*.5 K*.5 H*.5 K*.5 H*.5 K*.5 H*.5", 2) + " | " + times("K*.5 H*.5 K+S*.5 H*.5 K*.5 H*.5 K+S*.5 H*.5", 4) },
    { id: "boom", part: "pads", bpm: 94, voice: "ep",
      pads: times("K*1 S*1 K*1 S*1", 2) + " | " + times("K*1 S*1 R*.5 K*.5 S*1", 2) + " | " + times("K+H*.5 H*.5 S+H*.5 H*.5 H*.5 K+H*.5 S+H*.5 H*.5", 4) },
    { id: "chords", part: "harmony", bpm: 84, voice: "ep", under: "slow",
      keys: times("A3+C4+E4*4^135 | A3+C4+F4*4^125 | G3+C4+E4*4^135 | G3+B3+D4*4^135", 2) + " | " +
        "A3+C4+E4*2^135 A3+C4+E4*2^135 | A3+C4+F4*2^125 A3+C4+F4*2^125 | G3+C4+E4*2^135 G3+C4+E4*2^135 | G3+B3+D4*2^135 G3+B3+D4*2^135" },
    { id: "west", part: "yours", bpm: 94, voice: "whine", under: "west",
      keys: times("A4*1.5^5 G4*.5^4 E4*1^2 R*1 | G4*.5^4 E4*.5^2 D4*1^1 E4*2^2 | A4*1.5^5 G4*.5^4 E4*1^2 D4*1^1 | C4*.5^3 D4*.5^4 C4*1^3 A3*2^1", 2) },
    { id: "psy", part: "yours", bpm: 138, voice: "acid", under: "psy",
      keys: times("E4*.5^1 R*.5 E4*.5^1 F4*.5^2 E4*.5^1 R*.5 B4*1^5 | E4*.5^1 R*.5 E4*.5^1 F4*.5^2 G4*1^3 F4*1^2 | E4*.5^1 R*.5 E4*.5^1 F4*.5^2 E4*.5^1 R*.5 B4*1^5 | A4*1^4 G4*1^3 F4*1^2 E4*1^1", 2) },
    { id: "hands", part: "yours", bpm: 84, voice: "ep",
      pads: times("K*1 S*1 K*1 S*1", 8),
      keys: times("A3*4^1 | C4*4^2 | D4*2^3 C4*2^2 | A3*4^1", 1) + " | A3*2^1 C4*2^2 | D4*1^3 E4*1^4 D4*2^3 | C4*2^2 D4*2^3 | A3*4^1" },
    { id: "king", part: "boss", bpm: 126, voice: "ep",
      keys: KING + " | " + KING }
  ];

  function build(s) {
    var beats = s.beats || 4;
    var k = s.keys ? write(s.keys, beats) : { notes: [], length: 0 };
    var p = s.pads ? write(s.pads, beats) : { notes: [], length: 0 };
    var m = both(k, p);
    return finish({ id: s.id, part: s.part, bpm: s.bpm, beats: beats, voice: s.voice, low: LOW, notes: m.notes, length: m.length, auto: s.under ? groove(s.under, m.length) : [] });
  }
  /** Numbering, the pads flag and the hand: which lane needs what. */
  function finish(song) {
    song.notes.sort(function (a, b) { return a.t - b.t || lane(a) - lane(b); });
    song.notes.forEach(function (n, i) { n.i = i; });
    song.hasKeys = song.notes.some(function (n) { return n.k !== undefined; });
    song.hasPads = song.notes.some(function (n) { return n.p !== undefined; });
    song.bars = Math.max(1, Math.ceil(song.length / song.beats - 1e-9));
    return song;
  }
  function lane(n) { return n.k !== undefined ? n.k : 100 + n.p; } // one number per place a finger can land
  var SONGS = SOURCE.map(build);

  /** Bars a to b (from 0, b not included), n times over. */
  function section(song, a, b, n) {
    var from = a * song.beats, len = (b - a) * song.beats, out = [], auto = [], i;
    for (i = 0; i < n; i++) {
      [[song.notes, out], [song.auto, auto]].forEach(function (pair) {
        pair[0].forEach(function (x) {
          if (x.t < from - 1e-9 || x.t >= from + len - 1e-9) return;
          var y = {}; for (var key in x) y[key] = x[key];
          y.t = x.t - from + i * len; pair[1].push(y);
        });
      });
    }
    return finish({ id: song.id, part: song.part, follow: song.follow, loop: [a, b], bpm: song.bpm, beats: song.beats, voice: song.voice, low: song.low, title: song.title, notes: out, auto: auto, length: len * n });
  }

  /* ───────── The judge ───────── */
  var CLOSE = 0.05, WIDE = 0.16; // seconds: "on it", and the widest a hit may stray

  function Take(song, mode, speed, lag) {
    this.song = song; this.mode = mode; this.speed = speed; this.lag = lag || 0; // lag: seconds the setup adds to every hit
    this.spb = 60 / (song.bpm * speed);
    this.notes = []; this.groups = []; this.lay(0);
    this.at = 0; this.slips = []; this.points = 0; this.streak = 0; this.best = 0; this.next = 0;
  }
  /** Read the song's notes again: the first `keep` stand as they were judged, the rest are new. */
  Take.prototype.lay = function (keep) {
    var last = {}, self = this, was = this.groups;
    this.notes = this.notes.slice(0, keep).concat(this.song.notes.slice(keep).map(function (n) { return { i: n.i, t: n.t, d: n.d, lane: lane(n), state: "", err: null }; }));
    // A window never reaches half way to the next note on the same key, so one hit has one meaning at any tempo.
    this.notes.forEach(function (n) {
      n.w = WIDE; var b = last[n.lane];
      if (b) { var gap = 0.45 * (n.t - b.t) * self.spb; b.w = Math.min(b.w, gap); n.w = Math.min(n.w, gap); }
      last[n.lane] = n;
    });
    this.groups = []; // notes that start together, for the mode that waits
    this.notes.forEach(function (n) {
      var g = self.groups[self.groups.length - 1];
      if (g && Math.abs(g.t - n.t) < 1e-6) g.notes.push(n); else { var old = was[self.groups.length]; self.groups.push({ t: n.t, notes: [n], clean: old && old.t === n.t ? old.clean : true }); }
    });
  };
  /** New notes from beat `from` on, in the song and in the take that is playing it. */
  function relay(song, take, from, list) {
    var keep = song.notes.filter(function (n) { return n.t < from - 1e-6; }); list = list.filter(function (n) { return n.t >= from - 1e-6; }).sort(function (a, b) { return a.t - b.t || lane(a) - lane(b); });
    song.notes = keep.concat(list); song.notes.forEach(function (n, i) { n.i = i; }); if (take) take.lay(keep.length); return song;
  }
  /** Keep only the notes a take can stand by, in the song and in the take. ok(note of the take): stays. */
  function only(song, take, ok) {
    var stay = take.notes.map(ok), on = function (n, i) { return stay[i]; }; song.notes = song.notes.filter(on); take.notes = take.notes.filter(on);
    song.notes.forEach(function (n, i) { n.i = take.notes[i].i = i; }); take.lay(take.notes.length); take.next = take.notes.length; take.at = take.groups.length; return song;
  }
  /** Stop a take on beat `pos`: what was judged stays, a chord half found too, and nothing is missed that was not yet due. */
  function cut(song, take, pos) {
    only(song, take, function (n) { return n.state; }); var z = take.notes[take.notes.length - 1];
    song.length = Math.max(1, Math.ceil(Math.max(pos, z ? z.t + 1e-3 : 0) / song.beats)) * song.beats; song.bars = song.length / song.beats; return song;
  }
  Take.prototype.multiplier = function () { return 1 + Math.min(3, Math.floor(this.streak / 10)); };
  Take.prototype.good = function (grade) {
    this.points += (grade === "close" ? 100 : 60) * this.multiplier(); // ten in a row pay double from the eleventh
    this.streak++; this.best = Math.max(this.best, this.streak);
  };
  Take.prototype.slip = function (played, wanted, beat) {
    var s = { t: beat, played: played, wanted: wanted }; this.slips.push(s); this.streak = 0; return s;
  };
  /** A hit on a lane at a beat. Returns {ok, note, grade, err} or {ok:false, slip}. */
  Take.prototype.hit = function (ln, beat) {
    if (this.mode === "wait") return this.hitWaiting(ln, beat);
    beat -= this.lag / this.spb;
    var self = this, best = null, near = null;
    this.notes.forEach(function (n) {
      if (n.state) return;
      var off = Math.abs(beat - n.t) * self.spb;
      if (n.lane === ln && off <= n.w && (!best || off < Math.abs(beat - best.t) * self.spb)) best = n;
      if ((n.lane < 100) === (ln < 100) && off <= WIDE && (!near || off < Math.abs(beat - near.t) * self.spb)) near = n;
    });
    if (best) {
      best.state = "hit"; best.err = (beat - best.t) * this.spb;
      var grade = Math.abs(best.err) <= CLOSE ? "close" : best.err < 0 ? "early" : "late";
      this.good(grade);
      return { ok: true, note: best, grade: grade, err: best.err };
    }
    return { ok: false, slip: this.slip(ln, near ? near.lane : null, beat) };
  };
  Take.prototype.hitWaiting = function (ln, beat) {
    var g = this.groups[this.at], n = g && g.notes.filter(function (x) { return !x.state && x.lane === ln; })[0];
    if (n) {
      n.state = "hit"; this.good(g.clean ? "close" : "late");
      if (g.notes.every(function (x) { return x.state; })) this.at++;
      return { ok: true, note: n, grade: "found", err: null };
    }
    if (!g) return { ok: false, slip: null };
    if (g.notes.some(function (x) { return x.state && x.lane === ln; })) return { ok: false, slip: null }; // the same key again is no mistake
    g.clean = false;
    var open = g.notes.filter(function (x) { return !x.state && (x.lane < 100) === (ln < 100); })[0];
    return { ok: false, slip: this.slip(ln, open ? open.lane : null, g.t) };
  };
  /** Time has reached this beat: what went by unplayed is missed. */
  Take.prototype.pass = function (beat) {
    var gone = [];
    if (this.mode === "wait") return gone;
    beat -= this.lag / this.spb;
    while (this.next < this.notes.length && (beat - this.notes[this.next].t) * this.spb > WIDE) {
      var n = this.notes[this.next++];
      if (!n.state) { n.state = "missed"; this.streak = 0; gone.push(n); }
    }
    return gone;
  };
  Object.defineProperty(Take.prototype, "over", { get: function () {
    return this.mode === "wait" ? this.at >= this.groups.length : this.notes.every(function (n) { return n.state; });
  } });
  /** Two wrong keys in a row that are the right note an octave away: the OCT buttons moved, not the player. */
  Take.prototype.octaveOff = function () {
    var s = this.slips.slice(-2);
    if (s.length < 2 || s.some(function (x) { return x.wanted === null || x.wanted >= 100 || x.played >= 100; })) return 0;
    var d = s.map(function (x) { return x.played - x.wanted; });
    return d[0] === d[1] && Math.abs(d[0]) === 12 ? d[0] : 0;
  };

  /* ───────── Reading a take ─────────
     Timing entropy: cut the window into 20 ms slots, count where the hits fell,
     and ask how many bits it takes to say which slot. Hits thrown at random fill
     all sixteen slots, 4 bits. A machine uses one, 0 bits. The count is biased
     low on a short take, so the Miller-Madow term (K - 1) / 2n ln 2 goes back in. */
  var SLOT = 0.02, SLOTS = Math.round(2 * WIDE / SLOT);
  /** Counts per slot, the grid moved right by `shift` seconds. The default puts a slot's middle on the beat, for drawing. */
  function slots(errs, shift) {
    if (shift === undefined) shift = SLOT / 2;
    var h = Array(SLOTS + 1).fill(0);
    errs.forEach(function (e) { h[Math.min(SLOTS, Math.max(0, Math.floor((e + WIDE + shift) / SLOT + 1e-9)))]++; });
    return h;
  }
  function bits(h) {
    var n = h.reduce(function (a, b) { return a + b; }, 0); if (!n) return null;
    var K = 0, H = 0;
    h.forEach(function (c) { if (c) { K++; H -= c / n * Math.log2(c / n); } });
    return Math.min(Math.log2(SLOTS), H + (K - 1) / (2 * n * Math.LN2));
  }
  /** Where the grid starts is a choice, and a hand that lands on an edge would pay for it: take the mean over ten grids. */
  function entropy(errs) {
    var sum = 0; for (var i = 0; i < 10; i++) sum += bits(slots(errs, (i + 0.5) / 10 * SLOT));
    return errs.length ? sum / 10 : null;
  }
  function reading(take) {
    var notes = take.notes, hit = notes.filter(function (n) { return n.state === "hit"; }), r = { mode: take.mode, speed: take.speed, notes: notes.length, hit: hit.length };
    r.missed = notes.filter(function (n) { return n.state === "missed"; }).length;
    r.slips = take.slips.length; r.points = take.points; r.best = take.best;
    if (take.mode === "wait") {
      r.right = take.groups.length ? take.groups.filter(function (g) { return g.clean; }).length / take.groups.length : 0;
    } else {
      r.right = notes.length ? hit.length / notes.length : 0;
      var e = hit.map(function (n) { return n.err; });
      if (e.length) r.mean = e.reduce(function (a, b) { return a + b; }, 0) / e.length;
      if (e.length > 1) r.spread = Math.sqrt(e.reduce(function (a, b) { return a + (b - r.mean) * (b - r.mean); }, 0) / (e.length - 1));
      if (e.length > 7) { r.slots = slots(e); r.bits = entropy(e); }
    }
    var mix = {};
    take.slips.forEach(function (s) { if (s.wanted === null || s.wanted === s.played) return; var k = s.wanted + ">" + s.played; mix[k] = (mix[k] || 0) + 1; });
    r.mix = Object.keys(mix).map(function (k) { var p = k.split(">"); return { wanted: +p[0], played: +p[1], n: mix[k] }; }).sort(function (a, b) { return b.n - a.n; });
    r.worst = worst(take);
    return r;
  }
  /** The two bars that cost the most, or null when nothing did. */
  function worst(take) {
    var song = take.song, cost = Array(song.bars).fill(0);
    function bar(t) { return Math.min(song.bars - 1, Math.max(0, Math.floor(t / song.beats + 1e-6))); }
    take.notes.forEach(function (n) { if (n.state === "missed") cost[bar(n.t)] += 1; else if (n.err !== null) cost[bar(n.t)] += 0.3 * Math.abs(n.err) / WIDE; });
    take.slips.forEach(function (s) { cost[bar(s.t)] += 0.7; });
    if (!take.slips.length && !take.notes.some(function (n) { return n.state === "missed"; })) return null;
    var at = 0, top = -1, w = Math.min(2, song.bars);
    var has = {}; take.notes.forEach(function (n) { has[bar(n.t)] = true; });
    for (var i = 0; i + w <= song.bars; i++) { if (!has[i] && !(w > 1 && has[i + 1])) continue; var c = cost[i] + (w > 1 ? cost[i + 1] : 0); if (c > top + 1e-9) { top = c; at = i; } }
    return top < 0 ? null : [at, at + w]; // bars with nothing to play are nothing to practise
  }

  /* ───────── Any MIDI file ───────── */
  /** why: the line of words.js that says it to the person. */
  function bad(why, text) { var e = new Error(text); e.why = why; return e; }
  function parseSmf(bytes) {
    var at = 0;
    function u8() { if (at >= bytes.length) throw bad("playSmfShort", "the file stops early"); return bytes[at++]; }
    function u32() { return ((u8() << 24) | (u8() << 16) | (u8() << 8) | u8()) >>> 0; }
    function u16() { return (u8() << 8) | u8(); }
    function vlq() { var v = 0, b; do { b = u8(); v = v * 128 + (b & 127); } while (b & 128); return v; }
    function tag() { return String.fromCharCode(u8(), u8(), u8(), u8()); }
    if (tag() !== "MThd") throw bad("playSmfNot", "not a MIDI file");
    var len = u32(), start = at; u16(); var count = u16(), div = u16(); at = start + len;
    if (div & 0x8000 || !div) throw bad("playSmfFilm", "this file counts in film frames, not beats");
    var bpm = null, beats = null, tracks = [];
    for (var k = 0; k < count && at < bytes.length; k++) {
      var id = tag(), size = u32(), end = Math.min(bytes.length, at + size);
      if (id !== "MTrk") { at = end; k--; continue; }
      var t = 0, run = 0, open = {}, byCh = {}, name = "";
      while (at < end) {
        t += vlq(); var s = u8();
        if (s < 0x80) { at--; s = run; } else if (s < 0xf0) run = s;
        if (s === 0xff) {
          var type = u8(), n = vlq(), body = bytes.slice(at, at + n); at += n;
          if (type === 0x51 && bpm === null) bpm = 6e7 / ((body[0] << 16) | (body[1] << 8) | body[2]);
          if (type === 0x58 && beats === null) beats = body[0] * 4 / Math.pow(2, body[1]);
          if (type === 0x03 && !name) name = String.fromCharCode.apply(null, Array.prototype.slice.call(body, 0, 60));
          if (type === 0x2f) break;
          continue;
        }
        if (s === 0xf0 || s === 0xf7) { n = vlq(); at += n; continue; } // read the length first: reading it moves the place too
        var hi = s & 0xf0, ch = s & 15; if (hi < 0x80) throw bad("playSmfBad", "this file is damaged");
        var a = u8(), b = hi === 0xc0 || hi === 0xd0 ? 0 : u8(), key = ch + ":" + a;
        if (hi === 0x90 && b) { var x = { t: t / div, d: 0.25, n: a, v: b / 127 }; (byCh[ch] = byCh[ch] || []).push(x); (open[key] = open[key] || []).push(x); }
        else if ((hi === 0x80 || hi === 0x90) && open[key] && open[key].length) { var y = open[key].shift(); y.d = Math.max(0.05, t / div - y.t); }
      }
      at = end;
      Object.keys(byCh).forEach(function (c) { tracks.push({ name: name.trim(), ch: +c, drums: +c === 9, notes: byCh[c] }); });
    }
    if (!tracks.length) throw bad("playSmfEmpty", "no notes in this file");
    return { bpm: bpm || 120, beats: beats && beats >= 1 && beats <= 12 ? beats : 4, tracks: tracks };
  }
  /** The part a hand would want: the highest melodic line that has enough notes to be one. */
  function bestTrack(smf) {
    var pick = 0, top = -1;
    smf.tracks.forEach(function (tr, i) {
      var mean = tr.notes.reduce(function (a, n) { return a + n.n; }, 0) / tr.notes.length;
      var score = (tr.drums ? 0 : mean) * Math.min(1, tr.notes.length / 8); if (score > top) { top = score; pick = i; }
    });
    return pick;
  }
  var DRUM = { 35: 0, 36: 0, 41: 0, 43: 0, 37: 1, 38: 1, 39: 1, 40: 1, 42: 2, 44: 2, 46: 3, 49: 3, 51: 3, 57: 3 };
  /** One track under the hands on 25 keys, the rest underneath. Out of reach folds in by octaves, and is counted.
      whole: the song runs from the first note of any part to the last, and the picked part is underneath too, as the file has it. */
  function fromSmf(smf, index, title, whole) {
    var tr = smf.tracks[index], low = LOW, most = -1, folded = 0, seen = {}, notes = [], auto = [];
    if (!tr.drums) for (var c = 0; c <= 96; c += 12) {
      var inside = tr.notes.filter(function (n) { return n.n >= c && n.n < c + KEYS; }).length;
      if (inside > most || (inside === most && Math.abs(c - LOW) < Math.abs(low - LOW))) { most = inside; low = c; }
    }
    var all = whole ? smf.tracks : [tr], first = Infinity, last = 0; all.forEach(function (o) { o.notes.forEach(function (n) { first = Math.min(first, n.t); last = Math.max(last, n.t + n.d); }); });
    var lead = Math.floor(first / smf.beats) * smf.beats; // skip the empty bars in front
    tr.notes.forEach(function (n) {
      var x = { t: n.t - lead, d: n.d };
      if (tr.drums) x.p = n.n in DRUM ? DRUM[n.n] : 3;
      else { var k = n.n - low; if (k < 0 || k >= KEYS) folded++; while (k < 0) k += 12; while (k >= KEYS) k -= 12; x.k = k; x.f = 0; }
      var key = Math.round(x.t * 960) + ":" + lane(x); if (seen[key]) return; seen[key] = 1; notes.push(x);
    });
    smf.tracks.forEach(function (o, i) {
      var mine = i === index; if (mine && !whole) return;
      o.notes.forEach(function (n) {
        if (n.t < lead - 1e-9) return;
        if (o.drums) auto.push({ t: n.t - lead, d: n.d, p: n.n in DRUM ? DRUM[n.n] : 3, v: mine ? 0.5 : n.v * 0.8 });
        else auto.push({ t: n.t - lead, d: n.d, n: n.n, v: mine ? 0.5 : n.v * 0.6, voice: n.n < 48 && !mine ? "bass" : "ep" });
      });
    });
    auto.sort(function (a, b) { return a.t - b.t; });
    var length = last - lead;
    var song = finish({ id: "file", part: "file", title: title, bpm: smf.bpm, beats: smf.beats, voice: "ep", low: low, notes: notes, auto: auto, length: Math.ceil(length / smf.beats - 1e-6) * smf.beats });
    song.folded = folded;
    return song;
  }

  var api = { KEYS: KEYS, LOW: LOW, SONGS: SONGS, write: write, lane: lane, section: section, finish: finish, relay: relay, only: only, cut: cut, Take: Take, reading: reading, entropy: entropy, slots: slots, SLOTS: SLOTS, SLOT: SLOT, WIDE: WIDE, CLOSE: CLOSE, parseSmf: parseSmf, bestTrack: bestTrack, fromSmf: fromSmf };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.PLAY_SCORE = api;
})(typeof window !== "undefined" ? window : globalThis);
