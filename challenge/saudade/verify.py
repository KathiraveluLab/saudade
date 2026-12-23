"""Deterministic sensors. verify(spec) returns diagnostics and never raises on a malformed spec.

Each diagnostic: {"sensor", "code", "severity", "ids", "cells", "message"}. The repairer only sees these.
"""
import re

from . import guardrail
from .extract import stem
from .spec import REQUIRED, area_cells, bfs, floor_cells, footprint, neighbours, obj_by_id, solid_cells, solve, walkable


def _d(sensor, code, message, ids=(), cells=(), severity="error"):
    return {"sensor": sensor, "code": code, "severity": severity, "ids": list(ids),
            "cells": sorted(cells), "message": message}


def verify(spec):
    missing = [k for k in REQUIRED if k not in spec]
    if missing or not spec.get("goal", {}).get("keepsake") or not spec.get("goal", {}).get("host"):
        return [_d("schema", "schema", f"missing keys or goal ids: {missing or 'goal'}")]
    try:
        out = layout(spec) + collision(spec) + playability(spec) + safety(spec) + provenance(spec)
    except (KeyError, TypeError, ValueError) as e:  # malformed model output
        return [_d("schema", "schema", f"malformed spec: {e!r}")]
    return out


def errors(diags):
    return [d for d in diags if d["severity"] == "error"]


def layout(spec):
    out, W, H = [], spec["grid"]["w"], spec["grid"]["h"]
    inside = lambda cells: all(0 <= x < W and 0 <= y < H for x, y in cells)
    areas = spec["areas"]
    for a in areas:
        if not inside(area_cells(a)):
            out.append(_d("layout", "area_out_of_bounds", f"area {a['id']} leaves the grid", [a["id"]]))
    for i, a in enumerate(areas):
        for b in areas[i + 1:]:
            both = area_cells(a) & area_cells(b)
            if both:
                out.append(_d("layout", "area_overlap", f"areas {a['id']} and {b['id']} overlap", [a["id"], b["id"]], both))
    floor = floor_cells(spec)
    solids = [o for o in spec["objects"] if o.get("solid") or o["kind"] == "keepsake"]
    for o in spec["objects"]:
        fp = footprint(o)
        if not inside(fp):
            out.append(_d("layout", "out_of_bounds", f"{o['id']} leaves the grid", [o["id"]], fp))
        elif not fp <= floor:
            out.append(_d("layout", "outside_area", f"{o['id']} is not fully on floor", [o["id"]], fp - floor))
    for i, a in enumerate(solids):
        for b in solids[i + 1:]:
            both = footprint(a) & footprint(b)
            if both:
                out.append(_d("layout", "overlap", f"{a['id']} overlaps {b['id']}", [a["id"], b["id"]], both))
    return out


def collision(spec):
    out, walk, solid = [], walkable(spec), solid_cells(spec)
    spawn = tuple(spec["spawn"])
    if spawn not in walk:
        out.append(_d("collision", "spawn_blocked", "spawn is not on a walkable cell", cells=[spawn]))
    for d in spec["doors"]:
        pos = tuple(d["pos"])
        touching = {a["id"] for a in spec["areas"] if any(n in area_cells(a) for n in neighbours(pos))}
        if len(touching) < 2:
            out.append(_d("collision", "door_misplaced", f"{d['id']} does not touch two areas", [d["id"]], [pos]))
        if pos in solid:
            blockers = [o["id"] for o in spec["objects"] if o.get("solid") and pos in footprint(o)]
            out.append(_d("collision", "door_blocked", f"{d['id']} is covered by {blockers}", blockers + [d["id"]], [pos]))
    kp = obj_by_id(spec, spec["goal"]["keepsake"])
    if kp and footprint(kp) & solid:
        out.append(_d("collision", "target_blocked", "keepsake sits inside a solid object", [kp["id"]], footprint(kp) & solid))
    return out


def playability(spec):
    out, walk = [], walkable(spec)
    reach = bfs(walk, tuple(spec["spawn"]))
    if not reach:
        return out  # spawn_blocked already reported
    kp, host = obj_by_id(spec, spec["goal"]["keepsake"]), obj_by_id(spec, spec["goal"]["host"])
    if kp is None or host is None:
        return [_d("playability", "missing_goal", "keepsake or host id not found in objects")]
    if tuple(kp["pos"]) not in reach:
        out.append(_d("playability", "unreachable", "keepsake cannot be reached from spawn", [kp["id"]], footprint(kp)))
    ring = {n for c in footprint(host) for n in neighbours(c)}
    if not ring & set(reach):
        out.append(_d("playability", "unreachable", "host cannot be reached from spawn", [host["id"]], footprint(host) | ring))
    for d in spec["doors"]:
        if tuple(d["pos"]) in walk and tuple(d["pos"]) not in reach:
            out.append(_d("playability", "door_unreachable", f"{d['id']} cannot be reached", [d["id"]], [d["pos"]]))
    if not out and solve(spec) is None:
        out.append(_d("playability", "not_finishable", "no key sequence wins the game"))
    pocket = walk - set(reach)
    if pocket:
        out.append(_d("anti_trap", "sealed_pocket", f"{len(pocket)} walkable cells are sealed off", cells=pocket))
    return out


def _texts(spec):
    yield "title", spec.get("title", "")
    for a in spec["areas"]:
        yield a["id"], a.get("name", "")
    for o in spec["objects"]:
        yield o["id"], o.get("name", "")
        yield o["id"], " ".join(o.get("card", {}).values())
    for key in ("hint_line", "win_line"):
        yield key, spec.get(key, "")


def safety(spec):
    out = []
    for ident, text in _texts(spec):
        res = guardrail.check(text)
        if res["verdict"] == "redirect":
            out.append(_d("safety", "unsafe_text", f"{ident}: {[f['term'] for f in res['flags']]}", [ident]))
        elif res["verdict"] == "review":
            out.append(_d("safety", "review_text", f"{ident} needs a human look", [ident], severity="warning"))
    return out


def provenance(spec):
    """A from_memory claim must be traceable to words in the memory text."""
    words = {stem(w) for w in re.findall(r"[^\W\d_]+", spec["memory"])}
    out = []
    for o in spec["objects"] + spec["areas"]:
        src = o["provenance"]
        if src["origin"] == "from_memory" and not ({stem(w) for w in re.findall(r"[^\W\d_]+", str(src["source"]))} & words):
            out.append(_d("provenance", "false_provenance", f"{o['id']} claims the memory but its source is not in it", [o["id"]]))
    return out
