// Tangerine Turbo GP — scene builder.
// buildScene turns race state into a flat list of draw ops; the browser
// shell paints them on canvas, and the headless test just counts them.

import { CIRCUITS, LAPS, lapGap, segmentAt } from './track.js';
import { fmtTime } from './race.js';

const rect = (x, y, w, h, c, a = 1) => ({ t: 'rect', x, y, w, h, c, a });
const poly = (pts, c, a = 1) => ({ t: 'poly', pts, c, a });
const circle = (x, y, r, c, a = 1) => ({ t: 'circle', x, y, r, c, a });
const line = (x1, y1, x2, y2, c, w = 2, a = 1) => ({ t: 'line', x1, y1, x2, y2, c, w, a });
const text = (s, x, y, size, c, align = 'center', a = 1, weight = 'bold') =>
  ({ t: 'text', s, x, y, size, c, align, a, weight });

function drawKart(ops, x, y, scale, color, steer = 0, spin = 0) {
  const w = 90 * scale;
  const h = 54 * scale;
  const tilt = spin > 0 ? Math.sin(spin * 18) * 0.5 : steer * 0.12;
  const dx = tilt * w * 0.4;
  // shadow, wheels, body, seat, driver helmet, spoiler
  ops.push({ t: 'ellipse', x, y: y + h * 0.52, rx: w * 0.58, ry: h * 0.16, c: '#000000', a: 0.25 });
  for (const s of [-1, 1]) {
    ops.push(rect(x + s * w * 0.46 - w * 0.11 + dx * 0.3, y + h * 0.18, w * 0.22, h * 0.4, '#22242a'));
    ops.push(rect(x + s * w * 0.4 - w * 0.08 + dx * 0.6, y - h * 0.08, w * 0.16, h * 0.3, '#2c2f36'));
  }
  ops.push(poly([
    [x - w * 0.5 + dx, y + h * 0.42], [x - w * 0.34 + dx, y - h * 0.05],
    [x + w * 0.34 + dx, y - h * 0.05], [x + w * 0.5 + dx, y + h * 0.42],
  ], color));
  ops.push(rect(x - w * 0.3 + dx, y - h * 0.34, w * 0.6, h * 0.16, color));
  ops.push(rect(x - w * 0.05 + dx, y - h * 0.34, w * 0.1, h * 0.3, '#33363f'));
  ops.push(circle(x + dx, y - h * 0.42, w * 0.17, '#fff3e0'));
  ops.push(poly([
    [x - w * 0.17 + dx, y - h * 0.46], [x + w * 0.17 + dx, y - h * 0.46],
    [x + w * 0.13 + dx, y - h * 0.34], [x - w * 0.13 + dx, y - h * 0.34],
  ], color));
  ops.push(circle(x + dx, y - h * 0.62, w * 0.07, '#2f9e44')); // tangerine leaf
}

