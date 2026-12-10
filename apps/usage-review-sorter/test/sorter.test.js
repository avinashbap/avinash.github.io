// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/sorter.js");
const { DEFAULT_RULES } = require("../src/rules.js");

const HEADER = S.HEADERS.join("\t");
const row = (fields) => Object.assign(S.blankRow(), fields);
const tsv = (...lines) => lines.map((l) => (Array.isArray(l) ? l.join("\t") : l)).join("\n");

// A well-answered item that should be kept as it is.
const KEEP = { item: "Order entry", type: "Screen", who: "Customer service", often: "Daily", decision: "Enter phone orders", impact: "We couldn't take orders", evidence: "Several sources" };

// ---------------------------------------------------------------------------
// Reading rows

test("reads tab-separated rows with the template's header", () => {
  const { rows, format, issues } = S.parseInventory(tsv(HEADER, ["Order entry", "Screen", "Customer service", "Daily", "Enter orders", "Orders stop", "Interview", "Migrate", "Ops lead", "A note"]));
  assert.equal(rows.length, 1);
  assert.equal(format.hasHeader, true);
  assert.equal(format.delimiter, "\t");
  assert.deepEqual(issues, []);
  const r = rows[0];
  assert.equal(r.item, "Order entry");
  assert.equal(r.who, "Customer service");
  assert.equal(r.impact, "Orders stop");
  assert.equal(r.group, "Migrate");
  assert.equal(r.confirmedBy, "Ops lead");
  assert.equal(r.notes, "A note");
});

test("reads rows without a header in the template's order and says so", () => {
  const { rows, format, issues } = S.parseInventory(tsv(["Fax screen", "Screen", "Nobody", "Never", "", "Nothing", "", "", "", ""]));
  assert.equal(format.hasHeader, false);
  assert.equal(rows[0].often, "Never");
  assert.equal(rows[0].impact, "Nothing");
  assert.match(issues[0].message, /no header row/);
});

test("matches headers by name, in any order, with other common names", () => {
  const text = tsv(["Notes", "Frequency", "Name", "Used by", "Uses in the last 90 days", "Users"], ["n", "Weekly", "Pick list", "Pickers", "1,250", "6"]);
  const { rows, format } = S.parseInventory(text);
  assert.equal(rows[0].item, "Pick list");
  assert.equal(rows[0].often, "Weekly");
  assert.equal(rows[0].who, "Pickers");
  assert.equal(rows[0].notes, "n");
  assert.equal(rows[0].uses90, "1,250");
  assert.equal(rows[0].users, "6");
  assert.deepEqual(format.optional, { uses90: true, users: true });
});

test("keeps extra columns and missing optional columns are fine", () => {
  const { rows, format } = S.parseInventory(tsv(["Item", "Owner team", "How often", "Screen ID"], ["Returns", "Finance", "Monthly", "RT-01"]));
  assert.deepEqual(format.extraHeaders, ["Owner team", "Screen ID"]);
  assert.deepEqual(rows[0].extra, ["Finance", "RT-01"]);
  assert.equal(rows[0].type, "");
  assert.equal(rows[0].uses90, "");
});

test("reads CSV with quotes, commas and line breaks inside cells", () => {
  const csv = 'Item,Type,Notes\r\n"Search, advanced",Screen,"Line one\r\nline two with ""quotes"""\r\nPlain,Report,\r\n';
  const { rows, format } = S.parseInventory(csv);
  assert.equal(format.delimiter, ",");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].item, "Search, advanced");
  assert.equal(rows[0].notes, 'Line one\r\nline two with "quotes"');
  assert.equal(rows[1].type, "Report");
});

test("reads semicolon CSV, a byte order mark and Excel's quoted multi-line cells", () => {
  const semi = S.parseInventory(String.fromCharCode(0xfeff) + "Item;Type;How often\nOrders;Screen;Daily\n");
  assert.equal(semi.format.delimiter, ";");
  assert.equal(semi.rows[0].item, "Orders");
  const excel = S.parseInventory(tsv(HEADER, 'Returns\tScreen\t"Clerk\nand supervisor"\tWeekly'));
  assert.equal(excel.rows[0].who, "Clerk\nand supervisor");
  assert.equal(excel.rows[0].often, "Weekly");
});

test("a plain list of names, one per line, becomes items", () => {
  const { rows } = S.parseInventory("Order entry\nReturns screen\n\nPick list\n");
  assert.deepEqual(rows.map((r) => r.item), ["Order entry", "Returns screen", "Pick list"]);
});

test("skips empty rows, like the blank rows below a filled-in sheet", () => {
  const { rows, issues } = S.parseInventory(tsv(HEADER, ["A", "Screen"], "\t\t\t\t\t\t\t\t\t", ["B", "Report"], "\t\t\t"));
  assert.equal(rows.length, 2);
  assert.ok(issues.some((i) => /Skipped 2 empty rows/.test(i.message)));
});

