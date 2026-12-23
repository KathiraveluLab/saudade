"""Positive-memory guardrail. The rules live in guardrail_rules.json so facilitators can change them without code.

Levels: block (redirect), escalate_to_moderator (pause for a facilitator), note (allowed, just noted).
Negation ("no fighting"), joy ("cried with joy"), idioms ("killing time") and a per-rule `unless` cancel a match.
"""
import json
import re
from pathlib import Path

DEFAULT_CONFIG = Path(__file__).with_name("guardrail_rules.json")
LEVELS = ("block", "escalate_to_moderator", "note", "off")
_ACTIVE = {}


class GuardrailConfigError(ValueError):
    """The rules file is missing, is not valid JSON, or has a bad rule."""


def load_rules(path=None):
    """Read and validate a rules file (default: the bundled one). Returns a dict with compiled patterns."""
    path = Path(path) if path else DEFAULT_CONFIG
    try:
        cfg = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise GuardrailConfigError(f"cannot read guardrail rules from {path}: {e}") from e
    try:
        rules = []
        for r in cfg["rules"]:
            if r["level"] not in LEVELS:
                raise GuardrailConfigError(f"rule {r.get('name')!r}: level must be one of {', '.join(LEVELS)}")
            parts = [re.escape(w) for w in r.get("words", [])] + list(r.get("patterns", []))
            if not parts:
                raise GuardrailConfigError(f"rule {r['name']!r} has no words or patterns")
            rules.append({"name": r["name"], "level": r["level"], "joy": bool(r.get("unless_joy")),
                          "re": re.compile(r"\b(?:%s)\b" % "|".join(parts), re.I),
                          "unless": re.compile(r["unless"], re.I) if r.get("unless") else None})
        for key in ("block", "escalate_to_moderator"):
            if not isinstance(cfg["messages"].get(key), str):
                raise GuardrailConfigError(f"bad guardrail rules in {path}: messages.{key} must be a string")
        return {"name": path.name, "rules": rules, "messages": cfg["messages"],
                "neg": set(cfg["negation_words"]), "joy": set(cfg["joy_words"]),
                "idioms": re.compile("|".join(cfg["idioms"]), re.I) if cfg.get("idioms") else None}
    except (KeyError, TypeError, re.error) as e:
        raise GuardrailConfigError(f"bad guardrail rules in {path}: {e!r}") from e


def use_config(path=None):
    """Make `path` the rules every later check() uses (None = the bundled file)."""
    _ACTIVE.clear()
    _ACTIVE.update(load_rules(path))


def active_name():
    return _config()["name"]


def _config():
    if not _ACTIVE:
        use_config()
    return _ACTIVE


def _clauses(text):
    return [(m.start(), m.group()) for m in re.finditer(r"[^,;.!?:]+", text)]


def check(text, rules=True):
    """Return {"verdict", "flags", "notes", "suppressed", "message"}. rules=False is the naive keyword baseline
    (no negation, joy, idiom or `unless` handling)."""
    cfg = _config()
    flags, notes, suppressed = [], [], []
    idiom_spans = [m.span() for m in cfg["idioms"].finditer(text)] if rules and cfg["idioms"] else []
    for offset, clause in _clauses(text):
        for rule in cfg["rules"]:
            if rule["level"] == "off":
                continue
            for m in rule["re"].finditer(clause):
                span = (offset + m.start(), offset + m.end())
                hit = {"term": m.group().lower(), "category": rule["name"], "level": rule["level"], "span": list(span)}
                why = _suppress(cfg, rule, clause, m, span, idiom_spans) if rules else None
                if why:
                    suppressed.append({**hit, "why": why})
                else:
                    (notes if rule["level"] == "note" else flags).append(hit)
    verdict = ("redirect" if any(f["level"] == "block" for f in flags)
               else "review" if flags else "ok")
    level = {"redirect": "block", "review": "escalate_to_moderator"}.get(verdict)
    terms = ", ".join(sorted({f["term"] for f in flags}))
    return {"verdict": verdict, "flags": flags, "notes": notes, "suppressed": suppressed,
            "message": cfg["messages"][level].format(terms=terms) if level else ""}


def _suppress(cfg, rule, clause, m, span, idiom_spans):
    low = clause.lower()
    if any(a <= span[0] < b for a, b in idiom_spans):
        return "idiom"
    before = re.findall(r"[a-z']+", low[:m.start()])[-2:]
    if any(w in cfg["neg"] or w.endswith("n't") for w in before):
        return "negated"
    if rule["unless"] and rule["unless"].search(low[:m.start()]):
        return "not_about_a_person"
    if rule["joy"] and set(re.findall(r"[a-z]+", low)) & cfg["joy"]:
        return "positive_tears"
    return None
