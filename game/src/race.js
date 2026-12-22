// Tangerine Turbo GP — pure race model: grid, countdown, laps, rivals,
// items, drift, collisions. No DOM; deterministic for a given seed so the
// screenshot staging and headless tests replay the exact same race.

import { CIRCUITS, LAPS, MAX_SPEED, SEG, getTrack, segmentAt } from './track.js';

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const RACERS = [
  { name: 'YOU', body: '#f2762e', trim: '#ffd23f', helmet: '#fff7e6', skin: '#f2c49b' },
  { name: 'MIMI', body: '#e84a7f', trim: '#ffffff', helmet: '#ff8fab', skin: '#8d5a3b' },
  { name: 'BRUNO', body: '#2e7fd9', trim: '#bfe3ff', helmet: '#1d4e89', skin: '#f2c49b' },
  { name: 'PIP', body: '#37b24d', trim: '#e9fac8', helmet: '#ffd23f', skin: '#c68642' },
  { name: 'ZOLA', body: '#8e44ad', trim: '#e5dbff', helmet: '#5f2d7a', skin: '#8d5a3b' },
  { name: 'KENJI', body: '#e9ecef', trim: '#e03131', helmet: '#e03131', skin: '#f2c49b' },
  { name: 'OTTO', body: '#f4b400', trim: '#343a40', helmet: '#343a40', skin: '#c68642' },
  { name: 'LUNA', body: '#12b5a5', trim: '#d3f9f4', helmet: '#0b7285', skin: '#f2c49b' },
];

export const ITEMS = {
  turbo: { name: 'Citrus Turbo', icon: '»', colour: '#ff922b' },
  shield: { name: 'Bubble Shield', icon: '◎', colour: '#4dabf7' },
  peel: { name: 'Peel Trap', icon: '◐', colour: '#ffd43b' },
  triple: { name: 'Triple Turbo', icon: '»»', colour: '#ff6b6b' },
};

const ACCEL = 3100, BRAKE = -9500, DECEL = -1700, OFFROAD_DECEL = -5200;
const OFFROAD_LIMIT = MAX_SPEED * 0.34;
const CENTRIFUGAL = 0.30;

function gridSlot(slot) {
  // Two columns behind the start line; slot 0 is pole.
  const row = Math.floor(slot / 2);
  return { dist: -1400 - row * 1500, offset: slot % 2 === 0 ? -0.42 : 0.42 };
}

export function newRace(circuitIndex = 0, seed = 20261223) {
  const circuit = CIRCUITS[circuitIndex];
  const track = getTrack(circuitIndex);
  // Fresh item boxes each race (track geometry itself is shared/cached).
  for (const seg of track.segments) for (const box of seg.items) box.taken = 0;
  const rng = mulberry(seed + circuitIndex * 7919);
  const order = [1, 2, 3, 4, 5, 6, 7];
  const playerSlot = 4; // 5th on the grid: rivals to chase, room to shine.
  const slots = [playerSlot, ...order.map((_, i) => (i < playerSlot ? i : i + 1))];
  const racers = RACERS.map((r, i) => {
    const g = gridSlot(slots[i]);
    return {
      ...r, id: i, isPlayer: i === 0,
      dist: g.dist, offset: g.offset, speed: 0, steerVis: 0,
      skill: i === 0 ? 1 : 0.928 + rng() * 0.068 - slots[i] * 0.003,
      laneTarget: g.offset, laneTimer: rng() * 3,
      boost: 0, shield: 0, spin: 0, finished: 0, finishTime: 0,
      item: null, itemCount: 0,
    };
  });
  return {
    phase: 'title', // title | countdown | racing | paused | finished
    circuitIndex, circuit, track, racers,
    player: racers[0],
    rng, time: 0, raceTime: 0, countdown: 3.6, goFlash: 0,
    lap: 1, lapStart: 0, lapTimes: [], bestLap: 0, lastLap: 0,
    position: playerSlot + 1, prevPosition: playerSlot + 1,
    message: '', messageT: 0, itemRoulette: 0, rouletteItem: null,
    drift: 0, driftCharge: 0, drifting: false,
    peels: [], particles: [], confetti: 0,
    skyOffset: 0, hillOffset: 0,
    result: null, itemsUsed: 0, bumps: 0,
  };
}

