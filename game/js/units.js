// units.js — the forces v3: five heroes who level up across a 3-map
// campaign, and 27 raiders in ten classes — including the exploding
// Cinder Imp and the aura-shielding Grave Warden (new in v3), plus
// Warlord Gorath, a 3-phase boss. One job: who is on the board.

let nextId = 1;
function makeUnit(spec) {
  return {
    id: nextId++, acted: false, moved: false, stance: false,
    px: 0, py: 0, lungeX: 0, lungeY: 0, flash: 0, deadAt: 0,
    status: { burn: 0, poison: 0, freeze: 0 }, enraged: false, phase3: false,
    level: 1, exploded: false,
    ...spec, hp: spec.maxHp,
    ability: { ...spec.ability, cd: 0 },
  };
}

export function createHeroes() {
  nextId = 1;
  return [
    makeUnit({
      name: 'Ser Brann', cls: 'Knight', side: 'player', x: 4, y: 3, icon: 'K',
      maxHp: 34, move: 4, rMin: 1, rMax: 1, power: 12, armor: 5, speed: 6,
      color: '#f2a541', dark: '#8a5410', shape: 'shield',
      ability: { name: 'Shield Wall', maxCd: 3, desc: 'Stance: adjacent allies take -3 damage' },
    }),
    makeUnit({
      name: 'Wren', cls: 'Archer', side: 'player', x: 2, y: 2, icon: 'A',
      maxHp: 22, move: 5, rMin: 2, rMax: 3, power: 10, armor: 2, speed: 9,
      color: '#3ec6a7', dark: '#14604e', shape: 'bow',
      ability: { name: 'Piercing Shot', maxCd: 2, desc: 'Range 2-4, ignores cover, +4 damage' },
    }),
    makeUnit({
      name: 'Mira', cls: 'Mage', side: 'player', x: 2, y: 5, icon: 'M',
      maxHp: 20, move: 4, rMin: 1, rMax: 2, power: 11, armor: 1, speed: 7,
      color: '#b388ff', dark: '#5e35a8', shape: 'hat',
      ability: { name: 'Fireball', maxCd: 3, desc: 'Range 2-3, 3x3 blast, 9 dmg + BURN' },
    }),
    makeUnit({
      name: 'Sister Lio', cls: 'Cleric', side: 'player', x: 1, y: 4, icon: 'C',
      maxHp: 24, move: 4, rMin: 1, rMax: 1, power: 8, armor: 3, speed: 8,
      color: '#ffe082', dark: '#9a7b12', shape: 'staff',
      ability: { name: 'Mend', maxCd: 2, desc: 'Heal an ally in range 2 for 12 HP + cleanse status' },
    }),
    makeUnit({
      name: 'Siv', cls: 'Frost Adept', side: 'player', x: 1, y: 6, icon: 'F',
      maxHp: 22, move: 4, rMin: 1, rMax: 2, power: 9, armor: 1, speed: 8,
      color: '#81d4fa', dark: '#0277bd', shape: 'frost',
      ability: { name: 'Ice Shard', maxCd: 2, desc: 'Range 2-3, 7 dmg + FREEZE: target skips a turn' },
    }),
  ];
}

// Where the heroes deploy on each map (same order as createHeroes).
export const HERO_DEPLOY = [
  [[4, 3], [2, 2], [2, 5], [1, 4], [1, 6]],   // Bridge of Embers
  [[2, 3], [1, 2], [1, 5], [2, 4], [1, 6]],   // Ashen Gate (around the gate)
  [[4, 6], [2, 6], [6, 6], [4, 7], [6, 7]],   // Warlord's Arena
];

// Raider class templates: stats, look, signature. Spawns override name/pos.
const RAIDER = {
  Goblin: { icon: 'g', maxHp: 16, move: 5, rMin: 1, rMax: 1, power: 8, armor: 1, speed: 10,
    color: '#7cb342', dark: '#33691e', shape: 'ears',
    ability: { name: 'Stab', maxCd: 0, desc: 'Quick and sneaky' } },
  Golem: { icon: 'T', maxHp: 40, move: 3, rMin: 1, rMax: 1, power: 12, armor: 7, speed: 3,
    color: '#90a4ae', dark: '#37474f', shape: 'golem',
    ability: { name: 'Toll Wall', maxCd: 0, desc: 'Armor 7 — bring magic, link attacks, status' } },
  'Orc Brute': { icon: 'O', maxHp: 32, move: 4, rMin: 1, rMax: 1, power: 13, armor: 4, speed: 5,
    color: '#e05252', dark: '#7f1d1d', shape: 'horns',
    ability: { name: 'Cleave', maxCd: 0, desc: 'Heavy axe swings' } },
  'Dark Archer': { icon: 'v', maxHp: 20, move: 5, rMin: 2, rMax: 3, power: 10, armor: 2, speed: 9,
    color: '#9575cd', dark: '#4527a0', shape: 'bow',
    ability: { name: 'Poison Arrow', maxCd: 0, desc: 'Hits POISON: 2 dmg/turn for 3 turns' } },
  Shaman: { icon: 's', maxHp: 22, move: 4, rMin: 1, rMax: 2, power: 11, armor: 2, speed: 7,
    color: '#ff7043', dark: '#8d2f0e', shape: 'mask',
    ability: { name: 'Ember Hex', maxCd: 0, desc: 'Hits BURN: 3 dmg/turn for 2 turns' } },
  Skirmisher: { icon: 'n', maxHp: 18, move: 6, rMin: 1, rMax: 1, power: 9, armor: 2, speed: 11,
    color: '#4db6ac', dark: '#004d40', shape: 'ears',
    ability: { name: 'Dart', maxCd: 0, desc: 'Fastest feet on the field' } },
  Beast: { icon: 'h', maxHp: 18, move: 7, rMin: 1, rMax: 1, power: 10, armor: 1, speed: 12,
    color: '#ff8a65', dark: '#6d2c0e', shape: 'hound',
    ability: { name: 'Maul', maxCd: 0, desc: 'Move 7, speed 12 — it hunts clerics' } },
  // NEW in v3: bursts for 4 flat damage to everyone adjacent when it dies.
  'Cinder Imp': { icon: 'i', maxHp: 12, move: 5, rMin: 1, rMax: 2, power: 8, armor: 0, speed: 10,
    color: '#ff5722', dark: '#7a1f05', shape: 'imp',
    ability: { name: 'Cinder Burst', maxCd: 0, desc: 'EXPLODES on death: 4 dmg to all adjacent!' } },
  // NEW in v3: adjacent raiders take -2 damage while it stands.
  'Grave Warden': { icon: 'w', maxHp: 26, move: 4, rMin: 1, rMax: 2, power: 9, armor: 4, speed: 6,
    color: '#78909c', dark: '#263238', shape: 'warden',
    ability: { name: 'Warden Aura', maxCd: 0, desc: 'Adjacent raiders take -2 damage. Kill it first!' } },
  Boss: { icon: 'G', maxHp: 52, move: 4, rMin: 1, rMax: 1, power: 15, armor: 6, speed: 6,
    color: '#ef5350', dark: '#5f0f0f', shape: 'crown', boss: true,
    ability: { name: 'Ember Nova', maxCd: 0, desc: 'P2: enrage + splash · P3: summons imps, nova!' } },
};

