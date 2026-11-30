// Emberfall — the hand-in. Copy the game and the staged screenshots into
// the output directory and write /output/dossier.json with the kit's
// vendored library, so the judges see exactly what the player sees.
//
// The grader runs this file twice in fresh containers; both runs must
// produce the same bytes. Nothing here depends on the clock, the network,
// or anything outside the repo: it only copies files and hashes them.
//
// Note: never delete the output directory itself. The grader runs as an
// unprivileged user whose parent directory is read-only, so removing
// /output would fail. Copying into it is fine.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The competition's own caps, from the gate: text, screenshots, game files.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  // buildDossier returns raw bytes (a Uint8Array), not a string: the
  // dossier is written to disk as-is and only decoded for the log line.
  const dossier = buildDossier(out, caps);
  // buildDossier returns the dossier bytes, not a string.
  const text = Buffer.from(dossier).toString('utf8');
  writeFileSync(join(out, 'dossier.json'), dossier);
  const parsed = JSON.parse(text);
  console.log(
    `main.ts: dossier written — ${parsed.images.length} screenshots, ` +
      `dossier text ${parsed.text.length} chars, ${dossier.length} bytes total`,
  );
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: dossier refused: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
