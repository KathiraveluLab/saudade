# Loop engineering and this prototype

Written after the mentor's reply in discussion #6 that loop engineering is "a well-defined industrial terminology".

## Sources

| Source | Main point |
|---|---|
| [IBM, "What is loop engineering?"](https://www.ibm.com/think/topics/loop-engineering) (17 Jul 2026) | Loops guide an agent toward a goal: goal, action, observation, adjustment. Needs verifiable stop criteria, should be bounded, a separate checker beats self-checking. |
| [Anthropic, "Building effective agents"](https://www.anthropic.com/engineering/building-effective-agents) (19 Dec 2024) | Workflows follow predefined code paths; agents direct themselves. "Evaluator-optimizer": generate, evaluate, repeat. Ground truth from the environment, human checkpoints, stopping conditions. |
| [Claude, "Getting started with loops"](https://claude.com/resources/articles/getting-started-with-loops) | Repeat until a stop condition: goal met or a turn cap. Deterministic criteria work best. |
| [AWS, "Evaluator reflect-refine loop patterns"](https://docs.aws.amazon.com/prescriptive-guidance/latest/agentic-ai-patterns/evaluator-reflect-refine-loop-patterns.html) | Repeat until criteria are met, approved, or a retry limit; failed validation leads to remediation or escalation. |
| [DeepLearning.AI, loop engineering course](https://www.deeplearning.ai/courses/loop-engineering-with-langchain-deep-agents) | The verification loop: an evaluator checks output against explicit criteria and sends feedback. (Course description only.) |
| [László Nemes, "Loop engineering is a control problem"](https://laszlonemes.com/blog/loop-engineering) (20 Sep 2026) | Set point, sensor, error, controller, actuator. "If the sensor and the actuator are the same model, you aren't measuring." |

Common ground: a checkable goal, a checker independent of the generator, a bound, failures fed back, humans in charge.
The lab has not defined "SI loop", so this is my reading.

## Mapping

| Idea | Here | File |
|---|---|---|
| Verifiable stop | no sensor errors and a solvable game | `verify.py`, `loop.py` |
| Action | generator drafts, repairer edits | `generate.py`, `repair.py` |
| Observation | six deterministic sensors return diagnostics | `verify.py` |
| Adjustment | repairer sees only diagnostics, fixes the most basic family first | `repair.py` |
| Bounded | max 5 rounds; stops early if nothing changes | `loop.py` |
| Independent checker | sensors never ask the generator; exporter re-verifies | `verify.py`, `export.py` |
| Guardrail before the loop | JSON rules, incl. on confirmed photo items | `guardrail.py` |
| Human handoff | moderator escalation, non-convergence, adopt/reject | `loop.py`, `__main__.py` |
| Measured | attempts, error codes per attempt (`--log`), fidelity, guardrail scores | tests, `eval_guardrail.py` |

## Where it does not fit

- The default generator and repairer are rules, not an agent, so this is closer to a workflow.
- The only model is the optional photo describer, and the person confirms its list before it enters the loop.
- The checker cannot judge whether a world *feels* like the memory; fidelity (noun overlap) is only a proxy.
- No scheduling, subagents, tool use or learning across runs.
- The cap of 5 is my choice, not prescribed by the sources.
