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

let good = 0, bad = 0; const later = []; // checks that wait for an answer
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
  [[], [1, 2, 3], [...file].slice(0, 40), str("MThd")].forEach((b, i) => is("damaged file " + i + " is refused, in words the page has", (() => { try { P.parseSmf(Uint8Array.from(b)); return false; } catch (e) { return /^playSmf/.test(e.why); } })()));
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

/* ───────── any song: the ear ───────── */
const H = require(path.join(PLAY, "hear.js")), C = require(path.join(PLAY, "climb.js")), D = require(path.join(PLAY, "deck.js"));
// Made-up songs, so every chord is known. The page's own band plays them, a second of silence or less comes first.
// A waltz with a hit on every half beat can also be counted in twos of one and a half: `told` is the press of "In 3" that settles it.
const TUNES = [
  { M: 4, bpm: 96, key: 0, round: [0, 7, 21, 5] }, { M: 4, bpm: 128, key: 21, round: [21, 5, 0, 7] }, { M: 4, bpm: 74, key: 14, round: [14, 19, 21, 14] },
  { M: 3, bpm: 110, key: 7, round: [7, 0, 2, 7], told: 3 }, { M: 3, bpm: 156, key: 21, round: [21, 14, 16, 21], told: 3 }, { M: 4, bpm: 142, key: 16, round: [16, 0, 7, 2] }, { M: 4, bpm: 88, key: 10, round: [10, 10, 3, 5] },
].map(o => ({ ...o, spb: 60 / o.bpm, lead: 0.3 + o.bpm / 300, bars: Array.from({ length: 16 }, (_, b) => [{ at: 0, d: o.M, c: o.round[b % 4] }]) }));
const SR = 22050;
function render(s) {
  const b = new Band(SR), n = Math.ceil((s.lead + s.bars.length * s.M * s.spb + 0.5) * SR), L = new Float32Array(n), R = new Float32Array(n);
  b.cmd({ list: C.band({ beats: s.M, spb: s.spb, key: s.key, bars: s.bars }).map((e, i) => { const at = Math.round((s.lead + e.t * s.spb) * SR); return e.p !== undefined ? { c: "drum", p: e.p, v: e.v, auto: true, at } : { c: "on", n: e.n, v: e.v, voice: e.voice || "ep", d: e.d * s.spb, auto: true, id: "x" + i, at }; }) });
  for (let i = 0; i < n; i += 1024) b.process(L.subarray(i, i + 1024), R.subarray(i, i + 1024), Math.min(1024, n - i));
  return L;
}
const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
group("a song that isn't playing: the whole of it, heard first");
const heard = TUNES.map(s => {
  const x = render(s), ear = new H.Ear(SR); ear.push(x); const r = H.read(ear, { count: s.told }), who = s.bpm + " bpm in " + s.M; s.x = x;
  is(who + " its tempo", r && Math.abs(r.bpm / s.bpm - 1) < 0.02, r && r.bpm); is(who + " its bars have " + s.M + " beats", r && r.beats === s.M, r && r.beats); if (!r) return 0;
  let near = 0, right = 0, ones = 0; const all = s.bars.length * s.M, at = t => r.times.reduce((a, b) => Math.abs(b - t) < Math.abs(a - t) ? b : a);
  for (let k = 0; k < all; k++) { const t = s.lead + k * s.spb, i = r.times.indexOf(at(t)); near += Math.abs(r.times[i] - t) < 0.05; right += r.chords[i] && H.most(r.chords[i]) === s.round[Math.floor(k / s.M) % 4] ? 1 : 0; if (k % s.M === 0) ones += (i - r.first) % r.beats === 0 ? 1 : 0; }
  is(who + " its beats, within 50 ms", near / all > 0.95, near / all); is(who + " its first beats", ones / s.bars.length > 0.9, ones / s.bars.length); is(who + " its chords", right / all > 0.9, right / all); return right / all;
});
console.log("  chords right: " + (100 * mean(heard)).toFixed(1) + "% of the beats of " + TUNES.length + " songs");
is("a minute of silence is not a song", (() => { const e = new H.Ear(SR); e.push(new Float32Array(SR * 20)); const r = H.read(e); return !r || r.chords.every(c => H.most(c) === H.NONE); })());

