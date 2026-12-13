// main.js — Emberfall Tactics game state and turn flow: select, move,
// attack, abilities, enemy phase, win/lose, and ?shot= staging states
// (real game states used for screenshots and demos). One job: orchestrate.

import { BOARD_X, BOARD_Y, COLS, ROWS, TILE, key, manhattan, reachableTiles, terrainAt, tileCenter, unitAt } from './board.js';
import { alive, createForces } from './units.js';
import { makeRng, resolveAttack, resolveFireball, resolveHeal } from './combat.js';
import { chooseEnemyAction } from './enemy-ai.js';
import { UI, draw, inRect } from './render.js';
import { bindInput, fitCanvas, stageTransform } from './input.js';
import { isMuted, sfx, toggleMute } from './audio.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const rng = makeRng(Number(params.get('seed')) || 20261213);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let state;
function freshState() {
  const units = createForces();
  for (const u of units) { const c = tileCenter(u.x, u.y); u.px = c.px; u.py = c.py; }
  return {
    units, phase: 'player', round: 1, selectedId: null, activeEnemyId: null,
    hover: null, cursor: { x: 4, y: 3 }, mode: 'move', abilitySpec: null,
    reach: new Map(), forecastTargetId: null, log: [], floaters: [],
    particles: [], shots: [], banner: null, hint: '', kills: 0, busy: false, token: 0,
  };
}
const sel = () => state.units.find((u) => u.id === state.selectedId) || null;
const byId = (id) => state.units.find((u) => u.id === id);

function log(line) { state.log.push(line); if (state.log.length > 40) state.log.shift(); }
function hint(s) { state.hint = s; statusEl.textContent = s; }
function banner(text, sub, color, ms = 1500) {
  state.banner = { text, sub, color, until: performance.now() + ms };
}
function floater(unit, text, color, size = 26) {
  state.floaters.push({ x: unit.px, y: unit.py - 52, text, color, size, t0: performance.now() });
}
function burst(x, y, color, n = 16) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, sp = 0.4 + rng() * 1.1;
    state.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.5,
      r: 3 + rng() * 4, color, t0: performance.now(), life: 550 + rng() * 350 });
  }
}

function select(unit) {
  state.selectedId = unit ? unit.id : null;
  state.mode = 'move'; state.abilitySpec = null; state.forecastTargetId = null;
  state.reach = unit && !unit.acted && !unit.moved ? reachableTiles(unit, state.units) : new Map();
  if (unit) { state.cursor = { x: unit.x, y: unit.y }; sfx('select'); }
}

function applyEvents(events) {
  for (const e of events) {
    log(e.text);
    if (e.type === 'hit' || e.type === 'counter') {
      floater(e.unit, `-${e.amount}`, '#ff7043', 30);
      e.unit.flash = performance.now() + 160;
      burst(e.unit.px, e.unit.py, '#ffb74d', 12); sfx('hit');
    } else if (e.type === 'miss') {
      floater(e.unit, e.text.includes('cover') ? 'MISS — cover!' : 'MISS!', '#b0bec5', 23); sfx('miss');
    } else if (e.type === 'heal') {
      floater(e.unit, `+${e.amount} HP`, '#69f0ae', 27);
      burst(e.unit.px, e.unit.py, '#69f0ae', 14); sfx('heal');
    } else if (e.type === 'death') {
      e.unit.deadAt = performance.now();
      floater(e.unit, 'KO!', '#ffd54f', 34);
      burst(e.unit.px, e.unit.py, e.unit.color, 24); sfx('death');
      if (e.unit.side === 'enemy') state.kills++;
    }
  }
}

function checkEnd() {
  if (state.phase === 'won' || state.phase === 'lost') return true;
  const heroes = alive(state.units, 'player'), raiders = alive(state.units, 'enemy');
  const seized = heroes.some((u) => terrainAt(u.x, u.y) === 'S');
  if (!raiders.length || seized) {
    state.phase = 'won'; state.selectedId = null; state.activeEnemyId = null;
    log(seized && raiders.length ? 'The shrine is seized — victory!' : 'All raiders defeated — victory!');
    sfx('victory'); return true;
  }
  if (!heroes.length) {
    state.phase = 'lost'; state.selectedId = null; state.activeEnemyId = null;
    log('The heroes have fallen.'); sfx('defeat'); return true;
  }
  return false;
}

