// Run with: node --test
// The project bar's side of the page (../shared/workspace.js): the storage
// key, the note after each save, the items a comment can be about, share
// links and the project pack.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const S = require("../src/storage.js");
const { parse } = require("../src/parse.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");
const W = require("../../shared/workspace.js");

const ids = SAMPLES.map((s) => s.id);
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

// Runs the tool's core files the way a page (or the project pack) does:
// no module system, everything on the page's global.
function loadAsPage(TOOL_ID, extra) {
  const ctx = vm.createContext(Object.assign({}, extra));
  ctx.self = ctx;
  for (const f of W.toolById(TOOL_ID).scripts) vm.runInContext(read(f), ctx, { filename: f });
  return ctx;
}

function memoryStorage(initial) {
  const data = new Map(Object.entries(initial || {}));
  const calls = [];
  return {
    data,
    calls,
    getItem(k) {
      calls.push(["get", k]);
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      calls.push(["set", k]);
      data.set(k, String(v));
    },
    removeItem(k) {
      calls.push(["remove", k]);
      data.delete(k);
    },
  };
}

// ---------------------------------------------------------------------------
// The storage key

test("without the workspace script, the key is the one used before projects", () => {
  assert.equal(S.STORAGE_KEY, "avinashba.text-diagram.v1");
  assert.equal(S.BACKUP_KEY, "avinashba.text-diagram.v1.backup");
  assert.equal(W.dataKey("text-diagram", "default"), S.STORAGE_KEY, "My work uses the same key, so nothing moves");
});

test("with the workspace script on the page, the key is the page's project's", () => {
  const file = require.resolve("../src/storage.js");
  delete require.cache[file];
  global.AvinashWorkspace = { key: (tool) => W.dataKey(tool, "p-abcd1234") };
  try {
    const P = require(file);
    assert.equal(P.STORAGE_KEY, "avinashba.text-diagram.v1.p-abcd1234");
    assert.equal(P.BACKUP_KEY, "avinashba.text-diagram.v1.p-abcd1234.backup");
    const storage = memoryStorage();
    P.writeWork(storage, "A -> B");
    assert.deepEqual([...storage.data.keys()], ["avinashba.text-diagram.v1.p-abcd1234"]);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
  }
});

test("the tool is in the workspace's list with the scripts its page loads", () => {
  const t = W.toolById("text-diagram");
  assert.equal(t.global, "TextDiagram");
  const scripts = [...read("index.html").matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["../shared/workspace.js", "../shared/image.js", ...t.scripts, "src/app.js"]);
  assert.ok(t.scripts.indexOf("src/storage.js") > t.scripts.indexOf("src/render.js"), "pack() is in a file loaded after the parser, layout and renderer");
});

// ---------------------------------------------------------------------------
// The note after each save

test("describeWork gives the diagram's title and a short count in plain words", () => {
  assert.deepEqual(S.describeWork(SAMPLES[0].text), { title: "Placing an online order", summary: "Sequence diagram: 4 participants, 9 messages" });
  assert.deepEqual(S.describeWork(SAMPLES[1].text), { title: "Leave request", summary: "State diagram: 6 states, 11 transitions" });
  assert.deepEqual(S.describeWork("A -> B: hi"), { title: "", summary: "Sequence diagram: 2 participants, 1 message" });
  assert.deepEqual(S.describeWork(""), { title: "", summary: "No diagram yet" });
  assert.deepEqual(S.describeWork("  \n"), { title: "", summary: "No diagram yet" });
  assert.match(S.describeWork("A -> B: hi\nnonsense here\nmore nonsense").summary, /, 2 problems$/);
  for (const s of SAMPLES.concat(TEMPLATES)) {
    const d = S.describeWork(s.text);
    assert.ok(d.summary.length <= 60, `${s.id}: ${d.summary}`);
    assert.ok(d.title, s.id);
  }
  // Long and odd input still gives a short line.
  const many = Array.from({ length: 39 }, (_, i) => `P${i} -> Q${i}: m`).join("\n") + "\nbad line one\nbad line two";
  assert.ok(S.describeWork(many).summary.length <= 60);
  assert.ok(S.describeWork("title " + "x".repeat(500) + "\nA -> B").title.length <= 200);
});

