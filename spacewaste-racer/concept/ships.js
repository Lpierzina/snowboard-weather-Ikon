// Detailed top-down ship illustrations (nose up, origin at ship center).
// Each draw function returns nothing; SHIPS[k].notes lists numbered detail callouts [x, y, text].
const SH = {};
SH.grad = (c, y0, y1, stops) => { const g = c.createLinearGradient(0, y0, 0, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
SH.hgrad = (c, x0, x1, stops) => { const g = c.createLinearGradient(x0, 0, x1, 0); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
SH.flame = (c, x, y, w, len, col) => {
  c.save(); c.globalCompositeOperation = 'lighter';
  const g = c.createLinearGradient(0, y, 0, y + len); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.2, col); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.beginPath(); c.moveTo(x - w / 2, y); c.quadraticCurveTo(x - w * 0.4, y + len * 0.5, x, y + len); c.quadraticCurveTo(x + w * 0.4, y + len * 0.5, x + w / 2, y); c.fill();
  SW.glow(c, x, y + 3, w * 1.3, col); c.restore();
};
SH.rivets = (c, pts, col = 'rgba(0,0,0,0.55)', r = 1.3) => { pts.forEach(([x, y]) => {
  c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.fillStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); c.arc(x - r * 0.35, y - r * 0.35, r * 0.45, 0, 7); c.fill(); }); };
SH.rivetLine = (c, x0, y0, x1, y1, step = 7, col) => { const n = Math.max(1, Math.floor(Math.hypot(x1 - x0, y1 - y0) / step)); const p = [];
  for (let i = 0; i <= n; i++) p.push([x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]); SH.rivets(c, p, col, 1.1); };
SH.hazard = (c, pts, step = 10, a = '#e8b42a', b = '#16120a') => { c.save(); SW.poly(c, pts); c.clip(); c.fillStyle = a; c.fill();
  c.fillStyle = b; for (let i = -400; i < 400; i += step * 2) { c.beginPath(); c.moveTo(i, -400); c.lineTo(i + step, -400); c.lineTo(i + step + 800, 400); c.lineTo(i + 800, 400); c.fill(); } c.restore(); };
SH.shadow = (c, w, h) => { c.save(); c.fillStyle = 'rgba(0,0,0,0.5)'; c.filter = 'blur(12px)'; c.beginPath(); c.ellipse(12, 18, w, h, 0, 0, 7); c.fill(); c.restore(); };
// Procedural weathering: noise layers composited inside a clip shape.
// layer: {c:[r,g,b], f:freq, sx, sy (stretch), lo, hi (threshold band), a:alpha, s:seed offset, oct}
SH.texture = (c, shape, bb, layers, seed, res = 2.5) => {
  const [bx, by, bw, bh] = bb, w = Math.ceil(bw * res), h = Math.ceil(bh * res);
  const off = document.createElement('canvas'); off.width = w; off.height = h;
  const o = off.getContext('2d'), im = o.createImageData(w, h), D = im.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = bx + x / res, Y = by + y / res; let r = 0, g = 0, b = 0, a = 0;
    for (const L of layers) {
      const n = SW.fbm(X * L.f * (L.sx || 1) + 50, Y * L.f * (L.sy || 1) + 50, seed + (L.s || 0), L.oct || 4);
      const al = SW.smooth(L.lo, L.hi, n) * L.a;
      if (al <= 0) continue;
      r = L.c[0] * al + r * (1 - al); g = L.c[1] * al + g * (1 - al); b = L.c[2] * al + b * (1 - al); a = al + a * (1 - al);
    }
    const i = (y * w + x) * 4;
    if (a > 0) { D[i] = r / a; D[i + 1] = g / a; D[i + 2] = b / a; D[i + 3] = a * 255; }
  }
  o.putImageData(im, 0, 0);
  c.save(); shape(c); c.clip(); c.drawImage(off, bx, by, bw, bh); c.restore();
};
SH.chips = (c, shape, bb, n, seed, col = '#a9a49a', size = 2.2) => {
  const r = SW.rng(seed); c.save(); shape(c); c.clip();
  for (let i = 0; i < n; i++) { const x = bb[0] + r() * bb[2], y = bb[1] + r() * bb[3]; const s = size * (0.4 + r());
    const pts = []; const k = 5 + (r() * 3 | 0); for (let j = 0; j < k; j++) { const a = j / k * 6.283; const d = s * (0.5 + r() * 0.6); pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7]); }
    SW.poly(c, pts); c.fillStyle = 'rgba(0,0,0,0.35)'; c.save(); c.translate(0.6, 0.6); c.fill(); c.restore(); c.fillStyle = col; c.fill(); }
  c.restore();
};
SH.weld = (c, pts, w = 3) => {
  for (let k = 0; k < pts.length - 1; k++) { const [x0, y0] = pts[k], [x1, y1] = pts[k + 1]; const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (w * 0.55));
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; const g = c.createRadialGradient(x - w * 0.2, y - w * 0.2, 0, x, y, w * 0.6);
      g.addColorStop(0, '#e6d8c0'); g.addColorStop(0.5, '#8a7a66'); g.addColorStop(1, '#3a2e24'); c.fillStyle = g; c.beginPath(); c.arc(x, y, w * 0.55, 0, 7); c.fill(); } }
};
SH.dent = (c, x, y, r) => {
  let g = c.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r); g.addColorStop(0, 'rgba(0,0,0,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  g = c.createRadialGradient(x + r * 0.35, y + r * 0.35, 0, x + r * 0.2, y + r * 0.2, r * 0.7); g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
};
SH.scorch = (c, x, y, rx, ry, a = 0.7) => { c.save(); c.translate(x, y); c.scale(1, ry / rx);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, rx); g.addColorStop(0, `rgba(12,6,2,${a})`); g.addColorStop(0.6, `rgba(30,16,8,${a * 0.5})`); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, rx, 0, 7); c.fill(); c.restore(); };
SH.scratches = (c, shape, bb, n, seed, col = 'rgba(230,225,210,0.55)', len = 14, ang = 0) => {
  const r = SW.rng(seed); c.save(); shape(c); c.clip(); c.strokeStyle = col; c.lineCap = 'round';
  for (let i = 0; i < n; i++) { const x = bb[0] + r() * bb[2], y = bb[1] + r() * bb[3], a = ang + (r() - 0.5) * 0.6, l = len * (0.3 + r());
    c.lineWidth = 0.4 + r() * 0.9; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }
  c.restore();
};
SH.panelLines = (c, shape, lines, col = 'rgba(0,0,0,0.35)', w = 0.9) => { c.save(); shape(c); c.clip(); c.strokeStyle = col; c.lineWidth = w;
  lines.forEach(l => { c.beginPath(); c.moveTo(l[0], l[1]); c.lineTo(l[2], l[3]); c.stroke(); }); c.restore(); };