export function startRace(state) {
  const fresh = newRace(state.circuitIndex);
  fresh.phase = 'countdown';
  return fresh;
}

function rankOf(state) {
  const sorted = [...state.racers].sort((a, b) => b.dist - a.dist);
  return sorted.findIndex((r) => r.isPlayer) + 1;
}

export function standings(state) {
  return [...state.racers].sort((a, b) => b.dist - a.dist);
}

function curveAhead(state, dist, look = 14) {
  let worst = 0, sum = 0;
  for (let i = 0; i < look; i++) {
    const c = segmentAt(state.track, dist + i * SEG).curve;
    sum += c;
    if (Math.abs(c) > Math.abs(worst)) worst = c;
  }
  return { worst, avg: sum / look };
}

function rollItem(state) {
  const pos = state.position;
  const r = state.rng();
  if (pos >= 6) return r < 0.45 ? 'triple' : r < 0.85 ? 'turbo' : 'shield';
  if (pos >= 3) return r < 0.5 ? 'turbo' : r < 0.78 ? 'shield' : 'peel';
  return r < 0.4 ? 'peel' : r < 0.75 ? 'shield' : 'turbo';
}

function useItem(state, events) {
  const p = state.player;
  if (!p.item || p.spin > 0) return;
  const item = p.item;
  if (item === 'turbo' || item === 'triple') {
    p.boost = Math.max(p.boost, 1.6);
    events.push('boost');
    if (item === 'triple' && p.itemCount > 1) { p.itemCount -= 1; state.itemsUsed++; return; }
  } else if (item === 'shield') {
    p.shield = 9;
    events.push('shield');
  } else if (item === 'peel') {
    state.peels.push({ dist: p.dist - 900, offset: p.offset, born: state.raceTime });
    events.push('peelDrop');
  }
  p.item = null; p.itemCount = 0; state.itemsUsed++;
}

function burst(state, kind, n, spread = 1) {
  for (let i = 0; i < n; i++) {
    state.particles.push({
      kind, x: (state.rng() - 0.5) * spread, y: state.rng() * 0.5,
      vx: (state.rng() - 0.5) * 1.6, vy: 0.6 + state.rng() * 1.4,
      life: 0.7 + state.rng() * 0.8, maxLife: 1.4, hue: state.rng(),
    });
  }
  if (state.particles.length > 260) state.particles.splice(0, state.particles.length - 260);
}

function stepRival(state, r, dt, events) {
  const track = state.track;
  if (r.spin > 0) {
    r.spin -= dt;
    r.speed = Math.max(0, r.speed - 7000 * dt);
    r.dist += r.speed * dt;
    return;
  }
  const { worst } = curveAhead(state, r.dist, 16);
  let target = MAX_SPEED * r.skill;
  target *= clamp(1 - Math.max(0, Math.abs(worst) - 2.2) * 0.042, 0.78, 1);
  // Gentle rubber-banding keeps the pack in frame without deciding the race.
  const gap = state.player.dist - r.dist;
  if (gap > 26000) target *= 1.045;
  if (gap < -26000) target *= 0.955;
  if (r.boost > 0) { r.boost -= dt; target = MAX_SPEED * 1.28; }
  if (r.shield > 0) r.shield -= dt;
  const rate = r.speed < target ? ACCEL * (0.82 + r.skill * 0.3) : Math.abs(BRAKE) * 0.55;
  r.speed = clamp(r.speed + clamp(target - r.speed, -rate * dt, rate * dt), 0, MAX_SPEED * 1.3);
  // Lane wandering + racing line through bends + avoid peels/karts ahead.
  r.laneTimer -= dt;
  if (r.laneTimer <= 0) {
    r.laneTimer = 1.6 + state.rng() * 2.6;
    r.laneTarget = clamp((state.rng() * 2 - 1) * 0.68 - worst * 0.06, -0.8, 0.8);
  }
  let desired = r.laneTarget;
  for (const peel of state.peels) {
    const ahead = peel.dist - r.dist;
    if (ahead > 0 && ahead < 5200 && Math.abs(peel.offset - r.offset) < 0.4) desired = clamp(peel.offset + (r.offset >= peel.offset ? 0.75 : -0.75), -0.85, 0.85);
  }
  for (const other of state.racers) {
    if (other === r) continue;
    const ahead = other.dist - r.dist;
    if (ahead > 0 && ahead < 2600 && Math.abs(other.offset - r.offset) < 0.42) {
      desired = clamp(other.offset + (r.offset >= other.offset ? 0.7 : -0.7), -0.88, 0.88);
      if (ahead < 1100 && r.speed > other.speed) r.speed = Math.max(other.speed * 0.98, r.speed - 2600 * dt);
    }
  }
  const steerRate = 0.85 + (r.speed / MAX_SPEED) * 0.9;
  const before = r.offset;
  r.offset += clamp(desired - r.offset, -steerRate * dt, steerRate * dt);
  r.offset = clamp(r.offset - segmentAt(track, r.dist).curve * CENTRIFUGAL * (r.speed / MAX_SPEED) * dt * 0.55, -1.15, 1.15);
  r.steerVis = lerp(r.steerVis, clamp((r.offset - before) / Math.max(dt, 1e-4), -1, 1), 0.2);
  r.dist += r.speed * dt;
  // Rivals pick up items too (simplified): occasional turbo/shield.
  if (state.rng() < dt * 0.012 && r.dist > 0 && !r.finished) {
    if (state.rng() < 0.6) { r.boost = Math.max(r.boost, 1.3); } else r.shield = 7;
  }
  // Peel hits.
  for (let i = state.peels.length - 1; i >= 0; i--) {
    const peel = state.peels[i];
    if (Math.abs(peel.dist - r.dist) < 620 && Math.abs(peel.offset - r.offset) < 0.34) {
      state.peels.splice(i, 1);
      if (r.shield > 0) { r.shield = 0; }
      else { r.spin = 1.5; events.push('rivalSpin'); }
    }
  }
  if (!r.finished && r.dist >= LAPS * track.trackLength) {
    r.finished = 1; r.finishTime = state.raceTime;
  }
}

