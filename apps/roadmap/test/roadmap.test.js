// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/roadmap.js");
const { SAMPLES } = require("../src/samples.js");

const sample = (id) => R.normalize(SAMPLES.find((s) => s.id === id).roadmap);
const kinds = (res) => res.issues.map((x) => x.kind);
const item = (title, column, theme, outcome, confidence) => ({ title, column, theme, outcome, confidence: confidence || "high" });
const map = (items, themes) => ({ name: "", themes: themes || [{ id: "t1", name: "Goal" }], items });

test("blankRoadmap has one theme and one empty item in Now", () => {
  const m = R.blankRoadmap();
  assert.equal(m.themes.length, 1);
  assert.equal(m.items.length, 1);
  assert.equal(m.items[0].column, "now");
  assert.equal(m.items[0].theme, "t1");
});

test("column accepts any case and falls back to Later", () => {
  assert.equal(R.column("NOW"), "now");
  assert.equal(R.column(" next "), "next");
  assert.equal(R.column("soon"), "later");
  assert.equal(R.column(null), "later");
});

test("confidence accepts short forms and falls back to medium", () => {
  assert.equal(R.confidence("High"), "high");
  assert.equal(R.confidence("l"), "low");
  assert.equal(R.confidence("med"), "medium");
  assert.equal(R.confidence("maybe"), "medium");
});

test("outcomeText strips a leading so that", () => {
  assert.equal(R.outcomeText("so that customers can pay"), "customers can pay");
  assert.equal(R.outcomeText("So that: customers can pay"), "customers can pay");
  assert.equal(R.outcomeText("  customers   can pay "), "customers can pay");
  assert.equal(R.outcomeText("so thatcher"), "so thatcher");
});

test("normalize drops junk and unknown theme links", () => {
  const m = R.normalize({ name: 5, themes: [null, { id: "t1", name: " A " }], items: ["x", { title: "Y", theme: "nope", column: "next" }] });
  assert.equal(m.name, "5");
  assert.deepEqual(m.themes, [{ id: "t1", name: "A" }]);
  assert.equal(m.items.length, 1);
  assert.equal(m.items[0].theme, "");
  assert.equal(m.items[0].column, "next");
});

test("normalize gives duplicate or missing theme ids a fresh id", () => {
  const m = R.normalize({ themes: [{ id: "t1", name: "a" }, { id: "t1", name: "b" }, { name: "c" }], items: [] });
  const ids = m.themes.map((t) => t.id);
  assert.equal(new Set(ids).size, 3);
  assert.equal(ids[0], "t1");
});

test("normalize caps themes and items", () => {
  const themes = Array.from({ length: 20 }, (_, i) => ({ id: `t${i + 1}`, name: `T${i}` }));
  const items = Array.from({ length: 300 }, () => ({ title: "x" }));
  const m = R.normalize({ themes, items });
  assert.equal(m.themes.length, R.MAX_THEMES);
  assert.equal(m.items.length, R.MAX_ITEMS);
});

test("normalize of nothing is an empty roadmap", () => {
  assert.deepEqual(R.normalize(null), { name: "", themes: [], items: [], grouped: false });
  assert.deepEqual(R.normalize([]), { name: "", themes: [], items: [], grouped: false });
});

test("normalize keeps the Group by theme choice and only a real true turns it on", () => {
  assert.equal(R.normalize({ grouped: true }).grouped, true);
  assert.equal(R.normalize({ grouped: "yes" }).grouped, false);
  assert.equal(R.normalize({ themes: [], items: [] }).grouped, false);
  assert.equal(R.blankRoadmap().grouped, false);
});

test("addTheme picks the next free id and stops at the limit", () => {
  let m = R.addTheme(R.blankRoadmap(), "Second");
  assert.equal(m.themes[1].id, "t2");
  assert.equal(m.themes[1].name, "Second");
  for (let i = 0; i < 20; i++) m = R.addTheme(m);
  assert.equal(m.themes.length, R.MAX_THEMES);
});

