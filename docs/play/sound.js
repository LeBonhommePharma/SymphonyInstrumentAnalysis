/**
 * The sound. Plain arithmetic, no recordings and no library: the audio thread
 * runs this class, and scripts/play_selftest.js runs the same class to check
 * pitch, level and timing.
 *
 * Commands carry a frame of the audio clock, or none for "now".
 *   {c:"on", n, v, voice, id}   {c:"off", id}   {c:"drum", p, v}   {c:"tick", v}
 *   {c:"bend", v}  {c:"mod", v}  {c:"level", mine, under}  {c:"tone", v}  {c:"clear"}
 */
(function (global) {
  "use strict";

  class Band {
    constructor(sr) {
      this.sr = sr; this.frame = 0; this.queue = []; this.keys = []; this.bass = null;
      this.kick = this.snare = this.hat = this.tick = null;
      this.bend = this.bendTo = 0; this.mod = 0; this.mine = 0.9; this.under = 0.7; this.tone = 0.6; this.lfo = 0;
      this.seed = 1; this.glide = 0;
      const max = Math.ceil(sr * 0.5); this.echo = [new Float32Array(max), new Float32Array(max)]; this.ei = 0;
      this.combs = [1557, 1617, 1491, 1422].map((n, i) => [n, n + 23 + i].map(m => ({ b: new Float32Array(Math.round(m * sr / 44100)), i: 0, f: 0 })));
      this.memo = Array.from({ length: 6 }, () => [0, 0]);
    }
    static hz(n) { return 440 * Math.pow(2, (n - 69) / 12); }
    rnd() { let x = this.seed; x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; this.seed = x; return x / 2147483648 - 1; }

    /** Put a command on the clock, in order. */
    cmd(m) {
      if (m.c === "clear") { this.queue = []; this.keys.forEach(k => { if (k.auto) k.gate = 0; }); if (this.bass) this.bass.len = Math.min(this.bass.len, this.bass.t); return; }
      if (m.list) { m.list.forEach(x => this.queue.push(x)); this.queue.sort((a, b) => a.at - b.at); return; }
      if (m.at === undefined || m.at <= this.frame) this.now(m); else { this.queue.push(m); this.queue.sort((a, b) => a.at - b.at); }
    }
    now(m) {
      switch (m.c) {
        case "on": {
          if (m.voice === "bass") { this.bass = { ph: 0, f: Band.hz(m.n), v: m.v, t: 0, len: m.d || 0.3 }; break; }
          const f = Band.hz(m.n);
          this.keys = this.keys.filter(k => k.id !== m.id);
          if (this.keys.length > 15) this.keys.shift();
          this.keys.push({ id: m.id, voice: m.voice || "ep", f: m.voice === "whine" && this.glide ? this.glide : f, to: f, v: m.v, ph: 0, ph2: 0.37, t: 0, e: 0, gate: 1, auto: !!m.auto, len: m.d || Infinity, lp: [0, 0] });
          this.glide = f; break;
        }
        case "off": this.keys.forEach(k => { if (k.id === m.id) k.gate = 0; }); break;
        case "drum": {
          const s = { t: 0, v: m.v, own: !m.auto };
          if (m.p === 0) { s.ph = 0; this.kick = s; } else if (m.p === 1) this.snare = s; else { s.d = m.p === 2 ? 0.028 : 0.13; this.hat = s; }
          break;
        }
        case "tick": this.tick = { t: 0, v: m.v, up: m.up }; break;
        case "bend": this.bendTo = m.v; break;
        case "mod": this.mod = m.v; break;
        case "level": if (m.mine !== undefined) this.mine = m.mine; if (m.under !== undefined) this.under = m.under; break;
        case "tone": this.tone = m.v; break;
      }
    }
    // Two-pole low pass, trapezoidal: it stays put at any cutoff.
    low(s, x, hz, q) {
      const g = Math.tan(Math.PI * Math.min(hz, this.sr * 0.45) / this.sr), a = 1 / (1 + g * (g + 1 / q)), v3 = x - s[1], v1 = a * (s[0] + g * v3), v2 = s[1] + g * v1;
      s[0] = 2 * v1 - s[0]; s[1] = 2 * v2 - s[1]; this.band = v1; return v2;
    }
    static saw(ph, d) { let y = 2 * ph - 1; if (ph < d) { const t = ph / d; y -= t + t - t * t - 1; } else if (ph > 1 - d) { const t = (ph - 1) / d; y -= t * t + t + t + 1; } return y; }

    process(L, R, n) {
      const sr = this.sr, dt = 1 / sr, TAU = 2 * Math.PI;
      for (let i = 0; i < n; i++) {
        while (this.queue.length && this.queue[0].at <= this.frame) this.now(this.queue.shift());
        const noise = this.rnd(); let dry = 0, send = 0, room = 0;
        this.bend += (this.bendTo - this.bend) * 0.004; this.lfo += dt * 5.4;
        const wob = Math.pow(2, (2 * this.bend + 0.35 * this.mod * Math.sin(TAU * this.lfo)) / 12);

        for (let j = this.keys.length - 1; j >= 0; j--) {
          const k = this.keys[j]; if (k.t >= k.len) k.gate = 0;
          const g = k.auto ? this.under : this.mine; let x;
          if (k.voice === "whine") { // a sine that slides, with a little edge
            k.f += (k.to - k.f) * 60 * dt; const d = k.f * wob * (1 + 0.005 * Math.sin(TAU * this.lfo) * Math.min(1, k.t * 3)) * dt;
            k.ph = (k.ph + d) % 1; k.e += (k.gate - k.e) * (k.gate ? 90 : 14) * dt;
            x = (0.75 * Math.sin(TAU * k.ph) + 0.22 * this.low(k.lp, Band.saw(k.ph, d), 900 + 4200 * this.tone, 0.8)) * k.e * (0.4 + 0.6 * k.v) * 0.3; send += x * 0.7 * g; room += x * 0.5 * g;
          } else if (k.voice === "acid") { // two saws through a filter that shuts
            const d = k.to * wob * dt; k.ph = (k.ph + d) % 1; k.ph2 = (k.ph2 + d * 1.005) % 1; k.e += (k.gate - k.e) * (k.gate ? 500 : 30) * dt;
            x = this.low(k.lp, Band.saw(k.ph, d) + Band.saw(k.ph2, d), 220 + 2600 * this.tone * k.v + 3600 * this.tone * Math.exp(-k.t / 0.09), 3.2);
            x = Math.tanh(x * 0.8) * k.e * Math.exp(-k.t / 0.9) * 0.24; send += x * 0.8 * g; room += x * 0.3 * g;
          } else { // an electric piano: one sine bends another, harder when you hit harder
            const d = k.to * wob * dt; k.ph = (k.ph + d) % 1; k.e += (k.gate - k.e) * (k.gate ? 700 : 16) * dt;
            const idx = (0.25 + 1.5 * k.v * k.v) * (0.4 + this.tone) * Math.exp(-k.t / 0.35), tine = 0.25 * k.v * Math.exp(-k.t / 0.05);
            x = Math.sin(TAU * k.ph + idx * Math.sin(TAU * k.ph) + tine * Math.sin(TAU * 14 * k.ph)) * k.e * Math.exp(-k.t * (0.5 + k.to / 900)) * (0.3 + 0.7 * k.v) * 0.26; room += x * 0.5 * g;
          }
          dry += x * g; k.t += dt; if (!k.gate && k.e < 0.0005) this.keys.splice(j, 1);
        }
        if (this.bass) {
          const b = this.bass, d = b.f * dt; b.ph = (b.ph + d) % 1;
          const a = Math.min(1, b.t / 0.003) * (b.t < b.len ? 1 : Math.exp(-(b.t - b.len) / 0.012)), x = this.low(this.memo[0], 0.6 * Band.saw(b.ph, d) + 0.6 * Math.sin(TAU * b.ph), 160 + 1100 * Math.exp(-b.t / 0.06), 0.9);
          dry += Math.tanh(x * 1.3) * a * b.v * 0.42 * this.under; b.t += dt; if (b.t > b.len + 0.09) this.bass = null;
        }
        if (this.kick) { const k = this.kick, t = k.t; k.ph += dt * (48 + 170 * Math.exp(-t / 0.022) + 900 * Math.exp(-t / 0.003)); const x = Math.sin(TAU * k.ph) * (t < 0.03 ? 1 : Math.exp(-(t - 0.03) / 0.09)) * Math.min(1, t / 0.0006); dry += x * k.v * 0.7 * (k.own ? this.mine : this.under); k.t += dt; if (t > 0.8) this.kick = null; }
        if (this.snare) { const s = this.snare, t = s.t, x = this.low(this.memo[1], noise, 5200, 0.8) * 0.6 * Math.exp(-t / 0.07) + Math.sin(TAU * 182 * t) * 0.45 * Math.exp(-t / 0.045), g = s.v * 0.55 * (s.own ? this.mine : this.under); dry += x * g; room += x * g * 0.4; s.t += dt; if (t > 0.5) this.snare = null; }
        if (this.hat) { const h = this.hat, t = h.t, x = (noise - this.low(this.memo[2], noise, 7600, 0.7)) * Math.exp(-t / h.d); dry += x * h.v * 0.26 * (h.own ? this.mine : this.under); h.t += dt; if (t > h.d * 8) this.hat = null; }
        if (this.tick) { const c = this.tick; dry += Math.sin(TAU * (c.up ? 1760 : 1175) * c.t) * Math.exp(-c.t / 0.014) * c.v * 0.3; c.t += dt; if (c.t > 0.12) this.tick = null; }

        const N = this.echo[0].length, D = Math.min(N - 1, Math.round(sr * 0.33)), from = (this.ei - D + N) % N, el = this.echo[0][from], er = this.echo[1][from];
        this.echo[0][this.ei] = send * 0.3 + er * 0.3; this.echo[1][this.ei] = el * 0.8; this.ei = (this.ei + 1) % N;
        let l = dry + el, r = dry + er; const into = (room + (el + er) * 0.2) * 0.16;
        for (const pair of this.combs) for (let s = 0; s < 2; s++) { const q = pair[s], y = q.b[q.i]; q.f += (y - q.f) * 0.5; q.b[q.i] = into + q.f * 0.8; if (++q.i >= q.b.length) q.i = 0; if (s) r += y * 0.3; else l += y * 0.3; }
        L[i] = Math.tanh(l * 1.1) * 0.92; R[i] = Math.tanh(r * 1.1) * 0.92; this.frame++;
      }
    }
  }

  const WORKLET = "registerProcessor('play', class extends AudioWorkletProcessor {" +
    " constructor() { super(); this.b = new Band(sampleRate); this.port.onmessage = e => this.b.cmd(e.data); }" +
    " process(_, o) { const [L, R] = o[0]; this.b.frame = currentFrame; this.b.process(L, R || L, L.length); return true; } });";

  /** Start the sound inside the audio thread, or on the page where the browser refuses that. */
  async function open() {
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC({ latencyHint: "interactive" });
    let send;
    try {
      const url = URL.createObjectURL(new Blob([Band.toString() + "\n" + WORKLET], { type: "text/javascript" }));
      await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
      const node = new AudioWorkletNode(ctx, "play", { numberOfInputs: 0, outputChannelCount: [2] });
      node.connect(ctx.destination); send = m => node.port.postMessage(m);
    } catch (e) {
      const b = new Band(ctx.sampleRate), node = ctx.createScriptProcessor(512, 0, 2);
      node.onaudioprocess = ev => { b.frame = Math.round((ev.playbackTime || ctx.currentTime) * ctx.sampleRate); b.process(ev.outputBuffer.getChannelData(0), ev.outputBuffer.getChannelData(1), 512); };
      node.connect(ctx.destination); ctx.keep = node; send = m => b.cmd(m);
    }
    ctx.resume(); // not awaited: before the first click on the page it would wait for ever
    return { ctx, send };
  }

  const api = { Band, open };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.PLAY_SOUND = api;
})(typeof window !== "undefined" ? window : globalThis);
