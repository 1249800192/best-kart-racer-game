// Tangerine Turbo GP — renderer: builds a resolution-independent draw list
// (ops) for one frame. The browser paints ops on Canvas2D; the screenshot
// tool rasterises the same ops, so screenshots are real renders of this code.

import { CAM_DEPTH, CAM_H, DRAW_DIST, LAPS, MAX_SPEED, PLAYER_Z, ROAD_W, SEG, hash } from './track.js';
import { ITEMS, clamp, fmtTime, standings } from './race.js';

const TAU = Math.PI * 2;
const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

function rect(ops, x, y, w, h, c) { if (w > 0 && h > 0) ops.push({ t: 'rect', x, y, w, h, c }); }
function poly(ops, pts, c) { if (pts.length >= 3) ops.push({ t: 'poly', pts, c }); }
function circle(ops, x, y, r, c) { if (r > 0.4) ops.push({ t: 'circle', x, y, r, c }); }
function ellipse(ops, x, y, rx, ry, c) { if (rx > 0.4 && ry > 0.3) ops.push({ t: 'ellipse', x, y, rx, ry, c }); }
function line(ops, x1, y1, x2, y2, lw, c) { ops.push({ t: 'line', x1, y1, x2, y2, lw: Math.max(0.6, lw), c }); }
function rrect(ops, x, y, w, h, r, c) { if (w > 0.5 && h > 0.5) ops.push({ t: 'roundRect', x, y, w, h, r: Math.max(0, Math.min(r, w * 0.49, h * 0.49)), c }); }
function rstroke(ops, x, y, w, h, r, lw, c) { if (w > 0.5 && h > 0.5) ops.push({ t: 'roundRectStroke', x, y, w, h, r: Math.max(0, Math.min(r, w * 0.49, h * 0.49)), lw, c }); }
function text(ops, s, x, y, size, c, align = 'left', weight = 700) {
  ops.push({ t: 'text', s, x, y, size, c, align, weight });
}
function panel(ops, x, y, w, h, r = 14) {
  rrect(ops, x, y, w, h, r, 'rgba(16,20,34,0.62)');
  rstroke(ops, x, y, w, h, r, 1.6, 'rgba(255,255,255,0.28)');
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}

// ---------------------------------------------------------------- sky & land
function drawSky(ops, state, w, h) {
  const c = state.circuit;
  ops.push({ t: 'grad', x: 0, y: 0, w, h: h * 0.62, stops: [[0, c.sky[0]], [0.55, c.sky[1]], [1, c.sky[2]]] });
  rect(ops, 0, h * 0.60, w, h * 0.40, c.grass[1]);
  const sunX = w * (0.74 - ((state.skyOffset % 6) / 6) * 0.35);
  const sunY = h * (0.46 - c.sunAlt * 0.55);
  circle(ops, sunX, sunY, h * 0.105, 'rgba(255,220,160,0.16)');
  circle(ops, sunX, sunY, h * 0.062, c.sun);
  // Clouds, parallaxed by skyOffset.
  for (let i = 0; i < 14; i++) {
    const cx = (((i * 0.173 + hash(i * 3 + state.circuit.seed) * 0.1 - state.skyOffset * 0.012) % 1.3) + 1.3) % 1.3 - 0.15;
    const cy = 0.06 + hash(i * 7) * 0.24;
    const r = h * (0.018 + hash(i * 11) * 0.02);
    const col = state.circuitIndex === 2 ? 'rgba(255,190,170,0.32)' : 'rgba(255,252,246,0.62)';
    ellipse(ops, cx * w, cy * h + r * 0.22, r * 2.3, r * 0.5, 'rgba(120,150,190,0.25)');
    ellipse(ops, cx * w, cy * h, r * 2.2, r * 0.58, col);
    circle(ops, cx * w - r * 0.9, cy * h - r * 0.18, r * 0.72, col);
    circle(ops, cx * w + r * 0.2, cy * h - r * 0.34, r * 0.9, col);
    circle(ops, cx * w + r * 1.15, cy * h - r * 0.1, r * 0.66, col);
  }
  // Birds.
  for (let i = 0; i < 5; i++) {
    const bx = (((i * 0.23 + state.time * 0.008 - state.skyOffset * 0.02) % 1.2) + 1.2) % 1.2 - 0.1;
    const by = 0.13 + hash(i * 13) * 0.12 + Math.sin(state.time * 2 + i) * 0.004;
    const s = h * 0.012;
    const flap = Math.sin(state.time * 7 + i * 1.7) * s * 0.5;
    line(ops, bx * w - s, by * h - flap, bx * w, by * h, 2, 'rgba(30,40,60,0.7)');
    line(ops, bx * w, by * h, bx * w + s, by * h - flap, 2, 'rgba(30,40,60,0.7)');
  }
  // Layered ridges.
  const layers = [
    { base: 0.475, amp: 0.085, col: c.hillsFar, par: 0.05, seed: 1.7 },
    { base: 0.515, amp: 0.06, col: c.hillsNear, par: 0.11, seed: 4.3 },
  ];
  for (const L of layers) {
    const pts = [[-4, h * (L.base + 0.03)]];
    for (let i = 0; i <= 32; i++) {
      const x = (i / 32) * w;
      const ph = i * 0.55 + L.seed + state.hillOffset * L.par * 8;
      const y = h * L.base - (0.45 + Math.sin(ph) * 0.32 + Math.sin(ph * 2.7 + 1.3) * 0.23) * h * L.amp;
      pts.push([x, y]);
    }
    pts.push([w + 4, h * (L.base + 0.03)]);
    poly(ops, pts, L.col);
  }
}

