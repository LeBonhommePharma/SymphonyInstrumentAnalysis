/**
 * What the page hears in a song: the beat, the bar, the key and the chords.
 *
 * The same code follows a song that is playing now and reads one that is not.
 * Live, `read` simply runs again on what has been heard so far, so a later bar
 * can correct an earlier mistake. No browser in here and no library:
 * scripts/play_selftest.js runs all of it on songs whose chords are written down.
 *
 *   sound -> onsets, 100 a second   -> tempo -> beats -> bars
 *         -> partials, 11 a second  -> tuning -> twelve notes a beat -> chords -> key
 *
 * A chord is one number: 0 to 11 major on C to B, 12 to 23 minor, 24 none.
 */
(function (global) {
  "use strict";

  var FPS = 100, RATE = 11000, FAST = 1024, FINE = 4096, NONE = 24, CHORDS = 25;
  var TEMPO = { lo: 56, hi: 190, mid: 108, spread: 0.52 }; // what people tap to, in beats a minute and octaves

  /* ───────── Fourier, once per size ───────── */
  var plans = {};
  function plan(n) {
    if (plans[n]) return plans[n];
    var c = new Float64Array(n / 2), s = new Float64Array(n / 2), rev = new Uint32Array(n), w = new Float64Array(n), bits = Math.log2(n), i;
    for (i = 0; i < n / 2; i++) { c[i] = Math.cos(2 * Math.PI * i / n); s[i] = Math.sin(2 * Math.PI * i / n); }
    for (i = 0; i < n; i++) { rev[i] = (rev[i >> 1] >> 1) | (i & 1 ? 1 << (bits - 1) : 0); w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); }
    return plans[n] = { n: n, c: c, s: s, rev: rev, hann: w, re: new Float64Array(n), im: new Float64Array(n) };
  }
  /** Two real windows at once, in place: z = a + ib. Input is written through the bit-reversed order. */
  function fft(p) {
    var n = p.n, re = p.re, im = p.im;
    for (var size = 2; size <= n; size <<= 1) {
      var half = size >> 1, step = n / size;
      for (var i = 0; i < n; i += size) for (var k = 0, j = i; k < half; k++, j++) {
        var wr = p.c[k * step], wi = -p.s[k * step], xr = re[j + half], xi = im[j + half], tr = wr * xr - wi * xi, ti = wr * xi + wi * xr;
        re[j + half] = re[j] - tr; im[j + half] = im[j] - ti; re[j] += tr; im[j] += ti;
      }
    }
  }

  /** A list of numbers that grows. */
  function Pile(size) { this.a = new Float32Array(size || 4096); this.n = 0; }
  Pile.prototype.room = function (k) { if (this.n + k > this.a.length) { var b = new Float32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a.subarray(0, this.n)); this.a = b; } };
  Pile.prototype.add = function (v) { this.room(1); this.a[this.n++] = v; };

  /* ───────── The ear: takes sound in, keeps onsets and partials ───────── */
  function Ear(sr) {
    var cut = this.cut = Math.max(1, Math.floor(sr / RATE)), i; this.from = sr; this.sr = sr / cut;
    this.taps = cut > 1 ? 16 * cut + 1 : 1; this.fir = new Float64Array(this.taps); var sum = 0, m = (this.taps - 1) / 2;
    for (i = 0; i < this.taps; i++) { var x = (i - m) * 0.9 / cut; this.fir[i] = cut > 1 ? (x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * (0.54 + 0.46 * Math.cos(Math.PI * (i - m) / (m + 1))) : 1; sum += this.fir[i]; }
    for (i = 0; i < this.taps; i++) this.fir[i] /= sum;
    this.raw = new Float32Array(0); this.skip = 0; this.pcm = new Pile(1 << 16); this.gone = 0; // gone: how much of pcm has been let go
    this.env = new Pile(); this.low = new Pile(); this.lost = 0; this.fast = 0; this.frames = []; this.fine = 0; this.level = 0; this.last = null; this.before = null;
    var hz = this.sr / FAST, edges = [], cur = -1; // six bands to the octave, 30 Hz to 5 kHz
    for (var k = Math.max(1, Math.ceil(30 / hz)); k < FAST / 2 && k * hz < 5000; k++) { var b = Math.floor(6 * Math.log2(k * hz / 30)); if (b !== cur) { edges.push([k, k]); cur = b; } else edges[edges.length - 1][1] = k; }
    this.bands = edges; this.deep = edges.filter(function (e) { return e[1] * hz < 160; }).length;
  }
  Object.defineProperty(Ear.prototype, "seconds", { get: function () { return (this.gone + this.pcm.n) / this.sr; } });
  /** Sound in, one channel, any length. */
  Ear.prototype.push = function (x) {
    if (this.cut === 1) { this.pcm.room(x.length); this.pcm.a.set(x, this.pcm.n); this.pcm.n += x.length; }
    else {
      var y = new Float32Array(this.raw.length + x.length), i = this.skip, T = this.taps, f = this.fir; y.set(this.raw); y.set(x, this.raw.length);
      for (; i + T <= y.length; i += this.cut) { var s = 0; for (var j = 0; j < T; j++) s += y[i + j] * f[j]; this.pcm.add(s); }
      var keep = Math.min(i, y.length); this.raw = y.slice(keep); this.skip = i - keep;
    }
    while (this.onsets() || this.partials());
    var old = Math.min(Math.floor(this.fast * this.sr / FPS), this.fine * FINE / 4) - this.gone; // live, a song may run for hours
    if (old > 1 << 18) { this.pcm.a.copyWithin(0, old, this.pcm.n); this.pcm.n -= old; this.gone += old; }
  };
  /** Let go of what was heard before second t. lost: how many onsets are gone from the front. */
  Ear.prototype.forget = function (t) {
    var n = Math.min(Math.floor(t * FPS) - this.lost, this.env.n), k = 0; if (n < 10 * FPS) return;
    [this.env, this.low].forEach(function (p) { p.a.copyWithin(0, n, p.n); p.n -= n; }); this.lost += n;
    while (k < this.frames.length && this.frames[k].t < t) k++; this.frames.splice(0, k);
  };
  /** Two windows 10 ms apart. What rises between windows is an onset. */
  Ear.prototype.onsets = function () {
    var hop = this.sr / FPS, a = Math.round(this.fast * hop) - this.gone, b = Math.round((this.fast + 1) * hop) - this.gone; if (b + FAST > this.pcm.n) return false;
    var p = plan(FAST), x = this.pcm.a, i, k, me = this;
    for (i = 0; i < FAST; i++) { var r = p.rev[i]; p.re[r] = x[a + i] * p.hann[i]; p.im[r] = x[b + i] * p.hann[i]; }
    fft(p);
    [0, 1].forEach(function (second) {
      var mag = me.bands.map(function (e) {
        var s = 0; for (k = e[0]; k <= e[1]; k++) { var n = FAST - k, re = second ? p.im[k] + p.im[n] : p.re[k] + p.re[n], im = second ? p.re[n] - p.re[k] : p.im[k] - p.im[n]; s += Math.sqrt(re * re + im * im); } return s / (e[1] - e[0] + 1);
      });
      var top = Math.max.apply(null, mag); me.level = Math.max(top, me.level * (1 - 1 / (8 * FPS)), 1e-9); // its own volume knob, so a quiet room reads like a loud one
      var lg = mag.map(function (m) { return Math.log(1 + 100 * m / me.level); }), was = me.before || lg, up = 0, deep = 0;
      for (i = 0; i < lg.length; i++) { var d = lg[i] - Math.max(was[i], i ? was[i - 1] : 0, i < lg.length - 1 ? was[i + 1] : 0); if (d > 0) { up += d; if (i < me.deep) deep += d; } }
      me.env.add(up); me.low.add(deep); me.before = me.last; me.last = lg; me.fast++;
    });
    return true;
  };
  /** The loudest partials of a third of a second: where they are, in semitones, and how strong. */
  Ear.prototype.partials = function () {
    var at = this.fine * FINE / 4 - this.gone; if (at + FINE * 1.25 > this.pcm.n) return false;
    var p = plan(FINE), x = this.pcm.a, i, k, me = this, hz = this.sr / FINE, top = Math.min(FINE / 2 - 2, Math.floor(2200 / hz));
    for (i = 0; i < FINE; i++) { var r = p.rev[i]; p.re[r] = x[at + i] * p.hann[i]; p.im[r] = x[at + FINE / 4 + i] * p.hann[i]; }
    fft(p);
    [0, 1].forEach(function (second) {
      var m = new Float64Array(top + 2), best = 1e-9, got = [];
      for (k = 1; k < top + 2; k++) { var n = FINE - k, re = second ? p.im[k] + p.im[n] : p.re[k] + p.re[n], im = second ? p.re[n] - p.re[k] : p.im[k] - p.im[n]; m[k] = Math.sqrt(re * re + im * im) + 1e-12; if (m[k] > best) best = m[k]; }
      for (k = Math.ceil(38 / hz); k <= top; k++) if (m[k] > m[k - 1] && m[k] >= m[k + 1] && m[k] > best * 0.004) {
        var a = Math.log(m[k - 1]), b = Math.log(m[k]), c = Math.log(m[k + 1]), d = 0.5 * (a - c) / (a - 2 * b + c);
        got.push([69 + 12 * Math.log2((k + d) * hz / 440), m[k]]);
      }
      got.sort(function (u, v) { return v[1] - u[1]; }); me.frames.push({ t: (me.fine * FINE / 4 + FINE / 2) / me.sr, e: best, p: got.slice(0, 40) }); me.fine++;
    });
    return true;
  };

  /* ───────── Time: tempo, beats, bars ─────────
     Three of these are generators: on a long recording they would hold the page for
     seconds, so they stop for breath every SLICE additions. */
  var SLICE = 4e5;
  /** Onsets above their own second, in units of their own spread. */
  function rise(a, from, to) {
    var n = to - from, out = new Float64Array(n), sum = 0, half = FPS / 2, i, v = 0;
    for (i = 0; i < Math.min(n, half); i++) sum += a[from + i];
    for (i = 0; i < n; i++) { if (i + half < n) sum += a[from + i + half]; if (i - half > 0) sum -= a[from + i - half - 1]; out[i] = Math.max(0, a[from + i] - sum / (Math.min(n, i + half + 1) - Math.max(0, i - half))); v += out[i] * out[i]; }
    v = Math.sqrt(v / n) || 1; for (i = 0; i < n; i++) out[i] /= v;
    return out;
  }
  function alike(e, mean, L) { var s = 0, n = e.length; for (var i = L; i < n; i++) s += (e[i] - mean) * (e[i - L] - mean); return s / (n - L); }
  /** Periods worth trying: a beat comes back, and so do its two, its bar and its two bars. near: the beat already locked, a little easier to keep than to leave. say: the beat the person chose, kept. count: beats a bar when the person has said so; then the bar itself is the thing that must come back. */
  function* tempos(e, near, say, count) {
    var lo = Math.floor(Math.min(FPS * 60 / TEMPO.hi, say ? say * 0.9 : 1e9)), hi = Math.ceil(Math.max(FPS * 60 / TEMPO.lo, say ? say * 1.1 : 0)), top = Math.min(e.length >> 1, hi * 8), r = new Float64Array(top + 2), n = e.length, L, i, mean = 0, out = [];
    for (i = 0; i < n; i++) mean += e[i] / n;
    var done = 0; for (L = 0; L <= top + 1; L++) { r[L] = alike(e, mean, L); if ((done += n) > SLICE) { done = 0; yield 0.15; } }
    function at(x) { if (x > top) return 0; var w = Math.max(1, Math.round(x * 0.012)), b = 0; for (var j = Math.round(x) - w; j <= Math.round(x) + w; j++) if (r[j] > b) b = r[j]; return b / (r[0] || 1); }
    var list = []; for (var x = lo; x <= hi; x += 0.5) { var z = Math.log2(FPS * 60 / x / TEMPO.mid) / TEMPO.spread, pr = Math.exp(-0.5 * z * z); if (near) pr *= 1 + 0.5 * Math.exp(-0.5 * Math.pow(Math.log2(x / near) / 0.04, 2)); if (say) pr = Math.exp(-0.5 * Math.pow(Math.log2(x / say) / 0.05, 2)); list.push({ lag: x, v: pr * (at(x) + (count ? 3 * at(count * x) : at(2 * x) + at(4 * x) + at(8 * x))), sure: at(x) }); }
    list.sort(function (a, b) { return b.v - a.v; });
    list.forEach(function (c) { if (c.v > 0 && out.length < 5 && !out.some(function (o) { return Math.abs(Math.log2(o.lag / c.lag)) < 0.08; })) out.push(c); });
    return out;
  }
  /** The chain of onsets that is both strong and even (after Ellis, 2007). */
  function* track(e, lag) {
    var n = e.length, g = Math.max(1, lag / 32), w = Math.ceil(3 * g), s = new Float64Array(n), C = new Float64Array(n), from = new Int32Array(n), i, j, ker = [];
    for (j = -w; j <= w; j++) ker.push(Math.exp(-0.5 * j * j / g / g));
    for (i = 0; i < n; i++) for (j = -w; j <= w; j++) if (i + j >= 0 && i + j < n) s[i] += e[i + j] * ker[j + w];
    var a = Math.round(lag / 2), b = Math.round(lag * 2), cost = []; for (j = a; j <= b; j++) cost.push(-250 * Math.pow(Math.log(j / lag), 2));
    for (var at = 0, stride = Math.ceil(SLICE / cost.length); at < n; at += stride) { chain(at, Math.min(n, at + stride)); if (at + stride < n) yield 0.3; }
    function chain(i, to) { for (; i < to; i++) { var best = 0, pick = -1; for (var j = a; j <= b && j <= i; j++) { var v = C[i - j] + cost[j - a]; if (v > best) { best = v; pick = i - j; } } C[i] = s[i] + best; from[i] = pick; } }
    var end = n - 1; for (i = Math.max(0, n - Math.round(lag)); i < n; i++) if (C[i] > C[end]) end = i;
    var out = []; for (i = end; i >= 0; i = from[i]) { var q = i > 0 && i < n - 1 ? s[i - 1] - 2 * s[i] + s[i + 1] : 0; out.push(i + (q < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (s[i - 1] - s[i + 1]) / q)) : 0)); }
    var on = 0, bent = 0, all = 0; for (i = 0; i < n; i++) all += s[i] / n; out.forEach(function (b, k) { on += s[Math.round(b)] / out.length; if (k) bent += 250 * Math.pow(Math.log((out[k - 1] - b) / lag), 2) / out.length; });
    return { beats: out.reverse(), s: s, fit: all ? Math.max(0, on - bent) / all : 0 }; // how far the chain stands above the average moment
  }
  /** A machine's or a click track's beat is a straight line: use the line when it carries the onsets as well as the chain does. */
  function* straight(beats, s, lag) {
    var n = s.length; function on(P, f) { var v = 0, k = 0; for (var t = f; t < n - 1; t += P) { var i = Math.floor(t); v += s[i] + (s[i + 1] - s[i]) * (t - i); k++; } return v / Math.max(1, k); }
    var own = 0; beats.forEach(function (b) { own += s[Math.round(b)] || 0; }); own /= Math.max(1, beats.length);
    var gaps = []; for (var i = 1; i < beats.length; i++) gaps.push(beats[i] - beats[i - 1]); gaps.sort(function (a, b) { return a - b; });
    var mid = gaps[gaps.length >> 1] || lag, best = { v: -1 }, span = Math.max(1, n / mid);
    var done = 0; for (var P = mid * 0.97; P <= mid * 1.03; P += mid / span / 6) { for (var f = 0; f < P; f += 1) { var v = on(P, f); if (v > best.v) best = { v: v, P: P, f: f }; } if ((done += 4 * n) > SLICE) { done = 0; yield 0.5; } }
    for (var w = 1; w > 0.05; w /= 2) [[w / span / 2, 0], [-w / span / 2, 0], [0, w / 2], [0, -w / 2]].forEach(function (d) { var v = on(best.P + d[0], best.f + d[1]); if (v > best.v && best.f + d[1] >= 0) best = { v: v, P: best.P + d[0], f: best.f + d[1] }; });
    best.own = own; return best;
  }

  /* ───────── Pitch: tuning, twelve notes a beat, chords ───────── */
  /** How far the song sits from A 440, in semitones: the circular mean of every partial's distance to its key. */
  function tuning(frames) { var x = 0, y = 0; frames.forEach(function (f) { f.p.forEach(function (q) { if (q[0] > 45) { var a = 2 * Math.PI * q[0], w = Math.sqrt(q[1] / f.e); x += w * Math.cos(a); y += w * Math.sin(a); } }); }); return Math.atan2(y, x) / 2 / Math.PI; }
  function bell(p, mid, wide) { var z = (p - mid) / wide; return Math.exp(-0.5 * z * z); }
  /** One frame in twelve notes, the middle of the keyboard and the bass apart. */
  function notesOf(f, tune) {
    if (f.c && f.tune === tune) return f; var c = new Float64Array(12), b = new Float64Array(12);
    f.p.forEach(function (q) {
      var p = q[0] - tune, k = Math.round(p), d = p - k, w = Math.pow(Math.cos(Math.PI * d), 2), i = ((k % 12) + 12) % 12, m = Math.sqrt(q[1]);
      c[i] += m * w * bell(p, 64, 13) * (p > 45 ? 1 : 0); b[i] += m * w * bell(p, 40, 7);
    });
    f.c = c; f.b = b; f.tune = tune; return f;
  }
  function unit(v) { var s = 0, i; for (i = 0; i < 12; i++) s += v[i] * v[i]; s = Math.sqrt(s); var out = new Float64Array(12); if (s > 0) for (i = 0; i < 12; i++) out[i] = v[i] / s; return out; }
  // What a chord looks like once every note brings its own overtones.
  var SHAPES = (function () {
    var ring = [1, 0, 0, 0, 0.18, 0, 0, 0.42, 0, 0, 0.07, 0], out = [];
    for (var c = 0; c < 24; c++) { var v = new Float64Array(12); [0, c < 12 ? 4 : 3, 7].forEach(function (d, j) { for (var h = 0; h < 12; h++) v[(c + d + h) % 12] += ring[h] * [1, 0.9, 0.9][j]; }); out.push(unit(v)); }
    return out;
  })();
  // Chords met in a key, as steps above its first note: [step, minor, how often]. The rest share what is left.
  var MAJOR = [[0, 0, 0.30], [5, 0, 0.19], [7, 0, 0.19], [9, 1, 0.13], [2, 1, 0.07], [4, 1, 0.04], [10, 0, 0.02]], MINOR = [[0, 1, 0.32], [8, 0, 0.15], [10, 0, 0.15], [5, 1, 0.11], [3, 0, 0.10], [7, 1, 0.05], [7, 0, 0.05]];
  var INKEY = (function () { var out = []; for (var k = 0; k < 24; k++) { var v = new Float64Array(CHORDS).fill(0.07 / 17); (k < 12 ? MAJOR : MINOR).forEach(function (d) { v[(k + d[0]) % 12 + 12 * d[1]] = d[2]; }); v[NONE] = 0.02; out.push(v); } return out; })();
  var SCALE = [[6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]]; // Krumhansl and Kessler 1982
  function corr(a, b, turn) { var ma = 0, mb = 0, i, x = 0, y = 0, z = 0; for (i = 0; i < 12; i++) { ma += a[i] / 12; mb += b[i] / 12; } for (i = 0; i < 12; i++) { var p = a[(i + turn) % 12] - ma, q = b[i] - mb; x += p * q; y += p * p; z += q * q; } return y > 0 ? x / Math.sqrt(y * z) : 0; }
  function keyOf(how, notes) {
    var best = -Infinity, pick = 0; for (var k = 0; k < 24; k++) { var s = 0; for (var c = 0; c < 24; c++) s += how[c] * Math.log(INKEY[k][c]); s += 2 * corr(notes, SCALE[k < 12 ? 0 : 1], k % 12); if (s > best) { best = s; pick = k; } }
    return pick;
  }
  /** How well each chord explains a beat, as log odds. */
  function explain(c, b) {
    var u = unit(c), lo = 0, out = new Float64Array(CHORDS), i, flat = 0; for (i = 0; i < 12; i++) { lo += b[i]; flat += u[i] / Math.sqrt(12); }
    for (i = 0; i < 24; i++) { var s = 0, r = i % 12, h = SHAPES[i]; for (var j = 0; j < 12; j++) s += u[j] * h[j]; out[i] = 18 * s + (lo > 0 ? 1.1 * Math.log(0.04 + b[r] / lo + 0.35 * b[(r + 7) % 12] / lo) : 0); }
    out[NONE] = 18 * (0.62 + 0.34 * Math.pow(flat, 6)) + 1.1 * Math.log(0.2); return out;
  }
  /** Chords beat by beat. move[i]: how likely a change is on beat i. like: how likely each chord is at all. */
  function smooth(odds, move, like) {
    var n = odds.length, A = [], B = [], i, c, sum; if (!n) return [];
    var E = odds.map(function (o) { var top = Math.max.apply(null, o), v = new Float64Array(CHORDS); for (c = 0; c < CHORDS; c++) v[c] = Math.exp(o[c] - top); return v; });
    for (i = 0; i < n; i++) { var a = new Float64Array(CHORDS); sum = 0; for (c = 0; c < CHORDS; c++) { a[c] = E[i][c] * (i ? (1 - move[i]) * A[i - 1][c] + move[i] * like[c] : like[c]); sum += a[c]; } for (c = 0; c < CHORDS; c++) a[c] /= sum || 1; A.push(a); }
    B[n - 1] = new Float64Array(CHORDS).fill(1);
    for (i = n - 2; i >= 0; i--) { var b = new Float64Array(CHORDS), t = 0; for (c = 0; c < CHORDS; c++) t += like[c] * E[i + 1][c] * B[i + 1][c]; sum = 0; for (c = 0; c < CHORDS; c++) { b[c] = (1 - move[i + 1]) * E[i + 1][c] * B[i + 1][c] + move[i + 1] * t; sum += b[c]; } for (c = 0; c < CHORDS; c++) b[c] /= sum || 1; B[i] = b; }
    return A.map(function (a, k) { var g = new Float64Array(CHORDS), s = 0; for (c = 0; c < CHORDS; c++) { g[c] = a[c] * B[k][c]; s += g[c]; } for (c = 0; c < CHORDS; c++) g[c] /= s || 1; return g; });
  }
  function most(v) { var b = 0; for (var i = 1; i < v.length; i++) if (v[i] > v[b]) b = i; return b; }

  /** Where the bar starts: chords change there, and the bass and the kick land there. Three or four beats, whichever stands out more. */
  function bars(G, deep, count) {
    var n = G.length, d = [], i, c, mean = 0, mv = 0, m2 = 0; for (i = 0; i < n; i++) { mv += deep[i] / n; } for (i = 0; i < n; i++) m2 += Math.pow(deep[i] - mv, 2) / n; m2 = Math.sqrt(m2) || 1;
    for (i = 0; i < n; i++) { var stay = 1; if (i) { stay = 0; for (c = 0; c < CHORDS; c++) stay += G[i][c] * G[i - 1][c]; } d.push(2.2 * (1 - stay) + 0.25 * (deep[i] - mv) / m2); mean += d[i] / n; }
    var sd = 0; for (i = 0; i < n; i++) sd += Math.pow(d[i] - mean, 2) / n; sd = Math.sqrt(sd) || 1;
    var best = { z: -Infinity, beats: 4, first: 0 };
    (count ? [count] : [4, 3]).forEach(function (M) { for (var f = 0; f < M; f++) { var s = 0, k = 0; for (i = f; i < n; i += M) { s += d[i]; k++; } var z = k ? (s / k - mean) / sd * Math.sqrt(k) - (M === 3 ? 1.5 : 0) : -9; if (z > best.z) best = { z: z, beats: M, first: f }; } });
    return best;
  }

  /* ───────── Reading what was heard ───────── */
  /**
   * o: { from, to } seconds to read (all of it), near: seconds a beat already locked, say: seconds a beat the person chose, count: beats a bar the person chose.
   * A generator, so a page can spread the work over its frames. Returns null while there is no beat yet.
   */
  function* reading(ear, o) {
    o = o || {}; var gone = ear.lost, a = Math.max(gone, Math.floor((o.from || 0) * FPS)), b = Math.min(gone + ear.env.n, Math.ceil((o.to === undefined ? 1e9 : o.to) * FPS)); if (b - a < 3 * FPS) return null;
    var e = rise(ear.env.a, a - gone, b - gone), low = rise(ear.low.a, a - gone, b - gone); yield 0.1;
    var tp = null, tr = null, tries = yield* tempos(e, o.near && o.near * FPS, o.say && o.say * FPS, o.count), i, B; yield 0.2;
    for (i = 0; i < tries.length; i++) { var go = yield* track(e, tries[i].lag), v = tries[i].v * go.fit; if (!tp || v > tp.w) { tp = tries[i]; tp.w = v; tr = go; } yield 0.2 + 0.06 * i; }
    if (!tp || tr.beats.length < 4) return null;
    var line = yield* straight(tr.beats, tr.s, tp.lag); yield 0.55;
    var even = line.v >= 0.76 * line.own;
    if (even) { B = []; for (i = line.f; i < b - a; i += line.P) B.push(i); } else B = tr.beats;
    if (B.length < 4) return null;
    var off = (FAST / 2 / ear.sr) * FPS + 0.5; // a window's news is about its middle, and a hit is heard a hair after it starts
    var T = B.map(function (x) { return (a + x + off) / FPS; }), spb = even ? line.P / FPS : (T[T.length - 1] - T[0]) / (T.length - 1);
    var heard = ear.frames, j0 = 0, j1, tune = tuning(heard.slice(-700)); T.push(T[T.length - 1] + spb); yield 0.6;
    while (T.length > 2 && T[T.length - 1] > ear.seconds + 0.1) T.pop(); // a beat still sounding is no news yet
    var odds = [], deep = [], sum = new Float64Array(12);
    for (i = 0; i + 1 < T.length; i++) {
      var c = new Float64Array(12), d = new Float64Array(12), k = 0; while (j0 < heard.length && heard[j0].t < T[i] + 0.04) j0++;
      for (j1 = j0; j1 < heard.length && heard[j1].t < T[i + 1] + 0.04; j1++) { var f = notesOf(heard[j1], tune); for (k = 0; k < 12; k++) { c[k] += f.c[k]; d[k] += f.b[k]; } }
      odds.push(explain(c, d)); c = unit(c); for (k = 0; k < 12; k++) sum[k] += c[k];
      var x = Math.round(B[i]), m = 0; for (k = Math.max(0, x - 3); k <= Math.min(low.length - 1, x + 3); k++) m = Math.max(m, low[k]); deep.push(m);
      if (i % 64 === 63) yield 0.6 + 0.2 * i / T.length;
    }
    var n = odds.length, plain = new Float64Array(CHORDS).fill(0.98 / 24); plain[NONE] = 0.02;
    var G = smooth(odds, new Float64Array(n).fill(0.2), plain); yield 0.85;
    var bar = bars(G, deep, o.count), how = new Float64Array(CHORDS); G.forEach(function (g) { for (var q = 0; q < CHORDS; q++) how[q] += g[q] / n; });
    var key = keyOf(how, sum), like = new Float64Array(CHORDS), all = 0; for (i = 0; i < CHORDS; i++) { like[i] = Math.sqrt(INKEY[key][i]); all += like[i]; } for (i = 0; i < CHORDS; i++) like[i] /= all;
    var M = bar.beats, move = new Float64Array(n); for (i = 0; i < n; i++) { var q = ((i - bar.first) % M + M) % M; move[i] = q === 0 ? 0.4 : M === 4 && q === 2 ? 0.1 : 0.03; }
    G = smooth(odds, move, like); yield 0.95;
    return { times: T, spb: spb, bpm: 60 / spb, beats: M, first: bar.first, even: even, sure: tp.sure, chords: G, key: key, tune: tune, like: like, rhythm: rhythm(e, B, n, M, bar.first) };
  }
  /** How hard the song leans on each half beat of its bar: 0 to 1. */
  function rhythm(e, B, n, M, first) {
    var s = new Float64Array(2 * M), k = new Float64Array(2 * M); for (var i = 0; i + 1 < n; i++) for (var h = 0; h < 2; h++) { var x = Math.round(B[i] + h * (B[i + 1] - B[i]) / 2), m = 0, q = 2 * (((i - first) % M + M) % M) + h; for (var j = Math.max(0, x - 3); j <= Math.min(e.length - 1, x + 3); j++) m = Math.max(m, e[j]); s[q] += m; k[q]++; }
    var top = 0; for (i = 0; i < 2 * M; i++) { s[i] /= k[i] || 1; top = Math.max(top, s[i]); } return Array.prototype.map.call(s, function (v) { return top ? v / top : 0; });
  }
  function read(ear, o) { var g = reading(ear, o), s; do s = g.next(); while (!s.done); return s.value; }

  /** A written song (notes in beats) through the same chord reader, so a MIDI file climbs the same steps. */
  function written(notes, length, M) {
    var n = Math.ceil(length - 1e-9), C = [], D = [], sum = new Float64Array(12), i; for (i = 0; i < n; i++) { C.push(new Float64Array(12)); D.push(new Float64Array(12)); }
    notes.forEach(function (x) { for (var b = Math.max(0, Math.floor(x.t)); b < Math.min(n, x.t + Math.max(x.d, 0.25)); b++) { var w = Math.min(b + 1, x.t + Math.max(x.d, 0.25)) - Math.max(b, x.t), q = ((x.n % 12) + 12) % 12; if (w <= 0) continue; w = Math.sqrt(w) * (x.v || 0.7); C[b][q] += w * bell(x.n, 62, 14); C[b][(q + 7) % 12] += 0.3 * w * bell(x.n, 62, 14); D[b][q] += w * bell(x.n, 40, 8); } });
    var odds = C.map(function (c, k) { for (var j = 0; j < 12; j++) sum[j] += c[j]; return explain(c, D[k]); }), plain = new Float64Array(CHORDS).fill(0.98 / 24); plain[NONE] = 0.02;
    var move = new Float64Array(n); for (i = 0; i < n; i++) move[i] = i % M === 0 ? 0.4 : M === 4 && i % 4 === 2 ? 0.12 : 0.03;
    var G = smooth(odds, move, plain), how = new Float64Array(CHORDS); G.forEach(function (g) { for (var c = 0; c < CHORDS; c++) how[c] += g[c] / n; }); var key = keyOf(how, sum), like = new Float64Array(CHORDS), all = 0;
    for (i = 0; i < CHORDS; i++) { like[i] = Math.sqrt(INKEY[key][i]); all += like[i]; } for (i = 0; i < CHORDS; i++) like[i] /= all;
    var s = new Float64Array(2 * M); notes.forEach(function (x) { var h = Math.round(x.t * 2); if (Math.abs(x.t * 2 - h) < 0.1) s[h % (2 * M)] += x.v || 0.7; }); var top = Math.max.apply(null, s) || 1;
    return { beats: M, first: 0, chords: smooth(odds, move, like), key: key, like: like, tune: 0, rhythm: Array.prototype.map.call(s, function (v) { return v / top; }) };
  }

  /* ───────── What comes next ─────────
     Songs go round. Each voter says "the next beat is the chord of L beats ago",
     one more says "it stays", and every beat heard moves the votes to whoever was
     right (Bayes, with a little forgetting so a chorus can take over from a verse).
     The spread of the sum, in bits, is how unsure the page is of that beat. */
  function foresee(G, M, first, like, ahead) {
    var n = G.length, V = [0], i, c, k, L, out = []; for (k = 1; k <= 16 && k * M < n; k++) V.push(k * M);
    var w = V.map(function (L) { return L ? 1 / Math.sqrt(L / M) : 1; }), eps = 0.04, share = 0.02;
    function move(i) { return ((i - first) % M + M) % M === 0 ? 0.5 : 0.08; }
    function norm() { var s = 0; w.forEach(function (x) { s += x; }); w = w.map(function (x) { return (1 - share) * x / s + share / w.length; }); }
    function says(L, i, c, last) { // voter L about chord c on beat i, knowing beats up to last
      if (L) { var j = i; while (j > last) j -= L; return j < 0 ? 1 / CHORDS : (1 - eps) * G[j][c] + eps / CHORDS; }
      var s = 1; for (var q = last + 1; q <= i; q++) s *= 1 - move(q); return s * G[last][c] + (1 - s) * like[c];
    }
    norm(); for (i = Math.max(1, n - 24 * M); i < n; i++) { w = w.map(function (x, v) { var s = 0; for (c = 0; c < CHORDS; c++) if (G[i][c] > 1e-3) s += says(V[v], i, c, i - 1) * G[i][c]; return x * s; }); norm(); }
    for (k = 0; k < ahead; k++) { var p = new Float64Array(CHORDS), h = 0; for (c = 0; c < CHORDS; c++) { V.forEach(function (L, v) { p[c] += w[v] * says(L, n + k, c, n - 1); }); if (p[c] > 0) h -= p[c] * Math.log2(p[c]); } out.push({ p: p, bits: h }); }
    return { beats: out, loop: V[most(w)], sure: Math.max.apply(null, w) };
  }

  /* ───────── Following a song while it plays ─────────
     Every beat the page reads the last forty seconds again. Two readings that
     agree lock the beat. After that a reading may bend the clock a little, and only
     three in a row that say otherwise may move it. Beats are counted from the first
     bar that was heard, and bars start on multiples of `beats`. `known` is the first
     beat of G that was heard on the count that holds now: what stands before it is a guess. */
  var KEEP = 40, // seconds: long enough to be sure of a bar, short enough to let go of the last song
    HUSH = 1.5;  // seconds without sound after which whatever comes next is a new song
  function Live(sr) { this.ear = new Ear(sr); this.job = null; this.at = null; this.G = []; this.last = null; this.doubt = []; this.seen = 0; this.loud = 0; this.still = 0; this.shifted = 0; this.key = 0; this.like = null; this.rhythm = []; this.beats = 4; this.near = this.count = 0; this.hold = null; this.start = 0; this.known = 0; }
  Live.prototype.push = function (x) {
    var s = 0; for (var i = 0; i < x.length; i += 4) s += x[i] * x[i]; s = Math.sqrt(4 * s / x.length); this.loud = Math.max(this.loud * 0.9995, s);
    if (s > this.loud * 0.02 && s > 1e-5) { if (this.quiet) this.begin(); this.still = 0; } else this.still += x.length / this.ear.from;
    this.ear.push(x); var s1 = this.ear.seconds; if (this.job && s1 - this.seen > KEEP / 4) this.job = null; // the page was out of sight: that reading is old news
    if (!this.job) this.ear.forget(s1 - KEEP - 30); // the tuning looks back a little further than the beat
  };
  Object.defineProperty(Live.prototype, "quiet", { get: function () { return this.still > HUSH; } });
  /** Sound after silence is a new song: nothing before it counts. */
  Live.prototype.begin = function () { var s = this.ear.seconds; if (this.at) this.old = { t: s, p: this.pos(s), spb: this.at.spb }; this.start = this.seen = s; this.at = this.job = this.last = this.hold = null; this.near = this.count = 0; this.G = []; };
  /** Beats since the first bar at second t of what was heard. */
  Live.prototype.pos = function (t) { var a = this.at; return a ? a.k + (t - a.t) / a.spb + a.slip * Math.exp(-(t - a.made) / 0.6) : null; };
  /** Work for a few milliseconds. True when a new reading has just changed what is known. clock(): milliseconds. */
  Live.prototype.think = function (ms, clock) {
    var end = clock() + ms, s = this.ear.seconds; if (!this.job) { var due = this.at ? Math.min(1, this.at.spb) : 0.5; if (s - this.start < 5 || s - this.seen < due || this.quiet) return false; this.seen = s; this.from = Math.max(this.start, s - KEEP); this.job = reading(this.ear, { from: this.from, near: this.at && this.at.spb, say: this.near, count: this.count }); }
    do { var g = this.job.next(); if (g.done) { this.job = null; return this.take(g.value); } } while (clock() < end);
    return false;
  };
  Live.prototype.take = function (r) {
    var was = this.last, a = this.at; this.last = r; if (!r) return false; var n = r.times.length - 1, T = r.times[n], now = this.ear.seconds;
    if (!r.even) { var m = Math.min(12, n); r.spb = (T - r.times[n - m]) / m; } // a player's beat: what the last bars did
    if (!a) {
      if (!was) return false; var q = (T - was.times[was.times.length - 1]) / r.spb; if (Math.abs(Math.log2(r.spb / was.spb)) > 0.05 || Math.abs(q - Math.round(q)) > 0.15) return false;
      var at = n - r.first, old = this.old; // the count goes on from where it stood, on a whole bar
      if (old) { var due = old.p + (now - old.t) / old.spb, here = at + (now - T) / r.spb, add = r.beats * Math.round((due - here) / r.beats); at += add; this.shifted += Math.round(here + add - due); this.old = null; }
      this.lock(r, at, now); return true;
    }
    var p = this.pos(T), k = Math.round(p), off = p - k, M = this.beats, same = Math.abs(Math.log2(r.spb / a.spb)) < 0.06 && Math.abs(off) < 0.3, turn = (((k - n + r.first) % M) + M) % M, fits = same && r.beats === M && turn === 0;
    if (same) { this.at = { t: T, k: k, spb: r.spb, slip: this.pos(now) - (k + (now - T) / r.spb), made: now }; this.keep(r, k - n); }
    if (fits || this.hold) { this.doubt = []; return same; }
    this.doubt.push(same ? "t" + turn + "b" + r.beats : "p" + Math.round(Math.log2(r.spb) * 12)); var d = this.doubt.slice(-3);
    if (d.length === 3 && d[0] === d[1] && d[1] === d[2]) { // the song said so three times: count again from here
      var old = this.pos(now), kk = same ? k - turn : Math.round(old - (now - T) / r.spb); if (!same || r.beats !== M) kk -= (((kk - n + r.first) % r.beats) + r.beats) % r.beats;
      var before = this.pos(now); this.lock(r, kk, now, same ? k - kk : undefined); this.shifted += Math.round(this.pos(now) - before); this.doubt = [];
    }
    return true;
  };
  /** Beat n of this reading is beat k from now on. back: the beat stays and only its number goes down by so many, so what was heard before moves along. Otherwise nobody can say where it belongs, and it is let go of. */
  Live.prototype.lock = function (r, k, now, back) {
    var n = r.times.length - 1; this.at = { t: r.times[n], k: k, spb: r.spb, slip: 0, made: now }; this.beats = r.beats;
    if (back === undefined) { this.G = []; this.known = 0; } else { this.G = this.G.slice(back); this.known = Math.max(0, this.known - back); }
    this.keep(r, k - n);
  };
  Live.prototype.keep = function (r, from) { var at = Math.max(0, from); this.known = at > this.G.length ? at : Math.min(this.known, at); for (var i = 0; i < r.chords.length; i++) if (from + i >= 0) this.G[from + i] = r.chords[i]; this.G.length = Math.max(0, from + r.chords.length); for (i = 0; i < this.G.length; i++) if (!this.G[i]) this.G[i] = r.like; this.key = r.key; this.like = r.like; this.rhythm = r.rhythm; this.bpm = 60 / this.at.spb; this.even = r.even; };
  /** The person's word on the beat: q 2 counts half as fast, 0.5 twice as fast. */
  Live.prototype.fold = function (q) { if (this.at) this.anew(this.at.spb * q, this.count); };
  /** The person's word on the bar: three beats or four. The beat is looked for again, because a waltz heard in four has the wrong one too. */
  Live.prototype.meter = function (M) { if (this.at) this.anew(0, M); };
  Live.prototype.anew = function (near, count) { var s = this.ear.seconds; this.near = near; this.count = count; this.old = { t: s, p: this.pos(s), spb: near || this.at.spb }; this.at = null; this.hold = null; this.last = null; this.job = null; this.seen = 0; };
  /** The person's word on the bar: the beat nearest to second t is its first. From then on only the person moves it. */
  Live.prototype.one = function (t) { var k = Math.round(this.pos(t)), M = this.beats, d = ((k % M) + M) % M; if (d) { this.at.k -= d; this.shifted -= d; this.G.splice(0, d); this.known = Math.max(0, this.known - d); } this.hold = true; };
  /** Bars heard and bars to come, as far as `to`: [[{at, d, c, p}]]. */
  Live.prototype.chart = function (to) {
    var n = this.G.length, M = this.beats, need = Math.max(0, to * M - n), own = this.G.slice(this.known), f = own.length ? foresee(own, M, (M - this.known % M) % M, this.like, need) : { beats: [], loop: 0, sure: 0 }, all = this.G.concat(f.beats.map(function (x) { return x.p; })), out = [];
    for (var b = 0; b < to; b++) out.push(bar(all, b * M, M)); this.loop = f.loop; this.sure = f.sure; this.bits = f.beats.slice(0, 2 * M).reduce(function (s, x) { return s + x.bits / Math.min(2 * M, f.beats.length); }, 0); return out;
  };

  /** One or two chords for each bar, from beat `from`: [{at, d, c, p}]. Two only when both halves are clear. */
  function bar(G, from, M) {
    function sum(a, b) { var v = new Float64Array(CHORDS), k = 0; for (var i = a; i < b; i++) if (G[i]) { k++; for (var c = 0; c < CHORDS; c++) v[c] += G[i][c]; } for (c = 0; c < CHORDS; c++) v[c] /= k || 1; return v; }
    var all = sum(from, from + M), c = most(all); if (M === 4) { var x = sum(from, from + 2), y = sum(from + 2, from + 4), p = most(x), q = most(y); if (p !== q && x[p] > 0.6 && y[q] > 0.6) return [{ at: 0, d: 2, c: p, p: x[p] }, { at: 2, d: 2, c: q, p: y[q] }]; }
    return [{ at: 0, d: M, c: c, p: all[c] }];
  }

  var api = { Ear: Ear, Live: Live, reading: reading, read: read, written: written, foresee: foresee, bar: bar, most: most, NONE: NONE, CHORDS: CHORDS, FPS: FPS };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else global.PLAY_HEAR = api;
})(typeof window !== "undefined" ? window : globalThis);
