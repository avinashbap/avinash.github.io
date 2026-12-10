/*
 * Usage Review Sorter: reads an inventory, suggests a group for each item with
 * the reasons, and builds the summary and exports. No DOM, no network.
 *
 * parseInventory(text) returns
 *   {
 *     rows: [Row],
 *     format: { delimiter, hasHeader, optional: { uses90, users }, extraHeaders: [string] },
 *     issues: [ { level: "error" | "warning" | "info", message } ]
 *   }
 *   Row: { id, item, type, who, often, decision, impact, evidence, group,
 *          confirmedBy, notes, uses90, users, extra: [string] }  every value a string,
 *          kept as typed so nothing is lost on the way back to the sheet
 *
 * normalize(listName, text)  -> { value, raw }  value is the template's word or null
 * parseCount(text)           -> number, null (blank) or NaN (not a number)
 * findPhrases(text, phrases, negations?) -> [ { phrase, index } ]
 * assess(row, rules?)        -> the suggestion for one row (see the end of assess)
 * analyze(rows, rules?)      -> [Analysis]: assess() plus the user's own group, the
 *                               final group, disagreements and duplicates
 * summarize(analyses)        -> counts and shares by group and by type, like the
 *                               template's Summary sheet, plus decision status
 * headline(summary)          -> one plain sentence for the top of the results
 * inventoryTable(analyses, { header, reasonsInNotes }) -> rows for the Inventory sheet
 * toTsv(table), toCsv(table) -> text, with spreadsheet formula injection guarded
 * csvExport(analyses, format, options) -> CSV: every column as typed, your own
 *                               groups in Group, then the sorter's columns.
 *                               parseInventory reads it back to the same rows.
 * handoff(analyses)          -> { payload, sent, retire, undecided }: the items
 *                               to migrate, redesign or automate, as "Item,Notes"
 *                               CSV for Prioritization Calculator
 * markdownSummary(analyses)  -> a short summary for a steering meeting
 * summaryHtml(analyses)      -> the same summary as an HTML fragment with bordered
 *                               tables, for pasting into Word, Outlook, Confluence,
 *                               Jira or Teams. All text is escaped.
 * summaryText(analyses)      -> the same as plain text, tables as tab-separated rows
 * sortItems(analyses, key, direction) -> a sorted copy for the List view; key is
 *                               index | item | type | group | confidence | uses,
 *                               direction asc | desc; blanks always go last
 * serializeInventory(rows, format) -> tab-separated text for the input box
 * blankRow(format), cloneRules(rules)
 *
 * Runs in the browser (window.UsageReviewSorter) and in Node (require).
 */
