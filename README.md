# Midnight Maze

A mobile-first Pac-Man style maze game built with plain HTML, CSS, Canvas 2D, and Web Audio. It has no build step, packages, or external assets.

## Play

Open `index.html` in a modern browser, or serve the workspace root as a static site. The game opens in READY; tap the maze or press Space or a direction to start.

- Swipe anywhere on the maze to steer, or tap the large direction pad below it.
- On desktop, use the arrow keys or WASD.
- Tap **Pause** or press Space to pause and resume. Space also starts a new run after Game Over.
- Tap **Sound** to mute or enable the generated arcade bleeps.

Collect every dot to clear the maze. Power pellets let you eat ghosts; the ghost score doubles with each ghost in a chain. Pick up the bonus fruit near the ghost house. You start with three lives, and your high score is saved in this browser.

## Controls

The touch controls use Pointer Events and the page disables scrolling and pinch zoom while playing. The game canvas scales with the screen and renders at device pixel ratio for crisp maze lines.

## Check

Run `node --check game/main.js` and `node game/logic.test.cjs`. The dependency-free logic checks cover movement at multiple speeds and update rates, walls, turns, tunnels, pellet reachability, READY, ghost releases and return paths, fruit timing, and the debug hook.
