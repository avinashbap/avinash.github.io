/*
 * The scoring methods, the ranking, the checks, the Value vs Effort chart
 * layout, the exports, the paste import and saving in this browser. Pure
 * functions with no DOM.
 *
 * A board is:
 *   { name: "", method: "rice" | "wsjf" | "moscow" | "value-effort",
 *     items: [{ name, reach, impact, confidence, effort,
 *               value, time, risk, size, moscow }] }
 * Every field except name and moscow holds the text the person typed, so
 * "80%" stays "80%" and a blank stays blank. Numbers are read when scoring.
 *
 * Runs in the browser (window.Prio) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Prio = Object.assign(root.Prio || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const FIELDS = ["reach", "impact", "confidence", "effort", "value", "time", "risk", "size"];
  const IMPACTS = [0.25, 0.5, 1, 2, 3];
  const FIBONACCI = [1, 2, 3, 5, 8, 13, 20];
  const MOSCOW = ["must", "should", "could", "wont"];
  const MOSCOW_LABEL = { must: "Must have", should: "Should have", could: "Could have", wont: "Won't have this time" };
  const MUST_LIMIT = 0.6;
  const MAX_ITEMS = 300;

  const LABELS = {
    name: "Item",
    reach: "Reach",
    impact: "Impact",
    confidence: "Confidence %",
    effort: "Effort",
    value: "Value",
    time: "Time criticality",
    risk: "Risk reduction or opportunity",
    size: "Job size",
    moscow: "MoSCoW",
  };

  const METHODS = {
    rice: {
      id: "rice",
      label: "RICE",
      fields: ["reach", "impact", "confidence", "effort"],
      formula: "Reach × Impact × Confidence ÷ Effort",
    },
    wsjf: {
      id: "wsjf",
      label: "WSJF",
      fields: ["value", "time", "risk", "size"],
      formula: "(Business value + Time criticality + Risk reduction) ÷ Job size",
    },
    moscow: {
      id: "moscow",
      label: "MoSCoW",
      fields: ["moscow", "effort"],
      formula: "Must, then Should, then Could, then Won't",
    },
    "value-effort": {
      id: "value-effort",
      label: "Value vs Effort",
      fields: ["value", "effort"],
      formula: "Value ÷ Effort, placed on a 2×2 chart",
    },
  };
  const METHOD_IDS = Object.keys(METHODS);

  // Column names a pasted header row may use.
  const ALIASES = {
    name: ["item", "name", "title", "feature", "request", "story", "backlog item", "task", "idea"],
    reach: ["reach", "r"],
    impact: ["impact", "i"],
    confidence: ["confidence", "confidence %", "conf", "c"],
    effort: ["effort", "e", "cost", "estimate", "person-weeks", "person weeks", "days"],
    value: ["value", "business value", "user-business value", "user business value", "bv"],
    time: ["time criticality", "time", "urgency", "tc"],
    risk: ["risk reduction", "risk reduction or opportunity", "risk reduction / opportunity enablement", "opportunity", "risk", "rr", "rr|oe", "rroe"],
    size: ["job size", "size", "js", "story points", "points"],
    moscow: ["moscow", "priority", "category", "must/should/could/won't"],
  };

  const STORAGE_KEY = "avinashba.prioritization.v1";
  const STORAGE_VERSION = 1;

  // ---------------------------------------------------------------------------
  // Model

  function blankItem() {
    return { name: "", reach: "", impact: "", confidence: "", effort: "", value: "", time: "", risk: "", size: "", moscow: "" };
  }

  function blankBoard(method) {
    return { name: "", method: METHODS[method] ? method : "rice", items: [blankItem(), blankItem(), blankItem()] };
  }

  function normalizeItem(raw) {
    const it = isObject(raw) ? raw : {};
    const out = blankItem();
    out.name = text(it.name, 200);
    for (const f of FIELDS) out[f] = text(it[f], 20);
    out.moscow = readMoscow(it.moscow) || "";
    return out;
  }

  function normalize(board) {
    const b = isObject(board) ? board : {};
    return {
      name: text(b.name, 200),
      method: METHODS[b.method] ? b.method : "rice",
      items: (Array.isArray(b.items) ? b.items : []).slice(0, MAX_ITEMS).map(normalizeItem),
    };
  }

  function addItem(board) {
    const b = normalize(board);
    if (b.items.length < MAX_ITEMS) b.items.push(blankItem());
    return b;
  }

  function removeItem(board, i) {
    const b = normalize(board);
    b.items.splice(i, 1);
    return b;
  }

  function moveItem(board, i, step) {
    const b = normalize(board);
    const j = i + step;
    if (i < 0 || j < 0 || i >= b.items.length || j >= b.items.length) return b;
    [b.items[i], b.items[j]] = [b.items[j], b.items[i]];
    return b;
  }

  function setField(board, i, field, value) {
    const b = normalize(board);
    if (!b.items[i] || !(field === "name" || field === "moscow" || FIELDS.includes(field))) return b;
    b.items[i][field] = field === "moscow" ? readMoscow(value) || "" : text(value, field === "name" ? 200 : 20);
    return b;
  }

  function isUsed(item) {
    return Boolean(item.name || FIELDS.some((f) => item[f] !== "") || item.moscow);
  }

  function itemLabel(item, i) {
    return item.name || `Item ${i + 1}`;
  }

  // ---------------------------------------------------------------------------
  // Reading values

  // A number typed by a person: "1,200", " 8 ", "80%". Blank is null, and
  // anything else that isn't a number is NaN.
  function readNumber(value) {
    const s = String(value == null ? "" : value).trim().replace(/,(?=\d{3}\b)/g, "").replace(/%$/, "").trim();
    if (s === "") return null;
    if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }

  // Confidence as a share from 0 to 1. "80", "80%" and "0.8" all mean 80%.
  function readConfidence(value) {
    const raw = String(value == null ? "" : value).trim();
    const n = readNumber(raw);
    if (n === null || Number.isNaN(n)) return n;
    if (!raw.endsWith("%") && n > 0 && n <= 1 && !Number.isInteger(n)) return n;
    return n / 100;
  }

  function readMoscow(value) {
    const s = String(value == null ? "" : value).trim().toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ");
    if (!s) return "";
    if (/^(m|must|must have|must-have)$/.test(s)) return "must";
    if (/^(s|should|should have|should-have)$/.test(s)) return "should";
    if (/^(c|could|could have|could-have|nice to have)$/.test(s)) return "could";
    if (/^(w|wont|will not|wont have|wont have this time|not now)$/.test(s)) return "wont";
    return null;
  }

  // ---------------------------------------------------------------------------
  // Scoring

  // Scores one item. Returns { score, problems: [{ field, kind, text }],
  // warnings: [...], explain }. score is null when a value is missing or
  // can't be used.
  function scoreItem(item, method) {
    const m = METHODS[method] ? method : "rice";
    const problems = [];
    const warnings = [];
    const num = (field, opts) => {
      const n = field === "confidence" ? readConfidence(item[field]) : readNumber(item[field]);
      if (n === null) problems.push({ field, kind: "missing", text: `${LABELS[field]} is missing.` });
      else if (Number.isNaN(n)) problems.push({ field, kind: "invalid", text: `${LABELS[field]} “${item[field]}” isn't a number.` });
      else if (opts && opts.positive && n <= 0) problems.push({ field, kind: "invalid", text: `${LABELS[field]} must be more than 0.` });
      else if (n < 0) problems.push({ field, kind: "invalid", text: `${LABELS[field]} can't be below 0.` });
      else return n;
      return null;
    };

    if (m === "rice") {
      const reach = num("reach");
      const impact = num("impact");
      const conf = num("confidence");
      const effort = num("effort", { positive: true });
      if (impact !== null && !IMPACTS.includes(impact)) warnings.push({ field: "impact", kind: "scale", text: `Impact ${fmt(impact)} isn't on the usual scale of 0.25, 0.5, 1, 2 or 3.` });
      if (conf !== null && conf > 1) {
        problems.push({ field: "confidence", kind: "invalid", text: "Confidence can't be more than 100%." });
      }
      if (problems.length) return { score: null, problems, warnings, explain: "" };
      const score = (reach * impact * conf) / effort;
      return {
        score, problems, warnings,
        explain: `${fmt(reach)} reach × ${fmt(impact)} impact × ${fmt(conf * 100)}% confidence ÷ ${fmt(effort)} effort = ${fmt(score)}`,
      };
    }

    if (m === "wsjf") {
      const value = num("value");
      const time = num("time");
      const risk = num("risk");
      const size = num("size", { positive: true });
      const off = ["value", "time", "risk", "size"].filter((f) => {
        const n = readNumber(item[f]);
        return n !== null && !Number.isNaN(n) && n > 0 && !FIBONACCI.includes(n);
      });
      if (off.length) warnings.push({ field: off[0], kind: "scale", text: `${joinList(off.map((f) => LABELS[f]))} ${off.length === 1 ? "isn't" : "aren't"} on the scale of 1, 2, 3, 5, 8, 13, 20.` });
      if (problems.length) return { score: null, problems, warnings, explain: "" };
      const cod = value + time + risk;
      const score = cod / size;
      return {
        score, problems, warnings,
        explain: `(${fmt(value)} value + ${fmt(time)} time + ${fmt(risk)} risk) = ${fmt(cod)} cost of delay ÷ ${fmt(size)} job size = ${fmt(score)}`,
      };
    }

    if (m === "moscow") {
      const raw = item.moscow;
      if (!raw) problems.push({ field: "moscow", kind: "missing", text: "No Must, Should, Could or Won't chosen." });
      const effort = readNumber(item.effort);
      if (effort === null) warnings.push({ field: "effort", kind: "missing", text: "Effort is missing, so this item isn't counted in the Must check." });
      else if (Number.isNaN(effort) || effort < 0) warnings.push({ field: "effort", kind: "invalid", text: `Effort “${item.effort}” isn't a number, so this item isn't counted in the Must check.` });
      if (problems.length) return { score: null, problems, warnings, explain: "" };
      const score = MOSCOW.length - MOSCOW.indexOf(raw);
      return { score, problems, warnings, explain: `${MOSCOW_LABEL[raw]}${effort !== null && !Number.isNaN(effort) && effort >= 0 ? `, effort ${fmt(effort)}` : ""}` };
    }

    // value-effort
    const value = num("value");
    const effort = num("effort", { positive: true });
    if (value !== null && (value < 1 || value > 10)) warnings.push({ field: "value", kind: "scale", text: `Value ${fmt(value)} is outside 1 to 10.` });
    if (problems.length) return { score: null, problems, warnings, explain: "" };
    const score = value / effort;
    return { score, problems, warnings, explain: `${fmt(value)} value ÷ ${fmt(effort)} effort = ${fmt(score)} value per unit of effort` };
  }

  // Ranks the board. Items with a score come first, highest first; equal
  // scores (to 2 decimal places) share a rank and are flagged as ties.
  // Items that can't be scored come last, in the order they were typed.
  function rank(board) {
    const b = normalize(board);
    const rows = [];
    b.items.forEach((item, i) => {
      if (!isUsed(item)) return;
      const r = scoreItem(item, b.method);
      rows.push({ index: i, label: itemLabel(item, i), item, score: r.score, problems: r.problems, warnings: r.warnings, explain: r.explain, rank: null, tiedWith: [] });
    });
    if (b.method === "value-effort") {
      const q = quadrants(b);
      for (const row of rows) row.quadrant = q.byIndex[row.index] || null;
    }
    const scored = rows.filter((r) => r.score !== null);
    const unscored = rows.filter((r) => r.score === null);
    scored.sort((a, b2) => b2.score - a.score || a.index - b2.index);
    let prev = null;
    scored.forEach((row, k) => {
      row.rank = prev && key(prev.score) === key(row.score) ? prev.rank : k + 1;
      prev = row;
    });
    for (const row of scored) {
      row.tiedWith = scored.filter((o) => o !== row && o.rank === row.rank).map((o) => o.label);
    }
    return { method: b.method, rows: scored.concat(unscored), scored: scored.length, unscored: unscored.length };
  }

  function key(score) {
    return Math.round(score * 100);
  }

  // MoSCoW: what share of the planned effort (Must + Should + Could) is Must.
  function moscowCheck(board) {
    const b = normalize(board);
    const totals = { must: 0, should: 0, could: 0, wont: 0 };
    const counts = { must: 0, should: 0, could: 0, wont: 0 };
    let unknown = 0;
    for (const item of b.items) {
      if (!isUsed(item) || !item.moscow) continue;
      counts[item.moscow]++;
      const e = readNumber(item.effort);
      if (e === null || Number.isNaN(e) || e < 0) unknown++;
      else totals[item.moscow] += e;
    }
    const planned = totals.must + totals.should + totals.could;
    const share = planned > 0 ? totals.must / planned : null;
    return { totals, counts, planned, share, unknown, over: share !== null && share > MUST_LIMIT, limit: MUST_LIMIT };
  }

  // Value vs Effort quadrants. Value is high above 5 (on 1 to 10). Effort
  // is high above the median effort of the scored items, so the split
  // works whatever unit effort is in.
  function quadrants(board) {
    const b = normalize(board);
    const points = [];
    b.items.forEach((item, i) => {
      if (!isUsed(item)) return;
      const value = readNumber(item.value);
      const effort = readNumber(item.effort);
      if (value === null || effort === null || Number.isNaN(value) || Number.isNaN(effort) || effort <= 0) return;
      points.push({ index: i, label: itemLabel(item, i), value, effort });
    });
    const split = median(points.map((p) => p.effort));
    const byIndex = {};
    for (const p of points) {
      p.quadrant = quadrantFor(p.value, p.effort, split);
      byIndex[p.index] = p.quadrant;
    }
    return { points, valueSplit: 5, effortSplit: split, byIndex };
  }

  function quadrantFor(value, effort, effortSplit) {
    const highValue = value > 5;
    const highEffort = effortSplit !== null && effort > effortSplit;
    if (highValue && !highEffort) return "quick-win";
    if (highValue && highEffort) return "big-bet";
    if (!highValue && !highEffort) return "fill-in";
    return "money-pit";
  }

  const QUADRANTS = {
    "quick-win": { label: "Quick win", text: "High value, low effort. Do these first." },
    "big-bet": { label: "Big bet", text: "High value, high effort. Plan these carefully." },
    "fill-in": { label: "Fill-in", text: "Low value, low effort. Do these when there's time." },
    "money-pit": { label: "Money pit", text: "Low value, high effort. Question these." },
  };

  // Positions for the 2×2 chart in a box of the given size, with a margin
  // for the axis labels. Value runs up 0 to 10; effort runs right from 0 to
  // a bit more than the largest effort. Points on the same spot are nudged
  // apart so each stays visible.
  function chartLayout(board, opts) {
    const o = Object.assign({ width: 560, height: 400, pad: 48 }, opts || {});
    const q = quadrants(board);
    const maxEffort = Math.max(1, ...q.points.map((p) => p.effort)) * 1.1;
    const plot = { x: o.pad, y: 16, w: o.width - o.pad - 16, h: o.height - o.pad - 16 };
    const x = (e) => plot.x + (e / maxEffort) * plot.w;
    const y = (v) => plot.y + plot.h - (Math.min(10, Math.max(0, v)) / 10) * plot.h;
    const seen = {};
    const dots = q.points.map((p, n) => {
      let cx = x(p.effort);
      let cy = y(p.value);
      const spot = `${Math.round(cx)},${Math.round(cy)}`;
      const k = (seen[spot] = (seen[spot] || 0) + 1) - 1;
      if (k) {
        cx += 10 * Math.cos(k * 2.1);
        cy += 10 * Math.sin(k * 2.1);
      }
      return { n: n + 1, index: p.index, label: p.label, value: p.value, effort: p.effort, quadrant: p.quadrant, cx: round1(cx), cy: round1(cy) };
    });
    return {
      width: o.width, height: o.height, plot, maxEffort,
      splitX: q.effortSplit === null ? null : round1(x(q.effortSplit)),
      splitY: round1(y(5)),
      effortSplit: q.effortSplit,
      dots,
    };
  }

  // One line saying how the ranking went.
  function summaryLine(result) {
    if (!result.rows.length) return "Add an item to rank it.";
    const parts = [`${count(result.scored, "item")} ranked`];
    if (result.unscored) parts.push(`${result.unscored} not ranked yet`);
    const ties = new Set(result.rows.filter((r) => r.tiedWith.length).map((r) => r.rank)).size;
    if (ties) parts.push(`${count(ties, "tie")}`);
    return parts.join(", ") + ".";
  }

  // ---------------------------------------------------------------------------
  // Export

  function exportRows(board) {
    const b = normalize(board);
    const result = rank(b);
    const fields = METHODS[b.method].fields;
    const head = ["Rank", "Item", ...fields.map((f) => LABELS[f]), b.method === "moscow" ? "Group" : "Score"];
    if (b.method === "value-effort") head.push("Quadrant");
    head.push("Notes");
    const rows = result.rows.map((r) => {
      const cells = [r.rank === null ? "" : String(r.rank), r.label, ...fields.map((f) => f === "moscow" ? (r.item.moscow ? MOSCOW_LABEL[r.item.moscow] : "") : r.item[f])];
      cells.push(r.score === null ? "" : b.method === "moscow" ? MOSCOW_LABEL[r.item.moscow] : fmt(r.score));
      if (b.method === "value-effort") cells.push(r.quadrant ? QUADRANTS[r.quadrant].label : "");
      cells.push(rowNotes(r).join(" "));
      return cells;
    });
    return { head, rows, result };
  }

  function rowNotes(r) {
    const notes = r.problems.map((p) => p.text).concat(r.warnings.map((w) => w.text));
    if (r.tiedWith.length) notes.push(`Tied with ${joinList(r.tiedWith)}.`);
    return notes;
  }

  function toCSV(board) {
    const { head, rows } = exportRows(board);
    return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function toMarkdown(board) {
    const b = normalize(board);
    const { head, rows, result } = exportRows(b);
    const md = (s) => String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    const lines = [];
    if (b.name) lines.push(`## ${md(b.name)}`, "");
    lines.push(`Method: ${METHODS[b.method].label}. ${METHODS[b.method].formula}.`, "");
    lines.push(`| ${head.map(md).join(" | ")} |`);
    lines.push(`| ${head.map((h, i) => (i === 0 ? "--:" : "---")).join(" | ")} |`);
    for (const r of rows) lines.push(`| ${r.map(md).join(" | ")} |`);
    if (b.method === "moscow") {
      const c = moscowCheck(b);
      if (c.share !== null) lines.push("", `Must haves are ${pct(c.share)} of the planned effort${c.over ? `, more than the ${pct(c.limit)} guide` : ""}.`);
    }
    lines.push("", summaryLine(result));
    return lines.join("\n") + "\n";
  }

  // ---------------------------------------------------------------------------
  // Import from a spreadsheet or CSV

  function parseDelimited(input) {
    const s = String(input == null ? "" : input).replace(/^﻿/, "");
    const first = s.split(/\r?\n/).find((l) => l.trim()) || "";
    const delim = first.includes("\t") ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",";
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && cell === "") quoted = true;
      else if (ch === delim) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim() !== ""));
  }

  function headerField(cell) {
    const s = String(cell).trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").replace(/\s*\(.*\)$/, "");
    if (!s) return null;
    for (const [field, names] of Object.entries(ALIASES)) if (names.includes(s)) return field;
    return null;
  }

  // Reads pasted rows. With a header row the columns are matched by name;
  // without one, the columns are taken as the item name followed by the
  // current method's fields in order.
  function importItems(input, method) {
    const m = METHODS[method] ? method : "rice";
    const rows = parseDelimited(input);
    const notes = [];
    if (!rows.length) return { items: null, notes: ["There's nothing to import. Paste rows copied from a spreadsheet."] };
    const mapped = rows[0].map(headerField);
    const hasHeader = mapped.includes("name") || mapped.filter(Boolean).length >= 2;
    let columns;
    let body;
    if (hasHeader) {
      columns = mapped;
      body = rows.slice(1);
      if (!columns.includes("name")) columns[columns.indexOf(null) === -1 ? 0 : columns.indexOf(null)] = "name";
      rows[0].forEach((h, i) => {
        if (!columns[i] && String(h).trim()) notes.push(`The column “${String(h).trim()}” wasn't recognised, so it was left out.`);
      });
    } else {
      columns = ["name", ...METHODS[m].fields];
      body = rows;
      notes.push(`No header row was found, so the columns were read as Item, then ${joinList(METHODS[m].fields.map((f) => LABELS[f]))}.`);
    }
    const items = [];
    body.forEach((r, n) => {
      const raw = {};
      columns.forEach((f, i) => {
        if (f && raw[f] === undefined) raw[f] = r[i] === undefined ? "" : r[i];
      });
      if (raw.moscow && readMoscow(raw.moscow) === null) notes.push(`Row ${n + (hasHeader ? 2 : 1)}: “${String(raw.moscow).trim()}” isn't Must, Should, Could or Won't, so it was left blank.`);
      const item = normalizeItem(raw);
      if (isUsed(item)) items.push(item);
    });
    if (!items.length) return { items: null, notes: notes.concat("No items were found under the header row.") };
    if (items.length > MAX_ITEMS) notes.push(`Only the first ${MAX_ITEMS} items were kept.`);
    return { items: items.slice(0, MAX_ITEMS), notes };
  }

  // ---------------------------------------------------------------------------
  // Saving in this browser

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(board) {
    return JSON.stringify({ version: STORAGE_VERSION, board: normalize(board) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.board)) return null;
    if (!Array.isArray(data.board.items)) return null;
    return normalize(data.board);
  }

  function loadWork(storage) {
    if (!storage) return null;
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
    if (raw === null || raw === undefined) return null;
    const board = parseWork(raw);
    if (!board) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return board;
  }

  function saveWork(storage, board) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(board));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(board) {
    const b = normalize(board);
    return !b.name && !b.items.some(isUsed);
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", board: normalize(sample.board), sampleId: sample.id };
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", board: saved, sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", board: normalize(example.board), sampleId: example.id };
    return { from: "empty", board: blankBoard(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function text(v, max) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 200);
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  function median(list) {
    if (!list.length) return null;
    const s = list.slice().sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  // Up to 2 decimal places, without trailing zeros, with thousands commas.
  function fmt(n) {
    if (typeof n !== "number" || !Number.isFinite(n)) return "";
    const r = Math.round(n * 100) / 100;
    const [whole, dec] = String(Math.abs(r)).split(".");
    return `${r < 0 ? "-" : ""}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${dec ? `.${dec}` : ""}`;
  }

  function pct(share) {
    return `${Math.round(share * 100)}%`;
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function joinList(items) {
    return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  return {
    FIELDS, IMPACTS, FIBONACCI, MOSCOW, MOSCOW_LABEL, MUST_LIMIT, MAX_ITEMS, LABELS, METHODS, METHOD_IDS, QUADRANTS,
    STORAGE_KEY, STORAGE_VERSION,
    blankItem, blankBoard, normalize, normalizeItem, addItem, removeItem, moveItem, setField, isUsed, itemLabel,
    readNumber, readConfidence, readMoscow,
    scoreItem, rank, moscowCheck, quadrants, quadrantFor, chartLayout, summaryLine,
    exportRows, toCSV, toMarkdown, parseDelimited, headerField, importItems,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, startingPoint,
    median, fmt, pct, joinList,
  };
});