// ------------------------------------------------------------------- sprites
// u = one world unit in px at the sprite's depth; baseY = ground line.
function drawSprite(ops, state, kind, cx, baseY, u) {
  const c = state.circuit;
  const s = u * 900; // nominal sprite height scale
  if (s < 3) return;
  if (kind === 'palm') {
    const lean = s * 0.16;
    line(ops, cx, baseY, cx + lean * 0.5, baseY - s * 0.62, Math.max(1.4, s * 0.045), '#8a623d');
    line(ops, cx + lean * 0.5, baseY - s * 0.62, cx + lean, baseY - s * 1.05, Math.max(1.2, s * 0.038), '#966f45');
    const tx = cx + lean, ty = baseY - s * 1.05;
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.08 + i * 0.14);
      const ex = tx + Math.cos(a) * s * 0.52, ey = ty - Math.sin(a) * s * 0.30 + s * 0.14;
      line(ops, tx, ty, (tx + ex) / 2, Math.min(ty, ey) - s * 0.10, Math.max(1.1, s * 0.026), '#2f8f4e');
      line(ops, (tx + ex) / 2, Math.min(ty, ey) - s * 0.10, ex, ey, Math.max(1, s * 0.022), '#37a35a');
    }
    circle(ops, tx - s * 0.05, ty + s * 0.05, s * 0.045, '#f2762e');
    circle(ops, tx + s * 0.06, ty + s * 0.07, s * 0.04, '#e85d04');
  } else if (kind === 'citrus' || kind === 'plumtree') {
    const plum = kind === 'plumtree';
    line(ops, cx, baseY, cx, baseY - s * 0.52, Math.max(1.6, s * 0.07), '#6d4c2f');
    line(ops, cx, baseY - s * 0.4, cx - s * 0.22, baseY - s * 0.68, Math.max(1.2, s * 0.04), '#6d4c2f');
    line(ops, cx, baseY - s * 0.44, cx + s * 0.24, baseY - s * 0.7, Math.max(1.2, s * 0.04), '#6d4c2f');
    const canopy = plum ? '#c86b98' : '#2e8b47';
    const canopy2 = plum ? '#e08bb0' : '#37a35a';
    circle(ops, cx, baseY - s * 0.86, s * 0.42, canopy);
    circle(ops, cx - s * 0.32, baseY - s * 0.68, s * 0.3, canopy2);
    circle(ops, cx + s * 0.32, baseY - s * 0.7, s * 0.31, canopy);
    circle(ops, cx, baseY - s * 1.08, s * 0.3, canopy2);
    if (!plum) {
      for (let i = 0; i < 9; i++) {
        const a = hash(i * 31 + Math.round(cx)) * TAU, rr = s * (0.16 + hash(i * 37) * 0.3);
        circle(ops, cx + Math.cos(a) * rr, baseY - s * 0.86 + Math.sin(a) * rr * 0.8, Math.max(1, s * 0.045), '#ff922b');
      }
    }
  } else if (kind === 'pine') {
    line(ops, cx, baseY, cx, baseY - s * 0.3, Math.max(1.4, s * 0.055), '#5d4028');
    for (let i = 0; i < 3; i++) {
      const wTier = s * (0.62 - i * 0.16), yBase = baseY - s * (0.22 + i * 0.34);
      poly(ops, [[cx - wTier / 2, yBase], [cx + wTier / 2, yBase], [cx, yBase - s * 0.52]], i % 2 ? '#1f6f43' : '#267a4b');
    }
  } else if (kind === 'sign' || kind === 'billboard') {
    const big = kind === 'billboard';
    const bw = s * (big ? 1.7 : 0.95), bh = s * (big ? 0.62 : 0.4), top = baseY - s * (big ? 1.15 : 0.85);
    line(ops, cx - bw * 0.32, baseY, cx - bw * 0.32, top + bh, Math.max(1.4, s * 0.04), '#4a4238');
    line(ops, cx + bw * 0.32, baseY, cx + bw * 0.32, top + bh, Math.max(1.4, s * 0.04), '#4a4238');
    rrect(ops, cx - bw / 2, top, bw, bh, s * 0.05, c.signBg);
    rstroke(ops, cx - bw / 2, top, bw, bh, s * 0.05, Math.max(1, s * 0.02), 'rgba(255,255,255,0.85)');
    if (bw > 34) text(ops, big ? c.signText + ' GP' : c.signText, cx, top + bh * 0.68, bh * 0.44, '#ffffff', 'center', 900);
    if (big && bw > 90) text(ops, 'TANGERINE TURBO', cx, top + bh * 0.92, bh * 0.2, 'rgba(255,255,255,0.85)', 'center', 700);
  } else if (kind === 'lamp') {
    line(ops, cx, baseY, cx, baseY - s * 1.15, Math.max(1.3, s * 0.035), '#3c4450');
    line(ops, cx, baseY - s * 1.15, cx + (cx < 640 ? 1 : -1) * s * 0.22, baseY - s * 1.22, Math.max(1.2, s * 0.03), '#3c4450');
    const lx = cx + (cx < 640 ? 1 : -1) * s * 0.24, ly = baseY - s * 1.2;
    circle(ops, lx, ly, s * 0.11, 'rgba(255,214,140,0.35)');
    circle(ops, lx, ly, s * 0.05, '#ffe8b0');
  } else if (kind === 'rock') {
    poly(ops, [[cx - s * 0.34, baseY], [cx - s * 0.18, baseY - s * 0.34], [cx + s * 0.08, baseY - s * 0.44], [cx + s * 0.36, baseY - s * 0.16], [cx + s * 0.3, baseY]], '#8d949e');
    poly(ops, [[cx - s * 0.18, baseY - s * 0.34], [cx + s * 0.08, baseY - s * 0.44], [cx + s * 0.1, baseY], [cx - s * 0.12, baseY]], '#767e89');
  } else if (kind === 'flag') {
    line(ops, cx, baseY, cx, baseY - s * 1.05, Math.max(1.2, s * 0.028), '#e9ecef');
    const wave = Math.sin(state.time * 6 + cx * 0.05) * s * 0.04;
    const cols = ['#f2762e', '#ffd23f', '#2e7fd9', '#e84a7f'];
    const col = cols[Math.abs(Math.round(cx)) % 4];
    poly(ops, [[cx, baseY - s * 1.05], [cx + s * 0.44, baseY - s * 0.96 + wave], [cx, baseY - s * 0.8]], col);
  } else if (kind === 'house') {
    const hw = s * 1.05, hh = s * 0.58;
    rrect(ops, cx - hw / 2, baseY - hh, hw, hh, s * 0.02, '#f3e5cf');
    poly(ops, [[cx - hw * 0.58, baseY - hh], [cx + hw * 0.58, baseY - hh], [cx, baseY - hh - s * 0.4]], '#c2543a');
    rrect(ops, cx - s * 0.09, baseY - s * 0.34, s * 0.18, s * 0.34, s * 0.02, '#7a4a2b');
    rrect(ops, cx - hw * 0.38, baseY - hh * 0.82, s * 0.2, s * 0.2, s * 0.02, '#ffe8a3');
    rrect(ops, cx + hw * 0.18, baseY - hh * 0.82, s * 0.2, s * 0.2, s * 0.02, '#ffe8a3');
  } else if (kind === 'grandstand') {
    const gw = s * 2.5, gh = s * 0.95;
    poly(ops, [[cx - gw / 2, baseY], [cx + gw / 2, baseY], [cx + gw * 0.42, baseY - gh], [cx - gw * 0.42, baseY - gh]], '#d8dee6');
    for (let row = 0; row < 4; row++) {
      const ry = baseY - gh * (0.18 + row * 0.2);
      rect(ops, cx - gw * (0.48 - row * 0.02), ry, gw * (0.96 - row * 0.04), gh * 0.1, row % 2 ? '#c3ccd8' : '#e6ebf2');
      if (s > 26) {
        for (let i = 0; i < 26; i++) {
          const px = cx - gw * 0.44 + (i / 25) * gw * 0.88 + hash(i * 7 + row * 31) * s * 0.05;
          const cols = ['#f2762e', '#2e7fd9', '#ffd23f', '#e84a7f', '#37b24d', '#ffffff'];
          circle(ops, px, ry + gh * 0.02, Math.max(0.8, s * 0.028), cols[(i + row * 3) % cols.length]);
        }
      }
    }
    poly(ops, [[cx - gw * 0.52, baseY - gh], [cx + gw * 0.52, baseY - gh], [cx + gw * 0.46, baseY - gh - s * 0.22], [cx - gw * 0.46, baseY - gh - s * 0.22]], c.signBg);
    if (gw > 120) text(ops, 'TANGERINE TURBO GP', cx, baseY - gh - s * 0.05, s * 0.13, '#ffffff', 'center', 900);
  }
}

