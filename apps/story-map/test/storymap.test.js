// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../src/storymap.js");
const { SAMPLES } = require("../src/samples.js");

const grocery = () => M.normalize(SAMPLES.find((s) => s.id === "online-grocery").map);
const booking = () => M.normalize(SAMPLES.find((s) => s.id === "appointment-booking").map);

function small() {
  return M.normalize({
    name: "Shop",
    releases: [{ id: "r1", name: "MVP" }, { id: "r2", name: "Release 2" }],
    activities: [
      { name: "Find", steps: [{ name: "Search", stories: [{ text: "Search by name", release: "r1" }, { text: "Filters", release: "r2" }] }, { name: "Browse", stories: [] }] },
      { name: "Buy", steps: [{ name: "Pay", stories: [{ text: "Pay by card", release: "r2" }] }] },
    ],
  });
}

test("blank map has one activity, one step and two releases", () => {
  const m = M.blankMap();
  assert.equal(m.activities.length, 1);
  assert.equal(m.activities[0].steps.length, 1);
  assert.deepEqual(m.releases.map((r) => r.name), ["MVP", "Release 2"]);
});

test("normalize tolerates junk", () => {
  const m = M.normalize(null);
  assert.deepEqual(m, { name: "", releases: [], activities: [], backlog: "jira" });
  const n = M.normalize({ activities: [null, 3, { name: "  A  ", steps: "x" }], releases: "no" });
  assert.equal(n.activities.length, 1);
  assert.equal(n.activities[0].name, "A");
  assert.deepEqual(n.activities[0].steps, []);
});

test("normalize turns unknown releases into not planned", () => {
  const m = M.normalize({ releases: [{ id: "r1", name: "MVP" }], activities: [{ name: "A", steps: [{ name: "S", stories: [{ text: "x", release: "zz" }] }] }] });
  assert.equal(m.activities[0].steps[0].stories[0].release, M.UNPLANNED);
});

test("normalize accepts plain strings as stories", () => {
  const m = M.normalize({ releases: [], activities: [{ name: "A", steps: [{ name: "S", stories: ["one"] }] }] });
  assert.deepEqual(m.activities[0].steps[0].stories[0], { text: "one", release: "" });
});

test("normalize fixes duplicate and missing release ids", () => {
  const m = M.normalize({ releases: [{ id: "r1", name: "A" }, { id: "r1", name: "B" }, { name: "C" }], activities: [] });
  const ids = m.releases.map((r) => r.id);
  assert.equal(new Set(ids).size, 3);
});

test("normalize caps lists and text length", () => {
  const m = M.normalize({ releases: Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, name: "x" })), activities: Array.from({ length: 50 }, () => ({ name: "a".repeat(500), steps: [] })) });
  assert.equal(m.releases.length, M.MAX_RELEASES);
  assert.equal(m.activities.length, M.MAX_ACTIVITIES);
  assert.equal(m.activities[0].name.length, 120);
});

test("changes don't touch the map passed in", () => {
  const m = small();
  const before = JSON.stringify(m);
  M.addActivity(m, "x");
  M.removeStep(m, 0, 0);
  M.setStoryRelease(m, 0, 0, 0, "r2");
  M.removeRelease(m, 0);
  assert.equal(JSON.stringify(m), before);
});

test("addActivity adds one with an empty step", () => {
  const m = M.addActivity(small(), "Return");
  assert.equal(m.activities.length, 3);
  assert.equal(m.activities[2].name, "Return");
  assert.equal(m.activities[2].steps.length, 1);
});

test("addActivity stops at the limit", () => {
  let m = M.normalize({ releases: [], activities: [] });
  for (let i = 0; i < M.MAX_ACTIVITIES + 3; i++) m = M.addActivity(m);
  assert.equal(m.activities.length, M.MAX_ACTIVITIES);
});

