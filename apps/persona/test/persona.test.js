// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../src/persona.js");
const { SAMPLES } = require("../src/samples.js");

const full = () => P.normalize({
  name: "Test set",
  personas: [{
    label: "Busy store manager", role: "Runs a store", basedOn: "6 interviews", quote: "No time.", context: "On the floor",
    goals: ["Know today's pickups by 9 a.m."], frustrations: ["Pickups arrive without warning"],
    tasks: ["Plan shifts"], tools: ["Phone"], behaviours: ["Prints a list"],
    says: ["Who is on the desk?"], thinks: ["This will be a busy day"], does: ["Moves staff"], feels: ["Stretched"],
    pains: ["Surprises"], gains: ["Calm mornings"],
  }],
});
const kinds = (set) => P.check(set).issues.map((x) => x.kind);

test("blank set has one empty persona", () => {
  const s = P.blankSet();
  assert.equal(s.personas.length, 1);
  assert.equal(s.personas[0].label, "Persona 1");
  for (const k of P.LISTS) assert.deepEqual(s.personas[0][k], []);
});

test("toLines splits, trims and drops bullets and blanks", () => {
  assert.deepEqual(P.toLines("- one\n\n  * two  \n3. three\n• four\r\nfive"), ["one", "two", "three", "four", "five"]);
});

test("toLines accepts arrays and caps the count", () => {
  assert.deepEqual(P.toLines(["a", " ", null, "b"]), ["a", "b"]);
  assert.equal(P.toLines(Array.from({ length: 100 }, (_, i) => `x${i}`)).length, P.MAX_ITEMS);
});

test("fromLines joins with newlines", () => {
  assert.equal(P.fromLines(["a", "b"]), "a\nb");
  assert.equal(P.fromLines(null), "");
});

test("normalize fills missing fields and drops junk", () => {
  const s = P.normalize({ personas: [{ label: "  A   b ", goals: "x\ny", junk: 1 }, "bad"] });
  assert.equal(s.personas[0].label, "A b");
  assert.deepEqual(s.personas[0].goals, ["x", "y"]);
  assert.equal(s.personas[0].junk, undefined);
  assert.equal(s.personas[1].label, "");
  assert.deepEqual(P.normalize(null), { name: "", personas: [] });
});

test("normalize caps personas and label length", () => {
  const s = P.normalize({ personas: Array.from({ length: 30 }, () => ({ label: "x".repeat(200) })) });
  assert.equal(s.personas.length, P.MAX_PERSONAS);
  assert.equal(s.personas[0].label.length, 80);
});

test("addPersona numbers the new one and stops at the limit", () => {
  let s = P.blankSet();
  s = P.addPersona(s);
  assert.equal(s.personas[1].label, "Persona 2");
  for (let i = 0; i < 20; i++) s = P.addPersona(s);
  assert.equal(s.personas.length, P.MAX_PERSONAS);
});

test("removePersona and out-of-range removes", () => {
  const s = P.addPersona(P.blankSet());
  assert.equal(P.removePersona(s, 0).personas[0].label, "Persona 2");
  assert.equal(P.removePersona(s, 9).personas.length, 2);
});

test("movePersona swaps and ignores moves off the end", () => {
  const s = P.addPersona(P.blankSet());
  assert.equal(P.movePersona(s, 1, -1).personas[0].label, "Persona 2");
  assert.equal(P.movePersona(s, 0, -1).personas[0].label, "Persona 1");
  assert.equal(P.movePersona(s, 1, 1).personas[1].label, "Persona 2");
});

test("duplicatePersona copies after the original", () => {
  const s = P.duplicatePersona(full(), 0);
  assert.equal(s.personas.length, 2);
  assert.equal(s.personas[1].label, "Busy store manager (copy)");
  assert.deepEqual(s.personas[1].goals, s.personas[0].goals);
});

test("does not change the input", () => {
  const s = full();
  const before = JSON.stringify(s);
  P.addPersona(s); P.removePersona(s, 0); P.setField(s, 0, "label", "x"); P.duplicatePersona(s, 0);
  assert.equal(JSON.stringify(s), before);
});

