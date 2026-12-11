// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const W = require("../../shared/workspace.js");
const MD = require("../../shared/markdown.js");
const P = require("../src/page.js");

const NOW = Date.UTC(2026, 11, 10, 9, 0, 0);
const ROOT = path.join(__dirname, "..");

// A stand-in for localStorage.
function fakeStorage(entries) {
  const map = new Map(Object.entries(entries || {}));
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
    map,
  };
}

// Saves work for a tool the way a tool does: its data, then saved().
function work(s, tool, id, data, info, at) {
  s.setItem(W.dataKey(tool, id), JSON.stringify(data));
  W.recordSaved(s, tool, id, info || {}, at || NOW);
}

// A browser with "My work" (two tools) and "Customer returns" (one tool and a comment).
function seeded() {
  const s = fakeStorage();
  W.readIndex(s, NOW);
  work(s, "stakeholder-map", "default", { people: ["Ops lead"] }, { title: "Launch", summary: "4 people" });
  work(s, "story-map", "default", { name: "Shop" }, { title: "Shop", summary: "12 stories in 3 releases" }, NOW + 1000);
  const p = W.createProject(s, "Customer returns", NOW);
  work(s, "risk-register", p.id, { risks: [1, 2] }, { title: "", summary: "6 risks, 2 high" });
  W.addComment(s, "risk-register", p.id, { text: "Check the courier risk", author: "Sam" }, NOW);
  return { s, p };
}

// ---------------------------------------------------------------------------
// Small helpers

test("formatBytes and usageLine say how much space is used, in KB or MB", () => {
  assert.equal(P.formatBytes(0), "0 KB");
  assert.equal(P.formatBytes(10), "1 KB");
  assert.equal(P.formatBytes(340 * 1024), "340 KB");
  assert.equal(P.formatBytes(1.2 * 1024 * 1024), "1.2 MB");
  assert.equal(P.formatBytes(2 * 1024 * 1024), "2 MB");
  assert.equal(P.formatBytes(NaN), "0 KB");
  assert.equal(P.formatBytes(-5), "0 KB");
  const u = P.usageLine(1.2 * 1024 * 1024);
  assert.equal(u.text, "1.2 MB of about 5 MB");
  assert.equal(u.level, "ok");
  assert.ok(Math.abs(u.share - 0.24) < 0.001);
  assert.equal(P.usageLine(3.6 * 1024 * 1024).level, "high");
  assert.equal(P.usageLine(4.8 * 1024 * 1024).level, "full");
  assert.equal(P.usageLine(9e9).share, 1);
  assert.equal(P.usageLine(undefined).share, 0);
});

test("toolHref links a tool in a project, with index.html for a downloaded copy", () => {
  assert.equal(P.toolHref("story-map", "p-k3j9x2ab", "https:"), "../story-map/?project=p-k3j9x2ab");
  assert.equal(P.toolHref("story-map", "default", "http:"), "../story-map/?project=default");
  assert.equal(P.toolHref("story-map", "p-k3j9x2ab", "file:"), "../story-map/index.html?project=p-k3j9x2ab");
  assert.equal(P.toolHref("story-map", "", "https:"), "../story-map/?project=default");
});

test("dates, slugs and lists in plain words", () => {
  assert.equal(P.longDate(NOW), "10 December 2026");
  assert.equal(P.fileDate(NOW), "2026-12-10");
  assert.equal(P.slug("Customer returns: phase 2!"), "customer-returns-phase-2");
  assert.equal(P.slug("<<>>"), "");
  assert.equal(P.list(["a"]), "a");
  assert.equal(P.list(["a", "b", "c"]), "a, b and c");
  assert.equal(P.plural(1, "tool"), "1 tool");
  assert.equal(P.plural(2, "tool"), "2 tools");
});