// --------------------------------------------------------------------- karts
// Rear three-quarter kart. wKart = on-screen width, baseY = tyre contact line.
function drawKart(ops, state, racer, cx, baseY, wKart, opts = {}) {
  const u = wKart / 100;
  const squash = racer.spin > 0 ? Math.max(0.25, Math.abs(Math.cos(state.time * 11))) : 1;
  const lean = (opts.steer ?? racer.steerVis ?? 0) * u * 4.5;
  const bob = opts.bob ?? 0;
  const y = baseY + bob;
  ellipse(ops, cx, y + u * 1.5, wKart * 0.52 * squash, u * 6, 'rgba(10,14,24,0.35)');
  // Boost flames behind the exhausts.
  if (racer.boost > 0) {
    for (const side of [-1, 1]) {
      const fx = cx + side * u * 17 * squash;
      const fl = u * (26 + Math.sin(state.time * 42 + side) * 7);
      poly(ops, [[fx - u * 6, y - u * 10], [fx + u * 6, y - u * 10], [fx, y - u * 10 + fl]], 'rgba(255,122,26,0.85)');
      poly(ops, [[fx - u * 3.4, y - u * 10], [fx + u * 3.4, y - u * 10], [fx, y - u * 10 + fl * 0.62]], 'rgba(255,214,64,0.95)');
    }
  }
  const X = (dx) => cx + dx * u * squash + lean * (1 - Math.abs(dx) / 60);
  // Rear tyres.
  for (const side of [-1, 1]) {
    const tx = X(side * 38);
    rrect(ops, tx - u * 11 * squash, y - u * 30, u * 22 * squash, u * 30, u * 7, '#22262e');
    rrect(ops, tx - u * 11 * squash, y - u * 30, u * 22 * squash, u * 9, u * 5, '#31363f');
    circle(ops, tx, y - u * 13, u * 6.4 * squash, '#cfd6df');
    circle(ops, tx, y - u * 13, u * 2.8 * squash, racer.trim);
  }
  // Front tyres peeking out.
  for (const side of [-1, 1]) {
    rrect(ops, X(side * 33) - u * 7 * squash, y - u * 40, u * 14 * squash, u * 17, u * 5, '#262b33');
  }
  // Chassis / bodywork.
  poly(ops, [[X(-36), y - u * 14], [X(36), y - u * 14], [X(28), y - u * 40], [X(-28), y - u * 40]], racer.body);
  poly(ops, [[X(-36), y - u * 14], [X(36), y - u * 14], [X(33), y - u * 24], [X(-33), y - u * 24]], shade(racer.body.startsWith('#') ? racer.body : '#888888', 0.78));
  rrect(ops, X(-30), y - u * 44, u * 60 * squash, u * 10, u * 4, racer.trim);
  // Side pods.
  for (const side of [-1, 1]) {
    rrect(ops, X(side * 30) - u * 9 * squash, y - u * 34, u * 18 * squash, u * 15, u * 5, shade(racer.body.startsWith('#') ? racer.body : '#888888', 1.12));
  }
  // Seat + driver torso.
  rrect(ops, X(-15), y - u * 62, u * 30 * squash, u * 26, u * 7, '#2b3038');
  rrect(ops, X(-12), y - u * 66, u * 24 * squash, u * 24, u * 8, shade(racer.body.startsWith('#') ? racer.body : '#888888', 0.9));
  rect(ops, X(-3), y - u * 66, u * 6 * squash, u * 24, racer.trim);
  // Arms to the wheel.
  line(ops, X(-11), y - u * 58, X(-17), y - u * 44, u * 6.5, shade(racer.body.startsWith('#') ? racer.body : '#888888', 0.9));
  line(ops, X(11), y - u * 58, X(17), y - u * 44, u * 6.5, shade(racer.body.startsWith('#') ? racer.body : '#888888', 0.9));
  circle(ops, X(-17), y - u * 44, u * 3.6, racer.skin);
  circle(ops, X(17), y - u * 44, u * 3.6, racer.skin);
  // Helmet.
  const hx = X(0), hy = y - u * 76;
  circle(ops, hx, hy, u * 14.5 * Math.max(0.55, squash), racer.helmet);
  poly(ops, [[hx - u * 4 * squash, hy - u * 14], [hx + u * 4 * squash, hy - u * 14], [hx + u * 4.6 * squash, hy + u * 13], [hx - u * 4.6 * squash, hy + u * 13]], racer.trim);
  ellipse(ops, hx - u * 6 * squash, hy - u * 7, u * 4.5, u * 2.6, 'rgba(255,255,255,0.55)');
  // Spoiler.
  line(ops, X(-20), y - u * 40, X(-24), y - u * 58, u * 4, '#2b3038');
  line(ops, X(20), y - u * 40, X(24), y - u * 58, u * 4, '#2b3038');
  rrect(ops, X(-34), y - u * 66, u * 68 * squash, u * 9, u * 4, racer.body);
  rect(ops, X(-34), y - u * 60.5, u * 68 * squash, u * 3, racer.trim);
  // Exhausts + number plate.
  for (const side of [-1, 1]) circle(ops, X(side * 17), y - u * 10, u * 3.4, '#454c57');
  circle(ops, X(0), y - u * 27, u * 8.6 * squash, '#ffffff');
  if (wKart > 46) text(ops, String(racer.id + 1), X(0), y - u * 23.4, u * 11, '#232833', 'center', 900);
  // Shield bubble.
  if (racer.shield > 0) {
    circle(ops, cx, y - u * 42, u * 52 * squash, 'rgba(120,200,255,0.16)');
    ops.push({ t: 'ring', x: cx, y: y - u * 42, r: u * 52 * squash, lw: Math.max(1.4, u * 2.2), c: 'rgba(160,220,255,0.85)' });
    ellipse(ops, cx - u * 26, y - u * 74, u * 13, u * 6, 'rgba(255,255,255,0.5)');
  }
  if (opts.label && wKart > 54) {
    const label = racer.name;
    const tw = label.length * u * 7.4 + u * 12;
    rrect(ops, cx - tw / 2, y - u * 112, tw, u * 15, u * 7, 'rgba(16,20,34,0.55)');
    text(ops, label, cx, y - u * 100.5, u * 10.5, '#ffffff', 'center', 800);
  }
}