test("removeTheme keeps its items with no theme", () => {
  const m = R.removeTheme(map([item("a", "now", "t1", "x")]), 0);
  assert.equal(m.themes.length, 0);
  assert.equal(m.items[0].theme, "");
  assert.equal(m.items[0].title, "a");
});

test("moveTheme swaps and ignores moves off the end", () => {
  const two = map([], [{ id: "t1", name: "A" }, { id: "t2", name: "B" }]);
  assert.deepEqual(R.moveTheme(two, 0, 1).themes.map((t) => t.name), ["B", "A"]);
  assert.deepEqual(R.moveTheme(two, 0, -1).themes.map((t) => t.name), ["A", "B"]);
});

test("addItem uses the first theme and given fields", () => {
  const m = R.addItem(R.blankRoadmap(), { column: "next", title: "New" });
  assert.equal(m.items.length, 2);
  assert.deepEqual(m.items[1], { title: "New", column: "next", theme: "t1", outcome: "", confidence: "medium" });
});

test("removeItem and moveItem", () => {
  const m = map([item("a", "now", "t1", "x"), item("b", "now", "t1", "y")]);
  assert.deepEqual(R.moveItem(m, 1, -1).items.map((i) => i.title), ["b", "a"]);
  assert.deepEqual(R.moveItem(m, 1, 1).items.map((i) => i.title), ["a", "b"]);
  assert.deepEqual(R.removeItem(m, 0).items.map((i) => i.title), ["b"]);
  assert.equal(R.removeItem(m, 9).items.length, 2);
});

test("setItem changes one field and normalizes it", () => {
  const m = map([item("a", "now", "t1", "x")]);
  assert.equal(R.setItem(m, 0, "column", "LATER").items[0].column, "later");
  assert.equal(R.setItem(m, 0, "outcome", "so that it works").items[0].outcome, "it works");
  assert.equal(R.setItem(m, 0, "theme", "nope").items[0].theme, "");
  assert.deepEqual(R.setItem(m, 0, "colour", "red"), R.normalize(m));
});

test("functions don't change their input", () => {
  const m = map([item("a", "now", "t1", "x")]);
  const copy = JSON.parse(JSON.stringify(m));
  R.addItem(m);
  R.removeTheme(m, 0);
  R.setItem(m, 0, "title", "b");
  R.check(m);
  assert.deepEqual(m, copy);
});

test("themeLabel and themeSlot", () => {
  const m = map([], [{ id: "t1", name: "" }, { id: "t2", name: "Speed" }]);
  assert.equal(R.themeLabel(m, "t1"), "Theme 1");
  assert.equal(R.themeLabel(m, "t2"), "Speed");
  assert.equal(R.themeLabel(m, ""), "No theme");
  assert.equal(R.themeSlot(m, "t2"), 2);
  assert.equal(R.themeSlot(m, ""), 0);
});

test("board puts items in their columns and skips empty rows", () => {
  const b = R.board(map([item("a", "now", "t1", "x"), item("", "next", "t1", ""), item("c", "later", "t1", "z")]));
  assert.equal(b.now.length, 1);
  assert.equal(b.next.length, 0);
  assert.equal(b.later[0].index, 2);
});

test("groupByTheme follows theme order and puts no theme last", () => {
  const m = map([item("a", "now", "", "x"), item("b", "now", "t2", "x"), item("c", "now", "t1", "x")],
    [{ id: "t1", name: "One" }, { id: "t2", name: "Two" }]);
  const groups = R.groupByTheme(m, R.board(m).now);
  assert.deepEqual(groups.map((g) => g.label), ["One", "Two", "No theme"]);
});

test("columnCounts", () => {
  assert.deepEqual(R.columnCounts(sample("customer-portal")), { now: 6, next: 2, later: 2 });
});

