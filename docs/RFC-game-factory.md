# RFC: Saudade Transactional Game Factory & Provenance-Driven HITL Architecture
- **Status:** Pre-Proposal Architecture Contract (GSoC 2027)
- **Contracts:** `schemas/saudade.world.v1.schema.json`, `schemas/saudade.patch.v1.schema.json`
- **Scope:** Architecture specification, formal contracts, multi-archetype fixtures, and executable contract tests (coding-period UI intentionally deferred).
## 1. Core Thesis: Why a Transactional Game Factory
Building a "game factory" that spawns multiple distinct instances from personal preferences and memories introduces three failure modes that naive prompt-to-code loops cannot solve cleanly:
1. **Fragile Human-in-the-Loop (HITL) Edits:** If a non-programmer edits a layout or dialogue mid-loop and breaks reachability or safety, either the exported game soft-locks or the system burns seconds and tokens asking an LLM to regenerate from scratch.
2. **Factory Mode Collapse ("Reskinned Clones"):** Unconstrained LLM generation tends to converge on identical 3-box layouts with swapped labels, undermining the feeling of a personally crafted memory.
3. **Opaque Creative Provenance:** Without tracking which decisions came from the SI loop vs. the creator, workshop facilitators and researchers cannot measure human agency or safely fork alternative game variants from a shared memory seed.
This RFC solves all three by pairing our sub-millisecond deterministic BFS verifier (`0.103 ms` median, `0.261 ms` P95) with a **Transactional HITL Patch Engine**, an **Immutable Provenance Ledger**, and a **Structural Diversity Index**.
## 2. Transactional HITL Control Flow
```mermaid
flowchart TD
    A[Upfront Input: Fond Memory + Personal Preferences] --> B[Stage 0: Positive-Memory Guardrail]
    B -- Unsafe / Distressing --> R[Warm Redirect to Happy Place]
    R --> A
    B -- Safe --> C[Stage 1: SI Loop Generate -> Verify -> Repair]
    C --> L[(Immutable Provenance Ledger)]
    C --> D{Intermittent HITL Checkpoints: Layout / Story / Mood}
    D -- Emit Typed Patch --> V[Speculative Verifier + Guardrail < 1 ms]
    V -- PASS --> K[Atomic Commit + Append Ledger]
    K --> L
    K --> D
    V -- FAIL --> RB[Atomic Rollback + Sub-ms Counterfactual Suggestion]
    RB -- Creator Accepts or Retries --> D
    D -- Fork Variant --> F[Branch New Instance From Any Ledger Step]
    F --> D
    D -- Export --> E[Verified Single-File HTML5 Bundle for GitHub Pages]
    E --> P[Workshop Portfolio + Guarded Peer Evaluation]
```
## 3. Three Architectural Primitives
### 3.1 Speculative Verification, Atomic Rollback & Counterfactual Repair
Every intermittent human edit is represented as a typed patch (`SET_ATMOSPHERE`, `RELOCATE_VENUE`, `EDIT_NARRATIVE`, `SET_PREFERENCES`). Before mutating live state, the factory clones the verified world, applies the patch, and runs `verifyWorld()` in `< 1 ms`:
- **On PASS:** The mutation commits atomically, updates the deterministic SHA-256 world digest, and appends one entry to the provenance ledger.
- **On FAIL:** The broken mutation is rolled back with zero state corruption, and the deterministic repair solver computes a verified **counterfactual suggestion** (e.g., nearest collision-free tile or gentle wording alternative) without calling an external LLM.
### 3.2 Immutable Provenance Ledger (Branching + Research Telemetry)
Because a game instance is fully determined by `(baseSeed, [committedPatches...])`, the factory gets three capabilities for free:
- **Deterministic Replay:** Replaying the ledger reproduces the exact SHA-256 world hash bit-for-bit.
- **Multi-Instance Branching:** A creator can branch `Instance B` (e.g., evening quiet mode) from any checkpoint of `Instance A` (morning lively mode) without regenerating from zero.
- **Workshop Research Metrics:** Anonymized ledger summaries quantify human-vs-AI authorship ratios, checkpoint engagement, and rollback recovery rates for DREAMS-aligned workshop studies.
### 3.3 Anti-Mode-Collapse Structural Diversity Index
To guarantee the factory spawns genuinely varied games rather than reskinned templates, the contract defines a normalized `[0, 1]` pairwise diversity metric combining:
- Grid aspect/area difference (`0.15`),
- Venue count & footprint variance (`0.20`),
- Normalized spatial centroid spread (`0.25`),
- Cardinal doorway orientation diversity across N/S/E/W (`0.20`),
- Perceptual RGB palette distance (`0.20`).
## 4. Multi-Archetype Validated Fixtures
All four fixtures in `examples/` are validated by `tests/factoryContract.test.js` across schema compliance, headless BFS playtesting, anti-trap invariants, standalone HTML5 compilation, and minimum pairwise diversity (`>= 0.35`):
| Fixture | Archetype | Grid | Venues | Door Orientations | Time of Day | Preference Profile |
| :--- | :--- | :--- | ---: | :--- | :--- | :--- |
| `examples/bakery-morning.json` | `neighborhood` | 16x12 | 3 | South | `morning` | Classic street walk, warm palette, audio on |
| `examples/harbor-dusk.json` | `waterfront` | 20x12 | 4 | South, West | `golden_hour` | Linear coastal pier, maritime palette, audio on |
| `examples/courtyard-garden.json` | `garden` | 14x14 | 3 | South, East, West | `afternoon` | Inward-facing ring courtyard, center spawn |
| `examples/coral-sanctuary.json` | `imaginative` | 16x12 | 2 | South, North | `evening` | Large asymmetric halls, calm evening quiet mode |
## 5. DREAMS-Aligned Safety & Evaluation Rubric
Building on our benchmark baseline (`0.897 F1` onboarding, `0.947 F1` peer review, 4 surfaced edge cases: warm idiom FP `m12`, subtle distress FNs `m28`/`m29`, passive-aggressive peer FN `r19`), GSoC evaluation will track four concrete gates:
1. **Hybrid Emotional Safety (`F1 >= 0.95`):** Pair fast lexical screening with a lightweight semantic tier to stop over-blocking warm idioms while catching subtle distress.
2. **Zero-Broken-Export Invariant (`100%`):** Every exported HTML5 game must hold a valid verification receipt from the headless BFS playtest bot.
3. **Sub-Second HITL Responsiveness (`< 5 ms` local check):** Keep speculative patch verification and rollback instantaneous during non-programmer workshops.
4. **Constructive Peer Portfolio:** Reframe dismissive or passive-aggressive reviews into specific, appreciative observations before publication.