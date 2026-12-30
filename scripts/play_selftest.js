#!/usr/bin/env node
/**
 * Self-test of the play-along page (docs/play/). No packages, no browser:
 *   node scripts/play_selftest.js
 *
 * The keyboard messages are not invented. DUMP is the settings block a real
 * AKAI MPK mini mk3 sent about itself, captured with aseqdump and published in
 * https://joonas.fi/2021/02/reverse-engineering-midi-devices-akai-mpk-mini-mk3/
 * The test reads the channels and numbers out of it and plays those.
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.resolve(__dirname, ".."), PLAY = path.join(ROOT, "docs", "play");
const M = require(path.join(PLAY, "midi.js")), P = require(path.join(PLAY, "score.js")), { Band } = require(path.join(PLAY, "sound.js"));

let good = 0, bad = 0;
function is(name, ok, got) { if (ok) good++; else { bad++; console.log("  FAIL " + name + (got === undefined ? "" : "  got " + JSON.stringify(got))); } }
function same(name, got, want) { is(name, JSON.stringify(got) === JSON.stringify(want), got); }
function group(name) { console.log("· " + name); }

/* ───────── the real keyboard's own settings ───────── */
const DUMP = Buffer.from((
  "47 00 49 67 01 76 01 50 47 4d 3a 4d 50 43 00 00 00 00 00 00 00 00 00 09 01 00 04 00 00 04 00 00" +
  "00 03 00 78 00 00 00 00 02 01 01 24 00 10 25 01 11 26 02 12 27 03 13 28 04 14 29 05 15 2a 06 16" +
  "2b 07 17 2c 08 18 2d 09 19 2e 0a 1a 2f 0b 1b 30 0c 1c 31 0d 1d 32 0e 1e 33 0f 1f 00 46 00 7f 51" +
  "4c 49 4e 4b 35 00 00 00 00 00 00 00 00 00 00 00 47 00 7f 51 4c 49 4e 4b 36 00 00 00 00 00 00 00" +
  "00 00 00 00 48 00 7f 51 4c 49 4e 4b 37 00 00 00 00 00 00 00 00 00 00 00 49 00 7f 51 4c 49 4e 4b" +
  "38 00 00 00 00 00 00 00 00 00 00 00 4a 00 7f 51 4c 49 4e 4b 31 00 00 00 00 00 00 00 00 00 00 00" +
  "4b 00 7f 51 4c 49 4e 4b 32 00 00 00 00 00 00 00 00 00 00 00 4c 00 7f 51 4c 49 4e 4b 33 00 00 00" +
  "00 00 00 00 00 00 00 00 4d 00 7f 51 4c 49 4e 4b 34 00 00 00 00 00 00 00 00 00 00 0c").replace(/\s+/g, ""), "hex");
const real = {
  name: DUMP.subarray(7, 23).toString("latin1").replace(/\0+$/, ""), padCh: DUMP[23], keyCh: DUMP[25],
  pads: Array.from({ length: 16 }, (_, i) => ({ note: DUMP[43 + 3 * i], pc: DUMP[44 + 3 * i], cc: DUMP[45 + 3 * i] })),
  knobs: Array.from({ length: 8 }, (_, i) => { const o = 91 + 20 * i; return { mode: DUMP[o], cc: DUMP[o + 1], min: DUMP[o + 2], max: DUMP[o + 3], name: DUMP.subarray(o + 4, o + 10).toString("latin1") }; }),
};
group("what a real MPK mini mk3 says about itself");
is("the block is whole", DUMP.length === 252, DUMP.length);
same("its program", real.name, "PGM:MPC");
same("pads speak on channel 10, keys on channel 1", [real.padCh, real.keyCh], [9, 0]);
same("pad notes run 36 to 51", real.pads.map(p => p.note), Array.from({ length: 16 }, (_, i) => 36 + i));
same("knobs are controllers 70 to 77", real.knobs.map(k => k.cc), [70, 71, 72, 73, 74, 75, 76, 77]);
is("every knob sends a position, 0 to 127", real.knobs.every(k => k.mode === 0 && k.min === 0 && k.max === 127), real.knobs);
is("the knob names line up", real.knobs.every(k => /^QLINK/.test(k.name)), real.knobs.map(k => k.name));

