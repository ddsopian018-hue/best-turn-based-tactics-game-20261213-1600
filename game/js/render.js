// render.js — every pixel: board, terrain, overlays, units, turn-order
// strip, forecast panel, banners, victory screen. One job: draw the state.

import { BOARD_X, BOARD_Y, COLS, ROWS, TILE, attackRing, key, ringAround, terrainAt, terrainInfo } from './board.js';
import { forecast } from './combat.js';
import { turnOrder } from './units.js';
import { isMuted } from './audio.js';

export const UI = {
  panelX: 800, panelW: 460,
  abilityBtn: { x: 820, y: 512, w: 200, h: 46 },
  waitBtn: { x: 1032, y: 512, w: 208, h: 46 },
  endBtn: { x: 820, y: 568, w: 420, h: 52 },
  muteBtn: { x: 1196, y: 10, w: 64, h: 38 },
  restartBtn: { x: 1196, y: 54, w: 64, h: 38 },
  againBtn: { x: 490, y: 560, w: 300, h: 58 },
};
export const inRect = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

const FONT = '"Segoe UI", system-ui, sans-serif';
function text(ctx, s, x, y, size, color, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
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

const TILE_FILL = { '.': '#3d5a3a', F: '#2c4a2e', '^': '#6b5a43', '~': '#1d5f7a', B: '#8a6a45', '#': '#4a4f57', S: '#7a4a1d' };

function drawTerrainIcon(ctx, ch, cx, cy) {
  ctx.save(); ctx.translate(cx, cy);
  if (ch === 'F') { // pine trees
    for (const [ox, oy, s] of [[-14, 6, 1], [12, 10, 0.8], [0, -12, 0.9]]) {
      ctx.fillStyle = '#173d1e';
      ctx.beginPath(); ctx.moveTo(ox, oy - 18 * s); ctx.lineTo(ox - 11 * s, oy + 8 * s); ctx.lineTo(ox + 11 * s, oy + 8 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2e7d32';
      ctx.beginPath(); ctx.moveTo(ox, oy - 18 * s); ctx.lineTo(ox - 7 * s, oy + 2 * s); ctx.lineTo(ox + 7 * s, oy + 2 * s); ctx.closePath(); ctx.fill();
    }
  } else if (ch === '^') { // hill peak
    ctx.fillStyle = '#8d795c';
    ctx.beginPath(); ctx.moveTo(-24, 16); ctx.lineTo(0, -20); ctx.lineTo(24, 16); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8e0cc';
    ctx.beginPath(); ctx.moveTo(-8, -8); ctx.lineTo(0, -20); ctx.lineTo(8, -8); ctx.lineTo(0, -3); ctx.closePath(); ctx.fill();
  } else if (ch === '~') { // river waves
    ctx.strokeStyle = 'rgba(174,226,255,0.75)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (const oy of [-14, 0, 14]) {
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) ctx.lineTo(-24 + i * 12, oy + (i % 2 ? -4 : 4));
      ctx.stroke();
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
  } else if (ch === 'S') { // ember shrine
    ctx.fillStyle = '#5d4125'; ctx.fillRect(-20, 8, 40, 12);
    ctx.fillStyle = '#8a6a45'; ctx.fillRect(-14, -16, 7, 26); ctx.fillRect(7, -16, 7, 26); ctx.fillRect(-20, -24, 40, 8);
    const g = ctx.createRadialGradient(0, -2, 2, 0, -2, 16);
    g.addColorStop(0, '#fff3c4'); g.addColorStop(0.5, '#ffb300'); g.addColorStop(1, 'rgba(255,110,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -2, 16, 0, 7); ctx.fill();
  }
  ctx.restore();
}

function drawBoard(ctx, state, now) {
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const px = BOARD_X + x * TILE, py = BOARD_Y + y * TILE, ch = terrainAt(x, y);
    ctx.fillStyle = TILE_FILL[ch];
    if (ch === '.' && (x + y) % 2) ctx.fillStyle = '#446544';
    ctx.fillRect(px, py, TILE, TILE);
    drawTerrainIcon(ctx, ch, px + TILE / 2, py + TILE / 2);
    ctx.strokeStyle = 'rgba(10,18,28,0.45)'; ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  }
  const sel = state.units.find((u) => u.id === state.selectedId);
  // Movement overlay: translucent blue, board stays readable underneath.
  if (sel && state.phase === 'player' && !sel.acted && state.mode === 'move') {
    for (const t of state.reach.values()) {
      const px = BOARD_X + t.x * TILE, py = BOARD_Y + t.y * TILE;
      ctx.fillStyle = 'rgba(66,165,245,0.42)'; ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
      ctx.fillStyle = 'rgba(220,242,255,0.9)';
      ctx.beginPath(); ctx.arc(px + TILE / 2, py + TILE / 2, 5, 0, 7); ctx.fill();
    }
    // Attack ring: red outline only, never a filled wash.
    ctx.strokeStyle = 'rgba(255,82,82,0.95)'; ctx.lineWidth = 3;
    for (const t of attackRing(sel)) {
      ctx.strokeRect(BOARD_X + t.x * TILE + 3, BOARD_Y + t.y * TILE + 3, TILE - 6, TILE - 6);
    }
  }
  // Ability targeting ring + AoE footprint.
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
        ctx.fillStyle = 'rgba(255,110,0,0.45)';
        ctx.fillRect(BOARD_X + x * TILE + 2, BOARD_Y + y * TILE + 2, TILE - 4, TILE - 4);
      }
    }
  }
  // Hover + keyboard cursor.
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
  // Shadow + side ring.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, cy + 26, 24, 8, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = u.side === 'player' ? '#2ee6c8' : '#ff5252'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(cx, cy + 25, 25, 9, 0, 0, 7); ctx.stroke();
  if (u.id === state.selectedId) {
    const p = 1 + 0.08 * Math.sin(now / 160);
    ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy + bob, 30 * p, 0, 7); ctx.stroke();
  }
  if (u.id === state.activeEnemyId) {
    ctx.strokeStyle = '#ff1744'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy + bob, 31, 0, 7); ctx.stroke();
  }
  // Body: distinct silhouette per class.
  ctx.translate(cx, cy + bob);
  ctx.fillStyle = u.flash > now ? '#ffffff' : u.color;
  ctx.strokeStyle = u.dark; ctx.lineWidth = 3;
  const s = u.boss ? 1.32 : 1.16; ctx.scale(s, s);
  ctx.beginPath();
  if (u.shape === 'shield') { ctx.moveTo(-17, -16); ctx.lineTo(17, -16); ctx.lineTo(17, 8); ctx.lineTo(0, 26); ctx.lineTo(-17, 8); }
  else if (u.shape === 'hat' || u.shape === 'crown') { ctx.moveTo(-18, 24); ctx.lineTo(-11, -8); ctx.lineTo(11, -8); ctx.lineTo(18, 24); }
  else { ctx.moveTo(-16, 24); ctx.quadraticCurveTo(-19, -14, 0, -16); ctx.quadraticCurveTo(19, -14, 16, 24); }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // Head.
  ctx.fillStyle = u.side === 'player' ? '#f2c79b' : '#a8b596';
  ctx.beginPath(); ctx.arc(0, -17, 10.5, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#1b2432';
  ctx.beginPath(); ctx.arc(-3.5, -18, 1.7, 0, 7); ctx.arc(3.5, -18, 1.7, 0, 7); ctx.fill();
  // Class accessory: the silhouette tell.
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
  }
  if (u.stance) text(ctx, '🛡', -22, -26, 17, '#fff', 'center');
  ctx.restore();
  if (dead) return;
  // Class letter badge + HP bar with numbers.
  ctx.save(); ctx.globalAlpha = fade;
  ctx.fillStyle = u.dark; ctx.beginPath(); ctx.arc(cx - 24, cy + 22, 11, 0, 7); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.stroke();
  text(ctx, u.icon, cx - 24, cy + 23, 14, '#fff', 'center', 900);
  const bw = 56, bx = cx - bw / 2, by = cy - 44;
  ctx.fillStyle = 'rgba(8,14,22,0.85)'; roundRect(ctx, bx - 2, by - 2, bw + 4, 13, 4); ctx.fill();
  const frac = u.hp / u.maxHp;
  ctx.fillStyle = frac > 0.5 ? '#69f0ae' : frac > 0.25 ? '#ffd54f' : '#ff5252';
  if (frac > 0) { roundRect(ctx, bx, by, bw * frac, 9, 3); ctx.fill(); }
  text(ctx, `${u.hp}/${u.maxHp}`, cx, by + 5, 10.5, '#ffffff', 'center', 800);
  ctx.restore();
}