SH.gloss = (c, shape, x0, y0, x1, y1, a = 0.35) => { c.save(); shape(c); c.clip(); const g = c.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.45, `rgba(255,255,255,${a})`); g.addColorStop(0.55, `rgba(255,255,255,${a * 0.6})`); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(-300, -300, 600, 600); c.restore(); };
SH.roundel = (c, x, y, r, a = 1) => { c.save(); c.globalAlpha *= a; c.fillStyle = '#2b4a7a'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.fillStyle = '#e8e8f0'; c.beginPath(); for (let i = 0; i < 10; i++) { const an = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * 0.4 : r * 0.85; c.lineTo(x + Math.cos(an) * d, y + Math.sin(an) * d); } c.fill();
  c.strokeStyle = '#c8303a'; c.lineWidth = r * 0.12; c.beginPath(); c.arc(x, y, r * 0.95, 0, 7); c.stroke(); c.restore(); };

// weathering presets
const W_ORANGE = [
  { c: [96, 116, 132], f: 0.07, lo: 0.6, hi: 0.63, a: 0.95, s: 1 },            // paint flaked to old blue-grey primer
  { c: [86, 38, 14], f: 0.05, sx: 1.6, sy: 0.25, lo: 0.45, hi: 0.78, a: 0.75, s: 2 }, // rust streaks flowing aft
  { c: [158, 78, 28], f: 0.13, lo: 0.6, hi: 0.78, a: 0.55, s: 3 },             // orange rust bloom
  { c: [92, 168, 140], f: 0.09, lo: 0.67, hi: 0.74, a: 0.8, s: 4 },            // verdigris
  { c: [28, 16, 8], f: 0.03, lo: 0.45, hi: 0.95, a: 0.4, s: 5 },               // grime
];
const W_COPPER = [
  { c: [70, 38, 18], f: 0.05, lo: 0.35, hi: 0.8, a: 0.55, s: 6 },
  { c: [88, 172, 142], f: 0.11, lo: 0.44, hi: 0.6, a: 0.9, s: 7 },
  { c: [140, 210, 180], f: 0.22, lo: 0.6, hi: 0.72, a: 0.7, s: 8 },
  { c: [50, 110, 92], f: 0.05, sx: 1.5, sy: 0.3, lo: 0.55, hi: 0.75, a: 0.6, s: 9 },
];
const W_GREY = [
  { c: [120, 55, 20], f: 0.05, sx: 1.8, sy: 0.25, lo: 0.5, hi: 0.78, a: 0.7, s: 10 },
  { c: [40, 30, 24], f: 0.04, lo: 0.45, hi: 0.9, a: 0.45, s: 11 },
  { c: [170, 90, 40], f: 0.16, lo: 0.66, hi: 0.76, a: 0.5, s: 12 },
];
const W_OLIVE = [
  { c: [60, 46, 28], f: 0.035, lo: 0.4, hi: 0.9, a: 0.55, s: 13 },              // mud/grime
  { c: [150, 150, 140], f: 0.09, lo: 0.69, hi: 0.72, a: 0.9, s: 14 },           // paint chipped to bare steel
  { c: [30, 26, 18], f: 0.05, sx: 1.6, sy: 0.25, lo: 0.55, hi: 0.8, a: 0.55, s: 15 }, // oil streaks
  { c: [110, 60, 24], f: 0.14, lo: 0.7, hi: 0.78, a: 0.6, s: 16 },             // rust spots
];
const W_PINK = [
  { c: [60, 20, 50], f: 0.05, sx: 1.8, sy: 0.22, lo: 0.6, hi: 0.85, a: 0.35, s: 17 },  // light exhaust grime streaks
  { c: [255, 235, 245], f: 0.2, lo: 0.74, hi: 0.78, a: 0.6, s: 18 },          // micro paint chips
];
const W_BLACK = [
  { c: [60, 66, 84], f: 0.06, lo: 0.55, hi: 0.8, a: 0.35, s: 19 },
  { c: [5, 5, 8], f: 0.05, sx: 1.6, sy: 0.25, lo: 0.6, hi: 0.85, a: 0.6, s: 20 },
];

