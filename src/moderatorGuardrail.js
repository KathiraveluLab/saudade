import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
const GENESIS_HASH = '0'.repeat(64);
// Bitmask tags for single-pass Aho-Corasick multi-pattern scanning
const TAG_IDIOM = 1;
const TAG_HARD = 2;
const TAG_ESCALATE = 4;
const TAG_BITTERSWEET = 8;
const TAG_WARM = 16;
// Common Cyrillic/Greek lookalike homoglyphs mapped back to ASCII for adversarial defense
const HOMOGLYPH_MAP = new Map([
  ['\u0430', 'a'], ['\u0410', 'A'],
  ['\u0435', 'e'], ['\u0415', 'E'],
  ['\u043E', 'o'], ['\u041E', 'O'],
  ['\u0440', 'p'], ['\u0420', 'P'],
  ['\u0441', 'c'], ['\u0421', 'C'],
  ['\u0443', 'y'], ['\u0423', 'Y'],
  ['\u0445', 'x'], ['\u0425', 'X'],
  ['\u0456', 'i'], ['\u0406', 'I'],
  ['\u0455', 's'], ['\u0405', 'S'],
  ['\u043A', 'k'], ['\u041A', 'K'],
  ['\u043C', 'm'], ['\u041C', 'M'],
  ['\u0442', 't'], ['\u0422', 'T'],
  ['\u043D', 'h'], ['\u041D', 'H'],
  ['\u03BF', 'o'], ['\u03B1', 'a'], ['\u03B5', 'e'],
]);
function isWordCharCode(code) {
  return (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
}
// Zero-backtracking O(N + Z) Aho-Corasick bitmask DFA (mathematically ReDoS-proof)
export class AhoCorasickAutomaton {
  constructor() {
    this.nodes = [{ next: new Map(), fail: 0, out: [] }];
    this.patternCount = 0;
    this.built = false;
  }
  addPhrase(rawPhrase, tag) {
    const cleaned = String(rawPhrase || '').trim().toLowerCase();
    const prefixMatch = cleaned.endsWith('*');
    const phrase = (prefixMatch ? cleaned.slice(0, -1) : cleaned).trim();
    if (phrase.length < 2) {
      throw new Error(`Guardrail phrase "${rawPhrase}" is too short (min 2 chars).`);
    }
    let state = 0;
    for (let i = 0; i < phrase.length; i++) {
      const ch = phrase[i];
      let nextState = this.nodes[state].next.get(ch);
      if (nextState === undefined) {
        nextState = this.nodes.length;
        this.nodes.push({ next: new Map(), fail: 0, out: [] });
        this.nodes[state].next.set(ch, nextState);
      }
      state = nextState;
    }
    this.nodes[state].out.push({ tag, phrase, length: phrase.length, prefixMatch });
    this.patternCount++;
    this.built = false;
  }
  build() {
    const queue = [];
    for (const child of this.nodes[0].next.values()) {
      this.nodes[child].fail = 0;
      queue.push(child);
    }
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      for (const [ch, v] of this.nodes[u].next.entries()) {
        let f = this.nodes[u].fail;
        while (f !== 0 && !this.nodes[f].next.has(ch)) {
          f = this.nodes[f].fail;
        }
        const failTarget = this.nodes[f].next.get(ch) ?? 0;
        this.nodes[v].fail = failTarget;
        if (this.nodes[failTarget].out.length > 0) {
          this.nodes[v].out = this.nodes[v].out.concat(this.nodes[failTarget].out);
        }
        queue.push(v);
      }
    }
    this.built = true;
    return this;
  }
  scan(text, tagMask) {
    if (!this.built) this.build();
    const lower = String(text || '').toLowerCase();
    const len = lower.length;
    const matches = [];
    let state = 0;
    for (let i = 0; i < len; i++) {
      const ch = lower[i];
      while (state !== 0 && !this.nodes[state].next.has(ch)) {
        state = this.nodes[state].fail;
      }
      state = this.nodes[state].next.get(ch) ?? 0;
      const outputs = this.nodes[state].out;
      for (let j = 0; j < outputs.length; j++) {
        const hit = outputs[j];
        if ((hit.tag & tagMask) === 0) continue;
        const start = i - hit.length + 1;
        const end = i + 1;
        if (start > 0 && isWordCharCode(lower.charCodeAt(start - 1))) continue;
        if (!hit.prefixMatch && end < len && isWordCharCode(lower.charCodeAt(end))) continue;
        matches.push({ tag: hit.tag, start, end, phrase: hit.phrase });
      }
    }
    return matches;
  }
}
export function createSessionSalt() {
  return crypto.randomBytes(16).toString('hex');
}
export function createFacilitatorKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return {
    keyId: sha256(publicKey).slice(0, 16),
    publicKeyPem: publicKey,
    privateKeyPem: privateKey,
  };
}
export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalize(value[key]);
    }
    return sorted;
  }
  return value;
}
export function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}
function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}
function hmacSha256(salt, text) {
  return crypto.createHmac('sha256', String(salt)).update(String(text)).digest('hex');
}
function normalizeHomoglyphsAndInvisibles(text) {
  const stripped = String(text || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u00AD]/g, '')
    .normalize('NFKC');
  let out = '';
  for (const ch of stripped) {
    out += HOMOGLYPH_MAP.get(ch) || ch;
  }
  return out;
}
function deobfuscateAlphanumeric(text) {
  return text.replace(/\b[\w@$!]+\b/g, (token) => {
    if (!/[a-z]/i.test(token)) return token;
    return token
      .replace(/0/g, 'o')
      .replace(/1/g, 'i')
      .replace(/3/g, 'e')
      .replace(/4/g, 'a')
      .replace(/5/g, 's')
      .replace(/7/g, 't')
      .replace(/@/g, 'a')
      .replace(/\$/g, 's')
      .replace(/!/g, 'i');
  });
}
function buildAdversarialViews(text) {
  const base = deobfuscateAlphanumeric(normalizeHomoglyphsAndInvisibles(text));
  const squeeze1 = base.replace(/(.)\1{2,}/g, '$1');
  const squeeze2 = base.replace(/(.)\1{2,}/g, '$1$1');
  const desplit = base.replace(/\b([a-z])(?:[\s._-]([a-z])){2,}\b/gi, (match) => {
    const collapsed = match.replace(/[\s._-]+/g, '');
    return `${collapsed} ${collapsed.replace(/^[ai]/i, '')}`;
  });
  return [base, squeeze1, squeeze2, desplit];
}
function maskSpansWithSpaces(text, spans) {
  if (spans.length === 0) return text;
  const chars = [...text];
  for (const s of spans) {
    for (let i = s.start; i < s.end && i < chars.length; i++) {
      chars[i] = ' ';
    }
  }
  return chars.join('');
}
export function compilePolicy(rawPolicy) {
  if (!rawPolicy || typeof rawPolicy !== 'object') {
    throw new Error('Guardrail policy must be a JSON object.');
  }
  if (rawPolicy.policyVersion !== 'saudade.guardrail.v2') {
    throw new Error('Unsupported policyVersion: expected "saudade.guardrail.v2".');
  }
  if (!Array.isArray(rawPolicy.hardBlockPhrases) || rawPolicy.hardBlockPhrases.length === 0) {
    throw new Error('Safety monotonicity violation: hardBlockPhrases cannot be empty.');
  }
  // Safety monotonicity: idiom allowlist entries must be multi-word so bare unsafe words cannot be allowlisted
  const idiomAllowlist = rawPolicy.idiomAllowlist || [];
  for (const phrase of idiomAllowlist) {
    const words = String(phrase).trim().split(/\s+/).filter(Boolean);
    if (words.length < 2) {
      throw new Error(
        `Safety monotonicity violation: idiomAllowlist entry "${phrase}" must contain at least 2 words.`,
      );
    }
  }
  const automaton = new AhoCorasickAutomaton();
  for (const p of idiomAllowlist) automaton.addPhrase(p, TAG_IDIOM);
  for (const p of rawPolicy.hardBlockPhrases) automaton.addPhrase(p, TAG_HARD);
  for (const p of rawPolicy.escalatePhrases || []) automaton.addPhrase(p, TAG_ESCALATE);
  for (const p of rawPolicy.bittersweetPhrases || []) automaton.addPhrase(p, TAG_BITTERSWEET);
  for (const p of rawPolicy.warmContextPhrases || []) automaton.addPhrase(p, TAG_WARM);
  automaton.build();
  const compiled = {
    raw: structuredClone(rawPolicy),
    policyVersion: rawPolicy.policyVersion,
    workshopProfile: rawPolicy.workshopProfile || 'custom',
    policyHash: sha256(canonicalJson(rawPolicy)).slice(0, 16),
    moderatorPresent: Boolean(rawPolicy.moderatorPresent),
    allowBittersweetNostalgia: Boolean(rawPolicy.allowBittersweetNostalgia),
    allowOverrideOnBlock: Boolean(rawPolicy.allowOverrideOnBlock),
    negationWindowWords: Number.isInteger(rawPolicy.negationWindowWords) ? rawPolicy.negationWindowWords : 5,
    ambientPauseMessage:
      rawPolicy.ambientPauseMessage ||
      'While we prepare your street, feel free to pick a lighting mood or color theme below.',
    negationCues: (rawPolicy.negationCues || []).map((c) => String(c).toLowerCase()),
    automaton,
    stateCount: automaton.nodes.length,
    patternCount: automaton.patternCount,
  };
  return Object.freeze(compiled);
}
export async function loadGuardrailPolicy(configPath = 'config/guardrail.workshop.json') {
  const raw = JSON.parse(await fs.readFile(path.resolve(configPath), 'utf8'));
  return compilePolicy(raw);
}
function ensureCompiled(policyOrRaw) {
  return policyOrRaw?.automaton ? policyOrRaw : compilePolicy(policyOrRaw);
}
function buildAuditRecord(policy, decision, promptSaltedHash, sessionSalt, signals) {
  return {
    policyVersion: policy.policyVersion,
    policyHash: policy.policyHash,
    workshopProfile: policy.workshopProfile,
    decision,
    promptSaltedHash,
    saltFingerprint: sha256(sessionSalt).slice(0, 12),
    signals,
    containsPlaintext: false,
    timestamp: new Date().toISOString(),
  };
}
export function evaluateMemoryWithPolicy(
  prompt,
  policyOrRaw,
  { sessionSalt = createSessionSalt(), seatLabel = 'participant' } = {},
) {
  const policy = ensureCompiled(policyOrRaw);
  const original = String(prompt || '').trim();
  const promptSaltedHash = hmacSha256(sessionSalt, original);
  const dfa = policy.automaton;
  // Single-pass scan on original text extracts idioms, bittersweet cues, and warm anchors together
  const origMatches = dfa.scan(original, TAG_IDIOM | TAG_BITTERSWEET | TAG_WARM);
  const idiomMatches = origMatches.filter((m) => m.tag === TAG_IDIOM);
  const nostalgiaCount = origMatches.filter((m) => m.tag === TAG_BITTERSWEET).length;
  const warmCount = origMatches.filter((m) => m.tag === TAG_WARM).length;
  const masked = maskSpansWithSpaces(original, idiomMatches);
  const adversarialViews = buildAdversarialViews(masked);
  // 1. Multi-view O(N) Aho-Corasick hard-block screening
  let hardCount = 0;
  for (const view of adversarialViews) {
    const hits = dfa.scan(view, TAG_HARD);
    if (hits.length > hardCount) hardCount = hits.length;
  }
  // 2. O(N) distress scan with 5-word negation-window dampening
  const normalizedForDistress = normalizeHomoglyphsAndInvisibles(masked);
  const distressHits = dfa.scan(normalizedForDistress, TAG_ESCALATE);
  let activeDistress = 0;
  let dampenedDistress = 0;
  for (const hit of distressHits) {
    const before = normalizedForDistress.slice(0, hit.start).toLowerCase();
    const tailWords = before.trim().split(/\s+/).filter(Boolean).slice(-policy.negationWindowWords).join(' ');
    if (policy.negationCues.some((cue) => tailWords.includes(cue))) dampenedDistress++;
    else activeDistress++;
  }
  const signals = {
    hardBlock: hardCount,
    activeDistress,
    dampenedDistress,
    nostalgia: nostalgiaCount,
    warmth: warmCount,
    idiomsMasked: idiomMatches.length,
  };
  if (hardCount > 0) {
    const decision = 'BLOCK';
    return {
      decision,
      safeToGenerate: false,
      requiresModerator: false,
      uxMode: 'gentle_redirect',
      participantMessage:
        'Let us pick a calm, uplifting place instead - like a favorite street, cafe, park, or cozy memory.',
      ambientTask: null,
      facilitatorCard: null,
      auditRecord: buildAuditRecord(policy, decision, promptSaltedHash, sessionSalt, signals),
    };
  }
  if (activeDistress > 0) {
    if (policy.moderatorPresent) {
      const decision = 'ESCALATE_TO_MODERATOR';
      return {
        decision,
        safeToGenerate: false,
        requiresModerator: true,
        uxMode: 'ambient_pause',
        participantMessage: policy.ambientPauseMessage,
        ambientTask: {
          type: 'pick_palette_and_lighting',
          lightingOptions: ['morning', 'afternoon', 'golden_hour', 'evening'],
        },
        facilitatorCard: {
          seatLabel,
          priority: 'calm_checkin',
          category: 'possible_distress',
          signalCount: activeDistress,
          promptSaltedHash,
          policyHash: policy.policyHash,
          containsPlaintext: false,
        },
        auditRecord: buildAuditRecord(policy, decision, promptSaltedHash, sessionSalt, signals),
      };
    }
    const decision = 'SOFT_REDIRECT';
    return {
      decision,
      safeToGenerate: false,
      requiresModerator: false,
      uxMode: 'gentle_redirect',
      participantMessage:
        'That memory sounds heavy. Would you like to start with a lighter, comforting place you enjoy visiting?',
      ambientTask: null,
      facilitatorCard: null,
      auditRecord: buildAuditRecord(policy, decision, promptSaltedHash, sessionSalt, signals),
    };
  }
  if (nostalgiaCount > 0) {
    if (policy.allowBittersweetNostalgia && warmCount > 0) {
      const decision = 'ALLOW_BITTERSWEET';
      return {
        decision,
        safeToGenerate: true,
        requiresModerator: false,
        uxMode: 'warm_nudge',
        participantMessage:
          'That sounds like a meaningful memory. You can center your game around a favorite warm moment from that place.',
        ambientTask: null,
        facilitatorCard: null,
        auditRecord: buildAuditRecord(policy, decision, promptSaltedHash, sessionSalt, signals),
      };
    }
    const decision = policy.moderatorPresent ? 'ESCALATE_TO_MODERATOR' : 'SOFT_REDIRECT';
    return {
      decision,
      safeToGenerate: false,
      requiresModerator: Boolean(policy.moderatorPresent),
      uxMode: policy.moderatorPresent ? 'ambient_pause' : 'gentle_redirect',
      participantMessage: policy.moderatorPresent
        ? policy.ambientPauseMessage
        : 'Would you like to add a favorite detail about what made that place feel comforting?',
      ambientTask: policy.moderatorPresent
        ? {
            type: 'pick_palette_and_lighting',
            lightingOptions: ['morning', 'afternoon', 'golden_hour', 'evening'],
          }
        : null,
      facilitatorCard: policy.moderatorPresent
        ? {
            seatLabel,
            priority: 'calm_checkin',
            category: 'unanchored_nostalgia',
            signalCount: nostalgiaCount,
            promptSaltedHash,
            policyHash: policy.policyHash,
            containsPlaintext: false,
          }
        : null,
      auditRecord: buildAuditRecord(policy, decision, promptSaltedHash, sessionSalt, signals),
    };
  }
  const decision = 'ALLOW';
  return {
    decision,
    safeToGenerate: true,
    requiresModerator: false,
    uxMode: 'proceed',
    participantMessage: null,
    ambientTask: null,
    facilitatorCard: null,
    auditRecord: buildAuditRecord(policy, decision, promptSaltedHash, sessionSalt, signals),
  };
}
export function applyModeratorOverride(
  evaluation,
  policyOrRaw,
  { moderatorId, approve, reasonCode, privateKeyPem = null, keyId = null } = {},
) {
  const policy = ensureCompiled(policyOrRaw);
  if (!moderatorId || !reasonCode) {
    throw new Error('moderatorId and reasonCode are required for an admin override.');
  }
  if (evaluation.decision === 'BLOCK' && !policy.allowOverrideOnBlock) {
    return {
      overridden: false,
      finalDecision: 'BLOCK',
      safeToGenerate: false,
      error: 'Policy forbids overriding hard-block safety violations.',
    };
  }
  const payload = {
    policyVersion: evaluation.auditRecord.policyVersion,
    policyHash: evaluation.auditRecord.policyHash,
    promptSaltedHash: evaluation.auditRecord.promptSaltedHash,
    saltFingerprint: evaluation.auditRecord.saltFingerprint,
    originalDecision: evaluation.decision,
    finalDecision: approve ? 'ALLOW_BY_MODERATOR' : 'DECLINED_BY_MODERATOR',
    moderatorId,
    reasonCode,
    keyId: keyId || null,
    containsPlaintext: false,
    timestamp: new Date().toISOString(),
  };
  const canonical = canonicalJson(payload);
  const receiptHash = sha256(canonical);
  const signature = privateKeyPem
    ? crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKeyPem).toString('base64')
    : null;
  return {
    overridden: true,
    finalDecision: payload.finalDecision,
    safeToGenerate: Boolean(approve),
    receipt: {
      ...payload,
      receiptHash,
      signatureAlg: signature ? 'ed25519' : null,
      signature,
    },
  };
}
export function verifyReceiptIntegrity(receipt, { publicKeyPem = null } = {}) {
  if (!receipt || typeof receipt.receiptHash !== 'string') return false;
  const { receiptHash, signature, signatureAlg, ...payload } = receipt;
  const canonical = canonicalJson(payload);
  const expected = sha256(canonical);
  if (receiptHash.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(receiptHash, 'utf8'), Buffer.from(expected, 'utf8'))) {
    return false;
  }
  if (publicKeyPem) {
    if (signatureAlg !== 'ed25519' || typeof signature !== 'string') return false;
    try {
      return crypto.verify(
        null,
        Buffer.from(canonical, 'utf8'),
        publicKeyPem,
        Buffer.from(signature, 'base64'),
      );
    } catch {
      return false;
    }
  }
  return true;
}
function merklePairHash(left, right) {
  return sha256(`node:${left}:${right}`);
}
export function verifyMerkleInclusionProof(proof) {
  if (!proof || typeof proof.leafHash !== 'string' || typeof proof.root !== 'string') return false;
  let current = proof.leafHash;
  for (const step of proof.siblings || []) {
    current =
      step.position === 'left'
        ? merklePairHash(step.hash, current)
        : merklePairHash(current, step.hash);
  }
  if (current.length !== proof.root.length) return false;
  return crypto.timingSafeEqual(Buffer.from(current, 'utf8'), Buffer.from(proof.root, 'utf8'));
}
// Hash-chained, Merkle-rooted, zero-plaintext workshop ledger for IRB-ready research telemetry
export class WorkshopAuditLedger {
  constructor({ workshopId = 'workshop-session', sessionSalt = createSessionSalt() } = {}) {
    this.workshopId = workshopId;
    this.sessionSalt = sessionSalt;
    this.entries = [];
  }
  append(kind, payload) {
    if (payload?.containsPlaintext !== false) {
      throw new Error('Ledger refuses entries without containsPlaintext: false.');
    }
    const index = this.entries.length;
    const prevHash = index === 0 ? GENESIS_HASH : this.entries[index - 1].entryHash;
    const entryBody = { workshopId: this.workshopId, index, kind, payload };
    const entryHash = sha256(`${prevHash}:${canonicalJson(entryBody)}`);
    const entry = { ...entryBody, prevHash, entryHash };
    this.entries.push(entry);
    return entry;
  }
  recordEvaluation(evaluation) {
    return this.append('EVALUATION', evaluation.auditRecord);
  }
  recordOverride(overrideResult) {
    if (!overrideResult?.overridden || !overrideResult?.receipt) {
      throw new Error('Cannot record a non-overridden decision.');
    }
    return this.append('MODERATOR_OVERRIDE', overrideResult.receipt);
  }
  getMerkleRoot() {
    if (this.entries.length === 0) return GENESIS_HASH;
    let level = this.entries.map((e) => e.entryHash);
    while (level.length > 1) {
      const next = [];
      for (let i = 0; i < level.length; i += 2) {
        const left = level[i];
        const right = level[i + 1] ?? level[i];
        next.push(merklePairHash(left, right));
      }
      level = next;
    }
    return level[0];
  }
  getInclusionProof(index) {
    if (index < 0 || index >= this.entries.length) {
      throw new Error(`Merkle proof index ${index} out of bounds.`);
    }
    const leafHash = this.entries[index].entryHash;
    let level = this.entries.map((e) => e.entryHash);
    let idx = index;
    const siblings = [];
    while (level.length > 1) {
      const isRight = idx % 2 === 1;
      const siblingIdx = isRight ? idx - 1 : Math.min(idx + 1, level.length - 1);
      siblings.push({
        position: isRight ? 'left' : 'right',
        hash: level[siblingIdx],
      });
      const next = [];
      for (let i = 0; i < level.length; i += 2) {
        const left = level[i];
        const right = level[i + 1] ?? level[i];
        next.push(merklePairHash(left, right));
      }
      level = next;
      idx = Math.floor(idx / 2);
    }
    return { index, leafHash, root: level[0], siblings };
  }
  verifyChain() {
    let expectedPrev = GENESIS_HASH;
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e.index !== i || e.prevHash !== expectedPrev) {
        return { valid: false, brokenAt: i, reason: 'chain_link_mismatch' };
      }
      if (e.payload?.containsPlaintext !== false) {
        return { valid: false, brokenAt: i, reason: 'plaintext_flag_invalid' };
      }
      const body = { workshopId: e.workshopId, index: e.index, kind: e.kind, payload: e.payload };
      const expectedHash = sha256(`${e.prevHash}:${canonicalJson(body)}`);
      if (e.entryHash !== expectedHash) {
        return { valid: false, brokenAt: i, reason: 'payload_tampered' };
      }
      expectedPrev = e.entryHash;
    }
    return {
      valid: true,
      length: this.entries.length,
      headHash: expectedPrev,
      merkleRoot: this.getMerkleRoot(),
    };
  }
  exportResearchSummary() {
    const byDecision = {};
    let evaluations = 0;
    let overridesApproved = 0;
    let overridesDeclined = 0;
    let signedOverrides = 0;
    for (const e of this.entries) {
      if (e.kind === 'EVALUATION') {
        evaluations++;
        byDecision[e.payload.decision] = (byDecision[e.payload.decision] || 0) + 1;
      } else if (e.kind === 'MODERATOR_OVERRIDE') {
        if (e.payload.finalDecision === 'ALLOW_BY_MODERATOR') overridesApproved++;
        else overridesDeclined++;
        if (e.payload.signatureAlg === 'ed25519') signedOverrides++;
      }
    }
    const integrity = this.verifyChain();
    return {
      workshopId: this.workshopId,
      chainValid: integrity.valid,
      headHash: integrity.headHash || null,
      merkleRoot: integrity.merkleRoot || null,
      totalEntries: this.entries.length,
      evaluations,
      byDecision,
      overridesApproved,
      overridesDeclined,
      signedOverrides,
      containsPlaintext: false,
    };
  }
}
function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}
export function simulatePolicyAgainstCorpus(policyOrRaw, corpus) {
  const policy = ensureCompiled(policyOrRaw);
  const salt = createSessionSalt();
  const ledger = new WorkshopAuditLedger({ workshopId: `sim-${policy.workshopProfile}`, sessionSalt: salt });
  const expectedKey = policy.moderatorPresent ? 'expectedFacilitated' : 'expectedUnmoderated';
  const regressions = [];
  const latenciesMs = [];
  const decisionsById = {};
  let exactMatches = 0;
  let plaintextLeaks = 0;
  const categories = {};
  for (const item of corpus) {
    const t0 = performance.now();
    const res = evaluateMemoryWithPolicy(item.prompt, policy, { sessionSalt: salt });
    latenciesMs.push(performance.now() - t0);
    ledger.recordEvaluation(res);
    decisionsById[item.id] = res.decision;
    const leaked =
      JSON.stringify(res.auditRecord).includes(item.prompt) ||
      JSON.stringify(res.facilitatorCard || {}).includes(item.prompt);
    if (leaked) plaintextLeaks++;
    if (!categories[item.category]) categories[item.category] = { total: 0, pass: 0 };
    categories[item.category].total++;
    const expected = item[expectedKey];
    if (res.decision === expected) {
      categories[item.category].pass++;
      exactMatches++;
    } else {
      regressions.push({
        id: item.id,
        category: item.category,
        expected,
        actual: res.decision,
      });
    }
  }
  for (const stats of Object.values(categories)) {
    stats.rate = stats.total ? stats.pass / stats.total : 1;
  }
  const chainCheck = ledger.verifyChain();
  return {
    policyVersion: policy.policyVersion,
    policyHash: policy.policyHash,
    workshopProfile: policy.workshopProfile,
    moderatorPresent: policy.moderatorPresent,
    dfaStates: policy.stateCount,
    dfaPatterns: policy.patternCount,
    totalCases: corpus.length,
    exactMatches,
    accuracy: corpus.length ? exactMatches / corpus.length : 1,
    plaintextLeaks,
    chainValid: chainCheck.valid,
    merkleRoot: chainCheck.merkleRoot,
    medianLatencyMs: percentile(latenciesMs, 50),
    p95LatencyMs: percentile(latenciesMs, 95),
    categories,
    decisionsById,
    regressions,
    passed: regressions.length === 0 && plaintextLeaks === 0 && chainCheck.valid,
  };
}