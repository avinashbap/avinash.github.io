// Projects, sharing and comments: the storage key, the note for My
// workspace, the project pack, comment items and what the page opens with.
// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../src/gantt.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");
const W = require("../../shared/workspace.js");

const KEY = "avinashba.gantt-chart.v1";
const DEF = "website-relaunch";
const TODAY = G.parseDate("2026-12-10");

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// The value a share link or a project file carries: the plan as stored.
const stored = (plan) => JSON.parse(G.serializeWork(plan));
const samplePlan = (s) => G.samplePlan(s, TODAY);
const mine = () => G.normalize({ name: "Mine", tasks: [{ name: "t", start: "2027-01-04", days: 3 }] });

// Loads gantt.js again as a tool page would, with a stand-in workspace.
function loadWith(workspace) {
  const file = require.resolve("../src/gantt.js");
  delete require.cache[file];
  global.AvinashWorkspace = workspace;
  try {
    return require(file);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
  }
}

test("outside a tool page the storage key is the one the tool always used", () => {
  assert.equal(G.STORAGE_KEY, KEY);
  assert.equal(G.BACKUP_KEY, `${KEY}.backup`);
});

test("on a tool page the storage key belongs to the page's project", () => {
  const M = loadWith({ key: (tool) => W.dataKey(tool, "p-abcd1234") });
  assert.equal(M.STORAGE_KEY, "avinashba.gantt-chart.v1.p-abcd1234");
  assert.equal(M.BACKUP_KEY, "avinashba.gantt-chart.v1.p-abcd1234.backup");
  // "My work" keeps the old key, so work saved before projects is in it.
  assert.equal(loadWith(W).STORAGE_KEY, KEY);
});

test("the workspace knows this tool by its global and core scripts", () => {
  const tool = W.toolById(G.TOOL_ID);
  assert.equal(tool.global, "Gantt");
  assert.ok(tool.scripts.includes("src/gantt.js"));
  assert.equal(typeof G.pack, "function");
});

test("workInfo gives the plan's name and a short count", () => {
  assert.deepEqual(G.workInfo(samplePlan(SAMPLES[0])), { title: "Relaunching the website", summary: "10 tasks and 2 milestones, ends 12 Jan 2027" });
  assert.deepEqual(G.workInfo(samplePlan(SAMPLES[1])), { title: "Moving to the new office", summary: "8 tasks and 2 milestones, ends 22 Dec 2026" });
  assert.deepEqual(G.workInfo(G.templatePlan(TEMPLATES[0], TODAY)), { title: "", summary: "7 tasks and 1 milestone, ends 12 Mar 2027" });
  assert.deepEqual(G.workInfo(mine()), { title: "Mine", summary: "1 task, ends 6 Jan 2027" });
  assert.deepEqual(G.workInfo({ tasks: [{ name: "Launch", milestone: true }, { name: "No date" }] }), { title: "", summary: "1 task and 1 milestone, no dates yet" });
  assert.deepEqual(G.workInfo(G.blankPlan()), { title: "", summary: "No tasks yet" });
  assert.deepEqual(G.workInfo("nope"), { title: "", summary: "No tasks yet" });
});

test("the summary stays short for the biggest plan", () => {
  const tasks = Array.from({ length: 300 }, (_, i) => ({ name: `T${i}`, start: "2027-01-04", days: 2000, milestone: i % 2 === 0 }));
  const info = G.workInfo({ name: "n".repeat(900), tasks });
  assert.equal(info.title.length, 200);
  assert.ok(info.summary.length <= 60, info.summary);
  assert.match(info.summary, /^100 tasks and 100 milestones, ends /);
});