test("looksLikeFeatureList needs three or more things", () => {
  assert.equal(R.looksLikeFeatureList("Calendar sync, push alerts and dark mode"), true);
  assert.equal(R.looksLikeFeatureList("Search / filter / sort"), true);
  assert.equal(R.looksLikeFeatureList("Search and filter orders"), false);
  assert.equal(R.looksLikeFeatureList("Order tracking page"), false);
  assert.equal(R.looksLikeFeatureList(""), false);
});

test("describesOutput spots outcomes that restate the work", () => {
  assert.equal(R.describesOutput("build a search box", "Search"), true);
  assert.equal(R.describesOutput("We launch the app", ""), true);
  assert.equal(R.describesOutput("Search", "search"), true);
  assert.equal(R.describesOutput("customers find answers without calling", "Search"), false);
  assert.equal(R.describesOutput("builders can log in", ""), false);
  assert.equal(R.describesOutput("", "x"), false);
});

test("a clean roadmap has no issues", () => {
  const res = R.check(map([item("Tracking", "now", "t1", "customers see where their order is")]));
  assert.deepEqual(res.issues, []);
  assert.equal(R.summaryLine(res), "All clear");
});

test("an empty roadmap has nothing to check", () => {
  const res = R.check({ themes: [], items: [] });
  assert.equal(res.counted, 0);
  assert.equal(R.summaryLine(res), "Nothing to check yet");
});

test("an item with no outcome is flagged on that item", () => {
  const res = R.check(map([item("Tracking", "now", "t1", "")]));
  assert.deepEqual(kinds(res), ["no-outcome"]);
  assert.equal(res.byItem[0][0].kind, "no-outcome");
});

test("an outcome that restates the work is flagged", () => {
  const res = R.check(map([item("Search", "now", "t1", "build a search box")]));
  assert.ok(kinds(res).includes("output-outcome"));
});

test("an item with an outcome but no name is flagged", () => {
  assert.ok(kinds(R.check(map([item("", "now", "t1", "people are happier")]))).includes("no-title"));
});

test("more than 5 in Now is flagged, 5 is fine", () => {
  const five = Array.from({ length: 5 }, (_, i) => item(`i${i}`, "now", "t1", "it helps"));
  assert.ok(!kinds(R.check(map(five))).includes("too-many-now"));
  const six = [...five, item("i6", "now", "t1", "it helps")];
  const res = R.check(map(six));
  assert.ok(kinds(res).includes("too-many-now"));
  assert.equal(res.now, 6);
});

test("the Now limit can be changed", () => {
  const three = Array.from({ length: 3 }, (_, i) => item(`i${i}`, "now", "t1", "it helps"));
  assert.ok(kinds(R.check(map(three), { maxNow: 2 })).includes("too-many-now"));
});

test("a theme with everything in Later is flagged", () => {
  const res = R.check(map([item("a", "later", "t1", "it helps")]));
  assert.deepEqual(kinds(res), ["idle-theme"]);
  assert.equal(res.issues[0].level, "warning");
});

test("a theme with no items gets a note", () => {
  const res = R.check(map([item("a", "now", "t1", "it helps")], [{ id: "t1", name: "A" }, { id: "t2", name: "B" }]));
  assert.deepEqual(kinds(res), ["empty-theme"]);
  assert.equal(res.issues[0].level, "info");
});

test("a feature-list name gets a note", () => {
  assert.ok(kinds(R.check(map([item("Sync, alerts, widgets", "next", "t1", "it helps")]))).includes("feature-list"));
});

test("an item with no theme gets a note only when themes exist", () => {
  assert.ok(kinds(R.check(map([item("a", "now", "t1", "x"), item("b", "now", "", "x")]))).includes("no-theme"));
  assert.ok(!kinds(R.check(map([item("b", "now", "", "x")], []))).includes("no-theme"));
});

test("low confidence in Now gets a note, in Later it doesn't", () => {
  assert.ok(kinds(R.check(map([item("a", "now", "t1", "x", "low")]))).includes("low-now"));
  assert.ok(!kinds(R.check(map([item("a", "now", "t1", "x"), item("b", "later", "t1", "x", "low")]))).includes("low-now"));
});

