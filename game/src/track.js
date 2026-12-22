// Tangerine Turbo GP — circuit definitions and geometry.
// Each circuit is a closed loop described by a handful of control points.
// We resample it into many small segments so the renderer can draw a smooth
// pseudo-3D road and the race logic can ask "how curvy is it here?".

export const LAPS = 3;

export const CIRCUITS = [
  {
    name: 'Citrus Coast',
    tagline: 'Sunny seaside sweepers',
    sky: ['#7ec8f7', '#dff4ff'],
    ground: '#f2d492',
    road: '#5b5f6b',
    accent: '#ff8c1a',
    points: [
      [0, 0], [180, -40], [340, 10], [430, 140], [380, 300],
      [210, 360], [60, 300], [-60, 170], [-70, 60],
    ],
  },
  {
    name: 'Marmalade Hills',
    tagline: 'Rolling orchard switchbacks',
    sky: ['#a8d8a8', '#f4ffe0'],
    ground: '#8fbf6f',
    road: '#555a52',
    accent: '#e8590c',
    points: [
      [0, 0], [150, -90], [320, -60], [300, 90], [430, 210],
      [330, 350], [140, 320], [90, 180], [-90, 220], [-140, 60],
    ],
  },
  {
    name: 'Sunset Speedway',
    tagline: 'Fast dusk straights, tight finale',
    sky: ['#ff9e64', '#ffe3c2'],
    ground: '#c98a5e',
    road: '#4a4a55',
    accent: '#ffd43b',
    points: [
      [0, 0], [260, -30], [470, 40], [520, 200], [400, 330],
      [230, 300], [170, 430], [-20, 400], [-120, 240], [-90, 80],
    ],
  },
];

const SEGMENT_TARGET = 4; // metres per segment, roughly

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

const cache = new Map();

export function getTrack(index) {
  if (cache.has(index)) return cache.get(index);
  const def = CIRCUITS[index % CIRCUITS.length];
  const pts = def.points;
  const n = pts.length;

  const dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < 60; s++) dense.push(catmullRom(p0, p1, p2, p3, s / 60));
  }

  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[cum.length - 1];
  const count = Math.max(900, Math.round(length / SEGMENT_TARGET));
  const segLen = length / count;

  const raw = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const d = i * segLen;
    while (cursor < cum.length - 2 && cum[cursor + 1] < d) cursor++;
    const span = cum[cursor + 1] - cum[cursor] || 1;
    const f = (d - cum[cursor]) / span;
    const a = dense[cursor % dense.length];
    const b = dense[(cursor + 1) % dense.length];
    raw.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }

  const headings = raw.map((p, i) => {
    const q = raw[(i + 1) % count];
    return Math.atan2(q[1] - p[1], q[0] - p[0]);
  });
  const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const segments = raw.map((p, i) => {
    let curve = 0;
    for (let k = -6; k <= 6; k++) {
      const j = (i + k + count) % count;
      curve += wrapAngle(headings[(j + 1) % count] - headings[j]);
    }
    return {
      x: p[0],
      y: p[1],
      heading: headings[i],
      curve: curve / 13 / segLen,
      dist: i * segLen,
    };
  });

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of raw) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const scale = 0.92 / Math.max(maxX - minX, maxY - minY);
  const offX = 0.04 + (0.92 - (maxX - minX) * scale) / 2;
  const offY = 0.04 + (0.92 - (maxY - minY) * scale) / 2;
  const mapOutline = raw.map(([x, y]) => [
    offX + (x - minX) * scale,
    1 - (offY + (y - minY) * scale),
  ]);

  const itemRows = [];
  for (let i = 0; i < 8; i++) {
    itemRows.push({ dist: ((i + 0.55) / 8) * length, lanes: [-0.55, 0, 0.55] });
  }
  const pads = [0.22, 0.58, 0.86].map((f) => ({ dist: f * length, lane: 0 }));

  const track = {
    index, def, name: def.name, length, segLen,
    segments, itemRows, pads, mapOutline,
  };
  cache.set(index, track);
  return track;
}

export function segmentAt(track, dist) {
  const wrapped = ((dist % track.length) + track.length) % track.length;
  return track.segments[Math.floor(wrapped / track.segLen) % track.segments.length];
}

export function lapGap(track, a, b) {
  let d = (a - b) % track.length;
  if (d > track.length / 2) d -= track.length;
  if (d < -track.length / 2) d += track.length;
  return d;
}