test("an unclosed quote doesn't swallow the rest of the rows", () => {
  const { rows, issues } = S.parseInventory('Item\tNotes\n"Odd item\tstarts with a quote\nNext item\tfine\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[1].item, "Next item");
  assert.equal(issues[0].level, "warning");
});

test("a header without an Item column borrows the first unknown column", () => {
  const { rows, issues, format } = S.parseInventory(tsv(["Screen name", "Type", "How often"], ["Orders", "Screen", "Daily"]));
  assert.equal(rows[0].item, "Orders");
  assert.deepEqual(format.extraHeaders, []);
  assert.match(issues[0].message, /“Screen name” is used as the item name/);
});

test("a header with no Item column and nothing to borrow is an error", () => {
  const { issues } = S.parseInventory(tsv(["Type", "How often"], ["Screen", "Daily"]));
  assert.equal(issues[0].level, "error");
});

test("an Excel workbook or other binary file gets a clear message", () => {
  const { rows, issues } = S.parseInventory("PK" + String.fromCharCode(3, 4) + "binary stuff");
  assert.equal(rows.length, 0);
  assert.match(issues[0].message, /Excel workbook/);
});

test("empty and whitespace input give no rows and no issues", () => {
  for (const input of ["", "   \n\n", null, undefined]) {
    const { rows, issues } = S.parseInventory(input);
    assert.equal(rows.length, 0);
    assert.deepEqual(issues, []);
  }
});

test("the template's example row is spotted, reported and left out of the sorting", () => {
  const text = tsv(["Weekly late-orders report", "Report", "Logistics planners", "Weekly", "Which orders to expedite", "Planners would rebuild it", "Usage logs", "Redesign", "Logistics lead", "Example row: replace with your own"], ["Real item", "Screen"]);
  const { rows, issues } = S.parseInventory(text);
  assert.equal(rows.length, 2);
  assert.ok(issues.some((i) => /example row/.test(i.message)));
  const analyses = S.analyze(rows);
  assert.equal(analyses[0].excluded, "example");
  assert.equal(S.summarize(analyses).listed, 1);
});

test("very long input is capped", () => {
  const lines = [HEADER];
  for (let i = 0; i < 2100; i++) lines.push(`Item ${i}\tScreen`);
  const { rows, issues } = S.parseInventory(lines.join("\n"));
  assert.equal(rows.length, 2000);
  assert.ok(issues.some((i) => /first 2,000 rows/.test(i.message)));
});

test("an apostrophe added by this tool's formula guard is removed on the way back in", () => {
  const { rows } = S.parseInventory(tsv(HEADER, ["'=Totals screen", "Screen", "", "", "", "", "", "", "", "'- see notes"]));
  assert.equal(rows[0].item, "=Totals screen");
  assert.equal(rows[0].notes, "- see notes");
});

// ---------------------------------------------------------------------------
// Lists and numbers

test("list values are read whatever the case, and other words map to them", () => {
  assert.equal(S.normalize("type", "report").value, "Report");
  assert.equal(S.normalize("type", "Batch job").value, "Scheduled job");
  assert.equal(S.normalize("type", "Interface").value, "Integration");
  assert.equal(S.normalize("often", "every day").value, "Daily");
  assert.equal(S.normalize("often", "Month-end").value, "Monthly");
  assert.equal(S.normalize("often", "annually").value, "Yearly");
  assert.equal(S.normalize("often", "not sure").value, "Unknown");
  assert.equal(S.normalize("evidence", "walkthrough").value, "Walk-through");
  assert.equal(S.normalize("evidence", "Walk-through").value, "Walk-through");
  assert.equal(S.normalize("group", "RETIRE").value, "Retire");
  assert.equal(S.normalize("group", "keep").value, "Migrate");
  assert.equal(S.normalize("group", "Not decided.").value, "Not decided");
});

test("list words inside longer answers are found, and two sources make Several sources", () => {
  assert.equal(S.normalize("often", "Monthly, at month end").value, "Monthly");
  assert.equal(S.normalize("often", "Daily or weekly").value, "Daily");
  assert.equal(S.normalize("type", "Report (PDF)").value, "Report");
  assert.equal(S.normalize("evidence", "Logs and interviews").value, "Several sources");
  assert.equal(S.normalize("evidence", "Interview with the clerk").value, "Interview");
});

test("unknown list values keep the raw text, and groups are never guessed", () => {
  assert.deepEqual(S.normalize("type", "Gizmo"), { value: null, raw: "Gizmo" });
  assert.deepEqual(S.normalize("often", ""), { value: null, raw: "" });
  assert.equal(S.normalize("group", "Migrate?").value, null);
  assert.equal(S.normalize("group", "Migrate or retire").value, null);
});

test("counts accept thousands separators and rough numbers", () => {
  assert.equal(S.parseCount("1,250"), 1250);
  assert.equal(S.parseCount("1 250"), 1250);
  assert.equal(S.parseCount("about 40"), 40);
  assert.equal(S.parseCount("40+"), 40);
  assert.equal(S.parseCount("~7"), 7);
  assert.equal(S.parseCount("0"), 0);
  assert.equal(S.parseCount(""), null);
  assert.ok(Number.isNaN(S.parseCount("lots")));
  assert.ok(Number.isNaN(S.parseCount("12 or 13")));
});

// ---------------------------------------------------------------------------
// Phrases

test("phrases match whole words with common endings, and hyphens count as spaces", () => {
  const found = (text, phrases, negations) => S.findPhrases(text, phrases, negations).map((f) => f.phrase);
  assert.deepEqual(found("The clerk re-keyed it", ["re-key"]), ["re-key"]);
  assert.deepEqual(found("The clerk re keys it", ["re-key"]), ["re-key"]);
  assert.deepEqual(found("Done manually", ["manual"]), ["manual"]);
  assert.deepEqual(found("Nonetheless fine", ["none"]), []);
  assert.deepEqual(found("Later today", ["late"]), []);
  assert.deepEqual(found("SLOW!", ["slow"]), ["slow"]);
});

test("a * in a phrase stands for up to three words", () => {
  const found = (text) => S.findPhrases(text, ["copy * into excel"]).length;
  assert.equal(found("copy the weekly list into Excel"), 1);
  assert.equal(found("copy into Excel"), 1);
  assert.equal(found("copy one two three four into Excel"), 0);
});

test("overlapping phrases count once, longest first", () => {
  const hits = S.findPhrases("People keep their own spreadsheet", ["keep their own", "own spreadsheet"]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].phrase, "keep their own");
  assert.equal(S.findPhrases("done manually", ["manual", "manually"]).length, 1);
});

