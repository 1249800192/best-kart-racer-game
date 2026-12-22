// Tangerine Turbo GP — make.fun entry point.
// Running `node main.ts` assembles the submission output directory:
//   game/          the playable static game
//   screenshots/   3-4 renders (decoded from screenshots-data.json when the
//                  checkout carries them as base64 instead of binaries)
//   dossier.json   built by the vendored make.fun library
// Set MAKEFUN_OUTPUT_DIR to choose where it lands (default: ./out).

import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const root = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || join(root, 'out');

mkdirSync(outDir, { recursive: true });
cpSync(join(root, 'game'), join(outDir, 'game'), { recursive: true });

const shotsOut = join(outDir, 'screenshots');
mkdirSync(shotsOut, { recursive: true });
const shotsSrc = join(root, 'screenshots');
const packedShots = join(root, 'screenshots-data.json');
if (existsSync(shotsSrc)) {
  cpSync(shotsSrc, shotsOut, { recursive: true });
} else if (existsSync(packedShots)) {
  const packed = JSON.parse(readFileSync(packedShots, 'utf8')) as Record<string, string>;
  for (const [name, base64] of Object.entries(packed)) {
    writeFileSync(join(shotsOut, name), Buffer.from(base64, 'base64'));
  }
}

const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);
console.log(`Tangerine Turbo GP: dossier written to ${join(outDir, 'dossier.json')} (${dossier.length} bytes)`);
