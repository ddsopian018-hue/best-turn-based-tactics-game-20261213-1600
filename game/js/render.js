// render.js — every pixel v3: 3 campaign maps, thirteen terrains, weather
// overlay, threat wash, link lines, telegraphs, status badges, campaign
// tracker + relic draft screen, forecast + blast preview, banners,
// campaign victory screen. One job: draw state.

import { BOARD_H, BOARD_W, BOARD_X, BOARD_Y, COLS, MAPS, ROWS, TILE, attackRing, currentMap, gateTile, ringAround, terrainAt, terrainInfo, threatTiles } from './board.js';
import { RELIC_POOL, STATUS_META, WEATHERS, forecast, linkAlly, linkBonus, linkChip, weatherForRound } from './combat.js';
import { CAMPAIGN_RAIDERS, HERO_COUNT, MAP_RAIDERS, alive, turnOrder } from './units.js';
import { isMuted } from './audio.js';

export const UI = {
  panelX: 800, panelW: 460,
  abilityBtn: { x: 820, y: 512, w: 200, h: 46 },
  waitBtn: { x: 1032, y: 512, w: 208, h: 46 },
  endBtn: { x: 820, y: 568, w: 420, h: 52 },
  muteBtn: { x: 1196, y: 10, w: 64, h: 38 },
  restartBtn: { x: 1196, y: 54, w: 64, h: 38 },
  againBtn: { x: 490, y: 578, w: 300, h: 58 },
};
export const inRect = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
// Relic draft cards (shared geometry: main.js hit-tests these rects).
export const RELIC_CARDS = [0, 1, 2].map((i) => ({ x: 150 + i * 340, y: 300, w: 300, h: 260 }));

const FONT = '"Segoe UI", system-ui, sans-serif';
function text(ctx, s, x, y, size, color, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.fillText(s, x, y);
}
function outlinedText(ctx, s, x, y, size, color, align = 'center', weight = 800) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(8,14,22,0.9)';
  ctx.strokeText(s, x, y);
  ctx.fillStyle = color; ctx.fillText(s, x, y);
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function panel(ctx, x, y, w, h, fill = 'rgba(18,28,44,0.92)') {
  roundRect(ctx, x, y, w, h, 12); ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = 'rgba(148,184,220,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function button(ctx, r, label, opts = {}) {
  roundRect(ctx, r.x, r.y, r.w, r.h, 10);
  ctx.fillStyle = opts.disabled ? '#26344a' : opts.hot ? '#c2571b' : '#1d4e5f';
  ctx.fill();
  ctx.strokeStyle = opts.disabled ? '#3a4a63' : '#7fd4c1'; ctx.lineWidth = 1.5; ctx.stroke();
  text(ctx, label, r.x + r.w / 2, r.y + r.h / 2 + 1, opts.size || 19,
    opts.disabled ? '#7d8ea6' : '#ffffff', 'center', 800);
}
function hpBar(ctx, x, y, w, frac, h = 9) {
  ctx.fillStyle = 'rgba(8,14,22,0.85)'; roundRect(ctx, x - 2, y - 2, w + 4, h + 4, 4); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; roundRect(ctx, x, y, w, h, 3); ctx.fill();
  ctx.fillStyle = frac > 0.5 ? '#69f0ae' : frac > 0.25 ? '#ffd54f' : '#ff5252';
  if (frac > 0) { roundRect(ctx, x, y, Math.max(4, w * frac), h, 3); ctx.fill(); }
}

const TILE_FILL = {
  '.': '#3d5a3a', F: '#2c4a2e', '^': '#6b5a43', '~': '#1d5f7a', B: '#8a6a45',
  '#': '#4a4f57', S: '#7a4a1d', T: '#5d5a4a', M: '#33503e', L: '#3a2a28', w: '#2a6a7a',
  R: '#3a3a5e', G: '#5e3a1d',
};

