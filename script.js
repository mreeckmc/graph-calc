const canvas = document.getElementById("graph");
const ctx = canvas.getContext("2d");
const equationsEl = document.getElementById("equations");
const addEqBtn = document.getElementById("addEq");
const plotBtn = document.getElementById("plotBtn");
const presetBtns = document.querySelectorAll(".preset-btn");
const zoomInBtn = document.getElementById("zoomIn");
const zoomOutBtn = document.getElementById("zoomOut");
const resetViewBtn = document.getElementById("resetView");
const cluesEl = document.getElementById("clues");
const worksheetEl = document.getElementById("worksheet");
const coordReadoutEl = document.getElementById("coordReadout");

const view = {
  scale: 40,
  originX: canvas.width / 2,
  originY: canvas.height / 2,
};

let plotted = [];
let selected = null;

const COLORS = ["#059669", "#2563eb", "#dc2626", "#d97706", "#7c3aed", "#db2777", "#0891b2", "#65a30d"];
const equations = [{ expr: "x^2", color: COLORS[0] }];
let activeIndex = 0;

function hslToHex(h, sat, light) {
  const sa = sat / 100;
  const l = light / 100;
  const a = sa * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
  };
  const hex = (v) => Math.round(255 * v).toString(16).padStart(2, "0");
  return "#" + hex(f(0)) + hex(f(8)) + hex(f(4));
}

function nextColor() {
  const used = equations.map((eq) => eq.color.toLowerCase());
  const fromPalette = COLORS.find((c) => !used.includes(c));
  if (fromPalette) return fromPalette;
  for (let i = 0; ; i++) {
    const hue = Math.round((i * 137.508) % 360);
    const color = hslToHex(hue, 70, i % 2 ? 38 : 48);
    if (!used.includes(color)) return color;
  }
}

function renderEquationList() {
  equationsEl.innerHTML = "";
  equations.forEach((eq, i) => {
    const row = document.createElement("div");
    row.className = "eq-row";

    const swatch = document.createElement("input");
    swatch.type = "color";
    swatch.className = "eq-swatch";
    swatch.value = eq.color;
    swatch.title = "Choose a color";
    swatch.setAttribute("aria-label", "Color for equation " + (i + 1));
    swatch.addEventListener("input", () => {
      eq.color = swatch.value;
      render();
    });
    row.appendChild(swatch);

    const label = document.createElement("label");
    label.textContent = "y =";
    label.htmlFor = "eq-" + i;
    row.appendChild(label);

    const input = document.createElement("input");
    input.type = "text";
    input.id = "eq-" + i;
    input.value = eq.expr;
    input.placeholder = "e.g. x^2, sin(x), x^2 {x>0}";
    input.addEventListener("focus", () => {
      activeIndex = i;
      equationsEl.querySelectorAll(".eq-row").forEach((r) => r.classList.remove("active"));
      row.classList.add("active");
    });
    input.addEventListener("input", () => {
      eq.expr = input.value;
      input.classList.remove("invalid");
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") render();
    });
    row.appendChild(input);

    if (equations.length > 1) {
      const remove = document.createElement("button");
      remove.className = "remove-btn";
      remove.textContent = "×";
      remove.title = "Remove this equation";
      remove.setAttribute("aria-label", "Remove equation " + (i + 1));
      remove.addEventListener("click", () => {
        equations.splice(i, 1);
        activeIndex = Math.min(activeIndex, equations.length - 1);
        renderEquationList();
        render();
      });
      row.appendChild(remove);
    }

    equationsEl.appendChild(row);
  });
}

function addEquation(expr = "") {
  equations.push({ expr, color: nextColor() });
  renderEquationList();
  const inputs = equationsEl.querySelectorAll("input[type=text]");
  inputs[inputs.length - 1].focus();
  return true;
}

