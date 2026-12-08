# saudade
A game down the memory lane

## Code challenge prototype: the participant stays in the loop

A world is JSON: a grid, places with doors, a starting spot, and "near" facts the participant said ("I ran to the bakery for warm bread"). See `examples/grandmas-village.json`.

The participant can do two things:

- Put a place where they remember it. That place is locked.
- Say two places were close, within some number of steps.

After every edit the loop verifies the world and repairs it. Repair has one rule: it only moves places the participant has not locked. It tries the nearest free spot first, so the map changes as little as possible. If the only fix would move something the participant placed, it does not guess. It keeps the last good world and asks them, using their own words.

Checks (`src/world.js`):

- places off the map or on top of each other
- doors not on a wall, or blocked
- starting spot blocked
- every door reachable on foot from the start (BFS)
- every "near" fact holds as walking distance between doors

Guardrail (`src/guardrails.js`, rules in `rules/guardrails.json`):

- a "gray" term (bar, casino, ...) flags the place and reports it to the moderator. Nothing is removed.
- a "banned" term stops export.
- rules depend on the world's `region`. A bar is gray by default, but banned in a region whose file says alcohol sale is banned there. Each workshop edits its own file.
- matching is whole words, so "Barber shop" is not flagged.

## Run

Node 20 or newer, no dependencies.

    npm test
    npm start

Then open http://localhost:3000. Pick a place and click the map to put it there, or add something you remember. Try putting the bakery on grandma's house to see it ask instead of overriding you.

## Not done yet

- No LLM. Free text from the workshop should turn into these same `move` and `near` edits, so the verifier stays the judge.
- Repair moves one place at a time, so it can miss fixes that need two places to move together. It reports those as questions instead.
- No playable export yet. The preview only shows the layout and does not show guardrail flags yet.
- The guardrail only reads place names, not the memory text.
