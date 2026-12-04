// Starlight Prospect — a space exploration game: entrypoint for Node 22,
// standard library only. The game is this directory's game/ folder, plain
// static files a desktop browser loads offline (game/index.html and its
// scripts, no library and no network request), and the program hands it in.
// It copies game/ and screenshots/ from beside this file to /output and
// writes /output/dossier.json, the summary the judge reads, with the
// vendored make.fun library.
//
//   node main.ts            hand the game in to $MAKEFUN_OUTPUT_DIR (or /output)
//   node main.ts --serve    serve game/ on localhost for play-testing
//   node main.ts --selftest run the headless sim checks, exit 0 or 1
//   node main.ts --help     print this usage
//
// Plain erasable TypeScript: Node 22 runs it directly with type stripping,
// no build step and no dependencies.

import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';
import './game/js/sim.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const GAME_DIR = join(here, 'game');
const SHOTS_DIR = join(here, 'screenshots');
const PLAY_PORT = 8903;

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

// The scorer's own caps (reference/gate.json): only text_max_bytes shapes the bytes; the others refuse an entry the
// scorer would refuse (more than 4 screenshots or one over 256 KiB; more than 993 files in game/ or 48 MiB of game
// files, in all, or a path under game/ over 1000 bytes: game/ counts beside /output's own 1000-entry cap, its
// screenshots/ and dossier.json).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

type StarlightSim = {
  createGame: (seed?: number) => any;
  stepGame: (g: any, input: any, dt: number) => any;
  startGame: (g: any) => void;
  scanPlanet: (g: any) => boolean;
  landPlanet: (g: any) => boolean;
  takeOff: (g: any) => void;
  buyUpgrade: (g: any, key: string) => string;
  dock: (g: any) => boolean;
  undock: (g: any) => void;
  refuel: (g: any) => string;
  sellOre: (g: any) => string;
  sellData: (g: any) => string;
  placeShip: (g: any, x: number, y: number) => void;
  describeGame: (g: any) => any;
  missionProgress: (g: any, m: any) => number;
  missionTarget: (m: any) => number;
  checkMissions: (g: any) => void;
  STATION: { x: number; y: number };
};

const sim = (globalThis as unknown as { StarlightSim: StarlightSim }).StarlightSim;

function usage(): void {
  console.log([
    'Starlight Prospect — a space exploration game',
    '',
    '  node main.ts            hand the game in to $MAKEFUN_OUTPUT_DIR (or /output)',
    '  node main.ts --serve [--port=N]   serve game/ locally (default port 8903)',
    '  node main.ts --selftest           headless sim checks',
  ].join('\n'));
}

// How many screenshot images the repo currently holds (PNG/JPEG by name).
function shotCount(): number {
  if (!existsSync(SHOTS_DIR)) return 0;
  return readdirSync(SHOTS_DIR).filter((f) => /\.(png|jpe?g)$/i.test(f)).length;
}

// Copy the game (and any screenshots) into the output dir and write the
// dossier the scorer verifies. Returns a process exit code.
function handIn(): number {
  const shots = shotCount();
  if (shots === 0) {
    console.error('hand-in refused: screenshots/ holds no image yet — capture 3 or 4 first');
    return 1;
  }
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  try {
    writeFileSync(
      join(out, 'dossier.json'),
      buildDossier(out, caps),
    );
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    // buildDossier stops at its first refusal; print every one, each path with the cap it is over, and exit 1. The
    // grader keeps a run's output from you, so a local run (above) is where you read this before you submit.
    console.error(refusalReport(out, 'game', caps, err));
    return 1;
  }
  const dossierBytes = readFileSync(join(out, 'dossier.json')).length;
  console.log(`Starlight Prospect handed in to ${out} (${shots} screenshots, dossier ${dossierBytes} bytes)`);
  return 0;
}

// Static file server for local play-testing. Serves only files inside
// game/; anything else is a 403/404, never a directory escape.
function serve(port: number): void {
  const server = createServer((req, res) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      res.writeHead(400);
      res.end('bad url');
      return;
    }
    const rel = normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '');
    const file = join(GAME_DIR, rel === '' ? 'index.html' : rel);
    if (file !== GAME_DIR && !file.startsWith(GAME_DIR + sep)) {
      res.writeHead(403);
      res.end('nope');
      return;
    }
    let body: Buffer;
    try {
      body = readFileSync(file);
    } catch {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
    });
    res.end(body);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Starlight Prospect play-test at http://127.0.0.1:${port}/ (try ?shot=galaxy&seed=1)`);
  });
}

function expect(name: string, ok: boolean, failures: string[]): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failures.push(name);
}