// ------------------------------------------------------------------ the road
function projectPoint(w, h, camX, camY, camZ, worldX, worldY, worldZ) {
  const dz = worldZ - camZ;
  const scale = CAM_DEPTH / Math.max(1, dz);
  return {
    x: w / 2 + scale * (worldX - camX) * (w / 2),
    y: h / 2 - scale * (worldY - camY) * (h / 2),
    w: scale * ROAD_W * (w / 2),
    scale,
    dz,
  };
}

function drawRoadAndWorld(ops, state, w, h) {
  const track = state.track;
  const c = state.circuit;
  const p = state.player;
  const N = track.segments.length;
  const baseIndex = Math.floor(p.dist / SEG);
  const baseSeg = track.segments[((baseIndex % N) + N) % N];
  const basePct = (((p.dist % SEG) + SEG) % SEG) / SEG;
  const playerY = baseSeg.p1.world.y + (baseSeg.p2.world.y - baseSeg.p1.world.y) * basePct;
  const camZ = p.dist - PLAYER_Z;
  const camX = p.offset * ROAD_W;
  const camY = CAM_H + playerY;

  let x = 0, dx = -(baseSeg.curve * basePct);
  let maxY = h;
  const drawn = [];

  for (let n = 0; n < DRAW_DIST; n++) {
    const segIndex = baseIndex + n;
    const seg = track.segments[((segIndex % N) + N) % N];
    seg.looped = segIndex >= N;
    const z1 = segIndex * SEG;
    const z2 = (segIndex + 1) * SEG;
    const p1 = projectPoint(w, h, camX - x, camY, camZ, 0, seg.p1.world.y, z1);
    const p2 = projectPoint(w, h, camX - x - dx, camY, camZ, 0, seg.p2.world.y, z2);
    x += dx;
    dx += seg.curve;
    seg.clip = maxY;
    if (p1.dz <= CAM_DEPTH || p2.y >= p1.y || p2.y >= maxY) { drawn.push(null); continue; }
    drawn.push({ seg, p1, p2, n });

    const col = seg.color;
    // Grass band.
    rect(ops, 0, p2.y, w, p1.y - p2.y, c.grass[col]);
    const r1 = p1.w / 5.5, r2 = p2.w / 5.5;
    // Rumble strips.
    poly(ops, [[p1.x - p1.w - r1, p1.y], [p1.x - p1.w, p1.y], [p2.x - p2.w, p2.y], [p2.x - p2.w - r2, p2.y]], c.rumble[col]);
    poly(ops, [[p1.x + p1.w + r1, p1.y], [p1.x + p1.w, p1.y], [p2.x + p2.w, p2.y], [p2.x + p2.w + r2, p2.y]], c.rumble[col]);
    // Asphalt.
    poly(ops, [[p1.x - p1.w, p1.y], [p1.x + p1.w, p1.y], [p2.x + p2.w, p2.y], [p2.x - p2.w, p2.y]], c.road[col]);
    // Start/finish chequer band on segment 0.
    if (seg.index === 0) {
      const cells = 10;
      for (let i = 0; i < cells; i++) {
        if (i % 2) continue;
        const fx1 = p1.x - p1.w + (2 * p1.w * i) / cells;
        const fx2 = p1.x - p1.w + (2 * p1.w * (i + 1)) / cells;
        const gx1 = p2.x - p2.w + (2 * p2.w * i) / cells;
        const gx2 = p2.x - p2.w + (2 * p2.w * (i + 1)) / cells;
        poly(ops, [[fx1, p1.y], [fx2, p1.y], [gx2, p2.y], [gx1, p2.y]], '#f8f9fa');
      }
    }
    // Grid slots just behind the line (segments near the end of the lap).
    if (seg.index >= N - 7 && seg.index <= N - 2 && col === 0) {
      for (const side of [-0.42, 0.42]) {
        const gx1 = p1.x + side * p1.w - p1.w * 0.16, gx2 = p1.x + side * p1.w + p1.w * 0.16;
        const hx1 = p2.x + side * p2.w - p2.w * 0.16, hx2 = p2.x + side * p2.w + p2.w * 0.16;
        poly(ops, [[gx1, p1.y], [gx2, p1.y], [hx2, p2.y], [hx1, p2.y]], 'rgba(255,255,255,0.5)');
      }
    }
    // Lane dashes.
    if (col === 0) {
      for (const laneX of [-1 / 3, 1 / 3]) {
        const lw1 = Math.max(1, p1.w * 0.012), lw2 = Math.max(0.6, p2.w * 0.012);
        poly(ops, [
          [p1.x + laneX * p1.w - lw1, p1.y], [p1.x + laneX * p1.w + lw1, p1.y],
          [p2.x + laneX * p2.w + lw2, p2.y], [p2.x + laneX * p2.w - lw2, p2.y],
        ], c.lane);
      }
    }
    // Boost pad chevrons.
    if (seg.pad) {
      const padW1 = p1.w * 0.46, padW2 = p2.w * 0.46;
      poly(ops, [[p1.x - padW1, p1.y], [p1.x + padW1, p1.y], [p2.x + padW2, p2.y], [p2.x - padW2, p2.y]], 'rgba(255,146,43,0.34)');
      if (seg.index % 3 === 1) {
        poly(ops, [
          [p1.x - padW1 * 0.55, p1.y], [p1.x, p2.y + (p1.y - p2.y) * 0.25], [p1.x + padW1 * 0.55, p1.y],
          [p1.x + padW1 * 0.55, p1.y - (p1.y - p2.y) * 0.3], [p1.x, p2.y + (p1.y - p2.y) * 0.55], [p1.x - padW1 * 0.55, p1.y - (p1.y - p2.y) * 0.3],
        ], 'rgba(255,236,180,0.9)');
      }
    }
    // Fog.
    const fogA = Math.pow(n / DRAW_DIST, 2.2) * 0.82;
    if (fogA > 0.03) {
      const fc = c.fog;
      const nHex = parseInt(fc.slice(1), 16);
      rect(ops, 0, p2.y, w, p1.y - p2.y, `rgba(${(nHex >> 16) & 255},${(nHex >> 8) & 255},${nHex & 255},${fogA.toFixed(3)})`);
    }
    maxY = p1.y;
  }

  // Back-to-front: scenery, item boxes, peels, rival karts, start arch.
  const camDist = p.dist;
  for (let n = DRAW_DIST - 1; n >= 0; n--) {
    const d = drawn[n];
    if (!d) continue;
    const { seg, p1 } = d;
    const u = p1.scale * (w / 2);
    for (const spr of seg.sprites) {
      const sx = p1.x + spr.offset * p1.w;
      if (sx < -w * 0.35 || sx > w * 1.35) continue;
      drawSprite(ops, state, spr.kind, sx, p1.y, u);
    }
    // Item boxes.
    for (const box of seg.items) {
      if (state.raceTime - box.taken <= 6 && box.taken > 0) continue;
      const bx = p1.x + box.offset * p1.w;
      const bob = Math.sin(state.time * 3.4 + box.offset * 5) * u * 26;
      const size = u * 330;
      if (size < 4) continue;
      const by = p1.y - u * 420 + bob;
      const spin = Math.abs(Math.cos(state.time * 2.6 + box.offset * 4)) * 0.55 + 0.45;
      ellipse(ops, bx, p1.y, size * 0.42, size * 0.1, 'rgba(10,14,24,0.3)');
      rrect(ops, bx - (size / 2) * spin, by - size / 2, size * spin, size, size * 0.16, 'rgba(77,171,247,0.78)');
      rstroke(ops, bx - (size / 2) * spin, by - size / 2, size * spin, size, size * 0.16, Math.max(1, size * 0.045), '#e7f5ff');
      rrect(ops, bx - (size / 2) * spin, by - size / 2, size * spin, size * 0.3, size * 0.14, 'rgba(255,255,255,0.45)');
      if (size > 20) text(ops, '?', bx, by + size * 0.24, size * 0.62, '#ffffff', 'center', 900);
      circle(ops, bx - size * 0.3, by - size * 0.62, Math.max(1, size * 0.05), 'rgba(255,240,180,0.9)');
      circle(ops, bx + size * 0.34, by - size * 0.4, Math.max(1, size * 0.04), 'rgba(255,240,180,0.8)');
    }
    // Peel traps lying on this segment.
    for (const peel of state.peels) {
      const peelSeg = Math.floor(((peel.dist % state.track.trackLength) + state.track.trackLength) % state.track.trackLength / SEG);
      if (peelSeg !== seg.index) continue;
      const px = p1.x + peel.offset * p1.w;
      const ps = u * 300;
      if (ps < 3) continue;
      ellipse(ops, px, p1.y, ps * 0.4, ps * 0.1, 'rgba(10,14,24,0.3)');
      for (const a of [-0.7, 0, 0.7]) {
        poly(ops, [[px, p1.y], [px + Math.sin(a) * ps * 0.5 - ps * 0.09, p1.y - ps * 0.42], [px + Math.sin(a) * ps * 0.5 + ps * 0.09, p1.y - ps * 0.42]], '#ffd43b');
      }
      circle(ops, px, p1.y - ps * 0.06, ps * 0.13, '#f08c00');
    }
    // Rival karts whose distance falls in this segment.
    for (const r of state.racers) {
      if (r.isPlayer) continue;
      const rel = r.dist - camDist;
      if (rel < -PLAYER_Z * 0.4 || rel > DRAW_DIST * SEG) continue;
      const rSegIdx = Math.floor((((r.dist % state.track.trackLength) + state.track.trackLength) % state.track.trackLength) / SEG);
      if (rSegIdx !== seg.index) continue;
      // Only draw each rival once, in the nearest matching lap window.
      const segDistAhead = n * SEG - (((p.dist % SEG) + SEG) % SEG);
      if (Math.abs(rel - segDistAhead) > SEG * 1.6) continue;
      const pct = ((r.dist % SEG) + SEG) % SEG / SEG;
      const kx = p1.x + (d.p2.x - p1.x) * pct + r.offset * (p1.w + (d.p2.w - p1.w) * pct);
      const ky = p1.y + (d.p2.y - p1.y) * pct;
      const kw = (p1.w + (d.p2.w - p1.w) * pct) * 0.46;
      if (ky > seg.clip + kw) continue;
      drawKart(ops, state, r, kx, ky, kw, { label: rel < 26000 });
    }
    // Start/finish arch over segment 0.
    if (seg.index === 0 && p1.w > 8) {
      const aw = p1.w * 1.32;
      const topY = p1.y - u * 2350;
      const pillarW = Math.max(3, u * 190);
      for (const side of [-1, 1]) {
        const px = p1.x + side * aw;
        rrect(ops, px - pillarW / 2, topY, pillarW, p1.y - topY, pillarW * 0.3, '#343a40');
        for (let i = 0; i < 6; i++) {
          if (i % 2) continue;
          rect(ops, px - pillarW / 2, topY + ((p1.y - topY) * i) / 6, pillarW, (p1.y - topY) / 6, '#f8f9fa');
        }
      }
      const bannerH = Math.max(8, u * 520);
      rrect(ops, p1.x - aw - pillarW / 2, topY - bannerH * 0.2, aw * 2 + pillarW, bannerH, bannerH * 0.18, c.signBg);
      // Chequer trim along the banner.
      const cells = 18;
      for (let i = 0; i < cells; i++) {
        if (i % 2) continue;
        rect(ops, p1.x - aw + (aw * 2 * i) / cells, topY - bannerH * 0.2, (aw * 2) / cells, bannerH * 0.24, '#212529');
        rect(ops, p1.x - aw + (aw * 2 * (i + 1)) / cells - (aw * 2) / cells, topY + bannerH * 0.56, (aw * 2) / cells, bannerH * 0.24, '#f8f9fa');
      }
      if (bannerH > 22) {
        text(ops, state.circuit.name.toUpperCase(), p1.x, topY + bannerH * 0.52, bannerH * 0.42, '#ffffff', 'center', 900);
      }
    }
  }

  // Player kart, screen space.
  const speedPct = p.speed / MAX_SPEED;
  const bounce = Math.sin(state.time * 31) * speedPct * h * 0.004 + (Math.abs(p.offset) > 1 ? Math.sin(state.time * 47) * h * 0.006 : 0);
  const kartW = w * 0.235;
  const kartX = w / 2 + p.steerVis * w * 0.012;
  const kartY = h * 0.985 + bounce;
  drawKart(ops, state, p, kartX, kartY, kartW, { steer: p.steerVis });

  // Drift smoke / boost particles around the player kart.
  for (const pt of state.particles) {
    const px = kartX + pt.x * w * 0.16;
    const py = kartY - pt.y * h * 0.22;
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    if (pt.kind === 'confetti') {
      const cols = ['#f2762e', '#ffd23f', '#2e7fd9', '#e84a7f', '#37b24d'];
      rect(ops, px, py, 7, 4.5, cols[Math.floor(pt.hue * cols.length) % cols.length]);
    } else if (pt.kind === 'sparkle') {
      circle(ops, px, py - h * 0.06, 3.2 * a + 1, `rgba(255,232,150,${(0.9 * a).toFixed(2)})`);
    } else {
      const col = pt.kind === 'dust' ? '196,160,110' : '225,230,238';
      circle(ops, px, py, (10 + (1 - a) * 26) * (h / 720), `rgba(${col},${(0.4 * a).toFixed(2)})`);
    }
  }
  // Speed streaks while boosting.
  if (p.boost > 0 && state.phase === 'racing') {
    for (let i = 0; i < 12; i++) {
      const a = hash(i * 41 + Math.floor(state.time * 9)) * TAU;
      const r0 = h * (0.34 + hash(i * 43) * 0.2);
      const cx0 = w / 2 + Math.cos(a) * r0 * 1.5, cy0 = h * 0.55 + Math.sin(a) * r0;
      line(ops, cx0, cy0, cx0 + Math.cos(a) * h * 0.07, cy0 + Math.sin(a) * h * 0.07, 2.4, 'rgba(255,255,255,0.35)');
    }
  }
}