group("reading those messages");
{
  const k = new M.Mpk(); let at = 0; const say = (...b) => k.feed(Uint8Array.from(b), at += 211);
  real.pads.forEach((p, i) => {
    same("pad " + (i + 1) + " as a note", say(0x90 | real.padCh, p.note, 100), [{ do: "pad", i: i % 8, v: 100 / 127 }]);
    same("pad " + (i + 1) + " held: pressure is quiet", say(0xd0 | real.padCh, 64), []);
    same("pad " + (i + 1) + " let go", say(0x80 | real.padCh, p.note, 0), []);
    same("pad " + (i + 1) + " as a program change", say(0xc0 | real.padCh, p.pc), [{ do: "pad", i: i % 8, v: 0.8 }]);
    same("pad " + (i + 1) + " as a controller", say(0xb0 | real.padCh, p.cc, 127), [{ do: "pad", i: i % 8, v: 1 }]);
    same("pad " + (i + 1) + " controller let go", say(0xb0 | real.padCh, p.cc, 0), []);
    at += 37 * i; // a hand is never even
  });
  real.knobs.forEach((n, i) => same("knob " + (i + 1), say(0xb0 | real.keyCh, n.cc, 64), [{ do: "knob", i, v: 64 / 127 }]));
  same("stick to the right", say(0xe0, 127, 127), [{ do: "bend", v: 1 }]);
  same("stick at rest", say(0xe0, 0, 64), [{ do: "bend", v: 0 }]);
  same("stick up", say(0xb0, 1, 127), [{ do: "mod", v: 1 }]);
  same("a pedal", say(0xb0, 64, 127), [{ do: "pedal", down: true }]);
  for (let n = 48; n <= 72; n++) { at += 13 * n; same("key " + (n - 47), say(0x90, n, 95).concat(say(0x80, n, 0)), [{ do: "key", i: n - 48, note: n, v: 95 / 127 }, { do: "up", i: n - 48, note: n }]); }
  // The four keys and offs of a real MPK Mini Play mk3 log (rppicomidi/EZ_USB_MIDI_HOST, issue 7).
  same("a real key log", [[0x90, 48, 95], [0x90, 50, 101], [0x80, 50, 0], [0x80, 48, 0]].flatMap(b => say(...b)).map(a => a.do + a.i), ["key0", "key2", "up2", "up0"]);
  same("note on with velocity 0 lets go", say(0x90, 60, 0), [{ do: "up", i: 12, note: 60 }]);
  same("clock and sensing are quiet", [say(0xf8), say(0xfe)], [[], []]);
  same("two messages in one event", say(0x90, 60, 80, 0x90, 64, 80).map(a => a.i), [12, 16]);
  same("the settings block itself is quiet", k.feed(Buffer.concat([Buffer.from([0xf0]), DUMP, Buffer.from([0xf7])]), 9e5), []);
  same("a cut message is quiet", say(0x90, 60), []);
}
group("octave buttons, other settings, machines");
{
  let k = new M.Mpk();
  same("one octave down follows", k.feed([0x90, 36, 90], 0), [{ do: "octave", base: 36 }, { do: "key", i: 0, note: 36, v: 90 / 127 }]);
  same("and stays", k.feed([0x90, 60, 90], 333).map(a => a.i), [24]);
  same("back up follows", k.feed([0x90, 72, 90], 700)[0], { do: "octave", base: 48 });
  for (let n = 0; n < 128; n++) { k = new M.Mpk(); const a = k.feed([0x90, n, 90], 0).pop(); is("note " + n + " lands on a key", a.i >= 0 && a.i < 25 && (n - k.base) === a.i && (k.base - 48) % 12 === 0, a); }
  k = new M.Mpk(); k.ask("first"); same("first key asked and set", k.feed([0x90, 60, 90], 0)[0], { do: "first", base: 60 });
  k = new M.Mpk(); same("an unknown pad says so", k.feed([0x99, 60, 90], 0), [{ do: "stranger" }]);
  k.ask("pads"); let n = 0; [60, 61, 61, 62, 63, 64, 65, 66, 67].forEach((x, i) => { const a = k.feed([0x99, x, 90], i * 300 + i * i * 17); if (a.length) n = a[0].n; k.feed([0x89, x, 0], i * 300 + 90); });
  same("eight pads taught, a double hit ignored", [n, k.taught.length, k.asking], [8, 8, null]);
  same("then they answer", k.feed([0x99, 63, 127], 9000), [{ do: "pad", i: 3, v: 1 }]);
  same("and survive a reload", new M.Mpk(JSON.parse(JSON.stringify(k.save()))).feed([0x99, 67, 127], 0), [{ do: "pad", i: 7, v: 1 }]);
  k = new M.Mpk(); same("an arpeggiator is spotted once", Array.from({ length: 10 }, (_, i) => k.feed([0x90, 60 + i % 3, 90], 125 * i)).flat().filter(a => a.do === "machine").length, 1);
  k = new M.Mpk(); let t = 0, seed = 7; const human = Array.from({ length: 400 }, () => { seed = seed * 16807 % 2147483647; t += 250 + (seed / 2147483647 - 0.5) * 60; return k.feed([0x90, 60, 90], t); }).flat().filter(a => a.do === "machine").length;
  is("400 even human notes are not a machine", human === 0, human);
}

