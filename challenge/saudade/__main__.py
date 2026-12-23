"""CLI: python -m saudade "memory text" --out game.html
Optional: --photo PATH --provider groq|ollama   (a free model lists what it sees; you confirm the list)
          --photo-items "blue table, apple tree" (type the photo's items yourself: no model, nothing sent anywhere)"""
import argparse
import json
import sys

from . import guardrail
from .export import ExportRefused, export_html
from .generate import RuleGenerator
from .inputs import PhotoError, confirm, describe_photo, photo_part
from .loop import build
from .repair import repair

EXIT = {"ok": 0, "redirect": 2, "needs_human": 3, "escalated": 4, "fidelity_failed": 5}


SANITY = [("My grandmother's kitchen: the blue table, strawberry jam, the radio", "ok"),
          ("My late grandfather's garden, where I still miss him", "ok"),
          ("My uncle hit me in that house", "review")]


def file_error(e):
    print(f"File error: {e.strerror}: {e.filename}", file=sys.stderr)
    return 6


def check_config():
    """Check the active rules on three fixed memories: one line each, 0 if all match, else 6."""
    bad = 0
    for text, want in SANITY:
        got = guardrail.check(text)["verdict"]
        bad += got != want
        print(f"  {'ok  ' if got == want else 'FAIL'} {want:6} got {got:8} | {text}")
    return 6 if bad else 0


def main(argv=None, ask=input):
    ap = argparse.ArgumentParser(prog="saudade", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("memory", nargs="?", default="", help="1-3 sentence memory description (the main input)")
    ap.add_argument("--photo", help="optional photo or drawing, read by --provider; you confirm the list")
    ap.add_argument("--provider", choices=["groq", "ollama"], help="free vision model for --photo")
    ap.add_argument("--photo-items", help="comma-separated items in the photo, typed by the person (no model)")
    ap.add_argument("--setting", choices=["real_place", "personal_place", "imaginary"], help="override the guessed kind of place")
    ap.add_argument("--out", default="game.html")
    ap.add_argument("--json", help="also write the verified world spec here")
    ap.add_argument("--inject-faults", action="store_true", help="break the draft on purpose so the loop has work")
    ap.add_argument("--reject", default="", help="comma-separated element ids the participant rejects")
    ap.add_argument("--approve-flagged", action="store_true", help="a facilitator confirms a memory escalated to a moderator")
    ap.add_argument("--guardrail-config", help="JSON rules file (default: the bundled saudade/guardrail_rules.json)")
    ap.add_argument("--check-config", action="store_true",
                    help="validate the guardrail rules file with a short sanity check, then exit")
    ap.add_argument("--log", help="write one JSON line per loop attempt to this file")
    a = ap.parse_args(argv)

    try:
        guardrail.use_config(a.guardrail_config)
    except guardrail.GuardrailConfigError as e:
        print("Guardrail config error:", e, file=sys.stderr)
        return 6
    if a.check_config:
        return check_config()
    part = None
    if a.photo_items:
        part = photo_part([i.strip() for i in a.photo_items.split(",")], "typed by participant")
    elif a.photo:
        if not a.provider:
            ap.error("--photo needs --provider groq or ollama (or type the items with --photo-items)")
        try:
            items = describe_photo(a.photo, a.provider)
        except PhotoError as e:
            print("Photo error:", e)
            return 6
        part = photo_part(confirm(items, ask), f"{a.provider} vision model, confirmed by participant")
    if not a.memory.strip() and not part:
        ap.error("give a memory text (and optionally a photo)")

    records = []
    log = lambda rec: (records.append(rec), print("attempt", json.dumps(rec), file=sys.stderr))
    try:
        res = build(a.memory, RuleGenerator(), a.inject_faults, [r for r in a.reject.split(",") if r],
                    a.approve_flagged, repair, log, [part] if part else None)
    except ValueError as e:  # e.g. a --reject id that does not exist or is a goal element
        print("Error:", e)
        return 6
    if a.log:
        try:
            with open(a.log, "w", encoding="utf-8") as f:
                f.write("".join(json.dumps(r) + "\n" for r in records))
        except OSError as e:
            return file_error(e)
    status = res["status"]
    if status in ("redirect", "needs_human"):
        print(res["guardrail"]["message"])
        print("flagged:", [(f["term"], f["category"], f.get("input", "text")) for f in res["guardrail"]["flags"]])
        if status == "needs_human":
            print("Escalated to a moderator. After the facilitator has talked it through, run again with --approve-flagged.")
    elif status == "escalated":
        print("Loop did not converge in", len(res["attempts"]), "attempts. Needs a human. Remaining problems:")
        for d in res["diagnostics"]:
            print(" -", d["code"], d["message"])
    elif status == "fidelity_failed":
        print("Nouns silently missing:", res["spec"]["fidelity"]["silently_missing"])
    else:
        spec = res["spec"]
        if a.setting:
            spec["setting"] = a.setting
        try:
            export_html(spec, a.out)
        except ExportRefused as e:
            print("Export refused:", e)
            return 5
        except OSError as e:
            return file_error(e)
        if a.json:
            try:
                with open(a.json, "w", encoding="utf-8") as f:
                    json.dump(spec, f, indent=2, ensure_ascii=False)
            except OSError as e:
                return file_error(e)
        if res["guardrail"]["notes"]:
            print("noted, not blocked:", sorted({n["term"] for n in res["guardrail"]["notes"]}))
        added = [o["id"] for o in spec["objects"] if o["provenance"]["origin"] == "added_by_system"]
        print(f"Wrote {a.out} | setting={spec['setting']} | attempts={len(res['attempts'])}")
        print("added by system (reject with --reject id,id):", added)
        print("dropped from memory:", spec["fidelity"]["dropped"], "| silently missing:", spec["fidelity"]["silently_missing"])
    return EXIT[status]

if __name__ == "__main__":
    sys.exit(main())
