// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/raci.js");
const { SAMPLES } = require("../src/samples.js");

const sample = (id) => R.normalize(SAMPLES.find((s) => s.id === id).chart);
const kinds = (res) => res.issues.map((x) => x.kind);
const chart = (roles, rows) => ({ name: "", roles, tasks: rows.map(([name, ...cells]) => ({ name, cells })) });

test("blankChart has three roles and one empty task", () => {
  const c = R.blankChart();
  assert.equal(c.roles.length, 3);
  assert.deepEqual(c.tasks[0].cells, ["", "", ""]);
});

test("letter accepts letters in any case and full words", () => {
  assert.equal(R.letter("r"), "R");
  assert.equal(R.letter(" A "), "A");
  assert.equal(R.letter("Consulted"), "C");
  assert.equal(R.letter("informed"), "I");
  assert.equal(R.letter("X"), "");
  assert.equal(R.letter(null), "");
});

test("cycle goes blank, R, A, C, I and back", () => {
  let v = "";
  const seen = [];
  for (let i = 0; i < 5; i++) seen.push((v = R.cycle(v)));
  assert.deepEqual(seen, ["R", "A", "C", "I", ""]);
});

test("cycle backwards", () => {
  assert.equal(R.cycle("", true), "I");
  assert.equal(R.cycle("R", true), "");
});

test("readCell reads combined letters, A first", () => {
  const r = R.readCell("A/R");
  assert.equal(r.value, "A");
  assert.match(r.note, /more than one letter/);
  assert.equal(R.readCell("R, C").value, "R");
});

