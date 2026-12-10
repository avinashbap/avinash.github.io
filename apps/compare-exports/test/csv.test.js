// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { parse, parseSteps, detectDelimiter, delimiterName, stringify, guardCell, isExcelFile, EXCEL_MESSAGE } = require("../src/csv.js");

test("reads a simple comma-separated file", () => {
  const t = parse("id,name\n1,Ana\n2,Ben\n");
  assert.deepEqual(t.headers, ["id", "name"]);
  assert.deepEqual(t.rows, [["1", "Ana"], ["2", "Ben"]]);
  assert.deepEqual(t.rowNumbers, [2, 3]);
  assert.equal(t.delimiter, ",");
  assert.equal(t.detected, true);
  assert.deepEqual(t.issues, []);
});

test("quoted values keep delimiters, doubled quotes and line breaks", () => {
  const text = 'id,note\n1,"Smith, Ana"\n2,"She said ""hi"""\n3,"line one\nline two"\n4,"crlf\r\ninside"\n5,""\n';
  const t = parse(text);
  assert.deepEqual(t.rows.map((r) => r[1]), ["Smith, Ana", 'She said "hi"', "line one\nline two", "crlf\r\ninside", ""]);
  assert.deepEqual(t.issues, []);
});

test("a line break inside quotes doesn't shift row numbers", () => {
  const t = parse('id,note\n1,"two\nlines"\n2,plain\n');
  assert.deepEqual(t.rowNumbers, [2, 3]);
});

test("a quote in the middle of an unquoted value is kept as it is", () => {
  const t = parse('id,size\n1,12" pipe\n');
  assert.equal(t.rows[0][1], '12" pipe');
  assert.deepEqual(t.issues, []);
});

test("the byte-order mark is removed from the first column name", () => {
  const t = parse("﻿id,name\n1,Ana\n");
  assert.equal(t.headers[0], "id");
  assert.equal(detectDelimiter("﻿a;b\n1;2"), ";");
});

test("CRLF, LF and lone CR line endings all work", () => {
  for (const nl of ["\r\n", "\n", "\r"]) {
    const t = parse(["a,b", "1,2", "3,4"].join(nl) + nl);
    assert.deepEqual(t.rows, [["1", "2"], ["3", "4"]], JSON.stringify(nl));
  }
});

test("a missing final line break still reads the last row", () => {
  assert.deepEqual(parse("a,b\n1,2").rows, [["1", "2"]]);
  assert.deepEqual(parse('a,b\n1,"2"').rows, [["1", "2"]]);
});

test("a delimiter at the end of a row adds an empty value", () => {
  assert.deepEqual(parse("a,b,c\n1,2,\n").rows, [["1", "2", ""]]);
  assert.deepEqual(parse("a,b,c\n1,2,").rows, [["1", "2", ""]]);
});

test("blank lines and rows of only delimiters are skipped, row numbers still count them", () => {
  const t = parse("\n\na,b\n1,2\n\n,\n3,4\n");
  assert.deepEqual(t.headers, ["a", "b"]);
  assert.deepEqual(t.rows, [["1", "2"], ["3", "4"]]);
  assert.deepEqual(t.rowNumbers, [4, 7]);
  assert.match(t.issues.map((i) => i.message).join(" "), /Skipped 1 empty row\./);
});

test("detects comma, semicolon, tab and pipe", () => {
  assert.equal(detectDelimiter("a,b,c\n1,2,3\n"), ",");
  assert.equal(detectDelimiter("a;b;c\n1;2,5;3\n"), ";");
  assert.equal(detectDelimiter("a|b|c\n1|2|3\n"), "|");
  assert.equal(detectDelimiter("a\tb\n1\t2\n"), "\t");
});

test("tab-separated text copied from a spreadsheet works, commas and all", () => {
  // Spreadsheets quote a cell that holds a tab, quote mark or line break.
  const text = 'Name\tAmount\tNote\r\nAna\t1,234.50\t"two\r\nlines"\r\nBen\t2,000.00\tok\r\n';
  const t = parse(text);
  assert.equal(t.delimiter, "\t");
  assert.deepEqual(t.headers, ["Name", "Amount", "Note"]);
  assert.deepEqual(t.rows, [["Ana", "1,234.50", "two\r\nlines"], ["Ben", "2,000.00", "ok"]]);
});

test("delimiters inside quotes don't fool detection", () => {
  const text = 'a;b\n"1,2,3";4\n"5,6,7";8\n';
  assert.equal(detectDelimiter(text), ";");
});

test("detection on a large file only looks at the start", () => {
  const text = "a,b\n" + "1,2\n".repeat(100000);
  assert.equal(detectDelimiter(text), ",");
});

test("a single column reads as one column", () => {
  const t = parse("email\na@example.com\nb@example.com\n");
  assert.deepEqual(t.headers, ["email"]);
  assert.equal(t.rows.length, 2);
});

