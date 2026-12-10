// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../src/parse.js");
const { layout, textWidth, wrap, placeInOrder } = require("../src/layout.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");

const draw = (text) => {
  const d = parse(text);
  assert.deepEqual(d.errors, [], "test text should parse");
  return layout(d);
};

// Two boxes overlap if they share more than a hair of area.
function overlaps(a, b) {
  const e = 0.5;
  return a.x < b.x + b.w - e && b.x < a.x + a.w - e && a.y < b.y + b.h - e && b.y < a.y + a.h - e;
}

function assertNoOverlaps(boxes, what) {
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      assert.ok(!overlaps(boxes[i].box, boxes[j].box), `${what}: "${boxes[i].name}" overlaps "${boxes[j].name}"`);
    }
  }
}

function assertInside(L) {
  const check = (box, name) => {
    assert.ok(box.x >= -0.01 && box.y >= -0.01 && box.x + box.w <= L.width + 0.01 && box.y + box.h <= L.height + 0.01, `${name} is outside the picture`);
  };
  for (const b of allBoxes(L)) check(b.box, b.name);
  for (const t of L.kind === "flowchart" ? L.edges : L.kind === "state" ? L.transitions : L.messages) {
    for (const [x, y] of pointsOf(t.path)) check({ x, y, w: 0, h: 0 }, `a point of ${t.from} -> ${t.to}`);
  }
}

// Points along a path, close enough together to catch a line crossing a box.
function pointsOf(path) {
  const pts = [];
  let cur = null;
  for (const [op, ...n] of path) {
    if (op === "M") cur = [n[0], n[1]];
    else if (op === "L") {
      for (let t = 0; t <= 1; t += 0.05) pts.push([cur[0] + (n[0] - cur[0]) * t, cur[1] + (n[1] - cur[1]) * t]);
      cur = [n[0], n[1]];
    } else {
      const [x1, y1, x2, y2, x, y] = n;
      for (let t = 0; t <= 1; t += 0.02) {
        const u = 1 - t;
        pts.push([
          u * u * u * cur[0] + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
          u * u * u * cur[1] + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y,
        ]);
      }
      cur = [x, y];
    }
  }
  return pts;
}

function textBoxes(L) {
  const out = [];
  if (L.title) out.push({ name: "title", box: L.title.box });
  if (L.kind === "sequence") {
    for (const p of L.participants) out.push({ name: `participant ${p.id}`, box: p.box });
    for (const m of L.messages) if (m.labelBox) out.push({ name: `label ${m.from}->${m.to} line ${m.line}`, box: m.labelBox });
    for (const n of L.notes) out.push({ name: `note line ${n.line}`, box: n.box });
    for (const f of L.frames) {
      out.push({ name: `${f.type} tab line ${f.line}`, box: f.tab.box });
      f.conditions.forEach((c, i) => out.push({ name: `${f.type} condition ${i} line ${f.line}`, box: c.box }));
    }
  } else if (L.kind === "flowchart") {
    for (const n of L.nodes) out.push({ name: `${n.shape} ${n.id}`, box: n.box });
    for (const e of L.edges) if (e.labelBox) out.push({ name: `label ${e.from}->${e.to}`, box: e.labelBox });
    for (const l of L.lanes) out.push({ name: `lane name ${l.id}`, box: l.head });
  } else {
    for (const s of L.states) out.push({ name: `state ${s.id}`, box: s.box });
    for (const dot of [L.start, L.end].filter(Boolean)) out.push({ name: dot === L.start ? "start" : "end", box: { x: dot.x - dot.r, y: dot.y - dot.r, w: 2 * dot.r, h: 2 * dot.r } });
    for (const t of L.transitions) if (t.labelBox) out.push({ name: `label ${t.from}->${t.to}`, box: t.labelBox });
  }
  return out;
}

const allBoxes = textBoxes;

// ---------------------------------------------------------------------------
// Text

test("text width grows with length, weight and wide characters", () => {
  assert.equal(textWidth("", 14), 0);
  assert.ok(textWidth("Shop", 14) < textWidth("Shopping", 14));
  assert.ok(textWidth("Shop", 14) < textWidth("Shop", 14, true));
  assert.ok(textWidth("Shop", 14) < textWidth("Shop", 20));
  assert.ok(textWidth("iii", 14) < textWidth("MMM", 14));
  assert.ok(textWidth("注文", 14) > textWidth("ab", 14));
  assert.ok(textWidth("😀", 14) >= 14);
});

