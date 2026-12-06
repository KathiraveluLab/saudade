# Saudade SI Loop Prototype (GSoC 2027 Code Challenge)

A zero-external-dependency Python + HTML5 Canvas vertical slice demonstrating **Saudade's "Game Factory" SI Loop Engineering** workflow, grounded in `KathiraveluLab/memories` (data/engine separation and spatial integrity checks) and `KathiraveluLab/DREAMS` (structured validation reporting and emotional-safety gating).

## Architecture

- `saudade/schema.py` — Declarative `saudade.world.v1` JSON schema & `ValidationIssue` diagnostics.
- `saudade/guardrails.py` — Dual-stage guardrails:
  1. `check_memory_safety()`: Positive-memory ("happy place") and non-violence onboarding check with contextual allowlisting for harmless nostalgic phrases (e.g., `"fireplace"`, `"snowball fight"`, `"shooting stars"`).
  2. `check_peer_feedback()`: Module 3 workshop peer-evaluation validator enforcing appreciative, specific, constructive comments.
- `saudade/elicitation.py` — 3-mode happy-place elicitation (`real_city`, `personal_place`, `imaginary_world`) supporting text + optional image cues and intermittent Human-in-the-Loop (`apply_hitl_edits`) checkpoints.
- `saudade/verifier.py` — Deterministic spatial & playability verifier checking world bounds, building AABB non-overlap margins, `playerSpawn` & doorway clearance, 2D grid BFS overworld reachability, and interior anti-trap reachability (`entryMat -> counter -> keepsakeSpot`).
- `saudade/si_loop.py` — Bounded `Generate -> Verify -> Diagnose -> Repair` control loop that deterministically resolves spatial/interior defects while halting on safety violations.
- `saudade/exporter.py` & `saudade/templates/game_template.html` — Compiles any verified world JSON into a standalone, zero-dependency HTML5 Canvas game (walkable overworld, enterable interiors, collectible keepsakes, time-of-day mood toggle, and guarded Workshop Peer Reflection panel) ready for GitHub Pages.

## Running & Testing

From `prototype/`:

```bash
python -m unittest discover -s tests -v
```

Generate a sample standalone game:

```bash
python -m saudade.cli \
  --memory "Warm cinnamon pastries in Lisbon and tram bells at golden hour." \
  --image-caption "Yellow tram on cobblestone street" \
  --out-html dist/index.html \
  --out-spec dist/world.json
```

## AI Assistance Disclosure

In accordance with Alaska's [Acceptable and Ethical AI Use Policy](https://github.com/uaanchorage/GSoC/blob/main/Acceptable-and-Ethical-AI-Use-Policy.md), AI assistance (`AI-Developed` / `Moderate`) was used during prototyping, with all spatial invariants, guardrail rules, HTML5 Canvas rendering, and automated tests independently inspected and verified locally.