test("setField sets text and list fields, ignores unknown keys", () => {
  let s = P.setField(full(), 0, "role", "  Manager ");
  assert.equal(s.personas[0].role, "Manager");
  s = P.setField(s, 0, "goals", "a\nb");
  assert.deepEqual(s.personas[0].goals, ["a", "b"]);
  assert.equal(P.setField(s, 0, "nope", "x").personas[0].nope, undefined);
  assert.equal(P.setField(s, 5, "role", "x").personas.length, 1);
});

test("initials", () => {
  assert.equal(P.initials("Busy store manager"), "BS");
  assert.equal(P.initials("shopper"), "SH");
  assert.equal(P.initials(""), "?");
  assert.equal(P.initials("  -- "), "?");
  assert.equal(P.initials("Émile Ödegaard"), "ÉÖ");
});

test("personaName falls back to the number", () => {
  assert.equal(P.personaName({ label: "" }, 2), "Persona 3");
  assert.equal(P.personaName({ label: "A" }, 0), "A");
});

test("isEmptyPersona", () => {
  assert.equal(P.isEmptyPersona(P.blankPersona(1)), true);
  assert.equal(P.isEmptyPersona(full().personas[0]), false);
});

test("stem joins word forms", () => {
  assert.equal(P.stem("waiting"), P.stem("waits"));
  assert.equal(P.stem("deliveries"), "delivery");
  assert.equal(P.stem("bus"), "bus");
});

test("words drops short and common words", () => {
  assert.deepEqual(P.words("I want to see the orders"), ["see", "order"]);
});

test("feature-shaped goals are spotted", () => {
  assert.equal(P.isFeatureGoal("Wants a dashboard of sales"), true);
  assert.equal(P.isFeatureGoal("An app to rebook"), true);
  assert.equal(P.isFeatureGoal("Email notifications."), true);
  assert.equal(P.featureWord("A search bar on every page"), "search bar");
  assert.equal(P.isFeatureGoal("Know when the order will arrive"), false);
  assert.equal(P.isFeatureGoal("Happy customers"), false);
});

test("feature words match whole words only", () => {
  assert.equal(P.isFeatureGoal("Apply for leave quickly"), false);
  assert.equal(P.isFeatureGoal("Pages of paperwork gone"), false);
});

test("ordinary goals that mention a report, form, menu or page are not features", () => {
  for (const g of [
    "Send the board report on time",
    "Fill in the expense form only once",
    "Keep the menu up to date",
    "Know which page of the contract changed",
  ]) assert.equal(P.featureWord(g), null, g);
  assert.equal(kinds(P.setField(full(), 0, "goals", "Send the board report on time\nFill in the expense form only once")).includes("feature-goal"), false);
});

test("wanting a dashboard is a feature", () => {
  assert.equal(P.featureWord("wants a dashboard"), "dashboard");
  assert.equal(kinds(P.setField(full(), 0, "goals", "wants a dashboard")).includes("feature-goal"), true);
});

test("feature-shaped wording: want/need/have/get, a goal that starts with the feature, a/an + feature", () => {
  assert.equal(P.featureWord("Needs the new portal"), "portal");
  assert.equal(P.featureWord("Has a simple mobile app"), "app");
  assert.equal(P.featureWord("Wants 2 dashboards"), "dashboards");
  assert.equal(P.featureWord("Wants push notifications"), "notifications");
  assert.equal(P.featureWord("See sales on a dashboard"), "dashboard");
  assert.equal(P.featureWord("A button to reorder"), "button");
  assert.equal(P.featureWord("Wants an export of the orders"), "export");
  assert.equal(P.featureWord("Get an alert when stock is low"), "alert");
});

test("everyday verbs and words like ai, filter, alert and export don't fire on their own", () => {
  for (const g of [
    "Export orders to the accountant",
    "Filter out spam before lunch",
    "Get the export done by Friday",
    "Alert the team when a delivery is late",
    "Said the AI hype is overdone",
    "Book in under a minute without an app",
    "Keep the dashboard tidy",
    "Have the right tools for the job",
  ]) assert.equal(P.featureWord(g), null, g);
});