async function animatePath(unit, path, token) {
  for (const step of path) {
    const from = { x: unit.px, y: unit.py }, to = tileCenter(step.x, step.y);
    const t0 = performance.now();
    while (performance.now() - t0 < 150) {
      if (token !== state.token) return;
      const t = (performance.now() - t0) / 150;
      unit.px = from.x + (to.px - from.x) * t;
      unit.py = from.y + (to.py - from.y) * t - Math.sin(t * Math.PI) * 7;
      await sleep(16);
    }
    unit.x = step.x; unit.y = step.y; unit.px = to.px; unit.py = to.py;
  }
  if (path.length) sfx('move');
}

async function doAttack(attacker, defender, opts = {}) {
  const token = state.token;
  const ranged = manhattan(attacker.x, attacker.y, defender.x, defender.y) > 1;
  if (ranged) {
    state.shots.push({ x1: attacker.px, y1: attacker.py - 14, x2: defender.px, y2: defender.py - 10,
      color: opts.shotColor || '#ffe082', r: opts.shotR || 5, t0: performance.now() });
    await sleep(300);
  } else {
    attacker.lungeX = Math.sign(defender.x - attacker.x) * 16;
    attacker.lungeY = Math.sign(defender.y - attacker.y) * 16;
    await sleep(170);
    attacker.lungeX = 0; attacker.lungeY = 0;
  }
  if (token !== state.token) return;
  applyEvents(resolveAttack(state.units, attacker, defender, rng, opts));
  await sleep(520);
}

function finishHeroAction(unit) {
  unit.acted = true;
  if (checkEnd()) return;
  const next = alive(state.units, 'player').find((u) => !u.acted);
  if (next) { select(next); hint(`${next.name}'s turn — blue tiles move, red ring attacks.`); }
  else { select(null); hint('All heroes acted — press END TURN (E).'); }
}

async function heroMove(unit, tile) {
  const dest = state.reach.get(key(tile.x, tile.y));
  if (!dest) return;
  state.busy = true; state.reach = new Map(); state.forecastTargetId = null;
  await animatePath(unit, dest.path, state.token);
  unit.moved = true; state.busy = false;
  log(`${unit.name} moves to ${terrainAt(unit.x, unit.y) === 'F' ? 'the forest' : terrainAt(unit.x, unit.y) === '^' ? 'high ground' : 'a new position'}.`);
  hint(`${unit.name}: click an enemy in the red ring, use ★ ability (Q), or Wait.`);
  if (checkEnd()) return;
}

async function heroAttack(unit, target, opts = {}) {
  state.busy = true; state.forecastTargetId = null;
  await doAttack(unit, target, opts);
  state.busy = false;
  finishHeroAction(unit);
}

function abilitySpecFor(unit) {
  if (unit.cls === 'Archer') return { rMin: 2, rMax: 4, aoe: false };
  if (unit.cls === 'Mage') return { rMin: 2, rMax: 3, aoe: true };
  if (unit.cls === 'Cleric') return { rMin: 0, rMax: 2, aoe: false };
  return null; // Knight: instant stance
}

async function useAbility() {
  const unit = sel();
  if (!unit || state.phase !== 'player' || unit.acted || state.busy) return;
  if (unit.ability.cd > 0) { sfx('deny'); hint(`${unit.ability.name} is ready in ${unit.ability.cd} round(s).`); return; }
  if (unit.cls === 'Knight') {
    unit.stance = true; unit.ability.cd = unit.ability.maxCd;
    log(`${unit.name} raises Shield Wall — adjacent allies take -3 damage.`);
    floater(unit, '🛡 SHIELD WALL', '#ffd54f', 24); sfx('phase');
    finishHeroAction(unit); return;
  }
  state.mode = 'ability';
  state.abilitySpec = abilitySpecFor(unit);
  hint(unit.cls === 'Mage' ? 'Fireball: click a tile in the purple ring — 3x3 blast hits everyone!'
    : unit.cls === 'Archer' ? 'Piercing Shot: click an enemy at range 2–4 (cover ignored).'
    : 'Mend: click a wounded ally within range 2.');
  sfx('select');
}

