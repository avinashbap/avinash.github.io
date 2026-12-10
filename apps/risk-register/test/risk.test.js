// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/risk.js");
const { SAMPLES } = require("../src/samples.js");

const risk = (o) => R.normalizeRisk({ title: "A risk", owner: "Sam", action: "Do it", response: "reduce", due: "2027-01-01", ...o });
const reg = (...risks) => ({ name: "Test", risks });
const kinds = (res) => res.issues.map((x) => x.kind);

// Scoring and bands

test("score is likelihood times impact", () => {
  assert.equal(R.score({ likelihood: 4, impact: 5 }), 20);
  assert.equal(R.score({ likelihood: 1, impact: 1 }), 1);
});

test("band edges", () => {
  assert.equal(R.band(1).id, "low");
  assert.equal(R.band(4).id, "low");
  assert.equal(R.band(5).id, "medium");
  assert.equal(R.band(9).id, "medium");
  assert.equal(R.band(10).id, "high");
  assert.equal(R.band(16).id, "high");
  assert.equal(R.band(20).id, "critical");
  assert.equal(R.band(25).id, "critical");
});

test("every possible score falls in a band", () => {
  for (let l = 1; l <= 5; l++) for (let i = 1; i <= 5; i++) {
    const s = l * i;
    const b = R.band(s);
    assert.ok(s >= b.min && s <= b.max, `score ${s}`);
  }
});

test("isSerious is high or critical", () => {
  assert.equal(R.isSerious({ likelihood: 3, impact: 3 }), false);
  assert.equal(R.isSerious({ likelihood: 2, impact: 5 }), true);
});

// Normalize

test("ratings are clamped to 1-5 with 3 as the fallback", () => {
  assert.equal(R.normalizeRisk({ likelihood: 9 }).likelihood, 3);
  assert.equal(R.normalizeRisk({ likelihood: "4" }).likelihood, 4);
  assert.equal(R.normalizeRisk({ impact: 0 }).impact, 3);
  assert.equal(R.normalizeRisk({ impact: "x" }).impact, 3);
});

test("unknown response and status are cleaned", () => {
  const r = R.normalizeRisk({ response: "Ignore", status: "maybe" });
  assert.equal(r.response, "");
  assert.equal(r.status, "open");
  assert.equal(R.normalizeRisk({ response: " Accept ", status: "CLOSED" }).response, "accept");
  assert.equal(R.normalizeRisk({ status: "Closed" }).status, "closed");
});

test("bad dates are dropped", () => {
  assert.equal(R.normalizeRisk({ due: "2026-02-30" }).due, "");
  assert.equal(R.normalizeRisk({ due: "next week" }).due, "");
  assert.equal(R.normalizeRisk({ due: "2026-02-28" }).due, "2026-02-28");
});

test("text is trimmed and capped", () => {
  const r = R.normalizeRisk({ title: "  a   b ", owner: "x".repeat(500) });
  assert.equal(r.title, "a b");
  assert.equal(r.owner.length, 200);
});

test("normalize handles junk", () => {
  assert.deepEqual(R.normalize(null), { name: "", risks: [] });
  assert.deepEqual(R.normalize({ risks: "no" }).risks, []);
  assert.equal(R.normalize({ risks: [null] }).risks[0].likelihood, 3);
});

test("normalize caps the number of risks", () => {
  const many = Array.from({ length: R.MAX_RISKS + 5 }, () => ({}));
  assert.equal(R.normalize({ risks: many }).risks.length, R.MAX_RISKS);
});

// Editing

test("add, move, update and remove", () => {
  let r = R.blankRegister();
  assert.equal(r.risks.length, 1);
  r = R.addRisk(r);
  r = R.updateRisk(r, 1, "title", "Second");
  r = R.moveRisk(r, 1, -1);
  assert.equal(r.risks[0].title, "Second");
  r = R.removeRisk(r, 0);
  assert.equal(r.risks.length, 1);
  assert.equal(r.risks[0].title, "");
});

test("moving past the ends does nothing", () => {
  const r = R.normalize(reg(risk({ title: "a" }), risk({ title: "b" })));
  assert.deepEqual(R.moveRisk(r, 0, -1), r);
  assert.deepEqual(R.moveRisk(r, 1, 1), r);
});

