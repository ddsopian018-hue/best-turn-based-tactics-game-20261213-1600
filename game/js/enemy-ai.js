// enemy-ai.js — how the raiders think v3: best expected damage under the
// current weather, link positions, status value, no standing in lava,
// focus wounded heroes, gate-hunters march on the Ember Gate and batter
// it when adjacent. One job: one enemy's decision per call.

import { gateTile, manhattan, reachableTiles, terrainInfo, unitAt } from './board.js';
import { forecast, statusOnHit } from './combat.js';

function tileBonus(x, y) {
  const t = terrainInfo(x, y);
  return (t.cover ? 2.5 : 0) + (t.high ? 2 : 0) - (t.hazard ? 9 : 0) - (t.name === 'Marsh' ? 1 : 0);
}

export function chooseEnemyAction(units, enemy, weather, gateHp = 0) {
  const heroes = units.filter((u) => u.hp > 0 && u.side === 'player');
  if (!heroes.length) return { path: [], target: null };
  const reach = reachableTiles(enemy, units);
  const stands = [{ x: enemy.x, y: enemy.y, path: [] }, ...reach.values()];
  const gate = gateHp > 0 ? gateTile() : null;
  let best = null;

  // Gate-hunters batter the Ember Gate when they can reach its side —
  // unless a hero is offering a clearly better kill. (Attack scores run
  // damage*hit/10 ≈ 70-110, +30 for a lethal, so the gate sits at 100:
  // it beats an ordinary swing, loses to finishing a wounded hero.)
  if (gate && enemy.gateHunter) {
    for (const stand of stands) {
      if (manhattan(stand.x, stand.y, gate.x, gate.y) !== 1) continue;
      const score = 100 + tileBonus(stand.x, stand.y);
      if (!best || score > best.score) best = { score, path: stand.path, target: null, gate: true, x: stand.x, y: stand.y };
    }
  }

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
      if (enemy.cls === 'Cinder Imp' && d === 1) score += 5; // burst wants company
      if (enemy.cls === 'Grave Warden') {              // aura wants allies near
        score += units.filter((u) => u.hp > 0 && u.side === 'enemy' && u.id !== enemy.id
          && manhattan(stand.x, stand.y, u.x, u.y) === 1).length * 2;
      }
      if (f.counter) score -= (f.counter.damage * f.counter.hit) / 14;
      if (enemy.rMax > 1 && d >= 2) score += 2;        // ranged raiders keep distance
      if (!best || score > best.score) best = { score, path: stand.path, target: hero, x: stand.x, y: stand.y };
    }
  }
  if (best) return best;

  // No shot available: advance on the nearest hero (gate-hunters: on the
  // gate), ending on good ground. The boss guards his arena until a hero
  // comes within 4 (phase 2 hunts).
  const nearest = heroes.slice().sort((a, b) =>
    manhattan(enemy.x, enemy.y, a.x, a.y) - manhattan(enemy.x, enemy.y, b.x, b.y))[0];
  if (enemy.boss && !enemy.enraged && manhattan(enemy.x, enemy.y, nearest.x, nearest.y) > 4) {
    return { path: [], target: null, guarding: true };
  }
  const goal = gate && enemy.gateHunter ? gate : nearest;
  let advance = { path: [], target: null, score: -Infinity };
  for (const stand of stands) {
    if (unitAt(units, stand.x, stand.y) && !(stand.x === enemy.x && stand.y === enemy.y)) continue;
    const d = manhattan(stand.x, stand.y, goal.x, goal.y);
    const score = -d * 3 + tileBonus(stand.x, stand.y) - stand.path.length * 0.1;
    if (score > advance.score) advance = { path: stand.path, target: null, score };
  }
  return advance;
}
