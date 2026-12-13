// main.js — Emberfall Tactics v2 state and turn flow: living weather,
// status ticks, link attacks, wave 2 reinforcements, boss phase 2,
// and ?shot= staging states (real game states for screenshots/demos).
// One job: orchestrate.

import { BOARD_X, BOARD_Y, COLS, ROWS, TILE, key, manhattan, reachableTiles, terrainAt, tileCenter, unitAt } from './board.js';
import { alive, createForces, createReinforcements } from './units.js';
import { STATUS_META, makeRng, resolveAttack, resolveFireball, resolveHeal, resolveIceShard, tickStatuses, weatherForRound } from './combat.js';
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
    particles: [], shots: [], banner: null, hint: '', kills: 0, busy: false,
    token: 0, showThreat: true, telegraph: null, waveSpawned: false,
    stats: { links: 0, statuses: 0 },
  };
}
const sel = () => state.units.find((u) => u.id === state.selectedId) || null;
const weather = () => weatherForRound(state.round);

function log(line) { state.log.push(line); if (state.log.length > 40) state.log.shift(); }
function hint(s) { state.hint = s; statusEl.textContent = s; }
function banner(text, sub, color, ms = 1500) {
  state.banner = { text, sub, color, until: performance.now() + ms };
}
function floater(unit, text, color, size = 26, delay = 0) {
  state.floaters.push({ x: unit.px, y: unit.py - 52, text, color, size, t0: performance.now() + delay });
}
function burst(x, y, color, n = 16, delay = 0) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, sp = 0.4 + rng() * 1.1;
    state.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.5,
      r: 3 + rng() * 4, color, t0: performance.now() + delay, life: 900 + rng() * 500 });
  }
}

function select(unit) {
  state.selectedId = unit ? unit.id : null;
  state.mode = 'move'; state.abilitySpec = null; state.forecastTargetId = null;
  state.reach = unit && !unit.acted && !unit.moved ? reachableTiles(unit, state.units) : new Map();
  if (unit) { state.cursor = { x: unit.x, y: unit.y }; sfx('select'); }
}

function checkEnrage() {
  const boss = state.units.find((u) => u.boss);
  if (!boss || boss.hp <= 0 || boss.enraged || boss.hp > boss.maxHp / 2) return;
  boss.enraged = true;
  boss.power += 4; boss.move += 1; boss.armor = Math.max(0, boss.armor - 1);
  log('⚠ WARLORD GORATH ENRAGES — PHASE 2! His slam splashes, his guard drops.');
  floater(boss, '⚠ PHASE 2!', '#ff5252', 30);
  burst(boss.px, boss.py, '#ff5252', 30);
  if (state.phase !== 'won' && state.phase !== 'lost') {
    banner('⚠ GORATH — PHASE 2', 'Enraged: +4 power, +1 move, slam splashes adjacent heroes', '#ff8a80', 1600);
  }
  sfx('phase');
}

