# Saudade code challenge: a short memory becomes a verified, playable world

One small slice of the Saudade factory: a short memory goes in, a checked HTML5 game comes out.
Python 3.10+, standard library only (`pytest` for tests). Runs offline unless you pick a photo model.

![A bittersweet kitchen memory in the 2.5D view, with the old radio's memory card open](docs/kitchen.png)

## Pipeline

```
memory text (+ optional photo)
  -> guardrail              JSON rules: block violence, send harm to a person to a moderator, note the rest
  -> draft world spec       rule-based: areas, objects, keepsake, host; "blue wall" / "tile floor" style the room
  -> verify / repair (max 5)  six sensors report problems, a repairer fixes them; escalate if stuck
  -> human check            confirm photo items; adopt or reject what the system added
  -> fidelity check         every concrete noun from the memory is in the game or listed as dropped
  -> HTML5 Canvas game      2.5D room (V = flat 2D map) with memory cards; the exporter re-checks everything
```

## The game

- Walls, floor and windows come from each area's `style`, set by surface words in the memory ("blue wall", "tile floor").
- Each object has a `look` (about 20 small drawings) and a `color` from its words ("blue wooden table").
- Walking up to an object (or E / Space / click) opens its memory card: the person's own words about it, its origin
  (memory, photo or system), and one fixed question.
- Goal: find the keepsake and bring it to the host.
- Keys: WASD / arrows move, V toggles the 2D map, P shows provenance (M = from memory, + = added by system),
  H high contrast, R restart. Touch screens get on-screen arrows.
- Only room names, the goal, the host and the nearest object are labelled, without overlap.
- Drawing is only a view: movement uses the same grid and walkable rule as the Python verifier.

## Run

```bash
cd challenge
python3 -m pytest -q
python3 -m saudade "My grandmother's kitchen in Lisbon: the blue table, strawberry jam, the radio playing old songs" --out game.html
```

Open `game.html` in a browser.

Options: `--inject-faults`, `--reject ID,ID`, `--approve-flagged`, `--guardrail-config FILE`, `--check-config`, `--setting ...`,
`--photo-items "oak tree, red bicycle"`, `--photo FILE --provider ollama|groq`, `--json FILE`, `--log FILE` (`-h` explains them).

Exit codes: 0 ok, 2 guardrail redirect, 3 waiting for a moderator, 4 loop did not converge, 5 export refused,
6 bad option, bad guardrail config, photo error or unwritable output path.

## Guardrail config

The rules are in `saudade/guardrail_rules.json`, not in code. Copy it, edit it, pass `--guardrail-config`.
A broken file, or one without `messages.block` or `messages.escalate_to_moderator`, is an error (exit 6), never a silent fallback.
Before a workshop, check a rules file with `python3 -m saudade --check-config [--guardrail-config FILE]`:
it runs three fixed memories (a warm one, a bittersweet one, a harm phrase) and exits 0, or 6 if the file is invalid or a verdict differs.

| level | effect |
|---|---|
| `block` | stop and offer another happy place: violence, weapons, gore, war |
| `escalate_to_moderator` | pause for a facilitator, then `--approve-flagged`: harm to a person, self-harm |
| `note` | allowed and listed as "noted, not blocked": loss, tears, fear, loneliness, conflict |
| `off` | rule ignored |

Bittersweet memories are allowed, following discussion #14. A match is skipped (and reported under `suppressed`)
after a negation ("never hit me"), inside an idiom ("killing time"), for `unless_joy` rules with a joy word
("cried with joy"), or by a per-rule `unless` ("the ball hit me").

## Optional photo step

The model returns a list such as `blue table, metal shelves, gas cylinder`. The person removes (`-2`), fixes
(`3 red gas cylinder`) or adds (`+ apple tree`) items; flagged items start unticked. Only the confirmed list is used.

- Ollama (local): `ollama pull gemma3`, then `--provider ollama`.
- Groq (free tier, photo is sent to Groq): set `GROQ_API_KEY`, then `--provider groq`.

## The loop

- **Sensors** (`verify.py`): layout, collision, playability (BFS + a winning key sequence), anti-trap, content
  safety, provenance. They only read the spec.
- **Repairer** (`repair.py`): sees only the diagnostics; fixes layout, then collision, then reachability. Moves
  objects or removes system decor; never invents memory content.
- **Loop** (`loop.py`): at most 5 rounds, stops early if repair changes nothing, escalates instead of shipping.
- **Exporter** (`export.py`): reruns the sensors, guardrail and fidelity check before writing.

`docs/world-spec.md`: JSON schema and diagnostic codes. `docs/loop-engineering.md`: how this maps to loop engineering.

## Tested

- `pytest`: 131 tests pass (photo step with mocked HTTP).
- Three sample memories with broken drafts converge in 3-4 rounds; the games were won with the solution keys in headless Chrome.
- Guardrail on 52 sentences I wrote myself: 50 exact matches, precision 0.92, recall 0.92. Some were written after
  the rules, so this is optimistic.
- Local gemma3 (Ollama) on two kitchen photos: 6-8 of 10 items right, colours often wrong. Hence the confirm step.
  Groq was only tested with mocks.

## Limits

- One layout (2-3 rooms side by side); the memory changes contents, colours and floor, not the room shape.
  Unknown objects get a coloured pedestal.
- Memory card questions are fixed per object kind.
- The extractor is word lists and rules; it skips nouns in verb clauses and lists them as unclassified.
  Word lists are English. Accented words stay whole, but a memory in another language is not understood,
  and its words become objects.
- The guardrail is keywords and patterns: it misses euphemisms and unlisted harm phrasings, and has false alarms
  ("her killer cookie recipe"). A person still needs to be there.
- Area-level layout faults are detected but not repaired; they escalate.
- Human checks are on the command line; not tried with real participants.

## AI use

Moderated+ (University of Alaska AI policy): AI tools helped with code and docs.

## Future work

A workshop page, plain-words edits through the same loop, more inputs, peer feedback, more layouts. Partly explored on a separate branch (not in this PR):
https://github.com/Phantom9869/saudade/tree/saudade-full