// ------------------------------------------------------------------ SCRAP COMET
function drawScrapComet(c) {
  const LW = [[-24, -12], [-140, 38], [-152, 70], [-120, 72], [-26, 58]];
  const RW = [[24, -2], [96, 20], [102, 58], [26, 56]];
  const BODY = [[0, -122], [20, -84], [28, 38], [22, 100], [-22, 100], [-28, 38], [-20, -84]];
  const P = p => cc => SW.poly(cc, p);
  SH.shadow(c, 125, 115);
  SH.flame(c, 0, 108, 34, 74, 'rgba(255,140,40,0.9)'); SH.flame(c, 86, 70, 14, 36, 'rgba(255,170,60,0.9)');
  c.lineWidth = 1.5; c.strokeStyle = '#2a140a';
  // left wing (salvaged Coalition fighter wing, repainted)
  c.fillStyle = SH.hgrad(c, -150, -20, ['#6a2e14', '#b65a2a']); SW.poly(c, LW); c.fill();
  c.save(); SW.poly(c, LW); c.clip(); SH.roundel(c, -98, 50, 13, 0.55); c.restore();
  SH.texture(c, P(LW), [-155, -15, 135, 90], W_ORANGE, 11);
  SH.panelLines(c, P(LW), [[-40, -4, -46, 60], [-70, 10, -74, 66], [-100, 24, -104, 70], [-30, 30, -150, 62]]);
  c.fillStyle = 'rgba(224,192,64,0.85)'; SW.poly(c, [[-60, 22], [-128, 52], [-126, 58], [-60, 30]]); c.fill();
  SH.texture(c, P([[-60, 22], [-128, 52], [-126, 58], [-60, 30]]), [-130, 20, 72, 40], [{ c: [70, 40, 14], f: 0.2, lo: 0.5, hi: 0.6, a: 0.85 }], 3);
  SH.chips(c, P(LW), [-150, 20, 40, 52], 14, 5, '#9aa4aa', 2);
  SH.rivetLine(c, -28, -6, -30, 54, 6);
  SW.poly(c, LW); c.stroke();
  // right stub wing: grey salvage panel
  c.fillStyle = SH.hgrad(c, 20, 100, ['#8a959c', '#59646d']); SW.poly(c, RW); c.fill();
  SH.texture(c, P(RW), [22, -4, 82, 64], W_GREY, 21);
  SH.hazard(c, [[70, 42], [100, 46], [102, 58], [70, 57]], 6);
  SH.texture(c, P([[70, 42], [100, 46], [102, 58], [70, 57]]), [68, 40, 36, 20], [{ c: [60, 50, 40], f: 0.25, lo: 0.5, hi: 0.6, a: 0.8 }], 31);
  SH.rivets(c, [[34, 4], [50, 9], [66, 14], [82, 19], [34, 50], [50, 51], [66, 52], [82, 53]]);
  // duct tape repair
  c.save(); c.translate(52, 30); c.rotate(-0.5); c.fillStyle = 'rgba(190,190,195,0.85)'; c.fillRect(-14, -4, 28, 8);
  c.strokeStyle = 'rgba(80,80,85,0.6)'; c.lineWidth = 0.5; for (let i = -12; i < 14; i += 3) { c.beginPath(); c.moveTo(i, -4); c.lineTo(i, 4); c.stroke(); } c.restore();
  c.strokeStyle = '#2a140a'; c.lineWidth = 1.5; SW.poly(c, RW); c.stroke();
  // copper coolant pod on right wing
  const POD = cc => { cc.beginPath(); cc.roundRect(76, 22, 20, 50, 7); };
  c.fillStyle = SH.hgrad(c, 76, 96, ['#7a4420', '#d08a50', '#8a4a22']); POD(c); c.fill();
  SH.texture(c, POD, [74, 20, 24, 54], W_COPPER, 41, 4);
  c.strokeStyle = '#2a140a'; POD(c); c.stroke();
  [32, 46, 60].forEach(y => { c.strokeStyle = 'rgba(40,20,10,0.6)'; c.beginPath(); c.moveTo(77, y); c.lineTo(95, y); c.stroke(); });
  SH.scorch(c, 86, 72, 12, 6, 0.8);
  // fuselage
  c.fillStyle = SH.hgrad(c, -30, 30, ['#6b2e14', '#d4762f', '#8c3e18']); SW.poly(c, BODY); c.fill();
  SH.texture(c, P(BODY), [-30, -124, 60, 226], W_ORANGE, 51);
  SH.panelLines(c, P(BODY), [[-30, -40, 30, -40], [-30, -5, 30, -5], [-30, 30, 30, 30], [-30, 66, 30, 66], [0, -95, 0, -84]]);
  SH.chips(c, P(BODY), [-28, -120, 56, 60], 18, 7, '#9aa4aa', 1.6);
  // hull patches
  c.save(); c.translate(-10, 10); c.rotate(0.15);
  const PG = cc => cc.rect(-12, -14, 24, 30); c.fillStyle = '#7d8a90'; c.beginPath(); PG(c); c.fill();
  SH.texture(c, cc => { cc.beginPath(); PG(cc); }, [-12, -14, 24, 30], W_GREY, 61, 4);
  SH.weld(c, [[-12, -14], [12, -14], [12, 16], [-12, 16], [-12, -14]], 2.2); c.restore();
  c.save(); c.translate(13, -38); c.rotate(-0.2);
  const PC = cc => { cc.beginPath(); cc.rect(-7, -11, 14, 23); };
  c.fillStyle = '#b87333'; PC(c); c.fill(); SH.texture(c, PC, [-7, -11, 14, 23], W_COPPER, 71, 4);
  SH.rivets(c, [[-5, -9], [5, -9], [-5, 10], [5, 10]], 'rgba(30,15,5,0.7)', 1); c.restore();
  c.save(); c.translate(10, 60); c.rotate(0.05);
  const PY = cc => { cc.beginPath(); cc.rect(-9, -10, 17, 20); };
  c.fillStyle = '#c9a23a'; PY(c); c.fill(); SH.texture(c, PY, [-9, -10, 17, 20], W_GREY, 81, 4);
  SH.weld(c, [[-9, -10], [8, -10]], 2); c.restore();
  // copper pipes with verdigris
  c.lineCap = 'round';
  [[-18, -30, -34, 0, -30, 40, -18, 80], [18, -20, 32, 10, 30, 50, 20, 84]].forEach(([a, b, c1, d, e, f, g, h], k) => {
    c.strokeStyle = '#3a2214'; c.lineWidth = 5; c.beginPath(); c.moveTo(a, b); c.bezierCurveTo(c1, d, e, f, g, h); c.stroke();
    c.strokeStyle = '#b87333'; c.lineWidth = 3; c.stroke();
    c.strokeStyle = 'rgba(240,200,150,0.6)'; c.lineWidth = 0.8; c.stroke();
    const r = SW.rng(90 + k); for (let i = 0; i < 9; i++) { const t = r(); const x = (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * c1 + 3 * (1 - t) * t * t * e + t ** 3 * g;
      const y = (1 - t) ** 3 * b + 3 * (1 - t) ** 2 * t * d + 3 * (1 - t) * t * t * f + t ** 3 * h; c.fillStyle = `rgba(${90 + r() * 50},${170 + r() * 40},${140 + r() * 30},0.9)`; c.beginPath(); c.arc(x, y, 1 + r() * 1.6, 0, 7); c.fill(); }
    [[a, b], [g, h]].forEach(([x, y]) => { c.fillStyle = '#5a3a24'; c.beginPath(); c.arc(x, y, 3, 0, 7); c.fill(); });
  });
  // nose art: little comet
  c.save(); c.translate(-4, -96); c.rotate(-0.4); c.fillStyle = 'rgba(255,230,160,0.8)'; c.beginPath(); c.arc(0, 0, 3, 0, 7); c.fill();
  c.strokeStyle = 'rgba(255,200,120,0.6)'; c.lineWidth = 2; c.beginPath(); c.moveTo(2, 2); c.lineTo(10, 12); c.stroke(); c.restore();
  // cockpit with crack + sealant
  c.fillStyle = SH.grad(c, -90, -40, ['#e9fff6', '#46c2b0', '#0e3a36']); c.beginPath(); c.ellipse(0, -64, 11, 24, 0, 0, 7); c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(-6, -78); c.lineTo(-1, -70); c.lineTo(-4, -63); c.lineTo(2, -55); c.moveTo(-1, -70); c.lineTo(4, -72); c.stroke();
  c.strokeStyle = 'rgba(230,200,120,0.7)'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(-7, -79); c.lineTo(-2, -71); c.stroke();
  c.strokeStyle = '#2a140a'; c.lineWidth = 2; c.beginPath(); c.ellipse(0, -64, 11, 24, 0, 0, 7); c.stroke();
  c.strokeStyle = '#3a2a20'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-10, -64); c.lineTo(10, -64); c.stroke();
  // main engine block + scorch
  SH.scorch(c, 0, 96, 26, 14, 0.85);
  c.fillStyle = '#2e2622'; c.beginPath(); c.roundRect(-20, 92, 40, 18, 4); c.fill();
  c.strokeStyle = '#4a3a30'; c.lineWidth = 1; for (let x = -16; x <= 16; x += 4) { c.beginPath(); c.moveTo(x, 94); c.lineTo(x, 108); c.stroke(); }
  c.lineWidth = 1.5; c.strokeStyle = '#2a140a'; SW.poly(c, BODY); c.stroke();
  // faded registration
  c.save(); c.rotate(-Math.PI / 2); c.font = '700 10px "DejaVu Sans Mono"'; c.fillStyle = 'rgba(255,235,205,0.7)'; c.fillText('VX-77', -38, 24); c.restore();
}

