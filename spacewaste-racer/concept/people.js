// Character bust portraits, drawn in a 520 x 620 space (head centered near x=260).
const PW = 520, PH = 620, OUT = '#1a0c1e';
const PP = {};
PP.f = (c, d, fill, lw = 2.5, stroke = OUT) => { const p = new Path2D(d); if (fill) { c.fillStyle = fill; c.fill(p); } if (lw) { c.lineWidth = lw; c.strokeStyle = stroke; c.lineJoin = 'round'; c.stroke(p); } return p; };
PP.s = (c, d, col, lw, cap = 'round') => { c.strokeStyle = col; c.lineWidth = lw; c.lineCap = cap; c.lineJoin = 'round'; c.stroke(new Path2D(d)); };
PP.e = (c, x, y, rx, ry, fill, lw = 2.5, rot = 0) => { c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, 7); if (fill) { c.fillStyle = fill; c.fill(); } if (lw) { c.lineWidth = lw; c.strokeStyle = OUT; c.stroke(); } };
PP.lg = (c, x0, y0, x1, y1, stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
PP.rg = (c, x, y, r, stops) => { const g = c.createRadialGradient(x, y, 0, x, y, r); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
PP.big = (c, k, py = 150) => { c.translate(260, py); c.scale(k, k); c.translate(-260, -py); };
PP.clip = (c, d, fn) => { c.save(); c.clip(new Path2D(d)); fn(); c.restore(); };
PP.speckle = (c, d, n, seed, col, rad = 1) => PP.clip(c, d, () => { const r = SW.rng(seed); c.fillStyle = col;
  for (let i = 0; i < n; i++) { c.beginPath(); c.arc(r() * PW, r() * PH, rad * (0.4 + r() * 0.8), 0, 7); c.fill(); } });
// shadow side (right) on skin areas: soft darker shape
PP.shade = (c, d, col = 'rgba(70,20,60,0.28)', x0 = 270, x1 = 360) => PP.clip(c, d, () => { c.fillStyle = PP.lg(c, x0, 0, x1, 0, ['rgba(0,0,0,0)', col]); c.fillRect(0, 0, PW, PH); });
PP.eye = (c, x, y, w, h, iris, o = {}) => {
  const d = `M${x - w} ${y} C${x - w * 0.5} ${y - h * 1.3} ${x + w * 0.5} ${y - h * 1.3} ${x + w} ${y} C${x + w * 0.5} ${y + h} ${x - w * 0.5} ${y + h} ${x - w} ${y} Z`;
  PP.f(c, d, o.white || '#f3ece6', 0);
  PP.clip(c, d, () => { PP.e(c, x + (o.look || 0), y, w * 0.48, w * 0.48, iris, 0); PP.e(c, x + (o.look || 0), y, w * 0.22, w * 0.22, '#0c0610', 0);
    PP.e(c, x + (o.look || 0) - w * 0.15, y - w * 0.15, w * 0.1, w * 0.1, '#fff', 0);
    c.fillStyle = 'rgba(40,10,30,0.35)'; c.fillRect(x - w, y - h * 1.4, w * 2, h * 0.8); });
  PP.s(c, `M${x - w - 1} ${y + 1} C${x - w * 0.5} ${y - h * 1.35} ${x + w * 0.5} ${y - h * 1.35} ${x + w + (o.wing || 0)} ${y - (o.wing ? 4 : 0)}`, OUT, o.lid || 3.5);
};
// Final compositor: character drawn on its own layer, then shaded and rim-lit.
PP.render = (c, draw, rimA = '#ff7fd6', rimB = '#5ff4ff') => {
  const d = window.devicePixelRatio || 1, mk = () => { const k = document.createElement('canvas'); k.width = PW * d; k.height = PH * d; const x = k.getContext('2d'); x.scale(d, d); return [k, x]; };
  const [a, ax] = mk(); draw(ax);
  ax.save(); ax.globalCompositeOperation = 'source-atop'; ax.setTransform(1, 0, 0, 1, 0, 0);
  ax.fillStyle = PP.lg(ax, PW * d * 0.35, 0, PW * d, 0, ['rgba(20,0,40,0)', 'rgba(20,0,40,0.3)']); ax.fillRect(0, 0, a.width, a.height); ax.restore();
  const rim = (src, col, dx) => { const [k, kx] = mk(); kx.setTransform(1, 0, 0, 1, 0, 0); kx.drawImage(src, 0, 0); kx.globalCompositeOperation = 'source-in'; kx.fillStyle = col; kx.fillRect(0, 0, k.width, k.height);
    kx.globalCompositeOperation = 'source-atop'; kx.drawImage(src, dx * d, 0); return k; };
  const r1 = rim(a, rimA, 5), r2 = rim(r1, rimB, -2.5);
  c.drawImage(r2, 0, 0, PW, PH);
};

// ---------------------------------------------------------------- VEX CORRADO
function charVex(c) {
  const skin = '#c98d63', skinD = '#a8704a', hair = '#3a2418';
  // jacket
  const torso = 'M20 620 C30 520 110 468 190 455 L330 455 C410 468 490 520 500 620 Z';
  PP.f(c, torso, PP.lg(c, 0, 450, 0, 620, ['#c4622e', '#7a3416']));
  PP.speckle(c, torso, 500, 3, 'rgba(60,25,8,0.25)', 2);
  // patches with stitches
  [[70, 545, 52, 42, -0.15, '#5a6a50'], [140, 588, 40, 30, 0.1, '#8a7a5a'], [360, 600, 36, 28, 0.2, '#4a5a6a']].forEach(([x, y, w, h, r, col]) => {
    c.save(); c.translate(x, y); c.rotate(r); c.fillStyle = col; c.strokeStyle = OUT; c.lineWidth = 2; c.fillRect(-w / 2, -h / 2, w, h); c.strokeRect(-w / 2, -h / 2, w, h);
    c.setLineDash([4, 3]); c.strokeStyle = 'rgba(240,220,180,0.8)'; c.lineWidth = 1.2; c.strokeRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8); c.setLineDash([]); c.restore(); });
  c.save(); c.translate(70, 545); c.rotate(-0.15); c.font = '900 10px "DejaVu Sans"'; c.fillStyle = 'rgba(240,220,180,0.85)'; c.textAlign = 'center'; c.fillText('C&D', 0, 4); c.restore();
  // mechanical arm (viewer right)
  const pauld = 'M360 468 C420 466 478 500 494 560 L505 620 L405 620 C398 572 386 524 352 492 Z';
  PP.f(c, pauld, PP.lg(c, 360, 470, 500, 620, ['#a2aab0', '#5c656c', '#33393e']));
  PP.clip(c, pauld, () => { const r = SW.rng(12); for (let i = 0; i < 60; i++) { const x = 360 + r() * 140, y = 470 + r() * 150; c.fillStyle = r() < 0.5 ? 'rgba(130,60,20,0.45)' : 'rgba(90,170,140,0.35)'; c.beginPath(); c.ellipse(x, y, 2 + r() * 7, 1 + r() * 4, r() * 3, 0, 7); c.fill(); } });
  PP.s(c, 'M372 500 C420 498 460 520 480 556', 'rgba(0,0,0,0.45)', 2); PP.s(c, 'M392 540 C430 540 462 560 474 600', 'rgba(0,0,0,0.45)', 2);
  [[384, 486], [420, 484], [456, 498], [404, 528], [446, 534], [474, 560]].forEach(([x, y]) => PP.e(c, x, y, 3, 3, '#d8dde0', 1.2));
  PP.f(c, 'M410 560 L432 556 L452 620 L428 620 Z', PP.lg(c, 410, 0, 452, 0, ['#e8ecee', '#8a9298', '#4a5056']), 2);
  // cables from collar to arm
  [['#d8432a', 0], ['#e8b42a', 6], ['#2a2a2a', 12]].forEach(([col, o]) => { PP.s(c, `M${310 + o} ${470 + o} C${340 + o} ${480} ${350} ${500 + o} ${372 + o} ${505 + o}`, OUT, 7); PP.s(c, `M${310 + o} ${470 + o} C${340 + o} ${480} ${350} ${500 + o} ${372 + o} ${505 + o}`, col, 4); });
  // strap + wrench
  PP.f(c, 'M196 468 L236 470 L150 620 L106 620 Z', PP.lg(c, 0, 470, 0, 620, ['#4a3020', '#2a1a10']));
  PP.f(c, 'M168 528 L196 532 L190 556 L162 552 Z', '#b08a3a', 2); PP.f(c, 'M174 536 L190 538 L187 549 L171 547 Z', '#4a3020', 1.5);
  PP.f(c, 'M118 560 L128 556 L150 610 L140 615 Z M108 552 C100 540 112 528 124 534 L120 546 L130 548 L134 538 C146 546 138 562 126 562 Z', '#9aa2a8', 2);
  // collar fleece + shirt
  PP.f(c, 'M240 440 L282 440 L262 505 Z', '#3a3a42');
  const fl = 'M188 452 C196 424 226 420 242 438 L264 506 L212 526 C190 502 182 476 188 452 Z', fr = 'M332 452 C324 424 294 420 278 438 L258 506 L310 526 C332 502 338 476 332 452 Z';
  [fl, fr].forEach(d => { PP.f(c, d, '#e6d6b8'); PP.speckle(c, d, 300, 7, 'rgba(160,130,90,0.45)', 2.2); });
  // neck + dog tag
  PP.f(c, 'M222 372 L222 446 C240 466 280 466 298 446 L298 372 Z', skinD);
  PP.s(c, 'M236 440 C240 470 252 486 260 492 C268 486 280 470 284 440', '#9aa2a8', 1.5);
  PP.f(c, 'M252 488 L268 488 L268 512 L252 512 Z', '#c8ccd0', 1.8);
  PP.big(c, 1.14);
  // ears + copper hoop
  PP.e(c, 180, 272, 13, 23, skin); PP.e(c, 340, 272, 13, 23, skin); PP.e(c, 182, 274, 6, 12, skinD, 0); PP.e(c, 338, 274, 6, 12, skinD, 0);
  c.beginPath(); c.arc(341, 300, 7, 0, 7); c.lineWidth = 2.5; c.strokeStyle = '#c07a3a'; c.stroke();
  // head
  const head = 'M178 250 C176 190 210 150 260 150 C310 150 344 190 342 250 C342 300 330 340 300 365 C285 378 272 382 260 382 C248 382 235 378 220 365 C190 340 178 300 178 250 Z';
  PP.f(c, head, PP.rg(c, 240, 250, 150, ['#d9a078', skin, '#a8704a']));
  PP.shade(c, head);
  // stubble + speckle
  const stub = 'M188 296 C196 348 230 380 260 382 C290 380 324 348 332 296 C318 322 296 316 260 322 C224 316 202 322 188 296 Z';
  PP.f(c, stub, 'rgba(70,40,24,0.4)', 0); PP.speckle(c, stub, 700, 9, 'rgba(40,20,10,0.55)', 1);
  // grease smudge
  c.fillStyle = PP.rg(c, 206, 318, 22, ['rgba(30,20,15,0.45)', 'rgba(30,20,15,0)']); c.fillRect(180, 290, 60, 60);
  // eyes, brows, wrinkles
  PP.eye(c, 228, 270, 15, 7, '#6a4220'); PP.eye(c, 292, 270, 15, 7, '#6a4220', { look: 1 });
  PP.s(c, 'M214 282 C222 287 234 287 242 283', 'rgba(90,50,30,0.6)', 1.5); PP.s(c, 'M278 283 C286 287 298 287 306 282', 'rgba(90,50,30,0.6)', 1.5);
  ['M194 266 L184 262', 'M194 272 L184 274', 'M326 266 L336 262', 'M326 272 L336 274'].forEach(d => PP.s(c, d, 'rgba(90,50,30,0.6)', 1.5));
  PP.s(c, 'M204 250 C218 240 238 240 250 249', hair, 8); PP.s(c, 'M272 244 C284 234 302 234 316 242', hair, 8);
  PP.s(c, 'M246 232 L250 220 M262 232 L262 220', 'rgba(90,50,30,0.45)', 1.5);
  // nose
  PP.f(c, 'M262 262 C262 286 256 298 246 306 C254 314 270 314 278 306 C272 298 268 286 268 262 Z', 'rgba(150,90,55,0.35)', 0);
  PP.s(c, 'M262 262 C260 286 254 298 246 306 C254 313 268 313 276 305', '#7a4a2a', 2.5);
  // mustache, smirk, toothpick
  PP.f(c, 'M228 320 C244 308 276 308 292 320 C280 324 270 320 260 324 C250 320 240 324 228 320 Z', hair, 1.5);
  PP.s(c, 'M240 338 C252 342 268 341 286 330', '#5a2a1a', 3.5);
  PP.s(c, 'M282 333 L322 318', '#5a4020', 4); PP.s(c, 'M282 333 L322 318', '#e0c088', 2.5);
  // scar with stitch ticks
  PP.s(c, 'M302 286 L320 322', '#e8b894', 3.5); ['M306 296 L314 292', 'M310 304 L318 300', 'M314 312 L322 308'].forEach(d => PP.s(c, d, '#8a5a3a', 1.2));
  // messy hair with grey streak
  const hd = 'M170 245 C160 180 192 126 248 122 C304 116 356 150 352 230 L342 214 L336 196 L326 206 L318 180 L304 196 L290 174 L276 192 L260 168 L246 194 L230 176 L222 200 L204 186 L198 212 L184 204 Z';
  PP.f(c, hd, PP.lg(c, 0, 120, 0, 240, ['#4a3020', hair]));
  ['M200 170 C220 150 240 140 270 136', 'M230 190 C250 160 280 150 320 158', 'M296 132 C310 150 318 170 316 196'].forEach(d => PP.s(c, d, 'rgba(255,220,190,0.18)', 2));
  PP.s(c, 'M286 128 C300 148 306 168 304 194', '#c8c0b8', 9); PP.s(c, 'M286 128 C300 148 306 168 304 194', '#e6e0d8', 3);
  // goggles on forehead
  PP.f(c, 'M174 206 C210 194 310 194 346 206 L346 222 C310 212 210 212 174 222 Z', '#2a1a12', 2);
  [[228, 202], [292, 202]].forEach(([x, y]) => { c.beginPath(); c.arc(x, y, 24, 0, 7); c.fillStyle = PP.rg(c, x - 6, y - 6, 26, ['#b8fff4', '#3aa898', '#0e3a36']); c.fill();
    c.lineWidth = 7; c.strokeStyle = '#b08a3a'; c.stroke(); c.lineWidth = 2; c.strokeStyle = OUT; c.beginPath(); c.arc(x, y, 27.5, 0, 7); c.stroke();
    PP.s(c, `M${x - 13} ${y - 8} C${x - 8} ${y - 15} ${x} ${y - 17} ${x + 6} ${y - 15}`, 'rgba(255,255,255,0.85)', 3);
    c.fillStyle = 'rgba(90,170,140,0.6)'; c.beginPath(); c.arc(x + 14, y + 16, 4, 0, 7); c.fill(); });
  PP.f(c, 'M250 198 L270 198 L270 208 L250 208 Z', '#8a6a2a', 2);
}

// ---------------------------------------------------------------- NYLA VOS
function charNyla(c) {
  const skin = '#b97f5c', skinD = '#9a6446';
  const torso = 'M36 620 C46 522 120 476 196 462 L324 462 C400 476 474 522 484 620 Z';
  PP.f(c, torso, PP.lg(c, 0, 460, 0, 620, ['#f6f2f8', '#c4bcd0']));
  PP.f(c, 'M56 560 C88 500 150 476 200 468 L212 500 C162 512 112 544 92 620 L46 620 Z', '#ff4fb0', 2);
  PP.f(c, 'M464 560 C432 500 370 476 320 468 L308 500 C358 512 408 544 428 620 L474 620 Z', '#ff4fb0', 2);
  // harness straps
  PP.f(c, 'M156 482 L184 478 L222 620 L192 620 Z', '#3a3448', 2); PP.f(c, 'M364 482 L336 478 L298 620 L328 620 Z', '#3a3448', 2);
  PP.f(c, 'M188 560 L332 560 L330 580 L190 580 Z', '#3a3448', 2); PP.f(c, 'M246 552 L274 552 L274 588 L246 588 Z', '#b8bcc8', 2);
  PP.s(c, 'M260 490 L260 552', '#8a8498', 2);
  // torn-off insignia (stitch ghost)
  c.fillStyle = 'rgba(255,255,255,0.9)'; c.fillRect(104, 532, 58, 40);
  c.setLineDash([3, 3]); c.strokeStyle = '#9a90a8'; c.lineWidth = 1.2; c.strokeRect(104, 532, 58, 40); c.setLineDash([]);
  c.save(); c.globalAlpha = 0.18; SH.roundel(c, 133, 552, 14); c.restore();
  const r = SW.rng(3); c.strokeStyle = '#c8303a'; c.lineWidth = 1; for (let i = 0; i < 8; i++) { const x = 104 + r() * 58, y = r() < 0.5 ? 532 : 572; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 5, y + (r() - 0.5) * 6); c.stroke(); }
  // name tape
  c.fillStyle = '#2a2436'; c.fillRect(346, 532, 64, 20); c.font = '900 13px "DejaVu Sans Mono"'; c.fillStyle = '#ffd0ec'; c.fillText('VOS', 365, 547);
  // collar
  PP.f(c, 'M204 428 L316 428 L334 482 C300 498 220 498 186 482 Z', '#f4f0f6', 2.5);
  PP.s(c, 'M190 478 C222 492 298 492 330 478', '#ff4fb0', 3);
  // neck
  PP.f(c, 'M230 372 L230 440 C246 452 274 452 290 440 L290 372 Z', skinD);
  PP.big(c, 1.12);
  // ears + earpiece
  PP.e(c, 192, 274, 11, 20, skin); PP.e(c, 328, 274, 11, 20, skin);
  PP.f(c, 'M322 262 L342 262 L344 290 L324 290 Z', '#2a2436', 2); SW.glow(c, 334, 268, 7, 'rgba(255,80,190,0.95)');
  PP.s(c, 'M332 290 C330 320 318 336 296 340', '#2a2436', 3); PP.e(c, 294, 340, 4, 4, '#2a2436', 1.5);
  // head
  const head = 'M190 245 C188 185 220 148 260 148 C300 148 332 185 330 245 C330 300 318 335 295 358 C282 370 270 375 260 375 C250 375 238 370 225 358 C202 335 190 300 190 245 Z';
  PP.f(c, head, PP.rg(c, 240, 250, 140, ['#cf9470', skin, '#94603f']));
  PP.shade(c, head);
  c.fillStyle = PP.rg(c, 222, 310, 26, ['rgba(220,90,110,0.25)', 'rgba(220,90,110,0)']); c.fillRect(190, 280, 70, 70);
  c.fillStyle = PP.rg(c, 300, 310, 26, ['rgba(220,90,110,0.2)', 'rgba(220,90,110,0)']); c.fillRect(270, 280, 70, 70);
  // eyes with winged liner
  PP.eye(c, 230, 270, 14, 6.5, '#7a5aa0', { wing: -6, lid: 4 }); PP.eye(c, 290, 270, 14, 6.5, '#7a5aa0', { wing: 6, lid: 4 });
  PP.s(c, 'M212 252 C222 244 240 244 248 250', '#d8d0e8', 4); PP.s(c, 'M272 250 C280 244 298 244 308 252', '#d8d0e8', 4);
  PP.s(c, 'M288 240 L296 258', '#e8b894', 3);
  // star tattoo
  c.save(); c.translate(216, 292); c.fillStyle = '#ff4fb0'; c.beginPath(); for (let i = 0; i < 10; i++) { const an = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? 2.4 : 6; c.lineTo(Math.cos(an) * d, Math.sin(an) * d); } c.fill(); c.restore();
  // nose + lips
  PP.s(c, 'M262 262 C262 284 258 294 252 300 C258 305 266 305 272 300', '#7a4a32', 2.2);
  PP.f(c, 'M238 330 C248 324 256 326 260 328 C264 326 274 324 286 328 C276 340 250 342 238 330 Z', '#8a4a50', 1.5);
  PP.s(c, 'M282 329 L290 324', '#6a3038', 2);
  // hair: platinum fringe + pink undercut
  const und = 'M326 196 C340 214 340 244 334 262 L324 252 C326 230 324 214 318 204 Z';
  PP.f(c, und, '#ff4fb0', 2); PP.speckle(c, und, 200, 4, 'rgba(120,0,60,0.5)', 1);
  const hr = 'M184 258 C172 186 204 128 262 126 C320 124 350 166 334 206 C318 190 300 176 292 172 C268 200 228 214 206 222 C198 232 194 246 192 272 Z';
  PP.f(c, hr, PP.lg(c, 0, 126, 0, 270, ['#ffffff', '#e4deee', '#b8b0cc']));
  ['M200 200 C230 170 262 150 300 146', 'M196 230 C220 200 250 180 290 168', 'M230 140 C270 136 310 146 330 170', 'M210 160 C240 146 270 140 300 142'].forEach(d => PP.s(c, d, 'rgba(150,140,180,0.55)', 1.8));
  PP.s(c, 'M240 178 C262 168 280 160 292 172', '#ff8ad6', 3);
}