group("a song that is playing now: heard as it goes");
TUNES.slice(0, 5).forEach(s => {
  const who = s.bpm + " bpm in " + s.M, L = new H.Live(SR), off = [], said = new Map(); let lock = 0;
  for (let i = 0; i + 1024 <= s.x.length; i += 1024) {
    L.push(s.x.subarray(i, i + 1024)); const fresh = L.think(1e9, () => 0), t = L.ear.seconds; if (!L.at) continue; if (!lock) { lock = t; if (s.told) { L.meter(s.told); continue; } }
    const p = L.pos(t), d = p - (t - s.lead) / s.spb, k = Math.round(d); if (t > 15) off.push([Math.abs(d - k) * s.spb, ((k % s.M) + s.M) % s.M === 0]);
    if (fresh) { const b = Math.floor(p / L.beats) + 1, bars = L.chart(b + 1); said.set(b, [bars[b][0].c, k, t]); }
  }
  is(who + " finds the beat in nine seconds", lock && lock < 9, lock); is(who + " is on it after fifteen, within 60 ms", off.filter(o => o[0] < 0.06).length / off.length > 0.95, off.filter(o => o[0] < 0.06).length / off.length);
  is(who + " knows where a bar starts", off.filter(o => o[1]).length / off.length > 0.95, off.filter(o => o[1]).length / off.length);
  const loop = s.lead + 9 * s.M * s.spb, late = [...said].filter(([b, v]) => v[2] > loop && b * s.M - v[1] < 16 * s.M);
  is(who + " names the next chord before it comes, once the round was heard", late.length > 2 && late.filter(([b, v]) => v[0] === s.round[(((b * s.M - v[1]) / s.M) % 4 + 4) % 4]).length / late.length > 0.85, late.map(([b, v]) => v[0]));
});

group("a song that runs for hours, stops, and starts again");
{
  const s = TUNES[0], from = Math.round(s.lead * SR), len = Math.round(16 * s.M * s.spb * SR), body = s.x.subarray(from, from + len), hear = (L, x, each) => { for (let i = 0; i + 1024 <= x.length; i += 1024) { L.push(x.subarray(i, i + 1024)); L.think(1e9, () => 0); if (each) each(); } };
  const L = new H.Live(SR); let most = 0, onsets = 0; for (let k = 0; k < 6; k++) hear(L, body, () => { most = Math.max(most, L.ear.frames.length); onsets = Math.max(onsets, L.ear.env.n); });
  is("four minutes in, it holds on to little more than a minute", L.ear.seconds > 230 && most < 100 * 11 && onsets < 100 * 100, [L.ear.seconds, most, onsets]); is("and still has the beat and the chords", L.at && Math.abs(L.bpm / s.bpm - 1) < 0.02 && s.round.includes(H.most(L.G[L.G.length - 4])), L.bpm);
  const beats = L.G.length; hear(L, new Float32Array(SR * 3)); is("silence is known as silence", L.quiet); hear(L, s.x.subarray(0, 12 * SR)); const M = L.beats;
  is("after a silence only the new song is known", L.at && L.known > beats && L.G.length - L.known < 24, [L.known, L.G.length, beats]); is("and the next chords come from that song alone", L.chart(Math.floor(L.G.length / M) + 3).slice(-3).every(b => b[0].p > 0));
  const K = new H.Live(SR); hear(K, body.subarray(0, 20 * SR)); const old = K.G.map(H.most), r = K.last, n = r.times.length - 1, k = Math.round(K.pos(r.times[n])); K.lock(r, k - 1, K.ear.seconds, 1); same("a bar counted from another beat keeps the chords heard before", K.G.slice(0, 20).map(H.most), old.slice(1, 21)); is("and knows them still", K.known === 0, K.known);
  // A long file: the heavy parts stop for breath, so the page does not freeze.
  const long = { env: { a: Float32Array.from({ length: 60000 }, (_, i) => i % 50 ? 0.1 : 1), n: 60000 }, low: { a: new Float32Array(60000), n: 60000 }, lost: 0, sr: 11025, frames: [], seconds: 600 }; let steps = 0; for (const q of H.reading(long)) steps++; is("ten minutes of music are read in many small steps", steps > 250, steps);
}

