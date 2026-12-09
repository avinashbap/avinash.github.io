// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseStories } = require("../src/parse.js");
const { SAMPLES } = require("../src/samples.js");

const one = (text) => {
  const { stories } = parseStories(text);
  assert.equal(stories.length, 1, `expected one story in:\n${text}`);
  return stories[0];
};
const parts = (story) => {
  const n = story.narrative;
  const at = (p) => (p ? n.text.slice(p.start, p.end) : null);
  // Offsets must point at exactly the text they claim to.
  for (const p of [n.role, n.goal, n.benefit]) if (p) assert.equal(at(p), p.text);
  return [at(n.role), at(n.goal), at(n.benefit)];
};

test("empty and missing input give a hint, not an error", () => {
  for (const input of ["", "   \n\n  ", null, undefined, "---\n---"]) {
    const result = parseStories(input);
    assert.deepEqual(result.stories, []);
    assert.match(result.message, /Paste one or more user stories/);
  }
});

test("reads the role, goal and benefit with offsets", () => {
  const s = one("As a returning shopper, I want to save items for later so that I can buy them another time.");
  assert.deepEqual(parts(s), ["returning shopper", "save items for later", "I can buy them another time"]);
  assert.equal(s.title, "");
  assert.equal(s.line, 1);
});

test("reads the story sentence flexibly", () => {
  assert.deepEqual(parts(one("as an admin i need to reset a password so that the owner can sign in again")), ["admin", "reset a password", "the owner can sign in again"]);
  assert.deepEqual(parts(one("As a librarian\nI want to see overdue loans\nSo that I can send reminders")), ["librarian", "see overdue loans", "I can send reminders"]);
  assert.deepEqual(parts(one("AS A SHOPPER, I'D LIKE TO FILTER BY SIZE, SO I CAN FIND SHOES THAT FIT.")), ["SHOPPER", "FILTER BY SIZE", "I CAN FIND SHOES THAT FIT"]);
  assert.deepEqual(parts(one("As a shopper I’d like to compare two items so I can pick one")), ["shopper", "compare two items", "I can pick one"]);
  assert.deepEqual(parts(one("In order to plan my week, as a nurse, I want to see my shifts")), ["nurse", "see my shifts", "plan my week"]);
  assert.deepEqual(parts(one("As the store manager, I should be able to change prices so that sales match the flyer")), ["store manager", "change prices", "sales match the flyer"]);
  assert.deepEqual(parts(one("As a shopper, save items for later so that I can buy them")), ["shopper", "save items for later", "I can buy them"]);
});

test("missing parts come back as null", () => {
  assert.deepEqual(parts(one("I want to export my orders so that I can do my taxes")), [null, "export my orders", "I can do my taxes"]);
  assert.deepEqual(parts(one("As a shopper, I want to export my orders.")), ["shopper", "export my orders", null]);
  assert.deepEqual(parts(one("As a shopper so that I can do my taxes")), ["shopper", null, "I can do my taxes"]);
  assert.deepEqual(parts(one("Export orders to a spreadsheet")), [null, "Export orders to a spreadsheet", null]);
});

test("a goal with 'as a' inside isn't read as a second role", () => {
  assert.deepEqual(parts(one("As a shopper, I want to mark an order as a gift so that the price is hidden")), ["shopper", "mark an order as a gift", "the price is hidden"]);
});

test("stories are split by --- or by a blank line before 'As a'", () => {
  const text = [
    "As a shopper, I want A so that B.",
    "- A works",
    "",
    "As a manager, I want C so that D.",
    "---",
    "I want E so that F.",
    "***",
    "Something with no story shape at all",
  ].join("\n");
  const { stories } = parseStories(text);
  assert.equal(stories.length, 4);
  assert.deepEqual(stories.map((s) => s.number), [1, 2, 3, 4]);
  assert.deepEqual(stories.map((s) => s.line), [1, 4, 6, 8]);
  assert.equal(stories[0].criteria.length, 1);
  assert.equal(stories[1].narrative.role.text, "manager");
  assert.equal(stories[2].narrative.role, null);
});

