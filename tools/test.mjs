// Headless checks: node tools/test.mjs
import assert from 'node:assert';
import { CIRCUITS, LAPS, getTrack } from '../game/src/track.js';
import { autopilotInput, fmtTime, newRace, stageRace, startRace, stepRace } from '../game/src/race.js';
import { buildScene } from '../game/src/render.js';

// Every circuit is a real loop with item rows, boost pads and a minimap.
for (let i = 0; i < CIRCUITS.length; i++) {
  const track = getTrack(i);
  assert.ok(track.segments.length > 800, `circuit ${i} segments ${track.segments.length}`);
  assert.equal(track.itemRows.length, 8, `circuit ${i} item rows`);
  assert.ok(track.pads.length >= 2, `circuit ${i} boost pads`);
  assert.equal(track.mapOutline.length, track.segments.length, `circuit ${i} minimap`);
  for (const [x, y] of track.mapOutline) {
    assert.ok(x >= -0.05 && x <= 1.05 && y >= -0.05 && y <= 1.05, `circuit ${i} minimap bounds`);
  }
}

// The autopilot finishes all 3 laps on every circuit with a full results
// table, lap times recorded and items actually used along the way.
for (let i = 0; i < CIRCUITS.length; i++) {
  const s = stageRace(i, 60 * 300);
  assert.equal(s.phase, 'finished', `circuit ${i} finished`);
  assert.equal(s.lapTimes.length, LAPS, `circuit ${i} lap times`);
  assert.ok(s.bestLap > 20 && s.bestLap < 90, `circuit ${i} best lap ${s.bestLap}`);
  assert.equal(s.result.rows.length, 8, `circuit ${i} results rows`);
  assert.ok(s.result.place >= 1 && s.result.place <= 8, `circuit ${i} place`);
  assert.ok(s.itemsUsed >= 3, `circuit ${i} items used ${s.itemsUsed}`);
  assert.ok(s.raceTime > 90 && s.raceTime < 260, `circuit ${i} race time ${s.raceTime}`);
}

// Countdown gates the start: no movement before GO, launch boost if held.
{
  const s = startRace(newRace(0));
  const gridDist = s.player.dist;
  for (let i = 0; i < 120; i++) stepRace(s, { steer: 0, accelerate: true }, 1 / 60);
  assert.equal(s.phase, 'countdown');
  assert.equal(s.player.dist, gridDist, 'held on the grid');
  for (let i = 0; i < 180 && s.phase === 'countdown'; i++) stepRace(s, { steer: 0, accelerate: true }, 1 / 60);
  assert.equal(s.phase, 'racing');
  assert.ok(s.player.boost > 0, 'launch boost earned');
}

// Items: driving the racing line picks up boxes and spending one works.
{
  const s = stageRace(0, 1057);
  assert.ok(s.player.item, 'item in hand at staged frame');
  assert.ok(s.position >= 2 && s.position <= 6, `contested position ${s.position}`);
}

// Renderer produces a rich draw list for title, racing and results.
{
  const title = newRace(0);
  const race = stageRace(0, 1057);
  const done = stageRace(0, 60 * 240);
  for (const [state, meta, label] of [
    [title, { unlocked: 2, best: [], circuits: CIRCUITS }, 'TANGERINE'],
    [race, {}, 'LAP'],
    [done, {}, 'CHAMPION|FINISHED'],
  ]) {
    const ops = buildScene(state, 1280, 720, meta);
    assert.ok(ops.length > 650, `ops ${ops.length}`);
    assert.ok(ops.some((o) => o.t === 'text' && new RegExp(label).test(o.s)), `text ${label} present`);
  }
}

// Determinism: same staged race, same outcome.
{
  const a = stageRace(1, 3600), b = stageRace(1, 3600);
  assert.equal(a.player.dist, b.player.dist);
  assert.equal(a.position, b.position);
}

// Time formatting.
assert.equal(fmtTime(0), '--:--.-');
assert.equal(fmtTime(65.25), '1:05.3');
assert.equal(fmtTime(148), '2:28.0');

// Autopilot input is always well-formed.
{
  const s = stageRace(2, 1800);
  const input = autopilotInput(s);
  assert.ok(Math.abs(input.steer) <= 1 && input.accelerate === true);
}

console.log('all checks passed');