test("an unnamed theme in use gets a note", () => {
  assert.ok(kinds(R.check(map([item("a", "now", "t1", "x")], [{ id: "t1", name: "" }]))).includes("unnamed-theme"));
});

test("warnings come before notes", () => {
  const res = R.check(map([item("a", "now", "", "x"), item("b", "now", "t1", "")]));
  const levels = res.issues.map((x) => x.level);
  assert.deepEqual(levels, [...levels].sort((a, b) => (a === b ? 0 : a === "warning" ? -1 : 1)));
});

test("summaryLine counts things to fix and notes", () => {
  const res = R.check(map([item("a", "now", "", "x"), item("b", "now", "t1", "")]));
  assert.equal(R.summaryLine(res), "1 thing to fix, 1 note");
});

test("CSV has a header, so that, and guards formulas", () => {
  const csv = R.toCSV(map([item("=SUM(A1)", "now", "t1", "people, like, commas")]));
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Column,Theme,Item,Outcome,Confidence");
  assert.equal(lines[1], `Now,Goal,'=SUM(A1),"so that people, like, commas",High`);
});

test("CSV lists Now, then Next, then Later", () => {
  const csv = R.toCSV(map([item("c", "later", "t1", "x"), item("a", "now", "t1", "x"), item("b", "next", "t1", "x")]));
  assert.deepEqual(csv.trim().split("\r\n").slice(1).map((l) => l.split(",")[0]), ["Now", "Next", "Later"]);
});

