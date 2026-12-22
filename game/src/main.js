// Tangerine Turbo GP — browser entry: input, game loop, persistence and
// deterministic ?shot= staged frames for screenshots.

import { CIRCUITS } from './track.js';
import { clamp, newRace, stageRace, startRace, stepRace } from './race.js';
import { buildScene, paintOps } from './render.js';
import { SoundDeck } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const sound = new SoundDeck();

const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
  },
};

let unlocked = clamp(store.get('ttgp-unlocked', 0), 0, CIRCUITS.length - 1);
let best = store.get('ttgp-best', []);
let state = newRace(0);

const keys = new Set();
let mouseSteer = null;
let pointerDown = false;
let itemQueued = false;

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
}
window.addEventListener('resize', resize);
resize();

function selectCircuit(i) {
  if (i > unlocked || i === state.circuitIndex) return;
  state = newRace(i);
}
function toGrid() {
  sound.ensure();
  state = startRace(state);
}
function toTitle() {
  state = newRace(state.circuitIndex);
}

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (!e.repeat) {
    sound.ensure();
    if (k === ' ' || k === 'enter') itemQueued = true;
    if (state.phase === 'title') {
      if (k === 'enter' || k === ' ') toGrid();
      if (k === 'arrowdown' || k === 's') selectCircuit(Math.min(CIRCUITS.length - 1, state.circuitIndex + 1));
      if (k === 'arrowup' || k === 'w') selectCircuit(Math.max(0, state.circuitIndex - 1));
      if (['1', '2', '3'].includes(k)) selectCircuit(Number(k) - 1);
    } else if (state.phase === 'racing' || state.phase === 'countdown') {
      if (k === 'p' && state.phase === 'racing') state.phase = 'paused';
      if (k === 'escape') toTitle();
      if (k === 'm') sound.toggleMute();
    } else if (state.phase === 'paused') {
      if (k === 'p' || k === 'enter') state.phase = 'racing';
      if (k === 'escape') toTitle();
    } else if (state.phase === 'finished') {
      if (k === 'enter' || k === ' ') toGrid();
      if (k === 'escape') toTitle();
    }
  }
  keys.add(k);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

function pointerSteer(e) {
  mouseSteer = clamp((e.clientX / window.innerWidth - 0.5) * 2.6, -1, 1);
}
canvas.addEventListener('pointermove', (e) => {
  // Mouse steers on hover; touch/pen steer while pressed (drag left/right).
  if (e.pointerType === 'mouse' || pointerDown) pointerSteer(e);
});
canvas.addEventListener('pointerdown', (e) => {
  sound.ensure();
  pointerDown = true;
  pointerSteer(e);
  if (state.phase === 'title') {
    const yFrac = e.clientY / window.innerHeight;
    const xFrac = e.clientX / window.innerWidth;
    // Circuit rows live on the left panel; a tap there selects, elsewhere races.
    const row = Math.floor((yFrac - 0.36) / 0.103);
    if (xFrac < 0.52 && row >= 0 && row < CIRCUITS.length && row !== state.circuitIndex) selectCircuit(row);
    else toGrid();
  } else if (state.phase === 'finished') toGrid();
  else if (state.phase === 'paused') state.phase = 'racing';
  else if (e.clientX > window.innerWidth * 0.82 && e.clientY > window.innerHeight * 0.55) itemQueued = true;
});
window.addEventListener('pointerup', () => { pointerDown = false; });
window.addEventListener('pointercancel', () => { pointerDown = false; });
// Losing focus must not leave keys stuck down; pause mid-race so the kart
// does not drive itself while the player is away.
window.addEventListener('blur', () => {
  keys.clear();
  pointerDown = false;
  if (state.phase === 'racing') state.phase = 'paused';
});

function readInput() {
  let steer = 0;
  const keyboardSteering = keys.has('arrowleft') || keys.has('a') || keys.has('arrowright') || keys.has('d');
  if (keys.has('arrowleft') || keys.has('a')) steer -= 1;
  if (keys.has('arrowright') || keys.has('d')) steer += 1;
  // While a steering key is held, ignore the pointer so a stray mouse
  // position cannot take over (e.g. both keys held cancelling out).
  if (!keyboardSteering && mouseSteer !== null && pointerDown) steer = mouseSteer;
  const accelerate = keys.has('arrowup') || keys.has('w') || pointerDown;
  const input = {
    steer,
    accelerate,
    brake: keys.has('arrowdown') || keys.has('s'),
    drift: keys.has('shift'),
    useItem: itemQueued,
  };
  itemQueued = false;
  return input;
}

let last = performance.now();
let recordedResult = false;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.phase === 'countdown' || state.phase === 'racing') {
    recordedResult = false;
    // Two physics substeps keep item/lap crossing detection honest at low fps.
    for (const event of stepRace(state, readInput(), dt / 2)) sound.event(event);
    for (const event of stepRace(state, readInput(), dt / 2)) sound.event(event);
  }
  if (state.phase === 'title' || state.phase === 'finished') {
    state.time += dt;
    if (state.phase === 'finished') {
      // Victory roll: karts keep cruising behind the results panel.
      for (const r of state.racers) {
        r.speed = Math.max(2600, r.speed - dt * 900);
        r.dist += r.speed * dt;
      }
      for (let i = state.particles.length - 1; i >= 0; i--) {
        const p = state.particles[i];
        p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= dt * 0.7;
        if (p.life <= 0) state.particles.splice(i, 1);
      }
    }
  }
  if (state.phase === 'finished' && state.result && !recordedResult) {
    recordedResult = true;
    const i = state.circuitIndex;
    if (!best[i] || state.result.totalTime < best[i]) {
      best[i] = state.result.totalTime;
      store.set('ttgp-best', best);
    }
    unlocked = Math.max(unlocked, Math.min(CIRCUITS.length - 1, i + 1));
    store.set('ttgp-unlocked', unlocked);
  }
  sound.update(state);
  paintOps(ctx, buildScene(state, canvas.width, canvas.height, { unlocked, best, circuits: CIRCUITS }), canvas.width, canvas.height);
  requestAnimationFrame(frame);
}

// Deterministic staged frames: ?shot=title|grid|items|highlands|finish
const shot = new URLSearchParams(location.search).get('shot');
if (shot) {
  if (shot === 'title') {
    state = newRace(0);
    state.time = 4;
    unlocked = 2;
    best = [118.4, 0, 0];
  } else if (shot === 'grid') {
    state = startRace(newRace(0));
    state.countdown = 1.4;
    state.time = 2.2;
  } else if (shot === 'items') {
    state = stageRace(0, 1057);
  } else if (shot === 'highlands') {
    state = stageRace(1, 60 * 52);
  } else if (shot === 'finish') {
    state = stageRace(0, 60 * 240);
  }
  paintOps(ctx, buildScene(state, canvas.width, canvas.height, { unlocked, best, circuits: CIRCUITS }), canvas.width, canvas.height);
} else {
  requestAnimationFrame(frame);
}
