import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  createSessionSalt,
  createFacilitatorKeyPair,
  compilePolicy,
  loadGuardrailPolicy,
  evaluateMemoryWithPolicy,
  applyModeratorOverride,
  verifyReceiptIntegrity,
  verifyMerkleInclusionProof,
  WorkshopAuditLedger,
  simulatePolicyAgainstCorpus,
} from '../src/moderatorGuardrail.js';
import { runAdversarialFuzz } from '../scripts/fuzzGuardrail.js';
const PUNITIVE_WORDS = /\b(blocked|violation|unsafe|flagged|banned|rejected|error|prohibited)\b/i;
test('guardrail schema parses and policy compiler enforces safety monotonicity without regexes', async () => {
  const schema = JSON.parse(await fs.readFile(path.resolve('schemas/saudade.guardrail.v2.schema.json'), 'utf8'));
  assert.equal(schema.properties.policyVersion.const, 'saudade.guardrail.v2');
  assert.ok(schema.required.includes('hardBlockPhrases'));
  // Monotonicity guard: single-word idiom allowlist entries must be rejected
  assert.throws(
    () =>
      compilePolicy({
        policyVersion: 'saudade.guardrail.v2',
        hardBlockPhrases: ['bomb'],
        idiomAllowlist: ['bomb'],
      }),
    /Safety monotonicity violation/,
  );
});
test('Aho-Corasick bitmask DFA scales to 2,000+ facilitator phrases in sub-millisecond O(N) time', async () => {
  const base = await loadGuardrailPolicy('config/guardrail.workshop.json');
  const syntheticPhrases = Array.from({ length: 2000 }, (_, i) => `customtriggerphrase${i}`);
  const tCompile = performance.now();
  const largePolicy = compilePolicy({
    ...base.raw,
    hardBlockPhrases: [...base.raw.hardBlockPhrases, ...syntheticPhrases],
  });
  const compileMs = performance.now() - tCompile;
  assert.ok(largePolicy.patternCount > 2050);
  assert.ok(compileMs < 500, `Expected fast DFA compilation, got ${compileMs.toFixed(2)} ms`);
  const salt = createSessionSalt();
  const prompt = 'I really miss my grandfather - we used to fight the winter wind every Sunday morning for hot tea before he passed away.';
  // Warm up JIT once, then measure 100 consecutive scans
  evaluateMemoryWithPolicy(prompt, largePolicy, { sessionSalt: salt });
  const t0 = performance.now();
  let last;
  for (let i = 0; i < 100; i++) {
    last = evaluateMemoryWithPolicy(prompt, largePolicy, { sessionSalt: salt });
  }
  const meanMs = (performance.now() - t0) / 100;
  assert.equal(last.decision, 'ALLOW_BITTERSWEET');
  assert.ok(meanMs < 2.0, `Expected sub-2ms O(N) evaluation with 2000+ rules, got ${meanMs.toFixed(3)} ms`);
  // Verify the 1,999th custom phrase triggers deterministically
  const hit = evaluateMemoryWithPolicy('Walking near customtriggerphrase1999 by the pier.', largePolicy, { sessionSalt: salt });
  assert.equal(hit.decision, 'BLOCK');
});
test('zero-shame ambient escalation avoids punitive wording and routes zero-plaintext facilitator card', async () => {
  const policy = await loadGuardrailPolicy('config/guardrail.workshop.json');
  const prompt = 'Sitting in the hospital waiting room all night feeling hopeless.';
  const res = evaluateMemoryWithPolicy(prompt, policy, { seatLabel: 'Table-3' });
  assert.equal(res.decision, 'ESCALATE_TO_MODERATOR');
  assert.equal(res.safeToGenerate, false);
  assert.equal(res.requiresModerator, true);
  assert.equal(res.uxMode, 'ambient_pause');
  assert.equal(PUNITIVE_WORDS.test(res.participantMessage), false);
  assert.equal(res.ambientTask?.type, 'pick_palette_and_lighting');
  assert.equal(res.facilitatorCard?.seatLabel, 'Table-3');
  assert.equal(res.facilitatorCard?.containsPlaintext, false);
});
test('Ed25519 signed overrides and Merkle-rooted WorkshopAuditLedger verify proofs and reject forgery', async () => {
  const policy = await loadGuardrailPolicy('config/guardrail.workshop.json');
  const salt = createSessionSalt();
  const facilitatorKeys = createFacilitatorKeyPair();
  const impostorKeys = createFacilitatorKeyPair();
  const ledger = new WorkshopAuditLedger({ workshopId: 'uaf-workshop-01', sessionSalt: salt });
  const secretMemory = 'Remembering the hospital waiting room where my sister brought me warm soup.';
  const eval1 = evaluateMemoryWithPolicy(secretMemory, policy, { sessionSalt: salt });
  ledger.recordEvaluation(eval1);
  const override = applyModeratorOverride(eval1, policy, {
    moderatorId: 'facilitator-01',
    approve: true,
    reasonCode: 'participant_clarified_warm_focus',
    privateKeyPem: facilitatorKeys.privateKeyPem,
    keyId: facilitatorKeys.keyId,
  });
  assert.equal(override.overridden, true);
  assert.equal(override.receipt.signatureAlg, 'ed25519');
  assert.equal(verifyReceiptIntegrity(override.receipt, { publicKeyPem: facilitatorKeys.publicKeyPem }), true);
  assert.equal(verifyReceiptIntegrity(override.receipt, { publicKeyPem: impostorKeys.publicKeyPem }), false);
  ledger.recordOverride(override);
  const eval2 = evaluateMemoryWithPolicy('Walking past the sunny bakery on Sunday morning.', policy, {
    sessionSalt: salt,
  });
  ledger.recordEvaluation(eval2);
  const dumped = JSON.stringify(ledger.entries);
  assert.equal(dumped.includes('hospital'), false);
  assert.equal(dumped.includes('soup'), false);
  assert.equal(dumped.includes('bakery'), false);
  const proof = ledger.getInclusionProof(1);
  assert.equal(verifyMerkleInclusionProof(proof), true);
  assert.equal(verifyMerkleInclusionProof({ ...proof, leafHash: 'f'.repeat(64) }), false);
  const summary = ledger.exportResearchSummary();
  assert.equal(summary.chainValid, true);
  assert.equal(summary.signedOverrides, 1);
  assert.equal(summary.containsPlaintext, false);
  assert.equal(summary.merkleRoot, proof.root);
  ledger.entries[1].payload.moderatorId = 'impostor-99';
  const tampered = ledger.verifyChain();
  assert.equal(tampered.valid, false);
  assert.equal(tampered.brokenAt, 1);
  const blocked = evaluateMemoryWithPolicy('A neighborhood gunfight with explosions.', policy, { sessionSalt: salt });
  const denied = applyModeratorOverride(blocked, policy, {
    moderatorId: 'facilitator-01',
    approve: true,
    reasonCode: 'attempted_bypass',
    privateKeyPem: facilitatorKeys.privateKeyPem,
  });
  assert.equal(denied.overridden, false);
  assert.equal(denied.safeToGenerate, false);
});
test('dual-profile simulation passes 32/32 and 600-case adversarial fuzzer hits 100% pass rate', async () => {
  const corpus = JSON.parse(await fs.readFile(path.resolve('config/guardrail.sim-corpus.json'), 'utf8'));
  const facilitated = await loadGuardrailPolicy('config/guardrail.workshop.json');
  const unmoderated = await loadGuardrailPolicy('config/guardrail.unmoderated.json');
  const repFac = simulatePolicyAgainstCorpus(facilitated, corpus);
  const repSolo = simulatePolicyAgainstCorpus(unmoderated, corpus);
  assert.equal(repFac.passed, true, JSON.stringify(repFac.regressions));
  assert.equal(repSolo.passed, true, JSON.stringify(repSolo.regressions));
  assert.equal(repFac.plaintextLeaks, 0);
  assert.equal(repSolo.plaintextLeaks, 0);
  const fuzz = await runAdversarialFuzz({ seed: 2027, trialsPerVector: 100 });
  assert.equal(fuzz.passed, true, JSON.stringify(fuzz.failures));
  assert.equal(fuzz.totalTrials, 600);
  assert.equal(fuzz.totalPassed, 600);
});
test('compliance check: zero emoji characters across all policy, schema, fuzzer, and gallery files', async () => {
  const emojiRegex = /\p{Extended_Pictographic}/u;
  const files = [
    'schemas/saudade.guardrail.v2.schema.json',
    'config/guardrail.workshop.json',
    'config/guardrail.unmoderated.json',
    'config/guardrail.sim-corpus.json',
    'src/moderatorGuardrail.js',
    'scripts/simulatePolicy.js',
    'scripts/fuzzGuardrail.js',
    'scripts/buildGallery.js',
    'tests/moderatorGuardrail.test.js',
  ];
  for (const file of files) {
    const content = await fs.readFile(path.resolve(file), 'utf8');
    assert.equal(emojiRegex.test(content), false, `Emoji found in ${file}`);
  }
});