async function abilityTarget(unit, tile) {
  const spec = state.abilitySpec;
  const d = manhattan(unit.x, unit.y, tile.x, tile.y);
  if (d < spec.rMin || d > spec.rMax) { sfx('deny'); return; }
  const target = unitAt(state.units, tile.x, tile.y);
  state.busy = true;
  if (unit.cls === 'Mage') {
    const c = tileCenter(tile.x, tile.y);
    state.shots.push({ x1: unit.px, y1: unit.py - 26, x2: c.px, y2: c.py, color: '#ff6d00', r: 11, t0: performance.now() });
    sfx('fire'); await sleep(340);
    burst(c.px, c.py, '#ff6d00', 42); burst(c.px, c.py, '#ffd54f', 24);
    log(`${unit.name} hurls a Fireball!`);
    applyEvents(resolveFireball(state.units, unit, tile.x, tile.y));
    await sleep(560);
  } else if (unit.cls === 'Archer') {
    if (!target || target.side !== 'enemy') { state.busy = false; sfx('deny'); hint('Piercing Shot needs an enemy target.'); return; }
    log(`${unit.name} looses a Piercing Shot at ${target.name}!`);
    await doAttack(unit, target, { ignoreCover: true, bonusDamage: 4, shotColor: '#80cbc4' });
  } else if (unit.cls === 'Cleric') {
    if (!target || target.side !== 'player' || target.hp >= target.maxHp) {
      state.busy = false; sfx('deny'); hint('Mend needs a wounded ally.'); return;
    }
    applyEvents(resolveHeal(unit, target));
    await sleep(480);
  }
  unit.ability.cd = unit.ability.maxCd;
  state.busy = false;
  finishHeroAction(unit);
}

async function endTurn() {
  if (state.phase !== 'player' || state.busy) return;
  if (checkEnd()) return;
  state.phase = 'enemy'; select(null);
  banner('⚔ ENEMY PHASE', 'The raiders strike back…', '#ff8a80'); sfx('phase');
  log('— Enemy phase —');
  const token = state.token;
  await sleep(1150);
  const order = alive(state.units, 'enemy').sort((a, b) => b.speed - a.speed);
  for (const enemy of order) {
    if (token !== state.token || enemy.hp <= 0 || checkEnd()) return;
    state.activeEnemyId = enemy.id;
    state.cursor = { x: enemy.x, y: enemy.y };
    await sleep(420);
    const plan = chooseEnemyAction(state.units, enemy);
    if (plan.guarding) log(`${enemy.name} guards the shrine.`);
    if (plan.path.length) await animatePath(enemy, plan.path, token);
    if (plan.target && plan.target.hp > 0) await doAttack(enemy, plan.target);
    await sleep(260);
  }
  if (token !== state.token || checkEnd()) return;
  state.activeEnemyId = null;
  state.round++;
  state.phase = 'player';
  for (const u of state.units) {
    u.acted = false; u.moved = false; u.stance = false;
    if (u.ability.cd > 0) u.ability.cd--;
  }
  banner('🛡 PLAYER PHASE', `Round ${state.round} — your move, commander.`, '#69f0ae');
  log(`— Round ${state.round}: player phase —`); sfx('phase');
  const first = alive(state.units, 'player')[0];
  if (first) select(first);
  hint('Blue tiles move · red ring attacks · forest cover, hills and flanks win fights.');
}

function tileAtPoint(p) {
  const x = Math.floor((p.x - BOARD_X) / TILE), y = Math.floor((p.y - BOARD_Y) / TILE);
  return x >= 0 && y >= 0 && x < COLS && y < ROWS ? { x, y } : null;
}

