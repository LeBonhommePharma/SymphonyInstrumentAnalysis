/**
 * The stage: a road of light that runs into the keys of an MPK mini.
 *
 * It draws one frame from a plain description of the moment (`view`), so the
 * same function paints the page and a still picture in Node. It decides nothing:
 * app.js says which notes exist, which keys to light and what was hit.
 *
 * The keys and pads are path-traced pictures. keys.webp holds five rows: up,
 * white keys lit, black keys lit, then both again pressed. pads.webp holds one
 * pad up, lit, pressed. A lit key is neutral white in the
 * picture and is multiplied by its crayon here, so no note colour lives in this
 * file. Chrome colours arrive in `ink`, read from ds/tokens.css.
 */
(function (global) {
  "use strict";

  var BLACK = { 1: 1, 3: 1, 6: 1, 8: 1, 10: 1 }, WHITE = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
  var FAR = 0.6;       // how wide the road still is where it meets the haze
  var STRIP = 248 / 80; // the picture of the keys: this many white keys tall, front edge included

  /* ───────── Colour, as light ───────── */
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function css(c, a) { return "rgba(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + "," + (a === undefined ? 1 : Math.max(0, Math.min(1, a)).toFixed(3)) + ")"; }
  function luma(c) { var l = c.map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; }
  /** The same hue, lifted towards the page's white until it is at least this bright: hue names the note, lightness is free. */
  function lift(c, fg, least) { var t = 0; while (luma(mix(c, fg, t)) < least && t < 1) t += 0.02; return mix(c, fg, t); }

  /**
   * canvas: something with getContext("2d"). blank(w, h): a new empty canvas.
   * look: { ink: {ground, fg, muted, mint, violet, fail, pad}, crayons: [12 x rgb], keys, pads: pictures or null }
   */
  function Stage(canvas, blank, look) {
    this.canvas = canvas; this.g = canvas.getContext("2d"); this.blank = blank; this.look = look;
    this.tone = look.crayons.map(function (c) { return { c: c, rim: lift(c, look.ink.fg, 0.3), glow: lift(c, look.ink.fg, 0.12), pale: luma(c) <= 0.16 }; });
    this.tone.pad = { c: look.ink.pad, rim: look.ink.fg, glow: look.ink.pad, pale: false };
    this.lit = {}; this.size = null;
  }
  Stage.prototype.toneOf = function (l) { return l >= 100 ? this.tone.pad : this.tone[l % 12]; }; // key 0 is always a C

  /* ───────── Where things are ───────── */
  /** w, h in page pixels; dpr: canvas pixels to each; what: { keys, pads } the tune uses; top: room kept clear above the road. */
  Stage.prototype.layout = function (w, h, dpr, what, top) {
    var L = this.size = { w: w, h: h, dpr: dpr, top: top || 0 }, both = what.keys && what.pads;
    L.kh = Math.round(Math.max(Math.min(112, h * 0.3), Math.min(h * 0.32, (Math.min(w, h * 1.9) / 15) * STRIP)));
    L.y = h - L.kh; // where a note must be hit
    var wide = Math.min(w, Math.max(h * 1.9, L.kh / STRIP * 15)); if (!what.keys) wide = Math.min(w, L.kh * 3.3);
    L.x = Math.round((w - wide) / 2); L.wide = wide;
    L.padW = what.pads ? (both ? wide * 0.27 : wide) : 0; L.padX = L.x;
    L.keyX = L.x + (both ? L.padW + Math.max(6, wide * 0.012) : 0); L.keyW = what.keys ? L.x + wide - L.keyX : 0;
    L.white = L.keyW / 15; L.unit = what.keys ? L.white : L.padW / 4; L.mid = L.x + wide / 2; L.what = what;
    L.slab = Math.max(4, Math.min(13, (what.keys ? L.white : L.padW / 4 * 0.6) * 0.17)); // how thick a note is
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.bake(); return L;
  };
  Stage.prototype.lane = function (l) { // a lane's left edge and width at the strike line
    var L = this.size; if (l >= 100) { var p = L.padW / 4; return { x: L.padX + (l - 100) * p, w: p, black: false }; }
    var w = L.white, x = L.keyX + (Math.floor(l / 12) * 7 + WHITE[l % 12]) * w;
    return BLACK[l % 12] ? { x: x + w * 0.69, w: w * 0.62, black: true } : { x: x, w: w, black: false };
  };
  /** Which key or pad is under a finger, or -1. */
  Stage.prototype.at = function (x, y) {
    var L = this.size; if (!L || y < L.y || y > L.h) return -1;
    if (L.padW && x >= L.padX && x < L.padX + L.padW) return 100 + Math.min(3, Math.floor((x - L.padX) / (L.padW / 4)));
    if (!L.keyW || x < L.keyX || x > L.keyX + L.keyW) return -1;
    for (var pass = 0; pass < 2; pass++) for (var k = 0; k < 25; k++) { var b = this.lane(k); if (b.black === !pass && x >= b.x && x < b.x + b.w && (!b.black || y < L.y + L.kh * 0.54)) return k; }
    return -1;
  };
  /** Straight lines to one far point: u is 0 at the keys and 1 where the haze begins. */
  Stage.prototype.far = function (u) { return 1 / (1 + Math.max(-0.4, u) * (1 / FAR - 1)); };
  Stage.prototype.yAt = function (s) { var L = this.size; return L.y - (L.y - L.top) * (1 - s) / (1 - FAR); };
  Stage.prototype.xAt = function (x, s) { return this.size.mid + (x - this.size.mid) * s; };

  /* ───────── What never moves, drawn once ───────── */
  Stage.prototype.bake = function () {
    var L = this.size, k = this.look, ink = k.ink, me = this, W = Math.round(L.w * L.dpr), H = Math.round(L.h * L.dpr), b = this.still = this.blank(W, H), g = b.getContext("2d"), i;
    g.scale(L.dpr, L.dpr); g.fillStyle = css(ink.ground); g.fillRect(0, 0, L.w, L.h);
    // Haze where the road comes from.
    var r = Math.max(L.wide * 0.62, L.h * 0.5), hz = g.createRadialGradient(L.mid, L.top, 0, L.mid, L.top, r);
    hz.addColorStop(0, css(ink.violet, 0.3)); hz.addColorStop(0.45, css(ink.violet, 0.1)); hz.addColorStop(1, css(ink.violet, 0)); g.fillStyle = hz; g.fillRect(0, 0, L.w, L.h);
    // The haze itself is this same sky, thick at the top and gone halfway down: it goes over whatever the road carries.
    var deep = (L.y - L.top) * 0.46, f = this.haze = this.blank(W, Math.max(1, Math.round((L.top + deep) * L.dpr))), q0 = f.getContext("2d"); q0.drawImage(b, 0, 0); q0.scale(L.dpr, L.dpr); q0.globalCompositeOperation = "destination-in";
    var fg = q0.createLinearGradient(0, L.top, 0, L.top + deep); [[0, 1], [0.1, 0.94], [0.4, 0.5], [0.75, 0.13], [1, 0]].forEach(function (p) { fg.addColorStop(p[0], "rgba(0,0,0," + p[1] + ")"); }); q0.fillStyle = fg; q0.fillRect(0, 0, L.w, L.top + deep);
    var quad = function (x0, x1, fill, from) { var s = me.far(from === undefined ? 1.25 : from), y = me.yAt(s); g.beginPath(); g.moveTo(x0, L.y); g.lineTo(me.xAt(x0, s), y); g.lineTo(me.xAt(x1, s), y); g.lineTo(x1, L.y); g.closePath(); g.fillStyle = fill; g.fill(); };
    var grade = function (c, a, z) { var q = g.createLinearGradient(0, L.y, 0, L.top); q.addColorStop(0, css(c, a)); q.addColorStop(1, css(c, z)); return q; };
    var bands = []; if (L.padW) bands.push([L.padX, L.padX + L.padW]); if (L.keyW) bands.push([L.keyX, L.keyX + L.keyW]);
    bands.forEach(function (e) { quad(e[0], e[1], css(ink.ground, 0.82)); quad(e[0], e[1], grade(ink.violet, 0.13, 0.05)); });
    if (L.keyW) for (i = 0; i < 25; i++) { var a = this.lane(i); if (a.black) quad(a.x, a.x + a.w, grade(ink.ground, 0.8, 0.3)); }
    g.lineWidth = 1;
    var rail = function (x, c, a, w) { var s = me.far(1.25), q = g.createLinearGradient(0, L.y, 0, L.top); q.addColorStop(0, css(c, a)); q.addColorStop(1, css(c, a * 0.1)); g.strokeStyle = q; g.lineWidth = w || 1; g.beginPath(); g.moveTo(x, L.y); g.lineTo(me.xAt(x, s), me.yAt(s)); g.stroke(); };
    if (L.keyW) for (i = 1; i < 15; i++) rail(L.keyX + i * L.white, ink.fg, i % 7 === 0 ? 0.26 : i % 7 === 3 ? 0.13 : 0.055);
    if (L.padW) for (i = 1; i < 4; i++) rail(L.padX + i * L.padW / 4, ink.fg, 0.1);
    bands.forEach(function (e) { [e[0], e[1]].forEach(function (x) { rail(x, ink.mint, 0.1, 7); rail(x, ink.mint, 0.7, 1.5); }); });
    // The floor the pads sit on, and the bed under the keys.
    g.fillStyle = css(ink.ground); g.fillRect(0, L.y, L.w, L.kh);
    var fl = g.createLinearGradient(0, L.y, 0, L.h); fl.addColorStop(0, css(ink.violet, 0.2)); fl.addColorStop(1, css(ink.violet, 0.03)); g.fillStyle = fl; g.fillRect(L.x, L.y, L.wide, L.kh);
    if (L.keyW) this.strip(g, 0, L.keyX, L.y, L.keyW, L.kh);
    if (L.padW) for (i = 0; i < 4; i++) this.padAt(g, 0, i);
    this.lit = {};
    // One soft round light in each colour that can shine.
    this.puff = {}; var tones = this.tone.concat([this.tone.pad]); tones.forEach(function (t, n) { me.puff[n < 12 ? n : "pad"] = me.soft(t.glow); }); this.puff.mint = this.soft(ink.mint); this.puff.fg = this.soft(ink.fg);
  };
  Stage.prototype.soft = function (c) { var b = this.blank(96, 96), g = b.getContext("2d"), q = g.createRadialGradient(48, 48, 0, 48, 48, 48); [[0, 1], [0.25, 0.62], [0.55, 0.2], [1, 0]].forEach(function (p) { q.addColorStop(p[0], css(c, p[1])); }); g.fillStyle = q; g.fillRect(0, 0, 96, 96); return b; };
  function wide(p) { return p.naturalWidth || p.width; }
  function high(p) { return p.naturalHeight || p.height; }
  Stage.prototype.strip = function (g, row, x, y, w, h) {
    var p = this.look.keys, k, b, ink = this.look.ink; if (p) { var ph = high(p) / 5; g.drawImage(p, 0, row * ph + 0.5, wide(p), ph - 1, x, y, w, h); return; }
    for (var pass = 0; pass < 2; pass++) for (k = 0; k < 25; k++) { // the picture hasn't come yet, or never will: plain keys
      b = this.lane(k); if (b.black === !!pass) { g.fillStyle = css(b.black ? (row === 2 || row === 4 ? ink.fg : ink.ground) : ink.fg, row || b.black ? 1 : 0.66); g.fillRect(b.x + 1, y, b.w - 2, b.black ? h * 0.52 : h * 0.97); }
    }
  };
  Stage.prototype.padBox = function (i) { var L = this.size, p = L.padW / 4, w = Math.min(p * 0.96, L.kh * 0.74), h = w * 0.94; return { x: L.padX + (i + 0.5) * p - w / 2, y: L.y + Math.max(5, (L.kh - h - 26) * 0.36), w: w, h: h }; };
  Stage.prototype.padAt = function (g, state, i) {
    var p = this.look.pads, b = this.padBox(i); if (!p) { g.fillStyle = css(state ? this.look.ink.fg : this.look.ink.muted, state ? 1 : 0.4); g.fillRect(b.x + b.w * 0.08, b.y, b.w * 0.84, b.h * 0.86); return; }
    g.drawImage(p, state * wide(p) / 3, 0, wide(p) / 3, high(p), b.x, b.y, b.w, b.h);
  };
  /** One key or pad, lit in its crayon: cut from the picture, multiplied, kept. */
  Stage.prototype.shine = function (l, down) {
    var id = l + (down ? "d" : "l"), L = this.size, c = this.lit[id]; if (c) return c;
    var a = l >= 100 ? this.padBox(l - 100) : { x: this.lane(l).x, y: L.y, w: this.lane(l).w, h: L.kh }, W = Math.max(1, Math.ceil(a.w * L.dpr)), H = Math.max(1, Math.ceil(a.h * L.dpr)), b = this.blank(W, H), g = b.getContext("2d"), t = this.toneOf(l);
    g.setTransform(W / a.w, 0, 0, H / a.h, -a.x * W / a.w, -a.y * H / a.h);
    if (l >= 100) this.padAt(g, down ? 2 : 1, l - 100); else this.strip(g, (down ? 3 : 1) + (this.lane(l).black ? 1 : 0), L.keyX, L.y, L.keyW, L.kh);
    g.globalCompositeOperation = "multiply"; g.fillStyle = css(mix(t.c, this.look.ink.fg, l >= 100 ? 0 : 0.1)); g.fillRect(a.x, a.y, a.w, a.h);
    g.globalCompositeOperation = "destination-in";
    if (l >= 100) this.padAt(g, down ? 2 : 1, l - 100); // the multiply filled the corners too
    else { g.fillStyle = "#000"; g.beginPath(); if (this.lane(l).black) g.rect(a.x + a.w * 0.035, a.y, a.w * 0.93, a.h * (down ? 0.55 : 0.525)); else g.rect(a.x, a.y, a.w, a.h * 0.985); g.fill(); }
    return this.lit[id] = { b: b, x: a.x, y: a.y, w: a.w, h: a.h };
  };

  /* ───────── One moment ───────── */
  /**
   * view: { pos, beats (in a bar), length, span (beats of road), bar(i) name of bar i, notes: [{lane, t, d, name, finger, state, gone}],
   *   chord(beat) the chord that starts there, { text, pc, sure 0..1 } or null, gates: [{ t, text, back }] where a step begins,
   *   lit: {lane: finger}, held: {lane: 1}, say(l) name under a key, hint(l) computer key, sparks: [{lane, at, ok}], now (ms),
   *   word: {lane, text, ok, at}, count, heat 0..3, calm (reduced motion), dim 0..1 while a panel is up }
   */
  Stage.prototype.draw = function (view) {
    var L = this.size, g = this.g, ink = this.look.ink, me = this, now = view.now || 0, heat = view.heat || 0; if (!L) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; g.drawImage(this.still, 0, 0); g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    var span = view.span, u = function (t) { return (t - view.pos) / span; };

    g.save(); g.beginPath(); g.rect(0, 0, L.w, L.y); g.clip();
    // Light standing on the keys that matter now.
    g.globalCompositeOperation = "lighter";
    Object.keys(Object.assign({}, view.lit, view.held)).forEach(function (l) {
      var b = me.lane(+l), t = me.toneOf(+l), on = view.held[l] ? 0.5 : 0.24, s = me.far(view.held[l] ? 0.75 : 0.5), y = me.yAt(s), q = g.createLinearGradient(0, L.y, 0, y);
      q.addColorStop(0, css(t.glow, on)); q.addColorStop(1, css(t.glow, 0)); g.fillStyle = q; g.beginPath(); g.moveTo(b.x, L.y); g.lineTo(me.xAt(b.x, s), y); g.lineTo(me.xAt(b.x + b.w, s), y); g.lineTo(b.x + b.w, L.y); g.fill();
    });
    g.globalCompositeOperation = "source-over";

    // Beats cross the road, a bar line is brighter and carries its number.
    for (var beat = Math.max(0, Math.ceil(view.pos - 0.001)); beat <= Math.min(view.length, view.pos + span * 1.2); beat++) {
      var s = this.far(u(beat)), y = this.yAt(s), bar = beat % view.beats === 0, x0 = this.xAt(L.x, s), x1 = this.xAt(L.x + L.wide, s);
      g.strokeStyle = css(ink.fg, bar ? 0.36 : 0.1); g.lineWidth = bar ? 1.6 * s : 1; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
      if (bar && beat < view.length) { g.font = "600 " + Math.round(12 * (0.55 + 0.45 * s)) + "px 'JetBrains Mono', monospace"; g.fillStyle = css(ink.muted, 0.9); g.textAlign = "left"; g.textBaseline = "alphabetic"; g.fillText(String(view.bar(beat / view.beats)), x0 + 7 * s, y - 5 * s); }
      var ch = view.chord && beat < view.length && view.chord(beat); if (ch && y < L.y - 18) this.beside(g, ch.text, x0 - 10 * s, y, s, css(this.tone[ch.pc].rim, 0.45 + 0.55 * ch.sure), "right", 24);
    }
    // A gate stands where a step begins: the line of light crosses the road and names it.
    (view.gates || []).forEach(function (q) {
      if (q.t < view.pos - 0.02 || q.t > view.pos + span * 1.2) return; var s = me.far(u(q.t)), y = me.yAt(s), x0 = me.xAt(L.x, s), x1 = me.xAt(L.x + L.wide, s), c = q.back ? ink.violet : ink.mint; if (y > L.y - 12) return;
      g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.5; g.drawImage(me.puff[q.back ? "fg" : "mint"], x0 - 20, y - 14 * s, x1 - x0 + 40, 28 * s); g.restore();
      g.strokeStyle = css(mix(c, ink.fg, 0.25)); g.lineWidth = 3 * s; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); me.beside(g, q.text, x1 + 12 * s, y, s, css(mix(c, ink.fg, q.back ? 0.5 : 0.1)), "left", 17);
    });

    // Far notes first, so a near one stands in front.
    var seen = view.notes.filter(function (n) { return n.t < view.pos + span * 1.22 && n.t + n.d > view.pos - 0.4 && !(n.state === "hit" && n.t + n.d <= view.pos); });
    seen.sort(function (a, b) { return b.t - a.t || (me.lane(a.lane).black ? 1 : 0) - (me.lane(b.lane).black ? 1 : 0); }).forEach(function (n) { me.note(g, n, view, u); });
    g.drawImage(this.haze, 0, 0, L.w, this.haze.height / L.dpr);
    g.restore();

    this.bed(g, view);
    this.strike(g, view, heat);
    this.sparks(g, view, now);
    if (view.dim) { g.fillStyle = css(ink.ground, view.dim); g.fillRect(0, 0, L.w, L.y - 1); }
    if (view.word) this.word(g, view.word, now);
    if (view.count) this.count(g, view.count, view.beat || 0);
  };

  /** A word on the shoulder of the road, as big as the road is there. It slides in when the window has no shoulder left. */
  Stage.prototype.beside = function (g, text, x, y, s, fill, side, size) {
    var L = this.size, px = Math.max(11, size * (0.35 + 0.65 * s)); g.font = "700 " + px.toFixed(1) + "px 'JetBrains Mono', monospace"; var w = g.measureText(text).width + 8; x = side === "right" ? Math.max(w, x) : Math.min(L.w - w, x);
    g.textAlign = side; g.textBaseline = "middle"; g.lineJoin = "round"; g.lineWidth = 5; g.strokeStyle = css(this.look.ink.ground, 0.85); g.strokeText(text, x, y); g.fillStyle = fill; g.fillText(text, x, y); g.textBaseline = "alphabetic";
  };

  /** A note is a slab of crayon glass with a solid end: the solid end is the moment to play it. */
  Stage.prototype.note = function (g, n, view, u) {
    var L = this.size, ink = this.look.ink, t = this.toneOf(n.lane), b = this.lane(n.lane), pad = n.lane >= 100, missed = n.state === "missed", hit = n.state === "hit";
    var t0 = hit ? Math.max(n.t, view.pos) : n.t, inset = b.w * (pad ? 0.1 : b.black ? 0.04 : 0.07), xa = b.x + inset, xb = b.x + b.w - inset;
    var s0 = this.far(u(t0)), headBeats = Math.max(16, Math.min(b.black ? 26 : 34, L.unit * 0.62)) / (L.y - L.top) * view.span * 0.62, long = Math.max(n.d * 0.94, headBeats), s1 = this.far(u(Math.max(t0 + 0.02, n.t + long))), sh = Math.max(s1, this.far(u(t0) + headBeats / view.span));
    var y0 = this.yAt(s0), y1 = this.yAt(s1), yh = this.yAt(sh), up = L.slab * s0, me = this, r = Math.min(7, L.unit * 0.12);
    if (y0 < L.top - 4 || s0 < 0.3) return;
    var X = function (x, s) { return me.xAt(x, s); }, shape = function (sa, ya, sb, yb, lift, rr) { // near edge a, far edge b
      var p = [[X(xa, sb), yb - lift * sb / s0], [X(xb, sb), yb - lift * sb / s0], [X(xb, sa), ya - lift], [X(xa, sa), ya - lift]];
      g.beginPath(); g.moveTo((p[0][0] + p[1][0]) / 2, p[0][1]); for (var i = 1; i <= 4; i++) { var a = p[i % 4], c = p[(i + 1) % 4]; g.arcTo(a[0], a[1], c[0], c[1], Math.min(rr, Math.abs(ya - yb) / 2.2)); } g.closePath();
    };
    if (missed) { g.setLineDash([4, 4]); shape(s0, y0, s1, y1, up, r); g.fillStyle = css(ink.ground, 0.5); g.fill(); g.strokeStyle = css(ink.muted, 0.75); g.lineWidth = 1.25; g.stroke(); g.setLineDash([]); return; }
    // Its light on the road.
    var cx = (X(xa, s0) + X(xb, s0)) / 2, w0 = X(xb, s0) - X(xa, s0), near = Math.max(0, 1 - Math.max(0, u(t0)) * 1.1);
    g.globalCompositeOperation = "lighter"; g.globalAlpha = (hit ? 0.5 : 0.3) * (0.35 + 0.65 * near);
    var pf = this.puff[pad ? "pad" : n.lane % 12]; for (var y = y0; ; y -= w0 * 0.8) { var sy = 1 - (L.y - y) * (1 - FAR) / (L.y - L.top), wy = w0 * sy / s0; if (y < y1 && y < y0) break; g.drawImage(pf, X((xa + xb) / 2, sy) - wy * 1.15, y - up - wy * 0.95, wy * 2.3, wy * 1.9); } g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    // The front wall, then the glass on top of it.
    var gl = mix(ink.ground, t.c, 0.34), rim = t.rim;
    if (s1 < sh - 1e-4) { // the held part
      shape(s0, y0, s1, y1, up, r); var q = g.createLinearGradient(0, y0, 0, y1); q.addColorStop(0, css(mix(ink.ground, t.c, 0.62), 0.96)); q.addColorStop(1, css(gl, 0.72)); g.fillStyle = q; g.fill();
      var e = g.createLinearGradient(0, y0, 0, y1); e.addColorStop(0, css(rim, 0.95)); e.addColorStop(1, css(rim, 0.45)); g.strokeStyle = e; g.lineWidth = Math.max(1, 1.5 * s0); g.stroke();
      // a thread of light down the middle shows how long to hold
      g.strokeStyle = css(rim, hit ? 0.9 : 0.34); g.lineWidth = (hit ? 3 : 2) * s0; g.beginPath(); g.moveTo(X((xa + xb) / 2, sh), yh - up); g.lineTo(X((xa + xb) / 2, s1), y1 - up * s1 / s0 + 6 * s1); g.stroke();
    }
    g.fillStyle = css(mix(ink.ground, t.c, 0.5)); g.beginPath(); g.moveTo(X(xa, s0) + 1, y0 - up - r * 0.6); g.lineTo(X(xa, s0) + 1, y0 - r * 0.6); g.quadraticCurveTo(X(xa, s0) + 1, y0, X(xa, s0) + r, y0); g.lineTo(X(xb, s0) - r, y0); g.quadraticCurveTo(X(xb, s0) - 1, y0, X(xb, s0) - 1, y0 - r * 0.6); g.lineTo(X(xb, s0) - 1, y0 - up - r * 0.6); g.closePath(); g.fill();
    if (!hit || t0 <= n.t + 1e-6) {
      shape(s0, y0, sh, yh, up, r); var h = g.createLinearGradient(0, yh - up, 0, y0 - up); h.addColorStop(0, css(mix(t.c, ink.ground, 0.12))); h.addColorStop(1, css(mix(t.c, ink.fg, 0.16))); g.fillStyle = h; g.fill();
      g.strokeStyle = css(rim); g.lineWidth = Math.max(1, 1.4 * s0); g.stroke();
      if (n.name && w0 > 13) {
        var px = Math.max(10, Math.min(19, w0 * (n.name.length > 2 ? 0.34 : 0.46), (y0 - yh) * 0.78)); g.font = "700 " + px.toFixed(1) + "px 'JetBrains Mono', monospace"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = css(t.pale ? ink.fg : ink.ground); g.fillText(n.name, cx, (y0 + yh) / 2 - up + px * 0.04);
        if (n.finger && yh - y1 > 30 * s0) { g.font = "600 " + (px * 0.86).toFixed(1) + "px 'JetBrains Mono', monospace"; g.fillStyle = css(rim, 0.95); g.fillText(n.finger, cx, yh - up - 13 * s0); }
      }
    }
  };

  /** The keys: light in the crayon, the finger to use, and what each one is called. */
  Stage.prototype.bed = function (g, view) {
    var L = this.size, ink = this.look.ink, me = this, i, order = [];
    if (L.keyW) for (var pass = 0; pass < 2; pass++) for (i = 0; i < 25; i++) if (!!BLACK[i % 12] === !!pass) order.push(i);
    if (L.padW) for (i = 0; i < 4; i++) order.push(100 + i);
    var touched = {};
    order.forEach(function (l) {
      var on = l in view.lit, down = !!view.held[l], b = me.lane(l);
      if (l < 100 && b.black && !on && !down && (touched[l - 1] || touched[l + 1])) { // a lit white key must not cover its black neighbour
        var d = L.dpr; g.drawImage(me.still, (b.x + b.w * 0.03) * d, L.y * d, b.w * 0.94 * d, L.kh * 0.525 * d, b.x + b.w * 0.03, L.y, b.w * 0.94, L.kh * 0.525);
      }
      if (!on && !down) return; touched[l] = 1;
      var q = me.shine(l, down); g.drawImage(q.b, q.x, q.y, q.w, q.h);
      g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = down ? 0.75 : 0.4; var r = b.w * (b.black ? 1.7 : 1.25); g.drawImage(me.puff[l >= 100 ? "pad" : l % 12], b.x + b.w / 2 - r, L.y - r * 0.55, r * 2, r * 1.3); g.restore();
    });
    // Names, then fingers over them.
    g.textAlign = "center"; g.textBaseline = "alphabetic";
    if (L.keyW) for (i = 0; i < 25; i++) if (!BLACK[i % 12]) {
      var b = this.lane(i), lit = i in view.lit || view.held[i], c = i % 12 === 0, name = view.say(i), px = Math.max(9, Math.min(15, L.white * (name.length > 3 ? 0.25 : 0.3)));
      if (L.white < 22 && !c && !lit) continue;
      g.font = (c || lit ? "700 " : "600 ") + px.toFixed(1) + "px 'JetBrains Mono', monospace"; g.fillStyle = lit && this.toneOf(i).pale ? css(ink.fg) : css(ink.ground, c || lit ? 0.95 : 0.62); g.fillText(name, b.x + b.w / 2, L.y + L.kh * (view.held[i] ? 0.81 : 0.785));
    }
    var wp = 13; if (L.padW) for (i = 0; i < 4; i++) wp = Math.min(wp, L.padW / 4 * 0.92 / (view.say(100 + i).length * 0.66)); // one size for the four names
    if (L.padW) for (i = 0; i < 4; i++) {
      var p2 = this.padBox(i), lp = 100 + i, on2 = lp in view.lit || view.held[lp], dy = view.held[lp] ? p2.h * 0.05 : 0;
      g.font = "700 " + Math.round(Math.max(13, p2.w * 0.27)) + "px 'JetBrains Mono', monospace"; g.fillStyle = css(on2 ? ink.ground : ink.fg, on2 ? 1 : 0.92); g.fillText(String(i + 1), p2.x + p2.w / 2, p2.y + p2.h * 0.5 + dy);
      var word = view.say(lp).toUpperCase(); if (wp >= 6) { g.font = "600 " + wp.toFixed(1) + "px 'JetBrains Mono', monospace"; g.fillStyle = css(on2 ? ink.fg : ink.muted); g.fillText(word, p2.x + p2.w / 2, Math.min(L.h - 8, p2.y + p2.h + wp * 1.7)); }
    }
    Object.keys(view.lit).forEach(function (l) {
      l = +l; var f = view.lit[l]; if (!f || l >= 100) return; var b = me.lane(l), t = me.toneOf(l), r = Math.max(9, Math.min(17, L.white * 0.23)), y = L.y + L.kh * (b.black ? 0.4 : 0.61) + (view.held[l] ? L.kh * 0.03 : 0);
      g.beginPath(); g.arc(b.x + b.w / 2, y, r, 0, 7); g.fillStyle = css(ink.ground, 0.92); g.fill(); g.strokeStyle = css(t.rim); g.lineWidth = 2; g.stroke();
      g.font = "700 " + (r * 1.15).toFixed(1) + "px 'JetBrains Mono', monospace"; g.textBaseline = "middle"; g.fillStyle = css(ink.fg); g.fillText(String(f), b.x + b.w / 2, y + r * 0.06); g.textBaseline = "alphabetic";
    });
    if (view.hint && L.white >= 30) for (i = 0; i < 25; i++) { // the letters of a computer keyboard, when no MPK is there
      var h = view.hint(i); if (!h || i in view.lit) continue; var bb = this.lane(i), hy = L.y + L.kh * (bb.black ? 0.38 : 0.62), hs = Math.min(20, bb.w * 0.52);
      g.beginPath(); if (g.roundRect) g.roundRect(bb.x + bb.w / 2 - hs / 2, hy - hs / 2, hs, hs, 4); else g.rect(bb.x + bb.w / 2 - hs / 2, hy - hs / 2, hs, hs);
      var tone = bb.black ? ink.fg : ink.ground; g.strokeStyle = css(tone, 0.45); g.lineWidth = 1; g.stroke(); g.font = "600 " + (hs * 0.62).toFixed(1) + "px 'JetBrains Mono', monospace"; g.textBaseline = "middle"; g.fillStyle = css(tone, 0.72); g.fillText(h, bb.x + bb.w / 2, hy + hs * 0.05); g.textBaseline = "alphabetic";
    }
  };

  /** The line of light the notes fall into. It burns brighter as a streak grows. */
  Stage.prototype.strike = function (g, view, heat) {
    var L = this.size, ink = this.look.ink, x = L.x, w = L.wide, glow = 0.55 + 0.15 * heat; g.save(); g.globalCompositeOperation = "lighter";
    g.globalAlpha = Math.min(1, glow * 0.6); g.drawImage(this.puff.mint, x - w * 0.04, L.y - 16 - 7 * heat, w * 1.08, 32 + 14 * heat); g.restore();
    var q = g.createLinearGradient(x, 0, x + w, 0); q.addColorStop(0, css(ink.mint, 0.65)); q.addColorStop(0.5, css(mix(ink.mint, ink.fg, 0.55))); q.addColorStop(1, css(ink.mint, 0.65)); g.fillStyle = q; g.fillRect(x, L.y - 1.5, w, 3);
  };

  /** A hit throws its colour up the road; a wrong key only dims. */
  Stage.prototype.sparks = function (g, view, now) {
    var L = this.size, me = this; g.save(); g.globalCompositeOperation = "lighter";
    (view.sparks || []).forEach(function (k) {
      var a = (now - k.at) / 520; if (a < 0 || a >= 1 || !k.ok) return; var b = me.lane(k.lane), t = me.toneOf(k.lane), cx = b.x + b.w / 2, ease = 1 - Math.pow(1 - a, 3), fade = (1 - a) * (1 - a), pf = me.puff[k.lane >= 100 ? "pad" : k.lane % 12], unit = Math.min(80, L.unit), r = unit * (0.9 + 1.5 * ease);
      g.globalAlpha = fade; g.drawImage(pf, cx - r, L.y - r * 0.62, r * 2, r * 1.24); g.globalAlpha = fade * (k.lane >= 100 ? 0.4 : 0.9); g.drawImage(me.puff.fg, cx - r * 0.42, L.y - r * 0.2, r * 0.84, r * 0.4);
      if (view.calm) return;
      g.globalAlpha = fade * 0.7; g.strokeStyle = css(t.rim); g.lineWidth = 1.5; g.beginPath(); g.ellipse(cx, L.y, r * 0.95, r * 0.3, 0, Math.PI, 0); g.stroke();
      for (var i = 0; i < 9; i++) { // spread evenly, not at random: a still of this frame is the same every time
        var h = Math.sin(i * 12.9898 + k.at * 0.013) * 43758.5453, z = h - Math.floor(h), ang = -Math.PI * (0.16 + 0.68 * (i + z * 0.7) / 9), v = unit * (1.1 + 1.7 * z), px = cx + Math.cos(ang) * v * ease, py = L.y + Math.sin(ang) * v * ease * 1.15 + 34 * a * a, d = (2.6 - 2 * a) * (0.8 + z * 0.7);
        g.fillStyle = css(t.rim); g.beginPath(); g.arc(px, py, Math.max(0.3, d), 0, 7); g.fill();
      }
    });
    g.restore();
  };
  Stage.prototype.word = function (g, w, now) {
    var L = this.size, ink = this.look.ink, a = Math.max(0, Math.min(1, (now - w.at) / 700)); if (a >= 1) return;
    var b = this.lane(w.lane), px = 18, y = L.y - 52 - 26 * (1 - Math.pow(1 - a, 3)), fade = a > 0.7 ? (1 - a) / 0.3 : 1; g.font = "700 " + px + "px 'JetBrains Mono', monospace"; var tw = g.measureText(w.text).width + 24, x = Math.max(tw / 2 + 6, Math.min(L.w - tw / 2 - 6, b.x + b.w / 2));
    g.globalAlpha = fade; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round"; g.lineWidth = 7; g.strokeStyle = css(ink.ground, 0.92); g.strokeText(w.text, x, y);
    g.fillStyle = css(w.ok ? ink.mint : ink.fail); g.fillText(w.text, x, y); g.globalAlpha = 1;
  };
  Stage.prototype.count = function (g, n, part) { // part: how far into this beat, 0 to 1
    var L = this.size, ink = this.look.ink, y = L.top + (L.y - L.top) * 0.52, px = Math.min(190, (L.y - L.top) * 0.44) * (1.12 - 0.12 * Math.min(1, part * 4));
    g.save(); g.globalAlpha = 1 - 0.55 * part; g.font = "700 " + px.toFixed(0) + "px 'Space Grotesk', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = css(ink.fg); g.fillText(n, L.mid, y); g.restore();
  };

  /** The whole tune on one thin line, as it was written and as it went: played, missed, still to come. */
  Stage.prototype.ribbon = function (g, w, h, dpr, view) {
    var ink = this.look.ink, me = this, keys = view.notes.length ? view.notes.map(function (n) { return n.lane; }) : [0], lo = Math.min.apply(null, keys), hi = Math.max.apply(null, keys), rows = Math.max(5, hi - lo + 1); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    var from = view.from || 0, x = function (t) { return 2 + (t - from) / (view.length - from) * (w - 4); }, rh = (h - 8) / rows;
    for (var b = from; b <= view.length; b += view.beats) { g.fillStyle = css(ink.fg, 0.13); g.fillRect(x(b), 0, 1, h); }
    view.notes.forEach(function (n) {
      var t = me.toneOf(n.lane), y = 4 + (hi - n.lane + (rows - (hi - lo + 1)) / 2) * rh, past = n.state === "hit", bad = n.state === "missed"; g.fillStyle = bad ? css(ink.muted, 0.5) : css(past ? t.rim : t.glow, past ? 1 : 0.5); g.fillRect(x(n.t), y, Math.max(2, x(n.t + n.d) - x(n.t) - 1.5), Math.max(2, rh * 0.82));
    });
    if (view.pos > -1e-6 && view.running) { g.fillStyle = css(ink.fg); g.fillRect(x(Math.min(view.length, view.pos)) - 1, 0, 2, h); }
  };

  var api = { Stage: Stage, luma: luma, lift: lift, mix: mix };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else global.PLAY_STAGE = api;
})(typeof window !== "undefined" ? window : globalThis);
