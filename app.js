const GRID_SIZE = 16;
const CELL_COUNT = GRID_SIZE * GRID_SIZE;
const STORAGE_KEY = "pixelreplay_state_v1";
const EMPTY_COLOR = null;

const PALETTE = [
  "#0f172a", "#f8fafc", "#ef4444", "#f97316", "#eab308", "#22c55e",
  "#14b8a6", "#38bdf8", "#3b82f6", "#8b5cf6", "#ec4899", "#a16207"
];

const gridEl = document.getElementById("grid");
const paletteEl = document.getElementById("palette");
const colorPickerEl = document.getElementById("colorPicker");
const undoBtn = document.getElementById("undoBtn");
const redoBtn = document.getElementById("redoBtn");
const undoCountEl = document.getElementById("undoCount");
const redoCountEl = document.getElementById("redoCount");
const replayBtn = document.getElementById("replayBtn");
const stopReplayBtn = document.getElementById("stopReplayBtn");
const replayProgressEl = document.getElementById("replayProgress");
const replayLabelEl = document.getElementById("replayLabel");
const statusTextEl = document.getElementById("statusText");
const toggleGridBtn = document.getElementById("toggleGridBtn");
const clearBtn = document.getElementById("clearBtn");
const exportBtn = document.getElementById("exportBtn");

let board = Array(CELL_COUNT).fill(EMPTY_COLOR);
let currentTool = "brush";
let currentColor = "#38bdf8";

// Branching Undo / Redo stacks (also serves as the chronological replay log)
let undoStack = [];
let redoStack = [];

// Pointer drag state with per-stroke deduplication
let activeStroke = null; // { changes: Map<number, { index, prevColor, nextColor }> }

// Replay state
const replayState = {
  active: false,
  speed: 1,
  timerId: null,
  token: 0,
  stepIndex: 0,
  steps: []
};

function initGrid() {
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < CELL_COUNT; i++) {
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.dataset.index = String(i);
    cell.setAttribute("role", "gridcell");
    fragment.appendChild(cell);
  }
  gridEl.innerHTML = "";
  gridEl.appendChild(fragment);
}

function initPalette() {
  paletteEl.innerHTML = "";
  PALETTE.forEach((hex) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "swatch" + (hex === currentColor ? " active" : "");
    btn.style.backgroundColor = hex;
    btn.dataset.color = hex;
    btn.setAttribute("aria-label", `Select color ${hex}`);
    btn.addEventListener("click", () => setColor(hex));
    paletteEl.appendChild(btn);
  });
}

function setColor(hex) {
  currentColor = hex.toLowerCase();
  colorPickerEl.value = currentColor;
  document.querySelectorAll(".swatch").forEach((el) => {
    el.classList.toggle("active", el.dataset.color === currentColor);
  });
  if (currentTool === "eraser") setTool("brush");
}

function setTool(tool) {
  currentTool = tool;
  document.querySelectorAll(".tool-btn[data-tool]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tool === tool);
  });
}

function getEffectiveColor() {
  return currentTool === "eraser" ? EMPTY_COLOR : currentColor;
}

function renderBoard() {
  const cells = gridEl.children;
  for (let i = 0; i < CELL_COUNT; i++) {
    cells[i].style.backgroundColor = board[i] || "transparent";
  }
}

function updateUI() {
  undoBtn.disabled = undoStack.length === 0 || replayState.active;
  redoBtn.disabled = redoStack.length === 0 || replayState.active;
  undoCountEl.textContent = String(undoStack.length);
  redoCountEl.textContent = String(redoStack.length);
  replayBtn.disabled = undoStack.length === 0 || replayState.active;
  stopReplayBtn.disabled = !replayState.active;
  clearBtn.disabled = replayState.active;
  exportBtn.disabled = replayState.active;

  document.querySelectorAll(".tool-btn[data-tool], #palette .swatch, #colorPicker").forEach((el) => {
    el.disabled = replayState.active;
  });

  if (!replayState.active) {
    statusTextEl.textContent = "Ready";
  }
}

function recordAction(action) {
  undoStack.push(action);
  redoStack = []; // Clear redo branch on new edit
  saveState();
  updateUI();
}

function applyAction(action, direction) {
  const isUndo = direction === "undo";
  for (const change of action.changes) {
    const color = isUndo ? change.prevColor : change.nextColor;
    board[change.index] = color;
    gridEl.children[change.index].style.backgroundColor = color || "transparent";
  }
}

function undo() {
  if (replayState.active || undoStack.length === 0) return null;
  const action = undoStack.pop();
  applyAction(action, "undo");
  redoStack.push(action);
  saveState();
  updateUI();
  return action;
}

function redo() {
  if (replayState.active || redoStack.length === 0) return null;
  const action = redoStack.pop();
  applyAction(action, "redo");
  undoStack.push(action);
  saveState();
  updateUI();
  return action;
}

