// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../src/state.js");
const { SAMPLES } = require("../src/samples.js");

const FLAG = '{"version":1,"cleared":true}';

// A stand-in for localStorage that records what was done to it.
function fakeStorage(initial) {
  const data = new Map(Object.entries(initial || {}));
  const calls = [];
  return {
    data,
    calls,
    getItem(k) { calls.push(["get", k]); return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { calls.push(["set", k, v]); data.set(k, String(v)); },
    removeItem(k) { calls.push(["remove", k]); data.delete(k); },
  };
}

// Storage that's blocked, as in some private windows and pages opened from disk.
const throwing = {
  getItem() { throw new Error("blocked"); },
  setItem() { throw new Error("blocked"); },
  removeItem() { throw new Error("blocked"); },
};

test("the key is the tool's own, versioned key", () => {
  assert.equal(S.STORAGE_KEY, "avinashba.compare-exports.v1");
});

test("the flag holds only a version and cleared, nothing about the user's data", () => {
  assert.equal(S.serializeFlag(), FLAG);
  assert.deepEqual(S.parseFlag(S.serializeFlag()), { version: 1, cleared: true });
});

test("parseFlag rejects malformed JSON, other versions, missing and extra fields", () => {
  for (const raw of [
    "", "{", "not json", "null", "true", "1", '"text"', "[]", "{}",
    '{"version":2,"cleared":true}',
    '{"version":"1","cleared":true}',
    '{"version":1,"cleared":false}',
    '{"version":1,"cleared":"yes"}',
    '{"version":1}',
    '{"cleared":true}',
    '{"version":1,"cleared":true,"before":"id,name\\n1,Ana"}',
  ]) {
    assert.equal(S.parseFlag(raw), null, raw);
  }
  assert.equal(S.parseFlag(null), null);
  assert.equal(S.parseFlag(undefined), null);
});

test("parseFlag accepts the flag whatever the field order or spacing", () => {
  assert.deepEqual(S.parseFlag('{ "cleared": true, "version": 1 }'), { version: 1, cleared: true });
});

test("readCleared is true for a valid flag and leaves it in place", () => {
  const st = fakeStorage({ [S.STORAGE_KEY]: FLAG });
  assert.equal(S.readCleared(st), true);
  assert.equal(st.data.get(S.STORAGE_KEY), FLAG);
});

test("readCleared is false when nothing is stored, and removes nothing", () => {
  const st = fakeStorage();
  assert.equal(S.readCleared(st), false);
  assert.ok(!st.calls.some((c) => c[0] === "remove"));
});

test("readCleared ignores and removes a malformed or other-version value", () => {
  for (const raw of ["{oops", '{"version":2,"cleared":true}', '{"version":1}', '{"version":1,"cleared":true,"text":"a,b"}']) {
    const st = fakeStorage({ [S.STORAGE_KEY]: raw, other: "kept" });
    assert.equal(S.readCleared(st), false, raw);
    assert.equal(st.data.has(S.STORAGE_KEY), false, raw);
    assert.equal(st.data.get("other"), "kept");
  }
});

test("readCleared copes with storage that throws or is missing", () => {
  assert.equal(S.readCleared(throwing), false);
  assert.equal(S.readCleared(null), false);
  assert.equal(S.readCleared(undefined), false);
  // Reading works but removing a bad value throws.
  const st = fakeStorage({ [S.STORAGE_KEY]: "{oops" });
  st.removeItem = () => { throw new Error("blocked"); };
  assert.equal(S.readCleared(st), false);
});

test("rememberCleared writes exactly the flag under the key", () => {
  const st = fakeStorage();
  assert.equal(S.rememberCleared(st), true);
  assert.deepEqual([...st.data.entries()], [[S.STORAGE_KEY, FLAG]]);
  assert.equal(S.readCleared(st), true);
});

test("rememberCleared reports failure without throwing when storage is blocked or full", () => {
  assert.equal(S.rememberCleared(throwing), false);
  assert.equal(S.rememberCleared(null), false);
  const full = fakeStorage();
  full.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.equal(S.rememberCleared(full), false);
});

test("forgetCleared removes the flag and never throws", () => {
  const st = fakeStorage({ [S.STORAGE_KEY]: FLAG });
  S.forgetCleared(st);
  assert.equal(st.data.has(S.STORAGE_KEY), false);
  assert.doesNotThrow(() => S.forgetCleared(throwing));
  assert.doesNotThrow(() => S.forgetCleared(null));
});

test("linkedSampleId reads #sample=<id> and nothing else", () => {
  assert.equal(S.linkedSampleId("#sample=customers"), "customers");
  assert.equal(S.linkedSampleId("#sample=order-lines"), "order-lines");
  for (const hash of ["", "#", "#how-private", "#sample=", "#sample=a b", "#sample=x&y=1", undefined, null]) {
    assert.equal(S.linkedSampleId(hash), "", String(hash));
  }
});

test("the default sample exists", () => {
  assert.equal(S.DEFAULT_SAMPLE, "customers");
  assert.ok(SAMPLES.some((s) => s.id === S.DEFAULT_SAMPLE));
});

test("a first visit shows the customers example", () => {
  for (const hash of ["", "#"]) {
    const choice = S.startupChoice(hash, fakeStorage(), SAMPLES);
    assert.equal(choice.show, "example", hash);
    assert.equal(choice.sample.id, "customers");
  }
});

test("after Start over the page opens empty", () => {
  const st = fakeStorage();
  S.rememberCleared(st);
  assert.deepEqual(S.startupChoice("", st, SAMPLES), { show: "empty" });
});

test("a sample link wins over the example and the Start over flag, without touching storage", () => {
  const other = SAMPLES.find((s) => s.id !== "customers");
  const st = fakeStorage({ [S.STORAGE_KEY]: FLAG });
  const choice = S.startupChoice(`#sample=${other.id}`, st, SAMPLES);
  assert.equal(choice.show, "sample");
  assert.equal(choice.sample, other);
  assert.deepEqual(st.calls, []);
  assert.equal(S.startupChoice(`#sample=${other.id}`, throwing, SAMPLES).show, "sample");
});

test("an unknown sample or a link to a place on the page doesn't count as saved state", () => {
  for (const hash of ["#sample=no-such-sample", "#how-private", "#feedback"]) {
    assert.equal(S.startupChoice(hash, fakeStorage(), SAMPLES).show, "example", hash);
    assert.equal(S.startupChoice(hash, fakeStorage({ [S.STORAGE_KEY]: FLAG }), SAMPLES).show, "empty", hash);
  }
});

test("a malformed flag is removed and the example shows", () => {
  const st = fakeStorage({ [S.STORAGE_KEY]: '{"version":0}' });
  assert.equal(S.startupChoice("", st, SAMPLES).show, "example");
  assert.equal(st.data.has(S.STORAGE_KEY), false);
});

test("with storage blocked or missing, the example still shows", () => {
  assert.equal(S.startupChoice("", throwing, SAMPLES).show, "example");
  assert.equal(S.startupChoice("", null, SAMPLES).show, "example");
});

test("with no samples at all, the page opens empty", () => {
  assert.deepEqual(S.startupChoice("", fakeStorage(), []), { show: "empty" });
});

test("state.js shares a namespace with the other scripts without replacing their functions", () => {
  const others = [require("../src/csv.js"), require("../src/compare.js"), require("../src/samples.js")];
  const taken = new Set(others.flatMap((m) => Object.keys(m)));
  for (const name of Object.keys(S)) assert.ok(!taken.has(name), name);
});

test("the page writes to storage only through state.js, so no data can be saved", () => {
  const app = fs.readFileSync(path.join(__dirname, "../src/app.js"), "utf8");
  assert.doesNotMatch(app, /\.setItem\s*\(|sessionStorage|indexedDB|document\.cookie/);
  const state = fs.readFileSync(path.join(__dirname, "../src/state.js"), "utf8");
  // The one write stores serializeFlag(), which holds only version and cleared.
  assert.equal((state.match(/\.setItem\s*\(/g) || []).length, 1);
  assert.match(state, /setItem\(STORAGE_KEY, serializeFlag\(\)\)/);
});

test("the page has the how-to strip, the note and Start over, and loads state.js before app.js", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const howTo = /<ol class="how-to" aria-label="How to use it">([\s\S]*?)<\/ol>/.exec(html);
  assert.ok(howTo);
  assert.equal((howTo[1].match(/<li>/g) || []).length, 3);
  for (const id of ["state-note", "state-note-text", "state-note-reset", "start-over"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /<div class="state-note" id="state-note" role="status">\s*<p id="state-note-text">This is an example, so you can see how it works\. Start over to clear it and use your own\.<\/p>\s*<button type="button" id="state-note-reset">Start over<\/button>/);
  assert.ok(html.indexOf('src="src/state.js"') > -1 && html.indexOf('src="src/state.js"') < html.indexOf('src="src/app.js"'));
  assert.match(html, /Nothing you load is saved\. Exports often hold customer data, so when you close the tab, it's gone\./);
});

// ---------------------------------------------------------------------------
// The example and the user's own data

const example = SAMPLES.find((s) => s.id === "customers");

test("editing a value or a column name in the example doesn't count as the user's own data", () => {
  const text = example.before.text;
  assert.equal(S.replacesExample(text, text), false);
  assert.equal(S.replacesExample(text.replace("Ana Lopez", "Ana Lopes"), text), false);
  assert.equal(S.replacesExample(text.replace("Customer ID", "Cust ID"), text), false);
});

test("pasting or typing over the example counts as the user's own data", () => {
  const text = example.before.text;
  assert.equal(S.replacesExample("Order,Amount\n1,10\n2,20\n", text), true);
  assert.equal(S.replacesExample("O", text), true);
});

test("an empty box doesn't count yet", () => {
  assert.equal(S.replacesExample("", example.after.text), false);
  assert.equal(S.replacesExample("  \n ", example.after.text), false);
});

test("replacesExample doesn't care about line endings", () => {
  const text = example.before.text;
  assert.equal(S.replacesExample(text.replace(/\r\n/g, "\n"), text), false);
});

// ---------------------------------------------------------------------------
// The page

const page = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "../src/app.js"), "utf8");

test("the page has Undo in the toolbar, disabled until there's something to undo", () => {
  assert.match(page, /<button type="button" id="start-over">Start over<\/button>\s*<button type="button" id="undo" disabled>Undo<\/button>/);
});

test("each side has a Clear button at all times, and the Excel tip next to Open a file", () => {
  for (const [id, label] of [["before", "Before"], ["after", "After"]]) {
    const clear = new RegExp(`<button type="button" id="clear-${id}" aria-label="Clear ${label}">Clear</button>`);
    assert.match(page, clear, id);
    const side = page.slice(page.indexOf(`id="panel-${id}"`), page.indexOf(`id="text-${id}"`));
    assert.match(side, /for="file-[a-z]+">Open a file<\/label>[\s\S]*Excel file\? Save it as CSV, or select the cells in Excel and paste them here\./);
    // Not inside the badge that only shows for big files.
    assert.ok(page.indexOf(`id="clear-${id}"`) < page.indexOf(`id="badge-${id}"`));
  }
});

test("the results have a Copy summary button", () => {
  assert.match(page, /<button type="button" id="copy-summary">Copy summary<\/button>/);
});

test("Copy summary puts HTML and plain text on the clipboard, with a plain-text fallback", () => {
  assert.match(app, /new ClipboardItem\(\{\s*"text\/html": new Blob\(\[html\], \{ type: "text\/html" \}\),\s*"text\/plain": new Blob\(\[plain\], \{ type: "text\/plain" \}\),/);
  assert.match(app, /Copied as plain text; your browser can't copy formatting\./);
  assert.match(app, /button\.textContent = "Copied";/);
  assert.match(app, /, 2000\)/);
});

test("the differences CSV starts with a byte-order mark and is typed as UTF-8 CSV", () => {
  assert.match(app, /X\.stringify\(rows, \{ bom: true \}\)/);
  assert.match(app, /type: "text\/csv;charset=utf-8"/);
});

test("the page builds its output without innerHTML and sends nothing", () => {
  assert.doesNotMatch(app, /\.innerHTML|insertAdjacentHTML|outerHTML|fetch\(|XMLHttpRequest|sendBeacon/);
});

test("undo keeps snapshots in memory only", () => {
  assert.match(app, /undoStack\.push\(\{ label, state: snapshot\(\) \}\)/);
  assert.match(app, /if \(undoStack\.length > 100\) undoStack\.shift\(\);/);
  assert.doesNotMatch(app, /localStorage\.|sessionStorage/);
});