const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: (x) => 1 / Math.cos(x),
  csc: (x) => 1 / Math.sin(x),
  cot: (x) => 1 / Math.tan(x),
  asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  sqrt: Math.sqrt, cbrt: Math.cbrt, exp: Math.exp, pow: Math.pow, hypot: Math.hypot,
  ln: Math.log, log: Math.log, log10: Math.log10, log2: Math.log2,
  abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
  round: Math.round, trunc: Math.trunc, sign: Math.sign,
  min: Math.min, max: Math.max,
};
const CONSTANTS = {
  pi: "Math.PI", PI: "Math.PI", Pi: "Math.PI",
  e: "Math.E",
  tau: "(2*Math.PI)",
};
const NAME_RE = new RegExp(
  "\\b(?:" + Object.keys(FUNCS).concat(Object.keys(CONSTANTS)).join("|") + ")\\b",
  "g"
);

function translate(expr) {
  const js = expr.replace(/\^/g, "**");
  return js.replace(NAME_RE, (name) => (name in FUNCS ? "F." + name : CONSTANTS[name]));
}

const CMP_RE = /(<=|>=|==|!=|<|>|=)/;

function constantValue(text) {
  if (/\bx\b/.test(text)) return null;
  try {
    const v = new Function("x", "F", "return " + translate(text) + ";")(0, FUNCS);
    return isFinite(v) ? v : null;
  } catch (e) {
    return null;
  }
}

function compileClause(clause, bounds) {
  const parts = clause.split(CMP_RE);
  if (parts.length < 3) throw new Error("Condition needs a comparison like x>0");
  const operands = [];
  const ops = [];
  parts.forEach((part, i) => (i % 2 === 0 ? operands : ops).push(part.trim()));
  if (operands.some((o) => o === "")) throw new Error("Incomplete condition");

  const pieces = ops.map((op, k) => {
    const left = operands[k];
    const right = operands[k + 1];
    if (left === "x") {
      const v = constantValue(right);
      if (v !== null) bounds.push(v);
    } else if (right === "x") {
      const v = constantValue(left);
      if (v !== null) bounds.push(v);
    }
    return "(" + translate(left) + " " + (op === "=" ? "==" : op) + " " + translate(right) + ")";
  });
  return "(" + pieces.join(" && ") + ")";
}

function compileCondition(text, bounds) {
  const clean = text.replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/≠/g, "!=");
  const js = clean
    .split(/\bor\b|\|\|/)
    .map((orPart) =>
      "(" + orPart.split(/\band\b|&&/).map((c) => compileClause(c, bounds)).join(" && ") + ")"
    )
    .join(" || ");
  const f = new Function("x", "F", "return !!(" + js + ");");
  return (x) => {
    try {
      return f(x, FUNCS);
    } catch (e) {
      return false;
    }
  };
}

function makeFunction(expr) {
  const conditions = [];
  const body = expr.replace(/\{([^{}]*)\}/g, (m, c) => {
    if (c.trim()) conditions.push(c);
    return " ";
  });
  if (/[{}]/.test(body)) throw new Error("Unmatched curly bracket");

  const f = new Function("x", "F", "return " + translate(body) + ";");
  const raw = (x) => f(x, FUNCS);
  if (!conditions.length) return raw;

  const bounds = [];
  const tests = conditions.map((c) => compileCondition(c, bounds));
  const cond = (x) => tests.every((t) => t(x));
  const fn = (x) => (cond(x) ? raw(x) : NaN);
  fn.raw = raw;
  fn.cond = cond;
  fn.bounds = bounds;
  return fn;
}

function toPixelX(x) {
  return view.originX + x * view.scale;
}

function toPixelY(y) {
  return view.originY - y * view.scale;
}

function cleanNumber(v) {
  const n = Number(v.toFixed(6));
  return Math.abs(n) < 1e-9 ? 0 : n;
}

