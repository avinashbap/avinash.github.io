// Run with: node --test
// Saving your work in the browser, reading it back, and what the page shows
// when it opens. Storage is a stand-in here, so the tests need no browser.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../src/sorter.js");
const R = require("../src/rules.js");
const St = require("../src/store.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = St.STORAGE_KEY;
const sampleText = (id) => SAMPLES.find((s) => s.id === id).text;
const strip = (rows) => rows.map(({ id, ...rest }) => rest);
const EMPTY_FORMAT = S.parseInventory("").format;

// Works like localStorage.
function memoryStorage(initial) {
  const data = new Map(Object.entries(initial || {}));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

// Like storage in some private windows and file:// pages: every call throws.
const blocked = {
  getItem() { throw new Error("SecurityError"); },
  setItem() { throw new Error("SecurityError"); },
  removeItem() { throw new Error("SecurityError"); },
};

function fullStorage() {
  const s = memoryStorage();
  s.setItem = () => { throw new Error("QuotaExceededError"); };
  return s;
}

function savedOrderSystem() {
  const { rows, format } = S.parseInventory(sampleText("order-system"));
  return St.serializeState({ rows, format, text: "", rules: S.cloneRules() });
}

const plan = (hash, storage, keptText) => St.startPlan({ hash, storage, keptText, samples: SAMPLES, example: "order-system" });

// ---------------------------------------------------------------------------
// Writing and reading

test("saved work is JSON with version 1 under the tool's own key", () => {
  assert.equal(KEY, "avinashba.usage-review-sorter.v1");
  const data = JSON.parse(St.serializeState({ rows: [], format: EMPTY_FORMAT, text: "", rules: S.cloneRules() }));
  assert.equal(data.version, 1);
  assert.deepEqual(data.rows, []);
  assert.equal(data.rules, null);
});

test("saved work keeps every edit and every group you picked, not only the pasted text", () => {
  const { rows, format } = S.parseInventory(sampleText("order-system"));
  rows[1].group = "Retire"; // picked on the board
  rows[2].notes = "Changed in the Edit rows table";
  rows[6].group = ""; // put back to the suggestion
  rows.push(Object.assign(S.blankRow(format), { item: "Added by hand", often: "Weekly" }));

  const back = St.parseState(St.serializeState({ rows, format, text: "the box text is not needed", rules: S.cloneRules() }));
  assert.deepEqual(strip(back.rows), strip(rows));
  assert.deepEqual(back.format, format);
  assert.equal(back.text, "");
  assert.equal(back.hasWork, true);

  const a = S.analyze(back.rows);
  assert.equal(a[1].final.group, "Retire");
  assert.equal(a[1].final.source, "yours");
  assert.equal(a[2].row.notes, "Changed in the Edit rows table");
  assert.equal(a[6].final.source, "suggested");
  assert.equal(a[15].name, "Added by hand");
});

test("restored rows get fresh ids, and extra columns and blank rows survive", () => {
  const { rows, format } = S.parseInventory("Item\tOwner team\tHow often\nReturns\tFinance\tMonthly\n");
  rows.push(S.blankRow(format)); // "Add a row", not filled in yet
  const back = St.parseState(St.serializeState({ rows, format }));
  assert.deepEqual(back.format.extraHeaders, ["Owner team"]);
  assert.deepEqual(back.rows[0].extra, ["Finance"]);
  assert.equal(back.rows.length, 2);
  assert.equal(back.rows[1].item, "");
  assert.deepEqual(back.rows[1].extra, [""]);
  const ids = back.rows.map((r) => r.id).concat(rows.map((r) => r.id));
  assert.equal(new Set(ids).size, ids.length);
});

test("text that gave no rows is kept, so a reload shows it and its message again", () => {
  const box = "Item\tType\n";
  const back = St.parseState(St.serializeState({ rows: [], format: EMPTY_FORMAT, text: box }));
  assert.equal(back.text, box);
  assert.equal(back.hasWork, true);
});

test("the empty page after Start over is valid saved work with nothing in it", () => {
  const back = St.parseState(St.serializeState({ rows: [], format: EMPTY_FORMAT, text: "", rules: S.cloneRules() }));
  assert.deepEqual(back.rows, []);
  assert.equal(back.text, "");
  assert.equal(back.hasWork, false);
  assert.deepEqual(back.rules, R.DEFAULT_RULES);
});

test("rule changes are saved as changes from the defaults, and merged back", () => {
  const rules = S.cloneRules();
  rules.points.oftenNever = 5;
  rules.points.complaint = 0;
  rules.phrases.manual.push("by carrier pigeon");
  const data = JSON.parse(St.serializeState({ rows: [], format: EMPTY_FORMAT, rules }));
  assert.deepEqual(data.rules.points, { oftenNever: 5, complaint: 0 });
  assert.deepEqual(Object.keys(data.rules.phrases), ["manual"]);
  assert.deepEqual(St.parseState(JSON.stringify(data)).rules, rules);
  // Changing it back means nothing to save.
  rules.points.oftenNever = 3;
  rules.points.complaint = 2;
  rules.phrases.manual.pop();
  assert.equal(St.rulesChanges(rules), null);
});

test("saved rules that don't fit the current rules are ignored, entry by entry", () => {
  const rules = St.rulesFrom({
    points: { oftenNever: "9", oftenRarely: -1, usesNone: 0, usesFew: Infinity, retiredSignal: 4 },
    phrases: { manual: "by hand", nothing: ["  zip  ", ""], complaint: [1, 2], oldList: ["x"] },
  });
  assert.equal(rules.points.oftenNever, 3);
  assert.equal(rules.points.oftenRarely, 2);
  assert.equal(rules.points.usesNone, 0);
  assert.equal(rules.points.usesFew, 1);
  assert.ok(!("retiredSignal" in rules.points));
  assert.deepEqual(rules.phrases.manual, R.DEFAULT_RULES.phrases.manual);
  assert.deepEqual(rules.phrases.nothing, ["zip"]);
  assert.deepEqual(rules.phrases.complaint, R.DEFAULT_RULES.phrases.complaint);
  assert.ok(!("oldList" in rules.phrases));
  assert.deepEqual(St.rulesFrom(null), R.DEFAULT_RULES);
  assert.deepEqual(St.rulesFrom("nonsense"), R.DEFAULT_RULES);
});

test("malformed JSON, another version and missing parts are rejected", () => {
  const bad = [
    "", "{", "not json", "null", "[]", "42", '"text"',
    JSON.stringify({ rows: [], format: {} }), // no version
    JSON.stringify({ version: 2, rows: [], format: {} }),
    JSON.stringify({ version: "1", rows: [], format: {} }),
    JSON.stringify({ version: 1, format: {} }), // no rows
    JSON.stringify({ version: 1, rows: [] }), // no format
    JSON.stringify({ version: 1, rows: {}, format: {} }),
    JSON.stringify({ version: 1, rows: ["Fax screen"], format: {} }),
    JSON.stringify({ version: 1, rows: [{ item: 5 }], format: {} }),
    JSON.stringify({ version: 1, rows: [{ item: "A", extra: "x" }], format: {} }),
    JSON.stringify({ version: 1, rows: [], format: { extraHeaders: "Owner" } }),
    JSON.stringify({ version: 1, rows: [], format: {}, text: 7 }),
  ];
  for (const text of bad) assert.equal(St.parseState(text), null, text);
  assert.equal(St.parseState(undefined), null);
});

test("missing row fields read as blank, and odd format values fall back to safe ones", () => {
  const back = St.parseState(JSON.stringify({
    version: 1,
    rows: [{ item: "Fax screen", often: "Never", group: null }],
    format: { delimiter: "|", hasHeader: "yes", optional: "no", extraHeaders: ["Owner"] },
  }));
  assert.equal(back.rows[0].item, "Fax screen");
  assert.equal(back.rows[0].often, "Never");
  assert.equal(back.rows[0].who, "");
  assert.equal(back.rows[0].group, "");
  assert.deepEqual(back.rows[0].extra, [""]);
  assert.deepEqual(back.format, { delimiter: "\t", hasHeader: false, optional: { uses90: false, users: false }, extraHeaders: ["Owner"] });
  assert.deepEqual(back.rules, R.DEFAULT_RULES);
});

// ---------------------------------------------------------------------------
// Storage

test("saveState and loadState round-trip through storage", () => {
  const s = memoryStorage();
  const { rows, format } = S.parseInventory(sampleText("hr-thin"));
  rows[3].group = "Automate";
  assert.equal(St.saveState(s, { rows, format, text: "", rules: S.cloneRules() }), true);
  assert.equal(JSON.parse(s.data.get(KEY)).version, 1);
  const back = St.loadState(s);
  assert.deepEqual(strip(back.rows), strip(rows));
  assert.equal(back.rows[3].group, "Automate");
});

test("loadState removes saved data it can't use, and nothing else", () => {
  for (const text of ["{not json", JSON.stringify({ version: 0, rows: [], format: {} }), JSON.stringify({ version: 1 })]) {
    const s = memoryStorage({ [KEY]: text, "avinashba.other-tool.v1": "keep me" });
    assert.equal(St.loadState(s), null, text);
    assert.equal(s.data.has(KEY), false, text);
    assert.equal(s.data.get("avinashba.other-tool.v1"), "keep me");
  }
  assert.equal(St.loadState(memoryStorage()), null);
});

test("storage that is missing, blocked or full never throws", () => {
  const { rows, format } = S.parseInventory(sampleText("order-system"));
  const state = { rows, format, text: "", rules: S.cloneRules() };
  for (const s of [null, undefined, blocked, fullStorage()]) {
    assert.equal(St.loadState(s), null);
    assert.equal(St.saveState(s, state), false);
  }
  // Bad data in storage that also refuses to remove it.
  const stuck = memoryStorage({ [KEY]: "{" });
  stuck.removeItem = () => { throw new Error("SecurityError"); };
  assert.equal(St.loadState(stuck), null);
});

// ---------------------------------------------------------------------------
// What the page shows when it opens

test("on opening, a sample link wins over saved work, which stays saved", () => {
  const s = memoryStorage({ [KEY]: savedOrderSystem() });
  const p = plan("#sample=hr-thin", s);
  assert.equal(p.kind, "sample");
  assert.equal(p.sample.id, "hr-thin");
  assert.ok(s.data.has(KEY));
});

test("on opening without a sample link, your saved work comes back", () => {
  for (const hash of ["", "#", "#how-it-works", "#feedback", "#sample=unknown", "#sample="]) {
    const p = plan(hash, memoryStorage({ [KEY]: savedOrderSystem() }), "");
    assert.equal(p.kind, "saved", hash);
    assert.equal(p.state.rows.length, 15);
    assert.equal(p.state.hasWork, true);
  }
});

test("saved work wins over text the browser kept in the box", () => {
  assert.equal(plan("", memoryStorage({ [KEY]: savedOrderSystem() }), "Item\nFax").kind, "saved");
  assert.equal(plan("", memoryStorage(), "Item\nFax").kind, "kept");
  assert.equal(plan("", blocked, "Item\nFax").kind, "kept");
});

test("a first visit shows the worked example", () => {
  for (const s of [memoryStorage(), null, blocked]) {
    const p = plan("", s, "  ");
    assert.equal(p.kind, "example");
    assert.equal(p.sample.id, "order-system");
  }
  assert.equal(St.startPlan({ hash: "", storage: null, samples: [] }).kind, "empty");
});

// Was "the example shows instead": the workspace spec asks for the empty tool
// and a note, so the person knows their saved work couldn't be read.
test("bad saved work is removed, and the tool starts empty with a note instead of the example", () => {
  const s = memoryStorage({ [KEY]: JSON.stringify({ version: 2, rows: [] }) });
  assert.equal(plan("", s).kind, "unreadable");
  assert.equal(s.data.has(KEY), false);
  assert.equal(plan("", memoryStorage({ [KEY]: " " })).kind, "example", "blank isn't unreadable work");
});

test("after Start over, a reload shows the empty page, not the example", () => {
  const s = memoryStorage();
  St.saveState(s, { rows: [], format: EMPTY_FORMAT, text: "", rules: S.cloneRules() });
  const p = plan("", s);
  assert.equal(p.kind, "saved");
  assert.equal(p.state.hasWork, false);
  assert.deepEqual(p.state.rows, []);
});

// ---------------------------------------------------------------------------
// The page

test("the page has the how-to steps, the note, Start over, and loads the store before the app", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const howTo = html.match(/<ol class="how-to" aria-label="How to use it">([\s\S]*?)<\/ol>/);
  assert.ok(howTo);
  assert.equal((howTo[1].match(/<li>/g) || []).length, 3);
  assert.ok(html.indexOf('class="how-to"') > html.indexOf('class="lede"') && html.indexOf('class="how-to"') < html.indexOf('class="privacy"'));
  assert.match(html, /<div class="state-note" id="state-note" role="status">\s*<p id="state-note-text">This is an example, so you can see how it works\. Start over to clear it and use your own\.<\/p>\s*<button type="button" id="state-note-back" hidden>Back to my work<\/button>\s*<button type="button" id="state-note-reset">Start over<\/button>/);
  assert.match(html, /<button type="button" id="start-over">Start over<\/button>\s*<button type="button" id="undo" disabled>Undo<\/button>/);
  assert.ok(html.indexOf('id="state-note"') < html.indexOf('<section class="input"'));
  assert.match(html, /<button type="button" id="start-over">Start over<\/button>/);
  assert.doesNotMatch(html, />Clear</);
  assert.match(html, /saved only in this browser's own storage/);
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["../shared/workspace.js", "../shared/handoff.js", "src/rules.js", "src/sorter.js", "src/samples.js", "src/store.js", "src/app.js"]);
});

// ---------------------------------------------------------------------------
// Start over, Undo and samples

test("Start over empties the rows and keeps your rules", () => {
  const rules = S.cloneRules();
  rules.points.oftenNever = 7;
  rules.phrases.manual.push("by courier");
  const empty = St.startOverState(rules);
  assert.deepEqual(empty.rows, []);
  assert.equal(empty.text, "");
  assert.equal(empty.rules.points.oftenNever, 7);
  assert.ok(empty.rules.phrases.manual.includes("by courier"));
  assert.notEqual(empty.rules, rules, "a copy, so later edits don't leak back");
  // Saved that way, a reload shows the empty page with your rules.
  const s = memoryStorage();
  St.saveState(s, empty);
  const back = St.loadState(s);
  assert.equal(back.hasWork, false);
  assert.equal(back.rules.points.oftenNever, 7);
  assert.equal(St.startOverState(null).rules.points.oftenNever, S.cloneRules().points.oftenNever);
  // The page uses it, and only Reset the rules goes back to the defaults.
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  const startOver = app.slice(app.indexOf("function startOver()"), app.indexOf("function backToWork()"));
  assert.match(startOver, /S\.startOverState\(rules\)/);
  assert.doesNotMatch(startOver, /DEFAULT_RULES/);
});

test("backupSaved copies your saved rows aside before an example replaces them", () => {
  assert.equal(St.BACKUP_KEY, "avinashba.usage-review-sorter.v1.backup");
  const s = memoryStorage();
  const { rows, format } = S.parseInventory(SAMPLES[0].text);
  St.saveState(s, { rows, format, text: "", rules: S.cloneRules() });
  const kept = St.backupSaved(s);
  assert.equal(kept.rows.length, rows.length);
  assert.equal(St.parseState(s.getItem(St.BACKUP_KEY)).rows.length, rows.length);
  assert.ok(s.getItem(St.STORAGE_KEY), "the saved work itself stays");

  const empty = memoryStorage();
  St.saveState(empty, St.startOverState(null));
  assert.equal(St.backupSaved(empty), null, "an empty page isn't worth a backup");
  assert.equal(empty.getItem(St.BACKUP_KEY), null);
  assert.equal(St.backupSaved(memoryStorage()), null);
  const full = memoryStorage();
  St.saveState(full, { rows, format, text: "", rules: S.cloneRules() });
  full.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.equal(St.backupSaved(full).rows.length, rows.length, "Undo still gets the rows when the copy can't be written");
});

test("picking a sample doesn't save it, and the List has the not-confirmed filter and sortable columns", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  const picker = app.slice(app.indexOf('$("sample").addEventListener'), app.indexOf('$("start-over").addEventListener'));
  assert.ok(picker.includes("loadSample(s)"));
  assert.doesNotMatch(picker, /scheduleSave|saveNow|saveState/);
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /<input type="checkbox" id="filter-unconfirmed"> Only items not confirmed yet/);
  const sorts = [...html.matchAll(/<button type="button" class="sort" data-sort="([a-z]+)">/g)].map((m) => m[1]);
  assert.deepEqual(sorts, ["index", "item", "type", "group", "confidence", "uses"]);
  assert.match(html, /<th scope="col" class="num" aria-sort="ascending"><button type="button" class="sort" data-sort="index">/);
  // Buttons whose name is longer than their text start with the visible text.
  for (const m of html.matchAll(/<button [^>]*aria-label="([^"]+)"[^>]*>([^<]+)<\/button>/g)) assert.ok(m[1].startsWith(m[2]), m[1]);
  assert.match(html, /id="copy-summary-formatted" aria-label="Copy formatted/);
});