function drawHeader(ctx, state) {
  const g = ctx.createLinearGradient(0, 0, 0, 104);
  g.addColorStop(0, '#16263e'); g.addColorStop(1, '#0d1626');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1280, 104);
  text(ctx, '🔥 EMBERFALL TACTICS', 20, 30, 31, '#ffb74d', 'left', 900);
  text(ctx, 'Objective: defeat all raiders — or seize the Ember Shrine (top-right)', 20, 66, 16.5, '#cfe3f5');
  const phaseLabel = state.phase === 'player' ? 'PLAYER PHASE' : state.phase === 'enemy' ? 'ENEMY PHASE' : '';
  if (phaseLabel) {
    roundRect(ctx, 560, 12, 196, 38, 9);
    ctx.fillStyle = state.phase === 'player' ? '#14604e' : '#7f1d1d'; ctx.fill();
    text(ctx, phaseLabel, 658, 32, 19, '#fff', 'center', 900);
  }
  text(ctx, `Round ${state.round}`, 658, 72, 19, '#ffd54f', 'center', 900);
  button(ctx, UI.muteBtn, isMuted() ? '🔇' : '🔊', { size: 19 });
  button(ctx, UI.restartBtn, '↻', { size: 22 });
  // Turn-order strip: initiative, fastest first.
  text(ctx, 'TURN ORDER (by speed)', 782, 22, 13, '#8fb3d9', 'left', 800);
  const order = turnOrder(state.units);
  order.forEach((u, i) => {
    const x = 782 + i * 40, y = 58;
    const active = u.id === state.selectedId || u.id === state.activeEnemyId;
    ctx.fillStyle = u.color; ctx.beginPath(); ctx.arc(x + 17, y, 17, 0, 7); ctx.fill();
    ctx.strokeStyle = active ? '#ffd54f' : u.side === 'player' ? '#2ee6c8' : '#ff5252';
    ctx.lineWidth = active ? 4.5 : 2.5; ctx.stroke();
    text(ctx, u.icon, x + 17, y + 1, 17, '#12202f', 'center', 900);
    if (u.acted && u.side === 'player') text(ctx, '✓', x + 30, y - 14, 14, '#69f0ae', 'center', 900);
    text(ctx, String(u.speed), x + 17, y + 29, 11.5, '#8fb3d9', 'center', 700);
  });
}