function raider(cls, name, x, y, over = {}) {
  return makeUnit({ name, cls, side: 'enemy', x, y, ...RAIDER[cls], ...over });
}

// The 27-raider campaign: 9 + 11 + 7 (boss's summoned imps are extra).
export const MAP_RAIDERS = [9, 11, 7];
export const CAMPAIGN_RAIDERS = 27;

export function createMapEnemies(mapIndex) {
  if (mapIndex === 0) { // Bridge of Embers: 7 on the field
    return [
      raider('Goblin', 'Skrit', 5, 3),
      raider('Golem', 'TOLL GOLEM', 6, 3),
      raider('Orc Brute', 'Ugor', 8, 4),
      raider('Dark Archer', 'Vex', 6, 2),
      raider('Shaman', 'Mother Ash', 8, 5),
      raider('Skirmisher', 'Nix', 6, 6),
      raider('Cinder Imp', 'Cinder Imp', 9, 1),
    ];
  }
  if (mapIndex === 1) { // Ashen Gate: 8 on the field, 3 hunt the gate
    return [
      raider('Orc Brute', 'Ugor the Gatebreaker', 6, 3, { gateHunter: true }),
      raider('Golem', 'TOLL GOLEM', 6, 4, { gateHunter: true }),
      raider('Dark Archer', 'Vex', 8, 2),
      raider('Shaman', 'Mother Ash', 8, 5),
      raider('Grave Warden', 'Grave Warden', 7, 4),
      raider('Cinder Imp', 'Cinder Imp', 6, 2),
      raider('Skirmisher', 'Nix', 6, 6),
      raider('Goblin', 'Skrit', 7, 6, { gateHunter: true }),
    ];
  }
  // Warlord's Arena: Gorath + 6 guards
  return [
    raider('Boss', 'WARLORD GORATH', 5, 0),
    raider('Golem', 'TOLL GOLEM', 3, 3),
    raider('Grave Warden', 'Grave Warden', 6, 3),
    raider('Shaman', 'Mother Ash', 7, 2),
    raider('Dark Archer', 'Vex', 2, 2),
    raider('Orc Brute', 'Ugor', 7, 4),
    raider('Cinder Imp', 'Cinder Imp', 3, 2),
  ];
}

// Wave 2 lands at the start of round 3 on maps 1 and 2.
export function createWave(mapIndex) {
  if (mapIndex === 0) {
    return [
      raider('Goblin', 'Pik', 9, 3, { power: 9 }),
      raider('Beast', 'Ash Hound', 9, 6),
    ];
  }
  if (mapIndex === 1) {
    return [
      raider('Beast', 'Ash Hound', 9, 5, { gateHunter: true }),
      raider('Cinder Imp', 'Cinder Imp', 9, 2),
      raider('Goblin', 'Pik', 9, 6, { power: 9, gateHunter: true }),
    ];
  }
  return [];
}

// Gorath's phase-3 summon: two Cinder Imps at his flanks.
export function createSummons(boss) {
  return [
    raider('Cinder Imp', 'Cinder Imp', boss.x - 1, boss.y),
    raider('Cinder Imp', 'Cinder Imp', boss.x + 1, boss.y),
  ];
}

// Initiative order for the turn strip: fastest first, heroes win ties.
export function turnOrder(units) {
  return units.filter((u) => u.hp > 0)
    .slice().sort((a, b) => b.speed - a.speed || (a.side === b.side ? a.id - b.id : a.side === 'player' ? -1 : 1));
}

export const alive = (units, side) => units.filter((u) => u.hp > 0 && (!side || u.side === side));
export const HERO_COUNT = 5;
