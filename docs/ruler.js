/**
 * The ruler — 27.5 to 5000 Hz, the full width of the Symphony page.
 *
 * INTEGRITY NOTE. This page never opens a microphone, so nothing here may look
 * like a reading. Everything drawn is arithmetic: the log-Hz scale, the 88 keys
 * at their equal-tempered pitch (A4 = 440), and, for one chosen key, where its
 * harmonics n = 1..16 land. The vertical axis is n, never loudness. 2..16 is the
 * range the piano's peak picker folds back into one source
 * (piano/ui_contract.json, peakPick.cluster).
 *
 * One octave is one length everywhere on a log axis, so the sixteen dots keep
 * their shape and only slide. The keys use the same rule: one semitone, one
 * width, so a dot stands over the key it sounds like.
 *
 * Colours: chrome comes from ds/tokens.css through classes in index.html. The
 * twelve pitch crayons are data and match piano/palette_allowlist.json.
 */
(function (global) {
  "use strict";

  var doc = global.document;
  var svg = doc.getElementById("ruler");
  if (!svg) return;

  var CRAYONS = [
    [251, 2, 7], [198, 64, 42], [253, 128, 8], [255, 255, 10], [128, 255, 8], [33, 255, 6],
    [52, 168, 88], [102, 255, 204], [102, 204, 255], [0, 0, 255], [128, 0, 255], [251, 2, 255]
  ];
  var EN = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  var FR = ["Do", "Do♯", "Ré", "Ré♯", "Mi", "Fa", "Fa♯", "Sol", "Sol♯", "La", "La♯", "Si"];
  var BLACK = { 1: 1, 3: 1, 6: 1, 8: 1, 10: 1 };
  var LO = 21, HI = 108, F_HI = 5000, N_MAX = 16;
  var TICKS = [27.5, 55, 110, 220, 440, 880, 1760, 3520, 5000];
  var MARK_W = 56;

  var root = 36, W = 0, H = 0, unit = 1;
  var keyEls = {}, octEls = {}, live = null;

  function pc(m) { return ((m % 12) + 12) % 12; }
  function hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function midi(f) { return 69 + 12 * Math.log2(f / 440); }
  function x(m) { return (m - (LO - 0.5)) * unit; }
  function rgb(m) { var c = CRAYONS[pc(m)]; return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")"; }
  function lang() { return global.I18N && global.I18N.lang === "fr" ? "fr" : "en"; }
  function name(m) { return (lang() === "fr" ? FR : EN)[pc(m)] + (Math.floor(m / 12) - 1); }
  function num(f, d) {
    return lang() === "fr" ? f.toFixed(d).replace(".", ",") : f.toFixed(d);
  }
  function tick(f) { return f === 27.5 ? num(f, 1) : String(f); }

  function el(tag, attrs, text) {
    var n = doc.createElementNS("http://www.w3.org/2000/svg", tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  }

  /** Everything that does not depend on the chosen key. */
  function build() {
    var box = svg.getBoundingClientRect();
    W = Math.round(box.width); H = Math.round(box.height);
    if (W < 40 || H < 40) return;
    unit = Math.min((W - MARK_W) / (HI - LO + 1), W / (midi(F_HI) - LO + 1));
    var narrow = W < 700;
    var keyH = Math.round(H * (narrow ? 0.24 : 0.23));
    var top = H - keyH;

    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    keyEls = {}; octEls = {};

    TICKS.forEach(function (f) {
      var ref = f === 440;
      var X = x(midi(f));
      svg.appendChild(el("line", { "class": ref ? "r-ref" : "r-oct", x1: X, x2: X, y1: 0, y2: top }));
      var last = f === F_HI;
      if (narrow && (f === 55 || f === 220 || f === 880)) return;
      /* The octave line stays; its label gives way to "5000 Hz" when they would touch. */
      if (!last && !ref && x(midi(F_HI)) - X < 132) return;
      svg.appendChild(el("text", {
        "class": "r-hz" + (ref ? " ref" : ""), x: last ? Math.min(X - 7, W - 8) : X + 7, y: 20,
        "text-anchor": last ? "end" : "start"
      }, tick(f) + (ref || last ? " Hz" : "")));
      if (ref) svg.appendChild(el("text", { "class": "r-hz ref", x: X + 7, y: 37 }, name(69)));
    });

    var whites = el("g", {}), blacks = el("g", {});
    for (var m = LO; m <= HI; m++) {
      var p = pc(m), r;
      if (BLACK[p]) {
        r = el("rect", { "class": "r-b", x: x(m - 0.36), width: 0.72 * unit, y: top, height: keyH * 0.6 });
        blacks.appendChild(r);
      } else {
        var a = m > LO && BLACK[pc(m - 1)] ? m - 1 : m - 0.5;
        var b = m < HI && BLACK[pc(m + 1)] ? m + 1 : m + 0.5;
        r = el("rect", { "class": "r-w", x: x(a), width: (b - a) * unit, y: top, height: keyH });
        whites.appendChild(r);
        if (p === 0 && unit > 11) {
          octEls[m] = el("text", { "class": "r-oc", x: x((a + b) / 2), y: H - 8, "text-anchor": "middle" }, name(m));
          whites.appendChild(octEls[m]);
        }
      }
      keyEls[m] = r;
    }
    svg.appendChild(whites);
    svg.appendChild(blacks);
    svg.appendChild(el("image", {
      href: "ds/brand/bonhomme-mark.svg", width: 40, height: 30, x: W - 48, y: H - keyH / 2 - 15
    }));
    live = el("g", {});
    svg.appendChild(live);
    draw(root);
  }

  /** The sixteen places. `at` may be fractional while the pattern slides. */
  function draw(at) {
    if (!live) return;
    while (live.firstChild) live.removeChild(live.firstChild);
    Object.keys(keyEls).forEach(function (k) { keyEls[k].style.fill = ""; });
    Object.keys(octEls).forEach(function (k) { octEls[k].style.fill = ""; });

    var keyH = Math.round(H * (W < 700 ? 0.24 : 0.23));
    var top = H - keyH, floor = top - 16, ceil = 56;
    var step = (floor - ceil) / (N_MAX - 1);
    var dot = W < 700 ? 4 : 6;
    var count = 0, stems = el("g", {}), dots = el("g", {});
    for (var n = 1; n <= N_MAX; n++) {
      var pos = at + 12 * Math.log2(n);
      if (hz(pos) > F_HI + 0.5) break;
      count++;
      var near = Math.round(pos), X = x(pos), Y = floor - (n - 1) * step;
      stems.appendChild(el("line", { "class": "r-stem", x1: X, x2: X, y1: Y, y2: top, stroke: rgb(near) }));
      dots.appendChild(el("circle", { "class": "r-dot", cx: X, cy: Y, r: dot, fill: rgb(near) }));
      if (W >= 700) {
        var left = X > 44;
        dots.appendChild(el("text", {
          "class": "r-n", x: left ? X - dot - 5 : X + dot + 5, y: Y + 4, "text-anchor": left ? "end" : "start"
        }, "×" + n));
      }
      if (keyEls[near]) keyEls[near].style.fill = rgb(near);
      if (octEls[near]) octEls[near].style.fill = "var(--ground)";
    }
    live.appendChild(stems);
    live.appendChild(dots);
    return count;
  }

  function read(count) {
    var f = hz(root);
    var key = doc.getElementById("readKey");
    key.textContent = "";
    var sw = doc.createElement("span");
    sw.className = "swatch";
    sw.style.background = rgb(root);
    key.appendChild(sw);
    key.appendChild(doc.createTextNode(name(root)));
    doc.getElementById("readHz").textContent = num(f, f < 1000 ? 1 : 0);
    doc.getElementById("readN").textContent = String(count);
    svg.setAttribute("aria-valuenow", String(root));
    svg.setAttribute("aria-valuetext", name(root) + ", " + num(f, 1) + " Hz, " + count);
  }

  function set(m) {
    root = Math.max(LO, Math.min(HI, Math.round(m)));
    read(draw(root));
  }

  function fromPointer(ev) {
    var box = svg.getBoundingClientRect();
    set((ev.clientX - box.left) * (W / box.width) / unit + LO - 0.5);
  }

  var sliding = 0;
  function stopSlide() { if (sliding) global.cancelAnimationFrame(sliding); sliding = 0; }

  svg.addEventListener("pointermove", function (ev) {
    if (ev.pointerType === "touch" && !ev.buttons) return;
    stopSlide(); fromPointer(ev);
  });
  svg.addEventListener("pointerdown", function (ev) { stopSlide(); fromPointer(ev); });
  svg.addEventListener("keydown", function (ev) {
    var d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 12, PageDown: -12 }[ev.key];
    if (ev.key === "Home") { ev.preventDefault(); stopSlide(); set(LO); return; }
    if (ev.key === "End") { ev.preventDefault(); stopSlide(); set(HI); return; }
    if (!d) return;
    ev.preventDefault(); stopSlide(); set(root + d);
  });

  /* One movement on arrival, an octave long: the shape holds, the place changes. */
  function arrive() {
    var still = global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !global.requestAnimationFrame) { set(root); return; }
    var from = root - 12, to = root, t0 = 0;
    read(draw(to));
    function frame(t) {
      if (!t0) t0 = t;
      var u = Math.min(1, (t - t0) / 1100);
      draw(from + (to - from) * (1 - Math.pow(1 - u, 4)));
      sliding = u < 1 ? global.requestAnimationFrame(frame) : 0;
    }
    sliding = global.requestAnimationFrame(frame);
  }

  var prev = global.onSymphonyLangChange;
  global.onSymphonyLangChange = function (l) {
    if (typeof prev === "function") prev(l);
    stopSlide(); build(); set(root);
  };
  var pending = 0;
  global.addEventListener("resize", function () {
    global.clearTimeout(pending);
    pending = global.setTimeout(function () { stopSlide(); build(); set(root); }, 80);
  });

  build();
  arrive();
})(typeof window !== "undefined" ? window : globalThis);
