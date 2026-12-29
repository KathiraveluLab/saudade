"""Rule-based noun extraction from a short memory (no NLP library, no model).

Nouns inside verb clauses ("where we flew kites") are skipped. Words it did not understand go to `unclassified`.
Room surfaces ("blue wall", "tile floor") go to `surfaces`: they style the room instead of becoming objects.
"""
import re

DET = {"the", "a", "an", "my", "our", "her", "his", "their", "your", "some", "this", "these", "those", "its"}
PREP = {"of", "in", "on", "at", "behind", "near", "by", "from", "outside", "inside", "under", "beside",
        "across", "around", "into", "to", "for", "over", "through", "beyond", "along", "down", "up",
        "was", "were", "is", "are", "there", "had", "have", "has", "always", "used", "every", "all", "many"}
CLAUSE = {"i", "we", "you", "they", "he", "she", "it", "who", "that", "which", "where", "when", "while",
          "because", "so", "would", "could", "can", "will", "let"}
KEEP_ING = {"ceiling", "morning", "evening", "building", "painting", "string", "spring", "clothing", "wedding"}
PLACE = {"kitchen", "house", "home", "room", "garden", "lane", "street", "village", "town", "city", "school",
         "temple", "market", "beach", "terrace", "rooftop", "courtyard", "library", "shop", "attic", "porch",
         "playground", "neighbourhood", "neighborhood", "kingdom", "castle", "palace", "forest", "farm",
         "orchard", "hostel", "bakery", "cafe", "park", "field", "treehouse", "hall", "campus", "college",
         "university", "classroom", "canteen", "balcony", "veranda", "office", "station", "apartment",
         "harbour", "harbor", "pier", "dock", "quay", "river", "lake", "pond", "riverbank"}
OUTDOOR = {"garden", "lane", "street", "village", "town", "city", "market", "beach", "terrace", "rooftop", "courtyard",
           "playground", "neighbourhood", "neighborhood", "kingdom", "forest", "farm", "orchard", "park", "field",
           "campus", "balcony", "veranda", "harbour", "harbor", "pier", "dock", "quay", "river", "lake", "pond",
           "riverbank"}
PERSON = {"grandmother", "grandfather", "grandma", "grandpa", "mother", "father", "mom", "dad", "mum", "aunt",
          "uncle", "sister", "brother", "cousin", "friend", "friends", "teacher", "neighbour", "neighbor",
          "shopkeeper", "baker", "cook", "whale", "dragon", "fairy", "mermaid", "turtle", "dolphin", "cat", "dog"}
CREATURE = {"whale", "dragon", "fairy", "mermaid", "turtle", "dolphin", "cat", "dog"}
FURNITURE = {"table", "chair", "stove", "bed", "sofa", "shelf", "bench", "tree", "fountain", "stall", "cart",
             "desk", "cupboard", "swing", "well", "statue", "bridge", "palace", "castle", "counter", "oven",
             "door", "fireplace", "cabinet", "reef", "rock", "boat", "countertop", "bookshelf", "bookshelve",
             "step", "stair", "staircase", "sink", "cylinder", "telescope", "fridge", "wardrobe"}
KEEPSAKE = {"jam", "photo", "letter", "locket", "shell", "pearl", "toy", "book", "kite", "ring", "bracelet",
            "doll", "coin", "candy", "jar", "ball", "marble", "key", "lantern", "map", "pickle"}
ITEM = {"radio", "bicycle", "bike", "camera", "clock", "lamp", "basket", "pot", "kettle", "guitar",
        "cake", "sweet", "bat", "tape", "gramophone", "umbrella", "hammock", "cup", "mug", "container",
        "utensil", "bottle", "bowl", "plate", "glass", "stone", "flower", "plant", "rug", "mat"}
ABSTRACT = {"song", "music", "smell", "memory", "laughter", "love", "joy", "stories", "story", "sound",
            "evening", "morning", "night", "summer", "winter", "monsoon", "rain", "game"}
GENERIC = {"end", "way", "time", "day", "year", "thing", "lot", "bit", "kind", "sort", "part", "side", "place",
           "life", "one", "two", "three", "everyone", "everything", "nothing", "something"}
IMAGINARY = {"mermaid", "underwater", "dragon", "fairy", "wizard", "magic", "magical", "enchanted", "unicorn",
             "spaceship", "mermaids", "fairies", "dragons"}