// ------------------------------------------------------------------ PINK PHANTOM
function drawPinkPhantom(c) {
  const BODY = [[0, -150], [9, -70], [16, 50], [12, 112], [-12, 112], [-16, 50], [-9, -70]];
  const WING = s => [[s * 12, -4], [s * 112, 88], [s * 118, 104], [s * 14, 70]];
  const P = p => cc => SW.poly(cc, p);
  SH.shadow(c, 115, 125);
  SH.flame(c, -9, 112, 12, 84, 'rgba(255,90,210,0.95)'); SH.flame(c, 9, 112, 12, 84, 'rgba(255,90,210,0.95)');
  c.lineWidth = 1.2; c.strokeStyle = '#3a0a2a';
  [1, -1].forEach(s => {
    const w = WING(s);
    c.fillStyle = SH.hgrad(c, 0, s * 120, ['#ff6fc4', '#8a1a6a']); SW.poly(c, w); c.fill();
    SH.texture(c, P(w), [s > 0 ? 10 : -120, -6, 112, 112], W_PINK, 100 + s);
    SH.panelLines(c, P(w), [[s * 30, 12, s * 30, 74], [s * 55, 35, s * 55, 80], [s * 80, 58, s * 80, 92], [s * 14, 40, s * 118, 98]], 'rgba(60,0,40,0.35)', 0.7);
    SH.gloss(c, P(w), s * 20, 0, s * 110, 100, 0.25);
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2; c.beginPath(); c.moveTo(s * 14, 0); c.lineTo(s * 112, 89); c.stroke();
    c.strokeStyle = '#3a0a2a'; c.lineWidth = 1.2; SW.poly(c, w); c.stroke();
    c.fillStyle = '#d43a95'; SW.poly(c, [[s * 8, -56], [s * 34, -34], [s * 34, -28], [s * 9, -38]]); c.fill(); c.stroke();
    SW.glow(c, s * 116, 100, 10, s > 0 ? 'rgba(80,255,140,0.9)' : 'rgba(255,60,60,0.9)');
  });
  // painted-over Coalition roundel on right wing
  c.save(); SW.poly(c, WING(1)); c.clip();
  c.fillStyle = '#ee5cb4'; c.beginPath(); c.roundRect(52, 44, 30, 26, 3); c.fill();
  SH.roundel(c, 67, 57, 11, 0.13);
  c.strokeStyle = 'rgba(255,255,255,0.25)'; c.setLineDash([2, 2]); c.lineWidth = 0.7; c.beginPath(); c.roundRect(52, 44, 30, 26, 3); c.stroke(); c.setLineDash([]); c.restore();
  // stencils
  c.save(); c.font = '700 5px "DejaVu Sans Mono"'; c.fillStyle = 'rgba(255,255,255,0.7)'; c.translate(-40, 34); c.rotate(-0.73); c.fillText('NO STEP', -10, 0); c.restore();
  // fuselage
  c.fillStyle = SH.hgrad(c, -16, 16, ['#8a1a6a', '#ff5fbf', '#ffd0ec', '#ff5fbf', '#8a1a6a']); SW.poly(c, BODY); c.fill();
  SH.texture(c, P(BODY), [-17, -150, 34, 264], W_PINK, 110);
  SH.panelLines(c, P(BODY), [[-20, -90, 20, -90], [-20, -20, 20, -20], [-20, 20, 20, 20], [-20, 60, 20, 60]], 'rgba(60,0,40,0.4)', 0.7);
  c.fillStyle = 'rgba(255,255,255,0.85)'; c.fillRect(-1.5, -140, 3, 60); c.fillRect(-1.5, 20, 3, 70);
  // intakes
  [-1, 1].forEach(s => { c.fillStyle = '#25061a'; SW.poly(c, [[s * 9, -14], [s * 15, -10], [s * 15, 6], [s * 10, 4]]); c.fill(); });
  // heat-blued exhaust section
  c.save(); SW.poly(c, BODY); c.clip(); const hg = c.createLinearGradient(0, 80, 0, 112);
  hg.addColorStop(0, 'rgba(0,0,0,0)'); hg.addColorStop(0.3, 'rgba(210,170,90,0.6)'); hg.addColorStop(0.6, 'rgba(110,80,190,0.75)'); hg.addColorStop(1, 'rgba(40,60,140,0.85)');
  c.fillStyle = hg; c.fillRect(-20, 80, 40, 34); c.restore();
  SH.gloss(c, P(BODY), -16, -150, 10, 110, 0.3);
  // kill marks
  for (let i = 0; i < 12; i++) { const x = -13 + (i % 2) * 5, y = -32 + Math.floor(i / 2) * 6; c.fillStyle = '#fff'; c.beginPath();
    for (let j = 0; j < 10; j++) { const an = -Math.PI / 2 + j * Math.PI / 5, d = j % 2 ? 0.8 : 2; c.lineTo(x + Math.cos(an) * d, y + Math.sin(an) * d); } c.fill(); }
  // canopy
  c.fillStyle = SH.grad(c, -86, -26, ['#f5e0ff', '#9a4ad8', '#2a0a40']); c.beginPath(); c.ellipse(0, -52, 7, 28, 0, 0, 7); c.fill();
  c.fillStyle = 'rgba(255,255,255,0.6)'; c.beginPath(); c.ellipse(-2, -62, 2, 9, 0, 0, 7); c.fill();
  c.strokeStyle = '#3a0a2a'; c.beginPath(); c.ellipse(0, -52, 7, 28, 0, 0, 7); c.stroke();
  c.strokeStyle = '#3a0a2a'; SW.poly(c, BODY); c.stroke();
  c.fillStyle = '#20060f'; c.fillRect(-14, 104, 10, 10); c.fillRect(4, 104, 10, 10);
  c.strokeStyle = 'rgba(150,140,220,0.8)'; c.lineWidth = 1; c.strokeRect(-14, 104, 10, 10); c.strokeRect(4, 104, 10, 10);
  c.font = '700 9px "DejaVu Sans Mono"'; c.fillStyle = '#ffffff'; c.save(); c.translate(-62, 62); c.rotate(-0.73); c.fillText('NV-01', -14, 3); c.restore();
}

