// Export deterministic staged frames as draw-op JSON for tools/raster.py.
// The ops come from the game's own renderer, so screenshots are real renders
// of the shipped code: node tools/shots.mjs && python3 tools/raster.py

import { mkdirSync, writeFileSync } from 'node:fs';
import { CIRCUITS } from '../game/src/track.js';
import { newRace, stageRace } from '../game/src/race.js';
import { buildScene } from '../game/src/render.js';

const W = 1280, H = 720;
const frames = [];

const title = newRace(0);
title.time = 4;
frames.push({
  name: '1-title-grid',
  state: title,
  meta: { unlocked: 2, best: [148.0, 0, 0], circuits: CIRCUITS },
});
// Lap 1 on Tangerine Coast: Peel Trap just won from an item box, banner up,
// rivals ahead, the next item-box row in view, lap timing on the HUD.
frames.push({ name: '2-item-boost', state: stageRace(0, 1057), meta: {} });
// Lap 2 on Mint Highlands: bubble shield up, best-lap timing live.
frames.push({ name: '3-highlands-lap2', state: stageRace(1, 4568), meta: {} });
// Chequered flag: full results table with projected rival times.
frames.push({ name: '4-finish-results', state: stageRace(0, 60 * 240), meta: {} });

mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
for (const frame of frames) {
  const ops = buildScene(frame.state, W, H, frame.meta);
  const path = new URL(`./frames/${frame.name}.json`, import.meta.url);
  writeFileSync(path, JSON.stringify({ w: W, h: H, ops }));
  const s = frame.state;
  console.log(frame.name, 'ops', ops.length, 'phase', s.phase, 'lap', s.lap,
    'pos', s.position, 'time', s.raceTime.toFixed(1), 'item', s.player.item);
}