function drawRoad(ops, state, W, H) {
  const track = state.track;
  const def = track.def;
  const horizon = H * 0.42;
  // sky bands, sun, clouds, hills
  for (let i = 0; i < 8; i++) {
    ops.push(rect(0, (horizon / 8) * i, W, horizon / 8 + 1, i < 4 ? def.sky[0] : def.sky[1]));
  }
  ops.push(circle(W * 0.82, horizon * 0.42, H * 0.055, '#fff3bf'));
  ops.push(circle(W * 0.82, horizon * 0.42, H * 0.04, '#ffe066'));
  for (let i = 0; i < 7; i++) {
    const cx = ((i * 0.19 + 0.06) % 1) * W;
    const cy = horizon * (0.18 + (i % 3) * 0.14);
    ops.push({ t: 'ellipse', x: cx, y: cy, rx: W * 0.05, ry: H * 0.02, c: '#ffffff', a: 0.85 });
    ops.push({ t: 'ellipse', x: cx + W * 0.03, y: cy + 4, rx: W * 0.035, ry: H * 0.016, c: '#ffffff', a: 0.8 });
  }
  for (let i = 0; i < 12; i++) {
    const hx = (i / 11) * W;
    const hh = horizon * (0.16 + 0.1 * Math.abs(Math.sin(i * 2.3 + state.circuitIndex)));
    ops.push(poly([[hx - W * 0.09, horizon], [hx, horizon - hh], [hx + W * 0.09, horizon]], '#00000022'));
    ops.push(poly([[hx - W * 0.09, horizon], [hx, horizon - hh], [hx + W * 0.09, horizon]], def.ground, 0.55));
  }
  ops.push(rect(0, horizon, W, H - horizon, def.ground));

  // Project road strips from the horizon toward the camera.
  const player = state.player;
  const strips = 70;
  const viewDist = 260;
  let curveAcc = 0;
  let curveVel = 0;
  const projected = [];
  for (let i = 0; i <= strips; i++) {
    const f = i / strips; // 0 near, 1 far
    const dist = player.dist + 4 + Math.pow(f, 1.6) * viewDist;
    const seg = segmentAt(track, dist);
    curveVel += seg.curve * 26;
    curveAcc += curveVel;
    const y = H - Math.pow(1 - f, 2.1) * (H - horizon);
    const scale = 0.12 + Math.pow(1 - f, 2) * 1.5;
    const roadHalf = W * 0.34 * scale;
    const centre = W / 2 - player.lane * roadHalf * 0.82 + curveAcc * W * 0.0016 * f;
    projected.push({ y, centre, roadHalf, scale, dist, seg });
  }
  for (let i = strips; i > 0; i--) {
    const far = projected[i];
    const near = projected[i - 1];
    const band = Math.floor(far.dist / 12) % 2 === 0;
    // grass mowing stripes
    ops.push(rect(0, far.y, W, near.y - far.y + 1, band ? '#00000010' : '#ffffff08'));
    // rumble strips then asphalt
    for (const [grow, col] of [[1.14, band ? '#e03131' : '#f8f9fa'], [1, def.road]]) {
      ops.push(poly([
        [far.centre - far.roadHalf * grow, far.y],
        [far.centre + far.roadHalf * grow, far.y],
        [near.centre + near.roadHalf * grow, near.y],
        [near.centre - near.roadHalf * grow, near.y],
      ], col));
    }
    // lane dashes
    if (band) {
      for (const lane of [-0.33, 0.33]) {
        ops.push(poly([
          [far.centre + lane * far.roadHalf - 2 * far.scale, far.y],
          [far.centre + lane * far.roadHalf + 2 * far.scale, far.y],
          [near.centre + lane * near.roadHalf + 2 * near.scale, near.y],
          [near.centre + lane * near.roadHalf - 2 * near.scale, near.y],
        ], '#ffe8cc', 0.9));
      }
    }
    // start/finish checker band
    const lapMark = Math.floor(far.dist / track.length) * track.length;
    if (far.dist - lapMark < 10 && near.dist - lapMark >= 0) {
      for (let c = 0; c < 8; c++) {
        const x0 = far.centre - far.roadHalf + (c / 8) * far.roadHalf * 2;
        ops.push(rect(x0, far.y, far.roadHalf / 4, Math.max(2, near.y - far.y), c % 2 ? '#212529' : '#f8f9fa'));
      }
    }
    // roadside trees / signs on a fixed rhythm
    const segIdx = Math.floor(far.dist / track.segLen);
    if (segIdx % 9 === 0 && far.scale > 0.16) {
      for (const side of [-1, 1]) {
        const tx = far.centre + side * far.roadHalf * 1.45;
        const ts = far.scale;
        ops.push(rect(tx - 3 * ts, far.y - 34 * ts, 6 * ts, 34 * ts, '#7a4a21'));
        ops.push(circle(tx, far.y - 52 * ts, 26 * ts, '#2f9e44'));
        ops.push(circle(tx - 14 * ts, far.y - 40 * ts, 17 * ts, '#37b24d'));
        ops.push(circle(tx + 12 * ts, far.y - 44 * ts, 6 * ts, '#ff8c1a'));
        ops.push(circle(tx - 8 * ts, far.y - 58 * ts, 5 * ts, '#ffa94d'));
      }
    }
  }

  const project = (dist, lane) => {
    const rel = lapGap(track, dist, player.dist + 4);
    if (rel < -6 || rel > viewDist) return null;
    const f = Math.pow(Math.max(0, rel) / viewDist, 1 / 1.6);
    const idx = Math.min(strips, Math.max(0, Math.round(f * strips)));
    const p = projected[idx];
    return { x: p.centre + lane * p.roadHalf, y: p.y, scale: p.scale, rel };
  };

  // boost pads, item boxes, banana peels
  for (const pad of track.pads) {
    for (let lap = 0; lap < LAPS; lap++) {
      const at = project(pad.dist + lap * track.length, pad.lane);
      if (at && at.rel > 0) {
        ops.push(poly([
          [at.x - 34 * at.scale, at.y], [at.x + 34 * at.scale, at.y],
          [at.x + 20 * at.scale, at.y - 12 * at.scale], [at.x - 20 * at.scale, at.y - 12 * at.scale],
        ], '#ffd43b', 0.9));
        ops.push(text('»', at.x, at.y - 2 * at.scale, 26 * at.scale, '#e8590c'));
      }
    }
  }
  for (const row of track.itemRows) {
    for (const lane of row.lanes) {
      const at = project(row.dist, lane);
      if (at && at.rel > 2) {
        const bob = Math.sin(state.time * 4 + lane * 5) * 4 * at.scale;
        const s = 30 * at.scale;
        ops.push(rect(at.x - s / 2, at.y - s - 14 * at.scale + bob, s, s, '#ff8c1a', 0.92));
        ops.push(rect(at.x - s / 2, at.y - s - 14 * at.scale + bob, s, s * 0.22, '#ffd8a8'));
        ops.push(text('?', at.x, at.y - 14 * at.scale + bob - s * 0.18, s * 0.8, '#ffffff'));
      }
    }
  }
  for (const peel of state.bananas) {
    const at = project(peel.dist, peel.lane);
    if (at && at.rel > 0) ops.push(text('🍌', at.x, at.y, 30 * at.scale, '#ffe066'));
  }

  // rival karts, far to near
  const rivals = state.racers.slice(1)
    .map((r) => ({ r, at: project(r.dist, r.lane) }))
    .filter((e) => e.at && e.at.rel > -4)
    .sort((a, b) => b.at.rel - a.at.rel);
  for (const { r, at } of rivals) {
    drawKart(ops, at.x, at.y - 10 * at.scale, at.scale * 0.85, r.color, 0, r.spin);
    if (r.shield > 0) ops.push(circle(at.x, at.y - 26 * at.scale, 44 * at.scale, '#74c0fc', 0.3));
    if (at.rel < 90) ops.push(text(r.name, at.x, at.y - 78 * at.scale, Math.max(10, 15 * at.scale), '#ffffff'));
  }

  // player kart
  const p = state.player;
  if (p.boost > 0) {
    for (let i = 0; i < 6; i++) {
      ops.push(circle(W / 2 + (i - 2.5) * 22, H * 0.93 + Math.sin(state.time * 30 + i) * 5,
        12 - i, i % 2 ? '#ffd43b' : '#ff8c1a', 0.8));
    }
  }
  drawKart(ops, W / 2, H * 0.86, Math.min(1.6, W / 800), p.color, state.steerVis || 0, p.spin);
  if (p.shield > 0) ops.push(circle(W / 2, H * 0.82, 95, '#74c0fc', 0.28));
  if (p.drift > 0.3) {
    ops.push(text('DRIFT!', W / 2, H * 0.72, 26, '#ffd43b'));
  }
}

