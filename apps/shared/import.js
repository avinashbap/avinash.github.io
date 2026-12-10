/*
 * Importing rows into a tool: pasted from a spreadsheet, exported from Jira
 * or Azure DevOps, or opened from a CSV file.
 *
 *   parseTable(text) -> { rows, delimiter, lines }
 *     rows: string[][], every cell trimmed. Blank rows at the start and end
 *     are dropped; blank rows in between are kept, so line numbers stay true.
 *     delimiter: "\t", ";" or ",". lines: the line of the text where each
 *     row starts (a quoted cell can hold line breaks).
 *   isExcelFile(bytesOrName) and EXCEL_MESSAGE
 *   FIELD_ALIASES: field key -> the lower-case column names it goes by
 *   headerKey(cell): a column name as it's compared with the aliases
 *   guessColumns(header, fields, hasHeader?) -> { hasHeader, map }
 *   toRecords(rowsOrTable, map, hasHeader, fields?) -> { records, skipped, lines }
 *   readLevel(value, max) -> 1..max or null
 *   panel(container, options) -> { open(text?), clear() }   (browser only)
 *
 * Runs in the browser (window.AvinashImport) and in Node (require). It makes
 * no network requests and saves nothing.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AvinashImport = Object.assign(root.AvinashImport || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Tried in this order: the first that splits the text consistently wins.
  const DELIMITERS = ["\t", ";", ","];
  const SAMPLE_CHARS = 65536;
  const SAMPLE_ROWS = 20;
  const MAX_FILE_BYTES = 10 * 1024 * 1024;

  const EXCEL_MESSAGE = "This is an Excel file. Save it as CSV, or select the cells in Excel and paste them here.";

  // ---------------------------------------------------------------------------
  // Reading delimited text

  function parseTable(text) {
    const s = String(text == null ? "" : text).replace(/^﻿/, "");
    const delimiter = detectDelimiter(s);
    const out = trimBlankEnds(parseWith(s, delimiter));
    return { rows: out.rows, delimiter, lines: out.lines };
  }

  // A delimiter qualifies when it splits the first row into two or more
  // cells and splits most of the next rows too. Text that no delimiter
  // splits that way is one column.
  function detectDelimiter(s) {
    const sample = s.length > SAMPLE_CHARS ? s.slice(0, SAMPLE_CHARS) : s;
    for (const d of DELIMITERS) {
      const rows = scan(sample, d).rows.filter((r) => !isBlankRow(r)).slice(0, SAMPLE_ROWS);
      if (!rows.length || rows[0].length < 2) continue;
      const wide = rows.filter((r) => r.length >= 2).length;
      if (wide / rows.length >= 0.6) return d;
    }
    return "\t";
  }

  // Quoted cells can hold the delimiter, doubled quotes and line breaks.
  // A quote left open to the end of the text means the quotes can't be
  // trusted, so the text is read again one line at a time.
  function parseWith(s, delim) {
    const out = scan(s, delim);
    return out.unclosed ? scanLines(s, delim) : out;
  }

  function scan(s, delim) {
    const rows = [];
    const lines = [];
    let row = [];
    let cell = "";
    let quoted = false;
    let wasQuoted = false;
    let line = 1;
    let rowLine = 1;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"') {
          if (s[i + 1] === '"') { cell += '"'; i++; }
          else quoted = false;
        } else if (ch === "\r" || ch === "\n") {
          if (ch === "\r" && s[i + 1] === "\n") i++;
          cell += "\n";
          line++;
        } else cell += ch;
      } else if (ch === '"' && !wasQuoted && cell.trim() === "") {
        quoted = true;
        wasQuoted = true;
        cell = "";
      } else if (ch === delim) {
        row.push(cell.trim());
        cell = "";
        wasQuoted = false;
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(cell.trim());
        rows.push(row);
        lines.push(rowLine);
        row = [];
        cell = "";
        wasQuoted = false;
        line++;
        rowLine = line;
      } else cell += ch;
    }
    if (cell !== "" || row.length || wasQuoted) {
      row.push(cell.trim());
      rows.push(row);
      lines.push(rowLine);
    }
    return { rows, lines, unclosed: quoted };
  }

  function scanLines(s, delim) {
    const rows = [];
    const lines = [];
    s.split(/\r\n|\r|\n/).forEach((text, i) => {
      const one = scan(text, delim);
      rows.push(one.unclosed ? text.split(delim).map((c) => c.trim()) : one.rows[0] || [""]);
      lines.push(i + 1);
    });
    return { rows, lines, unclosed: false };
  }

  function trimBlankEnds(out) {
    let start = 0;
    let end = out.rows.length;
    while (start < end && isBlankRow(out.rows[start])) start++;
    while (end > start && isBlankRow(out.rows[end - 1])) end--;
    return { rows: out.rows.slice(start, end), lines: out.lines.slice(start, end) };
  }

  function isBlankRow(row) {
    return !row || row.every((c) => String(c == null ? "" : c).trim() === "");
  }

  // ---------------------------------------------------------------------------
  // Excel workbooks

  // An .xlsx file is a zip archive (it starts with PK and bytes 3 and 4); an
  // old .xls file is an OLE2 compound file. Read as text, either is garbage.
  const EXCEL_NAME = /\.(xlsx|xlsm|xlsb|xls)$/i;
  const ZIP = [0x50, 0x4b, 0x03, 0x04];
  const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

  function isExcelFile(bytesOrName) {
    const x = bytesOrName;
    if (x == null) return false;
    if (typeof x === "string") return EXCEL_NAME.test(x.trim());
    if (typeof ArrayBuffer !== "undefined" && x instanceof ArrayBuffer) return isExcelBytes(new Uint8Array(x));
    if (typeof x.length !== "number" && typeof x.name === "string") return EXCEL_NAME.test(x.name.trim());
    return isExcelBytes(x);
  }

  function isExcelBytes(b) {
    const starts = (sig) => b.length >= sig.length && sig.every((v, k) => b[k] === v);
    return starts(ZIP) || starts(OLE2);
  }

  // ---------------------------------------------------------------------------
  // Matching columns to fields

  const FIELD_ALIASES = freeze({
    title: ["title", "name", "summary", "item", "story", "requirement", "task", "feature"],
    id: ["id", "key", "issue key", "issue id", "work item id", "ref", "reference", "#"],
    type: ["type", "issue type", "work item type", "kind"],
    description: ["description", "details", "cause", "notes on the item"],
    criteria: ["acceptance criteria", "criteria", "ac"],
    status: ["status", "state", "column"],
    priority: ["priority", "moscow"],
    points: ["story points", "points", "estimate", "effort", "size", "story point estimate"],
    owner: ["owner", "assignee", "assigned to", "responsible"],
    due: ["due", "due date", "target date", "deadline"],
    start: ["start", "start date"],
    end: ["end", "end date", "finish", "finish date"],
    parent: ["parent summary", "parent", "epic", "epic link", "epic name", "parent link", "activity"],
    release: ["release", "fix version", "fix versions", "iteration", "iteration path", "sprint"],
    theme: ["theme", "area", "area path", "component", "components", "goal"],
    notes: ["notes", "comments", "comment", "remarks"],
  });

  // "Custom field (Story Points)" and "Fix Version/s" are how Jira names
  // some columns in its CSV export; both compare as the plain name.
  function headerKey(cell) {
    let s = String(cell == null ? "" : cell).replace(/^﻿/, "").trim().toLowerCase();
    s = s.replace(/[’‘`]/g, "'").replace(/\s+/g, " ");
    s = s.replace(/^custom field\s*\((.*)\)$/, "$1");
    s = s.replace(/\/s\b/g, "");
    s = s.replace(/[_]+/g, " ").replace(/\s*\([^)]*\)$/, "").replace(/[\s:*]+$/, "");
    return s.replace(/\s+/g, " ").trim();
  }

  function tokens(s) {
    return String(s).split(/[^a-z0-9#']+/).filter(Boolean);
  }

  function fieldList(fields) {
    return (Array.isArray(fields) ? fields : []).filter((f) => f && f.key).map((f) => {
      const names = [f.label, ...(Array.isArray(f.aliases) ? f.aliases : []), String(f.key).replace(/[-_]+/g, " "), ...(FIELD_ALIASES[f.key] || [])];
      const aliases = [];
      for (const n of names) {
        const k = headerKey(n);
        if (k && !aliases.includes(k)) aliases.push(k);
      }
      return { key: String(f.key), label: String(f.label || f.key), required: !!f.required, aliases };
    });
  }

  // Exact names first, then names that contain an alias as whole words
  // ("Risk title" holds the title). Each column is used once. With no
  // header row, fields take the columns in order.
  function guessColumns(header, fields, hasHeader) {
    const cells = (Array.isArray(header) ? header : []).map(headerKey);
    const list = fieldList(fields);
    const map = {};
    for (const f of list) map[f.key] = -1;
    const exact = exactMatches(cells, list);
    const contains = containsMatches(cells, list);
    const header1 = typeof hasHeader === "boolean" ? hasHeader : looksLikeHeader(header, cells, exact, contains);
    if (!header1) {
      list.forEach((f, i) => { map[f.key] = i < cells.length ? i : -1; });
      return { hasHeader: false, map };
    }
    const usedCols = new Set();
    for (const m of exact.concat(contains)) {
      if (map[m.key] !== -1 || usedCols.has(m.col)) continue;
      map[m.key] = m.col;
      usedCols.add(m.col);
    }
    return { hasHeader: true, map };
  }

  function exactMatches(cells, list) {
    const out = [];
    list.forEach((f, fi) => {
      cells.forEach((c, col) => {
        const a = c ? f.aliases.indexOf(c) : -1;
        if (a !== -1) out.push({ key: f.key, col, rank: [a, fi, col] });
      });
    });
    return out.sort((x, y) => cmp(x.rank, y.rank));
  }

  function containsMatches(cells, list) {
    const out = [];
    const cellTokens = cells.map(tokens);
    list.forEach((f, fi) => {
      cellTokens.forEach((ct, col) => {
        if (!ct.length || ct.length > 6) return;
        let best = null;
        f.aliases.forEach((alias, a) => {
          const at = tokens(alias);
          const pos = findRun(ct, at);
          if (pos === -1) return;
          const endsLast = pos + at.length === ct.length ? 0 : 1;
          const rank = [-at.length, endsLast, ct.length - at.length, a, fi, col];
          if (!best || cmp(rank, best) < 0) best = rank;
        });
        if (best) out.push({ key: f.key, col, rank: best });
      });
    });
    return out.sort((x, y) => cmp(x.rank, y.rank));
  }

  function findRun(hay, needle) {
    if (!needle.length || needle.length > hay.length) return -1;
    for (let i = 0; i + needle.length <= hay.length; i++) {
      if (needle.every((t, k) => hay[i + k] === t)) return i;
    }
    return -1;
  }

  function cmp(a, b) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
  }

  // A header row names at least one field exactly (or two loosely, in short
  // cells) and isn't mostly numbers.
  function looksLikeHeader(header, cells, exact, contains) {
    const filled = (header || []).map((c) => String(c == null ? "" : c).trim()).filter(Boolean);
    if (!filled.length) return false;
    const numbers = filled.filter((c) => /^[-+]?[\d\s.,:/%-]+$/.test(c) && /\d/.test(c)).length;
    if (numbers * 2 > filled.length) return false;
    if (exact.length) return true;
    const loose = new Set(contains.filter((m) => tokens(cells[m.col]).length <= 3).map((m) => m.col));
    return loose.size >= 2;
  }

  // ---------------------------------------------------------------------------
  // Rows to records

  // rowsOrTable is the rows, or parseTable's result (then skipped rows are
  // reported by their line in the text). Blank rows are passed over quietly;
  // rows missing a required field are listed in skipped.
  function toRecords(rowsOrTable, map, hasHeader, fields) {
    const isTable = rowsOrTable && !Array.isArray(rowsOrTable) && Array.isArray(rowsOrTable.rows);
    const rows = isTable ? rowsOrTable.rows : Array.isArray(rowsOrTable) ? rowsOrTable : [];
    const lineOf = (i) => (isTable && rowsOrTable.lines && rowsOrTable.lines[i]) || i + 1;
    const list = fieldList(fields);
    const keys = Object.keys(map || {});
    for (const f of list) if (!keys.includes(f.key)) keys.push(f.key);
    const required = list.filter((f) => f.required);
    const records = [];
    const lines = [];
    const skipped = [];
    for (let i = hasHeader ? 1 : 0; i < rows.length; i++) {
      const row = rows[i] || [];
      if (isBlankRow(row)) continue;
      const rec = {};
      for (const k of keys) {
        const c = map && typeof map[k] === "number" ? map[k] : -1;
        rec[k] = c >= 0 && row[c] != null ? String(row[c]).trim() : "";
      }
      const missing = required.find((f) => !rec[f.key]);
      if (missing) skipped.push({ line: lineOf(i), reason: `no ${lowerFirst(missing.label)}` });
      else {
        records.push(rec);
        lines.push(lineOf(i));
      }
    }
    return { records, skipped, lines };
  }

  function lowerFirst(s) {
    return /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
  }

  // ---------------------------------------------------------------------------
  // Levels such as likelihood, impact, influence or interest

  // Where each word sits on a scale from the lowest (0) to the highest (1).
  const LEVEL_WORDS = {
    0: ["very low", "vl", "lowest", "very unlikely", "rare", "negligible", "insignificant", "trivial", "minimal"],
    0.25: ["low", "l", "minor", "unlikely"],
    0.5: ["medium", "med", "m", "moderate", "possible", "average", "mid", "normal"],
    0.75: ["high", "h", "major", "likely", "significant"],
    1: ["very high", "vh", "highest", "critical", "very likely", "almost certain", "certain", "severe", "extreme", "catastrophic"],
  };
  const LEVEL_POSITION = {};
  for (const [pos, words] of Object.entries(LEVEL_WORDS)) for (const w of words) LEVEL_POSITION[w] = Number(pos);

  function readLevel(value, max) {
    const top = Math.floor(Number(max));
    if (!(top >= 1)) return null;
    if (typeof value === "number") return levelFromNumber(value, top);
    const v = String(value == null ? "" : value).trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
    if (!v) return null;
    const word = levelFromWord(v, top);
    if (word !== null) return word;
    const pct = v.match(/^(\d+(?:[.,]\d+)?)\s*%$/);
    if (pct) return levelFromPercent(toNumber(pct[1]), top);
    if (/^\d+(?:[.,]\d+)?$/.test(v)) return levelFromNumber(toNumber(v), top);
    // "4 - High", "High (4)", "3. Medium"
    const bare = v.replace(/^\d+(?:[.,]\d+)?\s*[.:)]?\s*/, "").replace(/\s*\([^)]*\)$/, "").trim();
    if (bare && bare !== v) {
      const w = levelFromWord(bare, top);
      if (w !== null) return w;
    }
    const lead = v.match(/^(\d+)\s*[.:)]?\s+\S/);
    return lead ? levelFromNumber(Number(lead[1]), top) : null;
  }

  function levelFromWord(v, top) {
    if (!Object.prototype.hasOwnProperty.call(LEVEL_POSITION, v)) return null;
    const pos = LEVEL_POSITION[v];
    if (top <= 3) {
      if (pos < 0.5) return 1;
      if (pos > 0.5) return top;
      return Math.ceil(top / 2);
    }
    return 1 + Math.round(pos * (top - 1));
  }

  function levelFromNumber(n, top) {
    if (!isFinite(n) || n <= 0) return null;
    if (n < 1) return levelFromPercent(n * 100, top);
    if (n > top) return null;
    return Math.min(top, Math.max(1, Math.round(n)));
  }

  // For a 1 to 5 scale: 0-20% is 1, 21-40% is 2 ... 81-100% is 5.
  function levelFromPercent(p, top) {
    if (!isFinite(p) || p < 0 || p > 100) return null;
    return Math.min(top, Math.max(1, Math.ceil(p / (100 / top) - 1e-9)));
  }

  function toNumber(s) {
    return Number(String(s).replace(",", "."));
  }

  // ---------------------------------------------------------------------------
  // The import panel (browser only)

  // options: { fields, title, hint, label, allowReplace, idPrefix,
  //            onImport({ records, skipped, mode: "add" | "replace" }) -> message }
  // Everything is built with DOM methods and textContent, never innerHTML,
  // because pasted rows are untrusted text. The panel saves nothing: the
  // tool does that in onImport.
  function panel(container, options) {
    const opts = options || {};
    const doc = container.ownerDocument;
    const win = doc.defaultView;
    const p = String(opts.idPrefix || "imp");
    const fields = (Array.isArray(opts.fields) ? opts.fields : []).filter((f) => f && f.key);
    const labels = fields.map((f) => String(f.label || f.key));
    const state = { table: null, sig: "", hasHeader: false, width: 0, timer: null };

    const el = (tag, attrs, text) => {
      const node = doc.createElement(tag);
      if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v === true ? "" : String(v));
      if (text !== undefined && text !== null) node.textContent = String(text);
      return node;
    };

    const root = el("div", { class: "imp-panel", id: `${p}-panel` });
    if (opts.title) root.append(el("p", { class: "imp-title" }, opts.title));
    const label = el("label", { class: "imp-label", for: `${p}-text` }, opts.label || "Paste rows from a spreadsheet, Jira or Azure DevOps");
    const hint = el("p", { class: "imp-hint", id: `${p}-hint` }, opts.hint || defaultHint(labels));
    const text = el("textarea", {
      class: "imp-text", id: `${p}-text`, "aria-describedby": `${p}-hint`, spellcheck: "false",
      autocomplete: "off", autocapitalize: "off", rows: "6", placeholder: labels.slice(0, 4).join("\t"),
    });
    const fileInput = el("input", { type: "file", id: `${p}-file`, accept: ".csv,.tsv,.txt", hidden: true, tabindex: "-1" });
    const openButton = el("button", { type: "button", class: "imp-open", id: `${p}-open` }, "Open a CSV file");
    const fileRow = el("div", { class: "imp-actions" });
    fileRow.append(openButton, fileInput);

    const mapBox = el("div", { class: "imp-map", id: `${p}-map`, hidden: true });
    const headerBox = el("input", { type: "checkbox", id: `${p}-header` });
    const headerLabel = el("label", { class: "imp-check", for: `${p}-header` });
    headerLabel.append(headerBox, doc.createTextNode(" The first row holds column names"));
    const table = el("table", { class: "imp-columns" });
    table.append(el("caption", null, "Which column holds what"));
    const thead = el("thead");
    const headRow = el("tr");
    headRow.append(el("th", { scope: "col" }, "Field"), el("th", { scope: "col" }, "Column"));
    thead.append(headRow);
    const tbody = el("tbody");
    table.append(thead, tbody);
    const tableWrap = el("div", { class: "imp-table-wrap" });
    tableWrap.append(table);
    const preview = el("p", { class: "imp-preview", id: `${p}-preview` });
    const addButton = el("button", { type: "button", class: "imp-primary", id: `${p}-add`, "aria-describedby": `${p}-preview` }, "Add to my list");
    const replaceButton = opts.allowReplace === false ? null
      : el("button", { type: "button", class: "imp-replace", id: `${p}-replace`, "aria-describedby": `${p}-preview` }, "Replace my list");
    const actions = el("div", { class: "imp-actions" });
    actions.append(addButton);
    if (replaceButton) actions.append(replaceButton);
    mapBox.append(headerLabel, tableWrap, preview, actions);

    const status = el("p", { class: "imp-status", id: `${p}-status`, role: "status", "aria-live": "polite" });
    root.append(label, hint, text, fileRow, mapBox, status);
    container.append(root);

    const selects = {};

    // --- Reading the text

    function update() {
      if (state.timer) { win.clearTimeout(state.timer); state.timer = null; }
      const value = text.value;
      if (!value.trim()) {
        state.table = null;
        state.sig = "";
        mapBox.hidden = true;
        return;
      }
      const t = parseTable(value);
      state.table = t;
      const header = t.rows[0] || [];
      const width = t.rows.slice(0, 200).reduce((n, r) => Math.max(n, r.length), 0);
      const sig = [t.delimiter, width, header.join("\u0001")].join("\u0002");
      if (sig !== state.sig) {
        state.sig = sig;
        state.width = width;
        const guess = guessColumns(header, fields);
        state.hasHeader = guess.hasHeader;
        buildPicker(guess.map);
      }
      mapBox.hidden = false;
      showPreview();
    }

    function buildPicker(map) {
      headerBox.checked = state.hasHeader;
      const rows = state.table ? state.table.rows : [];
      const names = columnNames(rows, state.width, state.hasHeader);
      tbody.replaceChildren();
      for (const f of fields) {
        const id = `${p}-col-${String(f.key).replace(/[^A-Za-z0-9_-]/g, "-")}`;
        const tr = el("tr", f.required ? { class: "imp-required" } : null);
        const th = el("th", { scope: "row" });
        const lab = el("label", { for: id }, String(f.label || f.key));
        if (f.required) lab.append(doc.createTextNode(" "), el("span", { class: "imp-req" }, "(required)"));
        th.append(lab);
        const select = el("select", { id, "aria-required": f.required ? "true" : null });
        select.append(el("option", { value: "-1" }, "Not used"));
        names.forEach((name, i) => select.append(el("option", { value: String(i) }, name)));
        select.value = String(typeof map[f.key] === "number" ? map[f.key] : -1);
        select.addEventListener("change", showPreview);
        selects[f.key] = select;
        const td = el("td");
        td.append(select);
        tr.append(th, td);
        tbody.append(tr);
      }
    }

    function columnNames(rows, width, hasHeader) {
      const header = rows[0] || [];
      const names = [];
      for (let i = 0; i < width; i++) {
        const n = i + 1;
        if (hasHeader) {
          const h = String(header[i] || "").trim();
          const dup = h && header.filter((x) => String(x || "").trim() === h).length > 1;
          names.push(h ? (dup ? `${h} (column ${n})` : h) : `Column ${n}`);
        } else {
          const sample = rows.map((r) => String(r[i] || "").trim()).find(Boolean) || "";
          names.push(sample ? `Column ${n}: ${clip(sample.replace(/\s+/g, " "), 40)}` : `Column ${n}`);
        }
      }
      return names;
    }

    function currentMap() {
      const map = {};
      for (const f of fields) map[f.key] = selects[f.key] ? Number(selects[f.key].value) : -1;
      return map;
    }

    function result() {
      if (!state.table) return { records: [], skipped: [] };
      return toRecords(state.table, currentMap(), state.hasHeader, fields);
    }

    function showPreview() {
      const r = result();
      const map = currentMap();
      const unset = fields.filter((f) => f.required && map[f.key] < 0).map((f) => String(f.label || f.key));
      let message;
      if (unset.length) message = `Choose a column for ${joinList(unset)}.`;
      else if (!r.records.length && !r.skipped.length) message = state.hasHeader ? "There are no rows under the column names yet." : "There are no rows yet.";
      else {
        message = `${count(r.records.length, "row")} ready`;
        if (r.skipped.length) {
          const shown = r.skipped.slice(0, 3).map((s) => `line ${s.line}: ${s.reason}`);
          if (r.skipped.length > 3) shown.push(`and ${r.skipped.length - 3} more`);
          message += `, ${r.skipped.length} skipped (${shown.join("; ")})`;
        }
      }
      preview.textContent = message;
      preview.classList.toggle("imp-preview--warn", !r.records.length);
      addButton.disabled = !r.records.length;
      if (replaceButton) replaceButton.disabled = !r.records.length;
    }

    function run(mode) {
      update();
      const r = result();
      if (!r.records.length) return;
      const reply = typeof opts.onImport === "function"
        ? opts.onImport({ records: r.records, skipped: r.skipped, mode })
        : undefined;
      if (reply === false) return;
      const fallback = mode === "replace" ? `Replaced your list with ${count(r.records.length, "row")}.` : `Added ${count(r.records.length, "row")}.`;
      text.value = "";
      update();
      say(typeof reply === "string" && reply ? reply : fallback, "ok");
      text.focus();
    }

    function say(message, tone) {
      status.textContent = message || "";
      status.classList.toggle("imp-status--ok", tone === "ok" && !!message);
      status.classList.toggle("imp-status--warn", tone === "warn" && !!message);
    }

    // --- Files

    function readFile(file) {
      if (!file) return;
      if (isExcelFile(file.name)) { say(EXCEL_MESSAGE, "warn"); return; }
      if (file.size > MAX_FILE_BYTES) { say("This file is too big to open here. Try a CSV under 10 MB.", "warn"); return; }
      const head = new win.FileReader();
      head.onload = () => {
        if (isExcelFile(new Uint8Array(head.result))) { say(EXCEL_MESSAGE, "warn"); return; }
        readText(file);
      };
      head.onerror = () => readText(file);
      head.readAsArrayBuffer(file.slice(0, 8));
    }

    // Older systems often export Windows-1252 rather than UTF-8. Read as
    // UTF-8, such a file has replacement characters where accented letters
    // should be, so it's read again the older way.
    function readText(file, encoding) {
      const reader = new win.FileReader();
      reader.onload = () => {
        const value = String(reader.result || "");
        if (!encoding && value.includes("�")) { readText(file, "windows-1252"); return; }
        text.value = value.replace(/^﻿/, "");
        update();
        const n = state.table ? Math.max(0, state.table.rows.length - (state.hasHeader ? 1 : 0)) : 0;
        say(n ? `Opened ${file.name}. Check the columns below, then add the rows.` : `${file.name} has no rows to bring in.`, n ? "ok" : "warn");
      };
      reader.onerror = () => say(`Couldn't read ${file.name}.`, "warn");
      if (encoding) reader.readAsText(file, encoding);
      else reader.readAsText(file);
    }

    // --- Events

    text.addEventListener("input", () => {
      if (state.timer) win.clearTimeout(state.timer);
      state.timer = win.setTimeout(update, 150);
    });
    headerBox.addEventListener("change", () => {
      state.hasHeader = headerBox.checked;
      const header = state.table ? state.table.rows[0] || [] : [];
      buildPicker(guessColumns(header, fields, state.hasHeader).map);
      showPreview();
    });
    openButton.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      readFile(file);
    });
    text.addEventListener("dragover", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      text.classList.add("imp-dragging");
    });
    text.addEventListener("dragleave", () => text.classList.remove("imp-dragging"));
    text.addEventListener("drop", (e) => {
      text.classList.remove("imp-dragging");
      if (!hasFiles(e)) return;
      e.preventDefault();
      readFile(e.dataTransfer.files[0]);
    });
    addButton.addEventListener("click", () => run("add"));
    if (replaceButton) replaceButton.addEventListener("click", () => run("replace"));

    function hasFiles(e) {
      return !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files"));
    }

    return {
      // Shows the panel (opening a <details> around it), puts the text in
      // when given, and moves the focus to the box.
      open(value) {
        const details = container.closest ? container.closest("details") : null;
        if (details) details.open = true;
        if (typeof value === "string") {
          text.value = value;
          say("");
          update();
        }
        text.focus();
      },
      clear() {
        text.value = "";
        say("");
        update();
      },
    };
  }

  function defaultHint(labels) {
    const which = labels.length ? ` It looks for columns such as ${joinList(labels, "or")}.` : "";
    return `Put column names in the first row.${which} Tabs, commas and semicolons all work, and so do CSV exports from Jira and Azure DevOps.`;
  }

  function count(n, word) {
    return `${n} ${n === 1 ? word : word + "s"}`;
  }

  function joinList(items, last) {
    const and = last || "and";
    if (items.length <= 1) return items.join("");
    return `${items.slice(0, -1).join(", ")} ${and} ${items[items.length - 1]}`;
  }

  function clip(s, n) {
    return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
  }

  function freeze(map) {
    for (const k of Object.keys(map)) Object.freeze(map[k]);
    return Object.freeze(map);
  }

  return {
    EXCEL_MESSAGE, FIELD_ALIASES,
    parseTable, isExcelFile, headerKey, guessColumns, toRecords, readLevel, panel,
  };
});