test("wrapping keeps lines within the width and keeps line breaks", () => {
  const lines = wrap("Offer a back-order or a refund to the customer straight away", 120, 13);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(textWidth(l, 13) <= 120, l);
  assert.equal(lines.join(" "), "Offer a back-order or a refund to the customer straight away");
  assert.deepEqual(wrap("one\ntwo", 200, 13), ["one", "two"]);
  assert.deepEqual(wrap("a\n\nb", 200, 13), ["a", "", "b"]);
  assert.deepEqual(wrap("", 200, 13), [""]);
  assert.deepEqual(wrap("  spaced    out  ", 200, 13), ["spaced out"]);
});

test("a word too long for a line is cut into pieces that fit", () => {
  const word = "Supercalifragilisticexpialidocious-and-then-some";
  const lines = wrap(word, 80, 13);
  assert.ok(lines.length > 2);
  assert.equal(lines.join(""), word);
  for (const l of lines) assert.ok(textWidth(l, 13) <= 80, l);
});

test("placeInOrder keeps order and gaps and stays as close as it can", () => {
  assert.deepEqual(placeInOrder([0, 50, 100], [1, 1, 1], [10, 10]), [0, 50, 100]);
  // Two items that both want 0, 20 apart, end up either side of it.
  assert.deepEqual(placeInOrder([0, 0], [1, 1], [20]), [-10, 10]);
  // A heavy item barely moves; the light one makes room.
  const [a, b] = placeInOrder([0, 0], [99, 1], [20]);
  assert.ok(Math.abs(a) < 0.5 && Math.abs(b - 20) < 0.5);
  const out = placeInOrder([5, 3, 1, 8], [1, 2, 1, 1], [4, 6, 2]);
  for (let i = 1; i < out.length; i++) assert.ok(out[i] - out[i - 1] >= [4, 6, 2][i - 1] - 1e-9);
  assert.deepEqual(placeInOrder([], [], []), []);
});

// ---------------------------------------------------------------------------
// Sequence diagrams

test("every sample and template lays out with nothing overlapping and everything inside the picture", () => {
  for (const s of SAMPLES.concat(TEMPLATES)) {
    const L = draw(s.text);
    assert.ok(L.width > 100 && L.height > 100, s.id);
    assertNoOverlaps(textBoxes(L), s.id);
    assertInside(L);
  }
});

test("participants run left to right in order, with headers aligned at the bottom", () => {
  const L = draw("actor Customer\nCustomer -> Shop: Place order\nShop -> Warehouse: Check stock\nnote over Warehouse: x");
  assert.deepEqual(L.participants.map((p) => p.id), ["customer", "shop", "warehouse"]);
  for (let i = 1; i < L.participants.length; i++) assert.ok(L.participants[i].x > L.participants[i - 1].x);
  const bottoms = L.participants.map((p) => p.box.y + p.box.h);
  assert.ok(bottoms.every((b) => Math.abs(b - bottoms[0]) < 0.2));
  for (const p of L.participants) {
    assert.equal(p.lifeline.x, p.x);
    assert.ok(Math.abs(p.lifeline.y1 - bottoms[0]) < 0.2);
    assert.ok(p.lifeline.y2 > p.lifeline.y1);
  }
  assert.ok(L.participants[0].figure, "actors get a stick figure");
  assert.equal(L.participants[1].figure, null);
});

test("each message label fits between the lifelines it joins, and rows go down in order", () => {
  const L = draw("A -> B: short\nB -> C: a considerably longer label than the others here\nC --> A: back to the start, across B\nA -> C: x");
  const x = Object.fromEntries(L.participants.map((p) => [p.id, p.x]));
  let lastY = -Infinity;
  for (const m of L.messages) {
    const lo = Math.min(x[m.from], x[m.to]);
    const hi = Math.max(x[m.from], x[m.to]);
    assert.ok(m.labelBox.x >= lo && m.labelBox.x + m.labelBox.w <= hi, `label of line ${m.line} fits`);
    const y = m.path[0][2];
    assert.ok(y > lastY, "rows go down");
    assert.ok(m.labelBox.y + m.labelBox.h <= y, "label sits above its arrow");
    lastY = y;
    assert.deepEqual(m.arrow.points[1], [x[m.to], y], "arrow tip on the target lifeline");
  }
  assert.equal(L.messages[2].dashed, true);
  assert.equal(L.messages[2].arrow.open, true, "replies get an open arrowhead");
  assert.equal(L.messages[0].arrow.open, false);
});