// ----------------------------------------------------------------------- HUD
function drawMinimap(ops, state, x, y, size) {
  panel(ops, x, y, size, size, 12);
  const outline = state.track.mapOutline;
  const pad = size * 0.1;
  const pts = outline.map(([mx, my]) => [x + pad + mx * (size - pad * 2), y + pad + my * (size - pad * 2)]);
  for (let i = 0; i < pts.length; i += 4) {
    const a = pts[i], b = pts[(i + 4) % pts.length];
    line(ops, a[0], a[1], b[0], b[1], Math.max(2.4, size * 0.028), 'rgba(255,255,255,0.75)');
  }
  // Start tick.
  circle(ops, pts[0][0], pts[0][1], size * 0.03, '#ffd23f');
  const N = state.track.segments.length;
  for (const r of state.racers) {
    if (r.isPlayer) continue;
    const frac = (((r.dist % state.track.trackLength) + state.track.trackLength) % state.track.trackLength) / state.track.trackLength;
    const pt = pts[Math.floor(frac * N) % N];
    circle(ops, pt[0], pt[1], size * 0.032, r.body);
    ops.push({ t: 'ring', x: pt[0], y: pt[1], r: size * 0.032, lw: 1.4, c: 'rgba(255,255,255,0.9)' });
  }
  const p = state.player;
  const frac = (((p.dist % state.track.trackLength) + state.track.trackLength) % state.track.trackLength) / state.track.trackLength;
  const pt = pts[Math.floor(frac * N) % N];
  circle(ops, pt[0], pt[1], size * 0.045, '#ffffff');
  circle(ops, pt[0], pt[1], size * 0.03, p.body);
}

