// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const M = require("../src/map.js");
const { SAMPLES } = require("../src/samples.js");

const person = (name, influence, interest, attitude = "neutral", notes = "") => ({ name, influence, interest, attitude, notes });
const mapOf = (...people) => ({ name: "Test", people });
const sample = (id) => SAMPLES.find((s) => s.id === id).map;

// ---------------------------------------------------------------------------
// Model

test("blankMap and blankPerson are empty and valid", () => {
  assert.deepEqual(M.blankMap(), { name: "", people: [] });
  assert.deepEqual(M.blankPerson(), { name: "", influence: 3, interest: 3, attitude: "neutral", notes: "" });
});

test("clampScore keeps scores between 1 and 5 and rounds", () => {
  assert.equal(M.clampScore(0), 1);
  assert.equal(M.clampScore(9), 5);
  assert.equal(M.clampScore("4"), 4);
  assert.equal(M.clampScore(2.6), 3);
  assert.equal(M.clampScore(-3), 1);
});

test("clampScore falls back to 3 for nonsense", () => {
  assert.equal(M.clampScore("abc"), 3);
  assert.equal(M.clampScore(undefined), 3);
  assert.equal(M.clampScore(NaN), 3);
});

test("normalizeAttitude accepts the three attitudes in any case", () => {
  assert.equal(M.normalizeAttitude("Supportive"), "supportive");
  assert.equal(M.normalizeAttitude(" RESISTANT "), "resistant");
  assert.equal(M.normalizeAttitude("neutral"), "neutral");
});

test("normalizeAttitude turns anything else into neutral", () => {
  assert.equal(M.normalizeAttitude("angry"), "neutral");
  assert.equal(M.normalizeAttitude(null), "neutral");
  assert.equal(M.normalizeAttitude(""), "neutral");
});

test("normalizePerson fills missing fields", () => {
  assert.deepEqual(M.normalizePerson({ name: "A" }), { name: "A", influence: 3, interest: 3, attitude: "neutral", notes: "" });
  assert.deepEqual(M.normalizePerson(null), M.blankPerson());
});

test("normalizePerson turns values into text and drops extra fields", () => {
  const p = M.normalizePerson({ name: 42, notes: null, extra: 1, influence: 7 });
  assert.equal(p.name, "42");
  assert.equal(p.notes, "");
  assert.equal(p.influence, 5);
  assert.equal("extra" in p, false);
});

test("normalize copies and cleans a whole map", () => {
  assert.deepEqual(M.normalize(null), M.blankMap());
  assert.deepEqual(M.normalize({ people: "x" }), M.blankMap());
  const m = M.normalize({ name: "N", people: [{ name: "A", influence: 0 }] });
  assert.equal(m.people[0].influence, 1);
});

test("normalize does not change the map it is given", () => {
  const m = mapOf(person("A", 9, 9));
  M.normalize(m);
  assert.equal(m.people[0].influence, 9);
});

// ---------------------------------------------------------------------------
// Quadrants

test("3 or more counts as high", () => {
  assert.equal(M.isHigh(3), true);
  assert.equal(M.isHigh(5), true);
  assert.equal(M.isHigh(2), false);
  assert.equal(M.isHigh(1), false);
});

test("high influence and high interest: manage closely", () => {
  assert.equal(M.quadrantId(person("A", 5, 5)), "manage");
  assert.equal(M.quadrantId(person("A", 3, 3)), "manage");
});

test("high influence, low interest: keep satisfied", () => {
  assert.equal(M.quadrantId(person("A", 5, 1)), "satisfied");
  assert.equal(M.quadrantId(person("A", 3, 2)), "satisfied");
});

test("low influence, high interest: keep informed", () => {
  assert.equal(M.quadrantId(person("A", 1, 5)), "informed");
  assert.equal(M.quadrantId(person("A", 2, 3)), "informed");
});

test("low influence, low interest: monitor", () => {
  assert.equal(M.quadrantId(person("A", 1, 1)), "monitor");
  assert.equal(M.quadrantId(person("A", 2, 2)), "monitor");
});

test("every quadrant has a label, approach and frequency", () => {
  assert.deepEqual(M.QUADRANTS.map((q) => q.id), ["manage", "satisfied", "informed", "monitor"]);
  for (const q of M.QUADRANTS) {
    assert.ok(q.label && q.where && q.approach && q.frequency);
  }
  assert.equal(M.quadrantOf(person("A", 5, 5)).label, "Manage closely");
  assert.equal(M.quadrantOf(person("A", 1, 1)).frequency, "Every quarter");
});

test("quadrant labels match the brief", () => {
  assert.deepEqual(M.QUADRANTS.map((q) => q.label), ["Manage closely", "Keep satisfied", "Keep informed", "Monitor"]);
});

// ---------------------------------------------------------------------------
// Risks

test("resistant with high influence is a risk", () => {
  assert.equal(M.isRisk(person("A", 5, 1, "resistant")), true);
  assert.equal(M.isRisk(person("A", 3, 5, "resistant")), true);
});

