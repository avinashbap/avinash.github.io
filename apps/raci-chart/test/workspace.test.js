// Run with: node --test
// Projects, share links, comments and the project pack: the storage key per
// project, the summary for My workspace, the items a comment can be about,
// pack() for the project pack, reading a share link and what the page opens
// with when the saved chart can't be read.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const R = require("../src/raci.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");
const W = require("../../shared/workspace.js");

const KEY = "avinashba.raci-chart.v1";
const ROOT = path.join(__dirname, "..");
const app = fs.readFileSync(path.join(ROOT, "src", "app.js"), "utf8");
const stored = (chart) => JSON.parse(R.serializeWork(chart));

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// Runs the tool's own scripts as the page does, with a stand-in window.
function loadInPage(self) {
  const context = vm.createContext({ self });
  for (const file of W.toolById("raci-chart").scripts) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), context, { filename: file });
  }
  return self.Raci;
}

// ---------------------------------------------------------------------------
// Storage key

test("in Node the key is the one the tool always used, which is My work's", () => {
  assert.equal(R.STORAGE_KEY, KEY);
  assert.equal(R.BACKUP_KEY, `${KEY}.backup`);
  assert.equal(W.dataKey("raci-chart", W.DEFAULT_ID), KEY);
});

test("in the page the key comes from the workspace, for the page's project", () => {
  const Raci = loadInPage({ AvinashWorkspace: { key: (t) => `avinashba.${t}.v1.p-abcd1234` } });
  assert.equal(Raci.STORAGE_KEY, "avinashba.raci-chart.v1.p-abcd1234");
  assert.equal(Raci.BACKUP_KEY, "avinashba.raci-chart.v1.p-abcd1234.backup");
  const s = memoryStorage();
  assert.equal(Raci.saveWork(s, SAMPLES[0].chart), true);
  assert.deepEqual([...s.data.keys()], ["avinashba.raci-chart.v1.p-abcd1234"]);
});

test("a page without the workspace keeps the old key", () => {
  assert.equal(loadInPage({}).STORAGE_KEY, KEY);
  assert.equal(loadInPage({ AvinashWorkspace: {} }).STORAGE_KEY, KEY);
});

test("the workspace's script list loads pack() on the tool's global", () => {
  const tool = W.toolById("raci-chart");
  assert.equal(tool.global, "Raci");
  const Raci = loadInPage({});
  assert.equal(typeof Raci.pack, "function");
  assert.equal(Raci.pack(stored(SAMPLES[0].chart)).title, SAMPLES[0].chart.name);
});

// ---------------------------------------------------------------------------
// Summary for My workspace

test("summary counts tasks, roles and tasks with a problem in plain words", () => {
  const got = Object.fromEntries([...SAMPLES, ...TEMPLATES].map((s) => [s.id, R.summary(s.chart)]));
  assert.deepEqual(got, {
    "feature-release": "7 tasks, 5 roles, 2 with problems",
    "monthly-reporting": "5 tasks, 5 roles, 1 with a problem",
    "new-hire-onboarding": "7 tasks, 6 roles, 2 with problems",
    "scrum-team": "6 tasks, 4 roles, 6 with problems",
    "project-team": "6 tasks, 6 roles, 6 with problems",
    "vendor-roll-out": "6 tasks, 6 roles, 6 with problems",
  });
  assert.equal(R.summary(R.blankChart()), "No tasks yet, 3 roles");
  assert.equal(R.summary({ roles: [], tasks: [] }), "No tasks yet");
  assert.equal(R.summary({ roles: ["a", "b"], tasks: [{ name: "t", cells: ["A", "R"] }] }), "1 task, 2 roles");
  assert.equal(R.summary(null), "No tasks yet");
});