test("each issue names the field at fault, and the line for a list item", () => {
  let s = P.setField(full(), 0, "goals", "Know today's pickups by 9 a.m.\nWants a dashboard");
  s = P.setField(s, 0, "thinks", "");
  s = P.setField(s, 0, "frustrations", "Pickups arrive late\nPrinter jams");
  s = P.setField(s, 0, "basedOn", "");
  const r = P.check(s);
  const by = (kind) => r.issues.find((x) => x.kind === kind);
  assert.equal(by("feature-goal").field, "goals");
  assert.equal(by("feature-goal").line, 1);
  assert.equal(by("empty-quadrant").field, "thinks");
  assert.equal(by("unmatched-frustration").field, "frustrations");
  assert.equal(by("unmatched-frustration").line, 1);
  assert.equal(by("no-evidence").field, "basedOn");
  assert.equal(by("no-evidence").line, -1);
  assert.equal(P.check(P.setField(full(), 0, "label", "")).issues[0].field, "label");
  for (const x of P.check(P.blankSet()).issues) assert.ok(P.TITLES[x.field], x.kind);
});

test("lineRange finds a line in text typed one item per line", () => {
  assert.deepEqual(P.lineRange("ab\ncd\nef", 0), [0, 2]);
  assert.deepEqual(P.lineRange("ab\ncd\nef", 2), [6, 8]);
  assert.deepEqual(P.lineRange("ab", 5), [0, 0]);
  assert.deepEqual(P.lineRange("", -1), [0, 0]);
});

test("matchingGoal finds a shared word in goals or gains", () => {
  const p = full().personas[0];
  assert.equal(P.matchingGoal("Pickups are late", p), "Know today's pickups by 9 a.m.");
  assert.equal(P.matchingGoal("Mornings are chaotic", p), "Calm mornings");
  assert.equal(P.matchingGoal("Printer jams", p), null);
  assert.equal(P.matchingGoal("the and of", p), null);
});

test("a complete persona passes every check", () => {
  const r = P.check(full());
  assert.deepEqual(r.issues, []);
  assert.match(P.summaryLine(r), /1 persona, all checks pass/);
});

test("no name is a problem", () => {
  const s = P.setField(full(), 0, "label", "");
  const r = P.check(s);
  assert.equal(r.issues[0].kind, "no-name");
  assert.equal(r.issues[0].level, "error");
});

test("missing evidence is a warning", () => {
  assert.ok(kinds(P.setField(full(), 0, "basedOn", "")).includes("no-evidence"));
});

test("no goals is a warning", () => {
  assert.ok(kinds(P.setField(full(), 0, "goals", "")).includes("no-goals"));
});

test("feature goals are warnings naming the word", () => {
  const r = P.check(P.setField(full(), 0, "goals", "Wants a dashboard\nKnow today's pickups"));
  const x = r.issues.find((i) => i.kind === "feature-goal");
  assert.equal(x.level, "warning");
  assert.match(x.text, /dashboard/);
});

test("unmatched frustrations are notes", () => {
  const r = P.check(P.setField(full(), 0, "frustrations", "Printer jams"));
  const x = r.issues.find((i) => i.kind === "unmatched-frustration");
  assert.equal(x.level, "info");
  assert.match(x.title, /Printer jams/);
});

test("each empty quadrant is a warning", () => {
  let s = full();
  for (const q of P.QUADRANTS) s = P.setField(s, 0, q, "");
  assert.equal(kinds(s).filter((k) => k === "empty-quadrant").length, 4);
});

test("empty pains and gains are notes", () => {
  let s = P.setField(full(), 0, "pains", "");
  s = P.setField(s, 0, "gains", "");
  const r = P.check(s);
  assert.equal(r.issues.filter((i) => i.kind === "empty-extra" && i.level === "info").length, 2);
});

test("a missing quote is a note", () => {
  assert.ok(kinds(P.setField(full(), 0, "quote", "")).includes("no-quote"));
});

test("duplicate names are flagged on the second", () => {
  const s = P.duplicatePersona(full(), 0);
  const s2 = P.setField(s, 1, "label", "BUSY store manager");
  const x = P.check(s2).issues.find((i) => i.kind === "duplicate-name");
  assert.equal(x.persona, 1);
});

