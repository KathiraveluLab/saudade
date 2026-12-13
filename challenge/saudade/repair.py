"""Repairer: diagnostics in, a modified copy of the spec out. Deterministic, no model needed.

Each round fixes one family, most basic first (layout, then collision, then reachability). Area-level
layout faults are detected but not repaired here, so they escalate to a person.
"""
import copy

from .spec import area_cells, footprint, neighbours, obj_by_id, solid_cells

FAMILIES = (("overlap", "outside_area", "out_of_bounds"),
            ("door_blocked", "spawn_blocked", "target_blocked"),
            ("unreachable", "sealed_pocket", "door_unreachable"))


def repair(spec, diags):
    spec = copy.deepcopy(spec)
    codes = {d["code"] for d in diags}
    family = next((f for f in FAMILIES if codes & set(f)), ())
    for d in diags:
        if d["code"] in family:
            _fix(spec, d)
        elif d["code"] == "unsafe_text":
            for ident in d["ids"]:
                _neutralise(spec, ident)
        elif d["code"] == "false_provenance":
            for ident in d["ids"]:
                el = obj_by_id(spec, ident) or next(a for a in spec["areas"] if a["id"] == ident)
                el["provenance"] = {"origin": "added_by_system", "source": "relabelled: not found in memory", "status": "pending"}
    return spec


def _fix(spec, d):
    code, ids = d["code"], d["ids"]
    if code in ("overlap",):
        _relocate(spec, ids[-1])  # move the later one
    elif code in ("outside_area", "out_of_bounds", "target_blocked"):
        _relocate(spec, ids[0])
    elif code == "door_blocked":
        for oid in ids:
            if obj_by_id(spec, oid):
                _clear(spec, oid)
    elif code == "spawn_blocked":
        spec["spawn"] = list(min(_free_cells(spec, spec["areas"][0]["id"], (1, 1), halo=False)))
    elif code in ("unreachable", "sealed_pocket", "door_unreachable"):
        cells = set(map(tuple, d["cells"]))
        near = cells | {n for c in cells for n in neighbours(c)}
        goal_ids = set(spec["goal"].values())
        for o in list(spec["objects"]):
            if o.get("solid") and o["id"] not in goal_ids and footprint(o) & near and \
                    not (code == "sealed_pocket" and footprint(o) <= cells):
                _clear(spec, o["id"], forbid=frozenset(near))


def _free_cells(spec, area_id, size, halo=True, avoid_id=None, forbid=frozenset()):
    """Top-left cells in the area where an object of this size fits without touching others."""
    area = next(a for a in spec["areas"] if a["id"] == area_id)
    cells = area_cells(area)
    others = [o for o in spec["objects"] if o["id"] != avoid_id and (o.get("solid") or o["kind"] == "keepsake")]
    taken = set().union(*[footprint(o) for o in others]) if others else set()
    solid = solid_cells(spec, skip=(avoid_id,))
    doors = {tuple(d["pos"]) for d in spec["doors"]}
    keep_clear = doors | {n for dpos in doors for n in neighbours(dpos)} | {tuple(spec["spawn"])}
    out = []
    for (x, y) in cells:
        fp = {(x + i, y + j) for i in range(size[0]) for j in range(size[1])}
        if not fp <= cells or fp & taken or fp & keep_clear or fp & forbid:
            continue
        if halo and any(n in solid for c in fp for n in neighbours(c)):
            continue
        out.append((x, y))
    return out


def _clear(spec, oid, forbid=frozenset()):
    """Get a blocker out of the way: delete it if the system added it, else move it."""
    o = obj_by_id(spec, oid)
    if o["provenance"]["origin"] == "added_by_system" and o["kind"] == "decor":
        spec["objects"].remove(o)
        spec.setdefault("dropped", []).append({"name": o["name"], "stem": o["name"], "reason": "system addition removed by repair"})
    else:
        _relocate(spec, oid, forbid)


def _relocate(spec, oid, forbid=frozenset()):
    o = obj_by_id(spec, oid)
    if o is None:
        return
    for halo in (True, False):
        free = _free_cells(spec, o["area"], o.get("size", [1, 1]), halo, avoid_id=oid, forbid=forbid)
        if free:
            ox, oy = o["pos"]
            o["pos"] = list(min(free, key=lambda c: (abs(c[0] - ox) + abs(c[1] - oy), c[1], c[0])))
            return
    if oid not in spec["goal"].values():  # nowhere to go: drop it, and say so
        spec["objects"].remove(o)
        spec.setdefault("dropped", []).append({"name": o["name"], "stem": o["name"], "reason": "no free space after repair"})


def _neutralise(spec, ident):
    o = obj_by_id(spec, ident)
    if o:
        o["name"] = "Keepsake" if o["kind"] == "keepsake" else "Object"
        o["card"] = {"quote": "", "prompt": "This text was replaced by the safety check."}
        o["provenance"] = {"origin": "added_by_system", "source": "text replaced by safety repair", "status": "pending"}
    elif ident == "title":
        spec["title"] = "A happy place"
    elif ident in ("hint_line", "win_line"):
        spec[ident] = "Thank you for helping."
    else:
        a = next((a for a in spec["areas"] if a["id"] == ident), None)
        if a:
            a["name"] = "Area"