export function stepRace(state, input, dt) {
  const events = [];
  state.time += dt;
  if (state.messageT > 0) state.messageT -= dt;
  if (state.goFlash > 0) state.goFlash -= dt;
  // Particles always drift.
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= dt * 0.7;
    if (p.life <= 0) state.particles.splice(i, 1);
  }
  if (state.phase === 'countdown') {
    const before = Math.ceil(state.countdown);
    state.countdown -= dt;
    const after = Math.ceil(state.countdown);
    if (after !== before && after >= 1) events.push('countBeep');
    // Revving on the grid: little exhaust puffs.
    if (input.accelerate && state.rng() < dt * 14) burst(state, 'smoke', 1, 0.5);
    if (state.countdown <= 0) {
      state.phase = 'racing';
      state.goFlash = 1.1;
      state.message = 'GO!';
      state.messageT = 1.1;
      events.push('go');
      // A held throttle at GO earns a small launch boost.
      if (input.accelerate) state.player.boost = Math.max(state.player.boost, 0.7);
    }
    return events;
  }
  if (state.phase !== 'racing') return events;

  state.raceTime += dt;
  const p = state.player;
  const track = state.track;
  const seg = segmentAt(track, p.dist);
  const speedPct = p.speed / MAX_SPEED;
  const startDist = p.dist;

  if (p.spin > 0) {
    p.spin -= dt;
    p.speed = Math.max(0, p.speed - 7500 * dt);
  } else {
    const steer = clamp(input.steer || 0, -1, 1);
    p.steerVis = lerp(p.steerVis, steer, Math.min(1, dt * 10));
    const dx = dt * 2.15 * speedPct;
    state.drifting = Boolean(input.drift) && Math.abs(steer) > 0.25 && speedPct > 0.42;
    if (state.drifting) {
      state.driftCharge = Math.min(1.6, state.driftCharge + dt);
      p.offset += steer * dx * 1.55;
      if (state.rng() < dt * 40) burst(state, 'smoke', 2, 0.7);
    } else {
      if (state.driftCharge > 0.55) {
        p.boost = Math.max(p.boost, 0.55 + state.driftCharge * 0.55);
        events.push('driftBoost');
        state.message = 'DRIFT BOOST!';
        state.messageT = 0.9;
      }
      state.driftCharge = 0;
      p.offset += steer * dx;
    }
    p.offset -= seg.curve * CENTRIFUGAL * speedPct * dt * (state.drifting ? 0.45 : 1);
    p.offset = clamp(p.offset, -2.1, 2.1);

    const offroad = Math.abs(p.offset) > 1;
    if (p.boost > 0) p.boost -= dt;
    if (p.shield > 0) p.shield -= dt;
    const topSpeed = p.boost > 0 ? MAX_SPEED * 1.3 : MAX_SPEED;
    if (input.accelerate) p.speed += ACCEL * dt * (p.boost > 0 ? 1.7 : 1);
    else if (input.brake) p.speed += BRAKE * dt;
    else p.speed += DECEL * dt;
    if (offroad && p.speed > OFFROAD_LIMIT) {
      p.speed += OFFROAD_DECEL * dt;
      if (state.rng() < dt * 26) burst(state, 'dust', 2, 0.9);
    }
    if (seg.pad && Math.abs(p.offset) < 0.62 && p.speed > MAX_SPEED * 0.3) {
      if (p.boost < 0.85) { p.boost = 0.85; events.push('pad'); }
    }
    p.speed = clamp(p.speed, 0, topSpeed);
    if (input.useItem) useItem(state, events);
  }
  p.dist += p.speed * dt;

  // Item boxes: crossing a row while lined up with a live box.
  if (!p.item && state.itemRoulette <= 0) {
    for (const row of track.itemRows) {
      for (let lapBase = 0; lapBase < LAPS; lapBase++) {
        const rowDist = lapBase * track.trackLength + row.dist;
        if (startDist < rowDist && p.dist >= rowDist) {
          const segRow = track.segments[row.segIndex];
          const box = segRow.items.find((b) => Math.abs(b.offset - p.offset) < 0.34 && state.raceTime - b.taken > 6);
          if (box) {
            box.taken = state.raceTime;
            state.itemRoulette = 0.85;
            state.rouletteItem = rollItem(state);
            events.push('itemPickup');
            burst(state, 'sparkle', 16, 1.1);
          }
        }
      }
    }
  }
  if (state.itemRoulette > 0) {
    state.itemRoulette -= dt;
    if (state.itemRoulette <= 0) {
      p.item = state.rouletteItem;
      p.itemCount = p.item === 'triple' ? 3 : 1;
      state.message = ITEMS[p.item].name.toUpperCase() + ' — SPACE!';
      state.messageT = 1.4;
      events.push('itemReady');
    }
  }

  // Player peel hits.
  for (let i = state.peels.length - 1; i >= 0; i--) {
    const peel = state.peels[i];
    if (state.raceTime - peel.born > 0.8 && Math.abs(peel.dist - p.dist) < 620 && Math.abs(peel.offset - p.offset) < 0.34) {
      state.peels.splice(i, 1);
      if (p.shield > 0) { p.shield = 0; state.message = 'SHIELD SAVED YOU!'; state.messageT = 1.2; events.push('shieldBlock'); }
      else if (p.boost <= 0) { p.spin = 1.5; state.message = 'PEEL SPIN!'; state.messageT = 1.2; events.push('spin'); }
    }
  }
  state.peels = state.peels.filter((peel) => state.raceTime - peel.born < 40);

  for (const r of state.racers) if (!r.isPlayer) stepRival(state, r, dt, events);

  // Kart-to-kart bumps.
  for (const r of state.racers) {
    if (r.isPlayer) continue;
    const ahead = r.dist - p.dist;
    if (Math.abs(ahead) < 780 && Math.abs(r.offset - p.offset) < 0.4) {
      const push = p.offset >= r.offset ? 1 : -1;
      p.offset = clamp(p.offset + push * dt * 1.7, -2.1, 2.1);
      r.offset = clamp(r.offset - push * dt * 1.1, -1.15, 1.15);
      if (ahead > 0 && p.speed > r.speed && p.boost <= 0 && p.shield <= 0) {
        p.speed = Math.max(r.speed * 0.94, p.speed - 5200 * dt);
      }
      if (state.rng() < dt * 8) { events.push('bump'); state.bumps++; burst(state, 'sparkle', 3, 0.6); }
    }
  }

  // Laps & finish.
  const lapNow = Math.floor(Math.max(0, p.dist) / track.trackLength) + 1;
  if (lapNow > state.lap && p.dist < LAPS * track.trackLength) {
    const lapTime = state.raceTime - state.lapStart;
    state.lapTimes.push(lapTime);
    state.lastLap = lapTime;
    if (!state.bestLap || lapTime < state.bestLap) state.bestLap = lapTime;
    state.lapStart = state.raceTime;
    state.lap = lapNow;
    state.message = lapNow >= LAPS ? 'FINAL LAP!' : `LAP ${lapNow}`;
    state.messageT = 1.8;
    events.push(lapNow >= LAPS ? 'finalLap' : 'lap');
  }
  state.prevPosition = state.position;
  state.position = rankOf(state);
  if (state.position < state.prevPosition && state.raceTime > 2) events.push('overtake');

  // Parallax offsets follow the bend under the kart.
  state.skyOffset += seg.curve * speedPct * dt * 0.55;
  state.hillOffset += seg.curve * speedPct * dt * 1.15;

  if (p.dist >= LAPS * track.trackLength && !p.finished) {
    p.finished = 1;
    p.finishTime = state.raceTime;
    const lapTime = state.raceTime - state.lapStart;
    state.lapTimes.push(lapTime);
    state.lastLap = lapTime;
    if (!state.bestLap || lapTime < state.bestLap) state.bestLap = lapTime;
    state.phase = 'finished';
    state.confetti = 1;
    burst(state, 'confetti', 90, 2.4);
    // Project unfinished rivals so the results table is complete.
    const rows = standings(state).map((r) => {
      const remain = Math.max(0, LAPS * track.trackLength - r.dist);
      const pace = Math.max(3200, r.speed || MAX_SPEED * r.skill);
      return { name: r.name, isPlayer: r.isPlayer, body: r.body, time: r.finished ? r.finishTime : state.raceTime + remain / pace, projected: !r.finished && !r.isPlayer };
    });
    rows.sort((a, b) => a.time - b.time);
    state.result = {
      rows,
      place: rows.findIndex((r) => r.isPlayer) + 1,
      totalTime: state.raceTime,
      bestLap: state.bestLap,
      lapTimes: [...state.lapTimes],
    };
    events.push('finish');
  }
  return events;
}