test("resistant with low influence is not a risk", () => {
  assert.equal(M.isRisk(person("A", 2, 5, "resistant")), false);
});

test("supportive or neutral with high influence is not a risk", () => {
  assert.equal(M.isRisk(person("A", 5, 5, "supportive")), false);
  assert.equal(M.isRisk(person("A", 5, 5, "neutral")), false);
});

test("risks lists only the risky people, with their labels", () => {
  const r = M.risks(mapOf(person("A", 5, 5, "resistant"), person("B", 1, 1, "resistant"), person("C", 4, 4)));
  assert.deepEqual(r.map((p) => p.label), ["A"]);
});

// ---------------------------------------------------------------------------
// People and grouping

test("displayName falls back to a numbered label", () => {
  assert.equal(M.displayName({ name: "  " }, 2), "Stakeholder 3");
  assert.equal(M.displayName({ name: " Sponsor " }, 0), "Sponsor");
});

test("fully empty rows are left out of the outputs", () => {
  const m = mapOf(M.blankPerson(), person("A", 4, 4));
  assert.equal(M.activePeople(m).length, 1);
  assert.equal(M.activePeople(m)[0].index, 1);
});

test("a row with only notes still counts", () => {
  const m = mapOf({ name: "", notes: "someone in legal" });
  assert.equal(M.activePeople(m).length, 1);
  assert.equal(M.activePeople(m)[0].label, "Stakeholder 1");
});

test("groupByQuadrant returns all four quadrants in plan order", () => {
  const g = M.groupByQuadrant(mapOf(person("A", 1, 1)));
  assert.deepEqual(g.map((q) => q.id), ["manage", "satisfied", "informed", "monitor"]);
  assert.deepEqual(g[3].people.map((p) => p.name), ["A"]);
  assert.equal(g[0].people.length, 0);
});

test("groupByQuadrant puts risks first, then by influence and interest", () => {
  const g = M.groupByQuadrant(mapOf(person("Low", 3, 3), person("High", 5, 3), person("Risk", 3, 3, "resistant"), person("Mid", 4, 5)));
  assert.deepEqual(g[0].people.map((p) => p.name), ["Risk", "High", "Mid", "Low"]);
});

test("summary counts quadrants, attitudes and risks", () => {
  const s = M.summary(sample("ordering-system"));
  assert.equal(s.total, 8);
  assert.equal(s.counts.manage + s.counts.satisfied + s.counts.informed + s.counts.monitor, 8);
  assert.equal(s.attitudes.resistant, 1);
  assert.equal(s.risks, 1);
});

test("summary of an empty map is all zeros", () => {
  const s = M.summary(M.blankMap());
  assert.equal(s.total, 0);
  assert.equal(s.risks, 0);
  assert.deepEqual(s.counts, { manage: 0, satisfied: 0, informed: 0, monitor: 0 });
});

// ---------------------------------------------------------------------------
// Layout

test("layout places interest left to right and influence bottom to top", () => {
  const [a] = M.layout(mapOf(person("A", 1, 1)), 500);
  assert.deepEqual([a.x, a.y], [50, 450]);
  const [b] = M.layout(mapOf(person("B", 5, 5)), 500);
  assert.deepEqual([b.x, b.y], [450, 50]);
});

test("layout keeps every dot inside the box", () => {
  const people = [];
  for (let i = 1; i <= 5; i += 1) for (let j = 1; j <= 5; j += 1) people.push(person(`${i}${j}`, i, j), person(`x${i}${j}`, i, j));
  for (const d of M.layout(mapOf(...people), 400)) {
    assert.ok(d.x > 0 && d.x < 400 && d.y > 0 && d.y < 400, `${d.label} at ${d.x},${d.y}`);
  }
});

test("layout spreads people on the same spot apart", () => {
  const dots = M.layout(mapOf(person("A", 4, 4), person("B", 4, 4), person("C", 4, 4)), 500);
  const keys = new Set(dots.map((d) => `${d.x},${d.y}`));
  assert.equal(keys.size, 3);
});

test("layout numbers dots in table order and carries attitude and risk", () => {
  const dots = M.layout(mapOf(person("A", 1, 1), person("B", 5, 5, "resistant")), 500);
  assert.deepEqual(dots.map((d) => d.number), [1, 2]);
  assert.equal(dots[1].risk, true);
  assert.equal(dots[1].attitude, "resistant");
  assert.equal(dots[1].quadrant, "manage");
});

test("layout uses a default size for a bad size", () => {
  const [a] = M.layout(mapOf(person("A", 5, 5)), -1);
  assert.deepEqual([a.x, a.y], [450, 50]);
});

test("describePerson gives a sentence for screen readers", () => {
  const s = M.describePerson(person("Sponsor", 5, 4, "resistant"), 0);
  assert.match(s, /^Sponsor: influence 5 of 5, interest 4 of 5, resistant\. Manage closely\./);
  assert.match(s, /plan for this/);
  assert.doesNotMatch(M.describePerson(person("A", 1, 1), 0), /plan for this/);
});

// ---------------------------------------------------------------------------
// Exports