test("updateRisk normalizes the value and ignores a missing index", () => {
  const r = R.updateRisk(R.blankRegister(), 0, "likelihood", "5");
  assert.equal(r.risks[0].likelihood, 5);
  assert.deepEqual(R.updateRisk(r, 7, "title", "x"), r);
});

test("addRisk stops at the limit", () => {
  const full = { risks: Array.from({ length: R.MAX_RISKS }, () => ({})) };
  assert.equal(R.addRisk(full).risks.length, R.MAX_RISKS);
});

test("editing never changes the input", () => {
  const r = R.normalize(reg(risk({ title: "a" })));
  const copy = JSON.stringify(r);
  R.updateRisk(r, 0, "title", "b");
  R.addRisk(r);
  R.removeRisk(r, 0);
  assert.equal(JSON.stringify(r), copy);
});

// Heat map and filter

test("heatCounts puts each risk in its cell", () => {
  const g = R.heatCounts([risk({ likelihood: 5, impact: 1 }), risk({ likelihood: 5, impact: 1 }), risk({ likelihood: 1, impact: 5 })]);
  assert.equal(g[4][0], 2);
  assert.equal(g[0][4], 1);
  assert.equal(g.flat().reduce((a, b) => a + b, 0), 3);
});

test("bandCounts", () => {
  const c = R.bandCounts([risk({ likelihood: 5, impact: 5 }), risk({ likelihood: 1, impact: 1 }), risk({ likelihood: 3, impact: 3 }), risk({ likelihood: 4, impact: 4 })]);
  assert.deepEqual(c, { low: 1, medium: 1, high: 1, critical: 1 });
});

test("filterRisks by status", () => {
  const list = [risk({ status: "open" }), risk({ status: "closed" }), risk({ status: "open" })];
  assert.equal(R.filterRisks(list, "open").length, 2);
  assert.equal(R.filterRisks(list, "closed").length, 1);
  assert.equal(R.filterRisks(list, "all").length, 3);
  assert.equal(R.filterRisks(null, "all").length, 0);
});

// Ranking

test("ranked sorts by score, then impact, then due date, then order", () => {
  const list = [
    risk({ title: "low", likelihood: 1, impact: 1 }),
    risk({ title: "l4i3", likelihood: 4, impact: 3 }),
    risk({ title: "l3i4", likelihood: 3, impact: 4 }),
    risk({ title: "top", likelihood: 5, impact: 5 }),
    risk({ title: "l3i4-early", likelihood: 3, impact: 4, due: "2026-01-01" }),
  ];
  assert.deepEqual(R.ranked(list).map((x) => x.risk.title), ["top", "l3i4-early", "l3i4", "l4i3", "low"]);
});

test("ranked keeps the original index and the band", () => {
  const out = R.ranked([risk({ likelihood: 1, impact: 1 }), risk({ likelihood: 5, impact: 4 })]);
  assert.equal(out[0].index, 1);
  assert.equal(out[0].band.id, "critical");
  assert.equal(out[0].score, 20);
});

test("a missing due date sorts after a set one", () => {
  const out = R.ranked([risk({ title: "none", due: "" }), risk({ title: "set", due: "2030-01-01" })]);
  assert.equal(out[0].risk.title, "set");
});

// Checks

const TODAY = "2026-12-10";

test("a clean register has no problems", () => {
  const res = R.check(reg(risk({ likelihood: 5, impact: 5 })), TODAY);
  assert.deepEqual(res.issues, []);
  assert.equal(R.summaryLine(res), "1 risk, no problems found");
});

test("a high risk without an owner is a problem", () => {
  const res = R.check(reg(risk({ likelihood: 4, impact: 4, owner: "" })), TODAY);
  assert.deepEqual(kinds(res), ["no-owner-action"]);
  assert.equal(res.issues[0].level, "error");
  assert.match(res.issues[0].title, /is high but has no owner$/);
});

test("a critical risk without owner and action names both", () => {
  const res = R.check(reg(risk({ likelihood: 5, impact: 4, owner: "", action: "", due: "" })), TODAY);
  const x = res.issues.find((i) => i.kind === "no-owner-action");
  assert.match(x.title, /critical/);
  assert.match(x.text, /an owner and an action/);
});

