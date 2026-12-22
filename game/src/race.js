// Tangerine Turbo GP — race simulation.
// Pure logic, no DOM: the browser shell feeds inputs in, the headless test
// drives the autopilot, and both get the same deterministic race.

import { LAPS, getTrack, lapGap, segmentAt } from './track.js';

export const ITEMS = ['boost', 'shield', 'banana', 'star'];
const RIVAL_NAMES = ['Mango', 'Peach', 'Kiwi', 'Plum', 'Melon', 'Berry', 'Fig'];
const RIVAL_COLORS = ['#fab005', '#faa2c1', '#94d82d', '#9775fa', '#63e6be', '#ff6b6b', '#4dabf7'];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fmtTime(sec) {
  if (!sec || sec <= 0 || !Number.isFinite(sec)) return '--:--.-';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function makeRacer(name, color, isPlayer, gridSlot, skill) {
  return {
    name, color, isPlayer, skill,
    dist: -6 - gridSlot * 4,
    lane: gridSlot % 2 === 0 ? -0.35 : 0.35,
    speed: 0,
    item: null,
    itemHeldFor: 0,
    boost: 0,
    shield: 0,
    spin: 0,
    drift: 0,
    finishedAt: 0,
    lap: 1,
  };
}

export function newRace(circuitIndex = 0) {
  const track = getTrack(circuitIndex);
  const rng = mulberry32(1234 + circuitIndex * 777);
  const player = makeRacer('You', '#ff8c1a', true, 4, 1);
  const rivals = RIVAL_NAMES.map((name, i) =>
    makeRacer(name, RIVAL_COLORS[i], false, i < 4 ? i : i + 1, 0.94 + rng() * 0.08));
  const state = {
    circuitIndex,
    track,
    phase: 'title', // title | countdown | racing | paused | finished
    time: 0,
    raceTime: 0,
    countdown: 0,
    heldThrottle: 0,
    player,
    racers: [player, ...rivals],
    position: 5,
    lap: 1,
    lapStart: 0,
    lapTimes: [],
    bestLap: 0,
    lastLap: 0,
    itemsUsed: 0,
    bananas: [], // {dist, lane}
    events: [],
    result: null,
    rng,
    message: '',
    messageUntil: 0,
  };
  updatePosition(state);
  return state;
}

export function startRace(state) {
  state.phase = 'countdown';
  state.countdown = 3.2;
  state.heldThrottle = 0;
  return state;
}

function updatePosition(state) {
  const sorted = [...state.racers].sort((a, b) => b.dist - a.dist);
  state.position = sorted.indexOf(state.player) + 1;
  state.standings = sorted;
}

function curveAhead(track, dist, metres) {
  let worst = 0;
  for (let d = 10; d <= metres; d += 14) {
    worst = Math.max(worst, Math.abs(segmentAt(track, dist + d).curve));
  }
  return worst;
}

function targetSpeed(state, racer, aggressive) {
  const curve = curveAhead(state.track, racer.dist, 90);
  let top = 31 * racer.skill;
  top -= Math.min(11, curve * 260);
  if (racer.boost > 0) top += 9;
  if (racer.spin > 0) top = 4;
  if (!racer.isPlayer) {
    // Gentle rubber-banding keeps the pack contested without cheating visibly.
    const gap = racer.dist - state.player.dist;
    if (gap > 160) top -= 1.6;
    if (gap < -160) top += 1.6;
  }
  if (aggressive) top += 1.2;
  return Math.max(6, top);
}

function crossed(state, racer, prevDist, markDist) {
  // Did racer pass markDist (a lap-relative distance) this step?
  const lapBase = Math.floor(prevDist / state.track.length) * state.track.length;
  for (const base of [lapBase, lapBase + state.track.length]) {
    const mark = base + markDist;
    if (prevDist < mark && racer.dist >= mark) return true;
  }
  return false;
}

function grantItem(state, racer) {
  const roll = state.rng();
  racer.item = roll < 0.4 ? 'boost' : roll < 0.65 ? 'shield' : roll < 0.88 ? 'banana' : 'star';
  racer.itemHeldFor = 0;
  if (racer.isPlayer) state.events.push('item');
}

function useItem(state, racer) {
  if (!racer.item) return;
  const item = racer.item;
  racer.item = null;
  racer.itemHeldFor = 0;
  if (racer.isPlayer) {
    state.itemsUsed++;
    state.events.push(`use:${item}`);
  }
  if (item === 'boost') racer.boost = Math.max(racer.boost, 1.6);
  else if (item === 'star') { racer.boost = Math.max(racer.boost, 2.6); racer.shield = Math.max(racer.shield, 2.6); }
  else if (item === 'shield') racer.shield = Math.max(racer.shield, 6);
  else if (item === 'banana') {
    state.bananas.push({ dist: racer.dist - 6, lane: racer.lane, owner: racer.name });
  }
}

function stepRacer(state, racer, input, dt) {
  const prevDist = racer.dist;
  const top = targetSpeed(state, racer, input.accelerate);
  const accel = input.accelerate ? 13 : -16;
  if (racer.speed < top) racer.speed = Math.min(top, racer.speed + accel * dt);
  else racer.speed = Math.max(top, racer.speed - 20 * dt);
  if (input.brake) racer.speed = Math.max(0, racer.speed - 26 * dt);

  // Steering moves across the road; hard steering at speed builds drift.
  const steerRate = 1.5 * Math.min(1, racer.speed / 18 + 0.25);
  racer.lane += input.steer * steerRate * dt;
  const seg = segmentAt(state.track, racer.dist);
  racer.lane -= seg.curve * racer.speed * dt * 1.1; // centrifugal push
  if (Math.abs(input.steer) > 0.75 && racer.speed > 20 && racer.spin <= 0) {
    racer.drift = Math.min(1.4, racer.drift + dt);
  } else if (racer.drift > 0) {
    if (racer.drift > 0.55) {
      racer.boost = Math.max(racer.boost, 0.7);
      if (racer.isPlayer) state.events.push('drift-boost');
    }
    racer.drift = Math.max(0, racer.drift - dt * 3);
  }
  if (Math.abs(racer.lane) > 1) {
    racer.lane = Math.sign(racer.lane);
    racer.speed = Math.max(8, racer.speed - 14 * dt); // rumble strip scrub
  }

  racer.dist += racer.speed * dt;
  racer.boost = Math.max(0, racer.boost - dt);
  racer.shield = Math.max(0, racer.shield - dt);
  racer.spin = Math.max(0, racer.spin - dt);
  if (racer.item) racer.itemHeldFor += dt;

  // Item boxes and boost pads.
  for (const row of state.track.itemRows) {
    if (!racer.item && crossed(state, racer, prevDist, row.dist) &&
        row.lanes.some((lane) => Math.abs(lane - racer.lane) < 0.42)) {
      grantItem(state, racer);
    }
  }
  for (const pad of state.track.pads) {
    if (crossed(state, racer, prevDist, pad.dist) && Math.abs(racer.lane - pad.lane) < 0.5) {
      racer.boost = Math.max(racer.boost, 1.1);
      if (racer.isPlayer) state.events.push('pad');
    }
  }

  // Banana peels.
  for (const peel of state.bananas) {
    if (peel.owner === racer.name) continue;
    if (Math.abs(lapGap(state.track, racer.dist, peel.dist)) < 2.2 &&
        Math.abs(racer.lane - peel.lane) < 0.3 && racer.spin <= 0) {
      if (racer.shield > 0) {
        racer.shield = 0;
        peel.dist = -1e9;
      } else {
        racer.spin = 1.3;
        racer.speed *= 0.35;
        peel.dist = -1e9;
        if (racer.isPlayer) state.events.push('spin');
      }
    }
  }
  state.bananas = state.bananas.filter((b) => b.dist > -1e8);

  racer.lap = Math.min(LAPS, Math.floor(Math.max(0, racer.dist) / state.track.length) + 1);
}

function rivalInput(state, racer) {
  const ahead = segmentAt(state.track, racer.dist + 46);
  const wobble = Math.sin(state.raceTime * 0.7 + racer.skill * 40) * 0.3;
  const wantLane = Math.max(-0.8, Math.min(0.8, -ahead.curve * 90 + wobble));
  const steer = Math.max(-1, Math.min(1, (wantLane - racer.lane) * 2.2));
  if (racer.item && racer.itemHeldFor > 3.5 + racer.skill * 3) useItem(state, racer);
  return { steer, accelerate: true };
}

export function autopilotInput(state) {
  const p = state.player;
  const ahead = segmentAt(state.track, p.dist + 52);
  let wantLane = Math.max(-0.75, Math.min(0.75, -ahead.curve * 85));
  // Line up for the next item row when empty-handed.
  if (!p.item) {
    const lapDist = ((p.dist % state.track.length) + state.track.length) % state.track.length;
    const next = state.track.itemRows.find((r) => r.dist > lapDist + 4) || state.track.itemRows[0];
    const gap = lapGap(state.track, next.dist, lapDist);
    if (gap > 0 && gap < 130) wantLane = 0;
  }
  const steer = Math.max(-1, Math.min(1, (wantLane - p.lane) * 2.4));
  return {
    steer,
    accelerate: true,
    useItem: Boolean(p.item && p.itemHeldFor > 5),
  };
}

function finishRace(state) {
  state.phase = 'finished';
  const rows = [...state.racers]
    .sort((a, b) => b.dist - a.dist)
    .map((r, i) => ({
      place: i + 1,
      name: r.name,
      color: r.color,
      isPlayer: r.isPlayer,
      time: r.isPlayer ? state.raceTime
        : state.raceTime + (state.player.dist - r.dist) / Math.max(10, r.speed),
    }));
  state.result = { rows, place: rows.find((r) => r.isPlayer).place };
  state.events.push('finish');
}

export function stepRace(state, input, dt) {
  state.time += dt;
  if (state.phase === 'countdown') {
    if (input.accelerate) state.heldThrottle += dt;
    else state.heldThrottle = 0;
    state.countdown -= dt;
    if (state.countdown <= 0) {
      state.phase = 'racing';
      state.raceTime = 0;
      state.lapStart = 0;
      if (state.heldThrottle > 1.2) {
        state.player.boost = 1.4;
        state.events.push('launch');
      }
      state.events.push('go');
    }
    return state;
  }
  if (state.phase !== 'racing') return state;

  state.raceTime += dt;
  if (input.useItem) useItem(state, state.player);
  stepRacer(state, state.player, input, dt);
  for (const rival of state.racers.slice(1)) {
    stepRacer(state, rival, rivalInput(state, rival), dt);
  }
  updatePosition(state);

  // Lap timing for the player.
  const lapNow = Math.floor(Math.max(0, state.player.dist) / state.track.length) + 1;
  if (lapNow > state.lap && state.lap <= LAPS) {
    const lapTime = state.raceTime - state.lapStart;
    state.lapTimes.push(lapTime);
    state.lastLap = lapTime;
    state.bestLap = state.bestLap === 0 ? lapTime : Math.min(state.bestLap, lapTime);
    state.lapStart = state.raceTime;
    state.lap = lapNow;
    state.message = lapNow > LAPS ? '' : lapNow === LAPS ? 'FINAL LAP!' : `LAP ${lapNow}`;
    state.messageUntil = state.time + 2.2;
    state.events.push('lap');
  }
  if (state.player.dist >= LAPS * state.track.length) {
    if (state.lapTimes.length < LAPS) {
      const lapTime = state.raceTime - state.lapStart;
      state.lapTimes.push(lapTime);
      state.lastLap = lapTime;
      state.bestLap = state.bestLap === 0 ? lapTime : Math.min(state.bestLap, lapTime);
    }
    finishRace(state);
  }
  return state;
}

// Run a deterministic autopilot race for `frames` steps at 60 fps.
export function stageRace(circuitIndex, frames) {
  const state = startRace(newRace(circuitIndex));
  for (let i = 0; i < frames && state.phase !== 'finished'; i++) {
    stepRace(state, autopilotInput(state), 1 / 60);
  }
  return state;
}