test("removeActivity and moveActivity", () => {
  const m = small();
  assert.deepEqual(M.moveActivity(m, 0, 1).activities.map((a) => a.name), ["Buy", "Find"]);
  assert.deepEqual(M.moveActivity(m, 0, -1).activities.map((a) => a.name), ["Find", "Buy"]);
  assert.deepEqual(M.removeActivity(m, 0).activities.map((a) => a.name), ["Buy"]);
  assert.equal(M.removeActivity(m, 9).activities.length, 2);
});

test("addStep and removeStep", () => {
  const m = M.addStep(small(), 1, "Receipt");
  assert.deepEqual(m.activities[1].steps.map((s) => s.name), ["Pay", "Receipt"]);
  assert.deepEqual(M.removeStep(m, 1, 0).activities[1].steps.map((s) => s.name), ["Receipt"]);
  assert.equal(M.addStep(m, 7).activities.length, 2);
});

test("moveStep swaps within an activity", () => {
  const m = M.moveStep(small(), 0, 0, 1);
  assert.deepEqual(m.activities[0].steps.map((s) => s.name), ["Browse", "Search"]);
});

test("moveStep crosses into the next activity at the edge", () => {
  const m = M.moveStep(small(), 0, 1, 1);
  assert.deepEqual(m.activities[0].steps.map((s) => s.name), ["Search"]);
  assert.deepEqual(m.activities[1].steps.map((s) => s.name), ["Browse", "Pay"]);
});

test("moveStep crosses into the previous activity at the edge", () => {
  const m = M.moveStep(small(), 1, 0, -1);
  assert.deepEqual(m.activities[0].steps.map((s) => s.name), ["Search", "Browse", "Pay"]);
  assert.equal(m.activities[1].steps.length, 0);
});

test("moveStep does nothing at the very ends", () => {
  const m = small();
  assert.deepEqual(M.moveStep(m, 0, 0, -1), m);
  assert.deepEqual(M.moveStep(m, 1, 0, 1), m);
});

test("addStory puts the story in the given release", () => {
  const m = M.addStory(small(), 0, 1, "Browse by aisle", "r1");
  assert.deepEqual(m.activities[0].steps[1].stories, [{ text: "Browse by aisle", release: "r1" }]);
});

test("addStory with an unknown release leaves it not planned", () => {
  const m = M.addStory(small(), 0, 1, "x", "nope");
  assert.equal(m.activities[0].steps[1].stories[0].release, "");
});

test("addStory stops at the limit", () => {
  let m = small();
  for (let i = 0; i < M.MAX_STORIES + 5; i++) m = M.addStory(m, 0, 1, `s${i}`, "r1");
  assert.equal(m.activities[0].steps[1].stories.length, M.MAX_STORIES);
});

test("removeStory and setStoryText", () => {
  let m = M.setStoryText(small(), 0, 0, 1, "  Filter by price ");
  assert.equal(m.activities[0].steps[0].stories[1].text, "Filter by price");
  m = M.removeStory(m, 0, 0, 0);
  assert.deepEqual(m.activities[0].steps[0].stories.map((x) => x.text), ["Filter by price"]);
});

test("setStoryRelease", () => {
  const m = M.setStoryRelease(small(), 1, 0, 0, "r1");
  assert.equal(m.activities[1].steps[0].stories[0].release, "r1");
  assert.equal(M.setStoryRelease(m, 1, 0, 0, "").activities[1].steps[0].stories[0].release, "");
});

test("moveStory moves up and down within the step", () => {
  const out = M.moveStory(small(), 0, 0, 1, -1);
  assert.deepEqual(out.map.activities[0].steps[0].stories.map((x) => x.text), ["Filters", "Search by name"]);
  assert.deepEqual(out.at, { a: 0, s: 0, i: 0 });
  const stay = M.moveStory(small(), 0, 0, 0, -1);
  assert.deepEqual(stay.at, { a: 0, s: 0, i: 0 });
});

test("moveStoryAcross moves to the next step and keeps the release", () => {
  const out = M.moveStoryAcross(small(), 0, 0, 0, 1);
  assert.deepEqual(out.map.activities[0].steps[1].stories, [{ text: "Search by name", release: "r1" }]);
  assert.deepEqual(out.at, { a: 0, s: 1, i: 0 });
});

