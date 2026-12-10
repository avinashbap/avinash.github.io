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
  const expected = { "online-shop": [4, 5, 5], "library-loan": [3], "leave-request": [0], "supplier-invoices": [4, 3, 0], "customer-returns": [5, 3, 5, 0] };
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
  assert.deepEqual(SAMPLES.map((s) => s.id), ["online-shop", "library-loan", "leave-request", "supplier-invoices", "customer-returns"]);
  for (const s of SAMPLES) assert.match(s.id, /^[\w-]+$/);
});

test("stories that start with an issue key stay apart, even without 'As a'", () => {
  const { stories } = parseStories([
    "PROJ-12 As a shopper, I want to save items so that I can buy them later.",
    "- Saved items appear in My list",
    "",
    "PROJ-13 The system shall email the shopper when an order ships.",
    "- The email names the courier",
    "",
    "PROJ-14 As a shopper, I want to track my order so that I know when it arrives.",
    "- The tracking page shows the status",
  ].join("\n"));
  assert.equal(stories.length, 3);
  assert.deepEqual(stories.map((s) => s.line), [1, 4, 7]);
  assert.equal(stories[1].narrative.text, "The system shall email the shopper when an order ships.");
  assert.deepEqual(stories.map((s) => s.criteria.length), [1, 1, 1]);
});

test("a key on the line after a title, or a lone keyed title, counts as the story's key", () => {
  const { stories } = parseStories([
    "Save for later",
    "PROJ-12 As a shopper, I want X so that Y.",
    "",
    "PROJ-13 The system shall do Z.",
    "",
    "PROJ-14 Export orders",
    "",
    "PROJ-15 Gift cards",
  ].join("\n"));
  assert.deepEqual(stories.map((s) => s.line), [1, 4, 6, 8]);
  assert.equal(stories[0].title, "Save for later");
});

test("an issue key starts a story after a story with no key or another project's key", () => {
  const { stories } = parseStories([
    "As a shopper, I want to save items so that I can buy them later.",
    "- Saved items appear in My list",
    "",
    "PROJ-13 The system shall email the shopper when an order ships.",
    "",
    "OPS-4 The system shall log every refund.",
  ].join("\n"));
  assert.deepEqual(stories.map((s) => s.line), [1, 4, 6]);
  assert.equal(stories[2].narrative.text, "The system shall log every refund.");
});

test("a key under a heading such as 'Dependencies:' stays with its story", () => {
  const s = one([
    "PROJ-12 As a shopper, I want free shipping so that I save money.",
    "- The basket shows the fee",
    "",
    "Dependencies:",
    "",
    "PROJ-9 Shipping rates table",
  ].join("\n"));
  assert.equal(s.criteria.length, 1);
});

test("an 'AC-n:' label straight above a Given names that scenario", () => {
  const s = one([
    "As a customer, I want to place an order so that I get my items.",
    "",
    "### AC-1: Order over the limit",
    "",
    "- **Given** the order amount is $500.01",
    "- **When** the customer places the order",
    "- **Then** the order needs approval",
    "",
    "AC-2: The basket shows the total.",
  ].join("\n"));
  assert.equal(s.criteria.length, 2);
  assert.equal(s.criteria[0].style, "gwt");
  assert.equal(s.criteria[0].name, "Order over the limit");
  assert.deepEqual(s.criteria[0].gwt, { given: true, when: true, then: true });
  assert.equal(s.criteria[0].outcome, "the order needs approval");
  // A label with no scenario under it is still a plain criterion.
  assert.equal(s.criteria[1].style, "plain");
});

test("headings with no story under them aren't read as a story", () => {
  const { stories } = parseStories([
    "# Returns workshop",
    "",
    "## User stories",
    "",
    "As a customer, I want to start a return online, so that I don't have to call.",
    "",
    "As an admin, I want to change the return window.",
  ].join("\n"));
  assert.deepEqual(stories.map((s) => s.line), [5, 7]);
  assert.deepEqual(stories.map((s) => s.number), [1, 2]);
  // On its own, a heading is still shown, so nothing pasted disappears.
  assert.equal(parseStories("## Save for later").stories.length, 1);
});

test("'Story:' and 'Title:' labels start a new story after a blank line", () => {
  const { stories } = parseStories([
    "Story: Export orders",
    "",
    "As a shopper, I want to export orders so that I can do my taxes.",
    "",
    "- Exports a spreadsheet",
    "",
    "Title: Gift cards",
    "The system shall accept gift cards.",
    "",
    "Story: The basket keeps items for 30 days.",
  ].join("\n"));
  assert.equal(stories.length, 3);
  // A lone "Story:" title still joins the "As a" paragraph after it.
  assert.equal(stories[0].title, "Export orders");
  assert.equal(stories[0].criteria.length, 1);
  assert.equal(stories[1].title, "Gift cards");
  assert.equal(stories[2].narrative.text, "The basket keeps items for 30 days.");
});

test("rule labels and blank lines inside an 'As a' story don't split it", () => {
  const s = one([
    "PROJ-12 As a shopper, I want free shipping so that I save money.",
    "",
    "BR-1: Orders over 50 ship free.",
    "",
    "AC-1: The basket shows the fee.",
    "",
    "AC-2: Orders under 50 show a 5 fee.",
    "",
    "Notes:",
    "",
    "Ask finance about the threshold.",
  ].join("\n"));
  assert.equal(s.criteria.length, 2);
  assert.deepEqual(s.notes.map((n) => n.text), ["BR-1: Orders over 50 ship free.", "Ask finance about the threshold."]);
});

test("each story knows which lines it, its story sentence, criteria and notes sit on", () => {
  const { stories } = parseStories([
    "Save for later",
    "As a shopper, I want to save items",
    "so that I can buy them later.",
    "",
    "Acceptance criteria:",
    "- One",
    "- Two that",
    "  wraps",
    "Scenario: Three",
    "Given a",
    "Then b",
    "Notes:",
    "Ask the team",
    "",
    "---",
    "As a member, I want to borrow so that I can read.",
  ].join("\n"));
  assert.deepEqual(stories[0].at, {
    first: 1,
    last: 13,
    narrative: { first: 2, last: 3 },
    criteria: [{ first: 6, last: 6 }, { first: 7, last: 8 }, { first: 9, last: 11 }],
    notes: [{ first: 13, last: 13 }],
  });
  assert.deepEqual(stories[1].at, { first: 16, last: 16, narrative: { first: 16, last: 16 }, criteria: [], notes: [] });
});