test("parseHash opens the pack only for #pack=<id>", () => {
  assert.deepEqual(P.parseHash("#pack=p-k3j9x2ab"), { view: "pack", id: "p-k3j9x2ab" });
  assert.deepEqual(P.parseHash("#pack=default"), { view: "pack", id: "default" });
  assert.deepEqual(P.parseHash(""), { view: "home", id: "" });
  assert.deepEqual(P.parseHash("#pack="), { view: "home", id: "" });
  assert.deepEqual(P.parseHash("#pack=<script>"), { view: "home", id: "" });
  assert.deepEqual(P.parseHash(undefined), { view: "home", id: "" });
});

// ---------------------------------------------------------------------------
// Cards

test("an empty browser has nothing saved, and My work suggests Discover", () => {
  const s = fakeStorage();
  assert.equal(P.hasAnyWork(s), false);
  const cards = P.cards(s);
  assert.equal(cards.length, 1);
  const c = cards[0];
  assert.equal(c.name, "My work");
  assert.equal(c.isDefault, true);
  assert.equal(c.active, true);
  assert.equal(c.withWork, 0);
  assert.deepEqual(c.stages.map((st) => st.id), ["discover", "define", "plan", "deliver"]);
  assert.equal(c.stages[0].notStarted.length, 4);
  assert.equal(c.suggested.id, "discover");
  assert.equal(c.suggested.tool.id, "stakeholder-map");
  assert.equal(P.cardMeta(c), "Nothing saved yet");
});

test("cards: the active project first, tools with work grouped by stage, then the rest", () => {
  const { s, p } = seeded();
  W.setActive(s, p.id);
  assert.equal(P.hasAnyWork(s), true);
  const cards = P.cards(s);
  assert.deepEqual(cards.map((c) => c.name), ["Customer returns", "My work"]);
  const mine = cards[1];
  assert.equal(mine.active, false);
  assert.equal(mine.withWork, 2);
  const discover = mine.stages[0];
  assert.deepEqual(discover.work.map((w) => w.id), ["stakeholder-map"]);
  assert.equal(discover.work[0].title, "Launch");
  assert.equal(discover.work[0].summary, "4 people");
  assert.deepEqual(discover.notStarted.map((t) => t.id), ["persona", "interview-questions", "notes-to-stories"]);
  const plan = mine.stages[2];
  assert.deepEqual(plan.work.map((w) => w.id), ["story-map"]);
  assert.equal(plan.work[0].summary, "12 stories in 3 releases");
  assert.equal(mine.updated, new Date(NOW + 1000).toISOString());
  // Define has no work yet: that's the suggestion, with its first tool.
  assert.equal(mine.suggested.id, "define");
  assert.equal(mine.suggested.tool.id, "story-checker");
  assert.match(P.cardMeta(mine), /^Updated \d+ Dec(?: 2026)? · 2 tools with work$/);
  const returns = cards[0];
  assert.equal(returns.openComments, 1);
  assert.equal(returns.comments, 1);
  assert.equal(returns.stages[3].work.length, 0);
  assert.equal(returns.stages[2].work[0].openComments, 1);
  assert.match(P.cardMeta(returns), /1 tool with work · 1 open comment$/);
  // Work only in Plan: the suggestion is the stage after it, not Discover.
  assert.equal(returns.suggested.id, "deliver");
});

test("a tool with comments but no work is still listed, and where work came from shows", () => {
  const s = fakeStorage();
  W.readIndex(s, NOW);
  W.addComment(s, "persona", "default", { text: "Who is this for?" }, NOW);
  work(s, "story-checker", "default", { text: "As a…" }, { summary: "3 stories" });
  W.recordArrival(s, "story-checker", "default", "notes-to-stories", NOW);
  const c = P.cards(s)[0];
  const persona = c.stages[0].work[0];
  assert.equal(persona.id, "persona");
  assert.equal(persona.hasWork, false);
  assert.equal(persona.openComments, 1);
  // Comments alone don't count as work, and work in Define points on to Plan.
  assert.equal(c.stages[0].hasWork, false);
  assert.equal(c.suggested.id, "plan");
  const checker = c.stages[1].work[0];
  assert.deepEqual(checker.from, { id: "notes-to-stories", name: "Notes to Stories", at: new Date(NOW).toISOString() });
  assert.equal(P.hasAnyWork(fakeStorage({ [W.dataKey("persona", "default") + ".comments"]: JSON.stringify([{ id: "c-1", text: "x" }]) })), true);
});

