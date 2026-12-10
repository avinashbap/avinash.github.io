// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const W = require("../workspace.js");
const H = require("../handoff.js");

const NOW = Date.UTC(2026, 11, 10, 9, 0, 0);
const LATER = NOW + 60 * 60 * 1000;
const APPS = path.join(__dirname, "..", "..");
const ROOT = path.join(APPS, "..");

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

function storedIndex(s) {
  return JSON.parse(s.getItem(W.INDEX_KEY));
}

// The entries of _data/tools.yml, read with a few patterns (no YAML parser
// in this folder): id, name, stage and demo.
function toolsYml() {
  const text = fs.readFileSync(path.join(ROOT, "_data", "tools.yml"), "utf8");
  return text.split(/^- id: /m).slice(1).map((block) => {
    const field = (name) => {
      const m = block.match(new RegExp(`^  ${name}: (.*)$`, "m"));
      return m ? m[1].trim().replace(/^'(.*)'$/, "$1").replace(/''/g, "'").replace(/^"(.*)"$/, "$1") : undefined;
    };
    return { id: block.split(/\r?\n/)[0].trim(), name: field("name"), stage: field("stage"), demo: field("demo") };
  });
}

// ---------------------------------------------------------------------------
// Tools and stages

test("STAGES are the four agreed stages", () => {
  assert.deepEqual(W.STAGES.map((s) => s.id), ["discover", "define", "plan", "deliver"]);
  assert.deepEqual(W.STAGES.map((s) => s.label), ["Discover", "Define", "Plan", "Deliver"]);
  for (const s of W.STAGES) assert.ok(s.hint.length > 10);
  assert.ok(Object.isFrozen(W.STAGES) && Object.isFrozen(W.STAGES[0]));
});

test("TOOLS has the 22 hosted tools, frozen, in stage order", () => {
  assert.equal(W.TOOLS.length, 22);
  assert.ok(Object.isFrozen(W.TOOLS) && Object.isFrozen(W.TOOLS[0]) && Object.isFrozen(W.TOOLS[0].scripts));
  const order = W.STAGES.map((s) => s.id);
  const stages = W.TOOLS.map((t) => order.indexOf(t.stage));
  assert.ok(stages.every((s) => s >= 0));
  assert.deepEqual(stages, stages.slice().sort((a, b) => a - b));
  assert.deepEqual(W.TOOLS.filter((t) => t.stage === "discover").map((t) => t.id),
    ["stakeholder-map", "persona", "interview-questions", "notes-to-stories"]);
  assert.deepEqual(W.TOOLS.filter((t) => t.stage === "deliver").map((t) => t.id),
    ["traceability-matrix", "release-notes", "compare-exports", "backlog-wait", "usage-review-sorter", "ai-accuracy-explainer"]);
  assert.equal(W.toolById("story-map").global, "StoryMap");
  assert.equal(W.toolById("nowhere"), null);
  assert.equal(W.toolById(undefined), null);
});

test("TOOLS matches _data/tools.yml: ids, names and stages", () => {
  const yml = toolsYml();
  assert.ok(yml.length >= 23);
  for (const t of yml) assert.ok(W.STAGES.some((s) => s.id === t.stage), `${t.id} has a stage`);
  assert.equal(yml.find((t) => t.id === "plain-edi").stage, "deliver");
  const hosted = yml.filter((t) => t.demo.startsWith("/apps/"));
  assert.deepEqual(hosted.map((t) => t.id).sort(), W.TOOLS.map((t) => t.id).sort());
  for (const t of hosted) {
    const mine = W.toolById(t.id);
    assert.equal(mine.name, t.name, t.id);
    assert.equal(mine.stage, t.stage, t.id);
  }
});

test("TOOLS names match the hand-off names", () => {
  for (const t of W.TOOLS) assert.equal(H.TOOL_NAMES[t.id], t.name);
});

test("TOOLS scripts match each tool's index.html, without app.js, and define its global", () => {
  for (const t of W.TOOLS) {
    const html = fs.readFileSync(path.join(APPS, t.id, "index.html"), "utf8");
    const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
    assert.deepEqual(t.scripts, scripts.filter((s) => s.startsWith("src/") && s !== "src/app.js"), t.id);
    assert.ok(scripts.includes("src/app.js"), `${t.id} loads app.js`);
    const defines = t.scripts.some((s) => fs.readFileSync(path.join(APPS, t.id, s), "utf8").includes(`root.${t.global} =`));
    assert.ok(defines, `${t.id} defines ${t.global}`);
  }
});

test("every tool page has the project bar and loads workspace.js before its own scripts", () => {
  for (const t of W.TOOLS) {
    const html = fs.readFileSync(path.join(APPS, t.id, "index.html"), "utf8");
    assert.ok(html.includes('<!-- site-bar:end -->\n<!-- workspace-bar:start -->\n<div class="ws-bar" id="ws-bar" hidden></div>\n<!-- workspace-bar:end -->'), t.id);
    const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
    assert.equal(scripts[0], "../shared/workspace.js", t.id);
    assert.equal(scripts.filter((s) => s === "../shared/workspace.js").length, 1, t.id);
    assert.ok(!html.includes("\r\n"), `${t.id} keeps LF line endings`);
  }
});

