# PixelReplay — 16×16 Pixel Art Studio with Time-Lapse Replay

A browser-based **16×16 DOM-grid pixel art studio** built with pure Vanilla HTML5, CSS3, and ES6+ JavaScript (no HTML5 `<canvas>` for editing, no external frameworks).

## Screenshots

> Note: The screenshots below are generated UI previews bundled in `screenshots/` for repository documentation.

### Studio Overview
# Studio Overview<img width="1200" height="760" alt="studio-overview" src="https://github.com/user-attachments/assets/13d5e91d-ab85-4b24-aa07-13864e25f81a" />


### Time-Lapse Replay Mode (2x)
# Time-Lapse Replay Mode<img width="1200" height="760" alt="replay-mode" src="https://github.com/user-attachments/assets/f846d183-d25d-4488-953f-87709afe1487" />


### Flood Fill / Bucket Preview
# Flood Fill Preview<img width="1200" height="760" alt="color-bucket-export" src="https://github.com/user-attachments/assets/d90a4b6e-06e0-4b58-bdea-8b020e331917" />


## Features

- **Event-Delegated 16×16 CSS Grid**: `pointerdown` and `pointermove` are attached only to `#grid`; `pointerup` and `pointercancel` are attached to `window` so releasing outside the grid always commits cleanly.
- **Tools & Color**: Brush (`B`), Eraser (`E`), Paint Bucket flood fill (`G`), custom `<input type="color">`, 12-swatch palette, grid-line toggle, and 512×512 PNG export.
- **Branching Undo / Redo Stack**: Groups continuous drag strokes and flood fills into single actions; shortcuts `Ctrl+Z` / `Ctrl+Y` (and `Cmd+Shift+Z`).
- **Time-Lapse Replay**: Replays recorded actions chronologically at `1x`, `2x`, or `4x` speed while disabling edits during playback.
- **Persistence**: Automatically saves `{ board, undoStack, redoStack }` to `localStorage`.

## Architecture & README Questions

### Question 01
> When I drag across 5 cells in one go, what exact data are you pushing to `undoStack`? And if my mouse moves over the same cell twice during that drag, how do you make sure you don't overwrite its original color?

In `app.js`, dragging starts an `activeStroke` object containing `changes: new Map()`. Each entry is `{ index, prevColor, nextColor }`. When `commitStroke()` finishes, it pushes:

```js
{
  type: "stroke",
  changes: [
    { index: 18, prevColor: null, nextColor: "#38bdf8" },
    { index: 19, prevColor: null, nextColor: "#38bdf8" },
    { index: 20, prevColor: null, nextColor: "#38bdf8" },
    { index: 21, prevColor: null, nextColor: "#38bdf8" },
    { index: 22, prevColor: null, nextColor: "#38bdf8" }
  ]
}
```

In `stageCellEdit(index, nextColor)`, if `activeStroke.changes.has(index)` is already true, it **preserves** the original `prevColor` and only updates `nextColor`.

### Question 02
> For the replay feature, are you reading from `undoStack` or a separate log? Show me what happens in your code if I change the speed or hit Clear Board while a replay is running.

`startReplay()` snapshots `undoStack` (so replay reads from the chronological undo history rather than a separate duplicated log).

- **Changing speed (`setReplaySpeed`)**: Updates `replayState.speed`, clears the pending `setTimeout`, and reschedules the next step using `getStepDelayMs(speed)` (`Math.max(12, Math.round(90 / speed))`).
- **Hitting Clear Board (`clearBoard`)**: Calls `cancelReplay("Cleared (replay stopped)")`, which clears `replayState.timerId`, increments `replayState.token` to invalidate any queued callback, resets `board`, `undoStack`, and `redoStack`, updates `localStorage`, and re-enables controls.

## Author
**Advik Pandey**