// ------------------------------------------------------------------ IRON HAULER
function drawIronHauler(c) {
  const BODY = cc => { cc.beginPath(); cc.roundRect(-70, -96, 140, 210, 12); };
  const PLOW = [[-90, -92], [90, -92], [64, -136], [-64, -136]];
  const POD = s => cc => { cc.beginPath(); cc.roundRect(s > 0 ? 68 : -104, -46, 36, 140, 8); };
  SH.shadow(c, 125, 145);
  [-54, -19, 19, 54].forEach(x => SH.flame(c, x, 116, 20, 48, 'rgba(255,150,50,0.95)'));
  c.lineWidth = 2; c.strokeStyle = '#141a0c';
  [1, -1].forEach(s => {
    c.fillStyle = SH.hgrad(c, s * 70, s * 104, ['#4e5a32', '#262d18']); POD(s)(c); c.fill();
    SH.texture(c, POD(s), [s > 0 ? 66 : -106, -48, 40, 144], W_OLIVE, 200 + s);
    for (let y = -36; y < 90; y += 22) { c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(s * 70, y); c.lineTo(s * 102, y); c.stroke(); }
    SH.dent(c, s * 86, 20 + s * 20, 7);
    c.strokeStyle = '#141a0c'; c.lineWidth = 2; POD(s)(c); c.stroke();
    SW.glow(c, s * 86, -40, 8, 'rgba(255,200,80,0.9)');
  });
  c.fillStyle = SH.grad(c, -100, 110, ['#808d50', '#5d6b3a', '#30391f']); BODY(c); c.fill();
  SH.texture(c, BODY, [-72, -98, 144, 214], W_OLIVE, 210);
  // armor plates
  for (let y = -80; y < 100; y += 44) for (let x = -60; x < 60; x += 60) {
    c.fillStyle = 'rgba(255,255,255,0.05)'; c.fillRect(x + 3, y, 54, 38); c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 1.5; c.strokeRect(x + 3, y, 54, 38);
    c.strokeStyle = 'rgba(255,255,240,0.12)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x + 4, y + 1); c.lineTo(x + 56, y + 1); c.stroke();
    SH.rivets(c, [[x + 7, y + 4], [x + 53, y + 4], [x + 7, y + 34], [x + 53, y + 34]]); }
  // welded-on extra armor (Vex's work)
  [[-66, -10, 0.08], [30, 50, -0.1]].forEach(([x, y, r], k) => { c.save(); c.translate(x + 18, y + 14); c.rotate(r);
    const PL = cc => { cc.beginPath(); cc.rect(-20, -14, 40, 28); }; c.fillStyle = '#6c7268'; PL(c); c.fill();
    SH.texture(c, PL, [-20, -14, 40, 28], W_GREY, 230 + k, 4);
    SH.weld(c, [[-20, -14], [20, -14], [20, 14], [-20, 14], [-20, -14]], 2.4); c.restore(); });
  [[-30, -20, 6], [40, -50, 8], [-40, 60, 5], [10, 84, 7], [55, 10, 5]].forEach(d => SH.dent(c, ...d));
  // clan glyph
  c.save(); c.translate(34, -32); c.strokeStyle = 'rgba(235,230,200,0.8)'; c.lineWidth = 2.5; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(-12, 10); c.lineTo(0, -12); c.lineTo(12, 10); c.closePath(); c.stroke();
  c.beginPath(); c.moveTo(-6, 10); c.quadraticCurveTo(-10, 18, -4, 22); c.moveTo(6, 10); c.quadraticCurveTo(10, 18, 4, 22); c.stroke();
  c.fillStyle = 'rgba(235,230,200,0.8)'; c.beginPath(); c.arc(0, 2, 2.5, 0, 7); c.fill(); c.restore();
  // plow: hazard stripes, scraped to bare steel on the leading edge
  SH.hazard(c, PLOW, 12);
  SH.texture(c, P => SW.poly(P, PLOW), [-92, -138, 184, 48], [
    { c: [168, 168, 160], f: 0.06, sx: 0.6, sy: 2.2, lo: 0.5, hi: 0.56, a: 0.95, s: 1 },
    { c: [80, 70, 50], f: 0.05, lo: 0.4, hi: 0.9, a: 0.45, s: 2 },
    { c: [120, 60, 24], f: 0.15, lo: 0.66, hi: 0.76, a: 0.6, s: 3 }], 240);
  c.save(); SW.poly(c, PLOW); c.clip(); const eg = c.createLinearGradient(0, -136, 0, -122); eg.addColorStop(0, 'rgba(200,200,195,0.95)'); eg.addColorStop(1, 'rgba(200,200,195,0)'); c.fillStyle = eg; c.fillRect(-100, -140, 200, 20); c.restore();
  SH.scratches(c, cc => SW.poly(cc, PLOW), [-90, -138, 180, 46], 70, 250, 'rgba(235,235,225,0.6)', 16, Math.PI / 2);
  c.strokeStyle = '#141a0c'; c.lineWidth = 2; SW.poly(c, PLOW); c.stroke();
  // cockpit with a fern inside
  c.fillStyle = '#0a1a1c'; c.beginPath(); c.roundRect(-32, -80, 64, 20, 5); c.fill();
  c.fillStyle = 'rgba(120,240,255,0.25)'; c.fillRect(-28, -77, 56, 14);
  c.save(); c.translate(20, -70); c.fillStyle = '#7a4a2a'; c.beginPath(); c.arc(0, 0, 3.5, 0, 7); c.fill();
  c.strokeStyle = '#5ad06a'; c.lineWidth = 1.4; for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(Math.cos(a) * 4, Math.sin(a) * 4 - 2, Math.cos(a) * 7, Math.sin(a) * 6); c.stroke(); } c.restore();
  c.fillStyle = 'rgba(160,250,255,0.85)'; c.fillRect(-28, -77, 30, 2);
  // turret
  c.fillStyle = '#3c4626'; c.beginPath(); c.arc(0, 20, 22, 0, 7); c.fill(); c.strokeStyle = '#141a0c'; c.stroke();
  SH.texture(c, cc => { cc.beginPath(); cc.arc(0, 20, 22, 0, 7); }, [-22, -2, 44, 44], W_OLIVE, 260, 4);
  c.fillStyle = '#20260f'; c.fillRect(-4, -26, 8, 40); c.fillStyle = '#556236'; c.beginPath(); c.arc(0, 20, 10, 0, 7); c.fill();
  SH.scorch(c, 0, -26, 6, 4, 0.9);
  // tally marks of races finished
  c.strokeStyle = 'rgba(240,240,220,0.75)'; c.lineWidth = 1.5;
  for (let g = 0; g < 3; g++) { const ox = -60 + g * 24; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(ox + i * 4, 74); c.lineTo(ox + i * 4, 90); c.stroke(); } c.beginPath(); c.moveTo(ox - 2, 88); c.lineTo(ox + 14, 76); c.stroke(); }
  // soot behind engines
  [-54, -19, 19, 54].forEach(x => SH.scorch(c, x, 108, 14, 10, 0.75));
  c.fillStyle = '#20240f'; [-54, -19, 19, 54].forEach(x => { c.fillRect(x - 11, 110, 22, 8); c.strokeStyle = '#7a5a3a'; c.lineWidth = 1; c.strokeRect(x - 11, 110, 22, 8); });
  c.strokeStyle = '#141a0c'; c.lineWidth = 2; BODY(c); c.stroke();
}

