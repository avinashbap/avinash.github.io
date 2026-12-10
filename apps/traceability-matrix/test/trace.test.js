// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const T = require("../src/trace.js");
const { SAMPLES } = require("../src/samples.js");

const sample = (id) => T.normalize(SAMPLES.find((s) => s.id === id).matrix);

function small() {
  return T.normalize({
    requirements: [{ id: "REQ-1", text: "One" }, { id: "REQ-2", text: "Two" }],
    items: { story: [{ id: "US-1", text: "S" }], test: [{ id: "TC-1", text: "T" }, { id: "TC-2", text: "Spare" }] },
    links: [{ req: "REQ-1", kind: "story", item: "US-1" }, { req: "REQ-1", kind: "test", item: "TC-1" }],
  });
}

// --- model -------------------------------------------------------------------

test("blankMatrix has every kind and no extras", () => {
  const m = T.blankMatrix();
  assert.deepEqual(Object.keys(m.items), T.KINDS);
  assert.deepEqual(m.extras, { design: false, release: false });
  assert.equal(m.links.length, 0);
});

test("normalize accepts junk", () => {
  for (const x of [null, undefined, 5, "x", [], { requirements: "no" }]) {
    assert.deepEqual(T.normalize(x), T.blankMatrix());
  }
});

test("normalize drops blank and repeated ids, case-insensitively", () => {
  const m = T.normalize({ requirements: [{ id: " " }, { id: "R-1", text: "a" }, { id: "r-1", text: "b" }, null, "x"] });
  assert.deepEqual(m.requirements, [{ id: "R-1", text: "a" }]);
});

test("normalize drops links to missing entries and duplicates", () => {
  const m = T.normalize({
    requirements: [{ id: "R1" }],
    items: { story: [{ id: "S1" }] },
    links: [{ req: "R1", kind: "story", item: "S1" }, { req: "r1", kind: "story", item: "s1" }, { req: "R2", kind: "story", item: "S1" }, { req: "R1", kind: "bad", item: "S1" }, null],
  });
  assert.deepEqual(m.links, [{ req: "R1", kind: "story", item: "S1" }]);
});

test("normalize trims and caps text and ids", () => {
  const m = T.normalize({ name: "  a   b ", requirements: [{ id: "x".repeat(99), text: "y".repeat(900) }] });
  assert.equal(m.name, "a b");
  assert.equal(m.requirements[0].id.length, T.MAX_ID);
  assert.equal(m.requirements[0].text.length, T.MAX_TEXT);
});

test("activeKinds follows extras", () => {
  const m = T.blankMatrix();
  assert.deepEqual(T.activeKinds(m), ["story", "test"]);
  m.extras.release = true;
  assert.deepEqual(T.activeKinds(m), ["story", "test", "release"]);
});

// --- links -------------------------------------------------------------------

test("toggleLink adds then removes, without changing the input", () => {
  const m = small();
  const on = T.toggleLink(m, "REQ-2", "test", "TC-2");
  assert.ok(T.isLinked(on, "REQ-2", "test", "TC-2"));
  assert.ok(!T.isLinked(m, "REQ-2", "test", "TC-2"));
  const off = T.toggleLink(on, "REQ-2", "test", "TC-2");
  assert.ok(!T.isLinked(off, "REQ-2", "test", "TC-2"));
});

test("setLink ignores unknown ids and does not duplicate", () => {
  const m = small();
  assert.deepEqual(T.setLink(m, "NOPE", "story", "US-1", true).links, m.links);
  assert.equal(T.setLink(m, "REQ-1", "story", "US-1", true).links.length, 2);
});

test("isLinked ignores case", () => {
  assert.ok(T.isLinked(small(), "req-1", "story", "us-1"));
});

test("linkedItems and linkedRequirements read both ways", () => {
  const m = small();
  assert.deepEqual(T.linkedItems(m, "REQ-1", "test"), ["TC-1"]);
  assert.deepEqual(T.linkedRequirements(m, "story", "US-1"), ["REQ-1"]);
  assert.deepEqual(T.linkedRequirements(m, "test", "TC-2"), []);
});

// --- editing -----------------------------------------------------------------

test("nextId goes one past the highest number", () => {
  assert.equal(T.nextId([], "REQ"), "REQ-1");
  assert.equal(T.nextId([{ id: "REQ-7" }, { id: "REQ-2" }], "REQ"), "REQ-8");
  assert.equal(T.nextId([{ id: "A" }, { id: "B" }], "US"), "US-3");
});