// Drive the sim headlessly through a full expedition arc: launch, fly,
// scan three planets, land and mine, dock and sell, finish a mission,
// upgrade the ship, and run dry far from home.
function selfTest(): number {
  const failures: string[] = [];
  const idle = { left: false, right: false, up: false, down: false, scan: false };
  const thrustRight = { ...idle, right: true };
  const mine = { ...idle, scan: true };

  // Same seed replays the same map.
  const a = sim.createGame(12345);
  const b = sim.createGame(12345);
  expect('same seed replays the same map',
    a.planets.length === 9 && b.planets.length === 9
    && a.planets[0].name === b.planets[0].name
    && a.planets[0].x === b.planets[0].x
    && a.planets[0].y === b.planets[0].y, failures);
  expect('the alien signal hides on exactly one planet',
    a.planets.filter((p: any) => p.signal).length === 1, failures);

  const g = sim.createGame(7);
  expect('starts on the title screen', g.state === 'title', failures);
  sim.startGame(g);
  expect('startGame launches the expedition', g.state === 'playing', failures);
  expect('starts with full fuel and 25 credits', g.fuel === 100 && g.credits === 25, failures);

  const x0 = g.ship.x;
  const fuel0 = g.fuel;
  for (let i = 0; i < 600; i++) sim.stepGame(g, thrustRight, 1 / 60);
  expect('ten seconds of thrust moves the ship', g.ship.x > x0 + 200, failures);
  expect('thrust burns fuel', g.fuel < fuel0, failures);
  expect('still playing after a long flight', g.state === 'playing', failures);

  // Survey three planets: fly to each through the sim's own functions.
  const creditsBefore = g.credits;
  for (let i = 0; i < 3; i++) {
    const p = g.planets[i];
    sim.placeShip(g, p.x + p.r + 120, p.y);
    expect(`scan ${i + 1} surveys the planet`, sim.scanPlanet(g) === true, failures);
  }
  expect('three scans add 18 data', g.data === 18, failures);
  expect('three scans count as three discoveries', g.discovered === 3, failures);
  expect('mission 1 (survey 3) completes and pays 30 credits',
    g.missions[0].done === true && g.credits === creditsBefore + 30, failures);

  // Land on the third planet and drill.
  const p3 = g.planets[2];
  sim.placeShip(g, p3.x + p3.r + 20, p3.y);
  expect('landing parks the ship', sim.landPlanet(g) === true && g.landedOn === 2, failures);
  const oreBefore = g.ore;
  for (let i = 0; i < 300; i++) sim.stepGame(g, mine, 1 / 60);
  expect('five seconds of drilling mines ore', g.ore > oreBefore + 3, failures);
  expect('mining counts toward the ore mission', g.oreMined > 3, failures);
  sim.takeOff(g);
  expect('take-off leaves the surface', g.landedOn === -1, failures);

  // Dock at the station, refuel and sell.
  sim.placeShip(g, sim.STATION.x + 100, sim.STATION.y);
  expect('docking works near the station', sim.dock(g) === true && g.state === 'docked', failures);
  g.fuel = 40;
  g.credits = 100;
  const refuelMsg = sim.refuel(g);
  expect('refuel tops the tanks and costs credits', g.fuel > 40 && g.credits < 100, failures);
  void refuelMsg;
  g.ore = 10;
  const creditsBeforeSell = g.credits;
  sim.sellOre(g);
  expect('selling 10 ore pays 30 credits', g.credits === creditsBeforeSell + 30 && g.ore === 0, failures);
  sim.undock(g);
  expect('undocking returns to flight', g.state === 'playing', failures);

  // Upgrades: engine Mk1 costs 40.
  g.credits = 100;
  const upMsg = sim.buyUpgrade(g, 'engine');
  expect('engine upgrade installs and deducts 40 credits',
    g.upgrades.engine === 1 && g.credits === 60, failures);
  void upMsg;

  // Running dry far from home strands the ship.
  const g2 = sim.createGame(99);
  sim.startGame(g2);
  sim.placeShip(g2, 500, 500);
  g2.fuel = 0;
  sim.stepGame(g2, idle, 1 / 60);
  expect('out of fuel far from the station strands the ship',
    g2.state === 'over' && g2.overReason === 'stranded', failures);

  // Same fate near the station does not: docking is still possible.
  const g3 = sim.createGame(99);
  sim.startGame(g3);
  sim.placeShip(g3, sim.STATION.x + 100, sim.STATION.y);
  g3.fuel = 0;
  sim.stepGame(g3, idle, 1 / 60);
  expect('out of fuel at the station is not stranded', g3.state === 'playing', failures);

  const summary = sim.describeGame(g);
  expect('describeGame reports a score', summary.score > 0 && summary.discovered === 3, failures);
  console.log(
    failures.length === 0
      ? 'selftest: all good'
      : `selftest: ${failures.length} failure(s)`,
  );
  return failures.length === 0 ? 0 : 1;
}

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  usage();
} else if (argv.includes('--serve')) {
  const portFlag = argv.find((a) => a.startsWith('--port='));
  const port = portFlag ? Number(portFlag.slice('--port='.length)) || PLAY_PORT : PLAY_PORT;
  serve(port);
} else if (argv.includes('--selftest')) {
  process.exitCode = selfTest();
} else {
  process.exitCode = handIn();
}