test("a chosen delimiter overrides detection", () => {
  const t = parse("a;b,c\n1;2,3\n", { delimiter: "," });
  assert.equal(t.delimiter, ",");
  assert.equal(t.detected, false);
  assert.deepEqual(t.headers, ["a;b", "c"]);
  assert.deepEqual(parse("a;b,c\n1;2,3\n", { delimiter: "auto" }).detected, true);
});

test("short and long rows are reported, and short rows leave values missing", () => {
  const t = parse("a,b,c\n1,2\n1,2,3,4\n1,2,3\n");
  assert.equal(t.rows[0][2], undefined);
  assert.deepEqual(t.rows[1], ["1", "2", "3", "4"]);
  const messages = t.issues.map((i) => i.message).join("\n");
  assert.match(messages, /1 row has more values than there are columns \(first on row 3\)/);
  assert.match(messages, /1 row has fewer values/);
});

test("an unclosed quote is reported as a problem", () => {
  const t = parse('a,b\n1,"oops\n2,3\n');
  const error = t.issues.find((i) => i.level === "error");
  assert.ok(error);
  assert.match(error.message, /starts on row 2 is never closed/);
  assert.equal(t.rows.length, 1);
  assert.equal(t.rows[0][1], "oops\n2,3\n");
});

test("text after a closing quote is kept and reported", () => {
  const t = parse('a,b\n1,"x"y\n2,"z"\n');
  assert.equal(t.rows[0][1], "xy");
  assert.match(t.issues.find((i) => i.level === "warning").message, /1 value has text after the closing quote mark \(first on row 2\)/);
});

test("blank and repeated column names are renamed", () => {
  const t = parse(" Name ,,name,Name\n1,2,3,4\n");
  assert.deepEqual(t.headers, ["Name", "Column 2", "name (2)", "Name (3)"]);
  assert.match(t.issues[0].message, /renamed: Column 2, name \(2\), Name \(3\)/);
});

test("empty and non-CSV input gives a message, not an error", () => {
  for (const input of ["", "   \n\n", null, undefined]) {
    const t = parse(input);
    assert.deepEqual(t.headers, []);
    assert.deepEqual(t.rows, []);
    assert.equal(t.issues[0].level, "info");
  }
  const t = parse(",,,\n,,\n");
  assert.deepEqual(t.headers, []);
});

test("a header with no data rows is fine", () => {
  const t = parse("a,b\n");
  assert.deepEqual(t.headers, ["a", "b"]);
  assert.deepEqual(t.rows, []);
});

test("parseSteps reports progress and gives the same result as parse", () => {
  const text = "id,v\n" + Array.from({ length: 10000 }, (_, i) => `${i},"x, ${i}"`).join("\n");
  const steps = parseSteps(text);
  const progress = [];
  let r = steps.next();
  while (!r.done) {
    progress.push(r.value);
    r = steps.next();
  }
  assert.ok(progress.length >= 4);
  assert.ok(progress.every((p, i) => p > 0 && p <= 1 && (i === 0 || p >= progress[i - 1])));
  assert.deepEqual(r.value, parse(text));
});

test("delimiterName gives plain names", () => {
  assert.equal(delimiterName(","), "comma");
  assert.equal(delimiterName("\t"), "tab");
  assert.equal(delimiterName("~"), '"~"');
});

