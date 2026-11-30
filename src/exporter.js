import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyWorld } from './verifier.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rendererSource = fs
  .readFileSync(path.join(__dirname, 'renderer.js'), 'utf8')
  .replace(/^export\s+/gm, '');
export function compileStandaloneHtml(worldSpec) {
  const verification = verifyWorld(worldSpec);
  if (!verification.valid) {
    throw new Error(
      `Refusing to export unverified world (${verification.diagnostics.length} verification errors).`,
    );
  }
  const safeJson = JSON.stringify(worldSpec).replace(/</g, '\\u003c');
  const safeTitle = String(worldSpec.title).replace(/[<>&"]/g, '');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; max-width: 720px; margin: 24px auto; padding: 0 16px; }
    h1 { font-size: 1.35rem; margin: 0 0 4px; }
    p.meta { color: #475569; margin: 0 0 14px; font-size: 0.92rem; }
    canvas { width: 100%; height: auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; display: block; }
    .hud { margin-top: 12px; padding: 12px 14px; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; font-size: 0.9rem; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    button { padding: 6px 12px; border: 1px solid #cbd5e1; background: #fff; border-radius: 6px; cursor: pointer; font-size: 0.85rem; }
  </style>
</head>
<body>
  <div class="row">
    <div>
      <h1>${safeTitle}</h1>
      <p class="meta">Memory: "${String(worldSpec.memoryPrompt).replace(/[<>&"]/g, '')}" | Move: WASD / Arrows | Enter &amp; Exit: E</p>
    </div>
    <button id="muteBtn">Audio: ON</button>
  </div>
  <canvas id="game" width="576" height="432"></canvas>
  <div class="hud" id="hud">Walk onto a green doorway tile and press E to enter a landmark.</div>
  <script>
    const WORLD = ${safeJson};
    ${rendererSource}
    let audioOn = true;
    function chime(freq) {
      if (!audioOn || !window.AudioContext) return;
      const ac = new AudioContext();
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + 0.18);
    }
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const hud = document.getElementById('hud');
    const state = { world: WORLD, mode: 'overworld', activeVenue: null, player: { ...WORLD.spawn }, collected: new Set() };
    function isBlocked(x, y) {
      if (state.mode === 'overworld') {
        if (x < 0 || y < 0 || x >= WORLD.grid.width || y >= WORLD.grid.height) return true;
        return WORLD.venues.some((v) => x >= v.x && x < v.x + v.w && y >= v.y && y < v.y + v.h);
      }
      const intr = state.activeVenue.interior;
      if (x < 0 || y < 0 || x >= intr.width || y >= intr.height) return true;
      return (intr.obstacles || []).some((o) => o.x === x && o.y === y);
    }
    function checkInteriorPickup() {
      if (state.mode !== 'interior') return;
      const ks = state.activeVenue.interior.keepsake;
      if (state.player.x === ks.x && state.player.y === ks.y && !state.collected.has(state.activeVenue.id)) {
        state.collected.add(state.activeVenue.id);
        chime(660);
        hud.textContent = 'Collected keepsake: ' + ks.label + ' (' + state.collected.size + '/' + WORLD.venues.length + ' memories). Press E on green door to exit.';
      }
    }
    window.addEventListener('keydown', (e) => {
      const moves = { ArrowUp: [0, -1], w: [0, -1], ArrowDown: [0, 1], s: [0, 1], ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0] };
      if (moves[e.key]) {
        const [dx, dy] = moves[e.key];
        const nx = state.player.x + dx;
        const ny = state.player.y + dy;
        if (!isBlocked(nx, ny)) {
          state.player = { x: nx, y: ny };
          checkInteriorPickup();
          renderWorld(ctx, state, 36);
        }
      } else if (e.key.toLowerCase() === 'e') {
        if (state.mode === 'overworld') {
          const venue = WORLD.venues.find((v) => v.doorExit.x === state.player.x && v.doorExit.y === state.player.y);
          if (venue) {
            state.mode = 'interior';
            state.activeVenue = venue;
            state.player = { ...venue.interior.entrance };
            chime(523);
            hud.textContent = venue.name + ': "' + venue.interior.hostGreeting + '" (Walk to the gold token to collect keepsake; press E on green mat to exit.)';
            renderWorld(ctx, state, 36);
          }
        } else {
          const intr = state.activeVenue.interior;
          if (state.player.x === intr.entrance.x && state.player.y === intr.entrance.y) {
            state.player = { ...state.activeVenue.doorExit };
            hud.textContent = state.activeVenue.memory + ' (' + state.collected.size + '/' + WORLD.venues.length + ' keepsakes collected)';
            state.mode = 'overworld';
            state.activeVenue = null;
            chime(440);
            renderWorld(ctx, state, 36);
          }
        }
      }
    });
    document.getElementById('muteBtn').addEventListener('click', (e) => {
      audioOn = !audioOn;
      e.target.textContent = 'Audio: ' + (audioOn ? 'ON' : 'OFF');
    });
    renderWorld(ctx, state, 36);
  </script>
</body>
</html>`;
}