test("a medium risk without an owner is fine", () => {
  const res = R.check(reg(risk({ likelihood: 3, impact: 3, owner: "" })), TODAY);
  assert.deepEqual(kinds(res), []);
});

test("an accepted high risk is a warning", () => {
  const res = R.check(reg(risk({ likelihood: 2, impact: 5, response: "accept" })), TODAY);
  assert.deepEqual(kinds(res), ["accepted-high"]);
  assert.equal(res.issues[0].level, "warning");
});

test("an accepted medium risk is fine", () => {
  assert.deepEqual(kinds(R.check(reg(risk({ likelihood: 3, impact: 3, response: "accept" })), TODAY)), []);
});

test("an overdue action is a warning with the days", () => {
  const res = R.check(reg(risk({ due: "2026-12-01" })), TODAY);
  assert.deepEqual(kinds(res), ["overdue"]);
  assert.match(res.issues[0].text, /1 December 2026, 9 days ago/);
});

test("due today is not overdue", () => {
  assert.deepEqual(kinds(R.check(reg(risk({ due: TODAY })), TODAY)), []);
});

test("no today means no overdue check", () => {
  assert.deepEqual(kinds(R.check(reg(risk({ due: "2000-01-01" })), "")), []);
});

test("closed risks are not checked except for a title", () => {
  const res = R.check(reg(risk({ title: "", likelihood: 5, impact: 5, owner: "", action: "", response: "accept", due: "2000-01-01", status: "closed" })), TODAY);
  assert.deepEqual(kinds(res), ["no-title"]);
});

test("info notes: no title, no due date, no response", () => {
  const res = R.check(reg(risk({ title: "", due: "", response: "" })), TODAY);
  assert.deepEqual(kinds(res).sort(), ["no-due", "no-response", "no-title"]);
  assert.ok(res.issues.every((x) => x.level === "info"));
});

test("issues are sorted problems first and kept per risk", () => {
  const res = R.check(reg(risk({ due: "2020-01-01" }), risk({ likelihood: 5, impact: 5, owner: "" })), TODAY);
  assert.equal(res.issues[0].kind, "no-owner-action");
  assert.equal(res.issues[0].index, 1);
  assert.equal(res.byRisk[0][0].kind, "overdue");
});

test("summary line wording", () => {
  assert.equal(R.summaryLine({ counted: 0, issues: [] }), "No risks yet");
  const res = R.check(reg(risk({ likelihood: 5, impact: 5, owner: "", due: "2020-01-01" })), TODAY);
  assert.equal(R.summaryLine(res), "1 problem and 1 warning to look at");
});

// Exports

test("CSV has a header and ranked rows", () => {
  const csv = R.toCSV(reg(risk({ title: "small", likelihood: 1, impact: 1 }), risk({ title: "big", likelihood: 5, impact: 5 })));
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], R.COLUMNS.join(","));
  assert.match(lines[1], /^1,big,/);
  assert.match(lines[1], /,25,Critical,/);
  assert.ok(csv.endsWith("\r\n"));
});