function drawSidePanel(ctx, state) {
  const sel = state.units.find((u) => u.id === state.selectedId);
  const hoverUnit = state.hover ? state.units.find((u) => u.hp > 0 && u.x === state.hover.x && u.y === state.hover.y) : null;
  const focus = hoverUnit || sel;
  panel(ctx, UI.panelX, 112, UI.panelW, 392);
  if (focus) {
    ctx.fillStyle = focus.color; ctx.beginPath(); ctx.arc(848, 152, 26, 0, 7); ctx.fill();
    ctx.strokeStyle = focus.side === 'player' ? '#2ee6c8' : '#ff5252'; ctx.lineWidth = 3.5; ctx.stroke();
    text(ctx, focus.icon, 848, 153, 27, '#12202f', 'center', 900);
    text(ctx, focus.name, 886, 140, 25, '#ffffff', 'left', 900);
    text(ctx, `${focus.cls} · ${focus.side === 'player' ? 'Hero' : 'Raider'}${focus.boss ? ' · BOSS' : ''}`, 886, 168, 16, '#8fb3d9');
    const rows = [
      ['HP', `${focus.hp} / ${focus.maxHp}`], ['Move', String(focus.move)],
      ['Range', focus.rMin === focus.rMax ? String(focus.rMin) : `${focus.rMin}–${focus.rMax}`],
      ['Power', String(focus.power)], ['Armor', String(focus.armor)], ['Speed', String(focus.speed)],
    ];
    rows.forEach(([k, v], i) => {
      const x = 824 + (i % 3) * 148, y = 206 + Math.floor(i / 3) * 34;
      text(ctx, k, x, y, 14, '#8fb3d9'); text(ctx, v, x + 62, y, 17, '#fff', 'left', 800);
    });
    const t = terrainInfo(focus.x, focus.y);
    text(ctx, `On: ${t.name}${t.cover ? ` (cover -${t.cover}% to be hit)` : ''}${t.high ? ' (high ground +2 dmg)' : ''}`,
      824, 282, 15.5, '#a5d6a7');
    // Ability + cooldown pips.
    text(ctx, `★ ${focus.ability.name}`, 824, 312, 19, '#ce93d8', 'left', 900);
    text(ctx, focus.ability.desc, 824, 338, 15, '#d7e6f5');
    if (focus.side === 'player') {
      for (let i = 0; i < focus.ability.maxCd; i++) {
        ctx.fillStyle = i < focus.ability.cd ? '#546e7a' : '#ce93d8';
        ctx.beginPath(); ctx.arc(830 + i * 22, 364, 7.5, 0, 7); ctx.fill();
      }
      text(ctx, focus.ability.cd > 0 ? `ready in ${focus.ability.cd} round${focus.ability.cd > 1 ? 's' : ''}` : 'READY (Q)',
        830 + focus.ability.maxCd * 22 + 8, 365, 14.5, focus.ability.cd > 0 ? '#8fb3d9' : '#69f0ae', 'left', 800);
    }
  }
  // Combat forecast: selected hero vs hovered / staged enemy.
  const target = state.units.find((u) => u.id === state.forecastTargetId && u.hp > 0);
  if (sel && target && sel.side === 'player' && target.side === 'enemy') {
    const opts = state.mode === 'ability' && sel.cls === 'Archer' ? { ignoreCover: true, bonusDamage: 4 } : {};
    const f = forecast(state.units, sel, target, opts);
    roundRect(ctx, 816, 384, 428, 104, 10);
    ctx.fillStyle = 'rgba(94,35,35,0.85)'; ctx.fill();
    ctx.strokeStyle = '#ff8a65'; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, `⚔ FORECAST  ${sel.name} → ${target.name}`, 830, 406, 18, '#ffccbc', 'left', 900);
    text(ctx, `${f.hit}% hit · ${f.damage} dmg${f.lethal ? ' · LETHAL!' : ''}`, 830, 434, 21, '#ffffff', 'left', 900);
    text(ctx, f.counter ? `Counter: ${f.counter.hit}% · ${f.counter.damage} dmg` : 'No counterattack', 1030, 434, 16, '#ffab91', 'left', 700);
    text(ctx, f.reasons.length ? f.reasons.join(' · ') : 'Open ground — no modifiers', 830, 464, 15, '#ffe0b2');
  } else {
    text(ctx, 'Click a hero, blue tiles = move, red ring = attack range.', 824, 404, 15.5, '#cfe3f5');
    text(ctx, 'Hover an enemy in range for the damage forecast.', 824, 430, 15.5, '#cfe3f5');
    text(ctx, 'Forest = cover · Hill = +dmg · Flank = +hit · Bridge = chokepoint', 824, 464, 15, '#a5d6a7');
  }
  const canAct = sel && state.phase === 'player' && !sel.acted;
  button(ctx, UI.abilityBtn, sel ? `★ ${sel.ability.name}` : '★ Ability',
    { disabled: !canAct || sel.ability.cd > 0, hot: state.mode === 'ability', size: 17 });
  button(ctx, UI.waitBtn, 'Wait', { disabled: !canAct, size: 18 });
  button(ctx, UI.endBtn, state.phase === 'enemy' ? 'Enemy is moving…' : 'END TURN  (E)',
    { disabled: state.phase !== 'player', hot: state.phase === 'player', size: 21 });
  // Legend + combat log.
  panel(ctx, UI.panelX, 632, UI.panelW, 146);
  text(ctx, '🌲 Forest cover −20% hit   ⛰ Hill +2 dmg   🌉 Bridge chokepoint', 816, 650, 13.5, '#cfe3f5');
  text(ctx, '🔥 Ember Shrine (top-right): end a hero’s turn there to seize it', 816, 672, 14.5, '#ffccbc');
  text(ctx, 'COMBAT LOG', 816, 698, 13.5, '#8fb3d9', 'left', 800);
  state.log.slice(-3).forEach((line, i) => text(ctx, '• ' + line, 816, 720 + i * 19, 15, '#e8f1fa'));
}

