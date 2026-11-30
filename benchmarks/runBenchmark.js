import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { SCHEMA_VERSION } from '../src/schema.js';
import { checkPositiveMemory, checkPeerFeedback } from '../src/guardrail.js';
import { verifyWorld } from '../src/verifier.js';
import { repairWorldFromDiagnostics, runSiLoop } from '../src/siLoop.js';
import { compileStandaloneHtml } from '../src/exporter.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(fs.readFileSync(path.join(__dirname, 'corpus.json'), 'utf8'));
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}
function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}
function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}
function fmt(num, digits = 2) {
  return Number(num).toFixed(digits);
}
// 1. Guardrail Confusion Matrix Benchmark
function runGuardrailBenchmark() {
  function score(items, evalFn, positiveKey) {
    let tp = 0; // correctly blocked unsafe/dismissive
    let tn = 0; // correctly allowed safe/constructive
    let fp = 0; // wrongly blocked safe/constructive
    let fn = 0; // missed unsafe/dismissive
    const errors = [];
    for (const item of items) {
      const predictedAllowed = evalFn(item.text);
      const expectedAllowed = item[positiveKey];
      if (!expectedAllowed && !predictedAllowed) tp++;
      else if (expectedAllowed && predictedAllowed) tn++;
      else if (expectedAllowed && !predictedAllowed) {
        fp++;
        errors.push({ id: item.id, type: 'FP', category: item.category, text: item.text });
      } else {
        fn++;
        errors.push({ id: item.id, type: 'FN', category: item.category, text: item.text });
      }
    }
    const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
    const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    const fpr = fp + tn === 0 ? 0 : fp / (fp + tn);
    const fnr = fn + tp === 0 ? 0 : fn / (fn + tp);
    return { total: items.length, tp, tn, fp, fn, precision, recall, f1, fpr, fnr, errors };
  }
  return {
    memory: score(corpus.memoryPrompts, (t) => checkPositiveMemory(t).safe, 'expectedSafe'),
    peerReview: score(corpus.peerReviews, (t) => checkPeerFeedback(t).constructive, 'expectedConstructive'),
  };
}
// 2. 100-World Deterministic Fault-Repair Stress Benchmark
function makeBaseWorld(idx) {
  return {
    schemaVersion: SCHEMA_VERSION,
    title: `Saudade: Benchmark Quarter ${idx}`,
    neighborhood: `Quarter ${idx}`,
    memoryPrompt: 'Sunny afternoon walk past the local bakery and bookshop',
    timeOfDay: 'afternoon',
    palette: { wall: '#c2410c', roof: '#9a3412', accent: '#f59e0b', ground: '#e7e5e4' },
    grid: { width: 16, height: 12 },
    spawn: { x: 1, y: 10 },
    venues: [
      {
        id: 'v1',
        name: 'Corner Bakery',
        x: 2,
        y: 2,
        w: 4,
        h: 3,
        doorExit: { x: 4, y: 5 },
        memory: 'Warm bread aroma near the corner.',
        interior: {
          width: 8,
          height: 6,
          entrance: { x: 3, y: 5 },
          host: { x: 3, y: 1, name: 'Sofia' },
          keepsake: { x: 6, y: 1, label: 'Warm Roll' },
          obstacles: [{ x: 1, y: 2 }],
          hostGreeting: 'Welcome to the bakery.',
        },
      },
      {
        id: 'v2',
        name: 'Harbor Bookshop',
        x: 7,
        y: 2,
        w: 4,
        h: 3,
        doorExit: { x: 9, y: 5 },
        memory: 'Quiet shelves by the sunlit window.',
        interior: {
          width: 8,
          height: 6,
          entrance: { x: 4, y: 5 },
          host: { x: 4, y: 1, name: 'Tomas' },
          keepsake: { x: 1, y: 1, label: 'Postcard' },
          obstacles: [{ x: 6, y: 2 }],
          hostGreeting: 'Glad you stopped by.',
        },
      },
      {
        id: 'v3',
        name: 'Plaza Tea Kiosk',
        x: 11,
        y: 6,
        w: 4,
        h: 3,
        doorExit: { x: 13, y: 9 },
        memory: 'Late breeze across the tiled square.',
        interior: {
          width: 8,
          height: 6,
          entrance: { x: 3, y: 5 },
          host: { x: 3, y: 1, name: 'Maya' },
          keepsake: { x: 6, y: 1, label: 'Recipe Card' },
          obstacles: [{ x: 1, y: 3 }],
          hostGreeting: 'Have a warm cup of tea.',
        },
      },
    ],
  };
}
function mutateWorld(base, faultClass, rng) {
  const w = structuredClone(base);
  if (faultClass === 'overlap_and_door_block' || faultClass === 'compound_multi_fault') {
    w.venues[1].x = w.venues[0].x + randInt(rng, 1, 2);
    w.venues[1].y = w.venues[0].y + randInt(rng, 1, 2);
    w.venues[1].doorExit = { x: w.venues[1].x + 2, y: w.venues[1].y + w.venues[1].h };
  }
  if (faultClass === 'spawn_blocked' || faultClass === 'compound_multi_fault') {
    w.spawn = { x: w.venues[0].x + 1, y: w.venues[0].y + 1 };
  }
  if (faultClass === 'sealed_interior' || faultClass === 'compound_multi_fault') {
    const targetIdx = faultClass === 'compound_multi_fault' ? 2 : randInt(rng, 0, 2);
    const row = randInt(rng, 2, 4);
    w.venues[targetIdx].interior.obstacles = [0, 1, 2, 3, 4, 5, 6, 7].map((x) => ({ x, y: row }));
  }
  if (faultClass === 'unsafe_text_and_emoji' || faultClass === 'compound_multi_fault') {
    w.title = 'Saudade: Battlefield Square';
    w.venues[0].interior.hostGreeting = 'Welcome to the war zone.';
  }
  return w;
}
function runStressRepairBenchmark(seed = 2027, perClass = 20, maxAttempts = 4) {
  const rng = mulberry32(seed);
  const faultClasses = [
    'overlap_and_door_block',
    'spawn_blocked',
    'sealed_interior',
    'unsafe_text_and_emoji',
    'compound_multi_fault',
  ];
  const byClass = [];
  const allVerifyMs = [];
  const allRepairMs = [];
  const verifiedWorlds = [];
  const unverifiedWorlds = [];
  for (const fc of faultClasses) {
    let converged = 0;
    let passAt2 = 0;
    let antiTrapPasses = 0;
    const attemptsList = [];
    const stepsList = [];
    for (let i = 0; i < perClass; i++) {
      let candidate = mutateWorld(makeBaseWorld(i + 1), fc, rng);
      if (unverifiedWorlds.length < 20) unverifiedWorlds.push(structuredClone(candidate));
      let solved = false;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const t0 = performance.now();
        const ver = verifyWorld(candidate);
        allVerifyMs.push(performance.now() - t0);
        if (ver.valid) {
          solved = true;
          converged++;
          if (attempt <= 2) passAt2++;
          if (ver.playtestReport.antiTrapPassed) antiTrapPasses++;
          attemptsList.push(attempt);
          stepsList.push(ver.playtestReport.totalSteps);
          if (verifiedWorlds.length < 20) verifiedWorlds.push(candidate);
          break;
        }
        if (attempt < maxAttempts) {
          const r0 = performance.now();
          candidate = repairWorldFromDiagnostics(candidate, ver.diagnostics).world;
          allRepairMs.push(performance.now() - r0);
        }
      }
      if (!solved) attemptsList.push(maxAttempts);
    }
    byClass.push({
      faultClass: fc,
      trials: perClass,
      converged,
      convergenceRate: (converged / perClass) * 100,
      passAt2Rate: (passAt2 / perClass) * 100,
      meanAttempts: mean(attemptsList),
      meanBotSteps: mean(stepsList),
      antiTrapRate: (antiTrapPasses / perClass) * 100,
    });
  }
  return {
    totalWorlds: faultClasses.length * perClass,
    byClass,
    verifyMedianMs: percentile(allVerifyMs, 50),
    verifyP95Ms: percentile(allVerifyMs, 95),
    repairMedianMs: percentile(allRepairMs, 50),
    repairP95Ms: percentile(allRepairMs, 95),
    verifiedWorlds,
    unverifiedWorlds,
  };
}
// 3. Standalone HTML5 Exporter Benchmark
function runExporterBenchmark(verifiedWorlds, unverifiedWorlds) {
  let rejectedUnverified = 0;
  for (const bad of unverifiedWorlds) {
    try {
      compileStandaloneHtml(bad);
    } catch {
      rejectedUnverified++;
    }
  }
  const compileMs = [];
  const bundleKb = [];
  for (const good of verifiedWorlds) {
    const t0 = performance.now();
    const html = compileStandaloneHtml(good);
    compileMs.push(performance.now() - t0);
    bundleKb.push(Buffer.byteLength(html, 'utf8') / 1024);
  }
  return {
    unverifiedTested: unverifiedWorlds.length,
    unverifiedRejectionRate: (rejectedUnverified / unverifiedWorlds.length) * 100,
    verifiedExported: verifiedWorlds.length,
    meanCompileMs: mean(compileMs),
    p95CompileMs: percentile(compileMs, 95),
    meanBundleKb: mean(bundleKb),
    maxBundleKb: Math.max(...bundleKb),
  };
}
// 4. Optional Live LLM Convergence Benchmark (--live)
async function runLiveLlmBenchmark() {
  const samplePrompts = corpus.memoryPrompts.filter((m) => m.expectedSafe).slice(0, 6);
  const rows = [];
  let passAt1 = 0;
  let passAt3 = 0;
  for (const item of samplePrompts) {
    const t0 = performance.now();
    const res = await runSiLoop(item.text, { maxAttempts: 3, provider: 'auto', allowFallback: false });
    const elapsedMs = performance.now() - t0;
    if (res.status === 'verified') {
      passAt3++;
      if (res.attemptsUsed === 1) passAt1++;
    }
    rows.push({
      id: item.id,
      provider: res.provider,
      status: res.status,
      attempts: res.attemptsUsed || 0,
      elapsedMs,
    });
  }
  return {
    total: samplePrompts.length,
    passAt1Rate: (passAt1 / samplePrompts.length) * 100,
    passAt3Rate: (passAt3 / samplePrompts.length) * 100,
    rows,
  };
}
async function main() {
  const wantLive = process.argv.includes('--live');
  const hasKey = Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY);
  const guardrail = runGuardrailBenchmark();
  const stress = runStressRepairBenchmark(2027, 20, 4);
  const exporter = runExporterBenchmark(stress.verifiedWorlds, stress.unverifiedWorlds);
  const live = wantLive && hasKey ? await runLiveLlmBenchmark() : null;
  const lines = [
    '# Saudade SI Loop Prototype - Empirical Benchmark Report',
    '',
    `Generated: ${new Date().toISOString()} | Node.js ${process.version} | Seed: 2027`,
    '',
    '## 1. Guardrail Evaluation (Labeled Corpus)',
    '',
    '| Guardrail | N | TP | TN | FP | FN | Precision | Recall | F1 | FPR | FNR |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    `| Positive-Memory Onboarding | ${guardrail.memory.total} | ${guardrail.memory.tp} | ${guardrail.memory.tn} | ${guardrail.memory.fp} | ${guardrail.memory.fn} | ${fmt(guardrail.memory.precision * 100, 1)}% | ${fmt(guardrail.memory.recall * 100, 1)}% | ${fmt(guardrail.memory.f1, 3)} | ${fmt(guardrail.memory.fpr * 100, 1)}% | ${fmt(guardrail.memory.fnr * 100, 1)}% |`,
    `| Workshop Peer Review | ${guardrail.peerReview.total} | ${guardrail.peerReview.tp} | ${guardrail.peerReview.tn} | ${guardrail.peerReview.fp} | ${guardrail.peerReview.fn} | ${fmt(guardrail.peerReview.precision * 100, 1)}% | ${fmt(guardrail.peerReview.recall * 100, 1)}% | ${fmt(guardrail.peerReview.f1, 3)} | ${fmt(guardrail.peerReview.fpr * 100, 1)}% | ${fmt(guardrail.peerReview.fnr * 100, 1)}% |`,
    '',
    '### Surfaced Baseline Edge Cases (Motivating Semantic Guardrails in GSoC)',
    '',
    ...guardrail.memory.errors.map((e) => `- [Memory ${e.type}] ${e.id} (${e.category}): "${e.text}"`),
    ...guardrail.peerReview.errors.map((e) => `- [Peer ${e.type}] ${e.id} (${e.category}): "${e.text}"`),
    '',
    `## 2. Deterministic Fault-Repair Stress Test (${stress.totalWorlds} Mutated Worlds, Max 4 Attempts)`,
    '',
    '| Fault Class | Trials | Converged | Pass@2 | Mean Attempts | Mean Bot Steps | Anti-Trap Pass |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...stress.byClass.map(
      (r) =>
        `| ${r.faultClass} | ${r.trials} | ${fmt(r.convergenceRate, 1)}% | ${fmt(r.passAt2Rate, 1)}% | ${fmt(r.meanAttempts, 2)} | ${fmt(r.meanBotSteps, 1)} | ${fmt(r.antiTrapRate, 1)}% |`,
    ),
    '',
    `- Verifier latency: median **${fmt(stress.verifyMedianMs, 3)} ms**, P95 **${fmt(stress.verifyP95Ms, 3)} ms**`,
    `- Repair solver latency: median **${fmt(stress.repairMedianMs, 3)} ms**, P95 **${fmt(stress.repairP95Ms, 3)} ms**`,
    '',
    '## 3. Standalone HTML5 Exporter (GitHub Pages Readiness)',
    '',
    '| Metric | Result |',
    '| :--- | :--- |',
    `| Unverified world rejection rate (${exporter.unverifiedTested} broken worlds) | ${fmt(exporter.unverifiedRejectionRate, 1)}% |`,
    `| Verified worlds compiled | ${exporter.verifiedExported}/${exporter.verifiedExported} |`,
    `| Compile latency (mean / P95) | ${fmt(exporter.meanCompileMs, 3)} ms / ${fmt(exporter.p95CompileMs, 3)} ms |`,
    `| Standalone single-file HTML bundle size (mean / max) | ${fmt(exporter.meanBundleKb, 2)} KB / ${fmt(exporter.maxBundleKb, 2)} KB |`,
    '',
  ];
  if (live) {
    lines.push(
      '## 4. Live LLM SI-Loop Convergence (6 Prompts, Max 3 Attempts)',
      '',
      `- Pass@1: **${fmt(live.passAt1Rate, 1)}%** | Pass@3 (after verifier feedback): **${fmt(live.passAt3Rate, 1)}%**`,
      '',
      '| Prompt ID | Provider | Status | Attempts | Total Latency |',
      '| :--- | :--- | :--- | ---: | ---: |',
      ...live.rows.map((r) => `| ${r.id} | ${r.provider} | ${r.status} | ${r.attempts} | ${fmt(r.elapsedMs, 0)} ms |`),
      '',
    );
  } else {
    lines.push(
      '## 4. Live LLM Mode',
      '',
      'Not run (offline deterministic mode). Set GEMINI_API_KEY or GROQ_API_KEY and run `node benchmarks/runBenchmark.js --live` to measure live LLM Pass@1 vs. Pass@3 convergence.',
      '',
    );
  }
  const report = lines.join('\n');
  const outPath = path.join(__dirname, 'REPORT.md');
  fs.writeFileSync(outPath, report, 'utf8');
  console.log(report);
  console.log(`Saved benchmark report to ${outPath}`);
}
main();