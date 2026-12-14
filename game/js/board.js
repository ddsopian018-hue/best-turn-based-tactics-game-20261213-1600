// board.js — the 3-map Emberfall campaign v3: Bridge of Embers,
// Ashen Gate, Warlord's Arena. Thirteen terrain kinds, movement costs,
// reachability, enemy threat range. One job: everything tiles.

export const COLS = 10;
export const ROWS = 8;
export const TILE = 76;
export const BOARD_X = 20;
export const BOARD_Y = 112;
export const BOARD_W = COLS * TILE;
export const BOARD_H = ROWS * TILE;

// Terrain legend: . plain · F forest cover · ^ hill high ground
// ~ river (blocked) · B bridge · w ford (slow crossing) · # rock
// T fort (cover + high) · M marsh (slow, some cover) · L lava vent
// (standing there burns) · S Ember Shrine (seize) · R Rune Circle
// (ability recharges an extra round) · G Ember Gate (defend it)
export const MAPS = [
  {
    name: 'Bridge of Embers', objective: 'seize',
    objectiveText: 'Defeat 9 raiders (2 waves) — or seize the Ember Shrine',
    grid: [
      '..F..~.F.S',
      '.F.^.~.^#.',
      '..^..~T.F.',
      '.F.R.B..^.',
      '..F..~.L..',
      '.^...~M.F.',
      '..F..w.#..',
      '.F...~..L.',
    ],
  },
  {
    name: 'Ashen Gate', objective: 'defend', surviveRounds: 6, gateHp: 36,
    objectiveText: 'Defend the Ember Gate: survive 6 rounds (11 raiders, 2 waves)',
    grid: [
      'F..^..L.F.',
      '..F...#...',
      '.^..M...F.',
      'G..T.R.L..',
      '..F..M.^..',
      '.^...#..F.',
      '..F..L....',
      'F..^...F..',
    ],
  },
  {
    name: "Warlord's Arena", objective: 'boss',
    objectiveText: 'Defeat WARLORD GORATH — 3 phases, he summons Cinder Imps',
    grid: [
      '..#....#..',
      '.F..LL..F.',
      '.^..LL..^.',
      '..T....T..',
      '.R..^^..R.',
      '.F......F.',
      '..^....^..',
      '....FF....',
    ],
  },
];

let mapIndex = 0;
export function setMapIndex(i) { mapIndex = i; }
export const currentMap = () => MAPS[mapIndex];
export const currentMapIndex = () => mapIndex;

export const TERRAIN = {
  '.': { name: 'Plain', cost: 1, cover: 0, high: false },
  F: { name: 'Forest', cost: 2, cover: 20, high: false },
  '^': { name: 'Hill', cost: 2, cover: 0, high: true },
  '~': { name: 'River', cost: Infinity, cover: 0, high: false },
  B: { name: 'Bridge', cost: 1, cover: 0, high: false },
  w: { name: 'Ford', cost: 2, cover: 0, high: false },
  '#': { name: 'Rock', cost: Infinity, cover: 0, high: false },
  T: { name: 'Fort', cost: 2, cover: 20, high: true },
  M: { name: 'Marsh', cost: 3, cover: 10, high: false },
  L: { name: 'Lava Vent', cost: 1, cover: 0, high: false, hazard: 4 },
  S: { name: 'Ember Shrine', cost: 1, cover: 10, high: true },
  R: { name: 'Rune Circle', cost: 1, cover: 10, high: false, rune: true },
  G: { name: 'Ember Gate', cost: Infinity, cover: 0, high: false, gate: true },
};

export const key = (x, y) => x + ',' + y;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const terrainAt = (x, y) => (inBounds(x, y) ? MAPS[mapIndex].grid[y][x] : '#');
export const terrainInfo = (x, y) => TERRAIN[terrainAt(x, y)];
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
export const tileCenter = (x, y) => ({ px: BOARD_X + x * TILE + TILE / 2, py: BOARD_Y + y * TILE + TILE / 2 });
export const isShrine = (x, y) => terrainAt(x, y) === 'S';
export const isBlocked = (x, y) => !Number.isFinite(terrainInfo(x, y).cost);

export function gateTile() {
  const grid = MAPS[mapIndex].grid;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (grid[y][x] === 'G') return { x, y };
  }
  return null;
}

export function unitAt(units, x, y) {
  return units.find((u) => u.hp > 0 && u.x === x && u.y === y) || null;
}

// Dijkstra over terrain costs. Enemies block; allies can be passed through
// but not stopped on. Returns Map key -> {x, y, cost, path:[{x,y}...]}.
export function reachableTiles(unit, units) {
  const found = new Map();
  const start = { x: unit.x, y: unit.y, cost: 0, path: [] };
  const queue = [start];
  const best = new Map([[key(unit.x, unit.y), 0]]);
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    if (cur.cost > (best.get(key(cur.x, cur.y)) ?? Infinity)) continue;
    if (!(cur.x === unit.x && cur.y === unit.y) && !unitAt(units, cur.x, cur.y)) {
      found.set(key(cur.x, cur.y), cur);
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inBounds(nx, ny)) continue;
      const step = terrainInfo(nx, ny).cost;
      if (!Number.isFinite(step)) continue;
      const occupant = unitAt(units, nx, ny);
      if (occupant && occupant.side !== unit.side) continue;
      const cost = cur.cost + step;
      if (cost > unit.move) continue;
      if (cost >= (best.get(key(nx, ny)) ?? Infinity)) continue;
      best.set(key(nx, ny), cost);
      queue.push({ x: nx, y: ny, cost, path: [...cur.path, { x: nx, y: ny }] });
    }
  }
  return found;
}

// Every tile a unit could strike from where it stands (its attack ring).
export function attackRing(unit) {
  const tiles = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const d = manhattan(unit.x, unit.y, x, y);
    if (d >= unit.rMin && d <= unit.rMax) tiles.push({ x, y });
  }
  return tiles;
}

// Tiles within [rMin, rMax] of a point — ability targeting rings.
export function ringAround(cx, cy, rMin, rMax) {
  const tiles = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const d = manhattan(cx, cy, x, y);
    if (d >= rMin && d <= rMax) tiles.push({ x, y });
  }
  return tiles;
}

// Threat overlay: every tile any living enemy could attack next phase —
// its reachable stands expanded by its attack ring. Frozen enemies
// threaten nothing. This is the magenta danger wash on the board.
export function threatTiles(units) {
  const danger = new Map();
  for (const e of units) {
    if (e.hp <= 0 || e.side !== 'enemy' || (e.status && e.status.freeze > 0)) continue;
    const stands = [{ x: e.x, y: e.y }, ...reachableTiles(e, units).values()];
    for (const s of stands) {
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
        const d = manhattan(s.x, s.y, x, y);
        if (d >= e.rMin && d <= e.rMax) danger.set(key(x, y), { x, y });
      }
    }
  }
  return danger;
}
