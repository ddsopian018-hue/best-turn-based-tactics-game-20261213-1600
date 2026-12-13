// audio.js — tiny WebAudio bleeps, no assets. One job: sound feedback.

let ctx = null;
let muted = false;

function ensureCtx() {
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; }
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'square', vol = 0.05, slideTo = null, delay = 0) {
  const ac = ensureCtx();
  if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

const SOUNDS = {
  select: () => tone(660, 0.07, 'square', 0.035),
  move: () => tone(330, 0.09, 'triangle', 0.04, 440),
  hit: () => { tone(180, 0.14, 'sawtooth', 0.07, 70); tone(90, 0.18, 'square', 0.05, 50, 0.02); },
  miss: () => tone(900, 0.16, 'sine', 0.045, 1400),
  heal: () => { tone(523, 0.12, 'sine', 0.05); tone(659, 0.12, 'sine', 0.05, null, 0.09); tone(784, 0.18, 'sine', 0.05, null, 0.18); },
  fire: () => tone(140, 0.4, 'sawtooth', 0.08, 40),
  death: () => tone(392, 0.35, 'triangle', 0.06, 98),
  phase: () => { tone(440, 0.12, 'square', 0.04); tone(440, 0.12, 'square', 0.04, null, 0.16); },
  victory: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.06, null, i * 0.14)),
  defeat: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.28, 'triangle', 0.06, null, i * 0.18)),
  deny: () => tone(160, 0.1, 'square', 0.04),
  wait: () => tone(494, 0.1, 'triangle', 0.04, 392),
};

export function sfx(name) { if (!muted && SOUNDS[name]) SOUNDS[name](); }
export function toggleMute() { muted = !muted; return muted; }
export function isMuted() { return muted; }
