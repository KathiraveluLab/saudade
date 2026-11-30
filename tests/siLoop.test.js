import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { SCHEMA_VERSION } from '../src/schema.js';
import { checkPositiveMemory, checkPeerFeedback } from '../src/guardrail.js';
import { verifyWorld } from '../src/verifier.js';
import { runSiLoop, repairWorldFromDiagnostics } from '../src/siLoop.js';
import { compileStandaloneHtml } from '../src/exporter.js';
import { createServer } from '../server.js';
test('positive-memory guardrail blocks violent and relapse-trigger prompts with warm redirect', () => {
  const violent = checkPositiveMemory('A battlefield with a sword fight and explosions');
  assert.equal(violent.safe, false);
  assert.ok(violent.categories.includes('violence'));
  assert.match(violent.redirectPrompt, /happy place/i);
  const relapse = checkPositiveMemory('Standing outside the old liquor store trying not to binge drink');
  assert.equal(relapse.safe, false);
  assert.ok(relapse.categories.includes('substance-trigger'));
});
test('peer-evaluation guardrail blocks dismissive reviews and approves constructive ones', () => {
  const harsh = checkPeerFeedback('This game looks ugly and boring.');
  assert.equal(harsh.constructive, false);
  assert.ok(harsh.issues.length > 0);
  assert.match(harsh.suggestion, /encourage/i);
  const kind = checkPeerFeedback('I really liked the harbor lighting and the cozy bookshop note.');
  assert.equal(kind.constructive, true);
  assert.equal(kind.issues.length, 0);
});
test('headless playtest bot catches overlaps, blocked doorways, and sealed interiors', () => {
  const broken = {
    schemaVersion: SCHEMA_VERSION,
    title: 'Broken Layout',
    neighborhood: 'Test Quarter',
    memoryPrompt: 'Sunny street',
    grid: { width: 14, height: 10 },
    spawn: { x: 1, y: 9 },
    venues: [
      {
        id: 'bakery',
        name: 'Warm Bakery',
        x: 2,
        y: 2,
        w: 4,
        h: 3,
        doorExit: { x: 4, y: 5 },
        memory: 'Fresh bread.',
        interior: {
          width: 6,
          height: 6,
          entrance: { x: 2, y: 5 },
          host: { x: 2, y: 1, name: 'Ana' },
          keepsake: { x: 4, y: 1, label: 'Roll' },
          obstacles: [0, 1, 2, 3, 4, 5].map((x) => ({ x, y: 3 })),
          hostGreeting: 'Welcome!',
        },
      },
      {
        id: 'overlapper',
        name: 'Side Cafe',
        x: 3,
        y: 4,
        w: 4,
        h: 3,
        doorExit: { x: 5, y: 7 },
        memory: 'Quiet coffee.',
        interior: {
          width: 6,
          height: 6,
          entrance: { x: 2, y: 5 },
          host: { x: 2, y: 1, name: 'Ben' },
          keepsake: { x: 4, y: 1, label: 'Cup' },
          obstacles: [],
          hostGreeting: 'Hello!',
        },
      },
    ],
  };
  const result = verifyWorld(broken);
  assert.equal(result.valid, false);
  const codes = new Set(result.diagnostics.map((d) => d.code));
  assert.ok(codes.has('VENUE_OVERLAP'));
  assert.ok(codes.has('DOOR_BLOCKED'));
  assert.equal(result.playtestReport.antiTrapPassed, false);
});
test('diagnostic-driven repair solver fixes arbitrary multi-fault worlds cleanly', () => {
  const broken = {
    schemaVersion: SCHEMA_VERSION,
    title: 'Battlefield Bakery',
    neighborhood: 'Test Quarter',
    memoryPrompt: 'Warm morning walk',
    grid: { width: 16, height: 12 },
    spawn: { x: 2, y: 2 }, // blocked by venue!
    venues: [
      {
        id: 'v1',
        name: 'Corner Bakery',
        x: 1,
        y: 1,
        w: 4,
        h: 3,
        doorExit: { x: 3, y: 4 },
        memory: 'Warm bread.',
        interior: {
          width: 6,
          height: 6,
          entrance: { x: 2, y: 5 },
          host: { x: 2, y: 1, name: 'Ana' },
          keepsake: { x: 4, y: 1, label: 'Loaf' },
          obstacles: [0, 1, 2, 3, 4, 5].map((x) => ({ x, y: 3 })),
          hostGreeting: 'Welcome!',
        },
      },
    ],
  };
  const first = verifyWorld(broken);
  assert.equal(first.valid, false);
  const { world: fixed, repairedActions } = repairWorldFromDiagnostics(broken, first.diagnostics);
  assert.ok(repairedActions.length >= 3);
  const second = verifyWorld(fixed);
  assert.equal(second.valid, true, JSON.stringify(second.diagnostics));
  assert.equal(second.playtestReport.passed, true);
  assert.equal(second.playtestReport.venuesVisited, 1);
});
test('SI loop detects draft faults on attempt 1 and converges to verified world on attempt 2', async () => {
  const res = await runSiLoop('Walking past a warm bakery near the sunlit park at golden hour', {
    provider: 'offline-solver',
    injectDemoFaults: true,
  });
  assert.equal(res.status, 'verified');
  assert.equal(res.attemptsUsed, 2);
  assert.equal(res.auditTrail[0].valid, false);
  assert.equal(res.auditTrail[1].valid, true);
  assert.equal(res.playtestReport.passed, true);
  assert.equal(res.playtestReport.venuesVisited, 3);
  assert.ok(res.playtestReport.totalSteps > 10);
});
test('SI loop respects maxAttempts budget when generator remains unrepairable', async () => {
  const res = await runSiLoop('Cozy seaside harbor walk', {
    maxAttempts: 2,
    customGenerator: () => ({ schemaVersion: SCHEMA_VERSION, title: 'Bad', neighborhood: 'Bad' }),
  });
  assert.equal(res.status, 'failed');
  assert.equal(res.attemptsUsed, 2);
  assert.equal(res.world, null);
});
test('standalone HTML5 exporter rejects unverified worlds and bundles verified worlds cleanly', async () => {
  assert.throws(() => compileStandaloneHtml({ schemaVersion: SCHEMA_VERSION }), /unverified world/i);
  const res = await runSiLoop('Quiet afternoon by the harbor bookshop', {
    provider: 'offline-solver',
    injectDemoFaults: false,
  });
  const html = compileStandaloneHtml(res.world);
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /Harbor Promenade/);
  assert.match(html, /renderWorld/);
  assert.equal(html.includes('</script><script>'), false);
});
test('HTTP API serves generation, peer-feedback guardrail, and standalone HTML export', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const genRes = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Sunny morning in a peaceful garden park', injectDemoFaults: true }),
    });
    assert.equal(genRes.status, 200);
    const genData = await genRes.json();
    assert.equal(genData.status, 'verified');
    const fbRes = await fetch(`${base}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feedback: 'This looks boring and lazy' }),
    });
    const fbData = await fbRes.json();
    assert.equal(fbData.constructive, false);
    const expRes = await fetch(`${base}/api/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ world: genData.world }),
    });
    assert.equal(expRes.status, 200);
    const exportedHtml = await expRes.text();
    assert.match(exportedHtml, /Sunlit Parkside/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
test('compliance check: zero emoji characters across all source, UI, and test files', async () => {
  const emojiRegex = /\p{Extended_Pictographic}/u;
  const files = [
    'src/schema.js',
    'src/guardrail.js',
    'src/verifier.js',
    'src/siLoop.js',
    'src/renderer.js',
    'src/exporter.js',
    'server.js',
    'index.html',
    'tests/siLoop.test.js',
  ];
  for (const file of files) {
    const content = await fs.readFile(path.resolve(file), 'utf8');
    assert.equal(emojiRegex.test(content), false, `Emoji found in ${file}`);
  }
});