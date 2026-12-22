// Tangerine Turbo GP — browser shell: canvas, input, game loop, save data.

import { CIRCUITS } from './track.js';
import { newRace, startRace, stepRace } from './race.js';
import { buildScene } from './render.js';
import { SoundBank } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const sound = new SoundBank();

const SAVE_KEY = 'tangerine-turbo-gp';
let save = { unlocked: 1, best: [] };
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) save = { ...save, ...JSON.parse(raw) };
} catch { /* storage unavailable: play without saving */ }

function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* ignore */ }
}

let selected = 0;
let state = newRace(selected);
const keys = new Set();
let pointerDown = false;
let pointerSteer = 0;
let pointerSeen = false;
let useItemQueued = false;
let lastCountdownBeep = 4;

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
}
window.addEventListener('resize', resize);
resize();

function beginRace(index) {
  selected = index;
  state = startRace(newRace(index));
  lastCountdownBeep = 4;
  sound.ensure();
  sound.startEngine();
}

function toTitle() {
  state = newRace(selected);
  sound.stopEngine();
}

function onFinish() {
  const i = state.circuitIndex;
  if (!save.best[i] || state.raceTime < save.best[i]) save.best[i] = state.raceTime;
  if (i + 1 < CIRCUITS.length) save.unlocked = Math.max(save.unlocked, i + 2);
  persist();
}

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keys.add(k);
  sound.ensure();
  if (k === 'm') sound.toggleMute();
  if (k === ' ') useItemQueued = true;

  if (state.phase === 'title') {
    if (k === 'arrowdown' || k === 's') selected = Math.min(save.unlocked - 1, selected + 1);
    if (k === 'arrowup' || k === 'w') selected = Math.max(0, selected - 1);
    if (['1', '2', '3'].includes(k)) {
      const i = Number(k) - 1;
      if (i < save.unlocked) selected = i;
    }
    if (k === 'enter' || k === ' ') { sound.play('click'); beginRace(selected); }
    state = newRace(selected);
  } else if (state.phase === 'racing' || state.phase === 'countdown') {
    if (k === 'p' || k === 'escape') state.phase = 'paused';
  } else if (state.phase === 'paused') {
    if (k === 'p' || k === 'enter') state.phase = 'racing';
    if (k === 'r') beginRace(selected);
    if (k === 'escape') toTitle();
  } else if (state.phase === 'finished') {
    if (k === 'enter') beginRace(Math.min(CIRCUITS.length - 1, selected + 1));
    if (k === 'r') beginRace(selected);
    if (k === 'escape') toTitle();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

// Losing focus must never leave the kart accelerating on its own.
window.addEventListener('blur', () => {
  keys.clear();
  pointerDown = false;
  if (state.phase === 'racing') state.phase = 'paused';
});

function pointerSteerFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  const frac = (e.clientX - rect.left) / rect.width;
  return Math.max(-1, Math.min(1, (frac - 0.5) * 2.4));
}

canvas.addEventListener('pointerdown', (e) => {
  sound.ensure();
  pointerSeen = true;
  pointerSteer = pointerSteerFromEvent(e);
  // Tapping the item slot (bottom centre) spends the item.
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  if (state.phase === 'racing' &&
      Math.abs(x - rect.width / 2) < 60 && y > rect.height - 130) {
    useItemQueued = true;
    return;
  }
  pointerDown = true;
  if (state.phase === 'title') {
    // Tap a circuit row to select it, tap elsewhere to start.
    const rowY = rect.height * 0.52;
    const row = Math.floor((y - rowY + 36) / 58);
    if (row >= 0 && row < CIRCUITS.length && row < save.unlocked &&
        Math.abs(x - rect.width / 2) < 280) {
      selected = row;
      state = newRace(selected);
    } else {
      beginRace(selected);
    }
  } else if (state.phase === 'paused') {
    state.phase = 'racing';
  } else if (state.phase === 'finished') {
    beginRace(Math.min(CIRCUITS.length - 1, selected + 1));
  }
});
canvas.addEventListener('pointermove', (e) => {
  // Mouse hover steers; touch/pen steer while pressed and dragged.
  if (e.pointerType === 'mouse' || pointerDown) {
    pointerSeen = true;
    pointerSteer = pointerSteerFromEvent(e);
  }
});
const endPointer = () => { pointerDown = false; };
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function readInput() {
  const left = keys.has('arrowleft') || keys.has('a');
  const right = keys.has('arrowright') || keys.has('d');
  let steer = (right ? 1 : 0) - (left ? 1 : 0);
  // Keyboard wins while held, so a stray mouse wiggle can't hijack the kart.
  if (steer === 0 && pointerSeen && (pointerDown || state.phase === 'racing')) {
    steer = Math.abs(pointerSteer) < 0.08 ? 0 : pointerSteer;
  }
  const input = {
    steer,
    accelerate: keys.has('arrowup') || keys.has('w') || pointerDown,
    brake: keys.has('arrowdown') || keys.has('s'),
    useItem: useItemQueued,
  };
  useItemQueued = false;
  state.steerVis = steer;
  return input;
}

function paint(ops, W, H) {
  for (const op of ops) {
    ctx.globalAlpha = op.a ?? 1;
    if (op.t === 'rect') {
      ctx.fillStyle = op.c;
      ctx.fillRect(op.x, op.y, op.w, op.h);
    } else if (op.t === 'poly') {
      ctx.fillStyle = op.c;
      ctx.beginPath();
      op.pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fill();
    } else if (op.t === 'circle') {
      ctx.fillStyle = op.c;
      ctx.beginPath();
      ctx.arc(op.x, op.y, Math.max(0.1, op.r), 0, Math.PI * 2);
      ctx.fill();
    } else if (op.t === 'ellipse') {
      ctx.fillStyle = op.c;
      ctx.beginPath();
      ctx.ellipse(op.x, op.y, Math.max(0.1, op.rx), Math.max(0.1, op.ry), 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (op.t === 'line') {
      ctx.strokeStyle = op.c;
      ctx.lineWidth = op.w;
      ctx.beginPath();
      ctx.moveTo(op.x1, op.y1);
      ctx.lineTo(op.x2, op.y2);
      ctx.stroke();
    } else if (op.t === 'text') {
      ctx.fillStyle = op.c;
      ctx.font = `${op.weight || 'bold'} ${op.size}px "Trebuchet MS", Verdana, sans-serif`;
      ctx.textAlign = op.align || 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 2;
      ctx.fillText(op.s, op.x, op.y);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }
  }
  ctx.globalAlpha = 1;
}

let last = performance.now();
let finishedHandled = false;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const W = canvas.width;
  const H = canvas.height;

  if (state.phase === 'countdown') {
    const beep = Math.ceil(state.countdown);
    if (beep < lastCountdownBeep && beep >= 1) {
      lastCountdownBeep = beep;
      sound.play('count');
    }
  }
  const wasFinished = state.phase === 'finished';
  stepRace(state, readInput(), dt);
  for (const event of state.events.splice(0)) sound.play(event);
  if (state.phase === 'finished' && !wasFinished && !finishedHandled) {
    finishedHandled = true;
    onFinish();
  }
  if (state.phase !== 'finished') finishedHandled = false;
  sound.setEngine(Math.min(1, state.player.speed / 34),
    state.phase === 'racing' || state.phase === 'countdown');

  paint(buildScene(state, W, H, {
    unlocked: save.unlocked,
    best: save.best,
    circuits: CIRCUITS,
    selected,
  }), W, H);
}
requestAnimationFrame(frame);