function drawItemIcon(ops, item, cx, cy, s) {
  if (item === 'turbo' || item === 'triple') {
    const n = item === 'triple' ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const ox = cx + (i - (n - 1) / 2) * s * 0.34;
      poly(ops, [[ox - s * 0.16, cy - s * 0.3], [ox + s * 0.2, cy], [ox - s * 0.16, cy + s * 0.3], [ox - s * 0.02, cy]], '#ff922b');
    }
  } else if (item === 'shield') {
    circle(ops, cx, cy, s * 0.34, 'rgba(120,200,255,0.35)');
    ops.push({ t: 'ring', x: cx, y: cy, r: s * 0.34, lw: s * 0.07, c: '#74c0fc' });
    ellipse(ops, cx - s * 0.14, cy - s * 0.16, s * 0.11, s * 0.06, 'rgba(255,255,255,0.8)');
  } else if (item === 'peel') {
    for (const a of [-0.75, 0, 0.75]) {
      poly(ops, [[cx, cy + s * 0.26], [cx + Math.sin(a) * s * 0.42 - s * 0.08, cy - s * 0.34], [cx + Math.sin(a) * s * 0.42 + s * 0.08, cy - s * 0.34]], '#ffd43b');
    }
    circle(ops, cx, cy + s * 0.22, s * 0.12, '#f08c00');
  }
}

