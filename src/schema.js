export const SCHEMA_VERSION = 'saudade.world.v1';
export function validateWorldSchema(worldSpec) {
  const diagnostics = [];
  if (!worldSpec || typeof worldSpec !== 'object') {
    return [{ code: 'SCHEMA_INVALID', message: 'World specification must be a JSON object.' }];
  }
  if (worldSpec.schemaVersion !== SCHEMA_VERSION) {
    diagnostics.push({
      code: 'SCHEMA_VERSION_MISMATCH',
      message: `Expected schemaVersion "${SCHEMA_VERSION}", got "${worldSpec.schemaVersion || 'missing'}".`,
    });
  }
  if (!worldSpec.title || !worldSpec.neighborhood) {
    diagnostics.push({
      code: 'SCHEMA_METADATA_MISSING',
      message: 'World must include non-empty title and neighborhood fields.',
    });
  }
  const { grid, spawn, venues } = worldSpec;
  if (
    !grid ||
    !Number.isInteger(grid.width) ||
    !Number.isInteger(grid.height) ||
    grid.width < 10 ||
    grid.height < 8 ||
    grid.width > 32 ||
    grid.height > 24
  ) {
    diagnostics.push({
      code: 'GRID_INVALID',
      message: 'Grid dimensions must be integers between 10x8 and 32x24.',
    });
  }
  if (!spawn || !Number.isInteger(spawn.x) || !Number.isInteger(spawn.y)) {
    diagnostics.push({
      code: 'SPAWN_MISSING',
      message: 'World must define integer player spawn coordinates.',
    });
  }
  if (!Array.isArray(venues) || venues.length === 0) {
    diagnostics.push({
      code: 'VENUES_MISSING',
      message: 'World must define at least one enterable venue.',
    });
    return diagnostics;
  }
  const ids = new Set();
  for (const venue of venues) {
    if (!venue.id || !venue.name) {
      diagnostics.push({ code: 'VENUE_FIELDS_MISSING', message: 'Each venue requires id and name.' });
      continue;
    }
    if (ids.has(venue.id)) {
      diagnostics.push({
        code: 'VENUE_DUPLICATE_ID',
        venueId: venue.id,
        message: `Duplicate venue id "${venue.id}".`,
      });
    }
    ids.add(venue.id);
    const nums = [venue.x, venue.y, venue.w, venue.h];
    if (nums.some((n) => !Number.isInteger(n)) || venue.w < 2 || venue.h < 2) {
      diagnostics.push({
        code: 'VENUE_GEOMETRY_INVALID',
        venueId: venue.id,
        message: `Venue "${venue.id}" requires integer x, y, w (>=2), h (>=2).`,
      });
    }
    if (!venue.doorExit || !Number.isInteger(venue.doorExit.x) || !Number.isInteger(venue.doorExit.y)) {
      diagnostics.push({
        code: 'DOOR_MISSING',
        venueId: venue.id,
        message: `Venue "${venue.id}" requires integer doorExit coordinates.`,
      });
    }
    const intr = venue.interior;
    if (
      !intr ||
      !Number.isInteger(intr.width) ||
      !Number.isInteger(intr.height) ||
      !intr.entrance ||
      !intr.host ||
      !intr.keepsake
    ) {
      diagnostics.push({
        code: 'INTERIOR_SCHEMA_MISSING',
        venueId: venue.id,
        message: `Venue "${venue.id}" interior requires width, height, entrance, host, and keepsake.`,
      });
    }
  }
  return diagnostics;
}