test("addEntry gives requirements and items fresh ids", () => {
  let m = T.addEntry(small(), "requirement", "New");
  assert.deepEqual(m.requirements[2], { id: "REQ-3", text: "New" });
  m = T.addEntry(m, "test", "");
  assert.equal(m.items.test[2].id, "TC-3");
  m = T.addEntry(m, "design", "D");
  assert.equal(m.items.design[0].id, "DES-1");
});

test("removeEntry removes a requirement and its links", () => {
  const m = T.removeEntry(small(), "requirement", "REQ-1");
  assert.equal(m.requirements.length, 1);
  assert.equal(m.links.length, 0);
});

test("removeEntry removes an item and only its links", () => {
  const m = T.removeEntry(small(), "story", "US-1");
  assert.equal(m.items.story.length, 0);
  assert.deepEqual(m.links, [{ req: "REQ-1", kind: "test", item: "TC-1" }]);
});

test("renameEntry carries links to the new id", () => {
  const r = T.renameEntry(small(), "requirement", "REQ-1", "ACC-1");
  assert.ok(r.ok);
  assert.ok(T.isLinked(r.matrix, "ACC-1", "story", "US-1"));
  const r2 = T.renameEntry(small(), "test", "TC-1", "TC-9");
  assert.ok(T.isLinked(r2.matrix, "REQ-1", "test", "TC-9"));
});

test("renameEntry refuses empty and duplicate ids", () => {
  assert.equal(T.renameEntry(small(), "requirement", "REQ-1", "  ").reason, "empty");
  assert.equal(T.renameEntry(small(), "requirement", "REQ-1", "req-2").reason, "duplicate");
  assert.equal(T.renameEntry(small(), "requirement", "NOPE", "X").reason, "missing");
});

test("renameEntry allows a change of case only", () => {
  const r = T.renameEntry(small(), "requirement", "REQ-1", "req-1");
  assert.ok(r.ok);
  assert.equal(r.matrix.requirements[0].id, "req-1");
});

test("setText and moveEntry", () => {
  let m = T.setText(small(), "requirement", "REQ-2", "  Changed ");
  assert.equal(m.requirements[1].text, "Changed");
  m = T.moveEntry(m, "requirement", "REQ-2", -1);
  assert.deepEqual(m.requirements.map((r) => r.id), ["REQ-2", "REQ-1"]);
  assert.deepEqual(T.moveEntry(m, "requirement", "REQ-2", -1).requirements.map((r) => r.id), ["REQ-2", "REQ-1"]);
});

// --- coverage ----------------------------------------------------------------

test("analyze finds gaps and orphans", () => {
  const a = T.analyze(small());
  assert.deepEqual(a.noStory, ["REQ-2"]);
  assert.deepEqual(a.noTest, ["REQ-2"]);
  assert.deepEqual(a.covered, ["REQ-1"]);
  assert.deepEqual(a.orphans.test, ["TC-2"]);
  assert.deepEqual(a.orphans.story, []);
  assert.equal(a.coverage, 50);
});

test("status labels each combination", () => {
  let m = small();
  m = T.setLink(m, "REQ-2", "story", "US-1", true);
  assert.equal(T.analyze(m).rows[1].status, "no-test");
  m = T.setLink(T.setLink(m, "REQ-2", "story", "US-1", false), "REQ-2", "test", "TC-2", true);
  assert.equal(T.analyze(m).rows[1].status, "no-story");
  assert.equal(T.analyze(small()).rows[1].status, "no-story-or-test");
});

test("coverage is 0 with no requirements and rounds down", () => {
  assert.equal(T.analyze(T.blankMatrix()).coverage, 0);
  assert.equal(T.percentOf(2, 3), 66);
  assert.equal(T.percentOf(299, 300), 99);
  assert.equal(T.percentOf(3, 3), 100);
});

test("hidden extras are left out of the analysis", () => {
  const m = sample("order-checkout");
  m.extras.design = false;
  const a = T.analyze(m);
  assert.ok(!a.kinds.includes("design"));
  assert.deepEqual(a.orphans.design, []);
  assert.deepEqual(a.missing.design, []);
});

test("analyze lists requirements with no design or release", () => {
  const a = T.analyze(sample("order-checkout"));
  assert.deepEqual(a.missing.design, ["REQ-12", "REQ-14", "REQ-15"]);
  assert.deepEqual(a.missing.release, ["REQ-14"]);
});