test("work only in Deliver: the suggestion goes back to the first empty stage", () => {
  const s = fakeStorage();
  work(s, "release-notes", "default", { x: 1 }, {});
  assert.equal(P.cards(s)[0].suggested.id, "discover");
});

test("every stage with work: no suggestion", () => {
  const s = fakeStorage();
  for (const id of ["persona", "story-splitter", "roadmap", "release-notes"]) work(s, id, "default", { x: 1 }, {});
  assert.equal(P.cards(s)[0].suggested, null);
});

test("blank or garbled saved work isn't work, and garbled notes don't break a card", () => {
  const s = fakeStorage({
    [W.dataKey("roadmap", "default")]: "   ",
    [W.dataKey("gantt-chart", "default")]: "{not json",
    [W.dataKey("gantt-chart", "default") + ".meta"]: "[[[",
    [W.dataKey("persona", "default") + ".comments"]: "nonsense",
  });
  const c = P.cards(s)[0];
  assert.equal(c.withWork, 1, "only the garbled Gantt chart has something saved");
  const gantt = c.stages[2].work.find((w) => w.id === "gantt-chart");
  assert.equal(gantt.title, "");
  assert.equal(gantt.updated, null);
  assert.equal(c.stages[2].work.some((w) => w.id === "roadmap"), false);
});

test("removeText says what Delete and Clear remove, and that it can't be undone", () => {
  const { s, p } = seeded();
  const cards = P.cards(s);
  const mine = cards.find((c) => c.isDefault);
  const returns = cards.find((c) => c.id === p.id);
  assert.equal(P.removeText(mine), "Clear “My work”? This removes the work in 2 tools from this browser, along with any backups of earlier work. “My work” stays, empty. This can't be undone, so download the project file first if you might want it again.");
  assert.equal(P.removeText(returns), "Delete “Customer returns”? This removes the project and the work in 1 tool and 1 comment from this browser, along with any backups of earlier work. This can't be undone, so download the project file first if you might want it again.");
  const empty = P.card(fakeStorage(), "default");
  assert.equal(P.removeText(empty), "Clear “My work”? There's nothing saved in it, so nothing changes.");
  const s2 = fakeStorage();
  const fresh = W.createProject(s2, "Website relaunch", NOW);
  assert.equal(P.removeText(P.card(s2, fresh.id)), "Delete “Website relaunch”? There's nothing saved in it yet, so only the project's name goes.");
});

// ---------------------------------------------------------------------------
// Opening files

test("a project file that's new here: one choice, to add it", () => {
  const { s, p } = seeded();
  const file = W.parseFile(JSON.stringify(W.toProjectFile(s, p.id, NOW)));
  const other = fakeStorage();
  const d = P.describeFile(other, file);
  assert.equal(d.kind, "project");
  assert.equal(d.title, "Customer returns");
  assert.equal(d.lines[0], "A project file for “Customer returns”, with work in 1 tool: Risk Register.");
  assert.deepEqual(d.choices.map((c) => c.id), ["new"]);
  const r = P.openFile(other, file, "new", NOW);
  assert.equal(r.message, "Added “Customer returns” with work in 1 tool.");
  assert.equal(r.projectIds[0], p.id, "the file's uid is free here, so it's kept");
  assert.equal(W.comments(other, "risk-register", p.id).length, 1);
});