test("the page tells the project bar after every save, and registers once", () => {
  const app = read("src/app.js");
  const save = app.slice(app.indexOf("function saveNow()"), app.indexOf("function flushSave()"));
  assert.match(save, /T\.writeWork\(storage, input\.value\) && W\) W\.saved\(TOOL, T\.describeWork\(input\.value\)\)/);
  const startOver = app.slice(app.indexOf("function startOver()"), app.indexOf("function useTemplate(t)"));
  assert.match(startOver, /W\.saved\(TOOL, T\.describeWork\(""\)\)/, "Start over saves too");
  assert.equal((app.match(/W\.register\(/g) || []).length, 1);
  assert.match(app, /W\.register\(TOOL, \{ items, focusItem, isSample: \(\) => showing !== null, flush: flushSave \}\)/);
  assert.match(app, /const TOOL = "text-diagram";/);
});

// ---------------------------------------------------------------------------
// Items a comment can be about

test("items are the participants, then the messages, each with its line", () => {
  const items = S.diagramItems(parse(SAMPLES[0].text));
  assert.deepEqual(items.slice(0, 5), [
    { id: "participant:customer", label: "Actor: Customer", line: 2 },
    { id: "participant:shop", label: "Participant: Web shop", line: 3 },
    { id: "participant:payment", label: "Participant: Payment service", line: 4 },
    { id: "participant:warehouse", label: "Participant: Warehouse", line: 5 },
    { id: "message:customer>shop:Place order", label: "Customer → Web shop: Place order", line: 7 },
  ]);
  assert.equal(items.filter((i) => i.id.startsWith("message:")).length, 9, "messages inside blocks count too");
  assert.equal(new Set(items.map((i) => i.id)).size, items.length, "ids are unique");
});

test("items in a state diagram are the states, then the transitions, with the start and end named", () => {
  const items = S.diagramItems(parse(SAMPLES[1].text));
  assert.deepEqual(items[0], { id: "state:draft", label: "State: Draft", line: 4 });
  assert.equal(items.filter((i) => i.id.startsWith("state:")).length, 6);
  assert.ok(items.some((i) => i.label === "Start → Draft"));
  assert.ok(items.some((i) => i.label === "Taken → End"));
  assert.ok(items.some((i) => i.label === "Draft → Submitted: submit" && i.line === 5));
});

test("the same message twice gets its own id, and labels are one line", () => {
  const items = S.diagramItems(parse("A -> B: ping\nA -> B: ping\nA -> B: two\\nlines"));
  assert.deepEqual(items.map((i) => i.id), ["participant:a", "participant:b", "message:a>b:ping", "message:a>b:ping#2", "message:a>b:two lines"]);
  assert.equal(items[4].label, "A → B: two lines");
  assert.deepEqual(S.diagramItems(null), []);
  assert.deepEqual(S.diagramItems(parse("")), []);
});

test("Go to puts the cursor on the item's line", () => {
  const app = read("src/app.js");
  const focus = app.slice(app.indexOf("function focusItem(id)"), app.indexOf("function refreshBar()"));
  assert.match(focus, /goToLine\(it\.line\)/);
});

// ---------------------------------------------------------------------------
// Share links

test("a #share= link wins over everything, and opening it reads no storage", () => {
  const storage = memoryStorage({ [S.STORAGE_KEY]: S.serializeWork("Mine -> Saved: keep") });
  for (const hash of ["#share=z.abc", "share=j.abc", "#share="]) {
    assert.deepEqual(S.startPlan(hash, storage, ids), { from: "share", note: null }, hash);
  }
  assert.deepEqual(storage.calls, [], "storage wasn't touched");
  assert.equal(S.hasShareLink("#sample=online-order"), false);
  assert.equal(S.hasShareLink("#t=QQ"), false);
  assert.equal(S.hasShareLink("#how-private"), false);
  // After the bar reads the link, it is out of the address and the usual order applies.
  assert.equal(S.startPlan("", storage, ids).from, "saved");
});