function drawHUD(ops, state, w, h) {
  const s = h / 720;
  const p = state.player;
  // Position, top-left.
  panel(ops, 18 * s, 16 * s, 186 * s, 96 * s, 16 * s);
  text(ops, ORDINAL[state.position - 1], 36 * s, 82 * s, 58 * s, state.position === 1 ? '#ffd23f' : '#ffffff', 'left', 900);
  text(ops, '/ 8', 142 * s, 82 * s, 26 * s, 'rgba(255,255,255,0.75)', 'left', 800);
  text(ops, 'POSITION', 36 * s, 34 * s, 15 * s, 'rgba(255,255,255,0.75)', 'left', 800);
  // Lap + timing, top-centre.
  const tw = 392 * s;
  panel(ops, w / 2 - tw / 2, 16 * s, tw, 96 * s, 16 * s);
  text(ops, `LAP ${Math.min(state.lap, LAPS)}/${LAPS}`, w / 2 - tw / 2 + 22 * s, 56 * s, 34 * s, '#ffffff', 'left', 900);
  const lapNow = state.phase === 'racing' ? state.raceTime - state.lapStart : 0;
  text(ops, fmtTime(lapNow), w / 2 + tw / 2 - 22 * s, 56 * s, 34 * s, '#ffd23f', 'right', 900);
  text(ops, `TOTAL ${fmtTime(state.raceTime)}`, w / 2 - tw / 2 + 22 * s, 90 * s, 19 * s, 'rgba(255,255,255,0.85)', 'left', 700);
  text(ops, `BEST ${fmtTime(state.bestLap)}`, w / 2 + tw / 2 - 22 * s, 90 * s, 19 * s, 'rgba(255,255,255,0.85)', 'right', 700);
  // Standings, top-right.
  const sw = 196 * s, sh = 8 * 27 * s + 38 * s;
  panel(ops, w - sw - 18 * s, 16 * s, sw, sh, 14 * s);
  text(ops, state.circuit.name.toUpperCase(), w - sw - 2 * s, 42 * s, 16 * s, '#ffd76a', 'left', 900);
  standings(state).forEach((r, i) => {
    const ry = 66 * s + i * 27 * s;
    if (r.isPlayer) rrect(ops, w - sw - 10 * s, ry - 19 * s, sw - 16 * s, 24 * s, 7 * s, 'rgba(242,118,46,0.5)');
    text(ops, `${i + 1}`, w - sw + 2 * s, ry, 17 * s, 'rgba(255,255,255,0.8)', 'left', 800);
    circle(ops, w - sw + 34 * s, ry - 6 * s, 7 * s, r.body);
    text(ops, r.name, w - sw + 50 * s, ry, 17 * s, r.isPlayer ? '#ffffff' : 'rgba(255,255,255,0.88)', 'left', r.isPlayer ? 900 : 700);
    if (!r.isPlayer) {
      const gap = (r.dist - p.dist) / MAX_SPEED;
      text(ops, `${gap >= 0 ? '+' : ''}${gap.toFixed(1)}s`, w - 30 * s, ry, 15 * s, 'rgba(255,255,255,0.65)', 'right', 600);
    }
  });
  text(ops, 'P: PAUSE · M: MUTE', w - 18 * s, 16 * s + sh + 22 * s, 14 * s, 'rgba(255,255,255,0.75)', 'right', 700);
  // Minimap, left under position.
  drawMinimap(ops, state, 18 * s, 126 * s, 168 * s);
  // Item slot, bottom-right above speedo.
  const ix = w - 128 * s, iy = h - 268 * s;
  panel(ops, ix, iy, 110 * s, 110 * s, 16 * s);
  if (state.itemRoulette > 0) {
    const names = Object.keys(ITEMS);
    const flick = names[Math.floor(state.time * 14) % names.length];
    drawItemIcon(ops, flick, ix + 55 * s, iy + 52 * s, 76 * s);
    text(ops, '...', ix + 55 * s, iy + 100 * s, 18 * s, '#ffffff', 'center', 800);
  } else if (p.item) {
    rstroke(ops, ix, iy, 110 * s, 110 * s, 16 * s, 3 * s, ITEMS[p.item].colour);
    drawItemIcon(ops, p.item, ix + 55 * s, iy + 50 * s, 80 * s);
    text(ops, ITEMS[p.item].name, ix + 55 * s, iy + 98 * s, 14.5 * s, '#ffffff', 'center', 800);
    if (p.item === 'triple') text(ops, `x${p.itemCount}`, ix + 92 * s, iy + 30 * s, 22 * s, '#ffd23f', 'center', 900);
  } else {
    text(ops, '?', ix + 55 * s, iy + 72 * s, 52 * s, 'rgba(255,255,255,0.35)', 'center', 900);
    text(ops, 'ITEM', ix + 55 * s, iy + 98 * s, 15 * s, 'rgba(255,255,255,0.55)', 'center', 800);
  }
  text(ops, 'SPACE', ix + 55 * s, iy - 10 * s, 15 * s, 'rgba(255,255,255,0.8)', 'center', 800);
  // Speedometer, bottom-right.
  const cx = w - 104 * s, cy = h - 62 * s, rr = 74 * s;
  panel(ops, w - 196 * s, h - 150 * s, 178 * s, 132 * s, 16 * s);
  const kmh = Math.round((p.speed / MAX_SPEED) * 194);
  for (let i = 0; i <= 20; i++) {
    const a = Math.PI * (0.78 + (i / 20) * 1.44);
    const hot = i / 20 <= p.speed / (MAX_SPEED * 1.3);
    line(ops, cx + Math.cos(a) * rr * 0.82, cy + Math.sin(a) * rr * 0.82, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr,
      4.4 * s, hot ? (p.boost > 0 ? '#ff922b' : '#ffd23f') : 'rgba(255,255,255,0.28)');
  }
  text(ops, String(kmh), cx, cy + 16 * s, 44 * s, '#ffffff', 'center', 900);
  text(ops, 'km/h', cx, cy + 40 * s, 16 * s, 'rgba(255,255,255,0.75)', 'center', 700);
  if (p.boost > 0) text(ops, 'TURBO!', cx, cy + 62 * s, 17 * s, '#ff922b', 'center', 900);
  else if (state.drifting) text(ops, 'DRIFTING', cx, cy + 62 * s, 15 * s, '#a5d8ff', 'center', 900);
  // Drift charge bar.
  if (state.driftCharge > 0.05) {
    const bw = 220 * s;
    rrect(ops, w / 2 - bw / 2, h - 34 * s, bw, 12 * s, 6 * s, 'rgba(16,20,34,0.6)');
    rrect(ops, w / 2 - bw / 2 + 2 * s, h - 32 * s, (bw - 4 * s) * clamp(state.driftCharge / 1.6, 0, 1), 8 * s, 4 * s,
      state.driftCharge > 0.55 ? '#ff922b' : '#74c0fc');
  }
  // Centre message banner.
  if (state.messageT > 0 && state.message) {
    const a = clamp(state.messageT / 0.35, 0, 1);
    text(ops, state.message, w / 2, h * 0.30, 54 * s, `rgba(255,210,63,${a.toFixed(2)})`, 'center', 900);
  }
  if (state.phase === 'racing' && state.raceTime < 6) {
    text(ops, 'W / ↑ accelerate · A D steer · SPACE item · SHIFT drift', w / 2, h - 14 * s, 16 * s, 'rgba(255,255,255,0.75)', 'center', 600);
  }
}

// ------------------------------------------------------------------ overlays
function drawTitle(ops, state, w, h, meta) {
  const s = h / 720;
  const pw = Math.min(w * 0.52, 640 * s), ph = 560 * s;
  const px = 44 * s, py = (h - ph) / 2;
  rrect(ops, px, py, pw, ph, 22 * s, 'rgba(14,18,32,0.78)');
  rstroke(ops, px, py, pw, ph, 22 * s, 2, 'rgba(255,210,63,0.55)');
  text(ops, 'TANGERINE', px + 36 * s, py + 78 * s, 62 * s, '#ff922b', 'left', 900);
  text(ops, 'TURBO GP', px + 36 * s, py + 140 * s, 62 * s, '#ffffff', 'left', 900);
  text(ops, '8 karts · 3 laps · items, drifts & photo finishes', px + 38 * s, py + 172 * s, 19 * s, 'rgba(255,255,255,0.85)', 'left', 600);
  const circuits = meta.circuits || [];
  circuits.forEach((c, i) => {
    const ry = py + 196 * s + i * 74 * s;
    const selected = i === state.circuitIndex;
    const locked = i > (meta.unlocked ?? 0);
    rrect(ops, px + 28 * s, ry, pw - 56 * s, 62 * s, 13 * s, selected ? 'rgba(242,118,46,0.85)' : 'rgba(255,255,255,0.10)');
    if (selected) rstroke(ops, px + 28 * s, ry, pw - 56 * s, 62 * s, 13 * s, 2.4, '#ffd23f');
    text(ops, `${i + 1}  ${c.name}`, px + 48 * s, ry + 28 * s, 24 * s, locked ? 'rgba(255,255,255,0.45)' : '#ffffff', 'left', 900);
    text(ops, locked ? 'Finish the previous circuit to unlock' : c.tagline, px + 48 * s, ry + 51 * s, 16.5 * s, 'rgba(255,255,255,0.78)', 'left', 600);
    const best = (meta.best || [])[i];
    if (best) text(ops, `BEST ${fmtTime(best)}`, px + pw - 48 * s, ry + 38 * s, 17 * s, '#ffd23f', 'right', 800);
  });
  const promptAlpha = Math.sin(state.time * 5) * 0.3 + 0.7;
  text(ops, 'ENTER / CLICK — TO THE GRID', px + pw / 2, py + ph - 58 * s, 25 * s, `rgba(255,210,63,${promptAlpha.toFixed(2)})`, 'center', 900);
  text(ops, 'WASD / arrows drive · SPACE item · SHIFT drift · mouse steers', px + pw / 2, py + ph - 26 * s, 16.5 * s, 'rgba(255,255,255,0.8)', 'center', 600);
  text(ops, 'Hold W at GO for a launch boost!', w - 30 * s, h - 28 * s, 18 * s, 'rgba(255,255,255,0.9)', 'right', 700);
}

