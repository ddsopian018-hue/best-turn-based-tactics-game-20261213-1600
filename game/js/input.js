// input.js — mouse + keyboard translated into logical 1280x800 game
// coordinates and named actions. One job: events in, intentions out.

export const VIEW_W = 1280;
export const VIEW_H = 800;

export function bindInput(canvas, handlers) {
  function toLogical(event) {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / VIEW_W, rect.height / VIEW_H);
    const ox = (rect.width - VIEW_W * scale) / 2;
    const oy = (rect.height - VIEW_H * scale) / 2;
    return {
      x: (event.clientX - rect.left - ox) / scale,
      y: (event.clientY - rect.top - oy) / scale,
    };
  }
  canvas.addEventListener('pointermove', (e) => handlers.hover(toLogical(e)));
  canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); handlers.click(toLogical(e)); });
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    const map = {
      arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down',
      arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right',
      enter: 'confirm', ' ': 'confirm', escape: 'cancel', x: 'cancel',
      e: 'endTurn', tab: 'cycle', n: 'cycle', q: 'ability', f: 'ability',
      r: 'restart', m: 'mute', t: 'threat',
      1: 'relic1', 2: 'relic2', 3: 'relic3',
    };
    if (map[k]) { e.preventDefault(); handlers.key(map[k]); }
  });
}

export function fitCanvas(canvas) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  return dpr;
}

// Letterbox transform: draw the fixed 1280x800 stage centred at any window size.
export function stageTransform(canvas, dpr) {
  const w = canvas.width / dpr, h = canvas.height / dpr;
  const scale = Math.min(w / VIEW_W, h / VIEW_H);
  return { scale, ox: (w - VIEW_W * scale) / 2, oy: (h - VIEW_H * scale) / 2, dpr };
}