test("filterRows", () => {
  const a = T.analyze(sample("customer-account"));
  assert.equal(T.filterRows(a, "all").length, 5);
  assert.deepEqual(T.filterRows(a, "gaps").map((r) => r.id), ["REQ-3", "REQ-4"]);
  assert.deepEqual(T.filterRows(a, "no-story").map((r) => r.id), ["REQ-4"]);
  assert.deepEqual(T.filterRows(a, "no-test").map((r) => r.id), ["REQ-3", "REQ-4"]);
  assert.deepEqual(T.filterRows(a, "covered").map((r) => r.id), ["REQ-1", "REQ-2", "REQ-5"]);
  assert.equal(T.filterRows(a, "nonsense").length, 5);
});

test("summaryLine", () => {
  assert.match(T.summaryLine(T.analyze(T.blankMatrix())), /Add a requirement/);
  assert.equal(T.summaryLine(T.analyze(small())), "50% covered. 1 of 2 requirements have a story and a test. 1 item trace to no requirement.");
});

// --- samples -----------------------------------------------------------------

test("samples have unique ids, labels and leave gaps on purpose", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.deepEqual(ids, ["customer-account", "order-checkout", "expense-claims"]);
  for (const s of SAMPLES) {
    const m = T.normalize(s.matrix);
    assert.equal(m.links.length, s.matrix.links.length, `${s.id}: every link is valid`);
    const a = T.analyze(m);
    assert.ok(a.coverage > 0 && a.coverage < 100, `${s.id} has some gaps`);
    assert.ok(a.kinds.some((k) => a.orphans[k].length), `${s.id} has an orphan`);
  }
});

test("customer-account sample numbers", () => {
  const a = T.analyze(sample("customer-account"));
  assert.equal(a.coverage, 60);
  assert.deepEqual(a.orphans.story, ["US-5"]);
  assert.deepEqual(a.orphans.test, ["TC-5"]);
});

test("order-checkout sample numbers", () => {
  const a = T.analyze(sample("order-checkout"));
  assert.equal(a.coverage, 66);
  assert.deepEqual(a.noStory, ["REQ-14"]);
  assert.deepEqual(a.noTest, ["REQ-15"]);
  assert.deepEqual(a.orphans.test, ["TC-36"]);
});

// --- export ------------------------------------------------------------------

test("toCSV lists requirements, linked items with their text, status and orphans", () => {
  const lines = T.toCSV(small()).trim().split("\r\n");
  assert.equal(lines[0], "Requirement ID,Requirement,User stories,Tests,Status");
  assert.equal(lines[1], "REQ-1,One,US-1: S,TC-1: T,Covered");
  assert.equal(lines[2], "REQ-2,Two,,,No story or test");
  assert.equal(lines[3], ",(traces to no requirement),,TC-2: Spare,Orphan");
});

test("toCSV puts several links on lines of their own, in one cell; an item with no text is just its id", () => {
  const csv = T.toCSV(sample("customer-account"));
  assert.ok(csv.includes('REQ-1,A customer can create an account with an email address.,US-1: Sign up with email,"TC-1: New account with a valid email\nTC-2: Sign-up rejects an email already in use",Covered'));
  const bare = T.setText(small(), "test", "TC-1", "");
  assert.match(T.toCSV(bare), /REQ-1,One,US-1: S,TC-1,Covered/);
  assert.match(T.toTSV(sample("customer-account")), /\tTC-1; TC-2\t/, "the other exports keep the ids");
});

test("toCSV adds extra columns when they are on", () => {
  assert.match(T.toCSV(sample("order-checkout")).split("\r\n")[0], /User stories,Tests,Designs,Releases,Status$/);
});

