// Run with: node --test
// Weighted scoring with the person's own criteria, the scales values are
// chosen from, Compare methods and #method= links.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../src/prioritize.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.prioritization.v1";
const sample = (id) => P.normalize(SAMPLES.find((s) => s.id === id).board);
const stored = (b) => ({ version: 1, board: P.normalize(b) });

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

const CRIT = [
  { id: "gain", name: "Gain", weight: "3", better: "higher" },
  { id: "cost", name: "Cost", weight: "1", better: "lower" },
];
const weighted = (items, criteria) => P.normalize({ name: "", method: "weighted", criteria: criteria || CRIT, items });

// --- Saved work from before weighted scoring

test("a backlog saved before weighted scoring loads with the default criteria and no scores", () => {
  const old = JSON.stringify({ version: 1, board: { name: "Old", method: "wsjf", items: [{ name: "a", value: "3", time: "2", risk: "1", size: "2", moscow: "must" }] } });
  const b = P.parseWork(old);
  assert.equal(b.method, "wsjf");
  assert.deepEqual(b.criteria, P.DEFAULT_CRITERIA);
  assert.deepEqual(b.items[0].scores, {});
  assert.equal(P.rank(b).rows[0].score, 3);
  // Switched to weighted scoring, it asks for the scores instead of failing.
  const w = P.rank({ ...b, method: "weighted" });
  assert.equal(w.rows[0].score, null);
  assert.deepEqual(w.rows[0].problems.map((p) => p.field), ["w-value", "w-urgency", "w-effort", "w-risk"]);
  assert.ok(P.pack({ version: 1, board: JSON.parse(old).board }));
});

test("the default criteria: Value, Urgency, Effort and Risk, the last two lower is better, weights adding to 100", () => {
  const b = P.blankBoard();
  assert.deepEqual(b.criteria.map((c) => [c.name, c.better]), [["Value", "higher"], ["Urgency", "higher"], ["Effort", "lower"], ["Risk", "lower"]]);
  const w = P.criteriaWeights(b.criteria);
  assert.equal(w.total, 100);
  assert.deepEqual(w.criteria.map((c) => P.pct(c.share)), ["40%", "25%", "20%", "15%"]);
  // Changing a blank board's criteria doesn't change the defaults.
  b.criteria[0].name = "Changed";
  assert.equal(P.blankBoard().criteria[0].name, "Value");
});

// --- Scoring

test("weighted total is the sum of weight × score, with lower-is-better scores turned round", () => {
  const b = weighted([
    { name: "A", scores: { gain: "5", cost: "1" } }, // 3×5 + 1×5 = 20
    { name: "B", scores: { gain: "4", cost: "5" } }, // 3×4 + 1×1 = 13
    { name: "C", scores: { gain: "2", cost: "2" } }, // 3×2 + 1×4 = 10
  ]);
  const r = P.rank(b);
  assert.deepEqual(r.rows.map((x) => [x.label, x.score, x.rank]), [["A", 20, 1], ["B", 13, 2], ["C", 10, 3]]);
  assert.equal(r.rows[0].explain, "Gain 5 × 3 + Cost 1 (counts as 5) × 1 = 20");
});

