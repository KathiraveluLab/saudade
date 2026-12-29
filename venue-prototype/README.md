# Saudade venue round trip

A small first-person demo with a courtyard, bookshop, and café. It checks whether a player can reach each entrance, enter at a clear spawn, reach the indoor exit, and return to the right place.

## Try it

Open `index.html` and click the game view. Use **W/S** to walk, **A/D** to sidestep, **←/→** to turn, and **E** near a door or exit. Right after entering a venue in the valid layout, the exit is to your right.

Select a layout and click **Verify layout**. The demo keeps the broken layouts available so you can try them yourself.

| Layout | What to look for |
| --- | --- |
| Valid round trips | Both doors lead to their own rooms and return points. |
| Blocked indoor spawn | The player stays outside. |
| Passage too narrow | A 0.30-unit gap blocks the 0.38-unit player. |
| Passage fits player | The player can cross the 0.50-unit gap and exit. |
| Unreachable indoor exit | The spawn is clear, but a partition cuts off the exit. |
| Wrong outdoor return | Leaving the bookshop takes the player to the café entrance. |

## Run the tests

```sh
node --test venue.test.mjs
```

Movement and route checks use the same wall-clearance calculation. The verifier samples positions based on wall geometry, including inside narrow gaps. A failed search means it found no route among those positions. The tests run the game's input handlers in a simulated DOM. Open the page to inspect the rendering.

The scene-switch approach follows [Memories](https://github.com/KathiraveluLab/memories). The layouts are hand-authored fixtures for [Saudade Discussion #4](https://github.com/KathiraveluLab/saudade/discussions/4#discussioncomment-20807746).

