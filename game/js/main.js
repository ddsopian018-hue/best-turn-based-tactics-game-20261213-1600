// main.js — Emberfall Tactics v3: a 3-map campaign (seize the shrine →
// defend the Ember Gate → defeat the 3-phase Warlord), relic draft and
// hero level-ups between maps, living weather, status ticks, link
// attacks, exploding imps, and ?shot= staging states (real game states
// for screenshots/demos). One job: orchestrate.

import { BOARD_X, BOARD_Y, COLS, MAPS, ROWS, TILE, currentMap, gateTile, key, manhattan, reachableTiles, setMapIndex, terrainAt, tileCenter, unitAt } from './board.js';
import { HERO_DEPLOY, alive, createHeroes, createMapEnemies, createSummons, createWave } from './units.js';
import { RELIC_POOL, STATUS_META, explodeImp, hasRelic, makeRng, resolveAttack, resolveFireball, resolveHeal, resolveIceShard, setActiveRelics, tickStatuses, weatherForRound } from './combat.js';
import { chooseEnemyAction } from './enemy-ai.js';
import { RELIC_CARDS, UI, draw, inRect } from './render.js';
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
  setMapIndex(0);
  setActiveRelics([]);
  const heroes = createHeroes();
  const s = {
    heroes, units: [], phase: 'player', round: 1, selectedId: null, activeEnemyId: null,
    hover: null, cursor: { x: 4, y: 3 }, mode: 'move', abilitySpec: null,
    reach: new Map(), forecastTargetId: null, log: [], floaters: [],
    particles: [], shots: [], banner: null, hint: '', kills: 0, busy: false,
    token: 0, showThreat: true, telegraph: null, waveSpawned: false,
    mapIndex: 0, relics: [], draft: null, gateHp: 0, gateMaxHp: 0,
    phoenixUsed: false, totalRounds: 0,
    stats: { links: 0, statuses: 0, totalKills: 0 },
  };
  return s;
}

