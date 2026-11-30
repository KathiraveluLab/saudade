import { validateWorldSchema } from './schema.js';
import { checkWorldTextSafety } from './guardrail.js';
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
export function inBounds(x, y, width, height) {
  return x >= 0 && y >= 0 && x < width && y < height;
}
export function findPath(width, height, blockedSet, start, target) {
  if (!inBounds(start.x, start.y, width, height) || !inBounds(target.x, target.y, width, height)) {
    return null;
  }
  const startKey = `${start.x},${start.y}`;
  const targetKey = `${target.x},${target.y}`;
  if (blockedSet.has(startKey) || blockedSet.has(targetKey)) return null;
  const queue = [start];
  const parent = new Map([[startKey, null]]);
  while (queue.length > 0) {
    const cur = queue.shift();
    const curKey = `${cur.x},${cur.y}`;
    if (curKey === targetKey) {
      const path = [];
      let step = cur;
      while (step) {
        path.push(step);
        step = parent.get(`${step.x},${step.y}`);
      }
      return path.reverse();
    }
    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      const nKey = `${nx},${ny}`;
      if (inBounds(nx, ny, width, height) && !blockedSet.has(nKey) && !parent.has(nKey)) {
        parent.set(nKey, cur);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return null;
}
function isAdjacentToVenue(tile, venue) {
  const horiz = tile.x >= venue.x && tile.x < venue.x + venue.w && (tile.y === venue.y - 1 || tile.y === venue.y + venue.h);
  const vert = tile.y >= venue.y && tile.y < venue.y + venue.h && (tile.x === venue.x - 1 || tile.x === venue.x + venue.w);
  return horiz || vert;
}
function countFreeNeighbors(tile, width, height, blockedSet) {
  let count = 0;
  for (const [dx, dy] of DIRS) {
    const nx = tile.x + dx;
    const ny = tile.y + dy;
    if (inBounds(nx, ny, width, height) && !blockedSet.has(`${nx},${ny}`)) {
      count++;
    }
  }
  return count;
}
export function verifyWorld(worldSpec) {
  const diagnostics = validateWorldSchema(worldSpec);
  const fatalCodes = new Set(['SCHEMA_INVALID', 'GRID_INVALID', 'SPAWN_MISSING', 'VENUES_MISSING']);
  if (diagnostics.some((d) => fatalCodes.has(d.code))) {
    return {
      valid: false,
      diagnostics,
      playtestReport: { passed: false, venuesVisited: 0, totalVenues: 0, totalSteps: 0, antiTrapPassed: false },
    };
  }
  const { grid, spawn, venues } = worldSpec;
  const occupied = new Map();
  for (const venue of venues) {
    if (venue.x < 0 || venue.y < 0 || venue.x + venue.w > grid.width || venue.y + venue.h > grid.height) {
      diagnostics.push({
        code: 'VENUE_OUT_OF_BOUNDS',
        venueId: venue.id,
        message: `Venue "${venue.id}" (${venue.x},${venue.y} ${venue.w}x${venue.h}) exceeds ${grid.width}x${grid.height} grid.`,
      });
      continue;
    }
    let overlappedWith = null;
    for (let gx = venue.x; gx < venue.x + venue.w; gx++) {
      for (let gy = venue.y; gy < venue.y + venue.h; gy++) {
        const key = `${gx},${gy}`;
        if (occupied.has(key)) {
          overlappedWith = occupied.get(key);
        } else {
          occupied.set(key, venue.id);
        }
      }
    }
    if (overlappedWith) {
      diagnostics.push({
        code: 'VENUE_OVERLAP',
        venueId: venue.id,
        message: `Venue "${venue.id}" overlaps with "${overlappedWith}".`,
      });
    }
  }
  if (!inBounds(spawn.x, spawn.y, grid.width, grid.height)) {
    diagnostics.push({
      code: 'SPAWN_OUT_OF_BOUNDS',
      message: `Spawn (${spawn.x},${spawn.y}) is outside the grid.`,
    });
  } else if (occupied.has(`${spawn.x},${spawn.y}`)) {
    diagnostics.push({
      code: 'SPAWN_BLOCKED',
      message: `Spawn (${spawn.x},${spawn.y}) is blocked by "${occupied.get(`${spawn.x},${spawn.y}`)}".`,
    });
  }
  const blockedTiles = new Set(occupied.keys());
  let botPos = { ...spawn };
  let totalSteps = 0;
  let venuesVisited = 0;
  let antiTrapPassed = true;
  for (const venue of venues) {
    const door = venue.doorExit;
    let doorReachable = false;
    if (!door || !inBounds(door.x, door.y, grid.width, grid.height)) {
      diagnostics.push({
        code: 'DOOR_OUT_OF_BOUNDS',
        venueId: venue.id,
        message: `Venue "${venue.id}" doorExit is outside the grid.`,
      });
      antiTrapPassed = false;
    } else {
      if (!isAdjacentToVenue(door, venue)) {
        diagnostics.push({
          code: 'DOOR_DETACHED',
          venueId: venue.id,
          message: `Venue "${venue.id}" doorExit (${door.x},${door.y}) is not adjacent to its footprint.`,
        });
      }
      if (blockedTiles.has(`${door.x},${door.y}`)) {
        diagnostics.push({
          code: 'DOOR_BLOCKED',
          venueId: venue.id,
          message: `Anti-trap failure: venue "${venue.id}" doorExit (${door.x},${door.y}) is blocked by "${occupied.get(`${door.x},${door.y}`)}".`,
        });
        antiTrapPassed = false;
      } else if (countFreeNeighbors(door, grid.width, grid.height, blockedTiles) === 0) {
        diagnostics.push({
          code: 'ANTI_TRAP_ENCLOSED',
          venueId: venue.id,
          message: `Anti-trap failure: venue "${venue.id}" doorExit (${door.x},${door.y}) has no free adjacent sidewalk tile.`,
        });
        antiTrapPassed = false;
      } else {
        const walkPath = findPath(grid.width, grid.height, blockedTiles, botPos, door);
        if (!walkPath) {
          diagnostics.push({
            code: 'UNREACHABLE_DOOR',
            venueId: venue.id,
            message: `Playtest bot cannot reach venue "${venue.id}" doorExit (${door.x},${door.y}) from (${botPos.x},${botPos.y}).`,
          });
        } else {
          totalSteps += walkPath.length - 1;
          botPos = { ...door };
          doorReachable = true;
        }
      }
    }
    // Always inspect interior layout so interior defects are surfaced in the same verification pass
    const intr = venue.interior;
    if (intr) {
      const intrBlocked = new Set((intr.obstacles || []).map((o) => `${o.x},${o.y}`));
      const toHost = findPath(intr.width, intr.height, intrBlocked, intr.entrance, intr.host);
      if (!toHost) {
        diagnostics.push({
          code: 'INTERIOR_HOST_UNREACHABLE',
          venueId: venue.id,
          message: `Playtest bot cannot reach host inside "${venue.id}" interior.`,
        });
      } else if (doorReachable) {
        totalSteps += toHost.length - 1;
      }
      const toKeepsake = findPath(intr.width, intr.height, intrBlocked, intr.entrance, intr.keepsake);
      if (!toKeepsake) {
        diagnostics.push({
          code: 'INTERIOR_KEEPSAKE_UNREACHABLE',
          venueId: venue.id,
          message: `Playtest bot cannot reach keepsake inside "${venue.id}" interior.`,
        });
      } else if (doorReachable) {
        totalSteps += toKeepsake.length - 1;
      }
      if (doorReachable && toHost && toKeepsake) {
        venuesVisited++;
      }
    }
  }
  diagnostics.push(...checkWorldTextSafety(worldSpec));
  const valid = diagnostics.length === 0;
  return {
    valid,
    diagnostics,
    playtestReport: {
      passed: valid && venuesVisited === venues.length && antiTrapPassed,
      venuesVisited,
      totalVenues: venues.length,
      totalSteps,
      antiTrapPassed,
    },
  };
}