/* ───────── any song: the ladder ───────── */
group("one song, ten steps");
const chart = { beats: 4, spb: 0.6, key: 0, rhythm: [1, 0.2, 0.5, 0.7, 0.9, 0.2, 0.6, 0.3], bars: TUNES[0].bars };
same("the ten steps, easy first", C.STEPS, ["beat", "root", "drum", "bass", "two", "three", "comp", "broken", "hands", "line"]);
{
  const say = s => C.phrase(chart, 0, { step: s }), load = s => say(s).length;
  is("the first step is one pad on the beat", say("beat").length === 16 && say("beat").every((n, i) => n.p === 0 && n.t === i)); is("then one note a bar", load("root") === 4, load("root"));
  is("the chords come as two notes, then three", load("two") === 8 && load("three") === 12, [load("two"), load("three")]);
  for (let c = 0; c < 24; c++) for (const M of [3, 4]) { const ch = { beats: M, spb: 0.5, key: c, rhythm: chart.rhythm, bars: [[{ at: 0, d: M, c }], [{ at: 0, d: M, c: (c + 5) % 12 + 12 * (c > 11) }]] };
    C.STEPS.forEach(s => { const list = C.phrase(ch, 0, { step: s }); is("chord " + c + " in " + M + ", " + s + ": inside the keys, inside the bars", list.length && list.every(n => (n.k === undefined ? n.p >= 0 && n.p < 4 : n.k >= 0 && n.k < 25) && n.t >= 0 && n.t < 2 * M && n.d > 0)); });
    const sh = C.shape(c).keys.map(k => k % 12).sort((a, b) => a - b), want = [c % 12, (c + (c > 11 ? 3 : 4)) % 12, (c + 7) % 12].sort((a, b) => a - b); if (M === 4) same("chord " + c + " holds its three notes", sh, want); }
  const old = new C.Climb(); old.enter(1); const went = []; for (let i = 0; i < 80; i++) { const p = old.next(); went.push(p); old.mark(p, 12, 12); }
  is("play it all right and you reach the top", old.level === 9, old.level); is("every third phrase brings an old step back", went.filter((p, i) => i > 8 && p.back).length > 15, went.filter(p => p.back).length);
  is("and every old step returns", new Set(went.filter(p => p.back).map(p => p.step)).size >= 8, [...new Set(went.filter(p => p.back).map(p => p.step))]);
  const poor = new C.Climb(); poor.enter(1); for (let i = 0; i < 20; i++) poor.mark(poor.next(), 3, 12); is("play it wrong and the page stays on the first step", poor.level === 0, poor.level);
  const c2 = new C.Climb(); c2.enter(1); for (let i = 0; i < 12; i++) c2.mark(c2.next(), 12, 12); const top = c2.level; for (let i = 0; i < 12 && c2.level >= top; i++) c2.mark({ step: C.STEPS[c2.level], back: false }, 1, 12); is("a step that is too hard gives way to the one before", c2.level < top, [top, c2.level]);
  const back = new C.Climb(JSON.parse(JSON.stringify(old.save(3)))); same("what you learnt is there the next day", back.enter(3), 9);
  const sure = old.still("beat"); old.enter(20); is("and fades while you are away", old.still("beat") < sure && old.still("beat") > 0.5, [sure, old.still("beat")]);
  is("the step that returns is the least sure one", (() => { const k = new C.Climb(); k.enter(1); for (let i = 0; i < 30; i++) k.mark(k.next(), 12, 12); const o = C.STEPS.slice(0, k.level).filter(s => k.know[s].seen >= 0); k.since = 2; const p = k.next(); return p.back && o.every(s => C.bits(k.still(s)) <= C.bits(k.still(p.step)) + 1e-12); })());
  same("the round of a song is found", C.loop(chart.bars), { bars: 4, chords: [0, 7, 21, 5] });
  { const bar = c => [{ at: 0, d: 4, c }]; same("the round heard most often wins, the first time counted too", C.loop([0, 0, 2, 2, 0].map(bar)).chords, [0]); }
  same("where a song has no chord, the drum step is still kick and snare", C.phrase({ ...chart, bars: [[{ at: 0, d: 4, c: 24 }]] }, 0, { step: "drum" }).map(n => n.p), [0, 1, 0, 1]);
}
group("stopping in the middle");
{
  { const w = P.finish({ id: "x", bpm: 60, beats: 4, low: 48, notes: [16, 17].map(t => ({ t, d: 1, k: 0 })), auto: [], length: 24 }), k = new P.Take(w, "time", 1); [1, 2, 3].forEach(t => k.hit(5, t)); k.hit(0, 16); k.hit(0, 17); k.pass(99); const r = P.reading(k); is("bars with nothing to play are not offered for practice", r.worst === null || w.notes.some(n => n.t >= 4 * r.worst[0] && n.t < 4 * r.worst[1]), r.worst); }
  const song = list => P.finish({ id: "x", bpm: 60, beats: 4, low: 48, notes: list, auto: [], length: 16 }), tri = t => [0, 4, 7].map(k => ({ t, d: 1, k }));
  const w = song([...tri(0), ...tri(4), ...tri(8)]), a = new P.Take(w, "wait", 1); [0, 4, 7, 0].forEach(k => a.hit(k, 0)); P.cut(w, a, 4);
  is("a chord half found keeps the key you found", a.notes.length === 4 && a.groups.length === 2 && P.reading(a).right === 1 && w.bars === 2, [a.notes.length, a.groups.length, w.bars]);
  const f = song([0, 1, 2, 3, 4].map(t => ({ t, d: 1, k: 0 }))), b = new P.Take(f, "time", 1); b.hit(0, 0); b.pass(1.9); b.hit(0, 1.9); P.cut(f, b, 1.9);
  same("an early hit counts, and what was not due is not missed", b.notes.map(n => [n.t, n.state]), [[0, "hit"], [1, "missed"], [2, "hit"]]);
}
group("slowed down, a recording keeps its pitch");
{
  const sr = 22050, x = Float32Array.from({ length: sr * 4 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 440 * i / sr)), near = (z, f) => { let s = 0, c = 0; const m = Math.round(sr * 0.1); for (let o = sr; o + m < z.length - sr; o += m, c++) { let a = 0, b = 0; for (let i = 0; i < m; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / m); a += w * z[o + i] * Math.cos(2 * Math.PI * f * i / sr); b += w * z[o + i] * Math.sin(2 * Math.PI * f * i / sr); } s += 4 * Math.hypot(a, b) / m; } return s / c; };
  const same1 = new D.Stretch([x], sr, s => s).next(60)[0]; is("at full speed it is the same recording", same1.every((v, i) => Math.abs(v - (x[i] || 0)) < 1e-3)); const slow = new D.Stretch([x], sr, s => s * 0.6).next(200)[0].subarray(0, Math.floor(sr * 4 / 0.6));
  is("at 60% a 440 stays a 440", near(slow, 440) > 0.45 && near(slow, 264) < 0.05, [near(slow, 440), near(slow, 264)]);
}

