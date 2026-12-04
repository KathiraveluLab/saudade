// World spec: a grid with rectangular places. Each place has a door at a
// cell next to its footprint (stored relative to the place, so the door
// moves with it). `locked: true` means the participant put it there.

export const key = (x, y) => `${x},${y}`;

export const doorOf = (p) => ({ x: p.x + p.door.dx, y: p.y + p.door.dy });

function cells(p) {
  const out = [];
  for (let x = p.x; x < p.x + p.w; x++) for (let y = p.y; y < p.y + p.h; y++) out.push(key(x, y));
  return out;
}

const inGrid = (world, x, y) => x >= 0 && y >= 0 && x < world.width && y < world.height;

// Door must touch one side of the footprint (no corners, not inside it).
function doorAttached({ w, h, door: { dx, dy } }) {
  return (dx >= 0 && dx < w && (dy === -1 || dy === h)) || (dy >= 0 && dy < h && (dx === -1 || dx === w));
}

// Walking distance (4-neighbour BFS) from `start` to every reachable cell.
export function distancesFrom(world, start, blocked) {
  const dist = new Map([[key(start.x, start.y), 0]]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const { x, y } = queue[i];
    const d = dist.get(key(x, y));
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const k = key(nx, ny);
      if (!inGrid(world, nx, ny) || blocked.has(k) || dist.has(k)) continue;
      dist.set(k, d + 1);
      queue.push({ x: nx, y: ny });
    }
  }
  return dist;
}

// Returns a list of issues: { code, ids, msg }. Empty list = playable.
export function verify(world) {
  const issues = [];
  const add = (code, ids, msg) => issues.push({ code, ids, msg });
  const byId = new Map(world.places.map((p) => [p.id, p]));

  const owner = new Map();
  const reported = new Set();
  for (const p of world.places) {
    if (!inGrid(world, p.x, p.y) || !inGrid(world, p.x + p.w - 1, p.y + p.h - 1)) {
      add('OUT_OF_BOUNDS', [p.id], `${p.name} is partly off the map.`);
    }
    for (const c of cells(p)) {
      const other = owner.get(c);
      const pair = other && [other.id, p.id].sort().join('|');
      if (other && !reported.has(pair)) {
        reported.add(pair);
        add('OVERLAP', [other.id, p.id], `${other.name} and ${p.name} are on top of each other.`);
      }
      owner.set(c, p);
    }
  }

  const blocked = new Set(owner.keys());
  const doorOk = new Set();
  for (const p of world.places) {
    const d = doorOf(p);
    if (!doorAttached(p)) add('DOOR_DETACHED', [p.id], `${p.name}'s door is not on its wall.`);
    else if (!inGrid(world, d.x, d.y) || blocked.has(key(d.x, d.y))) {
      add('DOOR_BLOCKED', [p.id, ...(owner.has(key(d.x, d.y)) ? [owner.get(key(d.x, d.y)).id] : [])], `${p.name}'s door is blocked.`);
    } else doorOk.add(p.id);
  }

  const { spawn } = world;
  if (!inGrid(world, spawn.x, spawn.y) || blocked.has(key(spawn.x, spawn.y))) {
    const on = owner.get(key(spawn.x, spawn.y));
    add('SPAWN_BLOCKED', on ? [on.id] : [], 'The starting spot is blocked.');
    return issues; // nothing is reachable from a blocked start
  }

  const fromSpawn = distancesFrom(world, spawn, blocked);
  for (const p of world.places) {
    const d = doorOf(p);
    if (doorOk.has(p.id) && !fromSpawn.has(key(d.x, d.y))) add('UNREACHABLE', [p.id], `You can't walk to ${p.name}.`);
  }

  for (const c of world.constraints || []) {
    const a = byId.get(c.a);
    const b = byId.get(c.b);
    if (!a || !b) throw new Error(`unknown place in constraint: ${c.a}, ${c.b}`);
    if (c.type !== 'near') throw new Error(`unknown constraint type: ${c.type}`);
    if (!doorOk.has(a.id) || !doorOk.has(b.id)) continue; // already reported above
    const da = doorOf(a);
    const db = doorOf(b);
    const steps = distancesFrom(world, da, blocked).get(key(db.x, db.y));
    if (steps === undefined || steps > c.maxSteps) {
      const gap = steps === undefined ? 'cannot reach each other' : `are ${steps} steps apart`;
      add('TOO_FAR', [a.id, b.id], `"${c.said || `${a.name} near ${b.name}`}": ${a.name} and ${b.name} ${gap}, wanted at most ${c.maxSteps}.`);
    }
  }
  return issues;
}