test("a title line can sit just above 'As a', with or without a blank line", () => {
  const { stories } = parseStories([
    "## Save for later",
    "As a shopper, I want to save items so that I can buy them later.",
    "",
    "Quick reorder",
    "",
    "**As a** returning shopper, I want to reorder so that I save time.",
    "",
    "US-12 Gift wrap: As a shopper, I want gift wrap so that presents arrive ready.",
    "",
    "Story 4: As a shopper, I want a wish list so that I remember things.",
  ].join("\n"));
  assert.deepEqual(stories.map((s) => s.title), ["Save for later", "Quick reorder", "US-12 Gift wrap", ""]);
  assert.equal(stories[1].narrative.text, "As a returning shopper, I want to reorder so that I save time.");
  assert.equal(stories[2].narrative.role.text, "shopper");
  assert.match(stories[3].narrative.text, /^As a shopper/);
});

test("lines that look like 'As a' but aren't stories don't split", () => {
  const s = one([
    "As a shopper, I want to check out as a guest so that I don't need an account.",
    "",
    "- As a guest, I can't see saved addresses.",
    "",
    "As a result, the order has no account.",
  ].join("\n"));
  assert.equal(s.criteria.length, 2);
});

test("criteria come in many bullet styles", () => {
  const s = one([
    "As a shopper, I want X so that Y.",
    "Acceptance criteria:",
    "- dash",
    "* star",
    "• dot",
    "1. numbered",
    "2) paren",
    "(3) wrapped number",
    "a) letter",
    "- [ ] checkbox",
    "[x] bare checkbox",
    "AC1: labelled",
    "AC 2 - labelled again",
  ].join("\n"));
  assert.deepEqual(s.criteria.map((c) => c.text), ["dash", "star", "dot", "numbered", "paren", "wrapped number", "letter", "checkbox", "bare checkbox", "labelled", "labelled again"]);
  assert.ok(s.criteria.every((c) => c.style === "plain"));
  assert.deepEqual(s.headings, ["Acceptance criteria"]);
});

test("plain lines under a heading are criteria, and wrapped bullets join up", () => {
  const s = one([
    "As a shopper, I want X so that Y.",
    "",
    "AC: The basket shows the total.",
    "The total includes tax.",
    "- A bullet that",
    "  wraps onto a second line",
    "- Another bullet",
  ].join("\n"));
  assert.deepEqual(s.criteria.map((c) => c.text), ["The basket shows the total.", "The total includes tax.", "A bullet that wraps onto a second line", "Another bullet"]);
});

test("criteria straight after the story sentence are found without a heading", () => {
  const s = one("As a shopper, I want X so that Y.\nThe basket shows the total.\nThe total includes tax.");
  assert.equal(s.narrative.text, "As a shopper, I want X so that Y.");
  assert.equal(s.criteria.length, 2);
});

test("notes, context and sub-headings are kept apart from criteria", () => {
  const s = one([
    "Title",
    "As a shopper, I want X so that Y.",
    "",
    "This came from feedback.",
    "",
    "Acceptance criteria:",
    "- One",
    "Unhappy path:",
    "- Two",
    "Out of scope: gift cards",
    "- Not a criterion",
    "Notes:",
    "Talk to the courier team",
    "Criteria:",
    "- Three",
  ].join("\n"));
  assert.deepEqual(s.criteria.map((c) => c.text), ["One", "Two", "Three"]);
  assert.deepEqual(s.headings, ["Acceptance criteria", "Unhappy path", "Criteria"]);
  assert.deepEqual(s.notes, [
    { heading: "", text: "This came from feedback." },
    { heading: "Out of scope", text: "gift cards" },
    { heading: "Out of scope", text: "Not a criterion" },
    { heading: "Notes", text: "Talk to the courier team" },
  ]);
});

