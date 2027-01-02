/**
 * Where a song comes from, and how the page plays one from a file.
 *
 * Three ways in: the sound of a tab or a screen (Chrome and Edge share it),
 * the microphone, and a file. In the Mac app (mac/) there is a fourth, the app
 * that is playing, and it hands its sound over by itself. Sound that is captured
 * goes to the ear only, never to the speakers and never anywhere else.
 *
 * A file can be slowed down without going flat, and its beats can be pulled onto an even
 * clock: `Stretch` lays short pieces of the recording over one another, each
 * moved a few milliseconds to where its wave carries on from the last one.
 * scripts/play_selftest.js checks its pitch and its timing.
 */
(function (global) {
  "use strict";

  /** pcm: one Float32Array a channel. at(seconds out) -> seconds in. Silence before the start and after the end. */
  function Stretch(pcm, sr, at) {
    this.pcm = pcm; this.sr = sr; this.at = at; this.n = 2 * Math.round(0.023 * sr); this.hop = this.n / 2; this.reach = Math.round(0.011 * sr); this.k = 0; this.last = null;
    this.win = new Float32Array(this.n); for (var i = 0; i < this.n; i++) this.win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / this.n);
    this.tail = pcm.map(function () { return new Float32Array(this.hop); }, this);
  }
  Stretch.prototype.like = function (a, b, step) { // how well the recording at a carries on from b
    var x = this.pcm[0], n = x.length, s = 0, e = 1e-9, h = this.hop; for (var i = 0; i < h; i += step) { var p = a + i, q = b + i, u = p >= 0 && p < n ? x[p] : 0, v = q >= 0 && q < n ? x[q] : 0; s += u * v; e += u * u; } return s / Math.sqrt(e);
  };
  /** The next `hops` pieces of sound, one array a channel. */
  Stretch.prototype.next = function (hops) {
    var me = this, h = this.hop, out = this.pcm.map(function () { return new Float32Array(h * hops); });
    for (var g = 0; g < hops; g++, this.k++) {
      var want = Math.round(this.at(this.k * h / this.sr) * this.sr), pick = want;
      if (this.last !== null) {
        var on = this.last + h; if (Math.abs(on - want) <= 2) pick = on; // the recording already runs at the right speed: leave it alone
        else { var best = -Infinity, d; for (d = -this.reach; d <= this.reach; d += 6) { var v = this.like(want + d, on, 6); if (v > best) { best = v; pick = want + d; } } var mid = pick; best = -Infinity; for (d = -6; d <= 6; d++) { v = this.like(mid + d, on, 2); if (v > best) { best = v; pick = mid + d; } } }
      }
      this.pcm.forEach(function (x, c) { var o = out[c], tail = me.tail[c], i, p; for (i = 0; i < h; i++) { p = pick + i; o[g * h + i] = tail[i] + (p >= 0 && p < x.length ? x[p] : 0) * (me.k ? me.win[i] : 1); } for (i = 0; i < h; i++) { p = pick + h + i; tail[i] = (p >= 0 && p < x.length ? x[p] : 0) * me.win[h + i]; } });
      this.last = pick;
    }
    return out;
  };

  /** Plays a recording on the page's beat. sec(beat): where that beat is in the recording, in seconds. */
  function Deck(ctx, buffer, sec) {
    this.ctx = ctx; this.sec = sec; this.pcm = []; for (var c = 0; c < Math.min(2, buffer.numberOfChannels); c++) this.pcm.push(buffer.getChannelData(c));
    this.out = ctx.createGain(); this.out.connect(ctx.destination); this.level = 0.8; this.on = false; this.parts = [];
  }
  Deck.prototype.volume = function (v) { this.level = v; if (this.on) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); };
  /** From beat b at second `when` of the audio clock, spb seconds a beat. */
  Deck.prototype.play = function (b, when, spb) { this.stop(); var sec = this.sec; this.st = new Stretch(this.pcm, this.ctx.sampleRate, function (s) { return sec(b + s / spb); }); this.due = when; this.on = true; var g = this.out = this.ctx.createGain(); g.connect(this.ctx.destination); g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(this.level, when + 0.012); this.pump(); };
  /** Keep a second and a half ready. Called on every frame. */
  Deck.prototype.pump = function () {
    while (this.on && this.due < this.ctx.currentTime + 1.5) {
      var hops = Math.round(0.35 * this.ctx.sampleRate / this.st.hop), x = this.st.next(hops), b = this.ctx.createBuffer(x.length, x[0].length, this.ctx.sampleRate), s = this.ctx.createBufferSource();
      x.forEach(function (c, i) { b.copyToChannel(c, i); }); s.buffer = b; s.connect(this.out); s.start(this.due); this.parts.push(s); if (this.parts.length > 8) this.parts.shift(); this.due += x[0].length / this.ctx.sampleRate;
    }
  };
  Deck.prototype.stop = function () { if (!this.on) return; this.on = false; var g = this.out, t = this.ctx.currentTime; if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(t); g.gain.setTargetAtTime(0, t, 0.012); this.parts.forEach(function (s) { try { s.stop(t + 0.1); } catch (e) { /* not started yet */ } }); this.parts = []; setTimeout(function () { g.disconnect(); }, 300); };

  /* ───────── The sound that is playing now ───────── */
  var RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }; // the song as it is, not as a phone call
  function agent(nav) { return (nav || global.navigator || {}).userAgent || ""; }
  /** Only Chrome and its family hand over the sound of a tab. Safari, Firefox and phones don't. */
  function canTab(nav) { nav = nav || global.navigator || {}; return !!(nav.mediaDevices && nav.mediaDevices.getDisplayMedia) && /Chrom(e|ium)\//.test(agent(nav)) && !/Android|Mobile/.test(agent(nav)); }
  function canRoom(nav) { nav = nav || global.navigator || {}; return !!(nav.mediaDevices && nav.mediaDevices.getUserMedia); }
  /** The screen stands ready in the browser's question, because its sound is the whole computer's, whichever app plays. restrictOwnAudio keeps the notes you play here out of it. */
  function tab() {
    var ask = { video: { displaySurface: "monitor" }, audio: Object.assign({ suppressLocalAudioPlayback: false, restrictOwnAudio: true }, RAW), systemAudio: "include", monitorTypeSurfaces: "include", selfBrowserSurface: "exclude" };
    if (global.CaptureController) { // stay on this page: without it Chrome jumps to the tab that was picked. The word for it changed once.
      var c = new global.CaptureController(); ["focus-capturing-application", "no-focus-change"].some(function (v) { try { c.setFocusBehavior(v); ask.controller = c; return true; } catch (e) { return false; } });
    }
    return global.navigator.mediaDevices.getDisplayMedia(ask).then(function (s) {
      var a = s.getAudioTracks(); s.getVideoTracks().forEach(function (v) { v.stop(); }); if (!a.length) { var e = new Error("no sound shared"); e.name = "NoSound"; throw e; } return new global.MediaStream(a);
    });
  }
  function room() { return global.navigator.mediaDevices.getUserMedia({ audio: RAW }); }
  var TAP = "registerProcessor('ear', class extends AudioWorkletProcessor { constructor() { super(); this.b = new Float32Array(2048); this.n = 0; }" +
    " process(i) { const c = i[0]; if (c && c.length) for (let k = 0; k < c[0].length; k++) { let s = 0; for (const x of c) s += x[k]; this.b[this.n++] = s / c.length; if (this.n === 2048) { this.port.postMessage({ x: this.b.slice(), t: currentTime + (k + 1) / sampleRate }); this.n = 0; } } return true; } });";
  /** Every 2048 samples of a stream, one channel, with the audio clock at their end. Returns a function that lets go. */
  function listen(ctx, stream, got) {
    var from = ctx.createMediaStreamSource(stream), mute = ctx.createGain(); mute.gain.value = 0; mute.connect(ctx.destination); var node = null, off = false; // the silent way out keeps the browser from skipping the node
    function close() { if (off) return; off = true; from.disconnect(); if (node) { node.disconnect(); if (node.port) node.port.onmessage = null; } mute.disconnect(); stream.getTracks().forEach(function (t) { t.stop(); }); }
    var url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
    return Promise.resolve().then(function () { return ctx.ear || (ctx.ear = ctx.audioWorklet.addModule(url)); }).then(function () { node = new AudioWorkletNode(ctx, "ear"); node.port.onmessage = function (e) { if (!off) got(e.data.x, e.data.t); }; }).catch(function () {
      node = ctx.createScriptProcessor(2048, 2, 1); node.onaudioprocess = function (e) { var b = e.inputBuffer, x = b.getChannelData(0).slice(), y = b.numberOfChannels > 1 ? b.getChannelData(1) : null; if (y) for (var i = 0; i < x.length; i++) x[i] = (x[i] + y[i]) / 2; got(x, e.playbackTime || ctx.currentTime); };
    }).then(function () { URL.revokeObjectURL(url); if (off) return close; from.connect(node); node.connect(mute); return close; });
  }

  var api = { Stretch: Stretch, Deck: Deck, canTab: canTab, canRoom: canRoom, tab: tab, room: room, listen: listen };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else global.PLAY_DECK = api;
})(typeof window !== "undefined" ? window : globalThis);
