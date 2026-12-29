"""Draft generator: memory text -> world spec (docs/world-spec.md). Offline and deterministic (seed from the text).

Each object gets a `look` (which drawing), a `color` from its words and a `card`. Surfaces ("blue wall", "tile floor")
become the room's `style`, never objects, and are listed in `surfaces` for the fidelity check.
"""
import hashlib
import random
import re

from .extract import FURNITURE, ITEM, KEEPSAKE, PLACE, SEA, extract, setting_of

THEMES = {
    "warm": {"bg": "#2b2118", "extra_areas": ["Courtyard", "Garden"], "host": "Old friend",
             "decor": ["potted plant", "woven mat", "wall clock"]},
    "sea": {"bg": "#06233a", "extra_areas": ["Coral Garden", "Kelp Forest"], "host": "Guide",
            "decor": ["seaweed", "bubble stone", "sea fan"]},
}
FLOOR_OF = {"kitchen": "tile", "library": "wood", "house": "wood", "home": "wood", "room": "wood", "attic": "wood",
            "courtyard": "stone", "lane": "stone", "street": "stone", "market": "stone", "temple": "stone",
            "garden": "grass", "park": "grass", "field": "grass", "farm": "grass", "orchard": "grass", "campus": "grass",
            "forest": "grass", "beach": "sand", "harbour": "stone", "harbor": "stone", "pier": "wood", "dock": "wood",
            "quay": "stone", "Courtyard": "stone", "Garden": "grass", "Coral Garden": "sand",
            "Kelp Forest": "water"}
# (word in the name, look). First match wins; the template has one small drawing per look.
LOOKS = [("book|shelf|shelve|cupboard|wardrobe|cabinet", "books"), ("table|desk", "table"),
         ("chair|bench|sofa|swing", "seat"), ("radio|gramophone|tape", "radio"),
         ("plant|flower|seaweed|sea fan|kelp|coral", "plant"), ("tree|oak", "tree"),
         ("jar|jam|pickle|mug|cup|pot|kettle|container|bottle|bowl|glass", "jar"),
         ("stall|cart|shop", "stall"), ("counter|stove|oven|sink|fridge", "counter"), ("bicycle|bike", "bicycle"),
         ("lantern|lamp|candle", "lantern"), ("pearl|bubble|marble|ball|stone", "pearl"),
         ("telescope|camera", "telescope"), ("cylinder", "cylinder"), ("mat|rug|carpet", "mat"), ("step|stair", "steps"),
         ("clock", "clock"), ("boat", "boat"), ("kite|letter|photo|map", "kite"), ("crate", "crate")]
DEFAULT_COLOR = {"table": "#9c6b3c", "seat": "#a0703f", "radio": "#7a4b2a", "jar": "#e3a648", "books": "#8a5a34",
                 "tree": "#4f8f45", "plant": "#5aa05a", "stall": "#c8463c", "counter": "#b08a63", "bicycle": "#3f7fc4",
                 "lantern": "#f2c14e", "pearl": "#f1ece0", "telescope": "#c9a03f", "cylinder": "#c8463c",
                 "mat": "#c9784a", "steps": "#b9a58a", "clock": "#d8a93a", "kite": "#e3843a", "crate": "#8a5a34",
                 "item": "#d9a066", "host": "#e69f00"}
PROMPT = {"table": "Who used to sit here with you?", "seat": "Who sat here, and what did you talk about?",
          "radio": "What was playing? Hum a little of it if you like.", "jar": "What did it taste or smell like?",
          "books": "Which story do you still remember?", "tree": "What did you do in its shade?",
          "plant": "Who looked after it?", "stall": "What did you always order here?",
          "counter": "What was usually being made here?", "bicycle": "Where did it take you?",
          "lantern": "What did its light fall on?", "pearl": "Where did you find it?",
          "telescope": "What did you look at through it?", "cylinder": "Who did the cooking here?",
          "mat": "Who sat on it with you?", "steps": "Who did you wait for here?", "clock": "What time of day was best here?",
          "kite": "When did you last hold it?", "host": "Say hello. They are waiting for something they miss."}
WIDTHS = [12, 8, 8]
GRID_H = 12
ROOM_FIRST = 6  # fill the memory's own room up to this many objects before using the other areas


def _slug(name, taken):
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "item"
    slug, i = base, 2
    while slug in taken:
        slug, i = f"{base}-{i}", i + 1
    taken.add(slug)
    return slug


def _prov(origin, source):
    return {"origin": origin, "source": source, "status": "adopted" if origin == "from_memory" else "pending"}