/* ───────── the lessons ───────── */
group("the lessons");
P.SONGS.forEach(s => {
  is(s.id + " has notes and fits its bars", s.notes.length > 10 && Number.isInteger(s.length / s.beats), s.length);
  is(s.id + " stays on 25 keys and 4 pads", s.notes.every(n => n.k === undefined ? n.p >= 0 && n.p < 4 : n.k >= 0 && n.k < 25));
  is(s.id + " gives every key a finger", s.notes.every(n => n.k === undefined || (n.f >= 1 && n.f <= 5)));
  // One hand: a chord's fingers rise with its keys, and no two notes at once share a finger.
  const by = {}; s.notes.filter(n => n.k !== undefined).forEach(n => (by[n.t] = by[n.t] || []).push(n));
  is(s.id + " can be fingered", Object.values(by).every(g => g.every((n, i) => !i || (n.k > g[i - 1].k && n.f > g[i - 1].f)) && g[g.length - 1].k - g[0].k <= 12));
  is(s.id + " asks no double hit in one place", s.notes.every((n, i) => !s.notes.some((m, j) => j !== i && m.t === n.t && P.lane(m) === P.lane(n))));
});
{
  const tune = id => P.SONGS.find(s => s.id === id).notes.map(n => n.k - 12);
  same("Ode to Joy opens as Beethoven wrote it", tune("ode").slice(0, 15), [4, 4, 5, 7, 7, 5, 4, 2, 0, 0, 2, 4, 4, 2, 2]);
  same("Au clair de la lune", tune("lune").slice(0, 11), [0, 0, 0, 2, 4, 2, 0, 4, 2, 2, 0]);
  same("Frère Jacques", tune("jacques").slice(8, 26), [4, 5, 7, 4, 5, 7, 7, 9, 7, 5, 4, 0, 7, 9, 7, 5, 4, 0]);
  same("Mountain King, first phrase in A minor", tune("king").slice(0, 13), [-3, -1, 0, 2, 4, 0, 4, 3, -1, 3, 2, -2, 2]);
  is("a bar that does not add up is refused", (() => { try { P.write("C4*1^1 C4*2^1 | C4*4^1", 4); return false; } catch (e) { return /bar 1 holds 3 beats/.test(e.message); } })());
}

