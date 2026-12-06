"""CLI entrypoint for Saudade Game Factory SI Loop prototype."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from .elicitation import ImageMemoryCue, apply_hitl_edits, elicit_world_from_memory
from .exporter import export_html_game
from .si_loop import run_si_loop


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Saudade Memory-to-Game SI Loop Prototype")
    parser.add_argument("--memory", required=True, help="Short uplifting memory description")
    parser.add_argument("--title", default=None, help="Optional custom world title")
    parser.add_argument("--mode", choices=("real_city", "personal_place", "imaginary_world"), default=None)
    parser.add_argument("--mood", choices=("morning", "afternoon", "golden_hour", "lantern_evening"), default="golden_hour")
    parser.add_argument("--image-caption", default="", help="Optional photo/sketch caption cue")
    parser.add_argument("--hitl-json", default=None, help="Optional path to HITL checkpoint edits JSON")
    parser.add_argument("--out-html", default="dist/index.html", help="Output standalone HTML5 Canvas file")
    parser.add_argument("--out-spec", default="dist/world.json", help="Output verified JSON world spec")
    args = parser.parse_args(argv)

    cues = [ImageMemoryCue(filename="memory_photo.jpg", caption=args.image_caption)] if args.image_caption else []
    spec = elicit_world_from_memory(
        args.memory,
        title=args.title,
        mode=args.mode,
        mood=args.mood,
        image_cues=cues,
    )

    if args.hitl_json:
        edits = json.loads(Path(args.hitl_json).read_text(encoding="utf-8"))
        spec = apply_hitl_edits(spec, edits)

    result = run_si_loop(spec)
    if not result.converged:
        print(json.dumps(result.to_dict(), indent=2))
        return 1

    out_spec = Path(args.out_spec)
    out_spec.parent.mkdir(parents=True, exist_ok=True)
    out_spec.write_text(json.dumps(result.spec, indent=2), encoding="utf-8")
    out_html = export_html_game(result.spec, args.out_html)
    print(f"Verified in {result.iterations_used} iteration(s). Exported {out_html} and {out_spec}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