/** follow.js with a page around it that only remembers what it was asked. */
function page(o) {
  const el = {}, said = [], box = { PLAY_HEAR: H, PLAY_CLIMB: C, PLAY_SCORE: P, performance: { now: () => 0 }, setTimeout, Uint8Array, Float32Array, Promise, Date, Math, Infinity, ...o }; box.window = box;
  vm.createContext(box); ["deck.js", "follow.js"].forEach(f => vm.runInContext(fs.readFileSync(path.join(PLAY, f), "utf8").replace("typeof module", '"undefined"'), box));
  const S = { song: null, run: null, take: null }, A = { S, chosen: [], started: 0, t: (k, o) => { said.push(k); return k; }, $: id => el[id] = el[id] || { dataset: {} }, kept: {}, keep() {}, coach() {}, noteName: n => "n" + n, wake: async () => ({ ctx: { sampleRate: SR, currentTime: 0 } }), choose: (s, loop) => { A.chosen.push(s); S.song = loop ? P.section(s, loop[0], loop[1], 4) : s; }, start: () => { A.started++; }, paint() {}, notes() {}, span: () => 3.4 / (60 / S.song.bpm), heardAt: ms => ms / 1000 };
  const F = box.PLAY_FOLLOW.make(A); A.empty = () => { F.close(); S.song = null; }; return { F, S, A, box, said };
}
/** Play a laid-out song, each note right or not, the way a page does it: a frame, a note, a frame. */
function perform(q, right) {
  const { F, S } = q; S.take = new P.Take(S.song, "time", 1); S.run = { mode: "time", pos: -4, spb: 60 / S.song.bpm };
  const plans = [], had = new Set(); for (; S.run.pos < S.song.length + 1; S.run.pos += 0.05) { S.take.notes.forEach(n => { if (!n.state && !had.has(n) && S.run.pos >= n.t) { had.add(n); if (right(n, F)) S.take.hit(n.lane, n.t); } }); S.take.pass(S.run.pos); F.steer(S.run); const r = F.runAt(S.run.pos); if (r && plans[plans.length - 1] !== r.plan) plans.push(r.plan); }
  S.run = null; F.done(); return plans;
}
const known = (beats, bpm, bars) => ({ kind: "kept", name: "x", chart: { beats, spb: 60 / bpm, bpm, key: 0, rhythm: [1, 0, 1, 0, 1, 0, 1, 0], bars: Array.from({ length: bars }, (_, b) => [{ at: 0, d: beats, c: [0, 7, 21, 5][b % 4] }]) } });