/* ───────── the judge ───────── */
group("the judge");
function play(song, speed, err, opt = {}) { // a robot that lands err() seconds away from every note
  const k = new P.Take(song, "time", speed, opt.lag || 0), hits = k.notes.map(n => ({ ln: n.lane, b: n.t + err(n) / k.spb })).sort((a, b) => a.b - b.b);
  hits.forEach(h => { k.pass(h.b); k.hit(h.ln, h.b); }); k.pass(song.length + 9); return k;
}
P.SONGS.forEach(s => [0.4, 1, 1.2].forEach(v => {
  const r = P.reading(play(s, v, () => 0)); is(s.id + " at " + v + ": a perfect robot is perfect", r.right === 1 && r.missed === 0 && r.slips === 0 && r.bits < 1e-9 && r.worst === null, r);
}));
let sd = 11; const rnd = () => { sd = sd * 16807 % 2147483647; return sd / 2147483647; }, gauss = s => s * Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
{
  const ode = P.SONGS.find(s => s.id === "ode"), king = P.SONGS.find(s => s.id === "king");
  let r = P.reading(play(ode, 0.6, () => 0.04)); is("always 40 ms late reads +40 and no spread", Math.abs(r.mean - 0.04) < 1e-9 && r.spread < 1e-9 && r.right === 1, r);
  r = P.reading(play(ode, 0.6, () => 0.04, { lag: 0.04 })); is("the delay comes off", Math.abs(r.mean) < 1e-9, r.mean);
  r = P.reading(play(ode, 0.6, () => 0.3)); is("300 ms late is missed", r.hit === 0 && r.missed === ode.notes.length, r);
  const k = new P.Take(ode, "time", 1); same("a wrong key names the right one", (() => { const h = k.hit(13, 0.02); return [h.ok, h.slip.wanted, h.slip.played]; })(), [false, 16, 13]);
  is("and the right key still counts after it", k.hit(16, 0.05).ok);
  is("a hit in a rest is a slip with nothing wanted", k.hit(16, 0.5).slip.wanted === null);
  is("ten in a row double the points", (() => { const x = play(king, 0.5, () => 0); return x.points === 10 * 100 + 10 * 200 + 10 * 300 + (king.notes.length - 30) * 400 && x.best === king.notes.length; })(), play(king, 0.5, () => 0).points);
  // One key, two notes: no hit can ever belong to both.
  P.SONGS.forEach(s => [0.4, 1, 1.2].forEach(v => { const x = new P.Take(s, "time", v), last = {}; is(s.id + " at " + v + ": windows never touch", x.notes.every(n => { const b = last[n.lane]; last[n.lane] = n; return !b || (b.w + n.w) < (n.t - b.t) * x.spb; })); }));
}
group("waiting for the player");
{
  const c = P.SONGS.find(s => s.id === "chords"), k = new P.Take(c, "wait", 1);
  same("a chord in any order", [16, 9, 12].map(l => k.hit(l, 0).ok).concat(k.at), [true, true, true, 1]);
  is("a wrong key does not move on", !k.hit(20, 0).ok && k.at === 1);
  is("time alone never ends it", k.pass(1e6).length === 0 && !k.over);
  k.groups.slice(1).forEach(g => g.notes.forEach(n => k.hit(n.lane, 0)));
  is("the last note ends it", k.over); const r = P.reading(k); is("one group of " + k.groups.length + " was not clean", Math.abs(r.right - (1 - 1 / k.groups.length)) < 1e-9, r.right);
  const o = new P.Take(P.SONGS[0], "wait", 1); o.hit(24, 0); is("one far key is a slip", o.octaveOff() === 0); o.hit(24, 0); same("the same key an octave up, twice, is the OCT button", o.octaveOff(), 12);
}
group("timing entropy");
{
  const H = (n, f) => { let a = 0; for (let i = 0; i < 400; i++) a += P.entropy(Array.from({ length: n }, f)); return a / 400; };
  const even = H(62, () => (rnd() - 0.5) * 2 * P.WIDE), s30 = H(62, () => gauss(0.03)), s15 = H(62, () => gauss(0.015));
  is("random hits read close to 4 bits", Math.abs(even - 4) < 0.08, even);
  is("a 30 ms hand reads its Gaussian, 2.6 bits", Math.abs(s30 - Math.log2(0.03 / P.SLOT * Math.sqrt(2 * Math.PI * Math.E))) < 0.1, s30);
  is("a better hand reads lower", s15 < s30 - 0.7, s15);
  is("a steady hand is 0 bits, wherever it lands", [0, 0.01, 0.02, -0.0371].every(m => P.entropy([m, m, m, m + 1e-12]) < 1e-9));
  same("the drawn slots are centred on the beat", P.slots([0, 0.009, -0.009, 0.16, -0.16]).map((c, i) => c && [i, c]).filter(Boolean), [[0, 1], [8, 3], [16, 1]]);
}
group("the two worst bars");
{
  const s = P.SONGS.find(x => x.id === "ode"), k = new P.Take(s, "time", 1);
  k.notes.forEach(n => { k.pass(n.t); const b = Math.floor(n.t / 4); if (b === 11) k.hit(n.lane + 1 > 24 ? 0 : n.lane + 1, n.t); else k.hit(n.lane, n.t); }); k.pass(999);
  const w = P.reading(k).worst; is("bar 12 is in them", w[0] <= 11 && w[1] >= 12, w);
  const l = P.section(s, w[0], w[1], 4); is("looped four times it is eight bars", l.bars === 8 && l.notes.length === 4 * s.notes.filter(n => n.t >= w[0] * 4 && n.t < w[1] * 4).length, l.bars);
}

