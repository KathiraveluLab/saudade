import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('index.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script);

function launch(value, fixture = '') {
  const handlers = {};
  let frame, now = 0, rectangles = 0;
  const context = {
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() { rectangles++; }, fillText() {}
  };
  const elements = { layout: {value}, status: {}, reset: {}, verify: {},
    world: { width: 720, height: 400, getContext: () => context } };
  for (const [id,element] of Object.entries(elements)) {
    element.addEventListener = (event, listener) => { handlers[id+event] = listener; };
  }
  runInNewContext(script + '\n' + fixture, {
    document: { getElementById: id => elements[id] },
    requestAnimationFrame: callback => { frame = callback; }
  });
  frame(now);
  assert.ok(rectangles > 100, 'The first-person frame draws wall strips');
  const key = name => handlers.worldkeydown({ key:name, preventDefault() {} });
  return {
    key,
    hold(name, frames, frameMs = 32) {
      key(name);
      for (let i=0;i<frames;i++) frame(now += frameMs);
      handlers.worldkeyup({key:name});
    },
    verify: () => handlers.verifyclick(),
    status: () => elements.status.textContent
  };
}

function enterBookshop(game) {
  game.hold('w',14);
  assert.match(game.status(), /near Bookshop/);
  game.key('e');
}

function leave(game) {
  game.hold('d',37);
  game.key('e');
}

test('continuous controls return each venue to the correct entrance', () => {
  const game = launch('valid');
  enterBookshop(game);
  assert.equal(game.status(),'Bookshop');
  leave(game);
  assert.match(game.status(), /near Bookshop/);
  game.hold('a',87);
  assert.match(game.status(), /near Café/);
  game.key('e');
  assert.equal(game.status(),'Café');
  leave(game);
  assert.match(game.status(), /near Café/);
  game.verify();
  assert.match(game.status(), /^Verified/);
});

test('a blocked spawn fails verification and entry', () => {
  const game = launch('blocked');
  game.verify();
  assert.match(game.status(), /indoor spawn blocked/);
  enterBookshop(game);
  assert.match(game.status(), /indoor spawn blocked/);
  assert.match(game.status(), /E to enter Bookshop/);
  game.hold('s',3);
  assert.match(game.status(), /^Courtyard/);
});

test('a passage narrower than the player blocks reachability and movement', () => {
  const game = launch('narrow');
  game.verify();
  assert.equal(game.status(), 'Bookshop: no route found from the indoor spawn to the exit');
  enterBookshop(game);
  game.hold('w',50);
  game.key('e');
  assert.equal(game.status(), 'Bookshop');
});

test('a passage wider than the player remains reachable and traversable', () => {
  const game = launch('wide');
  game.verify();
  assert.match(game.status(), /^Verified/);
  enterBookshop(game);
  game.hold('w',50);
  game.key('e');
  assert.match(game.status(), /Courtyard near Bookshop/);
});

test('an interior partition blocks both verification and actual movement to the exit', () => {
  const game = launch('sealed');
  game.verify();
  assert.match(game.status(), /no route found from the indoor spawn to the exit/);
  enterBookshop(game);
  leave(game);
  assert.equal(game.status(),'Bookshop');
});

test('wrong return is detected even though the other entrance is walkable', () => {
  const game = launch('crossed');
  game.verify();
  assert.match(game.status(), /wrong entrance/);
  enterBookshop(game);
  leave(game);
  assert.match(game.status(), /near Café/);
});

test('an off-center 0.39-unit passage fits the 0.38-unit player', () => {
  const game = launch('valid', `
    const center = 4.04, gap = 0.39;
    const left = center - gap / 2, right = center + gap / 2;
    Object.assign(venues.bookshop, {
      spawn: [4, 5.5], exit: [center, 1.5],
      walls: [[0, 3.25, 'shelf', left, 0.5], [right, 3.25, 'shelf', 8-right, 0.5]]
    });
  `);
  game.verify();
  assert.match(game.status(), /^Verified/);
  enterBookshop(game);
  game.hold('d', 1, 16);
  game.hold('w', 50);
  game.key('e');
  assert.match(game.status(), /Courtyard near Bookshop/);
});

test('a walkable entrance can be isolated from the courtyard spawn', () => {
  const game = launch('valid', `
    for (let y = 1; y < courtyard.height; y++) courtyard.walls.push([6, y, 'stone']);
  `);
  game.verify();
  assert.match(game.status(), /^Café: no route found from the courtyard spawn to the entrance/);
});