test("a project file I already have: update it (keeping backups) or add it again", () => {
  const { s, p } = seeded();
  const file = W.parseFile(JSON.stringify(W.toProjectFile(s, p.id, NOW)));
  work(s, "risk-register", p.id, { risks: [1, 2, 3] }, {});
  const d = P.describeFile(s, file);
  assert.deepEqual(d.choices.map((c) => c.id), ["update", "new"]);
  assert.equal(d.choices[0].label, "Update “Customer returns”");
  assert.match(d.choices[0].help, /kept as a backup/);
  assert.match(d.lines[1], /already have this project here, as “Customer returns”/);
  const r = P.openFile(s, file, "update", NOW);
  assert.equal(r.message, "Updated “Customer returns”: 1 tool brought in. Your earlier work in 1 tool is kept as a backup.");
  assert.equal(s.getItem(W.dataKey("risk-register", p.id) + ".backup"), JSON.stringify({ risks: [1, 2, 3] }));
  const again = P.openFile(s, file, "new", NOW);
  assert.equal(again.message, "Added “Customer returns (2)” with work in 1 tool.");
  assert.notEqual(again.projectIds[0], p.id);
  assert.throws(() => P.openFile(s, file, "comments"), /Choose what to do/);
});

test("a workspace file: update the ones I have and add the rest, or add them all", () => {
  const { s } = seeded();
  const file = W.parseFile(JSON.stringify(W.toWorkspaceFile(s, NOW)));
  const other = fakeStorage();
  W.createProject(other, "Something else", NOW);
  const fresh = P.describeFile(other, file);
  assert.equal(fresh.kind, "workspace");
  assert.equal(fresh.lines[0], "A file with 2 projects: “My work” and “Customer returns”.");
  assert.deepEqual(fresh.choices.map((c) => c.id), ["all-new"]);
  const r = P.openFile(other, file, "all-new", NOW);
  assert.equal(r.message, "Added 2 projects.");
  assert.deepEqual(W.readIndex(other).projects.map((p) => p.name), ["My work", "Something else", "My work (2)", "Customer returns"]);

  const same = P.describeFile(s, file);
  assert.equal(same.lines[1], "You already have all of them here.");
  assert.deepEqual(same.choices.map((c) => c.id), ["merge", "all-new"]);
  assert.equal(same.choices[0].label, "Update them all");
  const m = P.openFile(s, file, "merge", NOW);
  assert.equal(m.message, "Updated 2 projects.", "nothing changed, so no backups");
  assert.equal(W.readIndex(s).projects.length, 2);

  const mixed = fakeStorage();
  P.openFile(mixed, { kind: "project", value: file.value.projects[1] }, "new", NOW);
  const dm = P.describeFile(mixed, file);
  assert.equal(dm.choices[0].label, "Update the ones I have, add the rest");
  work(mixed, "risk-register", W.readIndex(mixed).projects[1].id, { risks: ["changed here"] }, {});
  assert.equal(P.openFile(mixed, file, "merge", NOW).message, "Added 1 project and updated 1 project. Your earlier work in 1 tool is kept as a backup.");
});