/* ───────── MIDI files ───────── */
group("MIDI files");
{
  const vlq = n => { const b = [n & 127]; while (n >>= 7) b.unshift(n & 127 | 128); return b; }, u32 = n => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255], str = s => [...s].map(c => c.charCodeAt(0));
  const trk = ev => { const b = ev.flatMap(([dt, ...m]) => [...vlq(dt), ...m]); return [...str("MTrk"), ...u32(b.length), ...b]; };
  const tempo = [0, 0xff, 0x51, 3, 0x06, 0xa2, 0x5e], end = [0, 0xff, 0x2f, 0]; // 138 beats a minute
  const lead = trk([[0, 0xff, 3, 4, ...str("lead")], [1920, 0x90, 64, 90], [240, 0x80, 64, 0], [0, 0x90, 95, 90], [240, 95, 0], [0, 40, 90], [480, 40, 0], end]); // running status, and off as velocity 0
  const drums = trk([[1920, 0x99, 36, 100], [10, 0x89, 36, 0], [470, 0x99, 38, 100], [10, 0x89, 38, 0], end]);
  const file = Uint8Array.from([...str("MThd"), ...u32(6), 0, 1, 0, 3, 480 >> 8, 480 & 255, ...trk([tempo, [0, 0xff, 0x58, 4, 4, 2, 24, 8], end]), ...lead, ...drums]);
  const f = P.parseSmf(file);
  is("tempo, metre and parts", Math.abs(f.bpm - 138) < 0.01 && f.beats === 4 && f.tracks.length === 2 && f.tracks[0].name === "lead", f);
  same("notes and lengths", f.tracks[0].notes.map(n => [n.t, n.d, n.n]), [[4, 0.5, 64], [4.5, 0.5, 95], [5, 1, 40]]);
  same("it picks the melody", P.bestTrack(f), 0);
  const s = P.fromSmf(f, 0, "x"); is("empty bar skipped, all on 25 keys, folds counted", s.notes[0].t === 0 && s.notes.every(n => n.k >= 0 && n.k < 25) && s.folded === 2 && s.auto.length === 2, s);
  const sysex = Uint8Array.from([...str("MThd"), ...u32(6), 0, 0, 0, 1, 480 >> 8, 480 & 255, ...trk([[0, 0xf0, 3, 0x43, 0x12, 0xf7], [0, 0x90, 60, 90], [480, 0x80, 60, 0], end])]);
  same("a maker's own message is stepped over, whole", P.parseSmf(sysex).tracks[0].notes.map(n => [n.t, n.d, n.n]), [[0, 1, 60]]);
  is("folding keeps the note's name", s.notes.every((n, i) => (n.k + s.low) % 12 === [64, 95, 40][i] % 12));
  same("a drum part goes to the pads", P.fromSmf(f, 1, "x").notes.map(n => n.p), [0, 1]);
  [[], [1, 2, 3], [...file].slice(0, 40), str("MThd")].forEach((b, i) => is("damaged file " + i + " is refused", (() => { try { P.parseSmf(Uint8Array.from(b)); return false; } catch (e) { return !!e.message; } })()));
}

/* ───────── the sound ───────── */
group("the sound");
{
  const sr = 48000, run = (cmds, sec) => { const b = new Band(sr), n = Math.round(sr * sec), L = new Float32Array(n), R = new Float32Array(n); cmds.forEach(c => b.cmd(c)); for (let i = 0; i < n; i += 128) b.process(L.subarray(i, i + 128), R.subarray(i, i + 128), Math.min(128, n - i)); return { L, R, b }; };
  const peak = a => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0), power = (L, f, a, b) => { let s = 0, c = 0; for (let i = a; i < b; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i - a) / (b - a)); s += w * L[i] * Math.sin(2 * Math.PI * f * i / sr); c += w * L[i] * Math.cos(2 * Math.PI * f * i / sr); } return s * s + c * c; };
  ["ep", "whine", "acid"].forEach(voice => [48, 60, 72].forEach(n => {
    const { L } = run([{ c: "on", n, v: 0.8, voice, id: 1 }], 0.6), f = Band.hz(n), here = power(L, f, 4800, 24000);
    is(voice + " plays note " + n + " in tune", here > 20 * power(L, f * 2 ** (1 / 12), 4800, 24000) && here > 20 * power(L, f / 2 ** (1 / 12), 4800, 24000) && peak(L) > 0.05, peak(L));
  }));
  const all = run([60, 64, 67, 71, 74, 76].map((n, i) => ({ c: "on", n, v: 1, voice: "ep", id: i })).concat([0, 1, 2, 3].map(p => ({ c: "drum", p, v: 1 })), { c: "on", voice: "bass", n: 33, v: 1, d: 0.5 }), 1);
  is("everything at once neither clips nor breaks", peak(all.L) < 0.93 && all.L.every(Number.isFinite), peak(all.L));
  same("a command lands on its frame", run([{ c: "tick", v: 1, at: 4800 }], 0.2).L.findIndex(x => Math.abs(x) > 1e-5), 4801);
  is("a key let go falls silent", peak(run([{ c: "on", n: 60, v: 1, voice: "ep", id: 1 }, { c: "off", id: 1, at: 4800 }], 2).L.subarray(80000)) < 1e-3);
  is("stop empties the band", (() => { const { b } = run([{ list: [{ c: "drum", p: 0, v: 1, at: 9e6 }] }, { c: "clear" }], 0.1); return b.queue.length === 0; })());
}