test("a self-message loops back to its lifeline with its label before the next one", () => {
  const L = draw("A -> A: think about it for a while\nA -> B: x");
  const [self] = L.messages;
  const a = L.participants[0].x;
  const b = L.participants[1].x;
  assert.equal(self.self, true);
  assert.equal(self.path[0][1], a);
  assert.equal(self.arrow.points[1][0], a);
  assert.ok(self.arrow.points[1][1] > self.path[0][2], "it comes back lower down");
  assert.ok(self.labelBox.x > a && self.labelBox.x + self.labelBox.w < b, "label between the lifelines");
});

test("notes sit where they are asked to", () => {
  const L = draw("A -> B: x\nB -> C: y\nnote left of B: left\nnote right of B: right\nnote over B: over\nnote over A, C: across all three");
  const x = Object.fromEntries(L.participants.map((p) => [p.id, p.x]));
  const [left, right, over, across] = L.notes;
  assert.ok(left.box.x + left.box.w < x.b && left.box.x > x.a, "left of B, clear of A");
  assert.ok(right.box.x > x.b && right.box.x + right.box.w < x.c, "right of B, clear of C");
  assert.ok(Math.abs(over.box.x + over.box.w / 2 - x.b) < 0.2, "centered over B");
  assert.ok(over.box.x > x.a && over.box.x + over.box.w < x.c);
  assert.ok(across.box.x < x.a && across.box.x + across.box.w > x.c, "spans A to C");
  assertNoOverlaps(textBoxes(L), "notes");
});

test("a note left of the first participant and right of the last grows the picture", () => {
  const L = draw("A -> B: x\nnote left of A: a note on the far left\nnote right of B: and one on the far right");
  assertInside(L);
  assert.ok(L.notes[0].box.x >= 0);
});

test("nested blocks are drawn as frames inside frames, around their messages", () => {
  const L = draw([
    "A -> B: before",
    "loop every day",
    "  alt sunny",
    "    A -> B: walk",
    "    opt with a friend",
    "      B -> C: call",
    "    end",
    "  else rainy",
    "    A -> A: stay in",
    "  end",
    "end",
    "B --> A: after",
  ].join("\n"));
  const [loop, alt, opt] = L.frames;
  assert.deepEqual(L.frames.map((f) => [f.type, f.depth]), [["loop", 0], ["alt", 1], ["opt", 2]]);
  const inside = (inner, outer) =>
    inner.x > outer.x && inner.y > outer.y && inner.x + inner.w < outer.x + outer.w && inner.y + inner.h < outer.y + outer.h;
  assert.ok(inside(alt.box, loop.box), "alt inside loop");
  assert.ok(inside(opt.box, alt.box), "opt inside alt");

  const byLine = Object.fromEntries(L.messages.map((m) => [m.line, m]));
  const yOf = (m) => m.path[0][2];
  const contains = (f, m) => yOf(m) > f.box.y && yOf(m) < f.box.y + f.box.h;
  assert.ok(!contains(loop, byLine[1]) && !contains(loop, byLine[12]), "messages outside stay outside");
  assert.ok(contains(opt, byLine[6]) && contains(alt, byLine[6]) && contains(loop, byLine[6]));
  assert.ok(contains(alt, byLine[9]) && !contains(opt, byLine[9]));

  // The else line runs across the alt frame, between its two sections.
  assert.equal(alt.dividers.length, 1);
  const d = alt.dividers[0];
  assert.ok(d.x1 === alt.box.x && d.x2 === alt.box.x + alt.box.w);
  assert.ok(d.y1 > yOf(byLine[6]) && d.y1 < yOf(byLine[9]));
  assert.deepEqual(alt.conditions.map((c) => c.lines[0].text), ["[sunny]", "[rainy]"]);
  // Frames reach around the messages they hold.
  const x = Object.fromEntries(L.participants.map((p) => [p.id, p.x]));
  assert.ok(opt.box.x < x.b && opt.box.x + opt.box.w > x.c);
  assertNoOverlaps(textBoxes(L), "nested");
  assertInside(L);
});