test("moveStoryAcross crosses activities", () => {
  const out = M.moveStoryAcross(small(), 0, 1, 0, 1);
  assert.deepEqual(out.at, { a: 0, s: 1, i: 0 }, "no story at that index, nothing moves");
  const moved = M.moveStoryAcross(M.addStory(small(), 0, 1, "Aisles", "r1"), 0, 1, 0, 1);
  assert.deepEqual(moved.at, { a: 1, s: 0, i: 1 });
  assert.equal(moved.map.activities[1].steps[0].stories[1].text, "Aisles");
});

test("moveStoryAcross does nothing at the ends", () => {
  const out = M.moveStoryAcross(small(), 0, 0, 0, -1);
  assert.deepEqual(out.at, { a: 0, s: 0, i: 0 });
  assert.deepEqual(out.map, small());
});

test("shiftStoryRelease walks through releases then not planned", () => {
  let m = small();
  m = M.shiftStoryRelease(m, 0, 0, 0, 1);
  assert.equal(M.storyAt(m, 0, 0, 0).release, "r2");
  m = M.shiftStoryRelease(m, 0, 0, 0, 1);
  assert.equal(M.storyAt(m, 0, 0, 0).release, "");
  m = M.shiftStoryRelease(m, 0, 0, 0, 1);
  assert.equal(M.storyAt(m, 0, 0, 0).release, "", "stays at the end");
  m = M.shiftStoryRelease(M.shiftStoryRelease(m, 0, 0, 0, -1), 0, 0, 0, -1);
  assert.equal(M.storyAt(m, 0, 0, 0).release, "r1");
  assert.equal(M.storyAt(M.shiftStoryRelease(m, 0, 0, 0, -1), 0, 0, 0).release, "r1");
});

test("addRelease picks a fresh id and a default name", () => {
  const m = M.addRelease(small());
  assert.equal(m.releases.length, 3);
  assert.equal(m.releases[2].name, "Release 3");
  assert.equal(new Set(m.releases.map((r) => r.id)).size, 3);
});

test("addRelease after a removal doesn't reuse a live id", () => {
  let m = M.removeRelease(small(), 0);
  m = M.addRelease(m, "Next");
  assert.equal(new Set(m.releases.map((r) => r.id)).size, m.releases.length);
});

test("addRelease stops at the limit", () => {
  let m = small();
  for (let i = 0; i < 20; i++) m = M.addRelease(m);
  assert.equal(m.releases.length, M.MAX_RELEASES);
});

test("removeRelease sends its stories to not planned", () => {
  const m = M.removeRelease(small(), 0);
  assert.equal(M.storyAt(m, 0, 0, 0).release, "");
  assert.equal(M.storyAt(m, 0, 0, 1).release, "r2");
});

test("moveRelease and renameRelease", () => {
  let m = M.moveRelease(small(), 1, -1);
  assert.deepEqual(m.releases.map((r) => r.name), ["Release 2", "MVP"]);
  m = M.renameRelease(m, 0, "Pilot");
  assert.equal(m.releases[0].name, "Pilot");
  assert.deepEqual(M.moveRelease(m, 0, -1).releases, m.releases);
});

test("labels fall back to numbers", () => {
  const m = M.normalize({ releases: [{ id: "r1", name: "" }], activities: [{ name: "", steps: [{ name: "", stories: [] }] }] });
  assert.equal(M.activityLabel(m, 0), "Activity 1");
  assert.equal(M.stepLabel(m, 0, 0), "Step 1");
  assert.equal(M.releaseLabel(m, "r1"), "Release 1");
  assert.equal(M.releaseLabel(m, ""), "Not planned yet");
  assert.equal(M.releaseLabel(m, "zz"), "Not planned yet");
});

test("flatSteps and allStories", () => {
  const m = small();
  assert.deepEqual(M.flatSteps(m), [{ a: 0, s: 0 }, { a: 0, s: 1 }, { a: 1, s: 0 }]);
  assert.equal(M.allStories(m).length, 3);
});