// ---------------------------------------------------------------------------
// Keys and the index

test("dataKey keeps the old keys for My work and adds the project id for others", () => {
  assert.equal(W.DEFAULT_ID, "default");
  assert.equal(W.INDEX_KEY, "avinashba.workspace.v1");
  assert.equal(W.dataKey("story-map", "default"), "avinashba.story-map.v1");
  assert.equal(W.dataKey("story-map", ""), "avinashba.story-map.v1");
  assert.equal(W.dataKey("story-map", undefined), "avinashba.story-map.v1");
  assert.equal(W.dataKey("risk-register", "p-k3j9x2ab"), "avinashba.risk-register.v1.p-k3j9x2ab");
});

test("readIndex makes a fresh index with My work, saves it, and keeps the uid after that", () => {
  const s = fakeStorage();
  const index = W.readIndex(s, NOW);
  assert.equal(index.v, 1);
  assert.equal(index.active, "default");
  assert.equal(index.author, "");
  assert.equal(index.backupAt, null);
  assert.equal(index.projects.length, 1);
  const def = index.projects[0];
  assert.equal(def.id, "default");
  assert.equal(def.name, "My work");
  assert.match(def.uid, /^p-[a-z0-9]{8}$/);
  assert.equal(def.created, new Date(NOW).toISOString());
  assert.deepEqual(storedIndex(s), index);
  assert.equal(W.readIndex(s).projects[0].uid, def.uid, "the same uid the next time");
});

test("readIndex rebuilds a garbled index without touching the work", () => {
  for (const bad of ["{not json", "[]", "null", "42", JSON.stringify({ v: 2, projects: [] }), JSON.stringify({ v: 1, projects: "x" })]) {
    const s = fakeStorage({ [W.INDEX_KEY]: bad, "avinashba.story-map.v1": "{\"map\":1}" });
    const index = W.readIndex(s);
    assert.deepEqual(index.projects.map((p) => p.id), ["default"], bad);
    assert.equal(s.getItem("avinashba.story-map.v1"), "{\"map\":1}");
  }
});

test("readIndex repairs projects: bad ids, repeats, names, active and author", () => {
  const s = fakeStorage({
    [W.INDEX_KEY]: JSON.stringify({
      v: 1,
      active: "p-zzzzzzzz",
      author: "  Sam\n  Lee  ",
      backupAt: "not a date",
      projects: [
        { id: "p-aaaaaaaa", uid: "p-aaaaaaaa", name: "  Returns\tproject ", created: "2026-12-01T10:00:00Z", extra: "dropped" },
        { id: "default", uid: "p-dddddddd", name: "", created: 5 },
        { id: "p-aaaaaaaa", uid: "p-bbbbbbbb", name: "Repeat" },
        { id: "../evil", uid: "p-cccccccc", name: "Bad id" },
        { id: "p-cccccccc", uid: "p-aaaaaaaa", name: "x".repeat(200) },
        "nonsense",
      ],
    }),
  });
  const index = W.readIndex(s);
  assert.deepEqual(index.projects.map((p) => p.id), ["default", "p-aaaaaaaa", "p-cccccccc"]);
  assert.equal(index.projects[0].name, "My work");
  assert.equal(index.projects[0].uid, "p-dddddddd");
  assert.equal(index.projects[0].created, null);
  assert.deepEqual(index.projects[1], { id: "p-aaaaaaaa", uid: "p-aaaaaaaa", name: "Returns project", created: "2026-12-01T10:00:00.000Z" });
  assert.equal(index.projects[2].uid, "p-cccccccc", "a uid already used falls back to the id");
  assert.equal(index.projects[2].name.length, 80);
  assert.equal(index.active, "default");
  assert.equal(index.author, "Sam Lee");
  assert.equal(index.backupAt, null);
});

test("readIndex brings back work saved under a project the index doesn't list", () => {
  const s = fakeStorage({
    "avinashba.story-map.v1.p-orphan01": "{\"a\":1}",
    "avinashba.risk-register.v1.p-orphan01.comments": "[]",
    "avinashba.roadmap.v1.p-orphan02.backup": "{\"b\":2}",
    "avinashba.roadmap.v1.p-metaonly.meta": "{\"updated\":\"2026-12-01T10:00:00Z\"}",
    "avinashba.nowhere.v1.p-unknown1": "{}",
    "avinashba.story-map.v1.p-blank001": "   ",
  });
  const index = W.readIndex(s);
  assert.deepEqual(index.projects.map((p) => p.id), ["default", "p-orphan01", "p-orphan02"]);
  assert.deepEqual(index.projects.slice(1).map((p) => p.name), ["Recovered project", "Recovered project (2)"]);
  assert.equal(index.projects[1].uid, "p-orphan01");
});

