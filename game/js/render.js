// Starlight Prospect — canvas renderer. Reads game state only; the sim
// owns every number. Camera follows the ship; the world is drawn in
// world coordinates translated by the camera offset.

(() => {
const S = globalThis.StarlightSim;
const W = S.W;
const H = S.H;

function drawBackground(ctx, g, camX, camY, time) {
  // Deep space gradient.
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#050914');
  grad.addColorStop(0.55, '#0a1030');
  grad.addColorStop(1, '#12082b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Nebula blobs, fixed in world space, drawn faintly.
  ctx.save();
  ctx.globalAlpha = 0.06;
  const nebulae = [
    { x: 900, y: 700, r: 340, c: '#7c3aed' },
    { x: 2900, y: 2100, r: 420, c: '#0ea5e9' },
    { x: 3600, y: 600, r: 300, c: '#db2777' },
    { x: 1500, y: 2600, r: 360, c: '#059669' },
  ];
  for (const n of nebulae) {
    const sx = n.x - camX;
    const sy = n.y - camY;
    if (sx < -n.r || sx > W + n.r || sy < -n.r || sy > H + n.r) continue;
    const rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, n.r);
    rg.addColorStop(0, n.c);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(sx, sy, n.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Stars, two parallax layers.
  for (const st of g.stars) {
    const depth = st.layer === 0 ? 0.35 : 0.7;
    const sx = (st.x * depth - camX * depth) % W;
    const sy = (st.y * depth - camY * depth) % H;
    const px = sx < 0 ? sx + W : sx;
    const py = sy < 0 ? sy + H : sy;
    const tw = 0.55 + 0.45 * Math.sin(time * 1.6 + st.tw);
    ctx.globalAlpha = tw * (st.layer === 0 ? 0.5 : 0.95);
    ctx.fillStyle = '#dbeafe';
    ctx.fillRect(px, py, st.s, st.s);
  }
  ctx.globalAlpha = 1;
}

function drawStation(ctx, g, camX, camY) {
  const sx = S.STATION.x - camX;
  const sy = S.STATION.y - camY;
  if (sx < -120 || sx > W + 120 || sy < -120 || sy > H + 120) return;
  // Docking ring.
  ctx.save();
  ctx.translate(sx, sy);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.arc(0, 0, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // Hub and spokes.
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.arc(0, 0, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 5;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 18, Math.sin(a) * 18);
    ctx.lineTo(Math.cos(a) * 56, Math.sin(a) * 56);
    ctx.stroke();
  }
  // Blinking beacon.
  const blink = (Math.sin(g.time * 4) + 1) / 2;
  ctx.fillStyle = `rgba(84,255,159,${0.4 + 0.6 * blink})`;
  ctx.beginPath();
  ctx.arc(0, -26, 4, 0, Math.PI * 2);
  ctx.fill();
  // Label.
  ctx.fillStyle = '#bae6fd';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('HOME STATION — dock with F', 0, 84);
  ctx.restore();
}

function drawPlanet(ctx, g, p, camX, camY) {
  const sx = p.x - camX;
  const sy = p.y - camY;
  if (sx < -p.r - 140 || sx > W + p.r + 140 || sy < -p.r - 140 || sy > H + p.r + 140) return;
  ctx.save();
  ctx.translate(sx, sy);
  // Atmosphere glow.
  const glow = ctx.createRadialGradient(0, 0, p.r * 0.7, 0, 0, p.r * 1.5);
  glow.addColorStop(0, p.color + '44');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, p.r * 1.5, 0, Math.PI * 2);
  ctx.fill();
  // Body with a light-side shade.
  const shade = ctx.createRadialGradient(-p.r * 0.35, -p.r * 0.35, p.r * 0.1, 0, 0, p.r);
  shade.addColorStop(0, '#ffffff33');
  shade.addColorStop(0.55, p.color);
  shade.addColorStop(1, '#00000088');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(0, 0, p.r, 0, Math.PI * 2);
  ctx.fill();
  // Craters / surface marks, fixed per planet id.
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  const marks = [[-0.3, -0.2, 0.16], [0.25, 0.1, 0.12], [0.05, -0.4, 0.1], [-0.1, 0.35, 0.13]];
  for (const [mx, my, mr] of marks) {
    ctx.beginPath();
    ctx.arc(mx * p.r, my * p.r, mr * p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Ring for gas worlds.
  if (p.kind === 'Gas') {
    ctx.strokeStyle = p.color + 'aa';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(0, 0, p.r * 1.7, p.r * 0.45, -0.35, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Scanned marker.
  if (p.scanned) {
    ctx.strokeStyle = '#54ff9f';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, p.r + 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Signal shimmer on the alien-signal planet once found.
  if (p.signal && g.signalFound) {
    ctx.strokeStyle = `rgba(255,143,163,${0.5 + 0.5 * Math.sin(g.time * 5)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, p.r + 18, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Label.
  ctx.fillStyle = p.scanned ? '#a7f3d0' : '#e2e8f0';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(p.name, 0, -p.r - 14);
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillStyle = '#94a3b8';
  const status = p.scanned
    ? `${p.kind} · surveyed · ${Math.floor(p.ore)} ore`
    : `${p.kind} · unscanned`;
  ctx.fillText(status, 0, p.r + 20);
  ctx.restore();
}

function drawShip(ctx, g, camX, camY) {
  const s = g.ship;
  const sx = s.x - camX;
  const sy = s.y - camY;
  const landed = g.landedOn >= 0;
  ctx.save();
  ctx.translate(sx, sy);
  // Mining beam while drilling.
  if (g.mining) {
    const p = g.planets[g.landedOn];
    const a = Math.atan2(p.y - s.y, p.x - s.x);
    ctx.save();
    ctx.rotate(a);
    ctx.fillStyle = 'rgba(255,210,31,0.35)';
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.lineTo(p.r + 16, -8);
    ctx.lineTo(p.r + 16, 8);
    ctx.lineTo(0, 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // Ore sparks at the drill point.
    ctx.fillStyle = '#ffd21f';
    for (let i = 0; i < 4; i++) {
      const jx = Math.cos(a) * (p.r + 6) + (Math.sin(g.time * 23 + i * 2) * 6);
      const jy = Math.sin(a) * (p.r + 6) + (Math.cos(g.time * 19 + i * 3) * 6);
      ctx.fillRect(jx - 2, jy - 2, 4, 4);
    }
  }
  // Thruster flame.
  if (s.thrusting && !landed) {
    const fl = 16 + Math.sin(g.time * 40) * 6;
    ctx.save();
    ctx.rotate(s.angle);
    const fg = ctx.createLinearGradient(-10, 0, -10 - fl, 0);
    fg.addColorStop(0, '#fde68a');
    fg.addColorStop(0.5, '#fb923c');
    fg.addColorStop(1, 'rgba(239,68,68,0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-10, -6);
    ctx.lineTo(-10 - fl, 0);
    ctx.lineTo(-10, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // Hull: a little survey ship, nose points along velocity / facing.
  const face = landed
    ? Math.atan2(g.planets[g.landedOn].y - s.y, g.planets[g.landedOn].x - s.x) + Math.PI
    : (Math.hypot(s.vx, s.vy) > 20 ? Math.atan2(s.vy, s.vx) : s.angle);
  ctx.rotate(face);
  if (g.invuln > 0 && Math.floor(g.time * 12) % 2 === 0) ctx.globalAlpha = 0.4;
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(-12, -11);
  ctx.lineTo(-7, 0);
  ctx.lineTo(-12, 11);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#22d3ee';
  ctx.beginPath();
  ctx.arc(4, 0, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f97316';
  ctx.fillRect(-12, -3, 4, 6);
  ctx.restore();

  // Scan ring expanding from the ship after a scan.
  if (g.scanFlash > 0) {
    ctx.save();
    ctx.globalAlpha = g.scanFlash;
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sx, sy, (1.2 - g.scanFlash) * 320 + 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawAsteroids(ctx, g, camX, camY) {
  for (const a of g.asteroids) {
    const sx = a.x - camX;
    const sy = a.y - camY;
    if (sx < -40 || sx > W + 40 || sy < -40 || sy > H + 40) continue;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = '#78716c';
    ctx.beginPath();
    ctx.arc(0, 0, a.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#57534e';
    ctx.beginPath();
    ctx.arc(-a.r * 0.3, -a.r * 0.2, a.r * 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#a8a29e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, a.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (g.storm > 0) {
    ctx.fillStyle = '#ff8fa3';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`⚠ ASTEROID STORM — ${Math.ceil(g.storm)}s`, W / 2, 34);
  }
}

function drawFloats(ctx, g, camX, camY) {
  ctx.textAlign = 'center';
  for (const f of g.floats) {
    const sx = f.x - camX;
    const sy = f.y - camY;
    if (sx < -80 || sx > W + 80 || sy < -40 || sy > H + 40) continue;
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life));
    if (f.spark) {
      ctx.fillStyle = f.color;
      ctx.fillRect(sx - 2, sy - 2, 4, 4);
    } else if (f.text) {
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, sx, sy);
    }
  }
  ctx.globalAlpha = 1;
}

function drawWorld(ctx, g) {
  const s = g.ship;
  const camX = Math.max(0, Math.min(S.WORLD_W - W, s.x - W / 2));
  const camY = Math.max(0, Math.min(S.WORLD_H - H, s.y - H / 2));
  ctx.save();
  if (g.shake > 0) {
    ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake);
  }
  drawBackground(ctx, g, camX, camY, g.time);
  drawStation(ctx, g, camX, camY);
  for (const p of g.planets) drawPlanet(ctx, g, p, camX, camY);
  drawAsteroids(ctx, g, camX, camY);
  drawShip(ctx, g, camX, camY);
  drawFloats(ctx, g, camX, camY);
  ctx.restore();

  // Off-screen hints: arrows toward the nearest unscanned planet and the station.
  // (Skipped in the galaxy screenshot scene, where they would clutter the frame.)
  if (!g.hideHints) {
  ctx.save();
  ctx.textAlign = 'center';
  const hints = [];
  let nearest = null;
  let nearestD = Infinity;
  for (const p of g.planets) {
    if (p.scanned) continue;
    const d = Math.hypot(p.x - s.x, p.y - s.y);
    if (d < nearestD) { nearestD = d; nearest = p; }
  }
  if (nearest && nearestD > 500) {
    hints.push({ label: `◈ ${nearest.name} ${Math.floor(nearestD)}m`, target: nearest });
  }
  const stationD = Math.hypot(S.STATION.x - s.x, S.STATION.y - s.y);
  if (stationD > 600) {
    hints.push({ label: `⌂ Station ${Math.floor(stationD)}m`, target: S.STATION });
  }
  ctx.font = 'bold 12px system-ui, sans-serif';
  hints.forEach((h, i) => {
    const a = Math.atan2(h.target.y - s.y, h.target.x - s.x);
    const ex = W / 2 + Math.cos(a) * 300;
    const ey = H / 2 + Math.sin(a) * 210;
    const cx = Math.max(70, Math.min(W - 70, ex));
    let cy = Math.max(46, Math.min(H - 24, ey));
    // Keep hints out from under the discovery log panel (top right).
    if (cx > 620 && cy < 300) cy = 310;
    ctx.fillStyle = 'rgba(4,8,20,0.7)';
    const tw = ctx.measureText(h.label).width + 16;
    ctx.fillRect(cx - tw / 2, cy - 13 + i * 0, tw, 20);
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(h.label, cx, cy + 2);
  });
  ctx.restore();
  }
}

globalThis.StarlightRender = { drawWorld, W, H };
})();
