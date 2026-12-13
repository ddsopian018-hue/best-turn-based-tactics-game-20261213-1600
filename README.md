# best-turn-based-tactics-game-20261213-1600

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ddsopian018-hue/best-turn-based-tactics-game-20261213-1600/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/ddsopian018-hue/best-turn-based-tactics-game-20261213-1600/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**Emberfall Tactics** — a complete turn-based tactics battle on a 10×8 grid. Lead a knight, archer, mage and cleric across a river bridge against six raiders holding the Ember Shrine. Forest cover (-20% to be hit), hill high ground (+2 damage), flanking (+15% hit), a bridge chokepoint and a seize-the-shrine objective make positioning the whole game. Every attack shows a damage forecast with its reasons (hit %, damage, counterattack, cover/high-ground/flank modifiers) before you commit, and misses explain themselves ("MISS — cover!"). Abilities with cooldowns — Shield Wall, Piercing Shot, 3×3 Fireball (friendly fire is real) and Mend — combine with terrain, the enemy AI focuses wounded heroes and hunts soft targets while its boss guards the shrine, and the battle ends in a rated victory or defeat screen. Mouse and full keyboard play (arrows/WASD cursor, Enter, Tab, Q, E, Esc), WebAudio sound effects, no assets and no network: plain canvas and ES modules split by job (`board.js`, `units.js`, `combat.js`, `enemy-ai.js`, `render.js`, `input.js`, `audio.js`, `main.js`).

Controls: mouse to select / move / attack (hover an enemy for the forecast), or arrows/WASD + Enter for the cursor, Tab next hero, Q ability, E end turn, Esc cancel, M mute, R restart. Win by defeating all six raiders or ending a hero's turn on the Ember Shrine.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
# (or open game/index.html directly in a desktop browser)
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=15w4cn26&utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>