(function (root, factory) {
  const deps = typeof module === "object" && module.exports ? require("./rules.js") : root.UsageReviewSorter;
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.UsageReviewSorter = Object.assign(root.UsageReviewSorter || {}, api);
})(typeof self !== "undefined" ? self : this, function (R) {
  "use strict";

  const KEYS = R.COLUMNS.map((c) => c.key);
  const OPTIONAL_KEYS = R.OPTIONAL_COLUMNS.map((c) => c.key);
  const MAX_ROWS = 2000;
  const GROUP_NAMES = R.GROUPS.map((g) => g.name);
  const SIGNAL_TOWARD = Object.fromEntries(R.SIGNALS.map((s) => [s.id, s.toward]));
  const CONFIDENCE = ["Low", "Medium", "High"];

  let nextId = 1;

  // ---------------------------------------------------------------------------
  // Reading rows

  function parseInventory(input) {
    const issues = [];
    const text = String(input == null ? "" : input).replace(/^\uFEFF/, "");
    const format = emptyFormat();
    if (!text.trim()) return { rows: [], format, issues };

    // An .xlsx file is a zip archive; reading it as text gives gibberish.
    if (/^PK\u0003\u0004/.test(text) || text.slice(0, 2000).includes("\u0000")) {
      issues.push({ level: "error", message: "This looks like an Excel workbook or another binary file. In Excel, select the rows on the Inventory sheet, copy them and paste them here, or save the sheet as CSV first." });
      return { rows: [], format, issues };
    }

    format.delimiter = detectDelimiter(text);
    let table = splitDelimited(text, format.delimiter);
    if (!table) {
      // A cell opened a quote and never closed it. Read the text again without
      // quote handling rather than swallowing every row after it.
      table = text.split(/\r\n|\r|\n/).map((line) => line.split(format.delimiter));
      issues.push({ level: "warning", message: "A double quote in the text was never closed, so quotes were read as ordinary characters." });
    }
    table = table.map((cells) => cells.map(unguard));

    const filled = table.filter((cells) => cells.some((c) => c.trim() !== ""));
    const blank = table.length - filled.length;
    if (!filled.length) return { rows: [], format, issues };

    const { keys, hasHeader, extraHeaders } = mapColumns(filled[0], issues);
    format.hasHeader = hasHeader;
    format.extraHeaders = extraHeaders;
    format.optional = { uses90: keys.includes("uses90"), users: keys.includes("users") };

    let body = hasHeader ? filled.slice(1) : filled;
    if (body.length > MAX_ROWS) {
      issues.push({ level: "warning", message: `Only the first ${MAX_ROWS.toLocaleString("en-US")} rows were read.` });
      body = body.slice(0, MAX_ROWS);
    }

    const rows = body.map((cells) => {
      const row = blankRow(format);
      cells.forEach((cell, i) => {
        const key = keys[i];
        const value = cell.trim();
        if (key && key.startsWith("extra:")) row.extra[Number(key.slice(6))] = value;
        else if (key) row[key] = value;
      });
      return row;
    });

    if (!hasHeader) {
      issues.push({ level: "info", message: "There's no header row, so the columns were read in the template's order: Item, Type, Who uses it, How often, and so on." });
    }
    if (blank > 0 && rows.length) issues.push({ level: "info", message: `Skipped ${count(blank, "empty row")}.` });
    const example = rows.find(isExampleRow);
    if (example) {
      issues.push({ level: "info", message: `The template's example row (“${example.item || "no name"}”) is left out of the sorting and the summary, as the Summary sheet does. It stays in the export, so the rows still line up.` });
    }
    return { rows, format, issues };
  }

  function emptyFormat() {
    return { delimiter: "\t", hasHeader: false, optional: { uses90: false, users: false }, extraHeaders: [] };
  }

  function blankRow(format) {
    const row = { id: `r${nextId++}` };
    for (const key of KEYS.concat(OPTIONAL_KEYS)) row[key] = "";
    row.extra = ((format && format.extraHeaders) || []).map(() => "");
    return row;
  }

  // Excel copies cells with tabs between them. A file is CSV, with commas, or
  // semicolons where the comma is the decimal mark.
  function detectDelimiter(text) {
    const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim()).slice(0, 5);
    if (lines.some((l) => l.includes("\t"))) return "\t";
    const first = (lines[0] || "").replace(/"[^"]*"/g, "");
    const commas = (first.match(/,/g) || []).length;
    const semis = (first.match(/;/g) || []).length;
    if (semis > commas) return ";";
    return commas > 0 ? "," : "\t";
  }

  // Splits delimited text the way spreadsheets write it: a cell in double
  // quotes may hold the delimiter, line breaks and doubled quotes ("").
  // Returns null if a quote is never closed.
  function splitDelimited(text, delimiter) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    let i = 0;
    while (i < text.length) {
      const c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
          quoted = false;
        } else {
          cell += c;
        }
        i++;
        continue;
      }
      if (c === '"' && cell === "") { quoted = true; i++; continue; }
      if (c === delimiter) { row.push(cell); cell = ""; i++; continue; }
      if (c === "\r" || c === "\n") {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
        i += c === "\r" && text[i + 1] === "\n" ? 2 : 1;
        continue;
      }
      cell += c;
      i++;
    }
    if (quoted) return null;
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  // Undoes the formula guard this tool adds on export (see guardCell), so a
  // round trip through a CSV doesn't pile up apostrophes.
  function unguard(cell) {
    return /^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell;
  }

  function mapColumns(firstRow, issues) {
    const recognized = firstRow.map(headerKey);
    const known = recognized.filter(Boolean).length;
    const hasHeader = known >= 2 || (known === 1 && recognized[0] === "item");
    const keys = [];
    const extraHeaders = [];

    if (!hasHeader) {
      firstRow.forEach((_, i) => {
        if (i < KEYS.length) keys.push(KEYS[i]);
        else { keys.push(`extra:${extraHeaders.length}`); extraHeaders.push(`Column ${i + 1}`); }
      });
      return { keys, hasHeader, extraHeaders };
    }

    // The sorter's own columns, from its CSV download, are worked out again
    // from the answers, so they aren't kept: the file reads back as it was.
    const computed = computedColumns(firstRow, recognized);
    if (computed.size) {
      issues.push({ level: "info", message: `${list(SORTER_HEADERS)} come from this sorter's CSV download. They're worked out again from your answers, so they aren't kept as columns.` });
    }

    const seen = new Set();
    firstRow.forEach((cell, i) => {
      const key = recognized[i];
      if (computed.has(i)) keys.push(null);
      else if (key && !seen.has(key)) { seen.add(key); keys.push(key); }
      else { keys.push(`extra:${extraHeaders.length}`); extraHeaders.push(cell.trim() || `Column ${i + 1}`); }
    });

    if (!seen.has("item")) {
      // Without an Item column there is nothing to sort, so borrow the first
      // column the header didn't recognize.
      const i = keys.findIndex((k) => k && k.startsWith("extra:"));
      if (i > -1) {
        issues.push({ level: "warning", message: `There's no Item column, so the column “${firstRow[i].trim() || `Column ${i + 1}`}” is used as the item name.` });
        const slot = Number(keys[i].slice(6));
        keys[i] = "item";
        extraHeaders.splice(slot, 1);
        let n = 0;
        for (let k = 0; k < keys.length; k++) if (keys[k] && keys[k].startsWith("extra:")) keys[k] = `extra:${n++}`;
      } else {
        issues.push({ level: "error", message: "The header row has no Item column, so the items have no names. Add an Item column first." });
      }
    }
    return { keys, hasHeader, extraHeaders };
  }

  const HEADER_INDEX = new Map();
  for (const c of R.COLUMNS.concat(R.OPTIONAL_COLUMNS)) {
    for (const name of [c.header].concat(c.aliases)) HEADER_INDEX.set(headerText(name), c.key);
  }

  function headerText(s) {
    return norm(s).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  }

  function headerKey(cell) {
    return HEADER_INDEX.get(headerText(cell)) || null;
  }

  // Suggested group, Confidence, Why and Checks side by side, as the CSV
  // download writes them. One of them on its own is the user's own column.
  function computedColumns(firstRow, recognized) {
    const names = SORTER_HEADERS.map(headerText);
    for (let i = 0; i + names.length <= firstRow.length; i++) {
      if (names.every((n, j) => !recognized[i + j] && headerText(firstRow[i + j]) === n)) {
        return new Set(names.map((_, j) => i + j));
      }
    }
    return new Set();
  }

  // Work saved before the columns above were left out may still hold them
  // as extra columns; the CSV writes them once, at the end.
  function computedExtras(headers) {
    const at = SORTER_HEADERS.map((name) => headers.findIndex((h) => headerText(h) === headerText(name)));
    return new Set(at.every((i) => i >= 0) ? at : []);
  }

  function isExampleRow(row) {
    return /^example row\b/.test(norm(row.notes));
  }

  function hasContent(row) {
    return KEYS.concat(OPTIONAL_KEYS).some((k) => String(row[k] || "").trim()) || (row.extra || []).some((v) => String(v || "").trim());
  }

  // ---------------------------------------------------------------------------
  // Words and lists

  // Lower case, straight quotes, and hyphens, dashes and slashes as spaces, so
  // "Re-keyed", "re keyed" and "re–keyed" all read the same.
  function norm(text) {
    return String(text == null ? "" : text)
      .toLowerCase()
      .replace(/[\u2018\u2019\u02BC`]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[-\u2010-\u2015_/\\]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalize(listName, text) {
    const list = R.LISTS[listName];
    const raw = String(text == null ? "" : text).trim();
    if (!raw) return { value: null, raw: "" };
    const key = norm(raw).replace(/[.!]+$/, "").trim();
    for (const v of list.values) if (norm(v) === key) return { value: v, raw };
    for (const v of list.values) if ((list.synonyms[v] || []).some((s) => norm(s) === key)) return { value: v, raw };
    if (listName === "group") return { value: null, raw };

    // Not an exact match: look for the list's words inside the answer, so
    // "Monthly, at month end" is Monthly and "Logs and interviews" is
    // Several sources.
    const found = [];
    list.values.forEach((v, order) => {
      for (const word of [v].concat(list.synonyms[v] || [])) {
        if (!/[a-z]/i.test(word)) continue;
        const re = compile(word);
        re.lastIndex = 0;
        const m = re.exec(norm(raw));
        if (m) { found.push({ value: v, order, index: m.index }); break; }
      }
    });
    if (!found.length) return { value: null, raw };
    if (listName === "evidence") {
      const sources = new Set(found.map((f) => f.value).filter((v) => v !== "Several sources"));
      return { value: sources.size === 1 ? [...sources][0] : "Several sources", raw };
    }
    // How often: the most frequent one mentioned. Type: the first one mentioned.
    found.sort(listName === "often" ? (a, b) => a.order - b.order : (a, b) => a.index - b.index);
    return { value: found[0].value, raw };
  }

  // Reads "1,250", "about 40" or "40+" as numbers. Returns null for a blank
  // cell and NaN for anything else, so the page can say it wasn't a number.
  function parseCount(text) {
    const t = String(text == null ? "" : text).trim();
    if (!t) return null;
    const m = t.replace(/(\d)[,\s](?=\d{3}(?!\d))/g, "$1").match(/^(?:about|around|approx\.?|approximately|~|<|>)?\s*(\d+(?:\.\d+)?)\s*\+?$/i);
    return m ? Number(m[1]) : NaN;
  }

  // ---------------------------------------------------------------------------
  // Phrase matching

  const ENDINGS = "(?:s|es|d|ed|ing|ly)?";
  const compiled = new Map();

  function compile(phrase, anchored) {
    const cacheKey = (anchored ? "^" : "") + phrase;
    if (compiled.has(cacheKey)) return compiled.get(cacheKey);
    const tokens = norm(phrase).split(" ").filter(Boolean);
    let src = "";
    let gap = false;
    for (const t of tokens) {
      if (t === "*") { gap = src !== ""; continue; }
      if (src) src += gap ? "\\s+(?:\\S+\\s+){0,3}" : "\\s+";
      src += t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (/[a-z]$/.test(t) ? ENDINGS : "");
      gap = false;
    }
    const re = src ? new RegExp((anchored ? "^" : "(?<![a-z0-9])") + src + "(?![a-z0-9])", "g") : null;
    compiled.set(cacheKey, re);
    return re;
  }

  // Finds the phrases from a list in the text. Overlapping matches count
  // once (so "manually" isn't counted as both "manual" and "manually"), and
  // when a list of negations is given, a phrase right after one of them in
  // the same clause is skipped: "no complaints" is not a complaint.
  function findPhrases(text, phrases, negations) {
    const t = norm(text);
    if (!t || !phrases || !phrases.length) return [];
    const negs = negations ? new Set(negations.map(norm)) : null;
    const hits = [];
    for (const phrase of phrases) {
      const re = compile(phrase);
      if (!re) continue;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(t))) {
        if (!(negs && negated(t, m.index, negs))) {
          hits.push({ phrase: String(phrase).trim(), index: m.index, end: m.index + m[0].length });
          break;
        }
        if (m[0] === "") re.lastIndex++;
      }
    }
    hits.sort((a, b) => a.index - b.index || b.end - a.end);
    const kept = [];
    for (const h of hits) if (!kept.some((k) => h.index < k.end && k.index < h.end)) kept.push(h);
    return kept.map(({ phrase, index }) => ({ phrase, index }));
  }

  function negated(text, index, negs) {
    const clause = text.slice(0, index).split(/[,.;:!?()]/).pop().trim();
    if (!clause) return false;
    const words = clause.split(" ").slice(-2);
    return words.some((w) => negs.has(w)) || negs.has(words.join(" "));
  }

  function startsWithAny(text, phrases) {
    const t = norm(text);
    return phrases.some((p) => {
      const re = compile(p, true);
      if (!re) return false;
      re.lastIndex = 0;
      return re.test(t);
    });
  }

  function isWhole(text, phrases) {
    const t = norm(text).replace(/[.!?]+$/, "").trim();
    return phrases.some((p) => norm(p) === t);
  }

  function isUnanswered(text, rules) {
    const t = norm(text);
    if (!/[a-z0-9]/.test(t)) return true; // blank, "-", "?" or "..."
    return startsWithAny(t, rules.phrases.unanswered || []);
  }

  // ---------------------------------------------------------------------------
  // Suggesting a group

  function assess(row, rules) {
    rules = rules || R.DEFAULT_RULES;
    const P = rules.points;
    const T = rules.thresholds;
    const L = rules.phrases;
    const NEG = L.negations || [];

    const type = normalize("type", row.type);
    const often = normalize("often", row.often);
    const evidence = normalize("evidence", row.evidence);
    const chosen = normalize("group", row.group);
    const uses = parseCount(row.uses90);
    const users = parseCount(row.users);
    const hasUses = Number.isFinite(uses);
    const hasUsers = Number.isFinite(users);
    const freq = often.value;
    const cycle = freq === "Quarterly" || freq === "Yearly";
    // The sorter's own earlier notes (see notesWithReason) are not evidence.
    const notes = notesWithReason(row.notes, "");

    const reasons = [];
    const extraPoints = (found) => Math.min(found.length - 1, T.extraPhrasePoints);
    const add = (signal, text, bonus) => {
      const base = Number(P[signal]) || 0;
      if (base <= 0) return; // 0 points switches a signal off
      reasons.push({ signal, toward: SIGNAL_TOWARD[signal], points: base + (bonus || 0), text });
    };

    const answered = {
      who: !isUnanswered(row.who, rules),
      often: (freq !== null && freq !== "Unknown") || hasUses,
      decision: !isUnanswered(row.decision, rules),
      impact: !isUnanswered(row.impact, rules),
    };

    // How often, from the answer and from the logs.
    if (freq === "Never") add("oftenNever", "used Never");
    else if (freq === "Rarely") add("oftenRarely", "used Rarely");
    else if (freq === "Daily" || freq === "Weekly") add("oftenFrequent", `used ${freq}`);
    else if (freq === "Monthly" || cycle) add("oftenRegular", `used ${freq}`);

    if (hasUses) {
      if (uses === 0) {
        // 90 days of logs can't show work done once a quarter or once a year.
        if (cycle) add("usesNoneCycle", `no uses in the last 90 days, though it's ${freq.toLowerCase()} work`);
        else add("usesNone", "no uses in the last 90 days");
      } else if (uses <= T.usesFewMax) {
        if (freq !== "Monthly" && !cycle) add("usesFew", `only ${count(uses, "use")} in the last 90 days`);
      } else if (uses >= T.usesManyMin) {
        add("usesMany", `${count(uses, "use")} in the last 90 days`);
      }
    }
    if (hasUsers && users === 0) add("usersNone", "0 users");

    // Who uses it.
    const nobody = answered.who && findPhrases(row.who, L.nobody).length > 0;
    const vagueWho = answered.who && !nobody && isWhole(row.who, L.vagueWho || []);
    if (nobody) add("nobodyUses", "nobody is named as a user");
    else if (answered.who && !vagueWho) add("namedUsers", `used by ${quote(row.who)}`);

    // What it supports.
    const vaguePurpose = answered.decision && isWhole(row.decision, L.vaguePurpose || []);
    if (answered.decision && !vaguePurpose) add("clearPurpose", `supports ${quote(row.decision)}`);

    // What would happen if it disappeared.
    let serious = [];
    if (answered.impact) {
      const nothing = findPhrases(row.impact, L.nothing);
      const minor = nothing.length ? [] : findPhrases(row.impact, L.minor);
      serious = findPhrases(row.impact, L.serious, NEG);
      const fallback = findPhrases(row.impact, L.fallback, NEG);
      if (nothing.length) add("nothingHappens", `if it disappeared: ${quote(row.impact)}`);
      if (minor.length) add("minorImpact", `if it disappeared: ${quote(row.impact)}`);
      if (serious.length) add("seriousImpact", `if it disappeared: ${quote(row.impact)}`);
      if (fallback.length) add("fallback", `without it, people would work around it (${quotes(fallback)})`);
      if (!nothing.length && !minor.length && !serious.length && !fallback.length) add("someImpact", `if it disappeared: ${quote(row.impact)}`);
    }

    const gone = findPhrases(join(row.who, row.impact, notes), L.needGone, NEG);
    if (gone.length) add("needGone", `the need has gone or moved (${quotes(gone)})`);

    // How the work is done today: by hand, and with complaints?
    const today = join(row.decision, notes, row.who);
    const manual = findPhrases(today, L.manual, NEG);
    const complaints = findPhrases(today, L.complaint, NEG);
    if (manual.length) {
      const repeatWords = findPhrases(today, L.repetitive);
      let repeats = "";
      if (freq === "Daily" || freq === "Weekly" || freq === "Monthly") repeats = freq.toLowerCase();
      else if (hasUses && uses >= T.repeatUsesMin) repeats = `${count(uses, "time")} in 90 days`;
      else if (repeatWords.length) repeats = quotes(repeatWords);
      if (repeats) add("manualRepeated", `people do it by hand (${quotes(manual)}), and it repeats: ${repeats}`, extraPoints(manual));
      else add("manualOnce", `people do part of it by hand (${quotes(manual)}), but it doesn't clearly repeat`, extraPoints(manual));
    }
    if (complaints.length) add("complaint", `complaints or workarounds (${quotes(complaints)})`, extraPoints(complaints));

    // Add up each side.
    const score = { Retire: 0, Need: 0, Automate: 0, Redesign: 0 };
    for (const r of reasons) score[r.toward] += r.points;
    const answeredCount = Object.values(answered).filter(Boolean).length;
    const missing = R.QUESTIONS.filter((q) => !answered[q.key]).map((q) => q.missing);

    // Decide, in a fixed order that is easy to explain (see the page's "How
    // the suggestions work" section).
    const process = score.Automate > score.Redesign ? "Automate" : "Redesign"; // a tie goes to Redesign
    const processTop = Math.max(score.Automate, score.Redesign);
    const processOther = Math.min(score.Automate, score.Redesign);
    let group = "Not decided";
    let why = "";
    let margin = 0;
    let alternative = null;

    if (answeredCount < T.minAnswers) {
      why = "thin";
    } else if (score.Retire >= T.retireMin && score.Retire - score.Need >= T.retireLead) {
      group = "Retire";
      margin = score.Retire - score.Need;
    } else if (score.Retire >= T.retireMin && score.Need >= T.retireMin) {
      why = "conflict";
    } else if (processTop >= T.processMin && score.Need >= T.needForProcess) {
      group = process;
      margin = processTop - processOther;
      if (processOther >= T.processMin && margin <= 1) alternative = process === "Automate" ? "Redesign" : "Automate";
    } else if (score.Need >= T.migrateMin && answered.decision && answered.often && score.Retire < T.retireMin) {
      group = "Migrate";
      margin = score.Need - score.Retire;
    } else {
      why = "unproven";
    }

    let lean = null;
    if (group === "Not decided") {
      if (score.Retire >= 2 && score.Retire > score.Need) lean = "Retire";
      else if (processTop >= T.processMin) lean = process;
      else if (score.Need >= 2) lean = "Migrate";
    }

    // Weak evidence and things to check.
    // Each flag names the field to fix, so the page can go straight to it.
    const flags = [];
    const weak = (text, field) => flags.push({ kind: "weak", text, field });
    const check = (text, field) => flags.push({ kind: "check", text, field });
    const anyAnswer = answeredCount > 0;
    const important = freq === "Daily" || freq === "Weekly" || serious.length > 0 || (hasUsers && users >= T.manyUsers);
    const retiring = group === "Retire" || chosen.value === "Retire";

    if (freq === "Unknown") weak("How often is Unknown. Check the usage logs, or ask about each business cycle: month end, quarter end and year end.", "often");
    if (!evidence.raw && anyAnswer) weak("No evidence source is recorded.", "evidence");
    else if (evidence.value === "Documentation") weak("Documentation is the only source, and it often drifts from real use. Confirm with usage logs, an interview or a walk-through.", "evidence");
    else if (evidence.value && evidence.value !== "Several sources" && (important || retiring)) {
      weak(`Only one source (${evidence.value}) for an item ${retiring ? "you might retire" : "that matters"}. Combine usage logs, interviews and walk-throughs.`, "evidence");
    }
    if (hasUses) {
      if ((freq === "Daily" || freq === "Weekly") && uses <= T.usesFewMax) weak(`The answer says ${freq}, but the logs show ${count(uses, "use")} in 90 days. Check which is right.`, "often");
      if ((freq === "Never" || freq === "Rarely") && uses >= T.usesManyMin) weak(`The answer says ${freq}, but the logs show ${count(uses, "use")} in 90 days. Check which is right.`, "often");
      if (cycle && uses === 0) check(`90 days of logs can miss ${freq.toLowerCase()} work. Check a full business cycle before deciding.`, "uses90");
    }
    if (type.raw && !type.value) check(`Type “${short(type.raw)}” isn't one of the template's types.`, "type");
    if (often.raw && !often.value) check(`How often “${short(often.raw)}” isn't one of the template's answers, so it wasn't counted.`, "often");
    if (evidence.raw && !evidence.value) check(`Evidence “${short(evidence.raw)}” isn't one of the template's sources.`, "evidence");
    if (Number.isNaN(uses)) check(`Uses in last 90 days “${short(row.uses90)}” isn't a number.`, "uses90");
    if (Number.isNaN(users)) check(`Users “${short(row.users)}” isn't a number.`, "users");
    if (vagueWho) check(`“${short(row.who)}” is vague. Name a person or role, as the template asks.`, "who");
    if (vaguePurpose) check(`“${short(row.decision)}” doesn't say which decision or task it supports.`, "decision");
    if (chosen.raw && !chosen.value) check(`Group “${short(chosen.raw)}” isn't one of the template's groups, so it's shown under Not decided.`, "group");

    let confidence = null;
    if (group !== "Not decided") {
      let level = answeredCount === 4 && margin >= 3 ? 2 : answeredCount >= 3 && margin >= 2 ? 1 : 0;
      if (flags.some((f) => f.kind === "weak")) level = Math.max(0, level - 1);
      confidence = CONFIDENCE[level];
    }

    const explained = explain({ group, why, lean, reasons, missing, answeredCount, score, alternative });
    return {
      group, // the suggested group
      confidence, // "High" | "Medium" | "Low", or null for Not decided
      because: explained.because, // the reasons as one sentence, without the group name
      sentence: explained.sentence, // "Suggested Retire: used Never; ..."
      reasons, // [ { signal, toward, points, text } ], every signal that fired
      missing, // the questions not answered yet
      answered: answeredCount,
      lean, // for Not decided: the group the points lean toward, if any
      alternative, // for Automate or Redesign: the other one, when it was close
      score,
      flags, // [ { kind: "weak" | "check", text, field } ], field is the row key to fix
      important,
      type, often, evidence, chosen, uses, users,
    };
  }

  function explain({ group, why, lean, reasons, missing, answeredCount, score, alternative }) {
    const toward = (side, n) => reasons.filter((r) => r.toward === side).sort((a, b) => b.points - a.points).slice(0, n).map((r) => r.text);
    const missingText = missing.length ? `Missing: ${list(missing)}.` : "";
    let because;

    if (group === "Retire") {
      because = sentence(toward("Retire", 4));
    } else if (group === "Automate" || group === "Redesign") {
      const process = reasons.filter((r) => r.toward === "Automate" || r.toward === "Redesign").sort((a, b) => (b.toward === group) - (a.toward === group) || b.points - a.points).map((r) => r.text);
      because = `${sentence(process)} The need is real: ${toward("Need", 2).join("; ")}.`;
      if (alternative) because += ` It could also be ${alternative}.`;
    } else if (group === "Migrate") {
      because = `${sentence(toward("Need", 3))} No complaints or manual work mentioned.`;
    } else if (why === "thin") {
      because = answeredCount === 0
        ? `none of the 4 questions is answered yet. ${missingText}`
        : `only ${answeredCount} of the 4 questions ${answeredCount === 1 ? "is" : "are"} answered. ${missingText}`;
    } else if (why === "conflict") {
      because = `the answers point both ways. For Retire: ${toward("Retire", 2).join("; ")}. Against: ${toward("Need", 2).join("; ")}.`;
    } else {
      because = `not enough to go on yet. ${missingText || "The answers don't point clearly to one group."}`;
    }
    if (group === "Not decided" && lean && why !== "conflict") {
      const side = lean === "Migrate" ? "Need" : lean;
      because += ` Leaning ${lean}: ${toward(side, 2).join("; ")}.`;
    } else if (group !== "Not decided" && missing.length) {
      because += ` Still ${missingText.charAt(0).toLowerCase()}${missingText.slice(1)}`;
    }
    because = capitalize(because.replace(/\s+/g, " ").trim());
    const lead = group === "Not decided" ? "Not decided" : `Suggested ${group}`;
    return { because, sentence: `${lead}: ${because.charAt(0).toLowerCase()}${because.slice(1)}` };
  }

  // ---------------------------------------------------------------------------
  // All rows: the user's own group always wins over the suggestion

  function analyze(rows, rules) {
    const out = rows.map((row, i) => {
      const a = assess(row, rules);
      const name = String(row.item || "").trim();
      const excluded = isExampleRow(row) ? "example" : name ? null : hasContent(row) ? "no item" : "empty";
      const chosen = a.chosen;
      const final = chosen.raw
        ? { group: chosen.value, label: chosen.value || chosen.raw, source: "yours" }
        : { group: a.group, label: a.group, source: "suggested" };
      const disagreement = chosen.value && a.group !== "Not decided" && a.group !== chosen.value
        ? { group: a.group, because: a.because, confidence: a.confidence }
        : null;
      return {
        row, index: i + 1, name: name || "(no name)", excluded, suggestion: a, final, disagreement,
        flags: a.flags.slice(), confirmed: String(row.confirmedBy || "").trim(),
      };
    });

    // The same item listed twice is easy to miss in a long sheet.
    const seen = new Map();
    for (const a of out) {
      if (a.excluded) continue;
      const key = norm(a.name);
      if (seen.has(key)) {
        const first = seen.get(key);
        a.flags.push({ kind: "check", text: `Also listed as item ${first.index}.`, field: "item" });
        if (!first.flags.some((f) => f.text.startsWith("Listed more than once"))) first.flags.push({ kind: "check", text: "Listed more than once. See the other rows with the same name.", field: "item" });
      } else {
        seen.set(key, a);
      }
    }
    for (const a of out) {
      a.discuss = !a.excluded && (Boolean(a.disagreement) || (a.final.group || "Not decided") === "Not decided" || a.suggestion.confidence === "Low" && a.final.source === "suggested" || a.flags.some((f) => f.kind === "weak"));
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Summary, like the template's Summary sheet: shares are counted against
  // every listed item, so items without a group or a type make them add up
  // to less than 100%.

  function summarize(analyses) {
    const items = analyses.filter((a) => !a.excluded);
    const listed = items.length;
    const share = (n) => (listed ? n / listed : 0);
    const byGroup = GROUP_NAMES.map((group) => {
      const inGroup = items.filter((a) => a.final.group === group);
      const yours = inGroup.filter((a) => a.final.source === "yours").length;
      return { group, count: inGroup.length, share: share(inGroup.length), yours, suggested: inGroup.length - yours };
    });
    const byType = R.LISTS.type.values.map((type) => {
      const n = items.filter((a) => a.suggestion.type.value === type).length;
      return { type, count: n, share: share(n) };
    });
    const noGroup = items.filter((a) => !a.final.group).length;
    const noType = items.filter((a) => !a.suggestion.type.value).length;
    return {
      listed,
      byGroup,
      byType,
      noGroup,
      noType,
      yours: items.filter((a) => a.final.source === "yours").length,
      suggested: items.filter((a) => a.final.source === "suggested").length,
      confirmed: items.filter((a) => a.confirmed).length,
      disagreements: items.filter((a) => a.disagreement).length,
      weak: items.filter((a) => a.flags.some((f) => f.kind === "weak")).length,
      discuss: items.filter((a) => a.discuss).length,
      example: analyses.some((a) => a.excluded === "example"),
      unnamed: analyses.filter((a) => a.excluded === "no item").length,
    };
  }

  const HEADLINE_PARTS = {
    Migrate: (n) => `${n} can move as ${n === 1 ? "it is" : "they are"}`,
    Redesign: (n) => `${n} ${n === 1 ? "needs" : "need"} a redesign`,
    Automate: (n) => `${n} can be automated`,
    Retire: (n) => `${n} can be retired`,
  };

  function headline(summary) {
    if (!summary.listed) return "No items yet.";
    const parts = summary.byGroup.filter((g) => HEADLINE_PARTS[g.group] && g.count).map((g) => HEADLINE_PARTS[g.group](g.count));
    const undecided = summary.byGroup.find((g) => g.group === "Not decided").count;
    let text;
    if (parts.length) {
      text = `Of ${count(summary.listed, "item")}, ${list(parts)}.`;
      if (undecided) text += ` ${undecided} ${undecided === 1 ? "is" : "are"} not decided yet.`;
    } else {
      text = summary.listed === 1 ? "The one item isn't decided yet." : `None of the ${summary.listed.toLocaleString("en-US")} items is decided yet.`;
    }
    if (summary.noGroup) text += ` ${summary.noGroup} ${summary.noGroup === 1 ? "has a group" : "have groups"} the template doesn't list.`;
    return text;
  }

  // ---------------------------------------------------------------------------
  // Exports

  const HEADERS = R.COLUMNS.map((c) => c.header);
  const SORTER_HEADERS = ["Suggested group", "Confidence", "Why", "Checks"];

  // Rows in the template's column order, with Group filled in, ready to paste
  // into the Inventory sheet in the same place they were copied from.
  function inventoryTable(analyses, options) {
    const opts = Object.assign({ header: false, reasonsInNotes: true }, options);
    const table = opts.header ? [HEADERS.slice()] : [];
    for (const a of analyses) {
      if (a.excluded === "empty") continue;
      table.push(inventoryRow(a, opts));
    }
    return table;
  }

  function inventoryRow(a, opts) {
    const r = a.row;
    // The example row goes back exactly as it came, so the rows line up.
    if (a.excluded) return KEYS.map((k) => r[k] || "");
    const s = a.suggestion;
    return [
      r.item,
      s.type.value || r.type,
      r.who,
      s.often.value || r.often,
      r.decision,
      r.impact,
      s.evidence.value || r.evidence,
      a.final.label,
      r.confirmedBy,
      opts.reasonsInNotes ? notesWithReason(r.notes, reasonNote(a)) : r.notes,
    ].map((v) => String(v == null ? "" : v));
  }

  function reasonNote(a) {
    const s = a.suggestion;
    if (a.final.source === "suggested") {
      return s.group === "Not decided" ? `Sorter: ${s.sentence}` : `Sorter: ${s.sentence.replace(/^Suggested (\w+):/, `Suggested $1${s.confidence ? ` (${s.confidence.toLowerCase()} confidence)` : ""}:`)}`;
    }
    if (a.disagreement) return `Sorter: you chose ${a.final.label}; the rules suggest ${a.disagreement.group}: ${lowerFirst(a.disagreement.because)}`;
    return "";
  }

  // Replaces an earlier sorter note instead of adding another one, so
  // exporting twice doesn't repeat it.
  function notesWithReason(notes, note) {
    const kept = String(notes || "").split(" | ").filter((p) => !/^Sorter:/.test(p.trim())).join(" | ").trim();
    if (!note) return kept;
    return kept ? `${kept} | ${note}` : note;
  }

  // A cell that starts with =, +, -, @, a tab or a carriage return could run
  // as a formula when the file is opened in a spreadsheet. A leading
  // apostrophe makes it plain text.
  function guardCell(value) {
    const s = String(value == null ? "" : value);
    return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  }

  function toTsv(table) {
    return table.map((row) => row.map((v) => {
      const s = guardCell(v);
      return /["\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join("\t")).join("\r\n") + (table.length ? "\r\n" : "");
  }

  function toCsv(table) {
    return table.map((row) => row.map((v) => {
      const s = guardCell(v);
      return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(",")).join("\r\n") + (table.length ? "\r\n" : "");
  }

  // The full picture as CSV: the template's columns, any optional and extra
  // columns that came in, then the sorter's own columns. Every answer is
  // written as typed and Group holds only your own groups, with the rules'
  // suggestion in Suggested group, so opening the file here again brings back
  // the same rows: nothing becomes your choice on the way.
  function csvExport(analyses, format, options) {
    // The sorter's reasons have their own columns here, so Notes only gets
    // them when asked for.
    const opts = Object.assign({ reasonsInNotes: false }, options);
    const optional = optionalShown(analyses.map((a) => a.row), format);
    const extraHeaders = (format && format.extraHeaders) || [];
    const drop = computedExtras(extraHeaders);
    const extras = extraHeaders.map((h, i) => ({ h, i })).filter(({ i }) => !drop.has(i));
    const header = HEADERS.concat(optional.map((c) => c.header), extras.map((e) => e.h), SORTER_HEADERS);
    const rows = analyses.filter((a) => a.excluded !== "empty").map((a) => {
      const s = a.suggestion;
      const r = a.row;
      const own = KEYS.map((k) => (k === "notes" && opts.reasonsInNotes && !a.excluded ? notesWithReason(r.notes, reasonNote(a)) : r[k] || ""));
      const tail = a.excluded
        ? ["", "", a.excluded === "example" ? "The template's example row" : "No item name", ""]
        : [s.group, s.confidence || "", s.because, a.flags.map((f) => f.text).join(" ")];
      return own.concat(optional.map((c) => r[c.key] || ""), extras.map((e) => (r.extra || [])[e.i] || ""), tail);
    });
    return toCsv([header].concat(rows));
  }

  function optionalShown(rows, format) {
    return R.OPTIONAL_COLUMNS.filter((c) => (format && format.optional && format.optional[c.key]) || rows.some((r) => String(r[c.key] || "").trim()));
  }

  // What's in the input box: every column that came in, as tab-separated
  // text with a header row, so editing in the table and in the box stay in step.
  function serializeInventory(rows, format) {
    const optional = optionalShown(rows, format);
    const extraHeaders = (format && format.extraHeaders) || [];
    const header = HEADERS.concat(optional.map((c) => c.header), extraHeaders);
    const body = rows.map((r) => KEYS.map((k) => r[k] || "").concat(optional.map((c) => r[c.key] || ""), extraHeaders.map((_, i) => (r.extra || [])[i] || "")));
    // No formula guard here: this text stays in the page.
    return [header].concat(body).map((cells) => cells.map((v) => {
      const s = String(v);
      return /["\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join("\t")).join("\n") + "\n";
  }

  // ---------------------------------------------------------------------------
  // Next step: rank what you're keeping in Prioritization Calculator

  const KEPT_GROUPS = ["Migrate", "Redesign", "Automate"];

  // The items to migrate, redesign or automate, in the sheet's order, as
  // "Item,Notes" CSV. Notes give the group and a short reason, so the ranking
  // keeps the why. Retire and Not decided stay here, and so do groups the
  // template doesn't list. Plain CSV, without the formula guard: it goes to
  // another tool, not to a spreadsheet.
  function handoff(analyses) {
    const items = analyses.filter((a) => !a.excluded);
    const kept = items.filter((a) => KEPT_GROUPS.includes(a.final.group));
    const retire = items.filter((a) => a.final.group === "Retire").length;
    const rows = [["Item", "Notes"]].concat(kept.map((a) => [flat(a.name), keptNote(a)]));
    return {
      payload: {
        from: "usage-review-sorter",
        to: "prioritization",
        label: "Items to keep",
        format: "csv",
        text: rows.map((r) => r.map(plainCsvCell).join(",")).join("\n") + "\n",
        data: { title: "Usage review: what to keep" },
      },
      sent: kept.length,
      retire,
      undecided: items.length - kept.length - retire,
    };
  }

  // "Redesign (suggested): complaints or workarounds (“slow”, “times out”)",
  // from the strongest reasons for the group, or "Migrate (your choice,
  // confirmed by …)".
  function keptNote(a) {
    const g = a.final.group;
    if (a.final.source === "yours") return flat(`${g} (your choice${a.confirmed ? `, confirmed by ${a.confirmed}` : ""})`);
    const sides = g === "Migrate" ? ["Need"] : [g, g === "Automate" ? "Redesign" : "Automate"];
    const top = a.suggestion.reasons
      .filter((r) => sides.includes(r.toward))
      .sort((x, y) => sides.indexOf(x.toward) - sides.indexOf(y.toward) || y.points - x.points)
      .slice(0, 2)
      .map((r) => r.text);
    return flat(`${g} (suggested)${top.length ? `: ${short(top.join("; "), 120)}` : ""}`);
  }

  function plainCsvCell(value) {
    const s = String(value == null ? "" : value);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function flat(text) {
    return String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  }

  function markdownSummary(analyses) {
    const summary = summarize(analyses);
    const items = analyses.filter((a) => !a.excluded);
    const pct = (x) => `${Math.round(x * 100)}%`;
    const lines = ["# Usage review summary", "", headline(summary), ""];
    lines.push(`The groups marked "suggested" come from simple rules in Usage Review Sorter. They are a starting point for the conversation with the business owner, who confirms each decision. Confirmed so far: ${summary.confirmed} of ${summary.listed}.`, "");

    lines.push("| Group | Items | Share |", "| --- | ---: | ---: |");
    for (const g of summary.byGroup) lines.push(`| ${g.group} | ${g.count} | ${pct(g.share)} |`);
    lines.push(`| Items listed | ${summary.listed} | |`, "");
    lines.push("| Type | Items | Share |", "| --- | ---: | ---: |");
    for (const t of summary.byType) lines.push(`| ${t.type} | ${t.count} | ${pct(t.share)} |`);
    lines.push(`| Items listed | ${summary.listed} | |`, "");
    lines.push("Share is the count divided by all listed items, so items without a group or type make the shares add up to less than 100%.", "");

    for (const g of GROUP_NAMES) {
      const inGroup = items.filter((a) => (a.final.group || "Not decided") === g);
      if (!inGroup.length) continue;
      lines.push(`## ${g} (${inGroup.length})`, "");
      for (const a of inGroup) {
        const how = a.final.source === "yours"
          ? `your choice${a.final.group ? "" : ` ("${md(a.final.label)}")`}${a.confirmed ? `, confirmed by ${md(a.confirmed)}` : ""}`
          : a.suggestion.confidence ? `suggested, ${a.suggestion.confidence.toLowerCase()} confidence` : "no suggestion yet";
        const type = a.suggestion.type.value ? ` (${a.suggestion.type.value})` : "";
        lines.push(`- ${md(a.name)}${type}: ${how}`);
      }
      lines.push("");
    }

    const talk = [];
    for (const a of items) {
      if (a.disagreement) talk.push(`- ${md(a.name)}: you chose ${md(a.final.label)}; the rules suggest ${a.disagreement.group}. ${md(a.disagreement.because)}`);
      else if (a.final.source === "suggested" && a.suggestion.group === "Not decided") talk.push(`- ${md(a.name)}: ${md(lowerFirst(a.suggestion.because))}`);
    }
    const weak = items.filter((a) => a.flags.some((f) => f.kind === "weak"));
    if (talk.length || weak.length) {
      lines.push("## To discuss", "");
      lines.push(...talk);
      if (weak.length) lines.push(`- Weak evidence on ${count(weak.length, "item")}: ${weak.map((a) => md(a.name)).join(", ")}. Combine usage logs, interviews and walk-throughs.`);
      lines.push("");
    }
    return lines.join("\n");
  }

  // The meeting summary as parts, so the HTML and the plain text say the
  // same thing as the Markdown above.
  function meetingSummary(analyses) {
    const summary = summarize(analyses);
    const items = analyses.filter((a) => !a.excluded);
    const pct = (x) => `${Math.round(x * 100)}%`;
    const groups = GROUP_NAMES.map((g) => {
      const inGroup = items.filter((a) => (a.final.group || "Not decided") === g);
      return {
        group: g,
        items: inGroup.map((a) => {
          const how = a.final.source === "yours"
            ? `your choice${a.final.group ? "" : ` ("${a.final.label}")`}${a.confirmed ? `, confirmed by ${a.confirmed}` : ""}`
            : a.suggestion.confidence ? `suggested, ${a.suggestion.confidence.toLowerCase()} confidence` : "no suggestion yet";
          return { name: a.name, type: a.suggestion.type.value || "", how };
        }),
      };
    }).filter((g) => g.items.length);
    const discuss = [];
    for (const a of items) {
      if (a.disagreement) discuss.push({ name: a.name, text: `you chose ${a.final.label}; the rules suggest ${a.disagreement.group}. ${a.disagreement.because}` });
      else if (a.final.source === "suggested" && a.suggestion.group === "Not decided") discuss.push({ name: a.name, text: lowerFirst(a.suggestion.because) });
    }
    const weak = items.filter((a) => a.flags.some((f) => f.kind === "weak"));
    if (weak.length) discuss.push({ name: "", text: `Weak evidence on ${count(weak.length, "item")}: ${weak.map((a) => a.name).join(", ")}. Combine usage logs, interviews and walk-throughs.` });
    return {
      title: "Usage review summary",
      headline: headline(summary),
      intro: `The groups marked "suggested" come from simple rules in Usage Review Sorter. They are a starting point for the conversation with the business owner, who confirms each decision. Confirmed so far: ${summary.confirmed} of ${summary.listed}.`,
      tables: [
        { head: ["Group", "Items", "Share"], rows: summary.byGroup.map((g) => [g.group, String(g.count), pct(g.share)]), foot: ["Items listed", String(summary.listed), ""] },
        { head: ["Type", "Items", "Share"], rows: summary.byType.map((t) => [t.type, String(t.count), pct(t.share)]), foot: ["Items listed", String(summary.listed), ""] },
      ],
      shareNote: "Share is the count divided by all listed items, so items without a group or type make the shares add up to less than 100%.",
      groups,
      discuss,
    };
  }

  // Inline styles only, because the fragment is pasted into other apps. Each
  // group's row gets a light tint of its colour on the board.
  const CELL = "border:1px solid #BFC6D1;padding:4px 8px;text-align:left;vertical-align:top";
  const HEAD_CELL = `${CELL};background:#F3F6FA`;
  const TINT = { Migrate: "#E6EDF6", Redesign: "#F6EEDF", Automate: "#E4F1E9", Retire: "#F1E8EF", "Not decided": "#EEF0F3" };

  function summaryHtml(analyses) {
    const m = meetingSummary(analyses);
    const x = escapeHtml;
    const cell = (v, i, bg) => `<td style="${CELL}${i ? ";text-align:right" : ""}${bg ? `;background:${bg}` : ""}">${x(v)}</td>`;
    const table = (t) => `<table style="border-collapse:collapse">` +
      `<thead><tr>${t.head.map((v, i) => `<th style="${HEAD_CELL}${i ? ";text-align:right" : ""}">${x(v)}</th>`).join("")}</tr></thead>` +
      `<tbody>${t.rows.map((r) => `<tr>${r.map((v, i) => cell(v, i, TINT[r[0]])).join("")}</tr>`).join("")}</tbody>` +
      `<tfoot><tr>${t.foot.map((v, i) => `<td style="${CELL}${i ? ";text-align:right" : ""};font-weight:bold">${x(v)}</td>`).join("")}</tr></tfoot></table>`;
    const parts = [`<h2>${x(m.title)}</h2>`, `<p><strong>${x(m.headline)}</strong></p>`, `<p>${x(m.intro)}</p>`];
    for (const t of m.tables) parts.push(table(t));
    parts.push(`<p>${x(m.shareNote)}</p>`);
    for (const g of m.groups) {
      parts.push(`<h3>${x(g.group)} (${g.items.length})</h3>`,
        `<ul>${g.items.map((i) => `<li><strong>${x(i.name)}</strong>${i.type ? ` (${x(i.type)})` : ""}: ${x(i.how)}</li>`).join("")}</ul>`);
    }
    if (m.discuss.length) {
      parts.push("<h3>To discuss</h3>", `<ul>${m.discuss.map((d) => `<li>${d.name ? `<strong>${x(d.name)}</strong>: ` : ""}${x(d.text)}</li>`).join("")}</ul>`);
    }
    return parts.join("\n");
  }

  function summaryText(analyses) {
    const m = meetingSummary(analyses);
    // Tabs and line breaks typed in a name would split a row when pasted.
    const flat = (v) => String(v).replace(/[\t\r\n]+/g, " ");
    const tsv = (cells) => cells.map(flat).join("\t");
    const lines = [m.title, "", m.headline, "", m.intro, ""];
    for (const t of m.tables) lines.push(tsv(t.head), ...t.rows.map(tsv), tsv(t.foot), "");
    lines.push(m.shareNote, "");
    for (const g of m.groups) {
      lines.push(`${g.group} (${g.items.length})`, ...g.items.map((i) => flat(`- ${i.name}${i.type ? ` (${i.type})` : ""}: ${i.how}`)), "");
    }
    if (m.discuss.length) lines.push("To discuss", ...m.discuss.map((d) => flat(`- ${d.name ? `${d.name}: ` : ""}${d.text}`)), "");
    return lines.join("\n");
  }

  // ---------------------------------------------------------------------------
  // Sorting the List view. Ties keep the sheet's order, and blanks go last
  // whichever way the column is sorted, so the answers stay together.

  const CONFIDENCE_RANK = { Low: 1, Medium: 2, High: 3 };
  const SORT_VALUE = {
    index: (a) => a.index,
    item: (a) => (a.excluded ? null : a.name),
    type: (a) => a.suggestion.type.value || String(a.row.type || "").trim() || null,
    group: (a) => {
      const i = GROUP_NAMES.indexOf(a.final.group || "Not decided");
      return i < 0 ? GROUP_NAMES.length : i;
    },
    confidence: (a) => CONFIDENCE_RANK[a.suggestion.confidence] || null,
    uses: (a) => {
      const n = parseCount(a.row.uses90);
      return Number.isFinite(n) ? n : null;
    },
  };

  function sortItems(analyses, key, direction) {
    const value = SORT_VALUE[key] || SORT_VALUE.index;
    const sign = direction === "desc" ? -1 : 1;
    return analyses.slice().sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      if (va === null || vb === null) return (va === null) - (vb === null) || a.index - b.index;
      const order = typeof va === "number" ? va - vb : String(va).localeCompare(String(vb), "en", { sensitivity: "base", numeric: true });
      return sign * order || a.index - b.index;
    });
  }

  // ---------------------------------------------------------------------------
  // Small helpers

  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  }

  function cloneRules(rules) {
    return JSON.parse(JSON.stringify(rules || R.DEFAULT_RULES));
  }

  function join(...parts) {
    return parts.map((p) => String(p || "").trim()).filter(Boolean).join(". ");
  }

  function short(text, max) {
    const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    const n = max || 60;
    if (s.length <= n) return s;
    // Cut at a word boundary so a quote doesn't end mid-word.
    const cut = s.slice(0, n - 1);
    const space = cut.lastIndexOf(" ");
    return `${(space > n / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, "")}…`;
  }

  function quote(text) {
    return `“${short(text).replace(/[.]+$/, "")}”`;
  }

  function quotes(found) {
    return found.map((f) => `“${f.phrase.replace(/\s*\*\s*/g, " … ")}”`).join(", ");
  }

  function sentence(parts) {
    if (!parts.length) return "";
    return `${capitalize(parts.join("; "))}.`;
  }

  function list(parts) {
    if (parts.length <= 1) return parts.join("");
    if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
    return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
  }

  function capitalize(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  function lowerFirst(s) {
    return s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
  }

  function count(n, word) {
    return `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
  }

  // Keeps user text from turning into Markdown formatting or breaking a table.
  function md(text) {
    return String(text == null ? "" : text).replace(/\s+/g, " ").replace(/([\\`*_[\]<>|#])/g, "\\$1").trim();
  }

  return {
    parseInventory, normalize, parseCount, findPhrases, assess, analyze, summarize, headline,
    inventoryTable, toTsv, toCsv, csvExport, handoff, markdownSummary, summaryHtml, summaryText, sortItems, escapeHtml,
    serializeInventory, blankRow, cloneRules,
    guardCell, notesWithReason, isExampleRow, splitDelimited, detectDelimiter,
    KEYS, OPTIONAL_KEYS, HEADERS,
  };
});