function drawGrid() {
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  let step = 1;
  while (step * view.scale < 30) step *= 2;
  while (step * view.scale > 120) step /= 2;
  const stepPx = step * view.scale;

  const firstX = ((view.originX % stepPx) + stepPx) % stepPx;
  const firstY = ((view.originY % stepPx) + stepPx) % stepPx;

  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = firstX; x < w; x += stepPx) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = firstY; y < h; y += stepPx) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, view.originY);
  ctx.lineTo(w, view.originY);
  ctx.moveTo(view.originX, 0);
  ctx.lineTo(view.originX, h);
  ctx.stroke();

  const xLabelY = Math.min(Math.max(view.originY + 4, 4), h - 18);
  let yLabelX = view.originX - 6;
  let yAlign = "right";
  if (view.originX > w) {
    yLabelX = w - 4;
  } else if (yLabelX < 36) {
    yAlign = "left";
    yLabelX = Math.max(view.originX + 6, 4);
  }

  ctx.fillStyle = "#64748b";
  ctx.font = "12px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let x = firstX; x < w; x += stepPx) {
    const mathX = cleanNumber((x - view.originX) / view.scale);
    if (mathX !== 0) ctx.fillText(mathX, x, xLabelY);
  }
  ctx.textAlign = yAlign;
  ctx.textBaseline = "middle";
  for (let y = firstY; y < h; y += stepPx) {
    const mathY = cleanNumber((view.originY - y) / view.scale);
    if (mathY !== 0) ctx.fillText(mathY, yLabelX, y);
  }

  if (view.originX >= 0 && view.originX <= w && view.originY >= 0 && view.originY <= h) {
    ctx.fillStyle = "#475569";
    ctx.beginPath();
    ctx.arc(view.originX, view.originY, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#64748b";
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillText("0", view.originX - 7, view.originY + 5);
  }
}

function plotFunction(fn, color) {
  const w = canvas.width;
  const h = canvas.height;

  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();

  let started = false;
  let prevPy = 0;
  let prevY = 0;
  for (let px = 0; px <= w; px++) {
    const x = (px - view.originX) / view.scale;
    let y;
    try {
      y = fn(x);
    } catch (e) {
      y = NaN;
    }
    if (!isFinite(y)) {
      started = false;
      continue;
    }
    const py = toPixelY(y);
    if (Math.abs(py) > 1e6) {
      started = false;
      continue;
    }
    if (started && Math.abs(py - prevPy) > h && Math.sign(y) !== Math.sign(prevY)) {
      started = false;
    }
    if (!started) {
      ctx.moveTo(px, py);
      started = true;
    } else {
      ctx.lineTo(px, py);
    }
    prevPy = py;
    prevY = y;
  }
  ctx.stroke();
}

function formatCoord(v) {
  const decimals = Math.min(6, Math.max(0, Math.ceil(Math.log10(view.scale))));
  return String(Number(v.toFixed(decimals)));
}

function drawSelection() {
  if (!selected) return;
  const w = canvas.width;
  const h = canvas.height;
  const px = toPixelX(selected.x);
  const py = toPixelY(selected.y);
  if (px < 0 || px > w || py < 0 || py > h) return;

  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = selected.color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px, view.originY);
  ctx.moveTo(px, py);
  ctx.lineTo(view.originX, py);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = selected.color;
  ctx.beginPath();
  ctx.arc(px, view.originY, 3, 0, Math.PI * 2);
  ctx.arc(view.originX, py, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(px, py, 6, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = selected.color;
  ctx.stroke();

  const text = `(${formatCoord(selected.x)}, ${formatCoord(selected.y)})`;
  ctx.font = "bold 13px sans-serif";
  const boxW = ctx.measureText(text).width + 14;
  const boxH = 24;
  let bx = px + 12;
  let by = py - boxH - 10;
  if (bx + boxW > w - 4) bx = px - 12 - boxW;
  if (by < 4) by = py + 12;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(bx, by, boxW, boxH);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = selected.color;
  ctx.strokeRect(bx, by, boxW, boxH);
  ctx.fillStyle = "#1e293b";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, bx + 7, by + boxH / 2);
}