test("writeIndex cleans and saves; setActive takes known projects only", () => {
  const s = fakeStorage();
  const p = W.createProject(s, "Returns", NOW);
  const index = W.readIndex(s);
  index.active = p.id;
  index.author = "Ana";
  const written = W.writeIndex(s, index);
  assert.equal(written.active, p.id);
  assert.equal(storedIndex(s).author, "Ana");
  assert.equal(W.setActive(s, "default"), true);
  assert.equal(storedIndex(s).active, "default");
  assert.equal(W.setActive(s, "p-nothere1"), false);
  assert.equal(storedIndex(s).active, "default");
});

// ---------------------------------------------------------------------------
// Projects

test("createProject trims the name, makes a unique id and uid, and numbers repeated names", () => {
  const s = fakeStorage();
  const a = W.createProject(s, "  Customer   returns  ", NOW);
  assert.match(a.id, /^p-[a-z0-9]{8}$/);
  assert.equal(a.uid, a.id);
  assert.equal(a.name, "Customer returns");
  assert.equal(a.created, new Date(NOW).toISOString());
  assert.equal(W.createProject(s, "customer returns").name, "customer returns (2)");
  assert.equal(W.createProject(s, "Customer returns").name, "Customer returns (3)");
  assert.equal(W.createProject(s, "My work").name, "My work (2)");
  assert.equal(W.createProject(s, "y".repeat(100)).name.length, 80);
  const index = W.readIndex(s);
  assert.equal(index.projects.length, 6);
  assert.equal(new Set(index.projects.map((p) => p.uid)).size, 6);
  assert.equal(index.active, "default", "creating doesn't switch");
  assert.throws(() => W.createProject(s, "   "), /Give the project a name/);
  assert.throws(() => W.createProject(s, null), /Give the project a name/);
});

