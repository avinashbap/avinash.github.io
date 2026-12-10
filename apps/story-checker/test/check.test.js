// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { checkText, summaryLine, displayTitle, pieces } = require("../src/check.js");
const { RULES } = require("../src/rules.js");
const { SAMPLES } = require("../src/samples.js");

// A story that passes every check, to change one thing at a time.
const GOOD = [
  "As a returning shopper, I want to move an item to a saved list so that I can buy it another time.",
  "- The saved list shows the item.",
  "- If the item is out of stock, the list says \"Out of stock\".",
].join("\n");

const check = (text) => {
  const result = checkText(text);
  assert.equal(result.stories.length, 1, `expected one story in:\n${text}`);
  return result.stories[0];
};
const ids = (r) => r.findings.map((f) => f.id);
const finding = (r, id) => r.findings.find((f) => f.id === id);
const investOf = (r) => Object.fromEntries(r.invest.map((q) => [q.letter, q.ok]));
const marked = (r) => r.marks.narrative.map((m) => [r.story.narrative.text.slice(m.start, m.end), m.kind]);

test("a clean story is ready for refinement", () => {
  const r = check(GOOD);
  assert.equal(r.verdict.key, "ready");
  assert.equal(r.verdict.label, "Ready for refinement");
  assert.deepEqual(r.counts, { problem: 0, look: 0, good: 3 });
  assert.deepEqual(ids(r), ["shape-ok", "unhappy-ok", "criteria-ok"]);
  assert.ok(r.invest.every((q) => q.ok));
});

test("every sample gets the verdicts it was written for", () => {
  const verdicts = Object.fromEntries(SAMPLES.map((s) => [s.id, checkText(s.text).stories.map((r) => r.verdict.key)]));
  assert.deepEqual(verdicts, {
    "online-shop": ["work", "ready", "rework"],
    "library-loan": ["rework"],
    "leave-request": ["rework"],
    "supplier-invoices": ["ready", "ready", "rework"],
    "customer-returns": ["work", "work", "work", "rework"],
  });
});

test("the online shop sample shows each kind of finding it was written for", () => {
  const [vague, good, big] = checkText(SAMPLES[0].text).stories;
  assert.deepEqual(ids(vague), ["vague-speed", "vague-ease", "vague-amount", "vague-judgement", "no-unhappy", "shape-ok"]);
  assert.deepEqual(finding(vague, "vague-speed").where, ["the story", "criterion 3"]);
  assert.equal(finding(vague, "vague-speed").title, 'Vague about speed: "quickly" and "fast"');
  assert.deepEqual(marked(vague), [["quickly", "vague"], ["easy", "vague"]]);
  assert.deepEqual(ids(good), ["shape-ok", "unhappy-ok", "criteria-ok"]);
  assert.deepEqual(ids(big), ["vague-open", "generic-role", "dependency", "two-goals", "unhappy-ok"]);
  assert.deepEqual(marked(big), [["and", "split"]]);
  assert.deepEqual(investOf(big), { I: false, N: true, V: false, E: false, S: false, T: false });
  assert.match(finding(big, "dependency").reason, /"depends on the courier tracking integration"/);
});

test("the other samples show Given/When/Then and missing criteria", () => {
  const library = checkText(SAMPLES[1].text).stories[0];
  assert.deepEqual(ids(library), ["gwt-no-then", "shape-ok", "unhappy-ok"]);
  assert.equal(finding(library, "gwt-no-then").title, 'No "Then" in criterion 3');
  assert.equal(finding(library, "unhappy-ok").reason, "Criterion 2 covers a case where something goes wrong.");
  const leave = checkText(SAMPLES[2].text).stories[0];
  assert.deepEqual(ids(leave), ["no-criteria", "shape-ok"]);
  assert.deepEqual(investOf(leave), { I: true, N: true, V: true, E: false, S: true, T: false });
});