function updateReadout() {
  if (!selected) {
    coordReadoutEl.textContent = "Click the graph to see the (x, y) coordinates.";
    return;
  }
  const point = `(${formatCoord(selected.x)}, ${formatCoord(selected.y)})`;
  const where = selected.expr ? ` on y = ${selected.expr}` : "";
  coordReadoutEl.textContent = `x = ${formatCoord(selected.x)}, y = ${formatCoord(selected.y)}  →  ${point}${where}`;
}

function handleCanvasClick(e) {
  if (suppressClick) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const clickPx = ((e.clientX - rect.left) * canvas.width) / rect.width;
  const clickPy = ((e.clientY - rect.top) * canvas.height) / rect.height;
  const x = (clickPx - view.originX) / view.scale;

  let best = null;
  plotted.forEach(({ expr, color, fn }) => {
    let y;
    try {
      y = fn(x);
    } catch (err) {
      y = NaN;
    }
    if (!isFinite(y)) return;
    const dist = Math.abs(toPixelY(y) - clickPy);
    if (dist <= 12 && (!best || dist < best.dist)) best = { dist, y, color, expr };
  });

  if (best) {
    selected = { x, y: best.y, color: best.color, expr: best.expr };
  } else {
    selected = { x, y: (view.originY - clickPy) / view.scale, color: "#475569", expr: "" };
  }
  render();
}

function renderSamplePoints(items) {
  worksheetEl.innerHTML = "";
  const xs = [-2, -1, 0, 1, 2];

  items.forEach(({ expr, color, fn }) => {
    const row = document.createElement("div");
    row.className = "blank-row";

    const label = document.createElement("span");
    label.className = "step-label";
    label.style.color = color;
    label.textContent = "y = " + expr + " — sample points (x, y)";
    row.appendChild(label);

    xs.forEach((x) => {
      let y;
      try {
        y = fn(x);
      } catch (e) {
        y = NaN;
      }
      const span = document.createElement("span");
      span.textContent = `(${x}, `;
      row.appendChild(span);

      const box = document.createElement("span");
      box.className = "answer-box";
      box.style.borderColor = color;
      box.textContent = isFinite(y) ? Math.round(y * 100) / 100 : "—";
      row.appendChild(box);

      const close = document.createElement("span");
      close.textContent = ")";
      row.appendChild(close);
    });

    worksheetEl.appendChild(row);
  });
}

function renderClues() {
  const clues = [
    "A graph plots points (x, y) where y = f(x).",
    "The horizontal axis is x, the vertical axis is y.",
    'Type exponents with <span class="formula">^</span>, e.g. <span class="formula">x^2</span>.',
    'Use <span class="formula">*</span> for multiply, e.g. <span class="formula">2*x</span>.',
    'Trig: <span class="formula">sin cos tan sec csc cot asin acos atan</span>. Hyperbolic: <span class="formula">sinh cosh tanh</span>.',
    'Roots and logs: <span class="formula">sqrt cbrt exp ln log10 log2</span>. Rounding: <span class="formula">abs floor ceil round sign</span>.',
    'Constants: <span class="formula">pi</span>, <span class="formula">e</span>, <span class="formula">tau</span>. Several inputs: <span class="formula">min(x, 2)</span>, <span class="formula">max(x, 0)</span>, <span class="formula">pow(x, 3)</span>.',
    "Click <b>+ Add Equation</b> to graph several functions at once. Each gets its own color.",
    "Use the on-screen keypad to type into the equation you last clicked. Function keys add the name and an open bracket.",
    'Limit where a graph appears with curly brackets, e.g. <span class="formula">x^2 {-2&lt;=x&lt;=2}</span>. Combine tests with <span class="formula">and</span> / <span class="formula">or</span>.',
    "Click the graph to see the point's (x, y) coordinates. Click near a curve to snap to it.",
    "The graph never ends: drag it to move around, and scroll the mouse wheel to zoom in or out.",
    "Click the colored dot next to an equation to choose its color.",
    "Zoom changes how many units fit on the screen.",
  ];
  cluesEl.innerHTML = "<ul>" + clues.map((c) => `<li>${c}</li>`).join("") + "</ul>";
}

