import { verify } from './world.js';

// Verify -> repair loop with the participant in it.
// Rule: repair may only move places the participant has NOT locked.
// If the only way out is to move a locked place, stop and ask them.

const involved = (issues) => new Set(issues.flatMap((i) => i.ids));
const touches = (issues, id) => issues.some((i) => i.ids.includes(id));

// Nearest spot (Manhattan from where it is now) that clears this place's
// issues without adding new ones. Nearest keeps the layout the person saw.
function bestSpot(world, p, current) {
  const home = { x: p.x, y: p.y };
  const spots = [];
  for (let x = 0; x <= world.width - p.w; x++) for (let y = 0; y <= world.height - p.h; y++) spots.push({ x, y });
  spots.sort((s, t) => Math.abs(s.x - home.x) + Math.abs(s.y - home.y) - (Math.abs(t.x - home.x) + Math.abs(t.y - home.y)));

  let fallback = null;
  for (const s of spots) {
    if (s.x === home.x && s.y === home.y) continue;
    Object.assign(p, s);
    const issues = verify(world);
    if (issues.length < current && !touches(issues, p.id)) {
      Object.assign(p, home);
      return s;
    }
    if (!fallback && issues.length < current) fallback = s;
  }
  Object.assign(p, home);
  return fallback;
}

export function repair(world, maxRounds = 10) {
  const w = structuredClone(world);
  let issues = verify(w);
  for (let round = 0; round < maxRounds && issues.length; round++) {
    const ids = involved(issues);
    const movable = w.places.filter((p) => !p.locked && ids.has(p.id));
    let improved = false;
    for (const p of movable) {
      const spot = bestSpot(w, p, issues.length);
      if (!spot) continue;
      Object.assign(p, spot);
      issues = verify(w);
      improved = true;
      if (!issues.length) break;
    }
    if (!improved) break;
  }

  if (!issues.length) {
    const before = new Map(world.places.map((p) => [p.id, p]));
    const moved = w.places
      .filter((p) => before.get(p.id).x !== p.x || before.get(p.id).y !== p.y)
      .map((p) => ({ id: p.id, name: p.name, from: { x: before.get(p.id).x, y: before.get(p.id).y }, to: { x: p.x, y: p.y } }));
    return { ok: true, world: w, moved };
  }

  // Report against the world the person is looking at, not a half-repaired one.
  const shown = verify(world);
  const locked = new Set(world.places.filter((p) => p.locked).map((p) => p.id));
  return {
    ok: false,
    world,
    issues: shown,
    needsYou: [...involved(shown)].filter((id) => locked.has(id)),
    ask: shown.map((i) => i.msg),
  };
}

// One human checkpoint: apply the participant's edit, lock what they
// touched, then repair around it. On failure the last good world is kept.
export function applyEdit(world, edit) {
  const next = structuredClone(world);
  const has = (id) => next.places.some((p) => p.id === id);
  if (edit.type === 'move') {
    const p = next.places.find((q) => q.id === edit.id);
    if (!p) throw new Error(`unknown place: ${edit.id}`);
    Object.assign(p, { x: edit.x, y: edit.y, locked: true });
  } else if (edit.type === 'near') {
    if (!has(edit.a) || !has(edit.b)) throw new Error(`unknown place: ${edit.a}, ${edit.b}`);
    if (!Number.isInteger(edit.maxSteps) || edit.maxSteps < 1) throw new Error(`maxSteps must be a whole number of at least 1, got ${edit.maxSteps}`);
    next.constraints = [...(next.constraints || []), { type: 'near', a: edit.a, b: edit.b, maxSteps: edit.maxSteps, said: edit.said }];
  } else {
    throw new Error(`unknown edit: ${edit.type}`);
  }
  const r = repair(next);
  return r.ok ? r : { ...r, world };
}
