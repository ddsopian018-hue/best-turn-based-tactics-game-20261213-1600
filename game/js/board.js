// board.js — the Ember Shrine map: terrain, movement costs, reachability.
// One job: everything about tiles. Units and combat live elsewhere.

export const COLS = 10;
export const ROWS = 8;
export const TILE = 76;
export const BOARD_X = 20;
export const BOARD_Y = 112;

// Terrain legend: . plain · F forest cover · ^ hill high ground
// ~ river (blocked) · B bridge over the river · # rock (blocked) · S shrine
const MAP = [
  '..F..~.F.S',
  '.F...~.^#.',
  '..^..~..F.',
  '.F...B..^.',
  '..F..~.F..',
  '.^...~...F',
  '..F..~.#..',
  '.F...~..F.',
];

export const TERRAIN = {
  '.': { name: 'Plain', cost: 1, cover: 0, high: false },
  F: { name: 'Forest', cost: 2, cover: 20, high: false },
  '^': { name: 'Hill', cost: 2, cover: 0, high: true },
  '~': { name: 'River', cost: Infinity, cover: 0, high: false },
  B: { name: 'Bridge', cost: 1, cover: 0, high: false },
  '#': { name: 'Rock', cost: Infinity, cover: 0, high: false },
  S: { name: 'Ember Shrine', cost: 1, cover: 10, high: true },
};

export const key = (x, y) => x + ',' + y;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const terrainAt = (x, y) => (inBounds(x, y) ? MAP[y][x] : '#');
export const terrainInfo = (x, y) => TERRAIN[terrainAt(x, y)];
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
export const tileCenter = (x, y) => ({ px: BOARD_X + x * TILE + TILE / 2, py: BOARD_Y + y * TILE + TILE / 2 });
export const isShrine = (x, y) => terrainAt(x, y) === 'S';
export const isBlocked = (x, y) => !Number.isFinite(terrainInfo(x, y).cost);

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