group("climbing by what you played, not by what was in sight");
{
  for (const [M, bpm] of [[3, 190], [4, 190], [4, 120], [4, 70]]) { const q = page({}); q.A.choose(q.F.song(known(M, bpm, 64))); const plans = perform(q, () => true); is(bpm + " bpm in " + M + ": all right climbs while the song plays", q.F.climb.level >= 5 && new Set(plans.map(p => p.step)).size >= 5, [q.F.climb.level, plans.map(p => p.step)]); is("and old steps come back", plans.some(p => p.back)); }
  for (const bpm of [70, 120, 190]) { const q = page({}); q.A.choose(q.F.song(known(4, bpm, 64))); perform(q, n => n.t % 16 < 8); is(bpm + " bpm: the first half of every phrase alone does not climb", q.F.climb.level === 0, q.F.climb.level); }
  const q = page({}); q.A.choose(q.F.song(known(4, 120, 32))); perform(q, () => false); same("nothing right stays on the first step", [q.F.climb.level, q.F.climb.know.root.all > 0], [0, false]);
}
group("bars without a chord");
{
  const q = page({}), src = known(4, 100, 16); [1, 2, 3].forEach(b => src.chart.bars[b] = [{ at: 0, d: 4, c: 24 }]); q.F.pin = 1; q.A.choose(q.F.song(src)); perform(q, n => n.lane >= 100 || n.t >= 16); const k = q.F.climb.know.root; // one note to play in the first phrase, and it is missed
  is("the beat you tap there says nothing about the step", Math.abs(k.all - (0.6 * (0.6 * (0.6 * 1 + 4) + 4) + 4)) < 1e-9 && Math.abs(k.all - k.right - 0.216) < 1e-9, [k.right, k.all]);
}
group("a loop of two bars");
{
  const q = page({}); q.F.pin = undefined; const s = q.F.song(known(4, 100, 64)); q.A.choose(s); const at = q.F.runs.findIndex((r, i) => i && r.plan.step !== q.F.runs[0].plan.step), bar = q.F.runs[at].bar; q.A.choose(s, [bar, bar + 2]);
  same("shows the step it was cut from, every time round", [0, 7, 8, 20, 31].map(b => q.F.runAt(b).plan.step), Array(5).fill(q.F.runs[at].plan.step)); same("and its chords", [0, 4, 8, 12].map(b => q.F.chordAt(b).c), [0, 1, 0, 1].map(i => s.follow.chart.bars[bar + i][0].c));
}
/** A live song, a frame for every 1024 samples. right(note): it is hit. hidden: sound comes in, no frame is drawn. */
function stream(s) {
  const q = page({}), { F, S } = q, src = { kind: "tab", name: "x", live: new H.Live(SR), second: ms => ms / 1000 }, L = src.live, tried = new Set(); q.A.choose(F.song(src)); S.take = new P.Take(S.song, "time", 1); const r = S.run = { mode: "time", pos: -1, spb: 0.6, last: 0 }; let sec = 0;
  const count = st => S.take.notes.filter(n => n.state === st).length, me = { F, S, L, r, on: false, marks: [], count, feed(x, right, until, hidden) {
    for (let i = 0; i + 1024 <= x.length; i += 1024) { L.push(x.subarray(i, i + 1024)); sec += 1024 / SR; if (hidden) continue; me.on = F.live(r, sec * 1000); if (!me.on) continue;
      S.take.notes.forEach(n => { if (!n.state && !tried.has(n) && r.pos >= n.t && (r.pos - n.t) * r.spb < 0.2) { tried.add(n); if (right && right(n)) { S.take.hit(n.lane, n.t); n.sec = L.pos(sec) - r.pos + sec - (r.pos - n.t) * r.spb; } } }); if (!r.hold) S.take.pass(r.pos); if (until && until()) return i + 1024; }
    return x.length; }, one() { F.one(sec * 1000); } };
  const mark = F.climb.mark; F.climb.mark = function (plan, a, b) { me.marks.push([plan.step, a, b]); return mark.call(this, plan, a, b); }; return me;
}
group("following a song that stops and starts");
const tune = TUNES[1], forty = (() => { const from = Math.round(tune.lead * SR), len = Math.round(16 * 4 * tune.spb * SR), x = new Float32Array(from + 3 * len); x.set(tune.x.subarray(0, from + len)); x.set(tune.x.subarray(from, from + len), from + len); x.set(tune.x.subarray(from, from + len), from + 2 * len); return x; })(); // the same round for a minute and a half
{
  const q = stream(tune), { F, S, L, r } = q, due = () => S.take.notes.some(n => !n.state && (n.t - r.pos) * r.spb > 0.3 && (n.t - r.pos) * r.spb < 1); let at = q.feed(forty, () => true, () => r.pos > 24 && due());
  is("locked, and hits land", r.locked && q.count("hit") > 8, [q.count("hit"), at / SR]); const hits = q.count("hit"), before = q.count("missed"), streak = S.take.streak, marks = q.marks.length, late = () => S.take.notes.filter(n => !n.state && (r.pos - n.t) * r.spb > P.WIDE).length;
  { const w = stream(tune), i = w.feed(forty, () => true, () => w.r.pos > 24 && w.S.take.notes.some(n => !n.state && (n.t - w.r.pos) * w.r.spb > 0.1 && (n.t - w.r.pos) * w.r.spb < 0.5)), m = w.count("missed"); w.feed(new Float32Array(SR * 1.1)); w.feed(forty.subarray(i + Math.round(1.1 * SR), i + 2 * SR)); is("a rest inside the song is no excuse", w.on && !w.r.gap && w.count("missed") > m, [m, w.count("missed")]); }
  q.feed(new Float32Array(SR * 1.4)); is("notes come due in the first second of a silence, and wait", late() > 0 && q.count("missed") === before, [late(), before, q.count("missed")]); q.feed(new Float32Array(SR * 6));
  is("once it is a silence they are gone, and nothing was missed", !q.on && q.count("missed") === before && S.take.notes.every(n => n.state), [before, q.count("missed")]); same("your row goes on, and the phrase it cut short is not graded", [S.take.streak, q.marks.length], [streak, marks]); is("what was played stays", q.count("hit") === hits);
  let threw = ""; const lv = F.climb.level; try { F.turn(-1); F.turn(1); F.turn(1); F.fold(2); F.turn(1); is("no song is kept while the beat is looked for", F.keep() === null); } catch (e) { threw = e.message; } same("easier and harder work while it listens", [threw, F.climb.level], ["", Math.max(0, lv - 1) + 3]);
  q.feed(tune.x.subarray(0, 4 * SR), () => true); is("nothing is missed while the next one starts", !q.on && q.count("missed") === before, [before, q.count("missed")]); q.feed(tune.x.subarray(4 * SR, 25 * SR), () => true); is("then the road goes on, on the step that was asked for", q.on && F.climb.level >= Math.max(0, lv - 1) + 2 && q.count("hit") > hits && q.count("missed") === before, [F.climb.level, q.count("missed"), before]);
  const kept = F.keep(); is("the song that is kept holds only what was heard", kept && kept.bars.length * kept.beats * kept.spb < 24 && kept.bars.every(b => tune.round.includes(b[0][2])), kept && [kept.bars.length, kept.bars.map(b => b[0][2])]);
}
{ // drums alone, so every step without a chord is played on the same pad: which step a tap counts for has to follow the step all the same
  const b = new Band(SR), x = new Float32Array(40 * SR), side = new Float32Array(1024), list = []; for (let i = 0; i < 78; i++) list.push({ c: "drum", p: i % 2, v: i % 2 ? 0.45 : 0.6, auto: true, at: Math.round((0.5 + i / 2) * SR) }, { c: "drum", p: 2, v: 0.3, auto: true, at: Math.round((0.75 + i / 2) * SR) });
  b.cmd({ list }); for (let i = 0; i + 1024 <= x.length; i += 1024) b.process(x.subarray(i, i + 1024), side, 1024);
  const q = stream(), { F, S, r } = q, seen = new Set(), wrong = []; let beat = 12; q.feed(x, () => true, () => {
    if (r.pos < beat) return false; beat = Math.floor(r.pos) + 1; F.turn(F.climb.level ? -1 : 1); const from = F.runs[F.runs.length - 1].bar * 4;
    S.song.notes.forEach(n => { if (n.t < Math.max(from, r.pos + 1)) return; const step = F.runAt(n.t).plan.step; seen.add(step); if (n.p !== 0 || n.plain !== (step !== "beat")) wrong.push([beat, n.t, step, n.p, n.plain]); }); return false; });
  same("easier and harder change what a tap counts for, even where the pad stays the same", [[...seen].sort(), wrong.length], [["beat", "root"], 0]);
}
{ // the bar moved by hand, one beat on: what was played stays where it sounded, and a phrase that was over is graded then
  const q = stream(tune), { F, S, L, r } = q, M = 4; q.feed(forty, () => true, () => F.shut < F.runs.length && r.pos > 30 && r.pos >= (F.runs[F.shut].bar + C.PHRASE) * M + 1 && Math.floor(r.pos) % M === 2); const was = S.take.notes.filter(n => n.state === "hit").map(n => n.t), marks = q.marks.length, shift = r.shift, g = L.G.map(H.most);
  q.one(); const d = L.shifted - r.shift; F.live(r, r.last + 16); same("judged notes move with the count", S.take.notes.filter(n => n.state === "hit").map(n => n.t), was.map(t => t + d)); is("the count did move", d !== 0 && S.song.notes.every((n, i) => n.t === S.take.notes[i].t && n.i === i), d); same("the phrase before it is graded, once", q.marks.length, marks + 1); same("and the chords move with it", L.G.slice(0, 12).map(H.most), g.slice(-d, 12 - d));
  const K = new H.Live(SR); K.beats = 4; K.at = { t: 0, k: 0, spb: 1, slip: 0, made: 0 }; K.G = Array.from({ length: 40 }, () => new Float64Array(25)); K.known = 20; K.one(2); same("what was not heard is known to be fewer beats away", [K.G.length, K.known], [38, 18]);
}
{ // off to the song's own tab, and back
  const half = (() => { let i = 0; return () => i++ % 2 === 0; }), share = q => q.count("hit") / (q.count("hit") + q.count("missed")), a = stream(tune), b = stream(tune); [a, b].forEach(q => q.feed(forty.subarray(0, 32 * SR), half())); const was = share(a); a.feed(forty.subarray(32 * SR, 35 * SR), null, null, true); a.feed(new Float32Array(20 * SR), null, null, true); a.feed(new Float32Array(SR)); is("misses from before you left stay misses, if the song was paused meanwhile", Math.abs(share(a) - was) < 0.05, [was, share(a)]);
  const m = b.count("missed"), ahead = b.S.take.notes.filter(n => !n.state).length; b.feed(forty.subarray(32 * SR, 40 * SR), null, null, true); b.feed(forty.subarray(40 * SR, 41 * SR), () => true); is("nothing is missed while you were away", b.on && ahead > 1 && b.count("missed") === m, [m, ahead, b.count("missed")]); b.feed(forty.subarray(41 * SR, 90 * SR), null, null, true); b.feed(forty.subarray(90 * SR), () => true); is("nor in a longer while", b.on && b.count("missed") === m, [m, b.count("missed")]); const kept = b.F.keep(); is("and no bar is kept that nobody heard", b.L.known > 0 && kept && kept.bars.every((x, i, all) => !i || x[0][2] !== all[i - 1][0][2]), kept && [b.L.known, kept.bars.map(x => x[0][2]).join(" ")]);
}