test("a block with a long condition is wide enough for it, and an empty block still shows", () => {
  const L = draw("A -> B: x\nopt the customer has asked for gift wrapping and a card\n  A -> A: wrap\nend\nloop nothing\nend");
  const [opt, loop] = L.frames;
  const cond = opt.conditions[0].box;
  assert.ok(cond.x + cond.w <= opt.box.x + opt.box.w, "condition fits");
  assert.ok(loop.box.w > 50 && loop.box.h > 20, "empty block is visible");
  assertNoOverlaps(textBoxes(L), "blocks");
});

test("long names and labels wrap instead of stretching the picture", () => {
  const long = "a very long participant name that keeps going and going";
  const L = draw(`participant "${long}" as P\nP -> Q: ${"word ".repeat(40)}`);
  assert.ok(L.participants[0].label.lines.length > 1);
  assert.ok(L.messages[0].label.lines.length > 2);
  assert.ok(L.width < 700);
});

test("an empty diagram has no size, and a title alone still lays out", () => {
  assert.equal(layout(parse("")).width, 0);
  const t = layout(parse("title Only a title"));
  assert.ok(t.title && t.width > 0);
});

// ---------------------------------------------------------------------------
// State diagrams

const LEAVE = SAMPLES.find((s) => s.id === "leave-request").text;

test("states go in layers by distance from the start, left to right", () => {
  const L = draw("[*] -> A\nA -> B: go\nB -> C: go\nC -> [*]");
  assert.equal(L.direction, "LR");
  assert.equal(L.start.layer, 0);
  assert.deepEqual(L.states.map((s) => [s.id, s.layer]), [["a", 1], ["b", 2], ["c", 3]]);
  assert.equal(L.end.layer, 4);
  const xs = [L.start.x, ...L.states.map((s) => s.box.x + s.box.w / 2), L.end.x];
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] > xs[i - 1], "each layer is to the right of the last");
  // A plain chain is a straight line.
  const ys = [L.start.y, ...L.states.map((s) => s.box.y + s.box.h / 2), L.end.y];
  for (const y of ys) assert.ok(Math.abs(y - ys[0]) < 0.5, "chain is straight");
  assert.ok(L.transitions.every((t) => !t.back));
});

test("a layer is the longest distance from the start, so shortcuts don't share a layer", () => {
  const L = draw("[*] -> A\nA -> B\nB -> C\nA -> C");
  const layer = Object.fromEntries(L.states.map((s) => [s.id, s.layer]));
  assert.deepEqual(layer, { a: 1, b: 2, c: 3 });
});

test("arrows back to an earlier state are marked and drawn against the flow", () => {
  const L = draw(LEAVE);
  const back = L.transitions.filter((t) => t.back).map((t) => `${t.from}>${t.to}`);
  assert.deepEqual(back, ["submitted>draft"]);
  const t = L.transitions.find((x) => x.back);
  const [tip, base] = [t.arrow.points[1], t.arrow.points[0]];
  assert.ok(tip[0] < base[0], "the arrowhead points left, back toward Draft");
  assert.ok(t.path.some(([op]) => op === "C"), "back arrows curve");
});

test("the end dot is in the last layer", () => {
  const L = draw(LEAVE);
  const max = Math.max(...L.states.map((s) => s.layer));
  assert.ok(L.end.layer >= max);
  assert.ok(L.end.x > Math.max(...L.states.map((s) => s.box.x + s.box.w)));
  assert.ok(L.start.x < Math.min(...L.states.map((s) => s.box.x)));
});

test("top to bottom swaps the axes", () => {
  const L = draw(`direction top-to-bottom\n${LEAVE.replace("state diagram\n", "")}`);
  assert.equal(L.direction, "TB");
  const draft = L.states.find((s) => s.id === "draft");
  const submitted = L.states.find((s) => s.id === "submitted");
  assert.ok(submitted.box.y > draft.box.y + draft.box.h, "layers go down the page");
  assert.ok(L.start.y < draft.box.y && L.end.y > submitted.box.y);
  assertNoOverlaps(textBoxes(L), "leave TB");
  assertInside(L);
});