test("guardCell stops formulas but leaves plain numbers alone", () => {
  assert.equal(guardCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(guardCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(guardCell("-2+3"), "'-2+3");
  assert.equal(guardCell("@SUM(1)"), "'@SUM(1)");
  assert.equal(guardCell("\t=1"), "'\t=1");
  assert.equal(guardCell("\r=1"), "'\r=1");
  assert.equal(guardCell("-"), "'-");
  for (const n of ["-12.50", "+5", "-1,234.50", "-.5", "-1e5", "12", "Ana"]) assert.equal(guardCell(n), n);
  assert.equal(guardCell(undefined), "");
  assert.equal(guardCell(null), "");
  assert.equal(guardCell(42), "42");
});

test("stringify quotes what needs quoting and guards every cell", () => {
  const out = stringify([["Name", "=Note"], ["Smith, Ana", 'say "hi"'], ["two\nlines", "-3"]]);
  assert.equal(out, 'Name,\'=Note\r\n"Smith, Ana","say ""hi"""\r\n"two\nlines",-3\r\n');
  assert.equal(stringify([["a"]], { bom: true }), "﻿a\r\n");
  assert.equal(stringify([["a;b", "c"]], { delimiter: ";" }), '"a;b";c\r\n');
  assert.equal(stringify([]), "");
});

test("stringify and parse round-trip tricky values", () => {
  const rows = [
    ["id", "text"],
    ["1", "comma, inside"],
    ["2", 'quote " inside'],
    ["3", "line\r\nbreak"],
    ["4", ""],
    ["5", "  spaces  "],
    ["6", "Ünïcödé ✓"],
  ];
  for (const delimiter of [",", ";", "\t", "|"]) {
    const t = parse(stringify(rows, { delimiter, bom: true }));
    assert.equal(t.delimiter, delimiter);
    assert.deepEqual([t.headers, ...t.rows], rows);
  }
});

test("reads 100,000 rows of 20 columns quickly", () => {
  const header = Array.from({ length: 20 }, (_, i) => `Column ${i + 1}`).join(",");
  const line = (i) => [`K${i}`, `"Name ${i}, Jr."`, ...Array.from({ length: 18 }, (_, c) => String((i * 31 + c) % 9973))].join(",");
  const text = [header, ...Array.from({ length: 100000 }, (_, i) => line(i))].join("\r\n");
  const started = Date.now();
  const t = parse(text);
  const ms = Date.now() - started;
  assert.equal(t.rows.length, 100000);
  assert.equal(t.rows[99999][1], "Name 99999, Jr.");
  assert.ok(ms < 5000, `took ${ms} ms`);
});

// ---------------------------------------------------------------------------
// Row offsets, so a warning can take the user to the line at fault

test("each row records where it starts in the text", () => {
  const text = "id,name\n1,Ana\r\n2,\"B\nen\"\n3,Cy\n";
  const t = parse(text);
  assert.equal(t.offsets.length, t.rows.length);
  assert.deepEqual(t.offsets.map((o) => text.slice(o, o + 2)), ["1,", "2,", "3,"]);
});

test("offsets count a byte-order mark, so they point into the text as given", () => {
  const text = "﻿id,name\n1,Ana\n";
  const t = parse(text);
  assert.equal(text.slice(t.offsets[0], t.offsets[0] + 5), "1,Ana");
});

test("issues about one row give its row number and where it starts", () => {
  const text = "a,b,c\n1,2,3\n4,5\n6,7,8,9\n10,\"x\"y,11\n";
  const t = parse(text);
  const long = t.issues.find((i) => /more values/.test(i.message));
  assert.equal(long.row, 4);
  assert.equal(text.slice(long.offset).split("\n")[0], "6,7,8,9");
  const short = t.issues.find((i) => /fewer values/.test(i.message));
  assert.equal(short.row, 3);
  assert.match(short.message, /\(first on row 3\)/);
  assert.equal(text.slice(short.offset).split("\n")[0], "4,5");
  const stray = t.issues.find((i) => /closing quote/.test(i.message));
  assert.equal(stray.row, 5);
  assert.equal(text.slice(stray.offset).split("\n")[0], '10,"x"y,11');
});

test("an unclosed quote and renamed headers point at their rows", () => {
  const text = "a,a\n1,2\n3,\"oops\n4,5\n";
  const t = parse(text);
  const unclosed = t.issues.find((i) => i.level === "error");
  assert.equal(unclosed.row, 3);
  assert.equal(text.slice(unclosed.offset, unclosed.offset + 3), "3,\"");
  const renamed = t.issues.find((i) => /renamed/.test(i.message));
  assert.equal(renamed.row, 1);
  assert.equal(renamed.offset, 0);
});

test("whole-file notes have no row", () => {
  const t = parse("a,b\n,,\n1,2\n");
  const skipped = t.issues.find((i) => /Skipped/.test(i.message));
  assert.equal(skipped.offset, undefined);
});

// ---------------------------------------------------------------------------
// Excel workbooks

test("an .xlsx file is spotted by its zip signature, whatever its name", () => {
  assert.equal(isExcelFile("report.csv", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])), true);
  assert.equal(isExcelFile("", [0x50, 0x4b, 0x03, 0x04]), true);
});

test("an old .xls file is spotted by its OLE2 signature", () => {
  assert.equal(isExcelFile("export.dat", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), true);
});

test("an Excel name is enough, even when the file is empty", () => {
  for (const name of ["a.xlsx", "B.XLS", "c.xlsm", " d.xlsb "]) assert.equal(isExcelFile(name, new Uint8Array(0)), true, name);
});

test("CSV and text files are not Excel files", () => {
  const csv = new Uint8Array(Buffer.from("id,name\n1,Ana\n"));
  assert.equal(isExcelFile("data.csv", csv), false);
  assert.equal(isExcelFile("PK.csv", new Uint8Array(Buffer.from("PK,name\n"))), false);
  assert.equal(isExcelFile("xlsx-notes.txt", csv), false);
  assert.equal(isExcelFile(undefined, undefined), false);
});

test("the Excel message says what to do instead", () => {
  assert.equal(EXCEL_MESSAGE, "This is an Excel file. Save it as CSV, or select the cells in Excel and paste them here.");
});

test("the byte-order mark for Excel is U+FEFF", () => {
  assert.ok(stringify([["a"]], { bom: true }).startsWith("﻿"));
  assert.ok(!stringify([["a"]]).startsWith("﻿"));
});