function getCellIndexFromTarget(target) {
  const cell = target && target.closest ? target.closest(".cell") : null;
  if (!cell || !gridEl.contains(cell)) return -1;
  return Number(cell.dataset.index);
}

function stageCellEdit(index, nextColor) {
  if (index < 0 || index >= CELL_COUNT || !activeStroke) return;
  const prevColor = board[index];
  if (prevColor === nextColor) return;

  if (!activeStroke.changes.has(index)) {
    activeStroke.changes.set(index, { index, prevColor, nextColor });
  } else {
    // Keep the original prevColor from the start of the stroke; update nextColor
    activeStroke.changes.get(index).nextColor = nextColor;
  }

  board[index] = nextColor;
  gridEl.children[index].style.backgroundColor = nextColor || "transparent";
}

function floodFill(startIndex, replacementColor) {
  const targetColor = board[startIndex];
  if (targetColor === replacementColor) return;

  const queue = [startIndex];
  const visited = new Set([startIndex]);
  const changes = [];

  while (queue.length > 0) {
    const idx = queue.shift();
    if (board[idx] !== targetColor) continue;

    changes.push({ index: idx, prevColor: targetColor, nextColor: replacementColor });
    board[idx] = replacementColor;
    gridEl.children[idx].style.backgroundColor = replacementColor || "transparent";

    const row = Math.floor(idx / GRID_SIZE);
    const col = idx % GRID_SIZE;
    const neighbors = [];
    if (row > 0) neighbors.push(idx - GRID_SIZE);
    if (row < GRID_SIZE - 1) neighbors.push(idx + GRID_SIZE);
    if (col > 0) neighbors.push(idx - 1);
    if (col < GRID_SIZE - 1) neighbors.push(idx + 1);

    for (const n of neighbors) {
      if (!visited.has(n) && board[n] === targetColor) {
        visited.add(n);
        queue.push(n);
      }
    }
  }

  if (changes.length > 0) {
    recordAction({ type: "bucket", changes });
  }
}

function commitStroke() {
  if (!activeStroke) return;
  const changes = Array.from(activeStroke.changes.values());
  activeStroke = null;
  if (changes.length > 0) {
    recordAction({ type: "stroke", changes });
  }
}

// Event delegation on parent grid container
gridEl.addEventListener("pointerdown", (e) => {
  if (replayState.active || e.button !== 0) return;
  const index = getCellIndexFromTarget(e.target);
  if (index === -1) return;

  e.preventDefault();
  const nextColor = getEffectiveColor();

  if (currentTool === "bucket") {
    floodFill(index, nextColor);
    return;
  }

  activeStroke = { changes: new Map() };
  stageCellEdit(index, nextColor);
});

gridEl.addEventListener("pointermove", (e) => {
  if (!activeStroke || replayState.active) return;
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  const index = getCellIndexFromTarget(hit);
  if (index === -1) return;
  stageCellEdit(index, getEffectiveColor());
});

// Window-level pointerup/cancel guarantees clean state outside grid
window.addEventListener("pointerup", commitStroke);
window.addEventListener("pointercancel", commitStroke);

// Time-Lapse Replay (reads chronological actions from undoStack)
function buildReplaySteps(actions) {
  const steps = [];
  for (const action of actions) {
    for (const change of action.changes) {
      steps.push({ index: change.index, color: change.nextColor });
    }
  }
  return steps;
}

function getStepDelayMs(speed) {
  return Math.max(12, Math.round(90 / speed));
}

function cancelReplay(statusLabel = "Ready") {
  if (replayState.timerId !== null) {
    clearTimeout(replayState.timerId);
    replayState.timerId = null;
  }
  replayState.token += 1;
  replayState.active = false;
  replayState.stepIndex = 0;
  replayState.steps = [];
  statusTextEl.textContent = statusLabel;
  updateUI();
}

function startReplay() {
  if (undoStack.length === 0) return;
  cancelReplay("Replaying…");

  const snapshotActions = undoStack.map((a) => ({
    type: a.type,
    changes: a.changes.map((c) => ({ ...c }))
  }));

  replayState.steps = buildReplaySteps(snapshotActions);
  replayState.stepIndex = 0;
  replayState.active = true;
  const currentToken = replayState.token;

  board = Array(CELL_COUNT).fill(EMPTY_COLOR);
  renderBoard();
  updateUI();

  const tick = () => {
    if (!replayState.active || replayState.token !== currentToken) return;

    if (replayState.stepIndex >= replayState.steps.length) {
      replayProgressEl.style.width = "100%";
      replayLabelEl.textContent = `${replayState.steps.length} / ${replayState.steps.length}`;
      cancelReplay("Replay complete");
      return;
    }

    const step = replayState.steps[replayState.stepIndex];
    board[step.index] = step.color;
    gridEl.children[step.index].style.backgroundColor = step.color || "transparent";
    replayState.stepIndex += 1;

    const pct = (replayState.stepIndex / replayState.steps.length) * 100;
    replayProgressEl.style.width = `${pct.toFixed(1)}%`;
    replayLabelEl.textContent = `${replayState.stepIndex} / ${replayState.steps.length}`;

    replayState.timerId = setTimeout(tick, getStepDelayMs(replayState.speed));
  };

  tick();
}