function render() {
  drawGrid();
  const valid = [];
  const errors = [];
  const inputs = equationsEl.querySelectorAll("input[type=text]");

  equations.forEach((eq, i) => {
    if (inputs[i]) inputs[i].classList.remove("invalid");
    if (eq.expr.trim() === "") return;
    try {
      const fn = makeFunction(eq.expr);
      fn(0);
      valid.push({ expr: eq.expr, color: eq.color, fn });
    } catch (e) {
      errors.push("y = " + eq.expr);
      if (inputs[i]) inputs[i].classList.add("invalid");
    }
  });

  valid.forEach(({ fn, color }) => plotFunction(fn, color));
  plotted = valid;
  drawSelection();
  updateReadout();
  renderSamplePoints(valid);

  if (errors.length) {
    const p = document.createElement("p");
    p.className = "error-msg";
    p.textContent = "Invalid function: " + errors.join(", ") + ". Check your expression.";
    worksheetEl.appendChild(p);
  } else if (!valid.length) {
    worksheetEl.textContent = "Type a function above, then press Plot.";
  }
}

const keypadEl = document.getElementById("keypad");

const PAD_KEYS = [
  ["7", "7", "num"], ["8", "8", "num"], ["9", "9", "num"], ["(", "(", "op"], [")", ")", "op"], ["⌫", "", "back"],
  ["4", "4", "num"], ["5", "5", "num"], ["6", "6", "num"], ["×", "*", "op"], ["÷", "/", "op"], ["C", "", "clear"],
  ["1", "1", "num"], ["2", "2", "num"], ["3", "3", "num"], ["+", "+", "op"], ["−", "-", "op"], ["^", "^", "op"],
  ["0", "0", "num"], [".", ".", "num"], ["x", "x", "var"], [",", ",", "op"], ["π", "pi", "var"], ["e", "e", "var"],
  ["{", "{", "cond"], ["}", "}", "cond"], ["<", "<", "cond"], [">", ">", "cond"], ["≤", "<=", "cond"], ["≥", ">=", "cond"],
];
const WORD_KEYS = [["and", " and "], ["or", " or "]];
const FN_KEYS = ["sin", "cos", "tan", "sqrt", "abs", "ln", "log10", "exp"];
const FN_KEYS_MORE = [
  "asin", "acos", "atan", "sinh", "cosh", "tanh", "cbrt", "log2",
  "floor", "ceil", "round", "sign", "sec", "csc", "cot", "min", "max", "pow",
];

function typeIntoEquation(text, mode) {
  const inputs = equationsEl.querySelectorAll("input[type=text]");
  if (!inputs.length) return;
  if (activeIndex >= inputs.length) activeIndex = inputs.length - 1;
  const input = inputs[activeIndex];
  input.focus();
  let start = input.selectionStart == null ? input.value.length : input.selectionStart;
  const end = input.selectionEnd == null ? start : input.selectionEnd;
  if (mode === "clear") {
    input.value = "";
  } else if (mode === "back") {
    if (start === end && start > 0) start -= 1;
    input.setRangeText("", start, end, "end");
  } else {
    input.setRangeText(text, start, end, "end");
  }
  equations[activeIndex].expr = input.value;
  input.classList.remove("invalid");
}

function makeKey(label, className, onPress, title) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "key " + className;
  b.textContent = label;
  if (title) b.title = title;
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", onPress);
  return b;
}

