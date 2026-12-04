// Starlight Prospect — the pure space-exploration simulation.
//
// No DOM, no audio, no network in this file. The browser shell (main.js)
// owns input, the animation loop and screens, the renderer (render.js)
// owns the pixels, and Node's self-test drives this file directly. All
// game state lives in the object createGame returns; stepGame advances it
// by dt seconds. The renderer and shell only read the state, never mutate
// it except through the functions exported here.
//
// You pilot a survey ship across a procedurally seeded star map: fly to
// planets, scan them (E), land and mine ore (hold E), dock at the station
// (F) to refuel and sell ore and data, buy ship upgrades (U), and work
// through a chain of missions. Score = credits + resource value + sites
// discovered. Run out of fuel far from the station and you are stranded.

// ---- playfield ----
const W = 960;
const H = 600;
const WORLD_W = 4200;
const WORLD_H = 3000;
const STATION = { x: 2100, y: 1500 }; // home station, centre of the map

const TUNE = {
  thrust: 260, // px/s^2 of engine thrust
  maxSpeed: 300, // px/s, before engine upgrades
  drag: 0.35, // 1/s velocity damping in space dust
  fuelDrain: 1.6, // fuel per second while thrusting
  fuelMax: 100,
  fuelStart: 100,
  creditsStart: 25,
  scanRange: 300, // px from a planet centre to scan it
  scanData: 6, // data gained per scan
  landRange: 46, // extra px beyond a planet's radius to land
  mineRate: 1.4, // ore per second of drilling
  mineFuel: 0.25, // fuel per second of drilling
  orePrice: 3, // credits per ore sold
  dataPrice: 8, // credits per data sold
  fuelPrice: 1, // credits per 2 fuel bought
  scanScore: 50, // score per site discovered
  asteroidFuelLoss: 6,
  stormEvery: 26, // seconds between random events
  stormAsteroids: 9,
};

const PLANET_NAMES = [
  'Kepler', 'Vesper', 'Talos', 'Icarus', 'Lyra', 'Orion', 'Nova', 'Zeta',
  'Aurora', 'Rhea', 'Cygnus', 'Dione', 'Erebus', 'Halcyon', 'Io', 'Mimas',
];
const PLANET_COLORS = [
  '#c96f4a', '#7fb069', '#5db4ff', '#e0a458', '#b388eb', '#ff8fa3',
  '#7dd3c8', '#f4d35e', '#a3b18a', '#e07a5f', '#8ecae6', '#dda15e',
];
const PLANET_KINDS = ['Rocky', 'Desert', 'Ocean', 'Ice', 'Jungle', 'Volcanic', 'Gas', 'Crystal'];