function onHover(p) {
  const tile = tileAtPoint(p);
  state.hover = tile;
  const unit = sel();
  state.forecastTargetId = null;
  if (tile && unit && state.phase === 'player' && !unit.acted) {
    const target = unitAt(state.units, tile.x, tile.y);
    const d = manhattan(unit.x, unit.y, tile.x, tile.y);
    const inBasic = d >= unit.rMin && d <= unit.rMax;
    const inAbility = state.mode === 'ability' && state.abilitySpec
      && d >= state.abilitySpec.rMin && d <= state.abilitySpec.rMax;
    if (target && target.side === 'enemy' && (inBasic || inAbility)) state.forecastTargetId = target.id;
  }
}

async function onClick(p) {
  if (state.phase === 'won' || state.phase === 'lost') {
    if (inRect(p, UI.againBtn)) restart();
    return;
  }
  if (inRect(p, UI.muteBtn)) { hint(toggleMute() ? 'Sound off.' : 'Sound on.'); return; }
  if (inRect(p, UI.restartBtn)) { restart(); return; }
  if (state.phase !== 'player' || state.busy) return;
  if (inRect(p, UI.endBtn)) { endTurn(); return; }
  const unit = sel();
  if (inRect(p, UI.abilityBtn)) { useAbility(); return; }
  if (inRect(p, UI.waitBtn)) {
    if (unit && !unit.acted) { log(`${unit.name} waits.`); sfx('wait'); finishHeroAction(unit); }
    return;
  }
  const tile = tileAtPoint(p);
  if (!tile) return;
  state.cursor = tile;
  if (state.mode === 'ability' && unit) { abilityTarget(unit, tile); return; }
  const clicked = unitAt(state.units, tile.x, tile.y);
  if (clicked && clicked.side === 'player') {
    if (clicked.acted) { hint(`${clicked.name} has already acted this round.`); sfx('deny'); }
    else select(clicked);
    return;
  }
  if (clicked && clicked.side === 'enemy' && unit && !unit.acted) {
    const d = manhattan(unit.x, unit.y, clicked.x, clicked.y);
    if (d >= unit.rMin && d <= unit.rMax) { heroAttack(unit, clicked); return; }
    hint(`${clicked.name} is out of ${unit.name}'s range (${unit.rMin}–${unit.rMax}). Move closer or pick another target.`);
    sfx('deny'); return;
  }
  if (unit && !unit.acted && state.reach.has(key(tile.x, tile.y))) heroMove(unit, tile);
}

function onKey(action) {
  if (action === 'restart') { restart(); return; }
  if (action === 'mute') { hint(toggleMute() ? 'Sound off.' : 'Sound on.'); return; }
  if (state.phase !== 'player' || state.busy) return;
  const c = state.cursor;
  if (action === 'up') c.y = Math.max(0, c.y - 1);
  else if (action === 'down') c.y = Math.min(ROWS - 1, c.y + 1);
  else if (action === 'left') c.x = Math.max(0, c.x - 1);
  else if (action === 'right') c.x = Math.min(COLS - 1, c.x + 1);
  else if (action === 'confirm') {
    const ctr = tileCenter(c.x, c.y);
    onHover(ctr); onClick(ctr);
  } else if (action === 'cancel') {
    if (state.mode === 'ability') { state.mode = 'move'; state.abilitySpec = null; hint('Ability cancelled.'); }
    else select(null);
  } else if (action === 'endTurn') endTurn();
  else if (action === 'ability') useAbility();
  else if (action === 'cycle') {
    const ready = alive(state.units, 'player').filter((u) => !u.acted);
    if (ready.length) {
      const i = ready.findIndex((u) => u.id === state.selectedId);
      select(ready[(i + 1) % ready.length]);
    }
  }
  if (['up', 'down', 'left', 'right'].includes(action)) onHover(tileCenter(c.x, c.y));
}

function restart() {
  const token = (state ? state.token : 0) + 1;
  state = freshState(); state.token = token;
  setupOpening();
}

