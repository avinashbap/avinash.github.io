/*
 * The traceability matrix model and everything worked out from it. Pure
 * functions with no DOM, so the page and the tests share them.
 *
 * A matrix is plain JSON:
 *   {
 *     name: "Customer account",
 *     extras: { design: false, release: false },   // optional item kinds shown
 *     requirements: [{ id: "REQ-1", text: "..." }],
 *     items: { story: [{ id, text }], test: [...], design: [...], release: [...] },
 *     links: [{ req: "REQ-1", kind: "story", item: "US-1" }]
 *   }
 * Links name ids, so renaming an id goes through renameRequirement or
 * renameItem, which carry its links along.
 *
 * The import reads the column names Jira and Azure DevOps use, with
 * ../shared/import.js (loaded first in the page, required in Node).
 *
 * Runs in the browser (window.Trace) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(need("../../shared/import.js"));
  else root.Trace = Object.assign(root.Trace || {}, factory(root.AvinashImport || null));

  function need(path) {
    try {
      return require(path);
    } catch (e) {
      return null;
    }
  }
})(typeof self !== "undefined" ? self : this, function (Imp) {
  "use strict";

  const KINDS = ["story", "test", "design", "release"];
  const OPTIONAL_KINDS = ["design", "release"];
  const KIND_INFO = {
    story: { one: "user story", many: "user stories", title: "User stories", column: "User stories", prefix: "US" },
    test: { one: "test", many: "tests", title: "Tests", column: "Tests", prefix: "TC" },
    design: { one: "design", many: "designs", title: "Designs", column: "Designs", prefix: "DES" },
    release: { one: "release", many: "releases", title: "Releases", column: "Releases", prefix: "REL" },
  };
  const REQ_PREFIX = "REQ";
  const MAX_ID = 40;
  const MAX_TEXT = 500;
  const FILTERS = ["all", "gaps", "no-story", "no-test", "covered"];

  function blankMatrix() {
    return {
      name: "",
      extras: { design: false, release: false },
      requirements: [],
      items: { story: [], test: [], design: [], release: [] },
      links: [],
    };
  }

  function cleanId(s) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, MAX_ID);
  }

  function cleanText(s) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  }

  function sameId(a, b) {
    return cleanId(a).toLowerCase() === cleanId(b).toLowerCase();
  }

  // Makes any input a valid matrix: drops blank or repeated ids, and links
  // that name something that isn't there.
  function normalize(input) {
    const m = blankMatrix();
    const src = input && typeof input === "object" ? input : {};
    m.name = cleanText(src.name);
    const ex = src.extras && typeof src.extras === "object" ? src.extras : {};
    for (const k of OPTIONAL_KINDS) m.extras[k] = Boolean(ex[k]);
    m.requirements = cleanList(src.requirements);
    const items = src.items && typeof src.items === "object" ? src.items : {};
    for (const k of KINDS) m.items[k] = cleanList(items[k]);
    const seen = new Set();
    for (const l of Array.isArray(src.links) ? src.links : []) {
      if (!l || !KINDS.includes(l.kind)) continue;
      const req = m.requirements.find((r) => sameId(r.id, l.req));
      const item = m.items[l.kind].find((i) => sameId(i.id, l.item));
      if (!req || !item) continue;
      const key = linkKey(req.id, l.kind, item.id);
      if (seen.has(key)) continue;
      seen.add(key);
      m.links.push({ req: req.id, kind: l.kind, item: item.id });
    }
    return m;
  }

  function cleanList(list) {
    const out = [];
    for (const x of Array.isArray(list) ? list : []) {
      if (!x || typeof x !== "object") continue;
      const id = cleanId(x.id);
      if (!id || out.some((o) => sameId(o.id, id))) continue;
      out.push({ id, text: cleanText(x.text) });
    }
    return out;
  }

  function linkKey(req, kind, item) {
    return `${cleanId(req).toLowerCase()}\u0000${kind}\u0000${cleanId(item).toLowerCase()}`;
  }

  function activeKinds(m) {
    return KINDS.filter((k) => !OPTIONAL_KINDS.includes(k) || (m.extras && m.extras[k]));
  }

  // ---------------------------------------------------------------------------
  // Links

  function isLinked(m, req, kind, item) {
    return m.links.some((l) => l.kind === kind && sameId(l.req, req) && sameId(l.item, item));
  }

  // Returns a new matrix with the link set (on true) or cleared.
  function setLink(m, req, kind, item, on) {
    const out = clone(m);
    const r = out.requirements.find((x) => sameId(x.id, req));
    const i = (out.items[kind] || []).find((x) => sameId(x.id, item));
    if (!r || !i) return out;
    out.links = out.links.filter((l) => !(l.kind === kind && sameId(l.req, req) && sameId(l.item, item)));
    if (on) out.links.push({ req: r.id, kind, item: i.id });
    return out;
  }

  function toggleLink(m, req, kind, item) {
    return setLink(m, req, kind, item, !isLinked(m, req, kind, item));
  }

  function linkedItems(m, req, kind) {
    return m.items[kind].filter((i) => isLinked(m, req, kind, i.id)).map((i) => i.id);
  }

  function linkedRequirements(m, kind, item) {
    return m.requirements.filter((r) => isLinked(m, r.id, kind, item)).map((r) => r.id);
  }

  // ---------------------------------------------------------------------------
  // Editing lists

  // The next free id like REQ-4 or US-12, one higher than the highest in use.
  function nextId(list, prefix) {
    let max = 0;
    const re = new RegExp(`^${prefix}-(\\d+)$`, "i");
    for (const x of list) {
      const n = (String(x.id).match(re) || [])[1];
      if (n) max = Math.max(max, Number(n));
    }
    let n = Math.max(max, list.length) + 1;
    while (list.some((x) => sameId(x.id, `${prefix}-${n}`))) n++;
    return `${prefix}-${n}`;
  }

  function listOf(m, kind) {
    return kind === "requirement" ? m.requirements : m.items[kind];
  }

  function prefixOf(kind) {
    return kind === "requirement" ? REQ_PREFIX : KIND_INFO[kind].prefix;
  }

  function addEntry(m, kind, text) {
    const out = clone(m);
    const list = listOf(out, kind);
    if (!list) return out;
    list.push({ id: nextId(list, prefixOf(kind)), text: cleanText(text) });
    return out;
  }

  function removeEntry(m, kind, id) {
    const out = clone(m);
    if (kind === "requirement") {
      out.requirements = out.requirements.filter((r) => !sameId(r.id, id));
      out.links = out.links.filter((l) => !sameId(l.req, id));
    } else if (out.items[kind]) {
      out.items[kind] = out.items[kind].filter((i) => !sameId(i.id, id));
      out.links = out.links.filter((l) => !(l.kind === kind && sameId(l.item, id)));
    }
    return out;
  }

  // { ok, matrix, reason }. Fails on an empty id or one already in use
  // (case doesn't matter); links follow the new id.
  function renameEntry(m, kind, oldId, newId) {
    const id = cleanId(newId);
    const list = listOf(m, kind);
    if (!list || !list.some((x) => sameId(x.id, oldId))) return { ok: false, matrix: m, reason: "missing" };
    if (!id) return { ok: false, matrix: m, reason: "empty" };
    if (list.some((x) => sameId(x.id, id) && !sameId(x.id, oldId))) return { ok: false, matrix: m, reason: "duplicate" };
    const out = clone(m);
    const entry = listOf(out, kind).find((x) => sameId(x.id, oldId));
    entry.id = id;
    for (const l of out.links) {
      if (kind === "requirement" && sameId(l.req, oldId)) l.req = id;
      if (kind !== "requirement" && l.kind === kind && sameId(l.item, oldId)) l.item = id;
    }
    return { ok: true, matrix: out, reason: "" };
  }

  function setText(m, kind, id, text) {
    const out = clone(m);
    const entry = (listOf(out, kind) || []).find((x) => sameId(x.id, id));
    if (entry) entry.text = cleanText(text);
    return out;
  }

  function moveEntry(m, kind, id, step) {
    const out = clone(m);
    const list = listOf(out, kind) || [];
    const i = list.findIndex((x) => sameId(x.id, id));
    const j = i + step;
    if (i < 0 || j < 0 || j >= list.length) return out;
    [list[i], list[j]] = [list[j], list[i]];
    return out;
  }

  // ---------------------------------------------------------------------------
  // Coverage

  function analyze(m) {
    const kinds = activeKinds(m);
    const rows = m.requirements.map((r) => {
      const linked = {};
      for (const k of KINDS) linked[k] = kinds.includes(k) ? linkedItems(m, r.id, k) : [];
      const hasStory = linked.story.length > 0;
      const hasTest = linked.test.length > 0;
      return { id: r.id, text: r.text, linked, hasStory, hasTest, status: statusOf(hasStory, hasTest) };
    });
    const orphans = {};
    for (const k of KINDS) {
      orphans[k] = kinds.includes(k) ? m.items[k].filter((i) => linkedRequirements(m, k, i.id).length === 0).map((i) => i.id) : [];
    }
    const total = rows.length;
    const noStory = rows.filter((r) => !r.hasStory).map((r) => r.id);
    const noTest = rows.filter((r) => !r.hasTest).map((r) => r.id);
    const covered = rows.filter((r) => r.hasStory && r.hasTest).map((r) => r.id);
    const missing = {};
    for (const k of OPTIONAL_KINDS) missing[k] = kinds.includes(k) ? rows.filter((r) => r.linked[k].length === 0).map((r) => r.id) : [];
    return {
      kinds, rows, total, noStory, noTest, covered, orphans, missing,
      coverage: percentOf(covered.length, total),
      storyCoverage: percentOf(total - noStory.length, total),
      testCoverage: percentOf(total - noTest.length, total),
      linkCount: m.links.filter((l) => kinds.includes(l.kind)).length,
    };
  }

  function statusOf(hasStory, hasTest) {
    if (hasStory && hasTest) return "covered";
    if (!hasStory && !hasTest) return "no-story-or-test";
    return hasStory ? "no-test" : "no-story";
  }

  const STATUS_LABEL = {
    covered: "Covered",
    "no-story": "No story",
    "no-test": "No test",
    "no-story-or-test": "No story or test",
  };

  // Whole percent, rounded down so a matrix is never shown as 100% unless it is.
  function percentOf(part, total) {
    if (!total) return 0;
    return Math.floor((part / total) * 100);
  }

  function filterRows(analysis, filter) {
    const rows = analysis.rows;
    switch (filter) {
      case "gaps": return rows.filter((r) => r.status !== "covered");
      case "no-story": return rows.filter((r) => !r.hasStory);
      case "no-test": return rows.filter((r) => !r.hasTest);
      case "covered": return rows.filter((r) => r.status === "covered");
      default: return rows.slice();
    }
  }

  function summaryLine(analysis) {
    if (!analysis.total) return "Add a requirement to see coverage.";
    const orphanCount = analysis.kinds.reduce((n, k) => n + analysis.orphans[k].length, 0);
    const parts = [`${analysis.coverage}% covered`, `${analysis.covered.length} of ${plural(analysis.total, "requirement")} have a story and a test`];
    if (orphanCount) parts.push(`${plural(orphanCount, "item")} trace to no requirement`);
    return parts.join(". ") + ".";
  }

  function plural(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  // ---------------------------------------------------------------------------
  // Export

  const ORPHAN_TEXT = "(traces to no requirement)";

  // The rows of the exports. withText (the CSV) puts each linked item on a
  // line of its own with its text, "US-1: Sign up with email", so the CSV
  // can be opened again without losing anything. The other exports list
  // the ids, separated by semicolons.
  function exportRows(m, withText) {
    const a = analyze(m);
    const header = ["Requirement ID", "Requirement", ...a.kinds.map((k) => KIND_INFO[k].column), "Status"];
    const cell = (k, ids) => (withText ? ids.map((id) => itemLine(m, k, id)).join("\n") : ids.join("; "));
    const body = a.rows.map((r) => [r.id, r.text, ...a.kinds.map((k) => cell(k, r.linked[k])), STATUS_LABEL[r.status]]);
    for (const k of a.kinds) {
      for (const id of a.orphans[k]) {
        body.push(["", ORPHAN_TEXT, ...a.kinds.map((x) => (x === k ? cell(k, [id]) : "")), "Orphan"]);
      }
    }
    return { header, body, analysis: a };
  }

  function itemLine(m, kind, id) {
    const item = m.items[kind].find((i) => sameId(i.id, id));
    return item && item.text ? `${id}: ${item.text}` : id;
  }

  function csvCell(v) {
    let s = String(v == null ? "" : v);
    // A cell starting with = + - @ could run as a formula in a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function toCSV(m) {
    const { header, body } = exportRows(m, true);
    return [header, ...body].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function mdCell(v) {
    return String(v == null ? "" : v).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ") || " ";
  }

  function toMarkdown(m) {
    const { header, body, analysis } = exportRows(m);
    const lines = [];
    if (m.name) lines.push(`## ${mdCell(m.name)}`, "");
    lines.push(summaryLine(analysis), "");
    lines.push(`| ${header.map(mdCell).join(" | ")} |`);
    lines.push(`| ${header.map(() => "---").join(" | ")} |`);
    for (const row of body) lines.push(`| ${row.map(mdCell).join(" | ")} |`);
    return lines.join("\n") + "\n";
  }

  // Tab-separated rows, the plain text that goes with Copy formatted, so a
  // paste into Excel lands in columns. Tabs and line breaks inside a cell
  // would start a new cell or row, so they become spaces.
  function tsvCell(v) {
    return String(v == null ? "" : v).replace(/[\t\r\n]+/g, " ").trim();
  }

  function toTSV(m) {
    const { header, body } = exportRows(m);
    return [header, ...body].map((row) => row.map(tsvCell).join("\t")).join("\r\n") + "\r\n";
  }

  function escapeHTML(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // Status colours, as cell backgrounds, so the table reads the same once
  // pasted into Word, Outlook, Confluence, Jira or Teams.
  const STATUS_BG = { Covered: "#EAF5EE", Orphan: "#FFF6DC" };
  const GAP_BG = "#FCEDEB";
  const CELL = "border:1px solid #9AA5B5;padding:4px 8px;text-align:left;vertical-align:top";

  // A self-contained HTML fragment of the matrix for the clipboard: the
  // name, the coverage line and the table. Every piece of text is escaped.
  function toHTML(m) {
    const { header, body, analysis } = exportRows(m);
    const out = [];
    if (m.name) out.push(`<h2>${escapeHTML(m.name)}</h2>`);
    out.push(`<p>${escapeHTML(summaryLine(analysis))}</p>`);
    out.push('<table style="border-collapse:collapse;border:1px solid #9AA5B5">');
    out.push(`<thead><tr>${header.map((x) => `<th style="${CELL};background:#E8EDF4">${escapeHTML(x)}</th>`).join("")}</tr></thead>`);
    out.push("<tbody>");
    for (const row of body) {
      const status = row[row.length - 1];
      const cells = row.map((x, i) => {
        const bg = i === row.length - 1 ? `;background:${STATUS_BG[status] || GAP_BG}` : "";
        return `<td style="${CELL}${bg}">${escapeHTML(x)}</td>`;
      });
      out.push(`<tr>${cells.join("")}</tr>`);
    }
    out.push("</tbody></table>");
    return out.join("\n");
  }

  // ---------------------------------------------------------------------------
  // Import

  // Splits pasted text into rows of cells. Tabs win; otherwise commas or
  // semicolons, whichever the first line has more of. Quotes work as in CSV.
  function parseDelimited(text) {
    const src = String(text == null ? "" : text).replace(/^\uFEFF/, "");
    const first = src.split(/\r?\n/).find((l) => l.trim()) || "";
    const outside = first.replace(/"[^"]*"/g, "");
    const commas = (outside.match(/,/g) || []).length;
    const semis = (outside.match(/;/g) || []).length;
    const delim = outside.includes("\t") ? "\t" : semis > commas ? ";" : commas ? "," : semis ? ";" : null;
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (quoted) {
        if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"' && cell.trim() === "") {
        quoted = true;
        cell = "";
      } else if (delim && c === delim) {
        row.push(cell);
        cell = "";
      } else if (c === "\n" || c === "\r") {
        if (c === "\r" && src[i + 1] === "\n") i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else cell += c;
    }
    row.push(cell);
    rows.push(row);
    return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x !== ""));
  }

  // The first cell of a header row, including the column names Jira and
  // Azure DevOps use in their exports.
  const HEADER_WORDS = /^(#|no\.?|key|id|ref|reference|issue key|work item id|title|summary|(requirement|req|story|user story|test|test case|design|release)s?( id| key| no\.?)?)$/i;
  const INLINE_ID = /^([A-Za-z][\w.]*[-_.]?\d+[\w.]*)\s*[:\-–]\s*(.+)$/;

  // A cell that starts with = + - or @ gets an apostrophe in the CSV, so a
  // spreadsheet doesn't run it as a formula. It comes off again here.
  function unguard(cell) {
    const s = String(cell == null ? "" : cell).trim();
    return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
  }

  // The columns of a list of requirements, stories, tests, designs or
  // releases, as the shared import matches them to a header row: the id,
  // the text, and (not for requirements) the requirement ids it traces to.
  // Each also answers to the usual Jira and Azure DevOps names: Issue key or
  // ID, Summary or Title, and Epic Link or Parent.
  function listFields(kind) {
    const words = kind === "requirement"
      ? ["requirement", "requirements", "requirement text"]
      : [KIND_INFO[kind].one, KIND_INFO[kind].many, KIND_INFO[kind].column.toLowerCase(), ...(kind === "story" ? ["story", "stories"] : kind === "test" ? ["test case", "test cases"] : [])];
    const fields = [
      { key: "id", label: "ID", aliases: ["requirement id", "req id", "story id", "user story id", "test id", "test case id", "design id", "release id", "number", "no"] },
      { key: "text", label: "Text", aliases: ["title", "summary", "name", ...words, "description", "details"] },
    ];
    if (kind !== "requirement") {
      fields.push({ key: "traces", label: "Traces to", aliases: ["trace to", "traces", "requirement ids", "requirement id", "requirements", "requirement", "req ids", "covers", "linked requirements", "epic link", "parent key", "parent link", "parent", "parent id"] });
    }
    return fields;
  }

  // Reads pasted lines into entries: { rows: [{ id, text, traces: [] }], notes }.
  // A header row names the columns (see listFields), in any order. Without
  // one the columns are: id, text, and optionally the requirement ids it
  // traces to. A single column is read as "ID: text", or as text that gets
  // a new id. existing is the list the rows are going into: a row without
  // an id gets the next id free in that list and in the paste, so it's
  // added as a new entry instead of replacing the text of one already there.
  function parseEntries(text, kind, existing) {
    const rows = parseDelimited(text).map((r) => r.map(unguard));
    const notes = [];
    const fields = listFields(kind);
    const guess = Imp && rows.length ? Imp.guessColumns(rows[0], fields) : null;
    const named = guess && guess.hasHeader && (guess.map.id >= 0 || guess.map.text >= 0) ? guess.map : null;
    const at = (cells, col) => (col >= 0 ? cells[col] || "" : "");
    if (named || (rows.length && HEADER_WORDS.test(rows[0][0]))) rows.shift();
    const read = rows.map((cells) => {
      if (named) {
        return {
          id: cleanId(at(cells, named.id)),
          text: cleanText(at(cells, named.text)),
          traces: kind !== "requirement" && named.traces >= 0 ? splitIds(at(cells, named.traces)) : [],
        };
      }
      let id = "";
      let body = "";
      let traces = [];
      if (cells.length >= 2) {
        id = cleanId(cells[0]);
        body = cleanText(cells[1]);
        if (cells.length >= 3 && kind !== "requirement") traces = splitIds(cells.slice(2).join(";"));
      } else {
        const match = cells[0].match(INLINE_ID);
        if (match) {
          id = cleanId(match[1]);
          body = cleanText(match[2]);
        } else body = cleanText(cells[0]);
      }
      return { id, text: body, traces };
    });
    const prefix = prefixOf(kind);
    const taken = (Array.isArray(existing) ? existing : []).filter((x) => x && x.id).map((x) => ({ id: x.id }));
    for (const e of read) if (e.id) taken.push({ id: e.id });
    const out = [];
    for (const e of read) {
      if (!e.id && !e.text) continue;
      if (!e.id) {
        e.id = nextId(taken, prefix);
        taken.push({ id: e.id });
      }
      if (out.some((o) => sameId(o.id, e.id))) {
        notes.push(`${e.id} appears more than once. Only the first one was kept.`);
        continue;
      }
      out.push(e);
    }
    return { rows: out, notes };
  }

  // Trace ids are separated by semicolons or commas. Spaces stay inside an
  // id, so "Sign up" is one name, not two.
  function splitIds(s) {
    return String(s).split(/[;,]+/).map(cleanId).filter(Boolean);
  }

  // Adds parsed entries to the matrix. An id already there keeps its links
  // and gets the new text. Trace ids that name no requirement are noted.
  function importEntries(m, kind, parsed) {
    let out = clone(m);
    const notes = parsed.notes.slice();
    let added = 0;
    let updated = 0;
    const list = listOf(out, kind);
    if (!list) return { matrix: out, added, updated, notes };
    for (const e of parsed.rows) {
      const existing = list.find((x) => sameId(x.id, e.id));
      if (existing) {
        if (e.text) existing.text = e.text;
        updated++;
      } else {
        list.push({ id: e.id, text: e.text });
        added++;
      }
    }
    for (const e of parsed.rows) {
      for (const req of e.traces) {
        if (out.requirements.some((r) => sameId(r.id, req))) out = setLink(out, req, kind, e.id, true);
        else notes.push(`${e.id} traces to ${req}, which isn't a requirement here, so that link was skipped.`);
      }
    }
    return { matrix: out, added, updated, notes };
  }

  // ---------------------------------------------------------------------------
  // A whole matrix, one row per requirement: this tool's own CSV, or a
  // spreadsheet laid out the same way. The link columns hold ids, separated
  // by semicolons or commas, or one item a line as "US-1: text".

  const MATRIX_FIELDS = [
    { key: "id", label: "Requirement ID", aliases: ["req id", "requirement key", "requirement no", "req no"] },
    { key: "text", label: "Requirement", aliases: ["requirement text", "requirements", "title", "summary", "name", "description"] },
    { key: "story", label: "User stories", aliases: ["user story", "stories", "story", "story ids", "user story ids", "linked stories"] },
    { key: "test", label: "Tests", aliases: ["test", "test cases", "test case", "test ids", "linked tests"] },
    { key: "design", label: "Designs", aliases: ["design", "design ids", "wireframes", "mockups"] },
    { key: "release", label: "Releases", aliases: ["release", "target release"] },
    { key: "status", label: "Status" },
  ];

  // The rows and column map when the text is a whole matrix, or null. It
  // is when the header names a requirement column and a story, test or
  // design column (or Releases), and either the rows go to requirements or
  // the header has this tool's own "Requirement ID".
  function matrixColumns(text, kind) {
    if (!Imp) return null;
    const rows = parseDelimited(text);
    if (!rows.length) return null;
    const guess = Imp.guessColumns(rows[0], MATRIX_FIELDS);
    if (!guess.hasHeader) return null;
    const map = guess.map;
    const keys = rows[0].map((c) => Imp.headerKey(c));
    const links = map.story >= 0 || map.test >= 0 || map.design >= 0 || (map.release >= 0 && keys[map.release] === "releases");
    const ours = keys.includes("requirement id");
    if (!links || (map.id < 0 && map.text < 0) || (kind !== "requirement" && !ours)) return null;
    return { rows, map };
  }

  function isMatrixTable(text, kind) {
    return Boolean(matrixColumns(text, kind || "requirement"));
  }

  // One link cell: { id, text } per item.
  function readLinkCell(cell) {
    const out = [];
    for (const line of unguard(cell).split(/\r\n|\r|\n/)) {
      const l = line.trim();
      if (!l) continue;
      const named = l.match(/^([^:;,]{1,40}?)\s*:(?:\s+(.*))?$/);
      if (named) out.push({ id: cleanId(named[1]), text: cleanText(named[2] || "") });
      else for (const id of splitIds(l)) out.push({ id, text: "" });
    }
    return out.filter((x) => x.id);
  }

  // Adds a whole matrix table to m: requirements, the items in the link
  // columns and the links between them. Ids already there keep their links
  // and take the new text when the table has one; nothing is removed. A
  // row with no requirement id gets the next free one, unless it's an
  // orphan row, which only lists items. Columns for designs or releases
  // switch those on. Returns { matrix, added, updated, links } or null when
  // the text isn't a matrix; added and updated count per kind.
  function importMatrixTable(m, text, kind) {
    const found = matrixColumns(text, kind || "requirement");
    if (!found) return null;
    const { rows, map } = found;
    const out = normalize(m);
    const kinds = KINDS.filter((k) => map[k] >= 0);
    const added = { requirement: 0, story: 0, test: 0, design: 0, release: 0 };
    const updated = { requirement: 0, story: 0, test: 0, design: 0, release: 0 };
    let links = 0;
    for (const k of kinds) if (OPTIONAL_KINDS.includes(k)) out.extras[k] = true;
    const put = (which, list, prefix, id, body) => {
      let entry = list.find((x) => sameId(x.id, id));
      if (entry) {
        if (body && entry.text !== body) {
          entry.text = body;
          updated[which]++;
        }
        return entry;
      }
      entry = { id: id || nextId(list, prefix), text: body };
      list.push(entry);
      added[which]++;
      return entry;
    };
    const cell = (cells, col) => (col >= 0 ? unguard(cells[col]) : "");
    for (const cells of rows.slice(1)) {
      if (!cells.some((c) => c !== "")) continue;
      const id = cleanId(cell(cells, map.id));
      const body = cleanText(cell(cells, map.text));
      const orphan = !id && (body === ORPHAN_TEXT || /^orphan$/i.test(cell(cells, map.status)));
      const req = orphan || (!id && !body) ? null : put("requirement", out.requirements, REQ_PREFIX, id, body);
      for (const k of kinds) {
        for (const it of readLinkCell(cells[map[k]])) {
          const item = put(k, out.items[k], KIND_INFO[k].prefix, it.id, it.text);
          if (req && !isLinked(out, req.id, k, item.id)) {
            out.links.push({ req: req.id, kind: k, item: item.id });
            links++;
          }
        }
      }
    }
    return { matrix: normalize(out), added, updated, links };
  }

  function clone(m) {
    return JSON.parse(JSON.stringify(m));
  }

  return {
    KINDS, OPTIONAL_KINDS, KIND_INFO, REQ_PREFIX, FILTERS, STATUS_LABEL, MAX_ID, MAX_TEXT,
    blankMatrix, normalize, cleanId, cleanText, sameId, activeKinds,
    isLinked, setLink, toggleLink, linkedItems, linkedRequirements,
    nextId, addEntry, removeEntry, renameEntry, setText, moveEntry,
    analyze, filterRows, summaryLine, percentOf,
    exportRows, csvCell, toCSV, toMarkdown, tsvCell, toTSV, escapeHTML, toHTML,
    parseDelimited, parseEntries, importEntries, splitIds, listFields, unguard,
    MATRIX_FIELDS, ORPHAN_TEXT, isMatrixTable, readLinkCell, importMatrixTable,
  };
});
