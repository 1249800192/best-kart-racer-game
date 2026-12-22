// Tangerine Turbo GP — circuits: pseudo-3D segment tracks, themes, scenery.
// Pure data + deterministic builders; no DOM, no network.

export const SEG = 500;            // segment length (world units)
export const ROAD_W = 2150;        // road half-width
export const CAM_H = 1180;         // camera height
export const CAM_DEPTH = 0.84;     // 1 / tan(fov/2)
export const PLAYER_Z = CAM_H * CAM_DEPTH;
export const DRAW_DIST = 110;      // segments drawn ahead
export const MAX_SPEED = 10800;    // world units / second (~194 km/h on HUD)
export const LAPS = 3;

function easeIn(a, b, t) { return a + (b - a) * t * t; }
function easeInOut(a, b, t) { return a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5); }

// Deterministic per-index hash in [0,1).
export function hash(n) {
  let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const SCENERY = {
  coast: ['palm', 'citrus', 'sign', 'palm', 'lamp', 'citrus', 'rock', 'flag'],
  highland: ['pine', 'pine', 'sign', 'rock', 'lamp', 'pine', 'flag', 'house'],
  plum: ['plumtree', 'lamp', 'sign', 'plumtree', 'rock', 'flag', 'house', 'lamp'],
};

function buildTrack(circuit) {
  const segments = [];
  let lastY = 0;
  function addSegment(curve, y) {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      p1: { world: { y: lastY, z: n * SEG } },
      p2: { world: { y, z: (n + 1) * SEG } },
      sprites: [],
      cars: [],
      items: [],
      pad: false,
      fog: 0,
      clip: 0,
      looped: false,
      color: Math.floor(n / 3) % 2,
    });
    lastY = y;
  }
  function addRoad(enter, hold, leave, curve, dy) {
    const startY = lastY;
    const endY = startY + dy * SEG;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
  }
  for (const [enter, hold, leave, curve, dy] of circuit.sections) addRoad(enter, hold, leave, curve, dy);

  const N = segments.length;
  const trackLength = N * SEG;

  // Roadside scenery, deterministic. Denser near the start/finish straight.
  const kinds = SCENERY[circuit.scenery];
  for (let n = 0; n < N; n++) {
    const seg = segments[n];
    const nearStart = n < 26 || n > N - 14;
    if (nearStart) {
      if (n % 4 === 0) seg.sprites.push({ kind: 'flag', offset: -1.55 });
      if (n % 4 === 2) seg.sprites.push({ kind: 'flag', offset: 1.55 });
      if (n === 6 || n === 14) seg.sprites.push({ kind: 'grandstand', offset: -3.4 });
      if (n === 10) seg.sprites.push({ kind: 'grandstand', offset: 3.4 });
      if (n % 7 === 3) seg.sprites.push({ kind: kinds[n % kinds.length], offset: (n % 2 ? 1 : -1) * (2.2 + hash(n) * 1.4) });
      continue;
    }
    const r = hash(n * 3 + circuit.seed);
    if (r < 0.62) {
      const side = hash(n * 7 + circuit.seed) < 0.5 ? -1 : 1;
      seg.sprites.push({ kind: kinds[Math.floor(hash(n * 11 + circuit.seed) * kinds.length)], offset: side * (1.7 + hash(n * 13) * 2.6) });
    }
    if (r > 0.86) {
      const side = hash(n * 17 + circuit.seed) < 0.5 ? -1 : 1;
      seg.sprites.push({ kind: kinds[Math.floor(hash(n * 19 + circuit.seed) * kinds.length)], offset: side * (2.4 + hash(n * 23) * 2.2) });
    }
    if (n % 37 === 0) seg.sprites.push({ kind: 'billboard', offset: (n % 74 === 0 ? -1 : 1) * 2.05 });
  }

  // Item-box rows: five boxes across the road, eight rows per lap.
  const itemRows = [];
  for (let i = 0; i < 8; i++) {
    const segIndex = Math.floor(((i + 0.62) / 8) * N) % N;
    const offsets = [-0.72, -0.36, 0, 0.36, 0.72];
    segments[segIndex].items = offsets.map((offset) => ({ offset, taken: 0 }));
    itemRows.push({ segIndex, dist: segIndex * SEG + SEG / 2 });
  }
  // Boost pads on straights after big bends.
  const pads = [];
  for (const frac of circuit.pads) {
    const segIndex = Math.floor(frac * N) % N;
    for (let k = 0; k < 3; k++) segments[(segIndex + k) % N].pad = true;
    pads.push({ segIndex, dist: segIndex * SEG });
  }

  // Minimap outline: integrate heading from curvature, close the loop.
  const rawCurve = segments.reduce((a, s) => a + s.curve, 0);
  const k = (Math.PI * 2) / Math.max(1, rawCurve);
  let heading = -Math.PI / 2, mx = 0, my = 0;
  const outline = [];
  for (let n = 0; n < N; n++) {
    outline.push([mx, my]);
    heading += segments[n].curve * k;
    mx += Math.cos(heading);
    my += Math.sin(heading);
  }
  for (let n = 0; n < N; n++) {
    outline[n][0] -= (mx * n) / N;
    outline[n][1] -= (my * n) / N;
  }
  for (let pass = 0; pass < 3; pass++) {
    const src = outline.map((pt) => [...pt]);
    for (let n = 0; n < N; n++) {
      let ax = 0, ay = 0;
      for (let k = -18; k <= 18; k++) { const pt = src[(n + k + N) % N]; ax += pt[0]; ay += pt[1]; }
      outline[n] = [ax / 37, ay / 37];
    }
  }
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const [x, y] of outline) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const mapOutline = outline.map(([x, y]) => [0.5 + (x - (minX + maxX) / 2) / span, 0.5 + (y - (minY + maxY) / 2) / span]);

  return { segments, trackLength, itemRows, pads, mapOutline };
}