/* ───────── the stage ───────── */
group("the stage");
{
  // A canvas that remembers what it was asked to draw. The pictures are looked at by people; this checks what must hold in all of them.
  const calls = [], paper = () => { const g = new Proxy({}, { get: (o, k) => k in o ? o[k] : k === "measureText" ? () => ({ width: 40 }) : /^create/.test(k) ? () => ({ addColorStop(at, c) { if (!(at >= 0 && at <= 1) || /NaN/.test(c)) calls.push(["bad stop", at, c]); } }) : (...a) => { if (a.some(x => typeof x === "number" && !Number.isFinite(x))) calls.push(["not a number", k, a]); if (k === "fillText") calls.push(["text", a[0]]); }, set: (o, k, v) => { if (/NaN|undefined/.test(String(v))) calls.push(["bad ink", k, v]); o[k] = v; return true; } }); return { width: 0, height: 0, getContext: () => g }; };
  const CR = JSON.parse(fs.readFileSync(path.join(ROOT, "piano", "palette_allowlist.json"), "utf8")).pitch_crayons, crayons = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].map(k => CR[k].rgb);
  const { Stage, lift, luma } = require(path.join(PLAY, "stage.js")), ink = { ground: [8, 9, 26], fg: [228, 227, 245], muted: [141, 140, 176], mint: [69, 224, 168], violet: [139, 92, 246], fail: [255, 107, 107], pad: [220, 220, 228] };
  [[390, 700], [744, 752], [1440, 840], [2400, 900], [844, 390]].forEach(([w, h]) => [{ keys: true, pads: false }, { keys: false, pads: true }, { keys: true, pads: true }].forEach(what => {
    const st = new Stage(paper(), paper, { ink, crayons }), L = st.layout(w, h, 2, what, 96), lanes = [...(what.keys ? Array(25).keys() : []), ...(what.pads ? [100, 101, 102, 103] : [])], where = w + "x" + h + JSON.stringify(what);
    is(where + " a finger on a lane plays that lane", lanes.every(l => { const b = st.lane(l); return st.at(b.x + b.w / 2, L.y + L.kh * (b.black ? 0.3 : 0.8)) === l; }));
    is(where + " the road leaves the keys on the lane it came from", lanes.every(l => { const b = st.lane(l); return Math.abs(st.xAt(b.x, st.far(0)) - b.x) < 1e-9; }) && Math.abs(st.yAt(st.far(0)) - L.y) < 1e-9);
    is(where + " a later note is further up", [0.1, 0.4, 0.8, 1].every((u, i, a) => st.yAt(st.far(u)) < (i ? st.yAt(st.far(a[i - 1])) : L.y)) && Math.abs(st.yAt(st.far(1)) - L.top) < 1e-6);
    is(where + " everything fits", lanes.every(l => { const b = st.lane(l); return b.x >= -0.5 && b.x + b.w <= w + 0.5; }) && L.kh < h * 0.4, [L.x, L.wide, L.kh]);
    const s = P.SONGS.find(x => x.hasKeys === what.keys && x.hasPads === what.pads); calls.length = 0;
    for (let pos = -4; pos < s.length + 1; pos += 0.37) st.draw({ pos, beats: s.beats, length: s.length, span: 5, bar: i => i + 1, say: l => "n" + l, hint: () => "A", heat: 2, now: 1000, count: pos < 0 ? "3" : "", beat: 0.4, dim: 0.5, word: { lane: lanes[0], text: "yes", ok: true, at: 800 }, sparks: [{ lane: lanes[1], at: 900, ok: true }], lit: { [lanes[2]]: 1 }, held: { [lanes[3]]: 1 },
      notes: s.notes.map((n, i) => ({ lane: P.lane(n), t: n.t, d: n.k === undefined ? 0 : n.d, name: "C", finger: "1", state: n.t < pos ? ["hit", "missed"][i % 2] : "" })) });
    same(where + " no frame draws with a broken number", calls.filter(c => c[0] !== "text").slice(0, 3), []); is(where + " and it writes the names", calls.some(c => c[0] === "text" && c[1] === "3"));
  }));
  is("lifting a crayon keeps its hue and makes it readable", crayons.every(c => { const l = lift(c, ink.fg, 0.3), top = a => a.indexOf(Math.max(...a)); return luma(l) >= 0.3 && (luma(c) < 0.3 || l === c || luma(l) === luma(c)) && top(l) === top(c); }));
  // Until the picture of the keys arrives, plain ones stand in: every white key first, then the black ones on top.
  { const st = new Stage(paper(), paper, { ink, crayons }), L = st.layout(1440, 840, 1, { keys: true, pads: false }, 96), tall = []; st.strip({ fillRect: (x, y, w, h) => tall.push(h) }, 0, L.keyX, L.y, L.keyW, L.kh);
    is("the plain keys keep their black ones on top", tall.length === 25 && tall.slice(0, 15).every(h => h > L.kh * 0.9) && tall.slice(15).every(h => h < L.kh * 0.6), tall.map(Math.round)); }
  is("no colour is born in stage.js", !/#[0-9a-f]{6}\b|rgba?\(\s*\d+\s*,\s*[1-9]/i.test(fs.readFileSync(path.join(PLAY, "stage.js"), "utf8")));
}

