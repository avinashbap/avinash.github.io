// Run with: node --test
// Bringing rows in (the import panel and hand-offs), the Backlog CSV, the
// template and the Customer returns sample.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const M = require("../src/storymap.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");
const Handoff = require("../../shared/handoff.js");
const Imp = require("../../shared/import.js");

const sample = (id) => M.normalize(SAMPLES.find((s) => s.id === id).map);
const names = (list) => list.map((x) => x.name);
const storiesOf = (m) => M.allStories(m).map((x) => [M.activityLabel(m, x.a), M.stepLabel(m, x.a, x.s), x.story.text, M.releaseLabel(m, x.story.release)]);

function mine() {
  return M.normalize({
    name: "Mine",
    releases: [{ id: "r1", name: "MVP" }, { id: "r2", name: "" }],
    activities: [
      { name: "Start a return", steps: [{ name: "Choose a reason", stories: [{ text: "Pick a reason", release: "r1" }] }] },
      { name: "", steps: [{ name: "", stories: [] }] },
    ],
  });
}

// ---------------------------------------------------------------------------
// Reading rows

test("readRows reads the map's own CSV header", () => {
  const { rows, skipped } = M.readRows("Activity,Step,Story,Release\r\nStart a return,Choose a reason,Pick a reason,MVP\r\n,,Get a label,\r\n");
  assert.deepEqual(rows, [
    { activity: "Start a return", step: "Choose a reason", story: "Pick a reason", release: "MVP" },
    { activity: "", step: "", story: "Get a label", release: "" },
  ]);
  assert.deepEqual(skipped, []);
});

test("readRows reads a Jira export: Summary, Epic Link and Fix Version/s", () => {
  const csv = [
    "Summary,Issue key,Issue Type,Status,Custom field (Epic Link),Fix Version/s,Sprint",
    "Download a prepaid label,RET-12,Story,To Do,Send the item back,1.0,Sprint 4",
    "Find the nearest drop-off point,RET-13,Story,Backlog,Send the item back,,",
  ].join("\n");
  const { rows } = M.readRows(csv);
  assert.deepEqual(rows[0], { activity: "Send the item back", step: "", story: "Download a prepaid label", release: "1.0" });
  assert.equal(rows[1].release, "");
});

test("readRows reads an Azure DevOps export: Title, Parent and the last part of Iteration Path", () => {
  const tsv = [
    "ID\tWork Item Type\tTitle\tState\tParent\tIteration Path",
    "4101\tUser Story\tApprove or refuse a refund over $500\tNew\tHandle exceptions\tReturns\\Sprint 3",
  ].join("\n");
  const { rows } = M.readRows(tsv);
  assert.deepEqual(rows[0], { activity: "Handle exceptions", step: "", story: "Approve or refuse a refund over $500", release: "Sprint 3" });
});

test("the import panel's fields map Jira and Azure DevOps headers", () => {
  const jira = Imp.guessColumns(["Issue key", "Summary", "Parent summary", "Parent", "Fix Version/s"], M.IMPORT_FIELDS);
  assert.deepEqual(jira.map, { parent: 2, step: -1, title: 1, release: 4 });
  const ado = Imp.guessColumns(["Work Item Type", "Title", "Iteration Path", "Area Path"], M.IMPORT_FIELDS);
  assert.deepEqual(ado.map, { parent: -1, step: -1, title: 1, release: 2 });
  const own = Imp.guessColumns(["Activity", "Step", "Story", "Release"], M.IMPORT_FIELDS);
  assert.deepEqual(own.map, { parent: 0, step: 1, title: 2, release: 3 });
  assert.equal(M.IMPORT_FIELDS.find((f) => f.key === "title").required, true);
});

test("readRows with no header takes the columns in order, and skips rows with no story", () => {
  const { rows, skipped } = M.readRows("Start a return\tFind the order\tSee orders delivered in the last 30 days\tMVP\nStart a return\tFind the order\t\tMVP\n");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].story, "See orders delivered in the last 30 days");
  assert.deepEqual(skipped, [{ line: 2, reason: "no story" }]);
});