export const CIRCUITS = [
  {
    id: 'tangerine-coast',
    name: 'Tangerine Coast',
    tagline: 'Sunset seafront · gentle bends · learn the ropes',
    scenery: 'coast', seed: 101,
    sky: ['#2e5aa8', '#7fb2e0', '#ffd9a0'], sun: '#ffdf8a', sunAlt: 0.34,
    hillsFar: 'rgba(64,92,140,0.55)', hillsNear: 'rgba(46,96,84,0.75)',
    grass: ['#57a94e', '#4f9c46'], rumble: ['#e8483f', '#f6f1e7'],
    road: ['#5b5f6b', '#565a65'], lane: '#f8f4e8', fog: '#ffd9a0',
    signText: 'TANGERINE', signBg: '#e86a17',
    pads: [0.30, 0.72],
    // [enter, hold, leave, curve, dy] — mostly right-handers, rolling hills.
    sections: [
      [25, 25, 25, 0, 0], [30, 30, 30, 2.2, 14], [20, 20, 20, 0, -8],
      [35, 35, 35, 3.4, 18], [25, 25, 25, -2.0, -14], [20, 30, 20, 0, 6],
      [30, 30, 30, 4.2, 10], [25, 25, 25, -2.6, -18], [20, 20, 20, 0, 0],
      [35, 30, 35, 3.0, 16], [25, 25, 25, -1.6, -10], [30, 30, 30, 2.6, -14],
      [40, 30, 40, 0, 0],
    ],
  },
  {
    id: 'mint-highlands',
    name: 'Mint Highlands',
    tagline: 'Pine ridges · big climbs · hairpin drops',
    scenery: 'highland', seed: 202,
    sky: ['#3a7bd5', '#8ec9ee', '#e8f6ff'], sun: '#ffffff', sunAlt: 0.52,
    hillsFar: 'rgba(70,110,150,0.5)', hillsNear: 'rgba(38,92,70,0.8)',
    grass: ['#4da364', '#45955a'], rumble: ['#1f9d8a', '#f6f1e7'],
    road: ['#585d66', '#52565f'], lane: '#ffffff', fog: '#dcefff',
    signText: 'MINT GP', signBg: '#12836f',
    pads: [0.22, 0.58, 0.86],
    sections: [
      [25, 25, 25, 0, 10], [30, 30, 30, -3.0, 26], [20, 20, 20, 0, 12],
      [35, 35, 35, 4.6, -30], [25, 25, 25, -4.4, -22], [20, 30, 20, 0, 18],
      [30, 30, 30, 5.2, 8], [25, 25, 25, -3.2, -26], [20, 20, 20, 0, -6],
      [35, 30, 35, 4.0, 24], [25, 25, 25, -2.4, -16], [30, 30, 30, 3.2, -18],
      [40, 30, 40, 0, 0],
    ],
  },
  {
    id: 'plum-dusk',
    name: 'Plum Dusk Circuit',
    tagline: 'Twilight lamps · tight S-bends · expert line',
    scenery: 'plum', seed: 303,
    sky: ['#2b2350', '#6b4a8f', '#ff9e7a'], sun: '#ffd9b0', sunAlt: 0.20,
    hillsFar: 'rgba(52,40,92,0.65)', hillsNear: 'rgba(40,52,66,0.85)',
    grass: ['#3f7d52', '#386f49'], rumble: ['#8e44ad', '#f6f1e7'],
    road: ['#4c4f5c', '#474a57'], lane: '#ffe9c9', fog: '#c98bb0',
    signText: 'PLUM DUSK', signBg: '#6c3483',
    pads: [0.18, 0.50, 0.80],
    sections: [
      [25, 25, 25, 0, 0], [28, 28, 28, 4.8, 8], [18, 18, 18, -4.8, -6],
      [32, 32, 32, 5.6, 14], [22, 22, 22, -3.6, -12], [18, 26, 18, 0, 4],
      [30, 30, 30, -5.4, 10], [24, 24, 24, 4.4, -16], [18, 18, 18, 0, 0],
      [34, 30, 34, 5.0, 12], [24, 24, 24, -3.0, -8], [30, 30, 30, 3.8, -6],
      [40, 30, 40, 0, 0],
    ],
  },
];

const cache = new Map();
export function getTrack(index) {
  if (!cache.has(index)) cache.set(index, buildTrack(CIRCUITS[index]));
  return cache.get(index);
}

export function findSegment(track, z) {
  const n = track.segments.length;
  const idx = Math.floor(z / SEG) % n;
  return track.segments[(idx + n) % n];
}

export function segmentAt(track, dist) {
  const n = track.segments.length;
  const idx = Math.floor(dist / SEG) % n;
  return track.segments[(idx + n) % n];
}