test("Markdown has the three columns, outcomes and theme text", () => {
  const md = R.toMarkdown({ ...map([item("Tracking", "now", "t1", "customers see orders")]), name: "Portal" });
  assert.match(md, /^# Portal\n/);
  assert.match(md, /## Now\n\n- \*\*Tracking\*\*, so that customers see orders\. _Goal, High confidence_/);
  assert.match(md, /## Next\n\n_Nothing here yet\._/);
  assert.match(md, /## Later/);
});

test("Markdown grouped by theme uses theme headings", () => {
  const md = R.toMarkdown(map([item("a", "now", "t1", "x"), item("b", "now", "", "")]), { grouped: true });
  assert.match(md, /### Goal\n\n- \*\*a\*\*/);
  assert.match(md, /### No theme\n\n- \*\*b\*\* \(no outcome yet\)/);
});

test("Markdown follows the saved Group by theme choice unless told otherwise", () => {
  const m = { ...map([item("a", "now", "t1", "x")]), grouped: true };
  assert.match(R.toMarkdown(m), /### Goal/);
  assert.doesNotMatch(R.toMarkdown(m, { grouped: false }), /### Goal/);
  assert.doesNotMatch(R.toMarkdown({ ...m, grouped: false }), /### Goal/);
});

test("TSV has the CSV's columns, separated by tabs, with formulas guarded", () => {
  const tsv = R.toTSV(map([item("=SUM(A1)", "now", "t1", "people, like\tcommas")]));
  const lines = tsv.trim().split("\r\n");
  assert.equal(lines[0], "Column\tTheme\tItem\tOutcome\tConfidence");
  assert.deepEqual(lines[1].split("\t"), ["Now", "Goal", "'=SUM(A1)", "so that people, like commas", "High"]);
  assert.ok(!tsv.startsWith("\uFEFF"));
});

test("HTML copy has the name, three column headings and one list item per item", () => {
  const html = R.toHTML({ ...map([item("Tracking", "now", "t1", "customers see orders"), item("Search", "later", "", "")]), name: "Portal" });
  assert.match(html, /^<h2>Portal<\/h2>/);
  assert.deepEqual(html.match(/<h3>[^<]*<\/h3>/g), ["<h3>Now</h3>", "<h3>Next</h3>", "<h3>Later</h3>"]);
  assert.equal((html.match(/<li>/g) || []).length, 2);
  assert.match(html, /<li><strong>Tracking<\/strong>, so that customers see orders\. <em>Goal, High confidence<\/em><\/li>/);
  assert.match(html, /<h3>Next<\/h3>\n<p><em>Nothing here yet\.<\/em><\/p>/);
  assert.match(html, /Search<\/strong> \(no outcome yet\)/);
});

test("HTML copy groups by theme when the roadmap is grouped", () => {
  const html = R.toHTML({ ...map([item("a", "now", "t1", "x"), item("b", "now", "", "y")]), grouped: true });
  assert.match(html, /<h3>Now<\/h3>\n<h4>Goal<\/h4>\n<ul><li><strong>a<\/strong>/);
  assert.match(html, /<h4>No theme<\/h4>/);
});

test("HTML copy escapes everything typed", () => {
  const html = R.toHTML({ ...map([item("<script>alert(1)</script>", "now", "t1", "a & b \"q\" 'x'")], [{ id: "t1", name: "<b>Goal</b>" }]), name: "<img src=x onerror=1>" });
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<b>Goal"));
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /a &amp; b &quot;q&quot; &#39;x&#39;/);
  assert.match(html, /&lt;img src=x onerror=1&gt;/);
});

test("issueTarget points each check at the field to fix", () => {
  const m = map([item("", "now", "t1", "x"), item("b", "now", "", ""), item("c, d and e", "now", "t1", "build it", "low")], [{ id: "t1", name: "Goal" }, { id: "t2", name: "" }]);
  const res = R.check(m);
  const target = (kind, i) => R.issueTarget(m, res.issues.find((x) => x.kind === kind && (i === undefined || x.item === i)));
  assert.equal(target("no-title"), "item-0");
  assert.equal(target("no-outcome", 1), "item-1-outcome");
  assert.equal(target("output-outcome"), "item-2-outcome");
  assert.equal(target("feature-list"), "item-2");
  assert.equal(target("no-theme"), "item-1-theme");
  assert.equal(target("low-now"), "item-2-confidence");
  assert.equal(target("empty-theme"), "theme-1");
  assert.equal(R.issueTarget(m, { kind: "too-many-now" }), null);
  assert.equal(R.issueTarget(m, { kind: "idle-theme", theme: "gone" }), null);
});

test("Markdown escapes characters that would change the layout", () => {
  const md = R.toMarkdown(map([item("a*b|c", "now", "t1", "x_y")]));
  assert.ok(md.includes("a\\*b\\|c"));
  assert.ok(md.includes("x\\_y"));
});

test("withSoThat", () => {
  assert.equal(R.withSoThat("x"), "so that x");
  assert.equal(R.withSoThat(""), "");
});

for (const s of SAMPLES) {
  test(`sample ${s.id} is valid and has something for the checks to find`, () => {
    const m = sample(s.id);
    assert.deepEqual(R.normalize(s.roadmap), m);
    assert.equal(m.items.length, s.roadmap.items.length, "no item lost in normalize");
    const res = R.check(m);
    assert.ok(res.issues.some((x) => x.level === "warning"));
    assert.ok(R.toMarkdown(m).length > 100);
  });
}

test("customer-portal finds the overloaded Now, a missing outcome, a restated outcome and a stalled theme", () => {
  const k = kinds(R.check(sample("customer-portal")));
  for (const want of ["too-many-now", "no-outcome", "output-outcome", "idle-theme", "low-now"]) assert.ok(k.includes(want), want);
});

test("mobile-app finds a feature list, low confidence in Now and an item with no theme", () => {
  const k = kinds(R.check(sample("mobile-app")));
  for (const want of ["feature-list", "low-now", "no-theme", "no-outcome"]) assert.ok(k.includes(want), want);
  assert.ok(!k.includes("too-many-now"));
});

test("sample ids are unique and safe for links", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[\w-]+$/);
});

// --- The board as a picture

const svgSize = (svg) => {
  const m = svg.match(/^<svg[^>]*\swidth="(\d+)" height="(\d+)"/);
  return { width: Number(m[1]), height: Number(m[2]) };
};

test("wrapText breaks at spaces, keeps every word and cuts words longer than a line", () => {
  const lines = R.wrapText("so that customers find answers without calling the help desk", 20);
  assert.ok(lines.length > 1);
  assert.ok(lines.every((l) => l.length <= 20));
  assert.equal(lines.join(" "), "so that customers find answers without calling the help desk");
  const long = R.wrapText("Supercalifragilisticexpialidocious", 10);
  assert.deepEqual(long, ["Supercalif", "ragilistic", "expialidoc", "ious"]);
  assert.deepEqual(R.wrapText("", 10), []);
  assert.deepEqual(R.wrapText("  a   b  ", 10), ["a b"]);
});

test("boardSvg escapes every piece of typed text", () => {
  const svg = R.boardSvg({ ...map([item("<script>alert(1)</script>", "now", "t1", "a & b \"q\" 'x' <i>")], [{ id: "t1", name: "<b>Goal</b>" }]), name: "<img src=x onerror=1>" });
  assert.ok(!svg.includes("<script>"));
  assert.ok(!svg.includes("<b>"));
  assert.ok(!svg.includes("<img"));
  assert.ok(!svg.includes("<i>"));
  assert.match(svg, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(svg, /&lt;b&gt;Goal&lt;\/b&gt;/);
  assert.match(svg, /a &amp; b &quot;q&quot; &#39;x&#39;/);
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" /);
  assert.ok(svg.endsWith("</svg>"));
});

test("boardSvg wraps long titles and outcomes onto several lines inside the card", () => {
  const title = "A very long item name that keeps going well past the width of one card on the board";
  const svg = R.boardSvg(map([item(title, "next", "t1", "customers find answers on their own without calling or emailing the help desk")]));
  const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((x) => x[1]);
  const titleLines = texts.filter((s) => title.includes(s) && s.length > 3);
  assert.ok(titleLines.length >= 2, "the title wraps");
  assert.equal(titleLines.join(" "), title);
  assert.ok(texts.every((s) => s.length <= 60), "no line is wider than a card");
  assert.ok(texts.some((s) => s.startsWith("so that customers")));
});

test("boardSvg grows taller with more items and longer text, and shows every column", () => {
  const one = R.boardSvg(map([item("Search", "now", "t1", "fewer calls")]));
  const many = R.boardSvg(map(Array.from({ length: 8 }, (_, i) => item(`Item ${i}`, "now", "t1", "fewer calls"))));
  const longer = R.boardSvg(map([item("Search ".repeat(30), "now", "t1", "fewer calls ".repeat(30))]));
  assert.ok(svgSize(many).height > svgSize(one).height);
  assert.ok(svgSize(longer).height > svgSize(one).height);
  assert.equal(svgSize(many).width, svgSize(one).width);
  for (const label of [">Now<", ">Next<", ">Later<", ">Nothing here yet.<"]) assert.ok(one.includes(label));
  assert.ok(many.includes('fill="#9B2C24">8<'), "an overloaded Now count is shown in red");
});

test("boardSvg draws every sample, grouped or not, with the theme colours", () => {
  for (const s of SAMPLES) {
    for (const grouped of [false, true]) {
      const m = { ...R.normalize(s.roadmap), grouped };
      const svg = R.boardSvg(m);
      const size = svgSize(svg);
      assert.ok(size.width > 0 && size.height > 200);
      assert.ok(svg.includes("#23508A"), "the first theme's colour");
      for (const it of m.items.filter(R.isUsed)) {
        const first = R.wrapText(it.title, 1000)[0].split(" ")[0];
        assert.ok(svg.includes(R.esc(first)), `${s.id}: ${it.title}`);
      }
    }
  }
  assert.match(R.boardSvg(R.blankRoadmap()), /Roadmap/);
});