test("CSV quotes commas and guards formulas", () => {
  const csv = R.toCSV(reg(risk({ title: "=SUM(A1)", cause: 'a, "b"' })));
  assert.match(csv, /'=SUM\(A1\)/);
  assert.match(csv, /"a, ""b"""/);
  assert.equal(R.csvCell("-5"), "'-5");
});

test("CSV follows the status filter", () => {
  const r = reg(risk({ title: "o" }), risk({ title: "c", status: "closed" }));
  assert.equal(R.toCSV(r, "open").trim().split("\r\n").length, 2);
  assert.equal(R.toCSV(r, "all").trim().split("\r\n").length, 3);
});

test("Markdown has a title, counts, a table and the checks", () => {
  const md = R.toMarkdown(reg(risk({ title: "Big | one", likelihood: 5, impact: 5, owner: "" })), "all", TODAY);
  assert.match(md, /^# Test\n/);
  assert.match(md, /1 risk: 1 critical, 0 high, 0 medium, 0 low\./);
  assert.match(md, /Big \\\| one/);
  assert.match(md, /## Checks\n\n- Problem: /);
});

test("Markdown escapes and uses a default title", () => {
  const md = R.toMarkdown({ name: "", risks: [risk({ title: "*bold*", cause: "line one\nline two" })] }, "all", TODAY);
  assert.match(md, /^# Risk register/);
  assert.match(md, /\\\*bold\\\*/);
  assert.match(md, /line one line two/);
  assert.doesNotMatch(md, /## Checks/);
});

test("Markdown filter note and closed-only list skip open checks", () => {
  const r = reg(risk({ title: "o", likelihood: 5, impact: 5, owner: "" }), risk({ title: "c", status: "closed" }));
  const md = R.toMarkdown(r, "closed", TODAY);
  assert.match(md, /1 risk \(closed only\)/);
  assert.doesNotMatch(md, /## Checks/);
});

// Helpers

test("validDate and formatDate", () => {
  assert.equal(R.validDate("2026-12-10"), true);
  assert.equal(R.validDate("2026-13-01"), false);
  assert.equal(R.validDate(20261210), false);
  assert.equal(R.formatDate("2027-01-05"), "5 January 2027");
  assert.equal(R.formatDate("nope"), "");
});

test("todayString uses the local date", () => {
  assert.equal(R.todayString(new Date(2026, 0, 5, 23, 30)), "2026-01-05");
  assert.ok(R.validDate(R.todayString()));
});

// Samples

test("samples have unique ids and load cleanly", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.deepEqual(ids, ["system-migration", "office-move"]);
  for (const s of SAMPLES) {
    const n = R.sampleRegister(s, TODAY);
    assert.ok(n.risks.length >= 4, s.id);
    assert.ok(n.risks.every((r) => r.title), s.id);
    assert.deepEqual(R.normalize(n), n);
  }
});

test("system-migration sample finds a missing owner and an accepted high risk", () => {
  const res = R.check(R.sampleRegister(SAMPLES[0], TODAY), TODAY);
  const k = kinds(res);
  assert.ok(k.includes("no-owner-action"));
  assert.ok(k.includes("accepted-high"));
  assert.ok(k.includes("overdue"));
});

test("office-move sample finds a missing action and an action with no date", () => {
  const k = kinds(R.check(R.sampleRegister(SAMPLES[1], TODAY), TODAY));
  assert.ok(k.includes("no-owner-action"));
  assert.ok(k.includes("no-due"));
  assert.ok(k.includes("accepted-high"));
});

test("sample due dates are set from today, so the mix of overdue actions never goes stale", () => {
  const reg = R.sampleRegister(SAMPLES[0], TODAY);
  assert.deepEqual(reg.risks.map((r) => r.due), ["2026-11-15", "2027-01-20", "2027-01-10", "2027-02-01", "2026-12-01", "2026-10-01"]);
  for (const today of [TODAY, "2027-03-05", "2030-07-01"]) {
    const overdue = (s) => R.check(R.sampleRegister(s, today), today).issues.filter((x) => x.kind === "overdue").length;
    assert.equal(overdue(SAMPLES[0]), 2, today);
    assert.equal(overdue(SAMPLES[1]), 0, today);
    const upcoming = R.sampleRegister(SAMPLES[0], today).risks.filter((r) => r.status === "open" && r.due >= today);
    assert.equal(upcoming.length, 3, today);
  }
  assert.ok(SAMPLES.every((s) => s.register.risks.every((r) => !("due" in r) || r.due === "")));
});

test("sampleRegister without a date uses today, and addDays counts calendar days", () => {
  assert.ok(R.validDate(R.sampleRegister(SAMPLES[0]).risks[0].due));
  assert.equal(R.addDays("2026-12-10", -25), "2026-11-15");
  assert.equal(R.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(R.addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(R.addDays("nope", 1), "");
});

test("fixField picks the field that fixes each check", () => {
  const field = (o) => {
    const r = R.normalizeRisk({ title: "A risk", ...o });
    return R.check({ risks: [r] }, TODAY).issues.map((x) => [x.kind, R.fixField(x, r)]);
  };
  assert.deepEqual(field({ likelihood: 5, impact: 5, owner: "", action: "Do it", response: "reduce", due: "2027-01-01" }), [["no-owner-action", "owner"]]);
  assert.deepEqual(field({ likelihood: 5, impact: 5, owner: "Sam", action: "", response: "reduce" }), [["no-owner-action", "action"]]);
  assert.deepEqual(field({ owner: "Sam", action: "Do it", response: "reduce", due: "2026-01-01" }), [["overdue", "due"]]);
  assert.deepEqual(field({ owner: "Sam", action: "Do it", response: "reduce", due: "" }), [["no-due", "due"]]);
  assert.deepEqual(field({ likelihood: 5, impact: 5, owner: "Sam", action: "Do it", response: "accept", due: "2027-01-01" }), [["accepted-high", "response"]]);
  assert.deepEqual(field({ owner: "Sam", response: "" }), [["no-response", "response"]]);
  assert.equal(R.fixField({ kind: "no-title" }, {}), "title");
  assert.equal(R.fixField(null), "title");
  assert.equal(R.FIELD_NAME.due, "the due date");
});

test("includeNote says which risks the export includes", () => {
  const r = reg(risk({ title: "o" }), risk({ title: "c", status: "closed" }), risk({ title: "c2", status: "closed" }));
  assert.equal(R.includeNote(r, "all"), "The export includes every risk: 1 open risk and 2 closed risks.");
  assert.equal(R.includeNote(r, "open"), "The export includes the open risks only: 1 risk, leaving out 2 closed risks.");
  assert.equal(R.includeNote(r, "closed"), "The export includes the closed risks only: 2 risks, leaving out 1 open risk.");
  assert.equal(R.includeNote(reg(risk({})), "open"), "The export includes the open risks only: 1 risk.");
});

test("the CSV download has a byte order mark and every risk by default; the box doesn't", () => {
  const r = reg(risk({ title: "Café" }), risk({ title: "c", status: "closed" }));
  const f = R.exportFile(r, "csv", "all", TODAY);
  assert.equal(f.text, `\uFEFF${R.toCSV(r, "all")}`);
  assert.equal(f.type, "text/csv;charset=utf-8");
  assert.equal(f.name, "test.csv");
  assert.equal(f.text.trim().split("\r\n").length, 3);
  assert.equal(R.toCSV(r, "all").charCodeAt(0), "R".charCodeAt(0));
  const md = R.exportFile({ name: "", risks: [risk({})] }, "md", "all", TODAY);
  assert.equal(md.name, "risk-register.md");
  assert.equal(md.type, "text/markdown;charset=utf-8");
  assert.match(md.text, /^# Risk register/);
});

test("Copy formatted HTML: a bordered table with a header row, band colours and escaped text", () => {
  const html = R.toHTMLTable({ name: "R&D <plan>", risks: [risk({ title: '<script>alert("x")</script>', cause: "one\ntwo", likelihood: 5, impact: 5 }), risk({ title: "Small", likelihood: 1, impact: 1 })] }, "all");
  assert.match(html, /^<h2>R&amp;D &lt;plan&gt;<\/h2>\n<p>2 risks: 1 critical, 0 high, 0 medium, 1 low\.<\/p>\n<table style="border-collapse:collapse">/);
  assert.doesNotMatch(html, /<script>/);
  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));
  assert.equal((html.match(/<th /g) || []).length, R.COLUMNS.length);
  assert.equal((html.match(/<tr>/g) || []).length, 3);
  assert.equal((html.match(/<td /g) || []).length, R.COLUMNS.length * 2);
  assert.match(html, /<th style="[^"]*border:1px solid #999[^"]*background:#eef2f7">Rank<\/th>/);
  assert.match(html, /background:#FCEDEB;color:#9B2C24">25<\/td>/);
  assert.match(html, /background:#EAF5EE;color:#1F6E43">Low<\/td>/);
  assert.ok(html.includes("one<br>two"));
  assert.match(R.toHTMLTable({ name: "", risks: [] }, "open"), /<h2>Risk register<\/h2>\n<p>0 risks \(open only\)/);
});

test("Copy formatted text: tab-separated rows for Excel, one line per risk, formulas guarded", () => {
  const tsv = R.toTSV(reg(risk({ title: "=SUM(A1)", cause: "a\tb\nc", likelihood: 5, impact: 5 }), risk({ title: "c", status: "closed" })), "open");
  const lines = tsv.trim().split("\r\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[0], R.COLUMNS.join("\t"));
  const cells = lines[1].split("\t");
  assert.equal(cells.length, R.COLUMNS.length);
  assert.equal(cells[1], "'=SUM(A1)");
  assert.equal(cells[2], "a b c");
  assert.ok(!tsv.startsWith("\uFEFF"));
});