test("summary is at most 60 characters, even for the biggest chart", () => {
  const roles = Array.from({ length: R.MAX_ROLES }, (_, i) => `Role ${i + 1}`);
  const big = { roles, tasks: Array.from({ length: R.MAX_TASKS }, (_, i) => ({ name: `Task ${i}`, cells: roles.map(() => "C") })) };
  assert.equal(R.summary(big), "300 tasks, 30 roles, 300 with problems");
  for (const s of [...SAMPLES, ...TEMPLATES]) assert.ok(R.summary(s.chart).length <= 60);
});

test("the page tells the workspace after every save, with the chart's name and the summary", () => {
  assert.match(app, /if \(R\.saveWork\(storage, chart\)\) noteSaved\(\);/);
  assert.match(app, /W\.saved\(TOOL, \{ title: chart\.name, summary: R\.summary\(chart\) \}\)/);
  assert.match(app, /const TOOL = "raci-chart";/);
});

// ---------------------------------------------------------------------------
// What a comment can be about

test("comment items are each task in use and each role, with the field to go to", () => {
  const items = R.commentItems(SAMPLES[0].chart);
  const c = R.normalize(SAMPLES[0].chart);
  assert.equal(items.length, c.tasks.length + c.roles.length);
  assert.deepEqual(items[0], { id: "task:agree what's in the release", label: "Task: Agree what's in the release", target: "task-0" });
  assert.deepEqual(items[c.tasks.length], { id: "role:product owner", label: "Role: Product owner", target: "role-0" });
  for (const s of [...SAMPLES, ...TEMPLATES]) {
    const list = R.commentItems(s.chart);
    assert.equal(new Set(list.map((x) => x.id)).size, list.length, `${s.id}: ids are unique`);
    for (const x of list) {
      assert.match(x.label, /^(Task|Role): \S/);
      assert.match(x.target, /^(task|role)-\d+$/);
      assert.ok(x.id.length <= 200);
    }
  }
  // The fields the page draws have those ids.
  assert.match(app, /id: `task-\$\{ti\}`/);
  assert.match(app, /const id = `role-\$\{ri\}`;/);
});

test("comment ids stay the same when tasks and roles move", () => {
  const c = R.normalize(SAMPLES[0].chart);
  const before = new Map(R.commentItems(c).map((x) => [x.id, x.label]));
  const moved = R.moveRole(R.moveTask(c, 0, 1), 0, 1);
  const after = R.commentItems(moved);
  assert.deepEqual(new Map(after.map((x) => [x.id, x.label])), before);
  assert.equal(after.find((x) => x.id === "task:agree what's in the release").target, "task-1");
  assert.equal(after.find((x) => x.id === "role:product owner").target, "role-1");
});

test("repeated names get #2, unnamed tasks their place, and unused rows are left out", () => {
  const items = R.commentItems({
    roles: ["Lead", "lead ", ""],
    tasks: [
      { name: "Plan", cells: ["A", "", ""] },
      { name: "  PLAN ", cells: [] },
      { name: "", cells: ["", "R", ""] },
      { name: "", cells: [] },
    ],
  });
  assert.deepEqual(items.map((x) => [x.id, x.label, x.target]), [
    ["task:plan", "Task: Plan", "task-0"],
    ["task:plan#2", "Task: PLAN", "task-1"],
    ["task:#3", "Task: Task 3", "task-2"],
    ["role:lead", "Role: Lead", "role-0"],
    ["role:lead#2", "Role: lead", "role-1"],
    ["role:#3", "Role: Role 3", "role-2"],
  ]);
  assert.deepEqual(R.commentItems(null), []);
  assert.deepEqual(R.commentItems("x"), []);
});

