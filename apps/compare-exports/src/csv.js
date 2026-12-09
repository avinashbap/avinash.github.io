/*
 * Reading and writing CSV (comma-separated values) text.
 *
 * parse(text, options) returns:
 *   {
 *     headers: ["Customer ID", "Name", ...],  the first non-empty record, trimmed,
 *                                              with blank and repeated names made unique
 *     rows: [ ["C-1001", "Ana Lopez", ...], ... ],  every later record that has a value
 *     rowNumbers: [2, 3, ...],   spreadsheet row of each entry in rows (the header is row 1)
 *     delimiter: "," | ";" | "\t" | "|",
 *     detected: true when the delimiter was guessed rather than chosen,
 *     issues: [ { level: "error" | "warning" | "info", message } ]
 *   }
 *   options: { delimiter: "auto" | "," | ";" | "\t" | "|" }   (default "auto")
 *
 * Each row keeps its own length. A row with fewer values than the header has
 * undefined in the missing places, which is how the compare step tells "no
 * value at all" apart from an empty value.
 *
 * parseSteps(text, options) is the same parser as a generator. It yields a
 * progress fraction (0 to 1) every few thousand rows and returns the result,
 * so the page can read a big file without freezing.
 *
 * detectDelimiter(text) returns the most likely delimiter.
 * stringify(rows, { delimiter, bom }) writes rows (arrays of values) as CSV.
 * guardCell(value) protects one value against spreadsheet formula injection.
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

  const QUOTE = 34; // "
  const CR = 13;
  const LF = 10;

  const DELIMITERS = [
    { value: ",", name: "comma" },
    { value: ";", name: "semicolon" },
    { value: "\t", name: "tab" },
    { value: "|", name: "pipe" },
  ];

  // How often parseSteps pauses to report progress. A power of two minus one
  // so the check is a cheap bit mask.
  const STEP_MASK = 2047;

  function parse(text, options) {
    const steps = parseSteps(text, options);
    let r = steps.next();
    while (!r.done) r = steps.next();
    return r.value;
  }

  function* parseSteps(input, options = {}) {
    let text = input === undefined || input === null ? "" : String(input);
    // Excel and many Windows tools start UTF-8 files with a byte-order mark.
    // Left in, it would become part of the first column's name.
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

    const choice = options.delimiter;
    const detected = !choice || choice === "auto";
    const delimiter = detected ? detectDelimiter(text) : choice;

    const reader = createReader(text, delimiter);
    const issues = [];
    let headers = null;
    let width = 0;
    const rows = [];
    const rowNumbers = [];
    let rowNumber = 0;
    let emptyRows = 0;
    let shortRows = 0;
    let longRows = 0;
    let firstLong = 0;
    let unclosedRow = 0;
    let count = 0;

    for (let row = reader.next(); row !== null; row = reader.next()) {
      rowNumber++;
      if (reader.unclosed && !unclosedRow) unclosedRow = rowNumber;

      // A blank line, or a line of delimiters only (",,,,", which spreadsheets
      // write for empty rows), carries no data. Skip it but keep counting, so
      // row numbers still match what a spreadsheet shows. Only lines with
      // delimiters are worth a mention; blank lines are everywhere.
      if (isEmpty(row)) {
        if (row.length > 1) emptyRows++;
      } else if (headers === null) {
        headers = row;
        width = row.length;
      } else {
        if (row.length < width) shortRows++;
        else if (row.length > width) {
          longRows++;
          if (!firstLong) firstLong = rowNumber;
        }
        rows.push(row);
        rowNumbers.push(rowNumber);
      }

      if ((++count & STEP_MASK) === 0) yield reader.position / text.length;
    }

    if (headers === null) {
      issues.push({ level: "info", message: text.trim() ? "There are no values in this text." : "Nothing to read yet." });
      return { headers: [], rows: [], rowNumbers: [], delimiter, detected, issues };
    }

    const named = nameHeaders(headers);
    if (named.renamed.length) {
      issues.push({ level: "info", message: `Some column names were blank or repeated, so they were renamed: ${named.renamed.join(", ")}.` });
    }
    if (unclosedRow) {
      issues.push({ level: "error", message: `A quoted value that starts on row ${unclosedRow} is never closed, so everything after it was read as one value. Look for a missing quote mark.` });
    }
    if (reader.stray) {
      issues.push({ level: "warning", message: `${plural(reader.stray, "value has", "values have")} text after the closing quote mark (first on row ${reader.firstStrayRow}). The text was kept as part of the value.` });
    }
    if (longRows) {
      issues.push({ level: "warning", message: `${plural(longRows, "row has", "rows have")} more values than there are columns (first on row ${firstLong}). The extra values aren't compared.` });
    }
    if (shortRows) {
      issues.push({ level: "info", message: `${plural(shortRows, "row has", "rows have")} fewer values than there are columns. The missing values count as missing.` });
    }
    if (emptyRows) {
      issues.push({ level: "info", message: `Skipped ${plural(emptyRows, "empty row", "empty rows")}.` });
    }

    return { headers: named.headers, rows, rowNumbers, delimiter, detected, issues };
  }

  // Reads one record at a time. Kept separate from parseSteps so delimiter
  // detection can read a few records with the exact same rules.
  function createReader(text, delimiter) {
    const D = delimiter.charCodeAt(0);
    const n = text.length;
    let i = 0;
    let records = 0;
    const reader = {
      unclosed: false,
      stray: 0,
      firstStrayRow: 0,
      get position() { return i; },
      next,
    };
    return reader;

    // Index just past the last character of an unquoted value.
    function fieldEnd(from) {
      let k = from;
      while (k < n) {
        const c = text.charCodeAt(k);
        if (c === D || c === LF || c === CR) break;
        k++;
      }
      return k;
    }

    function next() {
      if (i >= n) return null;
      records++;
      const row = [];
      for (;;) {
        let value;
        if (text.charCodeAt(i) === QUOTE) {
          // A quoted value can hold delimiters and line breaks. Two quote
          // marks in a row stand for one literal quote mark.
          value = "";
          let from = i + 1;
          for (;;) {
            const q = text.indexOf('"', from);
            if (q < 0) {
              value += text.slice(from);
              i = n;
              reader.unclosed = true;
              break;
            }
            if (text.charCodeAt(q + 1) === QUOTE) {
              value += text.slice(from, q + 1);
              from = q + 2;
              continue;
            }
            value += text.slice(from, q);
            i = q + 1;
            break;
          }
          // Text between the closing quote and the next delimiter breaks the
          // rules. Real exports do it, so keep it rather than lose data.
          const end = fieldEnd(i);
          if (end > i) {
            value += text.slice(i, end);
            if (!reader.stray) reader.firstStrayRow = records;
            reader.stray++;
            i = end;
          }
        } else {
          const end = fieldEnd(i);
          value = text.slice(i, end);
          i = end;
        }
        row.push(value);

        if (i >= n) return row;
        const c = text.charCodeAt(i);
        if (c === D) {
          i++;
          // A delimiter at the very end means one more, empty, value.
          if (i >= n) {
            row.push("");
            return row;
          }
          continue;
        }
        // Line break: CRLF (Windows), LF (everything else) or a lone CR (old Macs).
        i += c === CR && text.charCodeAt(i + 1) === LF ? 2 : 1;
        return row;
      }
    }
  }

  // A record with nothing but delimiters and spaces carries no data.
  const NOT_SPACE = /\S/;
  function isEmpty(row) {
    for (let k = 0; k < row.length; k++) if (NOT_SPACE.test(row[k])) return false;
    return true;
  }

  // Column names are how people find their way around the results, so each
  // one must be visible and different from the others.
  function nameHeaders(raw) {
    const used = new Set();
    const renamed = [];
    const headers = raw.map((h, k) => {
      const base = h.trim() || `Column ${k + 1}`;
      let name = base;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
      used.add(name.toLowerCase());
      if (name !== h.trim()) renamed.push(name);
      return name;
    });
    return { headers, renamed };
  }

  // Tries each delimiter on the first few records and keeps the one that
  // splits them into the same number of values, preferring more columns.
  // Reading records (not lines) means delimiters inside quotes don't count.
  function detectDelimiter(input) {
    let text = String(input || "");
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const sample = text.slice(0, 65536);
    const cut = sample.length < text.length;
    let best = ",";
    let bestScore = 0;
    for (const { value } of DELIMITERS) {
      const reader = createReader(sample, value);
      const records = [];
      for (let row = reader.next(); row !== null && records.length < 30; row = reader.next()) {
        if (!isEmpty(row)) records.push(row);
      }
      // The last record may have been cut off by the sample limit.
      if (cut && records.length > 1) records.pop();
      if (!records.length || records[0].length < 2) continue;
      const width = records[0].length;
      const consistent = records.filter((r) => r.length === width).length / records.length;
      const score = consistent * 1000 + Math.min(width, 999);
      if (score > bestScore) {
        best = value;
        bestScore = score;
      }
    }
    return best;
  }

  function delimiterName(delimiter) {
    const d = DELIMITERS.find((x) => x.value === delimiter);
    return d ? d.name : `"${delimiter}"`;
  }

  // ---------------------------------------------------------------------------
  // Writing

  // A plain number such as -12.50 or 1,234 can't run as a formula. Leaving
  // it alone keeps negative amounts usable as numbers in a spreadsheet.
  const PLAIN_NUMBER = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?(?:[eE][+-]?\d+)?$|^[+-]?\.\d+(?:[eE][+-]?\d+)?$/;

  // Spreadsheets run a cell that starts with = + - or @ as a formula, and a
  // leading tab or carriage return can hide such a character. Exported
  // values come from the user's files, which may contain anything, so a
  // leading quote mark makes the spreadsheet show them as text.
  function guardCell(value) {
    const s = value === undefined || value === null ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(s) && !PLAIN_NUMBER.test(s)) return `'${s}`;
    return s;
  }

  function stringify(rows, options = {}) {
    const delimiter = options.delimiter || ",";
    const needsQuotes = (s) => s.includes(delimiter) || s.includes('"') || s.includes("\n") || s.includes("\r");
    const lines = rows.map((row) => row.map((value) => {
      const s = guardCell(value);
      return needsQuotes(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(delimiter));
    // The byte-order mark tells Excel the file is UTF-8. Without it, Excel
    // on Windows shows accented letters as garbage.
    return (options.bom ? "﻿" : "") + lines.join("\r\n") + (lines.length ? "\r\n" : "");
  }

  function plural(n, one, many) {
    return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
  }

  return { parse, parseSteps, detectDelimiter, delimiterName, DELIMITERS, stringify, guardCell };
});
