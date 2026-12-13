// combat.js — hit/damage maths with reasons the player can read:
// terrain, weather, LINK attacks, status effects, boss slam.
// One job: resolving fights. Every modifier names itself in the forecast.

import { manhattan, terrainInfo } from './board.js';

// A small seeded RNG so battles are lively but reproducible per seed.
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// The living sky: weather rotates every round and changes the maths.
// Clear -> Rain -> Ember Storm -> Fog -> Clear...
export const WEATHERS = [
  { id: 'clear', name: 'Clear Dawn', icon: '☀️', desc: 'no modifiers', tint: 'rgba(255,214,140,0.05)' },
  { id: 'rain', name: 'Rain', icon: '🌧', desc: 'ranged -15% hit · fire -3, no burn', tint: 'rgba(80,130,200,0.13)' },
  { id: 'storm', name: 'Ember Storm', icon: '🌋', desc: 'fire +3 dmg · burn ticks 4', tint: 'rgba(255,110,0,0.07)' },
  { id: 'fog', name: 'Fog', icon: '🌫', desc: 'shots at range 3+ -20% hit', tint: 'rgba(200,215,230,0.11)' },
];
export const weatherForRound = (round) => WEATHERS[(round - 1) % WEATHERS.length];

export const STATUS_META = {
  burn: { icon: '🔥', label: 'BURN', color: '#ff7043', tick: 3, turns: 2 },
  poison: { icon: '☠', label: 'POISON', color: '#aeea00', tick: 2, turns: 3 },
  freeze: { icon: '❄', label: 'FROZEN', color: '#81d4fa', tick: 0, turns: 1 },
};

// Which status a unit's normal hit applies (its signature).
export function statusOnHit(attacker) {
  if (attacker.cls === 'Dark Archer') return 'poison';
  if (attacker.cls === 'Shaman') return 'burn';
  return null;
}

// LINK: an ally of the attacker standing next to the defender joins in —
// +3 damage on the strike and a 2-damage support chip after it.
export function linkAlly(units, attacker, defender) {
  return units.find((u) => u.hp > 0 && u.side === attacker.side && u.id !== attacker.id
    && manhattan(u.x, u.y, defender.x, defender.y) === 1) || null;
}

function shieldedBy(units, defender) {
  return units.some((u) => u.hp > 0 && u.side === defender.side && u.stance
    && manhattan(u.x, u.y, defender.x, defender.y) <= 1);
}

// The forecast panel's numbers, each with its reason attached.
// opts: { weather, ignoreCover, bonusDamage, flatDamage, statusLabel }
export function forecast(units, attacker, defender, opts = {}) {
  const weather = opts.weather || WEATHERS[0];
  const reasons = [];
  const dist = manhattan(attacker.x, attacker.y, defender.x, defender.y);
  let hit = opts.flatDamage ? 90 : 85;
  let damage = (opts.flatDamage ?? attacker.power) + (opts.bonusDamage || 0);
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
  const link = opts.noLink ? null : linkAlly(units, attacker, defender);
  if (link) {
    damage += 3;
    reasons.push(`LINK with ${link.name} +3 dmg, +2 chip`);
  }
  if (defender.status && defender.status.freeze > 0) {
    hit += 15;
    reasons.push('Frozen target +15% hit');
  }
  if (weather.id === 'rain' && dist > 1) {
    hit -= 15;
    reasons.push('Rain -15% ranged hit');
  }
  if (weather.id === 'fog' && dist >= 3) {
    hit -= 20;
    reasons.push('Fog -20% hit at range 3+');
  }
  if (weather.id === 'storm' && attacker.cls === 'Shaman') {
    damage += 3;
    reasons.push('Ember Storm +3 fire dmg');
  }
  if (shieldedBy(units, defender)) {
    damage -= 3;
    reasons.push('Shield Wall -3 dmg');
  }
  const status = opts.statusLabel || statusOnHit(attacker);
  if (status) reasons.push(`applies ${STATUS_META[status].icon} ${STATUS_META[status].label}`);
  damage = Math.max(1, damage - defender.armor);
  hit = Math.max(5, Math.min(100, hit));
  const canCounter = !opts.noCounter && defender.hp > damage
    && dist >= defender.rMin && dist <= defender.rMax
    && !(defender.status && defender.status.freeze > 0);
  let counter = null;
  if (canCounter) {
    const back = forecast(units, defender, attacker, { weather, noCounter: true, noLink: true });
    counter = { hit: back.hit, damage: back.damage };
  }
  return { hit, damage, reasons, counter, lethal: damage >= defender.hp, link, status };
}

function applyStatus(events, target, kind, sourceName) {
  if (!kind || target.hp <= 0) return;
  const meta = STATUS_META[kind];
  target.status[kind] = Math.max(target.status[kind], meta.turns);
  events.push({ type: 'status', unit: target, kind, amount: 0,
    text: `${target.name} is ${meta.label}${kind === 'freeze' ? ' — skips a turn' : ` (${meta.tick}/turn)`}` });
}

