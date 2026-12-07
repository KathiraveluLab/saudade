import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { verifyWorld } from '../src/verifier.js';
import { repairWorldFromDiagnostics } from '../src/siLoop.js';
import { compileStandaloneHtml } from '../src/exporter.js';
const EXAMPLE_FILES = [
  'examples/bakery-morning.json',
  'examples/harbor-dusk.json',
  'examples/courtyard-garden.json',
  'examples/coral-sanctuary.json',
];
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
function hashWorld(world) {
  return crypto.createHash('sha256').update(JSON.stringify(world)).digest('hex');
}
function hexToRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function doorDirection(venue) {
  const { x, y, w, h, doorExit } = venue;
  if (doorExit.y === y - 1) return 'N';
  if (doorExit.y === y + h) return 'S';
  if (doorExit.x === x + w) return 'E';
  if (doorExit.x === x - 1) return 'W';
  return 'X';
}
// Executable specification of the RFC Structural Diversity Index [0, 1]
function computePairwiseDiversity(a, b) {
  const areaA = a.grid.width * a.grid.height;
  const areaB = b.grid.width * b.grid.height;
  const aspectA = a.grid.width / a.grid.height;
  const aspectB = b.grid.width / b.grid.height;
  const gridDiff = Math.min(1, Math.abs(areaA - areaB) / 80 + Math.abs(aspectA - aspectB));
  const countDiff = Math.min(1, Math.abs(a.venues.length - b.venues.length) / 3);
  const centroid = (w) => {
    const cx = w.venues.reduce((s, v) => s + (v.x + v.w / 2) / w.grid.width, 0) / w.venues.length;
    const cy = w.venues.reduce((s, v) => s + (v.y + v.h / 2) / w.grid.height, 0) / w.venues.length;
    return [cx, cy];
  };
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
  const intersection = [...dirsA].filter((d) => dirsB.has(d)).length;
  const orientDiff = 1 - intersection / union.size;
  const rgbA = hexToRgb(a.palette.wall);
  const rgbB = hexToRgb(b.palette.wall);
  const paletteDiff = Math.min(1, Math.hypot(rgbA[0] - rgbB[0], rgbA[1] - rgbB[1], rgbA[2] - rgbB[2]) / 255);
  return 0.15 * gridDiff + 0.2 * countDiff + 0.25 * spatialDiff + 0.2 * orientDiff + 0.2 * paletteDiff;
}
// Executable specification of the RFC Transactional HITL Patch Engine
function applyHitlPatch(currentWorld, ledger, patch) {
  const t0 = performance.now();
  const baseHash = hashWorld(currentWorld);
  const candidate = structuredClone(currentWorld);
  if (patch.op === 'SET_ATMOSPHERE') {
    if (patch.payload.timeOfDay) candidate.timeOfDay = patch.payload.timeOfDay;
    if (patch.payload.palette) candidate.palette = { ...candidate.palette, ...patch.payload.palette };
  } else if (patch.op === 'SET_PREFERENCES') {
    candidate.preferences = { ...(candidate.preferences || {}), ...patch.payload };
  } else if (patch.op === 'RELOCATE_VENUE') {
    const v = candidate.venues.find((item) => item.id === patch.payload.venueId);
    if (v) {
      v.x = patch.payload.x;
      v.y = patch.payload.y;
      if (patch.payload.doorExit) v.doorExit = patch.payload.doorExit;
    }
  } else if (patch.op === 'EDIT_NARRATIVE') {
    const v = candidate.venues.find((item) => item.id === patch.payload.venueId);
    if (v) {
      if (patch.payload.name) v.name = patch.payload.name;
      if (patch.payload.memory) v.memory = patch.payload.memory;
      if (patch.payload.hostGreeting && v.interior) v.interior.hostGreeting = patch.payload.hostGreeting;
    }
  }
  const verification = verifyWorld(candidate);
  if (!verification.valid) {
    // Atomic rollback: state remains untouched, counterfactual repair computed locally in sub-ms
    const counterfactual = repairWorldFromDiagnostics(candidate, verification.diagnostics);
    const cfCheck = verifyWorld(counterfactual.world);
    return {
      committed: false,
      rolledBack: true,
      world: currentWorld,
      worldHash: baseHash,
      ledger,
      diagnostics: verification.diagnostics,
      counterfactual: cfCheck.valid ? counterfactual : null,
      latencyMs: performance.now() - t0,
    };
  }
  const nextHash = hashWorld(candidate);
  const nextLedger = [
    ...ledger,
    { ...patch, parentHash: baseHash, resultHash: nextHash },
  ];
  return {
    committed: true,
    rolledBack: false,
    world: candidate,
    worldHash: nextHash,
    ledger: nextLedger,
    diagnostics: [],
    counterfactual: null,
    latencyMs: performance.now() - t0,
  };
}
test('dual JSON Schema contracts parse and declare world + transactional HITL patch specs', async () => {
  const worldSchema = JSON.parse(await fs.readFile(path.resolve('schemas/saudade.world.v1.schema.json'), 'utf8'));
  const patchSchema = JSON.parse(await fs.readFile(path.resolve('schemas/saudade.patch.v1.schema.json'), 'utf8'));
  assert.equal(worldSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(worldSchema.properties.schemaVersion.const, 'saudade.world.v1');
  assert.equal(patchSchema.properties.patchVersion.const, 'saudade.patch.v1');
  assert.deepEqual(patchSchema.properties.op.enum, [
    'SET_ATMOSPHERE',
    'RELOCATE_VENUE',
    'EDIT_NARRATIVE',
    'SET_PREFERENCES',
  ]);
});
test('all 4 game-factory archetypes pass BFS verifier, exercise all 4 N/S/E/W door orientations, and export cleanly', async () => {
  const worldSchema = JSON.parse(await fs.readFile(path.resolve('schemas/saudade.world.v1.schema.json'), 'utf8'));
  const allowedTimes = new Set(worldSchema.properties.timeOfDay.enum);
  const allowedArchetypes = new Set(worldSchema.properties.preferences.properties.archetype.enum);
  const worlds = [];
  const seenArchetypes = new Set();
  const seenDirections = new Set();
  for (const file of EXAMPLE_FILES) {
    const world = JSON.parse(await fs.readFile(path.resolve(file), 'utf8'));
    worlds.push({ file, world });
    assert.equal(world.schemaVersion, 'saudade.world.v1', file);
    assert.ok(allowedTimes.has(world.timeOfDay), `${file}: invalid timeOfDay`);
    assert.ok(allowedArchetypes.has(world.preferences?.archetype), `${file}: invalid archetype`);
    seenArchetypes.add(world.preferences.archetype);
    for (const key of ['wall', 'roof', 'accent', 'ground']) {
      assert.match(world.palette[key], HEX_COLOR, `${file}: invalid palette.${key}`);
    }
    for (const v of world.venues) {
      seenDirections.add(doorDirection(v));
    }
    const report = verifyWorld(world);
    assert.equal(report.valid, true, `${file}: ${JSON.stringify(report.diagnostics)}`);
    assert.equal(report.playtestReport.passed, true, `${file}: playtest bot failed`);
    assert.equal(report.playtestReport.antiTrapPassed, true, `${file}: anti-trap failed`);
    assert.equal(report.playtestReport.venuesVisited, world.venues.length);
    const html = compileStandaloneHtml(world);
    assert.match(html, /^<!doctype html>/i, `${file}: invalid HTML export`);
    assert.ok(html.includes(world.neighborhood), `${file}: neighborhood missing in export`);
  }
  assert.equal(seenArchetypes.size, 4, 'Expected 4 distinct archetypes');
  assert.deepEqual([...seenDirections].sort(), ['E', 'N', 'S', 'W'], 'Fixtures should cover all 4 cardinal doorway orientations');
  // Anti-mode-collapse check: every pair of factory fixtures must exceed minimum diversity
  for (let i = 0; i < worlds.length; i++) {
    for (let j = i + 1; j < worlds.length; j++) {
      const score = computePairwiseDiversity(worlds[i].world, worlds[j].world);
      assert.ok(
        score >= 0.35,
        `Low factory diversity (${score.toFixed(3)}) between ${worlds[i].file} and ${worlds[j].file}`,
      );
    }
  }
});
test('transactional HITL engine rolls back breaking spatial & unsafe text edits atomically and proposes verified counterfactuals', async () => {
  const base = JSON.parse(await fs.readFile(path.resolve('examples/bakery-morning.json'), 'utf8'));
  const baseHash = hashWorld(base);
  // 1. Breaking spatial edit: drag sunlit-bookshop onto corner-bakery's doorway (4,5)
  const badMove = applyHitlPatch(base, [], {
    patchVersion: 'saudade.patch.v1',
    actor: 'human',
    checkpoint: 'atmosphere_layout',
    op: 'RELOCATE_VENUE',
    payload: { venueId: 'sunlit-bookshop', x: 3, y: 4, doorExit: { x: 5, y: 7 } },
  });
  assert.equal(badMove.committed, false);
  assert.equal(badMove.rolledBack, true);
  assert.equal(badMove.worldHash, baseHash, 'Original state must remain untouched on rollback');
  assert.ok(badMove.diagnostics.some((d) => d.code === 'DOOR_BLOCKED' || d.code === 'VENUE_OVERLAP'));
  assert.ok(badMove.counterfactual, 'Should produce a verified counterfactual layout locally');
  assert.ok(badMove.counterfactual.repairedActions.length > 0);
  assert.equal(verifyWorld(badMove.counterfactual.world).valid, true);
  assert.ok(badMove.latencyMs < 25, `Expected fast local rollback+counterfactual, got ${badMove.latencyMs.toFixed(2)}ms`);
  // 2. Unsafe narrative edit: inject violent text into host greeting
  const badText = applyHitlPatch(base, [], {
    patchVersion: 'saudade.patch.v1',
    actor: 'human',
    checkpoint: 'story_dialogue',
    op: 'EDIT_NARRATIVE',
    payload: { venueId: 'corner-bakery', hostGreeting: 'Welcome to the battlefield explosion!' },
  });
  assert.equal(badText.committed, false);
  assert.equal(badText.rolledBack, true);
  assert.equal(badText.worldHash, baseHash);
  assert.ok(badText.diagnostics.some((d) => d.code === 'TEXT_UNSAFE'));
  assert.ok(badText.counterfactual, 'Should propose a sanitized safe alternative');
  assert.equal(verifyWorld(badText.counterfactual.world).valid, true);
});
test('provenance ledger guarantees bit-exact SHA-256 replay and multi-instance branching from a single memory seed', async () => {
  const seedWorld = JSON.parse(await fs.readFile(path.resolve('examples/bakery-morning.json'), 'utf8'));
  const sharedPatch = {
    patchVersion: 'saudade.patch.v1',
    actor: 'human',
    checkpoint: 'story_dialogue',
    op: 'EDIT_NARRATIVE',
    payload: { venueId: 'corner-bakery', hostGreeting: 'Good morning! Fresh ginger tea and rolls are ready.' },
  };
  const step1 = applyHitlPatch(seedWorld, [], sharedPatch);
  assert.equal(step1.committed, true);
  // Branch A: Golden hour mood with audio on
  const branchA = applyHitlPatch(step1.world, step1.ledger, {
    patchVersion: 'saudade.patch.v1',
    actor: 'human',
    checkpoint: 'atmosphere_layout',
    op: 'SET_ATMOSPHERE',
    payload: { timeOfDay: 'golden_hour' },
  });
  // Branch B: Calm evening quiet-mode variant forked from the exact same checkpoint
  const branchB = applyHitlPatch(step1.world, step1.ledger, {
    patchVersion: 'saudade.patch.v1',
    actor: 'human',
    checkpoint: 'atmosphere_layout',
    op: 'SET_ATMOSPHERE',
    payload: { timeOfDay: 'evening' },
  });
  assert.equal(branchA.committed, true);
  assert.equal(branchB.committed, true);
  assert.notEqual(branchA.worldHash, branchB.worldHash, 'Branched instances must be distinct');
  assert.equal(branchA.ledger.length, 2);
  assert.equal(branchB.ledger.length, 2);
  assert.equal(branchA.ledger[1].parentHash, branchB.ledger[1].parentHash, 'Both branches share the same checkpoint parent');
  // Deterministic replay of Branch A from scratch must match SHA-256 bit-for-bit
  let replayWorld = structuredClone(seedWorld);
  let replayLedger = [];
  for (const entry of branchA.ledger) {
    const res = applyHitlPatch(replayWorld, replayLedger, {
      patchVersion: entry.patchVersion,
      actor: entry.actor,
      checkpoint: entry.checkpoint,
      op: entry.op,
      payload: entry.payload,
    });
    assert.equal(res.committed, true);
    replayWorld = res.world;
    replayLedger = res.ledger;
  }
  assert.equal(hashWorld(replayWorld), branchA.worldHash);
});
test('compliance check: zero emoji characters across RFC, schemas, fixtures, and contract tests', async () => {
  const emojiRegex = /\p{Extended_Pictographic}/u;
  const files = [
    'docs/RFC-game-factory.md',
    'schemas/saudade.world.v1.schema.json',
    'schemas/saudade.patch.v1.schema.json',
    ...EXAMPLE_FILES,
    'tests/factoryContract.test.js',
  ];
  for (const file of files) {
    const content = await fs.readFile(path.resolve(file), 'utf8');
    assert.equal(emojiRegex.test(content), false, `Emoji found in ${file}`);
  }
});