test("renameProject renames, numbers a repeated name and refuses unknown or blank", () => {
  const s = fakeStorage();
  const a = W.createProject(s, "Alpha");
  W.createProject(s, "Beta");
  assert.equal(W.renameProject(s, a.id, " Gamma ").name, "Gamma");
  assert.equal(W.renameProject(s, a.id, "Beta").name, "Beta (2)");
  assert.equal(W.renameProject(s, a.id, "Beta (2)").name, "Beta (2)", "its own name isn't a repeat");
  assert.equal(W.renameProject(s, "default", "Personal").name, "Personal");
  assert.throws(() => W.renameProject(s, a.id, ""), /Give the project a name/);
  assert.throws(() => W.renameProject(s, "p-nothere1", "X"), /isn't in this browser/);
});

test("deleteProject removes the four keys in every tool, and My work can only be cleared", () => {
  const s = fakeStorage();
  const a = W.createProject(s, "Alpha");
  const b = W.createProject(s, "Beta");
  W.setActive(s, a.id);
  for (const id of [a.id, b.id, "default"]) {
    for (const t of ["story-map", "risk-register"]) {
      const k = W.dataKey(t, id);
      s.setItem(k, "{}");
      s.setItem(`${k}.backup`, "{}");
      s.setItem(`${k}.meta`, "{}");
      s.setItem(`${k}.comments`, "[]");
    }
  }
  s.setItem("avinashba.handoff", "{}");
  assert.equal(W.deleteProject(s, a.id), 8);
  const index = W.readIndex(s);
  assert.deepEqual(index.projects.map((p) => p.id), ["default", b.id]);
  assert.equal(index.active, "default");
  assert.equal(s.getItem(`avinashba.story-map.v1.${a.id}`), null);
  assert.equal(s.getItem(`avinashba.story-map.v1.${b.id}`), "{}");
  assert.equal(s.getItem("avinashba.story-map.v1"), "{}");
  assert.equal(s.getItem("avinashba.handoff"), "{}");
  assert.throws(() => W.deleteProject(s, "default"), /can't be deleted/);
  assert.throws(() => W.deleteProject(s, "../x"), /isn't in this browser/);

  assert.equal(W.clearProject(s, "default"), 8);
  for (const suffix of ["", ".backup", ".meta", ".comments"]) assert.equal(s.getItem(`avinashba.story-map.v1${suffix}`), null);
  assert.deepEqual(W.readIndex(s).projects.map((p) => p.id), ["default", b.id], "clearing keeps the project");
  assert.equal(s.getItem(`avinashba.risk-register.v1.${b.id}.comments`), "[]");
});

// ---------------------------------------------------------------------------
// Notes, state and summaries

test("recordSaved writes when, title and summary and keeps where the work came from", () => {
  const s = fakeStorage();
  W.recordArrival(s, "story-map", "default", "notes-to-stories", NOW);
  const meta = W.recordSaved(s, "story-map", "default", { title: "  Grocery\napp ", summary: "12 stories in 3 releases".repeat(10) }, LATER);
  assert.equal(meta.updated, new Date(LATER).toISOString());
  assert.equal(meta.title, "Grocery app");
  assert.equal(meta.summary.length, 120);
  assert.deepEqual(meta.from, [{ tool: "notes-to-stories", at: new Date(NOW).toISOString() }]);
  assert.deepEqual(W.readMeta(s, "story-map", "default"), meta);
  assert.equal(W.recordSaved(s, "nowhere", "default", {}), null);
  assert.equal(W.recordSaved(s, "roadmap", "default", null, NOW).title, "");
});

test("recordArrival keeps the last five arrivals and ignores unknown tools", () => {
  const s = fakeStorage();
  const tools = ["notes-to-stories", "story-splitter", "persona", "roadmap", "prioritization", "story-checker"];
  tools.forEach((t, i) => W.recordArrival(s, "story-map", "p-aaaaaaaa", t, NOW + i));
  const meta = W.readMeta(s, "story-map", "p-aaaaaaaa");
  assert.deepEqual(meta.from.map((f) => f.tool), tools.slice(1));
  assert.equal(meta.updated, null);
  assert.equal(W.recordArrival(s, "story-map", "p-aaaaaaaa", "nowhere"), null);
  assert.equal(W.recordArrival(s, "nowhere", "p-aaaaaaaa", "persona"), null);
  s.setItem("avinashba.persona.v1.meta", "{broken");
  assert.equal(W.readMeta(s, "persona", "default"), null);
});

test("toolState and projectSummary say what's saved where", () => {
  const s = fakeStorage();
  const p = W.createProject(s, "Returns", NOW);
  s.setItem(W.dataKey("story-map", p.id), "{\"map\":{}}");
  s.setItem(W.dataKey("roadmap", p.id), "");
  W.recordSaved(s, "story-map", p.id, { title: "Returns map", summary: "4 stories" }, NOW);
  W.recordSaved(s, "risk-register", p.id, { title: "", summary: "" }, LATER);
  s.setItem(W.dataKey("risk-register", p.id), "{\"risks\":[]}");
  W.addComment(s, "story-map", p.id, { text: "Looks good" }, NOW);
  const c = W.addComment(s, "story-map", p.id, { text: "Check this" }, NOW);
  W.setResolved(s, "story-map", p.id, c.id, true, LATER);

  const state = W.toolState(s, "story-map", p.id);
  assert.equal(state.hasWork, true);
  assert.ok(state.bytes > 0);
  assert.equal(state.meta.title, "Returns map");
  assert.equal(state.comments.length, 2);
  assert.equal(W.toolState(s, "roadmap", p.id).hasWork, false, "an empty value isn't work");
  assert.equal(W.toolState(s, "persona", p.id).hasWork, false);

  const sum = W.projectSummary(s, p.id);
  assert.equal(sum.project.name, "Returns");
  assert.equal(sum.active, false);
  assert.equal(sum.withWork, 2);
  assert.equal(sum.openComments, 1);
  assert.equal(sum.updated, new Date(LATER).toISOString());
  assert.equal(sum.tools.length, 22);
  const sm = sum.tools.find((t) => t.id === "story-map");
  assert.deepEqual([sm.name, sm.stage, sm.hasWork, sm.comments, sm.openComments], ["User Story Map", "plan", true, 2, 1]);
  assert.equal(W.projectSummary(s, "p-nothere1"), null);
});

test("usage counts only the tools' keys, at about two bytes a character", () => {
  const s = fakeStorage({ "avinashba.story-map.v1": "12345", "other.key": "x".repeat(100) });
  assert.deepEqual(W.usage(s), { bytes: 2 * ("avinashba.story-map.v1".length + 5), keys: 1 });
});

// ---------------------------------------------------------------------------
// Comments

test("comments: add, resolve, reopen and delete", () => {
  const s = fakeStorage();
  const a = W.addComment(s, "story-map", "default", { about: { id: "s1", label: "  Search\nfor items " }, text: "  Is this\r\nin the MVP?  ", author: " Ana " }, NOW);
  assert.match(a.id, /^c-[a-z0-9]{10}$/);
  assert.deepEqual(a, { id: a.id, about: { id: "s1", label: "Search for items" }, text: "Is this\nin the MVP?", author: "Ana", at: new Date(NOW).toISOString(), resolved: false, resolvedAt: null });
  const b = W.addComment(s, "story-map", "default", { text: "Whole map looks fine", about: "not an object" }, LATER);
  assert.equal(b.about, null);
  assert.equal(b.author, "");
  assert.deepEqual(W.comments(s, "story-map", "default").map((c) => c.id), [a.id, b.id]);

  assert.equal(W.setResolved(s, "story-map", "default", a.id, true, LATER).resolved, true);
  let stored = W.comments(s, "story-map", "default")[0];
  assert.equal(stored.resolvedAt, new Date(LATER).toISOString());
  assert.equal(W.setResolved(s, "story-map", "default", a.id, false, LATER + 1).resolvedAt, new Date(LATER + 1).toISOString());
  assert.equal(W.setResolved(s, "story-map", "default", "c-nothere", true), null);

  assert.equal(W.deleteComment(s, "story-map", "default", a.id), true);
  assert.equal(W.deleteComment(s, "story-map", "default", a.id), false);
  assert.equal(W.deleteComment(s, "story-map", "default", b.id), true);
  assert.equal(s.getItem("avinashba.story-map.v1.comments"), null, "no comments, no key");

  assert.throws(() => W.addComment(s, "story-map", "default", { text: "   " }), /Write a comment first/);
  assert.throws(() => W.addComment(s, "nowhere", "default", { text: "x" }), /only be added to a tool/);
  assert.equal(W.addComment(s, "story-map", "default", { text: "z".repeat(3000) }).text.length, 2000);
});

test("comments reads damaged stored comments as clean ones", () => {
  const s = fakeStorage({ "avinashba.raci-chart.v1.comments": "{oops" });
  assert.deepEqual(W.comments(s, "raci-chart", "default"), []);
  s.setItem("avinashba.raci-chart.v1.comments", JSON.stringify([
    { id: "c-1", text: "fine", at: "2026-12-01T00:00:00Z", resolved: "yes" },
    { id: "c-1", text: "repeat id" },
    { id: "bad id!", text: "dropped" },
    { id: "c-2", text: "" },
    null,
    { id: "c-3", text: "kept", about: { id: 7, label: "Row 7" }, extra: true },
  ]));
  const list = W.comments(s, "raci-chart", "default");
  assert.deepEqual(list.map((c) => c.id), ["c-1", "c-3"]);
  assert.equal(list[0].resolved, false);
  assert.deepEqual(list[1].about, { id: "7", label: "Row 7" });
  assert.equal("extra" in list[1], false);
});

test("mergeComments matches the project by uid, adds new ones once, and takes a newer resolved state", () => {
  const mine = fakeStorage();
  const p = W.createProject(mine, "Returns", NOW);
  const kept = W.addComment(mine, "story-map", p.id, { text: "Mine" }, NOW);

  // A colleague with the same project (same uid) adds and resolves comments.
  const theirs = fakeStorage();
  W.importProject(theirs, W.toProjectFile(mine, p.id, NOW), "new", NOW);
  const theirId = W.readIndex(theirs).projects[1].id;
  assert.equal(theirId, p.id, "the uid was free, so the project keeps it");
  W.setResolved(theirs, "story-map", theirId, kept.id, true, LATER);
  W.addComment(theirs, "story-map", theirId, { text: "Theirs", author: "Ben" }, LATER);
  W.addComment(theirs, "risk-register", theirId, { text: "A risk note" }, LATER);
  const file = W.parseFile(JSON.stringify(W.toCommentsFile(theirs, theirId, LATER)));
  assert.equal(file.kind, "comments");

  const r = W.mergeComments(mine, file.value);
  assert.deepEqual(r, { project: { id: p.id, uid: p.uid, name: "Returns" }, added: 2, updated: 1 });
  const list = W.comments(mine, "story-map", p.id);
  assert.deepEqual(list.map((c) => [c.text, c.resolved]), [["Mine", true], ["Theirs", false]]);
  assert.equal(W.comments(mine, "risk-register", p.id).length, 1);

  assert.deepEqual(W.mergeComments(mine, file.value), { project: r.project, added: 0, updated: 0 }, "the same file twice adds nothing");

  // Reopened here later than they resolved it: theirs doesn't win.
  W.setResolved(mine, "story-map", p.id, kept.id, false, LATER + 1000);
  assert.equal(W.mergeComments(mine, file.value).updated, 0);
  assert.equal(W.comments(mine, "story-map", p.id)[0].resolved, false);

  const stranger = { ...file.value, project: { uid: "p-nothere1", name: "Elsewhere" } };
  assert.throws(() => W.mergeComments(mine, stranger), /“Elsewhere”, which isn't in this browser/);
  assert.throws(() => W.mergeComments(mine, { project: {}, comments: {} }), /isn't in this browser/);
  assert.throws(() => W.mergeComments(mine, "nonsense"), /damaged/);
});

// ---------------------------------------------------------------------------
// Files

function sampleProject() {
  const s = fakeStorage();
  const p = W.createProject(s, "Customer returns", NOW);
  s.setItem(W.dataKey("story-map", p.id), JSON.stringify({ version: 1, map: { name: "Returns", activities: [] } }));
  W.recordSaved(s, "story-map", p.id, { title: "Returns", summary: "0 stories" }, NOW);
  W.recordArrival(s, "story-map", p.id, "notes-to-stories", NOW);
  s.setItem(W.dataKey("risk-register", p.id), JSON.stringify([{ title: "Late supplier" }]));
  s.setItem(W.dataKey("roadmap", p.id), "not json");
  W.addComment(s, "persona", p.id, { text: "Who is this for?" }, NOW);
  return { s, p };
}

test("toProjectFile and parseFile round trip a project", () => {
  const { s, p } = sampleProject();
  const file = W.toProjectFile(s, p.id, LATER);
  assert.equal(file.format, "avinashba-project");
  assert.equal(file.v, 1);
  assert.equal(file.exported, new Date(LATER).toISOString());
  assert.deepEqual(file.project, { uid: p.uid, name: "Customer returns" });
  assert.deepEqual(Object.keys(file.tools).sort(), ["persona", "risk-register", "story-map"], "unreadable work and empty tools are left out");
  assert.equal(file.tools.persona.data, null);
  assert.equal(file.tools.persona.comments.length, 1);
  assert.equal(file.tools["story-map"].meta.from[0].tool, "notes-to-stories");
  const parsed = W.parseFile(JSON.stringify(file));
  assert.equal(parsed.kind, "project");
  assert.deepEqual(parsed.value, file);
  assert.throws(() => W.toProjectFile(s, "p-nothere1"), /isn't in this browser/);
});

test("toWorkspaceFile has every project, notes the download, and parses back", () => {
  const { s } = sampleProject();
  const file = W.toWorkspaceFile(s, LATER);
  assert.equal(file.format, "avinashba-workspace");
  assert.equal(file.projects.length, 2);
  assert.deepEqual(file.projects.map((p) => p.project.name), ["My work", "Customer returns"]);
  assert.equal(W.readIndex(s).backupAt, new Date(LATER).toISOString());
  const parsed = W.parseFile(JSON.stringify(file));
  assert.equal(parsed.kind, "workspace");
  assert.deepEqual(parsed.value, file);
});

test("toCommentsFile has the project, the author and the comments by tool", () => {
  const { s, p } = sampleProject();
  const index = W.readIndex(s);
  index.author = "Ana";
  W.writeIndex(s, index);
  const file = W.toCommentsFile(s, p.id, LATER);
  assert.equal(file.format, "avinashba-comments");
  assert.equal(file.author, "Ana");
  assert.deepEqual(file.project, { uid: p.uid, name: "Customer returns" });
  assert.deepEqual(Object.keys(file.comments), ["persona"]);
  assert.deepEqual(W.parseFile(JSON.stringify(file)).value, file);
});

test("parseFile refuses what isn't a file from the tools, with a plain message", () => {
  const good = W.toProjectFile(sampleProject().s, "default", NOW);
  const make = (change) => JSON.stringify(change(JSON.parse(JSON.stringify(good))));
  assert.throws(() => W.parseFile("{not json"), /isn't a file from these tools/);
  assert.throws(() => W.parseFile(42), /isn't a file from these tools/);
  assert.throws(() => W.parseFile("[]"), /isn't a file from these tools/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, format: "something-else" }))), /isn't a file from these tools/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, format: "__proto__" }))), /isn't a file from these tools/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, v: 2 }))), /newer version/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, v: "1" }))), /isn't a file from these tools/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, tools: { "secret-tool": { data: {} } } }))), /tool these pages don't have \(“secret-tool”\)/);
  assert.throws(() => W.parseFile('{"format":"avinashba-project","v":1,"project":{},"tools":{"__proto__":{"data":{}}}}'), /tool these pages don't have/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, tools: { roadmap: { data: "a string" } } }))), /damaged/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, tools: { roadmap: { data: 5 } } }))), /damaged/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, tools: { roadmap: { data: {}, comments: "x" } } }))), /damaged/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, tools: { roadmap: { data: {}, meta: [] } } }))), /damaged/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, tools: { roadmap: [] } }))), /damaged/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, tools: [] }))), /damaged/);
  assert.throws(() => W.parseFile(make((f) => ({ ...f, project: "x" }))), /damaged/);
  assert.throws(() => W.parseFile('{"format":"avinashba-workspace","v":1,"projects":{}}'), /damaged/);
  assert.throws(() => W.parseFile('{"format":"avinashba-workspace","v":1,"projects":[]}'), /no projects/);
  assert.throws(() => W.parseFile('{"format":"avinashba-workspace","v":1,"projects":[{"project":{},"tools":{"x":{}}}]}'), /don't have/);
  assert.throws(() => W.parseFile('{"format":"avinashba-comments","v":1,"project":{},"comments":{"roadmap":"x"}}'), /damaged/);
  assert.throws(() => W.parseFile(" ".repeat(10 * 1024 * 1024 + 1)), /too big/);
});

test("parseFile keeps known fields only, caps text and reads a byte-order mark", () => {
  const text = "﻿" + JSON.stringify({
    format: "avinashba-project",
    v: 1,
    exported: "2026-12-10T09:00:00Z",
    surprise: "<script>",
    project: { uid: "not a uid", name: "n".repeat(500), owner: "x" },
    tools: {
      "story-map": {
        data: [1, 2],
        meta: { updated: "yesterday", title: "t".repeat(500), summary: "s", from: [{ tool: "persona", at: "2026-12-01T00:00:00Z" }, { tool: "evil", at: "2026-12-01T00:00:00Z" }], x: 1 },
        comments: [{ id: "c-1", text: "Hi", author: "a".repeat(300), resolved: true, resolvedAt: "2026-12-02T00:00:00Z", hack: 1 }],
        extra: 1,
      },
    },
  });
  const { kind, value } = W.parseFile(text);
  assert.equal(kind, "project");
  assert.equal("surprise" in value, false);
  assert.deepEqual(Object.keys(value.project), ["uid", "name"]);
  assert.equal(value.project.uid, "");
  assert.equal(value.project.name.length, 80);
  const sm = value.tools["story-map"];
  assert.deepEqual(Object.keys(sm), ["data", "meta", "comments"]);
  assert.deepEqual(sm.data, [1, 2]);
  assert.equal(sm.meta.updated, null);
  assert.equal(sm.meta.title.length, 200);
  assert.deepEqual(sm.meta.from, [{ tool: "persona", at: "2026-12-01T00:00:00.000Z" }]);
  assert.equal(sm.comments[0].author.length, 80);
  assert.equal("hack" in sm.comments[0], false);
});

test("importProject new keeps a free uid, and takes a fresh one when it's taken", () => {
  const { s, p } = sampleProject();
  const file = W.parseFile(JSON.stringify(W.toProjectFile(s, p.id, NOW))).value;

  const other = fakeStorage();
  const r = W.importProject(other, file, "new", LATER);
  assert.deepEqual(r.project, { id: p.uid, uid: p.uid, name: "Customer returns" });
  assert.deepEqual(r.tools.sort(), ["risk-register", "story-map"]);
  assert.deepEqual(r.backups, []);
  assert.equal(other.getItem(W.dataKey("story-map", p.uid)), s.getItem(W.dataKey("story-map", p.id)));
  assert.equal(W.readMeta(other, "story-map", p.uid).title, "Returns");
  assert.equal(W.comments(other, "persona", p.uid).length, 1);
  assert.equal(W.readIndex(other).active, "default", "importing doesn't switch");

  const again = W.importProject(other, file, "new", LATER);
  assert.notEqual(again.project.uid, p.uid);
  assert.equal(again.project.id, again.project.uid);
  assert.equal(again.project.name, "Customer returns (2)");

  const nameless = W.importProject(other, { project: { uid: "bad" }, tools: {} }, "new");
  assert.equal(nameless.project.name, "Opened project");
  assert.match(nameless.project.uid, /^p-[a-z0-9]{8}$/);
});

test("importProject update replaces each tool's work, keeps the old work as its backup and merges comments", () => {
  const { s, p } = sampleProject();
  const other = fakeStorage();
  W.importProject(other, W.toProjectFile(s, p.id, NOW), "new", NOW);
  // Changes here, and on the other computer.
  other.setItem(W.dataKey("story-map", p.uid), "{\"mine\":true}");
  other.setItem(W.dataKey("gantt-chart", p.uid), "{\"only\":\"here\"}");
  W.addComment(other, "persona", p.uid, { text: "Local comment" }, NOW);
  s.setItem(W.dataKey("story-map", p.id), "{\"theirs\":true}");
  W.addComment(s, "persona", p.id, { text: "Their new comment" }, LATER);

  const r = W.importProject(other, W.toProjectFile(s, p.id, LATER), "update", LATER);
  assert.equal(r.project.uid, p.uid);
  assert.deepEqual(r.backups, ["story-map"], "unchanged tools need no backup");
  assert.equal(other.getItem(W.dataKey("story-map", p.uid)), "{\"theirs\":true}");
  assert.equal(other.getItem(`${W.dataKey("story-map", p.uid)}.backup`), "{\"mine\":true}");
  assert.equal(other.getItem(W.dataKey("gantt-chart", p.uid)), "{\"only\":\"here\"}", "tools not in the file are left alone");
  assert.deepEqual(W.comments(other, "persona", p.uid).map((c) => c.text).sort(), ["Local comment", "Their new comment", "Who is this for?"]);
  assert.equal(W.readIndex(other).projects.length, 2);

  assert.throws(() => W.importProject(fakeStorage(), W.toProjectFile(s, p.id), "update"), /no “Customer returns” in this browser to update/);
  assert.throws(() => W.importProject(other, W.toProjectFile(s, p.id), "merge"), /Choose whether/);
  assert.throws(() => W.importProject(other, { project: {}, tools: { nowhere: {} } }, "new"), /don't have/);
});

test("functions that change something say so plainly when storage is full", () => {
  const s = fakeStorage();
  W.readIndex(s);
  s.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  assert.throws(() => W.createProject(s, "Full"), /didn't let the page save/);
  assert.throws(() => W.addComment(s, "roadmap", "default", { text: "x" }), /didn't let the page save/);
  assert.equal(W.readIndex(s).projects.length, 1, "reading still works");
});

// ---------------------------------------------------------------------------
// Share links

test("encodeShare and decodeShare round trip, compressed (z.)", async () => {
  const share = W.makeShare({ tool: "story-map", title: "Grocery app", project: { uid: "p-k3j9x2ab", name: "Returns" }, author: "Ana", data: { map: { name: "Grocery app – “quotes” and ünïcode ✓", n: [1, 2, 3] } } }, NOW);
  assert.equal(share.at, new Date(NOW).toISOString());
  const code = await W.encodeShare(share);
  assert.match(code, /^z\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await W.decodeShare(code), share);
  assert.deepEqual(W.readShare(await W.decodeShare(code)), {
    tool: "story-map", data: share.data, title: "Grocery app", summary: "", project: { uid: "p-k3j9x2ab", name: "Returns" }, author: "Ana", at: share.at,
  });
  assert.deepEqual(await W.decodeShare(`${code}.`), share, "a full stop pasted on the end is ignored");
  assert.deepEqual(await W.decodeShare(encodeURIComponent(code)), share);
});

test("encodeShare falls back to plain base64url (j.) without CompressionStream", async () => {
  const saved = globalThis.CompressionStream;
  delete globalThis.CompressionStream;
  try {
    const value = { a: "ünïcode ✓", list: [true, null, 3.5] };
    const code = await W.encodeShare(value);
    assert.match(code, /^j\.[A-Za-z0-9_-]+$/);
    assert.equal(Buffer.from(code.slice(2), "base64url").toString("utf8"), JSON.stringify(value));
    assert.deepEqual(await W.decodeShare(code), value);
  } finally {
    globalThis.CompressionStream = saved;
  }
});

test("decodeShare refuses damaged, cut or oversized links with a plain message", async () => {
  const code = await W.encodeShare({ tool: "story-map", data: { text: "x".repeat(5000) + Math.random() } });
  await assert.rejects(W.decodeShare(code.slice(0, Math.floor(code.length / 2))), /damaged or cut short/);
  await assert.rejects(W.decodeShare("z.@@@@"), /damaged or cut short/);
  await assert.rejects(W.decodeShare("q.abcd"), /damaged or cut short/);
  await assert.rejects(W.decodeShare("z."), /damaged or cut short/);
  await assert.rejects(W.decodeShare("j.a"), /damaged or cut short/);
  await assert.rejects(W.decodeShare(`j.${Buffer.from("not json").toString("base64url")}`), /damaged or cut short/);
  await assert.rejects(W.decodeShare(`j.${Buffer.from("[1,2]").toString("base64url")}`), /damaged or cut short/);
  await assert.rejects(W.decodeShare(`j.${Buffer.from([0xff, 0xfe, 0x00]).toString("base64url")}`), /damaged or cut short/);
  await assert.rejects(W.decodeShare(null), /damaged or cut short/);
  await assert.rejects(W.decodeShare(`j.${"A".repeat(200004)}`), /more than these tools can open/);
  // A small link that unpacks to more than 3 MB.
  const bomb = await W.encodeShare({ fill: "0".repeat(4 * 1024 * 1024) });
  assert.ok(bomb.length < 20000);
  await assert.rejects(W.decodeShare(bomb), /more than these tools can open/);
});

test("readShare takes only a share for a known tool with work in it", () => {
  const ok = W.makeShare({ tool: "roadmap", data: [] }, NOW);
  assert.equal(W.readShare(ok).tool, "roadmap");
  assert.equal(W.readShare({ ...ok, tool: "nowhere" }), null);
  assert.equal(W.readShare({ ...ok, data: "text" }), null);
  assert.equal(W.readShare({ ...ok, data: null }), null);
  assert.equal(W.readShare({ ...ok, format: "x" }), null);
  assert.equal(W.readShare({ ...ok, v: 2 }), null);
  assert.equal(W.readShare([]), null);
  const odd = W.readShare({ ...ok, title: 5, author: { x: 1 }, project: "x", at: "soon" });
  assert.deepEqual([odd.title, odd.author, odd.project, odd.at], ["5", "", { uid: "", name: "" }, null]);
});

// ---------------------------------------------------------------------------
// In Node there's no page

test("the page functions are safe without a browser", async () => {
  assert.equal(W.key("story-map"), "avinashba.story-map.v1");
  assert.deepEqual(W.project(), { id: "default", uid: "", name: "My work" });
  assert.equal(W.hasShare(), false);
  assert.equal(await W.receiveShare("story-map"), null);
  assert.equal(W.register("story-map", {}), null);
  assert.equal(W.storage(), null);
  W.saved("story-map", { title: "x" });
  W.noteArrival("persona", "story-map");
  W.requestPersist();
  W.refresh();
});

test("shortDate is the same in every language setting", () => {
  const year = new Date().getFullYear();
  assert.equal(W.shortDate(new Date(year, 11, 10, 12).toISOString()), "10 Dec");
  assert.equal(W.shortDate("2025-03-04T12:00:00Z"), "4 Mar 2025");
  assert.equal(W.shortDate(new Date(year, 0, 2, 12).toISOString(), true), `2 Jan ${year}`);
  assert.equal(W.shortDate("nonsense"), "");
});
