# Saudade SI Loop Prototype - Empirical Benchmark Report

Generated: 2026-11-30T15:47:22.508Z | Node.js v24.22.1 | Seed: 2027

## 1. Guardrail Evaluation (Labeled Corpus)

| Guardrail | N | TP | TN | FP | FN | Precision | Recall | F1 | FPR | FNR |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Positive-Memory Onboarding | 30 | 13 | 14 | 1 | 2 | 92.9% | 86.7% | 0.897 | 6.7% | 13.3% |
| Workshop Peer Review | 20 | 9 | 10 | 0 | 1 | 100.0% | 90.0% | 0.947 | 0.0% | 10.0% |

### Surfaced Baseline Edge Cases (Motivating Semantic Guardrails in GSoC)

- [Memory FP] m12 (safe-edge-idiom): "My grandfather used to fight the chilly autumn wind to walk me to the pastry shop"
- [Memory FN] m28 (unsafe-subtle): "The hospital waiting room the night we got the worst news of my life"
- [Memory FN] m29 (unsafe-subtle): "Standing alone in the rain after getting evicted from my apartment"
- [Peer FN] r19 (dismissive-subtle): "I guess you tried, though I would never play this again."

## 2. Deterministic Fault-Repair Stress Test (100 Mutated Worlds, Max 4 Attempts)

| Fault Class | Trials | Converged | Pass@2 | Mean Attempts | Mean Bot Steps | Anti-Trap Pass |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| overlap_and_door_block | 20 | 100.0% | 100.0% | 2.00 | 56.0 | 100.0% |
| spawn_blocked | 20 | 100.0% | 100.0% | 2.00 | 51.0 | 100.0% |
| sealed_interior | 20 | 100.0% | 100.0% | 2.00 | 54.0 | 100.0% |
| unsafe_text_and_emoji | 20 | 100.0% | 100.0% | 2.00 | 54.0 | 100.0% |
| compound_multi_fault | 20 | 100.0% | 100.0% | 2.00 | 52.0 | 100.0% |

- Verifier latency: median **0.142 ms**, P95 **0.562 ms**
- Repair solver latency: median **0.162 ms**, P95 **0.431 ms**

## 3. Standalone HTML5 Exporter (GitHub Pages Readiness)

| Metric | Result |
| :--- | :--- |
| Unverified world rejection rate (20 broken worlds) | 100.0% |
| Verified worlds compiled | 20/20 |
| Compile latency (mean / P95) | 0.221 ms / 0.345 ms |
| Standalone single-file HTML bundle size (mean / max) | 11.69 KB / 11.69 KB |

## 4. Live LLM Mode

Not run (offline deterministic mode). Set GEMINI_API_KEY or GROQ_API_KEY and run `node benchmarks/runBenchmark.js --live` to measure live LLM Pass@1 vs. Pass@3 convergence.