function applyEvents(events) {
  for (const e of events) {
    log(e.text);
    if (e.type === 'hit' || e.type === 'counter' || e.type === 'splash') {
      floater(e.unit, `-${e.amount}`, '#ff7043', 30);
      e.unit.flash = performance.now() + 160;
      burst(e.unit.px, e.unit.py, '#ffb74d', 12); sfx('hit');
    } else if (e.type === 'link') {
      state.stats.links++;
      floater(e.unit, `🔗 LINK -${e.amount}`, '#ffd54f', 24);
      burst(e.unit.px, e.unit.py, '#ffd54f', 10); sfx('hit');
    } else if (e.type === 'status') {
      state.stats.statuses++;
      const meta = STATUS_META[e.kind];
      floater(e.unit, `${meta.icon} ${meta.label}!`, meta.color, 23);
      burst(e.unit.px, e.unit.py, meta.color, 12); sfx('phase');
    } else if (e.type === 'tick') {
      floater(e.unit, `${STATUS_META[e.kind].icon} -${e.amount}`, STATUS_META[e.kind].color, 24);
      e.unit.flash = performance.now() + 140;
    } else if (e.type === 'miss') {
      floater(e.unit, e.text.includes('cover') ? 'MISS — cover!'
        : e.text.includes('rain') ? 'MISS — rain!'
        : e.text.includes('fog') ? 'MISS — fog!' : 'MISS!', '#b0bec5', 23);
      sfx('miss');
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
  checkEnrage();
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
  const events = opts.ice
    ? resolveIceShard(state.units, attacker, defender, rng, weather())
    : resolveAttack(state.units, attacker, defender, rng, { ...opts, weather: weather() });
  applyEvents(events);
  await sleep(520);
}

function finishHeroAction(unit) {
  unit.acted = true;
  if (checkEnd()) return;
  const next = alive(state.units, 'player').find((u) => !u.acted);
  if (next) { select(next); hint(`${next.name}'s turn — blue tiles move, red ring attacks, magenta = enemy threat.`); }
  else { select(null); hint('All heroes acted — press END TURN (E).'); }
}

async function heroMove(unit, tile) {
  const dest = state.reach.get(key(tile.x, tile.y));
  if (!dest) return;
  state.busy = true; state.reach = new Map(); state.forecastTargetId = null;
  await animatePath(unit, dest.path, state.token);
  unit.moved = true; state.busy = false;
  const t = terrainAt(unit.x, unit.y);
  log(`${unit.name} moves to ${t === 'F' ? 'the forest' : t === '^' || t === 'T' ? 'high ground'
    : t === 'L' ? 'a lava vent — it will burn!' : t === 'M' ? 'the marsh' : 'a new position'}.`);
  hint(`${unit.name}: click an enemy in the red ring, use ★ ability (Q), or Wait. Stand beside a foe to LINK.`);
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
  if (unit.cls === 'Frost Adept') return { rMin: 2, rMax: 3, aoe: false };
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
  hint(unit.cls === 'Mage' ? 'Fireball: click a tile in the purple ring — 3x3 blast + BURN, friendly fire is real!'
    : unit.cls === 'Archer' ? 'Piercing Shot: click an enemy at range 2–4 (cover ignored).'
    : unit.cls === 'Frost Adept' ? 'Ice Shard: click an enemy at range 2–3 — FREEZE makes it skip a turn.'
    : 'Mend: click a wounded or statused ally within range 2 (heals + cleanses).');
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
    log(`${unit.name} hurls a Fireball${weather().id === 'storm' ? ' — the Ember Storm feeds it!' : weather().id === 'rain' ? ' — rain douses it.' : '!'}`);
    applyEvents(resolveFireball(state.units, unit, tile.x, tile.y, weather()));
    await sleep(560);
  } else if (unit.cls === 'Archer') {
    if (!target || target.side !== 'enemy') { state.busy = false; sfx('deny'); hint('Piercing Shot needs an enemy target.'); return; }
    log(`${unit.name} looses a Piercing Shot at ${target.name}!`);
    await doAttack(unit, target, { ignoreCover: true, bonusDamage: 4, shotColor: '#80cbc4' });
  } else if (unit.cls === 'Frost Adept') {
    if (!target || target.side !== 'enemy') { state.busy = false; sfx('deny'); hint('Ice Shard needs an enemy target.'); return; }
    log(`${unit.name} shards ${target.name} with ice!`);
    await doAttack(unit, target, { ice: true, shotColor: '#81d4fa', shotR: 7 });
  } else if (unit.cls === 'Cleric') {
    const statused = target && ['burn', 'poison', 'freeze'].some((k) => target.status[k] > 0);
    if (!target || target.side !== 'player' || (target.hp >= target.maxHp && !statused)) {
      state.busy = false; sfx('deny'); hint('Mend needs a wounded or statused ally.'); return;
    }
    applyEvents(resolveHeal(unit, target));
    await sleep(480);
  }
  unit.ability.cd = unit.ability.maxCd;
  state.busy = false;
  finishHeroAction(unit);
}

function spawnWave() {
  state.waveSpawned = true;
  for (const u of createReinforcements()) {
    let y = u.y;
    while (unitAt(state.units, u.x, y) && y < ROWS - 1) y++;
    while (unitAt(state.units, u.x, y) && y > 0) y--;
    u.y = y;
    const c = tileCenter(u.x, u.y); u.px = c.px; u.py = c.py;
    state.units.push(u);
    floater(u, 'WAVE 2!', '#ff8a80', 24);
    burst(u.px, u.py, '#ff8a80', 16);
  }
  log('⚠ Wave 2: Pik and the Ash Hound arrive at the east edge!');
}

async function endTurn() {
  if (state.phase !== 'player' || state.busy) return;
  if (checkEnd()) return;
  state.phase = 'enemy'; select(null);
  banner('⚔ ENEMY PHASE', `${weather().icon} ${weather().name} — the raiders strike back…`, '#ff8a80');
  log('— Enemy phase —');
  const token = state.token;
  await sleep(1150);
  applyEvents(tickStatuses(state.units, 'enemy', weather()));
  if (checkEnd()) return;
  const order = alive(state.units, 'enemy').sort((a, b) => b.speed - a.speed);
  for (const enemy of order) {
    if (token !== state.token || enemy.hp <= 0 || checkEnd()) return;
    state.activeEnemyId = enemy.id;
    state.cursor = { x: enemy.x, y: enemy.y };
    await sleep(420);
    if (enemy.status.freeze > 0) {
      enemy.status.freeze--;
      log(`${enemy.name} is FROZEN and skips its turn!`);
      floater(enemy, '❄ FROZEN — skips!', '#81d4fa', 23);
      sfx('deny'); await sleep(520); continue;
    }
    const plan = chooseEnemyAction(state.units, enemy, weather());
    if (plan.guarding) log(`${enemy.name} guards the shrine.`);
    if (plan.path.length) await animatePath(enemy, plan.path, token);
    if (plan.target && plan.target.hp > 0) {
      if (enemy.enraged && manhattan(enemy.x, enemy.y, plan.target.x, plan.target.y) === 1) {
        const t = plan.target;
        state.telegraph = { label: '💥 SHRINE SLAM',
          tiles: [{ x: t.x, y: t.y }, { x: t.x + 1, y: t.y }, { x: t.x - 1, y: t.y },
            { x: t.x, y: t.y + 1 }, { x: t.x, y: t.y - 1 }] };
        await sleep(650);
        state.telegraph = null;
      }
      await doAttack(enemy, plan.target);
    }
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
  if (state.round === 3 && !state.waveSpawned) spawnWave();
  applyEvents(tickStatuses(state.units, 'player', weather()));
  for (const hero of alive(state.units, 'player')) {
    if (hero.status.freeze > 0) {
      hero.status.freeze--; hero.acted = true;
      log(`${hero.name} is FROZEN and loses this turn!`);
      floater(hero, '❄ FROZEN — skips!', '#81d4fa', 23);
    }
  }
  if (checkEnd()) return;
  const w = weather();
  banner(`${w.icon} ${w.name.toUpperCase()}`, `Round ${state.round} — ${w.desc}`, '#ffd54f');
  log(`— Round ${state.round}: ${w.name} (${w.desc}) —`);
  sfx('phase');
  const first = alive(state.units, 'player').find((u) => !u.acted);
  if (first) select(first);
  hint('Blue = move · red ring = attack · magenta = threat (T) · ally beside a foe = LINK +3.');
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
  if (action === 'threat') {
    state.showThreat = !state.showThreat;
    hint(state.showThreat ? 'Threat overlay ON — magenta tiles are where raiders can strike.'
      : 'Threat overlay OFF (T to show).');
    return;
  }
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
  log('☀️ Clear Dawn. Raiders hold the Ember Shrine across the river.');
  log('Weather turns each round: Rain → Ember Storm → Fog. Wave 2 lands round 3!');
  log('Ser Brann faces Skrit on the bridge — strike first!');
  const knight = state.units[0], goblin = state.units[5];
  select(knight);
  state.hover = { x: goblin.x, y: goblin.y };
  state.forecastTargetId = goblin.id;
  hint('Ser Brann: blue = move, red ring = attack, magenta = threat. Click Skrit to strike!');
}

// ?shot= staging: deterministic real states for screenshots / demos.
function place(u, x, y, hp, status = {}) {
  u.x = x; u.y = y; if (hp !== undefined) u.hp = hp;
  Object.assign(u.status, status);
  const c = tileCenter(x, y); u.px = c.px; u.py = c.py;
}
function addWave(pikPos, houndPos) {
  state.waveSpawned = true;
  const [pik, hound] = createReinforcements();
  place(pik, pikPos[0], pikPos[1]); place(hound, houndPos[0], houndPos[1]);
  state.units.push(pik, hound);
  return [pik, hound];
}

function stageShot(name) {
  const [knight, archer, mage, cleric, frost, goblin, golem, orc, darkArcher, shaman, nix, boss] = state.units;
  if (name === 'play' || name === 'start') { setupOpening(); return; }
  if (name === 'cover') {
    // Round 3, Ember Storm: wave 2 just landed, statuses burning,
    // a LINK strike teed up on the frozen, poisoned goblin.
    state.round = 3; state.stats = { links: 2, statuses: 3 };
    place(knight, 6, 3, 26, { poison: 1 });
    place(frost, 4, 3, 21);
    place(archer, 2, 2, 22);
    place(mage, 3, 5, 17);
    place(cleric, 4, 4, 24);
    place(goblin, 5, 3, 9, { freeze: 1, poison: 2 });
    place(golem, 7, 2, 34, { burn: 1 });
    place(darkArcher, 6, 2, 20);
    place(orc, 8, 4, 20, { burn: 2 });
    place(shaman, 8, 5, 22);
    place(nix, 6, 6, 12);
    place(boss, 8, 0, 44);
    addWave([9, 3], [9, 6]);
    log('⚠ Wave 2: Pik and the Ash Hound arrive at the east edge!');
    log('Siv froze Skrit solid — he skips the enemy phase.');
    log('Ugor burns (🔥 4/turn in the storm) · Ser Brann is poisoned.');
    select(knight);
    state.hover = { x: goblin.x, y: goblin.y };
    state.cursor = { x: goblin.x, y: goblin.y };
    state.forecastTargetId = goblin.id;
    hint('LINK ready: Siv stands beside Skrit — Brann strikes for +3 and Siv chips 2 more!');
    return;
  }
  if (name === 'aoe' || name === 'abilities') {
    // Ember Storm fireball: 3 raiders in the blast — and Brann.
    state.round = 3; state.stats = { links: 1, statuses: 2 };
    place(mage, 4, 4, 20);
    place(knight, 6, 4, 26, { poison: 1 });
    place(frost, 4, 3, 21);
    place(archer, 2, 2, 22);
    place(cleric, 4, 5, 24);
    place(goblin, 5, 3, 11);
    place(golem, 6, 3, 34);
    place(darkArcher, 6, 2, 20);
    place(orc, 8, 4, 20, { burn: 2 });
    place(shaman, 8, 5, 22);
    place(nix, 6, 6, 12, { freeze: 1 });
    place(boss, 8, 0, 44);
    addWave([9, 3], [9, 6]);
    log('Mira steps up: the storm-fed Fireball catches three raiders!');
    log('Nix is frozen at the ford · Ugor is already burning.');
    select(mage);
    state.mode = 'ability'; state.abilitySpec = abilitySpecFor(mage);
    state.hover = { x: 6, y: 3 }; state.cursor = { x: 6, y: 3 };
    hint('Fireball targeting: orange 3x3 blast + BURN — but Brann is inside it. Friendly fire is real!');
    return;
  }
  if (name === 'enemy') {
    // Fog round, enemy phase: enraged Gorath telegraphs his slam.
    state.round = 4; state.phase = 'enemy'; state.kills = 3;
    state.stats = { links: 3, statuses: 5 };
    place(boss, 7, 2, 17); boss.enraged = true; boss.power += 4; boss.move += 1; boss.armor -= 1;
    place(knight, 7, 3, 18, { poison: 2 });
    place(cleric, 8, 3, 20);
    place(archer, 2, 2, 22);
    place(mage, 3, 5, 15, { burn: 1 });
    place(frost, 4, 3, 21);
    place(golem, 6, 3, 22);
    place(darkArcher, 6, 2, 20);
    place(orc, 8, 4, 14);
    place(shaman, 8, 5, 22);
    for (const dead of [goblin, nix]) { dead.hp = 0; dead.deadAt = performance.now() - 5000; }
    const [pik] = addWave([9, 3], [9, 6]);
    pik.hp = 0; pik.deadAt = performance.now() - 5000;
    state.selectedId = null;
    state.activeEnemyId = boss.id;
    state.hover = { x: boss.x, y: boss.y }; state.cursor = { x: knight.x, y: knight.y };
    state.telegraph = { label: '💥 SHRINE SLAM',
      tiles: [{ x: 7, y: 3 }, { x: 8, y: 3 }, { x: 6, y: 3 }, { x: 7, y: 4 }, { x: 7, y: 2 }] };
    log('Gorath ENRAGED at half HP — PHASE 2!');
    log('☠ Poison ticks on Ser Brann · Wren misses in the fog.');
    log('— Enemy phase — the slam is telegraphed: move Lio!');
    floater(knight, '-9', '#ff7043', 32, 60);
    floater(cleric, '☠ -2', '#aeea00', 23, 60);
    floater(archer, 'MISS — fog!', '#b0bec5', 22, 60);
    hint('Enemy phase resolves unit by unit — telegraphs show where the slam lands.');
    return;
  }
  if (name === 'victory' || name === 'end') {
    state.round = 5; state.kills = 9; state.waveSpawned = true;
    state.phase = 'won'; state.stats = { links: 4, statuses: 7 };
    for (const e of alive(state.units, 'enemy')) { e.hp = 0; e.deadAt = performance.now() - 5000; }
    addWave([9, 3], [9, 6]);
    for (const e of alive(state.units, 'enemy')) { e.hp = 0; e.deadAt = performance.now() - 5000; }
    place(knight, 9, 0, 21);
    place(archer, 7, 0, 18);
    place(frost, 7, 1, 16);
    place(cleric, 8, 2, 24);
    place(mage, 7, 3, 14);
    state.selectedId = null;
    log('WARLORD GORATH falls! The shrine is seized — victory!');
    hint('Victory in 5 rounds: 4 link attacks, 7 statuses, all heroes standing.');
    for (const [x, y, c] of [[9, 0, '#ffd54f'], [7, 1, '#69f0ae'], [8, 2, '#81d4fa'], [7, 3, '#ce93d8']]) {
      const ctr = tileCenter(x, y);
      burst(ctr.px, ctr.py - 20, c, 26, 300);
    }
    return;
  }
  setupOpening();
}

state = freshState();
if (params.get('shot')) stageShot(params.get('shot'));
else setupOpening();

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