// Small seeded PRNG (xorshift32) so a fixed seed replays the same map.
function makeRng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return function () {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function createGame(seed) {
  const rng = makeRng(seed === undefined ? (Date.now() % 2147483647) : seed);
  const planets = [];
  const names = [...PLANET_NAMES];
  // Shuffle the name pool with the seeded rng so names are stable per seed.
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  const count = 9;
  for (let i = 0; i < count; i++) {
    // Keep planets spread out and clear of the station.
    let x = 0;
    let y = 0;
    let ok = false;
    let tries = 0;
    while (!ok && tries < 60) {
      tries++;
      x = 220 + rng() * (WORLD_W - 440);
      y = 220 + rng() * (WORLD_H - 440);
      ok = dist(x, y, STATION.x, STATION.y) > 620;
      for (const p of planets) if (dist(x, y, p.x, p.y) < 560) ok = false;
    }
    planets.push({
      id: i,
      name: names[i],
      kind: PLANET_KINDS[Math.floor(rng() * PLANET_KINDS.length)],
      x,
      y,
      r: 34 + rng() * 30,
      color: PLANET_COLORS[i % PLANET_COLORS.length],
      ore: 40 + Math.floor(rng() * 60), // ore left in the ground
      richness: 0.7 + rng() * 0.8,
      scanned: false,
      landed: false,
      signal: false,
    });
  }
  // The alien signal hides on one random planet, never the nearest one.
  const sorted = [...planets].sort((a, b) =>
    dist(a.x, a.y, STATION.x, STATION.y) - dist(b.x, b.y, STATION.x, STATION.y));
  const signalPlanet = sorted[2 + Math.floor(rng() * (sorted.length - 2))];
  signalPlanet.signal = true;

  // Background stars, fixed per seed, in world coordinates.
  const stars = [];
  for (let i = 0; i < 200; i++) {
    stars.push({
      x: rng() * WORLD_W,
      y: rng() * WORLD_H,
      s: 0.6 + rng() * 1.8,
      tw: rng() * Math.PI * 2,
      layer: rng() < 0.5 ? 0 : 1,
    });
  }

  return {
    rng,
    seed: seed === undefined ? 0 : seed,
    state: 'title', // title | playing | paused | docked | upgrades | over
    prevState: 'playing',
    time: 0,
    fuel: TUNE.fuelStart,
    fuelMax: TUNE.fuelMax,
    ore: 0,
    oreMined: 0,
    data: 0,
    credits: TUNE.creditsStart,
    score: 0,
    discovered: 0, // planets scanned
    landedCount: 0,
    ship: { x: STATION.x + 120, y: STATION.y, vx: 0, vy: 0, angle: 0, thrusting: false },
    planets,
    signalPlanetId: signalPlanet.id,
    signalFound: false,
    stars,
    asteroids: [], // {x,y,vx,vy,r}
    storm: 0, // seconds of asteroid storm left
    stormT: TUNE.stormEvery,
    eventT: TUNE.stormEvery + 8,
    invuln: 0,
    shake: 0,
    log: [], // {t, text, kind} newest first, capped
    missions: [
      { id: 0, text: 'Survey 3 planets (fly close, press E)', done: false, reward: 30, progress: () => 0 },
      { id: 1, text: 'Mine 50 ore (hold E on a planet surface)', done: false, reward: 50, progress: () => 0 },
      { id: 2, text: 'Find the alien signal (scan every planet)', done: false, reward: 100, progress: () => 0 },
    ],
    missionIndex: 0,
    upgrades: { engine: 0, tank: 0, scanner: 0, drill: 0 },
    landedOn: -1, // planet id while landed, else -1
    mining: false,
    scanFlash: 0,
    dockMsg: '',
    overReason: '',
    floats: [], // floating texts {x,y,text,life,color}
    beacon: '', // hint text for the current mission
  };
}

function log(g, text, kind) {
  g.log.unshift({ t: Math.floor(g.time), text, kind: kind || 'info' });
  if (g.log.length > 14) g.log.length = 14;
}

function addFloat(g, x, y, text, color) {
  g.floats.push({ x, y, text, life: 1.4, color: color || '#ffffff' });
}

function burst(g, x, y, color, count, power) {
  // Particles live in the sim as floats with a velocity; the renderer
  // draws them as fading sparks. Kept tiny: reuse floats with no text.
  for (let i = 0; i < count; i++) {
    const a = g.rng() * Math.PI * 2;
    const sp = (0.3 + g.rng() * 0.7) * power;
    g.floats.push({
      x, y, text: '',
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 0.4 + g.rng() * 0.4, color, spark: true,
    });
  }
}

function recomputeScore(g) {
  g.score = Math.floor(
    g.credits + g.ore * TUNE.orePrice + g.data * TUNE.dataPrice + g.discovered * TUNE.scanScore,
  );
}

function missionProgress(g, m) {
  if (m.id === 0) return g.discovered;
  if (m.id === 1) return g.oreMined;
  return g.signalFound ? 1 : 0;
}

function missionTarget(m) {
  return m.id === 0 ? 3 : m.id === 1 ? 50 : 1;
}

function checkMissions(g) {
  const m = g.missions[g.missionIndex];
  if (!m || m.done) return;
  if (missionProgress(g, m) >= missionTarget(m)) {
    m.done = true;
    g.credits += m.reward;
    log(g, `Mission complete: ${m.text} — +${m.reward} credits`, 'mission');
    addFloat(g, g.ship.x, g.ship.y - 50, `MISSION COMPLETE  +${m.reward} CR`, '#54ff9f');
    g.missionIndex = Math.min(g.missionIndex + 1, g.missions.length - 1);
    if (g.missionIndex === g.missions.length - 1 && g.missions[g.missionIndex].done) {
      log(g, 'All missions complete — keep exploring, Prospector!', 'mission');
    }
    recomputeScore(g);
  }
}

function startGame(g) {
  const fresh = createGame(Math.floor(g.rng() * 2147483647));
  for (const key of Object.keys(fresh)) g[key] = fresh[key];
  g.state = 'playing';
  log(g, 'Starlight Prospect — survey the sector, mine ore, find the signal.', 'info');
  log(g, 'Home station at sector centre. Dock with F to refuel and sell.', 'info');
  g.beacon = 'Survey 3 planets to start your contract.';
}

function nearestPlanet(g, maxDist) {
  let best = null;
  let bestD = maxDist;
  for (const p of g.planets) {
    const d = dist(g.ship.x, g.ship.y, p.x, p.y) - p.r;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function scanRange(g) {
  return TUNE.scanRange * (1 + 0.6 * g.upgrades.scanner);
}

function scanPlanet(g) {
  const p = nearestPlanet(g, scanRange(g));
  if (!p) return false;
  if (p.scanned) return false; // already surveyed: E again lands instead
  p.scanned = true;
  g.discovered += 1;
  g.data += TUNE.scanData;
  g.scanFlash = 1.2;
  burst(g, p.x, p.y, '#7dd3fc', 18, 160);
  addFloat(g, p.x, p.y - p.r - 20, `SURVEYED  +${TUNE.scanData} DATA`, '#7dd3fc');
  log(g, `Surveyed ${p.name} — ${p.kind} world, rich in ore. +${TUNE.scanData} data.`, 'scan');
  if (p.signal) {
    g.signalFound = true;
    log(g, `ALIEN SIGNAL found on ${p.name}! A repeating pattern — not natural.`, 'event');
    addFloat(g, p.x, p.y - p.r - 44, 'ALIEN SIGNAL!', '#ff8fa3');
  }
  recomputeScore(g);
  checkMissions(g);
  return true;
}

function landPlanet(g) {
  const p = nearestPlanet(g, TUNE.landRange);
  if (!p) return false;
  g.landedOn = p.id;
  g.ship.vx = 0;
  g.ship.vy = 0;
  // Park the ship on the planet's edge, facing it.
  const a = Math.atan2(g.ship.y - p.y, g.ship.x - p.x);
  g.ship.x = p.x + Math.cos(a) * (p.r + 14);
  g.ship.y = p.y + Math.sin(a) * (p.r + 14);
  if (!p.landed) {
    p.landed = true;
    g.landedCount += 1;
    log(g, `Landed on ${p.name}. Hold E to drill ore.`, 'info');
  }
  return true;
}

function takeOff(g) {
  if (g.landedOn < 0) return;
  const p = g.planets[g.landedOn];
  const a = Math.atan2(g.ship.y - p.y, g.ship.x - p.x);
  g.ship.vx = Math.cos(a) * 60;
  g.ship.vy = Math.sin(a) * 60;
  g.landedOn = -1;
  g.mining = false;
  log(g, `Lifted off from ${p.name}.`, 'info');
}

function buyUpgrade(g, key) {
  const costs = {
    engine: [40, 80, 140],
    tank: [30, 60, 110],
    scanner: [25, 50, 0],
    drill: [35, 70, 0],
  };
  const names = {
    engine: 'Engine',
    tank: 'Fuel Tank',
    scanner: 'Scanner',
    drill: 'Drill',
  };
  const max = { engine: 3, tank: 3, scanner: 2, drill: 2 };
  const level = g.upgrades[key];
  if (level >= max[key]) return ` ${names[key]} already maxed.`;
  const cost = costs[key][level];
  if (g.credits < cost) return ` Not enough credits for ${names[key]} Mk${level + 1} (${cost} CR).`;
  g.credits -= cost;
  g.upgrades[key] += 1;
  if (key === 'tank') {
    g.fuelMax += 50;
    g.fuel = Math.min(g.fuel, g.fuelMax);
  }
  log(g, `${names[key]} upgraded to Mk${level + 1} — ${cost} credits.`, 'mission');
  recomputeScore(g);
  return ` ${names[key]} Mk${level + 1} installed.`;
}

function dock(g) {
  if (dist(g.ship.x, g.ship.y, STATION.x, STATION.y) > 220) return false;
  g.prevState = 'playing';
  g.state = 'docked';
  g.dockMsg = 'Docked at Home Station.';
  log(g, 'Docked at Home Station.', 'info');
  return true;
}

function undock(g) {
  if (g.state !== 'docked') return;
  g.state = 'playing';
  g.ship.x = STATION.x + 140;
  g.ship.y = STATION.y + 40;
  g.ship.vx = 40;
  g.ship.vy = 0;
  g.dockMsg = '';
}

function refuel(g) {
  const need = Math.ceil(g.fuelMax - g.fuel);
  if (need <= 0) return ' Tanks already full.';
  const buy = Math.min(need, Math.floor(g.credits / TUNE.fuelPrice) * 2);
  if (buy <= 0) return ' Not enough credits for fuel.';
  const cost = Math.ceil(buy / 2) * TUNE.fuelPrice;
  g.credits -= cost;
  g.fuel = Math.min(g.fuelMax, g.fuel + buy);
  log(g, `Refuelled +${buy} fuel for ${cost} credits.`, 'info');
  recomputeScore(g);
  return ` +${buy} fuel for ${cost} CR.`;
}

function sellOre(g) {
  if (g.ore <= 0) return ' No ore to sell.';
  const gain = Math.floor(g.ore) * TUNE.orePrice;
  log(g, `Sold ${Math.floor(g.ore)} ore for ${gain} credits.`, 'info');
  g.credits += gain;
  g.ore = 0;
  recomputeScore(g);
  return ` Sold ore for ${gain} CR.`;
}

function sellData(g) {
  if (g.data <= 0) return ' No data to sell.';
  const gain = g.data * TUNE.dataPrice;
  log(g, `Sold ${g.data} survey data for ${gain} credits.`, 'info');
  g.credits += gain;
  g.data = 0;
  recomputeScore(g);
  return ` Sold data for ${gain} CR.`;
}

function spawnStorm(g) {
  g.storm = 8;
  const s = g.ship;
  for (let i = 0; i < TUNE.stormAsteroids; i++) {
    const a = g.rng() * Math.PI * 2;
    const d = 500 + g.rng() * 300;
    g.asteroids.push({
      x: s.x + Math.cos(a) * d,
      y: s.y + Math.sin(a) * d,
      vx: (g.rng() - 0.5) * 120,
      vy: (g.rng() - 0.5) * 120,
      r: 8 + g.rng() * 14,
    });
  }
  log(g, 'ASTEROID STORM — debris inbound! Dodge or take cover.', 'event');
}

function randomEvent(g) {
  if (g.rng() < 0.55) {
    spawnStorm(g);
  } else if (!g.signalFound) {
    // A faint ping hints at the signal's direction.
    const p = g.planets[g.signalPlanetId];
    const dx = p.x - g.ship.x;
    const dy = p.y - g.ship.y;
    const dir = Math.abs(dx) > Math.abs(dy)
      ? (dx > 0 ? 'east' : 'west')
      : (dy > 0 ? 'south' : 'north');
    log(g, `Faint signal ping… something is out there to the ${dir}.`, 'event');
  } else {
    log(g, 'Solar flare — sensors flicker, but the ship holds steady.', 'event');
  }
}

// Debug/setup helper used by the screenshot scenes (and only there): put
// the ship somewhere through the sim's own state, then play normally.
function placeShip(g, x, y) {
  g.ship.x = clamp(x, 60, WORLD_W - 60);
  g.ship.y = clamp(y, 60, WORLD_H - 60);
  g.ship.vx = 0;
  g.ship.vy = 0;
  g.landedOn = -1;
  g.mining = false;
}

function stepGame(g, input, dt) {
  if (!(dt > 0)) dt = 1 / 60;
  if (dt > 0.05) dt = 0.05;
  g.time += dt;
  if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 26);
  if (g.scanFlash > 0) g.scanFlash -= dt;
  if (g.invuln > 0) g.invuln -= dt;
  for (const f of g.floats) {
    f.life -= dt;
    if (f.vx !== undefined) { f.x += f.vx * dt; f.y += f.vy * dt; }
  }
  g.floats = g.floats.filter((f) => f.life > 0);
  if (g.state !== 'playing') return g;

  const s = g.ship;
  const landed = g.landedOn >= 0;
  const engineMul = 1 + 0.25 * g.upgrades.engine;
  const maxSpeed = TUNE.maxSpeed * (1 + 0.15 * g.upgrades.engine);

  // --- mining (landed, holding E) ---
  if (landed && input.scan) {
    const p = g.planets[g.landedOn];
    if (p.ore > 0 && g.fuel > 0) {
      const rate = TUNE.mineRate * p.richness * (1 + g.upgrades.drill);
      const got = Math.min(rate * dt, p.ore);
      p.ore -= got;
      g.ore += got;
      g.oreMined += got;
      g.fuel = Math.max(0, g.fuel - TUNE.mineFuel * dt);
      g.mining = true;
      if (Math.floor(g.oreMined) % 10 === 0 && g.rng() < 0.05) {
        addFloat(g, s.x, s.y - 30, `+${Math.floor(g.ore)} ORE`, '#ffd21f');
      }
      recomputeScore(g);
      checkMissions(g);
    } else {
      g.mining = false;
      if (p.ore <= 0) log(g, `${p.name} is mined out — find another world.`, 'info');
    }
  } else {
    g.mining = false;
  }

  // --- thrust ---
  const tx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const ty = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  const thrusting = (tx !== 0 || ty !== 0) && g.fuel > 0 && !landed;
  if (thrusting) {
    const len = Math.hypot(tx, ty) || 1;
    s.vx += (tx / len) * TUNE.thrust * engineMul * dt;
    s.vy += (ty / len) * TUNE.thrust * engineMul * dt;
    g.fuel = Math.max(0, g.fuel - TUNE.fuelDrain * dt);
    s.angle = Math.atan2(ty, tx);
    s.thrusting = true;
  } else {
    s.thrusting = false;
  }
  const sp = Math.hypot(s.vx, s.vy);
  if (sp > maxSpeed) {
    s.vx *= maxSpeed / sp;
    s.vy *= maxSpeed / sp;
  }
  s.vx *= Math.max(0, 1 - TUNE.drag * dt);
  s.vy *= Math.max(0, 1 - TUNE.drag * dt);
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.x = clamp(s.x, 40, WORLD_W - 40);
  s.y = clamp(s.y, 40, WORLD_H - 40);
  if (s.x === 40 || s.x === WORLD_W - 40) s.vx = 0;
  if (s.y === 40 || s.y === WORLD_H - 40) s.vy = 0;

  // --- asteroids ---
  for (const a of g.asteroids) {
    a.x += a.vx * dt;
    a.y += a.vy * dt;
    if (g.invuln <= 0 && dist(a.x, a.y, s.x, s.y) < a.r + 12) {
      g.fuel = Math.max(0, g.fuel - TUNE.asteroidFuelLoss);
      g.invuln = 1.2;
      g.shake = 12;
      s.vx += (s.x - a.x) * 2;
      s.vy += (s.y - a.y) * 2;
      burst(g, s.x, s.y, '#ff8fa3', 12, 180);
      log(g, `Asteroid hit! −${TUNE.asteroidFuelLoss} fuel.`, 'event');
      a.x += 400; // knock the rock away
    }
  }
  g.asteroids = g.asteroids.filter((a) =>
    a.x > s.x - 1400 && a.x < s.x + 1400 && a.y > s.y - 1400 && a.y < s.y + 1400);
  if (g.storm > 0) {
    g.storm -= dt;
    if (g.rng() < dt * 1.2) {
      const a = g.rng() * Math.PI * 2;
      g.asteroids.push({
        x: s.x + Math.cos(a) * 700,
        y: s.y + Math.sin(a) * 700,
        vx: (g.rng() - 0.5) * 140,
        vy: (g.rng() - 0.5) * 140,
        r: 8 + g.rng() * 12,
      });
    }
  }

  // --- random events ---
  g.eventT -= dt;
  if (g.eventT <= 0) {
    g.eventT = TUNE.stormEvery + g.rng() * 14;
    randomEvent(g);
  }

  // --- stranded check ---
  const stationD = dist(s.x, s.y, STATION.x, STATION.y);
  if (g.fuel <= 0 && stationD > 350) {
    g.state = 'over';
    g.overReason = 'stranded';
    log(g, 'Out of fuel, adrift in the dark. The Prospector is stranded.', 'event');
  }
  return g;
}

function describeGame(g) {
  return {
    state: g.state,
    score: g.score,
    fuel: Math.floor(g.fuel),
    fuelMax: g.fuelMax,
    ore: Math.floor(g.ore),
    oreMined: Math.floor(g.oreMined),
    data: g.data,
    credits: g.credits,
    discovered: g.discovered,
    landedCount: g.landedCount,
    missionIndex: g.missionIndex,
    missionsDone: g.missions.filter((m) => m.done).length,
    signalFound: g.signalFound,
    overReason: g.overReason,
    logLines: g.log.length,
    planets: g.planets.length,
  };
}

// Classic-script build: the shell and renderer read the same names off
// globalThis, and Node's self-test loads this file for its side effect.
globalThis.StarlightSim = {
  createGame, stepGame, startGame, scanPlanet, landPlanet, takeOff,
  buyUpgrade, dock, undock, refuel, sellOre, sellData, placeShip,
  describeGame, missionProgress, missionTarget, nearestPlanet, checkMissions, scanRange,
  makeRng, W, H, WORLD_W, WORLD_H, STATION, TUNE,
};