test("csvCell quotes commas, quotes and new lines", () => {
  assert.equal(M.csvCell("a,b"), '"a,b"');
  assert.equal(M.csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(M.csvCell("a\nb"), '"a\nb"');
  assert.equal(M.csvCell("plain"), "plain");
});

test("csvCell makes formula-like cells plain text", () => {
  assert.equal(M.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(M.csvCell("@me"), "'@me");
  assert.equal(M.csvCell("-1"), "'-1");
});

test("toCSV has a header row and one row per stakeholder", () => {
  const csv = M.toCSV(sample("office-move"));
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Stakeholder,Influence,Interest,Attitude,Quadrant,Approach,How often,Watch,Notes");
  assert.equal(lines.length, 1 + sample("office-move").people.length);
  assert.ok(csv.endsWith("\r\n"));
});

test("toCSV marks resistant high-influence people", () => {
  const csv = M.toCSV(mapOf(person("Boss", 5, 2, "resistant")));
  assert.match(csv, /Boss,5,2,Resistant,Keep satisfied,.*Every month,"?Resistant, high influence"?/);
});

test("toCSV of an empty map is just the header", () => {
  assert.equal(M.toCSV(M.blankMap()).trim().split("\r\n").length, 1);
});

test("mdCell escapes pipes and flattens new lines", () => {
  assert.equal(M.mdCell("a|b"), "a\\|b");
  assert.equal(M.mdCell("a\nb"), "a b");
});

test("toMarkdown has a title, table, plan and watch list", () => {
  const md = M.toMarkdown(sample("ordering-system"));
  assert.match(md, /^# Stakeholder map: New ordering system/);
  assert.match(md, /\| Stakeholder \| Influence \| Interest \| Attitude \| Quadrant \| Notes \|/);
  assert.match(md, /## Engagement plan/);
  assert.match(md, /### Manage closely \(high influence, high interest\)/);
  assert.match(md, /How often: every week\./);
  assert.match(md, /## Watch closely\n\n.*\n\n- Head of sales: Worried/);
});

test("toMarkdown leaves out empty quadrants and the watch list when not needed", () => {
  const md = M.toMarkdown(mapOf(person("A", 1, 1, "supportive")));
  assert.doesNotMatch(md, /### Manage closely/);
  assert.match(md, /### Monitor/);
  assert.doesNotMatch(md, /## Watch closely/);
});

test("toMarkdown of an empty map says so", () => {
  const md = M.toMarkdown(M.blankMap());
  assert.match(md, /^# Stakeholder map\n/);
  assert.match(md, /No stakeholders yet\./);
});

test("toMarkdown escapes table-breaking text", () => {
  const md = M.toMarkdown(mapOf(person("A|B", 4, 4, "neutral", "line1\nline2")));
  assert.match(md, /\| A\\\|B \| 4 \| 4 \| Neutral \| Manage closely \| line1 line2 \|/);
});

test("slug makes a safe file name", () => {
  assert.equal(M.slug("New Ordering System!"), "new-ordering-system");
  assert.equal(M.slug(""), "");
  assert.equal(M.slug("  --a--  "), "a");
});

// ---------------------------------------------------------------------------
// Samples

test("samples have unique ids, labels and valid maps", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.deepEqual(ids, ["ordering-system", "office-move"]);
  for (const s of SAMPLES) {
    assert.ok(s.label);
    assert.deepEqual(M.normalize(s.map), s.map, `${s.id} is already clean`);
    assert.ok(s.map.people.length >= 5);
  }
});

test("each sample has a risk to watch", () => {
  for (const s of SAMPLES) assert.ok(M.risks(s.map).length >= 1, s.id);
});

test("the office move sample fills all four quadrants", () => {
  const g = M.groupByQuadrant(sample("office-move"));
  for (const q of g) assert.ok(q.people.length > 0, q.id);
});

// ---------------------------------------------------------------------------
// The page

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

test("the page has the strict policy and no inline scripts or styles", () => {
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'/);
  assert.doesNotMatch(html, /<script>(?!\s*$)|<script(?![^>]*(src=|application\/ld\+json))/);
  assert.doesNotMatch(html, /\sstyle="/);
  assert.doesNotMatch(html, /<style/);
});

test("the page has the chrome markers and the how-to steps", () => {
  for (const name of ["share", "fonts", "site-bar", "more-tools"]) {
    assert.ok(html.includes(`<!-- ${name}:start -->`) && html.includes(`<!-- ${name}:end -->`), name);
  }
  assert.equal((html.match(/<ol class="how-to"[\s\S]*?<\/ol>/)[0].match(/<li>/g) || []).length, 3);
});

test("every script the page loads exists", () => {
  for (const [, src] of html.matchAll(/<script src="([^"]+)"/g)) {
    assert.ok(fs.existsSync(path.join(__dirname, "..", src)), src);
  }
});

test("the source never uses innerHTML", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  assert.doesNotMatch(app, /\.innerHTML|insertAdjacentHTML|fetch\(|XMLHttpRequest/);
});