// ------------------------------------------------------------------ ECHO DRONE
function drawEchoDrone(c) {
  const WING = [[0, -116], [152, 72], [112, 86], [0, 52], [-112, 86], [-152, 72]];
  const P = cc => SW.poly(cc, WING);
  SH.shadow(c, 135, 95);
  SH.flame(c, 0, 56, 120, 42, 'rgba(60,230,255,0.85)');
  c.fillStyle = SH.grad(c, -110, 90, ['#2c3044', '#15161f', '#0a0b12']); P(c); c.fill();
  SH.texture(c, P, [-154, -118, 308, 206], W_BLACK, 300, 2);
  // hex micro-pattern
  c.save(); P(c); c.clip(); c.strokeStyle = 'rgba(120,140,190,0.09)'; c.lineWidth = 0.7;
  for (let y = -120; y < 100; y += 9) for (let x = -160; x < 160; x += 10.4) { const ox = (Math.round((y + 120) / 9) % 2) * 5.2; c.beginPath();
    for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6; c.lineTo(x + ox + Math.cos(a) * 5, y + Math.sin(a) * 5); } c.closePath(); c.stroke(); }
  c.restore();
  // scorched, nanowelded left wingtip
  c.save(); P(c); c.clip();
  const seam = [[-92, 40], [-98, 50], [-94, 58], [-102, 66], [-98, 76], [-106, 86]];
  c.fillStyle = 'rgba(90,96,112,0.55)'; SW.poly(c, [[-92, 40], [-160, 40], [-160, 100], [-106, 86], [-98, 76], [-102, 66], [-94, 58], [-98, 50]]); c.fill();
  SH.scorch(c, -120, 66, 34, 22, 0.8);
  c.shadowColor = '#3ff0ff'; c.shadowBlur = 8; c.strokeStyle = '#9ffaff'; c.lineWidth = 1.6; c.beginPath(); seam.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.stroke();
  c.shadowBlur = 0; const r = SW.rng(7); c.fillStyle = '#e6ffff'; for (let i = 0; i < 26; i++) { const k = r() * (seam.length - 1) | 0, t = r();
    const x = seam[k][0] + (seam[k + 1][0] - seam[k][0]) * t + (r() - 0.5) * 5, y = seam[k][1] + (seam[k + 1][1] - seam[k][1]) * t + (r() - 0.5) * 5; c.fillRect(x, y, 0.9, 0.9); }
  c.restore();
  // circuits
  c.save(); P(c); c.clip(); c.strokeStyle = 'rgba(63,240,255,0.75)'; c.lineWidth = 1.3; c.shadowColor = '#3ff0ff'; c.shadowBlur = 6;
  const rr = SW.rng(4);
  [1, -1].forEach(s => { for (let i = 0; i < 8; i++) { let x = s * (6 + rr() * 10), y = -60 + i * 16; c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k < 3; k++) { x += s * (14 + rr() * 24); c.lineTo(x, y); y += 8 + rr() * 10; c.lineTo(x, y); }
    c.stroke(); c.fillStyle = '#bffcff'; c.beginPath(); c.arc(x, y, 2, 0, 7); c.fill(); } });
  c.restore();
  SH.gloss(c, P, -100, -100, 60, 60, 0.18);
  c.save(); c.lineWidth = 1.5; c.strokeStyle = '#3ff0ff'; c.shadowColor = '#3ff0ff'; c.shadowBlur = 10; P(c); c.stroke(); c.restore();
  // spine
  const SP = [[0, -100], [14, -20], [10, 50], [-10, 50], [-14, -20]];
  c.fillStyle = '#20232f'; SW.poly(c, SP); c.fill();
  SH.panelLines(c, cc => SW.poly(cc, SP), [[-15, -60, 15, -60], [-15, 0, 15, 0], [-15, 25, 15, 25]], 'rgba(120,140,190,0.25)');
  // scraped-off military serial on right wing
  c.save(); c.translate(58, 30); c.rotate(0.95); c.font = '700 7px "DejaVu Sans Mono"'; c.fillStyle = 'rgba(200,205,220,0.35)';
  c.fillText('CSV DAUNTLESS', -28, -4); c.fillText('TGT-AI  K-7', -24, 5);
  c.strokeStyle = 'rgba(200,205,220,0.45)'; c.lineWidth = 0.7; for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(-30 + i * 6, -10); c.lineTo(-24 + i * 6, 8); c.stroke(); } c.restore();
  // sensor eye
  SW.glow(c, 0, -36, 30, 'rgba(63,240,255,0.7)');
  c.fillStyle = '#04121a'; c.beginPath(); c.arc(0, -36, 11, 0, 7); c.fill(); c.strokeStyle = '#3ff0ff'; c.lineWidth = 2; c.stroke();
  c.strokeStyle = 'rgba(63,240,255,0.4)'; c.lineWidth = 1; c.beginPath(); c.arc(0, -36, 15, 0, 7); c.stroke();
  c.fillStyle = '#e6ffff'; c.beginPath(); c.arc(0, -36, 4, 0, 7); c.fill();
  // engine slit
  SH.scorch(c, 0, 48, 66, 8, 0.6);
  c.fillStyle = '#bffcff'; c.fillRect(-60, 50, 120, 4); SW.glow(c, 0, 52, 70, 'rgba(63,240,255,0.5)');
  SW.glow(c, 150, 72, 10, 'rgba(255,255,255,0.9)'); SW.glow(c, -150, 72, 10, 'rgba(255,255,255,0.6)');
  c.font = '700 9px "DejaVu Sans Mono"'; c.fillStyle = 'rgba(63,240,255,0.9)'; c.textAlign = 'center'; c.fillText('K-7', 0, 30); c.textAlign = 'left';
}

