/*
 * Layout for Text to Diagram: turns a parsed diagram (see parse.js) into
 * positions, sizes and paths. It is pure: no DOM, no fonts, no randomness, so
 * the same text always gives the same picture and the tests can check it.
 *
 * layout(diagram) returns
 *   {
 *     kind: "sequence" | "state" | "flowchart",
 *     width, height,             the whole picture, margins included
 *     title: TextBlock | null,
 *     ...the parts listed below
 *   }
 *
 *   TextBlock = { lines: [ { text, x, y } ], anchor: "start" | "middle", size, bold,
 *                 box: { x, y, w, h } }     y is each line's baseline; box is the area the text covers
 *   Path      = [ ["M", x, y], ["L", x, y], ["C", x1, y1, x2, y2, x, y], ... ]
 *   Arrow     = { points: [[x, y], [x, y], [x, y]], open }   the tip is points[1];
 *                 open arrows are drawn as two strokes, closed ones are filled
 *
 * Sequence parts
 *   participants: [ { id, kind, x, box, label: TextBlock, figure, lifeline: { x, y1, y2 } } ]
 *                   figure is the stick figure for actors (null otherwise)
 *   frames:       [ { type, depth, line, box, tab: { box, label }, conditions: [TextBlock],
 *                     dividers: [ { x1, y1, x2, y2 } ] } ]   outer frames first
 *   messages:     [ { from, to, self, dashed, line, path, arrow, label, labelBox } ]
 *   notes:        [ { line, box, label } ]
 *
 * State parts
 *   direction:    "LR" | "TB"
 *   states:       [ { id, layer, box, label } ]
 *   start, end:   { x, y, r, layer } or null, the start and end dots
 *   transitions:  [ { from, to, back, self, source, path, arrow, label, labelBox } ]
 *                   back is true for arrows that point back against the flow;
 *                   source lists the text line numbers the arrow came from
 *
 * Flowchart parts
 *   direction:    "TB" | "LR"
 *   lanes:        [ { id, box, head, label } ]   swimlanes in order; head is the
 *                   area with the lane's name. Empty without lanes.
 *   nodes:        [ { id, shape, lane, layer, box, label } ]
 *                   shape is "start" | "step" | "decision" | "end"
 *   edges:        [ { from, to, back, self, source, path, arrow, label, labelBox } ]
 *                   as transitions above; a branch's label sits on its arrow
 *
 * Text is measured with a table of average letter widths instead of a real
 * font, which keeps this file free of the DOM. The table errs on the wide
 * side, and the SVG uses a common system font stack, so labels fit in the
 * browser and in other apps.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TextDiagram = Object.assign(root.TextDiagram || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const START = "[*]start";
  const END = "[*]end";

  // ---------------------------------------------------------------------------
  // Text measuring and wrapping

  // Letter widths for characters 32 to 126 in thousandths of the font size
  // (Helvetica and Arial metrics, which most sans-serif system fonts are close to).
  const WIDTHS = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
    278, 278, 584, 584, 584, 556, 1015,
    667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
    278, 278, 278, 469, 556, 333,
    556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500,
    334, 260, 334, 584,
  ];
  // Segoe UI, San Francisco and Roboto run a little wider than Arial in places.
  const SAFETY = 1.06;

  function textWidth(s, size, bold) {
    let units = 0;
    for (const ch of String(s)) {
      const c = ch.codePointAt(0);
      if (c >= 32 && c <= 126) units += WIDTHS[c - 32];
      else if (c >= 0x2e80) units += 1000; // CJK characters and emoji are about square
      else units += 600;
    }
    return (units / 1000) * size * SAFETY * (bold ? 1.07 : 1);
  }

  // Breaks text into lines no wider than maxWidth. Line breaks in the text
  // are kept; a word too long for a line is cut where it has to be.
  function wrap(s, maxWidth, size, bold) {
    const fits = (t) => textWidth(t, size, bold) <= maxWidth;
    const lines = [];
    for (const para of String(s).split("\n")) {
      let line = "";
      for (let word of para.split(/ +/).filter(Boolean)) {
        const joined = line ? `${line} ${word}` : word;
        if (fits(joined)) {
          line = joined;
          continue;
        }
        if (line) lines.push(line);
        while (!fits(word) && word.length > 1) {
          const chars = Array.from(word);
          let n = 1;
          while (n < chars.length && fits(chars.slice(0, n + 1).join(""))) n++;
          lines.push(chars.slice(0, n).join(""));
          word = chars.slice(n).join("");
        }
        line = word;
      }
      lines.push(line);
    }
    return lines;
  }

  // style = { size, lineHeight, maxWidth, bold }
  function measure(s, style) {
    const lines = wrap(s, style.maxWidth, style.size, style.bold);
    const w = Math.max(0, ...lines.map((l) => textWidth(l, style.size, style.bold)));
    return { lines, w, h: lines.length * style.lineHeight, style };
  }

  // Puts measured text at a point. For "middle", x is the center line.
  function placeText(m, x, top, anchor) {
    const { size, lineHeight, bold } = m.style;
    return {
      anchor,
      size,
      bold: !!bold,
      // The baseline sits a little below the middle of each line, so the
      // letters look centered between the line's top and bottom.
      lines: m.lines.map((text, i) => ({ text, x, y: top + i * lineHeight + lineHeight / 2 + size * 0.35 })),
      box: { x: anchor === "middle" ? x - m.w / 2 : x, y: top, w: m.w, h: m.h },
    };
  }

  function pad(box, px, py) {
    return { x: box.x - px, y: box.y - py, w: box.w + 2 * px, h: box.h + 2 * py };
  }

  // Arrowhead with its tip at (x, y), pointing along the unit vector (dx, dy).
  function arrowHead(x, y, dx, dy, open) {
    const len = 10;
    const half = 5;
    const bx = x - dx * len;
    const by = y - dy * len;
    return { open, points: [[bx - dy * half, by + dx * half], [x, y], [bx + dy * half, by - dx * half]] };
  }

  const TITLE = { size: 18, lineHeight: 24, maxWidth: 640, bold: true };
  const MARGIN = 16;

  function layout(diagram) {
    if (diagram.type === "flowchart") return layoutFlow(diagram);
    return diagram.type === "state" ? layoutState(diagram) : layoutSequence(diagram);
  }

  // ---------------------------------------------------------------------------
  // Sequence diagrams
  //
  // Participants are columns; every message, note and block start is a row.
  // The columns are spaced so each label fits between the lifelines it spans,
  // and rows never share vertical space, so text can't collide.

  const SEQ = {
    head: { size: 14, lineHeight: 18, maxWidth: 130 },
    headPadX: 14,
    headPadY: 10,
    headMinW: 80,
    actorH: 40, // height of the stick figure
    message: { size: 13, lineHeight: 17, maxWidth: 210 },
    note: { size: 13, lineHeight: 17, maxWidth: 170 },
    notePad: 8,
    noteOverhang: 14, // how far a note over several participants reaches past them
    tab: { size: 12, lineHeight: 16, maxWidth: 80, bold: true },
    condition: { size: 13, lineHeight: 17, maxWidth: 260 },
    colGap: 28,
    labelPad: 14,
    selfW: 28,
    framePad: 12,
    rowGap: 14,
  };

  function layoutSequence(d) {
    const P = d.participants;
    if (!P.length) return finishLayout({ kind: "sequence", participants: [], frames: [], messages: [], notes: [] }, d.title);
    const n = P.length;
    const index = new Map(P.map((p, i) => [p.id, i]));
    const heads = P.map((p) => {
      const t = measure(p.label, SEQ.head);
      const w = Math.max(SEQ.headMinW, t.w + 2 * SEQ.headPadX);
      const h = p.kind === "actor" ? SEQ.actorH + 4 + t.h : t.h + 2 * SEQ.headPadY;
      return { t, w, h };
    });

    // 1. Columns. need holds the least distance between two lifelines.
    const need = new Map();
    const require = (i, j, dist) => {
      const k = Math.min(i, j) * n + Math.max(i, j);
      need.set(k, Math.max(need.get(k) || 0, dist));
    };
    // Space on one side of a participant. Past the first or last one there is
    // no neighbor to push, and the picture simply grows.
    const side = (i, dir, dist) => {
      if (i + dir >= 0 && i + dir < n) require(i, i + dir, dist);
    };
    for (let i = 0; i + 1 < n; i++) require(i, i + 1, heads[i].w / 2 + heads[i + 1].w / 2 + SEQ.colGap);

    const texts = new Map();
    walk(d.items, (it) => {
      if (it.kind === "message") {
        const t = it.text ? measure(it.text, SEQ.message) : null;
        texts.set(it, t);
        const a = index.get(it.from);
        const b = index.get(it.to);
        const tw = t ? t.w : 0;
        if (a === b) side(a, 1, SEQ.selfW + 8 + tw + 12);
        else require(a, b, Math.max(tw + 2 * SEQ.labelPad, 60));
      } else if (it.kind === "note") {
        const t = measure(it.text, SEQ.note);
        texts.set(it, t);
        const w = t.w + 2 * SEQ.notePad;
        const ids = it.over.map((id) => index.get(id));
        const lo = Math.min(...ids);
        const hi = Math.max(...ids);
        if (it.position === "left") side(lo, -1, w + 20);
        else if (it.position === "right") side(lo, 1, w + 20);
        else if (lo === hi) {
          side(lo, -1, w / 2 + 12);
          side(lo, 1, w / 2 + 12);
        } else require(lo, hi, w - 2 * SEQ.noteOverhang);
      } else {
        const tab = measure(it.type, SEQ.tab);
        const conds = it.sections.map((s) => (s.condition ? measure(`[${s.condition}]`, SEQ.condition) : null));
        texts.set(it, { tab, conds });
        const span = participantSpan(it.sections.flatMap((s) => s.items), index);
        const headerW = tab.w + 16 + 8 + (conds[0] ? conds[0].w : 0) + 10;
        if (span && span[0] < span[1]) require(span[0], span[1], headerW - 2 * SEQ.framePad);
      }
    });

    // The smallest x for each column that meets every requirement to its left.
    const xs = [0];
    for (let j = 1; j < n; j++) {
      let x = -Infinity;
      for (let i = 0; i < j; i++) {
        const dist = need.get(i * n + j);
        if (dist !== undefined) x = Math.max(x, xs[i] + dist);
      }
      xs.push(x);
    }

    // 2. Rows
    const out = { kind: "sequence", participants: [], frames: [], messages: [], notes: [] };
    const headH = Math.max(...heads.map((h) => h.h));
    let y = headH + 18;

    const place = (items, depth) => {
      let ext = null;
      const grow = (a, b) => {
        ext = ext ? [Math.min(ext[0], a), Math.max(ext[1], b)] : [a, b];
      };
      for (const it of items) {
        if (it.kind === "message") {
          const t = texts.get(it);
          const a = xs[index.get(it.from)];
          const b = xs[index.get(it.to)];
          const msg = { from: it.from, to: it.to, self: a === b, dashed: it.dashed, line: it.line, label: null, labelBox: null };
          if (a !== b) {
            const dir = Math.sign(b - a);
            if (t) msg.label = placeText(t, (a + b) / 2, y, "middle");
            const ay = y + (t ? t.h + 4 : 2);
            msg.path = [["M", a, ay], ["L", b, ay]];
            msg.arrow = arrowHead(b, ay, dir, 0, it.dashed);
            grow(Math.min(a, b), Math.max(a, b));
            y = ay + SEQ.rowGap;
          } else {
            // A self-message loops out to the right and back to its own lifeline.
            const loopH = Math.max(22, (t ? t.h : 0) + 4);
            const y1 = y + 2;
            const y2 = y1 + loopH;
            const right = a + SEQ.selfW;
            msg.path = [["M", a, y1], ["L", right, y1], ["L", right, y2], ["L", a, y2]];
            msg.arrow = arrowHead(a, y2, -1, 0, it.dashed);
            if (t) msg.label = placeText(t, right + 8, y1 + loopH / 2 - t.h / 2, "start");
            grow(a, right);
            y = y2 + SEQ.rowGap;
          }
          if (msg.label) {
            msg.labelBox = pad(msg.label.box, 3, 1);
            grow(msg.labelBox.x, msg.labelBox.x + msg.labelBox.w);
          }
          out.messages.push(msg);
        } else if (it.kind === "note") {
          const ids = it.over.map((id) => index.get(id));
          const lo = xs[Math.min(...ids)];
          const hi = xs[Math.max(...ids)];
          let t = texts.get(it);
          // A note over several participants may use all the room between them.
          if (it.position === "over" && hi > lo) t = measure(it.text, Object.assign({}, SEQ.note, { maxWidth: Math.max(SEQ.note.maxWidth, hi - lo + 2 * SEQ.noteOverhang - 2 * SEQ.notePad) }));
          let w = t.w + 2 * SEQ.notePad;
          const h = t.h + 2 * SEQ.notePad;
          let x;
          if (it.position === "left") x = lo - 12 - w;
          else if (it.position === "right") x = lo + 12;
          else {
            if (hi > lo) w = Math.max(w, hi - lo + 2 * SEQ.noteOverhang);
            x = (lo + hi) / 2 - w / 2;
          }
          const box = { x, y, w, h };
          out.notes.push({ line: it.line, box, label: placeText(t, x + w / 2, y + SEQ.notePad, "middle") });
          grow(x, x + w);
          y += h + SEQ.rowGap;
        } else {
          const e = placeBlock(it, depth);
          grow(e[0], e[1]);
        }
      }
      return ext;
    };

    const placeBlock = (it, depth) => {
      const { tab, conds } = texts.get(it);
      const top = y;
      const tabW = tab.w + 16;
      const tabH = Math.max(20, tab.h + 4);
      const headerH = Math.max(tabH, conds[0] ? conds[0].h + 6 : 0);
      y = top + headerH + 12;
      let ext = null;
      const splits = []; // y of each else line and the condition's top
      it.sections.forEach((s, k) => {
        if (k > 0) {
          const c = conds[k];
          splits.push({ y: y - 4, condTop: y + 1, cond: c });
          y += (c ? c.h : 0) + 14;
        }
        const e = place(s.items, depth + 1);
        if (e) ext = ext ? [Math.min(ext[0], e[0]), Math.max(ext[1], e[1])] : e;
        if (!s.items.length) y += 10;
      });
      const bottom = y - 4;
      y = bottom + SEQ.rowGap;

      // An empty block spans everyone, so it is still visible.
      if (!ext) ext = [xs[0], xs[n - 1]];
      const x1 = ext[0] - SEQ.framePad;
      let x2 = ext[1] + SEQ.framePad;
      // Wide enough for its own labels, even if its messages are short.
      x2 = Math.max(x2, x1 + tabW + 8 + (conds[0] ? conds[0].w : 0) + 10);
      for (const sp of splits) x2 = Math.max(x2, x1 + 8 + (sp.cond ? sp.cond.w : 0) + 10);

      out.frames.push({
        type: it.type,
        depth,
        line: it.line,
        box: { x: x1, y: top, w: x2 - x1, h: bottom - top },
        tab: { box: { x: x1, y: top, w: tabW, h: tabH }, label: placeText(tab, x1 + 8, top + (tabH - tab.h) / 2, "start") },
        conditions: [
          ...(conds[0] ? [placeText(conds[0], x1 + tabW + 8, top + 3, "start")] : []),
          ...splits.filter((sp) => sp.cond).map((sp) => placeText(sp.cond, x1 + 8, sp.condTop, "start")),
        ],
        dividers: splits.map((sp) => ({ x1, y1: sp.y, x2, y2: sp.y })),
      });
      return [x1, x2];
    };

    place(d.items, 0);
    out.frames.sort((a, b) => a.depth - b.depth);
    const bottom = y - 4;

    P.forEach((p, i) => {
      const { t, w, h } = heads[i];
      const x = xs[i];
      const top = headH - h;
      const part = { id: p.id, kind: p.kind, x, box: { x: x - w / 2, y: top, w, h }, figure: null, lifeline: { x, y1: headH, y2: bottom } };
      if (p.kind === "actor") {
        // A stick figure, with the name underneath.
        const fy = top;
        part.figure = {
          head: { x, y: fy + 8, r: 7 },
          limbs: [
            { x1: x, y1: fy + 15, x2: x, y2: fy + 28 },
            { x1: x - 11, y1: fy + 20, x2: x + 11, y2: fy + 20 },
            { x1: x, y1: fy + 28, x2: x - 9, y2: fy + 39 },
            { x1: x, y1: fy + 28, x2: x + 9, y2: fy + 39 },
          ],
        };
        part.label = placeText(t, x, fy + SEQ.actorH + 4, "middle");
      } else {
        part.label = placeText(t, x, top + SEQ.headPadY, "middle");
      }
      out.participants.push(part);
    });

    return finishLayout(out, d.title);
  }

  function walk(items, fn) {
    for (const it of items) {
      fn(it);
      if (it.kind === "block") for (const s of it.sections) walk(s.items, fn);
    }
  }

  // The first and last participant column that a list of items touches.
  function participantSpan(items, index) {
    let span = null;
    walk(items, (it) => {
      const ids = it.kind === "message" ? [it.from, it.to] : it.kind === "note" ? it.over : [];
      for (const id of ids) {
        const i = index.get(id);
        span = span ? [Math.min(span[0], i), Math.max(span[1], i)] : [i, i];
      }
    });
    return span;
  }

  // ---------------------------------------------------------------------------
  // State diagrams
  //
  // A layered layout, in the spirit of Sugiyama's method:
  //   1. Find the arrows that point back (they close a loop) so the rest flows one way.
  //   2. Put each state in a layer by its longest distance from the start.
  //   3. Give every arrow a waypoint in each layer it crosses, and give its
  //      label a slot of its own between the two layers, like a tiny state.
  //   4. Order each layer to reduce crossings, then slide everything sideways
  //      so arrows run as straight as possible without anything overlapping.
  //   5. Draw arrows as straight runs through each layer and S-curves in the
  //      gaps between layers.
  // Because labels and waypoints take up room like states do, no two labels,
  // states or arrows can sit on top of each other. The flow runs along the
  // "main" axis (x for left to right, y for top to bottom) and layers stack
  // along the "cross" axis; only the last step turns that into x and y.

  const ST = {
    state: { size: 14, lineHeight: 18, maxWidth: 150 },
    statePadX: 16,
    statePadY: 9,
    stateMinW: 84,
    stateMinH: 36,
    label: { size: 13, lineHeight: 17, maxWidth: 130 },
    labelPadX: 5,
    labelPadY: 3,
    startR: 9,
    endR: 10,
    nodeSep: 18, // between neighbors in a layer
    laneSep: 6, // between two arrows passing through a layer
    rankGap: 24, // the smallest gap between layers, where arrows bend
    maxRankGap: 80,
    straight: 12, // straight run before an arrowhead
  };

  function layoutState(d) {
    const tb = d.direction === "TB";
    const used = new Set();
    for (const t of d.transitions) {
      used.add(t.from);
      used.add(t.to);
    }

    // Nodes: the start dot, the states in order, the end dot.
    const nodes = [];
    if (used.has(START)) nodes.push({ id: START, kind: "start", first: true, r: ST.startR });
    for (const s of d.states) {
      const text = measure(s.label, ST.state);
      nodes.push({ id: s.id, kind: "state", text, w: Math.max(ST.stateMinW, text.w + 2 * ST.statePadX), h: Math.max(ST.stateMinH, text.h + 2 * ST.statePadY) });
    }
    if (used.has(END)) nodes.push({ id: END, kind: "end", r: ST.endR });
    if (!nodes.length) return finishLayout({ kind: "state", direction: d.direction, states: [], start: null, end: null, transitions: [] }, d.title);

    const g = layered(nodes, d.transitions, { tb, flow: false, lanes: null });
    const out = { kind: "state", direction: tb ? "TB" : "LR", states: [], start: null, end: null, transitions: g.transitions };
    for (const node of nodes) {
      const { x, y } = node;
      if (node.kind === "start") out.start = { x, y, r: node.r, layer: node.layer };
      else if (node.kind === "end") out.end = { x, y, r: node.r, layer: node.layer };
      else {
        out.states.push({ id: node.id, layer: node.layer, box: { x: x - node.w / 2, y: y - node.h / 2, w: node.w, h: node.h }, label: placeText(node.text, x, y - node.text.h / 2, "middle") });
      }
    }
    return finishLayout(out, d.title);
  }

  // ---------------------------------------------------------------------------
  // Flowcharts
  //
  // The same layered layout as state diagrams, top to bottom by default.
  // Start and end are rounded pills, steps are boxes and decisions are
  // diamonds. A branch label sits on its arrow just after the decision.
  // Swimlanes are bands across the flow: each shape stays in the order of
  // its lane, every lane is laid out on its own, and then the lanes are put
  // side by side, so nothing in one lane can overlap another.

  const FL = {
    text: { size: 14, lineHeight: 18, maxWidth: 150 },
    decisionText: { size: 14, lineHeight: 18, maxWidth: 120 },
    padX: 16,
    padY: 10,
    minW: 96,
    minH: 40,
    pillMinH: 36,
    lane: { size: 14, lineHeight: 18, maxWidth: 160, bold: true },
    lanePad: 16, // inside a lane, beside its shapes
    laneHeadPad: 8, // around the lane's name
    laneGap: 18, // between the lane's name and the first shapes, and after the last
  };

  function flowNode(n, lane) {
    const decision = n.shape === "decision";
    const text = measure(n.label, decision ? FL.decisionText : FL.text);
    let w;
    let h;
    if (decision) {
      // A diamond twice as wide as it is tall, big enough for the text's
      // corners to sit inside its sides.
      const half = Math.max(56, text.w / 2 + text.h + 12);
      w = 2 * half;
      h = half;
    } else if (n.shape === "step") {
      w = Math.max(FL.minW, text.w + 2 * FL.padX);
      h = Math.max(FL.minH, text.h + 2 * FL.padY);
    } else {
      h = Math.max(FL.pillMinH, text.h + 16);
      w = Math.max(FL.minW, text.w + h);
    }
    return { id: n.id, kind: "box", shape: n.shape, first: n.shape === "start", text, w, h, lane };
  }

  function layoutFlow(d) {
    const tb = d.direction !== "LR";
    const lanes = d.lanes || [];
    const laneIndex = new Map(lanes.map((l, i) => [l.id, i]));
    const empty = { kind: "flowchart", direction: tb ? "TB" : "LR", lanes: [], nodes: [], edges: [] };
    if (!d.nodes.length) return finishLayout(empty, d.title);
    const nodes = d.nodes.map((n) => flowNode(n, laneIndex.has(n.lane) ? laneIndex.get(n.lane) : 0));
    const heads = lanes.map((l) => measure(l.label, FL.lane));
    const laneSpec = lanes.length ? heads.map((t) => ({ minCross: (tb ? t.w : t.h) + 2 * FL.laneHeadPad })) : null;
    const g = layered(nodes, d.edges, { tb, flow: true, lanes: laneSpec });
    const out = Object.assign(empty, { edges: g.transitions });
    const source = new Map(d.nodes.map((n) => [n.id, n]));
    for (const node of nodes) {
      const { x, y } = node;
      out.nodes.push({
        id: node.id,
        shape: node.shape,
        lane: source.get(node.id).lane,
        layer: node.layer,
        box: { x: x - node.w / 2, y: y - node.h / 2, w: node.w, h: node.h },
        label: placeText(node.text, x, y - node.text.h / 2, "middle"),
      });
    }
    if (laneSpec) {
      // Each lane runs the whole length of the flow, with its name at the
      // start: above it (top to bottom) or to its left (left to right).
      const headMain = Math.max(...heads.map((t) => (tb ? t.h : t.w))) + 2 * FL.laneHeadPad;
      const begin = g.mainStart - FL.laneGap - headMain;
      const finish = g.mainEnd + FL.laneGap;
      lanes.forEach((lane, k) => {
        const band = g.lanes[k];
        const t = heads[k];
        const across = band.to - band.from;
        const box = tb ? { x: band.from, y: begin, w: across, h: finish - begin } : { x: begin, y: band.from, w: finish - begin, h: across };
        const head = tb ? { x: band.from, y: begin, w: across, h: headMain } : { x: begin, y: band.from, w: headMain, h: across };
        out.lanes.push({ id: lane.id, box, head, label: placeText(t, head.x + head.w / 2, head.y + head.h / 2 - t.h / 2, "middle") });
      });
    }
    return finishLayout(out, d.title);
  }

  // How far the edge of a shape is from its center along the flow, at a
  // given distance across it: arrows start and end on the outline.
  function reach(node, off, tb) {
    const o = Math.abs(off);
    if (node.shape === "decision") return node.mainHalf * Math.max(0, 1 - o / node.crossHalf);
    if (node.shape === "start" || node.shape === "end") {
      const r = node.h / 2;
      if (tb) {
        const flat = node.w / 2 - r;
        return o <= flat ? r : Math.sqrt(Math.max(0, r * r - (o - flat) * (o - flat)));
      }
      return node.w / 2 - r + Math.sqrt(Math.max(0, r * r - o * o));
    }
    return node.mainHalf;
  }

  // How far from the middle of a side arrows may spread out.
  function portHalf(node, tb) {
    if (node.shape === "decision") return node.crossHalf * 0.3;
    if (node.shape === "start" || node.shape === "end") return tb ? Math.max(0, node.w / 2 - node.h / 2 - 2) : node.h / 2 - 8;
    return node.crossHalf - 6;
  }

  // The layered layout behind state diagrams and flowcharts. nodes are
  // { id, kind, w, h } (or r for the start and end dots), with first for the
  // start and lane for a flowchart's swimlane; transitions are
  // { from, to, text, line }. Sets x, y and layer on each node and returns
  // { transitions, lanes, mainStart, mainEnd }.
  function layered(nodes, transitions, opt) {
    const tb = opt.tb;
    const flow = opt.flow;
    const byId = new Map();
    for (const node of nodes) {
      Object.assign(node, { out: [], in: [] });
      if (node.lane === undefined) node.lane = 0;
      if (node.r) node.w = node.h = 2 * node.r;
      byId.set(node.id, node);
    }

    // Transitions between the same two states in the same direction share one
    // arrow and stack their labels. Self-transitions become loops.
    const edges = [];
    const pairs = new Map();
    const loops = new Map();
    for (const t of transitions) {
      const k = `${t.from}\u0000${t.to}`;
      let e = t.from === t.to ? loops.get(t.from) : pairs.get(k);
      if (!e) {
        e = { from: byId.get(t.from), to: byId.get(t.to), texts: [], source: [], back: false };
        if (t.from === t.to) loops.set(t.from, e);
        else {
          pairs.set(k, e);
          edges.push(e);
          e.from.out.push(e);
          e.to.in.push(e);
        }
      }
      if (t.text && !e.texts.includes(t.text)) e.texts.push(t.text);
      e.source.push(t.line);
    }
    const labelOf = (e) => (e.texts.length ? measure(e.texts.join("\n"), ST.label) : null);

    // Sizes. "main" is the room a node takes along the flow, "before" and
    // "after" the room on each side of its center across the flow.
    for (const node of nodes) {
      node.mainHalf = (tb ? node.h : node.w) / 2;
      node.main = tb ? node.h : node.w;
      node.crossHalf = (tb ? node.w : node.h) / 2;
      node.before = node.after = node.crossHalf;
      const loop = loops.get(node.id);
      if (loop) {
        // Self-loops sit above the state (left to right) or to its right (top
        // to bottom), with their label beyond, and that room is reserved.
        loop.text = labelOf(loop);
        const lw = loop.text ? loop.text.w : 0;
        const lh = loop.text ? loop.text.h : 0;
        if (tb) {
          node.after += 30 + lw;
          node.main = Math.max(node.main, lh + 4);
        } else {
          node.before += 28 + lh;
          node.main = Math.max(node.main, lw + 6);
        }
        node.loop = loop;
      }
    }

    // 1. Back arrows: a depth-first walk from the start, in the order the
    // transitions were written, marks any arrow that returns to a state still
    // being explored. Writing the main path first keeps it flowing forward.
    const mark = new Map();
    const visit = (node) => {
      mark.set(node, 1);
      for (const e of node.out) {
        const m = mark.get(e.to);
        if (m === 1) e.back = true;
        else if (!m) visit(e.to);
      }
      mark.set(node, 2);
    };
    for (const node of nodes) if (node.first) visit(node);
    for (const node of nodes) if (!mark.get(node) && !node.in.length) visit(node);
    for (const node of nodes) if (!mark.get(node)) visit(node);

    // 2. Layers: the longest path from the start, with back arrows turned
    // around, so every arrow crosses at least one gap.
    const preds = new Map(nodes.map((x) => [x, []]));
    const succs = new Map(nodes.map((x) => [x, []]));
    for (const e of edges) {
      const [u, v] = e.back ? [e.to, e.from] : [e.from, e.to];
      succs.get(u).push(v);
      preds.get(v).push(u);
    }
    const waiting = new Map(nodes.map((x) => [x, preds.get(x).length]));
    const queue = nodes.filter((x) => !waiting.get(x));
    const topo = [];
    while (queue.length) {
      const x = queue.shift();
      topo.push(x);
      for (const s of succs.get(x)) {
        waiting.set(s, waiting.get(s) - 1);
        if (!waiting.get(s)) queue.push(s);
      }
    }
    for (const x of topo) x.layer = Math.max(0, ...preds.get(x).map((p) => p.layer + 1));
    // A state nothing leads to sits just before the first state it leads to,
    // instead of far back with the start.
    for (const x of topo.slice().reverse()) {
      if (!x.first && !preds.get(x).length && succs.get(x).length) x.layer = Math.min(...succs.get(x).map((s) => s.layer)) - 1;
    }
    const endNode = nodes.find((x) => x.kind === "end");
    if (endNode) endNode.layer = Math.max(endNode.layer, ...nodes.filter((x) => x !== endNode).map((x) => x.layer));
    // A flowchart's shape before its start (a lone step that leads into it)
    // can end up in a layer below zero.
    const low = Math.min(...nodes.map((x) => x.layer));
    if (low < 0) for (const x of nodes) x.layer -= low;

    // 3. Ranks: layer k is rank 2k; the odd ranks in between hold labels and
    // the waypoints of arrows passing through.
    const R = 2 * Math.max(...nodes.map((x) => x.layer)) + 1;
    const ranks = Array.from({ length: R }, () => []);
    for (const node of nodes) node.vert = { node, rank: 2 * node.layer, lane: node.lane, main: node.main, before: node.before, after: node.after, up: [], down: [] };
    const segs = [];
    for (const e of edges) {
      const a = e.back ? e.to : e.from; // a has the lower rank, b the higher
      const b = e.back ? e.from : e.to;
      const lo = a.vert.rank;
      const hi = b.vert.rank;
      e.text = labelOf(e);
      // The label's rank: the middle one, or in a flowchart the one next to
      // where the arrow leaves, so a branch's "yes" or "no" sits by its decision.
      const labelRank = flow ? (e.back ? hi - 1 : lo + 1) : lo + 1 + 2 * Math.floor(((hi - lo) / 2 - 1) / 2);
      const chain = [a.vert];
      for (let r = lo + 1; r < hi; r++) {
        // In a flowchart, the arrow stays in the lane it leaves until its
        // label, then runs in the lane it goes to.
        const lane = !flow ? 0 : e.back ? (r >= labelRank ? b.lane : a.lane) : r <= labelRank ? a.lane : b.lane;
        const v = { edge: e, rank: r, lane, main: 0, before: ST.laneSep / 2, after: ST.laneSep / 2, up: [], down: [] };
        if (e.text && r === labelRank) {
          const lw = e.text.w + 2 * ST.labelPadX;
          const lh = e.text.h + 2 * ST.labelPadY;
          v.label = true;
          v.main = tb ? lh : lw;
          v.before = v.after = (tb ? lw : lh) / 2;
        }
        chain.push(v);
      }
      chain.push(b.vert);
      e.chain = chain;
      for (let i = 0; i + 1 < chain.length; i++) {
        // Weights decide whose wishes count when things are slid into place.
        // Arrows to the next layer form the main flow. Longer arrows are
        // detours: they stay straight but pull less on the states they join,
        // and back arrows give way most.
        const span = (hi - lo) / 2;
        const w = chain[i].edge && chain[i + 1].edge ? 4 : (e.back ? 0.25 : 1) / span;
        const s = { a: chain[i], b: chain[i + 1], edge: e, w };
        segs.push(s);
        chain[i].down.push(s);
        chain[i + 1].up.push(s);
      }
    }

    // 4a. Order within ranks. Start from a depth-first walk, which keeps
    // written order, then sort by the average position of neighbors
    // (the barycenter method) and swap neighbors while that removes crossings.
    // Swimlanes come first: a rank is ordered lane by lane.
    const seen = new Set();
    const place = (v) => {
      if (seen.has(v)) return;
      seen.add(v);
      ranks[v.rank].push(v);
      for (const s of v.down) place(s.b);
    };
    for (const node of nodes) place(node.vert);
    for (const rk of ranks) rk.sort((p, q) => p.lane - q.lane);
    const reindex = () => ranks.forEach((rk) => rk.forEach((v, i) => (v.i = i)));
    reindex();

    const segsByRank = ranks.map(() => []);
    for (const s of segs) segsByRank[s.a.rank].push(s);
    const crossings = () => {
      let c = 0;
      for (const list of segsByRank) {
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            if ((list[i].a.i - list[j].a.i) * (list[i].b.i - list[j].b.i) < 0) c++;
          }
        }
      }
      return c;
    };
    const sortRank = (rk, useUp) => {
      const bary = new Map(rk.map((v) => {
        const ns = useUp ? v.up.map((s) => s.a.i) : v.down.map((s) => s.b.i);
        return [v, ns.length ? ns.reduce((p, q) => p + q, 0) / ns.length : v.i];
      }));
      rk.sort((p, q) => p.lane - q.lane || bary.get(p) - bary.get(q) || p.i - q.i);
      rk.forEach((v, i) => (v.i = i));
    };
    // Crossings between u's and v's arrows while u is left of v.
    const pairCrossings = (u, v) => {
      let c = 0;
      for (const s of u.up) for (const t of v.up) if (s.a.i > t.a.i) c++;
      for (const s of u.down) for (const t of v.down) if (s.b.i > t.b.i) c++;
      return c;
    };
    const transpose = () => {
      for (let pass = 0, improved = true; improved && pass < 8; pass++) {
        improved = false;
        for (const rk of ranks) {
          for (let i = 0; i + 1 < rk.length; i++) {
            const u = rk[i];
            const v = rk[i + 1];
            if (u.lane !== v.lane) continue;
            if (pairCrossings(v, u) < pairCrossings(u, v)) {
              rk[i] = v;
              rk[i + 1] = u;
              v.i = i;
              u.i = i + 1;
              improved = true;
            }
          }
        }
      }
    };
    let best = crossings();
    let bestOrder = ranks.map((rk) => rk.slice());
    for (let it = 0; it < 24 && best > 0; it++) {
      if (it % 2 === 0) for (let r = 1; r < R; r++) sortRank(ranks[r], true);
      else for (let r = R - 2; r >= 0; r--) sortRank(ranks[r], false);
      transpose();
      const c = crossings();
      if (c < best) {
        best = c;
        bestOrder = ranks.map((rk) => rk.slice());
      }
    }
    bestOrder.forEach((rk, r) => (ranks[r] = rk));
    reindex();

    // 4b. Positions across the flow. Each pass moves every node toward the
    // average of its neighbors, then placeInOrder settles the rank so nothing
    // overlaps and the order is kept.
    const gapBetween = (p, q) => p.after + q.before + (p.node || q.node ? ST.nodeSep : ST.laneSep);
    for (const rk of ranks) {
      let c = 0;
      rk.forEach((v, i) => {
        if (i) c += gapBetween(rk[i - 1], v);
        v.c = c;
      });
      for (const v of rk) v.c -= c / 2;
    }
    const weightOf = (v) => (v.node ? 1 : v.edge.back ? 0.5 : 2);
    const relax = (rk, useUp, useDown) => {
      if (!rk.length) return;
      const wanted = rk.map((v) => {
        let sum = 0;
        let weight = 0;
        if (useUp) for (const s of v.up) (sum += s.a.c * s.w), (weight += s.w);
        if (useDown) for (const s of v.down) (sum += s.b.c * s.w), (weight += s.w);
        return weight ? sum / weight : v.c;
      });
      const gaps = rk.slice(1).map((v, i) => gapBetween(rk[i], v));
      placeInOrder(wanted, rk.map(weightOf), gaps).forEach((c, i) => (rk[i].c = c));
    };
    for (let it = 0; it < 40; it++) {
      if (it >= 30) for (const rk of ranks) relax(rk, true, true);
      else if (it % 2 === 0) for (let r = 1; r < R; r++) relax(ranks[r], true, false);
      else for (let r = R - 2; r >= 0; r--) relax(ranks[r], false, true);
    }

    // Where arrows meet a state. One arrow meets the middle of a side;
    // several spread out along it, in the order of where they go next, and
    // as close to straight as the side allows.
    const setPorts = () => {
      for (const s of segs) {
        s.ca = s.a.c;
        s.cb = s.b.c;
      }
      for (const node of nodes) {
        const v = node.vert;
        for (const [list, end] of [[v.up, "cb"], [v.down, "ca"]]) {
          const other = (s) => (end === "cb" ? s.a.c : s.b.c);
          const sorted = list.slice().sort((p, q) => other(p) - other(q));
          const k = sorted.length;
          if (k < 2 || node.r) continue;
          const half = portHalf(node, tb);
          const step = Math.min(12, (2 * half) / (k - 1));
          const wanted = sorted.map((s) => Math.max(v.c - half, Math.min(v.c + half, other(s))));
          const placed = placeInOrder(wanted, wanted.map(() => 1), wanted.slice(1).map(() => step));
          const lo = placed[0] - (v.c - half);
          const hi = placed[k - 1] - (v.c + half);
          const back = lo < 0 ? -lo : hi > 0 ? -hi : 0;
          sorted.forEach((s, i) => (s[end] = placed[i] + back));
        }
      }
    };
    // Settles one rank toward wanted positions; heavy items barely move.
    const settle = (rk, wanted, weights) => {
      const gaps = rk.slice(1).map((v, i) => gapBetween(rk[i], v));
      placeInOrder(wanted, weights, gaps).forEach((c, i) => (rk[i].c = c));
    };
    setPorts();

    // A node with a single arrow, like the start dot, lines up with the
    // other end of that arrow, so the arrow is straight.
    const farEnd = (node) => {
      const s = node.vert.up[0] || node.vert.down[0];
      const chain = s.edge.chain;
      if (chain[0] === node.vert) return chain[chain.length - 1].up.find((t) => t.edge === s.edge).cb;
      return chain[0].down.find((t) => t.edge === s.edge).ca;
    };
    for (const rk of ranks) {
      const leaves = rk.map((v) => v.node && v.up.length + v.down.length === 1);
      if (!leaves.some(Boolean)) continue;
      settle(rk, rk.map((v, i) => (leaves[i] ? farEnd(v.node) : v.c)), leaves.map((leaf) => (leaf ? 1 : 1000)));
    }
    setPorts();

    // Averaging leaves a label halfway between its two ends, which bends the
    // arrow twice. Lining each waypoint up with one end, where there is room,
    // leaves a single bend. The end it picks is one that no other arrow
    // shares, if it can, then the nearer one. States stay where they are.
    const shared = (s, atA) => (atA ? (s.a.node ? s.a.down.length : 1) : s.b.node ? s.b.up.length : 1);
    for (let round = 0; round < 2; round++) {
      for (const rk of ranks) {
        if (!rk.some((v) => v.edge)) continue;
        const wanted = rk.map((v) => {
          if (v.node) return v.c;
          const ends = [...v.up.map((s) => [s.ca, shared(s, true)]), ...v.down.map((s) => [s.cb, shared(s, false)])];
          ends.sort((p, q) => p[1] - q[1] || Math.abs(p[0] - v.c) - Math.abs(q[0] - v.c));
          return ends[0][0];
        });
        settle(rk, wanted, rk.map((v) => (v.node ? 1000 : v.edge.back ? 0.5 : 2)));
      }
      setPorts();
    }

    // Swimlanes: each lane's contents keep their places relative to each
    // other, and the lanes are put side by side, each as wide as its widest
    // rank (or its name) plus a margin, so no two lanes share any room.
    let bands = null;
    if (opt.lanes) {
      const pad = FL.lanePad;
      const ext = opt.lanes.map(() => [Infinity, -Infinity]);
      for (const rk of ranks) {
        for (const v of rk) {
          const e = ext[v.lane];
          e[0] = Math.min(e[0], v.c - v.before);
          e[1] = Math.max(e[1], v.c + v.after);
        }
      }
      bands = [];
      let edgeAt = null;
      opt.lanes.forEach((lane, k) => {
        let [lo, hi] = ext[k];
        if (lo > hi) lo = hi = 0; // a lane with nothing in it
        const width = Math.max(hi - lo + 2 * pad, lane.minCross);
        const from = edgeAt === null ? (lo + hi) / 2 - width / 2 : edgeAt;
        const shift = from + width / 2 - (lo + hi) / 2;
        for (const rk of ranks) for (const v of rk) if (v.lane === k) v.c += shift;
        bands.push({ from, to: from + width });
        edgeAt = from + width;
      });
      setPorts();
    }

    // 4c. Positions along the flow. Each rank is as thick as its biggest
    // member; gaps grow when arrows have far to bend.
    const thick = ranks.map((rk) => Math.max(0, ...rk.map((v) => v.main)));
    const m = [thick[0] / 2];
    for (let r = 1; r < R; r++) {
      let bend = 0;
      for (const s of segsByRank[r - 1]) bend = Math.max(bend, Math.abs(s.ca - s.cb));
      const gap = Math.min(ST.maxRankGap, Math.max(ST.rankGap, bend * 0.4 + ST.straight));
      m.push(m[r - 1] + thick[r - 1] / 2 + gap + thick[r] / 2);
    }

    // 5. Paths. xy turns (along, across) into (x, y).
    const xy = (main, cross) => (tb ? [cross, main] : [main, cross]);
    const out = [];

    for (const e of edges) {
      const chain = e.chain;
      const first = e.chain[0];
      const last = chain[chain.length - 1];
      // Stations in rank order: pairs of points joined by straight runs, with
      // S-curves from one pair to the next. The ends sit on the shapes' outlines.
      const pts = [];
      const cStart = first.down.find((s) => s.edge === e).ca;
      pts.push([m[first.rank] + reach(first.node, cStart - first.c, tb), cStart]);
      pts.push([m[first.rank] + thick[first.rank] / 2, pts[0][1]]);
      for (const v of chain.slice(1, -1)) {
        pts.push([m[v.rank] - thick[v.rank] / 2, v.c]);
        pts.push([m[v.rank] + thick[v.rank] / 2, v.c]);
      }
      const cEnd = last.up.find((s) => s.edge === e).cb;
      pts.push([m[last.rank] - thick[last.rank] / 2, cEnd]);
      pts.push([m[last.rank] - reach(last.node, cEnd - last.c, tb), cEnd]);

      const travel = e.back ? pts.reverse() : pts;
      const dir = e.back ? -1 : 1;
      // Keep a straight run before the arrowhead so it points along the flow.
      const tip = travel[travel.length - 1];
      const before = travel[travel.length - 2];
      before[0] = tip[0] - dir * Math.max(Math.abs(tip[0] - before[0]), ST.straight);

      const path = [["M", ...xy(...travel[0])]];
      for (let i = 1; i < travel.length; i++) {
        const [pm, pc] = travel[i - 1];
        const [qm, qc] = travel[i];
        if (i % 2 === 1 || Math.abs(pc - qc) < 0.5) {
          if (Math.abs(pm - qm) > 0.01 || Math.abs(pc - qc) > 0.01) path.push(["L", ...xy(qm, qc)]);
        } else {
          const mid = (pm + qm) / 2;
          path.push(["C", ...xy(mid, pc), ...xy(mid, qc), ...xy(qm, qc)]);
        }
      }
      const [tx, ty] = xy(...tip);
      const [dx, dy] = xy(dir, 0);
      const tr = { from: e.from.id, to: e.to.id, back: e.back, self: false, source: e.source, path, arrow: arrowHead(tx, ty, dx, dy, false), label: null, labelBox: null };
      const lv = chain.find((v) => v.label);
      if (lv) {
        const [cx, cy] = xy(m[lv.rank], lv.c);
        tr.label = placeText(e.text, cx, cy - e.text.h / 2, "middle");
        tr.labelBox = pad(tr.label.box, ST.labelPadX, ST.labelPadY);
      }
      out.push(tr);
    }

    for (const node of nodes) {
      const [x, y] = xy(m[node.vert.rank], node.vert.c);
      node.x = x;
      node.y = y;
      if (node.loop) out.push(selfLoop(node, x, y, tb));
    }
    return {
      transitions: out,
      lanes: bands,
      mainStart: m[0] - thick[0] / 2,
      mainEnd: m[R - 1] + thick[R - 1] / 2,
    };
  }

  function selfLoop(node, x, y, tb) {
    const loop = node.loop;
    const t = loop.text;
    let path;
    let arrow;
    let label = null;
    if (tb) {
      const x0 = x + node.w / 2;
      path = [["M", x0, y - 10], ["C", x0 + 30, y - 24, x0 + 30, y + 24, x0, y + 10]];
      arrow = arrowHead(x0, y + 10, ...unit(-30, -14), false);
      if (t) label = placeText(t, x0 + 28, y - t.h / 2, "start");
    } else {
      const y0 = y - node.h / 2;
      path = [["M", x - 10, y0], ["C", x - 24, y0 - 30, x + 24, y0 - 30, x + 10, y0]];
      arrow = arrowHead(x + 10, y0, ...unit(-14, 30), false);
      if (t) label = placeText(t, x, y0 - 26 - t.h, "middle");
    }
    return { from: node.id, to: node.id, back: false, self: true, source: loop.source, path, arrow, label, labelBox: label ? pad(label.box, ST.labelPadX, ST.labelPadY) : null };
  }

  function unit(dx, dy) {
    const len = Math.hypot(dx, dy);
    return [dx / len, dy / len];
  }

  // Places items in a row in the given order, each as close as it can get to
  // where it wants to be, keeping at least gaps[i] between item i and i + 1.
  // Subtracting the gaps turns this into isotonic regression, which the
  // pool-adjacent-violators method solves exactly in one pass: walk along, and
  // whenever an item wants to be left of its neighbor, merge the two into a
  // block that sits at their weighted average.
  function placeInOrder(wanted, weights, gaps) {
    const offset = [0];
    for (const g of gaps) offset.push(offset[offset.length - 1] + g);
    const blocks = [];
    wanted.forEach((x, i) => {
      blocks.push({ total: (x - offset[i]) * weights[i], weight: weights[i], count: 1 });
      while (blocks.length > 1) {
        const b = blocks[blocks.length - 1];
        const a = blocks[blocks.length - 2];
        if (a.total / a.weight <= b.total / b.weight) break;
        blocks.pop();
        a.total += b.total;
        a.weight += b.weight;
        a.count += b.count;
      }
    });
    const out = [];
    for (const b of blocks) for (let k = 0; k < b.count; k++) out.push(b.total / b.weight + offset[out.length]);
    return out;
  }

  // ---------------------------------------------------------------------------
  // Finishing: add the title, move everything so the picture starts at the
  // margin, and round to tenths of a pixel to keep the SVG small.

  const NOT_GEOMETRY = new Set(["source", "line", "layer", "depth", "size"]);

  function finishLayout(out, title) {
    let box = bounds(out);
    out.title = null;
    if (title) {
      const t = measure(title, TITLE);
      const center = box ? box.x + box.w / 2 : 0;
      const top = box ? box.y - t.h - 18 : 0;
      out.title = placeText(t, center, top, "middle");
      box = bounds(out);
    }
    if (!box) return Object.assign(out, { width: 0, height: 0 });
    shift(out, MARGIN - box.x, MARGIN - box.y);
    out.width = Math.ceil(box.w + 2 * MARGIN);
    out.height = Math.ceil(box.h + 2 * MARGIN);
    return out;
  }

  // The rectangle around everything drawn.
  function bounds(node) {
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    let y2 = -Infinity;
    const add = (x, y) => {
      x1 = Math.min(x1, x);
      y1 = Math.min(y1, y);
      x2 = Math.max(x2, x);
      y2 = Math.max(y2, y);
    };
    const visit = (o, key) => {
      if (!o || typeof o !== "object" || NOT_GEOMETRY.has(key)) return;
      if (Array.isArray(o)) {
        if (typeof o[0] === "string") for (let i = 1; i < o.length; i += 2) add(o[i], o[i + 1]);
        else if (o.length === 2 && typeof o[0] === "number") add(o[0], o[1]);
        else o.forEach((c) => visit(c));
        return;
      }
      if (typeof o.w === "number") {
        add(o.x, o.y);
        add(o.x + o.w, o.y + o.h);
      } else if (typeof o.r === "number") {
        add(o.x - o.r, o.y - o.r);
        add(o.x + o.r, o.y + o.r);
      } else if (typeof o.x1 === "number") {
        add(o.x1, o.y1);
        add(o.x2, o.y2);
      } else if (typeof o.y1 === "number") {
        add(o.x, o.y1);
        add(o.x, o.y2);
      }
      for (const k of Object.keys(o)) if (k !== "lines") visit(o[k], k);
    };
    visit(node);
    return x1 === Infinity ? null : { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  function shift(node, dx, dy) {
    const r = (v) => Math.round(v * 10) / 10;
    const visit = (o, key) => {
      if (!o || typeof o !== "object" || NOT_GEOMETRY.has(key)) return;
      if (Array.isArray(o)) {
        if (typeof o[0] === "string") {
          for (let i = 1; i < o.length; i += 2) {
            o[i] = r(o[i] + dx);
            o[i + 1] = r(o[i + 1] + dy);
          }
        } else if (o.length === 2 && typeof o[0] === "number") {
          o[0] = r(o[0] + dx);
          o[1] = r(o[1] + dy);
        } else o.forEach((c) => visit(c));
        return;
      }
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (typeof v !== "number") visit(v, k);
        else if (k === "x" || k === "x1" || k === "x2") o[k] = r(v + dx);
        else if (k === "y" || k === "y1" || k === "y2") o[k] = r(v + dy);
        else if (k === "w" || k === "h" || k === "r") o[k] = r(v);
      }
    };
    visit(node);
  }

  return { layout, textWidth, wrap, placeInOrder };
});
