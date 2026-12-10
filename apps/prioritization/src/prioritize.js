/*
 * The scoring methods, the ranking, the checks, the Value vs Effort chart
 * layout, the exports, the paste import and saving in this browser. Pure
 * functions with no DOM.
 *
 * A board is:
 *   { name: "", method: "rice" | "wsjf" | "moscow" | "value-effort",
 *     items: [{ ref, name, notes, reach, impact, confidence, effort,
 *               value, time, risk, size, moscow }] }
 * Every field except name and moscow holds the text the person typed, so
 * "80%" stays "80%" and a blank stays blank. Numbers are read when scoring.
 * ref is an optional reference such as an issue key ("CP-12") or work item
 * id, kept with the item when it's pasted from a tracker export. notes is
 * optional too: a line about the item, such as why it was kept, that comes
 * with pasted rows or another tool's hand-off.
 *
 * Hand-offs (see ../shared/handoff.js):
 *   handoffTo(board, "roadmap" | "sprint-capacity") builds what's sent on.
 *   mergeHandoff(saved, payload) adds an "Item,Notes" (or "ID,Item,Notes")
 *   CSV that another tool sent here; an ID column is kept as each item's Ref.
 *
 * Projects (see ../shared/workspace.js): workInfo(board) is the title and
 * summary for My workspace, commentItems(board) the items a comment can be
 * about, and pack(saved) the backlog for the project pack.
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
    ref: "Ref",
    name: "Item",
    notes: "Notes",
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

  // Column names a pasted header row may use. Jira and Azure DevOps exports
  // name items "Summary" or "Title" and give each one a key or id; Jira
  // calls story points "Custom field (Story Points)" or "Story point
  // estimate", and Azure DevOps "Story Points", "Effort" or "Size".
  const ALIASES = {
    ref: ["issue key", "key", "id", "issue id", "work item id", "ref", "reference", "#"],
    name: ["item", "name", "title", "summary", "feature", "request", "story", "requirement", "backlog item", "task", "idea"],
    notes: ["notes", "item notes", "note", "comments", "comment", "remarks", "reason"],
    reach: ["reach", "r"],
    impact: ["impact", "i"],
    confidence: ["confidence", "confidence %", "conf", "c"],
    effort: ["effort", "e", "cost", "estimate", "person-weeks", "person weeks", "days"],
    value: ["value", "business value", "user-business value", "user business value", "bv"],
    time: ["time criticality", "time", "urgency", "tc"],
    risk: ["risk reduction", "risk reduction or opportunity", "risk reduction / opportunity enablement", "opportunity", "risk", "rr", "rr|oe", "rroe"],
    size: ["job size", "size", "js", "story points", "story point estimate", "points"],
    moscow: ["moscow", "priority", "category", "must/should/could/won't"],
  };
  // These columns only mean MoSCoW when every value in them is Must, Should,
  // Could or Won't. A tracker's Priority column holds High, Medium or 1, 2, 3.
  const LOOSE_MOSCOW = ["priority", "category"];
  // Columns this tool's own export adds, worked out from the values. They're
  // worked out again after an import, so they're left out quietly. Exports
  // from before the Checks column called it Notes.
  const WORKED_OUT = ["rank", "score", "group", "quadrant", "checks"];

  const TOOL_ID = "prioritization";

  // On a tool page the key belongs to the page's project (../shared/workspace.js
  // loads first); "My work" and Node use the key the tool has always used.
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" ? AvinashWorkspace.key(TOOL_ID) : "avinashba.prioritization.v1";
  const BACKUP_KEY = STORAGE_KEY + ".backup";
  const STORAGE_VERSION = 1;

  // ---------------------------------------------------------------------------
  // Model

  const NOTES_LENGTH = 300;

  function blankItem() {
    return { ref: "", name: "", notes: "", reach: "", impact: "", confidence: "", effort: "", value: "", time: "", risk: "", size: "", moscow: "" };
  }

  function blankBoard(method) {
    return { name: "", method: METHODS[method] ? method : "rice", items: [blankItem(), blankItem(), blankItem()] };
  }

  function normalizeItem(raw) {
    const it = isObject(raw) ? raw : {};
    const out = blankItem();
    out.ref = text(it.ref, 40);
    out.name = text(it.name, 200);
    out.notes = text(it.notes, NOTES_LENGTH);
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
    if (!b.items[i] || !(field === "name" || field === "ref" || field === "notes" || field === "moscow" || FIELDS.includes(field))) return b;
    const max = { name: 200, ref: 40, notes: NOTES_LENGTH }[field] || 20;
    b.items[i][field] = field === "moscow" ? readMoscow(value) || "" : text(value, max);
    return b;
  }

  function isUsed(item) {
    return Boolean(item.name || item.ref || item.notes || FIELDS.some((f) => item[f] !== "") || item.moscow);
  }

  function itemLabel(item, i) {
    return item.name || item.ref || `Item ${i + 1}`;
  }

  // True when any item carries a reference, so the Ref column is shown.
  function hasRefs(board) {
    return normalize(board).items.some((it) => it.ref);
  }

  // True when any item has notes, so the Notes column is shown.
  function hasNotes(board) {
    return normalize(board).items.some((it) => it.notes);
  }

  // Puts pasted items after the items already in the list. Empty rows in the
  // list are dropped first, so the new items don't sit below blank ones.
  function appendItems(board, items) {
    const b = normalize(board);
    const kept = b.items.filter(isUsed);
    const room = MAX_ITEMS - kept.length;
    const adding = (Array.isArray(items) ? items : []).map(normalizeItem);
    b.items = kept.concat(adding.slice(0, Math.max(0, room)));
    return { board: b, added: Math.min(adding.length, Math.max(0, room)), dropped: Math.max(0, adding.length - Math.max(0, room)) };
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
  // A number up to 1 typed without % is ambiguous: "1" may be 100% or 1%.
  // scale says how to read it: "share" (0.8 is 80%, 1 is 100%) or "percent"
  // (1 is 1%). Without a scale the value is read on its own, as a share.
  // Values typed with % are always percentages.
  function readConfidence(value, scale) {
    const raw = String(value == null ? "" : value).trim();
    const n = readNumber(raw);
    if (n === null || Number.isNaN(n)) return n;
    if (raw.endsWith("%")) return n / 100;
    const s = scale === "share" || scale === "percent" ? scale : n <= 1 ? "share" : "percent";
    return s === "share" && n <= 1 ? n : n / 100;
  }

  // How a list of items writes confidence. Numbers up to 1 are shares only
  // when every confidence typed without % is 1 or less; otherwise they are
  // percentages, so "1" next to "80" is 1%, and "1" next to "0.8" is 100%.
  function confidenceScale(items) {
    const nums = (Array.isArray(items) ? items : [])
      .map((it) => String(it && it.confidence != null ? it.confidence : "").trim())
      .filter((raw) => raw && !raw.endsWith("%"))
      .map(readNumber)
      .filter((n) => n !== null && !Number.isNaN(n));
    return nums.length && nums.every((n) => n <= 1) ? "share" : "percent";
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
  // can't be used. opts.confidenceScale is how the whole list writes
  // confidence (see confidenceScale); rank passes it.
  function scoreItem(item, method, opts) {
    const m = METHODS[method] ? method : "rice";
    const scale = opts && opts.confidenceScale;
    const problems = [];
    const warnings = [];
    const num = (field, opts) => {
      const n = field === "confidence" ? readConfidence(item[field], scale) : readNumber(item[field]);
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
      const rawConf = String(item.confidence == null ? "" : item.confidence).trim();
      const typed = readNumber(rawConf);
      if (scale === "percent" && !rawConf.endsWith("%") && typed !== null && typed > 0 && typed <= 1) {
        warnings.push({ field: "confidence", kind: "scale", text: `Confidence ${fmt(typed)} is read as ${fmt(typed)}%, because other items use percentages. Type ${fmt(typed * 100)} for ${fmt(typed * 100)}%.` });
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
    const confidence = confidenceScale(b.items.filter(isUsed));
    b.items.forEach((item, i) => {
      if (!isUsed(item)) return;
      const r = scoreItem(item, b.method, { confidenceScale: confidence });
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
  // a bit more than the largest effort, and the tick on the effort axis
  // marks the largest effort itself. Each dot carries the item's rank, the
  // same number as in the ranking, and the dots come in rank order. Points
  // on the same spot are nudged apart so each stays visible.
  function chartLayout(board, opts) {
    const o = Object.assign({ width: 560, height: 400, pad: 48 }, opts || {});
    const b = normalize(board);
    const q = quadrants(b);
    const ranked = rank(Object.assign({}, b, { method: "value-effort" }));
    const place = {};
    ranked.rows.forEach((r, k) => {
      if (r.rank !== null) place[r.index] = { rank: r.rank, order: k };
    });
    const points = q.points.filter((p) => place[p.index]).sort((a, b2) => place[a.index].order - place[b2.index].order);
    const topEffort = points.length ? Math.max(...points.map((p) => p.effort)) : null;
    const maxEffort = Math.max(1, topEffort || 0) * 1.1;
    const plot = { x: o.pad, y: 16, w: o.width - o.pad - 16, h: o.height - o.pad - 16 };
    const x = (e) => plot.x + (e / maxEffort) * plot.w;
    const y = (v) => plot.y + plot.h - (Math.min(10, Math.max(0, v)) / 10) * plot.h;
    const seen = {};
    const dots = points.map((p) => {
      let cx = x(p.effort);
      let cy = y(p.value);
      const spot = `${Math.round(cx)},${Math.round(cy)}`;
      const k = (seen[spot] = (seen[spot] || 0) + 1) - 1;
      if (k) {
        cx += 10 * Math.cos(k * 2.1);
        cy += 10 * Math.sin(k * 2.1);
      }
      const n = place[p.index].rank;
      return {
        n, index: p.index, label: p.label, value: p.value, effort: p.effort, quadrant: p.quadrant, cx: round1(cx), cy: round1(cy),
        title: `${n}. ${p.label}: value ${fmt(p.value)}, effort ${fmt(p.effort)}`,
      };
    });
    return {
      width: o.width, height: o.height, plot, maxEffort,
      effortTick: topEffort === null ? null : { x: round1(x(topEffort)), label: fmt(topEffort) },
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

  // The item's own notes go in Notes, next to the item; what the checks
  // found goes in Checks, at the end.
  function exportRows(board) {
    const b = normalize(board);
    const result = rank(b);
    const fields = METHODS[b.method].fields;
    const refs = hasRefs(b);
    const notes = hasNotes(b);
    const head = ["Rank", ...(refs ? [LABELS.ref] : []), "Item", ...(notes ? [LABELS.notes] : []), ...fields.map((f) => LABELS[f]), b.method === "moscow" ? "Group" : "Score"];
    if (b.method === "value-effort") head.push("Quadrant");
    head.push("Checks");
    const rows = result.rows.map((r) => {
      const cells = [r.rank === null ? "" : String(r.rank), ...(refs ? [r.item.ref] : []), r.label, ...(notes ? [r.item.notes] : []), ...fields.map((f) => f === "moscow" ? (r.item.moscow ? MOSCOW_LABEL[r.item.moscow] : "") : r.item[f])];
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

  // The ranking as tab-separated rows, for pasting into a spreadsheet: each
  // value lands in its own column. Tabs and line breaks inside a value
  // become spaces, and a leading =, +, - or @ is guarded as in the CSV.
  function toTSV(board) {
    const { head, rows } = exportRows(board);
    return [head, ...rows].map((r) => r.map(tsvCell).join("\t")).join("\r\n") + "\r\n";
  }

  function tsvCell(v) {
    const s = String(v).replace(/[\t\r\n]+/g, " ");
    return /^[=+\-@]/.test(s) ? "'" + s : s;
  }

  // The ranking as a small HTML fragment for Word, Outlook, Confluence, Jira
  // and Teams: a heading, the method, a bordered table with a header row and
  // the summary. Every value is escaped, so pasted text can't become markup.
  function toHTML(board) {
    const b = normalize(board);
    const { head, rows, result } = exportRows(b);
    const cell = "border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top";
    const out = [];
    if (b.name) out.push(`<h2>${esc(b.name)}</h2>`);
    out.push(`<p>Method: <strong>${esc(METHODS[b.method].label)}</strong>. ${esc(METHODS[b.method].formula)}.</p>`);
    out.push('<table style="border-collapse:collapse">');
    out.push(`<thead><tr>${head.map((x) => `<th style="${cell};background:#eef2f7">${esc(x)}</th>`).join("")}</tr></thead>`);
    out.push(`<tbody>${rows.map((r) => `<tr>${r.map((x) => `<td style="${cell}">${esc(x)}</td>`).join("")}</tr>`).join("")}</tbody>`);
    out.push("</table>");
    if (b.method === "moscow") {
      const c = moscowCheck(b);
      if (c.share !== null) out.push(`<p>Must haves are ${pct(c.share)} of the planned effort${c.over ? `, more than the ${pct(c.limit)} guide` : ""}.</p>`);
    }
    out.push(`<p>${esc(summaryLine(result))}</p>`);
    return out.join("\n");
  }

  function esc(v) {
    return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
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

  // A column name as it's compared with the aliases. Jira names some columns
  // "Custom field (Story Points)" or "Fix Version/s"; both read as the plain
  // name.
  function headerKey(cell) {
    let s = String(cell).replace(/^﻿/, "").trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ");
    s = s.replace(/^custom field\s*\((.*)\)$/, "$1").replace(/\/s\b/g, "").replace(/_+/g, " ");
    return s.replace(/\s*\(.*\)$/, "").replace(/[\s:*]+$/, "").trim();
  }

  function headerField(cell) {
    const s = headerKey(cell);
    if (!s) return null;
    for (const [field, names] of Object.entries(ALIASES)) if (names.includes(s)) return field;
    return null;
  }

  // The CSV export puts an apostrophe before a value starting with =, +, -
  // or @, so a spreadsheet doesn't run it. Reading the CSV back takes it off.
  function unguard(v) {
    const s = String(v == null ? "" : v);
    return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
  }

  // Reads pasted rows. With a header row the columns are matched by name;
  // without one, the columns are taken as the item name followed by the
  // current method's fields in order.
  function importItems(input, method) {
    const m = METHODS[method] ? method : "rice";
    const rows = parseDelimited(input).map((r) => r.map(unguard));
    const notes = [];
    if (!rows.length) return { items: null, notes: ["There's nothing to import. Paste rows copied from a spreadsheet."] };
    const keys = rows[0].map(headerKey);
    const mapped = rows[0].map(headerField);
    // This tool's own export starts with Rank.
    const own = keys[0] === "rank" && (keys.includes("score") || keys.includes("group"));
    const worked = keys.map((k) => own && WORKED_OUT.includes(k));
    // An export from before the Checks column called that column Notes.
    if (own && !keys.includes("checks")) {
      keys.forEach((k, i) => {
        if (k === "notes") {
          worked[i] = true;
          mapped[i] = null;
        }
      });
    }
    const hasHeader = own || mapped.includes("name") || mapped.filter(Boolean).length >= 2;
    let columns;
    let body;
    if (hasHeader) {
      columns = mapped;
      body = rows.slice(1);
      // A Priority column is MoSCoW only when it holds MoSCoW values.
      const loose = [];
      columns.forEach((f, i) => {
        if (f !== "moscow" || !LOOSE_MOSCOW.includes(headerKey(rows[0][i]))) return;
        const values = body.map((r) => String(r[i] == null ? "" : r[i]).trim()).filter(Boolean);
        if (values.length && values.every((v) => readMoscow(v))) return;
        columns[i] = undefined;
        loose.push(i);
      });
      if (!columns.includes("name")) {
        const free = columns.findIndex((f, i) => f === null && !loose.includes(i) && !worked[i]);
        columns[free === -1 ? 0 : free] = "name";
      }
      const workedOut = [];
      rows[0].forEach((h, i) => {
        if (worked[i] && !columns[i]) workedOut.push(String(h).trim());
        else if (loose.includes(i) && columns[i] === undefined) notes.push(`The column “${String(h).trim()}” holds values such as “${firstValue(body, i)}”, not Must, Should, Could or Won't, so it was left out.`);
        else if (!columns[i] && String(h).trim()) notes.push(`The column “${String(h).trim()}” wasn't recognised, so it was left out.`);
      });
      if (workedOut.length) notes.push(`${joinList(workedOut)} ${workedOut.length === 1 ? "is" : "are"} worked out again here, so ${workedOut.length === 1 ? "that column was" : "those columns were"} left out.`);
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
    if (items.some((it) => it.ref)) notes.push("Issue keys and ids are kept as each item's Ref.");
    if (items.length > MAX_ITEMS) notes.push(`Only the first ${MAX_ITEMS} items were kept.`);
    return { items: items.slice(0, MAX_ITEMS), notes };
  }

  function firstValue(body, i) {
    const r = body.find((row) => String(row[i] == null ? "" : row[i]).trim() && !readMoscow(String(row[i]).trim()));
    return r ? String(r[i]).trim() : "";
  }

  // ---------------------------------------------------------------------------
  // Hand-offs to and from other tools

  // The CSV a hand-off carries. It goes straight to another tool, not to a
  // spreadsheet, so values aren't guarded with an apostrophe.
  function plainCSV(rows) {
    const cell = (v) => {
      const s = String(v == null ? "" : v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  }

  // Where each ranked item goes on a Now, Next, Later roadmap. With MoSCoW:
  // Must is Now, Should is Next, Could is Later and Won't is left out. With
  // a score: the top third of the ranks is Now, the next third Next and the
  // rest Later; items that share a rank stay together, and items not ranked
  // yet go to Later.
  function roadmapColumns(board) {
    const b = normalize(board);
    const result = rank(b);
    const out = [];
    let left = 0;
    const n = result.scored;
    const nowTo = Math.ceil(n / 3);
    const nextTo = Math.ceil((2 * n) / 3);
    for (const r of result.rows) {
      let column;
      if (b.method === "moscow") {
        if (r.item.moscow === "wont") {
          left++;
          continue;
        }
        column = { must: "Now", should: "Next" }[r.item.moscow] || "Later";
      } else {
        column = r.rank === null ? "Later" : r.rank <= nowTo ? "Now" : r.rank <= nextTo ? "Next" : "Later";
      }
      out.push({ label: r.label, column });
    }
    return { items: out, left };
  }

  // The points a sprint plan gets for an item: its job size with WSJF, its
  // effort with the other methods, or the other one when that's blank. Only
  // a number is sent.
  function sprintPoints(item, method) {
    const order = method === "wsjf" ? ["size", "effort"] : ["effort", "size"];
    for (const f of order) {
      const n = readNumber(item[f]);
      if (n !== null && !Number.isNaN(n) && n >= 0) return String(n);
    }
    return "";
  }

  // What's sent to another tool, in rank order:
  //   roadmap          "Item,Column,Theme,Outcome" (Theme and Outcome blank)
  //   sprint-capacity  "Story,Points"
  // Won't have items are left out of both. Returns { count, left, payload },
  // with payload null when there's nothing to send.
  function handoffTo(board, to) {
    const b = normalize(board);
    const data = { title: b.name };
    if (to === "roadmap") {
      const { items, left } = roadmapColumns(b);
      const text = plainCSV([["Item", "Column", "Theme", "Outcome"], ...items.map((x) => [x.label, x.column, "", ""])]);
      return { count: items.length, left, payload: items.length ? { from: TOOL_ID, to, label: count(items.length, "item"), format: "csv", text, data } : null };
    }
    if (to === "sprint-capacity") {
      const all = rank(b).rows;
      const rows = all.filter((r) => !(b.method === "moscow" && r.item.moscow === "wont"));
      const left = all.length - rows.length;
      const text = plainCSV([["Story", "Points"], ...rows.map((r) => [r.label, sprintPoints(r.item, b.method)])]);
      return { count: rows.length, left, payload: rows.length ? { from: TOOL_ID, to, label: count(rows.length, "story"), format: "csv", text, data } : null };
    }
    return { count: 0, left: 0, payload: null };
  }

  // Adds the items another tool sent (format "csv", such as "Item,Notes")
  // to the saved backlog. When nothing is saved, or only a blank backlog
  // is, the items become the whole backlog, named after the sender's title.
  // Returns { board, added, dropped, fresh }, or null when the payload
  // isn't one this tool reads.
  function mergeHandoff(saved, payload) {
    if (!isObject(payload) || payload.format !== "csv") return null;
    const fresh = !saved || isBlankWork(saved);
    const base = normalize(saved || blankBoard());
    const out = importItems(payload.text, base.method);
    if (!out.items) return { board: base, added: 0, dropped: 0, fresh };
    if (fresh) {
      const title = isObject(payload.data) && typeof payload.data.title === "string" ? payload.data.title : "";
      base.name = base.name || text(title, 200);
      base.items = [];
    }
    const next = appendItems(base, out.items);
    return { board: next.board, added: next.added, dropped: next.dropped, fresh };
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
    return workFrom(data);
  }

  // The backlog in a saved value that's already been read: what's stored,
  // or what a share link or project file carries. null when it isn't one.
  function workFrom(data) {
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.board)) return null;
    if (!Array.isArray(data.board.items)) return null;
    return normalize(data.board);
  }

  // What's saved under the key, as text, or null when nothing is.
  function rawWork(storage) {
    if (!storage) return null;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      return typeof raw === "string" ? raw : null;
    } catch (e) {
      return null;
    }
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

  // Before a sample becomes the person's work, the work saved before it is
  // copied to a backup key, so nothing they typed is lost. Returns that
  // saved work, or null when there's none worth keeping. Never throws.
  function backupWork(storage) {
    const saved = loadWork(storage);
    if (!saved || isBlankWork(saved)) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(saved));
    } catch (e) {
      // The Undo step still holds it.
    }
    return saved;
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example. Saved work that can't be read opens
  // as an empty backlog ("damaged"), so the page can say so, not as the
  // example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", board: normalize(sample.board), sampleId: sample.id };
    const raw = rawWork(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", board: saved, sampleId: null };
    if (raw !== null && raw.trim() !== "") return { from: "damaged", board: blankBoard(), sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", board: normalize(example.board), sampleId: example.id };
    return { from: "empty", board: blankBoard(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Projects, sharing and comments (see ../shared/workspace.js)

  // The backlog's name and a short count for My workspace:
  // "8 items ranked with RICE", "5 items, 3 ranked with WSJF".
  function workInfo(board) {
    const b = normalize(board);
    const r = rank(b);
    const n = r.rows.length;
    const how = `ranked with ${METHODS[b.method].label}`;
    let summary = "No items yet";
    if (n && r.scored === n) summary = `${count(n, "item")} ${how}`;
    else if (n && r.scored) summary = `${count(n, "item")}, ${r.scored} ${how}`;
    else if (n) summary = `${count(n, "item")}, none ranked yet`;
    return { title: b.name, summary };
  }

  // The items a comment can be about, in list order. The id comes from the
  // item's Ref, or its name, so a comment stays with its item when the list
  // is reordered; index is where the item is now.
  function commentItems(board) {
    const b = normalize(board);
    const seen = new Map();
    const out = [];
    b.items.forEach((item, i) => {
      if (!isUsed(item)) return;
      let id = (item.ref ? `ref:${item.ref}` : item.name ? `item:${item.name.toLowerCase()}` : `row:${i + 1}`).slice(0, 190);
      const n = (seen.get(id) || 0) + 1;
      seen.set(id, n);
      if (n > 1) id = `${id}~${n}`;
      out.push({ id, label: item.ref && item.name ? `${item.ref}: ${item.name}` : itemLabel(item, i), index: i });
    });
    return out;
  }

  // The backlog for the project pack: the ranking as a Markdown table under
  // the method, with the checks. saved is the value stored for this tool
  // (untrusted). Returns { title, markdown }, or null when there's nothing
  // to show. Never throws.
  function pack(saved) {
    try {
      const b = workFrom(saved);
      if (!b || isBlankWork(b)) return null;
      if (!b.items.some(isUsed)) return { title: b.name, markdown: "No items yet.\n" };
      return { title: b.name, markdown: toMarkdown({ ...b, name: "" }) };
    } catch (e) {
      return null;
    }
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
    FIELDS, IMPACTS, FIBONACCI, MOSCOW, MOSCOW_LABEL, MUST_LIMIT, MAX_ITEMS, LABELS, METHODS, METHOD_IDS, QUADRANTS, TOOL_ID,
    STORAGE_KEY, BACKUP_KEY, STORAGE_VERSION,
    blankItem, blankBoard, normalize, normalizeItem, addItem, removeItem, moveItem, setField, isUsed, itemLabel, hasRefs, hasNotes, appendItems,
    readNumber, readConfidence, confidenceScale, readMoscow,
    scoreItem, rank, moscowCheck, quadrants, quadrantFor, chartLayout, summaryLine,
    exportRows, toCSV, toTSV, toHTML, esc, toMarkdown, parseDelimited, headerKey, headerField, unguard, importItems,
    plainCSV, roadmapColumns, sprintPoints, handoffTo, mergeHandoff,
    openStorage, serializeWork, parseWork, workFrom, rawWork, loadWork, saveWork, isBlankWork, backupWork, startingPoint,
    workInfo, commentItems, pack,
    median, fmt, pct, joinList,
  };
});
