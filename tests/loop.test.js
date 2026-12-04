import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verify } from '../src/world.js';
import { repair, applyEdit } from '../src/loop.js';

const village = () => JSON.parse(readFileSync(new URL('../examples/grandmas-village.json', import.meta.url)));
const place = (w, id) => w.places.find((p) => p.id === id);
const codes = (issues) => issues.map((i) => i.code).sort();

test('the example village verifies clean', () => {
  assert.deepEqual(verify(village()), []);
});

test('verify reports overlap, blocked door, walled-in place and a broken "near" fact', () => {
  const w = village();
  place(w, 'school').x = 8; // school now covers part of the well
  assert.ok(codes(verify(w)).includes('OVERLAP'));

  const far = village();
  place(far, 'bakery').x = 12;
  place(far, 'bakery').y = 9; // walk from grandma's door is now longer than 8 steps
  assert.deepEqual(codes(verify(far)), ['TOO_FAR']);

  const boxed = village();
  // a wall of places around the well's door
  boxed.places.push({ id: 'wall', name: 'Wall', x: 5, y: 5, w: 6, h: 1, door: { dx: 0, dy: -1 } });
  boxed.places.push({ id: 'wall2', name: 'Wall 2', x: 5, y: 6, w: 1, h: 4, door: { dx: -1, dy: 0 } });
  boxed.places.push({ id: 'wall3', name: 'Wall 3', x: 9, y: 6, w: 1, h: 4, door: { dx: 1, dy: 0 } });
  boxed.places.push({ id: 'wall4', name: 'Wall 4', x: 6, y: 9, w: 3, h: 1, door: { dx: 0, dy: 1 } });
  assert.ok(codes(verify(boxed)).includes('UNREACHABLE'));

  const doorway = village();
  Object.assign(place(doorway, 'well'), { x: 3, y: 5 }); // sits on grandma's doorstep
  assert.ok(codes(verify(doorway)).includes('DOOR_BLOCKED'));

  const detached = village();
  place(detached, 'well').door = { dx: 5, dy: 5 };
  assert.deepEqual(codes(verify(detached)), ['DOOR_DETACHED']);
});

test('participant moves the well onto the bakery: the well stays, the bakery moves', () => {
  const r = applyEdit(village(), { type: 'move', id: 'well', x: 7, y: 2 });
  assert.equal(r.ok, true);
  assert.deepEqual(verify(r.world), []);
  assert.deepEqual({ x: place(r.world, 'well').x, y: place(r.world, 'well').y }, { x: 7, y: 2 });
  assert.equal(place(r.world, 'well').locked, true);
  assert.deepEqual(r.moved.map((m) => m.id), ['bakery']);
});

test('a new "near" fact pulls the unlocked place, never the locked one', () => {
  const r = applyEdit(village(), { type: 'near', a: 'grandma-house', b: 'well', maxSteps: 3, said: 'the well was right outside her door' });
  assert.equal(r.ok, true);
  assert.deepEqual(verify(r.world), []);
  assert.deepEqual(r.moved.map((m) => m.id), ['well']);
  assert.deepEqual({ x: place(r.world, 'grandma-house').x, y: place(r.world, 'grandma-house').y }, { x: 2, y: 2 });
});

test('a fact no single move can satisfy is asked, and the shown world is untouched', () => {
  // No spot for the 4x3 school puts its door within 4 steps of grandma's door.
  const before = village();
  const r = applyEdit(before, { type: 'near', a: 'grandma-house', b: 'school', maxSteps: 4, said: 'school was right behind her house' });
  assert.equal(r.ok, false);
  assert.deepEqual(r.world, before);
  assert.deepEqual(r.needsYou, ['grandma-house']);
  assert.match(r.ask[0], /school was right behind her house/);
});

test('two locked facts that clash: no repair, ask the person, keep the last good world', () => {
  const before = village();
  const r = applyEdit(before, { type: 'move', id: 'bakery', x: 2, y: 3 }); // onto grandma's house, both locked now
  assert.equal(r.ok, false);
  assert.deepEqual(r.world, before);
  assert.deepEqual(r.needsYou.sort(), ['bakery', 'grandma-house']);
  assert.match(r.ask[0], /Bakery.*Grandma's house|Grandma's house.*Bakery/);
});

test('a "near" fact between two locked places that are too far apart is asked, not forced', () => {
  const w = village();
  place(w, 'school').locked = true;
  const r = applyEdit(w, { type: 'near', a: 'grandma-house', b: 'school', maxSteps: 3, said: 'the school was next door' });
  assert.equal(r.ok, false);
  assert.match(r.ask.join(' '), /the school was next door/);
});

test('a chain of edits never moves anything the participant placed', () => {
  let w = village();
  const edits = [
    { type: 'move', id: 'school', x: 6, y: 6 },
    { type: 'move', id: 'well', x: 12, y: 2 },
    { type: 'near', a: 'school', b: 'bakery', maxSteps: 6, said: 'bakery on the way to school' },
  ];
  const pinned = new Map([['grandma-house', { x: 2, y: 2 }]]);
  for (const e of edits) {
    const r = applyEdit(w, e);
    assert.equal(r.ok, true, JSON.stringify(r.ask));
    w = r.world;
    if (e.type === 'move') pinned.set(e.id, { x: e.x, y: e.y });
    for (const [id, pos] of pinned) assert.deepEqual({ x: place(w, id).x, y: place(w, id).y }, pos, id);
    assert.deepEqual(verify(w), []);
  }
});

test('repair on its own is a no-op for a valid world', () => {
  const r = repair(village());
  assert.equal(r.ok, true);
  assert.deepEqual(r.moved, []);
});

test('bad edits fail loudly', () => {
  assert.throws(() => applyEdit(village(), { type: 'move', id: 'nope', x: 1, y: 1 }), /unknown place/);
  assert.throws(() => applyEdit(village(), { type: 'teleport' }), /unknown edit/);
  assert.throws(() => applyEdit(village(), { type: 'near', a: 'bakery', b: 'nope', maxSteps: 3 }), /unknown place/);
  assert.throws(() => applyEdit(village(), { type: 'near', a: 'bakery', b: 'well', maxSteps: NaN }), /maxSteps/);
});