test("a shared copy must be saved work this tool can read", () => {
  assert.equal(S.workFrom({ version: 1, text: "A -> B" }), "A -> B");
  assert.equal(S.workFrom({ version: 1, text: "" }), "");
  for (const bad of [null, undefined, 1, "A -> B", [], [{ version: 1, text: "x" }], {}, { version: 2, text: "x" }, { version: 1, text: 5 }, { version: 1, text: "x".repeat(S.MAX_TEXT + 1) }]) {
    assert.equal(S.workFrom(bad), null, JSON.stringify(bad) && JSON.stringify(bad).slice(0, 40));
  }
});

test("the shared copy shows like a sample, with the agreed note, and the old Copy link button is gone", () => {
  const app = read("src/app.js");
  const html = read("index.html");
  assert.match(app, /shared: "This is a shared copy\. It isn't saved until you change it\.",/);
  assert.match(app, /showExample\(text, "the shared diagram", "", "shared"\)/);
  assert.match(app, /W\.receiveShare\(TOOL\)/);
  assert.doesNotMatch(html, /id="copy-link"/, "Share in the project bar is the one way to share");
  assert.doesNotMatch(app, /copy-link/);
  assert.match(html, /<div class="ws-bar" id="ws-bar" hidden><\/div>/);
  // Older links still open.
  assert.match(app, /T\.decodeShare\(hash\)/);
  // A #share= link pasted into an open page only changes the #: the project
  // bar reloads the page for it, so the page opens it at the start, never
  // half-way through.
  assert.match(read("../shared/workspace.js"), /addEventListener\("hashchange", \(\) => \{\s*if \(!hasShare\(\) \|\| !page\.tool\) return;\s*flushAll\(\);\s*win\.location\.reload\(\);/);
  assert.match(app, /if \(T\.hasShareLink\(location\.hash\)\) return;/, "the page leaves it to the reload");
  assert.equal((app.match(/openShareLink\(/g) || []).length, 2, "defined once, called once, at the start");
});

// ---------------------------------------------------------------------------
// Bad saved data

test("saved data that is garbage, the wrong shape or huge gives the empty tool and a note", () => {
  const bad = [
    "not json at all",
    "[1,2,3]",
    JSON.stringify({ version: 1, text: ["A -> B"] }),
    JSON.stringify({ rows: [] }),
    JSON.stringify({ version: 1, text: "A -> B: ".repeat(30000) }),
  ];
  for (const raw of bad) {
    const storage = memoryStorage({ [S.STORAGE_KEY]: raw });
    assert.deepEqual(S.startPlan("", storage, ids), { from: "saved", text: "", note: "unreadable" }, raw.slice(0, 30));
  }
  assert.ok(JSON.stringify({ version: 1, text: "A -> B: ".repeat(30000) }).length > S.MAX_TEXT);
  const app = read("src/app.js");
  assert.match(app, /unreadable: "The diagram saved in this browser couldn't be read, so the tool starts empty\./);
});

// ---------------------------------------------------------------------------
// The project pack

// The subset My workspace turns into HTML: ### and #### headings only,
// no raw HTML tags of our own, no links.
function assertPackMarkdown(markdown, label) {
  assert.equal(typeof markdown, "string", label);
  const outside = markdown.replace(/```[\s\S]*?```/g, "");
  assert.doesNotMatch(outside, /^#{1,2} /m, `${label}: no # or ## headings`);
  assert.doesNotMatch(outside, /\]\(/, `${label}: no links`);
}

test("pack() gives every sample and template a title, Markdown and a standalone SVG", () => {
  for (const s of SAMPLES.concat(TEMPLATES)) {
    const p = S.pack({ version: 1, text: s.text });
    assert.ok(p, s.id);
    assert.equal(p.title, parse(s.text).title, s.id);
    assertPackMarkdown(p.markdown, s.id);
    assert.match(p.markdown, /^### Diagram text$/m, s.id);
    assert.match(p.markdown, /^### (Participants|States|Shapes)$/m, s.id);
    assert.ok(p.svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"'), s.id);
    // Shown as an <img> from a data: address, so it can't depend on anything else.
    assert.ok(!/<style|style=|<script|\son[a-z]+=|href=|<image|url\(/.test(p.svg), `${s.id}: self-contained`);
    assert.deepEqual(p.svg.match(/https?:\/\/[^\s"]+/g), ["http://www.w3.org/2000/svg"], s.id);
  }
  const p = S.pack({ version: 1, text: SAMPLES[0].text });
  assert.match(p.markdown, /^Sequence diagram with 4 participants, 9 messages, 1 note and 1 block\.$/m);
  assert.match(p.markdown, /^- Customer \(actor\)$/m);
  assert.ok(p.markdown.includes("```\ntitle Placing an online order\n"), "the text is in a code block");
});

test("pack() of a diagram with problems has the text but no picture, and fences can't break out", () => {
  const p = S.pack({ version: 1, text: "A -> B: hi\nnonsense\n```\n# a comment" });
  assert.match(p.markdown, /^This diagram text has 1 problem, so there's no picture yet\. The first is on line 2:/);
  assert.equal(p.svg, undefined);
  assert.equal((p.markdown.match(/```/g) || []).length, 2, "the fence inside the text was left out");
  // Markdown characters in names are words, not formatting.
  const q = S.pack({ version: 1, text: "participant \"a*b_c|d\" as X\nX -> Y: hi" });
  assert.match(q.markdown, /^- a\\\*b\\_c\\\|d$/m);
});

test("pack() is null for nothing usable, and never throws", () => {
  const garbage = [null, undefined, 0, 1, "", "A -> B", [], [1, 2], {}, { version: 1 }, { version: 2, text: "A -> B" }, { version: 1, text: "   " },
    { version: 1, text: 42 }, { version: 1, text: "x".repeat(S.MAX_TEXT + 1) }, { toString: null, valueOf: null }];
  for (const g of garbage) assert.equal(S.pack(g), null, String(JSON.stringify(g)).slice(0, 40));
  // Too long to draw, but still the person's text: said, not shown.
  const long = S.pack({ version: 1, text: "A -> B: x\n".repeat(6000) });
  assert.ok(long);
  assert.match(long.markdown, /too long to show here/);
  assert.equal(long.svg, undefined);
});

test("pack() lives in a file the project pack loads, on the tool's global", () => {
  const src = read("src/storage.js");
  assert.match(src, /root\.TextDiagram = Object\.assign\(root\.TextDiagram \|\| \{\}, api\)/);
  assert.equal(typeof S.pack, "function");
});

test("loaded as on a page, pack() works from the global, and the key follows the project", () => {
  const page = loadAsPage("text-diagram");
  const saved = { version: 1, text: SAMPLES[0].text };
  const p = page.TextDiagram.pack(saved);
  assert.equal(p.markdown, S.pack(saved).markdown);
  assert.equal(p.svg, S.pack(saved).svg);
  assert.equal(page.TextDiagram.STORAGE_KEY, "avinashba.text-diagram.v1");
  const inProject = loadAsPage("text-diagram", { AvinashWorkspace: { key: (tool) => W.dataKey(tool, "p-abcd1234") } });
  assert.equal(inProject.TextDiagram.STORAGE_KEY, "avinashba.text-diagram.v1.p-abcd1234");
});

test("the page script compiles", () => {
  assert.doesNotThrow(() => new vm.Script(read("src/app.js"), { filename: "src/app.js" }));
});

// ---------------------------------------------------------------------------
// Flowcharts, Copy as Mermaid and pictures

const RETURNS = SAMPLES.find((s) => s.id === "return-request");

test("a flowchart is described, itemised and packed like the other kinds", () => {
  assert.deepEqual(S.describeWork(RETURNS.text), { title: "Returning an item to Fernbrook Outdoor", summary: "Flowchart: 12 shapes, 12 arrows, 3 lanes" });
  assert.deepEqual(S.describeWork("flowchart\nstep: A"), { title: "", summary: "Flowchart: 1 shape, 0 arrows" });
  assert.equal(S.describeDiagram(parse(RETURNS.text)), "Returning an item to Fernbrook Outdoor. Flowchart with 12 shapes, 2 decisions, 12 arrows and 3 lanes.");

  const items = S.diagramItems(parse(RETURNS.text));
  assert.deepEqual(items.slice(0, 4), [
    { id: "lane:customer", label: "Lane: Customer", line: 4 },
    { id: "lane:support team", label: "Lane: Support team", line: 7 },
    { id: "lane:warehouse", label: "Lane: Warehouse", line: 16 },
    { id: "shape:customer asks to return an item", label: "Start: Customer asks to return an item", line: 5 },
  ]);
  assert.ok(items.some((i) => i.label === "Decision: Within 30 days?" && i.line === 9));
  assert.ok(items.some((i) => i.label === "Within 30 days? → Email a returns label: yes" && i.line === 10));
  assert.ok(items.some((i) => i.label === "Check the order date → Within 30 days?"));
  assert.equal(new Set(items.map((i) => i.id)).size, items.length, "ids are unique");

  const p = S.pack({ version: 1, text: RETURNS.text });
  assert.match(p.markdown, /^Flowchart with 12 shapes, 2 decisions, 12 arrows and 3 lanes\.$/m);
  assert.match(p.markdown, /^### Lanes\n\n- Customer\n- Support team\n- Warehouse$/m);
  assert.match(p.markdown, /^- Customer asks to return an item \(start\)$/m);
  assert.match(p.markdown, /^- Within 30 days\? \(decision\)$/m);
  assert.match(p.markdown, /^- Check the order date$/m);
  assert.match(p.svg, /<g class="node decision">/);
  assert.match(p.svg, /<g class="lane">/);
});

test("work saved before flowcharts existed still opens, describes and packs the same", () => {
  // A value exactly as earlier versions saved it.
  const old = '{"version":1,"text":"title Old work\\nactor Customer\\nCustomer -> Shop: Place order\\nShop --> Customer: Done"}';
  const storage = memoryStorage({ [S.STORAGE_KEY]: old });
  const plan = S.startPlan("", storage, ids);
  assert.equal(plan.from, "saved");
  assert.equal(plan.note, "restored");
  assert.equal(parse(plan.text).type, "sequence");
  assert.deepEqual(S.describeWork(plan.text), { title: "Old work", summary: "Sequence diagram: 2 participants, 2 messages" });
  const p = S.pack(JSON.parse(old));
  assert.match(p.markdown, /^### Participants$/m);
  assert.ok(p.svg);
  // An old state diagram too.
  const state = S.pack({ version: 1, text: "[*] -> Draft\nDraft -> [*]" });
  assert.match(state.markdown, /^State diagram with 1 state and 2 transitions\.$/m);
});

test("the page has Copy as Mermaid and draws pictures with the shared image script", () => {
  const app = read("src/app.js");
  const html = read("index.html");
  assert.match(html, /<button type="button" id="copy-mermaid" disabled>Copy as Mermaid<\/button>/);
  assert.match(html, /<button type="button" id="copy-image" disabled>Copy image<\/button>/);
  assert.match(html, /<button type="button" id="download-png" disabled>Download PNG<\/button>/);
  // Copy as Mermaid uses the same copy, with its fallback, as Copy text.
  assert.match(app, /copyText\(T\.toMermaid\(good\.diagram\), e\.currentTarget,/);
  assert.match(app, /\$\("copy-mermaid"\)\.disabled = !on;/);
  // PNGs come from ../shared/image.js, and a browser that won't copy is told to download.
  assert.match(app, /Img\.toPng\(svg, \{ scale: 2 \}\)/);
  assert.match(app, /Img\.download\(blob, name\)/);
  assert.match(app, /Img\.copy\(blob\)/);
  assert.match(app, /Use Download PNG instead\./);
  assert.doesNotMatch(app, /new ClipboardItem/, "the shared script does the copying");
  // The help has the flowchart cheat sheet and examples, and the picker has the sample and template.
  assert.match(html, /<caption id="cheat-title">Flowchart cheat sheet<\/caption>/);
  for (const id of ["ex-flow-decisions", "ex-flow-loops", "ex-flow-lanes"]) {
    const text = html.match(new RegExp(`<pre id="${id}"><code>([\\s\\S]*?)</code></pre>`))[1]
      .replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
    const d = parse(text);
    assert.equal(d.type, "flowchart", id);
    assert.deepEqual(d.errors, [], id);
  }
});
