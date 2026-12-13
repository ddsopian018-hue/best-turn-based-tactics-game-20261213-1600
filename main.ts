// Emberfall Tactics — hands the game in (Node 22+, standard library only).
// Copies game/ and screenshots/ beside this file to /output (or
// MAKEFUN_OUTPUT_DIR outside the grader) and writes /output/dossier.json
// with buildDossier from the kit's vendored library, unchanged.
// Play locally with `node serve.ts`, then open the printed localhost URL.

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError } from './vendor/makefun-game.ts';
import { GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's caps: only text_max_bytes shapes the dossier bytes; the rest
// refuse an entry the scorer would refuse (screenshot count/size, game tree
// file count, total bytes and path length).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  const shotCount = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).length;
  console.log(`Emberfall Tactics handed in: game/, ${shotCount} screenshots and dossier.json are in ${out}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(refusalReport(out, caps, err));
  process.exitCode = 1;
}

/** Plain-language reasons buildDossier would refuse this output directory. */
function refusalReport(dir: string, capsIn: DossierCaps, err: Error): string {
  const found: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  if (!existsSync(shotsDir)) {
    found.push('dossier: screenshots/ is missing (it holds the 3 or 4 game screenshots)');
  } else {
    const shots = readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort();
    const maxShots = Math.min(capsIn.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
    const maxShotBytes = Math.min(capsIn.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > maxShots) found.push(`dossier cap: screenshots/ has ${shots.length} files (max ${maxShots}): ${shots.join(', ')}`);
    for (const name of shots) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
        found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
      }
      const bytes = lstatSync(join(shotsDir, name)).size;
      if (bytes > maxShotBytes) found.push(`dossier cap: screenshots/${name} is ${bytes} bytes (max ${maxShotBytes})`);
    }
  }
  const gameDir = join(dir, 'game');
  if (!existsSync(join(gameDir, 'index.html'))) {
    found.push('dossier: game/index.html is missing (the page a browser opens)');
  } else if (lstatSync(join(gameDir, 'index.html')).size > INDEX_HTML_MAX_BYTES) {
    found.push(`dossier cap: game/index.html is over ${INDEX_HTML_MAX_BYTES} bytes`);
  }
  let entries = 0;
  let total = 0;
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(gameDir, rel), { withFileTypes: true })) {
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      entries++;
      if (Buffer.byteLength(path) > (capsIn.game_path_max_bytes ?? GAME_PATH_MAX_BYTES)) {
        found.push(`dossier cap: game/${path} path is too long`);
      }
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) total += lstatSync(join(gameDir, path)).size;
      else found.push(`dossier: game/${path} is a link or special file (plain files only)`);
    }
  };
  if (existsSync(gameDir)) walk('');
  if (entries > (capsIn.game_max_files ?? Infinity)) {
    found.push(`dossier cap: game/ has ${entries} files and directories (max ${capsIn.game_max_files})`);
  }
  if (total > (capsIn.game_max_bytes ?? Infinity)) {
    found.push(`dossier cap: game/ files come to ${total} bytes (max ${capsIn.game_max_bytes})`);
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length} reason${found.length === 1 ? '' : 's'}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
