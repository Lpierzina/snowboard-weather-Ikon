// Shared procedural helpers for SpaceWaste Racer concept art
const SW = {};
SW.hash = (x, y, s) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 144665)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
};
SW.noise = (x, y, s) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = SW.hash(xi, yi, s), b = SW.hash(xi + 1, yi, s), c = SW.hash(xi, yi + 1, s), d = SW.hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
SW.fbm = (x, y, s, oct = 5) => {
  let sum = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { sum += amp * SW.noise(x * f, y * f, s + i * 17); n += amp; amp *= 0.5; f *= 2.03; }
  return sum / n;
};
SW.rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
SW.smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
SW.setup = (canvas, W, H) => {
  const d = window.devicePixelRatio || 1;
  canvas.width = W * d; canvas.height = H * d; canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const ctx = canvas.getContext('2d'); ctx.scale(d, d); return ctx;
};
SW.nebula = (ctx, W, H, o = {}) => {
  const s = o.scale || 3, w = Math.ceil(W / s), h = Math.ceil(H / s);
  const off = document.createElement('canvas'); off.width = w; off.height = h;
  const oc = off.getContext('2d'); const im = oc.createImageData(w, h); const D = im.data;
  const P1 = [[5,2,14],[28,8,58],[78,24,138],[150,72,222],[212,165,255],[246,232,255]];
  const P2 = [[5,2,14],[44,8,48],[142,26,112],[236,72,164],[255,152,212],[255,232,246]];
  const sample = (P, t) => { t = Math.max(0, Math.min(1, t)) * (P.length - 1); const i = Math.min(P.length - 2, Math.floor(t)), f = t - i; return [0,1,2].map(k => P[i][k] + (P[i+1][k] - P[i][k]) * f); };
  const k = o.freq || 3, sd = o.seed || 1, inten = o.intensity ?? 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h, nx = u * k * (W / H), ny = v * k;
    const qx = SW.fbm(nx, ny, sd, 4), qy = SW.fbm(nx + 5.2, ny + 1.3, sd + 1, 4);
    const d = SW.fbm(nx + 2.8 * qx, ny + 2.8 * qy, sd + 2, 6);
    const band = o.band ? o.band(u, v) : 1;
    let dens = Math.max(0, (d - 0.36) * 2.5) * band;
    const dust = SW.fbm(nx * 2.1 + 9, ny * 2.1, sd + 3, 4);
    dens *= 1 - 0.75 * SW.smooth(0.5, 0.72, dust);
    dens = dens * inten;
    const m = SW.smooth(0.35, 0.65, SW.fbm(nx * 0.6 + 11, ny * 0.6, sd + 4, 3));
    const c1 = sample(P1, dens), c2 = sample(P2, dens);
    const i = (y * w + x) * 4;
    D[i] = c1[0] + (c2[0] - c1[0]) * m; D[i+1] = c1[1] + (c2[1] - c1[1]) * m; D[i+2] = c1[2] + (c2[2] - c1[2]) * m; D[i+3] = 255;
  }
  oc.putImageData(im, 0, 0);
  ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.filter = 'blur(1.5px)';
  ctx.drawImage(off, 0, 0, W, H); ctx.restore();
};
SW.glow = (ctx, x, y, r, color, mode = 'lighter') => {
  ctx.save(); ctx.globalCompositeOperation = mode;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
};
SW.stars = (ctx, W, H, n, seed) => {
  const r = SW.rng(seed); ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const x = r() * W, y = r() * H, b = Math.pow(r(), 3);
    const sz = 0.4 + b * 1.6;
    const tint = r() < 0.3 ? `rgba(255,200,240,${0.3 + b * 0.7})` : r() < 0.5 ? `rgba(190,210,255,${0.3 + b * 0.7})` : `rgba(255,255,255,${0.3 + b * 0.7})`;
    ctx.fillStyle = tint; ctx.beginPath(); ctx.arc(x, y, sz, 0, Math.PI * 2); ctx.fill();
    if (b > 0.88) {
      SW.glow(ctx, x, y, 10 + b * 14, 'rgba(255,220,250,0.35)');
      ctx.strokeStyle = 'rgba(255,230,255,0.45)'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(x - 14 * b, y); ctx.lineTo(x + 14 * b, y); ctx.moveTo(x, y - 14 * b); ctx.lineTo(x, y + 14 * b); ctx.stroke();
    }
  }
  ctx.restore();
};
SW.poly = (ctx, pts) => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); };
// Irregular debris chunk; lit from light angle la
SW.chunk = (ctx, x, y, r, rot, seed, o = {}) => {
  const rr = SW.rng(seed); const n = 6 + Math.floor(rr() * 4); const pts = [];
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + (rr() - 0.5) * 0.5; const d = r * (0.5 + rr() * 0.5); pts.push([Math.cos(a) * d, Math.sin(a) * d]); }
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const la = (o.la ?? -0.8) - rot;
  const g = ctx.createLinearGradient(Math.cos(la) * r, Math.sin(la) * r, -Math.cos(la) * r, -Math.sin(la) * r);
  g.addColorStop(0, o.lit || '#5e3a78'); g.addColorStop(0.45, o.mid || '#22142e'); g.addColorStop(1, o.dark || '#07040c');
  SW.poly(ctx, pts); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = o.rim || 'rgba(255,150,220,0.45)'; ctx.lineWidth = Math.max(0.5, r * 0.04); ctx.stroke();
  if (o.panel && r > 6) { ctx.save(); ctx.clip(); ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = Math.max(0.5, r * 0.03);
    for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * r * 0.35, -r); ctx.lineTo(i * r * 0.35, r); ctx.stroke(); } ctx.restore(); }
  if (o.ember && rr() < 0.5) SW.glow(ctx, pts[0][0] * 0.8, pts[0][1] * 0.8, r * 0.5, 'rgba(255,120,40,0.6)');
  ctx.restore();
};
SW.plate = (ctx, x, y, w, h, rot, o = {}) => {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, o.lit || '#4b2f62'); g.addColorStop(1, '#0a0612');
  ctx.beginPath(); ctx.moveTo(-w/2, -h/2); ctx.lineTo(w/2, -h/2); ctx.lineTo(w/2 - w*0.1, h/2); ctx.lineTo(-w/2 + w*0.15, h/2 - h*0.2); ctx.closePath();
  ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(255,150,220,0.4)'; ctx.lineWidth = Math.max(0.5, h * 0.05); ctx.stroke();
  if (o.stripe && w > 14) { ctx.save(); ctx.clip(); ctx.globalAlpha = 0.5; ctx.fillStyle = '#d9a12a';
    for (let i = -w; i < w; i += h * 0.6) { ctx.beginPath(); ctx.moveTo(i, -h/2); ctx.lineTo(i + h*0.3, -h/2); ctx.lineTo(i + h*0.3 - h*0.4, h/2); ctx.lineTo(i - h*0.4, h/2); ctx.fill(); } ctx.restore(); }
  ctx.restore();
};
SW.girder = (ctx, x, y, len, th, rot) => {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.strokeStyle = '#1c1028'; ctx.lineWidth = Math.max(1, th * 0.25);
  ctx.strokeRect(-len/2, -th/2, len, th);
  ctx.beginPath(); for (let i = -len/2; i < len/2; i += th) { ctx.moveTo(i, -th/2); ctx.lineTo(i + th, th/2); } ctx.stroke();
  ctx.strokeStyle = 'rgba(255,150,220,0.35)'; ctx.lineWidth = Math.max(0.5, th * 0.08);
  ctx.beginPath(); ctx.moveTo(-len/2, -th/2); ctx.lineTo(len/2, -th/2); ctx.stroke();
  ctx.restore();
};