test("csvCell quotes and guards formulas", () => {
  assert.equal(T.csvCell('a,"b"'), '"a,""b"""');
  assert.equal(T.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(T.csvCell("-1"), "'-1");
  assert.equal(T.csvCell(null), "");
  assert.equal(T.csvCell("a\nb"), '"a\nb"');
});

test("toMarkdown has a heading, summary and an escaped table", () => {
  let m = small();
  m.name = "Accounts";
  m = T.setText(m, "requirement", "REQ-2", "a | b");
  const md = T.toMarkdown(m);
  assert.match(md, /^## Accounts\n\n50% covered/);
  assert.match(md, /\| Requirement ID \| Requirement \| User stories \| Tests \| Status \|\n\| --- \| --- \| --- \| --- \| --- \|/);
  assert.match(md, /\| REQ-2 \| a \\\| b \|/);
});

test("toMarkdown without a name has no heading", () => {
  assert.ok(!T.toMarkdown(small()).startsWith("##"));
});

// --- import ------------------------------------------------------------------

test("parseDelimited picks tabs, semicolons or commas", () => {
  assert.deepEqual(T.parseDelimited("a\tb,c\n1\t2"), [["a", "b,c"], ["1", "2"]]);
  assert.deepEqual(T.parseDelimited("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(T.parseDelimited("a,b\r\n1,2\r\n"), [["a", "b"], ["1", "2"]]);
});

test("parseDelimited handles quotes, blank lines and a BOM", () => {
  assert.deepEqual(T.parseDelimited('﻿id,text\n\n"R1","say ""hi"", ok"\n'), [["id", "text"], ["R1", 'say "hi", ok']]);
  assert.deepEqual(T.parseDelimited('R1,"two\nlines"'), [["R1", "two\nlines"]]);
});

test("parseDelimited with one column keeps commas-free lines whole", () => {
  assert.deepEqual(T.parseDelimited("Just text\nMore text"), [["Just text"], ["More text"]]);
});

test("parseEntries reads id and text and skips a header", () => {
  const p = T.parseEntries("ID\tRequirement\nREQ-1\tSign up\nREQ-2\tSign in", "requirement");
  assert.deepEqual(p.rows.map((r) => [r.id, r.text]), [["REQ-1", "Sign up"], ["REQ-2", "Sign in"]]);
});

test("parseEntries reads 'ID: text' lines and gives plain lines ids", () => {
  const p = T.parseEntries("US-4: Pay by card\nShow the total", "story");
  assert.deepEqual(p.rows.map((r) => [r.id, r.text]), [["US-4", "Pay by card"], ["US-5", "Show the total"]]);
});

test("parseEntries reads trace ids from a third column", () => {
  const p = T.parseEntries("TC-1,Login works,REQ-1; REQ-2\nTC-2,Other,REQ-3,REQ-4", "test");
  assert.deepEqual(p.rows[0].traces, ["REQ-1", "REQ-2"]);
  assert.deepEqual(p.rows[1].traces, ["REQ-3", "REQ-4"]);
});

test("trace ids split on semicolons and commas, not spaces", () => {
  const p = T.parseEntries("TC-1\tLogin works\tREQ-1; REQ-2\nTC-2\tOther\tREQ-3, REQ-4\nTC-3\tThird\tSign up", "test");
  assert.deepEqual(p.rows.map((r) => r.traces), [["REQ-1", "REQ-2"], ["REQ-3", "REQ-4"], ["Sign up"]]);
  const m = T.normalize({ requirements: [{ id: "Sign up", text: "Create an account" }], items: { test: [] } });
  const r = T.importEntries(m, "test", T.parseEntries("TC-9\tNew account works\tSign up", "test"));
  assert.ok(T.isLinked(r.matrix, "Sign up", "test", "TC-9"));
  assert.deepEqual(r.notes, []);
});

test("pasted rows with no id are added with the next free ids, not over REQ-1", () => {
  const m = sample("customer-account");
  const p = T.parseEntries("A brand new requirement", "requirement", m.requirements);
  assert.deepEqual(p.rows.map((x) => x.id), ["REQ-6"]);
  const r = T.importEntries(m, "requirement", p);
  assert.equal(r.added, 1);
  assert.equal(r.updated, 0);
  assert.equal(r.matrix.requirements[0].text, m.requirements[0].text, "REQ-1 keeps its text");
  assert.deepEqual(r.matrix.requirements[5], { id: "REQ-6", text: "A brand new requirement" });
  assert.deepEqual(r.matrix.links, m.links);
});

test("pasted rows with no id skip ids used elsewhere in the paste", () => {
  const m = sample("customer-account");
  const p = T.parseEntries("First new one\nREQ-6: Given an id\nSecond new one", "requirement", m.requirements);
  assert.deepEqual(p.rows.map((x) => [x.id, x.text]), [["REQ-7", "First new one"], ["REQ-6", "Given an id"], ["REQ-8", "Second new one"]]);
  assert.deepEqual(p.notes, []);
  const r = T.importEntries(m, "requirement", p);
  assert.equal(r.added, 3);
  assert.equal(r.updated, 0);
});

test("pasted stories with no id follow the stories already there", () => {
  const m = sample("customer-account");
  const p = T.parseEntries("Story,Text,Traces to\n,Export my data,REQ-4", "story", m.items.story);
  assert.deepEqual(p.rows.map((x) => x.id), ["US-6"]);
  const r = T.importEntries(m, "story", p);
  assert.ok(T.isLinked(r.matrix, "REQ-4", "story", "US-6"));
});

test("Jira and Azure DevOps header rows are skipped", () => {
  for (const text of ["Issue key\tSummary\nUS-1\tThing", "Work Item ID,Title\nUS-1,Thing", "issue KEY;summary\nUS-1;Thing"]) {
    assert.deepEqual(T.parseEntries(text, "story").rows.map((r) => [r.id, r.text]), [["US-1", "Thing"]], text);
  }
  assert.deepEqual(T.parseEntries("Title\nPay by card", "story").rows.map((r) => r.text), ["Pay by card"]);
  assert.deepEqual(T.parseEntries("Summary\nPay by card", "story").rows.map((r) => r.text), ["Pay by card"]);
});

test("parseEntries ignores trace columns for requirements", () => {
  assert.deepEqual(T.parseEntries("R1,a,R2", "requirement").rows[0].traces, []);
});

test("parseEntries notes repeated ids", () => {
  const p = T.parseEntries("R1,a\nr1,b", "requirement");
  assert.equal(p.rows.length, 1);
  assert.match(p.notes[0], /more than once/);
});

test("parseEntries on empty text gives nothing", () => {
  assert.deepEqual(T.parseEntries("", "story").rows, []);
  assert.deepEqual(T.parseEntries("  \n ", "story").rows, []);
});

test("importEntries adds, updates and links", () => {
  const p = T.parseEntries("US-1\tNew text\nUS-2\tAnother\tREQ-2; REQ-9", "story");
  const r = T.importEntries(small(), "story", p);
  assert.equal(r.added, 1);
  assert.equal(r.updated, 1);
  assert.equal(r.matrix.items.story[0].text, "New text");
  assert.ok(T.isLinked(r.matrix, "REQ-1", "story", "US-1"), "keeps existing links");
  assert.ok(T.isLinked(r.matrix, "REQ-2", "story", "US-2"));
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0], /REQ-9/);
});

test("importEntries into requirements", () => {
  const r = T.importEntries(T.blankMatrix(), "requirement", T.parseEntries("A1,x\nA2,y", "requirement"));
  assert.deepEqual(r.matrix.requirements.map((x) => x.id), ["A1", "A2"]);
});

test("splitIds", () => {
  assert.deepEqual(T.splitIds(" R1 ;R2,, R3 "), ["R1", "R2", "R3"]);
  assert.deepEqual(T.splitIds("Sign up; Sign in"), ["Sign up", "Sign in"]);
  assert.deepEqual(T.splitIds("REQ-1 REQ-2"), ["REQ-1 REQ-2"]);
});

// --- copy formatted ----------------------------------------------------------

test("toTSV gives tab-separated rows, like the CSV", () => {
  const lines = T.toTSV(small()).trim().split("\r\n");
  assert.equal(lines[0], "Requirement ID\tRequirement\tUser stories\tTests\tStatus");
  assert.equal(lines[1], "REQ-1\tOne\tUS-1\tTC-1\tCovered");
  assert.equal(lines[2], "REQ-2\tTwo\t\t\tNo story or test");
  assert.equal(lines[3], "\t(traces to no requirement)\t\tTC-2\tOrphan");
  assert.ok(!T.toTSV(small()).startsWith("\uFEFF"));
});

test("toTSV keeps tabs and line breaks in a cell from splitting it", () => {
  assert.equal(T.tsvCell("a\tb\r\nc"), "a b c");
  const m = T.normalize({ requirements: [{ id: "R1", text: "x" }] });
  m.requirements[0].text = "one\ttwo\nthree";
  assert.equal(T.toTSV(m).split("\r\n")[1].split("\t").length, 5);
});

test("escapeHTML escapes the five special characters", () => {
  assert.equal(T.escapeHTML(`<b class="x">Tom & Jerry's</b>`), "&lt;b class=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/b&gt;");
  assert.equal(T.escapeHTML(null), "");
});

test("toHTML is a bordered table with a header row and status colours", () => {
  let m = small();
  m.name = "Accounts";
  const html = T.toHTML(m);
  assert.match(html, /^<h2>Accounts<\/h2>\n<p>50% covered\./);
  assert.match(html, /<table style="border-collapse:collapse;[^"]*">/);
  assert.equal((html.match(/<th /g) || []).length, 5);
  assert.equal((html.match(/<tr>/g) || []).length, 4, "a header row and three body rows");
  assert.match(html, /<th style="[^"]*border:1px solid[^"]*background:[^"]*">Requirement ID<\/th>/);
  assert.match(html, /background:#EAF5EE">Covered</);
  assert.match(html, /background:#FCEDEB">No story or test</);
  assert.match(html, /background:#FFF6DC">Orphan</);
  assert.ok(html.endsWith("</tbody></table>"));
  assert.ok(!/<h2>/.test(T.toHTML(small())), "no heading without a name");
});

test("toHTML escapes every piece of user text", () => {
  const m = T.normalize({
    name: "<img src=x onerror=alert(1)>",
    requirements: [{ id: "R<1>", text: `Say "hi" & <script>alert(1)</script>` }],
    items: { story: [{ id: "S&1", text: "x" }] },
    links: [{ req: "R<1>", kind: "story", item: "S&1" }],
  });
  const html = T.toHTML(m);
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<script"));
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, />R&lt;1&gt;</);
  assert.match(html, />Say &quot;hi&quot; &amp; &lt;script&gt;alert\(1\)&lt;\/script&gt;</);
  assert.match(html, />S&amp;1</);
});

// --- the page ----------------------------------------------------------------

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page locks itself down and has no inline script or style", () => {
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'/);
  assert.match(html, /connect-src 'none'/);
  assert.ok(!/<script>(?!\s*$)/.test(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "")));
  assert.ok(!/style="/.test(html));
  assert.ok(!/<style/.test(html));
});

test("the page loads its scripts in order", () => {
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs, ["../shared/workspace.js", "../shared/import.js", "src/trace.js", "src/samples.js", "src/storage.js", "src/app.js"]);
});

test("every id the app looks up is in the page", () => {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const used = [...app.matchAll(/\$\("([^"]+)"\)/g)].map((m) => m[1]);
  for (const kind of ["requirement", ...T.KINDS]) used.push(`add-${kind}`, `list-${kind}`);
  for (const kind of T.OPTIONAL_KINDS) used.push(`extra-${kind}`, `kind-${kind}`);
  for (const id of used) assert.ok(ids.has(id), `missing #${id}`);
});

test("the page has the how-to, the state note and the marker blocks", () => {
  assert.equal((html.match(/<li>/g) || []).length >= 3, true);
  assert.match(html, /<ol class="how-to"/);
  assert.match(html, /id="state-note"/);
  for (const name of ["share", "fonts", "site-bar", "more-tools"]) {
    assert.match(html, new RegExp(`<!-- ${name}:start -->[\\s\\S]*<!-- ${name}:end -->`));
  }
  assert.ok(!/\.innerHTML/.test(app));
});

test("the page has Undo, Back to my work and Copy formatted", () => {
  assert.match(html, /<button type="button" id="undo" disabled>Undo<\/button>/);
  assert.match(html, /<button type="button" id="state-note-back" hidden>Back to my work<\/button>/);
  assert.match(html, /<button type="button" id="copy-formatted">Copy formatted<\/button>/);
});

test("the CSV download starts with a byte order mark and says UTF-8", () => {
  assert.match(app, /`\\uFEFF\$\{\$\("export"\)\.value\}`/);
  assert.match(app, /"text\/csv;charset=utf-8"/);
  assert.match(app, /copyText\(\$\("export"\)\.value/, "Copy puts the text on the clipboard with no BOM");
});

test("links point only to this site", () => {
  const urls = [...html.matchAll(/https?:\/\/[^"'\s)<]+/g)].map((m) => m[0]);
  for (const u of urls.filter((x) => x !== "http://www.w3.org/2000/svg")) {
    assert.match(u, /^https:\/\/(avinashba\.com\/|github\.com\/avinashbap\/|avinashbap\.github\.io\/|www\.linkedin\.com\/in\/avinash-palakurthy\/|schema\.org|www\.w3\.org\/2000\/svg)/, u);
  }
});
