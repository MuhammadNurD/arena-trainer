# Arena Trainer

Browser-based 1v1 duel against a bot. First-person aim, strafing, and peeking in a small arena with cover and health pickups. Wins are first to 5 kills. Match stats stick around in `localStorage` so you can see if you're actually improving or just getting lucky.

No backend, no accounts. Runs entirely in the browser with WebGL.

## Run locally

```bash
npm install
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`).

Production build:

```bash
npm run build
npm run preview
```

`dist/` is static files. You can drop them on any static host.

## Controls

| Input | Action |
|-------|--------|
| Mouse | Look (pointer lock after you click the canvas) |
| Up / Down arrows | Move forward / back |
| A / D | Strafe |
| Left click or Space | Shoot |
| P or Esc | Pause |
| M | Mute |

Sensitivity and bot difficulty are on the main menu. You can change sensitivity from the pause screen too.

## Match rules

- **Win condition:** 5 eliminations on the bot before it gets 5 on you.
- **Weapon:** Hitscan blaster with a short cooldown. Headshots do 100 damage (one-shot at full health). Body shots do 35.
- **Health:** You and the bot respawn after a kill. Green pickups in the arena restore health on a timer.
- **Bot:** Easy / Medium / Hard changes speed, aim spread, fire rate, and damage.

End-of-match screen shows accuracy, headshot %, time, and score. That row goes into match history.

## Progress screen

From the menu, **Progress** shows:

- Last 50 matches (stored under `aim_arena_match_history_v1` in `localStorage`)
- Win rate, average accuracy, average headshot %
- A simple chart for the last 20 games
- Per-match table (date, result, score, difficulty, stats)

**Clear** wipes history from this browser only.

## Repo layout

```
index.html          UI overlays (menu, HUD, pause, end, history)
src/main.ts         Entry point
src/game.ts         Loop, input, combat, match flow
src/arena.ts        Arena geometry, colliders, pickups
src/bot.ts          Bot AI and shooting
src/weapon.ts       First-person blaster view model
src/audio.ts        Procedural SFX (Web Audio)
src/history.ts      localStorage match records + chart
src/style.css       HUD and menus
```

## Stack

- [Vite](https://vitejs.dev/) + TypeScript
- [three.js](https://threejs.org/) for rendering and hit detection

Tested in Chromium-based browsers. Needs WebGL and pointer lock support.