test("Given/When/Then scenarios are grouped, with And and But", () => {
  const s = one([
    "As a member, I want to borrow a book so that I can read it.",
    "Scenario: Borrow",
    "Given I am signed in",
    "And the book is free",
    "When I choose Borrow",
    "Then the loan appears in My loans",
    "But the hold list doesn't change",
    "Given my card has expired",
    "When I choose Borrow",
    "Then I see an error",
  ].join("\n"));
  assert.equal(s.criteria.length, 2);
  const [a, b] = s.criteria;
  assert.equal(a.style, "gwt");
  assert.equal(a.name, "Borrow");
  assert.deepEqual(a.lines.map((l) => l.keyword), ["Scenario:", "Given", "And", "When", "Then", "But"]);
  assert.deepEqual(a.gwt, { given: true, when: true, then: true });
  assert.equal(a.outcome, "the loan appears in My loans; the hold list doesn't change");
  assert.equal(b.name, "");
  assert.equal(b.outcome, "I see an error");
});

test("a whole scenario on one line, and bulleted steps, are read too", () => {
  const s = one([
    "As a member, I want X so that Y.",
    "1. Given I am signed in, when I choose Borrow, then the loan appears.",
    "2. Given a closed account, when I choose Borrow, then I see an error.",
    "- When I open My loans",
    "- Then I see due dates",
  ].join("\n"));
  assert.equal(s.criteria.length, 3);
  assert.deepEqual(s.criteria[0].gwt, { given: true, when: true, then: true });
  assert.equal(s.criteria[0].outcome, "the loan appears.");
  assert.deepEqual(s.criteria[2].gwt, { given: false, when: true, then: true });
});

test("'When …' as an ordinary sentence stays a plain criterion", () => {
  const s = one("As a shopper, I want X so that Y.\n- When I save an item, it leaves the basket.\n- The total goes down.");
  assert.deepEqual(s.criteria.map((c) => c.style), ["plain", "plain"]);
});

test("a scenario without Then is recorded as incomplete", () => {
  const s = one("As a member, I want X so that Y.\n\nScenario: Expired card\nGiven my card has expired\nWhen I choose Borrow");
  assert.deepEqual(s.criteria[0].gwt, { given: true, when: true, then: false });
  assert.equal(s.criteria[0].outcome, "");
});

test("an Examples table stays inside its scenario", () => {
  const s = one([
    "As a shopper, I want X so that Y.",
    "Scenario Outline: Shipping",
    "Given a basket worth <total>",
    "Then shipping costs <fee>",
    "Examples:",
    "| total | fee |",
    "| 49 | 5 |",
  ].join("\n"));
  assert.equal(s.criteria.length, 1);
  assert.equal(s.criteria[0].lines.length, 6);
});

test("Windows line endings and a byte order mark are handled", () => {
  const s = one("﻿Title\r\nAs a shopper, I want X so that Y.\r\n\r\n- One\r\n- Two\r\n");
  assert.equal(s.title, "Title");
  assert.equal(s.criteria.length, 2);
  assert.equal(s.criteria[1].text, "Two");
});

test("odd input doesn't throw", () => {
  for (const input of ["- just a bullet", "Given only a step", "###", "> quoted", "As a", "so that", "Notes: nothing else", 12345, "\u0000\u0001", "x".repeat(20000)]) {
    const result = parseStories(input);
    assert.ok(Array.isArray(result.stories));
  }
  const s = one("- just a bullet");
  assert.equal(s.narrative.text, "");
  assert.equal(s.criteria.length, 1);
});

test("every sample parses into the expected stories", () => {
  const expected = { "online-shop": [4, 5, 5], "library-loan": [3], "leave-request": [0] };
  for (const sample of SAMPLES) {
    const { stories } = parseStories(sample.text);
    assert.deepEqual(stories.map((s) => s.criteria.length), expected[sample.id], sample.id);
    for (const s of stories) {
      assert.ok(s.title, `${sample.id} story ${s.number} has a title`);
      assert.ok(s.narrative.role && s.narrative.goal && s.narrative.benefit, `${sample.id} story ${s.number} has all three parts`);
    }
  }
  const shop = parseStories(SAMPLES[0].text).stories;
  assert.deepEqual(shop[2].notes, [{ heading: "Notes", text: "depends on the courier tracking integration." }]);
});

test("sample ids are stable and unique", () => {
  assert.deepEqual(SAMPLES.map((s) => s.id), ["online-shop", "library-loan", "leave-request"]);
  for (const s of SAMPLES) assert.match(s.id, /^[\w-]+$/);
});