test("a comments file: added to its project, or a plain reason when the project isn't here", () => {
  const { s, p } = seeded();
  const theirs = fakeStorage();
  P.openFile(theirs, W.parseFile(JSON.stringify(W.toProjectFile(s, p.id, NOW))), "new", NOW);
  W.addComment(theirs, "risk-register", p.id, { text: "Agreed, and add a fallback courier", author: "Alex" }, NOW);
  const index = W.readIndex(theirs);
  index.author = "Alex";
  W.writeIndex(theirs, index);
  const file = W.parseFile(JSON.stringify(W.toCommentsFile(theirs, p.id, NOW)));
  const d = P.describeFile(s, file);
  assert.equal(d.lines[0], "A comments file from Alex for “Customer returns”, with 2 comments.");
  assert.deepEqual(d.choices.map((c) => c.id), ["comments"]);
  assert.equal(P.openFile(s, file, "comments", NOW).message, "Added 1 comment in “Customer returns”.");
  assert.equal(P.openFile(s, file, "comments", NOW).message, "Nothing new: those comments are already in “Customer returns”.");

  const nowhere = fakeStorage();
  const dn = P.describeFile(nowhere, file);
  assert.deepEqual(dn.choices, []);
  assert.match(dn.reason, /isn't in this browser.*Open the project file first/);
  assert.throws(() => P.openFile(nowhere, file, "comments", NOW), /isn't in this browser/);
});

test("garbage files are refused by parseFile with a plain message, before the page describes them", () => {
  for (const text of ["", "hello", "{}", "[1,2]", '{"format":"avinashba-project","v":9}', '{"format":"avinashba-project","v":1,"project":{},"tools":{"nope":{}}}']) {
    assert.throws(() => W.parseFile(text), (e) => e instanceof Error && e.message.length > 10 && !/JSON|undefined|null/.test(e.message));
  }
  assert.throws(() => P.openFile(fakeStorage(), { kind: "other", value: {} }, "new"), /can't be opened/);
});

// ---------------------------------------------------------------------------
// The project pack

test("packEntries lists the tools with work in stage order, with what they saved", () => {
  const { s, p } = seeded();
  s.setItem(W.dataKey("persona", "default"), "{broken");
  const entries = P.packEntries(s, "default");
  assert.deepEqual(entries.map((e) => e.tool.id), ["stakeholder-map", "persona", "story-map"]);
  assert.deepEqual(entries[0].saved, { people: ["Ops lead"] });
  assert.equal(entries[1].readable, false);
  assert.equal(entries[2].meta.title, "Shop");
  assert.deepEqual(P.packEntries(s, p.id).map((e) => e.tool.id), ["risk-register"]);
  assert.deepEqual(P.packEntries(fakeStorage(), "default"), []);
});

test("packScripts loads the shared files first, then only the tools with work", () => {
  const { s } = seeded();
  const list = P.packScripts(P.packEntries(s, "default"));
  assert.deepEqual(list.slice(0, 3), ["../shared/import.js", "../shared/handoff.js", "../shared/backlog.js"]);
  assert.deepEqual(list.slice(3), [
    "../stakeholder-map/src/map.js", "../stakeholder-map/src/samples.js", "../stakeholder-map/src/storage.js",
    "../story-map/src/storymap.js", "../story-map/src/samples.js",
  ]);
  assert.ok(!list.some((x) => x.endsWith("/app.js")));
  assert.deepEqual(P.packScripts([]), []);
  // Every script it could ask for is there.
  for (const t of W.TOOLS) for (const src of t.scripts) assert.ok(fs.existsSync(path.join(ROOT, "..", t.id, src)), `${t.id}/${src}`);
  for (const src of P.SHARED_SCRIPTS) assert.ok(fs.existsSync(path.join(ROOT, src)), src);
});

test("runPack takes a tool's summary and refuses anything that isn't one, without throwing", () => {
  const good = { pack: (saved) => ({ title: "Shop", markdown: `### Shop\n\n- ${saved.name}` }) };
  assert.deepEqual(P.runPack(good, { name: "x" }), { title: "Shop", markdown: "### Shop\n\n- x", svg: "" });
  assert.equal(P.runPack(null, {}), null);
  assert.equal(P.runPack({}, {}), null);
  assert.equal(P.runPack({ pack: 5 }, {}), null);
  assert.equal(P.runPack({ pack: () => null }, {}), null);
  assert.equal(P.runPack({ pack: () => "### text" }, {}), null);
  assert.equal(P.runPack({ pack: () => ({ markdown: "   " }) }, {}), null);
  assert.equal(P.runPack({ pack: () => { throw new Error("boom"); } }, {}), null);
  assert.equal(P.runPack({ pack: () => ({ get markdown() { throw new Error("trap"); } }) }, {}), null);
  const titled = P.runPack({ pack: () => ({ title: "  A\nlong\ttitle  ", markdown: "x" }) }, {});
  assert.equal(titled.title, "A long title");
  assert.equal(P.runPack({ pack: () => ({ title: 5, markdown: "x" }) }, {}).title, "5");
  assert.equal(P.runPack({ pack: () => ({ title: {}, markdown: "x" }) }, {}).title, "");
  const big = P.runPack({ pack: () => ({ markdown: "a".repeat(3 * 1024 * 1024) }) }, {});
  assert.equal(big.markdown.length, 1024 * 1024);
});

test("runPack keeps an SVG only when it is one", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
  assert.equal(P.runPack({ pack: () => ({ markdown: "", svg }) }, {}).svg, svg);
  assert.equal(P.runPack({ pack: () => ({ markdown: "", svg: `<?xml version="1.0"?>\n${svg}` }) }, {}).svg.startsWith("<?xml"), true);
  assert.equal(P.runPack({ pack: () => ({ markdown: "", svg: "<script>alert(1)</script>" }) }, {}), null);
  assert.equal(P.runPack({ pack: () => ({ markdown: "x", svg: "<svgx>" }) }, {}).svg, "");
  assert.equal(P.runPack({ pack: () => ({ markdown: "x", svg: `<svg>${"a".repeat(3 * 1024 * 1024)}</svg>` }) }, {}).svg, "");
  assert.equal(P.svgDataUrl("<svg>#</svg>"), "data:image/svg+xml,%3Csvg%3E%23%3C%2Fsvg%3E");
});

// A stand-in for the page's window: the globals the tools define.
function fakeGlobals() {
  return {
    StakeholderMap: { pack: (saved) => (saved && Array.isArray(saved.people) ? { title: "Launch", markdown: `### People\n\n${saved.people.map((x) => `- ${x}`).join("\n")}` } : null) },
    StoryMap: {}, // no pack() yet
  };
}

test("buildPack: a section per tool with work, in stage order; no pack() means No summary yet", () => {
  const { s } = seeded();
  s.setItem(W.dataKey("persona", "default"), "{broken");
  const project = W.readIndex(s).projects[0];
  const globals = fakeGlobals();
  globals.Persona = { pack: () => { throw new Error("never called for unreadable work"); } };
  const pack = P.buildPack(project, P.packEntries(s, "default"), (name) => globals[name], NOW);
  assert.equal(pack.name, "My work");
  assert.equal(pack.date, "10 December 2026");
  assert.equal(pack.dateIso, "2026-12-10");
  assert.deepEqual(pack.sections.map((x) => [x.id, x.ok]), [["stakeholder-map", true], ["persona", false], ["story-map", false]]);
  assert.equal(pack.sections[0].stageLabel, "Discover");
  assert.equal(pack.sections[0].markdown, "### People\n\n- Ops lead");
  assert.equal(pack.sections[2].title, "Shop", "the saved title shows even without a summary");
  assert.equal(P.sectionHeading(pack.sections[0]), "Stakeholder Map: Launch");
  assert.equal(P.sectionHeading(pack.sections[1]), "Persona and Empathy Map");

  const lookupThrows = P.buildPack(project, P.packEntries(s, "default"), () => { throw new Error("no"); }, NOW);
  assert.ok(lookupThrows.sections.every((x) => !x.ok));
});

test("packMarkdown writes one file: name, date, a section per tool, escaped names", () => {
  const { s } = seeded();
  const index = W.readIndex(s);
  const project = { ...index.projects[0], name: "Q1 *launch* <plan>" };
  const pack = P.buildPack(project, P.packEntries(s, "default"), (n) => fakeGlobals()[n], NOW);
  const md = P.packMarkdown(pack);
  assert.equal(md, [
    "# Q1 \\*launch\\* \\<plan\\>",
    "",
    "Project pack, 10 December 2026.",
    "",
    "## Stakeholder Map: Launch",
    "",
    "### People",
    "",
    "- Ops lead",
    "",
    "## User Story Map: Shop",
    "",
    "_No summary yet. Open User Story Map to see this work._",
    "",
  ].join("\n"));
  const html = MD.toHtml(md);
  assert.match(html, /<h3>Q1 \*launch\* &lt;plan&gt;<\/h3>/);
  const empty = P.packMarkdown(P.buildPack({ id: "default", name: "Empty" }, [], () => null, NOW));
  assert.equal(empty, "# Empty\n\nProject pack, 10 December 2026.\n\nNothing is saved in this project yet.\n");
});

test("clipboardHtml escapes every name and gives tables borders for pasting", () => {
  const pack = {
    name: "<img src=x onerror=alert(1)>",
    date: "10 December 2026",
    sections: [
      { id: "risk-register", name: "Risk Register", title: "\"Top\" risks", markdown: "| Risk | Score |\n|---|--:|\n| <b>late</b> | 12 |", svg: "", ok: true },
      { id: "text-diagram", name: "Text to Diagram", title: "", markdown: "", svg: "<svg><text>\"q\"</text></svg>", ok: true },
      { id: "roadmap", name: "Now, Next, Later Roadmap", title: "", markdown: "", svg: "", ok: false },
    ],
  };
  const html = P.clipboardHtml(pack, MD.toHtml, MD.escapeHtml);
  assert.ok(html.startsWith("<h1>&lt;img src=x onerror=alert(1)&gt;</h1>"));
  assert.ok(!html.includes("<img src=x"));
  assert.match(html, /<h2>Risk Register: &quot;Top&quot; risks<\/h2>/);
  assert.match(html, /<table style="border-collapse:collapse">/);
  assert.match(html, /<th style="[^"]*text-align:left">Risk<\/th><th align="right" style="[^"]*text-align:right">Score<\/th>/);
  assert.match(html, /<td style="[^"]*">&lt;b&gt;late&lt;\/b&gt;<\/td>/);
  assert.match(html, /<img alt="Diagram from Text to Diagram" src="data:image\/svg\+xml,%3Csvg%3E%3Ctext%3E%22q%22%3C%2Ftext%3E%3C%2Fsvg%3E">/);
  assert.match(html, /<p><em>No summary yet. Open Now, Next, Later Roadmap to see this work.<\/em><\/p>/);
});

// ---------------------------------------------------------------------------
// The page itself

test("index.html keeps the tools' privacy rules: strict policy, no inline script, noindex", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  for (const rule of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'"]) {
    assert.ok(csp.includes(rule), rule);
  }
  assert.ok(html.includes('<meta name="robots" content="noindex">'));
  assert.ok(!html.includes("\r\n"), "LF line endings");
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html.replace(/<script type="application\/ld\+json">/g, "")), "no inline scripts");
  assert.ok(!/ on[a-z]+=/.test(html), "no inline event handlers");
  assert.ok(!/ style=/.test(html), "no inline styles");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["../shared/workspace.js", "../shared/markdown.js", "src/page.js", "../shared/icons.js", "src/app.js"]);
  for (const block of ["fonts", "site-bar"]) {
    assert.ok(html.includes(`<!-- ${block}:start -->`) && html.includes(`<!-- ${block}:end -->`), block);
  }
  for (const block of ["share", "more-tools", "workspace-bar", "workspace-script"]) assert.ok(!html.includes(`<!-- ${block}:start -->`), block);
  assert.ok(html.includes('href="../shared/tools.css"'));
  assert.ok(html.includes('id="feedback"'), "the bar's Feedback link has somewhere to go");
});

test("the page's code builds with DOM methods, never innerHTML, and sends nothing anywhere", () => {
  for (const file of ["src/app.js", "src/page.js"]) {
    const code = fs.readFileSync(path.join(ROOT, file), "utf8");
    assert.ok(!/\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write/.test(code), `${file} writes HTML`);
    assert.ok(!/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/.test(code), `${file} uses the network`);
  }
});

test("the README and LICENSE are there", () => {
  assert.ok(fs.existsSync(path.join(ROOT, "LICENSE")));
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  assert.match(readme, /^# My workspace/);
});