function setReplaySpeed(speed) {
  replayState.speed = speed;
  document.querySelectorAll(".speed-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.speed) === speed);
  });
  if (replayState.active && replayState.timerId !== null) {
    clearTimeout(replayState.timerId);
    replayState.timerId = setTimeout(() => {
      const currentToken = replayState.token;
      if (!replayState.active || replayState.token !== currentToken) return;
      startReplayFromCurrentIndex(currentToken);
    }, getStepDelayMs(speed));
  }
}

function startReplayFromCurrentIndex(currentToken) {
  const stepLoop = () => {
    if (!replayState.active || replayState.token !== currentToken) return;
    if (replayState.stepIndex >= replayState.steps.length) {
      replayProgressEl.style.width = "100%";
      replayLabelEl.textContent = `${replayState.steps.length} / ${replayState.steps.length}`;
      cancelReplay("Replay complete");
      return;
    }
    const step = replayState.steps[replayState.stepIndex];
    board[step.index] = step.color;
    gridEl.children[step.index].style.backgroundColor = step.color || "transparent";
    replayState.stepIndex += 1;
    const pct = (replayState.stepIndex / replayState.steps.length) * 100;
    replayProgressEl.style.width = `${pct.toFixed(1)}%`;
    replayLabelEl.textContent = `${replayState.stepIndex} / ${replayState.steps.length}`;
    replayState.timerId = setTimeout(stepLoop, getStepDelayMs(replayState.speed));
  };
  stepLoop();
}

function clearBoard() {
  if (replayState.active) {
    cancelReplay("Cleared (replay stopped)");
  }
  board = Array(CELL_COUNT).fill(EMPTY_COLOR);
  undoStack = [];
  redoStack = [];
  replayProgressEl.style.width = "0%";
  replayLabelEl.textContent = "0 / 0";
  renderBoard();
  saveState();
  updateUI();
}

function exportPNG() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  const scale = 512 / GRID_SIZE;

  for (let i = 0; i < CELL_COUNT; i++) {
    if (!board[i]) continue;
    const x = (i % GRID_SIZE) * scale;
    const y = Math.floor(i / GRID_SIZE) * scale;
    ctx.fillStyle = board[i];
    ctx.fillRect(x, y, scale, scale);
  }

  const link = document.createElement("a");
  link.download = "pixelreplay-16x16.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ board, undoStack, redoStack }));
  } catch (_) {
    // Ignore storage quota errors
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.board) && parsed.board.length === CELL_COUNT) {
      board = parsed.board;
    }
    if (Array.isArray(parsed.undoStack)) undoStack = parsed.undoStack;
    if (Array.isArray(parsed.redoStack)) redoStack = parsed.redoStack;
  } catch (_) {
    // Ignore malformed storage
  }
}

// Wire controls
document.querySelectorAll(".tool-btn[data-tool]").forEach((btn) => {
  btn.addEventListener("click", () => setTool(btn.dataset.tool));
});
colorPickerEl.addEventListener("input", (e) => setColor(e.target.value));
undoBtn.addEventListener("click", undo);
redoBtn.addEventListener("click", redo);
replayBtn.addEventListener("click", startReplay);
stopReplayBtn.addEventListener("click", () => cancelReplay("Replay stopped"));
document.querySelectorAll(".speed-btn").forEach((btn) => {
  btn.addEventListener("click", () => setReplaySpeed(Number(btn.dataset.speed)));
});
clearBtn.addEventListener("click", clearBoard);
exportBtn.addEventListener("click", exportPNG);
toggleGridBtn.addEventListener("click", () => {
  const show = gridEl.classList.toggle("show-grid");
  toggleGridBtn.textContent = show ? "Grid: On" : "Grid: Off";
  toggleGridBtn.setAttribute("aria-pressed", String(show));
});

window.addEventListener("keydown", (e) => {
  if (replayState.active) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
    e.preventDefault();
    redo();
  } else if (e.key.toLowerCase() === "b") {
    setTool("brush");
  } else if (e.key.toLowerCase() === "e") {
    setTool("eraser");
  } else if (e.key.toLowerCase() === "g") {
    setTool("bucket");
  }
});

initGrid();
initPalette();
loadState();
renderBoard();
updateUI();