test("arrows start on their source, end with the arrowhead tip on their target, and avoid other states", () => {
  for (const dir of ["left-to-right", "top-to-bottom"]) {
    const L = draw(`direction ${dir}\n${LEAVE.replace("state diagram\n", "")}`);
    const shapes = new Map(L.states.map((s) => [s.id, s.box]));
    const onEdge = (box, [x, y]) => {
      const e = 0.6;
      const inX = x >= box.x - e && x <= box.x + box.w + e;
      const inY = y >= box.y - e && y <= box.y + box.h + e;
      const nearX = Math.abs(x - box.x) < e || Math.abs(x - box.x - box.w) < e;
      const nearY = Math.abs(y - box.y) < e || Math.abs(y - box.y - box.h) < e;
      return (inX && nearY) || (inY && nearX);
    };
    const onDot = (dot, [x, y]) => Math.abs(Math.hypot(x - dot.x, y - dot.y) - dot.r) < 0.6;
    const touches = (id, p) => (id === "[*]start" ? onDot(L.start, p) : id === "[*]end" ? onDot(L.end, p) : onEdge(shapes.get(id), p));
    for (const t of L.transitions.filter((x) => !x.self)) {
      const first = t.path[0].slice(1);
      assert.ok(touches(t.from, first), `${dir}: ${t.from}->${t.to} starts on ${t.from}`);
      assert.ok(touches(t.to, t.arrow.points[1]), `${dir}: ${t.from}->${t.to} ends on ${t.to}`);
      for (const [id, box] of shapes) {
        if (id === t.from || id === t.to) continue;
        const inner = { x: box.x + 1, y: box.y + 1, w: box.w - 2, h: box.h - 2 };
        for (const p of pointsOf(t.path)) {
          assert.ok(!(p[0] > inner.x && p[0] < inner.x + inner.w && p[1] > inner.y && p[1] < inner.y + inner.h), `${dir}: ${t.from}->${t.to} crosses ${id}`);
        }
      }
      if (t.label) {
        const b = t.labelBox;
        assert.ok(pointsOf(t.path).some(([x, y]) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h), `${dir}: ${t.from}->${t.to} passes behind its label`);
      }
    }
  }
});

test("self-transitions loop on their state with the label clear of everything", () => {
  const lr = draw("[*] -> Running\nRunning -> Running: tick\nRunning -> Paused: pause\nPaused -> Running: resume\nPaused -> Paused: wait a little longer than usual");
  const loops = lr.transitions.filter((t) => t.self);
  assert.equal(loops.length, 2);
  const running = lr.states.find((s) => s.id === "running").box;
  const tick = loops.find((t) => t.from === "running");
  assert.ok(tick.labelBox.y + tick.labelBox.h <= running.y, "left to right: the loop label sits above the state");
  assertNoOverlaps(textBoxes(lr), "loops LR");
  assertInside(lr);

  const tb = draw("direction TB\n[*] -> Running\nRunning -> Running: tick\nRunning -> Paused: pause\nPaused -> Running: resume");
  const box = tb.states.find((s) => s.id === "running").box;
  const t = tb.transitions.find((x) => x.self);
  assert.ok(t.labelBox.x >= box.x + box.w, "top to bottom: the loop label sits to the right");
  assertNoOverlaps(textBoxes(tb), "loops TB");
});

test("repeated transitions between the same two states share one arrow", () => {
  const L = draw("[*] -> A\nA -> B: one\nA -> B: two\nA -> B: one\nB -> A: back");
  const ab = L.transitions.filter((t) => t.from === "a" && t.to === "b");
  assert.equal(ab.length, 1);
  assert.deepEqual(ab[0].label.lines.map((l) => l.text), ["one", "two"]);
  assert.deepEqual(ab[0].source, [2, 3, 4]);
  assert.equal(L.transitions.filter((t) => t.from === "b" && t.to === "a").length, 1);
});

test("states with no transitions, and separate groups, still get their own space", () => {
  const L = draw("state diagram\nstate Lonely\n[*] -> A\nA -> B\nX -> Y: x\nY -> X: y");
  assert.equal(L.states.length, 5);
  assertNoOverlaps(textBoxes(L), "groups");
  assertInside(L);
});