function drawTerrainIcon(ctx, ch, cx, cy, now) {
  ctx.save(); ctx.translate(cx, cy);
  if (ch === 'F') { // pine trees
    for (const [ox, oy, s] of [[-14, 6, 1], [12, 10, 0.8], [0, -12, 0.9]]) {
      ctx.fillStyle = '#173d1e';
      ctx.beginPath(); ctx.moveTo(ox, oy - 18 * s); ctx.lineTo(ox - 11 * s, oy + 8 * s); ctx.lineTo(ox + 11 * s, oy + 8 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2e7d32';
      ctx.beginPath(); ctx.moveTo(ox, oy - 18 * s); ctx.lineTo(ox - 7 * s, oy + 2 * s); ctx.lineTo(ox + 7 * s, oy + 2 * s); ctx.closePath(); ctx.fill();
    }
  } else if (ch === '^') { // hill peak with height pips
    ctx.fillStyle = '#8d795c';
    ctx.beginPath(); ctx.moveTo(-24, 16); ctx.lineTo(0, -20); ctx.lineTo(24, 16); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8e0cc';
    ctx.beginPath(); ctx.moveTo(-8, -8); ctx.lineTo(0, -20); ctx.lineTo(8, -8); ctx.lineTo(0, -3); ctx.closePath(); ctx.fill();
  } else if (ch === '~' || ch === 'w') { // river waves / ford stones
    ctx.strokeStyle = 'rgba(174,226,255,0.75)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (const oy of [-14, 0, 14]) {
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) ctx.lineTo(-24 + i * 12, oy + (i % 2 ? -4 : 4));
      ctx.stroke();
    }
    if (ch === 'w') {
      ctx.fillStyle = '#9aa3ad';
      for (const [ox, oy, r] of [[-16, -8, 8], [2, 2, 10], [18, -6, 7], [-4, 14, 7]]) {
        ctx.beginPath(); ctx.ellipse(ox, oy, r, r * 0.62, 0, 0, 7); ctx.fill();
      }
      outlinedText(ctx, 'FORD', 0, 28, 10.5, '#b3e5fc');
    }
  } else if (ch === 'B') { // bridge planks
    ctx.fillStyle = '#a67c52'; ctx.fillRect(-34, -20, 68, 40);
    ctx.strokeStyle = '#6e4f2a'; ctx.lineWidth = 3;
    for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * 14, -20); ctx.lineTo(i * 14, 20); ctx.stroke(); }
    ctx.fillStyle = '#5d4125'; ctx.fillRect(-34, -24, 68, 6); ctx.fillRect(-34, 18, 68, 6);
  } else if (ch === '#') { // rock
    ctx.fillStyle = '#6b7280';
    ctx.beginPath(); ctx.moveTo(-22, 16); ctx.lineTo(-14, -12); ctx.lineTo(4, -20); ctx.lineTo(22, -4); ctx.lineTo(20, 16); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#9aa3ad';
    ctx.beginPath(); ctx.moveTo(-14, -12); ctx.lineTo(4, -20); ctx.lineTo(10, -4); ctx.lineTo(-4, 2); ctx.closePath(); ctx.fill();
  } else if (ch === 'T') { // fort: battlements + banner
    ctx.fillStyle = '#8d8570'; ctx.fillRect(-24, -6, 48, 26);
    ctx.fillStyle = '#a39a80';
    for (let i = 0; i < 4; i++) ctx.fillRect(-24 + i * 13, -16, 9, 12);
    ctx.fillStyle = '#4e4636'; ctx.fillRect(-6, 4, 12, 16);
    ctx.strokeStyle = '#4e4636'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(14, -16); ctx.lineTo(14, -32); ctx.stroke();
    ctx.fillStyle = '#c62828';
    ctx.beginPath(); ctx.moveTo(14, -32); ctx.lineTo(30, -27); ctx.lineTo(14, -22); ctx.closePath(); ctx.fill();
    outlinedText(ctx, 'FORT', 0, 30, 10.5, '#ffe0b2');
  } else if (ch === 'M') { // marsh: puddles + reeds
    ctx.fillStyle = 'rgba(90,160,170,0.55)';
    ctx.beginPath(); ctx.ellipse(-10, 8, 18, 8, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(14, -6, 13, 6, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#7cb342'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (const ox of [-18, -6, 8, 20]) {
      ctx.beginPath(); ctx.moveTo(ox, 16); ctx.quadraticCurveTo(ox + 3, 0, ox - 2, -14); ctx.stroke();
      ctx.fillStyle = '#a1887f'; ctx.beginPath(); ctx.ellipse(ox - 2, -16, 3.4, 6, 0, 0, 7); ctx.fill();
    }
    outlinedText(ctx, 'MARSH', 0, 30, 10.5, '#a5d6a7');
  } else if (ch === 'L') { // lava vent: glowing cracks
    const pulse = 0.75 + 0.25 * Math.sin(now / 300 + cx);
    ctx.fillStyle = '#241a18';
    ctx.beginPath(); ctx.moveTo(-26, 18); ctx.lineTo(-12, -10); ctx.lineTo(6, -18); ctx.lineTo(26, -2); ctx.lineTo(22, 18); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,${Math.floor(110 * pulse)},0,0.95)`; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-18, 12); ctx.lineTo(-4, 2); ctx.lineTo(6, 10); ctx.lineTo(18, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-6, -12); ctx.lineTo(0, -2); ctx.lineTo(-2, 8); ctx.stroke();
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
    g.addColorStop(0, `rgba(255,140,0,${0.4 * pulse})`); g.addColorStop(1, 'rgba(255,110,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 30, 0, 7); ctx.fill();
    outlinedText(ctx, '🌋 LAVA 4', 0, 30, 10.5, '#ffab91');
  } else if (ch === 'S') { // ember shrine
    ctx.fillStyle = '#5d4125'; ctx.fillRect(-20, 8, 40, 12);
    ctx.fillStyle = '#8a6a45'; ctx.fillRect(-14, -16, 7, 26); ctx.fillRect(7, -16, 7, 26); ctx.fillRect(-20, -24, 40, 8);
    const g = ctx.createRadialGradient(0, -2, 2, 0, -2, 16);
    g.addColorStop(0, '#fff3c4'); g.addColorStop(0.5, '#ffb300'); g.addColorStop(1, 'rgba(255,110,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -2, 16, 0, 7); ctx.fill();
    outlinedText(ctx, '🔥 SHRINE', 0, 30, 10.5, '#ffccbc');
  } else if (ch === 'R') { // rune circle: glowing ring + glyphs
    const pulse = 0.7 + 0.3 * Math.sin(now / 260 + cx);
    ctx.strokeStyle = `rgba(149,117,205,${pulse})`; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.ellipse(0, 4, 27, 19, 0, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(206,147,216,0.65)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 4, 18, 12, 0, 0, 7); ctx.stroke();
    text(ctx, '✨', 0, 2, 20, '#e1bee7', 'center', 900);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + now / 2400;
      ctx.fillStyle = '#ce93d8';
      ctx.beginPath(); ctx.arc(Math.cos(a) * 27, 4 + Math.sin(a) * 19, 2.6, 0, 7); ctx.fill();
    }
    outlinedText(ctx, 'RUNE +CD', 0, 30, 10.5, '#d1c4e9');
  } else if (ch === 'G') { // the Ember Gate: twin towers + ember doors
    ctx.fillStyle = '#6e5136'; ctx.fillRect(-30, -18, 16, 44); ctx.fillRect(14, -18, 16, 44);
    ctx.fillStyle = '#8a6a45';
    for (const ox of [-30, 14]) for (let i = 0; i < 2; i++) ctx.fillRect(ox + i * 9, -26, 7, 10);
    ctx.fillStyle = '#4e3421'; ctx.fillRect(-14, -8, 28, 34);
    ctx.strokeStyle = '#2d1d10'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, 26); ctx.stroke();
    const g = ctx.createRadialGradient(0, 8, 2, 0, 8, 18);
    g.addColorStop(0, 'rgba(255,183,77,0.95)'); g.addColorStop(1, 'rgba(255,110,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 8, 18, 0, 7); ctx.fill();
    text(ctx, '🔥', 0, 8, 17, '#fff', 'center', 900);
    outlinedText(ctx, '🚪 GATE', 0, 33, 10.5, '#ffccbc');
  }
  ctx.restore();
}

// Threat wash is recomputed only when the board actually changes.
let threatCache = { sig: '', tiles: new Map() };
function cachedThreat(state) {
  const sig = state.units.map((u) => `${u.x},${u.y},${u.hp > 0 ? 1 : 0},${u.status.freeze}`).join('|');
  if (sig !== threatCache.sig) threatCache = { sig, tiles: threatTiles(state.units) };
  return threatCache.tiles;
}

function drawWeatherOverlay(ctx, state, now) {
  const w = weatherForRound(state.round);
  ctx.save();
  ctx.beginPath(); ctx.rect(BOARD_X, BOARD_Y, BOARD_W, BOARD_H); ctx.clip();
  ctx.fillStyle = w.tint;
  ctx.fillRect(BOARD_X, BOARD_Y, BOARD_W, BOARD_H);
  if (w.id === 'rain') {
    ctx.strokeStyle = 'rgba(174,226,255,0.55)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const x = BOARD_X + ((i * 173 + now * 0.35) % (COLS * TILE));
      const y = BOARD_Y + ((i * 271 + now * 0.9) % (ROWS * TILE));
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 15); ctx.stroke();
    }
  } else if (w.id === 'storm') {
    for (let i = 0; i < 70; i++) {
      const x = BOARD_X + ((i * 197 + now * 0.12) % (COLS * TILE));
      const y = BOARD_Y + ROWS * TILE - ((i * 149 + now * 0.22) % (ROWS * TILE));
      ctx.fillStyle = i % 3 ? 'rgba(255,150,40,0.8)' : 'rgba(255,213,79,0.9)';
      ctx.beginPath(); ctx.arc(x, y, 2 + (i % 3), 0, 7); ctx.fill();
    }
  } else if (w.id === 'fog') {
    for (let i = 0; i < 14; i++) {
      const x = BOARD_X + ((i * 211 + now * 0.03) % (COLS * TILE + 160)) - 80;
      const y = BOARD_Y + ((i * 167) % (ROWS * TILE));
      const g = ctx.createRadialGradient(x, y, 4, x, y, 95);
      g.addColorStop(0, 'rgba(220,232,245,0.30)'); g.addColorStop(1, 'rgba(220,232,245,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(x, y, 110, 42, 0, 0, 7); ctx.fill();
    }
  }
  ctx.restore();
}

function drawBoard(ctx, state, now) {
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const px = BOARD_X + x * TILE, py = BOARD_Y + y * TILE, ch = terrainAt(x, y);
    ctx.fillStyle = TILE_FILL[ch];
    if (ch === '.' && (x + y) % 2) ctx.fillStyle = '#446544';
    ctx.fillRect(px, py, TILE, TILE);
    drawTerrainIcon(ctx, ch, px + TILE / 2, py + TILE / 2, now);
    ctx.strokeStyle = 'rgba(10,18,28,0.45)'; ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  }
  drawWeatherOverlay(ctx, state, now); // sky first, tactical overlays pop over it
  // Enemy threat wash (magenta): where raiders can strike next phase.
  if (state.showThreat && (state.phase === 'player' || state.phase === 'enemy')) {
    for (const t of cachedThreat(state).values()) {
      const px = BOARD_X + t.x * TILE, py = BOARD_Y + t.y * TILE;
      ctx.fillStyle = 'rgba(255,0,128,0.13)'; ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = 'rgba(255,64,160,0.55)'; ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 2.5, py + 2.5, TILE - 5, TILE - 5);
    }
  }
  const sel = state.units.find((u) => u.id === state.selectedId);
  if (sel && state.phase === 'player' && !sel.acted && state.mode === 'move') {
    for (const t of state.reach.values()) {
      const px = BOARD_X + t.x * TILE, py = BOARD_Y + t.y * TILE;
      ctx.fillStyle = 'rgba(66,165,245,0.52)'; ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
      ctx.fillStyle = 'rgba(220,242,255,0.9)';
      ctx.beginPath(); ctx.arc(px + TILE / 2, py + TILE / 2, 5, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,82,82,0.95)'; ctx.lineWidth = 3;
    for (const t of attackRing(sel)) {
      ctx.strokeRect(BOARD_X + t.x * TILE + 3, BOARD_Y + t.y * TILE + 3, TILE - 6, TILE - 6);
    }
  }
  if (sel && state.mode === 'ability') {
    const spec = state.abilitySpec;
    ctx.strokeStyle = 'rgba(206,147,216,0.95)'; ctx.lineWidth = 3;
    for (const t of ringAround(sel.x, sel.y, spec.rMin, spec.rMax)) {
      ctx.strokeRect(BOARD_X + t.x * TILE + 3, BOARD_Y + t.y * TILE + 3, TILE - 6, TILE - 6);
    }
    if (spec.aoe && state.hover) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = state.hover.x + dx, y = state.hover.y + dy;
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
        ctx.fillStyle = 'rgba(255,110,0,0.48)';
        ctx.fillRect(BOARD_X + x * TILE + 2, BOARD_Y + y * TILE + 2, TILE - 4, TILE - 4);
        ctx.strokeStyle = 'rgba(255,213,79,0.9)'; ctx.lineWidth = 2;
        ctx.strokeRect(BOARD_X + x * TILE + 2.5, BOARD_Y + y * TILE + 2.5, TILE - 5, TILE - 5);
      }
    }
  }
  // Boss slam telegraph: hatched orange cross + label.
  if (state.telegraph) {
    for (const t of state.telegraph.tiles) {
      if (t.x < 0 || t.y < 0 || t.x >= COLS || t.y >= ROWS) continue;
      const px = BOARD_X + t.x * TILE, py = BOARD_Y + t.y * TILE;
      ctx.fillStyle = 'rgba(255,87,34,0.42)'; ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
      ctx.strokeStyle = 'rgba(255,213,79,0.85)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px + 6, py + TILE - 6); ctx.lineTo(px + TILE - 6, py + 6);
      ctx.moveTo(px + 6, py + 6); ctx.lineTo(px + TILE - 6, py + TILE - 6);
      ctx.stroke();
    }
    const c = state.telegraph.tiles[0];
    outlinedText(ctx, state.telegraph.label, BOARD_X + c.x * TILE + TILE / 2,
      Math.min(BOARD_Y + BOARD_H - 14, BOARD_Y + (c.y + 2) * TILE + 16), 17, '#ffd54f');
  }
  // Ember Gate HP bar floating over the gate tile (map 2).
  if (state.gateMaxHp > 0) {
    const gate = gateTile();
    if (gate) {
      const gx = Math.max(64, BOARD_X + gate.x * TILE + TILE / 2), gy = BOARD_Y + gate.y * TILE;
      hpBar(ctx, gx - 30, gy - 16, 60, Math.max(0, state.gateHp) / state.gateMaxHp, 10);
      outlinedText(ctx, `🚪 ${Math.max(0, state.gateHp)}/${state.gateMaxHp}`, gx, gy - 27, 13, '#ffccbc');
    }
  }
  // LINK line: gold dashed thread from the linking ally to the target.
  const target = state.units.find((u) => u.id === state.forecastTargetId && u.hp > 0);
  if (sel && target) {
    const link = linkAlly(state.units, sel, target);
    if (link) {
      ctx.save();
      ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 3.5; ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -now / 40;
      ctx.beginPath(); ctx.moveTo(link.px, link.py - 16); ctx.lineTo(target.px, target.py - 16); ctx.stroke();
      ctx.setLineDash([]);
      outlinedText(ctx, `🔗 LINK +${linkBonus()}`, (link.px + target.px) / 2, Math.min(link.py, target.py) - 82, 16, '#ffd54f');
      ctx.restore();
    }
  }
  if (state.hover) {
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
    ctx.strokeRect(BOARD_X + state.hover.x * TILE + 1.5, BOARD_Y + state.hover.y * TILE + 1.5, TILE - 3, TILE - 3);
  }
  const pulse = 0.55 + 0.35 * Math.sin(now / 220);
  ctx.strokeStyle = `rgba(255,213,79,${pulse})`; ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  ctx.strokeRect(BOARD_X + state.cursor.x * TILE + 5, BOARD_Y + state.cursor.y * TILE + 5, TILE - 10, TILE - 10);
  ctx.setLineDash([]);
  ctx.strokeStyle = '#0a121e'; ctx.lineWidth = 3;
  ctx.strokeRect(BOARD_X - 1.5, BOARD_Y - 1.5, COLS * TILE + 3, ROWS * TILE + 3);
}

function drawUnit(ctx, u, state, now) {
  const dead = u.hp <= 0;
  const fade = dead ? Math.max(0, 1 - (now - u.deadAt) / 900) : 1;
  if (fade <= 0) return;
  const cx = u.px + u.lungeX, cy = u.py + u.lungeY;
  const bob = dead ? 0 : Math.sin(now / 420 + u.id * 1.7) * 1.6;
  ctx.save(); ctx.globalAlpha = fade * (u.acted && u.side === 'player' && state.phase === 'player' ? 0.55 : 1);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, cy + 26, 24, 8, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = u.side === 'player' ? '#2ee6c8' : '#ff5252'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(cx, cy + 25, 25, 9, 0, 0, 7); ctx.stroke();
  if (u.enraged && !dead) { // phase-2 aura
    const p = 1 + 0.1 * Math.sin(now / 150);
    ctx.strokeStyle = 'rgba(255,23,68,0.9)'; ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.arc(cx, cy + bob, 37 * p, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,110,0,0.55)'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(cx, cy + bob, 41 * p, 0, 7); ctx.stroke();
  }
  if (u.id === state.selectedId) {
    const p = 1 + 0.08 * Math.sin(now / 160);
    ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy + bob, 30 * p, 0, 7); ctx.stroke();
  }
  if (u.id === state.activeEnemyId) {
    ctx.strokeStyle = '#ff1744'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy + bob, 31, 0, 7); ctx.stroke();
  }
  ctx.translate(cx, cy + bob);
  ctx.fillStyle = u.flash > now ? '#ffffff' : u.color;
  ctx.strokeStyle = u.dark; ctx.lineWidth = 3;
  const s = u.boss ? 1.22 : u.shape === 'golem' ? 1.3 : 1.16; ctx.scale(s, s);
  if (u.shape === 'hound') { // quadruped beast
    ctx.beginPath(); ctx.ellipse(0, 8, 22, 12, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillRect(-16, 14, 6, 12); ctx.fillRect(10, 14, 6, 12);
    ctx.beginPath(); ctx.arc(20, -2, 10, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = u.dark;
    ctx.beginPath(); ctx.moveTo(14, -10); ctx.lineTo(10, -22); ctx.lineTo(20, -12); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(24, -10); ctx.lineTo(26, -22); ctx.lineTo(30, -10); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = u.dark; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-21, 4); ctx.quadraticCurveTo(-32, -4, -28, -14); ctx.stroke();
    ctx.fillStyle = '#ffeb3b'; ctx.beginPath(); ctx.arc(23, -4, 2.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(26, 4); ctx.lineTo(29, 10); ctx.lineTo(31, 4); ctx.closePath(); ctx.fill();
  } else if (u.shape === 'golem') { // slab body, glowing core
    roundRect(ctx, -19, -14, 38, 40, 7); ctx.fill(); ctx.stroke();
    roundRect(ctx, -27, -8, 10, 26, 5); ctx.fill(); ctx.stroke();
    roundRect(ctx, 17, -8, 10, 26, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = u.dark; roundRect(ctx, -11, -30, 22, 17, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffeb3b';
    ctx.beginPath(); ctx.arc(-4.5, -22, 2.6, 0, 7); ctx.arc(4.5, -22, 2.6, 0, 7); ctx.fill();
    const g = ctx.createRadialGradient(0, 4, 1, 0, 4, 11);
    g.addColorStop(0, '#fff3c4'); g.addColorStop(0.5, '#ffb300'); g.addColorStop(1, 'rgba(255,110,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 4, 11, 0, 7); ctx.fill();
    ctx.strokeStyle = u.dark; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-16, -6); ctx.lineTo(-8, 2); ctx.lineTo(-14, 12); ctx.stroke();
  } else {
    ctx.beginPath();
    if (u.shape === 'shield') { ctx.moveTo(-17, -16); ctx.lineTo(17, -16); ctx.lineTo(17, 8); ctx.lineTo(0, 26); ctx.lineTo(-17, 8); }
    else if (u.shape === 'hat' || u.shape === 'crown' || u.shape === 'frost') { ctx.moveTo(-18, 24); ctx.lineTo(-11, -8); ctx.lineTo(11, -8); ctx.lineTo(18, 24); }
    else { ctx.moveTo(-16, 24); ctx.quadraticCurveTo(-19, -14, 0, -16); ctx.quadraticCurveTo(19, -14, 16, 24); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = u.side === 'player' ? '#f2c79b' : '#a8b596';
    ctx.beginPath(); ctx.arc(0, -17, 10.5, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#1b2432';
    ctx.beginPath(); ctx.arc(-3.5, -18, 1.7, 0, 7); ctx.arc(3.5, -18, 1.7, 0, 7); ctx.fill();
    ctx.strokeStyle = u.dark; ctx.fillStyle = u.dark; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    if (u.shape === 'shield') {
      ctx.fillStyle = '#cfd8dc'; ctx.strokeStyle = '#546e7a';
      ctx.beginPath(); ctx.moveTo(12, -8); ctx.lineTo(27, -8); ctx.lineTo(27, 10); ctx.lineTo(19.5, 20); ctx.lineTo(12, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
      text(ctx, '✚', 19.5, 3, 15, '#c2571b', 'center', 900);
    } else if (u.shape === 'bow') {
      ctx.beginPath(); ctx.arc(17, 0, 19, -1.25, 1.25); ctx.stroke();
      ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(17 + 19 * Math.cos(-1.25), 19 * Math.sin(-1.25));
      ctx.lineTo(17 + 19 * Math.cos(1.25), 19 * Math.sin(1.25)); ctx.stroke();
    } else if (u.shape === 'hat') {
      ctx.fillStyle = u.dark;
      ctx.beginPath(); ctx.moveTo(-14, -24); ctx.lineTo(3, -46); ctx.lineTo(14, -24); ctx.closePath(); ctx.fill();
      ctx.fillRect(-17, -26, 34, 5);
      ctx.strokeStyle = '#6e4f2a'; ctx.beginPath(); ctx.moveTo(19, 22); ctx.lineTo(15, -20); ctx.stroke();
      ctx.fillStyle = '#ffb300'; ctx.beginPath(); ctx.arc(15, -24, 5.5, 0, 7); ctx.fill();
    } else if (u.shape === 'frost') { // hood + ice crystal
      ctx.strokeStyle = u.dark; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, -17, 13, Math.PI * 0.95, Math.PI * 2.05); ctx.stroke();
      ctx.strokeStyle = '#6e4f2a'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(19, 22); ctx.lineTo(15, -18); ctx.stroke();
      ctx.fillStyle = '#b3e5fc'; ctx.strokeStyle = '#0277bd'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(15, -34); ctx.lineTo(21, -22); ctx.lineTo(15, -14); ctx.lineTo(9, -22); ctx.closePath();
      ctx.fill(); ctx.stroke();
      text(ctx, '❄', 0, 7, 16, '#e1f5fe', 'center', 900);
    } else if (u.shape === 'staff') {
      ctx.strokeStyle = '#6e4f2a'; ctx.beginPath(); ctx.moveTo(19, 24); ctx.lineTo(19, -26); ctx.stroke();
      ctx.fillStyle = '#fff8e1'; ctx.beginPath(); ctx.arc(19, -31, 6.5, 0, 7); ctx.fill();
      text(ctx, '✚', 0, 6, 19, '#ffffff', 'center', 900);
    } else if (u.shape === 'ears') {
      ctx.fillStyle = u.dark;
      ctx.beginPath(); ctx.moveTo(-9, -24); ctx.lineTo(-24, -34); ctx.lineTo(-13, -14); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(9, -24); ctx.lineTo(24, -34); ctx.lineTo(13, -14); ctx.closePath(); ctx.fill();
    } else if (u.shape === 'horns') {
      ctx.strokeStyle = '#eceff1'; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.arc(-13, -22, 8, 2.6, 5.6); ctx.stroke();
      ctx.beginPath(); ctx.arc(13, -22, 8, -2.4, 0.5); ctx.stroke();
    } else if (u.shape === 'mask') {
      ctx.fillStyle = '#eceff1'; roundRect(ctx, -10, -27, 20, 15, 6); ctx.fill();
      ctx.fillStyle = '#1b2432';
      ctx.beginPath(); ctx.arc(-4, -20, 2.2, 0, 7); ctx.arc(4, -20, 2.2, 0, 7); ctx.fill();
    } else if (u.shape === 'crown') {
      ctx.fillStyle = '#ffd54f'; ctx.strokeStyle = '#9a7b12'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-13, -25); ctx.lineTo(-13, -38); ctx.lineTo(-6, -30); ctx.lineTo(0, -41);
      ctx.lineTo(6, -30); ctx.lineTo(13, -38); ctx.lineTo(13, -25); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (u.shape === 'imp') { // little horns + flame heart: it bursts
      ctx.fillStyle = u.dark;
      ctx.beginPath(); ctx.moveTo(-8, -24); ctx.lineTo(-16, -38); ctx.lineTo(-3, -27); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(8, -24); ctx.lineTo(16, -38); ctx.lineTo(3, -27); ctx.closePath(); ctx.fill();
      const fl = 1 + 0.18 * Math.sin(now / 130 + u.id);
      ctx.fillStyle = '#ffb300';
      ctx.beginPath(); ctx.ellipse(0, 6, 7 * fl, 11 * fl, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff3c4';
      ctx.beginPath(); ctx.ellipse(0, 9, 3.6 * fl, 6 * fl, 0, 0, 7); ctx.fill();
      text(ctx, '💥', 0, -38, 13, '#fff', 'center', 900);
    } else if (u.shape === 'warden') { // hood, lantern, aura ring
      ctx.strokeStyle = 'rgba(144,202,249,0.55)'; ctx.lineWidth = 3;
      ctx.setLineDash([6, 6]); ctx.lineDashOffset = -now / 60;
      ctx.beginPath(); ctx.arc(0, 2, 27, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = u.dark; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, -17, 13, Math.PI * 0.9, Math.PI * 2.1); ctx.stroke();
      ctx.strokeStyle = '#37474f'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(19, 24); ctx.lineTo(19, -24); ctx.stroke();
      ctx.fillStyle = '#263238'; roundRect(ctx, 12, -38, 14, 17, 3); ctx.fill();
      const g = ctx.createRadialGradient(19, -29, 1, 19, -29, 10);
      g.addColorStop(0, '#b3e5fc'); g.addColorStop(1, 'rgba(129,212,250,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(19, -29, 10, 0, 7); ctx.fill();
      text(ctx, '🛡', 0, 7, 15, '#eceff1', 'center', 900);
    }
  }
  if (u.stance) text(ctx, '🛡', -22, -26, 17, '#fff', 'center');
  ctx.restore();
  if (dead) return;
  // Frozen: ice block over the body.
  if (u.status.freeze > 0) {
    ctx.save(); ctx.globalAlpha = fade;
    ctx.fillStyle = 'rgba(129,212,250,0.38)';
    roundRect(ctx, cx - 27, cy - 42, 54, 72, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(225,245,254,0.95)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.strokeStyle = 'rgba(225,245,254,0.7)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(cx - 20, cy - 34); ctx.lineTo(cx - 4, cy - 8); ctx.lineTo(cx - 14, cy + 16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + 18, cy - 30); ctx.lineTo(cx + 6, cy - 4); ctx.lineTo(cx + 16, cy + 20); ctx.stroke();
    ctx.restore();
  }
  ctx.save(); ctx.globalAlpha = fade;
  // Name label + class badge + HP bar (top-row units label below instead,
  // so nothing spills into the header).
  const topRow = u.y === 0;
  const nameY = topRow ? cy + 58 : cy - 60;
  const by = topRow ? cy + 38 : cy - 50;
  outlinedText(ctx, u.side === 'player' && u.level > 1 ? `${u.name} Lv${u.level}` : u.name,
    cx, nameY, u.boss ? 13 : 11.5, u.side === 'player' ? '#b2f5e8' : '#ffcdd2');
  if (u.phase3) outlinedText(ctx, '⚠ PHASE 3 — NOVA', cx, topRow ? cy + 74 : cy - 76, 13, '#ff1744');
  else if (u.enraged) outlinedText(ctx, '⚠ PHASE 2', cx, topRow ? cy + 74 : cy - 76, 13, '#ff5252');
  ctx.fillStyle = u.dark; ctx.beginPath(); ctx.arc(cx - 24, cy + 22, 11, 0, 7); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.stroke();
  text(ctx, u.icon, cx - 24, cy + 23, 14, '#fff', 'center', 900);
  const bw = 56, bx = cx - bw / 2;
  hpBar(ctx, bx, by, bw, u.hp / u.maxHp);
  text(ctx, `${u.hp}/${u.maxHp}`, cx, by + 5, 10.5, '#ffffff', 'center', 800);
  // Status badges: icon + turns left, stacked at the HP bar's right.
  const kinds = ['burn', 'poison', 'freeze'].filter((k) => u.status[k] > 0);
  kinds.forEach((kind, i) => {
    const meta = STATUS_META[kind];
    const px = cx + 40, py = by + 5 + i * 21;
    ctx.fillStyle = 'rgba(8,14,22,0.88)';
    ctx.beginPath(); ctx.arc(px, py, 10.5, 0, 7); ctx.fill();
    ctx.strokeStyle = meta.color; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, meta.icon, px - 1, py + 1, 11, '#fff', 'center', 900);
    outlinedText(ctx, String(u.status[kind]), px + 11, py + 7, 11, meta.color);
  });
  ctx.restore();
}

function drawHeader(ctx, state) {
  const g = ctx.createLinearGradient(0, 0, 0, 104);
  g.addColorStop(0, '#16263e'); g.addColorStop(1, '#0d1626');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1280, 104);
  const w = weatherForRound(state.round);
  const next = WEATHERS[state.round % WEATHERS.length];
  const map = currentMap();
  text(ctx, '🔥 EMBERFALL TACTICS v3 — 3-MAP CAMPAIGN', 20, 28, 20.5, '#ffb74d', 'left', 900);
  const cleared = state.phase === 'won' ? 3 : state.phase === 'relic' ? state.mapIndex + 1 : state.mapIndex;
  const nodes = MAPS.map((m, i) =>
    `${i < cleared ? '✅' : i === state.mapIndex ? '▶' : '🔒'} ${i + 1} ${m.name}`).join('  →  ');
  text(ctx, nodes, 20, 58, 15, '#cfe3f5', 'left', 800);
  text(ctx, `🎯 ${map.objectiveText}`, 20, 82, 14.5, '#ffd54f', 'left', 800);
  const phaseLabel = state.phase === 'player' ? 'PLAYER PHASE'
    : state.phase === 'enemy' ? 'ENEMY PHASE'
    : state.phase === 'relic' ? '🎁 RELIC DRAFT' : '';
  if (phaseLabel) {
    roundRect(ctx, 556, 12, 200, 38, 9);
    ctx.fillStyle = state.phase === 'player' ? '#14604e' : state.phase === 'relic' ? '#5e35a8' : '#7f1d1d'; ctx.fill();
    text(ctx, phaseLabel, 656, 32, 19, '#fff', 'center', 900);
  }
  text(ctx, `Round ${state.round} · ${w.icon} ${w.name}`, 656, 66, 17, '#ffd54f', 'center', 900);
  text(ctx, `${w.desc} · next ${next.icon}`, 656, 88, 12.5, '#8fb3d9', 'center', 700);
  button(ctx, UI.muteBtn, isMuted() ? '🔇' : '🔊', { size: 19 });
  button(ctx, UI.restartBtn, '↻', { size: 22 });
  text(ctx, 'TURN ORDER (by speed)', 778, 20, 13, '#8fb3d9', 'left', 800);
  const order = turnOrder(state.units);
  const spacing = Math.min(32, 404 / Math.max(1, order.length));
  const r = Math.min(16, spacing / 2 - 1);
  order.forEach((u, i) => {
    const x = 778 + i * spacing + spacing / 2, y = 56;
    const active = u.id === state.selectedId || u.id === state.activeEnemyId;
    ctx.fillStyle = u.color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = u.enraged ? '#ff1744' : active ? '#ffd54f' : u.side === 'player' ? '#2ee6c8' : '#ff5252';
    ctx.lineWidth = active || u.enraged ? 4 : 2.5; ctx.stroke();
    text(ctx, u.icon, x, y + 1, Math.min(17, r + 2), '#12202f', 'center', 900);
    if (u.acted && u.side === 'player') text(ctx, '✓', x + r - 1, y - r, 13, '#69f0ae', 'center', 900);
    const kinds = ['burn', 'poison', 'freeze'].filter((k) => u.status[k] > 0);
    if (kinds.length) text(ctx, STATUS_META[kinds[0]].icon, x - r + 1, y - r, 12, '#fff', 'center', 900);
    text(ctx, String(u.speed), x, y + r + 11, 11, '#8fb3d9', 'center', 700);
  });
}

function forecastOpts(state, sel) {
  const opts = { weather: weatherForRound(state.round) };
  if (state.mode === 'ability' && sel.cls === 'Archer') Object.assign(opts, { ignoreCover: true, bonusDamage: 4 });
  if (state.mode === 'ability' && sel.cls === 'Frost Adept') {
    Object.assign(opts, { flatDamage: 7, statusLabel: 'freeze', noCounter: true });
  }
  return opts;
}

function drawSidePanel(ctx, state) {
  const sel = state.units.find((u) => u.id === state.selectedId);
  const hoverUnit = state.hover ? state.units.find((u) => u.hp > 0 && u.x === state.hover.x && u.y === state.hover.y) : null;
  const focus = hoverUnit || sel;
  panel(ctx, UI.panelX, 112, UI.panelW, 392);
  if (focus) {
    ctx.fillStyle = focus.color; ctx.beginPath(); ctx.arc(848, 150, 26, 0, 7); ctx.fill();
    ctx.strokeStyle = focus.enraged ? '#ff1744' : focus.side === 'player' ? '#2ee6c8' : '#ff5252';
    ctx.lineWidth = 3.5; ctx.stroke();
    text(ctx, focus.icon, 848, 151, 27, '#12202f', 'center', 900);
    text(ctx, focus.name, 886, 138, 24, '#ffffff', 'left', 900);
    text(ctx, `${focus.cls} · ${focus.side === 'player' ? `Hero Lv${focus.level}` : 'Raider'}${focus.boss ? (focus.phase3 ? ' · BOSS PHASE 3' : focus.enraged ? ' · BOSS PHASE 2' : ' · BOSS (3 phases)') : ''}${focus.gateHunter ? ' · 🚪 gate-hunter' : ''}`,
      886, 165, 15.5, focus.enraged ? '#ff8a80' : '#8fb3d9');
    const rows = [
      ['HP', `${focus.hp} / ${focus.maxHp}`], ['Move', String(focus.move)],
      ['Range', focus.rMin === focus.rMax ? String(focus.rMin) : `${focus.rMin}–${focus.rMax}`],
      ['Power', String(focus.power)], ['Armor', String(focus.armor)], ['Speed', String(focus.speed)],
    ];
    rows.forEach(([k, v], i) => {
      const x = 824 + (i % 3) * 148, y = 198 + Math.floor(i / 3) * 30;
      text(ctx, k, x, y, 14, '#8fb3d9'); text(ctx, v, x + 62, y, 17, '#fff', 'left', 800);
    });
    const t = terrainInfo(focus.x, focus.y);
    text(ctx, `On: ${t.name}${t.cover ? ` (cover -${t.cover}% to be hit)` : ''}${t.high ? ' (high ground +2 dmg)' : ''}${t.hazard ? ` (burns ${t.hazard}/phase!)` : ''}`,
      824, 254, 15, '#a5d6a7');
    const kinds = ['burn', 'poison', 'freeze'].filter((k) => focus.status[k] > 0);
    text(ctx, kinds.length
      ? 'Status: ' + kinds.map((k) => `${STATUS_META[k].icon} ${STATUS_META[k].label} ${focus.status[k]}t`).join(' · ')
      : 'Status: clean',
      824, 278, 15, kinds.length ? '#ffccbc' : '#8fb3d9', 'left', 800);
    text(ctx, `★ ${focus.ability.name}`, 824, 304, 19, '#ce93d8', 'left', 900);
    text(ctx, focus.ability.desc, 824, 328, 14.5, '#d7e6f5');
    if (focus.side === 'player') {
      for (let i = 0; i < focus.ability.maxCd; i++) {
        ctx.fillStyle = i < focus.ability.cd ? '#546e7a' : '#ce93d8';
        ctx.beginPath(); ctx.arc(830 + i * 22, 352, 7.5, 0, 7); ctx.fill();
      }
      text(ctx, focus.ability.cd > 0 ? `ready in ${focus.ability.cd} round${focus.ability.cd > 1 ? 's' : ''}` : 'READY (Q)',
        830 + focus.ability.maxCd * 22 + 8, 353, 14.5, focus.ability.cd > 0 ? '#8fb3d9' : '#69f0ae', 'left', 800);
    }
  }
  // Forecast box, or the fireball blast preview while targeting.
  const target = state.units.find((u) => u.id === state.forecastTargetId && u.hp > 0);
  const blastPreview = sel && state.mode === 'ability' && state.abilitySpec && state.abilitySpec.aoe && state.hover;
  if (blastPreview) {
    const w = weatherForRound(state.round);
    const base = 9 + (w.id === 'storm' ? 3 : w.id === 'rain' ? -3 : 0);
    const caught = state.units.filter((u) => u.hp > 0
      && Math.abs(u.x - state.hover.x) <= 1 && Math.abs(u.y - state.hover.y) <= 1);
    roundRect(ctx, 816, 376, 428, 116, 10);
    ctx.fillStyle = 'rgba(94,45,20,0.88)'; ctx.fill();
    ctx.strokeStyle = '#ffb74d'; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, `🔥 FIREBALL BLAST 3×3 · base ${base}${w.id === 'storm' ? ' (storm +3)' : w.id === 'rain' ? ' (rain -3, no burn)' : ''}`,
      830, 396, 17.5, '#ffe0b2', 'left', 900);
    if (!caught.length) text(ctx, 'Catches nobody — scorched earth only.', 830, 426, 15.5, '#fff');
    caught.slice(0, 3).forEach((u, i) => {
      const dmg = Math.max(1, base - u.armor);
      text(ctx, `${u.side === 'player' ? '⚠ FRIENDLY ' : ''}${u.name}: ${dmg} dmg${w.id === 'rain' ? '' : ' + 🔥 BURN'}`,
        830, 422 + i * 21, 15.5, u.side === 'player' ? '#ff8a80' : '#ffffff', 'left', 800);
    });
    if (caught.length > 3) text(ctx, `…and ${caught.length - 3} more in the blast`, 830, 422 + 3 * 21, 14.5, '#ffe0b2');
  } else if (sel && target && sel.side === 'player' && target.side === 'enemy') {
    const f = forecast(state.units, sel, target, forecastOpts(state, sel));
    roundRect(ctx, 816, 376, 428, 116, 10);
    ctx.fillStyle = 'rgba(94,35,35,0.85)'; ctx.fill();
    ctx.strokeStyle = '#ff8a65'; ctx.lineWidth = 2; ctx.stroke();
    const fTitle = `⚔ FORECAST  ${sel.name} → ${target.name}`;
    text(ctx, fTitle, 830, 396, fTitle.length > 40 ? 15 : 18, '#ffccbc', 'left', 900);
    text(ctx, `${f.hit}% hit · ${f.damage} dmg${f.lethal ? ' · LETHAL!' : ''}`, 830, 424, 20, '#ffffff', 'left', 900);
    text(ctx, f.counter ? `Counter ${f.counter.hit}% · ${f.counter.damage}` : 'No counter',
      1232, 424, 15, '#ffab91', 'right', 700);
    const reasons = f.reasons.length ? f.reasons : ['Open ground — no modifiers'];
    const joined = reasons.join(' · ');
    if (joined.length <= 54) {
      text(ctx, joined, 830, 454, 15, '#ffe0b2');
    } else {
      const mid = Math.ceil(reasons.length / 2);
      text(ctx, reasons.slice(0, mid).join(' · '), 830, 450, 15, '#ffe0b2');
      text(ctx, reasons.slice(mid).join(' · '), 830, 472, 15, '#ffe0b2');
    }
  } else {
    text(ctx, 'Click a hero: blue = move · red = attack · magenta = threat', 824, 396, 14.5, '#cfe3f5');
    text(ctx, `Ally beside a foe = 🔗 LINK +${linkBonus()} dmg + ${linkChip()}-dmg chip strike`, 824, 422, 15, '#ffe0b2');
    text(ctx, '💥 Imps explode · 🛡 Warden aura -2 · ✨ rune +CD', 824, 448, 15, '#ffccbc');
    text(ctx, '🔥 burn · ☠ poison · ❄ freeze · 🌧 rain · 🌋 storm · 🌫 fog', 824, 474, 15, '#cfe3f5');
  }
  const canAct = sel && state.phase === 'player' && !sel.acted;
  button(ctx, UI.abilityBtn, sel ? `★ ${sel.ability.name}` : '★ Ability',
    { disabled: !canAct || sel.ability.cd > 0, hot: state.mode === 'ability', size: 17 });
  button(ctx, UI.waitBtn, 'Wait', { disabled: !canAct, size: 18 });
  button(ctx, UI.endBtn, state.phase === 'enemy' ? 'Enemy is moving…' : 'END TURN  (E)',
    { disabled: state.phase !== 'player', hot: state.phase === 'player', size: 21 });
  // Campaign tracker: map progress, objective bar, relics, combat log.
  panel(ctx, UI.panelX, 632, UI.panelW, 146);
  const heroesStanding = alive(state.units, 'player').length;
  const boss = state.units.find((u) => u.boss);
  const map = currentMap();
  const heroLevel = state.heroes[0] ? state.heroes[0].level : 1;
  text(ctx, `🗺 CAMPAIGN ${state.mapIndex + 1}/3 · ${map.name} · heroes Lv${heroLevel}`, 816, 650, 14, '#8fb3d9', 'left', 900);
  const mapTotal = MAP_RAIDERS[state.mapIndex];
  text(ctx, `Raiders ${state.kills}/${mapTotal} · campaign ${state.stats.totalKills}/${CAMPAIGN_RAIDERS}${state.mapIndex < 2 && !state.waveSpawned ? ' · wave 2 rnd 3' : ''}`,
    816, 672, 14.5, '#e8f1fa', 'left', 700);
  hpBar(ctx, 1112, 668, 90, state.kills / mapTotal, 8);
  if (map.objective === 'defend') {
    text(ctx, `🚪 Gate ${Math.max(0, state.gateHp)}/${state.gateMaxHp} HP · survive ${Math.min(state.round, map.surviveRounds)}/${map.surviveRounds} rounds`,
      816, 694, 14.5, state.gateHp <= 12 ? '#ff8a80' : '#e8f1fa', 'left', 800);
    hpBar(ctx, 1112, 690, 90, Math.max(0, state.gateHp) / state.gateMaxHp, 8);
  } else if (map.objective === 'boss' && boss) {
    text(ctx, boss.hp > 0
      ? `👑 GORATH ${boss.phase3 ? '⚠ PHASE 3 — NOVA' : boss.enraged ? '⚠ PHASE 2' : 'phase 2 at half HP'}`
      : '👑 GORATH defeated!',
      816, 694, 14.5, boss.enraged && boss.hp > 0 ? '#ff8a80' : '#e8f1fa', 'left', 800);
    hpBar(ctx, 1112, 690, 90, Math.max(0, boss.hp) / boss.maxHp, 8);
    text(ctx, `${Math.max(0, boss.hp)}/${boss.maxHp}`, 1208, 694, 12.5, '#fff', 'left', 800);
  } else {
    text(ctx, `☐ Seize the 🔥 Ember Shrine   ·   Heroes standing ${heroesStanding}/${HERO_COUNT}`,
      816, 694, 14.5, '#e8f1fa', 'left', 700);
  }
  const owned = state.relics.map((id) => RELIC_POOL.find((r) => r.id === id)).filter(Boolean);
  text(ctx, owned.length
    ? '🎁 Relics: ' + owned.map((r) => `${r.icon} ${r.name}`).join(' · ')
    : '🎁 Relics: none yet — clear this map to draft 1 of 3!',
    816, 716, 14.5, '#ce93d8', 'left', 800);
  state.log.slice(-2).forEach((line, i) =>
    text(ctx, '• ' + (line.length > 56 ? line.slice(0, 55) + '…' : line), 816, 740 + i * 20, 14.5, '#cfe3f5'));
}

export function draw(ctx, state, now) {
  ctx.fillStyle = '#0d1420'; ctx.fillRect(0, 0, 1280, 800);
  drawHeader(ctx, state);
  drawBoard(ctx, state, now);
  const sorted = state.units.slice().sort((a, b) => a.py - b.py);
  for (const u of sorted) drawUnit(ctx, u, state, now);
  for (const s of state.shots) {
    const t = Math.min(1, (now - s.t0) / 260);
    const x = s.x1 + (s.x2 - s.x1) * t, y = s.y1 + (s.y2 - s.y1) * t - Math.sin(t * Math.PI) * 26;
    ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(x, y, s.r, 0, 7); ctx.fill();
  }
  for (const p of state.particles) {
    const t = (now - p.t0) / p.life;
    if (t > 1 || t < 0) continue;
    ctx.globalAlpha = 1 - t; ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x + p.vx * t * 60, p.y + p.vy * t * 60 + t * t * 40, p.r * (1 - t * 0.5), 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }
  for (const f of state.floaters) {
    const t = Math.max(0, (now - f.t0) / 1400);
    if (t > 1) continue;
    ctx.globalAlpha = 1 - t * t;
    outlinedText(ctx, f.text, f.x, f.y - t * 52, f.size, f.color, 'center', 900);
    ctx.globalAlpha = 1;
  }
  drawSidePanel(ctx, state);
  text(ctx, `🌲 cover −20% · ⛰ high +2 · 🌋 lava 4 · ✨ rune +CD · 🟪 threat (T) · 🔗 link +${linkBonus()} · 💥 imps burst · 🛡 aura -2`,
    20, 734, 13.5, '#8fb3d9');
  text(ctx, 'Mouse: select / move / attack · Arrows+Enter: cursor · Tab: hero · Q: ability · T: threat · E: end turn · 1-3: relic draft',
    20, 756, 14.5, '#8fb3d9');
  text(ctx, state.hint || '', 20, 780, 15.5, '#ffd54f', 'left', 700);
  if (state.banner && now < state.banner.until) {
    const remain = state.banner.until - now;
    ctx.globalAlpha = Math.min(1, remain / 350);
    ctx.fillStyle = 'rgba(8,14,22,0.58)'; ctx.fillRect(20, 318, BOARD_W, 104);
    text(ctx, state.banner.text, 400, 356, 46, state.banner.color, 'center', 900);
    text(ctx, state.banner.sub, 400, 398, 18, '#e8f1fa', 'center', 700);
    ctx.globalAlpha = 1;
  }
  if (state.phase === 'relic') drawRelicDraft(ctx, state, now);
  if (state.phase === 'won' || state.phase === 'lost') drawEndScreen(ctx, state);
}

// Between maps: level-up banner, 3 relic cards, next-map preview.
function drawRelicDraft(ctx, state, now) {
  ctx.fillStyle = 'rgba(6,10,18,0.72)'; ctx.fillRect(0, 0, 1280, 800);
  const next = MAPS[state.mapIndex + 1];
  text(ctx, `🏆 MAP ${state.mapIndex + 1}/3 CLEARED — ${currentMap().name}!`, 640, 120, 40, '#ffd54f', 'center', 900);
  text(ctx, `⭐ Heroes LEVEL UP to Lv${state.heroes[0].level + 1}: +3 max HP, +1 power, fully rested (fallen wake at half HP)`,
    640, 166, 19, '#69f0ae', 'center', 800);
  text(ctx, '🎁 Draft 1 relic of 3 — click a card or press 1 · 2 · 3', 640, 202, 20, '#ce93d8', 'center', 900);
  const owned = state.relics.map((id) => RELIC_POOL.find((r) => r.id === id)).filter(Boolean);
  if (owned.length) {
    text(ctx, 'Already carried: ' + owned.map((r) => `${r.icon} ${r.name}`).join(' · '),
      640, 234, 16, '#b39ddb', 'center', 700);
  }
  (state.draft || []).forEach((relic, i) => {
    const r = RELIC_CARDS[i];
    const glow = 0.5 + 0.3 * Math.sin(now / 300 + i * 2);
    panel(ctx, r.x, r.y, r.w, r.h, 'rgba(38,28,64,0.97)');
    ctx.strokeStyle = `rgba(206,147,216,${glow})`; ctx.lineWidth = 3;
    roundRect(ctx, r.x, r.y, r.w, r.h, 12); ctx.stroke();
    text(ctx, relic.icon, r.x + r.w / 2, r.y + 62, 58, '#fff', 'center', 900);
    text(ctx, relic.name, r.x + r.w / 2, r.y + 122, 25, '#ffffff', 'center', 900);
    // Wrap the description to the card width.
    const words = relic.desc.split(' ');
    const lines = [''];
    for (const word of words) {
      if ((lines[lines.length - 1] + ' ' + word).trim().length > 30) lines.push(word);
      else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + word).trim();
    }
    lines.forEach((line, j) =>
      text(ctx, line, r.x + r.w / 2, r.y + 158 + j * 24, 17, '#d7e6f5', 'center', 700));
    button(ctx, { x: r.x + 70, y: r.y + r.h - 58, w: 160, h: 42 }, `CHOOSE  [${i + 1}]`, { hot: true, size: 17 });
  });
  if (next) {
    text(ctx, `🗺 Next: Map ${state.mapIndex + 2}/3 — ${next.name} · 🎯 ${next.objectiveText}`,
      640, 616, 19, '#ffd54f', 'center', 800);
  }
  text(ctx, 'Relics stack for the rest of the campaign. Choose for the map ahead!',
    640, 652, 16, '#8fb3d9', 'center', 700);
}

function drawEndScreen(ctx, state) {
  const won = state.phase === 'won';
  ctx.fillStyle = 'rgba(6,10,18,0.62)'; ctx.fillRect(0, 0, 1280, 800);
  panel(ctx, 300, 96, 680, 580, won ? 'rgba(24,44,32,0.97)' : 'rgba(48,24,24,0.97)');
  text(ctx, won ? '🏆 CAMPAIGN VICTORY!' : '💀 CAMPAIGN DEFEAT', 640, 158, 48, won ? '#ffd54f' : '#ff8a80', 'center', 900);
  text(ctx, won
    ? 'Shrine seized, gate held, Warlord Gorath defeated!'
    : `The campaign ends on map ${state.mapIndex + 1}/3 — ${currentMap().name}… this time.`,
    640, 206, 20, '#e8f1fa', 'center', 700);
  const standing = alive(state.units, 'player').length;
  const owned = state.relics.map((id) => RELIC_POOL.find((r) => r.id === id)).filter(Boolean);
  const rows = [
    ['Maps cleared', won ? '3 / 3 ✅✅✅' : `${state.mapIndex} / 3`],
    ['Raiders defeated (campaign)', `${state.stats.totalKills} / ${CAMPAIGN_RAIDERS}`],
    ['Heroes standing · level', `${standing} / ${HERO_COUNT} · Lv${state.heroes[0].level}`],
    ['🎁 Relics drafted', owned.length ? owned.map((r) => `${r.icon} ${r.name}`).join(' · ') : 'none'],
    ['🔗 Link attacks landed', String(state.stats.links)],
    ['🔥☠❄ Statuses inflicted', String(state.stats.statuses)],
    ['Total rounds (all maps)', String(state.totalRounds || state.round)],
    ['Rating', won ? (standing === HERO_COUNT ? '★★★ Ember Legend'
      : standing >= 4 ? '★★ Campaign Warden' : '★ Pyrrhic Win') : '—'],
  ];
  rows.forEach(([k, v], i) => {
    text(ctx, k, 380, 258 + i * 42, 18.5, '#8fb3d9');
    text(ctx, v, 900, 258 + i * 42, 19.5, '#ffffff', 'right', 900);
  });
  button(ctx, UI.againBtn, '▶  PLAY AGAIN', { hot: true, size: 23 });
}
