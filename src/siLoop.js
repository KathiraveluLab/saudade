import { SCHEMA_VERSION } from './schema.js';
import { checkPositiveMemory } from './guardrail.js';
import { verifyWorld, findPath, inBounds } from './verifier.js';
function inferAtmosphere(prompt) {
  const lower = prompt.toLowerCase();
  let timeOfDay = 'morning';
  if (/(sunset|golden|dusk|evening|lantern|twilight)/.test(lower)) timeOfDay = 'golden_hour';
  else if (/(night|star|moon|midnight)/.test(lower)) timeOfDay = 'evening';
  else if (/(afternoon|noon|sunny|midday)/.test(lower)) timeOfDay = 'afternoon';
  if (/(bakery|bread|pastry|coffee|cafe|tea)/.test(lower)) {
    return {
      timeOfDay,
      neighborhood: 'Warm Oven Quarter',
      palette: { wall: '#c2410c', roof: '#9a3412', accent: '#f59e0b', ground: '#e7e5e4' },
      landmarks: [
        { id: 'corner-bakery', name: 'Corner Bakery', host: 'Baker Sofia', keepsake: 'Warm Cinnamon Roll' },
        { id: 'roastery-cafe', name: 'Terrace Cafe', host: 'Barista Leo', keepsake: 'Porcelain Espresso Cup' },
        { id: 'tea-kiosk', name: 'Plaza Tea Kiosk', host: 'Host Maya', keepsake: 'Handwritten Recipe Card' },
      ],
    };
  }
  if (/(sea|ocean|beach|harbor|ferry|river|boat|mermaid|water)/.test(lower)) {
    return {
      timeOfDay,
      neighborhood: 'Harbor Promenade',
      palette: { wall: '#0369a1', roof: '#075985', accent: '#38bdf8', ground: '#e2e8f0' },
      landmarks: [
        { id: 'seaside-cafe', name: 'Seaside Cafe', host: 'Captain Nina', keepsake: 'Painted Sea Glass' },
        { id: 'lighthouse-books', name: 'Harbor Bookshop', host: 'Keeper Tomas', keepsake: 'Tide Chart Postcard' },
        { id: 'boat-atelier', name: 'Pier Atelier', host: 'Artist Clara', keepsake: 'Wooden Ferry Token' },
      ],
    };
  }
  if (/(park|garden|tree|forest|flower|mountain|hill)/.test(lower)) {
    return {
      timeOfDay,
      neighborhood: 'Sunlit Parkside',
      palette: { wall: '#15803d', roof: '#166534', accent: '#84cc16', ground: '#e5e7eb' },
      landmarks: [
        { id: 'garden-pavilion', name: 'Garden Pavilion', host: 'Botanist Hana', keepsake: 'Pressed Maple Leaf' },
        { id: 'sketch-studio', name: 'Sketchbook Studio', host: 'Painter Eli', keepsake: 'Charcoal Viewpoint Sketch' },
        { id: 'greenhouse-tea', name: 'Glasshouse Cafe', host: 'Host Priya', keepsake: 'Wildflower Seed Packet' },
      ],
    };
  }
  return {
    timeOfDay,
    neighborhood: 'Memory Lane',
    palette: { wall: '#1d4ed8', roof: '#1e3a8a', accent: '#60a5fa', ground: '#e2e8f0' },
    landmarks: [
      { id: 'neighborhood-cafe', name: 'Neighborhood Cafe', host: 'Host Elena', keepsake: 'Stamped Coffee Ticket' },
      { id: 'postcard-shop', name: 'Postcard Gallery', host: 'Curator Sam', keepsake: 'Vintage Street Postcard' },
      { id: 'music-corner', name: 'Acoustic Record Shop', host: 'Musician Rui', keepsake: 'Warm Vinyl Sleeve' },
    ],
  };
}
function buildOfflineDraft(prompt, { injectDemoFaults = true } = {}) {
  const theme = inferAtmosphere(prompt);
  const [l0, l1, l2] = theme.landmarks;
  return {
    schemaVersion: SCHEMA_VERSION,
    title: `Saudade: ${theme.neighborhood}`,
    neighborhood: theme.neighborhood,
    memoryPrompt: prompt,
    timeOfDay: theme.timeOfDay,
    palette: theme.palette,
    grid: { width: 16, height: 12 },
    spawn: { x: 1, y: 10 },
    venues: [
      {
        id: l0.id,
        name: l0.name,
        x: 2,
        y: 2,
        w: 4,
        h: 3,
        doorExit: { x: 4, y: 5 },
        memory: `Returning to ${l0.name} brings back "${prompt}".`,
        interior: {
          width: 8,
          height: 6,
          entrance: { x: 3, y: 5 },
          host: { x: 3, y: 1, name: l0.host },
          keepsake: { x: 6, y: 1, label: l0.keepsake },
          obstacles: [{ x: 1, y: 2 }, { x: 5, y: 3 }],
          hostGreeting: `Welcome to ${l0.name}. Take a moment and pick up the ${l0.keepsake}.`,
        },
      },
      {
        id: l1.id,
        name: l1.name,
        // Intentional realistic spatial defect when injectDemoFaults is enabled: overlaps l0 and blocks l0's doorExit (4,5)
        x: injectDemoFaults ? 3 : 7,
        y: injectDemoFaults ? 4 : 2,
        w: 4,
        h: 3,
        doorExit: injectDemoFaults ? { x: 5, y: 7 } : { x: 9, y: 5 },
        memory: `A calm pause by ${l1.name} in ${theme.neighborhood}.`,
        interior: {
          width: 8,
          height: 6,
          entrance: { x: 4, y: 5 },
          host: { x: 4, y: 1, name: l1.host },
          keepsake: { x: 1, y: 1, label: l1.keepsake },
          obstacles: [{ x: 2, y: 3 }],
          hostGreeting: `Good to see you at ${l1.name}.`,
        },
      },
      {
        id: l2.id,
        name: l2.name,
        x: 11,
        y: 6,
        w: 4,
        h: 3,
        doorExit: { x: 13, y: 9 },
        memory: `Evening breeze outside ${l2.name}.`,
        interior: {
          width: 8,
          height: 6,
          entrance: { x: 3, y: 5 },
          host: { x: 3, y: 1, name: l2.host },
          keepsake: { x: 6, y: 1, label: l2.keepsake },
          // Intentional interior defect when injectDemoFaults is enabled: solid wall across y=3 seals off host & keepsake
          obstacles: injectDemoFaults
            ? [0, 1, 2, 3, 4, 5, 6, 7].map((x) => ({ x, y: 3 }))
            : [{ x: 1, y: 3 }, { x: 5, y: 3 }],
          hostGreeting: `Glad you visited ${l2.name}.`,
        },
      },
    ],
  };
}
function findSafeVenueSlot(worldSpec, targetVenue) {
  const { grid, spawn, venues } = worldSpec;
  const reserved = new Set([`${spawn.x},${spawn.y}`]);
  for (const v of venues) {
    if (v.id === targetVenue.id) continue;
    for (let gx = v.x; gx < v.x + v.w; gx++) {
      for (let gy = v.y; gy < v.y + v.h; gy++) {
        reserved.add(`${gx},${gy}`);
      }
    }
    if (v.doorExit) {
      reserved.add(`${v.doorExit.x},${v.doorExit.y}`);
    }
  }
  for (let y = 1; y <= grid.height - targetVenue.h - 2; y++) {
    for (let x = 1; x <= grid.width - targetVenue.w - 1; x++) {
      let fits = true;
      for (let gx = x; gx < x + targetVenue.w && fits; gx++) {
        for (let gy = y; gy < y + targetVenue.h && fits; gy++) {
          if (reserved.has(`${gx},${gy}`)) fits = false;
        }
      }
      if (!fits) continue;
      const candidateDoor = { x: x + Math.floor(targetVenue.w / 2), y: y + targetVenue.h };
      if (!inBounds(candidateDoor.x, candidateDoor.y, grid.width, grid.height)) continue;
      if (reserved.has(`${candidateDoor.x},${candidateDoor.y}`)) continue;
      // Verify reachability from spawn with this placement
      const blocked = new Set();
      for (const v of venues) {
        if (v.id === targetVenue.id) continue;
        for (let gx = v.x; gx < v.x + v.w; gx++) {
          for (let gy = v.y; gy < v.y + v.h; gy++) blocked.add(`${gx},${gy}`);
        }
      }
      for (let gx = x; gx < x + targetVenue.w; gx++) {
        for (let gy = y; gy < y + targetVenue.h; gy++) blocked.add(`${gx},${gy}`);
      }
      if (findPath(grid.width, grid.height, blocked, spawn, candidateDoor)) {
        return { x, y, doorExit: candidateDoor };
      }
    }
  }
  return null;
}
export function repairWorldFromDiagnostics(worldSpec, diagnostics) {
  const repaired = structuredClone(worldSpec);
  const repairedActions = [];
  const spatialCodes = new Set([
    'VENUE_OVERLAP',
    'VENUE_OUT_OF_BOUNDS',
    'DOOR_BLOCKED',
    'DOOR_OUT_OF_BOUNDS',
    'DOOR_DETACHED',
    'UNREACHABLE_DOOR',
    'ANTI_TRAP_ENCLOSED',
  ]);
  // 1. Repair blocked or out-of-bounds spawn first
  if (diagnostics.some((d) => d.code === 'SPAWN_BLOCKED' || d.code === 'SPAWN_OUT_OF_BOUNDS')) {
    const blocked = new Set();
    for (const v of repaired.venues || []) {
      for (let gx = v.x; gx < v.x + v.w; gx++) {
        for (let gy = v.y; gy < v.y + v.h; gy++) blocked.add(`${gx},${gy}`);
      }
    }
    outer: for (let y = repaired.grid.height - 1; y >= 0; y--) {
      for (let x = 0; x < repaired.grid.width; x++) {
        if (!blocked.has(`${x},${y}`)) {
          repaired.spawn = { x, y };
          repairedActions.push(`Relocated spawn to clear sidewalk tile (${x},${y}).`);
          break outer;
        }
      }
    }
  }
  // 2. Relocate venues flagged with spatial/doorway failures
  const flaggedSpatialIds = new Set(
    diagnostics.filter((d) => spatialCodes.has(d.code) && d.venueId).map((d) => d.venueId),
  );
  for (const venueId of flaggedSpatialIds) {
    const venue = repaired.venues.find((v) => v.id === venueId);
    if (!venue) continue;
    const slot = findSafeVenueSlot(repaired, venue);
    if (slot) {
      venue.x = slot.x;
      venue.y = slot.y;
      venue.doorExit = slot.doorExit;
      repairedActions.push(
        `Relocated "${venue.id}" to (${slot.x},${slot.y}) with verified doorExit (${slot.doorExit.x},${slot.doorExit.y}).`,
      );
    }
  }
  // 3. Clear interior obstructions when host or keepsake is unreachable
  const flaggedInteriorIds = new Set(
    diagnostics
      .filter((d) => (d.code === 'INTERIOR_HOST_UNREACHABLE' || d.code === 'INTERIOR_KEEPSAKE_UNREACHABLE') && d.venueId)
      .map((d) => d.venueId),
  );
  for (const venueId of flaggedInteriorIds) {
    const venue = repaired.venues.find((v) => v.id === venueId);
    if (!venue?.interior) continue;
    const intr = venue.interior;
    // Open a clean central corridor by removing middle-column obstacles
    const centerX = intr.entrance.x;
    intr.obstacles = (intr.obstacles || []).filter((o) => Math.abs(o.x - centerX) > 1);
    repairedActions.push(`Cleared interior walkway obstruction inside "${venue.id}".`);
  }
  // 4. Sanitize unsafe or non-compliant text fields
  for (const diag of diagnostics) {
    if (diag.code !== 'TEXT_UNSAFE' && diag.code !== 'COMPLIANCE_EMOJI') continue;
    if (!diag.venueId) {
      if (diag.field === 'title') repaired.title = 'Saudade: Peaceful Memory Lane';
      if (diag.field === 'neighborhood') repaired.neighborhood = 'Peaceful Memory Lane';
    } else {
      const venue = repaired.venues.find((v) => v.id === diag.venueId);
      if (!venue) continue;
      if (diag.field === 'name') venue.name = 'Quiet Corner Cafe';
      if (diag.field === 'memory') venue.memory = 'A peaceful moment remembered warmly.';
      if (diag.field === 'hostGreeting' && venue.interior) venue.interior.hostGreeting = 'Welcome in. Enjoy a calm visit.';
      if (diag.field === 'keepsakeLabel' && venue.interior?.keepsake) venue.interior.keepsake.label = 'Warm Postcard';
    }
    repairedActions.push(`Sanitized text field "${diag.venueId ? `${diag.venueId}.${diag.field}` : diag.field}".`);
  }
  return { world: repaired, repairedActions };
}
async function generateWithLlm(provider, memoryPrompt, previousWorld, previousDiagnostics) {
  const systemInstruction = `You are the Saudade SI World Generator. Output ONLY valid JSON matching schemaVersion "${SCHEMA_VERSION}".
Required structure:
{
  "schemaVersion": "${SCHEMA_VERSION}",
  "title": "string (no emojis, uplifting)",
  "neighborhood": "string",
  "memoryPrompt": "string",
  "timeOfDay": "morning | afternoon | golden_hour | evening",
  "palette": { "wall": "#hex", "roof": "#hex", "accent": "#hex", "ground": "#hex" },
  "grid": { "width": 16, "height": 12 },
  "spawn": { "x": 1, "y": 10 },
  "venues": [
    {
      "id": "slug",
      "name": "string",
      "x": 2, "y": 2, "w": 4, "h": 3,
      "doorExit": { "x": 4, "y": 5 },
      "memory": "short warm note",
      "interior": {
        "width": 8, "height": 6,
        "entrance": { "x": 3, "y": 5 },
        "host": { "x": 3, "y": 1, "name": "Host Name" },
        "keepsake": { "x": 6, "y": 1, "label": "Keepsake Name" },
        "obstacles": [{ "x": 1, "y": 2 }],
        "hostGreeting": "short warm greeting"
      }
    }
  ]
}
Include 2 to 3 non-overlapping venues with reachable doorways and interiors. No emojis.`;
  const userMessage =
    previousDiagnostics.length === 0
      ? `Generate a cozy neighborhood world for this memory: "${memoryPrompt}"`
      : `Repair this world JSON to fix ALL verification diagnostics.\nDiagnostics:\n${JSON.stringify(previousDiagnostics, null, 2)}\nPrevious JSON:\n${JSON.stringify(previousWorld)}`;
  if (provider === 'gemini' && (process.env.GEMINI_API_KEY || "").trim()) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent((process.env.GEMINI_API_KEY || "").trim())}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `${systemInstruction}\n\n${userMessage}` }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) { const detail = await res.text(); throw new Error(`Gemini API HTTP ${res.status}: ${detail.slice(0, 180)}`); }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    return JSON.parse(text);
  }
  if (provider === 'groq' && (process.env.GROQ_API_KEY || "").trim()) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${(process.env.GROQ_API_KEY || "").trim()}`,
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userMessage },
        ],
      }),
    });
    if (!res.ok) { const detail = await res.text(); throw new Error(`Groq API HTTP ${res.status}: ${detail.slice(0, 180)}`); }
    const data = await res.json();
    return JSON.parse(data.choices?.[0]?.message?.content || '{}');
  }
  return null;
}
export async function runSiLoop(
  memoryPrompt,
  { maxAttempts = 4, provider = 'auto', injectDemoFaults = true, allowFallback = true, customGenerator = null } = {},
) {
  const auditTrail = [];
  // Gate 0: Positive-memory input guardrail
  const inputGuard = checkPositiveMemory(memoryPrompt);
  if (!inputGuard.safe) {
    return {
      status: 'blocked',
      provider: 'guardrail',
      redirectPrompt: inputGuard.redirectPrompt,
      violations: inputGuard.violations,
      world: null,
      playtestReport: null,
      auditTrail,
    };
  }
  let resolvedProvider = provider;
  if (provider === 'auto') {
    if ((process.env.GEMINI_API_KEY || "").trim()) resolvedProvider = 'gemini';
    else if ((process.env.GROQ_API_KEY || "").trim()) resolvedProvider = 'groq';
    else resolvedProvider = 'offline-solver';
  }
  let candidate = null;
  let lastDiagnostics = [];
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let repairNotes = [];
    if (customGenerator) {
      candidate = await customGenerator(attempt, candidate, lastDiagnostics);
    } else if (resolvedProvider === 'gemini' || resolvedProvider === 'groq') {
      try {
        candidate = await generateWithLlm(resolvedProvider, memoryPrompt, candidate, lastDiagnostics);
      } catch (err) {
        repairNotes.push(`Live provider error (${err.message}); falling back to offline solver.`);
        resolvedProvider = 'offline-solver';
        candidate = candidate
          ? repairWorldFromDiagnostics(candidate, lastDiagnostics).world
          : buildOfflineDraft(memoryPrompt, { injectDemoFaults });
      }
    } else {
      if (attempt === 1) {
        candidate = buildOfflineDraft(memoryPrompt, { injectDemoFaults });
      } else {
        const repaired = repairWorldFromDiagnostics(candidate, lastDiagnostics);
        candidate = repaired.world;
        repairNotes = repaired.repairedActions;
      }
    }
    const verification = verifyWorld(candidate);
    auditTrail.push({
      attempt,
      valid: verification.valid,
      repairNotes,
      diagnostics: verification.diagnostics,
      playtestReport: verification.playtestReport,
    });
    if (verification.valid) {
      return {
        status: 'verified',
        provider: resolvedProvider,
        attemptsUsed: attempt,
        world: candidate,
        playtestReport: verification.playtestReport,
        auditTrail,
      };
    }
    lastDiagnostics = verification.diagnostics;
  }
  return {
    status: 'failed',
    provider: resolvedProvider,
    attemptsUsed: maxAttempts,
    world: null,
    playtestReport: auditTrail[auditTrail.length - 1]?.playtestReport || null,
    auditTrail,
  };
}