test("byPersona groups issues", () => {
  let s = P.addPersona(full());
  const r = P.check(s);
  assert.equal(r.byPersona[0].length, 0);
  assert.ok(r.byPersona[1].length > 0);
  assert.ok(r.byPersona[1].every((x) => x.persona === 1));
});

test("issues are sorted by persona then level", () => {
  const r = P.check(P.addPersona(P.setField(full(), 0, "basedOn", "")));
  const order = { error: 0, warning: 1, info: 2 };
  for (let i = 1; i < r.issues.length; i++) {
    const a = r.issues[i - 1], b = r.issues[i];
    assert.ok(a.persona < b.persona || (a.persona === b.persona && order[a.level] <= order[b.level]));
  }
});

test("summaryLine counts", () => {
  assert.equal(P.summaryLine(P.check({ personas: [] })), "Add a persona to check it.");
  assert.match(P.summaryLine(P.check(P.blankSet())), /^1 persona: .*warning/);
});

test("Markdown has headings, quote and the empathy map", () => {
  const md = P.toMarkdown(full());
  assert.match(md, /^# Test set/);
  assert.match(md, /## Busy store manager/);
  assert.match(md, /\*\*Based on:\*\* 6 interviews/);
  assert.match(md, /> “No time.”/);
  assert.match(md, /### Goals\n\n- Know today's pickups by 9 a\.m\./);
  assert.match(md, /### Empathy map/);
  assert.match(md, /\| Says \| Thinks \|/);
  assert.match(md, /\| Pains \| Gains \|/);
  assert.ok(md.endsWith("\n"));
});

test("Markdown escapes pipes and marks empty parts", () => {
  const s = P.setField(P.setField(full(), 0, "says", "a | b"), 0, "basedOn", "");
  const md = P.toMarkdown(s);
  assert.match(md, /a \\\| b/);
  assert.match(md, /_not recorded yet_/);
  assert.match(P.toMarkdown(P.blankSet()), /_none yet_/);
});

test("Markdown joins several map items with <br>", () => {
  const md = P.toMarkdown(P.setField(full(), 0, "feels", "x\ny"));
  assert.match(md, /x<br>y/);
});

test("CSV has one row per item with a header", () => {
  const csv = P.toCSV(full());
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Persona,Section,Item");
  assert.ok(lines.includes("Busy store manager,Goals,Know today's pickups by 9 a.m."));
  assert.ok(lines.includes("Busy store manager,Based on,6 interviews"));
  assert.ok(lines.includes("Busy store manager,Feels,Stretched"));
  assert.equal(lines.length, 1 + 4 + 11);
});

test("CSV quotes commas and quotes, and defuses formulas", () => {
  assert.equal(P.csvCell('a, "b"'), '"a, ""b"""');
  assert.equal(P.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(P.csvCell("-5 days"), "'-5 days");
  assert.equal(P.csvCell("plain"), "plain");
});

test("CSV of an unnamed persona uses its number", () => {
  const s = P.setField(P.setField(P.blankSet(), 0, "label", ""), 0, "goals", "x");
  assert.match(P.toCSV(s), /Persona 1,Goals,x/);
});

test("escapeHTML escapes the five special characters", () => {
  assert.equal(P.escapeHTML(`<b>"Tom" & 'Jo'</b>`), "&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jo&#39;&lt;/b&gt;");
  assert.equal(P.escapeHTML(null), "");
});

test("toHTML has headings, lists and a bordered empathy map table", () => {
  const html = P.toHTML(full());
  assert.match(html, /^<h1>Test set<\/h1>/);
  assert.match(html, /<h2>Busy store manager<\/h2>/);
  assert.match(html, /<p><strong>Based on:<\/strong> 6 interviews<\/p>/);
  assert.match(html, /<blockquote><p>“No time\.”<\/p><\/blockquote>/);
  assert.match(html, /<h3>Goals<\/h3>\n<ul><li>Know today&#39;s pickups by 9 a\.m\.<\/li><\/ul>/);
  assert.match(html, /<table style="border-collapse:collapse">/);
  assert.match(html, /<th style="[^"]*border:1px solid[^"]*">Says<\/th><th[^>]*>Thinks<\/th>/);
  assert.match(html, /<td style="[^"]*">Surprises<\/td><td style="[^"]*">Calm mornings<\/td>/);
  assert.equal((html.match(/<tr>/g) || []).length, 6);
});

test("toHTML escapes everything the user typed", () => {
  const s = P.normalize({ name: "<script>alert(1)</script>", personas: [{ label: "A & B", role: '"Boss"', goals: ["<img src=x onerror=alert(1)>"], says: ["x < y"] }] });
  const html = P.toHTML(s);
  assert.doesNotMatch(html, /<script|<img/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<h2>A &amp; B<\/h2>/);
  assert.match(html, /&quot;Boss&quot;/);
  assert.match(html, />x &lt; y</);
  assert.match(html, /<em>not recorded yet<\/em>/);
  assert.match(html, /<em>none yet<\/em>/);
});

test("toPlainText reads cleanly, with no Markdown marks", () => {
  const t = P.toPlainText(full());
  assert.match(t, /^Test set\n\nBusy store manager\nRole: Runs a store\n/);
  assert.match(t, /Goals\n- Know today's pickups by 9 a\.m\./);
  assert.match(t, /Empathy map\nSays: Who is on the desk\?\nThinks:/);
  assert.match(P.toPlainText(P.blankSet()), /Says: none yet/);
  assert.doesNotMatch(t, /\*\*|\||###/);
  assert.ok(t.endsWith("\n"));
});

test("every sample is valid and generic", () => {
  assert.ok(SAMPLES.length >= 2);
  const ids = new Set();
  for (const s of SAMPLES) {
    assert.match(s.id, /^[\w-]+$/);
    assert.ok(!ids.has(s.id));
    ids.add(s.id);
    const n = P.normalize(s.set);
    assert.deepEqual(n, P.normalize(n));
    assert.ok(n.personas.length >= 1);
    assert.ok(n.personas.every((p) => p.label));
  }
});

test("the shopper sample has something for each kind of check", () => {
  const k = kinds(SAMPLES.find((s) => s.id === "shopper-and-manager").set);
  assert.ok(k.includes("feature-goal"));
  assert.ok(k.includes("no-evidence"));
  assert.ok(k.includes("unmatched-frustration"));
});

test("the clinic sample has an empty quadrant and a feature goal", () => {
  const r = P.check(SAMPLES.find((s) => s.id === "clinic-receptionist").set);
  assert.ok(r.issues.some((x) => x.kind === "empty-quadrant" && /Thinks/.test(x.title)));
  assert.ok(r.issues.some((x) => x.kind === "feature-goal" && /app/.test(x.text)));
  assert.ok(r.issues.some((x) => x.kind === "unmatched-frustration" && /Printer/.test(x.title)));
});

test("samples export without errors", () => {
  for (const s of SAMPLES) {
    assert.ok(P.toMarkdown(s.set).length > 100);
    assert.ok(P.toCSV(s.set).split("\r\n").length > 10);
  }
});

// ---------------------------------------------------------------------------
// The page

const fs = require("node:fs");
const path = require("node:path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page keeps the strict policy and has no inline scripts or styles", () => {
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'/);
  assert.doesNotMatch(html, /<script(?![^>]*(src=|application\/ld\+json))/);
  assert.doesNotMatch(html, /\sstyle="|<style/);
  assert.doesNotMatch(app, /\.innerHTML|insertAdjacentHTML|fetch\(|XMLHttpRequest/);
});

test("the page has Undo, Back to my work and Copy formatted", () => {
  assert.match(html, /<div class="toolbar top-tools"[\s\S]*?<button type="button" id="undo" disabled>Undo<\/button>\s*<\/div>/);
  assert.match(html, /<button type="button" id="state-note-back" hidden>Back to my work<\/button>\s*<button type="button" id="state-note-reset">/);
  assert.match(html, /id="copy">Copy<\/button>\s*<button type="button" id="copy-formatted">Copy formatted<\/button>/);
});

test("the CSV download starts with a byte order mark and says it's UTF-8", () => {
  assert.match(app, /"\\uFEFF" \+ \$\("export"\)\.value/);
  assert.match(app, /type: "text\/csv;charset=utf-8"/);
});

test("removing a persona can be undone and says so", () => {
  assert.match(app, /record\(`removing \$\{name\}`\)/);
  assert.match(app, /`Removed \$\{name\}\. Undo brings it back\.`/);
});

// ---------------------------------------------------------------------------
// The card as a picture (Download PNG)

const svgSize = (svg) => {
  const m = svg.match(/^<svg\b[^>]*\swidth="(\d+)" height="(\d+)"/);
  return { width: Number(m[1]), height: Number(m[2]) };
};

test("wrapText breaks at spaces, keeps every word, and cuts a word longer than a line", () => {
  assert.deepEqual(P.wrapText("Know today's pickups by nine", 12), ["Know today's", "pickups by", "nine"]);
  assert.deepEqual(P.wrapText("  one   two ", 40), ["one two"]);
  assert.deepEqual(P.wrapText("abcdefghij", 4), ["abcd", "efgh", "ij"]);
  assert.deepEqual(P.wrapText("", 10), []);
  for (const line of P.wrapText("a ".repeat(200) + "supercalifragilistic", 15)) assert.ok(line.length <= 15, line);
});

test("cardSvg escapes every piece of text and stays a single well-formed svg", () => {
  const s = P.normalize({ personas: [{ label: "A & B <x>", role: '"Boss"', quote: "It's <b>", goals: ["<img src=x onerror=alert(1)>"], says: ["x < y & z"] }] });
  const svg = P.cardSvg(s, 0);
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="\d+" height="\d+"/);
  assert.match(svg, /<\/svg>$/);
  assert.equal((svg.match(/<svg\b/g) || []).length, 1);
  assert.doesNotMatch(svg, /<img|<b>|<x>|onerror=alert\(1\)>/);
  assert.match(svg, /A &amp; B &lt;x&gt;/);
  assert.match(svg, /&quot;Boss&quot;/);
  assert.match(svg, /x &lt; y &amp; z/);
  assert.equal(P.escapeXML("a\u0001b<"), "ab&lt;");
});

test("cardSvg draws the persona's name, initials, sections and empathy map", () => {
  const svg = P.cardSvg(full(), 0);
  for (const t of ["Busy store manager", ">BS<", "Runs a store", "Based on:", "6 interviews", "No time.", "Context:", "Goals", "Frustrations",
    "Tasks", "Tools used", "Behaviours", "Empathy map", "SAYS", "THINKS", "DOES", "FEELS", "PAINS", "GAINS", "Calm mornings"]) {
    assert.ok(svg.includes(t), t);
  }
  assert.ok(svg.includes(P.CARD_COLOURS.link) && svg.includes(P.CARD_COLOURS.says) && svg.includes(P.CARD_COLOURS.okBg));
  const blank = P.cardSvg(P.blankSet(), 0);
  assert.match(blank, /not recorded yet/);
  assert.match(blank, /Nothing yet/);
});

test("cardSvg picks the persona by index and grows taller with more content and longer text", () => {
  const two = P.normalize({ personas: [{ label: "First" }, { label: "Second one" }] });
  assert.match(P.cardSvg(two, 1), /Second one/);
  assert.doesNotMatch(P.cardSvg(two, 1), />First</);
  const base = svgSize(P.cardSvg(full(), 0));
  assert.equal(base.width, 900);
  const more = full();
  more.personas[0].goals = Array.from({ length: 12 }, (_, n) => `Goal number ${n + 1}`);
  assert.ok(svgSize(P.cardSvg(more, 0)).height > base.height);
  const long = full();
  long.personas[0].quote = "word ".repeat(70);
  long.personas[0].says = ["a long thing they said ".repeat(10)];
  assert.ok(svgSize(P.cardSvg(long, 0)).height > base.height);
  // A narrower card wraps more, so it's taller.
  assert.ok(svgSize(P.cardSvg(long, 0, { width: 500 })).height > svgSize(P.cardSvg(long, 0)).height);
});

test("the export has a Download PNG button that draws the card being edited", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  assert.match(html, /id="download">Download<\/button>\s*<button type="button" id="download-png">Download PNG<\/button>/);
  assert.match(app, /P\.cardSvg\(set, current\)/);
  assert.match(app, /AvinashImage\.toPng\(markup, \{ scale: 2 \}\)/);
  assert.match(app, /AvinashImage\.download\(blob, AvinashImage\.fileName\(/);
});