test("a state without a start dot works, and so does a diagram of declarations only", () => {
  const a = draw("state diagram\nOpen -> Closed: close\nClosed -> Open: reopen");
  assert.equal(a.start, null);
  assert.equal(a.end, null);
  assert.equal(a.transitions.length, 2);
  const b = draw("state diagram\nstate One\nstate Two");
  assert.equal(b.states.length, 2);
  assertNoOverlaps(textBoxes(b), "declarations");
});

test("a bigger tangled diagram lays out quickly with nothing overlapping", () => {
  // A fixed pseudo-random graph, so the test is repeatable.
  let seed = 7;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const lines = ["[*] -> S0"];
  for (let i = 0; i < 60; i++) {
    const a = rand(25);
    const b = rand(25);
    lines.push(`S${a} -> S${b}: event ${i}${i % 7 === 0 ? " with a longer label" : ""}`);
  }
  lines.push("S24 -> [*]", "S3 -> [*]");
  for (const dir of ["LR", "TB"]) {
    const started = Date.now();
    const L = draw(`direction ${dir}\n${lines.join("\n")}`);
    assert.ok(Date.now() - started < 2000, "fast enough to redraw while typing");
    assertNoOverlaps(textBoxes(L), `tangle ${dir}`);
    assertInside(L);
    // No arrow runs through a state it doesn't touch, or behind another arrow's label.
    const inside = (b, [x, y]) => x > b.x + 1 && x < b.x + b.w - 1 && y > b.y + 1 && y < b.y + b.h - 1;
    for (const t of L.transitions.filter((x) => !x.self)) {
      const pts = pointsOf(t.path);
      for (const s of L.states) {
        if (s.id !== t.from && s.id !== t.to) assert.ok(!pts.some((p) => inside(s.box, p)), `${dir}: ${t.from}->${t.to} crosses ${s.id}`);
      }
      for (const u of L.transitions) {
        if (u !== t && u.labelBox) assert.ok(!pts.some((p) => inside(u.labelBox, p)), `${dir}: ${t.from}->${t.to} runs behind the label of ${u.from}->${u.to}`);
      }
    }
  }
});

test("layout is repeatable", () => {
  for (const s of SAMPLES) assert.deepEqual(layout(parse(s.text)), layout(parse(s.text)), s.id);
});

test("titles sit above the diagram, centered", () => {
  const L = draw(LEAVE);
  assert.equal(L.title.lines[0].text, "Leave request");
  const top = Math.min(...L.states.map((s) => s.box.y), L.start.y - L.start.r);
  assert.ok(L.title.box.y + L.title.box.h < top);
  assert.ok(Math.abs(L.title.box.x + L.title.box.w / 2 - L.width / 2) < L.width * 0.25);
});

test("par, critical and break draw as frames, and numbered messages keep their number", () => {
  const L = draw("autonumber\npar one\nA -> B: x\nand two\nA -> C: y\nend\ncritical c\nB -> C: z\noption o\nC -> A: w\nend\nbreak b\nA -> A: v\nend");
  assert.deepEqual(L.frames.map((f) => [f.type, f.conditions.length, f.dividers.length]), [["par", 2, 1], ["critical", 2, 1], ["break", 1, 0]]);
  assert.equal(L.messages[0].label.lines[0].text, "1. x");
  assertInside(L);
});

// ---------------------------------------------------------------------------
// Flowcharts

const RETURNS = SAMPLES.find((s) => s.id === "return-request").text;
const SKELETON = TEMPLATES.find((t) => t.id === "flowchart-skeleton").text;

// Is the point on the outline of the shape (box, pill or diamond)?
function onOutline(node, [x, y]) {
  const b = node.box;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  if (node.shape === "decision") return Math.abs(Math.abs(x - cx) / (b.w / 2) + Math.abs(y - cy) / (b.h / 2) - 1) < 0.03;
  const e = 0.7;
  const inside = x >= b.x - e && x <= b.x + b.w + e && y >= b.y - e && y <= b.y + b.h + e;
  if (!inside) return false;
  if (node.shape === "step") return Math.abs(x - b.x) < e || Math.abs(x - b.x - b.w) < e || Math.abs(y - b.y) < e || Math.abs(y - b.y - b.h) < e;
  // A pill: flat sides, and half circles at the ends.
  const r = b.h / 2;
  const nx = Math.min(Math.max(x, b.x + r), b.x + b.w - r);
  return Math.abs(Math.hypot(x - nx, y - cy) - r) < e;
}