test("negations in the same clause cancel a phrase", () => {
  const neg = DEFAULT_RULES.phrases.negations;
  assert.equal(S.findPhrases("No complaints so far", ["complaint"], neg).length, 0);
  assert.equal(S.findPhrases("It's not slow", ["slow"], neg).length, 0);
  assert.equal(S.findPhrases("Not great, slow to load", ["slow"], neg).length, 1);
  assert.equal(S.findPhrases("Slow but not manual", ["slow"], neg).length, 1);
  assert.equal(S.findPhrases("not slow at first, then slow", ["slow"], neg).length, 1);
});

test("phrases with regular-expression characters are matched literally", () => {
  assert.equal(S.findPhrases("Answer: n/a", ["n/a"]).length, 1);
  assert.equal(S.findPhrases("cost (approx.) high", ["(approx.)"]).length, 1);
  assert.equal(S.findPhrases("axb", ["a.b"]).length, 0);
  assert.doesNotThrow(() => S.findPhrases("anything", ["[", "(", "+", "a.b"]));
});

test("curly quotes in answers match straight quotes in phrases", () => {
  assert.equal(S.findPhrases("Orders wouldn’t ship", ["wouldn't ship"]).length, 1);
});

// ---------------------------------------------------------------------------
// Suggestions

test("Retire: used Never and nothing would happen", () => {
  const a = S.assess(row({ item: "Fax screen", who: "Nobody", often: "Never", decision: "Entered fax orders", impact: "Nothing would happen", evidence: "Several sources" }));
  assert.equal(a.group, "Retire");
  assert.equal(a.confidence, "High");
  assert.match(a.sentence, /^Suggested Retire: used Never; nobody is named as a user; if it disappeared: “Nothing would happen”/);
  assert.deepEqual(a.missing, []);
});

test("Retire from usage numbers: no uses and no users", () => {
  const a = S.assess(row({ item: "Old report", who: "Sales", often: "Rarely", decision: "Old discounts", impact: "No one would notice", uses90: "0", users: "0" }));
  assert.equal(a.group, "Retire");
  assert.ok(a.reasons.some((r) => r.signal === "usesNone"));
  assert.ok(a.reasons.some((r) => r.signal === "usersNone"));
});

test("Automate: repeated manual work", () => {
  const a = S.assess(row({ ...KEEP, notes: "Clerk re-keys each order by hand into the warehouse system" }));
  assert.equal(a.group, "Automate");
  assert.match(a.because, /^People do it by hand \(“re-key”, “by hand”\), and it repeats: daily\./);
  assert.match(a.because, /The need is real: /);
});