function drawMinimap(ops, state, W, H) {
  const size = Math.min(W, H) * 0.24;
  const x0 = W - size - 18;
  const y0 = H - size - 18;
  ops.push(rect(x0 - 8, y0 - 8, size + 16, size + 16, '#000000', 0.35));
  const outline = state.track.mapOutline;
  for (let i = 0; i < outline.length; i += 3) {
    const a = outline[i];
    const b = outline[(i + 3) % outline.length];
    ops.push(line(x0 + a[0] * size, y0 + a[1] * size, x0 + b[0] * size, y0 + b[1] * size, '#ffffff', 3, 0.85));
  }
  for (const r of state.racers) {
    const frac = (((r.dist % state.track.length) + state.track.length) % state.track.length) / state.track.length;
    const pt = outline[Math.floor(frac * outline.length) % outline.length];
    ops.push(circle(x0 + pt[0] * size, y0 + pt[1] * size, r.isPlayer ? 6 : 4, r.color));
    if (r.isPlayer) ops.push(circle(x0 + pt[0] * size, y0 + pt[1] * size, 9, '#ffffff', 0.35));
  }
}

function drawHud(ops, state, W, H) {
  const p = state.player;
  ops.push(text(`${state.position}`, 54, 78, 64, '#ffffff', 'center'));
  ops.push(text(`/ 8`, 104, 78, 26, '#ffe8cc', 'left'));
  ops.push(text(`LAP ${Math.min(LAPS, state.lap)}/${LAPS}`, 54, 116, 26, '#ffffff'));
  ops.push(text(fmtTime(state.raceTime), W / 2, 52, 40, '#ffffff'));
  ops.push(text(`BEST ${fmtTime(state.bestLap)}`, W / 2, 84, 20, '#ffe8cc'));
  ops.push(text('P: PAUSE · M: MUTE', W - 18, 34, 17, '#ffffff', 'right', 0.9));
  ops.push(text(state.track.name.toUpperCase(), W - 18, 60, 17, '#ffe8cc', 'right', 0.85));
  // speedometer
  const kmh = Math.round(p.speed * 3.6);
  ops.push(text(`${kmh}`, 86, H - 44, 52, '#ffffff'));
  ops.push(text('km/h', 86, H - 16, 18, '#ffe8cc'));
  // item slot
  const ix = W / 2;
  const iy = H - 58;
  ops.push(rect(ix - 34, iy - 34, 68, 68, '#000000', 0.4));
  ops.push(rect(ix - 34, iy - 34, 68, 6, '#ff8c1a'));
  const icons = { boost: '🚀', shield: '🛡️', banana: '🍌', star: '⭐' };
  ops.push(text(p.item ? icons[p.item] : '·', ix, iy + 16, 40, '#ffffff'));
  ops.push(text(p.item ? 'SPACE / TAP' : 'ITEM', ix, iy + 56, 14, '#ffe8cc'));
  // standings mini-list
  const standings = state.standings || state.racers;
  standings.forEach((r, i) => {
    ops.push(text(`${i + 1}. ${r.name}`, 18, 150 + i * 22, 16,
      r.isPlayer ? '#ffd43b' : '#ffffff', 'left', r.isPlayer ? 1 : 0.75));
  });
  if (state.message && state.time < state.messageUntil) {
    ops.push(text(state.message, W / 2, H * 0.34, 54, '#ffd43b'));
  }
}