// Is the point well inside the shape?
function insideShape(node, [x, y]) {
  const b = node.box;
  if (node.shape === "decision") {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    return Math.abs(x - cx) / (b.w / 2) + Math.abs(y - cy) / (b.h / 2) < 0.95;
  }
  return x > b.x + 1 && x < b.x + b.w - 1 && y > b.y + 1 && y < b.y + b.h - 1;
}

function assertFlowClean(L, what) {
  assertNoOverlaps(textBoxes(L), what);
  assertInside(L);
  const byId = new Map(L.nodes.map((n) => [n.id, n]));
  for (const e of L.edges.filter((x) => !x.self)) {
    assert.ok(onOutline(byId.get(e.from), e.path[0].slice(1)), `${what}: ${e.from}->${e.to} starts on ${e.from}`);
    assert.ok(onOutline(byId.get(e.to), e.arrow.points[1]), `${what}: ${e.from}->${e.to} ends on ${e.to}`);
    const pts = pointsOf(e.path);
    for (const n of L.nodes) {
      if (n.id !== e.from && n.id !== e.to) assert.ok(!pts.some((p) => insideShape(n, p)), `${what}: ${e.from}->${e.to} crosses ${n.id}`);
    }
    for (const u of L.edges) {
      if (u !== e && u.labelBox) {
        const b = u.labelBox;
        assert.ok(!pts.some(([x, y]) => x > b.x + 1 && x < b.x + b.w - 1 && y > b.y + 1 && y < b.y + b.h - 1), `${what}: ${e.from}->${e.to} runs behind the label of ${u.from}->${u.to}`);
      }
    }
    if (e.label) {
      const b = e.labelBox;
      assert.ok(pts.some(([x, y]) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h), `${what}: ${e.from}->${e.to} passes under its label`);
    }
  }
}

test("flowcharts run top to bottom in layers, with decisions as diamonds wider than tall", () => {
  const L = draw("flowchart\nstart: Begin\nstep: Check\ndecision: Is it ok?\n  yes -> end: Done\n  no -> end: Stop");
  assert.equal(L.kind, "flowchart");
  assert.equal(L.direction, "TB");
  assert.deepEqual(L.lanes, []);
  const at = Object.fromEntries(L.nodes.map((n) => [n.id, n]));
  assert.deepEqual(L.nodes.map((n) => [n.id, n.shape, n.layer]), [["begin", "start", 0], ["check", "step", 1], ["is it ok?", "decision", 2], ["done", "end", 3], ["stop", "end", 3]]);
  assert.ok(at.check.box.y > at.begin.box.y + at.begin.box.h, "each layer is below the last");
  assert.ok(at["is it ok?"].box.w > at["is it ok?"].box.h);
  // A straight chain stays straight.
  const mid = (n) => n.box.x + n.box.w / 2;
  assert.ok(Math.abs(mid(at.begin) - mid(at.check)) < 0.5 && Math.abs(mid(at.check) - mid(at["is it ok?"])) < 0.5);
  assertFlowClean(L, "simple");
});

test("branch labels sit on their arrows, next to the decision", () => {
  const L = draw("flowchart\ndecision: Within 30 days?\n  yes -> step: Print the label\n  no -> end: Explain the policy");
  const decision = L.nodes.find((n) => n.shape === "decision");
  const yes = L.edges.find((e) => e.label && e.label.lines[0].text === "yes");
  const no = L.edges.find((e) => e.label && e.label.lines[0].text === "no");
  assert.ok(yes && no);
  for (const e of [yes, no]) {
    assert.ok(e.labelBox.y > decision.box.y + decision.box.h, "below the decision");
    const target = L.nodes.find((n) => n.id === e.to);
    assert.ok(e.labelBox.y + e.labelBox.h < target.box.y, "above where it goes");
  }
  assertFlowClean(L, "labels");
});

test("a loop back is drawn against the flow and avoids every other shape", () => {
  const L = draw(SKELETON);
  const back = L.edges.filter((e) => e.back).map((e) => `${e.from}>${e.to}`);
  assert.deepEqual(back, ["ask for what's missing>do the first step"]);
  assertFlowClean(L, "skeleton");
});

