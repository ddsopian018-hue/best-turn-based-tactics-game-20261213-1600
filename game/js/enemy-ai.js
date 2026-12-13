// enemy-ai.js — how the raiders think v2: best expected damage under the
// current weather, link positions, status value, no standing in lava,
// focus wounded heroes. One job: one enemy's decision per call.

import { manhattan, reachableTiles, terrainInfo, unitAt } from './board.js';
import { forecast, statusOnHit } from './combat.js';

function tileBonus(x, y) {
  const t = terrainInfo(x, y);
  return (t.cover ? 2.5 : 0) + (t.high ? 2 : 0) - (t.hazard ? 9 : 0) - (t.name === 'Marsh' ? 1 : 0);
}

export function chooseEnemyAction(units, enemy, weather) {
  const heroes = units.filter((u) => u.hp > 0 && u.side === 'player');
  if (!heroes.length) return { path: [], target: null };
  const reach = reachableTiles(enemy, units);
  const stands = [{ x: enemy.x, y: enemy.y, path: [] }, ...reach.values()];
  let best = null;

  for (const stand of stands) {
    const ghost = { ...enemy, x: stand.x, y: stand.y };
    for (const hero of heroes) {
      const d = manhattan(stand.x, stand.y, hero.x, hero.y);
      if (d < enemy.rMin || d > enemy.rMax) continue;
      const f = forecast(units, ghost, hero, { weather });
      let score = (f.damage * f.hit) / 10 + tileBonus(stand.x, stand.y);
      if (f.lethal) score += 30;                       // finish a hero
      if (hero.hp <= hero.maxHp * 0.4) score += 6;     // focus the wounded
      if (hero.cls === 'Cleric' || hero.cls === 'Mage' || hero.cls === 'Frost Adept') score += 3;
      if (f.link) score += 4;                          // raiders link too
      const status = statusOnHit(enemy);
      if (status && hero.status[status] === 0) score += 4; // fresh poison/burn is value
      if (enemy.enraged && d === 1) score += 6;        // slam wants a crowd
      if (f.counter) score -= (f.counter.damage * f.counter.hit) / 14;
      if (enemy.rMax > 1 && d >= 2) score += 2;        // ranged raiders keep distance
      if (!best || score > best.score) best = { score, path: stand.path, target: hero, x: stand.x, y: stand.y };
    }
  }
  if (best) return best;

  // No shot available: advance on the nearest hero, ending on good ground.
  // The boss guards the shrine until a hero comes within 4 (phase 2 hunts).
  const nearest = heroes.slice().sort((a, b) =>
    manhattan(enemy.x, enemy.y, a.x, a.y) - manhattan(enemy.x, enemy.y, b.x, b.y))[0];
  if (enemy.boss && !enemy.enraged && manhattan(enemy.x, enemy.y, nearest.x, nearest.y) > 4) {
    return { path: [], target: null, guarding: true };
  }
  let advance = { path: [], target: null, score: -Infinity };
  for (const stand of stands) {
    if (unitAt(units, stand.x, stand.y) && !(stand.x === enemy.x && stand.y === enemy.y)) continue;
    const d = manhattan(stand.x, stand.y, nearest.x, nearest.y);
    const score = -d * 3 + tileBonus(stand.x, stand.y) - stand.path.length * 0.1;
    if (score > advance.score) advance = { path: stand.path, target: null, score };
  }
  return advance;
}