def _slots(area, rng):
    """Lattice cells spaced 3 apart: solid objects placed here can never wall off a room."""
    x0, y0, w, _ = area["rect"]
    slots = [(x0 + dx, y0 + dy) for dy in (1, 4, 7) for dx in (1, 4, 7) if dx + 2 <= w]
    rng.shuffle(slots)
    return slots


def look_of(name):
    low = name.lower()
    return next((look for pat, look in LOOKS if re.search(r"\b(" + pat + r")", low)), "item")


def quote_for(memory, phrase):
    """The person's own words about a thing: the clause of the memory that mentions it (or "")."""
    clauses = [c.strip() for c in re.split(r"[,:;.!?\u2014]|\band\b", memory) if c.strip()]
    words = phrase.lower().split()
    hit = next((c for c in clauses if phrase.lower() in c.lower()), None) or \
        next((c for c in clauses if words and words[-1] in c.lower()), "")
    return re.sub(r"(?i)^there is\s+", "", hit)


def card(memory, obj):
    if obj["provenance"]["origin"] != "from_memory":
        return {"quote": "", "prompt": "Added by the system so this space is not empty. Keep it, or remove it with "
                                       "--reject " + obj["id"] + "."}
    return {"quote": quote_for(memory, obj["provenance"]["source"]),
            "prompt": PROMPT.get(obj["look"], "What do you remember about it?")}


def _style(head_or_name, outdoor, theme):
    floor = FLOOR_OF.get(head_or_name, "stone" if theme == "sea" else "wood")
    if theme == "sea" and head_or_name not in THEMES["sea"]["extra_areas"]:
        floor = "stone"
    return {"floor": floor, "floor_color": None, "wall": "#2e6f8e" if theme == "sea" else "#e8d6b3",
            "window": None, "outdoor": outdoor}


