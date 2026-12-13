# World spec (version 1)

Coordinates are `[x, y]` grid cells, y down. Walkable = floor (inside an area, or a door cell) not covered by a solid object.

```jsonc
{
  "version": 1,
  "memory": "original text",
  "setting": "real_place | personal_place | imaginary",
  "title": "Grandmother's kitchen, Lisbon",
  "theme": {"name": "warm | sea", "bg": "#hex"},
  "grid": {"w": 23, "h": 12},
  "areas": [{"id": "area1", "name": "...", "rect": [x, y, w, h], "provenance": {...},
             "style": {"floor": "tile | wood | stone | grass | sand | water | earth", "floor_color": "#hex | null",
                       "wall": "#hex", "window": "#hex | null", "outdoor": false}}],
  "surfaces": [{"name": "Blue wall", "part": "wall | floor | window | ceiling", "area": "area1", "provenance": {...}}],
  "doors": [{"id": "door1", "pos": [x, y], "connects": ["area1", "area2"], "provenance": {...}}],
  "objects": [{
    "id": "strawberry-jam", "name": "Strawberry jam",
    "kind": "host | keepsake | furniture | item | decor",
    "area": "area2", "pos": [x, y], "size": [w, h], "solid": false,
    "look": "table | radio | jar | ... | item", "color": "#hex",
    "card": {"quote": "the person's own words, or empty", "prompt": "one question"},
    "provenance": {"origin": "from_memory | added_by_system", "source": "...", "status": "pending | adopted",
                   "input": "text | image", "also_in": []}
  }],
  "spawn": [x, y],
  "goal": {"keepsake": "<object id>", "host": "<object id>"},
  "hint_line": "...", "win_line": "...",
  "inputs": [{"kind": "text | image", "describer": "...", "text": "..."}],
  "dropped": [{"name": "...", "stem": "...", "reason": "..."}],
  "guardrail": {"verdict": "ok | review", "human_approved": false, "rules": "guardrail_rules.json", "notes": []},
  "fidelity": {...}, "verification": {"passed": true, "attempts": [...], "solution_keys": ["w", "d"]}
}
```

`look`, `color` and `style` only affect drawing. The keepsake is non-solid; everything else is solid.
`provenance.status` becomes `adopted` at review; rejected elements go to `dropped`.

## Diagnostic codes (`verify.py`)

| sensor | codes |
|---|---|
| schema | `schema` |
| layout | `area_out_of_bounds`, `area_overlap`, `out_of_bounds`, `outside_area`, `overlap` |
| collision | `spawn_blocked`, `door_misplaced`, `door_blocked`, `target_blocked` |
| playability | `unreachable`, `door_unreachable`, `not_finishable`, `missing_goal` |
| anti_trap | `sealed_pocket` |
| safety | `unsafe_text` (error), `review_text` (warning) |
| provenance | `false_provenance` |
