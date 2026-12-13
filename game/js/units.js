// units.js — the forces v2: five heroes, seven shrine raiders plus a
// two-raider reinforcement wave, status slots, an enraging boss.
// One job: who is on the board.

let nextId = 1;
function makeUnit(spec) {
  return {
    id: nextId++, acted: false, moved: false, stance: false,
    px: 0, py: 0, lungeX: 0, lungeY: 0, flash: 0, deadAt: 0,
    status: { burn: 0, poison: 0, freeze: 0 }, enraged: false,
    ...spec, hp: spec.maxHp,
    ability: { ...spec.ability, cd: 0 },
  };
}

export function createForces() {
  nextId = 1;
  const heroes = [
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
  const raiders = [
    makeUnit({
      name: 'Skrit', cls: 'Goblin', side: 'enemy', x: 5, y: 3, icon: 'g',
      maxHp: 16, move: 5, rMin: 1, rMax: 1, power: 8, armor: 1, speed: 10,
      color: '#7cb342', dark: '#33691e', shape: 'ears',
      ability: { name: 'Stab', maxCd: 0, desc: 'Quick and sneaky' },
    }),
    makeUnit({
      name: 'TOLL GOLEM', cls: 'Golem', side: 'enemy', x: 6, y: 3, icon: 'T',
      maxHp: 40, move: 3, rMin: 1, rMax: 1, power: 12, armor: 7, speed: 3,
      color: '#90a4ae', dark: '#37474f', shape: 'golem',
      ability: { name: 'Toll Wall', maxCd: 0, desc: 'Armor 7 — bring magic, link attacks, status' },
    }),
    makeUnit({
      name: 'Ugor', cls: 'Orc Brute', side: 'enemy', x: 8, y: 4, icon: 'O',
      maxHp: 32, move: 4, rMin: 1, rMax: 1, power: 13, armor: 4, speed: 5,
      color: '#e05252', dark: '#7f1d1d', shape: 'horns',
      ability: { name: 'Cleave', maxCd: 0, desc: 'Heavy axe swings' },
    }),
    makeUnit({
      name: 'Vex', cls: 'Dark Archer', side: 'enemy', x: 6, y: 2, icon: 'v',
      maxHp: 20, move: 5, rMin: 2, rMax: 3, power: 10, armor: 2, speed: 9,
      color: '#9575cd', dark: '#4527a0', shape: 'bow',
      ability: { name: 'Poison Arrow', maxCd: 0, desc: 'Hits POISON: 2 dmg/turn for 3 turns' },
    }),
    makeUnit({
      name: 'Mother Ash', cls: 'Shaman', side: 'enemy', x: 8, y: 5, icon: 's',
      maxHp: 22, move: 4, rMin: 1, rMax: 2, power: 11, armor: 2, speed: 7,
      color: '#ff7043', dark: '#8d2f0e', shape: 'mask',
      ability: { name: 'Ember Hex', maxCd: 0, desc: 'Hits BURN: 3 dmg/turn for 2 turns' },
    }),
    makeUnit({
      name: 'Nix', cls: 'Skirmisher', side: 'enemy', x: 6, y: 6, icon: 'n',
      maxHp: 18, move: 6, rMin: 1, rMax: 1, power: 9, armor: 2, speed: 11,
      color: '#4db6ac', dark: '#004d40', shape: 'ears',
      ability: { name: 'Dart', maxCd: 0, desc: 'Fastest feet on the field' },
    }),
    makeUnit({
      name: 'WARLORD GORATH', cls: 'Boss', side: 'enemy', x: 8, y: 0, icon: 'G',
      maxHp: 44, move: 4, rMin: 1, rMax: 1, power: 15, armor: 6, speed: 6,
      color: '#ef5350', dark: '#5f0f0f', shape: 'crown', boss: true,
      ability: { name: 'Shrine Slam', maxCd: 0, desc: 'Phase 2 at half HP: enrages, slam splashes' },
    }),
  ];
  return [...heroes, ...raiders];
}

// Wave 2: arrives at the east edge at the start of round 3.
export function createReinforcements() {
  return [
    makeUnit({
      name: 'Pik', cls: 'Goblin', side: 'enemy', x: 9, y: 3, icon: 'p',
      maxHp: 16, move: 5, rMin: 1, rMax: 1, power: 9, armor: 1, speed: 10,
      color: '#9ccc65', dark: '#33691e', shape: 'ears',
      ability: { name: 'Stab', maxCd: 0, desc: 'Wave 2 reinforcement' },
    }),
    makeUnit({
      name: 'Ash Hound', cls: 'Beast', side: 'enemy', x: 9, y: 6, icon: 'h',
      maxHp: 18, move: 7, rMin: 1, rMax: 1, power: 10, armor: 1, speed: 12,
      color: '#ff8a65', dark: '#6d2c0e', shape: 'hound',
      ability: { name: 'Maul', maxCd: 0, desc: 'Wave 2: move 7, speed 12 — it hunts clerics' },
    }),
  ];
}

// Initiative order for the turn strip: fastest first, heroes win ties.
export function turnOrder(units) {
  return units.filter((u) => u.hp > 0)
    .slice().sort((a, b) => b.speed - a.speed || (a.side === b.side ? a.id - b.id : a.side === 'player' ? -1 : 1));
}

export const alive = (units, side) => units.filter((u) => u.hp > 0 && (!side || u.side === side));
export const HERO_COUNT = 5;
export const RAIDER_TOTAL = 9; // 7 on the field + 2 in wave 2