// Roll one attack. Mutates HP/status; returns events for log/floaters.
export function resolveAttack(units, attacker, defender, rng, opts = {}) {
  const f = forecast(units, attacker, defender, opts);
  const events = [];
  const roll = Math.floor(rng() * 100);
  if (roll < f.hit) {
    defender.hp = Math.max(0, defender.hp - f.damage);
    events.push({ type: 'hit', unit: defender, amount: f.damage,
      text: `${attacker.name} hits ${defender.name} for ${f.damage}` });
    if (defender.hp === 0) events.push({ type: 'death', unit: defender, text: `${defender.name} falls!` });
    else {
      applyStatus(events, defender, f.status, attacker.name);
      if (f.link) { // the support chip: armour does not stop a link strike
        defender.hp = Math.max(0, defender.hp - 2);
        events.push({ type: 'link', unit: defender, ally: f.link, amount: 2,
          text: `LINK! ${f.link.name} chips ${defender.name} for 2` });
        if (defender.hp === 0) events.push({ type: 'death', unit: defender, text: `${defender.name} falls!` });
      }
    }
    // Enraged boss: the Shrine Slam splashes every hero next to the target.
    if (attacker.enraged && manhattan(attacker.x, attacker.y, defender.x, defender.y) === 1) {
      for (const u of units) {
        if (u.hp <= 0 || u.side === attacker.side || u.id === defender.id) continue;
        if (manhattan(u.x, u.y, defender.x, defender.y) !== 1) continue;
        u.hp = Math.max(0, u.hp - 4);
        events.push({ type: 'splash', unit: u, amount: 4, text: `Shrine Slam splashes ${u.name} for 4` });
        if (u.hp === 0) events.push({ type: 'death', unit: u, text: `${u.name} falls!` });
      }
    }
  } else {
    const why = f.reasons.find((r) => r.includes('cover')) ? 'forest cover!'
      : f.reasons.find((r) => r.includes('Rain')) ? 'the rain!'
      : f.reasons.find((r) => r.includes('Fog')) ? 'the fog!'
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
      else applyStatus(events, attacker, statusOnHit(defender), defender.name);
    } else {
      events.push({ type: 'miss', unit: attacker, amount: 0, text: `${defender.name}'s counter misses` });
    }
  }
  return events;
}

// Fireball: 3x3 blast, friend or foe, sets survivors burning
// (rain douses it: -3 damage and no burn; ember storm feeds it: +3).
export function resolveFireball(units, caster, cx, cy, weather = WEATHERS[0]) {
  const events = [];
  const base = 9 + (weather.id === 'storm' ? 3 : weather.id === 'rain' ? -3 : 0);
  for (const u of units) {
    if (u.hp <= 0 || Math.abs(u.x - cx) > 1 || Math.abs(u.y - cy) > 1) continue;
    const dmg = Math.max(1, base - u.armor);
    u.hp = Math.max(0, u.hp - dmg);
    events.push({ type: 'hit', unit: u, amount: dmg, text: `Fireball burns ${u.name} for ${dmg}` });
    if (u.hp === 0) events.push({ type: 'death', unit: u, text: `${u.name} falls!` });
    else if (weather.id !== 'rain') applyStatus(events, u, 'burn', caster.name);
  }
  if (!events.length) events.push({ type: 'miss', unit: caster, amount: 0, text: 'Fireball scorches empty ground' });
  return events;
}

// Ice Shard: flat damage that freezes the target out of its next turn.
export function resolveIceShard(units, caster, target, rng, weather = WEATHERS[0]) {
  return resolveAttack(units, caster, target, rng,
    { weather, flatDamage: 7, statusLabel: 'freeze', noCounter: true, shotColor: '#81d4fa' });
}

export function resolveHeal(healer, ally) {
  const amount = Math.min(12, ally.maxHp - ally.hp);
  ally.hp += amount;
  const cleansed = ['burn', 'poison', 'freeze'].filter((k) => ally.status[k] > 0);
  for (const k of cleansed) ally.status[k] = 0;
  return [{ type: 'heal', unit: ally, amount,
    text: `${healer.name} mends ${ally.name} +${amount} HP${cleansed.length ? ' and cleanses ' + cleansed.join(', ') : ''}` }];
}

// Start-of-phase status ticks for one side (burn/poison damage over time;
// freeze is consumed by skipping the action, handled by the caller).
// Lava vents also bite anyone still standing on them.
export function tickStatuses(units, side, weather = WEATHERS[0]) {
  const events = [];
  for (const u of units) {
    if (u.hp <= 0 || u.side !== side) continue;
    for (const kind of ['burn', 'poison']) {
      if (u.status[kind] <= 0 || u.hp <= 0) continue;
      const dmg = kind === 'burn' && weather.id === 'storm' ? 4 : STATUS_META[kind].tick;
      u.hp = Math.max(0, u.hp - dmg);
      u.status[kind]--;
      events.push({ type: 'tick', unit: u, kind, amount: dmg,
        text: `${u.name} ${kind === 'burn' ? 'burns' : 'suffers poison'} -${dmg} HP` });
      if (u.hp === 0) events.push({ type: 'death', unit: u, text: `${u.name} falls!` });
    }
    const t = terrainInfo(u.x, u.y);
    if (t.hazard && u.hp > 0) {
      u.hp = Math.max(0, u.hp - t.hazard);
      events.push({ type: 'tick', unit: u, kind: 'burn', amount: t.hazard,
        text: `The lava vent scorches ${u.name} -${t.hazard} HP` });
      if (u.hp === 0) events.push({ type: 'death', unit: u, text: `${u.name} falls!` });
    }
  }
  return events;
}