export function buildScene(state, W = 1280, H = 720, meta = {}) {
  const ops = [];
  drawRoad(ops, state, W, H);

  if (state.phase === 'title') {
    ops.push(rect(0, 0, W, H, '#1b1e2a', 0.45));
    ops.push(text('🍊 TANGERINE', W / 2, H * 0.2, 76, '#ffa94d'));
    ops.push(text('TURBO GP', W / 2, H * 0.2 + 76, 76, '#ffd43b'));
    ops.push(text('Three circuits · seven rivals · one very juicy trophy', W / 2, H * 0.2 + 122, 22, '#ffffff'));
    const unlocked = meta.unlocked ?? 1;
    const circuits = meta.circuits || CIRCUITS;
    circuits.forEach((c, i) => {
      const y = H * 0.52 + i * 58;
      const locked = i >= unlocked;
      const selected = i === (meta.selected ?? state.circuitIndex);
      ops.push(rect(W / 2 - 270, y - 36, 540, 50, selected ? '#ff8c1a' : '#000000', selected ? 0.95 : 0.45));
      ops.push(text(locked ? `🔒 ${c.name} — finish the previous cup` : `${i + 1}. ${c.name} — ${c.tagline}`,
        W / 2, y, 24, locked ? '#adb5bd' : '#ffffff'));
      const best = (meta.best || [])[i];
      if (best) ops.push(text(`best ${fmtTime(best)}`, W / 2 + 250, y, 17, '#ffe8cc', 'right'));
    });
    const blink = Math.sin(state.time * 5) * 0.3 + 0.7;
    ops.push(text('PRESS ENTER OR CLICK TO RACE', W / 2, H * 0.52 + circuits.length * 58 + 34, 30, '#ffffff', 'center', blink));
    ops.push(text('Arrows / WASD drive · mouse or touch-drag steers · SPACE uses item · P pause · M mute',
      W / 2, H - 36, 18, '#ffe8cc'));
    drawMinimap(ops, state, W, H);
    return ops;
  }

  drawHud(ops, state, W, H);
  drawMinimap(ops, state, W, H);

  if (state.phase === 'countdown') {
    const n = Math.ceil(state.countdown);
    ops.push(circle(W / 2, H * 0.36, 74, '#000000', 0.45));
    ops.push(text(state.countdown > 0.2 ? `${Math.min(3, n)}` : 'GO!', W / 2, H * 0.36 + 34, 92, '#ffd43b'));
    ops.push(text('Hold accelerate for a launch boost!', W / 2, H * 0.36 + 118, 24, '#ffffff'));
    for (let i = 0; i < 3; i++) {
      ops.push(circle(W / 2 + (i - 1) * 54, H * 0.36 - 104, 17,
        state.countdown < 3 - i ? '#51cf66' : '#e03131'));
    }
  }
  if (state.phase === 'paused') {
    ops.push(rect(0, 0, W, H, '#1b1e2a', 0.55));
    ops.push(text('PAUSED', W / 2, H * 0.44, 64, '#ffffff'));
    ops.push(text('P or click to resume · R restart · ESC title', W / 2, H * 0.44 + 52, 22, '#ffe8cc'));
  }
  if (state.phase === 'finished' && state.result) {
    ops.push(rect(0, 0, W, H, '#1b1e2a', 0.5));
    const place = state.result.place;
    ops.push(text(place === 1 ? '🏆 CHAMPION!' : 'FINISHED', W / 2, H * 0.16, 62, '#ffd43b'));
    if (place <= 3) {
      const glow = Math.sin(state.time * 6) * 0.25 + 0.75;
      ops.push(text('★ PODIUM FINISH! ★', W / 2, H * 0.16 + 52, 36, '#ffe066', 'center', glow));
    }
    ops.push(text(`You placed ${place} of 8 · ${fmtTime(state.raceTime)} · best lap ${fmtTime(state.bestLap)}`,
      W / 2, H * 0.16 + 96, 24, '#ffffff'));
    state.result.rows.forEach((row, i) => {
      const y = H * 0.36 + i * 40;
      ops.push(rect(W / 2 - 250, y - 28, 500, 36, row.isPlayer ? '#ff8c1a' : '#000000', row.isPlayer ? 0.95 : 0.4));
      ops.push(circle(W / 2 - 214, y - 10, 10, row.color));
      ops.push(text(`${row.place}. ${row.name}`, W / 2 - 190, y, 23, '#ffffff', 'left'));
      ops.push(text(fmtTime(row.time), W / 2 + 230, y, 23, '#ffe8cc', 'right'));
    });
    const blink = Math.sin(state.time * 5) * 0.3 + 0.7;
    ops.push(text('ENTER: next circuit · R: race again · ESC: title', W / 2, H - 44, 24, '#ffffff', 'center', blink));
  }
  return ops;
}
