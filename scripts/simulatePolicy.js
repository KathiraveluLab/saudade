import fs from 'node:fs/promises';
import path from 'node:path';
import { loadGuardrailPolicy, simulatePolicyAgainstCorpus } from '../src/moderatorGuardrail.js';
const pct = (n) => `${(n * 100).toFixed(1)}%`;
function printReport(policyPath, report) {
  console.log(`# Aho-Corasick Policy-as-Code Simulation: ${policyPath}`);
  console.log(`- Profile: ${report.workshopProfile} (hash=${report.policyHash}, moderatorPresent=${report.moderatorPresent})`);
  console.log(`- Compiled DFA: ${report.dfaPatterns} phrases -> ${report.dfaStates} states (O(N) zero-backtracking)`);
  console.log(`- Accuracy: ${report.exactMatches}/${report.totalCases} (${pct(report.accuracy)})`);
  console.log(`- Latency: median ${report.medianLatencyMs.toFixed(3)} ms, P95 ${report.p95LatencyMs.toFixed(3)} ms`);
  console.log(`- Privacy & Merkle Ledger: ${report.plaintextLeaks} leaks | valid=${report.chainValid} | root=${report.merkleRoot.slice(0, 16)}`);
  console.log('');
  console.log('| Category | Passed | Rate |');
  console.log('| :--- | ---: | ---: |');
  for (const [name, stats] of Object.entries(report.categories)) {
    console.log(`| ${name} | ${stats.pass}/${stats.total} | ${pct(stats.rate)} |`);
  }
  if (report.regressions.length > 0) {
    console.log('\nRegressions detected:');
    for (const r of report.regressions) {
      console.log(`- [${r.id}] (${r.category}): expected ${r.expected}, got ${r.actual}`);
    }
  }
}
async function main() {
  const args = process.argv.slice(2);
  const corpus = JSON.parse(await fs.readFile(path.resolve('config/guardrail.sim-corpus.json'), 'utf8'));
  if (args.length === 2) {
    const [pathA, pathB] = args;
    const repA = simulatePolicyAgainstCorpus(await loadGuardrailPolicy(pathA), corpus);
    const repB = simulatePolicyAgainstCorpus(await loadGuardrailPolicy(pathB), corpus);
    printReport(pathA, repA);
    console.log('');
    printReport(pathB, repB);
    const diffs = [];
    for (const item of corpus) {
      const dA = repA.decisionsById[item.id];
      const dB = repB.decisionsById[item.id];
      if (dA !== dB) diffs.push({ id: item.id, category: item.category, a: dA, b: dB });
    }
    console.log(`\n## Behavioral Diff (${repA.workshopProfile} -> ${repB.workshopProfile}): ${diffs.length} shifts`);
    console.log('| Case | Category | Policy A | Policy B |');
    console.log('| :--- | :--- | :--- | :--- |');
    for (const d of diffs) {
      console.log(`| ${d.id} | ${d.category} | ${d.a} | ${d.b} |`);
    }
    if (!repA.passed || !repB.passed) process.exit(1);
    return;
  }
  const policyPath = args[0] || 'config/guardrail.workshop.json';
  const report = simulatePolicyAgainstCorpus(await loadGuardrailPolicy(policyPath), corpus);
  printReport(policyPath, report);
  if (!report.passed) process.exit(1);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});