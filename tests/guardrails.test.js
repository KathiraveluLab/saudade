import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rulesFor, checkPlaces } from '../src/guardrails.js';

const rules = JSON.parse(readFileSync(new URL('../rules/guardrails.json', import.meta.url)));
const world = (names, region) => ({ region, places: names.map((name, i) => ({ id: `p${i}`, name })) });

test('a bar is only flagged for the moderator by default, never banned', () => {
  const found = checkPlaces(world(['Ginjinha bar in Rossio', 'Bakery']), rules);
  assert.deepEqual(found, [{ id: 'p0', name: 'Ginjinha bar in Rossio', term: 'bar', level: 'gray' }]);
});

test('the same bar is banned in a region whose rules ban it', () => {
  const found = checkPlaces(world(['Corner bar'], 'dry-community'), rules);
  assert.equal(found[0].level, 'banned');
});

test('whole words only, plural allowed, case ignored', () => {
  assert.deepEqual(checkPlaces(world(['Barber shop', 'Embargo office']), rules), []);
  assert.equal(checkPlaces(world(['Two BARS on the corner']), rules)[0].term, 'bar');
});

test('banned wins over gray when a region lists a term in both', () => {
  const r = rulesFor({ default: { gray: ['bar'], banned: [] }, regions: { x: { gray: ['bar'], banned: ['bar'] } } }, 'x');
  assert.deepEqual(r, { gray: [], banned: ['bar'] });
});

test('an unknown region falls back to the default rules', () => {
  assert.deepEqual(rulesFor(rules, 'nowhere'), rulesFor(rules, undefined));
});