group("opening a song, and changing your mind");
later.push((async () => {
  const track = () => ({ on: true, stop() { this.on = false; }, getSettings: () => ({}) }); let yes, asked = null, hand = { isActive: true };
  const q = page({ MediaStream: function (a) { this.list = a; this.getTracks = this.getAudioTracks = () => a; }, CaptureController: function () { this.setFocusBehavior = v => { if (v !== "no-focus-change") throw new TypeError(v); this.v = v; }; }, navigator: { userAgent: "Chrome/140", userActivation: hand, mediaDevices: { getDisplayMedia: o => { asked = o; return new Promise(r => { yes = r; }); } } } }), { F, S, A, box, said } = q;
  const share = () => { const sound = track(), film = track(); yes({ getAudioTracks: () => [sound], getVideoTracks: () => [film], getTracks: () => [sound, film] }); return [sound, film]; };
  let go = F.listen("tab"); F.close(); let [sound, film] = share(); await go;
  is("a yes that comes after you left starts nothing", !A.chosen.length && !A.started && !F.src, [A.chosen.length, A.started]); is("and lets go of the sound and the picture", !sound.on && !film.on, [sound.on, film.on]);
  is("the page asks to stay in front, in whichever word the browser knows", asked.controller && asked.controller.v === "no-focus-change");
  const real = box.PLAY_DECK.listen; box.PLAY_DECK.listen = () => { throw new Error("no"); }; go = F.listen("tab"); [sound] = share(); await go; is("sound that cannot be read is let go of", !sound.on && !F.src && !F.busy, sound.on);
  box.PLAY_DECK.listen = async (c, s) => () => s.getTracks().forEach(t => t.stop()); F.point(2); go = F.listen("tab"); [sound] = share(); await go; is("a step picked before the song is the step it starts on", F.pin === 2 && F.climb.level === 2, [F.pin, F.climb.level]);
  F.src.begin(); is("it listens", F.src.on && sound.on); F.src.rest(); is("Stop ends the listening, not only the road", !sound.on && !F.src.on && F.src.gone, [sound.on, F.src.gone]); hand.isActive = false; asked = null; await F.listen("tab"); is("a pad cannot share a tab: the page says to click", asked === null && said.includes("playClickTab"));
  // A tune written two octaves up, over a bass: the keys must sound the notes of the file.
  const at = (list, n) => list.map(([t, d, k]) => ({ t, d, n: k, v: 0.8 })), smf = { bpm: 100, beats: 4, tracks: [{ name: "tune", notes: Array.from({ length: 32 }, (_, i) => ({ t: i, d: 1, n: 84 + [0, 4, 7, 12][i % 4], v: 0.8 })) }, { name: "bass", notes: Array.from({ length: 8 }, (_, i) => ({ t: 4 * i, d: 4, n: 36, v: 0.8 })) }] };
  F.pin = undefined; await F.midi({ smf, name: "high" }, 0); F.pin = 9; const s = F.song(F.src); same("a high tune keeps its pitch on the last step", s.notes.filter(n => n.k !== undefined).slice(0, 4).map(n => s.low + n.k), [84, 88, 91, 96]);
  // A short, wide tune that comes in late and leaves early: the song is the whole file, and the page plays the part as written.
  const wide = { bpm: 100, beats: 4, tracks: [{ name: "tune", notes: at([[16, 2, 40], [16, 2, 52], [16, 2, 64], [16, 2, 88], [18, 2, 91]]) }, { name: "band", notes: at(Array.from({ length: 16 }, (_, i) => [4 * i, 4, 45 + 7 * (i % 2)])) }] };
  F.pin = undefined; await F.midi({ smf: wide, name: "wide" }, 0); same("a file plays from its first bar to its last", [S.song.length, S.song.bars, F.chart.bars.length], [64, 16, 16]); same("the picked part sounds as it was written", S.song.auto.filter(n => n.t >= 16 && n.t < 20 && n.v === 0.5).map(n => n.n).sort((a, b) => a - b), [40, 52, 64, 88, 91]);
  F.pin = 9; same("and comes in where the file has it", [...new Set(F.song(F.src).notes.map(n => n.t))], [16, 18]);
  const beat = { bpm: 100, beats: 4, tracks: [{ name: "kit", drums: true, notes: at(Array.from({ length: 32 }, (_, i) => [i / 2, 0.2, [36, 42, 38, 42][i % 4]])) }] }; F.pin = undefined; await F.midi({ smf: beat, name: "beat" });
  is("a file of drums alone opens", S.song && S.song.title === "beat" && S.song.bars === 4, S.song && S.song.bars); is("and is not told it is in a key", F.about(F.src) === "playAboutDrums"); F.point(9); same("its last step is its own part", S.song.notes.slice(0, 4).map(n => n.p), [0, 2, 1, 2]);
  const long = { ...beat, tracks: [{ ...beat.tracks[0], notes: at(Array.from({ length: 512 }, (_, i) => [i / 2, 0.2, [36, 42, 38, 42][i % 4]])) }] }; F.pin = undefined; F.close(); F.point(1); await F.midi({ smf: long, name: "beat" }); is("a step it cannot teach is let go of", F.pin === undefined && F.climb.level === 0, [F.pin, F.climb.level]); const went = [...new Set(perform(q, () => true).map(p => p.step))]; same("it climbs the steps that need no chord", [went, F.climb.level], [["beat", "drum", "line"], 9]); same("and says nothing about tunes you can play", F.climb.know.line.all, 0); await F.midi({ smf, name: "high" }, 0); same("the next song has all its steps again", [F.pin, F.climb.level], [undefined, 1]);
})().catch(e => is("opening a song: " + e.stack, false)));