SEA = {"underwater", "sea", "ocean", "mermaid", "reef", "coral", "whale", "pearl", "pearls", "dolphin"}
SEPWORDS = {"and", "with", "plus", "but", "or"}
MOOD = {"late", "dear", "dearest", "beloved", "sweet"}  # kept in the memory, left out of area names and titles
WHERE = {"in", "at", "near", "from"}  # "in Lisbon": a proper noun after these names the place (used in the title)

# Room surfaces: head word -> which part of the room it styles. "window frame" / "window bars" style the window.
SURFACE = {"floor": "floor", "tile": "floor", "flooring": "floor", "ground": "floor", "wall": "wall",
           "ceiling": "ceiling", "roof": "ceiling", "sky": "ceiling", "window": "window"}
WINDOW_PARTS = {"frame", "bar", "sill", "pane", "grill", "grille", "curtain"}
TEXTURE = {"tile": "tile", "tiled": "tile", "tiles": "tile", "wood": "wood", "wooden": "wood", "plank": "wood",
           "stone": "stone", "marble": "stone", "granite": "stone", "brick": "stone", "grass": "grass",
           "grassy": "grass", "mud": "earth", "earth": "earth", "sand": "sand", "sandy": "sand", "water": "water"}
COLOURS = {"blue": "#3f7fc4", "red": "#c8463c", "green": "#4f9a52", "yellow": "#e8c547", "pink": "#e58fb0",
           "white": "#f2efe6", "gold": "#d8a93a", "golden": "#d8a93a", "brass": "#c9a03f", "orange": "#e3843a",
           "purple": "#8b62b5", "brown": "#8a5a34", "silver": "#c3c8ce", "teal": "#2f9c95", "black": "#3a3a3a",
           "grey": "#8e9196", "gray": "#8e9196", "cream": "#efe2c4"}
MATERIAL = {"wooden": "#9c6b3c", "wood": "#9c6b3c", "metal": "#9aa3ad", "steel": "#aab2ba", "iron": "#6f747a",
            "glass": "#a9d8e6", "ceramic": "#e6d7bd", "clay": "#b5653a", "terracotta": "#b9603a",
            "stone": "#9a948a", "pearl": "#f1ece0", "coral": "#ef8a6d", "bamboo": "#c8b06a", "copper": "#b8733f",
            "jellyfish": "#b9a2f0", "mango": "#f0a830", "oak": "#5b8f3e"}


def stem(word):
    w = word.lower().replace("'s", "")
    if w.endswith("ies") and len(w) > 4:
        return w[:-3] + "y"
    return w[:-1] if w.endswith("s") and not w.endswith(("ss", "us")) and len(w) > 3 else w


def colour_of(words):
    """First colour word wins ("blue wooden table" -> blue), else a material colour, else None."""
    words = [w.lower() for w in words]
    hit = next((w for w in words if w in COLOURS), None) or next((w for w in words if w in MATERIAL), None)
    return (hit, COLOURS.get(hit) or MATERIAL[hit]) if hit else (None, None)


def _verbish(w):
    return (w.endswith("ing") and len(w) > 5 and w not in KEEP_ING) or (w.endswith("ed") and len(w) > 4)


def _adjective(toks, i):
    """Is the -ed/-ing word at toks[i] part of a noun phrase ("brown tiled floor", "metal cooking utensils",
    "pearl stepping stones") rather than a verb ("the radio played old songs", "the radio playing French songs")?
    Yes only if the next word is lowercase and a known concrete noun, or a non-abstract word that ends the phrase."""
    if not _verbish(toks[i].group().lower()) or i + 1 >= len(toks):
        return False
    nxt_raw = toks[i + 1].group()
    nxt = nxt_raw.lower()
    if not nxt[0].isalpha() or nxt_raw[0].isupper() or nxt in SEPWORDS | DET | PREP | CLAUSE:
        return False  # "playing French songs": a proper noun after it means a verb
    if stem(nxt) in PLACE | PERSON | FURNITURE | KEEPSAKE | ITEM | set(SURFACE):
        return True
    ends = i + 2 >= len(toks) or not toks[i + 2].group()[0].isalpha() or toks[i + 2].group().lower() in SEPWORDS
    return ends and stem(nxt) not in ABSTRACT | GENERIC