function drawCountdown(ops, state, w, h) {
  const s = h / 720;
  const lit = state.countdown > 2.6 ? 0 : state.countdown > 1.8 ? 1 : state.countdown > 1.0 ? 2 : 3;
  const pw = 300 * s;
  panel(ops, w / 2 - pw / 2, h * 0.16, pw, 92 * s, 18 * s);
  for (let i = 0; i < 3; i++) {
    circle(ops, w / 2 + (i - 1) * 84 * s, h * 0.16 + 46 * s, 30 * s, i < lit ? '#e03131' : 'rgba(255,255,255,0.18)');
    if (i < lit) circle(ops, w / 2 + (i - 1) * 84 * s - 9 * s, h * 0.16 + 36 * s, 9 * s, 'rgba(255,255,255,0.55)');
  }
  const num = Math.max(1, Math.ceil(state.countdown - 0.6));
  text(ops, String(num), w / 2, h * 0.42, 110 * s, '#ffffff', 'center', 900);
  text(ops, 'Hold W / ↑ … launch boost at GO!', w / 2, h * 0.47, 21 * s, 'rgba(255,255,255,0.92)', 'center', 700);
}

function drawResults(ops, state, w, h) {
  const s = h / 720;
  const r = state.result;
  if (!r) return;
  const pw = 560 * s, ph = 590 * s;
  const px = w / 2 - pw / 2, py = (h - ph) / 2;
  rrect(ops, px, py, pw, ph, 22 * s, 'rgba(14,18,32,0.86)');
  rstroke(ops, px, py, pw, ph, 22 * s, 2, 'rgba(255,210,63,0.6)');
  text(ops, r.place === 1 ? 'CHAMPION!' : `FINISHED ${ORDINAL[r.place - 1].toUpperCase()}`, w / 2, py + 64 * s, 46 * s, r.place === 1 ? '#ffd23f' : '#ffffff', 'center', 900);
  text(ops, `${state.circuit.name} · total ${fmtTime(r.totalTime)} · best lap ${fmtTime(r.bestLap)}`, w / 2, py + 94 * s, 19 * s, 'rgba(255,255,255,0.85)', 'center', 600);
  const podium = r.place <= 3;
  if (podium) text(ops, '★ PODIUM FINISH! ★', w / 2, py + 126 * s, 24 * s, '#ffd23f', 'center', 900);
  r.rows.forEach((row, i) => {
    const ry = py + (podium ? 158 : 128) * s + i * 40 * s;
    if (row.isPlayer) rrect(ops, px + 24 * s, ry - 27 * s, pw - 48 * s, 36 * s, 10 * s, 'rgba(242,118,46,0.55)');
    text(ops, ORDINAL[i], px + 52 * s, ry, 22 * s, i === 0 ? '#ffd23f' : 'rgba(255,255,255,0.85)', 'left', 900);
    circle(ops, px + 128 * s, ry - 8 * s, 10 * s, row.body);
    text(ops, row.name, px + 150 * s, ry, 22 * s, '#ffffff', 'left', row.isPlayer ? 900 : 700);
    text(ops, fmtTime(row.time) + (row.projected ? ' *' : ''), px + pw - 52 * s, ry, 21 * s, 'rgba(255,255,255,0.9)', 'right', 700);
  });
  text(ops, `Laps: ${r.lapTimes.map(fmtTime).join('   ')}`, w / 2, py + ph - 74 * s, 18 * s, 'rgba(255,255,255,0.8)', 'center', 600);
  text(ops, 'ENTER race again · ESC title', w / 2, py + ph - 36 * s, 20 * s, '#ffd23f', 'center', 800);
}

export function buildScene(state, w, h, meta = {}) {
  const ops = [];
  drawSky(ops, state, w, h);
  drawRoadAndWorld(ops, state, w, h);
  if (state.phase === 'title') drawTitle(ops, state, w, h, meta);
  else if (state.phase === 'finished') {
    drawResults(ops, state, w, h);
  } else {
    drawHUD(ops, state, w, h);
    if (state.phase === 'countdown') drawCountdown(ops, state, w, h);
    if (state.phase === 'paused') {
      rect(ops, 0, 0, w, h, 'rgba(10,14,24,0.45)');
      text(ops, 'PAUSED', w / 2, h * 0.46, 58 * (h / 720), '#ffffff', 'center', 900);
      text(ops, 'P resume · ESC title', w / 2, h * 0.53, 21 * (h / 720), 'rgba(255,255,255,0.85)', 'center', 600);
    }
  }
  return ops;
}

export function paintOps(ctx, ops, w, h) {
  for (const op of ops) {
    ctx.fillStyle = op.c || '#fff';
    ctx.strokeStyle = op.c || '#fff';
    if (op.t === 'rect') ctx.fillRect(op.x, op.y, op.w, op.h);
    else if (op.t === 'grad') {
      const g = ctx.createLinearGradient(0, op.y, 0, op.y + op.h);
      for (const [t, c] of op.stops) g.addColorStop(t, c);
      ctx.fillStyle = g;
      ctx.fillRect(op.x, op.y, op.w, op.h);
    } else if (op.t === 'poly') {
      ctx.beginPath();
      op.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
    } else if (op.t === 'circle') {
      ctx.beginPath(); ctx.arc(op.x, op.y, Math.max(0, op.r), 0, TAU); ctx.fill();
    } else if (op.t === 'ellipse') {
      ctx.beginPath(); ctx.ellipse(op.x, op.y, Math.max(0, op.rx), Math.max(0, op.ry), 0, 0, TAU); ctx.fill();
    } else if (op.t === 'ring') {
      ctx.lineWidth = op.lw;
      ctx.beginPath(); ctx.arc(op.x, op.y, Math.max(0, op.r), 0, TAU); ctx.stroke();
    } else if (op.t === 'line') {
      ctx.lineWidth = op.lw; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(op.x1, op.y1); ctx.lineTo(op.x2, op.y2); ctx.stroke();
    } else if (op.t === 'roundRect' || op.t === 'roundRectStroke') {
      ctx.beginPath();
      ctx.roundRect(op.x, op.y, op.w, op.h, op.r);
      if (op.t === 'roundRect') ctx.fill(); else { ctx.lineWidth = op.lw; ctx.stroke(); }
    } else if (op.t === 'text') {
      ctx.font = `${op.weight || 600} ${op.size}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = op.align || 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 4;
      ctx.fillText(op.s, op.x, op.y);
      ctx.shadowBlur = 0;
    }
  }
}