test("Redesign: manual work that doesn't repeat", () => {
  const a = S.assess(row({ ...KEEP, often: "Yearly", notes: "Finance fixes the totals manually" }));
  assert.equal(a.group, "Redesign");
  assert.match(a.because, /doesn't clearly repeat/);
});

test("manual work repeats when the logs or the words say so", () => {
  const byLogs = S.assess(row({ ...KEEP, often: "", uses90: "30", notes: "Copied into Excel by hand" }));
  assert.equal(byLogs.group, "Automate");
  const byWords = S.assess(row({ ...KEEP, often: "Rarely", notes: "Each invoice is checked by hand" }));
  assert.equal(byWords.group, "Automate");
});

test("Redesign: complaints and workarounds", () => {
  for (const notes of ["Slow and confusing", "Users rebuild it in Excel every week", "There's a workaround for partial returns"]) {
    const a = S.assess(row({ ...KEEP, notes }));
    assert.equal(a.group, "Redesign", notes);
    assert.match(a.because, /^Complaints or workarounds/);
  }
});

test("a close call between Automate and Redesign names the other one", () => {
  const a = S.assess(row({ ...KEEP, notes: "Slow, so the clerk re-keys orders by hand" }));
  assert.ok(["Automate", "Redesign"].includes(a.group));
  assert.ok(a.alternative);
  assert.match(a.because, /It could also be/);
});

test("Migrate: used often, a clear task, a real effect and no complaints", () => {
  const a = S.assess(row(KEEP));
  assert.equal(a.group, "Migrate");
  assert.equal(a.confidence, "High");
  assert.match(a.because, /No complaints or manual work mentioned/);
});

test("'no complaints' is not a complaint", () => {
  const a = S.assess(row({ ...KEEP, notes: "No complaints, works fine" }));
  assert.equal(a.group, "Migrate");
});

test("thin answers give Not decided with the missing questions listed", () => {
  const a = S.assess(row({ item: "Headcount report", type: "Report", who: "HR" }));
  assert.equal(a.group, "Not decided");
  assert.equal(a.confidence, null);
  assert.equal(a.answered, 1);
  assert.deepEqual(a.missing, ["how often", "what decision or task it supports", "what would happen if it disappeared"]);
  assert.match(a.sentence, /^Not decided: only 1 of the 4 questions is answered\. Missing: how often, what decision or task it supports, and what would happen if it disappeared\./);
});

test("no answers at all says none is answered", () => {
  const a = S.assess(row({ item: "Region codes" }));
  assert.match(a.because, /^None of the 4 questions is answered yet/);
  assert.equal(a.lean, null);
});

test("Not decided says which way it leans", () => {
  const a = S.assess(row({ item: "Old form", who: "Not sure", often: "Rarely" }));
  assert.equal(a.group, "Not decided");
  assert.equal(a.lean, "Retire");
  assert.match(a.because, /Leaning Retire: used Rarely/);
});

test("'not sure', 'unknown' and dashes are not answers", () => {
  const a = S.assess(row({ item: "X", who: "Unknown", often: "Unknown", decision: "-", impact: "Not sure yet" }));
  assert.equal(a.answered, 0);
});

test("answers that point both ways are left for discussion", () => {
  const a = S.assess(row({ item: "Dashboard", who: "Managers", often: "Daily", decision: "Morning check", impact: "Nothing would happen" }));
  assert.equal(a.group, "Not decided");
  assert.match(a.because, /point both ways/);
});

test("Migrate needs a described task and a known frequency", () => {
  const noTask = S.assess(row({ item: "Alerts", who: "Team managers", often: "Daily" }));
  assert.equal(noTask.group, "Not decided");
  assert.equal(noTask.lean, "Migrate");
  const noFreq = S.assess(row({ item: "Alerts", who: "Team managers", decision: "Follow up on sick leave", impact: "Managers would miss absences" }));
  assert.equal(noFreq.group, "Not decided");
});

test("manual work without a proven need is not enough", () => {
  const a = S.assess(row({ item: "Sheet", type: "Report", often: "Unknown", decision: "Unknown", notes: "Typed in by hand", who: "Not sure", impact: "Not sure" }));
  assert.equal(a.group, "Not decided");
});

test("quarterly and yearly work isn't retired for having no uses in 90 days", () => {
  const a = S.assess(row({ item: "Audit report", who: "Finance", often: "Yearly", decision: "Year-end audit", impact: "Auditors would ask for it", evidence: "Several sources", uses90: "0" }));
  assert.equal(a.group, "Migrate");
  assert.ok(a.reasons.some((r) => r.signal === "usesNoneCycle"));
  assert.ok(a.flags.some((f) => f.kind === "check" && /full business cycle/.test(f.text)));
});

test("still-missing answers are noted on a decided suggestion", () => {
  const a = S.assess(row({ item: "Leave", who: "All employees", often: "Weekly", decision: "Ask for time off", evidence: "Several sources" }));
  assert.equal(a.group, "Migrate");
  assert.match(a.because, /Still missing: what would happen if it disappeared\./);
  assert.equal(a.confidence, "Medium", "three of the four questions are answered");
});

test("vague answers are flagged and don't count as named users or a purpose", () => {
  const a = S.assess(row({ item: "Report", who: "The business", often: "Weekly", decision: "Reporting", impact: "Someone would ask" }));
  assert.ok(!a.reasons.some((r) => r.signal === "namedUsers"));
  assert.ok(!a.reasons.some((r) => r.signal === "clearPurpose"));
  assert.ok(a.flags.some((f) => /is vague/.test(f.text)));
  assert.ok(a.flags.some((f) => /doesn't say which decision/.test(f.text)));
});

// ---------------------------------------------------------------------------
// Evidence

test("weak evidence is flagged and lowers the confidence", () => {
  const several = S.assess(row(KEEP));
  const single = S.assess(row({ ...KEEP, evidence: "Interview" }));
  assert.equal(several.confidence, "High");
  assert.equal(single.confidence, "Medium");
  assert.match(single.flags[0].text, /Only one source \(Interview\) for an item that matters\. Combine usage logs, interviews and walk-throughs/);
});

test("a single source on an item to retire is flagged even if it's rarely used", () => {
  const a = S.assess(row({ item: "Fax", who: "Nobody", often: "Never", decision: "Fax orders", impact: "Nothing", evidence: "Usage logs" }));
  assert.equal(a.group, "Retire");
  assert.match(a.flags[0].text, /an item you might retire/);
});

test("Unknown frequency, no evidence and documentation alone are weak", () => {
  assert.ok(S.assess(row({ ...KEEP, often: "Unknown" })).flags.some((f) => /How often is Unknown/.test(f.text)));
  assert.ok(S.assess(row({ ...KEEP, evidence: "" })).flags.some((f) => /No evidence source/.test(f.text)));
  assert.ok(S.assess(row({ ...KEEP, evidence: "Documentation" })).flags.some((f) => /Documentation is the only source/.test(f.text)));
  assert.deepEqual(S.assess(row({ item: "Blank" })).flags, []);
});

test("logs that contradict the answer are flagged", () => {
  const a = S.assess(row({ ...KEEP, uses90: "2" }));
  assert.ok(a.flags.some((f) => /says Daily, but the logs show 2 uses/.test(f.text)));
  const b = S.assess(row({ ...KEEP, often: "Never", uses90: "50" }));
  assert.ok(b.flags.some((f) => /says Never, but the logs show 50 uses/.test(f.text)));
});

test("values outside the template's lists and bad numbers are flagged", () => {
  const a = S.assess(row({ ...KEEP, type: "Gizmo", often: "Every second Tuesday", evidence: "Hunch", uses90: "lots", users: "few", group: "Keep?" }));
  const texts = a.flags.map((f) => f.text).join("\n");
  assert.match(texts, /Type “Gizmo” isn't one of the template's types/);
  assert.match(texts, /How often “Every second Tuesday”/);
  assert.match(texts, /Evidence “Hunch”/);
  assert.match(texts, /“lots” isn't a number/);
  assert.match(texts, /Users “few” isn't a number/);
  assert.match(texts, /Group “Keep\?” isn't one of the template's groups/);
});

// ---------------------------------------------------------------------------
// The user's own choice

test("a group the user filled in is never overwritten", () => {
  const [a] = S.analyze([row({ ...KEEP, group: "Retire" })]);
  assert.equal(a.final.group, "Retire");
  assert.equal(a.final.source, "yours");
  assert.equal(a.suggestion.group, "Migrate");
  assert.equal(a.disagreement.group, "Migrate");
  const [exported] = S.inventoryTable([a]);
  assert.equal(exported[7], "Retire");
});

test("no disagreement when the rules agree or have no view", () => {
  const [agree] = S.analyze([row({ ...KEEP, group: "migrate" })]);
  assert.equal(agree.disagreement, null);
  assert.equal(agree.final.group, "Migrate");
  const [thin] = S.analyze([row({ item: "Thin", group: "Retire" })]);
  assert.equal(thin.disagreement, null);
});

test("a group outside the template's list is kept as typed and shown as not decided", () => {
  const [a] = S.analyze([row({ ...KEEP, group: "Migrate?" })]);
  assert.equal(a.final.group, null);
  assert.equal(a.final.label, "Migrate?");
  assert.equal(S.inventoryTable([a])[0][7], "Migrate?");
  const summary = S.summarize([a]);
  assert.equal(summary.noGroup, 1);
  assert.equal(summary.byGroup.reduce((n, g) => n + g.share, 0), 0);
});

test("duplicates and rows without a name are flagged or left out", () => {
  const rows = [row({ item: "Pick list" }), row({ item: "pick list " }), row({ type: "Screen", who: "Someone" }), row({})];
  const analyses = S.analyze(rows);
  assert.ok(analyses[1].flags.some((f) => /Also listed as item 1/.test(f.text)));
  assert.ok(analyses[0].flags.some((f) => /Listed more than once/.test(f.text)));
  assert.equal(analyses[2].excluded, "no item");
  assert.equal(analyses[3].excluded, "empty");
  assert.equal(S.summarize(analyses).listed, 2);
  assert.equal(S.summarize(analyses).unnamed, 1);
});

// ---------------------------------------------------------------------------
// Editable rules

test("editing a phrase list changes the suggestion", () => {
  const rules = S.cloneRules();
  const r = row({ ...KEEP, notes: "Planners grumble about it" });
  assert.equal(S.assess(r, rules).group, "Migrate");
  rules.phrases.complaint = rules.phrases.complaint.concat(["grumble"]);
  assert.equal(S.assess(r, rules).group, "Redesign");
  assert.equal(S.assess(r).group, "Migrate", "the defaults are untouched");
});

test("setting a signal's points to 0 switches it off", () => {
  const rules = S.cloneRules();
  const r = row({ item: "Fax", who: "Nobody", often: "Never", decision: "Fax orders", impact: "Nothing" });
  assert.equal(S.assess(r, rules).group, "Retire");
  rules.points.oftenNever = 0;
  rules.points.nobodyUses = 0;
  rules.points.nothingHappens = 0;
  const a = S.assess(r, rules);
  assert.notEqual(a.group, "Retire");
  assert.ok(!a.reasons.some((x) => x.signal === "oftenNever"));
});

test("an empty phrase list or bad points don't break anything", () => {
  const rules = S.cloneRules();
  for (const key of Object.keys(rules.phrases)) rules.phrases[key] = [];
  rules.points.oftenFrequent = "abc";
  assert.doesNotThrow(() => S.analyze([row(KEEP), row({ item: "x", notes: "by hand" })], rules));
});

// ---------------------------------------------------------------------------
// Summary

test("summary counts and shares by group and type, like the Summary sheet", () => {
  const analyses = S.analyze([
    row({ ...KEEP, group: "Migrate", confirmedBy: "Ops lead" }),
    row({ item: "Fax", type: "Screen", who: "Nobody", often: "Never", decision: "Fax", impact: "Nothing", evidence: "Several sources" }),
    row({ item: "Feed", type: "Integration" }),
    row({ item: "Mystery", type: "" }),
  ]);
  const s = S.summarize(analyses);
  assert.equal(s.listed, 4);
  const g = Object.fromEntries(s.byGroup.map((x) => [x.group, x]));
  assert.equal(g.Migrate.count, 1);
  assert.equal(g.Migrate.yours, 1);
  assert.equal(g.Retire.count, 1);
  assert.equal(g.Retire.suggested, 1);
  assert.equal(g["Not decided"].count, 2);
  assert.equal(g.Migrate.share, 0.25);
  const t = Object.fromEntries(s.byType.map((x) => [x.type, x.count]));
  assert.deepEqual(t, { Screen: 2, Report: 0, "Scheduled job": 0, Integration: 1, Other: 0 });
  assert.equal(s.noType, 1);
  assert.ok(s.byType.reduce((n, x) => n + x.share, 0) < 1, "items without a type make the shares add up to less than 100%");
  assert.equal(s.confirmed, 1);
  assert.equal(s.yours, 1);
  assert.equal(s.suggested, 3);
});

test("summary and headline of nothing", () => {
  const s = S.summarize([]);
  assert.equal(s.listed, 0);
  assert.equal(s.byGroup[0].share, 0);
  assert.equal(S.headline(s), "No items yet.");
});

test("headline in plain words, with singular and plural", () => {
  const one = S.summarize(S.analyze([row({ item: "Fax", who: "Nobody", often: "Never", decision: "Fax", impact: "Nothing" })]));
  assert.equal(S.headline(one), "Of 1 item, 1 can be retired.");
  const undecided = S.summarize(S.analyze([row({ item: "A" }), row({ item: "B" })]));
  assert.equal(S.headline(undecided), "None of the 2 items is decided yet.");
  const mixed = S.summarize(S.analyze([row(KEEP), row({ item: "B" })]));
  assert.equal(S.headline(mixed), "Of 2 items, 1 can move as it is. 1 is not decided yet.");
});

// ---------------------------------------------------------------------------
// Exports

test("Inventory rows come out in the template's column order with Group filled in", () => {
  const analyses = S.analyze([row({ ...KEEP, type: "screen", often: "every day", notes: "Old note" })]);
  const [r] = S.inventoryTable(analyses, { reasonsInNotes: false });
  assert.equal(r.length, 10);
  assert.deepEqual(r.slice(0, 8), ["Order entry", "Screen", "Customer service", "Daily", "Enter phone orders", "We couldn't take orders", "Several sources", "Migrate"]);
  assert.equal(r[9], "Old note");
  const withHeader = S.inventoryTable(analyses, { header: true });
  assert.deepEqual(withHeader[0], S.HEADERS);
  assert.equal(S.HEADERS.join("|"), "Item|Type|Who uses it|How often|Decision or task it supports|What happens if it disappears|Evidence|Group|Confirmed by|Notes");
});

test("reasons go into Notes once, however often you export", () => {
  let analyses = S.analyze([row({ ...KEEP, notes: "Old note" })]);
  const first = S.inventoryTable(analyses)[0][9];
  assert.match(first, /^Old note \| Sorter: Suggested Migrate \(high confidence\): used Daily/);
  // Paste the export back in (the group is now filled in) and export again.
  const again = S.parseInventory(S.toTsv(S.inventoryTable(analyses, { header: true }))).rows;
  analyses = S.analyze(again);
  assert.equal(analyses[0].final.source, "yours");
  assert.equal(S.inventoryTable(analyses)[0][9], "Old note", "an agreeing choice needs no note, and the old one is replaced");
  assert.equal(S.notesWithReason("a | Sorter: x | b", "Sorter: y"), "a | b | Sorter: y");
  assert.equal(S.notesWithReason("", ""), "");
});

test("a disagreement is written into Notes for the discussion", () => {
  const analyses = S.analyze([row({ item: "Fax", who: "Nobody", often: "Never", decision: "Fax", impact: "Nothing", group: "Migrate" })]);
  assert.match(S.inventoryTable(analyses)[0][9], /^Sorter: you chose Migrate; the rules suggest Retire: used Never/);
});

test("the example row goes back exactly as it came", () => {
  const ex = row({ item: "Weekly late-orders report", type: "Report", group: "Redesign", notes: "Example row: replace with your own" });
  const [out] = S.inventoryTable(S.analyze([ex]));
  assert.equal(out[7], "Redesign");
  assert.equal(out[9], "Example row: replace with your own");
});

test("TSV and CSV guard against formula injection", () => {
  for (const bad of ["=1+1", "+SUM(A1)", "-2", "@cmd", "\tlead", "\rlead"]) assert.equal(S.guardCell(bad).charAt(0), "'", bad);
  assert.equal(S.guardCell("plain"), "plain");
  assert.equal(S.guardCell(null), "");
  const tsvOut = S.toTsv([["=HYPERLINK(\"x\")", "ok"]]);
  assert.equal(tsvOut, "\"'=HYPERLINK(\"\"x\"\")\"\tok\r\n");
  const csvOut = S.toCsv([["@SUM(1)", "a,b", "line\nbreak", " pad"]]);
  assert.equal(csvOut, "'@SUM(1),\"a,b\",\"line\nbreak\",\" pad\"\r\n");
  assert.equal(S.toCsv([]), "");
});

test("TSV export pastes back in: parse(toTsv(table)) gives the same rows", () => {
  const rows = [row({ ...KEEP, notes: 'Two\nlines with "quotes" and\ttab' }), row({ item: "=Risky", type: "Report" })];
  const table = S.inventoryTable(S.analyze(rows), { header: true, reasonsInNotes: false });
  const back = S.parseInventory(S.toTsv(table)).rows;
  assert.equal(back.length, 2);
  assert.equal(back[0].notes, 'Two\nlines with "quotes" and\ttab');
  assert.equal(back[1].item, "=Risky");
  assert.equal(back[1].group, "Not decided");
});

test("CSV export has every column plus the sorter's own", () => {
  const { rows, format } = S.parseInventory(tsv(["Item", "How often", "Owner team", "Uses in last 90 days"], ["Fax", "Never", "Sales", "0"]));
  const csv = S.csvExport(S.analyze(rows), format);
  const [header, first] = S.parseInventory(csv).rows.length ? csv.split("\r\n") : [];
  assert.equal(header, "Item,Type,Who uses it,How often,Decision or task it supports,What happens if it disappears,Evidence,Group,Confirmed by,Notes,Uses in last 90 days,Owner team,Suggested group,Confidence,Why,Checks");
  assert.match(first, /^Fax,,,Never,/);
  assert.match(first, /,0,Sales,Not decided,,/);
});

test("CSV export doesn't repeat the sorter's columns after a round trip", () => {
  const { rows, format } = S.parseInventory(tsv(["Item"], ["A"]));
  const csv1 = S.csvExport(S.analyze(rows), format);
  const again = S.parseInventory(csv1);
  const csv2 = S.csvExport(S.analyze(again.rows), again.format);
  assert.equal(csv2.split("\r\n")[0], csv1.split("\r\n")[0]);
});

test("the input box text round-trips every column", () => {
  const text = tsv(["Item", "Type", "Owner team", "Users"], ["A", "Screen", "Ops", "3"], ["B", "", "Sales", ""]);
  const first = S.parseInventory(text);
  const box = S.serializeInventory(first.rows, first.format);
  assert.match(box, /^Item\tType\tWho uses it\tHow often\t/);
  const second = S.parseInventory(box);
  const strip = (rows) => rows.map(({ id, ...rest }) => rest);
  assert.deepEqual(strip(second.rows), strip(first.rows));
  assert.deepEqual(second.format.extraHeaders, ["Owner team"]);
});

test("Markdown summary for a steering meeting", () => {
  const analyses = S.analyze([
    row({ ...KEEP, item: "Order | entry *main*", group: "Migrate", confirmedBy: "Ops lead" }),
    row({ item: "Fax", type: "Screen", who: "Nobody", often: "Never", decision: "Fax", impact: "Nothing", group: "Migrate" }),
    row({ item: "Region codes", type: "Screen" }),
  ]);
  const md = S.markdownSummary(analyses);
  assert.match(md, /^# Usage review summary\n\nOf 3 items, 2 can move as they are\. 1 is not decided yet\./);
  assert.match(md, /starting point for the conversation with the business owner, who confirms each decision\. Confirmed so far: 1 of 3\./);
  assert.match(md, /\| Migrate \| 2 \| 67% \|/);
  assert.match(md, /\| Items listed \| 3 \| \|/);
  assert.match(md, /add up to less than 100%/);
  assert.match(md, /- Order \\\| entry \\\*main\\\* \(Screen\): your choice, confirmed by Ops lead/);
  assert.match(md, /- Region codes \(Screen\): no suggestion yet/);
  assert.match(md, /## To discuss/);
  assert.match(md, /- Fax: you chose Migrate; the rules suggest Retire\./);
  assert.match(md, /- Region codes: none of the 4 questions is answered yet/);
});

// ---------------------------------------------------------------------------

test("sorting makes no network requests", () => {
  const original = global.fetch;
  global.fetch = () => { throw new Error("network used"); };
  try {
    const { rows, format } = S.parseInventory(tsv(HEADER, ["A", "Screen", "Ops", "Daily", "Task", "Stops", "Interview", "", "", ""]));
    const analyses = S.analyze(rows);
    S.summarize(analyses);
    S.markdownSummary(analyses);
    S.csvExport(analyses, format);
  } finally {
    global.fetch = original;
  }
});

// ---------------------------------------------------------------------------
// The formatted meeting summary, the List's sorting and the Go to buttons

const MEETING = () => S.analyze([
  row({ ...KEEP, item: "Order <b>entry</b> & co", group: "Migrate", confirmedBy: "Ops \"lead\"" }),
  row({ item: "Fax", type: "Screen", who: "Nobody", often: "Never", decision: "Fax", impact: "Nothing", group: "Migrate" }),
  row({ item: "Region codes", type: "Screen" }),
]);

test("summaryHtml: a heading, two bordered tables with head, body and total, and one section per group", () => {
  const html = S.summaryHtml(MEETING());
  assert.match(html, /^<h2>Usage review summary<\/h2>\n<p><strong>Of 3 items, 2 can move as they are\. 1 is not decided yet\.<\/strong><\/p>/);
  assert.equal((html.match(/<table style="border-collapse:collapse">/g) || []).length, 2);
  assert.equal((html.match(/<thead><tr><th /g) || []).length, 2);
  assert.equal((html.match(/<tfoot>/g) || []).length, 2);
  assert.match(html, /<th style="[^"]*border:1px solid[^"]*">Group<\/th>/);
  assert.match(html, /<td style="[^"]*background:#E6EDF6">Migrate<\/td><td style="[^"]*text-align:right[^"]*">2<\/td>/);
  assert.match(html, /font-weight:bold">Items listed<\/td><td [^>]*>3<\/td>/);
  assert.match(html, /<h3>Migrate \(2\)<\/h3>\n<ul><li><strong>/);
  assert.match(html, /<h3>To discuss<\/h3>\n<ul><li><strong>Fax<\/strong>: you chose Migrate; the rules suggest Retire\./);
  assert.match(html, /<li><strong>Region codes<\/strong> \(Screen\): no suggestion yet<\/li>/);
  assert.doesNotMatch(html, /<script|javascript:|url\(/i);
});

test("summaryHtml escapes every name and note, so typed text can't become HTML", () => {
  const html = S.summaryHtml(MEETING());
  assert.doesNotMatch(html, /<b>entry/);
  assert.match(html, /<strong>Order &lt;b&gt;entry&lt;\/b&gt; &amp; co<\/strong> \(Screen\): your choice, confirmed by Ops &quot;lead&quot;/);
  const evil = S.analyze([row({ item: `<img src=x onerror=alert(1)>`, type: "Screen", group: "<i>Later</i>" })]);
  const out = S.summaryHtml(evil);
  assert.doesNotMatch(out, /<img|<i>/);
  assert.match(out, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.equal(S.escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
});

test("summaryText is plain text with tab-separated table rows, saying the same as the Markdown", () => {
  const analyses = MEETING();
  const text = S.summaryText(analyses);
  assert.match(text, /^Usage review summary\n\nOf 3 items, 2 can move as they are\./);
  assert.match(text, /\nGroup\tItems\tShare\nMigrate\t2\t67%\n/);
  assert.match(text, /\nItems listed\t3\t\n/);
  assert.match(text, /\nTo discuss\n- Fax: you chose Migrate; the rules suggest Retire\./);
  assert.doesNotMatch(text, /\||^#|\*\*|&amp;|&lt;/m);
  assert.ok(text.includes("- Order <b>entry</b> & co (Screen): your choice"), "names as typed, not escaped");
  const md = S.markdownSummary(analyses);
  for (const line of ["Confirmed so far: 1 of 3.", "add up to less than 100%"]) {
    assert.ok(text.includes(line) && md.includes(line), line);
  }
  // A tab or line break typed in a name can't split a table row.
  const tabbed = S.summaryText(S.analyze([row({ ...KEEP, item: "Odd\tname" })]));
  assert.match(tabbed, /- Odd name \(Screen\)/);
});

test("sortItems sorts the List by a column either way, keeps ties in sheet order and puts blanks last", () => {
  const analyses = S.analyze([
    row({ ...KEEP, item: "beta", uses90: "12" }),
    row({ ...KEEP, item: "Alpha", uses90: "" }),
    row({ item: "Gamma", type: "Report", uses90: "3" }),
    row({ ...KEEP, item: "alpha 2", type: "Job", uses90: "100", group: "Retire" }),
  ]);
  const names = (key, dir) => S.sortItems(analyses, key, dir).map((a) => a.name);
  assert.deepEqual(names("item", "asc"), ["Alpha", "alpha 2", "beta", "Gamma"]);
  assert.deepEqual(names("item", "desc"), ["Gamma", "beta", "alpha 2", "Alpha"]);
  assert.deepEqual(names("uses", "asc"), ["Gamma", "beta", "alpha 2", "Alpha"], "blank uses last");
  assert.deepEqual(names("uses", "desc"), ["alpha 2", "beta", "Gamma", "Alpha"], "blank uses still last");
  assert.deepEqual(names("type", "asc"), ["Gamma", "alpha 2", "beta", "Alpha"], "Report, Scheduled job, Screen");
  assert.deepEqual(names("group", "asc").slice(-1), ["Gamma"], "Not decided comes after the four groups");
  assert.equal(names("group", "asc").indexOf("alpha 2"), 2, "Retire after Migrate");
  assert.deepEqual(names("index", "desc"), ["alpha 2", "Gamma", "Alpha", "beta"]);
  assert.deepEqual(names("nonsense", "asc"), ["beta", "Alpha", "Gamma", "alpha 2"]);
  const conf = S.sortItems(analyses, "confidence", "desc").map((a) => a.suggestion.confidence || "");
  const rank = { High: 3, Medium: 2, Low: 1, "": 0 };
  for (let i = 1; i < conf.length; i++) assert.ok(rank[conf[i - 1]] >= rank[conf[i]] || conf[i] === "", conf.join());
  assert.notEqual(S.sortItems(analyses, "item", "asc"), analyses, "a sorted copy, not the original");
});

test("every flag names the field to fix, so its Go to button can open it", () => {
  const FIELDS = ["item", "type", "who", "often", "decision", "impact", "evidence", "group", "confirmedBy", "notes", "uses90", "users"];
  let seen = 0;
  for (const s of require("../src/samples.js").SAMPLES) {
    const { rows } = S.parseInventory(s.text);
    for (const a of S.analyze(rows)) {
      for (const f of a.flags) {
        seen++;
        assert.ok(FIELDS.includes(f.field), `${s.id}: ${a.name}: ${f.text} -> ${f.field}`);
      }
    }
  }
  assert.ok(seen > 5);
  const [vague] = S.analyze([row({ ...KEEP, who: "various people", evidence: "Documentation", often: "Unknown" })]);
  const byField = Object.fromEntries(vague.flags.map((f) => [f.field, f.kind]));
  assert.equal(byField.who, "check");
  assert.equal(byField.evidence, "weak");
  assert.equal(byField.often, "weak");
  const dupes = S.analyze([row(KEEP), row(KEEP)]);
  assert.ok(dupes.every((a) => a.flags.some((f) => f.field === "item")));
});