// Deploy the (persistent, levelling) heroes and this map's raiders.
function loadMap(mapIndex) {
  state.mapIndex = mapIndex;
  setMapIndex(mapIndex);
  const map = MAPS[mapIndex];
  state.round = 1; state.phase = 'player'; state.waveSpawned = false;
  state.kills = 0; state.phoenixUsed = false; state.telegraph = null;
  state.activeEnemyId = null; state.forecastTargetId = null; state.mode = 'move';
  state.gateMaxHp = map.gateHp || 0;
  state.gateHp = state.gateMaxHp;
  state.heroes.forEach((h, i) => {
    const [x, y] = HERO_DEPLOY[mapIndex][i];
    h.x = x; h.y = y;
    h.status = { burn: 0, poison: 0, freeze: 0 };
    h.acted = false; h.moved = false; h.stance = false; h.ability.cd = 0;
    h.deadAt = 0; h.flash = 0; h.lungeX = 0; h.lungeY = 0;
    const c = tileCenter(x, y); h.px = c.px; h.py = c.py;
  });
  const enemies = createMapEnemies(mapIndex);
  for (const u of enemies) { const c = tileCenter(u.x, u.y); u.px = c.px; u.py = c.py; }
  state.units = [...state.heroes, ...enemies];
  state.cursor = { x: state.heroes[0].x, y: state.heroes[0].y };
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

function checkBossPhases() {
  const boss = state.units.find((u) => u.boss);
  if (!boss || boss.hp <= 0) return;
  if (!boss.enraged && boss.hp <= boss.maxHp / 2) {
    boss.enraged = true;
    boss.power += 4; boss.move += 1; boss.armor = Math.max(0, boss.armor - 1);
    log('⚠ WARLORD GORATH ENRAGES — PHASE 2! His slam splashes, his guard drops.');
    floater(boss, '⚠ PHASE 2!', '#ff5252', 30);
    burst(boss.px, boss.py, '#ff5252', 30);
    if (state.phase !== 'won' && state.phase !== 'lost') {
      banner('⚠ GORATH — PHASE 2', 'Enraged: +4 power, +1 move, slam splashes heroes beside his target', '#ff8a80', 1600);
    }
    sfx('phase');
  }
  if (boss.enraged && !boss.phase3 && boss.hp <= boss.maxHp / 4) {
    boss.phase3 = true;
    boss.power += 2;
    log('⚠⚠ PHASE 3 — EMBER NOVA! Gorath summons 2 Cinder Imps; heroes beside him burn for 5.');
    floater(boss, '⚠ PHASE 3 — NOVA!', '#ff1744', 30);
    burst(boss.px, boss.py, '#ff6d00', 44);
    for (const imp of createSummons(boss)) {
      // Nudge to a free neighbouring tile if his flank is occupied/blocked.
      const spots = [[imp.x, imp.y], [boss.x, boss.y + 1], [boss.x - 1, boss.y + 1],
        [boss.x + 1, boss.y + 1], [boss.x, boss.y - 1], [boss.x - 2, boss.y], [boss.x + 2, boss.y]];
      const free = spots.find(([x, y]) => x >= 0 && x < COLS && y >= 0 && y < ROWS
        && terrainAt(x, y) !== '#' && terrainAt(x, y) !== '~' && terrainAt(x, y) !== 'G'
        && !unitAt(state.units, x, y));
      if (!free) continue;
      [imp.x, imp.y] = free;
      const c = tileCenter(imp.x, imp.y); imp.px = c.px; imp.py = c.py;
      state.units.push(imp);
      floater(imp, 'SUMMONED!', '#ff8a65', 22);
      burst(imp.px, imp.py, '#ff6d00', 18);
    }
    if (state.phase !== 'won' && state.phase !== 'lost') {
      banner('⚠⚠ GORATH — PHASE 3', 'Ember Nova: heroes beside Gorath take 5 · 2 Cinder Imps summoned!', '#ff5252', 1700);
    }
    sfx('phase');
  }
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
    } else if (e.type === 'explode') {
      floater(e.unit, '💥 BURST!', '#ff6d00', 28);
      burst(e.unit.px, e.unit.py, '#ff6d00', 36); sfx('fire');
    } else if (e.type === 'death') {
      e.unit.deadAt = performance.now();
      floater(e.unit, 'KO!', '#ffd54f', 34);
      burst(e.unit.px, e.unit.py, e.unit.color, 24); sfx('death');
      if (e.unit.side === 'enemy') { state.kills++; state.stats.totalKills++; }
      // Phoenix Feather relic: first fallen hero each map rises again.
      if (e.unit.side === 'player' && hasRelic('phoenix-feather') && !state.phoenixUsed) {
        state.phoenixUsed = true;
        e.unit.hp = Math.ceil(e.unit.maxHp / 2);
        e.unit.deadAt = 0;
        log(`🪶 PHOENIX FEATHER! ${e.unit.name} rises at ${e.unit.hp} HP!`);
        floater(e.unit, '🪶 PHOENIX!', '#ffd54f', 28);
        burst(e.unit.px, e.unit.py, '#ffd54f', 30); sfx('heal');
      }
      // Cinder Imps burst on death — chains into other imps.
      if (e.unit.cls === 'Cinder Imp' && !e.unit.exploded) {
        e.unit.exploded = true;
        applyEvents(explodeImp(state.units, e.unit));
      }
    }
  }
  checkBossPhases();
}

// Per-map objectives: map 1 seize/rout · map 2 defend the gate 6 rounds
// (or rout) · map 3 defeat Gorath. Clearing maps 1-2 opens the relic draft.
function checkEnd() {
  if (['won', 'lost', 'relic'].includes(state.phase)) return true;
  const heroes = alive(state.units, 'player'), raiders = alive(state.units, 'enemy');
  const map = currentMap();
  if (!heroes.length || (map.objective === 'defend' && state.gateHp <= 0)) {
    state.phase = 'lost'; state.selectedId = null; state.activeEnemyId = null;
    log(state.gateHp <= 0 && heroes.length ? 'The Ember Gate has fallen!' : 'The heroes have fallen.');
    sfx('defeat'); return true;
  }
  const boss = state.units.find((u) => u.boss);
  const cleared = map.objective === 'seize'
    ? (!raiders.length || heroes.some((u) => terrainAt(u.x, u.y) === 'S'))
    : map.objective === 'defend'
      ? (!raiders.length || state.round > map.surviveRounds)
      : (boss && boss.hp <= 0);
  if (!cleared) return false;
  state.totalRounds += state.round;
  if (state.mapIndex >= 2) {
    state.phase = 'won'; state.selectedId = null; state.activeEnemyId = null;
    log('WARLORD GORATH falls! The campaign is won!');
    sfx('victory'); return true;
  }
  openRelicDraft();
  return true;
}

