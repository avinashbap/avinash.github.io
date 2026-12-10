// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../src/state.js");
const { SAMPLES } = require("../src/samples.js");

const IDS = SAMPLES.map((s) => s.id);

// A stand-in for window.localStorage.
function memoryStorage(initial) {
  const data = new Map(Object.entries(initial || {}));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

// Storage that is blocked or full: every call throws, as in some private
// windows and some pages opened from disk.
function throwingStorage() {
  const fail = () => { throw new Error("SecurityError: storage is blocked"); };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

function someWork() {
  const s = S.emptyState();
  s.words = { flags: "claims likely to be duplicates", action: "an adjuster checks the claim", one: "claim", many: "claims", real: "a duplicate" };
  s.counts = { tp: "30", fp: "10", fn: "20", tn: "140" };
  s.costs = { unit: "minutes", falseAlarm: "12", miss: "45" };
  s.targets = { precision: "75", recall: "60" };
  s.pairs = "yes,no\nno,no";
  s.scope = "cases";
  s.explorer = { threshold: 63, separation: 1.4 };
  return s;
}

// ---------------------------------------------------------------------------
// Saving and reading back

test("serializeState writes JSON with version 1 that parseState reads back exactly", () => {
  const work = someWork();
  const text = S.serializeState(work);
  assert.equal(JSON.parse(text).version, 1);
  assert.deepEqual(S.parseState(text), work);
  assert.deepEqual(S.parseState(S.serializeState(S.emptyState())), S.emptyState());
});

test("boxes are saved as typed, mistakes included, so the user gets back what they left", () => {
  const s = S.emptyState();
  s.counts.tp = "7 orders";
  s.costs.miss = "$1,200";
  s.words.real = "  late. ";
  assert.deepEqual(S.parseState(S.serializeState(s)), s);
});

test("serializeState refuses an incomplete state and fills in its own version", () => {
  assert.throws(() => S.serializeState({}), TypeError);
  assert.throws(() => S.serializeState({ ...S.emptyState(), counts: { tp: "1" } }), TypeError);
  assert.equal(JSON.parse(S.serializeState({ ...S.emptyState(), version: 7 })).version, 1);
});

test("a very long paste isn't saved, but everything else is", () => {
  const s = someWork();
  s.pairs = "yes,yes\n".repeat(20000);
  const back = S.parseState(S.serializeState(s));
  assert.equal(back.pairs, "");
  assert.deepEqual(back.counts, s.counts);
});

test("parseState ignores malformed JSON", () => {
  for (const bad of ["", "{", "not json", "[]", "null", "42", '"text"', "{}", undefined, null, 5]) {
    assert.equal(S.parseState(bad), null, String(bad));
  }
});

test("parseState ignores data from another version", () => {
  for (const version of [0, 2, "1", undefined, null]) {
    const raw = { ...S.emptyState(), version };
    assert.equal(S.parseState(JSON.stringify(raw)), null, String(version));
  }
});

test("parseState rejects missing or wrongly typed fields", () => {
  const good = S.emptyState();
  for (const group of ["words", "counts", "costs", "targets"]) {
    const missing = { ...good };
    delete missing[group];
    assert.equal(S.parseState(JSON.stringify(missing)), null, `no ${group}`);
    const oneGone = JSON.parse(JSON.stringify(good));
    delete oneGone[group][Object.keys(oneGone[group])[0]];
    assert.equal(S.parseState(JSON.stringify(oneGone)), null, `a box missing from ${group}`);
  }
  const wrong = (patch) => S.parseState(JSON.stringify({ ...good, ...patch }));
  assert.equal(wrong({ counts: { tp: 72, fp: "", fn: "", tn: "" } }), null, "a count saved as a number");
  assert.equal(wrong({ words: ["order"] }), null, "words as a list");
  assert.equal(wrong({ pairs: 12 }), null);
  assert.equal(wrong({ scope: "some" }), null);
  assert.equal(wrong({ explorer: { threshold: 150, separation: 2 } }), null, "threshold out of range");
  assert.equal(wrong({ explorer: { threshold: 50, separation: "2" } }), null);
  assert.equal(wrong({ explorer: "50" }), null);
});

test("parseState fills in the optional parts when they are missing", () => {
  const raw = JSON.parse(S.serializeState(someWork()));
  delete raw.pairs;
  delete raw.scope;
  delete raw.explorer;
  const s = S.parseState(JSON.stringify(raw));
  assert.equal(s.pairs, "");
  assert.equal(s.scope, "all");
  assert.equal(s.explorer, null);
  assert.equal(s.counts.tp, "30");
});

test("parseState drops anything it doesn't know about", () => {
  const raw = { ...S.emptyState(), extra: "<img src=x>", words: { ...S.emptyState().words, colour: "red" } };
  const s = S.parseState(JSON.stringify(raw));
  assert.equal(s.extra, undefined);
  assert.equal(s.words.colour, undefined);
});

test("emptyState matches the values written into index.html", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const valueOf = (id) => (html.match(new RegExp(`id="${id}"[^>]*value="([^"]*)"`)) || [])[1];
  const e = S.emptyState();
  for (const [k, v] of Object.entries(e.words)) assert.equal(valueOf(k), v, k);
  assert.equal(valueOf("target-precision"), e.targets.precision);
  assert.equal(valueOf("target-recall"), e.targets.recall);
  assert.equal(Number((html.match(/id="threshold"[^>]*value="([^"]*)"/) || [])[1]), e.explorer.threshold);
  assert.equal(Number((html.match(/id="separation"[^>]*value="([^"]*)"/) || [])[1]), e.explorer.separation);
  // Each call is a fresh copy, so changing one can't change the next.
  e.counts.tp = "9";
  assert.equal(S.emptyState().counts.tp, "");
});

test("hasWork is false for the empty tool and true once anything is entered", () => {
  assert.equal(S.hasWork(S.emptyState()), false);
  assert.equal(S.hasWork(null), false);
  assert.equal(S.hasWork(someWork()), true);
  // Moving only the sliders doesn't count: with no counts there is nothing to see.
  assert.equal(S.hasWork({ ...S.emptyState(), explorer: { threshold: 80, separation: 3 } }), false);
  const spaces = S.emptyState();
  spaces.counts.tp = "   ";
  assert.equal(S.hasWork(spaces), false);
  for (const [group, k, v] of [["counts", "fn", "3"], ["costs", "unit", "hours"], ["targets", "recall", "90"], ["words", "one", "ticket"]]) {
    const s = S.emptyState();
    s[group][k] = v;
    assert.equal(S.hasWork(s), true, `${group}.${k}`);
  }
  assert.equal(S.hasWork({ ...S.emptyState(), pairs: "yes,no" }), true);
});

// ---------------------------------------------------------------------------
// Storage

test("saveState and readSaved use the key avinashba.ai-accuracy-explainer.v1", () => {
  assert.equal(S.STATE_KEY, "avinashba.ai-accuracy-explainer.v1");
  const store = memoryStorage();
  assert.equal(S.saveState(store, someWork()), true);
  assert.deepEqual([...store.data.keys()], ["avinashba.ai-accuracy-explainer.v1"]);
  assert.deepEqual(S.readSaved(store), someWork());
});

test("readSaved removes saved data it can't read, and keeps data it can", () => {
  const broken = memoryStorage({ [S.STATE_KEY]: "{not json" });
  assert.equal(S.readSaved(broken), null);
  assert.equal(broken.data.has(S.STATE_KEY), false);

  const old = memoryStorage({ [S.STATE_KEY]: JSON.stringify({ ...S.emptyState(), version: 2 }) });
  assert.equal(S.readSaved(old), null);
  assert.equal(old.data.has(S.STATE_KEY), false);

  const good = memoryStorage({ [S.STATE_KEY]: S.serializeState(someWork()), other: "kept" });
  assert.ok(S.readSaved(good));
  assert.equal(good.data.has(S.STATE_KEY), true);
  assert.equal(good.data.get("other"), "kept");

  assert.equal(S.readSaved(memoryStorage()), null);
});

test("storage that is missing, blocked or full never breaks anything", () => {
  assert.equal(S.saveState(null, someWork()), false);
  assert.equal(S.saveState(undefined, someWork()), false);
  assert.equal(S.saveState(throwingStorage(), someWork()), false);
  assert.equal(S.readSaved(null), null);
  assert.equal(S.readSaved(throwingStorage()), null);
  // Reading works but removing the broken data throws.
  const stuck = { getItem: () => "garbage", setItem() {}, removeItem() { throw new Error("blocked"); } };
  assert.equal(S.readSaved(stuck), null);
  // A full storage throws on save.
  const full = { ...memoryStorage(), setItem() { throw new Error("QuotaExceededError"); } };
  assert.equal(S.saveState(full, someWork()), false);
  assert.equal(S.saveState(memoryStorage(), { broken: true }), false, "a bad state is not saved, and doesn't throw");
});

// ---------------------------------------------------------------------------
// What the page shows when it opens

test("a first visit with nothing saved shows the worked example", () => {
  for (const hash of ["", "#"]) {
    assert.deepEqual(S.decideStart({ hash, storage: memoryStorage(), sampleIds: IDS }), { kind: "example", id: "late-orders" });
  }
  assert.equal(S.EXAMPLE_SAMPLE, "late-orders");
  assert.ok(IDS.includes(S.EXAMPLE_SAMPLE), "the example is a real sample");
});

test("saved work comes back when the address has nothing after #", () => {
  const store = memoryStorage({ [S.STATE_KEY]: S.serializeState(someWork()) });
  const start = S.decideStart({ hash: "", storage: store, sampleIds: IDS });
  assert.equal(start.kind, "restored");
  assert.deepEqual(start.state, someWork());
});

test("saved work that is just the empty tool comes back as the empty tool, not the example", () => {
  const store = memoryStorage({ [S.STATE_KEY]: S.serializeState(S.emptyState()) });
  const start = S.decideStart({ hash: "", storage: store, sampleIds: IDS });
  assert.equal(start.kind, "restored");
  assert.equal(S.hasWork(start.state), false);
});

test("a #sample= link wins over saved work and the example", () => {
  const store = memoryStorage({ [S.STATE_KEY]: S.serializeState(someWork()) });
  assert.deepEqual(S.decideStart({ hash: "#sample=invoice-review", storage: store, sampleIds: IDS }), { kind: "sample", id: "invoice-review" });
  assert.deepEqual(S.decideStart({ hash: "#sample=late-orders", storage: memoryStorage(), sampleIds: IDS }), { kind: "sample", id: "late-orders" });
  assert.equal(store.data.has(S.STATE_KEY), true, "following a link doesn't touch saved work");
});

test("in-page links and unknown samples carry no work, so saved work still comes back", () => {
  const store = memoryStorage({ [S.STATE_KEY]: S.serializeState(someWork()) });
  for (const hash of ["#output", "#feedback", "#how-private", "#sample=no-such-sample", "#sample="]) {
    assert.equal(S.decideStart({ hash, storage: store, sampleIds: IDS }).kind, "restored", hash);
    assert.equal(S.decideStart({ hash, storage: memoryStorage(), sampleIds: IDS }).kind, "example", hash);
  }
});

// Was "the example shows instead": the workspace spec asks for the empty tool
// and a note, so the person knows their saved work couldn't be read.
test("broken saved data is removed, and the tool starts empty with a note instead of the example", () => {
  const store = memoryStorage({ [S.STATE_KEY]: '{"version":1,"words":' });
  assert.deepEqual(S.decideStart({ hash: "", storage: store, sampleIds: IDS }), { kind: "unreadable" });
  assert.equal(store.data.has(S.STATE_KEY), false);
  assert.equal(S.decideStart({ hash: "", storage: memoryStorage({ [S.STATE_KEY]: " " }), sampleIds: IDS }).kind, "example", "blank isn't unreadable work");
});

test("blocked storage on start shows the example, as before saving existed", () => {
  assert.equal(S.decideStart({ hash: "", storage: throwingStorage(), sampleIds: IDS }).kind, "example");
  assert.equal(S.decideStart({ hash: "", storage: null, sampleIds: IDS }).kind, "example");
  assert.equal(S.decideStart({ hash: "#sample=help-desk-routing", storage: throwingStorage(), sampleIds: IDS }).kind, "sample");
  assert.equal(S.decideStart().kind, "example");
});

// ---------------------------------------------------------------------------
// The page

test("the notes use the agreed wording", () => {
  assert.equal(S.NOTE_TEXT.example, "This is an example, so you can see how it works. Start over to clear it and use your own.");
  assert.equal(S.NOTE_TEXT.restored, "Your work from last time is back. It's saved only in this browser, on this computer.");
  for (const text of Object.values(S.NOTE_TEXT)) assert.doesNotMatch(text, /!/);
});

test("the page has the how-to steps, the note, Start over and the privacy point", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const howTo = (html.match(/<ol class="how-to" aria-label="How to use it">([\s\S]*?)<\/ol>/) || [])[1];
  assert.ok(howTo, "the how-to strip is there");
  const steps = howTo.match(/<li><strong>[^<]+\.<\/strong> [^<]+\.<\/li>/g) || [];
  assert.equal(steps.length, 3);
  assert.equal((howTo.match(/<li>/g) || []).length, 3);
  // It sits between the lede and the privacy box.
  assert.ok(html.indexOf('class="lede"') < html.indexOf('class="how-to"'));
  assert.ok(html.indexOf('class="how-to"') < html.indexOf('class="privacy"'));

  assert.match(html, /<div class="state-note" id="state-note" role="status">\s*<p id="state-note-text">This is an example, so you can see how it works\. Start over to clear it and use your own\.<\/p>\s*<button type="button" id="state-note-back" hidden>Back to my work<\/button>\s*<button type="button" id="state-note-reset">Start over<\/button>\s*<\/div>/);
  assert.match(html, /<button type="button" id="undo" disabled>Undo<\/button>/);
  assert.ok(html.indexOf('id="state-note"') < html.indexOf('class="steps"'), "the note comes before the first input section");
  assert.match(html, /<button type="button" id="start-over">Start over<\/button>/);
  assert.doesNotMatch(html, />Clear</);
  assert.match(html.replace(/\s+/g, " "), /Your work is saved only in this browser's own storage, so a refresh doesn't lose it\. It never leaves your computer\. On a shared computer, press Start over when you're done\./);
  assert.doesNotMatch(html, /Nothing is saved/i);
  // state.js loads after share.js, which it uses, and before the page code.
  assert.ok(html.indexOf('src="src/state.js"') > html.indexOf('src="src/metrics.js"'));
  assert.ok(html.indexOf('src="src/state.js"') > html.indexOf('src="src/share.js"'));
  assert.ok(html.indexOf('src="src/state.js"') < html.indexOf('src="src/app.js"'));
});

test("the README mentions saving in this browser", () => {
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
  assert.match(readme, /Your work is saved only in this browser's own storage, so a refresh doesn't lose it\. It never leaves your computer\. On a shared computer, press Start over when you're done\./);
});

// ---------------------------------------------------------------------------
// Start over, samples and links

test("Start over leaves the words blank, so no example's wording carries over", () => {
  const e = S.emptyState();
  assert.deepEqual(e.words, { flags: "", action: "", one: "", many: "", real: "" });
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.doesNotMatch(html, /value="orders likely to ship late"/);
  assert.doesNotMatch(html, /value="late"/);
  // The sentences fall back to plain words, not the late-orders ones.
  const M = require("../src/metrics.js");
  const w = M.cleanWords(e.words);
  assert.doesNotMatch(JSON.stringify(w), /late|order/);
  const crit = M.criterion({ tp: 5, fp: 1, fn: 2, tn: 20 }, e.words, { precision: 80, recall: 70 });
  assert.doesNotMatch(crit.text, /late|order/);
});

test("the app no longer saves a sample as soon as it is picked", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  const picker = app.slice(app.indexOf('$("sample").addEventListener'), app.indexOf('$("start-over").addEventListener'));
  assert.ok(picker.includes("loadSample(s)"));
  assert.doesNotMatch(picker, /saveSoon|saveNow|saveState/);
  // Start over focuses the first word box, not the first count.
  const startOver = app.slice(app.indexOf("function startOver()"), app.indexOf("function backToWork()"));
  assert.match(startOver, /\$\("flags"\)\.focus\(\)/);
});

test("backupSaved copies saved work to the backup key before an example replaces it", () => {
  assert.equal(S.BACKUP_KEY, "avinashba.ai-accuracy-explainer.v1.backup");
  const store = memoryStorage({ [S.STATE_KEY]: S.serializeState(someWork()) });
  assert.deepEqual(S.backupSaved(store), someWork());
  assert.deepEqual(S.parseState(store.data.get(S.BACKUP_KEY)), someWork());
  assert.ok(store.data.has(S.STATE_KEY), "the saved work itself stays");

  const empty = memoryStorage({ [S.STATE_KEY]: S.serializeState(S.emptyState()) });
  assert.equal(S.backupSaved(empty), null, "the empty tool isn't worth a backup");
  assert.equal(empty.data.has(S.BACKUP_KEY), false);
  assert.equal(S.backupSaved(memoryStorage()), null);
  assert.equal(S.backupSaved(null), null);
  assert.equal(S.backupSaved(throwingStorage()), null);
  const full = memoryStorage({ [S.STATE_KEY]: S.serializeState(someWork()) });
  full.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.deepEqual(S.backupSaved(full), someWork(), "Undo still gets the work when the copy can't be written");
});

test("a share link carries the words, counts, costs and targets, and nothing else", () => {
  const work = someWork();
  const hash = S.linkHash(work);
  assert.match(hash, /^data=[A-Za-z0-9_-]+$/);
  const back = S.readLink(`#${hash}`);
  assert.deepEqual(back.state.words, work.words);
  assert.deepEqual(back.state.counts, work.counts);
  assert.deepEqual(back.state.costs, work.costs);
  assert.deepEqual(back.state.targets, work.targets);
  assert.equal(back.state.pairs, "", "pasted rows stay out of the link");
  assert.equal(back.state.scope, "all");
  assert.equal(back.state.explorer, null);
  assert.ok(S.parseState(S.serializeState(back.state)), "a state from a link is a valid state");
  // Accented letters and characters that mean something in HTML survive as text.
  const odd = S.emptyState();
  odd.words.flags = "<b>claims</b> & “ünusual” ones";
  assert.equal(S.readLink(`#${S.linkHash(odd)}`).state.words.flags, odd.words.flags);
  // Chat apps sometimes percent-encode the address.
  assert.ok(S.readLink(`#${encodeURIComponent(hash)}`).state);
});

test("damaged or odd share links are refused with a message, and other hashes aren't links", () => {
  const { encodeData } = require("../src/share.js");
  assert.equal(S.readLink(""), null);
  assert.equal(S.readLink("#sample=late-orders"), null);
  assert.equal(S.readLink("#output"), null);
  assert.match(S.readLink("#data=%%%").error, /damaged/);
  assert.match(S.readLink("#data=abc").error, /damaged/);
  assert.match(S.readLink(`#data=${"A".repeat(7000)}`).error, /more than the tool can show/);
  const wrong = [
    { v: 2, w: ["", "", "", "", ""], c: ["", "", "", ""], k: ["", "", ""], t: ["", ""] },
    { v: 1, w: ["", "", "", ""], c: ["", "", "", ""], k: ["", "", ""], t: ["", ""] },
    { v: 1, w: ["", "", "", "", ""], c: [1, 2, 3, 4], k: ["", "", ""], t: ["", ""] },
    { v: 1, w: ["", "", "", "", ""], c: ["", "", "", ""], k: ["", "", ""] },
    [1, 2, 3],
  ];
  for (const data of wrong) assert.match(S.readLink(`#data=${encodeData(data)}`).error, /can read/, JSON.stringify(data));
  // Very long boxes are cut short rather than filling the page.
  const long = { v: 1, w: ["x".repeat(500), "", "", "", ""], c: ["1", "2", "3", "4"], k: ["", "", ""], t: ["80", "70"] };
  assert.equal(S.readLink(`#data=${encodeData(long)}`).state.words.flags.length, 200);
});

test("a share link wins over saved work and samples when the page opens, and leaves saved work alone", () => {
  const store = memoryStorage({ [S.STATE_KEY]: S.serializeState(someWork()) });
  const link = S.emptyState();
  link.counts = { tp: "1", fp: "2", fn: "3", tn: "4" };
  const start = S.decideStart({ hash: `#${S.linkHash(link)}`, storage: store, sampleIds: IDS });
  assert.equal(start.kind, "link");
  assert.deepEqual(start.state.counts, link.counts);
  assert.deepEqual(S.readSaved(store), someWork(), "saved work is untouched");
  // A damaged link falls back to saved work, with a message to show.
  const broken = S.decideStart({ hash: "#data=abc", storage: store, sampleIds: IDS });
  assert.equal(broken.kind, "restored");
  assert.match(broken.linkError, /damaged/);
  assert.equal(S.decideStart({ hash: "#data=abc", storage: memoryStorage(), sampleIds: IDS }).kind, "example");
});

test("the notes include one for links", () => {
  assert.match(S.NOTE_TEXT.link, /came from a link/);
});