class RuleGenerator:
    name = "rule"

    def __init__(self, seed=None):
        self.seed = seed

    def generate(self, memory, faults=False):
        ex = extract(memory)
        seed = self.seed if self.seed is not None else int(hashlib.sha256(memory.encode()).hexdigest(), 16) % 10**9
        rng = random.Random(seed)
        setting = setting_of(memory, ex)
        theme = "sea" if {w.lower() for w in re.findall(r"[^\W\d_]+", memory)} & SEA else "warm"
        th, taken, dropped = THEMES[theme], set(), []

        dropped += [{"name": p["name"], "stem": p["head"], "reason": "more than 3 places in the memory"}
                    for p in ex["places"][3:]]
        names = [(p["shown"][0].upper() + p["shown"][1:], _prov("from_memory", p["raw"]), _style(p["head"], p["outdoor"], theme))
                 for p in ex["places"][:3]]
        for extra in th["extra_areas"]:
            if len(names) < 2:
                names.append((extra, _prov("added_by_system", "second area so the keepsake has to be fetched"),
                              _style(extra, True, theme)))
        areas, doors, x = [], [], 1
        for i, (nm, prov, style) in enumerate(names):
            areas.append({"id": f"area{i + 1}", "name": nm, "rect": [x, 1, WIDTHS[i], 10], "provenance": prov, "style": style})
            if i:
                doors.append({"id": f"door{i}", "pos": [x - 1, 6], "connects": [f"area{i}", f"area{i + 1}"],
                              "provenance": _prov("added_by_system", "connects two areas")})
            x += WIDTHS[i] + 1
        surfaces = self._apply_surfaces(ex["surfaces"], areas[0])
        slots = {a["id"]: _slots(a, rng) for a in areas}
        objects = []

        def place(name, kind, area, prov, solid, size, src=None, color=None):
            if not slots[area["id"]]:
                dropped.append({"name": name, "stem": src or name, "reason": "no free slot in " + area["name"]})
                return None
            sx, sy = slots[area["id"]].pop()
            look = "host" if kind == "host" else look_of(name)
            o = {"id": _slug(name, taken), "name": name, "kind": kind, "area": area["id"], "pos": [sx, sy],
                 "size": size, "solid": solid, "look": look, "color": color or DEFAULT_COLOR.get(look, "#d9a066"),
                 "provenance": prov}
            o["card"] = card(memory, o)
            objects.append(o)
            return o

        host_noun = ex["people"][0] if ex["people"] else None
        dropped += [{"name": p, "stem": p, "reason": "only one person is placed"} for p in dict.fromkeys(ex["people"][1:])]
        host = place(host_noun.capitalize() if host_noun else th["host"], "host", areas[0],
                     _prov("from_memory", host_noun) if host_noun else _prov("added_by_system", "someone to hand the keepsake to"),
                     True, [1, 1])
        things = list({t["head"]: t for t in ex["things"] if t["head"] not in PLACE}.values())
        keep = next((t for t in things if t["head"] in KEEPSAKE), None) or \
            next((t for t in things if t["head"] in ITEM), None) or \
            next((t for t in things if t["head"] not in FURNITURE), None)
        last = areas[-1]
        if keep:
            things.remove(keep)
            k = place(_cap(keep["name"]), "keepsake", last, _prov("from_memory", keep["name"]), False, [1, 1],
                      keep["head"], keep["color"])
        else:
            k = place("Memory token", "keepsake", last, _prov("added_by_system", "the memory had no portable object"),
                      False, [1, 1])
        for t in things:
            room = sum(o["area"] == areas[0]["id"] for o in objects) < ROOM_FIRST or len(areas) == 1
            target = areas[0] if room else min(areas[1:], key=lambda a: sum(o["area"] == a["id"] for o in objects))
            big = t["head"] in FURNITURE
            place(_cap(t["name"]), "furniture" if big else "item", target,
                  _prov("from_memory", t["name"]), True, [2, 1] if big else [1, 1], t["head"], t["color"])
        for i, a in enumerate(areas):
            if sum(o["area"] == a["id"] for o in objects) < 2:
                place(th["decor"][i % len(th["decor"])].capitalize(), "decor", a,
                      _prov("added_by_system", "fills an empty area"), True, [1, 1])

        a1, host_ok = areas[0], host is not None
        spec = {
            "version": 1, "memory": memory, "setting": setting, "theme": {"name": theme, "bg": th["bg"]},
            "title": areas[0]["name"] + (", " + ex["where"][0] if ex["where"] else ""),
            "grid": {"w": x, "h": GRID_H}, "areas": areas, "doors": doors, "objects": objects, "surfaces": surfaces,
            "spawn": [a1["rect"][0], a1["rect"][1] + 9],
            "goal": {"keepsake": k["id"] if k else None, "host": host["id"] if host_ok else None},
            "hint_line": "I miss my {k}. Could you look in the {a}?".format(
                k=(k["name"].lower() if k else "keepsake"), a=last["name"]),
            "win_line": "You found it! Thank you for bringing it back.",
            "dropped": dropped, "generator": self.name,
        }
        return inject_faults(spec) if faults else spec

    @staticmethod
    def _apply_surfaces(found, area):
        """"blue wall" -> the room's wall colour, "tile floor" -> its floor texture, "window bars" -> a window."""
        style, out = area["style"], []
        for s in found:
            if s["part"] == "wall" and s["color"]:
                style["wall"] = s["color"]
            elif s["part"] == "floor":
                style["floor"] = s["texture"] or ("tile" if s["head"] == "tile" else style["floor"])
                style["floor_color"] = s["color"] or style["floor_color"]
            elif s["part"] == "window":
                style["window"] = s["color"] or style["window"] or "#9c6b3c"
            elif s["part"] == "ceiling":
                style["ceiling"] = s["color"] or "#f2efe6"
            out.append({"name": _cap(s["name"]), "part": s["part"], "area": area["id"],
                        "provenance": _prov("from_memory", s["name"])})
        return out


def _cap(s):
    return s[:1].upper() + s[1:]


def inject_faults(spec):
    """Break a good draft on purpose: overlap, blocked door, keepsake sealed in a corner."""
    solids = [o for o in spec["objects"] if o["solid"] and o["kind"] in ("furniture", "item") and
              o["area"] == spec["areas"][0]["id"]]
    if len(solids) >= 2:
        solids[1]["pos"] = list(solids[0]["pos"])
    sys = _prov("added_by_system", "draft fault")
    fault = {"kind": "decor", "size": [1, 1], "solid": True, "look": "crate", "color": DEFAULT_COLOR["crate"],
             "card": {"quote": "", "prompt": "A fault added on purpose to test the repair loop."}}
    door = spec["doors"][0]
    spec["objects"].append({**fault, "id": "stacked-crates", "name": "Stacked crates", "area": door["connects"][0],
                            "pos": list(door["pos"]), "provenance": sys})
    kp = next(o for o in spec["objects"] if o["id"] == spec["goal"]["keepsake"])
    area = next(a for a in spec["areas"] if a["id"] == kp["area"])
    cx, cy = area["rect"][0], area["rect"][1]
    kp["pos"] = [cx, cy]
    for i, (dx, dy) in enumerate(((1, 0), (0, 1))):
        spec["objects"].append({**fault, "id": f"crate-{i + 1}", "name": "Crate", "area": area["id"],
                                "pos": [cx + dx, cy + dy], "provenance": dict(sys)})
    return spec