/* ───────── the words and the page ───────── */
group("the words and the page");
{
  const packs = {}, box = { I18N: { extend: p => Object.assign(packs, p) } }; vm.runInNewContext(fs.readFileSync(path.join(PLAY, "words.js"), "utf8"), box);
  const en = packs.en, fr = packs.fr, holes = s => (s.match(/\{\w+\}/g) || []).sort().join();
  same("English and French hold the same lines", Object.keys(en).filter(k => !(k in fr)).concat(Object.keys(fr).filter(k => !(k in en))), []);
  fs.readFileSync(path.join(PLAY, "words.js"), "utf8").split(/\n  (?=en: |fr: )/).slice(1).forEach(b => { const k = [...b.replace(/"(?:[^"\\]|\\.)*"/g, '""').matchAll(/(\w+): ""/g)].map(m => m[1]); same("no name stands for two lines, " + b.slice(0, 2), k.filter((x, i) => k.indexOf(x) < i), []); });
  same("with the same blanks", Object.keys(en).filter(k => holes(en[k]) !== holes(fr[k])), []);
  const html = fs.readFileSync(path.join(PLAY, "index.html"), "utf8"), app = fs.readFileSync(path.join(PLAY, "app.js"), "utf8"), hub = fs.readFileSync(path.join(ROOT, "docs", "i18n.js"), "utf8"), follow = fs.readFileSync(path.join(PLAY, "follow.js"), "utf8");
  const asked = [...html.matchAll(/data-i18n(?:-\w+)?="(\w+)"/g)].map(m => m[1]).concat([...(app + follow + fs.readFileSync(path.join(PLAY, "score.js"), "utf8")).matchAll(/"(play[A-Z]\w*)"/g)].map(m => m[1]));
  same("every line asked for exists", [...new Set(asked)].filter(k => !(k in en) && !hub.includes(k + ":") && !/_$|^playPad$|^playDot$/.test(k)), []);
  C.STEPS.forEach(s => is("step " + s + " has a name and a tip", en["playStep_" + s] && en["playHow_" + s], Object.keys(en).filter(k => k.endsWith("_" + s))));
  P.SONGS.forEach(s => is(s.id + " has a name and a tip", en["playSong_" + s.id] && en["playTip_" + s.id]));
  const pin = JSON.parse(fs.readFileSync(path.join(ROOT, "piano", "palette_allowlist.json"), "utf8")).pitch_crayons, mine = JSON.parse(/var CRAYONS = (\[\[.*?\]\]);/.exec(app)[1]);
  same("the twelve crayons are Piano-crayon's", mine, ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].map(k => pin[k].rgb));
  ["midi.js", "score.js", "sound.js", "stage.js", "hear.js", "climb.js", "deck.js", "follow.js", "app.js", "words.js", "play.css", "keys.webp", "pads.webp"].forEach(f => is("the page loads " + f, html.includes('"' + f + '"') && fs.existsSync(path.join(PLAY, f))));
  is("nothing is fetched from anywhere else", ![html, app, follow, fs.readFileSync(path.join(PLAY, "sound.js"), "utf8")].some(s => /fetch\(|XMLHttpRequest|sendBeacon|<script[^>]+https?:/.test(s)));
}

Promise.all(later).then(() => { console.log("\nplay-along self-test: " + good + " passed, " + bad + " failed"); process.exit(bad ? 1 : 0); });
