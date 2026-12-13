// combat.js — hit/damage maths with reasons the player can read:
// forest cover, high ground, flanking, shield wall. One job: resolving fights.

import { manhattan, terrainInfo } from './board.js';

// A small seeded RNG so battles are lively but reproducible per seed.
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function flankedBy(units, attacker, defender) {
  return units.some((u) => u.hp > 0 && u.side === attacker.side && u.id !== attacker.id
    && manhattan(u.x, u.y, defender.x, defender.y) === 1);
}

function shieldedBy(units, defender) {
  return units.some((u) => u.hp > 0 && u.side === defender.side && u.stance
    && manhattan(u.x, u.y, defender.x, defender.y) <= 1);
}

// The forecast panel's numbers, each with its reason attached.
export function forecast(units, attacker, defender, opts = {}) {
  const reasons = [];
  let hit = 85;
  let damage = attacker.power + (opts.bonusDamage || 0);
  const defTerrain = terrainInfo(defender.x, defender.y);
  const atkTerrain = terrainInfo(attacker.x, attacker.y);
  if (defTerrain.cover && !opts.ignoreCover) {
    hit -= defTerrain.cover;
    reasons.push(`${defTerrain.name} cover -${defTerrain.cover}% hit`);
  } else if (defTerrain.cover && opts.ignoreCover) {
    reasons.push('Piercing: cover ignored');
  }
  if (atkTerrain.high && !defTerrain.high) {
    hit += 10; damage += 2;
    reasons.push('High ground +10% hit, +2 dmg');
  }
  if (flankedBy(units, attacker, defender)) {
    hit += 15; damage += 2;
    reasons.push('Flanking +15% hit, +2 dmg');
  }
  if (shieldedBy(units, defender)) {
    damage -= 3;
    reasons.push('Shield Wall -3 dmg');
  }
  damage = Math.max(1, damage - defender.armor);
  hit = Math.max(5, Math.min(100, hit));
  const dist = manhattan(attacker.x, attacker.y, defender.x, defender.y);
  const canCounter = defender.hp > damage && dist >= defender.rMin && dist <= defender.rMax;
  let counter = null;
  if (canCounter) {
    const back = forecastShallow(units, defender, attacker);
    counter = { hit: back.hit, damage: back.damage };
  }
  return { hit, damage, reasons, counter, lethal: damage >= defender.hp };
}

// Counter maths without recursing into another counter.
function forecastShallow(units, attacker, defender) {
  let hit = 85;
  let damage = attacker.power;
  const defTerrain = terrainInfo(defender.x, defender.y);
  if (defTerrain.cover) hit -= defTerrain.cover;
  if (terrainInfo(attacker.x, attacker.y).high && !defTerrain.high) { hit += 10; damage += 2; }
  if (shieldedBy(units, defender)) damage -= 3;
  return { hit: Math.max(5, Math.min(100, hit)), damage: Math.max(1, damage - defender.armor) };
}

// Roll one attack. Mutates HP; returns events for log/floaters/sound.
export function resolveAttack(units, attacker, defender, rng, opts = {}) {
  const f = forecast(units, attacker, defender, opts);
  const events = [];
  const roll = Math.floor(rng() * 100);
  if (roll < f.hit) {
    defender.hp = Math.max(0, defender.hp - f.damage);
    events.push({ type: 'hit', unit: defender, amount: f.damage,
      text: `${attacker.name} hits ${defender.name} for ${f.damage}` });
    if (defender.hp === 0) events.push({ type: 'death', unit: defender, text: `${defender.name} falls!` });
  } else {
    const why = f.reasons.find((r) => r.includes('cover')) ? 'forest cover!'
      : terrainInfo(defender.x, defender.y).high ? 'the high ground!' : 'a quick dodge!';
    events.push({ type: 'miss', unit: defender, amount: 0,
      text: `${attacker.name} misses ${defender.name} — ${why}` });
  }
  if (defender.hp > 0 && f.counter) {
    const cRoll = Math.floor(rng() * 100);
    if (cRoll < f.counter.hit) {
      attacker.hp = Math.max(0, attacker.hp - f.counter.damage);
      events.push({ type: 'counter', unit: attacker, amount: f.counter.damage,
        text: `${defender.name} counters for ${f.counter.damage}` });
      if (attacker.hp === 0) events.push({ type: 'death', unit: attacker, text: `${attacker.name} falls!` });
    } else {
      events.push({ type: 'miss', unit: attacker, amount: 0, text: `${defender.name}'s counter misses` });
    }
  }
  return events;
}

// Fireball: fixed blast damage to everyone in the 3x3, friend or foe.
export function resolveFireball(units, caster, cx, cy) {
  const events = [];
  for (const u of units) {
    if (u.hp <= 0 || Math.abs(u.x - cx) > 1 || Math.abs(u.y - cy) > 1) continue;
    const dmg = Math.max(1, 9 - u.armor);
    u.hp = Math.max(0, u.hp - dmg);
    events.push({ type: 'hit', unit: u, amount: dmg, text: `Fireball burns ${u.name} for ${dmg}` });
    if (u.hp === 0) events.push({ type: 'death', unit: u, text: `${u.name} falls!` });
  }
  if (!events.length) events.push({ type: 'miss', unit: caster, amount: 0, text: 'Fireball scorches empty ground' });
  return events;
}

export function resolveHeal(healer, ally) {
  const amount = Math.min(12, ally.maxHp - ally.hp);
  ally.hp += amount;
  return [{ type: 'heal', unit: ally, amount, text: `${healer.name} mends ${ally.name} +${amount} HP` }];
}