test("releaseSummary counts stories and activities per release", () => {
  const sum = M.releaseSummary(small());
  assert.equal(sum.total, 3);
  assert.deepEqual(sum.rows.map((r) => [r.name, r.stories, r.activities]), [["MVP", 1, 1], ["Release 2", 2, 2], ["Not planned yet", 0, 0]]);
  assert.ok(Math.abs(sum.rows[1].share - 2 / 3) < 1e-9);
});

test("releaseSummary leaves out stories with no text", () => {
  const m = M.addStory(small(), 0, 1, "", "r1");
  assert.equal(M.releaseSummary(m).total, 3);
});

test("releaseSummary of an empty map", () => {
  const sum = M.releaseSummary(M.normalize({}));
  assert.equal(sum.total, 0);
  assert.equal(sum.rows.length, 1);
  assert.equal(sum.rows[0].share, 0);
});

test("skeletonHoles finds activities with nothing in the first release", () => {
  assert.deepEqual(M.skeletonHoles(small()), [1]);
  assert.deepEqual(M.skeletonHoles(M.setStoryRelease(small(), 1, 0, 0, "r1")), []);
});

test("skeletonHoles follows the release order", () => {
  const m = M.moveRelease(small(), 1, -1);
  assert.deepEqual(M.skeletonHoles(m), []);
});

test("skeletonHoles is empty with no releases", () => {
  assert.deepEqual(M.skeletonHoles(M.normalize({ activities: [{ name: "A", steps: [] }] })), []);
});

test("check flags a hole as an error", () => {
  const r = M.check(small());
  const hole = r.issues.find((x) => x.code === "skeleton-hole");
  assert.equal(hole.level, "error");
  assert.equal(hole.activity, 1);
  assert.match(hole.text, /^Buy has nothing in MVP/);
});

test("check notes empty steps, unplanned stories and empty releases", () => {
  let m = M.addStory(small(), 0, 0, "Saved lists", "");
  m = M.addRelease(m, "Later");
  const codes = M.check(m).issues.map((x) => x.code);
  assert.ok(codes.includes("empty-step"));
  assert.ok(codes.includes("unplanned"));
  assert.ok(codes.includes("empty-release"));
});

test("check warns about unnamed items and duplicates", () => {
  let m = M.addActivity(small());
  m = M.addStory(m, 0, 1, "search BY name", "r1");
  const codes = M.check(m).issues.map((x) => x.code);
  assert.ok(codes.includes("unnamed-activity"));
  assert.ok(codes.includes("unnamed-step"));
  assert.ok(codes.includes("duplicate"));
});

test("check with no activities or no releases", () => {
  assert.equal(M.check(M.normalize({})).issues[0].code, "no-activities");
  const m = M.normalize({ activities: [{ name: "A", steps: [{ name: "S", stories: ["x"] }] }] });
  assert.ok(M.check(m).issues.some((x) => x.code === "no-releases"));
});

test("summaryLine", () => {
  assert.equal(M.summaryLine(M.normalize({})), "Nothing to check yet.");
  assert.equal(M.summaryLine(small()), "1 hole in the first release.");
  assert.equal(M.summaryLine(booking()), "The first release covers every activity.");
});

test("count says stories, not storys", () => {
  assert.equal(M.count(1, "story"), "1 story");
  assert.equal(M.count(2, "story"), "2 stories");
  assert.equal(M.count(0, "hole"), "0 holes");
});

test("toCSV has one row per story", () => {
  const csv = M.toCSV(small());
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Activity,Step,Story,Release");
  assert.equal(lines.length, 4);
  assert.equal(lines[1], "Find,Search,Search by name,MVP");
});