// Autopilot: drives the racing line, hunts item rows, spends turbos on
// straights. Used by tests and screenshot staging; also a fair demo driver.
export function autopilotInput(state) {
  const p = state.player;
  const { worst, avg } = curveAhead(state, p.dist, 18);
  let target = clamp(-avg * 0.16, -0.72, 0.72);
  // Line up for the next item row when empty-handed.
  if (!p.item && state.itemRoulette <= 0) {
    const track = state.track;
    for (const row of track.itemRows) {
      const base = Math.floor(Math.max(0, p.dist) / track.trackLength) * track.trackLength;
      for (const cand of [base + row.dist, base + track.trackLength + row.dist]) {
        const ahead = cand - p.dist;
        if (ahead > 1200 && ahead < 30000) { target = 0; }
      }
    }
  }
  for (const peel of state.peels) {
    const ahead = peel.dist - p.dist;
    if (ahead > 0 && ahead < 6000 && Math.abs(peel.offset - p.offset) < 0.45) {
      target = clamp(peel.offset + (p.offset >= peel.offset ? 0.8 : -0.8), -0.85, 0.85);
    }
  }
  for (const r of state.racers) {
    if (r.isPlayer) continue;
    const ahead = r.dist - p.dist;
    if (ahead > 0 && ahead < 3400 && Math.abs(r.offset - p.offset) < 0.45) {
      target = clamp(r.offset + (p.offset >= r.offset ? 0.78 : -0.78), -0.88, 0.88);
    }
  }
  const steer = clamp((target - p.offset) * 2.6 + worst * 0.10, -1, 1);
  const useItem = Boolean(p.item) && (
    (p.item === 'turbo' || p.item === 'triple') ? Math.abs(worst) < 2.6
      : p.item === 'shield' ? true
        : state.position <= 3);
  return { steer, accelerate: true, brake: false, drift: Math.abs(worst) > 4.4 && Math.abs(steer) > 0.6, useItem };
}

// Deterministically play a race for `steps` fixed steps (countdown included).
export function stageRace(circuitIndex, steps, seed = 20261223) {
  let state = startRace(newRace(circuitIndex, seed));
  const dt = 1 / 60;
  for (let i = 0; i < steps && state.phase !== 'finished'; i++) {
    stepRace(state, autopilotInput(state), dt);
  }
  return state;
}

export function fmtTime(sec) {
  if (!sec || sec <= 0) return '--:--.-';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