test("fromRecords turns the panel's records into rows", () => {
  assert.deepEqual(M.fromRecords([{ parent: " A ", step: "", title: "x", release: "Shop\\Sprint 3" }, null]), [{ activity: "A", step: "", story: "x", release: "Sprint 3" }]);
});

// ---------------------------------------------------------------------------
// Merging rows

test("mergeRows puts rows with no activity, step or release under Not sorted yet, Stories and Not planned yet", () => {
  const out = M.mergeRows(M.emptyMap([{ story: "Pick a reason" }]), [{ story: "Pick a reason" }, { story: "Get a label" }]);
  assert.equal(out.added, 2);
  assert.deepEqual(names(out.map.activities), [M.NOT_SORTED]);
  assert.deepEqual(names(out.map.activities[0].steps), [M.DEFAULT_STEP]);
  assert.deepEqual(names(out.map.releases), ["MVP", "Release 2"]);
  assert.deepEqual(out.map.activities[0].steps[0].stories, [{ text: "Pick a reason", release: "" }, { text: "Get a label", release: "" }]);
});

test("mergeRows matches activities, steps and releases by name or label, and adds the rest", () => {
  const before = mine();
  const json = JSON.stringify(before);
  const out = M.mergeRows(before, [
    { activity: "start a return", step: "CHOOSE A REASON", story: "Add a photo", release: "mvp" },
    { activity: "Activity 2", step: "Step 1", story: "Download a label", release: "Release 2" },
    { activity: "Get the refund", step: "Get paid", story: "Refund in 5 working days", release: "Later" },
    { activity: "Get the refund", step: "", story: "Email when the refund is sent", release: "Not planned yet" },
  ]);
  assert.equal(JSON.stringify(before), json, "the map passed in is left alone");
  assert.equal(out.added, 4);
  const m = out.map;
  assert.deepEqual(names(m.activities), ["Start a return", "", "Get the refund"]);
  assert.deepEqual(m.activities[0].steps[0].stories.map((x) => [x.text, x.release]), [["Pick a reason", "r1"], ["Add a photo", "r1"]]);
  assert.deepEqual(m.activities[1].steps[0].stories, [{ text: "Download a label", release: "r2" }]);
  assert.deepEqual(names(m.activities[2].steps), ["Get paid", "Stories"]);
  assert.deepEqual(m.releases, [{ id: "r1", name: "MVP" }, { id: "r2", name: "" }, { id: "r3", name: "Later" }]);
  assert.equal(m.activities[2].steps[1].stories[0].release, "");
  assert.equal(m.name, "Mine");
});