test("story shape: missing role, goal and reason", () => {
  const noRole = check("I want to export my orders so that I can do my taxes.\n- The file has one row per order.\n- An empty history gives an empty file.");
  assert.equal(finding(noRole, "no-role").severity, "problem");
  assert.equal(noRole.verdict.key, "rework");
  const noGoal = check("As a returning shopper, so that I can do my taxes.\n- The file has one row per order.\n- An empty history gives an empty file.");
  assert.ok(ids(noGoal).includes("no-goal"));
  assert.equal(investOf(noGoal).E, false);
  const noWhy = check("As a returning shopper, I want to export my orders.\n- The file has one row per order.\n- An empty history gives an empty file.");
  assert.equal(finding(noWhy, "no-benefit").severity, "look");
  assert.equal(noWhy.verdict.key, "work");
  assert.equal(investOf(noWhy).V, false);
});

test("generic roles are flagged with a sharper example", () => {
  for (const role of ["user", "a user", "Customer", "the admin", "end user", "system"]) {
    const r = check(GOOD.replace("returning shopper", role));
    const f = finding(r, "generic-role");
    assert.ok(f, role);
    assert.match(f.suggestion, /for example "/);
  }
  for (const role of ["returning shopper", "registered user with a saved card", "store manager", "constructor"]) {
    assert.ok(!finding(check(GOOD.replace("returning shopper", role)), "generic-role"), role);
  }
});

test("a 'so that' that repeats the goal is flagged", () => {
  const r = check(GOOD.replace("so that I can buy it another time", "so that I can move items to a saved list"));
  assert.ok(finding(r, "benefit-repeats-goal"));
  assert.ok(finding(check(GOOD.replace("so that I can buy it another time", "so that I can do it")), "benefit-repeats-goal"));
  assert.equal(finding(check(GOOD), "benefit-repeats-goal"), undefined);
});

test("vague words are found as whole words, in any case and spacing", () => {
  const r = check(GOOD.replace("- The saved list shows the item.", "- The list loads FAST for Some items, as   needed, and/or TBD."));
  assert.deepEqual(ids(r).slice(0, 5), ["vague-open", "vague-speed", "vague-amount", "vague-judgement", "vague-andor"]);
  assert.equal(r.verdict.key, "rework");
  assert.equal(finding(r, "vague-judgement").title, 'Leaves the rule open: "as needed"');
  const line = r.story.criteria[0].lines[0].text;
  assert.deepEqual(r.marks.criteria[0][0].map((m) => line.slice(m.start, m.end)), ["FAST", "Some", "as   needed", "and/or", "TBD"]);
  assert.equal(investOf(r).T, false);
  assert.equal(investOf(r).E, false);
});

test("vague words inside other words, or in harmless phrases, are left alone", () => {
  const r = check(GOOD.replace("- The saved list shows the item.", "- Someone handsome sees how many items, the most recent first, and contacts customer support about the handling fee."));
  assert.deepEqual(ids(r).filter((id) => id.startsWith("vague")), []);
  assert.ok(finding(check(GOOD.replace("shows the item", "can’t be simply removed")), "vague-ease"));
});

test("every word in every vague list is matched", () => {
  for (const group of RULES.VAGUE) {
    for (const word of group.words) {
      const r = check(GOOD.replace("- The saved list shows the item.", `- The saved list shows ${word} items.`));
      assert.ok(finding(r, `vague-${group.id}`), `${group.id}: "${word}"`);
    }
  }
});

test("design words in the goal are flagged, but not in the criteria", () => {
  const r = check(GOOD.replace("move an item to a saved list", "click a Save button on the basket page"));
  assert.equal(finding(r, "design-in-goal").title, 'Describes a design: "click", "button" and "page"');
  assert.deepEqual(marked(r).map(([, kind]) => kind), ["design", "design", "design"]);
  assert.equal(investOf(r).N, false);
  assert.equal(finding(check(GOOD.replace("shows the item", "page shows a button")), "design-in-goal"), undefined);
  for (const word of RULES.DESIGN_WORDS) {
    assert.ok(finding(check(GOOD.replace("move an item to a saved list", `use the ${word}`)), "design-in-goal"), word);
  }
});

test("two goals joined by 'and' or 'or' are flagged, other uses of 'and' aren't", () => {
  for (const goal of ["track my order and change the address", "view or cancel my order", "save items, and also share them", "save items. I also want to print the list"]) {
    const r = check(GOOD.replace("move an item to a saved list", goal));
    assert.ok(finding(r, "two-goals"), goal);
    assert.equal(investOf(r).S, false, goal);
    assert.ok(marked(r).some(([, kind]) => kind === "split"), goal);
  }
  for (const goal of ["pay by card or gift card", "update my name and address", "see sizes and colors"]) {
    assert.equal(finding(check(GOOD.replace("move an item to a saved list", goal)), "two-goals"), undefined, goal);
  }
});

test("too many criteria and long story sentences are flagged", () => {
  const criteria = (n) => Array.from({ length: n }, (_, i) => `- Rule ${i + 1} shows a message if the item is missing.`).join("\n");
  const story = GOOD.split("\n")[0];
  assert.equal(finding(check(`${story}\n${criteria(8)}`), "many-criteria"), undefined);
  const nine = check(`${story}\n${criteria(9)}`);
  assert.equal(finding(nine, "many-criteria").title, "9 acceptance criteria");
  assert.ok(!ids(nine).includes("criteria-ok"));
  const long = check(GOOD.replace("another time", `another time ${"without any extra steps ".repeat(10)}`));
  assert.ok(finding(long, "long-story"));
  assert.equal(investOf(long).S, false);
});

test("dependencies are found in the story, criteria and notes", () => {
  const phrases = [
    "This depends on the payment story.",
    "Blocked by the address lookup.",
    "Start once the payment story is done.",
    "Build after the checkout redesign story.",
    "We are waiting on the courier team.",
    "The login feature is a prerequisite.",
  ];
  for (const p of phrases) {
    const r = check(`${GOOD}\n- ${p}`);
    assert.ok(finding(r, "dependency"), p);
    assert.equal(investOf(r).I, false, p);
  }
  assert.ok(finding(check(`${GOOD}\nDependencies: the payment API`), "dependency"));
  assert.equal(finding(check(`${GOOD}\nDependencies: none`), "dependency"), undefined);
  assert.equal(finding(check(`${GOOD}\n- Once the payment is complete, the order shows Paid.`), "dependency"), undefined);
});

test("acceptance criteria: none, incomplete scenarios and no visible result", () => {
  const none = check(GOOD.split("\n")[0]);
  assert.equal(finding(none, "no-criteria").severity, "problem");
  assert.ok(!ids(none).includes("no-unhappy"));

  const noThen = check(`${GOOD.split("\n")[0]}\nGiven the item is in my basket\nWhen I choose Save\n\nGiven the item is out of stock\nWhen I choose Save\nThen I see an error`);
  assert.equal(finding(noThen, "gwt-no-then").title, 'No "Then" in criterion 1');
  assert.deepEqual(finding(noThen, "gwt-no-then").where, ["criterion 1"]);

  const vagueResult = check(GOOD.replace("- The saved list shows the item.", "- Good performance on mobile.\n- Follow the style guide."));
  assert.equal(finding(vagueResult, "no-result").title, "No result to check in criteria 1 and 2");
  assert.equal(investOf(vagueResult).T, false);

  // "needs approval" is a state someone can check.
  const approval = check(`${GOOD}\nGiven the order is over 500\nWhen I place it\nThen the order needs approval`);
  assert.equal(finding(approval, "no-result"), undefined);
});

test("the unhappy path is found in criteria or in a heading", () => {
  const happy = check(GOOD.replace(/\n- If the item.*$/, ""));
  assert.equal(finding(happy, "no-unhappy").severity, "look");
  assert.equal(happy.verdict.key, "work");
  const heading = check(`${GOOD.replace(/\n- If the item.*$/, "")}\nError cases:\n- A message explains what to fix.`);
  assert.equal(finding(heading, "no-unhappy"), undefined);
  assert.equal(finding(heading, "unhappy-ok").reason, 'The criteria have a section called "Error cases".');
});

test("findings are ordered problems first and counted", () => {
  const r = check("As a user, I want to click the button and export my orders fast.\nGiven I am signed in\nWhen I choose Export");
  const order = { problem: 0, look: 1, good: 2 };
  const severities = r.findings.map((f) => order[f.severity]);
  assert.deepEqual(severities, [...severities].sort());
  assert.equal(r.counts.problem, r.findings.filter((f) => f.severity === "problem").length);
  assert.equal(r.verdict.key, "rework");
  for (const f of r.findings) {
    assert.ok(f.title && f.reason, f.id);
    assert.ok(f.severity === "good" || f.suggestion, `${f.id} has a suggestion`);
  }
});

test("marks point at the right words and never overlap", () => {
  for (const sample of SAMPLES) {
    for (const r of checkText(sample.text).stories) {
      const lists = [[r.story.narrative.text, r.marks.narrative]];
      r.story.criteria.forEach((c, i) => c.lines.forEach((l, j) => lists.push([l.text, r.marks.criteria[i][j]])));
      r.story.notes.forEach((n, i) => lists.push([n.text, r.marks.notes[i]]));
      for (const [text, marks] of lists) {
        for (let k = 1; k < marks.length; k++) assert.ok(marks[k].start >= marks[k - 1].end, "no overlap");
        for (const m of marks) assert.ok(m.end > m.start && m.end <= text.length && m.label);
        assert.equal(pieces(text, marks).map((p) => p.text).join(""), text);
      }
    }
  }
});

test("pieces splits text around marks", () => {
  const marks = [{ start: 4, end: 8, kind: "vague", label: "x" }, { start: 0, end: 3, kind: "design", label: "y" }];
  assert.deepEqual(pieces("one fast run", marks).map((p) => [p.text, p.mark && p.mark.kind]), [["one", "design"], [" ", null], ["fast", "vague"], [" run", null]]);
  assert.deepEqual(pieces("plain", []), [{ text: "plain", mark: null }]);
  assert.deepEqual(pieces("", []), []);
});

test("the summary line reads naturally", () => {
  assert.equal(summaryLine(checkText(SAMPLES[0].text).summary),
    "3 stories checked: 1 ready for refinement, 1 needs a little work and 1 needs rework. 1 problem and 8 things worth a look in total.");
  assert.equal(summaryLine(checkText(GOOD).summary), "1 story checked: ready for refinement. Nothing flagged.");
  assert.equal(summaryLine(checkText(SAMPLES[2].text).summary), "1 story checked: needs rework. 1 problem.");
  assert.equal(summaryLine({ stories: 2, ready: 0, work: 2, rework: 0, problems: 0, looks: 3 }), "2 stories checked: 2 need a little work. 3 things worth a look in total.");
  assert.equal(summaryLine(checkText("").summary), "");
});

test("display titles fall back to the goal", () => {
  const [first] = checkText(SAMPLES[0].text).stories;
  assert.equal(displayTitle(first.story), "Quick reorder");
  assert.equal(displayTitle(check(GOOD).story), "Move an item to a saved list");
  const long = check(`As a shopper, I want ${"to compare many things ".repeat(6)}so that I choose.`);
  assert.ok(displayTitle(long.story).length <= 70);
  assert.match(displayTitle(long.story), /…$/);
  assert.equal(displayTitle(check("- only a bullet").story), "Story 1");
});

test("odd input is checked without errors", () => {
  for (const input of ["- just a bullet", "Given only a step", "???", "As a", "so that", 42, null, "Notes: depends on"]) {
    const result = checkText(input);
    for (const r of result.stories) assert.ok(["ready", "work", "rework"].includes(r.verdict.key));
  }
});

test("many stories are checked quickly", () => {
  const text = Array.from({ length: 300 }, () => SAMPLES[0].text).join("\n---\n");
  const start = Date.now();
  const result = checkText(text);
  assert.equal(result.stories.length, 900);
  assert.ok(Date.now() - start < 5000, "under five seconds");
});

test("the rules are well formed", () => {
  const groupIds = RULES.VAGUE.map((g) => g.id);
  assert.equal(new Set(groupIds).size, groupIds.length, "group ids are unique");
  for (const g of RULES.VAGUE) {
    assert.ok(g.id && g.title && g.why && g.suggest && g.words.length, g.id);
    assert.ok(!g.severity || ["problem", "look"].includes(g.severity), g.id);
    assert.equal(new Set(g.words).size, g.words.length, `${g.id} has no repeated words`);
  }
  for (const key of Object.keys(RULES.GENERIC_ROLES)) assert.equal(key, key.toLowerCase());
  for (const d of RULES.DEPENDENCIES) assert.ok(d.pattern instanceof RegExp && d.label);
  assert.ok(RULES.LIMITS.maxCriteria > 0 && RULES.LIMITS.maxStoryWords > 0);
});

test("checking makes no network requests", () => {
  const original = global.fetch;
  global.fetch = () => { throw new Error("network used"); };
  try {
    for (const s of SAMPLES) checkText(s.text);
  } finally {
    global.fetch = original;
  }
});

test("placeLines finds the lines behind each place a finding names", () => {
  const { placeLines, textRange } = require("../src/check.js");
  const text = "Title\nAs a shopper, I want X so that Y.\n\nAcceptance criteria:\n- One\n- Two\nNotes:\nhello";
  const r = checkText(text).stories[0];
  const pick = (place) => {
    const range = textRange(text, placeLines(r.story, place));
    return range && text.slice(range.start, range.end);
  };
  assert.equal(pick("the story"), "As a shopper, I want X so that Y.");
  assert.equal(pick("criterion 1"), "- One");
  assert.equal(pick("criterion 2"), "- Two");
  assert.equal(pick("the criteria"), "- One\n- Two");
  assert.equal(pick("the notes"), "hello");
  assert.equal(placeLines(r.story, "criterion 9"), null);
  assert.equal(placeLines(r.story, "somewhere"), null);
  assert.equal(placeLines({}, "the story"), null);
  // Every place a real finding names can be found.
  for (const s of require("../src/samples.js").SAMPLES) {
    for (const res of checkText(s.text).stories) {
      for (const f of res.findings) for (const place of f.where) assert.ok(placeLines(res.story, place), `${s.id}: ${place}`);
    }
  }
});

test("textRange turns line numbers into offsets in the text", () => {
  const { textRange } = require("../src/check.js");
  const text = "one\ntwo\nthree";
  assert.deepEqual(textRange(text, { first: 1, last: 1 }), { start: 0, end: 3 });
  assert.deepEqual(textRange(text, { first: 2, last: 3 }), { start: 4, end: 13 });
  assert.deepEqual(textRange(text, { first: 3, last: 99 }), { start: 8, end: 13 });
  assert.equal(textRange(text, { first: 4, last: 4 }), null);
  assert.equal(textRange(text, null), null);
  assert.deepEqual(textRange("a\r\nb", { first: 1, last: 1 }), { start: 0, end: 1 });
});

test("a story with no story sentence still has somewhere to go", () => {
  const { placeLines } = require("../src/check.js");
  const r = checkText("- just a bullet").stories[0];
  assert.deepEqual(placeLines(r.story, "the story"), { first: 1, last: 1 });
});
