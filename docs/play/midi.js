/**
 * What an AKAI MPK mini says, turned into keys, pads and knobs.
 *
 * The defaults are not guesses. They are the settings a real MPK mini mk3
 * reports about itself, captured byte for byte in
 * https://joonas.fi/2021/02/reverse-engineering-midi-devices-akai-mpk-mini-mk3/
 * (program "PGM:MPC"): pads on channel 10, notes 36 to 51 over two banks,
 * the same sixteen pads as program changes 0 to 15 or controllers 16 to 31
 * when the PROG CHANGE or CC button is lit, knobs as controllers 70 to 77,
 * stick as pitch bend and controller 1, keys on channel 1.
 * scripts/play_selftest.js rebuilds every message from that capture.
 *
 * A keyboard with other settings is taught instead: hit the eight pads once.
 */
(function (global) {
  "use strict";

  var KEYS = 25, LOWEST = 48, PADS = 8;
  var SIZE = { 0x80: 3, 0x90: 3, 0xa0: 3, 0xb0: 3, 0xc0: 2, 0xd0: 2, 0xe0: 3 };

  /** Bytes to messages. One Web MIDI event normally carries one, but nothing promises it. */
  function split(bytes) {
    var out = [], i = 0;
    while (i < bytes.length) {
      var s = bytes[i];
      if (s === 0xf0) { while (i < bytes.length && bytes[i] !== 0xf7) i++; i++; continue; }
      var n = SIZE[s & 0xf0];
      if (s < 0x80 || s > 0xef || !n || i + n > bytes.length) { i++; continue; }
      out.push(Array.prototype.slice.call(bytes, i, i + n));
      i += n;
    }
    return out;
  }

  /** One message, named. Pressure and clock come back null: a held pad sends pressure all the time. */
  function read(m) {
    var ch = m[0] & 15, a = m[1], b = m[2];
    switch (m[0] & 0xf0) {
      case 0x90: return b ? { kind: "note", ch: ch, num: a, v: b / 127 } : { kind: "off", ch: ch, num: a };
      case 0x80: return { kind: "off", ch: ch, num: a };
      case 0xb0: return { kind: "cc", ch: ch, num: a, raw: b, v: b / 127 };
      case 0xc0: return { kind: "pc", ch: ch, num: a, v: 0.8 };
      case 0xe0: return { kind: "bend", ch: ch, v: Math.max(-1, ((b << 7 | a) - 8192) / 8191) };
      default: return null;
    }
  }

  function same(p, m) { return p.kind === m.kind && p.ch === m.ch && p.num === m.num; }

  function Mpk(saved) {
    saved = saved || {};
    this.base = typeof saved.base === "number" ? saved.base : LOWEST; // the note its first key sends
    this.taught = saved.taught || null;                                // eight pads, or null for the factory settings
    this.asking = null;                                                // "pads" while being taught, "first" while asking for the first key
    this.runs = [];
  }
  Mpk.prototype.save = function () { return { base: this.base, taught: this.taught }; };
  Mpk.prototype.ask = function (what) { this.asking = what; this.heard = []; };

  /** Which pad is this, 0 to 7? Both banks are the same eight pads here. */
  Mpk.prototype.padOf = function (m) {
    if (this.taught) {
      for (var i = 0; i < this.taught.length; i++) if (same(this.taught[i], m)) return i;
      return -1;
    }
    if (m.kind === "note" && m.ch === 9 && m.num >= 36 && m.num < 52) return (m.num - 36) % PADS;
    if (m.kind === "pc" && m.num < 16) return m.num % PADS;
    if (m.kind === "cc" && m.num >= 16 && m.num < 32) return (m.num - 16) % PADS;
    return -1;
  };

  /** The arpeggiator and Note Repeat are a machine's hand: seven equal gaps in a row, to within 4 ms. */
  Mpk.prototype.machine = function (t) {
    this.runs.push(t); if (this.runs.length > 8) this.runs.shift();
    if (this.runs.length < 8) return false;
    var lo = Infinity, hi = 0;
    for (var i = 1; i < 8; i++) { var g = this.runs[i] - this.runs[i - 1]; lo = Math.min(lo, g); hi = Math.max(hi, g); }
    return lo > 20 && hi < 600 && hi - lo <= 4;
  };

  /**
   * One Web MIDI event in, a list of things a hand did out:
   *   {do:"key", i, note, v}  {do:"up", i, note}  {do:"pad", i, v}  {do:"knob", i, v}
   *   {do:"bend", v}  {do:"mod", v}  {do:"pedal", down}
   *   {do:"octave", base}  {do:"first", base}  {do:"taught", n}  {do:"stranger"}  {do:"machine"}
   */
  Mpk.prototype.feed = function (bytes, t) {
    var out = [], list = split(bytes);
    for (var k = 0; k < list.length; k++) { var m = read(list[k]); if (m) this.one(m, t || 0, out); }
    return out;
  };
  Mpk.prototype.one = function (m, t, out) {
    var pressed = m.kind === "note" || m.kind === "pc" || (m.kind === "cc" && m.raw > 0);
    if (this.asking === "pads") {
      if (!pressed || this.heard.some(function (p) { return same(p, m); })) return;
      this.heard.push({ kind: m.kind, ch: m.ch, num: m.num });
      if (this.heard.length === PADS) { this.taught = this.heard; this.asking = null; }
      out.push({ do: "taught", n: this.heard.length });
      return;
    }
    var p = this.padOf(m);
    if (p >= 0) {
      if (pressed) { out.push({ do: "pad", i: p, v: m.v }); if (this.machine(t)) { this.runs = []; out.push({ do: "machine" }); } }
      return;
    }
    if (m.kind === "bend") { out.push({ do: "bend", v: m.v }); return; }
    if (m.kind === "cc") {
      if (m.num >= 70 && m.num < 78) out.push({ do: "knob", i: m.num - 70, v: m.v });
      else if (m.num === 1) out.push({ do: "mod", v: m.v });
      else if (m.num === 64) out.push({ do: "pedal", down: m.raw >= 64 });
      return;
    }
    // A pad nobody taught: the drum channel with other notes, or a program change past sixteen.
    if ((m.kind === "note" && m.ch === 9) || m.kind === "pc") { out.push({ do: "stranger" }); return; }
    if (m.ch === 9) return;
    if (m.kind === "note") {
      if (this.asking === "first") { this.base = m.num; this.asking = null; out.push({ do: "first", base: this.base }); }
      var i = m.num - this.base;
      if (i < 0 || i >= KEYS) { // the OCT buttons moved it: follow, whole octaves only
        var oct = i < 0 ? Math.floor(i / 12) : Math.ceil((i - KEYS + 1) / 12);
        this.base += 12 * oct; i -= 12 * oct; out.push({ do: "octave", base: this.base });
      }
      out.push({ do: "key", i: i, note: m.num, v: m.v });
      if (this.machine(t)) { this.runs = []; out.push({ do: "machine" }); }
    } else if (m.kind === "off") out.push({ do: "up", i: m.num - this.base, note: m.num });
  };

  var api = { KEYS: KEYS, LOWEST: LOWEST, split: split, read: read, Mpk: Mpk };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.PLAY_MIDI = api;
})(typeof window !== "undefined" ? window : globalThis);