test("the page registers the bar with items, focusItem, isSample and flush", () => {
  assert.match(app, /W\.register\(TOOL, \{/);
  for (const name of ["items:", "focusItem(id)", "isSample:", "flush:"]) assert.ok(app.includes(name), name);
  assert.match(app, /R\.commentItems\(chart\)\.map\(\(\{ id, label \}\) => \(\{ id, label \}\)\)/);
});

// ---------------------------------------------------------------------------
// The project pack

test("pack gives every sample and template a title and Markdown in the pack's subset", () => {
  for (const s of [...SAMPLES, ...TEMPLATES]) {
    const p = R.pack(stored(s.chart));
    assert.ok(p, s.id);
    assert.equal(p.title, s.chart.name, `${s.id}: title`);
    assert.equal(typeof p.markdown, "string");
    assert.doesNotMatch(p.markdown, /^#{1,2} /m, `${s.id}: no # or ## headings`);
    assert.doesNotMatch(p.markdown, /^#{5,}/m, `${s.id}: no headings below ####`);
    assert.doesNotMatch(p.markdown, /<\/?[a-z][^>]*>/i, `${s.id}: no HTML`);
    assert.doesNotMatch(p.markdown, /\]\(/, `${s.id}: no links`);
    assert.doesNotMatch(p.markdown, /^>/m, `${s.id}: no quotes`);
    assert.match(p.markdown, /^### Chart$/m);
    assert.match(p.markdown, /^### Checks$/m);
    assert.match(p.markdown, /^### Letters per role$/m);
    assert.match(p.markdown, /^R = Responsible, A = Accountable, C = Consulted, I = Informed$/m);
    const c = R.normalize(s.chart);
    for (const role of c.roles) assert.ok(p.markdown.includes(role), `${s.id}: ${role}`);
    for (const t of c.tasks) assert.ok(p.markdown.includes(t.name.replace(/[\\`*_|[\]<>#]/g, "\\$&")), `${s.id}: ${t.name}`);
  }
});

test("pack writes the chart, the checks and the letters per role", () => {
  const md = R.pack(stored(SAMPLES[0].chart)).markdown;
  assert.match(md, /^3 problems and 2 warnings in 7 tasks\.$/m);
  assert.match(md, /^\| Task \| Product owner \| Business analyst \| Developer \| Tester \| Support lead \|$/m);
  assert.match(md, /^\| --- \| --- \| --- \| --- \| --- \| --- \|$/m);
  assert.match(md, /^\| Test the feature \| A \| C \| C \| A \| I \|$/m);
  assert.match(md, /^- \*\*Problem:\*\* Test the feature: 2 roles are accountable\. /m);
  assert.match(md, /^\| Product owner \| 0 \| 6 \| 0 \| 1 \| 7 \|$/m);
  assert.ok(md.endsWith("\n") && !md.endsWith("\n\n"));
});

test("pack escapes names, so they can't add formatting, rows or HTML", () => {
  const md = R.pack(stored({ name: "x", roles: ["A|B", "<b>Lead</b>"], tasks: [{ name: "**Ship** _it_ `now` # [x]", cells: ["A", "R"] }] })).markdown;
  assert.match(md, /\| A\\\|B \| \\<b\\>Lead\\<\/b\\> \|/);
  assert.ok(md.includes("\\*\\*Ship\\*\\* \\_it\\_ \\`now\\` \\# \\[x\\]"));
  assert.doesNotMatch(md, /(^|[^\\])<b>/);
});

test("pack of a chart with roles but no tasks says so", () => {
  const p = R.pack(stored({ name: "", roles: ["Lead", "Team"], tasks: [{ name: "", cells: [] }] }));
  assert.equal(p.title, "");
  assert.equal(p.markdown, "No tasks yet.\n\n**Roles:** Lead, Team\n");
});

test("pack returns null for nothing, a blank chart or anything it can't read, and never throws", () => {
  const roles = Array.from({ length: 5000 }, () => "x");
  const garbage = [
    null, undefined, "x", "", 42, true, [], {}, [1, 2, 3], new Array(100000).fill(7),
    { version: 2, chart: SAMPLES[0].chart },
    { version: 1 },
    { version: 1, chart: "x" },
    { version: 1, chart: [] },
    { version: 1, chart: { roles: "x".repeat(1000000), tasks: [] } },
    { version: 1, chart: { roles: [], tasks: {} } },
    { chart: SAMPLES[0].chart },
    SAMPLES[0].chart,
    stored(R.blankChart()),
  ];
  for (const g of garbage) assert.equal(R.pack(g), null);
  // A huge chart is capped, not refused.
  const huge = R.pack({ version: 1, chart: { name: "Big", roles, tasks: Array.from({ length: 50000 }, (_, i) => ({ name: `T${i}`, cells: roles.map(() => "R") })) } });
  assert.equal(huge.title, "Big");
  assert.equal(huge.markdown.split("\n").find((l) => l.startsWith("| Task |")).split(" | ").length, R.MAX_ROLES + 1);
  // Getters that throw don't get out.
  const nasty = { version: 1, get chart() { throw new Error("no"); } };
  assert.equal(R.pack(nasty), null);
});

test("pack ignores a second argument such as today's date", () => {
  assert.deepEqual(R.pack(stored(SAMPLES[1].chart), new Date("2026-12-10")), R.pack(stored(SAMPLES[1].chart)));
});

// ---------------------------------------------------------------------------
// Share links and what the page opens with

test("readShared takes the saved shape from a link and refuses anything else", () => {
  assert.deepEqual(R.readShared(stored(SAMPLES[0].chart)), R.normalize(SAMPLES[0].chart));
  for (const g of [null, undefined, "x", 1, [], {}, { version: 2, chart: SAMPLES[0].chart }, { version: 1, chart: { roles: "a", tasks: [] } }, SAMPLES[0].chart]) {
    assert.equal(R.readShared(g), null);
  }
  assert.equal(R.readShared({ version: 1, get chart() { throw new Error("no"); } }), null);
});

test("a chart goes through a share link and comes back the same", async () => {
  const data = stored(SAMPLES[2].chart);
  const code = await W.encodeShare(W.makeShare({ tool: "raci-chart", data, title: SAMPLES[2].chart.name, project: { uid: "p-abcd1234", name: "Onboarding" }, author: "Sam" }));
  const back = W.readShare(await W.decodeShare(code));
  assert.equal(back.tool, "raci-chart");
  assert.deepEqual(R.readShared(back.data), R.normalize(SAMPLES[2].chart));
});

test("saved work that can't be read opens an empty chart, from damaged", () => {
  for (const raw of ["{not json", "x".repeat(100000), "[]", "42", JSON.stringify({ version: 2, chart: SAMPLES[0].chart }), JSON.stringify({ version: 1, chart: { roles: "a" } })]) {
    const s = memoryStorage({ [KEY]: raw });
    const start = R.startingPoint("", s, SAMPLES, "feature-release");
    assert.equal(start.from, "damaged");
    assert.deepEqual(start.chart, R.normalize(R.blankChart()));
    assert.equal(start.sampleId, null);
  }
  assert.equal(R.startingPoint("", memoryStorage({ [KEY]: "  " }), SAMPLES, "feature-release").from, "example", "nothing saved isn't damage");
  assert.equal(R.startingPoint("#sample=monthly-reporting", memoryStorage({ [KEY]: "{bad" }), SAMPLES, "feature-release").from, "link", "a sample link still wins");
});

test("the page looks at a share link first, then a hand-off, then a sample link, saved work and the example", () => {
  const share = app.indexOf("W.hasShare()");
  const receive = app.indexOf("await W.receiveShare(TOOL)");
  const handoff = app.indexOf('AvinashHandoff.receive("raci-chart")');
  const begin = app.indexOf("R.startingPoint(location.hash");
  assert.ok(share > 0 && share < receive && receive < handoff && handoff < begin);
  assert.match(app, /if \(sharedChart\) return openShared\(sharedChart\);/);
  assert.match(app, /shared: "This is a shared copy\. It isn't saved until you change it\."/);
  assert.match(app, /else if \(begin\.from === "damaged"\) showNote\(NOTE\.damaged\);/);
  // The bar is told when start-up has changed what's on screen.
  assert.match(app, /start\(\)\.then\(refreshBar, refreshBar\);/);
});
