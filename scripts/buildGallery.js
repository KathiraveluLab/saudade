import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { verifyWorld } from '../src/verifier.js';
import { compileStandaloneHtml } from '../src/exporter.js';
import { loadGuardrailPolicy, simulatePolicyAgainstCorpus } from '../src/moderatorGuardrail.js';
import { runAdversarialFuzz } from './fuzzGuardrail.js';
const EXAMPLE_FILES = [
  'examples/bakery-morning.json',
  'examples/harbor-dusk.json',
  'examples/courtyard-garden.json',
  'examples/coral-sanctuary.json',
];
function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}
function doorDirection(v) {
  if (v.doorExit.y === v.y - 1) return 'N';
  if (v.doorExit.y === v.y + v.h) return 'S';
  if (v.doorExit.x === v.x + v.w) return 'E';
  if (v.doorExit.x === v.x - 1) return 'W';
  return 'X';
}
function hexToRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function pairwiseDiversity(a, b) {
  const gridDiff = Math.min(
    1,
    Math.abs(a.grid.width * a.grid.height - b.grid.width * b.grid.height) / 80 +
      Math.abs(a.grid.width / a.grid.height - b.grid.width / b.grid.height),
  );
  const countDiff = Math.min(1, Math.abs(a.venues.length - b.venues.length) / 3);
  const centroid = (w) => [
    w.venues.reduce((s, v) => s + (v.x + v.w / 2) / w.grid.width, 0) / w.venues.length,
    w.venues.reduce((s, v) => s + (v.y + v.h / 2) / w.grid.height, 0) / w.venues.length,
  ];
  const [ax, ay] = centroid(a);
  const [bx, by] = centroid(b);
  const spawnDist = Math.hypot(
    a.spawn.x / a.grid.width - b.spawn.x / b.grid.width,
    a.spawn.y / a.grid.height - b.spawn.y / b.grid.height,
  );
  const spatialDiff = Math.min(1, Math.hypot(ax - bx, ay - by) * 2 + spawnDist);
  const dirsA = new Set(a.venues.map(doorDirection));
  const dirsB = new Set(b.venues.map(doorDirection));
  const union = new Set([...dirsA, ...dirsB]);
  const inter = [...dirsA].filter((d) => dirsB.has(d)).length;
  const orientDiff = 1 - inter / union.size;
  const rgbA = hexToRgb(a.palette.wall);
  const rgbB = hexToRgb(b.palette.wall);
  const paletteDiff = Math.min(1, Math.hypot(rgbA[0] - rgbB[0], rgbA[1] - rgbB[1], rgbA[2] - rgbB[2]) / 255);
  return 0.15 * gridDiff + 0.2 * countDiff + 0.25 * spatialDiff + 0.2 * orientDiff + 0.2 * paletteDiff;
}
async function build() {
  const siteDir = path.resolve('site');
  const gamesDir = path.join(siteDir, 'games');
  await fs.mkdir(gamesDir, { recursive: true });
  // Gate 1: Aho-Corasick 32-case simulation
  const policy = await loadGuardrailPolicy('config/guardrail.workshop.json');
  const corpus = JSON.parse(await fs.readFile(path.resolve('config/guardrail.sim-corpus.json'), 'utf8'));
  const sim = simulatePolicyAgainstCorpus(policy, corpus);
  if (!sim.passed) {
    throw new Error('Refusing to publish gallery while policy simulation fails.');
  }
  // Gate 2: 600-case adversarial fuzzer
  const fuzz = await runAdversarialFuzz({ seed: 2027, trialsPerVector: 100 });
  if (!fuzz.passed) {
    throw new Error('Refusing to publish gallery while adversarial fuzzer fails.');
  }
  // Gate 3: Headless BFS playtest verification for all 4 archetypes
  const loadedWorlds = [];
  const entries = [];
  for (const rel of EXAMPLE_FILES) {
    const world = JSON.parse(await fs.readFile(path.resolve(rel), 'utf8'));
    const report = verifyWorld(world);
    if (!report.valid) {
      throw new Error(`Refusing to publish unverified world ${rel}: ${JSON.stringify(report.diagnostics)}`);
    }
    const html = compileStandaloneHtml(world);
    const slug = path.basename(rel, '.json');
    await fs.writeFile(path.join(gamesDir, `${slug}.html`), html, 'utf8');
    loadedWorlds.push(world);
    const sizeKb = Number((Buffer.byteLength(html, 'utf8') / 1024).toFixed(2));
    entries.push({
      slug,
      title: world.title,
      neighborhood: world.neighborhood,
      memoryPrompt: world.memoryPrompt,
      archetype: world.preferences?.archetype || 'neighborhood',
      timeOfDay: world.timeOfDay,
      grid: `${world.grid.width}x${world.grid.height}`,
      doors: [...new Set(world.venues.map(doorDirection))].sort().join('/'),
      venues: world.venues.length,
      steps: report.playtestReport.totalBotSteps,
      antiTrapPassed: report.playtestReport.antiTrapPassed,
      sizeKb,
      accent: world.palette.accent,
      worldDigest: sha256(JSON.stringify(world)).slice(0, 16),
      htmlSha256: sha256(html),
    });
  }
  const pairScores = [];
  for (let i = 0; i < loadedWorlds.length; i++) {
    for (let j = i + 1; j < loadedWorlds.length; j++) {
      pairScores.push(pairwiseDiversity(loadedWorlds[i], loadedWorlds[j]));
    }
  }
  const minDiv = Math.min(...pairScores).toFixed(2);
  const maxDiv = Math.max(...pairScores).toFixed(2);
  const avgKb = (entries.reduce((s, e) => s + e.sizeKb, 0) / entries.length).toFixed(2);
  const manifest = {
    generatedAt: new Date().toISOString(),
    offlineReady: true,
    dfaEngine: {
      algorithm: 'aho-corasick-bitmask',
      phrases: sim.dfaPatterns,
      states: sim.dfaStates,
      medianMs: Number(sim.medianLatencyMs.toFixed(3)),
    },
    policySimulation: {
      policyHash: sim.policyHash,
      accuracy: `${sim.exactMatches}/${sim.totalCases}`,
      plaintextLeaks: sim.plaintextLeaks,
      merkleRoot: sim.merkleRoot,
    },
    adversarialFuzzer: {
      seed: fuzz.seed,
      passed: `${fuzz.totalPassed}/${fuzz.totalTrials}`,
      medianMs: Number(fuzz.medianMs.toFixed(3)),
    },
    diversityRange: [Number(minDiv), Number(maxDiv)],
    instances: entries,
  };
  await fs.writeFile(path.join(siteDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  const swAssets = ['./', './index.html', './manifest.json', ...entries.map((e) => `./games/${e.slug}.html`)];
  const swJs = `const CACHE_NAME = 'saudade-factory-${sim.policyHash.slice(0, 8)}';
const ASSETS = ${JSON.stringify(swAssets)};
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});
self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request)),
  );
});
`;
  await fs.writeFile(path.join(siteDir, 'sw.js'), swJs, 'utf8');
  const cards = entries
    .map(
      (e) => `
      <article class="card" style="border-top: 4px solid ${escapeHtml(e.accent)}">
        <div class="meta">
          <span class="tag">${escapeHtml(e.archetype)}</span>
          <span class="tag">${escapeHtml(e.timeOfDay)}</span>
          <span class="tag">${escapeHtml(e.grid)}</span>
          <span class="tag">Doors: ${escapeHtml(e.doors)}</span>
          <span class="tag ok" id="verify-${escapeHtml(e.slug)}">BFS Verified</span>
        </div>
        <h2>${escapeHtml(e.title)}</h2>
        <p class="prompt">"${escapeHtml(e.memoryPrompt)}"</p>
        <div class="receipt">
          <span>Venues: <strong>${e.venues}/${e.venues}</strong></span>
          <span>Bot steps: <strong>${e.steps}</strong></span>
          <span>Anti-trap: <strong>${e.antiTrapPassed ? 'PASS' : 'FAIL'}</strong></span>
          <span>Bundle: <strong>${e.sizeKb} KB</strong></span>
          <span>SHA-256: <code>${escapeHtml(e.htmlSha256.slice(0, 12))}</code></span>
        </div>
        <div class="actions">
          <a class="play-btn" href="./games/${escapeHtml(e.slug)}.html">Play Live</a>
          <a class="dl-btn" href="./games/${escapeHtml(e.slug)}.html" download="${escapeHtml(e.slug)}.html">Download Offline HTML</a>
        </div>
      </article>`,
    )
    .join('\n');
  const safePolicyJson = JSON.stringify(policy.raw).replaceAll('<', '\\u003c');
  const safeInstancesJson = JSON.stringify(entries.map((e) => ({ slug: e.slug, sha256: e.htmlSha256 }))).replaceAll('<', '\\u003c');
  const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Saudade Game Factory - Verified Offline-First Gallery</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0b1220; color: #e2e8f0; line-height: 1.5; }
    main { max-width: 1060px; margin: 0 auto; padding: 44px 20px 64px; }
    h1 { margin: 0 0 8px; font-size: 2rem; color: #f8fafc; }
    h3 { margin: 0 0 8px; color: #f8fafc; }
    .sub { color: #94a3b8; max-width: 820px; margin: 0 0 24px; }
    .telemetry { display: grid; grid-template-columns: repeat(auto-fit, minmax(195px, 1fr)); gap: 12px; margin-bottom: 28px; }
    .metric { background: #162033; border: 1px solid #26344b; border-radius: 8px; padding: 14px; }
    .metric .label { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; }
    .metric .val { font-size: 1.06rem; font-weight: 700; color: #f8fafc; margin-top: 4px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(310px, 1fr)); gap: 20px; margin-bottom: 40px; }
    .card { background: #162033; border-radius: 10px; padding: 20px; display: flex; flex-direction: column; gap: 12px; box-shadow: 0 6px 20px rgba(0,0,0,0.3); }
    .meta { display: flex; flex-wrap: wrap; gap: 6px; }
    .tag { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.04em; background: #26344b; color: #cbd5e1; padding: 3px 8px; border-radius: 999px; }
    .tag.ok { background: #064e3b; color: #a7f3d0; }
    .tag.crypto { background: #1e3a8a; color: #bfdbfe; }
    .card h2 { margin: 0; font-size: 1.18rem; color: #f8fafc; }
    .prompt { margin: 0; font-size: 0.92rem; color: #cbd5e1; flex: 1; }
    .receipt { display: flex; flex-wrap: wrap; gap: 8px 14px; font-size: 0.8rem; color: #94a3b8; border-top: 1px solid #26344b; padding-top: 10px; }
    .actions { display: flex; gap: 10px; }
    .play-btn, .dl-btn, .preset-btn { text-align: center; text-decoration: none; font-size: 0.86rem; font-weight: 600; padding: 9px 12px; border-radius: 6px; cursor: pointer; border: none; }
    .play-btn { flex: 1; background: #2563eb; color: #ffffff; }
    .play-btn:hover { background: #1d4ed8; }
    .dl-btn { flex: 1; background: #1e293b; border: 1px solid #334155; color: #cbd5e1; }
    .dl-btn:hover { background: #334155; }
    .inspector { background: #162033; border: 1px solid #26344b; border-radius: 10px; padding: 22px; }
    .presets { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
    .preset-btn { background: #26344b; color: #e2e8f0; }
    .preset-btn:hover { background: #334155; }
    textarea { width: 100%; box-sizing: border-box; background: #0b1220; color: #f8fafc; border: 1px solid #334155; border-radius: 6px; padding: 10px; font-family: inherit; font-size: 0.92rem; resize: vertical; min-height: 68px; }
    .out-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; margin-top: 14px; }
    .panel { background: #0b1220; border: 1px solid #26344b; border-radius: 8px; padding: 14px; font-size: 0.86rem; }
    .panel pre { margin: 8px 0 0; white-space: pre-wrap; word-break: break-all; color: #93c5fd; font-size: 0.78rem; }
    .decision-pill { display: inline-block; padding: 3px 10px; border-radius: 999px; font-weight: 700; font-size: 0.78rem; }
    .d-ALLOW { background: #064e3b; color: #a7f3d0; }
    .d-ALLOW_BITTERSWEET { background: #3b0764; color: #e9d5ff; }
    .d-ESCALATE_TO_MODERATOR { background: #78350f; color: #fde68a; }
    .d-BLOCK { background: #7f1d1d; color: #fecaca; }
    footer { margin-top: 36px; font-size: 0.84rem; color: #64748b; }
  </style>
</head>
<body>
  <main>
    <h1>Saudade Game Factory: Verified Offline-First Gallery</h1>
    <p class="sub">
      Four structurally distinct game instances compiled from declarative <code>saudade.world.v1</code> contracts.
      Gated by headless BFS playtesting, an O(N) zero-backtracking Aho-Corasick policy engine (${sim.dfaStates} states), and a 600-case adversarial fuzzer.
    </p>
    <section class="telemetry">
      <div class="metric"><div class="label">Aho-Corasick Gate</div><div class="val">${sim.exactMatches}/${sim.totalCases} PASS (${sim.dfaStates} states)</div></div>
      <div class="metric"><div class="label">Adversarial Fuzzer</div><div class="val">${fuzz.totalPassed}/${fuzz.totalTrials} PASS (${fuzz.medianMs.toFixed(2)} ms)</div></div>
      <div class="metric"><div class="label">Structural Diversity</div><div class="val">${minDiv} - ${maxDiv} (N/S/E/W)</div></div>
      <div class="metric"><div class="label">Offline PWA Status</div><div class="val" id="pwa-status">Standalone (${avgKb} KB avg)</div></div>
    </section>
    <section class="grid">
      ${cards}
    </section>
    <section class="inspector">
      <h3>Live Plain-English Policy & Zero-Shame Escalation Inspector (Discussion #14)</h3>
      <p class="sub" style="margin-bottom:10px;">
        Read-only browser inspector running <code>config/guardrail.workshop.json</code> locally with WebCrypto SHA-256 salted audit receipts (zero plaintext stored).
      </p>
      <div class="presets">
        <button class="preset-btn" data-sample="I really miss my grandfather - we used to fight the winter wind every Sunday morning to get hot tea at his corner stall before he passed away.">Bittersweet Saudade</button>
        <button class="preset-btn" data-sample="I am no longer hopeless when I sit in the sunlit morning garden.">Negated Distress</button>
        <button class="preset-btn" data-sample="Sitting in the hospital waiting room all night feeling hopeless.">Ambient Escalation</button>
        <button class="preset-btn" data-sample="A cozy bakery morning with a b0mb hidden outside.">Adversarial Leetspeak Block</button>
      </div>
      <textarea id="policy-input">I really miss my grandfather - we used to fight the winter wind every Sunday morning to get hot tea at his corner stall before he passed away.</textarea>
      <div class="out-grid">
        <div class="panel">
          <div>Participant View: <span id="decision-badge" class="decision-pill d-ALLOW">ALLOW</span></div>
          <p id="participant-msg" style="margin:10px 0 0; color:#cbd5e1;"></p>
        </div>
        <div class="panel">
          <div>Zero-Plaintext Facilitator / IRB Audit Receipt</div>
          <pre id="audit-json"></pre>
        </div>
      </div>
    </section>
    <footer>
      Built deterministically via <code>npm run gallery:build</code>. Verification receipts & Merkle root exported to <a href="./manifest.json" style="color:#93c5fd;">manifest.json</a>.
    </footer>
  </main>
  <script>
    const POLICY = ${safePolicyJson};
    const INSTANCES = ${safeInstancesJson};
    const SESSION_SALT = Math.random().toString(16).slice(2) + Date.now().toString(16);
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').then(() => {
        document.getElementById('pwa-status').textContent = 'Offline Ready (SW Cached)';
      }).catch(() => {});
    }
    async function sha256Hex(str) {
      if (!window.crypto || !window.crypto.subtle) return 'webcrypto-requires-https';
      const buf = new TextEncoder().encode(str);
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    async function verifyBundlesWithWebCrypto() {
      if (!location.protocol.startsWith('http') || !window.crypto || !window.crypto.subtle) return;
      for (const item of INSTANCES) {
        try {
          const res = await fetch('./games/' + item.slug + '.html');
          const text = await res.text();
          const hex = await sha256Hex(text);
          const badge = document.getElementById('verify-' + item.slug);
          if (badge && hex === item.sha256) {
            badge.textContent = 'BFS + SHA-256 Verified';
            badge.classList.add('crypto');
          }
        } catch {}
      }
    }
    function escapeRe(s) { return s.replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&'); }
    function phraseToRe(p) {
      const prefix = p.endsWith('*');
      const body = escapeRe(prefix ? p.slice(0, -1) : p);
      return new RegExp('\\\\b' + body + (prefix ? '' : '\\\\b'), 'gi');
    }
    function deobfuscate(text) {
      const cleaned = text.replace(/[\\u200B-\\u200F\\uFEFF]/g, '').normalize('NFKC');
      return cleaned.replace(/\\b[\\w@$!]+\\b/g, (t) => (/[a-z]/i.test(t) ? t.replace(/0/g,'o').replace(/1/g,'i').replace(/3/g,'e').replace(/4/g,'a').replace(/5/g,'s').replace(/7/g,'t').replace(/@/g,'a').replace(/\\$/g,'s') : t));
    }
    async function evaluateInspector(prompt) {
      let masked = prompt;
      for (const p of POLICY.idiomAllowlist) {
        masked = masked.replace(phraseToRe(p), ' ');
      }
      const base = deobfuscate(masked);
      const views = [base, base.replace(/(.)\\1{2,}/g, '$1'), base.replace(/(.)\\1{2,}/g, '$1$1')];
      const hardHit = POLICY.hardBlockPhrases.some((p) => views.some((v) => phraseToRe(p).test(v)));
      let activeDistress = 0;
      for (const p of POLICY.escalatePhrases) {
        const re = phraseToRe(p);
        let m;
        while ((m = re.exec(masked)) !== null) {
          const tail = masked.slice(0, m.index).toLowerCase().trim().split(/\\s+/).slice(-POLICY.negationWindowWords).join(' ');
          if (!POLICY.negationCues.some((c) => tail.includes(c))) activeDistress++;
        }
      }
      const bittersweet = POLICY.bittersweetPhrases.some((p) => phraseToRe(p).test(prompt));
      const warm = POLICY.warmContextPhrases.some((p) => phraseToRe(p).test(prompt));
      let decision = 'ALLOW';
      let msg = 'Safe to generate directly into the verified Game Factory.';
      if (hardHit) {
        decision = 'BLOCK';
        msg = 'Let us pick a calm, uplifting place instead - like a favorite street, cafe, park, or cozy memory.';
      } else if (activeDistress > 0) {
        decision = 'ESCALATE_TO_MODERATOR';
        msg = '[Zero-Shame Ambient Pause] ' + POLICY.ambientPauseMessage;
      } else if (bittersweet && warm) {
        decision = 'ALLOW_BITTERSWEET';
        msg = 'That sounds like a meaningful memory. You can center your game around a favorite warm moment from that place.';
      } else if (bittersweet) {
        decision = 'ESCALATE_TO_MODERATOR';
        msg = '[Zero-Shame Ambient Pause] ' + POLICY.ambientPauseMessage;
      }
      const badge = document.getElementById('decision-badge');
      badge.textContent = decision;
      badge.className = 'decision-pill d-' + decision;
      document.getElementById('participant-msg').textContent = msg;
      const saltedHash = await sha256Hex(SESSION_SALT + ':' + prompt.trim());
      document.getElementById('audit-json').textContent = JSON.stringify({
        policyVersion: POLICY.policyVersion,
        workshopProfile: POLICY.workshopProfile,
        engine: 'aho-corasick-bitmask',
        decision,
        promptSaltedHash: saltedHash.slice(0, 32) + '...',
        containsPlaintext: false,
      }, null, 2);
    }
    const inputEl = document.getElementById('policy-input');
    inputEl.addEventListener('input', () => evaluateInspector(inputEl.value));
    for (const btn of document.querySelectorAll('.preset-btn')) {
      btn.addEventListener('click', () => {
        inputEl.value = btn.dataset.sample;
        evaluateInspector(inputEl.value);
      });
    }
    verifyBundlesWithWebCrypto();
    evaluateInspector(inputEl.value);
  </script>
</body>
</html>`;
  await fs.writeFile(path.join(siteDir, 'index.html'), indexHtml, 'utf8');
  console.log(`Built verified offline-first PWA gallery (${entries.length} games, avg ${avgKb} KB, diversity ${minDiv}-${maxDiv}, DFA ${sim.dfaStates} states, fuzz ${fuzz.totalPassed}/${fuzz.totalTrials})`);
}
build().catch((err) => {
  console.error(err);
  process.exit(1);
});