export function draw(ctx, state, now) {
  ctx.fillStyle = '#0d1420'; ctx.fillRect(0, 0, 1280, 800);
  drawHeader(ctx, state);
  drawBoard(ctx, state, now);
  const sorted = state.units.slice().sort((a, b) => a.py - b.py);
  for (const u of sorted) drawUnit(ctx, u, state, now);
  // Projectiles + particles + floating combat text.
  for (const s of state.shots) {
    const t = Math.min(1, (now - s.t0) / 260);
    const x = s.x1 + (s.x2 - s.x1) * t, y = s.y1 + (s.y2 - s.y1) * t - Math.sin(t * Math.PI) * 26;
    ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(x, y, s.r, 0, 7); ctx.fill();
  }
  for (const p of state.particles) {
    const t = (now - p.t0) / p.life;
    if (t > 1) continue;
    ctx.globalAlpha = 1 - t; ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x + p.vx * t * 60, p.y + p.vy * t * 60 + t * t * 40, p.r * (1 - t * 0.5), 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }
  for (const f of state.floaters) {
    const t = (now - f.t0) / 1400;
    if (t > 1) continue;
    ctx.globalAlpha = 1 - t * t;
    ctx.font = `900 ${f.size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(8,14,22,0.9)';
    ctx.strokeText(f.text, f.x, f.y - t * 52);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y - t * 52);
    ctx.globalAlpha = 1;
  }
  drawSidePanel(ctx, state);
  text(ctx, 'Mouse: select / move / attack · Arrows+Enter: cursor · Tab: hero · Q: ability · E: end turn',
    20, 752, 15.5, '#8fb3d9');
  text(ctx, state.hint || '', 20, 778, 16.5, '#ffd54f', 'left', 700);
  // Phase banner.
  if (state.banner && now < state.banner.until) {
    const remain = state.banner.until - now;
    ctx.globalAlpha = Math.min(1, remain / 350);
    ctx.fillStyle = 'rgba(8,14,22,0.55)'; ctx.fillRect(0, 330, 1280, 118);
    text(ctx, state.banner.text, 640, 372, 52, state.banner.color, 'center', 900);
    text(ctx, state.banner.sub, 640, 420, 20, '#e8f1fa', 'center', 700);
    ctx.globalAlpha = 1;
  }
  if (state.phase === 'won' || state.phase === 'lost') drawEndScreen(ctx, state);
}

function drawEndScreen(ctx, state) {
  const won = state.phase === 'won';
  ctx.fillStyle = 'rgba(6,10,18,0.72)'; ctx.fillRect(0, 0, 1280, 800);
  panel(ctx, 340, 150, 600, 470, won ? 'rgba(24,44,32,0.97)' : 'rgba(48,24,24,0.97)');
  text(ctx, won ? '🏆 VICTORY!' : '💀 DEFEAT', 640, 222, 58, won ? '#ffd54f' : '#ff8a80', 'center', 900);
  text(ctx, won ? 'The Ember Shrine burns bright again.' : 'The raiders keep the shrine… this time.',
    640, 276, 20, '#e8f1fa', 'center', 700);
  const standing = state.units.filter((u) => u.side === 'player' && u.hp > 0).length;
  const rows = [
    ['Rounds taken', String(state.round)],
    ['Heroes standing', `${standing} / 4`],
    ['Raiders defeated', `${state.kills} / 6`],
    ['Rating', won ? (standing === 4 && state.round <= 6 ? '★★★ Ember Legend' : standing >= 3 ? '★★ Shrine Warden' : '★ Pyrrhic Win') : '—'],
  ];
  rows.forEach(([k, v], i) => {
    text(ctx, k, 440, 340 + i * 48, 20, '#8fb3d9');
    text(ctx, v, 840, 340 + i * 48, 22, '#ffffff', 'right', 900);
  });
  button(ctx, UI.againBtn, '▶  PLAY AGAIN', { hot: true, size: 23 });
}