test("toCSV quotes and guards formulas", () => {
  assert.equal(M.csvCell('say "hi", ok'), '"say ""hi"", ok"');
  assert.equal(M.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(M.csvCell("-1"), "'-1");
  assert.equal(M.csvCell(null), "");
});

test("toCSV of an empty map is just the header", () => {
  assert.equal(M.toCSV(M.normalize({})), "Activity,Step,Story,Release\r\n");
});

test("toMarkdown groups by release, then activity", () => {
  const md = M.toMarkdown(small());
  assert.match(md, /^# Shop\n/);
  assert.match(md, /\*\*Backbone:\*\* Find \(Search, Browse\) → Buy \(Pay\)/);
  assert.match(md, /## MVP \(1 story\)\n\n### Find\n\n- \*\*Search:\*\* Search by name/);
  assert.match(md, /## Release 2 \(2 stories\)/);
  assert.match(md, /> Missing from this release: Buy\./);
  assert.ok(!md.includes("Not planned yet"), "no empty unplanned section");
});

test("toMarkdown lists unplanned stories and escapes", () => {
  const m = M.addStory(small(), 0, 1, "Use *stars* | pipes", "");
  const md = M.toMarkdown(m);
  assert.match(md, /## Not planned yet \(1 story\)/);
  assert.ok(md.includes("Use \\*stars\\* \\| pipes"));
});

test("toMarkdown of an empty map", () => {
  const md = M.toMarkdown(M.normalize({}));
  assert.match(md, /^# Story map/);
  assert.match(md, /none yet/);
});

test("every sample loads, has ids and labels, and exports", () => {
  const ids = new Set();
  for (const s of SAMPLES) {
    assert.ok(s.id && s.label);
    assert.ok(!ids.has(s.id));
    ids.add(s.id);
    const m = M.normalize(s.map);
    assert.deepEqual(m, M.normalize(JSON.parse(JSON.stringify(m))));
    assert.ok(M.allStories(m).length >= 10);
    assert.ok(M.toCSV(m).split("\r\n").length > 10);
    assert.ok(M.toMarkdown(m).includes("## MVP"));
    for (const x of M.allStories(m)) assert.notEqual(x.story.release, undefined);
  }
});

test("the grocery sample has a hole at Get the delivery", () => {
  const m = grocery();
  assert.deepEqual(M.skeletonHoles(m).map((a) => M.activityLabel(m, a)), ["Get the delivery"]);
});

test("the booking sample has no hole and some unplanned stories", () => {
  const m = booking();
  assert.deepEqual(M.skeletonHoles(m), []);
  assert.ok(M.releaseSummary(m).rows.find((r) => r.id === "").stories > 0);
});

// ---------------------------------------------------------------------------
// The hole flag and the checks' "Go to" targets

test("holeLabel follows the first release's name", () => {
  assert.equal(M.holeLabel(small()), "Nothing in MVP");
  assert.equal(M.holeLabel(M.renameRelease(small(), 0, "Pilot")), "Nothing in Pilot");
  assert.equal(M.holeLabel(M.renameRelease(small(), 0, "")), "Nothing in Release 1");
  assert.equal(M.holeLabel(M.normalize({ activities: [] })), "");
});

test("a hole links to the activity's first-release + Story button", () => {
  const m = grocery();
  const hole = M.check(m).issues.find((x) => x.code === "skeleton-hole");
  assert.equal(hole.activity, 3);
  assert.deepEqual(M.issueTarget(m, hole), { id: "add-3-0-r1", label: "Go to Get the delivery in MVP" });
});

test("a hole in an activity with no steps links to its + Step button", () => {
  const m = M.normalize({ releases: [{ id: "r1", name: "MVP" }], activities: [{ name: "A", steps: [] }] });
  const hole = M.check(m).issues.find((x) => x.code === "skeleton-hole");
  assert.deepEqual(M.issueTarget(m, hole), { id: "act-0-step-add", label: "Go to A" });
});

test("each check about one place links to the control to fix", () => {
  let m = M.addActivity(small());
  m = M.addStory(m, 0, 1, "search BY name", "r1");
  m = M.addStory(m, 1, 0, "Gift cards", "");
  m = M.addRelease(m, "Later");
  const issues = M.check(m).issues;
  const target = (code) => M.issueTarget(m, issues.find((x) => x.code === code));
  assert.equal(target("unnamed-activity").id, "act-2");
  assert.equal(target("unnamed-step").id, "step-2-0");
  assert.equal(target("empty-step").id, "add-2-0-r1");
  assert.equal(target("empty-release").id, "add-0-0-r3");
  assert.equal(target("empty-release").label, "Go to Later");
  assert.equal(target("unplanned").id, "story-1-0-1-rel");
  assert.equal(target("duplicate").id, "story-0-1-0");
});

test("a step with no stories and no releases links to its Not planned yet + Story", () => {
  const m = M.normalize({ activities: [{ name: "A", steps: [{ name: "S", stories: [] }] }] });
  const empty = M.check(m).issues.find((x) => x.code === "empty-step");
  assert.equal(M.issueTarget(m, empty).id, "add-0-0-none");
});

test("checks about the whole map have no target", () => {
  const none = M.normalize({});
  assert.equal(M.issueTarget(none, M.check(none).issues[0]), null);
  const noRel = M.normalize({ activities: [{ name: "A", steps: [{ name: "S", stories: ["x"] }] }] });
  assert.equal(M.issueTarget(noRel, M.check(noRel).issues.find((x) => x.code === "no-releases")), null);
});

// ---------------------------------------------------------------------------
// Copy formatted

test("escapeHTML escapes markup and quotes", () => {
  assert.equal(M.escapeHTML(`<b>"Tom" & 'Jo'</b>`), "&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jo&#39;&lt;/b&gt;");
  assert.equal(M.escapeHTML(null), "");
});

test("toTSV has a header and one tab-separated row per story, in release order", () => {
  const lines = M.toTSV(small()).split("\r\n");
  assert.deepEqual(lines, [
    "Release\tActivity\tStep\tStory",
    "MVP\tFind\tSearch\tSearch by name",
    "Release 2\tFind\tSearch\tFilters",
    "Release 2\tBuy\tPay\tPay by card",
    "",
  ]);
});

test("toTSV lists unplanned stories last and keeps tabs and line breaks out of cells", () => {
  const m = {
    name: "", releases: [{ id: "r1", name: "M\tV\nP" }],
    activities: [{ name: "A", steps: [{ name: "S", stories: [{ text: "later", release: "" }, { text: "one\ttwo\r\nthree", release: "r1" }] }] }],
  };
  const lines = M.toTSV(m).trim().split("\r\n");
  assert.equal(lines[1], "M V P\tA\tS\tone two three");
  assert.equal(lines[2], "Not planned yet\tA\tS\tlater");
  for (const line of lines) assert.equal(line.split("\t").length, 4);
});

test("toTSV and toCSV never start with a byte order mark", () => {
  assert.notEqual(M.toTSV(grocery()).charCodeAt(0), 0xfeff);
  assert.notEqual(M.toCSV(grocery()).charCodeAt(0), 0xfeff);
});

test("toHTML builds a heading, a bordered table and the missing note", () => {
  const html = M.toHTML(grocery());
  assert.match(html, /^<h2>Online grocery ordering<\/h2>/);
  assert.match(html, /<table style="border-collapse:collapse">/);
  assert.equal((html.match(/<th /g) || []).length, 4);
  assert.equal((html.match(/<tr>/g) || []).length, M.toTSV(grocery()).trim().split("\r\n").length);
  assert.match(html, /border:1px solid/);
  assert.match(html, /<strong>Missing from MVP:<\/strong> Get the delivery\./);
});

test("toHTML escapes every piece of typed text", () => {
  const m = M.normalize({
    name: `<script>alert("x")</script>`,
    releases: [{ id: "r1", name: "R & D" }],
    activities: [{ name: "<i>A</i>", steps: [{ name: "S's", stories: [{ text: `<img src=x onerror="y">`, release: "r1" }] }] }],
  });
  const html = M.toHTML(m);
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<i>"));
  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.match(html, /R &amp; D/);
  assert.match(html, /S&#39;s/);
});

test("toHTML of a map with no stories says so", () => {
  const html = M.toHTML(M.blankMap());
  assert.match(html, /<p>No stories yet\.<\/p>/);
  assert.ok(!html.includes("<table"));
});
