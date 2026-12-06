"""Standalone HTML5 Canvas game exporter (GitHub Pages deployable)."""

from __future__ import annotations

import html
import json
from pathlib import Path
from typing import Any, Dict

from .verifier import verify_world_spec

_TEMPLATE_PATH = Path(__file__).resolve().parent / "templates" / "game_template.html"


def export_html_game(spec: Dict[str, Any], output_path: str | Path) -> Path:
    """Compile a verified `saudade.world.v1` spec into a standalone HTML5 Canvas file."""
    report = verify_world_spec(spec)
    if not report.passed:
        codes = ", ".join(i.code for i in report.errors())
        raise ValueError(f"Cannot export unverified world spec (errors: {codes}). Run SI loop first.")

    template = _TEMPLATE_PATH.read_text(encoding="utf-8")
    # Escape closing script sequences inside embedded JSON safely.
    world_json = json.dumps(spec, ensure_ascii=False).replace("</", "<\\/")
    rendered = template.replace("__SAUDADE_TITLE__", html.escape(spec["title"]))
    rendered = rendered.replace("__SAUDADE_WORLD_JSON__", world_json)

    dest = Path(output_path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(rendered, encoding="utf-8")
    return dest
