/*!
 * Living ASCII Portrait
 * Turns a photo into an animated, interactive ASCII portrait.
 * Everything (background removal, ASCII conversion, animation) runs in the browser,
 * so changing the portrait is as simple as replacing the image file.
 */
(() => {
  'use strict';

  // ───────────────────────────── config ─────────────────────────────
  const DEFAULTS = {
    image: 'me.jpg',
    leftEye: { x: 0.42, y: 0.40 },
    rightEye: { x: 0.58, y: 0.40 },
    chin: { x: 0.50, y: 0.62 },
    columns: 140,
    theme: 'silver',
    hair: 'short',
    removeBackground: true,
    bgTolerance: 0.16,
    shadowFloor: 0.16,
    brightness: 0,
    contrast: 1.05,
    gamma: 1.0,
    sharpen: 0.9,
    equalize: 0.5,
    invert: false,
    zoom: true,
    glow: 0.45,
    caption: '',
    hint: 'move your cursor · click for ripples',
    focusY: 0.5,
    zoomTo: 0,
    loop: 0,
  };

  const params = new URLSearchParams(location.search);
  const CFG = Object.assign({}, DEFAULTS, window.PORTRAIT_CONFIG || {});
  if (params.get('theme')) CFG.theme = params.get('theme');
  if (params.get('cols')) CFG.columns = +params.get('cols') || CFG.columns;
  if (params.has('nozoom')) CFG.zoom = false;
  if (params.has('caption')) CFG.caption = params.get('caption');
  const AUTO_RIPPLE = params.has('autoripple') || !!CFG.autoRipple;
  if (params.get('zoomto')) CFG.zoomTo = +params.get('zoomto') || 0;
  if (params.get('focusy')) CFG.focusY = Math.min(0.8, Math.max(0.2, +params.get('focusy') || 0.5));
  // loop mode: every motion repeats exactly every LOOP seconds (for seamless video wallpapers)
  const LOOP = Math.max(0, +(params.get('loop') || CFG.loop || 0));
  const W0 = LOOP > 0 ? (2 * Math.PI) / LOOP : 0;
  const qf = w => (W0 ? Math.max(1, Math.round(w / W0)) * W0 : w);
  const F = { drS: qf(0.21), drX: qf(0.17), drY: qf(0.23), breath: qf(1.15), sway: qf(0.575), gust1: qf(0.37), gust2: qf(0.83), hair1: qf(1.9), hair2: qf(1.15), hairP: qf(1.4), shimmer: qf(2.3), wig: qf(1.3) };
  const SETUP_PARAM = params.has('setup');
  const REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const FONT_STACK = "'JetBrains Mono', 'SFMono-Regular', Menlo, Consolas, 'DejaVu Sans Mono', 'Liberation Mono', monospace";
  const CW = 6, CH = 10; // world units per character cell (monospace aspect 0.6)
  const CANDIDATES = " .`'-,:;_~^\"!+=*<>ilrIvcxjtfzsnuoaeyhkwbdpqgmXZUJCLQ0OYAHKMRDNBW#%8&@$";
  const FLICKER = '.:,;-~+*!?';
  const STRAY = "'`,~-";
  const LUT_N = 64, BUCKETS = 16;

  const THEMES = {
    silver: t => { const g = 26 + 229 * Math.pow(t, 0.92), k = t * t; return [g * (1 - 0.10 * k), g * (1 - 0.04 * k), Math.min(255, g * (1 + 0.03 * k))]; },
    matrix: t => { const g = 22 + 233 * t; return [g * 0.28, g, g * 0.5]; },
    amber: t => { const g = 22 + 233 * t; return [g, g * 0.72, g * 0.32]; },
    ice: t => { const g = 22 + 233 * t; return [g * 0.6, g * 0.85, g]; },
    rose: t => { const g = 22 + 233 * t; return [g, g * 0.62, g * 0.76]; },
    gold: t => { const g = 22 + 233 * t; return [g, g * 0.84, g * 0.5]; },
  };
  const theme = THEMES[CFG.theme] || THEMES.silver;

  // ───────────────────────────── DOM ─────────────────────────────
  const $ = id => document.getElementById(id);
  const canvas = $('stage');
  const ctx = canvas.getContext('2d', { alpha: false });
  const elHint = $('hint'), elPanel = $('panel'), elMsg = $('message'), elDrop = $('drop'), elToast = $('toast');

  // ───────────────────────────── utils ─────────────────────────────
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const smoother = t => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
  let seed = 20261129;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  function blur1(src, w, h, r) {
    r = Math.round(r);
    if (r < 1) return src.slice();
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h), d = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const row = y * w; let acc = 0;
      for (let k = -r; k <= r; k++) acc += src[row + clamp(k, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        tmp[row + x] = acc / d;
        acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += tmp[clamp(k, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = acc / d;
        acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    return out;
  }

  function morph(src, w, h, dilate) {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = src[y * w + x];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = clamp(x + dx, 0, w - 1), yy = clamp(y + dy, 0, h - 1), s = src[yy * w + xx];
        v = dilate ? Math.max(v, s) : Math.min(v, s);
      }
      out[y * w + x] = v;
    }
    return out;
  }

  function keepMainComponents(fg, w, h) {
    const N = w * h, label = new Int32Array(N).fill(-1), q = new Int32Array(N), sizes = [];
    for (let i = 0; i < N; i++) {
      if (fg[i] < 0.5 || label[i] >= 0) continue;
      const id = sizes.length; let qh = 0, qt = 0; q[qt++] = i; label[i] = id;
      while (qh < qt) {
        const j = q[qh++], x = j % w, y = (j / w) | 0;
        if (x > 0 && fg[j - 1] >= 0.5 && label[j - 1] < 0) { label[j - 1] = id; q[qt++] = j - 1; }
        if (x < w - 1 && fg[j + 1] >= 0.5 && label[j + 1] < 0) { label[j + 1] = id; q[qt++] = j + 1; }
        if (y > 0 && fg[j - w] >= 0.5 && label[j - w] < 0) { label[j - w] = id; q[qt++] = j - w; }
        if (y < h - 1 && fg[j + w] >= 0.5 && label[j + w] < 0) { label[j + w] = id; q[qt++] = j + w; }
      }
      sizes.push(qt);
    }
    if (!sizes.length) return fg;
    const big = Math.max(...sizes) * 0.03;
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) out[i] = label[i] >= 0 && sizes[label[i]] >= big ? 1 : 0;
    return out;
  }

  // ───────────────────────────── glyphs ─────────────────────────────
  let GLYPHS = [], LUT = new Uint8Array(LUT_N), FLICK_IDX = [], STRAY_IDX = [];

  function measureGlyphs() {
    const w = 32, h = 52;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.font = `500 46px ${FONT_STACK}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    const chars = Array.from(new Set(CANDIDATES.split('')));
    const list = chars.map(ch => {
      g.clearRect(0, 0, w, h); g.fillText(ch, w / 2, h / 2);
      const d = g.getImageData(0, 0, w, h).data; let s = 0;
      for (let i = 3; i < d.length; i += 4) s += d[i];
      return { ch, c: ch === ' ' ? 0 : s / (255 * w * h) };
    }).sort((a, b) => a.c - b.c);
    GLYPHS = list.map(o => o.ch);
    const maxC = list[list.length - 1].c || 1;
    for (let k = 0; k < LUT_N; k++) {
      const target = (k / (LUT_N - 1)) * maxC; let best = 0, bd = 1e9;
      for (let j = 0; j < list.length; j++) { const dd = Math.abs(list[j].c - target); if (dd < bd) { bd = dd; best = j; } }
      LUT[k] = best;
    }
    LUT[0] = 0;
    FLICK_IDX = FLICKER.split('').map(ch => GLYPHS.indexOf(ch)).filter(i => i > 0);
    STRAY_IDX = STRAY.split('').map(ch => GLYPHS.indexOf(ch)).filter(i => i > 0);
  }

  function buildAtlas(cssW, cssH) {
    const tw = Math.max(2, Math.round(cssW * dpr)), th = Math.max(3, Math.round(cssH * dpr));
    const cv = document.createElement('canvas');
    cv.width = tw * GLYPHS.length; cv.height = th * BUCKETS;
    const g = cv.getContext('2d');
    let fs = th * 0.98; g.font = `500 ${fs}px ${FONT_STACK}`;
    const mw = g.measureText('M').width;
    if (mw > tw * 1.04) { fs *= (tw * 1.04) / mw; g.font = `500 ${fs}px ${FONT_STACK}`; }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let b = 0; b < BUCKETS; b++) {
      const [r, gg, bb] = theme(b / (BUCKETS - 1));
      g.fillStyle = `rgb(${r | 0},${gg | 0},${bb | 0})`;
      for (let k = 1; k < GLYPHS.length; k++) g.fillText(GLYPHS[k], k * tw + tw / 2, b * th + th * 0.54);
    }
    return { cv, tw, th };
  }

  // ───────────────────────────── image analysis ─────────────────────────────
  function loadImage(src) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('Could not load ' + src));
      im.src = src;
    });
  }

  function drawDownscaled(g, img, W, H) {
    let src = img, sw = img.naturalWidth, sh = img.naturalHeight;
    while (sw > W * 2.2 && sh > H * 2.2) {
      const c = document.createElement('canvas');
      c.width = Math.round(sw / 2); c.height = Math.round(sh / 2);
      const cg = c.getContext('2d'); cg.imageSmoothingQuality = 'high';
      cg.drawImage(src, 0, 0, c.width, c.height);
      src = c; sw = c.width; sh = c.height;
    }
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, W, H);
  }

  // sRGB → CIE Lab (perceptual distances: skin vs. a white wall separates far better than in RGB)
  const SRGB_LIN = new Float32Array(256).map((_, c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  function toLab(Rc, Gc, Bc, N) {
    const L = new Float32Array(N), a = new Float32Array(N), b = new Float32Array(N);
    const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    for (let i = 0; i < N; i++) {
      const R = SRGB_LIN[Rc[i] | 0], G = SRGB_LIN[Gc[i] | 0], B = SRGB_LIN[Bc[i] | 0];
      const fx = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047), fy = f(R * 0.2126 + G * 0.7152 + B * 0.0722), fz = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
      L[i] = 116 * fy - 16; a[i] = 500 * (fx - fy); b[i] = 200 * (fy - fz);
    }
    return [L, a, b];
  }

  function removeBackground(Rc, Gc, Bc, w, h, tol, protect) {
    const N = w * h;
    const [Lab0, Laba, Labb] = toLab(Rc, Gc, Bc, N);
    const l = blur1(Lab0, w, h, 1), a = blur1(Laba, w, h, 1), b = blur1(Labb, w, h, 1);
    // edge strength (lightness slope per texel) — the fill will not cross strong edges
    const grad = new Float32Array(N);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      grad[i] = Math.hypot((l[i + 1] - l[i - 1]) / 2, (l[i + w] - l[i - w]) / 2) + 0.5 * Math.hypot((a[i + 1] - a[i - 1]) / 2, (b[i + w] - b[i - w]) / 2);
    }
    const bw = Math.max(2, Math.round(Math.min(w, h) * 0.015));
    const border = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (x < bw || y < bw || x >= w - bw || y >= h - bw) border.push(y * w + x);
    }
    const med = arr => { arr.sort((p, q) => p - q); return arr[arr.length >> 1]; };
    const bg = [med(border.map(i => l[i])), med(border.map(i => a[i])), med(border.map(i => b[i]))];
    const tolE = tol * 70, gThr = 4.5;
    const dBg = i => Math.hypot(l[i] - bg[0], a[i] - bg[1], b[i] - bg[2]);
    const dPair = (i, j) => Math.hypot(l[i] - l[j], a[i] - a[j], b[i] - b[j]);

    let near = 0;
    for (const i of border) if (dBg(i) < tolE) near++;
    if (near / border.length < 0.35) { console.warn('[portrait] Background looks busy — skipping background removal. A plain background or a transparent PNG works best.'); return null; }

    const isBg = new Uint8Array(N), q = new Int32Array(N); let qh = 0, qt = 0;
    for (const i of border) if (!isBg[i] && dBg(i) < tolE && !(protect && protect[i])) { isBg[i] = 1; q[qt++] = i; }
    while (qh < qt) {
      const i = q[qh++], x = i % w, y = (i / w) | 0;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const n of nb) {
        if (n < 0 || isBg[n] || (protect && protect[n])) continue;
        const d = dBg(n), gr = grad[n];
        // close to the backdrop colour, or a gentle backdrop gradient (vignetting, soft shadows)
        if ((d < tolE && gr < gThr * 1.6) || (d < tolE * 1.7 && gr < gThr && dPair(n, i) < tolE * 0.18)) { isBg[n] = 1; q[qt++] = n; }
      }
    }
    let fg = new Float32Array(N), cnt = 0;
    for (let i = 0; i < N; i++) { fg[i] = isBg[i] ? 0 : 1; cnt += fg[i]; }
    if (cnt < N * 0.04 || cnt > N * 0.985) { console.warn('[portrait] Background removal looked unreliable — skipped.'); return null; }
    fg = morph(morph(fg, w, h, false), w, h, true);   // open: remove specks
    fg = morph(morph(fg, w, h, true), w, h, false);   // close: fill pinholes
    fg = keepMainComponents(fg, w, h);
    return blur1(fg, w, h, 2);
  }

  function analyze(img, marks) {
    const iw = img.naturalWidth, ih = img.naturalHeight, aspect = ih / iw;
    let C = Math.round(CFG.columns * (innerWidth < 700 ? 0.8 : 1));
    const eyeU = Math.abs(marks.rightEye.x - marks.leftEye.x);
    if (eyeU > 0.01) C = Math.max(C, Math.ceil(16 / eyeU));         // keep enough detail on the face
    C = clamp(C, 60, Math.min(220, Math.floor(Math.max(innerWidth, innerHeight * 0.8) / 3.2)));
    const R = Math.max(8, Math.round(C * aspect * CW / CH));
    const S = 4, TW = C * S, TH = Math.max(8, Math.round(TW * aspect));

    const cv = document.createElement('canvas'); cv.width = TW; cv.height = TH;
    const g = cv.getContext('2d', { willReadFrequently: true });
    drawDownscaled(g, img, TW, TH);
    const px = g.getImageData(0, 0, TW, TH).data;   // throws SecurityError when opened via file://

    const N = TW * TH;
    const Rc = new Float32Array(N), Gc = new Float32Array(N), Bc = new Float32Array(N), L = new Float32Array(N);
    let transparent = 0;
    for (let i = 0; i < N; i++) {
      const r = px[i * 4], gg = px[i * 4 + 1], b = px[i * 4 + 2];
      Rc[i] = r; Gc[i] = gg; Bc[i] = b;
      L[i] = (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255;
      if (px[i * 4 + 3] < 200) transparent++;
    }
    let mask = null;
    if (transparent > N * 0.01) { mask = new Float32Array(N); for (let i = 0; i < N; i++) mask[i] = px[i * 4 + 3] / 255; }
    else if (CFG.removeBackground) {
      // never let background removal eat the face: protect the face ellipse from the landmarks
      let protect = null;
      if (!marks.guess) {
        protect = new Uint8Array(N);
        const a1 = marks.leftEye.x <= marks.rightEye.x ? marks.leftEye : marks.rightEye, a2 = a1 === marks.leftEye ? marks.rightEye : marks.leftEye;
        const p1x = a1.x * TW, p1y = a1.y * TH, p2x = a2.x * TW, p2y = a2.y * TH;
        const mx = (p1x + p2x) / 2, my = (p1y + p2y) / 2, d = Math.hypot(p2x - p1x, p2y - p1y) || 1;
        const c1 = (p2x - p1x) / d, s1_ = (p2y - p1y) / d;
        const dc = Math.max(d * 0.8, -(marks.chin.x * TW - mx) * s1_ + (marks.chin.y * TH - my) * c1);
        const fa = d * 0.95, fb = dc * 0.88, fcy = dc * 0.1;
        for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
          const lx = (x - mx) * c1 + (y - my) * s1_, ly = -(x - mx) * s1_ + (y - my) * c1;
          const u = lx / fa, v = (ly - fcy) / fb;
          if (u * u + v * v < 1) protect[y * TW + x] = 1;
        }
      }
      mask = removeBackground(Rc, Gc, Bc, TW, TH, CFG.bgTolerance, protect);
    }
    if (!mask) { mask = new Float32Array(N); mask.fill(1); }

    // tone: normalise on the subject, local contrast, contrast/gamma
    const hist = new Uint32Array(256); let hn = 0;
    for (let i = 0; i < N; i++) if (mask[i] > 0.5) { hist[Math.min(255, (L[i] * 255) | 0)]++; hn++; }
    const pct = p => { let acc = 0; const target = hn * p; for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= target) return k / 255; } return 1; };
    const lo = hn > 50 ? pct(0.01) : 0, hi = hn > 50 ? pct(0.995) : 1;
    const Ln = new Float32Array(N), h2 = new Float32Array(257);
    for (let i = 0; i < N; i++) {
      Ln[i] = clamp((L[i] - lo) / Math.max(0.05, hi - lo), 0, 1);
      if (mask[i] > 0.5) h2[1 + Math.min(255, (Ln[i] * 255) | 0)]++;
    }
    for (let k = 1; k <= 256; k++) h2[k] += h2[k - 1];
    const tot = h2[256] || 1, eqAmt = clamp(CFG.equalize, 0, 1);
    for (let i = 0; i < N; i++) Ln[i] = lerp(Ln[i], h2[1 + Math.min(255, (Ln[i] * 255) | 0)] / tot, eqAmt);
    // detail at character scale + broad local contrast, so eyes/nose/mouth survive the ASCII grid
    const Lb = blur1(Ln, TW, TH, S * 1.5), Lw = blur1(Ln, TW, TH, S * 6);
    const T = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let v = Ln[i] + CFG.sharpen * (Ln[i] - Lb[i]) + 0.6 * CFG.sharpen * (Lb[i] - Lw[i]);
      v = (v - 0.5) * CFG.contrast + 0.5 + CFG.brightness;
      v = Math.pow(clamp(v, 0, 1), CFG.gamma);
      T[i] = CFG.invert ? 1 - v : v;
    }
    const floor = CFG.shadowFloor;
    const eyeTex = blur1(T, TW, TH, S / 2);

    // world geometry
    const W = C * CW, H = R * CH, REF = Math.min(W, H);
    const sorted = marks.leftEye.x <= marks.rightEye.x ? [marks.leftEye, marks.rightEye] : [marks.rightEye, marks.leftEye];
    const e1 = { x: sorted[0].x * W, y: sorted[0].y * H }, e2 = { x: sorted[1].x * W, y: sorted[1].y * H };
    const cn = { x: marks.chin.x * W, y: marks.chin.y * H };
    const ex = (e1.x + e2.x) / 2, ey = (e1.y + e2.y) / 2;
    const ed = Math.hypot(e2.x - e1.x, e2.y - e1.y) || W * 0.15;
    const ca = (e2.x - e1.x) / ed, sa = (e2.y - e1.y) / ed;
    const toLocalX = (x, y) => (x - ex) * ca + (y - ey) * sa;
    const toLocalY = (x, y) => -(x - ex) * sa + (y - ey) * ca;
    const toWorld = (lx, ly) => [ex + lx * ca - ly * sa, ey + lx * sa + ly * ca];
    const dChin = Math.max(ed * 0.8, toLocalY(cn.x, cn.y));
    const faceA = ed * 1.02, faceCy = dChin * 0.08, faceB = dChin * 0.95;
    const eSW = ed * 0.30, eSH = ed * 0.16;
    const longHair = CFG.hair === 'long';

    // cells
    const cap = C * R;
    const A = {
      hx: new Float32Array(cap), hy: new Float32Array(cap), lum: new Float32Array(cap),
      reg: new Uint8Array(cap), ev: new Float32Array(cap), eyeW: new Float32Array(cap), eyeBase: new Float32Array(cap),
      hw: new Float32Array(cap), lxn: new Float32Array(cap), lyn: new Float32Array(cap), zone: new Float32Array(cap),
      bw: new Float32Array(cap), ph: new Float32Array(cap),
      lockT: new Float32Array(cap), fallD: new Float32Array(cap), fallH: new Float32Array(cap), fallX: new Float32Array(cap),
      col: new Int16Array(cap), row: new Int16Array(cap),
    };
    const grid = new Int32Array(cap).fill(-1);
    const sampleTex = (x, y) => {
      const fx = clamp((x / W) * TW - 0.5, 0, TW - 1.001), fy = clamp((y / H) * TH - 0.5, 0, TH - 1.001);
      const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, i = y0 * TW + x0;
      const v = (eyeTex[i] * (1 - tx) + eyeTex[i + 1] * tx) * (1 - ty) + (eyeTex[i + TW] * (1 - tx) + eyeTex[i + TW + 1] * tx) * ty;
      return floor + (1 - floor) * v;
    };

    seed = 20261129;
    let n = 0;
    for (let r = 0; r < R; r++) {
      const y0 = Math.floor((r * TH) / R), y1 = Math.max(y0 + 1, Math.floor(((r + 1) * TH) / R));
      for (let c = 0; c < C; c++) {
        let sl = 0, sm = 0, cnt = 0;
        for (let y = y0; y < y1; y++) for (let x = c * S; x < (c + 1) * S; x++) { const i = y * TW + x; sl += T[i] * mask[i]; sm += mask[i]; cnt++; }
        const m = sm / cnt;
        if (m < 0.32) continue;
        const Lavg = sl / Math.max(1e-6, sm);
        const edge = smoothstep(0.32, 0.85, m);
        const hx = (c + 0.5) * CW, hy = (r + 0.5) * CH;
        A.hx[n] = hx; A.hy[n] = hy; A.col[n] = c; A.row[n] = r;
        A.lum[n] = (floor + (1 - floor) * Lavg) * (0.35 + 0.65 * edge);
        A.ph[n] = rand();

        const lx = toLocalX(hx, hy), ly = toLocalY(hx, hy);
        let reg = 5;
        for (let k = 0; k < 2; k++) {
          const u = (lx - (k ? ed / 2 : -ed / 2)) / eSW, v = ly / eSH, rr = u * u + v * v;
          if (rr < 1) { reg = 3 + k; A.ev[n] = v; A.eyeW[n] = Math.pow(1 - rr, 0.8); A.eyeBase[n] = sampleTex(hx, hy); }
        }
        if (reg === 5) {
          const fx = lx / faceA, fy = (ly - faceCy) / faceB, fr = fx * fx + fy * fy;
          if (fr < 1) reg = 2;
          else if (ly < dChin * (longHair ? 1.0 : 0.3) && Math.abs(lx) < ed * 2.6 && ly > -dChin * 2.4) {
            reg = 1; A.hw[n] = 0.35 + 0.65 * smoothstep(0, 0.55, Math.sqrt(fr) - 1);
          } else if (longHair && ly >= dChin && ly < dChin * 2.4 && Math.abs(lx) > ed * 0.7 && Math.abs(lx) < ed * 2.6 && Lavg < 0.35) {
            reg = 1; A.hw[n] = 0.2 + 0.5 * (1 - smoothstep(dChin * 1.6, dChin * 2.4, ly));
          } else if (ly < dChin * 1.05 && Math.abs(lx) < ed * 1.9) reg = 6;
        }
        A.reg[n] = reg;
        A.lxn[n] = lx / ed; A.lyn[n] = ly / ed;
        A.zone[n] = (lx < 0 ? -0.8 : 0.8) + (ly < -0.5 * dChin ? 1.7 : 0);
        A.bw[n] = smoothstep(dChin * 0.9, dChin * 1.6, ly);

        // reveal timing: top-to-bottom with a wavy front
        const fyN = hy / H, fxN = hx / W;
        A.lockT[n] = Math.max(0.25, 0.4 + 3.9 * fyN + 0.28 * Math.sin(fxN * 9.4 + fyN * 4.1) + 0.25 * rand());
        A.fallD[n] = 0.58 + 0.68 * rand();
        A.fallH[n] = (0.05 + 0.12 * rand()) * H;
        A.fallX[n] = (rand() - 0.5) * 0.03 * W;
        grid[r * C + c] = n;
        n++;
      }
    }

    // skin tone around each eye (for eyelids)
    const skin = [0, 0];
    for (let k = 0; k < 2; k++) {
      // sample the lid just above the eye and the cheek just below it (skipping brows and lashes)
      const cxk = k ? ed / 2 : -ed / 2, vals = [];
      for (let i = 0; i < n; i++) {
        const lx = A.lxn[i] * ed, ly = A.lyn[i] * ed;
        if (Math.abs(lx - cxk) > 0.85 * eSW) continue;
        if ((ly > -1.7 * eSH && ly < -1.0 * eSH) || (ly > 1.3 * eSH && ly < 2.6 * eSH)) vals.push(A.lum[i]);
      }
      if (vals.length < 3) for (let i = 0; i < n; i++) if (A.reg[i] === 2) vals.push(A.lum[i]);
      vals.sort((p, q) => p - q);
      skin[k] = vals.length ? vals[Math.floor(vals.length * 0.65)] : 0.5;
    }

    // stray hair strands on the silhouette edge
    const [fcx, fcy] = toWorld(0, faceCy);
    const edges = [];
    for (let i = 0; i < n; i++) {
      if (A.reg[i] !== 1 || A.hw[i] < 0.45) continue;
      const c = A.col[i], r = A.row[i];
      const open = (c === 0 || grid[r * C + c - 1] < 0) || (c === C - 1 || grid[r * C + c + 1] < 0) || (r === 0 || grid[(r - 1) * C + c] < 0);
      if (open) edges.push(i);
    }
    const strayCount = Math.min(edges.length, longHair ? 54 : 22);
    const stray = [];
    for (let j = 0; j < strayCount; j++) {
      const i = edges[(rand() * edges.length) | 0];
      let dx = A.hx[i] - fcx, dy = A.hy[i] - fcy; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      stray.push({ i, nx: dx, ny: dy, amp: (0.012 + 0.022 * rand()) * REF * (longHair ? 1.4 : 1), per: 4.8 + 4.4 * rand(), ph: rand() * 10, g: STRAY_IDX[j % STRAY_IDX.length] || 1 });
    }

    // falling dust for the reveal
    const dust = [];
    for (let j = 0; j < 135; j++) dust.push({ x: rand() * W, y0: -rand() * 0.3 * H, v: (0.22 + 0.35 * rand()) * H, t0: rand() * 3.2, wob: rand() * 0.01 * W, ph: rand() * 6, L: 0.25 + 0.35 * rand() });

    // zoom framing: from the top of the head (incl. hair) to just below the chin
    let topLy = 0;
    for (let i = 0; i < n; i++) if (Math.abs(A.lxn[i]) < 1.3 && A.lyn[i] * ed < topLy) topLy = A.lyn[i] * ed;
    topLy = clamp(topLy, -dChin * 1.7, -dChin * 0.6);
    const botLy = dChin * 1.3;
    const [focusX, focusY] = toWorld(0, (topLy + botLy) / 2);
    const [eyeCX, eyeCY] = [ex, ey];
    return {
      img, n, C, R, W, H, REF, TW, TH, A, skin, stray, dust,
      geo: { ex, ey, ed, ca, sa, dChin, faceA, faceB, faceCy, eSW, eSH, fcx, fcy, toWorld },
      focusX, focusY, eyeCX, eyeCY,
      faceSpanH: botLy - topLy, faceSpanW: 3.3 * ed,
      sampleTex, eyeTex, floor,
      dx: new Float32Array(n), dy: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n),
      marks: { leftEye: sorted[0], rightEye: sorted[1], chin: marks.chin },
    };
  }

  // ───────────────────────────── state ─────────────────────────────
  let P = null, IMG = null;
  let dpr = 1, vw = 0, vh = 0, s0 = 1, s1 = 1.5, atlasLo = null, atlasHi = null, vignette = null, floorFade = null;
  const bloomA = document.createElement('canvas'), bA = bloomA.getContext('2d');
  const bloomB = document.createElement('canvas'), bB = bloomB.getContext('2d');
  let t0 = performance.now(), last = t0, T = 0;
  const cam = { s: 1, tx: 0, ty: 0 };
  const pointer = { x: -1e4, y: -1e4, lastT: 0, lastMove: -1e9, speed: 0, inside: false, active: 0, lastRipple: 0 };
  const ripples = [];
  const eyes = { gx: 0, gy: 0, tx: 0, ty: 0, nextSacc: 0, lid: 0, nextBlink: 6.25, blinkAt: -1, double: false, doubled: false };
  let zoomAnim = { from: 0, to: 0, start: 0, dur: 1 };
  const setup = { active: false, points: [], showPhoto: true };
  let interacted = -1;
  const debug = { lid: null, gaze: null, frameMs: 0 };

  const RESP = [0.92, 1.72, 0.42, 0.24, 0.24, 0.92, 0.6];
  const MAXD = [0.027, 0.046, 0.010, 0.008, 0.008, 0.027, 0.018];

  function layout() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    vw = innerWidth; vh = innerHeight;
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
    canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
    bloomA.width = Math.max(1, canvas.width >> 2); bloomA.height = Math.max(1, canvas.height >> 2);
    bloomB.width = Math.max(1, canvas.width >> 3); bloomB.height = Math.max(1, canvas.height >> 3);
    vignette = ctx.createRadialGradient(vw / 2, vh * 0.45, Math.min(vw, vh) * 0.35, vw / 2, vh * 0.45, Math.hypot(vw, vh) * 0.62);
    vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,0,0.6)');
    floorFade = ctx.createLinearGradient(0, vh * 0.8, 0, vh);
    floorFade.addColorStop(0, 'rgba(0,0,0,0)'); floorFade.addColorStop(1, 'rgba(0,0,0,0.88)');
    if (!P) return;
    const margin = vw < 700 ? 0.96 : 0.9;
    s0 = Math.min((vw * margin) / P.W, (vh * margin) / P.H);
    const faceFit = Math.min((vh * 0.9) / P.faceSpanH, (vw * 0.9) / P.faceSpanW);
    const charCap = 15 / CH;   // keep characters at most ~15px tall so it still reads as ASCII
    s1 = CFG.zoomTo > 0 ? s0 * CFG.zoomTo : Math.max(s0 * 1.2, Math.min(faceFit, charCap, s0 * 2.3));
    atlasLo = buildAtlas(CW * s0, CH * s0);
    atlasHi = buildAtlas(CW * s1 * 1.02, CH * s1 * 1.02);
  }

  function setPortrait(img, marks) {
    P = analyze(img, marks);
    IMG = img;
    layout();
  }

  function replay() {
    t0 = performance.now(); T = 0;
    if (P) { P.dx.fill(0); P.dy.fill(0); P.vx.fill(0); P.vy.fill(0); }
    ripples.length = 0;
    Object.assign(eyes, { gx: 0, gy: 0, tx: 0, ty: 0, nextSacc: 7, lid: 0, nextBlink: 6.25, blinkAt: -1 });
    zoomAnim = CFG.zoom ? { from: 0, to: 1, start: 7, dur: 3.4 } : { from: 0, to: 0, start: 0, dur: 1 };
    interacted = -1;
    elHint.classList.remove('on');
  }

  function currentZoom(t) { const z = zoomAnim; return lerp(z.from, z.to, smoother((t - z.start) / z.dur)); }

  // ───────────────────────────── render loop ─────────────────────────────
  function frame(nowMs) {
    requestAnimationFrame(frame);
    if (!P || !atlasLo) return;
    const f0 = performance.now();
    const dt = clamp((nowMs - last) / 1000, 0, 1 / 30); last = nowMs;
    const still = setup.active;
    const t = still ? 60 : (nowMs - t0) / 1000 + (REDUCED ? 5 : 0);
    T = t;
    const A = P.A, G = P.geo, W = P.W, H = P.H, REF = P.REF;

    // camera
    const z = still ? 0 : currentZoom(t);
    const drift = still ? 0 : smoothstep(9.5, 12.5, t);
    const s = lerp(s0, s1, z) * (1 + 0.022 * Math.sin(t * F.drS) * drift);
    const fx = lerp(W / 2, P.focusX, z), fy = lerp(H / 2, P.focusY, z);
    const tx = vw / 2 - fx * s + 4.5 * Math.sin(t * F.drX) * drift;
    const ty = lerp(vh / 2, vh * CFG.focusY, z) - fy * s + 3.0 * Math.sin(t * F.drY + 1.1) * drift;
    cam.s = s; cam.tx = tx; cam.ty = ty;

    // pointer
    const pTarget = !still && pointer.inside && nowMs - pointer.lastMove < 2500 ? 1 : 0;
    pointer.active += (pTarget - pointer.active) * Math.min(1, dt * 6);
    pointer.speed *= Math.exp(-dt * 4);
    const pf = pointer.active * (0.55 + 0.45 * Math.min(1, pointer.speed / 700));
    const pwx = (pointer.x - tx) / s, pwy = (pointer.y - ty) / s;
    const PR = 0.13 * REF, PR2 = PR * PR, FORCE = 28 * 0.03 * REF;

    // eyes
    if (!still && LOOP && t > 1) {
      // deterministic blinks and glances that repeat every LOOP seconds
      const lt = ((t % LOOP) + LOOP) % LOOP, blinkAt = [0.17, 0.52, 0.575, 0.84];
      const curve = bt => (bt < 0 ? 0 : bt < 0.085 ? smoother(bt / 0.085) : bt < 0.135 ? 1 : bt < 0.295 ? 1 - smoother((bt - 0.135) / 0.16) : 0);
      eyes.lid = Math.max(...blinkAt.map(f => curve(lt - f * LOOP)));
      const keys = [[0, 0, 0], [0.24, 0.2, 0.03], [0.4, 0.2, 0.03], [0.44, -0.16, -0.05], [0.68, 0, 0], [0.74, 0.08, 0.1], [0.9, 0, 0]];
      let k = 0; while (k < keys.length - 1 && lt >= keys[k + 1][0] * LOOP) k++;
      const prev = keys[(k + keys.length - 1) % keys.length], cur = keys[k], e = smoother((lt - cur[0] * LOOP) / 0.14);
      eyes.gx = k === 0 ? 0 : lerp(prev[1], cur[1], e); eyes.gy = k === 0 ? 0 : lerp(prev[2], cur[2], e);
    } else if (!still && t > 1) {
      if (pointer.active > 0.3) {
        const esx = P.eyeCX * s + tx, esy = P.eyeCY * s + ty;
        eyes.tx = (2 / Math.PI) * Math.atan((pointer.x - esx) / (vw * 0.22)) * 0.38;
        eyes.ty = (2 / Math.PI) * Math.atan((pointer.y - esy) / (vh * 0.22)) * 0.22;
        eyes.nextSacc = t + 1.5;
      } else if (t > eyes.nextSacc) {
        if (Math.random() < 0.4) { eyes.tx = 0; eyes.ty = 0; }
        else { eyes.tx = (Math.random() * 2 - 1) * 0.22; eyes.ty = (Math.random() * 2 - 1) * 0.1; }
        eyes.nextSacc = t + 1.2 + Math.random() * 2.3;
      }
      const k = 1 - Math.exp(-dt * 16);
      eyes.gx += (eyes.tx - eyes.gx) * k; eyes.gy += (eyes.ty - eyes.gy) * k;
      if (eyes.blinkAt < 0 && t >= eyes.nextBlink) { eyes.blinkAt = t; eyes.double = Math.random() < 0.17; eyes.doubled = false; }
      if (eyes.blinkAt >= 0) {
        const bt = t - eyes.blinkAt, C1 = 0.085, H1 = 0.05, O1 = 0.16;
        if (bt < C1) eyes.lid = smoother(bt / C1);
        else if (bt < C1 + H1) eyes.lid = 1;
        else if (bt < C1 + H1 + O1) eyes.lid = 1 - smoother((bt - C1 - H1) / O1);
        else {
          eyes.lid = 0;
          if (eyes.double && !eyes.doubled) { eyes.doubled = true; eyes.blinkAt = t + 0.07; }
          else { eyes.blinkAt = -1; eyes.nextBlink = t + 2.7 + Math.random() * 3.7; }
        }
      }
    } else { eyes.lid = 0; eyes.gx = eyes.gy = 0; }
    if (debug.lid != null) eyes.lid = debug.lid;
    if (debug.gaze) { eyes.gx = debug.gaze[0]; eyes.gy = debug.gaze[1]; }
    const lid = eyes.lid, up = -1.15 + 1.5 * lid, lo = 1.15 - 0.8 * lid;
    const gsx = eyes.gx * G.eSW * 0.9, gsy = eyes.gy * G.eSH * 0.9;

    // ripples
    for (let j = ripples.length - 1; j >= 0; j--) {
      const r = ripples[j], age = t - r.t;
      if (age > r.life || age < 0) { ripples.splice(j, 1); continue; }
      r.front = r.speed * age; r.fade = Math.pow(1 - age / r.life, 2);
    }
    // scheduled ripples for video wallpapers (they finish before the loop restarts, so the loop stays seamless)
    let RP = ripples;
    if (!still && LOOP && AUTO_RIPPLE && t > 1) {
      const lt = ((t % LOOP) + LOOP) % LOOP, autos = [];
      const plan = [[0.07, -1.3, 2.3, 1], [0.30, 0.9, 0.7, 1], [0.42, -2.0, 1.6, 0], [0.43, -1.0, 1.6, 0], [0.44, 0.0, 1.6, 0], [0.45, 1.0, 1.6, 0], [0.46, 2.0, 1.6, 0], [0.62, -1.7, -0.5, 1], [0.80, 1.5, 2.9, 1]];
      for (const [f, lx, ly, big] of plan) {
        const age = lt - f * LOOP, life = big ? 1.6 : 1.0;
        if (age < 0 || age >= life) continue;
        const [wx, wy] = G.toWorld(lx * G.ed, ly * G.ed), r = makeRipple(wx, wy, t - age, !!big);
        r.amp *= 1.7; r.boost *= 1.5; r.width *= 1.3;   // a bit stronger than touch ripples so they read on a phone
        r.front = r.speed * age; r.fade = Math.pow(1 - age / r.life, 2); autos.push(r);
      }
      if (autos.length) RP = ripples.concat(autos);
    }
    const nr = still ? 0 : RP.length;

    // procedural motion
    const B = t * F.breath, bAmt = still ? 0 : smoothstep(3.8, 6.2, t), sB = Math.sin(B);
    const breathFace = -sB * 0.0028 * H * bAmt, breathBody = -sB * 0.0045 * H * bAmt;
    const swayFace = Math.sin(t * F.sway + 0.4) * 0.0018 * W * bAmt, expand = sB * 0.006 * bAmt;
    const hairAmt = still ? 0 : smoothstep(0.6, 5.4, t);
    const gust = 0.75 + 0.25 * Math.sin(t * F.gust1) + 0.15 * Math.sin(t * F.gust2 + 1.3);
    const hairAmp = 0.010 * REF * (CFG.hair === 'long' ? 1 : 0.5) * hairAmt * gust;
    const K = 28, DAMP = 7.8;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, vw, vh);

    if (still && setup.showPhoto && IMG) { ctx.globalAlpha = 0.28; ctx.drawImage(IMG, tx, ty, W * s, H * s); ctx.globalAlpha = 1; }

    const atlas = s < (s0 + s1) / 2 ? atlasLo : atlasHi;
    const acv = atlas.cv, atw = atlas.tw, ath = atlas.th;
    const cw = CW * s, ch = CH * s, hcw = cw / 2, hch = ch / 2;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    const n = P.n, dxA = P.dx, dyA = P.dy, vxA = P.vx, vyA = P.vy;

    for (let i = 0; i < n; i++) {
      const lt = A.lockT[i];
      let ox = 0, oy = 0, bl = 0, gs = 0, L = A.lum[i], flick = -1;
      if (t < lt) {
        const st = lt - A.fallD[i];
        if (t < st) continue;
        const p = (t - st) / A.fallD[i], e = 1 - (1 - p) * (1 - p) * (1 - p);
        oy -= (1 - e) * A.fallH[i]; ox += (1 - e) * A.fallX[i];
        flick = FLICK_IDX[((t * 16 + A.ph[i] * 40) | 0) % FLICK_IDX.length];
        L = 0.22 + 0.55 * L;
      } else if (t < lt + 0.7) bl += 0.5 * Math.exp(-(t - lt) * 7);

      const reg = A.reg[i], hx = A.hx[i], hy = A.hy[i];
      const bw = A.bw[i];
      oy += breathFace * (1 - bw) + breathBody * bw;
      ox += swayFace * (1 - bw) + (hx - P.W / 2) * expand * bw;

      if (reg === 1 && hairAmp > 0) {
        const xn = A.lxn[i], yn = A.lyn[i], zn = A.zone[i];
        const wave = 0.62 * Math.sin(yn * 3.2 - t * F.hair1 + zn) + 0.38 * Math.sin(yn * 1.4 + xn * 1.1 - t * F.hair2 + zn * 0.6);
        const a = A.hw[i] * hairAmp;
        const along = a * wave, perp = a * 0.22 * Math.sin(xn * 2.3 - t * F.hairP + zn);
        ox += along * G.ca - perp * G.sa; oy += along * G.sa + perp * G.ca;
        bl += 0.12 * A.hw[i] * Math.max(0, wave) * hairAmt;
        if (wave > 0.55 && hairAmt > 0.5) gs = 1;
      } else if ((reg === 3 || reg === 4) && flick < 0) {
        const w = A.eyeW[i];
        if (w > 0 && (gsx !== 0 || gsy !== 0)) {
          const sx = gsx * w, sy = gsy * w;
          L += P.sampleTex(hx - (sx * G.ca - sy * G.sa), hy - (sx * G.sa + sy * G.ca)) - A.eyeBase[i];
        }
        const ev = A.ev[i];
        if (ev < up || ev > lo) L = P.skin[reg - 3] * (0.93 + 0.07 * A.ph[i]);
        else if (lid > 0.06 && ev < up + 0.3) L *= 0.45;
        if (!still) bl += 0.04 * Math.sin(t * F.shimmer + A.ph[i] * 6);
      }

      for (let j = 0; j < nr; j++) {
        const r = RP[j], ddx = hx - r.x, ddy = hy - r.y, d = Math.sqrt(ddx * ddx + ddy * ddy) + 1e-3;
        const q = (d - r.front) / r.width;
        if (q > 3 || q < -3) continue;
        const band = Math.exp(-q * q) * r.fade;
        ox += (ddx / d) * r.amp * band; oy += (ddy / d) * r.amp * band; bl += r.boost * band;
      }

      // spring-damper cursor displacement
      let fxp = 0, fyp = 0;
      if (pf > 0.001) {
        const ddx = hx - pwx, ddy = hy - pwy, d2 = ddx * ddx + ddy * ddy;
        if (d2 < PR2) {
          const d = Math.sqrt(d2) + 1e-3, f = 1 - d / PR, ff = f * f * FORCE * RESP[reg] * pf, nx = ddx / d, ny = ddy / d;
          fxp = ff * (nx - ny * 0.3); fyp = ff * (ny + nx * 0.3);
        }
      }
      let vx = vxA[i], vy = vyA[i], dx = dxA[i], dy = dyA[i];
      if (fxp !== 0 || fyp !== 0 || dx !== 0 || dy !== 0 || vx !== 0 || vy !== 0) {
        vx += (fxp - K * dx - DAMP * vx) * dt; vy += (fyp - K * dy - DAMP * vy) * dt;
        dx += vx * dt; dy += vy * dt;
        const md = MAXD[reg] * REF, m2 = dx * dx + dy * dy;
        if (m2 > md * md) { const sc = md / Math.sqrt(m2); dx *= sc; dy *= sc; vx *= 0.7; vy *= 0.7; }
        if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3 && Math.abs(vx) < 1e-3 && Math.abs(vy) < 1e-3) dx = dy = vx = vy = 0;
        vxA[i] = vx; vyA[i] = vy; dxA[i] = dx; dyA[i] = dy;
        bl += Math.min(0.22, (Math.sqrt(m2) / (MAXD[reg] * REF)) * 0.2);
      }

      const x = (hx + ox + dx) * s + tx, y = (hy + oy + dy) * s + ty;
      if (x < -cw || x > vw + cw || y < -ch || y > vh + ch) continue;
      const Lf = clamp(L + bl, 0, 1);
      let gi;
      if (flick >= 0) gi = flick;
      else { const k = Math.min(LUT_N - 1, ((Lf * (LUT_N - 1)) | 0) + gs * 3); gi = LUT[k]; }
      if (gi === 0) continue;
      const b = clamp(Math.round(Lf * (BUCKETS - 1)), 1, BUCKETS - 1);
      ctx.drawImage(acv, gi * atw, b * ath, atw, ath, x - hcw, y - hch, cw, ch);
    }

    // stray hair strands
    if (!still && t > 5) {
      const fade = smoothstep(5, 7, t);
      for (const st of P.stray) {
        const per = LOOP ? LOOP / Math.max(1, Math.round(LOOP / st.per)) : st.per;
        const i = st.i, f = ((t + st.ph) % per) / per, e = Math.sin(Math.PI * f), amp = st.amp * e * e;
        const wig = Math.sin(t * F.wig + st.ph) * amp * 0.3;
        const x = (A.hx[i] + st.nx * amp - st.ny * wig + dxA[i]) * s + tx, y = (A.hy[i] + st.ny * amp + st.nx * wig + dyA[i] + breathFace) * s + ty;
        const Lf = (0.3 + 0.5 * A.lum[i]) * e * fade;
        if (Lf < 0.06) continue;
        const b = clamp(Math.round(Lf * (BUCKETS - 1)), 1, BUCKETS - 1);
        ctx.drawImage(acv, st.g * atw, b * ath, atw, ath, x - hcw, y - hch, cw, ch);
      }
    }

    // reveal dust
    if (!still && t < 5.6) {
      const dot = GLYPHS.indexOf('.') > 0 ? GLYPHS.indexOf('.') : 1;
      const fade = 1 - smoothstep(3.8, 5.4, t);
      for (const d of P.dust) {
        const age = t - d.t0; if (age < 0) continue;
        const y = d.y0 + age * d.v; if (y > H) continue;
        const x = d.x + Math.sin(age * 2 + d.ph) * d.wob;
        const Lf = d.L * fade * smoothstep(0, 0.4, age);
        const b = clamp(Math.round(Lf * (BUCKETS - 1)), 1, BUCKETS - 1);
        ctx.drawImage(acv, dot * atw, b * ath, atw, ath, x * s + tx - hcw, y * s + ty - hch, cw, ch);
      }
    }

    // bloom: downsample → soft threshold (multiply with blurred self) → add back
    if (CFG.glow > 0) {
      bA.globalCompositeOperation = 'copy'; bA.imageSmoothingEnabled = true;
      bA.drawImage(canvas, 0, 0, bloomA.width, bloomA.height);
      bB.globalCompositeOperation = 'copy'; bB.imageSmoothingEnabled = true;
      bB.drawImage(bloomA, 0, 0, bloomB.width, bloomB.height);
      bA.globalCompositeOperation = 'multiply';
      bA.drawImage(bloomB, 0, 0, bloomA.width, bloomA.height);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = CFG.glow;
      ctx.drawImage(bloomA, 0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    ctx.fillStyle = vignette; ctx.fillRect(0, 0, vw, vh);
    if (CFG.caption && !still) { ctx.fillStyle = floorFade; ctx.fillRect(0, vh * 0.8, vw, vh * 0.2); }
    drawCaption(t, still);
    if (still) drawSetupOverlay(s, tx, ty);

    debug.frameMs = debug.frameMs * 0.9 + (performance.now() - f0) * 0.1;

    // hint
    if (!still) {
      const showHint = t > 5.5 && t < 16 && (interacted < 0 || t - interacted < 3);
      elHint.classList.toggle('on', showHint);
    }
  }

  function drawCaption(t, still) {
    if (!CFG.caption) return;
    const a = still ? 0.5 : smoothstep(CFG.zoom ? 8.5 : 5.5, CFG.zoom ? 10.5 : 7.5, t) * 0.78;
    if (a <= 0) return;
    const size = clamp(vh * 0.017, 11, 16), text = CFG.caption.toUpperCase(), spacing = size * 0.42;
    ctx.font = `500 ${size}px ${FONT_STACK}`; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    let total = 0; const widths = [];
    for (const chr of text) { const w = ctx.measureText(chr).width; widths.push(w); total += w + spacing; }
    total -= spacing;
    let x = vw / 2 - total / 2; const y = vh - Math.max(44, vh * 0.06);
    const [r, g, b] = theme(0.85);
    ctx.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},${a})`;
    let k = 0;
    for (const chr of text) { ctx.fillText(chr, x, y); x += widths[k++] + spacing; }
  }

  function drawSetupOverlay(s, tx, ty) {
    const G = P.geo, ang = Math.atan2(G.sa, G.ca);
    const sc = (x, y) => [x * s + tx, y * s + ty];
    ctx.save();
    ctx.lineWidth = 1.2; ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(120,200,255,0.75)';
    let [cx, cy] = sc(...G.toWorld(0, G.faceCy));
    ctx.beginPath(); ctx.ellipse(cx, cy, G.faceA * s, G.faceB * s, ang, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,210,120,0.9)';
    for (const k of [-0.5, 0.5]) {
      [cx, cy] = sc(...G.toWorld(k * G.ed, 0));
      ctx.beginPath(); ctx.ellipse(cx, cy, G.eSW * s, G.eSH * s, ang, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ff5c7a'; ctx.fillStyle = '#ff5c7a'; ctx.lineWidth = 2;
    ctx.font = `600 12px ${FONT_STACK}`;
    setup.points.forEach((p, j) => {
      const [x, y] = sc(p.x * P.W, p.y * P.H);
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 12, y); ctx.lineTo(x + 12, y); ctx.moveTo(x, y - 12); ctx.lineTo(x, y + 12); ctx.stroke();
      ctx.fillText(String(j + 1), x + 10, y - 10);
    });
    ctx.restore();
  }

  // ───────────────────────────── interaction ─────────────────────────────
  function makeRipple(wx, wy, t, big) {
    const REF = P.REF;
    return {
      x: wx, y: wy, t,
      speed: (big ? 0.6 : 0.45) * REF, width: (big ? 0.045 : 0.03) * REF, amp: (big ? 0.02 : 0.008) * REF,
      boost: big ? 0.4 : 0.18, life: big ? 1.6 : 1.0, front: 0, fade: 1,
    };
  }
  function spawnRipple(x, y, big) {
    if (!P) return;
    ripples.push(makeRipple((x - cam.tx) / cam.s, (y - cam.ty) / cam.s, T, big));
    if (ripples.length > 8) ripples.shift();
  }

  function onMove(x, y) {
    const now = performance.now();
    const dtm = Math.max(1, now - pointer.lastT);
    const sp = pointer.x < -1e3 ? 0 : (Math.hypot(x - pointer.x, y - pointer.y) / dtm) * 1000;
    pointer.speed = Math.max(pointer.speed * 0.6, Math.min(sp, 4000));
    pointer.x = x; pointer.y = y; pointer.lastT = now; pointer.lastMove = now; pointer.inside = true;
    if (!setup.active && sp > 140 && now - pointer.lastRipple > 140) { spawnRipple(x, y, false); pointer.lastRipple = now; }
  }

  addEventListener('pointermove', e => onMove(e.clientX, e.clientY), { passive: true });
  addEventListener('pointerdown', e => {
    if (e.target !== canvas) return;
    if (setup.active) { setupClick(e.clientX, e.clientY); return; }
    onMove(e.clientX, e.clientY);
    spawnRipple(e.clientX, e.clientY, true);
    interacted = T;
  });
  document.documentElement.addEventListener('pointerleave', () => { pointer.inside = false; });
  addEventListener('blur', () => { pointer.inside = false; });
  addEventListener('resize', () => layout());

  addEventListener('keydown', e => {
    if (e.target && /input|textarea/i.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'r') { setup.active = false; elPanel.hidden = true; replay(); }
    else if (k === 'z' && !setup.active) { const zc = currentZoom(T); zoomAnim = { from: zc, to: zc > 0.5 ? 0 : 1, start: T, dur: 1.6 }; }
    else if (k === 's') snapshot();
    else if (k === 'v') recordClip(14);
    else if (k === 'p' && setup.active) setup.showPhoto = !setup.showPhoto;
    else if (k === 'escape' && setup.active) { setup.active = false; elPanel.hidden = true; replay(); }
  });

  // ───────────────────────────── setup mode ─────────────────────────────
  const fmt = v => v.toFixed(4);
  function marksCode(m) {
    return `leftEye:  { x: ${fmt(m.leftEye.x)}, y: ${fmt(m.leftEye.y)} },\nrightEye: { x: ${fmt(m.rightEye.x)}, y: ${fmt(m.rightEye.y)} },\nchin:     { x: ${fmt(m.chin.x)}, y: ${fmt(m.chin.y)} },`;
  }
  function startSetup() {
    setup.active = true; setup.points = []; renderPanel();
  }
  function renderPanel() {
    const steps = ['the eye on the <b>left</b> side of the picture', 'the eye on the <b>right</b> side of the picture', 'the bottom of the <b>chin</b>'];
    const nPts = setup.points.length;
    if (nPts < 3) {
      elPanel.innerHTML = `<h2>Setup · step ${nPts + 1} of 3</h2><p>Click ${steps[nPts]}.</p>
        <p class="dim">Dashed outlines show the current face/eye areas.<br>P toggles the photo underlay · Esc exits</p>`;
    } else {
      elPanel.innerHTML = `<h2>Looks good?</h2><p>Paste these lines into <code>config.js</code> (replace the old ones):</p>
        <pre>${marksCode(P.marks)}</pre>
        <button data-a="copy">Copy</button><button data-a="redo">Redo</button><button data-a="play">Play animation</button>`;
    }
    elPanel.hidden = false;
  }
  elPanel.addEventListener('click', e => {
    const a = e.target && e.target.dataset && e.target.dataset.a;
    if (!a) return;
    if (a === 'copy') { navigator.clipboard && navigator.clipboard.writeText(marksCode(P.marks)).then(() => toast('Copied — paste into config.js'), () => toast('Select the text and copy it')); }
    else if (a === 'redo') { setup.points = []; renderPanel(); }
    else if (a === 'play') { setup.active = false; elPanel.hidden = true; replay(); }
  });
  function setupClick(x, y) {
    if (setup.points.length >= 3) return;
    const u = clamp((x - cam.tx) / cam.s / P.W, 0, 1), v = clamp((y - cam.ty) / cam.s / P.H, 0, 1);
    setup.points.push({ x: u, y: v });
    if (setup.points.length === 3) {
      const [a, b, c] = setup.points;
      setPortrait(IMG, { leftEye: a.x <= b.x ? a : b, rightEye: a.x <= b.x ? b : a, chin: c });
    }
    renderPanel();
  }

  // ───────────────────────────── capture ─────────────────────────────
  function download(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function snapshot() { canvas.toBlob(b => b && download(b, 'ascii-portrait.png'), 'image/png'); toast('Saved snapshot'); }
  function recordClip(seconds) {
    if (!canvas.captureStream || !window.MediaRecorder) { toast('Recording is not supported in this browser'); return; }
    const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    const type = types.find(tp => MediaRecorder.isTypeSupported(tp));
    const rec = new MediaRecorder(canvas.captureStream(60), type ? { mimeType: type, videoBitsPerSecond: 12e6 } : undefined);
    const chunks = [];
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    rec.onstop = () => { const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' }); download(blob, 'ascii-portrait.' + (blob.type.includes('mp4') ? 'mp4' : 'webm')); toast('Saved video clip'); };
    setup.active = false; elPanel.hidden = true; replay(); rec.start();
    toast(`● Recording ${seconds}s…`, seconds * 1000);
    setTimeout(() => rec.stop(), seconds * 1000);
  }

  let toastTimer = 0;
  function toast(msg, ms = 2200) {
    elToast.textContent = msg; elToast.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => elToast.classList.remove('on'), ms);
  }

  // ───────────────────────────── drop your own photo ─────────────────────────────
  async function usePhotoFile(file) {
    if (!file || !/^image\//.test(file.type)) return;
    try {
      const img = await loadImage(URL.createObjectURL(file));
      elMsg.hidden = true;
      setPortrait(img, { leftEye: DEFAULTS.leftEye, rightEye: DEFAULTS.rightEye, chin: DEFAULTS.chin, guess: true });
      startSetup();
    } catch (err) { toast('Could not read that image'); }
  }
  let dragDepth = 0;
  addEventListener('dragenter', e => { e.preventDefault(); dragDepth++; elDrop.hidden = false; });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; elDrop.hidden = true; } });
  addEventListener('drop', e => {
    e.preventDefault(); dragDepth = 0; elDrop.hidden = true;
    usePhotoFile(Array.from(e.dataTransfer.files || []).find(f => /^image\//.test(f.type)));
  });

  function showMessage(html) {
    elMsg.innerHTML = html + `<p><label class="btn">Choose a photo<input type="file" accept="image/*" hidden></label></p>`;
    elMsg.hidden = false;
    elMsg.querySelector('input').addEventListener('change', e => usePhotoFile(e.target.files[0]));
  }

  // ───────────────────────────── boot ─────────────────────────────
  async function init() {
    const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    if (CFG.hint) elHint.textContent = touch && CFG.hint === DEFAULTS.hint ? 'drag your finger · tap for ripples' : CFG.hint;
    try {
      await Promise.race([document.fonts.load(`500 20px 'JetBrains Mono'`), new Promise(r => setTimeout(r, 1500))]);
    } catch (e) { /* fall back to system monospace */ }
    measureGlyphs();
    layout();
    requestAnimationFrame(frame);

    let img;
    try { img = await loadImage(CFG.image); }
    catch (e) {
      showMessage(`<h2>Photo not found</h2><p>Put your photo next to <code>index.html</code> as <code>${CFG.image}</code>, or change <code>image</code> in <code>config.js</code>.</p><p class="dim">You can also drop a photo onto this page to preview it.</p>`);
      return;
    }
    try { setPortrait(img, { leftEye: CFG.leftEye, rightEye: CFG.rightEye, chin: CFG.chin }); }
    catch (e) {
      if (e && e.name === 'SecurityError') {
        showMessage(`<h2>Open it through a server</h2><p>Browsers block reading <code>${CFG.image}</code> when the page is opened straight from a file.</p><p>It works on <b>GitHub Pages</b>, or locally with VS Code's <b>Live Server</b> (or <code>python3 -m http.server</code>).</p><p class="dim">Or drop the photo onto this page to preview it now.</p>`);
      } else { console.error(e); showMessage(`<h2>Something went wrong</h2><p>${String(e && e.message || e)}</p>`); }
      return;
    }
    if (SETUP_PARAM) startSetup(); else replay();
  }

  // exposed for debugging / automated captures
  window.asciiPortrait = { replay, snapshot, recordClip, debug, get state() { return { P, cam, T }; }, glyphs: () => ({ GLYPHS: GLYPHS.join(''), LUT: Array.from(LUT) }) };
  init();
})();
