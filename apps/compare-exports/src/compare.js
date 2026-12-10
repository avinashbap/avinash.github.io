/*
 * Compares two parsed CSV tables (see csv.js) row by row.
 *
 * A "pair" links a column in Before to a column in After:
 *   { before: 0, after: 2, name: "Customer ID" }   (indexes into each file's headers)
 *
 * matchColumns(beforeHeaders, afterHeaders)
 *   -> { pairs, onlyBefore: [index], onlyAfter: [index] }
 *   Pairs columns whose names match, first exactly and then ignoring case,
 *   spaces and punctuation, so "Customer ID" pairs with "customer_id".
 *
 * suggestKeys(before, after, pairs, options)
 *   -> { keys: [pairIndex], status, columns: [{ uniqueBefore, uniqueAfter, blank }] }
 *   Picks the column (or two columns) that identify each row. status is
 *   "unique" (unique in both files), "duplicates" (the best candidate still
 *   repeats), "combined" (two columns together are unique) or "none".
 *
 * compare(before, after, { pairs, keys, options }) -> result
 * compareSteps(...) is the same as a generator that yields progress (0 to 1).
 *   result = {
 *     counts: { before, after, matched, unchanged, changed, onlyBefore, onlyAfter,
 *               duplicateKeys, duplicateRows, blankKeys, formatOnlyRows },
 *     keys: [pair],
 *     columns: [ { before, after, name, changed, formatOnly } ],   compared values
 *     diffs: [ { kind, before, after, columns, formatOnly, group } ],
 *     duplicates: [ { before: [row], after: [row] } ]
 *   }
 *   kind is "changed", "removed" (only in Before), "added" (only in After),
 *   "duplicate" or "blank" (the key is empty). before and after are row
 *   indexes into each table's rows, or -1. columns and formatOnly list
 *   indexes into result.columns: the changed cells, and those of them that
 *   differ only in formatting (spaces, case, number or date format).
 *
 * options (all off by default, so every character counts):
 *   { trim, ignoreCase, numbers, thousands, emptyEqualsMissing, dates: "" | "mdy" | "dmy" }
 *
 * makeNormalizer(options) returns the function that turns a value into the
 * form that is compared. explainDifference(a, b, options) names the rules
 * that would make two values equal. exportRows(...) builds the rows of the
 * differences CSV.
 *
 * The summary, for a sign-off or cutover report:
 *   summaryTiles(counts) and verdictText(counts) are what the results show.
 *   buildSummary({ beforeName, afterName, result, options, date, notCompared })
 *   gathers file names, row counts, the tiles, changes per column, the key
 *   and the rules switched on. summaryText(summary) writes it as plain text
 *   with tab-separated tables (Excel pastes them into columns), and
 *   summaryHTML(summary) as a small HTML fragment for Word, Outlook,
 *   Confluence, Jira or Teams. Every value is escaped with escapeHTML.
 *
 * Runs in the browser (window.CompareExports) and in Node (require).
 * It makes no network requests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CompareExports = Object.assign(root.CompareExports || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DEFAULT_OPTIONS = Object.freeze({
    trim: false,
    ignoreCase: false,
    numbers: false,
    thousands: false,
    emptyEqualsMissing: false,
    dates: "",
  });

  // Normalized values start with a control character that can't come from a
  // CSV cell, so a canonical number or date never equals some raw text.
  const MISSING = "\u0000missing";
  const KEY_JOIN = "\u001f";

  // ---------------------------------------------------------------------------
  // Columns

  function normalizeHeader(name) {
    return String(name || "")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "") // drop accents: "Número" -> "Numero"
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }

  function matchColumns(beforeHeaders, afterHeaders) {
    const taken = new Set();
    const matchOf = new Array(beforeHeaders.length).fill(-1);

    // Exact names first, so "Name" and "name" in one file don't steal each
    // other's partner in the other file.
    beforeHeaders.forEach((h, i) => {
      const j = afterHeaders.indexOf(h);
      if (j > -1 && !taken.has(j)) {
        matchOf[i] = j;
        taken.add(j);
      }
    });
    beforeHeaders.forEach((h, i) => {
      if (matchOf[i] > -1) return;
      const n = normalizeHeader(h);
      if (!n) return;
      const j = afterHeaders.findIndex((a, k) => !taken.has(k) && normalizeHeader(a) === n);
      if (j > -1) {
        matchOf[i] = j;
        taken.add(j);
      }
    });

    const pairs = [];
    const onlyBefore = [];
    matchOf.forEach((j, i) => {
      if (j > -1) pairs.push({ before: i, after: j, name: beforeHeaders[i] });
      else onlyBefore.push(i);
    });
    const onlyAfter = afterHeaders.map((_, j) => j).filter((j) => !taken.has(j));
    return { pairs, onlyBefore, onlyAfter };
  }

  // ---------------------------------------------------------------------------
  // Values

  const NULL_WORDS = /^(?:null|\(null\))$/i;

  function makeNormalizer(options) {
    const o = Object.assign({}, DEFAULT_OPTIONS, options);
    return function normalize(value) {
      if (value === undefined || value === null) return o.emptyEqualsMissing ? "" : MISSING;
      let s = value;
      if (o.trim) s = s.trim();
      if (o.emptyEqualsMissing && (s === "" || NULL_WORDS.test(s))) return "";
      if (o.ignoreCase) s = s.toLowerCase();
      if (o.dates) {
        const d = canonicalDate(s, o.dates);
        if (d !== null) return d;
      }
      if (o.numbers) {
        const n = canonicalNumber(s, o.thousands);
        if (n !== null) return n;
      }
      return s;
    };
  }

  // Writes a number as its digits and the position of the decimal point, so
  // 1.0, 1, 001 and 1e0 all come out the same. It works on the text rather
  // than with JavaScript numbers, which would round long IDs and amounts.
  const NUMBER = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,6}))?$/;
  const NUMBER_GROUPED = /^([+-]?)(\d{1,3}(?:,\d{3})+)(?:\.(\d*))?(?:[eE]([+-]?\d{1,6}))?$/;

  function canonicalNumber(text, thousands) {
    let m = NUMBER.exec(text);
    if (!m && thousands) m = NUMBER_GROUPED.exec(text);
    if (!m) return null;
    const whole = m[2].replace(/,/g, "");
    const fraction = m[3] || "";
    if (!whole && !fraction) return null; // "", "-", "." or "e5" alone
    let digits = whole + fraction;
    let point = whole.length + (m[4] ? Number(m[4]) : 0);
    const lead = digits.search(/[1-9]/);
    if (lead < 0) return "\u0000n:0"; // any kind of zero, including -0.00
    digits = digits.slice(lead).replace(/0+$/, "");
    point -= lead;
    return `\u0000n:${m[1] === "-" ? "-" : ""}${digits}e${point}`;
  }

  const MONTHS = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
    january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  };
  const TIME = /(?:T|\s+)(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/;
  const YEAR_FIRST = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/; // 2026-03-04
  const YEAR_LAST = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/; // 03/04/2026
  const DAY_NAME = /^(\d{1,2})[ -]([a-z]{3,9})\.?[ -](\d{4})$/i; // 4 Mar 2026, 04-Mar-2026
  const NAME_DAY = /^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/i; // Mar 4, 2026

  // Understands a few common ways of writing a date, with an optional 24-hour
  // time. order says how to read 03/04/2026: "mdy" (March 4) or "dmy" (3 April).
  // Anything else, including time zones and AM/PM, stays text.
  function canonicalDate(text, order) {
    let s = text.trim();
    let time = "";
    const t = TIME.exec(s);
    if (t) {
      const [hh, mm, ss, frac] = [Number(t[1]), Number(t[2]), Number(t[3] || 0), (t[4] || "").replace(/0+$/, "")];
      if (hh > 23 || mm > 59 || ss > 59) return null;
      // Many databases export dates as midnight timestamps. Midnight is
      // dropped so 2026-03-04 00:00:00 matches 2026-03-04.
      if (hh || mm || ss || frac) time = ` ${pad(hh)}:${pad(mm)}:${pad(ss)}${frac ? `.${frac}` : ""}`;
      s = s.slice(0, t.index);
    }
    let y, mo, d, m;
    if ((m = YEAR_FIRST.exec(s))) [y, mo, d] = [m[1], m[2], m[3]];
    else if ((m = YEAR_LAST.exec(s))) [y, mo, d] = order === "dmy" ? [m[3], m[2], m[1]] : [m[3], m[1], m[2]];
    else if ((m = DAY_NAME.exec(s))) [y, mo, d] = [m[3], MONTHS[m[2].toLowerCase()], m[1]];
    else if ((m = NAME_DAY.exec(s))) [y, mo, d] = [m[3], MONTHS[m[1].toLowerCase()], m[2]];
    else return null;
    y = Number(y);
    mo = Number(mo);
    d = Number(d);
    if (!mo || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
    return `\u0000d:${String(y).padStart(4, "0")}-${pad(mo)}-${pad(d)}${time}`;
  }

  function daysInMonth(y, m) {
    return [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  // The rules in the order they are tried when explaining a difference.
  // "thousands" comes before "numbers" because it only matters while
  // "numbers" is on.
  const RULES = [
    { option: "trim", label: "spaces" },
    { option: "ignoreCase", label: "letter case" },
    { option: "emptyEqualsMissing", label: "empty or missing" },
    { option: "dates", label: "date format" },
    { option: "thousands", label: "thousands separators" },
    { option: "numbers", label: "number format" },
  ];

  // Every rule switched on, keeping the user's choice of date order if they
  // made one.
  function looseOptions(options, order) {
    return { trim: true, ignoreCase: true, numbers: true, thousands: true, emptyEqualsMissing: true, dates: options.dates || order };
  }

  function dateOrders(options) {
    return options.dates ? [options.dates] : ["mdy", "dmy"];
  }

  // Which rules, if turned on, would make a and b equal? Returns their labels
  // (for example ["spaces", "number format"]), or null if they really differ.
  function explainDifference(a, b, options) {
    const o = Object.assign({}, DEFAULT_OPTIONS, options);
    const same = (opts) => {
      const f = makeNormalizer(opts);
      return f(a) === f(b);
    };
    for (const order of dateOrders(o)) {
      let loose = looseOptions(o, order);
      if (!same(loose)) continue;
      // Switch rules back off one at a time. A rule the values still match
      // without isn't part of the explanation.
      const needed = [];
      for (const { option, label } of RULES) {
        if (o[option]) continue;
        const without = Object.assign({}, loose, { [option]: option === "dates" ? "" : false });
        if (same(without)) loose = without;
        else needed.push(label);
      }
      // "Number format" already covers thousands separators.
      if (needed.includes("number format")) return needed.filter((x) => x !== "thousands separators");
      return needed;
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Keys

  // A key value that is missing or only spaces can't identify a row,
  // whatever the rules say.
  const NOT_SPACE = /\S/;
  function isBlank(v) {
    return v === undefined || !NOT_SPACE.test(v);
  }

  // Words in a column name that suggest it identifies the row.
  const KEY_WORDS = new Set(["id", "key", "code", "number", "no", "num", "nr", "sku", "ref", "reference", "uuid", "guid", "email"]);

  function looksLikeKey(name) {
    const words = String(name).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/);
    return words.some((w) => KEY_WORDS.has(w));
  }

  // Counts repeated and blank values in a column. It stops early once a
  // column clearly isn't a key, so status and country columns cost little.
  function uniqueness(table, columns, normalize) {
    const rows = table.rows;
    const allowed = Math.max(2, Math.floor(rows.length * 0.05));
    const seen = new Set();
    let repeats = 0;
    let blank = false;
    for (let r = 0; r < rows.length; r++) {
      let key = "";
      let empty = true;
      for (let k = 0; k < columns.length; k++) {
        const v = rows[r][columns[k]];
        if (!isBlank(v)) empty = false;
        key += (k ? KEY_JOIN : "") + normalize(v);
      }
      if (empty) blank = true;
      if (empty || seen.has(key)) {
        if (++repeats > allowed) return { unique: false, nearly: false, blank };
      } else seen.add(key);
    }
    return { unique: repeats === 0, nearly: true, blank };
  }

  function suggestKeys(before, after, pairs, options) {
    const normalize = makeNormalizer(options);
    const columns = pairs.map((p) => {
      const b = uniqueness(before, [p.before], normalize);
      const a = uniqueness(after, [p.after], normalize);
      return { uniqueBefore: b.unique, uniqueAfter: a.unique, nearly: b.nearly && a.nearly, blank: b.blank || a.blank, keyLike: looksLikeKey(p.name) };
    });
    const order = pairs.map((_, i) => i);
    const pick = (test) => order.find((i) => test(columns[i]));

    // A key-like name that is unique wins. A key-like name with a few repeats
    // comes next: the repeats are a data problem to report, not a reason to
    // quietly match on some other column.
    let i = pick((c) => c.keyLike && c.uniqueBefore && c.uniqueAfter);
    if (i !== undefined) return result([i], "unique");
    i = pick((c) => c.keyLike && c.nearly);
    if (i !== undefined) return result([i], "duplicates");
    i = pick((c) => c.uniqueBefore && c.uniqueAfter);
    if (i !== undefined) return result([i], "unique");

    // Files of order lines often need two columns, such as order and line number.
    const firstFew = order.filter((k) => !columns[k].blank).sort((x, y) => columns[y].keyLike - columns[x].keyLike).slice(0, 8);
    for (let x = 0; x < firstFew.length; x++) {
      for (let y = x + 1; y < firstFew.length; y++) {
        const two = [firstFew[x], firstFew[y]].sort((p, q) => p - q);
        const b = uniqueness(before, two.map((k) => pairs[k].before), normalize);
        if (!b.unique) continue;
        const a = uniqueness(after, two.map((k) => pairs[k].after), normalize);
        if (a.unique) return result(two, "combined");
      }
    }

    i = pick((c) => c.nearly);
    if (i !== undefined) return result([i], "duplicates");
    return result([], "none");

    function result(keys, status) {
      return { keys, status, columns: columns.map(({ uniqueBefore, uniqueAfter, blank }) => ({ uniqueBefore, uniqueAfter, blank })) };
    }
  }

  // ---------------------------------------------------------------------------
  // Comparing

  function compare(before, after, setup) {
    const steps = compareSteps(before, after, setup);
    let r = steps.next();
    while (!r.done) r = steps.next();
    return r.value;
  }

  function* compareSteps(before, after, setup) {
    const options = Object.assign({}, DEFAULT_OPTIONS, setup.options);
    const keys = setup.keys;
    if (!keys || !keys.length) throw new Error("Choose at least one key column.");
    const normalize = makeNormalizer(options);
    // Two "everything on" normalizers, one per date order, tell formatting
    // differences apart from real ones.
    const loose = dateOrders(options).map((order) => makeNormalizer(looseOptions(options, order)));
    const formatOnly = (x, y) => loose.some((f) => f(x) === f(y));

    const isKey = (p) => keys.some((k) => k.before === p.before && k.after === p.after);
    const columns = setup.pairs.filter((p) => !isKey(p)).map((p) => ({ before: p.before, after: p.after, name: p.name, changed: 0, formatOnly: 0 }));
    const B = before.rows;
    const A = after.rows;
    // Each file is read twice: once to index it, once to walk it.
    const total = (B.length + A.length) * 2 || 1;
    let done = 0;

    // 1. Work out every row's key, and index the rows by it. A key seen more
    //    than once points to a list of rows instead of a single row.
    function keyOf(row, side) {
      let empty = true;
      let key = "";
      for (let k = 0; k < keys.length; k++) {
        const v = row[keys[k][side]];
        if (!isBlank(v)) empty = false;
        key += (k ? KEY_JOIN : "") + normalize(v);
      }
      return empty ? null : key;
    }
    function* index(rows, side, keyList, map) {
      for (let r = 0; r < rows.length; r++) {
        const key = keyOf(rows[r], side);
        keyList[r] = key;
        if (key !== null) {
          const seen = map.get(key);
          if (seen === undefined) map.set(key, r);
          else if (typeof seen === "number") map.set(key, [seen, r]);
          else seen.push(r);
        }
        if ((++done & 4095) === 0) yield done / total;
      }
    }
    const keysB = new Array(B.length);
    const keysA = new Array(A.length);
    const indexB = new Map();
    const indexA = new Map();
    yield* index(B, "before", keysB, indexB);
    yield* index(A, "after", keysA, indexA);

    const counts = {
      before: B.length, after: A.length, matched: 0, unchanged: 0, changed: 0, onlyBefore: 0, onlyAfter: 0,
      duplicateKeys: 0, duplicateRows: 0, blankKeys: 0, formatOnlyRows: 0,
    };
    const diffs = [];

    // 2. Walk Before in file order and look up each row's partner in After.
    for (let r = 0; r < B.length; r++) {
      const key = keysB[r];
      if ((++done & 4095) === 0) yield done / total;
      if (key === null || typeof indexB.get(key) !== "number") continue; // reported below
      const a = indexA.get(key);
      if (a === undefined) {
        counts.onlyBefore++;
        diffs.push({ kind: "removed", before: r, after: -1, columns: [], formatOnly: [] });
        continue;
      }
      if (typeof a !== "number") continue; // the key repeats in After
      counts.matched++;
      const rowB = B[r];
      const rowA = A[a];
      let changed = null;
      let formatting = null;
      for (let c = 0; c < columns.length; c++) {
        const x = rowB[columns[c].before];
        const y = rowA[columns[c].after];
        // Identical text is equal under every rule, so most cells skip
        // normalizing altogether.
        if (x === y || normalize(x) === normalize(y)) continue;
        (changed || (changed = [])).push(c);
        columns[c].changed++;
        if (formatOnly(x, y)) {
          (formatting || (formatting = [])).push(c);
          columns[c].formatOnly++;
        }
      }
      if (changed) {
        counts.changed++;
        if (formatting && formatting.length === changed.length) counts.formatOnlyRows++;
        diffs.push({ kind: "changed", before: r, after: a, columns: changed, formatOnly: formatting || [] });
      } else counts.unchanged++;
    }

    // 3. Rows in After whose key never appears in Before.
    for (let r = 0; r < A.length; r++) {
      const key = keysA[r];
      if ((++done & 4095) === 0) yield done / total;
      if (key === null || typeof indexA.get(key) !== "number" || indexB.has(key)) continue;
      counts.onlyAfter++;
      diffs.push({ kind: "added", before: -1, after: r, columns: [], formatOnly: [] });
    }

    // 4. Keys that repeat. Pairing these rows would be a guess, so they are
    //    listed together instead, in the order the keys first appear.
    const duplicates = [];
    const listed = new Set();
    const addGroup = (key) => {
      if (listed.has(key)) return;
      listed.add(key);
      const b = indexB.get(key);
      const a = indexA.get(key);
      const group = { before: b === undefined ? [] : [].concat(b), after: a === undefined ? [] : [].concat(a) };
      const g = duplicates.push(group) - 1;
      counts.duplicateRows += group.before.length + group.after.length;
      for (const r of group.before) diffs.push({ kind: "duplicate", before: r, after: -1, columns: [], formatOnly: [], group: g });
      for (const r of group.after) diffs.push({ kind: "duplicate", before: -1, after: r, columns: [], formatOnly: [], group: g });
    };
    for (const [key, v] of indexB) if (typeof v !== "number") addGroup(key);
    for (const [key, v] of indexA) if (typeof v !== "number") addGroup(key);
    counts.duplicateKeys = duplicates.length;

    // 5. Rows with no key at all can't be matched with anything.
    keysB.forEach((k, r) => {
      if (k !== null) return;
      counts.blankKeys++;
      diffs.push({ kind: "blank", before: r, after: -1, columns: [], formatOnly: [] });
    });
    keysA.forEach((k, r) => {
      if (k !== null) return;
      counts.blankKeys++;
      diffs.push({ kind: "blank", before: -1, after: r, columns: [], formatOnly: [] });
    });

    return { counts, keys: keys.map((k) => ({ before: k.before, after: k.after, name: k.name })), columns, diffs, duplicates };
  }

  // The key of a row as people wrote it, for showing and exporting.
  function keyText(row, keys, side) {
    return keys.map((k) => (row[k[side]] === undefined ? "" : row[k[side]])).join(" / ");
  }

  const KIND_NAMES = { changed: "Changed", removed: "Only in Before", added: "Only in After", duplicate: "Duplicate key", blank: "Blank key" };

  // Rows for the differences CSV: one line per difference, with each compared
  // column's Before and After values side by side.
  function exportRows(result, before, after, diffIndexes) {
    const list = diffIndexes || result.diffs.map((_, i) => i);
    const header = ["Kind", "Key", "Before row", "After row", "Changed columns", "Only formatting differs"];
    for (const c of result.columns) header.push(`${c.name} (Before)`, `${c.name} (After)`);
    const rows = [header];
    for (const i of list) {
      const d = result.diffs[i];
      const rowB = d.before > -1 ? before.rows[d.before] : null;
      const rowA = d.after > -1 ? after.rows[d.after] : null;
      const line = [
        KIND_NAMES[d.kind],
        rowB ? keyText(rowB, result.keys, "before") : keyText(rowA, result.keys, "after"),
        rowB ? String(before.rowNumbers[d.before]) : "",
        rowA ? String(after.rowNumbers[d.after]) : "",
        d.columns.map((c) => result.columns[c].name).join(", "),
        d.kind === "changed" ? (d.formatOnly.length === d.columns.length ? "Yes" : "No") : "",
      ];
      for (const c of result.columns) {
        line.push(rowB && rowB[c.before] !== undefined ? rowB[c.before] : "", rowA && rowA[c.after] !== undefined ? rowA[c.after] : "");
      }
      rows.push(line);
    }
    return rows;
  }

  // ---------------------------------------------------------------------------
  // Summary

  function num(n) {
    return Number(n).toLocaleString("en-US");
  }

  function countText(n, word) {
    return `${num(n)} ${word}${n === 1 ? "" : "s"}`;
  }

  function joinList(items) {
    if (items.length <= 1) return items.join("");
    return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  // The tiles above the results, in the order they're shown. tone says which
  // colour a tile gets: "changed", "removed", "added", "problem" or "".
  function summaryTiles(counts) {
    const c = counts;
    const tiles = [
      ["Rows in Before", c.before, ""],
      ["Rows in After", c.after, ""],
      ["Matched", c.matched, ""],
      ["Unchanged", c.unchanged, ""],
      ["Changed", c.changed, c.changed ? "changed" : ""],
      ["Only in Before", c.onlyBefore, c.onlyBefore ? "removed" : ""],
      ["Only in After", c.onlyAfter, c.onlyAfter ? "added" : ""],
      ["Duplicate keys", c.duplicateKeys, c.duplicateKeys ? "problem" : ""],
    ];
    if (c.blankKeys) tiles.push(["Blank keys", c.blankKeys, "problem"]);
    return tiles.map(([label, value, tone]) => ({ label, value, tone }));
  }

  function verdictText(counts) {
    const c = counts;
    const problems = c.duplicateRows + c.blankKeys;
    if (!c.changed && !c.onlyBefore && !c.onlyAfter && !problems) {
      return "The files match. Every row has a partner with the same values in the compared columns.";
    }
    const parts = [];
    if (c.changed) parts.push(countText(c.changed, "changed row"));
    if (c.onlyBefore) parts.push(`${num(c.onlyBefore)} only in Before`);
    if (c.onlyAfter) parts.push(`${num(c.onlyAfter)} only in After`);
    if (problems) parts.push(`${countText(problems, "row")} with key problems`);
    return `Found ${joinList(parts)}.`;
  }

  // The rules that are switched on, named as the page names them.
  function ruleNames(options) {
    const o = Object.assign({}, DEFAULT_OPTIONS, options);
    const names = [];
    if (o.trim) names.push("Trim spaces at the start and end of values");
    if (o.ignoreCase) names.push("Ignore upper and lower case");
    if (o.emptyEqualsMissing) names.push("Treat empty and missing as equal");
    if (o.numbers) names.push(o.thousands ? "Compare numbers as numbers, with thousands separators" : "Compare numbers as numbers");
    if (o.dates === "mdy") names.push("Same date in different formats, month first");
    else if (o.dates === "dmy") names.push("Same date in different formats, day first");
    return names;
  }

  const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  // 10 December 2026: the same in every country, unlike 12/10/2026.
  function formatDate(date) {
    const d = date instanceof Date ? date : new Date(date);
    return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
  }

  function buildSummary(input) {
    const r = input.result;
    const c = r.counts;
    const columns = r.columns
      .map((col, i) => ({ col, i }))
      .sort((a, b) => b.col.changed - a.col.changed || a.i - b.i)
      .map(({ col }) => ({
        name: col.name,
        changed: col.changed,
        formatOnly: col.formatOnly,
        share: c.matched ? Math.round((col.changed / c.matched) * 100) : 0,
      }));
    return {
      title: "Comparison of two exports",
      date: input.date || "",
      files: [
        { side: "Before", name: input.beforeName || "Pasted text", rows: c.before },
        { side: "After", name: input.afterName || "Pasted text", rows: c.after },
      ],
      key: r.keys.map((k) => k.name),
      rules: ruleNames(input.options),
      verdict: verdictText(c),
      tiles: summaryTiles(c),
      columns,
      notCompared: input.notCompared || [],
    };
  }

  // What each part of the summary says in a sentence or a table cell.
  function summaryLines(s) {
    return {
      files: s.files.map((f) => [f.side, `${f.name}, ${countText(f.rows, "row")}`]),
      key: s.key.length ? s.key.join(" + ") : "None chosen",
      rules: s.rules.length ? s.rules.join("; ") : "None, so every character counts",
      columnsHead: ["Column", "Rows changed", "Share of matched rows", "Formatting only"],
      columns: s.columns.map((c) => [c.name, String(c.changed), `${c.share}%`, String(c.formatOnly)]),
    };
  }

  // A tab or line break inside a cell would split it in a spreadsheet.
  function tsvCell(value) {
    return String(value).replace(/[\t\r\n]+/g, " ");
  }

  function summaryText(s) {
    const L = summaryLines(s);
    const lines = [s.title];
    if (s.date) lines.push(`Date: ${s.date}`);
    for (const [side, text] of L.files) lines.push(`${side}: ${tsvCell(text)}`);
    lines.push(`Key: ${tsvCell(L.key)}`, `Rules switched on: ${L.rules}`, `Result: ${s.verdict}`, "", "Summary");
    for (const t of s.tiles) lines.push(`${t.label}\t${t.value}`);
    lines.push("", "Changes per column");
    if (L.columns.length) {
      lines.push(L.columnsHead.join("\t"));
      for (const row of L.columns) lines.push(row.map(tsvCell).join("\t"));
    } else lines.push("No columns were compared apart from the key.");
    if (s.notCompared.length) lines.push("", `Not compared: ${tsvCell(s.notCompared.join(", "))}`);
    return lines.join("\n") + "\n";
  }

  function escapeHTML(value) {
    return String(value === undefined || value === null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Inline styles only where they carry meaning: borders and a shaded header
  // so the tables read as tables, and the tile colours used on the page.
  const CELL = "border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top";
  const HEAD = `${CELL};background:#EEF1F5;font-weight:bold`;
  const TONES = { changed: "#FFF6DC", removed: "#FCEDEB", problem: "#FCEDEB", added: "#EAF5EE" };

  function summaryHTML(s) {
    const L = summaryLines(s);
    const e = escapeHTML;
    const table = (rows) => `<table style="border-collapse:collapse">${rows.join("")}</table>`;
    const rowHead = (label, value) => `<tr><th style="${HEAD}">${e(label)}</th><td style="${CELL}">${value}</td></tr>`;
    const out = [`<h3>${e(s.title)}</h3>`];
    const details = [];
    if (s.date) details.push(rowHead("Date", e(s.date)));
    for (const [side, text] of L.files) details.push(rowHead(side, e(text)));
    details.push(rowHead("Key", e(L.key)), rowHead("Rules switched on", e(L.rules)), rowHead("Result", `<strong>${e(s.verdict)}</strong>`));
    out.push(table(details));
    out.push("<h4>Summary</h4>");
    out.push(table([`<tr><th style="${HEAD}">Measure</th><th style="${HEAD}">Rows</th></tr>`].concat(s.tiles.map((t) => {
      const style = t.tone ? `${CELL};background:${TONES[t.tone]}` : CELL;
      return `<tr><td style="${style}">${e(t.label)}</td><td style="${style}">${e(num(t.value))}</td></tr>`;
    }))));
    out.push("<h4>Changes per column</h4>");
    if (L.columns.length) {
      out.push(table([`<tr>${L.columnsHead.map((x) => `<th style="${HEAD}">${e(x)}</th>`).join("")}</tr>`]
        .concat(L.columns.map((row) => `<tr>${row.map((x) => `<td style="${CELL}">${e(x)}</td>`).join("")}</tr>`))));
    } else out.push("<p>No columns were compared apart from the key.</p>");
    if (s.notCompared.length) out.push(`<p>Not compared: ${e(s.notCompared.join(", "))}</p>`);
    return out.join("\n");
  }

  return {
    DEFAULT_OPTIONS, KIND_NAMES,
    normalizeHeader, matchColumns,
    makeNormalizer, canonicalNumber, canonicalDate, explainDifference,
    looksLikeKey, suggestKeys,
    compare, compareSteps, keyText, exportRows,
    summaryTiles, verdictText, ruleNames, formatDate, buildSummary, summaryText, summaryHTML, escapeHTML,
  };
});