test("pack gives the plan as scheduled, for every sample and the template", () => {
  for (const plan of [...SAMPLES.map(samplePlan), G.templatePlan(TEMPLATES[0], TODAY)]) {
    const p = G.pack(stored(plan));
    assert.ok(p, plan.name);
    assert.equal(p.title, plan.name);
    const lines = p.markdown.split("\n");
    assert.match(lines[0], /^Starts \w{3} \d+ \w{3} \d{4} and ends .*: \d+ working days\.$/, plan.name);
    assert.ok(lines.includes(`| ${G.COLUMNS.join(" | ")} |`), plan.name);
    assert.equal(lines.filter((l) => /^\| /.test(l)).length, 2 + plan.tasks.filter(G.isUsed).length, plan.name);
    assert.ok(lines.some((l) => l.startsWith("**Critical path:** ")), plan.name);
    // Only the subset the project pack reads: no top-level headings, HTML or links.
    assert.equal(lines.some((l) => /^#{1,2} /.test(l)), false, plan.name);
    assert.equal(/<[a-z!/]/i.test(p.markdown), false, plan.name);
    assert.equal(/\]\(/.test(p.markdown), false, plan.name);
  }
});

test("pack puts the checks under a heading", () => {
  const p = G.pack(stored(samplePlan(SAMPLES[1])));
  assert.match(p.markdown, /\n### Checks\n\n- Problem: 2 tasks wait for each other in a loop\./);
  assert.equal(/### Checks/.test(G.pack(stored(G.templatePlan(TEMPLATES[0], TODAY))).markdown), false);
});

test("pack escapes text that would read as formatting; the export doesn't change", () => {
  const plan = G.normalize({ name: "P", tasks: [{ name: "Set_up *the* `db` [x](y) <b>", group: "A|B", start: "2027-01-04", days: 2, after: "#9" }] });
  const p = G.pack(stored(plan));
  assert.match(p.markdown, /\| Set\\_up \\\*the\\\* \\`db\\` \\\[x\\\]\(y\) \\<b\\> \| A\\\|B \|/);
  const md = G.toMarkdown(G.schedule(plan));
  assert.match(md, /^## P\n/);
  assert.match(md, /\| Set_up \*the\* `db` \[x\]\(y\) <b> \| A\\\|B \|/);
  assert.match(md, /\nChecks:\n- Warning: /);
});

test("pack returns null for empty or unusable work, and never throws", () => {
  const bad = [undefined, null, "", "garbage", 42, true, [], {}, { version: 1 }, { version: 2, plan: { tasks: [] } },
    { version: 1, plan: { tasks: "x" } }, { version: 1, plan: [] }, stored(G.blankPlan()), stored({ name: "Only a name", tasks: [{}, {}] }),
    { get version() { throw new Error("boom"); } }];
  bad.forEach((v, i) => assert.equal(G.pack(v), null, `value ${i}`));
});

test("pack caps huge saved work", () => {
  const tasks = Array.from({ length: 5000 }, (_, i) => ({ name: `${"x".repeat(5000)} ${i}`, start: "2027-01-04", days: 99999, after: "#1, #2, #3" }));
  const p = G.pack({ version: 1, plan: { name: "Big", tasks } });
  assert.ok(p);
  assert.equal(p.markdown.split("\n").filter((l) => /^\| x/.test(l)).length, G.MAX_TASKS);
});

test("comment items are the tasks and milestones with anything in them", () => {
  const items = G.commentItems(samplePlan(SAMPLES[0]));
  assert.equal(items.length, 12);
  assert.deepEqual(items[0], { id: "task:kick-off", label: "Kick-off (milestone)", index: 0 });
  assert.deepEqual(items[1], { id: "task:agree goals and scope", label: "Agree goals and scope", index: 1 });
  for (const x of items) assert.ok(x.id.length <= 200 && x.label.length > 0);
  assert.equal(new Set(items.map((x) => x.id)).size, items.length);
});

test("a task keeps its comment id when it moves; unnamed tasks go by row", () => {
  const plan = G.normalize({ tasks: [{ name: "Build", start: "2027-01-04" }, {}, { name: "", start: "2027-01-04" }, { name: "build", start: "2027-01-05" }, { name: "Test", after: "Build" }] });
  const items = G.commentItems(plan);
  assert.deepEqual(items.map((x) => x.id), ["task:build", "task-no:3", "task:build~2", "task:test"]);
  assert.deepEqual(items.map((x) => x.index), [0, 2, 3, 4]);
  assert.equal(items[1].label, "Task 3");
  const moved = G.commentItems(G.moveTask(plan, 4, -1));
  assert.equal(moved.find((x) => x.id === "task:test").index, 3);
  assert.deepEqual(G.commentItems(null), []);
});

test("a share link's plan wins over a sample link and saved work, and isn't saved", () => {
  const s = memoryStorage();
  G.saveWork(s, mine());
  const before = new Map(s.data);
  const shared = stored(samplePlan(SAMPLES[2]));
  const start = G.startingPoint("#sample=office-move", s, SAMPLES, DEF, TODAY, shared);
  assert.equal(start.from, "shared");
  assert.equal(start.sampleId, null);
  assert.equal(start.plan.name, "Closing the books in five days instead of eight");
  assert.deepEqual(s.data, before);
});

test("a share link that doesn't hold a plan is passed over", () => {
  const s = memoryStorage();
  G.saveWork(s, mine());
  for (const shared of [{ version: 1, register: { risks: [] } }, ["a"], { version: 9, plan: { tasks: [] } }]) {
    assert.equal(G.startingPoint("", s, SAMPLES, DEF, TODAY, shared).from, "saved");
    assert.equal(G.startingPoint("#sample=office-move", s, SAMPLES, DEF, TODAY, shared).from, "link");
  }
  assert.equal(G.startingPoint("", memoryStorage(), SAMPLES, DEF, TODAY, null).from, "example");
});

test("a saved plan that can't be read opens as an empty one, not the example", () => {
  const huge = JSON.stringify({ version: 1, plan: { tasks: "x".repeat(2e6) } });
  for (const raw of ["{not json", "garbage", "[]", "42", JSON.stringify({ version: 2, plan: { tasks: [] } }), huge]) {
    const start = G.startingPoint("", memoryStorage({ [KEY]: raw }), SAMPLES, DEF, TODAY);
    assert.equal(start.from, "damaged", raw.slice(0, 40));
    assert.deepEqual(start.plan, G.blankPlan());
    assert.equal(start.sampleId, null);
  }
  assert.equal(G.startingPoint("", memoryStorage({ [KEY]: "" }), SAMPLES, DEF, TODAY).from, "example");
});

test("a huge saved plan with the right shape is capped, not refused", () => {
  const tasks = Array.from({ length: 1000 }, () => ({ name: "y".repeat(10000), start: "not a date", days: 1e9, done: 500, milestone: "yes" }));
  const start = G.startingPoint("", memoryStorage({ [KEY]: JSON.stringify({ version: 1, plan: { name: "n".repeat(9999), tasks } }) }), SAMPLES, DEF, TODAY);
  assert.equal(start.from, "saved");
  assert.equal(start.plan.tasks.length, G.MAX_TASKS);
  assert.equal(start.plan.name.length, 200);
  const t = start.plan.tasks[0];
  assert.deepEqual([t.name.length, t.start, t.days, t.done, t.milestone], [200, "", 2000, 100, false]);
});

test("workFrom reads the stored shape only", () => {
  assert.deepEqual(G.workFrom(stored(mine())), mine());
  assert.equal(G.workFrom(mine()), null);
  assert.equal(G.workFrom(null), null);
  assert.equal(G.rawWork(null), null);
  assert.equal(G.rawWork(memoryStorage({ [KEY]: "abc" })), "abc");
});

test("the page has a Download PNG button by the other downloads and loads image.js before its own scripts", () => {
  const page = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "index.html"), "utf8");
  assert.match(page, /<button type="button" id="download">Download<\/button>\s*<button type="button" id="download-png">Download PNG<\/button>/);
  const srcs = [...page.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  const at = srcs.indexOf("../shared/image.js");
  assert.ok(at > 0 && srcs.slice(at + 1).every((s) => s.startsWith("src/")), srcs.join(", "));
  assert.ok(srcs.slice(0, at).every((s) => s.startsWith("../shared/")));
});