test("a missing or out-of-range score is flagged on its criterion; a half score is a warning", () => {
  const b = weighted([
    { name: "gap", scores: { gain: "4" } },
    { name: "big", scores: { gain: "6", cost: "x" } },
    { name: "half", scores: { gain: "2.5", cost: "3" } },
  ]);
  const r = P.rank(b);
  const by = (label) => r.rows.find((x) => x.label === label);
  assert.deepEqual(by("gap").problems.map((p) => [p.field, p.kind]), [["w-cost", "missing"]]);
  assert.deepEqual(by("big").problems.map((p) => [p.field, p.kind]), [["w-gain", "invalid"], ["w-cost", "invalid"]]);
  assert.match(by("big").problems[0].text, /isn't from 1 to 5/);
  assert.equal(by("half").score, 3 * 2.5 + 3);
  assert.equal(by("half").warnings[0].field, "w-gain");
});

test("weights that can't be used stop the ranking, and the flag goes to the weight", () => {
  for (const [weight, pattern] of [["", /missing/], ["lots", /isn't a number/], ["-2", /below 0/]]) {
    const b = weighted([{ name: "A", scores: { gain: "5", cost: "1" } }], [{ ...CRIT[0], weight }, CRIT[1]]);
    const row = P.rank(b).rows[0];
    assert.equal(row.score, null, weight);
    assert.match(row.problems[0].text, pattern);
    assert.equal(row.problems[0].go, "crit-gain-weight");
  }
  const zero = weighted([{ name: "A", scores: { gain: "5", cost: "1" } }], [{ ...CRIT[0], weight: "0" }, { ...CRIT[1], weight: "0" }]);
  assert.match(P.rank(zero).rows[0].problems[0].text, /Every weight is 0/);
  // A weight of 0 on one criterion is fine: it just doesn't count.
  const one = weighted([{ name: "A", scores: { gain: "5", cost: "1" } }], [CRIT[0], { ...CRIT[1], weight: "0" }]);
  assert.equal(P.rank(one).rows[0].score, 15);
  assert.equal(P.criteriaWeights(one.criteria).criteria[1].share, 0);
});

test("equal weighted totals share a rank", () => {
  const r = P.rank(weighted([{ name: "a", scores: { gain: "3", cost: "3" } }, { name: "b", scores: { gain: "3", cost: "3" } }]));
  assert.deepEqual(r.rows.map((x) => x.rank), [1, 1]);
  assert.deepEqual(r.rows[0].tiedWith, ["b"]);
});

// --- Editing criteria

test("criteria can be added, renamed, reweighed, turned round and removed", () => {
  let b = weighted([{ name: "A", scores: { gain: "5", cost: "2" } }]);
  b = P.addCriterion(b);
  assert.equal(b.criteria.length, 3);
  const added = b.criteria[2];
  assert.match(added.id, /^c\d+$/);
  assert.deepEqual([added.name, added.weight, added.better], ["", "10", "higher"]);
  assert.equal(P.criterionLabel(added, 2), "Criterion 3");
  b = P.setCriterion(b, added.id, "name", "  Reach   ");
  b = P.setCriterion(b, added.id, "weight", "2");
  b = P.setCriterion(b, added.id, "better", "lower");
  assert.deepEqual(b.criteria[2], { id: added.id, name: "Reach", weight: "2", better: "lower" });
  b = P.setField(b, 0, `w-${added.id}`, "4");
  assert.equal(b.items[0].scores[added.id], "4");
  b = P.removeCriterion(b, "cost");
  assert.deepEqual(b.criteria.map((c) => c.id), ["gain", added.id]);
  assert.equal(b.items[0].scores.cost, undefined);
  // The last criterion stays.
  b = P.removeCriterion(P.removeCriterion(b, "gain"), added.id);
  assert.equal(b.criteria.length, 1);
});

test("there are at most 8 criteria, with unique ids", () => {
  let b = weighted([]);
  for (let i = 0; i < 12; i++) b = P.addCriterion(b);
  assert.equal(b.criteria.length, P.MAX_CRITERIA);
  assert.equal(new Set(b.criteria.map((c) => c.id)).size, P.MAX_CRITERIA);
  const odd = P.normalizeCriteria([{ id: "a" }, { id: "a" }, { id: "Bad id!" }, "junk", { id: "c2", better: "sideways" }]);
  assert.equal(new Set(odd.map((c) => c.id)).size, odd.length);
  assert.ok(odd.every((c) => /^[a-z][a-z0-9]*$/.test(c.id)));
  assert.equal(odd[4].better, "higher");
});

test("scores for criteria the board doesn't have are dropped; setField ignores unknown criteria", () => {
  const b = weighted([{ name: "A", scores: { gain: "5", ghost: "3", "Bad id": "2" } }]);
  assert.deepEqual(b.items[0].scores, { gain: "5" });
  assert.deepEqual(P.setField(b, 0, "w-ghost", "4"), b);
  assert.deepEqual(P.setField(b, 0, "w-gain", "").items[0].scores, {});
  assert.equal(P.isUsed(P.normalizeItem({ scores: { gain: "2" } })), true);
});

// --- Scales

test("scaleFor: the fixed scales per method; free text elsewhere", () => {
  assert.deepEqual(P.scaleFor("impact", "rice").map((o) => o.value), ["3", "2", "1", "0.5", "0.25"]);
  assert.deepEqual(P.scaleFor("confidence", "rice").map((o) => o.value), ["100%", "80%", "50%"]);
  for (const f of ["value", "time", "risk", "size"]) assert.deepEqual(P.scaleFor(f, "wsjf").map((o) => o.value), ["1", "2", "3", "5", "8", "13", "20"]);
  assert.equal(P.scaleFor("value", "value-effort").length, 10);
  assert.deepEqual(P.scaleFor("w-gain", "weighted").map((o) => o.value), ["1", "2", "3", "4", "5"]);
  for (const [f, m] of [["reach", "rice"], ["effort", "rice"], ["effort", "value-effort"], ["effort", "moscow"], ["value", "weighted"]]) assert.equal(P.scaleFor(f, m), null, `${f} ${m}`);
});

test("scaleChoice selects the option a saved value means, and keeps the rest as their own choice", () => {
  const ch = (f, m, raw, scale) => P.scaleChoice(P.scaleFor(f, m), raw, f, scale);
  assert.deepEqual(ch("impact", "rice", "2"), { value: "2", custom: null });
  assert.deepEqual(ch("impact", "rice", " .5 "), { value: "0.5", custom: null });
  assert.deepEqual(ch("impact", "rice", "1.5"), { value: "1.5", custom: "1.5" });
  assert.deepEqual(ch("impact", "rice", ""), { value: "", custom: null });
  assert.deepEqual(ch("confidence", "rice", "80%"), { value: "80%", custom: null });
  assert.deepEqual(ch("confidence", "rice", "80", "percent"), { value: "80%", custom: null });
  assert.deepEqual(ch("confidence", "rice", "0.8", "share"), { value: "80%", custom: null });
  assert.deepEqual(ch("confidence", "rice", "1", "share"), { value: "100%", custom: null });
  assert.deepEqual(ch("confidence", "rice", "1", "percent"), { value: "1", custom: "1" });
  assert.deepEqual(ch("confidence", "rice", "70%"), { value: "70%", custom: "70%" });
  assert.deepEqual(ch("size", "wsjf", "13"), { value: "13", custom: null });
  assert.deepEqual(ch("size", "wsjf", "4"), { value: "4", custom: "4" });
  assert.deepEqual(ch("value", "value-effort", "13"), { value: "13", custom: "13" });
  assert.deepEqual(ch("w-gain", "weighted", "4.0"), { value: "4", custom: null });
  assert.deepEqual(ch("w-gain", "weighted", "high"), { value: "high", custom: "high" });
});

test("every sample's off-scale values stay as they are", () => {
  for (const s of SAMPLES) {
    const b = P.normalize(s.board);
    const scale = P.confidenceScale(b.items.filter(P.isUsed));
    for (const m of P.METHOD_IDS) {
      for (const f of P.methodFields({ ...b, method: m })) {
        const options = P.scaleFor(f, m);
        if (!options) continue;
        for (const item of b.items) {
          const raw = /^w-/.test(f) ? item.scores[f.slice(2)] || "" : item[f];
          const c = P.scaleChoice(options, raw, f, scale);
          if (c.custom !== null) assert.equal(c.custom, raw.trim(), `${s.id} ${m} ${f}`);
          else if (raw) assert.ok(options.some((o) => o.value === c.value), `${s.id} ${m} ${f} ${raw}`);
        }
      }
    }
  }
});

// --- Exports and import

test("the CSV and Markdown carry the criteria, their weights and every score", () => {
  const b = sample("customer-portal-ideas");
  const csv = P.toCSV(b);
  assert.equal(csv.split("\r\n")[0], 'Rank,Item,Notes,Customer value (weight 35),Revenue (weight 25),"Cost (weight 25, lower is better)","Delivery risk (weight 15, lower is better)",Score,Checks');
  assert.match(csv, /\r\n1,Reorder from past orders,,4,4,2,1,415,/);
  const md = P.toMarkdown(b);
  assert.match(md, /Method: Weighted scoring\./);
  assert.match(md, /Criteria and their share of the weight: Customer value 35%, Revenue 25%, Cost 25% \(lower is better\), Delivery risk 15% \(lower is better\)\. Scores are 1 to 5\./);
  assert.match(md, /\| Delivery risk \(weight 15, lower is better\) \| Score \|/);
  assert.match(P.toHTML(b), /<p>Criteria and their share of the weight:/);
  assert.match(P.pack(stored(b)).markdown, /Customer value 35%/);
});

test("this tool's weighted CSV reads back with the same criteria, scores and ranking, under any method", () => {
  const b = sample("customer-portal-ideas");
  for (const method of P.METHOD_IDS) {
    const out = P.importItems(P.toCSV(b), method, P.defaultCriteria());
    assert.deepEqual(out.criteria.map(({ name, weight, better }) => ({ name, weight, better })), b.criteria.map(({ name, weight, better }) => ({ name, weight, better })));
    const back = P.normalize({ method: "weighted", criteria: P.importedCriteria(P.defaultCriteria(), out.criteria, false), items: out.items });
    assert.deepEqual(P.rank(back).rows.map((r) => [r.label, r.score]), P.rank(b).rows.map((r) => [r.label, r.score]), method);
    assert.doesNotMatch(out.notes.join(" "), /wasn't recognised/);
    assert.match(out.notes.join(" "), /4 weighted scoring criteria came with the rows/);
  }
});

test("criteria with the current criteria's names keep their ids; new ones get new ids", () => {
  const csv = "Item,Value (weight 50),\"Price (weight 10, lower is better)\"\nA,4,2\n";
  const out = P.importItems(csv, "weighted", P.defaultCriteria());
  assert.deepEqual(out.criteria.map((c) => [c.id, c.name, c.weight, c.better]), [["value", "Value", "50", "higher"], ["c5", "Price", "10", "lower"]]);
  assert.deepEqual(out.items[0].scores, { value: "4", c5: "2" });
  // Replace takes the file's criteria; Add keeps the current ones and adds the new.
  assert.deepEqual(P.importedCriteria(P.defaultCriteria(), out.criteria, false).map((c) => c.id), ["value", "c5"]);
  const added = P.importedCriteria(P.defaultCriteria(), out.criteria, true);
  assert.deepEqual(added.map((c) => c.id), ["value", "urgency", "effort", "risk", "c5"]);
  assert.equal(added[0].weight, "40", "Add keeps the current weight");
  assert.deepEqual(P.importedCriteria(CRIT, null, false), P.normalizeCriteria(CRIT));
});

test("a criterion named like a formula round-trips without running", () => {
  const b = weighted([{ name: "A", scores: { gain: "5", cost: "1" } }], [{ id: "gain", name: "=Gain", weight: "3", better: "higher" }, CRIT[1]]);
  const csv = P.toCSV(b);
  assert.match(csv, /,'=Gain \(weight 3\),/);
  const out = P.importItems(csv, "weighted", P.defaultCriteria());
  assert.equal(out.criteria[0].name, "=Gain");
});

test("rows without a header under weighted scoring are read as the item, then the criteria in order", () => {
  const out = P.importItems("Faster search\t4\t2\nPDF export\t3\t5", "weighted", CRIT);
  assert.deepEqual(out.items.map((i) => [i.name, i.scores]), [["Faster search", { gain: "4", cost: "2" }], ["PDF export", { gain: "3", cost: "5" }]]);
  assert.match(out.notes.join(" "), /read as Item, then Gain and Cost/);
  assert.equal(out.criteria, null);
});

test("other tools' rows bring no criteria and leave the saved ones alone", () => {
  const saved = weighted([{ name: "Mine", scores: { gain: "3", cost: "3" } }]);
  const got = P.mergeHandoff(saved, { format: "csv", text: "Item,Notes\r\nNew one,From notes\r\n" });
  assert.deepEqual(got.board.criteria, saved.criteria);
  assert.deepEqual(got.board.items.map((i) => [i.name, i.scores]), [["Mine", { gain: "3", cost: "3" }], ["New one", {}]]);
});

test("a weighted backlog goes on to the roadmap and the sprint planner in rank order", () => {
  const b = sample("customer-portal-ideas");
  const road = P.handoffTo(b, "roadmap");
  assert.equal(road.count, 7);
  assert.match(road.payload.text, /^Item,Column,Theme,Outcome\r\nReorder from past orders,Now/);
  assert.match(road.payload.text, /Saved delivery addresses,Later/);
  const sprint = P.handoffTo(b, "sprint-capacity");
  assert.match(sprint.payload.text, /^Story,Points\r\nReorder from past orders,3\r\n/);
});

test("a share link or project file keeps the criteria and scores", () => {
  const b = sample("customer-portal-ideas");
  const back = P.workFrom(JSON.parse(JSON.stringify(stored(b))));
  assert.deepEqual(back, b);
  assert.equal(P.workInfo(b).summary, "7 items, 6 ranked with Weighted scoring");
});

test("comments can be about a criterion while weighted scoring is on", () => {
  const b = sample("customer-portal-ideas");
  const items = P.commentItems(b);
  assert.deepEqual(items.filter((x) => x.criterion).map((x) => [x.id, x.label]), [
    ["criterion:custvalue", "Criterion: Customer value"],
    ["criterion:revenue", "Criterion: Revenue"],
    ["criterion:cost", "Criterion: Cost"],
    ["criterion:delivery", "Criterion: Delivery risk"],
  ]);
  assert.equal(P.commentItems({ ...b, method: "rice" }).some((x) => x.criterion), false);
});

// --- Compare methods

test("compare ranks the items under every method with enough values, the board's own first", () => {
  const b = sample("website-features");
  const cmp = P.compareMethods(b);
  assert.deepEqual(cmp.methods.map((m) => m.id), ["rice", "wsjf", "moscow", "value-effort", "weighted"]);
  assert.deepEqual(cmp.skipped, []);
  for (const m of cmp.methods) {
    const ranked = P.rank({ ...b, method: m.id });
    for (const r of ranked.rows) assert.equal(cmp.rows.find((x) => x.index === r.index).ranks[m.id], r.rank, `${m.id} ${r.label}`);
  }
  // In the order of the board's own method, unranked last.
  assert.deepEqual(cmp.rows.slice(0, 2).map((r) => r.ranks.rice), [1, 1]);
  assert.equal(cmp.rows[cmp.rows.length - 1].ranks.rice, null);
  assert.equal(cmp.agree, false);
  assert.ok(cmp.maxSpread >= 2);
  const movers = cmp.rows.filter((r) => r.moves);
  assert.ok(movers.length >= 1);
  assert.ok(movers.every((r) => r.spread === cmp.maxSpread));
  const text = P.compareSummary(cmp).join(" ");
  assert.match(text, /The methods don't agree on what comes first: RICE puts /);
  assert.match(text, new RegExp(`move(s)? most, ${cmp.maxSpread} places between methods`));
});

test("compare leaves out methods with fewer than two ranked items, and says when methods agree", () => {
  const b = P.normalize({
    method: "rice",
    items: [
      { name: "Top", reach: "100", impact: "3", confidence: "100%", effort: "1", value: "9", time: "8", risk: "8", size: "1" },
      { name: "Low", reach: "10", impact: "1", confidence: "50%", effort: "5", value: "2", time: "1", risk: "1", size: "8" },
    ],
  });
  const cmp = P.compareMethods(b);
  assert.deepEqual(cmp.methods.map((m) => m.id), ["rice", "wsjf", "value-effort"]);
  assert.deepEqual(cmp.skipped.map((m) => [m.id, m.scored]), [["moscow", 0], ["weighted", 0]]);
  assert.equal(cmp.agree, true);
  assert.equal(cmp.maxSpread, 0);
  assert.deepEqual(P.compareSummary(cmp), ["Every method puts Top first.", "No item moves more than one place between methods, so the methods mostly agree."]);
  // The board's method not comparable: rows go by their average rank.
  const other = P.compareMethods({ ...b, method: "moscow" });
  assert.deepEqual(other.rows.map((r) => r.label), ["Top", "Low"]);
});

test("compare with nothing to compare says what's needed", () => {
  const cmp = P.compareMethods(P.blankBoard());
  assert.deepEqual(cmp.methods, []);
  assert.deepEqual(cmp.rows, []);
  assert.match(P.compareSummary(cmp)[0], /at least two methods/);
});

// --- #method= links

test("linkedMethod reads #method=<id> for every method, and nothing else", () => {
  for (const id of P.METHOD_IDS) assert.equal(P.linkedMethod(`#method=${id}`), id);
  for (const bad of ["", "#method=", "#method=ice", "#method=rice&x", "#sample=rice", "method=rice", null]) assert.equal(P.linkedMethod(bad), null, String(bad));
});

test("a #method= link on a first visit opens that method's example", () => {
  const first = (m) => P.startingPoint(`#method=${m}`, memoryStorage(), SAMPLES, "website-features");
  assert.deepEqual([first("rice").sampleId, first("rice").from, first("rice").board.method], ["website-features", "example", "rice"]);
  assert.equal(first("wsjf").sampleId, "internal-tool-requests");
  assert.equal(first("moscow").sampleId, "service-desk-requests");
  assert.equal(first("weighted").sampleId, "customer-portal-ideas");
  // No sample is ranked with Value vs Effort: the default one, switched to it.
  assert.deepEqual([first("value-effort").sampleId, first("value-effort").board.method], ["website-features", "value-effort"]);
  for (const m of P.METHOD_IDS) assert.equal(first(m).method, m);
});

test("a #method= link with saved work switches the method and keeps everything", () => {
  const mine = P.normalize({ name: "Mine", method: "rice", items: [{ name: "a", reach: "1", value: "3", scores: { value: "4" } }] });
  const s = memoryStorage({ [KEY]: P.serializeWork(mine) });
  const start = P.startingPoint("#method=weighted", s, SAMPLES, "website-features");
  assert.equal(start.from, "saved");
  assert.equal(start.method, "weighted");
  assert.deepEqual(start.board, { ...mine, method: "weighted" });
  assert.equal(s.data.get(KEY), P.serializeWork(mine), "nothing is saved by reading");
  // Blank or damaged saved work: an empty backlog on that method.
  assert.deepEqual([P.startingPoint("#method=wsjf", memoryStorage({ [KEY]: P.serializeWork(P.blankBoard()) }), SAMPLES, "website-features").board.method], ["wsjf"]);
  const damaged = P.startingPoint("#method=moscow", memoryStorage({ [KEY]: "{oops" }), SAMPLES, "website-features");
  assert.deepEqual([damaged.from, damaged.board.method], ["damaged", "moscow"]);
  // A sample link still wins, and other links don't name a method.
  assert.equal(P.startingPoint("#sample=website-features", s, SAMPLES, "website-features").method, null);
  assert.equal(P.startingPoint("#method=nope", s, SAMPLES, "website-features").board.method, "rice");
});

// --- The page

test("the page offers every method, and the criteria and compare controls", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const radios = [...html.matchAll(/<input type="radio" name="method" value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(radios, P.METHOD_IDS);
  for (const id of ["criteria-box", "criteria", "add-criterion", "criteria-status", "compare-toggle", "compare-box"]) assert.match(html, new RegExp(`id="${id}"`));
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["../shared/workspace.js", "../shared/handoff.js", "src/prioritize.js", "src/samples.js", "src/app.js"]);
});