/* ───────── the words and the page ───────── */
group("the words and the page");
{
  const packs = {}, box = { I18N: { extend: p => Object.assign(packs, p) } }; vm.runInNewContext(fs.readFileSync(path.join(PLAY, "words.js"), "utf8"), box);
  const en = packs.en, fr = packs.fr, holes = s => (s.match(/\{\w+\}/g) || []).sort().join();
  same("English and French hold the same lines", Object.keys(en).filter(k => !(k in fr)).concat(Object.keys(fr).filter(k => !(k in en))), []);
  same("with the same blanks", Object.keys(en).filter(k => holes(en[k]) !== holes(fr[k])), []);
  const html = fs.readFileSync(path.join(PLAY, "index.html"), "utf8"), app = fs.readFileSync(path.join(PLAY, "app.js"), "utf8"), hub = fs.readFileSync(path.join(ROOT, "docs", "i18n.js"), "utf8");
  const asked = [...html.matchAll(/data-i18n(?:-\w+)?="(\w+)"/g)].map(m => m[1]).concat([...app.matchAll(/"(play[A-Z]\w*)"/g)].map(m => m[1]));
  same("every line asked for exists", [...new Set(asked)].filter(k => !(k in en) && !hub.includes(k + ":") && !/_$|^playPad$|^playDot$/.test(k)), []);
  P.SONGS.forEach(s => is(s.id + " has a name and a tip", en["playSong_" + s.id] && en["playTip_" + s.id]));
  const pin = JSON.parse(fs.readFileSync(path.join(ROOT, "piano", "palette_allowlist.json"), "utf8")).pitch_crayons, mine = JSON.parse(/var CRAYONS = (\[\[.*?\]\]);/.exec(app)[1]);
  same("the twelve crayons are Piano-crayon's", mine, ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].map(k => pin[k].rgb));
  ["midi.js", "score.js", "sound.js", "stage.js", "app.js", "words.js", "play.css", "keys.webp", "pads.webp"].forEach(f => is("the page loads " + f, html.includes('"' + f + '"') && fs.existsSync(path.join(PLAY, f))));
  is("nothing is fetched from anywhere else", ![html, app, fs.readFileSync(path.join(PLAY, "sound.js"), "utf8")].some(s => /fetch\(|XMLHttpRequest|sendBeacon|<script[^>]+https?:/.test(s)));
}

console.log("\nplay-along self-test: " + good + " passed, " + bad + " failed");
process.exit(bad ? 1 : 0);