// The opening position: mid-battle at the bridge, ready to play at once.
function setupOpening() {
  log('Raiders hold the Ember Shrine across the river.');
  log('Ser Brann faces Skrit on the bridge — strike first!');
  const knight = state.units[0], goblin = state.units[4];
  select(knight);
  state.hover = { x: goblin.x, y: goblin.y };
  state.forecastTargetId = goblin.id;
  hint('Ser Brann: blue = move, red ring = attack. Click Skrit to strike!');
}

// ?shot= staging: deterministic real states for screenshots / demos.
function stageShot(name) {
  const [knight, archer, mage, cleric, goblin, orc, darkArcher, shaman, nix, boss] = state.units;
  if (name === 'cover' || name === 'play' || name === 'start') { setupOpening(); return; }
  if (name === 'aoe' || name === 'abilities') {
    goblin.hp = 11; orc.hp = 26; knight.hp = 29;
    mage.x = 4; mage.y = 5; const c = tileCenter(4, 5); mage.px = c.px; mage.py = c.py;
    log('Wren snipes Vex from the hill — high ground +2 dmg.');
    log('Mira steps up: Fireball can catch Skrit AND Ugor!');
    select(mage);
    state.mode = 'ability'; state.abilitySpec = abilitySpecFor(mage);
    state.hover = { x: 6, y: 4 }; state.cursor = { x: 6, y: 4 };
    hint('Fireball targeting: the orange 3x3 blast catches Skrit and Ugor — friendly fire is real!');
    return;
  }
  if (name === 'enemy') {
    knight.hp = 24; goblin.hp = 9; archer.hp = 22; orc.hp = 32;
    state.round = 2; state.phase = 'enemy'; state.selectedId = null;
    state.activeEnemyId = goblin.id;
    state.hover = { x: goblin.x, y: goblin.y }; state.cursor = { x: knight.x, y: knight.y };
    log('Ser Brann hits Skrit for 7 — bridge held!');
    log('Wren misses Vex — forest cover!');
    log('— Enemy phase — Skrit counterattacks!');
    banner('⚔ ENEMY PHASE', 'Skrit strikes back at Ser Brann…', '#ff8a80', 60000);
    floater(knight, '-7', '#ff7043', 32);
    floater(archer, 'MISS — cover!', '#b0bec5', 22);
    hint('Enemy phase resolves unit by unit — watch the log and the red ring.');
    return;
  }
  if (name === 'victory' || name === 'end') {
    state.round = 5; state.kills = 6; state.phase = 'won';
    for (const e of alive(state.units, 'enemy')) { e.hp = 0; e.deadAt = performance.now() - 5000; }
    knight.x = 9; knight.y = 0; let c = tileCenter(9, 0); knight.px = c.px; knight.py = c.py; knight.hp = 21;
    archer.x = 7; archer.y = 1; c = tileCenter(7, 1); archer.px = c.px; archer.py = c.py; archer.hp = 18;
    mage.x = 7; mage.y = 3; c = tileCenter(7, 3); mage.px = c.px; mage.py = c.py; mage.hp = 14;
    cleric.x = 8; cleric.y = 1; c = tileCenter(8, 1); cleric.px = c.px; cleric.py = c.py; cleric.hp = 24;
    state.selectedId = null;
    log('WARLORD GORATH falls! The shrine is seized — victory!');
    hint('Victory in 5 rounds with all heroes standing.');
    return;
  }
  setupOpening();
}

state = freshState();
stageShot(params.get('shot') || 'cover');

let dpr = fitCanvas(canvas);
window.addEventListener('resize', () => { dpr = fitCanvas(canvas); });
bindInput(canvas, { hover: onHover, click: onClick, key: onKey });
window.__emberfall = () => state; // debug/testing handle

function frame(now) {
  const { scale, ox, oy } = stageTransform(canvas, dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0d1420'; ctx.fillRect(0, 0, canvas.width / dpr, canvas.height / dpr);
  ctx.translate(ox, oy); ctx.scale(scale, scale);
  state.floaters = state.floaters.filter((f) => now - f.t0 < 1450);
  state.particles = state.particles.filter((p) => now - p.t0 < p.life);
  state.shots = state.shots.filter((s) => now - s.t0 < 320);
  draw(ctx, state, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
