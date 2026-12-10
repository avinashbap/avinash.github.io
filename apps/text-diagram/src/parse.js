/*
 * Parser for Text to Diagram: a small, forgiving text format for sequence
 * diagrams and state diagrams.
 *
 * parse(text) returns a sequence diagram or a state diagram.
 *
 *   Sequence diagram
 *   {
 *     type: "sequence",
 *     title: string | null,
 *     participants: [ { id, label, kind: "participant" | "actor", line } ],
 *                     in order of first appearance
 *     items: [ Item ] in order, where an Item is one of
 *       { kind: "message", from, to, text, dashed, line, number }
 *           from and to are participant ids; from === to is a self-message;
 *           number is set after "autonumber", and the text then starts with it
 *       { kind: "note", position: "over" | "left" | "right", over: [id, ...], text, line }
 *       { kind: "block", type: "alt" | "opt" | "loop" | "par" | "critical" | "break", line,
 *         sections: [ { condition, line, items: [Item] } ] }
 *           alt gets one more section for each else, par for each and,
 *           critical for each option
 *     errors: [ { line, message } ]
 *     skipped: [ { line, word, text } ]   lines read but not drawn, such as
 *           Mermaid's activate and rect, so the page can say what was left out
 *   }
 *
 *   State diagram (the text starts with "state diagram", or uses [*])
 *   {
 *     type: "state",
 *     title: string | null,
 *     direction: "LR" | "TB",   left to right (the default) or top to bottom
 *     states: [ { id, label, line } ], in order of first appearance, without [*]
 *     transitions: [ { from, to, text, line } ],
 *           from is START for "[*] -> X", to is END for "X -> [*]"
 *     errors: [ { line, message } ]
 *     skipped: [ { line, word, text } ]
 *   }
 *
 * Text written for Mermaid or PlantUML mostly works as it is: comments (# and
 * %%), @startuml and @enduml, Markdown code fences and a front-matter block
 * with a title are read without a word. Lines that only style or animate a
 * diagram (activate, deactivate, rect, box, skinparam and the like) are
 * skipped and listed in skipped, and the rest is still drawn.
 *
 * Lines are numbered from 1. When there are errors, the rest of the result is
 * whatever could be read, but callers should not draw it: a half-read diagram
 * can look right and be wrong. Text keeps the writer's words; a typed "\n"
 * (backslash, n) becomes a line break.
 *
 * Names are matched loosely: "Web shop", "web shop" and "Web  Shop" are the
 * same participant, because a diagram that splits on a typo is never what the
 * writer meant.
 *
 * Runs in the browser (window.TextDiagram.parse) and in Node (require).
 * It makes no network requests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TextDiagram = Object.assign(root.TextDiagram || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const START = "[*]start";
  const END = "[*]end";

  // Generous limits that keep the layout fast and the page responsive. A
  // diagram beyond them is too big to read anyway.
  const LIMITS = { chars: 50000, participants: 40, items: 800, depth: 10, states: 120, transitions: 400 };

  // Arrows. ->> and -->> are accepted too, so text written for other tools
  // mostly works as it is.
  const ARROW = /^(.+?)\s*(-->>|-->|->>|->)\s*(.+?)\s*(?::\s*(.*))?$/;
  const HEADER = /^(sequence|state)\s*diagram(?:-v2)?$/i;
  const TITLE = /^title(?:\s*:\s*|\s+|$)(.*)$/i;
  const DECLARE = /^(participant|actor|state)(?:\s+(.*))?$/i;
  const NOTE = /^note\b\s*(.*)$/i;
  const DIRECTION = /^direction\b\s*(.*)$/i;
  const BLOCK = /^(alt|opt|loop|par|critical|break)\b\s*(.*)$/i;
  // The words that start another section of a block, and the blocks they
  // belong to: "and" in par (Mermaid), "option" in critical, and "else" in
  // alt, and in par as PlantUML writes it.
  const SECTION = /^(else|and|option)\b\s*(.*)$/i;
  const SECTION_OF = { else: ["alt", "par"], and: ["par"], option: ["critical"] };
  const SECTION_HOME = { else: "alt", and: "par", option: "critical" };
  // Groups that only colour or box things in. Their contents are drawn, the
  // group isn't, and their "end" still has to close them.
  const GROUP = /^(rect|box)\b\s*(.*)$/i;
  const BLOCK_END = /^end(?:\s+(?:alt|opt|loop|par|critical|break|rect|box|group))?$/i;
  const AUTONUMBER = /^autonumber\b\s*(.*)$/i;
  // Lines from other tools that only style, animate or link a sequence
  // diagram. They are skipped with a note, and everything else is drawn.
  const SKIP_SEQUENCE = /^(activate|deactivate|destroy|autoactivate|links?|properties|details|skinparam|hide|show|newpage|ref)\b|^={2,}.*={2,}$|^\.{3,}|^\|{3}/i;
  const SKIP_STATE = /^(classDef|class|style|skinparam|hide|show|scale)\b/i;
  // Diagram kinds this tool doesn't draw, named so the message can say so.
  const OTHER_KINDS = /^(flowchart|graph|classDiagram|erDiagram|gantt|pie|journey|gitGraph|mindmap|timeline|quadrantChart|requirementDiagram|C4\w*)\b/i;
  const DIRECTIONS = {
    lr: "LR", "left to right": "LR", "left-to-right": "LR", horizontal: "LR",
    tb: "TB", td: "TB", "top to bottom": "TB", "top-to-bottom": "TB", vertical: "TB",
  };

  function parse(input) {
    const text = String(input == null ? "" : input).replace(/^﻿/, "");
    const prepared = prepare(text.split(/\r\n|\r|\n/));
    const lines = prepared.lines;
    const type = detectType(lines);
    const errors = [];
    if (text.length > LIMITS.chars) {
      errors.push({ line: 1, message: `This text is ${text.length.toLocaleString("en-US")} characters long. The limit is ${LIMITS.chars.toLocaleString("en-US")}, so split it into smaller diagrams.` });
      return type === "state" ? stateResult(null, "LR", [], [], errors, []) : sequenceResult(null, [], [], errors, []);
    }
    return type === "state" ? parseState(lines, errors, prepared.title) : parseSequence(lines, errors, prepared.title);
  }

  // Cleans every line and blanks the ones that are never drawn: comments
  // (# and Mermaid's %%), PlantUML's @startuml and @enduml, Markdown code
  // fences, and a front-matter block between two --- lines at the top, as
  // Mermaid writes it. A "title:" in the front matter is kept.
  function prepare(raw) {
    const lines = raw.map((l) => clean(l).trim());
    let title = null;
    const first = lines.findIndex((t) => t !== "");
    if (first >= 0 && /^-{3,}$/.test(lines[first])) {
      const close = lines.findIndex((t, i) => i > first && /^-{3,}$/.test(t));
      if (close > first) {
        for (let i = first; i <= close; i++) {
          const m = lines[i].match(/^title\s*:\s*(.*)$/i);
          if (m && unquote(m[1])) title = text(unquote(m[1]));
          lines[i] = "";
        }
      }
    }
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i];
      if (t.startsWith("#") || t.startsWith("%%") || /^@(start|end)[a-z]*\b/i.test(t) || t.startsWith("```")) lines[i] = "";
    }
    return { lines, title };
  }

  // A state diagram says so on its first line, or uses [*] for the start and
  // end dots, or declares a state. Everything else is a sequence diagram.
  function detectType(lines) {
    for (const t of lines) {
      if (!t || TITLE.test(t)) continue;
      const head = t.match(HEADER);
      if (head) return head[1].toLowerCase();
      break;
    }
    for (const t of lines) {
      if (t.includes("[*]")) return "state";
      if (/^state\s/i.test(t) && !hasArrow(t)) return "state";
      if (/^direction\s/i.test(t)) return "state";
    }
    return "sequence";
  }

  // ---------------------------------------------------------------------------
  // Sequence diagrams

  function parseSequence(lines, errors, frontTitle) {
    let title = frontTitle || null;
    const people = names(LIMITS.participants);
    const root = [];
    // Open blocks, { block, section }, and open groups, { group, line },
    // which are closed by "end" like blocks but aren't drawn.
    const stack = [];
    const skipped = [];
    let itemCount = 0;
    let tooMany = false;
    // autonumber: messages after it are numbered, from start, by step.
    const numbers = { on: false, started: false, next: 1, step: 1 };

    const current = () => {
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].section) return stack[i].section.items;
      return root;
    };
    const add = (item) => {
      if (++itemCount > LIMITS.items) {
        if (!tooMany) errors.push({ line: item.line, message: `This diagram has more than ${LIMITS.items} messages and notes. Split it into smaller diagrams.` });
        tooMany = true;
        return;
      }
      current().push(item);
    };
    const person = (name, line) => {
      const p = people.use(name, line, { kind: "participant" });
      if (!p && !people.full) {
        people.full = true;
        errors.push({ line, message: `A diagram can have up to ${LIMITS.participants} participants. Split it into smaller diagrams.` });
      }
      return p ? p.id : null;
    };

    lines.forEach((t, i) => {
      const line = i + 1;
      if (!t) return;
      let m;

      if ((m = t.match(HEADER))) {
        if (m[1].toLowerCase() !== "sequence") errors.push({ line, message: `"${t}" has to be the first line. Put it at the top to make a state diagram.` });
        return;
      }
      if ((m = t.match(TITLE))) {
        if (!m[1].trim()) errors.push({ line, message: 'Add the title text after "title", for example: title Placing an order' });
        else title = text(m[1]);
        return;
      }
      // Mermaid's "create participant X" declares X where it is first used,
      // which here is the same as declaring it.
      if (/^create\s+(participant|actor)\b/i.test(t)) t = t.replace(/^create\s+/i, "");
      if ((m = t.match(DECLARE)) && m[1].toLowerCase() !== "state" && !hasArrow(m[2] || "")) {
        const kind = m[1].toLowerCase();
        const d = declaration(m[2] || "");
        if (!d) {
          errors.push({ line, message: `Add a name after "${kind}", for example: ${kind} Customer` });
          return;
        }
        const p = people.declare(d, line, { kind });
        if (!p && !people.full) {
          people.full = true;
          errors.push({ line, message: `A diagram can have up to ${LIMITS.participants} participants. Split it into smaller diagrams.` });
        }
        return;
      }
      if ((m = t.match(NOTE)) && (/^(over|left|right)\b/i.test(m[1]) || !hasArrow(m[1]))) {
        const note = readNote(m[1], line, errors);
        if (!note) return;
        const ids = note.names.map((n) => person(n, line));
        if (ids.includes(null)) return;
        add({ kind: "note", position: note.position, over: ids, text: note.text, line });
        return;
      }
      if (DIRECTION.test(t) && !ARROW.test(t)) {
        errors.push({ line, message: '"direction" works in state diagrams only. Start the text with "state diagram" to make one.' });
        return;
      }

      if ((m = t.match(ARROW))) {
        const msg = readArrow(m, line, errors);
        if (!msg) return;
        const from = person(msg.from, line);
        const to = person(msg.to, line);
        if (from === null || to === null) return;
        const item = { kind: "message", from, to, text: msg.text, dashed: msg.dashed, line };
        if (numbers.on) {
          item.number = numbers.next;
          item.text = msg.text ? `${numbers.next}. ${msg.text}` : String(numbers.next);
          numbers.next += numbers.step;
        }
        add(item);
        return;
      }

      if ((m = t.match(AUTONUMBER))) {
        const rest = m[1].trim();
        if (/^(off|stop)\b/i.test(rest)) numbers.on = false;
        else {
          const start = rest.match(/^(\d{1,9})(?:\s+(\d{1,9}))?\b/);
          if (start) {
            numbers.next = Number(start[1]);
            numbers.step = start[2] ? Math.max(1, Number(start[2])) : 1;
          } else if (!numbers.started || !/^resume\b/i.test(rest)) {
            numbers.next = numbers.started ? numbers.next : 1;
          }
          numbers.on = true;
          numbers.started = true;
        }
        return;
      }

      if ((m = t.match(BLOCK))) {
        if (stack.length >= LIMITS.depth) {
          errors.push({ line, message: `Blocks can be nested up to ${LIMITS.depth} deep.` });
          return;
        }
        const type = m[1].toLowerCase();
        const block = { kind: "block", type, line, sections: [{ condition: text(m[2]), line, items: [] }] };
        add(block);
        stack.push({ block, section: block.sections[0] });
        return;
      }
      if ((m = t.match(GROUP))) {
        if (stack.length >= LIMITS.depth) {
          errors.push({ line, message: `Blocks can be nested up to ${LIMITS.depth} deep.` });
          return;
        }
        const word = m[1].toLowerCase();
        stack.push({ group: word, line });
        skipped.push({ line, word, text: t });
        return;
      }
      if ((m = t.match(SECTION))) {
        const word = m[1].toLowerCase();
        const top = stack[stack.length - 1];
        const home = SECTION_HOME[word];
        if (!top) errors.push({ line, message: `"${word}" has to be inside ${article(home)} "${home}" block. Start one with: ${home} condition` });
        else if (top.group) errors.push({ line, message: `"${word}" can't go straight inside "${top.group}" from line ${top.line}. Close the ${top.group} with "end" first.` });
        else if (!SECTION_OF[word].includes(top.block.type)) errors.push({ line, message: `"${word}" works inside "${home}" only, and this is inside "${top.block.type}" from line ${top.block.line}.` });
        else {
          const section = { condition: text(m[2]), line, items: [] };
          top.block.sections.push(section);
          top.section = section;
        }
        return;
      }
      if (BLOCK_END.test(t)) {
        if (!stack.length) errors.push({ line, message: '"end" has no block to close. Blocks start with alt, opt, loop, par, critical or break.' });
        else stack.pop();
        return;
      }

      if ((m = t.match(SKIP_SEQUENCE))) {
        skipped.push({ line, word: (m[1] || t.match(/^[=.|]+/)[0]).toLowerCase(), text: t });
        return;
      }
      if (line === firstLine(lines) && (m = t.match(OTHER_KINDS))) {
        errors.push({ line, message: `This tool draws sequence and state diagrams, so it can't draw "${m[1]}". Start with "sequenceDiagram" or "state diagram" instead.` });
        return;
      }

      errors.push({ line, message: `I couldn't read "${shorten(t)}". A message looks like: Customer -> Shop: Place order` });
    });

    for (const open of stack) {
      if (open.group) errors.push({ line: open.line, message: `This "${open.group}" has no matching "end". Add a line with just: end` });
      else errors.push({ line: open.block.line, message: `This "${open.block.type}" block has no matching "end". Add a line with just: end` });
    }
    errors.sort((a, b) => a.line - b.line);
    return sequenceResult(title, people.list, root, errors, skipped);
  }

  function firstLine(lines) {
    return lines.findIndex((t) => t !== "") + 1;
  }

  function article(word) {
    return /^[aeiou]/i.test(word) ? "an" : "a";
  }

  // note over A: text, note over A, B: text, note left of A: text, note right of A: text
  function readNote(rest, line, errors) {
    const m = rest.match(/^(over|left\s+of|right\s+of|left|right)\s+([^:]+?)\s*(?::\s*(.*))?$/i);
    if (!m) {
      errors.push({ line, message: 'A note needs a place and a participant, for example: note over Customer: text, or note left of Shop: text' });
      return null;
    }
    const position = m[1].toLowerCase().split(/\s+/)[0];
    const names = m[2].split(",").map((s) => unquote(s)).filter(Boolean);
    if (m[3] === undefined || !m[3].trim()) {
      errors.push({ line, message: `This note has no text. Add it after a colon, for example: note ${position === "over" ? "over" : `${position} of`} ${names[0] || "Customer"}: text` });
      return null;
    }
    if (!names.length) {
      errors.push({ line, message: "This note doesn't say which participant it belongs to." });
      return null;
    }
    if (position !== "over" && names.length > 1) {
      errors.push({ line, message: `"note ${position} of" takes one participant. Use "note over ${names.join(", ")}" to span several.` });
      return null;
    }
    return { position, names, text: text(m[3]) };
  }

  function sequenceResult(title, participants, items, errors, skipped) {
    return { type: "sequence", title, participants, items, errors, skipped };
  }

  // ---------------------------------------------------------------------------
  // State diagrams

  function parseState(lines, errors, frontTitle) {
    let title = frontTitle || null;
    let direction = "LR";
    const states = names(LIMITS.states);
    const transitions = [];
    const skipped = [];
    let tooMany = false;

    const state = (name, line) => {
      const s = states.use(name, line, {});
      if (!s && !states.full) {
        states.full = true;
        errors.push({ line, message: `A diagram can have up to ${LIMITS.states} states. Split it into smaller diagrams.` });
      }
      return s ? s.id : null;
    };

    lines.forEach((t, i) => {
      const line = i + 1;
      if (!t) return;
      let m;

      if ((m = t.match(HEADER))) {
        if (m[1].toLowerCase() !== "state") errors.push({ line, message: `"${t}" has to be the first line, and this text reads as a state diagram because it uses [*] or "state".` });
        return;
      }
      if ((m = t.match(TITLE))) {
        if (!m[1].trim()) errors.push({ line, message: 'Add the title text after "title", for example: title Leave request' });
        else title = text(m[1]);
        return;
      }
      if ((m = t.match(DIRECTION)) && !ARROW.test(t)) {
        const value = DIRECTIONS[m[1].trim().toLowerCase().replace(/\s+/g, " ")];
        if (!value) errors.push({ line, message: 'Use "direction left-to-right" or "direction top-to-bottom".' });
        else direction = value;
        return;
      }
      if ((m = t.match(DECLARE)) && m[1].toLowerCase() === "state" && !hasArrow(m[2] || "")) {
        const d = declaration(m[2] || "");
        if (!d) errors.push({ line, message: 'Add a name after "state", for example: state Draft' });
        else if (d.label === "[*]") errors.push({ line, message: "[*] is the start or end dot, so it can't be declared as a state." });
        else if (!states.declare(d, line, {}) && !states.full) {
          states.full = true;
          errors.push({ line, message: `A diagram can have up to ${LIMITS.states} states. Split it into smaller diagrams.` });
        }
        return;
      }
      if ((m = t.match(ARROW))) {
        const tr = readArrow(m, line, errors);
        if (!tr) return;
        const startDot = tr.from === "[*]";
        const endDot = tr.to === "[*]";
        if (startDot && endDot) {
          errors.push({ line, message: "[*] -> [*] goes from the start straight to the end. Put a state between them." });
          return;
        }
        const from = startDot ? START : state(tr.from, line);
        const to = endDot ? END : state(tr.to, line);
        if (from === null || to === null) return;
        if (transitions.length >= LIMITS.transitions) {
          if (!tooMany) errors.push({ line, message: `A diagram can have up to ${LIMITS.transitions} transitions. Split it into smaller diagrams.` });
          tooMany = true;
          return;
        }
        transitions.push({ from, to, text: tr.text, line });
        return;
      }
      if ((m = t.match(SKIP_STATE))) {
        skipped.push({ line, word: m[1].toLowerCase(), text: t });
        return;
      }
      if (/^(note|participant|actor|alt|opt|loop|par|critical|break|else|and|option|end|autonumber|activate|deactivate)\b/i.test(t)) {
        const word = t.split(/\s/)[0].toLowerCase();
        errors.push({ line, message: `"${word}" works in sequence diagrams only. In a state diagram, write transitions like: Draft -> Submitted: submit` });
        return;
      }
      errors.push({ line, message: `I couldn't read "${shorten(t)}". A transition looks like: Draft -> Submitted: submit` });
    });

    return stateResult(title, direction, states.list, transitions, errors, skipped);
  }

  function stateResult(title, direction, states, transitions, errors, skipped) {
    return { type: "state", title, direction, states, transitions, errors, skipped };
  }

  // ---------------------------------------------------------------------------
  // Shared helpers

  // Splits "A -> B: text" (already matched by ARROW) and checks both ends.
  function readArrow(m, line, errors) {
    const from = unquote(m[1]);
    // Mermaid's A->>+B and B-->>-A also switch an activation bar on or off.
    // The bars aren't drawn, so the + or - is dropped and the message kept.
    const to = unquote(m[3].replace(/^[+-]\s*(?=\S)/, ""));
    if (/-+>/.test(to) || /-+>/.test(from)) {
      errors.push({ line, message: "Put one arrow on each line. Split this into two lines." });
      return null;
    }
    if (!from || !to) {
      errors.push({ line, message: `This arrow needs a name on both sides, for example: Customer -> Shop: Place order` });
      return null;
    }
    return { from, to, text: text(m[4] || ""), dashed: m[2].startsWith("--") };
  }

  // Keeps the participants or states in order of first appearance. Each one
  // can be found by its alias and by its label.
  function names(max) {
    const list = [];
    const byKey = new Map();
    const api = {
      list,
      full: false,
      find: (name) => byKey.get(key(name)) || null,
      // A name used in a message or transition. Creates it the first time.
      use(name, line, extra) {
        const found = api.find(name);
        if (found) return found;
        return api.create({ label: text(name), alias: null }, line, extra);
      },
      // participant X, actor "Long name" as X, state "Long name" as X
      declare(d, line, extra) {
        const found = (d.alias && api.find(d.alias)) || api.find(d.label);
        if (found) {
          // Declaring after use is fine: it can rename a participant or turn
          // it into an actor, and it keeps its place in the order.
          if (d.alias) {
            byKey.set(key(d.alias), found);
            found.label = d.label;
          }
          if (!byKey.has(key(d.label))) byKey.set(key(d.label), found);
          if (extra.kind) found.kind = extra.kind;
          return found;
        }
        return api.create(d, line, extra);
      },
      create(d, line, extra) {
        if (list.length >= max) return null;
        const id = key(d.alias || d.label);
        const item = Object.assign({ id, label: d.label }, extra, { line });
        list.push(item);
        byKey.set(id, item);
        if (!byKey.has(key(d.label))) byKey.set(key(d.label), item);
        return item;
      },
    };
    return api;
  }

  // The part after "participant", "actor" or "state". The quoted side is
  // always the name shown; without quotes, Mermaid's order is used, with the
  // short id first:
  //   Name | "Long name"
  //   "Long name" as P        P as "Long name"        (PlantUML, and this tool)
  //   A as Alice              A as Alice Smith        (Mermaid: id, then the name shown)
  //   Long name as P          a name with spaces can't be an id, so it is the one shown
  function declaration(rest) {
    const s = rest.trim();
    const Q = '"[^"]*"|“[^”]*”';
    let label = null;
    let alias = null;
    let m;
    if ((m = s.match(new RegExp(`^(${Q})\\s+as\\s+(.+)$`, "i")))) [label, alias] = [m[1], m[2]];
    else if ((m = s.match(new RegExp(`^(.+?)\\s+as\\s+(${Q})$`, "i")))) [label, alias] = [m[2], m[1]];
    else if ((m = s.match(/^(\S+)\s+as\s+(.+)$/i))) [label, alias] = [m[2], m[1]];
    else if ((m = s.match(/^(.+)\s+as\s+(\S+)$/i))) [label, alias] = [m[1], m[2]];
    if (m) {
      label = text(unquote(label));
      alias = unquote(alias);
      if (!label || !alias) return null;
      return { label, alias };
    }
    label = text(unquote(s));
    return label ? { label, alias: null } : null;
  }

  // "Actor -> Shop: hi" is a message from a participant called Actor, not a
  // declaration, so keyword lines with an arrow (outside quotes) are messages.
  function hasArrow(s) {
    return /-+>/.test(String(s).replace(/"[^"]*"|“[^”]*”/g, ""));
  }

  function isQuoted(s) {
    return /^"[^"]*"$|^“[^”]*”$/.test(s);
  }

  function unquote(s) {
    const t = String(s).trim();
    const inner = isQuoted(t) ? t.slice(1, -1) : t;
    return inner.replace(/\s+/g, " ").trim();
  }

  // Display text: a typed \n becomes a line break.
  function text(s) {
    return String(s || "")
      .trim()
      .replace(/\\n/g, "\n")
      .split("\n")
      .map((part) => part.trim())
      .join("\n");
  }

  // Characters that can't appear in an SVG file (control characters) are
  // dropped, and tabs become spaces.
  function clean(s) {
    return s.replace(/\t/g, " ").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F￾￿]/g, "");
  }

  function key(name) {
    return unquote(String(name).replace(/\\n/g, " ")).toLowerCase();
  }

  function shorten(s) {
    return s.length > 60 ? `${s.slice(0, 57)}...` : s;
  }

  return { parse, START, END, LIMITS };
});