test("mergeRows notes stories that don't fit", () => {
  const full = M.normalize({ releases: Array.from({ length: M.MAX_RELEASES }, (_, i) => ({ id: `r${i + 1}`, name: `R${i + 1}` })), activities: [] });
  const out = M.mergeRows(full, [{ activity: "A", story: "x", release: "One too many" }]);
  assert.equal(out.added, 1);
  assert.equal(out.map.activities[0].steps[0].stories[0].release, "");
  assert.match(out.notes[0], /1 story went under Not planned yet/);
  const steps = M.normalize({ releases: [], activities: [{ name: "A", steps: [{ name: "S", stories: Array.from({ length: M.MAX_STORIES }, (_, i) => ({ text: `t${i}` })) }] }] });
  const more = M.mergeRows(steps, [{ activity: "A", step: "S", story: "one more" }]);
  assert.equal(more.added, 0);
  assert.match(more.notes[0], /1 story didn't fit/);
});

test("emptyMap keeps the usual slices unless the rows name releases", () => {
  assert.deepEqual(names(M.emptyMap([{ story: "x" }]).releases), ["MVP", "Release 2"]);
  assert.deepEqual(M.emptyMap([{ story: "x", release: "Not planned yet" }]).releases.length, 2);
  assert.deepEqual(M.emptyMap([{ story: "x", release: "Pilot" }]).releases, []);
  const kept = M.emptyMap([], { name: "Mine", backlog: "azure-devops", releases: [], activities: [] });
  assert.equal(kept.name, "Mine");
  assert.equal(kept.backlog, "azure-devops");
});

test("bringIn adds to work, and replaces it or a blank map", () => {
  const rows = [{ activity: "Send the item back", step: "Get a label", story: "Download a prepaid label", release: "MVP" }];
  const added = M.bringIn(mine(), rows, false).map;
  assert.equal(M.allStories(added).length, 2);
  const replaced = M.bringIn(mine(), rows, true).map;
  assert.deepEqual(storiesOf(replaced), [["Send the item back", "Get a label", "Download a prepaid label", "MVP"]]);
  assert.equal(replaced.name, "Mine", "Replace keeps the map's name");
  const blank = M.bringIn(M.blankMap(), rows, false).map;
  assert.deepEqual(names(blank.activities), ["Send the item back"], "the blank map's empty activity doesn't stay");
  assert.deepEqual(M.bringIn(null, rows, false).map.activities.length, 1);
});

test("every sample's own CSV opens again as the same map", () => {
  for (const s of SAMPLES) {
    const m = M.normalize(s.map);
    const { rows, skipped } = M.readRows(M.toCSV(m));
    assert.deepEqual(skipped, []);
    const back = M.bringIn(null, rows, true).map;
    assert.deepEqual(back, { ...m, name: "" }, s.id);
    const into = M.bringIn(M.normalize({ name: m.name, releases: [], activities: [] }), rows, true).map;
    assert.deepEqual(into, m, `${s.id}, opened into a map with the same name`);
  }
});

test("the own CSV round trip keeps quotes, commas and formula guards", () => {
  const m = M.normalize({
    releases: [{ id: "r1", name: "MVP" }],
    activities: [{ name: "Pay, then ship", steps: [{ name: "Say \"hi\"", stories: [{ text: "=1+1 is not a formula", release: "r1" }, { text: "-5 off", release: "" }] }] }],
  });
  const csv = M.toCSV(m);
  assert.match(csv, /'=1\+1/);
  const back = M.bringIn(null, M.readRows(csv).rows, true).map;
  // The apostrophe that stops a spreadsheet running a formula stays, as it
  // would after a trip through Excel.
  assert.deepEqual(storiesOf(back), [["Pay, then ship", "Say \"hi\"", "'=1+1 is not a formula", "MVP"], ["Pay, then ship", "Say \"hi\"", "'-5 off", "Not planned yet"]]);
});

// ---------------------------------------------------------------------------
// Hand-offs (the payloads are built by hand from the round 2 spec)

const NOW = Date.UTC(2026, 11, 10, 9, 0, 0);

function payload(from, text, format = "csv") {
  const json = JSON.stringify(Handoff.make({ from, to: "story-map", label: "stories", format, text }, NOW));
  return Handoff.accept(json, "story-map", NOW);
}

// 2. Notes to Stories: one row per story, the "I want" part only.
const fromNotes = () => payload("notes-to-stories", [
  "Activity,Step,Story,Release",
  ",,start a return within 30 days of delivery,",
  ",,pick a reason from a list,",
  ",,get a prepaid label or a QR code,",
].join("\r\n"));

// 7. Story Splitter: the original story, the pattern, each kept story.
const fromSplitter = () => payload("story-splitter", [
  "Activity,Step,Story,Release",
  "Return an item,Workflow steps,start a return within 30 days of delivery,",
  "Return an item,Workflow steps,send the item back with a prepaid label,",
  "Return an item,Workflow steps,\"get a refund to the original payment method, within 5 working days\",",
].join("\r\n"));

test("hand-off 2 from Notes to Stories becomes the whole map when nothing is saved", () => {
  const p = fromNotes();
  assert.ok(p, "the payload is accepted");
  const out = M.receiveHandoff(p, null);
  assert.equal(out.added, 3);
  assert.equal(out.merged, false);
  assert.deepEqual(storiesOf(out.map), [
    ["Not sorted yet", "Stories", "start a return within 30 days of delivery", "Not planned yet"],
    ["Not sorted yet", "Stories", "pick a reason from a list", "Not planned yet"],
    ["Not sorted yet", "Stories", "get a prepaid label or a QR code", "Not planned yet"],
  ]);
  assert.deepEqual(names(out.map.releases), ["MVP", "Release 2"]);
});

test("hand-off 2 is added to saved work, and replaces a blank map", () => {
  const out = M.receiveHandoff(fromNotes(), mine());
  assert.equal(out.merged, true);
  assert.equal(out.map.name, "Mine");
  assert.equal(M.allStories(out.map).length, 4);
  assert.deepEqual(names(out.map.activities), ["Start a return", "", "Not sorted yet"]);
  const blank = M.receiveHandoff(fromNotes(), M.blankMap());
  assert.equal(blank.merged, false);
  assert.deepEqual(names(blank.map.activities), ["Not sorted yet"]);
});

test("hand-off 7 from Story Splitter keeps the original story as the activity and the pattern as the step", () => {
  const out = M.receiveHandoff(fromSplitter(), null);
  assert.equal(out.added, 3);
  assert.deepEqual(names(out.map.activities), ["Return an item"]);
  assert.deepEqual(names(out.map.activities[0].steps), ["Workflow steps"]);
  assert.equal(out.map.activities[0].steps[0].stories[2].text, "get a refund to the original payment method, within 5 working days");
  const twice = M.receiveHandoff(fromSplitter(), out.map);
  assert.deepEqual(names(twice.map.activities[0].steps), ["Workflow steps"], "a second split joins the same activity and step");
  assert.equal(M.allStories(twice.map).length, 6);
});

// Notes to Stories numbers its stories S-1, S-2 … and Story Splitter names
// the parent story's ID, in an "ID" column first. A story map has no ID
// field for stories, so the ID is dropped: never in the story, step or
// activity.
test("hand-off 2 with an ID column first reads the same as without it, and drops the IDs", () => {
  const withId = payload("notes-to-stories", [
    "ID,Activity,Step,Story,Release",
    "S-1,,,start a return within 30 days of delivery,",
    "S-2,,,pick a reason from a list,",
    "S-3,,,get a prepaid label or a QR code,",
  ].join("\r\n"));
  const a = M.receiveHandoff(withId, null);
  const b = M.receiveHandoff(fromNotes(), null);
  assert.equal(a.added, 3);
  assert.deepEqual(a.map, b.map);
  assert.doesNotMatch(JSON.stringify(a.map), /S-\d/);
});

test("hand-off 7 with an ID column first reads the same as without it, and drops the IDs", () => {
  const withId = payload("story-splitter", [
    "ID,Activity,Step,Story,Release",
    "S-4,Return an item,Workflow steps,start a return within 30 days of delivery,",
    "S-4,Return an item,Workflow steps,send the item back with a prepaid label,",
    "S-4,Return an item,Workflow steps,\"get a refund to the original payment method, within 5 working days\",",
  ].join("\r\n"));
  const a = M.receiveHandoff(withId, mine());
  const b = M.receiveHandoff(fromSplitter(), mine());
  assert.equal(a.added, 3);
  assert.deepEqual(a.map, b.map);
  assert.deepEqual(names(a.map.activities), ["Start a return", "", "Return an item"]);
  assert.doesNotMatch(JSON.stringify(a.map), /S-\d/);
});

test("the import panel leaves an ID or Parent ID column unused", () => {
  for (const header of [["ID", "Activity", "Step", "Story", "Release"], ["Parent ID", "Activity", "Step", "Story", "Release"], ["Story", "ID"]]) {
    const { map } = Imp.guessColumns(header, M.IMPORT_FIELDS);
    const idCol = header.findIndex((h) => /id$/i.test(h));
    assert.ok(!Object.values(map).includes(idCol), `${header.join(",")}: the ID column isn't read`);
    assert.equal(map.title, header.indexOf("Story"));
  }
});

test("a hand-off with no stories, another format or junk brings nothing in", () => {
  assert.equal(M.receiveHandoff(payload("notes-to-stories", "Activity,Step,Story,Release\r\n"), null), null);
  assert.equal(M.receiveHandoff(payload("notes-to-stories", "Pick a reason", "story"), null), null);
  assert.equal(M.receiveHandoff(null, null), null);
  const lines = M.receiveHandoff(payload("notes-to-stories", "- Pick a reason\n\n2. Get a label", "lines"), null);
  assert.deepEqual(storiesOf(lines.map).map((x) => x[2]), ["Pick a reason", "Get a label"]);
});

test("a hand-off for another tool or too old isn't accepted", () => {
  const json = JSON.stringify(Handoff.make({ from: "notes-to-stories", to: "prioritization", format: "csv", text: "Item\nx" }, NOW));
  assert.equal(Handoff.accept(json, "story-map", NOW), null);
  const old = JSON.stringify(Handoff.make({ from: "notes-to-stories", to: "story-map", format: "csv", text: "Story\nx" }, NOW - Handoff.MAX_AGE - 1));
  assert.equal(Handoff.accept(old, "story-map", NOW), null);
});

// ---------------------------------------------------------------------------
// Backlog CSV

test("backlogItems: every story, its activity as parent and its release as a label", () => {
  const items = M.backlogItems(sample("customer-returns"));
  assert.equal(items.length, M.allStories(sample("customer-returns")).length);
  assert.deepEqual(items[0], {
    title: "See orders delivered in the last 30 days", story: "", description: "", criteria: [],
    type: "story", parent: "Start a return", priority: "", labels: ["MVP"],
  });
  const later = items.find((x) => x.title === "See a drop-off point's opening hours");
  assert.deepEqual(later.labels, ["Later"]);
  const unplanned = M.backlogItems(sample("new-hire-onboarding")).find((x) => x.title === "Search the policy library");
  assert.deepEqual(unplanned.labels, [], "a story not planned yet gets no label");
});

test("backlogItems reads a story sentence as the story, so the title is its I want part", () => {
  const m = M.normalize({ releases: [], activities: [{ name: "", steps: [{ name: "", stories: [{ text: "As a customer, I want to pick a reason so that the shop knows why" }] }] }] });
  const [item] = M.backlogItems(m);
  assert.equal(item.title, "");
  assert.match(item.story, /^As a customer/);
  assert.equal(item.parent, "Activity 1");
  const rows = Imp.parseTable(M.toBacklogCSV(m, "jira")).rows;
  assert.equal(rows[1][0], "Pick a reason");
});

test("toBacklogCSV for Jira and Azure DevOps", () => {
  const m = sample("customer-returns");
  const jira = Imp.parseTable(M.toBacklogCSV(m, "jira")).rows;
  assert.deepEqual(jira[0], ["Summary", "Issue Type", "Description", "Priority", "Labels", "Parent"]);
  assert.deepEqual(jira[1], ["See orders delivered in the last 30 days", "Story", "", "", "MVP", "Start a return"]);
  assert.ok(jira.some((r) => r[4] === "Release-2"), "spaces in a Jira label become dashes");
  const ado = Imp.parseTable(M.toBacklogCSV(m, "azure-devops")).rows;
  assert.deepEqual(ado[0], ["Work Item Type", "Title", "Description", "Acceptance Criteria", "Priority", "Tags", "Parent"]);
  assert.deepEqual(ado[1], ["User Story", "See orders delivered in the last 30 days", "", "", "", "MVP", "Start a return"]);
  assert.ok(ado.some((r) => r[5] === "Release 2"));
  assert.equal(jira.length, M.allStories(m).length + 1);
  assert.ok(!M.toBacklogCSV(m, "jira").startsWith("﻿"), "no byte order mark: the download adds it");
});

test("the Backlog CSV choice is kept with the map, defaults to Jira and doesn't make work", () => {
  assert.equal(M.normalize({}).backlog, "jira");
  assert.equal(M.normalize({ backlog: "azure-devops" }).backlog, "azure-devops");
  assert.equal(M.normalize({ backlog: "trello" }).backlog, "jira");
  const s = { data: {}, getItem(k) { return this.data[k] || null; }, setItem(k, v) { this.data[k] = v; } };
  M.saveWork(s, { ...mine(), backlog: "azure-devops" });
  assert.equal(M.loadWork(s).backlog, "azure-devops");
  assert.equal(M.isBlankWork({ ...M.blankMap(), backlog: "azure-devops" }), true);
  assert.equal(M.toBacklogCSV({ ...mine(), backlog: "azure-devops" }).split("\r\n")[0].startsWith("Work Item Type"), true, "the map's own choice is the default target");
});

// ---------------------------------------------------------------------------
// Template and samples

test("the blank journey template has four activities, steps to name and three slices", () => {
  assert.deepEqual(TEMPLATES.map((t) => [t.id, t.label]), [["blank-journey", "Blank journey: 4 activities"]]);
  const m = M.normalize(TEMPLATES[0].map);
  assert.equal(m.activities.length, 4);
  assert.ok(m.activities.every((a) => a.steps.length === 2));
  assert.equal(M.allStories(m).length, 0);
  assert.deepEqual(names(m.releases), ["MVP", "Release 2", "Later"]);
  assert.equal(M.isBlankWork(m), false, "it's real work once loaded");
  assert.ok(!SAMPLES.some((s) => TEMPLATES.some((t) => t.id === s.id)), "template and sample ids don't clash");
});

test("the Customer returns sample follows the shared storyline", () => {
  const m = sample("customer-returns");
  assert.deepEqual(names(m.activities), ["Start a return", "Send the item back", "Get the refund", "Handle exceptions"]);
  assert.deepEqual(M.skeletonHoles(m), [], "the first release covers every activity");
  const all = M.allStories(m).map((x) => x.story.text).join("\n");
  for (const fact of [/30 days/, /\$4\.95 label fee/, /5 working days/, /over \$500/, /returns desk agent/, /earrings and swimwear/, /damaged on arrival/, /prepaid label/, /QR code/, /drop-off point/, /original payment method/]) {
    assert.match(all, fact);
  }
  for (const email of [/email when the return is started/, /email when the item arrives back/, /email when the refund is sent/]) assert.match(all, email);
  assert.doesNotMatch(all, /\$5\b|14 days|10 working days/, "no rule that contradicts the storyline");
});

test("the new-hire onboarding sample is an internal journey with a hole at Check in", () => {
  const m = sample("new-hire-onboarding");
  assert.deepEqual(M.skeletonHoles(m).map((a) => M.activityLabel(m, a)), ["Check in"]);
  assert.ok(M.releaseSummary(m).rows.find((r) => r.id === "").stories > 0);
});

test("samples use generic names only", () => {
  const all = JSON.stringify({ SAMPLES, TEMPLATES });
  assert.doesNotMatch(all, /Inc\.|Ltd|LLC|Corp|Jira|Azure|Amazon|Walmart|PayPal|Visa|Mastercard/);
});

// ---------------------------------------------------------------------------
// The page

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page loads the shared scripts before its own", () => {
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(srcs, ["../shared/workspace.js", "../shared/import.js", "../shared/handoff.js", "../shared/backlog.js", "src/storymap.js", "src/samples.js", "src/app.js"]);
});

test("the page has the import panel, the Backlog CSV choice and every id the app looks up", () => {
  assert.match(html, /<details class="imp-details">\s*<summary>Paste or open rows<\/summary>\s*<div id="import-box"><\/div>\s*<\/details>/);
  assert.match(html, /<option value="backlog">Backlog CSV<\/option>/);
  assert.match(html, /<label for="backlog-for">For<\/label>\s*<select id="backlog-for">\s*<option value="jira">Jira<\/option>\s*<option value="azure-devops">Azure DevOps<\/option>/);
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((x) => x[1]));
  for (const [, id] of app.matchAll(/\$\("([^"]+)"\)/g)) assert.ok(ids.has(id), `missing #${id}`);
  assert.match(app, /AvinashHandoff\.receive\("story-map"\)/);
  assert.match(app, /h\("optgroup", \{ label: "Start from a template" \}/);
  assert.doesNotMatch(app + html, /\.innerHTML|insertAdjacentHTML/);
});