const SHIPS = {
  scrap: { draw: drawScrapComet, notes: [
    [-98, 50, 'Left wing torn off a Coalition fighter. The old roundel still bleeds through the orange paint.'],
    [86, 34, 'Copper coolant pod from a mining tug, turned green with verdigris.'],
    [0, -72, 'Cracked canopy, sealed with hardware-store resin.'],
    [-10, 10, 'Hull built from six different wrecks: patched, welded and riveted.'],
    [52, 30, 'Duct tape. In space. It has held for 31 races.'],
  ] },
  phantom: { draw: drawPinkPhantom, notes: [
    [67, 57, 'Coalition roundel painted over the day Nyla quit the fleet.'],
    [-10, -18, '12 kill stars from the Battle of Lyra\'s Veil.'],
    [0, 98, 'Heat-blued titanium exhaust cans, run far past spec.'],
    [-100, 88, 'Razor-thin wings: very fast, but they tear like foil.'],
  ] },
  hauler: { draw: drawIronHauler, notes: [
    [0, -128, 'Ram plow scraped down to bare steel by 400+ debris hits.'],
    [34, -32, 'Marr clan glyph, repainted before every race.'],
    [-48, 4, 'Extra armor plates welded on by Vex Corrado (at a discount).'],
    [20, -70, 'There is a fern in the cockpit. Its name is Pebble.'],
    [-40, 82, 'Tally marks: one per race finished.'],
  ] },
  drone: { draw: drawEchoDrone, notes: [
    [0, -36, 'No cockpit and no pilot. The ship IS K-7.'],
    [58, 30, 'Old military serial, scratched out by K-7 itself.'],
    [-100, 62, 'Burned wingtip, rebuilt with a glowing nanoweld seam.'],
    [0, 52, 'One wide ion slit instead of separate engines.'],
  ] },
};
