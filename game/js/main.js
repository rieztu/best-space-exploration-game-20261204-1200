// Starlight Prospect — browser shell: input, animation loop, HUD and
// screens. The sim (sim.js) owns the game state; this file only reads it
// and feeds it key input. No network requests: static files only.
//
// Query helpers (handy for screenshots and testing, no network involved):
//   ?seed=123     fixed world seed so a shot can be reproduced
//   ?shot=title | galaxy | orbit | mining | log
//                 set up a scene through the sim's own functions
//                 (startGame, scanPlanet, landPlanet, buyUpgrade…)

(() => {
  const S = globalThis.StarlightSim;
  const R = globalThis.StarlightRender;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const params = new URLSearchParams(location.search);
  const seedParam = params.get('seed');
  const seed = seedParam === null ? 1 : (Number(seedParam) || 1);
  const shot = params.get('shot');

  const game = S.createGame(seed);

  const input = { left: false, right: false, up: false, down: false, scan: false };
  let scanPressed = false; // edge-triggered: one scan per E press
  let paused = false;

  const $ = (id) => document.getElementById(id);
  const els = {
    hud: $('hud'), hudFuel: $('hud-fuel'), hudFuelFill: $('hud-fuel-fill'),
    hudOre: $('hud-ore'), hudData: $('hud-data'), hudCredits: $('hud-credits'),
    hudScore: $('hud-score'), hudMission: $('hud-mission'),
    hudContext: $('hud-context'), logList: $('log-list'),
    title: $('screen-title'), pause: $('screen-pause'), over: $('screen-over'),
    overTitle: $('over-title'), overStats: $('over-stats'),
    dock: $('screen-dock'), dockMsg: $('dock-msg'),
    upgrades: $('screen-upgrades'), upgradesList: $('upgrades-list'),
    btnStart: $('btn-start'), btnResume: $('btn-resume'), btnAgain: $('btn-again'),
    btnUndock: $('btn-undock'), btnCloseUpgrades: $('btn-close-upgrades'),
  };

  function show(el, on) { el.classList.toggle('hidden', !on); }

  function syncScreens() {
    const st = game.state;
    show(els.title, st === 'title');
    show(els.pause, st === 'paused');
    show(els.over, st === 'over');
    show(els.dock, st === 'docked');
    show(els.upgrades, st === 'upgrades');
    show(els.hud, st !== 'title');
    if (st === 'over') {
      els.overTitle.textContent = game.overReason === 'stranded'
        ? 'STRANDED!' : 'EXPEDITION OVER';
      const d = S.describeGame(game);
      els.overStats.innerHTML = [
        ['SCORE', d.score], ['CREDITS', d.credits],
        ['PLANETS SURVEYED', `${d.discovered} / ${d.planets}`],
        ['ORE MINED', d.oreMined], ['MISSIONS DONE', `${d.missionsDone} / 3`],
        ['ALIEN SIGNAL', d.signalFound ? 'FOUND' : 'NOT FOUND'],
      ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    }
    if (st === 'docked') {
      els.dockMsg.textContent = game.dockMsg
        + ` Fuel ${Math.floor(game.fuel)}/${game.fuelMax} · Ore ${Math.floor(game.ore)} · Data ${game.data} · Credits ${game.credits}`;
    }
    if (st === 'upgrades') renderUpgrades();
  }

  function renderUpgrades() {
    const defs = [
      ['engine', 'Engine', 'Thrust +25% per level', [40, 80, 140], 3],
      ['tank', 'Fuel Tank', 'Max fuel +50 per level', [30, 60, 110], 3],
      ['scanner', 'Scanner', 'Scan range +60% per level', [25, 50], 2],
      ['drill', 'Drill', 'Mining rate +100% per level', [35, 70], 2],
    ];
    els.upgradesList.innerHTML = defs.map(([key, name, desc, costs, max], i) => {
      const lvl = game.upgrades[key];
      const cost = lvl >= max ? 'MAX' : `${costs[lvl]} CR`;
      const afford = lvl < max && game.credits >= costs[lvl];
      return `<div class="upg${afford ? ' afford' : ''}"><span class="upg-key">${i + 1}</span>`
        + `<div class="upg-body"><b>${name} Mk${lvl}</b><span>${desc}</span></div>`
        + `<b class="upg-cost">${cost}</b></div>`;
    }).join('');
  }

  function drawHud() {
    const d = S.describeGame(game);
    els.hudFuel.textContent = `${Math.floor(game.fuel)} / ${game.fuelMax}`;
    els.hudFuelFill.style.width = `${Math.max(0, (game.fuel / game.fuelMax) * 100)}%`;
    els.hudFuelFill.classList.toggle('low', game.fuel < 25);
    els.hudOre.textContent = Math.floor(game.ore);
    els.hudData.textContent = game.data;
    els.hudCredits.textContent = game.credits;
    els.hudScore.textContent = d.score;
    const m = game.missions[game.missionIndex];
    const done = game.missions.every((x) => x.done);
    els.hudMission.textContent = done
      ? '✓ All missions complete — free exploration!'
      : `MISSION ${game.missionIndex + 1}/3: ${m.text} — ${S.missionProgress(game, m)}/${S.missionTarget(m)}`;
    // Context hint: what the nearest interesting thing offers.
    let hint = 'WASD / arrows to fly · E scan & mine · F dock · U upgrades';
    const p = S.nearestPlanet(game, 1e9);
    if (game.landedOn >= 0) {
      const lp = game.planets[game.landedOn];
      hint = game.mining
        ? `Drilling ${lp.name}… ore ${Math.floor(lp.ore)} left in the ground`
        : `Landed on ${lp.name} — hold E to drill · thrust to lift off`;
    } else if (p) {
      const dd = Math.hypot(p.x - game.ship.x, p.y - game.ship.y) - p.r;
      const stationD = Math.hypot(S.STATION.x - game.ship.x, S.STATION.y - game.ship.y);
      if (stationD < 220) hint = 'Near Home Station — press F to dock, refuel & sell';
      else if (dd < S.TUNE.landRange) hint = p.scanned
        ? `${p.name} surveyed — press E to land & mine`
        : `${p.name} in range — press E to scan, then land & mine`;
      else if (dd < S.scanRange(game)) hint = p.scanned
        ? `${p.name} surveyed — fly closer, press E to land & mine`
        : `${p.name} in scan range — press E to survey`;
    }
    els.hudContext.textContent = hint;

    // Discovery log, newest first.
    const lines = game.log.slice(0, 7).map((e) =>
      `<div class="log-line ${e.kind}"><span class="log-t">T+${e.t}s</span> ${e.text}</div>`).join('');
    els.logList.innerHTML = lines || '<div class="log-line">No discoveries yet — fly to a planet.</div>';
  }

  function beginGame() {
    S.startGame(game);
    syncScreens();
  }

  function togglePause() {
    if (game.state === 'playing') { game.state = 'paused'; syncScreens(); }
    else if (game.state === 'paused') { game.state = 'playing'; syncScreens(); }
  }

  function toggleUpgrades() {
    if (game.state === 'playing') { game.prevState = 'playing'; game.state = 'upgrades'; syncScreens(); }
    else if (game.state === 'upgrades') { game.state = 'playing'; syncScreens(); }
  }

  function onKeyDown(e) {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (k === 'arrowleft' || k === 'a') input.left = true;
    if (k === 'arrowright' || k === 'd') input.right = true;
    if (k === 'arrowup' || k === 'w') input.up = true;
    if (k === 'arrowdown' || k === 's') input.down = true;
    if (k === 'e') { input.scan = true; scanPressed = true; }
    if (k === 'p' || k === 'escape') {
      if (game.state === 'docked') S.undock(game);
      else if (game.state === 'upgrades') toggleUpgrades();
      else togglePause();
      syncScreens();
    }
    if (k === 'u' && (game.state === 'playing' || game.state === 'upgrades')) toggleUpgrades();
    if (k === 'f' && game.state === 'playing') { S.dock(game); syncScreens(); }
    if (k === 'f' && game.state === 'docked') { S.undock(game); syncScreens(); }
    if (k === 'r' && (game.state === 'over' || game.state === 'title')) beginGame();
    if (k === 'r' && game.state === 'playing') beginGame();
    if (game.state === 'docked') {
      if (k === '1') { game.dockMsg = S.refuel(game); }
      if (k === '2') { game.dockMsg = S.sellOre(game); }
      if (k === '3') { game.dockMsg = S.sellData(game); }
      syncScreens();
    }
    if (game.state === 'upgrades') {
      const keys = ['engine', 'tank', 'scanner', 'drill'];
      const idx = ['1', '2', '3', '4'].indexOf(k);
      if (idx >= 0) { S.buyUpgrade(game, keys[idx]); syncScreens(); }
    }
    if (k === 'enter' && game.state === 'title') beginGame();
  }

  function onKeyUp(e) {
    const k = e.key.toLowerCase();
    if (k === 'arrowleft' || k === 'a') input.left = false;
    if (k === 'arrowright' || k === 'd') input.right = false;
    if (k === 'arrowup' || k === 'w') input.up = false;
    if (k === 'arrowdown' || k === 's') input.down = false;
    if (k === 'e') input.scan = false;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  els.btnStart.addEventListener('click', beginGame);
  els.btnResume.addEventListener('click', togglePause);
  els.btnAgain.addEventListener('click', beginGame);
  els.btnUndock.addEventListener('click', () => { S.undock(game); syncScreens(); });
  els.btnCloseUpgrades.addEventListener('click', toggleUpgrades);

  // Mouse: click a planet to steer toward it is too fiddly; instead a
  // click on the canvas scans/lands when in range, same as E.
  canvas.addEventListener('click', () => {
    if (game.state !== 'playing') return;
    scanPressed = true;
    input.scan = true;
    setTimeout(() => { input.scan = false; }, 120);
  });

  let last = performance.now();
  let lastState = game.state;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 1 / 60);
    last = now;

    // Edge-triggered actions, once per key press.
    if (scanPressed && game.state === 'playing') {
      scanPressed = false;
      const landed = game.landedOn >= 0;
      if (landed) {
        // E while landed starts mining (held) — handled by input.scan.
      } else if (!S.scanPlanet(game)) {
        S.landPlanet(game);
      }
    } else {
      scanPressed = false;
    }

    if (game.state === 'playing') {
      // Take off with any thrust key while landed and not mining.
      if (game.landedOn >= 0 && !input.scan
        && (input.up || input.down || input.left || input.right)) {
        S.takeOff(game);
      }
      S.stepGame(game, input, dt);
    }
    if (game.state !== lastState) { lastState = game.state; syncScreens(); }
    drawHud();
    ctx.save();
    if (game.shake > 0) ctx.translate((Math.random() - 0.5) * game.shake, (Math.random() - 0.5) * game.shake);
    R.drawWorld(ctx, game);
    ctx.restore();
    if (game.state === 'title' || game.state === 'paused' || game.state === 'over'
      || game.state === 'docked' || game.state === 'upgrades') {
      ctx.fillStyle = 'rgba(4,6,18,0.5)';
      ctx.fillRect(0, 0, S.W, S.H);
    }
    requestAnimationFrame(frame);
  }

  // Debug hook for automated play-tests: read the game state from the page.
  window.__starlightState = () => S.describeGame(game);
  window.__starlightGame = game;

  // ---- screenshot scenes: set up through the sim's own functions ----
  function setupShot(name) {
    beginGame();
    if (name === 'title') {
      game.state = 'title';
      return;
    }
    if (name === 'galaxy') {
      // Mid-flight between the two closest worlds, both surveyed: the
      // ship sits offset from the pair's midpoint so the pair's screen
      // centre is (360, 330) — both planets in the clean zone, clear of
      // the HUD and the log panel. Ore and credits banked, log full.
      // (Seed 8's closest pair fits the frame; other seeds' pairs are
      // too wide, so the driver uses ?seed=8 for this scene.)
      let bestA = game.planets[0];
      let bestB = game.planets[1];
      let bestD = Infinity;
      for (let i = 0; i < game.planets.length; i++) {
        for (let j = i + 1; j < game.planets.length; j++) {
          const d = Math.hypot(game.planets[i].x - game.planets[j].x, game.planets[i].y - game.planets[j].y);
          if (d < bestD) { bestD = d; bestA = game.planets[i]; bestB = game.planets[j]; }
        }
      }
      S.placeShip(game, bestA.x + bestA.r + 120, bestA.y);
      S.scanPlanet(game);
      S.placeShip(game, bestB.x + bestB.r + 120, bestB.y);
      S.scanPlanet(game);
      // Offset from the midpoint so the pair's screen centre is (380, 380).
      S.placeShip(game, (bestA.x + bestB.x) / 2 + 100, (bestA.y + bestB.y) / 2 - 80);
      game.ship.vx = 0; game.ship.vy = 0;
      game.ship.angle = Math.atan2(bestB.y - bestA.y, bestB.x - bestA.x);
      game.ore = 18; game.oreMined = 18; game.credits = 86;
      // Keep the frame clean: no off-screen hint chips in this shot.
      game.hideHints = true;
      return;
    }
    if (name === 'orbit') {
      // Parked in scan range of a fresh planet, mid-survey flash.
      const p = game.planets[2];
      S.placeShip(game, p.x + p.r + 130, p.y - 40);
      game.ship.vx = -30; game.ship.vy = 10;
      S.scanPlanet(game);
      game.scanFlash = 0.9;
      game.credits = 41; game.data = 6;
      return;
    }
    if (name === 'mining') {
      // Landed and drilling: ore flowing, mission 1 nearly done.
      const p = game.planets[3];
      S.placeShip(game, p.x + p.r + 20, p.y);
      S.scanPlanet(game);
      S.landPlanet(game);
      game.oreMined = 47; game.ore = 47; game.credits = 25; game.data = 6;
      for (let i = 0; i < 240; i++) {
        S.stepGame(game, { left: false, right: false, up: false, down: false, scan: true }, 1 / 60);
      }
      game.mining = true;
      return;
    }
    if (name === 'log') {
      // Upgrades screen over a busy expedition: missions done, log full.
      const p0 = game.planets[0];
      const p1 = game.planets[1];
      const p2 = game.planets[2];
      S.placeShip(game, p0.x + p0.r + 120, p0.y); S.scanPlanet(game);
      S.placeShip(game, p1.x + p1.r + 120, p1.y); S.scanPlanet(game);
      S.placeShip(game, p2.x + p2.r + 120, p2.y); S.scanPlanet(game);
      game.oreMined = 50; game.ore = 34; game.data = 18; game.credits = 212;
      // Mission 1 (mine 50 ore) completes through the sim's own check.
      S.checkMissions(game);
      S.buyUpgrade(game, 'engine');
      S.buyUpgrade(game, 'tank');
      S.buyUpgrade(game, 'scanner');
      game.state = 'upgrades';
      return;
    }
  }

  if (shot) {
    setupShot(shot);
    syncScreens();
    drawHud();
  }
  syncScreens();
  requestAnimationFrame(frame);
})();
