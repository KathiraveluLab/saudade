"""Fidelity check: every concrete noun in the memory is in the game or listed as dropped.

Nouns come from the extractor run on the memory text, not from the generator. Surfaces ("blue wall") count when they
are in spec["surfaces"]. A proper noun like "French" counts if the title or a from_memory memory card quotes it.
"""
from .extract import extract, stem


def _words(text):
    return {stem(w) for w in text.replace("'s", "").replace(",", " ").split()}


def check(memory, spec):
    ex = extract(memory)
    nouns = [p["head"] for p in ex["places"]] + ex["people"] + [t["head"] for t in ex["things"]] + ex["proper"]
    surf = list(dict.fromkeys(stem(s["head"]) for s in ex["surfaces"]))
    nouns = list(dict.fromkeys(stem(n) for n in nouns + surf))
    carried = {}
    elements = [(a["name"], a["provenance"]) for a in spec["areas"]] + [(o["name"], o["provenance"]) for o in spec["objects"]]
    elements += [(s["name"], s["provenance"]) for s in spec.get("surfaces", [])]
    elements.append((spec.get("title", ""), {"origin": "from_memory"}))
    for text, prov in elements:
        if prov["origin"] == "from_memory":
            for w in _words(text):
                carried[w] = text
    quoted = set()
    for o in spec["objects"]:
        if o["provenance"]["origin"] == "from_memory":
            quoted |= _words(o.get("card", {}).get("quote", ""))
    proper = {stem(p) for p in ex["proper"]}
    styled_words = set().union(*[_words(s["name"]) for s in spec.get("surfaces", [])
                                 if s["provenance"]["origin"] == "from_memory"]) if spec.get("surfaces") else set()
    present, dropped, silent, styled = [], [], [], []
    for n in nouns:
        if n in carried or (n in proper and n in quoted):
            present.append(n)
            if n in surf and n in styled_words:
                styled.append(n)
            continue
        why = next((d["reason"] for d in spec.get("dropped", []) if n in {stem(w) for w in d["stem"].split()}), None)
        (dropped if why else silent).append({"noun": n, "reason": why} if why else n)
    return {"concrete_nouns": nouns, "present": present, "styled": styled, "dropped": dropped, "silently_missing": silent,
            "abstract_skipped": ex["abstract"], "unclassified_words": ex["unclassified"], "ok": not silent}