// ---------------------------------------------------------------- GROKK MARR
function charGrokk(c) {
  const skin = '#759750', skinD = '#56743a';
  const torso = 'M0 620 C0 516 60 448 160 428 L360 428 C460 448 520 516 520 620 Z';
  PP.f(c, torso, PP.lg(c, 0, 428, 0, 620, ['#6a7842', '#3a4426']));
  PP.speckle(c, torso, 700, 5, 'rgba(30,25,10,0.3)', 2);
  // chest (open vest)
  const chest = 'M188 430 L332 430 L300 620 L220 620 Z';
  PP.f(c, chest, PP.lg(c, 0, 430, 0, 620, [skin, skinD]));
  PP.s(c, 'M226 520 C246 530 274 530 294 520', 'rgba(30,50,20,0.5)', 2.5);
  // tattoo glyph on chest
  c.save(); c.translate(260, 575); c.strokeStyle = 'rgba(25,45,20,0.75)'; c.lineWidth = 4; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(-18, 14); c.lineTo(0, -18); c.lineTo(18, 14); c.closePath(); c.stroke();
  c.beginPath(); c.moveTo(-9, 14); c.quadraticCurveTo(-15, 26, -6, 32); c.moveTo(9, 14); c.quadraticCurveTo(15, 26, 6, 32); c.stroke(); c.restore();
  // hazard straps
  [['M118 440 L192 428 L232 620 L162 620 Z'], ['M402 440 L328 428 L288 620 L358 620 Z']].forEach(([d]) => {
    c.save(); c.clip(new Path2D(d)); c.fillStyle = '#e8b42a'; c.fillRect(0, 400, PW, 240); c.fillStyle = '#16120a';
    for (let i = -400; i < 700; i += 36) { c.beginPath(); c.moveTo(i, 420); c.lineTo(i + 18, 420); c.lineTo(i + 218, 620); c.lineTo(i + 200, 620); c.fill(); }
    const r = SW.rng(d.length); c.fillStyle = 'rgba(60,45,25,0.5)'; for (let i = 0; i < 40; i++) { c.beginPath(); c.ellipse(100 + r() * 320, 430 + r() * 190, 3 + r() * 10, 2 + r() * 5, r() * 3, 0, 7); c.fill(); }
    c.restore(); PP.f(c, d, null, 2.5); });
  // chain across chest
  for (let i = 0; i < 14; i++) { const t = i / 13, x = 170 + t * 180, y = 470 + Math.sin(t * Math.PI) * 50; PP.e(c, x, y, 8, 5, null, 0, t * 2);
    c.beginPath(); c.ellipse(x, y, 8, 5, (i % 2) * 1.2, 0, 7); c.lineWidth = 3.5; c.strokeStyle = '#7a7c80'; c.stroke(); c.lineWidth = 1; c.strokeStyle = '#d0d4d8'; c.stroke(); }
  // neck
  PP.f(c, 'M168 352 L168 440 L352 440 L352 352 Z', skinD);
  PP.s(c, 'M190 420 C220 432 300 432 330 420', 'rgba(30,50,20,0.5)', 2.5);
  PP.big(c, 1.05, 120);
  // ears
  PP.f(c, 'M156 248 L96 214 L112 270 L152 292 Z', skin); PP.f(c, 'M364 248 L424 214 L408 270 L368 292 Z', skin);
  PP.f(c, 'M148 256 L112 236 L120 268 L148 282 Z', skinD, 0); PP.f(c, 'M372 256 L408 236 L400 268 L372 282 Z', skinD, 0);
  [[118, 232], [126, 246], [404, 232]].forEach(([x, y]) => { c.beginPath(); c.arc(x, y, 6, 0, 7); c.lineWidth = 2.5; c.strokeStyle = '#d4aa3a'; c.stroke(); });
  // head
  const head = 'M150 230 C150 160 200 118 260 118 C320 118 370 160 370 230 C372 280 382 320 370 352 C354 392 312 406 260 406 C208 406 166 392 150 352 C138 320 148 280 150 230 Z';
  PP.f(c, head, PP.rg(c, 240, 240, 190, ['#8db462', skin, '#4e6a32']));
  PP.shade(c, head, 'rgba(30,20,50,0.3)');
  PP.speckle(c, head, 160, 6, 'rgba(40,70,25,0.5)', 2.5);
  // metal scalp plate
  PP.f(c, 'M298 134 L348 156 L362 204 L318 198 Z', PP.lg(c, 298, 134, 362, 204, ['#c8ccd0', '#6a7076']), 2.5);
  [[306, 142], [344 , 160], [354, 196], [320, 192]].forEach(([x, y]) => PP.e(c, x, y, 3, 3, '#3a3e42', 1));
  // topknot
  PP.f(c, 'M238 128 C232 96 248 80 262 80 C276 80 290 96 282 128 Z', '#1a1a20', 2.5);
  PP.f(c, 'M246 90 L278 90 L276 100 L248 100 Z', '#d4aa3a', 2);
  PP.s(c, 'M250 84 C258 72 266 72 272 84', 'rgba(255,255,255,0.25)', 2);
  // brow ridge + clan dots
  PP.f(c, 'M162 236 C198 214 240 222 258 240 C276 222 322 214 358 236 C352 252 330 256 300 258 L220 258 C190 256 168 252 162 236 Z', skinD, 2);
  [[244, 200], [260, 194], [276, 200]].forEach(([x, y]) => PP.e(c, x, y, 4, 4, '#f0ecd8', 1));
  // eyes
  [[218, 270], [302, 270]].forEach(([x, y]) => { PP.e(c, x, y, 22, 11, '#24361a', 0); PP.e(c, x, y, 10, 7.5, '#ffd23a', 1.5);
    c.fillStyle = '#120e06'; c.fillRect(x - 1.5, y - 6, 3, 12); PP.e(c, x - 3, y - 3, 1.8, 1.8, '#fff', 0); });
  // scar over left eye
  PP.s(c, 'M196 236 L226 302', '#b0546a', 4); PP.s(c, 'M196 236 L226 302', '#d88aa0', 1.5);
  // nose
  PP.f(c, 'M238 276 C236 298 226 310 230 318 C246 328 274 328 290 318 C294 310 284 298 282 276 Z', skinD, 2);
  PP.e(c, 246, 314, 6, 4, '#24361a', 0); PP.e(c, 274, 314, 6, 4, '#24361a', 0);
  // underbite mouth + tusks
  PP.f(c, 'M196 344 C226 372 294 372 324 344 C304 358 216 358 196 344 Z', '#3a5426', 2.5);
  PP.s(c, 'M200 346 C232 356 288 356 320 346', OUT, 3);
  PP.f(c, 'M214 352 C208 326 212 304 222 294 C228 312 232 332 234 354 Z', PP.lg(c, 0, 294, 0, 354, ['#fffbe8', '#d8ccaa']), 2.5);
  PP.f(c, 'M306 352 C310 336 312 322 313 314 L298 320 C298 332 296 342 288 354 Z', PP.lg(c, 0, 314, 0, 354, ['#fffbe8', '#d8ccaa']), 2.5);
  PP.s(c, 'M300 318 L305 324 L312 316', 'rgba(120,100,60,0.7)', 1.2);
}