test("swimlanes are bands side by side, each holding its own shapes, with nothing overlapping", () => {
  for (const dir of ["top-to-bottom", "left-to-right"]) {
    const L = draw(RETURNS.replace("flowchart\n", `flowchart\ndirection ${dir}\n`));
    const tb = dir === "top-to-bottom";
    assert.deepEqual(L.lanes.map((l) => l.id), ["customer", "support team", "warehouse"]);
    // Lanes don't overlap and follow each other across the flow.
    for (let i = 1; i < L.lanes.length; i++) {
      const a = L.lanes[i - 1].box;
      const b = L.lanes[i].box;
      if (tb) assert.ok(b.x >= a.x + a.w - 0.5, `${dir}: lane ${i} is beside lane ${i - 1}`);
      else assert.ok(b.y >= a.y + a.h - 0.5, `${dir}: lane ${i} is below lane ${i - 1}`);
    }
    // Every shape sits inside its own lane, clear of the lane's name.
    for (const n of L.nodes) {
      const lane = L.lanes.find((l) => l.id === n.lane);
      const b = lane.box;
      assert.ok(n.box.x >= b.x && n.box.y >= b.y && n.box.x + n.box.w <= b.x + b.w && n.box.y + n.box.h <= b.y + b.h, `${dir}: ${n.id} is inside ${lane.id}`);
      assert.ok(!overlaps(n.box, lane.head), `${dir}: ${n.id} is clear of the lane name`);
    }
    assertFlowClean(L, `returns ${dir}`);
  }
});

test("shapes before the first lane go in the first lane, and an empty lane still shows", () => {
  const L = draw("flowchart\nstart: Begin\nlane Sales\nstep: Quote\nlane Legal\nlane Finance\nstep: Invoice");
  assert.deepEqual(L.nodes.map((n) => n.lane), ["sales", "sales", "finance"]);
  const legal = L.lanes.find((l) => l.id === "legal");
  assert.ok(legal.box.w > 20 && legal.box.h > 20);
  assertFlowClean(L, "lanes");
});

test("a lane is at least as wide as its name", () => {
  const L = draw("flowchart\nlane A department with a very long name indeed\nstep: x");
  const lane = L.lanes[0];
  assert.ok(lane.label.box.w <= lane.head.w);
  assert.ok(lane.label.box.x >= lane.head.x && lane.label.box.x + lane.label.box.w <= lane.head.x + lane.head.w);
});

test("long labels wrap inside their shapes, and the text fits inside a diamond", () => {
  const L = draw("flowchart\ndecision: Has the customer sent every receipt and the signed form?\n  yes -> step: Send the whole claim to the finance team for a final check\n  no -> end");
  const d = L.nodes.find((n) => n.shape === "decision");
  assert.ok(d.label.lines.length > 1);
  const b = d.box;
  const t = d.label.box;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  for (const [x, y] of [[t.x, t.y], [t.x + t.w, t.y], [t.x, t.y + t.h], [t.x + t.w, t.y + t.h]]) {
    assert.ok(Math.abs(x - cx) / (b.w / 2) + Math.abs(y - cy) / (b.h / 2) <= 1, "text corner inside the diamond");
  }
  assertFlowClean(L, "wrapping");
});

test("a bigger flowchart with lanes, branches and loops lays out quickly with nothing overlapping", () => {
  let seed = 11;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const lines = ["flowchart", "start"];
  for (let i = 0; i < 30; i++) {
    if (i % 6 === 0) lines.push(`lane Team ${(i / 6) % 3}`);
    if (i % 5 === 2) {
      lines.push(`decision: Question ${i}?`, `  yes -> step: Step ${i} yes`, `  no -> Step ${rand(i + 1)}`);
    } else lines.push(`step: Step ${i}`);
  }
  lines.push("end");
  for (const dir of ["TB", "LR"]) {
    const started = Date.now();
    const L = draw(lines.join("\n").replace("flowchart", `flowchart\ndirection ${dir}`));
    assert.ok(Date.now() - started < 2000, "fast enough to redraw while typing");
    assert.ok(L.lanes.length >= 2);
    assertFlowClean(L, `big ${dir}`);
  }
});

test("flowchart layout is repeatable", () => {
  assert.deepEqual(layout(parse(RETURNS)), layout(parse(RETURNS)));
});
