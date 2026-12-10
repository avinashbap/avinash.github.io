/*
 * SVG building for Text to Diagram.
 *
 * render(layout, { title }) returns a small tree that describes the SVG:
 *   { tag, attrs: { name: value }, children: [tree or string] }
 *   Strings are text. The tree never contains markup made from user text.
 *
 * toSvgString(tree) turns the tree into a standalone SVG file, escaping text.
 * toDom(tree, document) builds real SVG elements with createElementNS and
 * textContent, to show on the page.
 *
 * toMermaid(diagram) turns a parsed diagram (any of the three kinds) into
 * Mermaid text, for pasting into a wiki, a pull request or another tool.
 *
 * Styles are SVG presentation attributes (fill, stroke, font-size) on each
 * shape, not a <style> block. The page's Content Security Policy blocks
 * <style> elements, and attributes work the same on the page, in the
 * downloaded file and in other apps, such as Word, PowerPoint or Inkscape.
 * The font is a system font stack, so the file needs nothing from the web.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TextDiagram = Object.assign(root.TextDiagram || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const FONT = "'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif";
  // The tool's palette (see styles.css). Every text color has at least 4.5:1
  // contrast against the fill behind it.
  const C = {
    paper: "#FFFFFF",
    ink: "#1D2433",
    muted: "#596173",
    line: "#3D4759",
    lifeline: "#8C95A6",
    box: "#EEF3FA",
    boxStroke: "#23508A",
    note: "#FFF6DC",
    noteStroke: "#B58A1B",
    frame: "#596173",
    tab: "#EEF0F4",
    decision: "#FFF6DC",
    decisionStroke: "#9A7414",
    terminal: "#E7F3EC",
    terminalStroke: "#1F6E43",
    lane: ["#F7F9FC", "#FFFFFF"],
    laneHead: "#E4EAF2",
    laneStroke: "#BFD0E6",
  };

  function el(tag, attrs, ...children) {
    const clean = {};
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) clean[k] = v;
    return { tag, attrs: clean, children: children.filter((c) => c !== null && c !== undefined && c !== "") };
  }

  function render(L, meta) {
    const kinds = { state: "State diagram", flowchart: "Flowchart", sequence: "Sequence diagram" };
    const name = (meta && meta.title) || (L.title ? L.title.lines.map((l) => l.text).join(" ") : kinds[L.kind] || kinds.sequence);
    const body = L.kind === "flowchart" ? flowchart(L) : L.kind === "state" ? stateDiagram(L) : sequenceDiagram(L);
    return el("svg", {
      xmlns: SVG_NS,
      width: L.width,
      height: L.height,
      viewBox: `0 0 ${L.width} ${L.height}`,
      "font-family": FONT,
      role: "img",
    },
    el("title", null, name),
    // A white background, so the picture looks the same on dark pages and as a PNG.
    el("rect", { x: 0, y: 0, width: L.width, height: L.height, fill: C.paper }),
    L.title ? text(L.title, C.ink) : null,
    ...body);
  }

  // ---------------------------------------------------------------------------
  // Sequence diagrams

  function sequenceDiagram(L) {
    const out = [];
    const lifelines = L.participants.map((p) => el("line", { x1: p.lifeline.x, y1: p.lifeline.y1, x2: p.lifeline.x, y2: p.lifeline.y2, stroke: C.lifeline, "stroke-width": 1, "stroke-dasharray": "5 4" }));
    out.push(el("g", { class: "lifelines" }, ...lifelines));

    for (const f of L.frames) {
      const t = f.tab.box;
      out.push(el("g", { class: `frame frame-${f.type}` },
        el("rect", { x: f.box.x, y: f.box.y, width: f.box.w, height: f.box.h, fill: "none", stroke: C.frame, "stroke-width": 1.2, rx: 2 }),
        ...f.dividers.map((d) => el("line", { x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2, stroke: C.frame, "stroke-width": 1.2, "stroke-dasharray": "6 4" })),
        // The tab has a cut corner, as UML draws it.
        el("path", { d: `M${t.x} ${t.y}H${n(t.x + t.w)}V${n(t.y + t.h - 6)}L${n(t.x + t.w - 6)} ${n(t.y + t.h)}H${t.x}Z`, fill: C.tab, stroke: C.frame, "stroke-width": 1.2 }),
        text(f.tab.label, C.ink),
        ...f.conditions.flatMap((c) => [backing(c.box), text(c, C.muted)])));
    }

    for (const m of L.messages) {
      const dash = m.dashed ? "6 4" : null;
      out.push(el("g", { class: m.dashed ? "message reply" : "message" },
        el("path", { d: pathData(m.path), fill: "none", stroke: C.line, "stroke-width": 1.5, "stroke-dasharray": dash }),
        arrow(m.arrow),
        m.labelBox ? backing(m.labelBox) : null,
        m.label ? text(m.label, C.ink) : null));
    }

    for (const note of L.notes) {
      const b = note.box;
      const fold = 8;
      out.push(el("g", { class: "note" },
        el("path", { d: `M${b.x} ${b.y}H${n(b.x + b.w - fold)}L${n(b.x + b.w)} ${n(b.y + fold)}V${n(b.y + b.h)}H${b.x}Z`, fill: C.note, stroke: C.noteStroke, "stroke-width": 1 }),
        el("path", { d: `M${n(b.x + b.w - fold)} ${b.y}V${n(b.y + fold)}H${n(b.x + b.w)}`, fill: "none", stroke: C.noteStroke, "stroke-width": 1 }),
        text(note.label, C.ink)));
    }

    for (const p of L.participants) {
      if (p.figure) {
        const f = p.figure;
        out.push(el("g", { class: "participant actor" },
          el("circle", { cx: f.head.x, cy: f.head.y, r: f.head.r, fill: C.box, stroke: C.boxStroke, "stroke-width": 1.5 }),
          ...f.limbs.map((l) => el("line", { x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, stroke: C.boxStroke, "stroke-width": 1.5, "stroke-linecap": "round" })),
          text(p.label, C.ink)));
      } else {
        out.push(el("g", { class: "participant" },
          el("rect", { x: p.box.x, y: p.box.y, width: p.box.w, height: p.box.h, rx: 4, fill: C.box, stroke: C.boxStroke, "stroke-width": 1.2 }),
          text(p.label, C.ink)));
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // State diagrams

  function stateDiagram(L) {
    const out = [];
    for (const t of L.transitions) {
      out.push(el("g", { class: t.back ? "transition back" : "transition" },
        el("path", { d: pathData(t.path), fill: "none", stroke: C.line, "stroke-width": 1.5 }),
        arrow(t.arrow)));
    }
    // Labels go on top of every arrow, on a white backing, so a line passing
    // behind never runs through the words.
    for (const t of L.transitions) {
      if (t.label) out.push(el("g", { class: "transition-label" }, backing(t.labelBox, 3), text(t.label, C.ink)));
    }
    for (const s of L.states) {
      out.push(el("g", { class: "state" },
        el("rect", { x: s.box.x, y: s.box.y, width: s.box.w, height: s.box.h, rx: 10, fill: C.box, stroke: C.boxStroke, "stroke-width": 1.2 }),
        text(s.label, C.ink)));
    }
    if (L.start) out.push(el("circle", { class: "start", cx: L.start.x, cy: L.start.y, r: L.start.r, fill: C.ink }));
    if (L.end) {
      out.push(el("g", { class: "end" },
        el("circle", { cx: L.end.x, cy: L.end.y, r: L.end.r - 0.75, fill: C.paper, stroke: C.ink, "stroke-width": 1.5 }),
        el("circle", { cx: L.end.x, cy: L.end.y, r: L.end.r - 4.5, fill: C.ink })));
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Flowcharts

  function flowchart(L) {
    const out = [];
    // Lanes first, as bands behind everything, each with its name at the start.
    L.lanes.forEach((lane, i) => {
      const b = lane.box;
      const h = lane.head;
      out.push(el("g", { class: "lane" },
        el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, fill: C.lane[i % 2], stroke: C.laneStroke, "stroke-width": 1 }),
        el("rect", { x: h.x, y: h.y, width: h.w, height: h.h, fill: C.laneHead, stroke: C.laneStroke, "stroke-width": 1 }),
        text(lane.label, C.ink)));
    });
    for (const e of L.edges) {
      out.push(el("g", { class: e.back ? "edge back" : "edge" },
        el("path", { d: pathData(e.path), fill: "none", stroke: C.line, "stroke-width": 1.5 }),
        arrow(e.arrow)));
    }
    // Branch labels sit on their arrows, on a white backing.
    for (const e of L.edges) {
      if (e.label) out.push(el("g", { class: "edge-label" }, backing(e.labelBox, 3), text(e.label, C.ink)));
    }
    for (const node of L.nodes) {
      const b = node.box;
      let shape;
      if (node.shape === "decision") {
        const cx = n(b.x + b.w / 2);
        const cy = n(b.y + b.h / 2);
        shape = el("path", { d: `M${cx} ${b.y}L${n(b.x + b.w)} ${cy}L${cx} ${n(b.y + b.h)}L${b.x} ${cy}Z`, fill: C.decision, stroke: C.decisionStroke, "stroke-width": 1.2, "stroke-linejoin": "round" });
      } else if (node.shape === "step") {
        shape = el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: 4, fill: C.box, stroke: C.boxStroke, "stroke-width": 1.2 });
      } else {
        shape = el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: n(b.h / 2), fill: C.terminal, stroke: C.terminalStroke, "stroke-width": 1.5 });
      }
      out.push(el("g", { class: `node ${node.shape}` }, shape, text(node.label, C.ink)));
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Shared pieces

  function text(block, fill) {
    return el("text", {
      "font-size": block.size,
      "font-weight": block.bold ? 700 : null,
      "text-anchor": block.anchor === "middle" ? "middle" : null,
      fill,
    }, ...block.lines.map((l) => el("tspan", { x: l.x, y: l.y }, l.text)));
  }

  function backing(box, radius) {
    return el("rect", { x: box.x, y: box.y, width: box.w, height: box.h, rx: radius || null, fill: C.paper });
  }

  function arrow(a) {
    const points = a.points.map((p) => p.join(",")).join(" ");
    return a.open
      ? el("polyline", { points, fill: "none", stroke: C.line, "stroke-width": 1.5, "stroke-linejoin": "round", "stroke-linecap": "round" })
      : el("polygon", { points, fill: C.line, stroke: C.line, "stroke-width": 1, "stroke-linejoin": "round" });
  }

  function pathData(path) {
    return path.map(([op, ...nums]) => op + nums.map(n).join(" ")).join("");
  }

  function n(v) {
    return String(Math.round(v * 10) / 10);
  }

  // ---------------------------------------------------------------------------
  // Mermaid

  // Mermaid text for a parsed diagram without errors. Names become short
  // ids (P1, S1, N1), so any wording is safe, and labels are quoted with
  // Mermaid's own escapes for the characters that would end them.
  function toMermaid(d) {
    if (!d || typeof d !== "object") return "";
    const lines = [];
    const q = (s) => `"${mermaidText(s)}"`;
    if (d.title) lines.push("---", `title: ${q(d.title)}`, "---");
    if (d.type === "flowchart") {
      lines.push(`flowchart ${d.direction === "LR" ? "LR" : "TD"}`);
      const id = new Map(d.nodes.map((node, i) => [node.id, `N${i + 1}`]));
      const shapeOf = (node) => {
        const t = q(node.label);
        if (node.shape === "decision") return `${id.get(node.id)}{${t}}`;
        if (node.shape === "step") return `${id.get(node.id)}[${t}]`;
        return `${id.get(node.id)}([${t}])`;
      };
      if (d.lanes.length) {
        d.lanes.forEach((lane, i) => {
          lines.push(`  subgraph L${i + 1}[${q(lane.label)}]`);
          for (const node of d.nodes) if (node.lane === lane.id) lines.push(`    ${shapeOf(node)}`);
          lines.push("  end");
        });
      } else {
        for (const node of d.nodes) lines.push(`  ${shapeOf(node)}`);
      }
      for (const e of d.edges) lines.push(`  ${id.get(e.from)} -->${e.text ? `|${q(e.text)}|` : ""} ${id.get(e.to)}`);
      return lines.join("\n");
    }
    if (d.type === "state") {
      lines.push("stateDiagram-v2");
      if (d.direction === "TB") lines.push("  direction TB");
      else lines.push("  direction LR");
      const id = new Map(d.states.map((s, i) => [s.id, `S${i + 1}`]));
      for (const s of d.states) lines.push(`  state ${q(s.label)} as ${id.get(s.id)}`);
      const end = (x) => (id.has(x) ? id.get(x) : "[*]");
      for (const t of d.transitions) lines.push(`  ${end(t.from)} --> ${end(t.to)}${t.text ? ` : ${mermaidLabel(t.text)}` : ""}`);
      return lines.join("\n");
    }
    lines.push("sequenceDiagram");
    const id = new Map(d.participants.map((p, i) => [p.id, `P${i + 1}`]));
    for (const p of d.participants) lines.push(`  ${p.kind === "actor" ? "actor" : "participant"} ${id.get(p.id)} as ${mermaidLabel(p.label)}`);
    const walk = (items, depth) => {
      const pad = "  ".repeat(depth);
      for (const it of items) {
        if (it.kind === "message") {
          // Numbers are in the text already, so Mermaid's autonumber isn't needed.
          lines.push(`${pad}${id.get(it.from)}${it.dashed ? "-->>" : "->>"}${id.get(it.to)}: ${mermaidLabel(it.text)}`);
        } else if (it.kind === "note") {
          const where = it.position === "over" ? "over" : `${it.position} of`;
          lines.push(`${pad}Note ${where} ${it.over.map((x) => id.get(x)).join(",")}: ${mermaidLabel(it.text)}`);
        } else {
          const next = { alt: "else", par: "and", critical: "option" }[it.type] || "else";
          it.sections.forEach((s, i) => {
            const cond = mermaidLabel(s.condition);
            lines.push(`${pad}${i === 0 ? it.type : next}${cond ? ` ${cond}` : ""}`);
            walk(s.items, depth + 1);
          });
          lines.push(`${pad}end`);
        }
      }
    };
    walk(d.items, 1);
    return lines.join("\n");
  }

  // Text inside Mermaid's quotes: a quote or a line break would end it, and
  // # starts one of Mermaid's character codes, so those are written as codes.
  function mermaidText(s) {
    return String(s == null ? "" : s)
      .replace(/#/g, "#35;")
      .replace(/"/g, "#quot;")
      .replace(/\n/g, "<br>");
  }

  // Text after a colon in a message, note, transition or block condition,
  // which Mermaid doesn't quote. A semicolon ends a statement there, and
  // # starts a character code.
  function mermaidLabel(s) {
    return String(s == null ? "" : s)
      .replace(/[#;]/g, (c) => (c === "#" ? "#35;" : "#59;"))
      .replace(/\n/g, "<br>")
      .trim();
  }

  // ---------------------------------------------------------------------------
  // Output

  function toSvgString(tree) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n${serialize(tree)}\n`;
  }

  function serialize(t) {
    if (typeof t === "string") return escapeXml(t);
    const attrs = Object.entries(t.attrs).map(([k, v]) => ` ${k}="${escapeXml(String(v)).replace(/"/g, "&quot;")}"`).join("");
    if (!t.children.length) return `<${t.tag}${attrs}/>`;
    // One element per line, for a file people can read; text stays inline.
    const sep = t.children.some((c) => typeof c === "string") || t.tag === "text" ? "" : "\n";
    return `<${t.tag}${attrs}>${sep}${t.children.map(serialize).join(sep)}${sep}</${t.tag}>`;
  }

  // Escapes &, < and > (attributes also escape ", see serialize) and drops
  // characters that are not allowed in XML at all, so any text makes a
  // valid file.
  function escapeXml(s) {
    return s
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "$1")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function toDom(t, doc) {
    if (typeof t === "string") return doc.createTextNode(t);
    const node = doc.createElementNS(SVG_NS, t.tag);
    for (const [k, v] of Object.entries(t.attrs)) {
      // createElementNS already puts the element in the SVG namespace.
      if (k !== "xmlns") node.setAttribute(k, String(v));
    }
    for (const c of t.children) node.append(toDom(c, doc));
    return node;
  }

  return { render, toSvgString, toDom, toMermaid, SVG_NS };
});