test("readCell leaves unknown text blank with a note", () => {
  const r = R.readCell("maybe");
  assert.equal(r.value, "");
  assert.match(r.note, /isn't R, A, C or I/);
  assert.deepEqual(R.readCell(""), { value: "", note: null });
});

test("normalize pads and trims cells to the roles", () => {
  const c = R.normalize({ roles: ["a", "b"], tasks: [{ name: " x ", cells: ["r"] }, { cells: ["A", "C", "I"] }] });
  assert.deepEqual(c.tasks[0], { name: "x", cells: ["R", ""] });
  assert.deepEqual(c.tasks[1].cells, ["A", "C"]);
});

test("normalize survives junk", () => {
  assert.deepEqual(R.normalize(null), { name: "", roles: [], tasks: [] });
  assert.deepEqual(R.normalize({ roles: "x", tasks: [5] }), { name: "", roles: [], tasks: [{ name: "", cells: [] }] });
});

test("normalize caps roles and tasks", () => {
  const c = R.normalize({ roles: Array(50).fill("r"), tasks: Array(400).fill({ name: "t" }) });
  assert.equal(c.roles.length, R.MAX_ROLES);
  assert.equal(c.tasks.length, R.MAX_TASKS);
});

test("normalize does not change its input", () => {
  const input = { roles: ["a"], tasks: [{ name: "t", cells: ["r"] }] };
  R.normalize(input);
  assert.equal(input.tasks[0].cells[0], "r");
});

test("addRole adds a blank column to every task", () => {
  const c = R.addRole(chart(["a"], [["t", "R"]]), "b");
  assert.deepEqual(c.roles, ["a", "b"]);
  assert.deepEqual(c.tasks[0].cells, ["R", ""]);
});

test("addRole names a role when no name is given", () => {
  assert.equal(R.addRole(chart(["a"], [])).roles[1], "Role 2");
});

test("removeRole removes the column", () => {
  const c = R.removeRole(chart(["a", "b"], [["t", "R", "A"]]), 0);
  assert.deepEqual(c.roles, ["b"]);
  assert.deepEqual(c.tasks[0].cells, ["A"]);
  assert.deepEqual(R.removeRole(c, 5).roles, ["b"]);
});

test("moveRole swaps columns and ignores moves off the edge", () => {
  const c = R.moveRole(chart(["a", "b"], [["t", "R", "A"]]), 0, 1);
  assert.deepEqual(c.roles, ["b", "a"]);
  assert.deepEqual(c.tasks[0].cells, ["A", "R"]);
  assert.deepEqual(R.moveRole(c, 0, -1).roles, ["b", "a"]);
});

test("addTask, removeTask and moveTask", () => {
  let c = R.addTask(chart(["a"], [["one", "A"]]), "two");
  assert.deepEqual(c.tasks.map((t) => t.name), ["one", "two"]);
  c = R.moveTask(c, 1, -1);
  assert.deepEqual(c.tasks.map((t) => t.name), ["two", "one"]);
  c = R.removeTask(c, 0);
  assert.deepEqual(c.tasks.map((t) => t.name), ["one"]);
  assert.equal(R.moveTask(c, 0, 1).tasks.length, 1);
});

test("setCell sets one cell and ignores bad positions", () => {
  const c = R.setCell(chart(["a", "b"], [["t", "", ""]]), 0, 1, "c");
  assert.deepEqual(c.tasks[0].cells, ["", "C"]);
  assert.deepEqual(R.setCell(c, 9, 0, "A"), c);
});

test("a good task has no issues", () => {
  const res = R.check(chart(["a", "b"], [["t", "A", "R"]]));
  assert.equal(res.issues.length, 0);
  assert.equal(res.ok, true);
});

test("no A is a problem", () => {
  const res = R.check(chart(["a", "b"], [["t", "R", "R"]]));
  assert.deepEqual(kinds(res), ["no-a"]);
  assert.equal(res.ok, false);
});

test("two A's is a problem that names both roles", () => {
  const res = R.check(chart(["Owner", "Lead", "Dev"], [["t", "A", "A", "R"]]));
  const i = res.issues.find((x) => x.kind === "many-a");
  assert.match(i.text, /Owner and Lead/);
  assert.equal(i.level, "error");
});

test("no R is a problem", () => {
  const res = R.check(chart(["a", "b"], [["t", "A", "I"]]));
  assert.deepEqual(kinds(res).filter((k) => k !== "idle-role"), ["no-r"]);
});

test("more than 3 C's is a warning", () => {
  const res = R.check(chart(["a", "b", "c", "d", "e", "f"], [["t", "A", "R", "C", "C", "C", "C"]]));
  assert.ok(kinds(res).includes("many-c"));
  assert.equal(res.issues.find((x) => x.kind === "many-c").level, "warning");
  assert.equal(res.ok, true);
});

test("3 C's is fine, and the limit can be changed", () => {
  const c = chart(["a", "b", "c", "d", "e"], [["t", "A", "R", "C", "C", "C"]]);
  assert.ok(!kinds(R.check(c)).includes("many-c"));
  assert.ok(kinds(R.check(c, { maxConsulted: 2 })).includes("many-c"));
});

test("a task with no name gets a warning", () => {
  assert.ok(kinds(R.check(chart(["a", "b"], [["", "A", "R"]]))).includes("no-name"));
});

test("empty task rows are not checked", () => {
  const res = R.check(chart(["a", "b"], [["t", "A", "R"], ["", "", ""]]));
  assert.equal(res.counted, 1);
  assert.equal(res.issues.length, 0);
});

test("a role with no R or A is noted", () => {
  const res = R.check(chart(["a", "b", "c"], [["t", "A", "R", "I"]]));
  const i = res.issues.find((x) => x.kind === "idle-role");
  assert.equal(i.role, 2);
  assert.equal(i.level, "info");
  assert.match(i.text, /only consulted or informed/);
});

test("a role with no letters at all is told to go", () => {
  const res = R.check(chart(["a", "b", "c"], [["t", "A", "R", ""]]));
  assert.match(res.issues.find((x) => x.kind === "idle-role").text, /no letters/);
});

test("no role notes on an empty chart", () => {
  assert.equal(R.check(R.blankChart()).issues.length, 0);
});

test("a role that is A on more than 4 tasks is busy", () => {
  const rows = [1, 2, 3, 4, 5].map((n) => [`t${n}`, "A", "R"]);
  const res = R.check(chart(["boss", "dev"], rows));
  const i = res.issues.find((x) => x.kind === "busy-role");
  assert.equal(i.role, 0);
  assert.ok(!kinds(R.check(chart(["boss", "dev"], rows.slice(0, 4)))).includes("busy-role"));
  assert.ok(kinds(R.check(chart(["boss", "dev"], rows.slice(0, 4)), { maxAccountable: 3 })).includes("busy-role"));
});

test("issues are sorted problems first", () => {
  const res = R.check(chart(["a", "b", "c", "d", "e", "f"], [["t", "R", "C", "C", "C", "C", ""]]));
  const levels = res.issues.map((x) => x.level);
  assert.deepEqual(levels, levels.slice().sort((x, y) => ["error", "warning", "info"].indexOf(x) - ["error", "warning", "info"].indexOf(y)));
});

test("byTask groups the task issues", () => {
  const res = R.check(chart(["a", "b"], [["ok", "A", "R"], ["bad", "R", ""]]));
  assert.equal(res.byTask[0].length, 0);
  assert.deepEqual(res.byTask[1].map((x) => x.kind), ["no-a"]);
});

test("roleSummary counts letters per role", () => {
  const s = R.roleSummary(chart(["a", "b"], [["t1", "A", "R"], ["t2", "A", "C"], ["t3", "I", ""]]));
  assert.deepEqual(s[0], { role: "a", R: 0, A: 2, C: 0, I: 1, total: 3 });
  assert.deepEqual(s[1], { role: "b", R: 1, A: 0, C: 1, I: 0, total: 2 });
});

test("roleSummary labels unnamed roles", () => {
  assert.equal(R.roleSummary(chart(["", "b"], [])).at(0).role, "Role 1");
});

test("summaryLine for empty, clean and broken charts", () => {
  assert.match(R.summaryLine(R.check(R.blankChart())), /Add a task/);
  assert.equal(R.summaryLine(R.check(chart(["a", "b"], [["t", "A", "R"]]))), "All 1 task have one A and at least one R.");
  assert.equal(R.summaryLine(R.check(chart(["a", "b"], [["t", "R", ""]]))), "1 problem in 1 task.");
});

test("toCSV writes a header and one row per used task", () => {
  const csv = R.toCSV(chart(["Owner", "Dev"], [["Build it", "A", "R"], ["", "", ""]]));
  assert.equal(csv, "Task,Owner,Dev\r\nBuild it,A,R\r\n");
});

test("toCSV quotes commas and guards formulas", () => {
  const csv = R.toCSV(chart(["a, b"], [["=SUM(1)", "A"]]));
  assert.match(csv, /"a, b"/);
  assert.match(csv, /'=SUM\(1\)/);
});

test("toMarkdown writes a table with a title and a key", () => {
  const c = chart(["Owner", "Dev"], [["Build | ship", "A", "R"]]);
  c.name = "Release";
  const md = R.toMarkdown(c);
  assert.match(md, /^## Release/);
  assert.match(md, /\| Task \| Owner \| Dev \|/);
  assert.match(md, /Build \\\| ship \| A \| R \|/);
  assert.match(md, /R = Responsible/);
});

test("parseDelimited handles tabs, quotes and blank lines", () => {
  assert.deepEqual(R.parseDelimited("a\tb\n\nc\t\"d\"\"e\""), [["a", "b"], ["c", 'd"e']]);
  assert.deepEqual(R.parseDelimited("a;b;c\r\n1;2;3"), [["a", "b", "c"], ["1", "2", "3"]]);
  assert.deepEqual(R.parseDelimited('"x,y",z'), [["x,y", "z"]]);
});

test("importChart reads roles from the header and letters below", () => {
  const out = R.importChart("Task\tOwner\tDev\nBuild\ta\tResponsible\nTest\t\tC");
  assert.deepEqual(out.chart.roles, ["Owner", "Dev"]);
  assert.deepEqual(out.chart.tasks[0], { name: "Build", cells: ["A", "R"] });
  assert.deepEqual(out.chart.tasks[1].cells, ["", "C"]);
  assert.deepEqual(out.notes, []);
});

test("importChart notes odd cells and extra cells", () => {
  const out = R.importChart("Task,Owner\nBuild,A/R,extra");
  assert.equal(out.chart.tasks[0].cells[0], "A");
  assert.equal(out.notes.length, 2);
});

test("importChart needs a header with roles", () => {
  assert.equal(R.importChart("").chart, null);
  assert.equal(R.importChart("Task\nBuild").chart, null);
});

test("importChart with only a header notes there are no tasks", () => {
  const out = R.importChart("Task,Owner,Dev");
  assert.equal(out.chart.tasks.length, 0);
  assert.match(out.notes[0], /No task rows/);
});

test("export and import round trip", () => {
  const c = sample("feature-release");
  const back = R.importChart(R.toCSV(c)).chart;
  assert.deepEqual(back.roles, c.roles);
  assert.deepEqual(back.tasks, c.tasks);
});

// Samples

test("sample ids are unique and every sample is a valid chart", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.deepEqual(ids, ["feature-release", "monthly-reporting", "new-hire-onboarding"]);
  for (const s of SAMPLES) {
    const c = R.normalize(s.chart);
    assert.equal(c.tasks.length, s.chart.tasks.length);
    for (const t of s.chart.tasks) assert.equal(t.cells.length, s.chart.roles.length, `${s.id}: ${t.name}`);
  }
});

test("feature-release has two A's, no R, many C's and a busy role", () => {
  const k = kinds(R.check(sample("feature-release")));
  for (const want of ["many-a", "no-r", "many-c", "busy-role"]) assert.ok(k.includes(want), want);
});

test("monthly-reporting has a task with no A and an informed-only role", () => {
  const res = R.check(sample("monthly-reporting"));
  assert.ok(kinds(res).includes("no-a"));
  const idle = res.issues.find((x) => x.kind === "idle-role");
  assert.equal(R.roleLabel(sample("monthly-reporting"), idle.role), "Report reader");
});

test("samples use generic names only", () => {
  const all = JSON.stringify(SAMPLES);
  assert.doesNotMatch(all, /Inc\.|Ltd|LLC|Corp/);
});

// Copy formatted

test("toTSV writes tab-separated rows with a header and one row per used task", () => {
  const tsv = R.toTSV(chart(["Owner", "Dev"], [["Build it", "A", "R"], ["", "", ""]]));
  assert.equal(tsv, "Task\tOwner\tDev\nBuild it\tA\tR\n");
});

test("toTSV keeps tabs and line breaks inside a cell from splitting it, and guards formulas", () => {
  const c = chart(["a"], [["x", "A"]]);
  c.tasks[0].name = "=SUM(1)";
  const tsv = R.toTSV(c);
  assert.equal(tsv.split("\n")[1], "'=SUM(1)\tA");
  assert.equal(R.toTSV({ roles: ["r"], tasks: [{ name: "a\tb\nc", cells: ["R"] }] }).split("\n")[1], "a b c\tR");
});

test("toHTML escapes every piece of text", () => {
  const c = chart(["<b>Dev</b>"], [[`Tom & "Jerry's" <script>`, "A"]]);
  c.name = "<img src=x>";
  const html = R.toHTML(c);
  assert.doesNotMatch(html, /<script>|<img|<b>Dev/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /&lt;b&gt;Dev&lt;\/b&gt;/);
  assert.match(html, /Tom &amp; &quot;Jerry&#39;s&quot; &lt;script&gt;/);
});

test("toHTML is a bordered table with a header row, coloured letters and a key", () => {
  const c = chart(["Owner", "Dev", "QA", "Support"], [["Build", "A", "R", "C", "I"], ["Empty row", "", "", "", ""], ["", "", "", "", ""]]);
  c.name = "Release";
  const html = R.toHTML(c);
  assert.match(html, /^<h3>Release<\/h3><table style="border-collapse:collapse;/);
  assert.match(html, /<thead><tr><th [^>]*>Task<\/th><th [^>]*>Owner<\/th>/);
  assert.equal((html.match(/<tr>/g) || []).length, 3, "header, Build and Empty row; the blank row is left out");
  assert.match(html, /background:#FCE3E0;color:#9B2C24;">A<\/td>/);
  assert.match(html, /background:#E3EEFB;[^>]*>R<\/td>/);
  assert.match(html, /background:#FFF6DC;[^>]*>C<\/td>/);
  assert.match(html, /background:#EAF5EE;[^>]*>I<\/td>/);
  assert.match(html, /border:1px solid/);
  assert.match(html, /<p>R = Responsible, A = Accountable, C = Consulted, I = Informed<\/p>$/);
  assert.doesNotMatch(R.toHTML(chart(["a"], [["t", "A"]])), /<h3>/, "no heading without a name");
});

test("toCSV has no byte order mark, so copying it to the clipboard doesn't add one", () => {
  assert.equal(R.toCSV(sample("feature-release")).charCodeAt(0), "T".charCodeAt(0));
});

// Checks link to the fix

test("issueTarget points at the field to change", () => {
  const c = R.normalize(chart(["Owner", "Dev", "QA", "Ops", "Support", "Legal"], [
    ["", "A", "R", "", "", "", ""],
    ["Two owners", "R", "A", "A", "", "", ""],
    ["Lots to ask", "A", "R", "C", "C", "C", "C"],
    ["Nobody owns", "R", "", "", "", "", ""],
  ]));
  const res = R.check(c);
  const target = (kind, task) => R.issueTarget(c, res.issues.find((x) => x.kind === kind && (task === undefined || x.task === task)));
  assert.deepEqual(target("no-name", 0), { field: "task", task: 0 });
  assert.deepEqual(target("many-a", 1), { field: "cell", task: 1, role: 1 });
  assert.deepEqual(target("many-c", 2), { field: "cell", task: 2, role: 2 });
  assert.deepEqual(target("no-a", 3), { field: "cell", task: 3, role: 0 });
  const idle = res.issues.find((x) => x.kind === "idle-role");
  assert.deepEqual(R.issueTarget(c, idle), { field: "role", role: idle.role });
});

test("issueTarget for a task with no roles, a busy role, and nothing to point at", () => {
  const none = chart([], [["Lonely task"]]);
  const res = R.check(none);
  assert.deepEqual(R.issueTarget(none, res.issues.find((x) => x.kind === "no-a")), { field: "task", task: 0 });
  const busy = R.check(sample("feature-release")).issues.find((x) => x.kind === "busy-role");
  assert.deepEqual(R.issueTarget(sample("feature-release"), busy), { field: "role", role: 0 });
  assert.equal(R.issueTarget(sample("feature-release"), null), null);
  assert.equal(R.issueTarget(sample("feature-release"), { kind: "no-a", task: 99 }), null);
});

test("every issue in the samples has a place to go", () => {
  for (const s of SAMPLES) {
    const c = R.normalize(s.chart);
    for (const x of R.check(c).issues) assert.ok(R.issueTarget(c, x), `${s.id}: ${x.title}`);
  }
});

// ---------------------------------------------------------------------------
// Picture for Download PNG

test("wrapLines breaks at spaces, cuts long words and never returns nothing", () => {
  assert.deepEqual(R.wrapLines("Approve the release notes", 12), ["Approve the", "release", "notes"]);
  assert.deepEqual(R.wrapLines("Supercalifragilistic", 8), ["Supercal", "ifragili", "stic"]);
  assert.deepEqual(R.wrapLines("", 10), [""]);
  assert.deepEqual(R.wrapLines("  a   b  ", 10), ["a b"]);
});

test("chartSvg escapes every piece of text", () => {
  const c = chart(["<b>Dev</b>"], [[`Tom & "Jerry's" <script>`, "A"]]);
  c.name = "Q1 <plan> & more";
  const svg = R.chartSvg(c);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+" viewBox="0 0 \d+ \d+"/);
  assert.doesNotMatch(svg, /<script>|<b>|<plan>/);
  assert.match(svg, /Tom &amp; &quot;Jerry&#39;s&quot;/);
  assert.match(svg, /&lt;script&gt;/);
  assert.match(svg, /Q1 &lt;plan&gt; &amp; more/);
  assert.match(svg, /&lt;b&gt;Dev&lt;\/b&gt;/);
  // The letter in its colour, and the key.
  assert.match(svg, /fill="#FCE3E0"/);
  assert.match(svg, /fill="#9B2C24">A<\/text>/);
  assert.match(svg, /R = Responsible, A = Accountable/);
});

test("chartSvg wraps long task names onto several lines", () => {
  const long = "Write and agree the communication plan for every customer segment before the launch date";
  const svg = R.chartSvg(chart(["Dev"], [[long, "R"]]));
  const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
  assert.ok(!texts.includes(long), "long name is not on one line");
  const pieces = texts.filter((t) => t && long.includes(t) && t !== "R");
  assert.ok(pieces.length >= 2, "name spread over lines");
  assert.equal(pieces.join(" "), long);
});

test("chartSvg grows with more tasks, more roles and longer names", () => {
  const dims = (svg) => {
    const m = svg.match(/width="(\d+)" height="(\d+)"/);
    return { w: Number(m[1]), h: Number(m[2]) };
  };
  const small = dims(R.chartSvg(chart(["Dev", "QA"], [["Build", "R", "C"]])));
  const moreTasks = dims(R.chartSvg(chart(["Dev", "QA"], [["Build", "R", "C"], ["Test", "C", "R"], ["Ship", "A", "I"]])));
  const moreRoles = dims(R.chartSvg(chart(["Dev", "QA", "Ops", "Product", "Design", "Support", "Legal"], [["Build", "R", "C", "", "", "", "", ""]])));
  const longName = dims(R.chartSvg(chart(["Dev", "QA"], [["Build the thing and then build it again with every detail written out at length", "R", "C"]])));
  assert.ok(moreTasks.h > small.h);
  assert.ok(moreRoles.w > small.w);
  assert.ok(longName.h > small.h);
  // Unnamed rows with no letters are left out, like the other exports.
  const withBlank = dims(R.chartSvg(chart(["Dev", "QA"], [["Build", "R", "C"], ["", "", ""]])));
  assert.equal(withBlank.h, small.h);
});

test("chartSvg draws the sample charts and an empty chart", () => {
  for (const s of SAMPLES) assert.match(R.chartSvg(s.chart), /^<svg[\s\S]*<\/svg>$/);
  assert.match(R.chartSvg(R.blankChart()), /No tasks yet\./);
});