// ---------------------------------------------------------------- K-7
function charK7(c) {
  const torso = 'M46 620 C56 530 120 484 190 470 L330 470 C400 484 464 530 474 620 Z';
  PP.f(c, torso, PP.lg(c, 0, 470, 0, 620, ['#3a4052', '#1a1d28']));
  [['M56 560 C78 500 140 478 200 472 L212 502 C152 512 112 544 100 620 L56 620 Z'], ['M464 560 C442 500 380 478 320 472 L308 502 C368 512 408 544 420 620 L464 620 Z']].forEach(([d]) => {
    PP.f(c, d, PP.lg(c, 0, 470, 0, 620, ['#2a2e3e', '#101219'])); PP.clip(c, d, () => { PP.s(c, 'M40 520 C120 490 400 490 480 520', 'rgba(140,160,220,0.35)', 2); }); });
  PP.s(c, 'M200 520 L320 520 M210 580 L310 580 M260 470 L260 520', 'rgba(140,160,220,0.25)', 2);
  // scratched-out decal
  c.save(); c.translate(388, 548); c.rotate(0.45); c.font = '700 11px "DejaVu Sans Mono"'; c.fillStyle = 'rgba(210,215,230,0.5)';
  c.fillText('CSV DAUNTLESS', -46, -6); c.fillText('TGT-AI  K-7', -38, 8); c.strokeStyle = 'rgba(210,215,230,0.6)'; c.lineWidth = 1;
  for (let i = 0; i < 14; i++) { c.beginPath(); c.moveTo(-48 + i * 7, -16); c.lineTo(-40 + i * 7, 12); c.stroke(); } c.restore();
  // core light
  SW.glow(c, 260, 560, 60, 'rgba(63,240,255,0.55)');
  PP.e(c, 260, 560, 26, 26, '#0a1a22', 3); PP.e(c, 260, 560, 16, 16, PP.rg(c, 260, 560, 16, ['#ffffff', '#7ff8ff', '#1aa8c0']), 0);
  c.beginPath(); c.arc(260, 560, 21, 0, 7); c.strokeStyle = 'rgba(63,240,255,0.7)'; c.lineWidth = 2; c.stroke();
  // neck cables
  [['#3ff0ff', -26], ['#ff8a3a', -14], ['#8a90a0', 14], ['#ff4fb0', 26]].forEach(([col, o]) => {
    const d = `M${260 + o} 370 C${260 + o * 1.4} 410 ${260 + o * 0.6} 440 ${260 + o * 1.6} 476`; PP.s(c, d, OUT, 9); PP.s(c, d, col, 5); });
  for (let y = 376; y < 470; y += 16) PP.f(c, `M246 ${y} L274 ${y} L272 ${y + 12} L248 ${y + 12} Z`, PP.lg(c, 246, 0, 274, 0, ['#5a6070', '#c0c6d4', '#5a6070']), 2);
  PP.big(c, 1.1);
  // side modules + antenna
  PP.f(c, 'M168 238 L190 232 L192 300 L170 296 Z', '#2a2e3e', 2.5); PP.f(c, 'M352 238 L330 232 L328 300 L350 296 Z', '#2a2e3e', 2.5);
  PP.s(c, 'M344 236 L376 150', OUT, 5); PP.s(c, 'M344 236 L376 150', '#9aa2b4', 2.5); SW.glow(c, 376, 150, 14, 'rgba(255,80,80,0.95)'); PP.e(c, 376, 150, 4, 4, '#ff6060', 1.5);
  // head shell
  const head = 'M185 258 C185 174 220 138 260 138 C300 138 335 174 335 258 C335 320 315 360 260 374 C205 360 185 320 185 258 Z';
  PP.f(c, head, PP.lg(c, 0, 138, 0, 374, ['#4a5068', '#1c1f2c', '#0e1018']), 3);
  PP.clip(c, head, () => {
    c.fillStyle = PP.rg(c, 222, 190, 60, ['rgba(255,255,255,0.45)', 'rgba(255,255,255,0)']); c.fillRect(150, 130, 150, 120);
    PP.s(c, 'M260 140 L260 240', 'rgba(140,160,220,0.3)', 1.5); PP.s(c, 'M190 300 C230 316 290 316 330 300', 'rgba(140,160,220,0.3)', 1.5);
    // nanoweld crack
    c.shadowColor = '#3ff0ff'; c.shadowBlur = 10; PP.s(c, 'M206 168 L218 190 L210 204 L226 222 L220 240', '#a8fcff', 2.2); c.shadowBlur = 0;
  });
  // visor
  const vis = 'M196 254 C222 242 298 242 324 254 L320 288 C298 280 222 280 200 288 Z';
  PP.f(c, vis, '#03101a', 3);
  PP.clip(c, vis, () => { for (let y = 246; y < 290; y += 3) { c.fillStyle = 'rgba(63,240,255,0.07)'; c.fillRect(190, y, 140, 1); }
    c.shadowColor = '#3ff0ff'; c.shadowBlur = 14; c.fillStyle = '#7ff8ff'; c.fillRect(206, 264, 108, 3);
    c.fillStyle = '#e8ffff'; c.fillRect(222, 260, 22, 10); c.fillRect(276, 260, 22, 10); c.shadowBlur = 0; });
  // mouth grille
  for (let i = 0; i < 5; i++) PP.f(c, `M${236} ${320 + i * 6} L${284} ${320 + i * 6} L${282} ${323 + i * 6} L${238} ${323 + i * 6} Z`, 'rgba(63,240,255,0.35)', 0);
}

const CHARS = { vex: charVex, nyla: charNyla, grokk: charGrokk, k7: charK7 };
