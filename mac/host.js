/**
 * What the Mac app and the iPad app hand to the page, as window.HOST. It runs before the page's own scripts and only in an app: in a browser there is no HOST.
 * On an iPad, window.PAD is there first and says whether that iPad can hear other apps.
 *
 * The app says things by calling HOST.from.*; the page asks for things with the functions below. Two clocks meet here as well: the Mac stamps sound and
 * keys with its own clock, which runs at the page's pace from another zero, and `page` turns one into the other.
 */
(function () {
  "use strict";
  var door = window.webkit.messageHandlers.app, off = 0, wait = null, inputs = new Map(), access = { inputs: inputs, outputs: new Map(), sysexEnabled: false, onstatechange: null };
  function ask() { return door.postMessage(Array.prototype.slice.call(arguments)); }
  /** n questions, and the one that was answered fastest says where the other clock's zero is. */
  function clock(n, best) { var a = performance.now(); return ask("clock").then(function (h) { var b = performance.now(); if (!best || b - a < best[0]) best = [b - a, (a + b) / 2 - h]; if (n > 1) return clock(n - 1, best); off = best[1]; }); }

  var pad = window.PAD, H = window.HOST = {
    kind: pad ? "pad" : "mac", // an iPad asks each time, so there the page waits for your tap
    rate: 48000,      // samples a second of what comes in
    late: 0,          // seconds from a sound's time to the ear: what the headphones hold back
    onsound: null,    // (samples, second of the page's clock at their end)
    onsong: null,     // who plays: { key, name, id, title, by, others: [{ key, name }], call: an app left alone because its microphone is open }
    onmay: null,      // "asking", "yes" or "no"
    mac: function (ms) { return ms - off; }, // a moment of the page on the Mac's clock
    /** The page is up: from here on the app may speak to it. */
    open: function () { return clock(8).then(function () { setInterval(function () { clock(5); }, 20000); return ask("ready"); }); }, // after a Mac has slept, the zeros lie elsewhere
    /** Hear the app that plays. Comes back when the Mac allows it. */
    listen: function () { if (pad && !pad.hears) return Promise.reject(new Error(I18N.t("playPadOld"))); return new Promise(function (ok, no) { wait = [ok, no]; ask("listen"); }); },
    rest: function () { ask("rest"); },
    /** You want that app instead. */
    pick: function (key) { ask("pick", key); },
    /** No beat in this one: is it in that one? */
    lookIn: function (key) { ask("try", key); },
    /** Opens the switch in System Settings. */
    allow: function () { ask("allow"); },
    check: function () {
      var bad = []; if (!window.isSecureContext || !window.AudioWorkletNode) bad.push("it can't make sound"); if (PLAY.S.shelf !== "any") bad.push("it does not open on the song that plays"); if (!PLAY.stage()) bad.push("it draws nothing");
      try { localStorage.setItem("check", "1"); localStorage.removeItem("check"); } catch (e) { bad.push("it can't keep your progress"); } return bad.length ? "FAIL: " + bad.join(", ") : "ok, it draws, makes sound, keeps your progress and opens on the song that plays";
    },
    from: {
      sound: function (b64, end) { if (!H.onsound) return; var s = atob(b64), b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); H.onsound(new Float32Array(b.buffer), (end + off) / 1000); },
      song: function (s) { H.late = s.late / 1000; if (H.onsong) H.onsong(s); },
      may: function (m) { var w = wait; if (w && m !== "asking") { wait = null; if (m === "yes") w[0](); else { var e = new Error("not allowed"); e.name = "DeafMac"; w[1](e); } } if (H.onmay) H.onmay(m); },
      midi: function (all) { all.forEach(function (m) { var i = inputs.get(m[0]); if (i && i.onmidimessage) i.onmidimessage({ data: Uint8Array.from(m[1]), timeStamp: m[2] + off, target: i }); }); },
      ports: function (all) { var old = new Map(inputs); inputs.clear(); all.forEach(function (p) { inputs.set(p[0], old.get(p[0]) || { id: p[0], name: p[1], type: "input", state: "connected", onmidimessage: null }); }); if (access.onstatechange) access.onstatechange(); }
    }
  };
  navigator.requestMIDIAccess = function () { return Promise.resolve(access); };
})();