function buildKeypad() {
  const main = document.createElement("div");
  main.className = "keypad-main";
  PAD_KEYS.forEach(([label, text, kind]) => {
    const mode = kind === "back" || kind === "clear" ? kind : "insert";
    const title = kind === "back" ? "Backspace" : kind === "clear" ? "Clear this equation" : "";
    main.appendChild(makeKey(label, "key-" + kind, () => typeIntoEquation(text, mode), title));
  });

  const fns = document.createElement("div");
  fns.className = "keypad-fns";
  FN_KEYS.forEach((name) => {
    fns.appendChild(makeKey(name, "key-fn", () => typeIntoEquation(name + "(", "insert")));
  });

  const more = document.createElement("div");
  more.className = "keypad-fns keypad-more";
  more.hidden = true;
  FN_KEYS_MORE.forEach((name) => {
    more.appendChild(makeKey(name, "key-fn", () => typeIntoEquation(name + "(", "insert")));
  });

  WORD_KEYS.forEach(([label, text]) => {
    fns.appendChild(makeKey(label, "key-cond key-word", () => typeIntoEquation(text, "insert")));
  });

  const toggle = makeKey("More ▾", "key-toggle", () => {
    more.hidden = !more.hidden;
    toggle.textContent = more.hidden ? "More ▾" : "Less ▴";
    toggle.setAttribute("aria-expanded", String(!more.hidden));
  });
  toggle.setAttribute("aria-expanded", "false");
  fns.appendChild(toggle);

  const right = document.createElement("div");
  right.className = "keypad-right";
  right.appendChild(fns);
  right.appendChild(more);

  keypadEl.appendChild(main);
  keypadEl.appendChild(right);
}

plotBtn.addEventListener("click", render);

addEqBtn.addEventListener("click", () => addEquation());

presetBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const empty = equations.find((eq) => eq.expr.trim() === "");
    if (empty) {
      empty.expr = btn.dataset.fn;
      renderEquationList();
    } else if (!addEquation(btn.dataset.fn)) {
      return;
    }
    render();
  });
});

canvas.addEventListener("click", handleCanvasClick);

const MIN_SCALE = 0.001;
const MAX_SCALE = 1e6;
let renderQueued = false;
let drag = null;
let suppressClick = false;

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  const next = window.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
  next(() => {
    renderQueued = false;
    render();
  });
}

function zoomAt(factor, cx, cy) {
  const newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor));
  const ratio = newScale / view.scale;
  view.originX = cx - (cx - view.originX) * ratio;
  view.originY = cy - (cy - view.originY) * ratio;
  view.scale = newScale;
}

function canvasPoint(e) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return {
    x: ((e.clientX - rect.left) * canvas.width) / rect.width,
    y: ((e.clientY - rect.top) * canvas.height) / rect.height,
  };
}

canvas.addEventListener("pointerdown", (e) => {
  if (e.button) return;
  drag = { startX: e.clientX, startY: e.clientY, originX: view.originX, originY: view.originY, moved: false };
});

canvas.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dx = e.clientX - drag.startX;
  const dy = e.clientY - drag.startY;
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    canvas.classList.add("dragging");
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (err) {}
  }
  view.originX = drag.originX + (dx * canvas.width) / rect.width;
  view.originY = drag.originY + (dy * canvas.height) / rect.height;
  scheduleRender();
});

function endDrag() {
  if (drag && drag.moved) {
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
  }
  drag = null;
  canvas.classList.remove("dragging");
}
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

canvas.addEventListener(
  "wheel",
  (e) => {
    const p = canvasPoint(e);
    if (!p) return;
    e.preventDefault();
    const amount = Math.max(-100, Math.min(100, e.deltaY));
    zoomAt(Math.exp(-amount * 0.002), p.x, p.y);
    scheduleRender();
  },
  { passive: false }
);

zoomInBtn.addEventListener("click", () => {
  zoomAt(1.25, canvas.width / 2, canvas.height / 2);
  render();
});

zoomOutBtn.addEventListener("click", () => {
  zoomAt(1 / 1.25, canvas.width / 2, canvas.height / 2);
  render();
});

resetViewBtn.addEventListener("click", () => {
  view.scale = 40;
  view.originX = canvas.width / 2;
  view.originY = canvas.height / 2;
  selected = null;
  render();
});

renderEquationList();
buildKeypad();
renderClues();
render();