def extract(memory):
    out = {"places": [], "people": [], "things": [], "surfaces": [], "proper": [], "where": [], "abstract": [],
           "unclassified": []}
    used = set()
    state = {"cur": [], "det": False, "skip": False}

    def flush():
        if state["cur"]:
            _classify(state["cur"], state["det"], out, used)
        state["cur"], state["det"] = [], False

    toks = list(re.finditer(r"[,:;.!?()\u2014]|\b(?:and|with|plus|but|or)\b|[^\W\d_]+(?:'[^\W\d_]+)?", memory, re.I))
    for i, m in enumerate(toks):
        raw, low = m.group(), m.group().lower()
        if not raw[0].isalpha() or low in SEPWORDS:
            flush(); state["skip"] = False
            continue
        base = low[:-2] if low.endswith("'s") else low
        before = memory[:m.start()].rstrip()
        at_start = not before or before[-1] in ".!?"
        if state["skip"]:
            continue
        if base in CLAUSE:
            flush(); state["skip"] = True
        elif base in PREP:
            flush()
        elif base in DET:
            state["det"] = state["det"] or not state["cur"]
        elif state["cur"] and _verbish(base) and not _adjective(toks, i):
            flush()
        elif raw[0].isupper() and not at_start and base not in PERSON | PLACE:
            out["proper"].append(raw); used.add(low)
            if i and toks[i - 1].group().lower() in WHERE:
                out["where"].append(raw)
        else:
            state["cur"].append((raw, base, low.endswith("'s")))
    flush()
    words = {w.lower() for w in re.findall(r"[^\W\d_]{2,}", memory)}
    known = DET | PREP | CLAUSE | SEPWORDS | {w for w in used}
    stems = {stem(u) for u in used}
    out["unclassified"] = sorted(w for w in words - known if stem(w) not in stems)
    return out


def _surface(toks, head):
    if head in WINDOW_PARTS and "window" in toks:
        return "window"
    if head in SURFACE:
        return SURFACE[head]
    return "floor" if head in ("tile", "plank") else None


def _classify(cur, had_det, out, used):
    toks = [b for _, b, _ in cur]
    used.update(toks)
    used.update(r.lower() for r, _, _ in cur)
    head = stem(toks[-1])
    mods = [t for t in toks[:-1] if t in PERSON]
    name = " ".join(r for r, b, poss in cur if not (poss and b in PERSON) or head in PERSON)
    raw = " ".join(r for r, _, _ in cur)
    colour = colour_of(toks)
    part = _surface(toks, head)
    if head in ABSTRACT:
        out["abstract"].append(head)
    elif head in GENERIC:
        pass
    elif part:
        texture = next((TEXTURE[t] for t in toks if t in TEXTURE), None)
        out["surfaces"].append({"head": head, "name": raw.lower(), "part": part, "texture": texture,
                                "colour": colour[0], "color": colour[1]})
    elif head in PLACE:
        shown = [r for r, b, _ in cur if b not in MOOD]
        out["places"].append({"head": head, "name": name, "raw": raw, "shown": " ".join(shown) or raw,
                              "outdoor": head in OUTDOOR})
        out["people"] += [m for m in mods if m not in CREATURE]
        inner = next((j for j, t in enumerate(toks[:-1]) if stem(t) in FURNITURE | ITEM | KEEPSAKE), None)
        if inner is not None:  # "the oak tree courtyard": the tree is a thing in that place too
            words = [r for r, b, _ in cur[:inner + 1] if b not in MOOD and b not in PERSON]
            out["things"].append({"head": stem(toks[inner]), "name": " ".join(words), "color": colour_of(words)[1]})
    elif head in PERSON:
        out["people"].append(head)
    elif head in FURNITURE | KEEPSAKE | ITEM or had_det or len(cur) >= 2:
        out["things"].append({"head": head, "name": name or raw, "color": colour[1]})
        out["people"] += [m for m in mods if m not in CREATURE]
    else:
        out["unclassified"].append(head)


def setting_of(memory, ex):
    words = {w.lower() for w in re.findall(r"[^\W\d_]+", memory)}
    if words & IMAGINARY:
        return "imaginary"
    return "real_place" if ex["proper"] else "personal_place"