// Between maps: heroes level up and rest, then draft 1 relic of 3.
function openRelicDraft() {
  state.phase = 'relic'; state.selectedId = null; state.activeEnemyId = null;
  const pool = RELIC_POOL.filter((r) => !state.relics.includes(r.id));
  const draft = [];
  while (draft.length < 3 && pool.length) {
    draft.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  state.draft = draft;
  log(`🏆 ${currentMap().name} cleared! Heroes level up — choose a relic.`);
  sfx('victory');
}

function chooseRelic(i) {
  if (state.phase !== 'relic' || !state.draft || !state.draft[i]) return;
  const relic = state.draft[i];
  state.relics.push(relic.id);
  setActiveRelics(state.relics);
  state.draft = null;
  // Level up + rest: +3 max HP, +1 power, full heal; the fallen are
  // carried onward and wake at half HP.
  for (const h of state.heroes) {
    const fallen = h.hp <= 0;
    h.level++; h.maxHp += 3; h.power += 1;
    if (relic.id === 'ember-heart') h.maxHp += 4;
    if (relic.id === 'storm-boots') h.move += 1;
    if (relic.id === 'shrine-aegis') h.armor += 2;
    if (relic.id === 'swift-sigil') h.ability.maxCd = Math.max(1, h.ability.maxCd - 1);
    h.hp = fallen ? Math.ceil(h.maxHp / 2) : h.maxHp;
  }
  log(`${relic.icon} Relic claimed: ${relic.name}. Heroes reach level ${state.heroes[0].level}!`);
  loadMap(state.mapIndex + 1);
  const map = currentMap();
  banner(`🗺 MAP ${state.mapIndex + 1}/3 — ${map.name.toUpperCase()}`,
    `${map.objectiveText} · relic: ${relic.icon} ${relic.name}`, '#ffd54f', 1900);
  log(`— Map ${state.mapIndex + 1}/3: ${map.name}. ${map.objectiveText}.`);
  log('☀️ Clear Dawn. Weather turns each round: Rain → Ember Storm → Fog.');
  select(state.heroes.find((h) => h.hp > 0) || null);
  hint(`${map.name}: blue = move · red ring = attack · magenta = threat (T) · ally beside a foe = LINK.`);
  sfx('phase');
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
  hint(`${unit.name}: click an enemy in the red ring, use ★ ability (Q), or Wait. Ally beside a foe = LINK. Imps explode!`);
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
  const wave = createWave(state.mapIndex);
  for (const u of wave) {
    let y = u.y;
    while (unitAt(state.units, u.x, y) && y < ROWS - 1) y++;
    while (unitAt(state.units, u.x, y) && y > 0) y--;
    u.y = y;
    const c = tileCenter(u.x, u.y); u.px = c.px; u.py = c.py;
    state.units.push(u);
    floater(u, 'WAVE 2!', '#ff8a80', 24);
    burst(u.px, u.py, '#ff8a80', 16);
  }
  if (wave.length) log(`⚠ Wave 2: ${wave.map((u) => u.name).join(', ')} arrive at the east edge!`);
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
    const plan = chooseEnemyAction(state.units, enemy, weather(), state.gateHp);
    if (plan.guarding) log(`${enemy.name} guards the arena.`);
    if (plan.path.length) await animatePath(enemy, plan.path, token);
    if (plan.gate && state.gateHp > 0) {
      const gate = gateTile();
      enemy.lungeX = Math.sign(gate.x - enemy.x) * 16;
      enemy.lungeY = Math.sign(gate.y - enemy.y) * 16;
      await sleep(200);
      enemy.lungeX = 0; enemy.lungeY = 0;
      const dmg = Math.max(1, enemy.power - 2); // gate armor 2
      state.gateHp = Math.max(0, state.gateHp - dmg);
      log(`${enemy.name} batters the Ember Gate for ${dmg}! Gate ${state.gateHp}/${state.gateMaxHp} HP.`);
      const gc = tileCenter(gate.x, gate.y);
      state.floaters.push({ x: gc.px, y: gc.py - 52, text: `🚪 -${dmg}`, color: '#ff8a80', size: 27, t0: performance.now() });
      burst(gc.px, gc.py, '#ffb74d', 16); sfx('hit');
      await sleep(480);
    } else if (plan.target && plan.target.hp > 0) {
      if (enemy.enraged && manhattan(enemy.x, enemy.y, plan.target.x, plan.target.y) === 1) {
        const c = enemy.phase3 ? enemy : plan.target;
        state.telegraph = { label: enemy.phase3 ? '💥 EMBER NOVA' : '💥 SHRINE SLAM',
          tiles: [{ x: c.x, y: c.y }, { x: c.x + 1, y: c.y }, { x: c.x - 1, y: c.y },
            { x: c.x, y: c.y + 1 }, { x: c.x, y: c.y - 1 }] };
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
    if (u.ability.cd > 0) {
      u.ability.cd--;
      if (terrainAt(u.x, u.y) === 'R' && u.ability.cd > 0) { // Rune Circle
        u.ability.cd--;
        log(`✨ ${u.name} stands in a Rune Circle — ${u.ability.name} recharges faster!`);
      }
    }
  }
  if (checkEnd()) return; // survived the gate defence?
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
  if (state.phase === 'relic') {
    const i = RELIC_CARDS.findIndex((r) => inRect(p, r));
    if (i >= 0) chooseRelic(i);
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
  if (action.startsWith('relic')) { chooseRelic(Number(action.slice(5)) - 1); return; }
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
  loadMap(0);
  setupOpening();
}

// The opening position: map 1 of 3, mid-battle at the bridge, with the
// campaign hook (3 maps, relic draft, levelling) in the first log lines.
function setupOpening() {
  log('🗺 CAMPAIGN 1/3 — Bridge of Embers. Then: Ashen Gate, Warlord\'s Arena.');
  log('Clear a map: heroes LEVEL UP and draft 1 relic of 3. 27 raiders total!');
  log('☀️ Clear Dawn. Weather turns: Rain → Ember Storm → Fog. Wave 2 round 3!');
  const knight = state.heroes[0];
  const goblin = state.units.find((u) => u.name === 'Skrit');
  select(knight);
  state.hover = { x: goblin.x, y: goblin.y };
  state.forecastTargetId = goblin.id;
  hint('Map 1/3: Ser Brann faces Skrit on the bridge — click Skrit to strike! Seize the shrine or rout 9 raiders.');
}

// ?shot= staging: deterministic real states for screenshots / demos.
function place(u, x, y, hp, status = {}) {
  u.x = x; u.y = y; if (hp !== undefined) u.hp = hp;
  Object.assign(u.status, status);
  const c = tileCenter(x, y); u.px = c.px; u.py = c.py;
}
function addWave() {
  state.waveSpawned = true;
  const wave = createWave(state.mapIndex);
  for (const u of wave) {
    const c = tileCenter(u.x, u.y); u.px = c.px; u.py = c.py;
    state.units.push(u);
  }
  return wave;
}
const byName = (n) => state.units.find((u) => u.name === n);
const byCls = (c) => state.units.find((u) => u.cls === c);

// Simulate campaign progression for a staged shot: level-ups and relic
// stat effects applied exactly as chooseRelic applies them.
function stageCampaign(mapIndex, relicIds, level) {
  state.relics = relicIds.slice();
  setActiveRelics(state.relics);
  for (const h of state.heroes) {
    h.level = level;
    h.maxHp += 3 * (level - 1); h.power += level - 1;
    if (relicIds.includes('ember-heart')) h.maxHp += 4;
    if (relicIds.includes('storm-boots')) h.move += 1;
    if (relicIds.includes('shrine-aegis')) h.armor += 2;
    if (relicIds.includes('swift-sigil')) h.ability.maxCd = Math.max(1, h.ability.maxCd - 1);
    h.hp = h.maxHp;
  }
  loadMap(mapIndex);
}

function stageShot(name) {
  const [knight, archer, mage, cleric, frost] = state.heroes;
  if (name === 'play' || name === 'start') { loadMap(0); setupOpening(); return; }
  if (name === 'cover') {
    // Map 2/3 Ashen Gate, round 3 Ember Storm: Lv2 heroes with the Link
    // Sigil defend the battered gate; a +5 LINK strike is teed up on the
    // gatebreaker orc, shielded by the Grave Warden's aura, an imp about
    // to burst beside the knight, wave 2 just landed.
    stageCampaign(1, ['link-sigil'], 2);
    state.round = 3; state.kills = 2; state.gateHp = 29;
    state.stats = { links: 3, statuses: 4, totalKills: 11 };
    const orc = byCls('Orc Brute'), warden = byCls('Grave Warden'), imp = byCls('Cinder Imp');
    place(knight, 5, 3, 31, { poison: 1 });       // on the Rune Circle
    place(frost, 6, 4, 24);
    place(archer, 2, 2, 25);
    place(mage, 3, 4, 20);
    place(cleric, 2, 4, 27);
    place(orc, 6, 3, 21, { burn: 2 });
    place(warden, 6, 2, 26);
    place(imp, 5, 2, 8);
    place(byCls('Golem'), 7, 4, 34, { burn: 1 });
    place(byCls('Dark Archer'), 8, 2, 20);
    place(byCls('Shaman'), 8, 5, 22);
    place(byCls('Skirmisher'), 6, 6, 12, { freeze: 1 });
    place(byName('Skrit'), 7, 6, 16);
    addWave();
    log('🗺 CAMPAIGN 2/3 — Ashen Gate: survive 6 rounds, gate 29/36 HP!');
    log('⚠ Wave 2: Ash Hound, Cinder Imp and Pik arrive at the east edge!');
    log('🔗 Link Sigil relic · heroes Lv2 · Ugor burns, Nix is frozen.');
    select(knight);
    state.hover = { x: orc.x, y: orc.y };
    state.cursor = { x: orc.x, y: orc.y };
    state.forecastTargetId = orc.id;
    hint('LINK +5 ready (Siv beside Ugor) — but Warden Aura -2, and the imp beside Brann will EXPLODE!');
    return;
  }
  if (name === 'relic') {
    // Map 1 cleared: level-up + relic draft of 3, next map previewed.
    stageCampaign(0, [], 1);
    state.round = 5; state.kills = 9; state.waveSpawned = true;
    state.stats = { links: 4, statuses: 6, totalKills: 9 };
    for (const e of alive(state.units, 'enemy')) { e.hp = 0; e.deadAt = performance.now() - 5000; }
    addWave();
    for (const e of alive(state.units, 'enemy')) { e.hp = 0; e.deadAt = performance.now() - 5000; }
    place(knight, 9, 0, 21);
    place(archer, 7, 0, 18);
    place(frost, 7, 1, 16);
    place(cleric, 8, 2, 24);
    place(mage, 7, 3, 14);
    log('The Ember Shrine is seized — Bridge of Embers cleared!');
    openRelicDraft();
    state.draft = ['link-sigil', 'phoenix-feather', 'ember-heart']
      .map((id) => RELIC_POOL.find((r) => r.id === id));
    hint('Map cleared! Heroes level up — draft 1 relic of 3 (click or keys 1-3).');
    return;
  }
  if (name === 'boss') {
    // Map 3/3 Warlord's Arena: Gorath at phase 3, imps summoned, the
    // Ember Nova telegraphed around him in the fog.
    stageCampaign(2, ['link-sigil', 'phoenix-feather'], 3);
    state.round = 4; state.phase = 'enemy'; state.kills = 3;
    state.stats = { links: 8, statuses: 12, totalKills: 23 };
    const boss = byCls('Boss');
    place(boss, 5, 0, 12);
    boss.enraged = true; boss.phase3 = true; boss.power += 6; boss.move += 1; boss.armor -= 1;
    place(knight, 3, 1, 24, { poison: 2 });
    place(cleric, 7, 1, 26);
    place(archer, 2, 1, 28);
    place(mage, 6, 2, 18, { burn: 1 });
    place(frost, 4, 4, 27);
    place(byCls('Golem'), 3, 3, 22);
    place(byCls('Grave Warden'), 6, 3, 19);
    place(byCls('Shaman'), 7, 2, 22);
    place(byCls('Dark Archer'), 1, 2, 14);
    place(byCls('Orc Brute'), 7, 4, 20, { burn: 2 });
    const imp = byCls('Cinder Imp');
    place(imp, 3, 2, 0); imp.deadAt = performance.now() - 5000;
    for (const s of createSummons(boss)) {
      const c = tileCenter(s.x, s.y); s.px = c.px; s.py = c.py;
      state.units.push(s);
    }
    state.selectedId = null;
    state.activeEnemyId = boss.id;
    state.hover = { x: boss.x, y: boss.y }; state.cursor = { x: knight.x, y: knight.y };
    state.telegraph = { label: '💥 EMBER NOVA',
      tiles: [{ x: 5, y: 0 }, { x: 6, y: 0 }, { x: 4, y: 0 }, { x: 5, y: 1 }] };
    log('⚠⚠ PHASE 3 — EMBER NOVA! Gorath summons 2 Cinder Imps!');
    log('🗺 CAMPAIGN 3/3 — defeat Gorath: 12/52 HP. Heroes Lv3, 2 relics.');
    hint('Enemy phase: the nova is telegraphed — heroes beside Gorath take 5!');
    return;
  }
  if (name === 'aoe' || name === 'abilities') {
    // Map 1, Ember Storm fireball: 3 raiders in the blast — and Brann.
    stageCampaign(0, [], 1);
    state.round = 3; state.stats = { links: 1, statuses: 2, totalKills: 0 };
    place(mage, 4, 4, 20);
    place(knight, 6, 4, 26, { poison: 1 });
    place(frost, 4, 3, 21);
    place(archer, 2, 2, 22);
    place(cleric, 4, 5, 24);
    place(byName('Skrit'), 5, 3, 11);
    place(byCls('Golem'), 6, 3, 34);
    place(byCls('Dark Archer'), 6, 2, 20);
    place(byCls('Orc Brute'), 8, 4, 20, { burn: 2 });
    place(byCls('Shaman'), 8, 5, 22);
    place(byCls('Skirmisher'), 6, 6, 12, { freeze: 1 });
    addWave();
    log('Mira steps up: the storm-fed Fireball catches three raiders!');
    log('Nix is frozen at the ford · Ugor is already burning.');
    select(mage);
    state.mode = 'ability'; state.abilitySpec = abilitySpecFor(mage);
    state.hover = { x: 6, y: 3 }; state.cursor = { x: 6, y: 3 };
    hint('Fireball targeting: orange 3x3 blast + BURN — but Brann is inside it. Friendly fire is real!');
    return;
  }
  if (name === 'enemy') {
    // Map 2, rain round, enemy phase: the gatebreaker batters the gate.
    stageCampaign(1, ['storm-boots'], 2);
    state.round = 2; state.phase = 'enemy'; state.kills = 1; state.gateHp = 25;
    state.stats = { links: 2, statuses: 3, totalKills: 10 };
    const orc = byCls('Orc Brute');
    place(orc, 1, 3, 28);
    place(knight, 2, 3, 30, { poison: 2 });
    place(cleric, 2, 4, 27);
    place(archer, 1, 2, 25);
    place(mage, 3, 5, 17, { burn: 1 });
    place(frost, 1, 6, 24);
    place(byCls('Golem'), 5, 4, 36);
    place(byCls('Grave Warden'), 6, 4, 26);
    place(byCls('Cinder Imp'), 4, 2, 12);
    state.selectedId = null;
    state.activeEnemyId = orc.id;
    state.hover = { x: orc.x, y: orc.y }; state.cursor = { x: knight.x, y: knight.y };
    log('Ugor the Gatebreaker batters the Ember Gate for 11! Gate 25/36 HP.');
    log('🌧 Rain: ranged -15% · ☠ poison ticks on Ser Brann.');
    const gc = tileCenter(0, 3);
    state.floaters.push({ x: gc.px, y: gc.py - 52, text: '🚪 -11', color: '#ff8a80', size: 28, t0: performance.now() + 60 });
    floater(knight, '☠ -2', '#aeea00', 23, 60);
    hint('Enemy phase resolves unit by unit — gate-hunters march on the Ember Gate!');
    return;
  }
  if (name === 'victory' || name === 'end') {
    // Campaign won: Gorath dead in his arena, Lv3 heroes, 2 relics.
    stageCampaign(2, ['link-sigil', 'phoenix-feather'], 3);
    state.round = 5; state.kills = 7; state.totalRounds = 15;
    state.phase = 'won';
    state.stats = { links: 9, statuses: 14, totalKills: 27 };
    for (const e of alive(state.units, 'enemy')) { e.hp = 0; e.deadAt = performance.now() - 5000; }
    place(knight, 5, 0, 27);
    place(archer, 3, 1, 24);
    place(frost, 4, 4, 25);
    place(cleric, 6, 0, 30);
    place(mage, 6, 2, 19);
    state.selectedId = null;
    log('WARLORD GORATH falls! The 3-map campaign is won!');
    hint('Campaign victory: 27 raiders, 9 link attacks, 2 relics, heroes Lv3.');
    for (const [x, y, c] of [[5, 0, '#ffd54f'], [4, 4, '#69f0ae'], [6, 0, '#81d4fa'], [6, 2, '#ce93d8']]) {
      const ctr = tileCenter(x, y);
      burst(ctr.px, ctr.py - 20, c, 26, 300);
    }
    return;
  }
  loadMap(0);
  setupOpening();
}

state = freshState();
if (params.get('shot')) stageShot(params.get('shot'));
else { loadMap(0); setupOpening(); }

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