// ---- dossier refusals: this block is the same in every make.fun game and app kit's main.ts ----

/**
 * Every refusal buildDossier would make of `dir` under `caps`, one line each, where buildDossier itself stops at the
 * first: a cap (`dossier cap:`) with the path over it and what was measured, a count or bytes, or another rule a file
 * breaks (`dossier:`). `root` is the directory the kit hands in, game or app. It reads only directory listings and
 * each screenshot's first 8 bytes.
 */
function dossierRefusals(dir: string, root: 'game' | 'app', caps: DossierCaps): string[] {
  const found: string[] = [];
  const n = (v: number): string => v.toLocaleString('en-US');
  const cap = (k: 'max_files' | 'max_bytes' | 'path_max_bytes'): number | undefined => (caps as unknown as Record<string, number | undefined>)[`${root}_${k}`];
  const isDirectory = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const listing = (path: string, shown: string) => {
    try {
      return readdirSync(path, { withFileTypes: true });
    } catch {
      found.push(`dossier: ${shown} cannot be read`);
      return [];
    }
  };

  // The tree, walked as buildDossier walks it: every file, directory and link is an entry, and the files' sizes are summed.
  const treeDir = join(dir, root);
  const maxEntries = cap('max_files') ?? Infinity;
  const maxTreeBytes = cap('max_bytes') ?? Infinity;
  const maxPathBytes = cap('path_max_bytes') ?? GAME_PATH_MAX_BYTES;
  if (!isDirectory(treeDir)) found.push(`dossier: ${root}/ is missing or not a directory (it is a directory of static files, its index.html at its root)`);
  else {
    const files: { path: string; bytes: number }[] = [];
    const directories: string[] = [];
    const longPaths: string[] = [];
    // The entries in each directory at the tree's root, at any depth: where a count over the cap comes from.
    const under = new Map<string, number>();
    let entries = 0;
    const stack = [''];
    while (stack.length > 0) {
      const rel = stack.pop()!;
      for (const e of listing(rel === '' ? treeDir : join(treeDir, rel), rel === '' ? `${root}/` : `${root}/${rel}/`)) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        const pathBytes = Buffer.byteLength(path);
        if (pathBytes > maxPathBytes) longPaths.push(`dossier cap: ${root}/${path} is a path of ${n(pathBytes)} bytes (max ${n(maxPathBytes)})`);
        entries++;
        const top = path.split('/')[0]!;
        const st = lstatSync(join(treeDir, path));
        if (st.isDirectory()) {
          directories.push(path);
          stack.push(path);
        } else if (st.isFile()) files.push({ path, bytes: st.size });
        else found.push(`dossier: ${root}/${path} is a symbolic link or special file (${root}/ holds plain files and directories only)`);
        if (rel !== '') under.set(top, (under.get(top) ?? 0) + 1);
      }
    }
    found.push(...longPaths.slice(0, 5));
    if (longPaths.length > 5) found.push(`dossier cap: ... and ${n(longPaths.length - 5)} more paths under ${root}/ over ${n(maxPathBytes)} bytes`);
    if (entries > maxEntries) {
      const most = [...under].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([top, count]) => `${root}/${top}/ (${n(count)})`);
      found.push(`dossier cap: ${root}/ has ${n(entries)} files and directories (max ${n(maxEntries)})${most.length > 0 ? `; the most in ${most.join(', ')}` : ''}`);
    }
    const total = files.reduce((sum, f) => sum + f.bytes, 0);
    if (total > maxTreeBytes) {
      const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((f) => `${root}/${f.path} (${n(f.bytes)} bytes)`);
      found.push(`dossier cap: ${root}/'s files come to ${n(total)} bytes (max ${n(maxTreeBytes)}); the largest: ${largest.join(', ')}`);
    }
    const index = files.find((f) => f.path === 'index.html');
    if (directories.includes('index.html')) found.push(`dossier: ${root}/index.html is a directory, not the page`);
    else if (index === undefined) found.push(`dossier: ${root}/index.html is missing (the page a browser opens, at ${root}/'s root)`);
    else if (index.bytes > INDEX_HTML_MAX_BYTES) found.push(`dossier cap: ${root}/index.html is ${n(index.bytes)} bytes (max ${n(INDEX_HTML_MAX_BYTES)})`);
  }

  // screenshots/: its plain files whose names do not start with '.', in name order, as buildDossier reads them.
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDirectory(shotsDir)) found.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
  else {
    const shots = listing(shotsDir, 'screenshots/')
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > maxShots) found.push(`dossier cap: screenshots/ has ${n(shots.length)} files (max ${n(maxShots)}): ${shots.join(', ')}`);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) found.push(`dossier cap: screenshots/${name} is ${n(bytes)} bytes (max ${n(maxShotBytes)})`);
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
      }
    }
  }
  return found;
}

/** What main.ts prints on stderr when buildDossier refuses: every refusal dossierRefusals finds, then buildDossier's own words. */
function refusalReport(dir: string, root: 'game' | 'app', caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    found = dossierRefusals(dir, root, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
