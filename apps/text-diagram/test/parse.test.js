// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { parse, START, END, LIMITS } = require("../src/parse.js");
const { SAMPLES } = require("../src/samples.js");

const messages = (d) => d.items.filter((i) => i.kind === "message");

test("every sample parses with no errors", () => {
  for (const s of SAMPLES) {
    const d = parse(s.text);
    assert.deepEqual(d.errors, [], s.id);
    assert.ok(d.title, `${s.id} has a title`);
  }
  assert.equal(parse(SAMPLES.find((s) => s.id === "online-order").text).type, "sequence");
  assert.equal(parse(SAMPLES.find((s) => s.id === "leave-request").text).type, "state");
  assert.equal(parse(SAMPLES.find((s) => s.id === "library-loan").text).type, "sequence");
  assert.equal(parse(SAMPLES.find((s) => s.id === "expense-claim").text).type, "sequence");
});

test("sample ids are unique and safe for #sample= links", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[\w-]+$/);
  assert.ok(SAMPLES.length >= 2 && SAMPLES.length <= 5);
});

// ---------------------------------------------------------------------------
// Sequence diagrams

test("calls, replies and self-messages", () => {
  const d = parse("Customer -> Shop: Place order\nShop --> Customer: Order confirmed\nShop -> Shop: Check stock");
  assert.equal(d.type, "sequence");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(messages(d).map((m) => [m.from, m.to, m.text, m.dashed, m.line]), [
    ["customer", "shop", "Place order", false, 1],
    ["shop", "customer", "Order confirmed", true, 2],
    ["shop", "shop", "Check stock", false, 3],
  ]);
});

test("participants are created in order of first appearance", () => {
  const d = parse("B -> C: one\nA -> B: two\nC -> D: three");
  assert.deepEqual(d.participants.map((p) => p.label), ["B", "C", "A", "D"]);
  assert.ok(d.participants.every((p) => p.kind === "participant"));
});

test("participant and actor declarations, quoted names and aliases", () => {
  const d = parse([
    "actor Customer",
    'participant "Payment service" as Pay',
    "participant Warehouse team as WH",
    'participant Q as "Quality desk"',
    "Customer -> Pay: Pay",
    "Pay -> WH: Ship",
    "WH -> Q: Check",
  ].join("\n"));
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.participants.map((p) => [p.id, p.label, p.kind]), [
    ["customer", "Customer", "actor"],
    ["pay", "Payment service", "participant"],
    ["wh", "Warehouse team", "participant"],
    ["q", "Quality desk", "participant"],
  ]);
});

test("names match whatever the case and spacing, and by label as well as alias", () => {
  const d = parse('participant "Web shop" as Shop\nCustomer -> shop: a\nweb  SHOP --> customer: b\n"Web shop" -> Customer: c');
  assert.equal(d.participants.length, 2);
  assert.ok(messages(d).every((m) => ["shop", "customer"].includes(m.from)));
});

test("a declaration after first use keeps the order and updates the kind and label", () => {
  const d = parse("Customer -> Shop: hi\nactor Customer\nparticipant \"Web shop\" as Shop");
  assert.deepEqual(d.participants.map((p) => [p.label, p.kind]), [["Customer", "actor"], ["Web shop", "participant"]]);
});

test("keyword-looking names in messages are still messages", () => {
  const d = parse("Actor -> Shop: hi\nNote taker -> Shop: x\nEnd user -> Shop: y\nLoop service -> Shop: z\nParticipants -> Shop: w");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.participants.map((p) => p.label), ["Actor", "Shop", "Note taker", "End user", "Loop service", "Participants"]);
  assert.equal(messages(d).length, 5);
});

test("arrows without spaces, without text, and in the ->> style", () => {
  const d = parse("A->B:x\nB-->A\nA ->> B: async\nB -->> A: async reply");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(messages(d).map((m) => [m.text, m.dashed]), [["x", false], ["", true], ["async", false], ["async reply", true]]);
});

test("colons in message text are kept", () => {
  const d = parse("A -> B: Meet at 10:30: room 2");
  assert.equal(messages(d)[0].text, "Meet at 10:30: room 2");
});

test("names with hyphens are read correctly", () => {
  const d = parse("E-mail service -> Customer: Receipt");
  assert.deepEqual(d.participants.map((p) => p.label), ["E-mail service", "Customer"]);
});

test("notes: over one, over several, left of and right of", () => {
  const d = parse("A -> B: hi\nnote over A: one\nnote over A, B: two\nnote over A,B,C: three\nnote left of B: four\nnote right of A: five\nNote Right Of B: six");
  assert.deepEqual(d.errors, []);
  const notes = d.items.filter((i) => i.kind === "note");
  assert.deepEqual(notes.map((n) => [n.position, n.over, n.text]), [
    ["over", ["a"], "one"],
    ["over", ["a", "b"], "two"],
    ["over", ["a", "b", "c"], "three"],
    ["left", ["b"], "four"],
    ["right", ["a"], "five"],
    ["right", ["b"], "six"],
  ]);
  assert.equal(d.participants.length, 3, "a note can introduce a participant");
});

test("note mistakes are explained with line numbers", () => {
  const d = parse("A -> B: hi\nnote over A\nnote beside A: x\nnote left of A, B: x");
  assert.deepEqual(d.errors.map((e) => e.line), [2, 3, 4]);
  assert.match(d.errors[0].message, /no text/);
  assert.match(d.errors[1].message, /place and a participant/);
  assert.match(d.errors[2].message, /takes one participant/);
});

test("alt, else, opt and loop blocks nest correctly", () => {
  const d = parse([
    "A -> B: start", //               1
    "loop every day", //              2
    "  alt sunny", //                 3
    "    A -> B: walk", //            4
    "    opt with a friend", //       5
    "      A -> C: call", //          6
    "    end", //                     7
    "  else rainy", //                8
    "    A -> A: stay in", //         9
    "  else", //                      10
    "  end", //                       11
    "end", //                         12
    "B --> A: done", //               13
  ].join("\n"));
  assert.deepEqual(d.errors, []);
  assert.equal(d.items.length, 3);
  const loop = d.items[1];
  assert.equal(loop.kind, "block");
  assert.equal(loop.type, "loop");
  assert.equal(loop.sections.length, 1);
  assert.equal(loop.sections[0].condition, "every day");
  const alt = loop.sections[0].items[0];
  assert.equal(alt.type, "alt");
  assert.deepEqual(alt.sections.map((s) => [s.condition, s.line, s.items.length]), [["sunny", 3, 2], ["rainy", 8, 1], ["", 10, 0]]);
  const opt = alt.sections[0].items[1];
  assert.equal(opt.type, "opt");
  assert.equal(opt.sections[0].items[0].text, "call");
  assert.equal(d.items[2].text, "done");
});

test("block mistakes are explained with line numbers", () => {
  const stray = parse("A -> B: x\nelse nothing\nend");
  assert.deepEqual(stray.errors.map((e) => e.line), [2, 3]);
  assert.match(stray.errors[0].message, /inside an "alt" block/);
  assert.match(stray.errors[1].message, /no block to close/);

  const wrongElse = parse("loop forever\nA -> B: x\nelse\nend");
  assert.equal(wrongElse.errors.length, 1);
  assert.equal(wrongElse.errors[0].line, 3);
  assert.match(wrongElse.errors[0].message, /inside "alt" only.*"loop" from line 1/);

  const open = parse("A -> B: x\nalt one\n  opt two\n  A -> B: y\nend");
  assert.equal(open.errors.length, 1);
  assert.equal(open.errors[0].line, 2);
  assert.match(open.errors[0].message, /This "alt" block has no matching "end"/);
});

test("end alt, end loop and end opt close blocks too", () => {
  const d = parse("alt x\nA -> B: y\nend alt\nloop z\nA -> B: w\nEND LOOP");
  assert.deepEqual(d.errors, []);
  assert.equal(d.items.length, 2);
});

test("title, comments, blank lines and header lines", () => {
  const d = parse("# A comment at the top\nsequence diagram\n\ntitle: Ordering\n   # indented comment\nA -> B: Order #42 # not a comment\n");
  assert.deepEqual(d.errors, []);
  assert.equal(d.title, "Ordering");
  assert.equal(messages(d)[0].text, "Order #42 # not a comment");
  assert.equal(parse("title   Spaced   out ").title, "Spaced   out");
});

test("typed \\n becomes a line break in labels and names", () => {
  const d = parse('participant "Web\\nshop" as S\nA -> S: Thanks\\nfor ordering\nnote over A: one\\ntwo');
  assert.equal(d.participants[0].label, "Web\nshop");
  assert.equal(messages(d)[0].text, "Thanks\nfor ordering");
  assert.equal(d.items[1].text, "one\ntwo");
});

test("Windows line endings, tabs and control characters are handled", () => {
  const d = parse("title X\r\nA\t->\tB: one\u0007\r\n\r\nB --> A: two\r\nfoo\r\n");
  assert.equal(messages(d).length, 2);
  assert.equal(messages(d)[0].text, "one");
  assert.deepEqual(d.errors.map((e) => e.line), [5]);
});

test("unknown lines are reported with their line numbers, and all are collected", () => {
  const d = parse("A -> B: fine\nthis is not a message\n\nA -> \nB => A: wrong arrow\nA -> B -> C: two arrows");
  assert.deepEqual(d.errors.map((e) => e.line), [2, 4, 5, 6]);
  assert.match(d.errors[0].message, /couldn't read "this is not a message"/);
  assert.match(d.errors[0].message, /Customer -> Shop: Place order/);
  assert.match(d.errors[3].message, /one arrow on each line/);
  // What could be read is still returned.
  assert.equal(messages(d).length, 1);
});

test("empty titles and declarations without a name are explained", () => {
  const d = parse("title\nparticipant\nactor   \nA -> B");
  assert.deepEqual(d.errors.map((e) => e.line), [1, 2, 3]);
  assert.match(d.errors[0].message, /title text/);
  assert.match(d.errors[1].message, /Add a name after "participant"/);
  assert.match(d.errors[2].message, /Add a name after "actor"/);
  assert.match(parse("state diagram\nstate\nA -> B").errors[0].message, /Add a name after "state"/);
});

test("direction is for state diagrams only", () => {
  const d = parse("A -> B: x\ndirection top-to-bottom");
  // A "direction" line makes the text a state diagram, so this reads as one.
  assert.equal(d.type, "state");
  const seq = parse("sequence diagram\nA -> B: x\ndirection top-to-bottom");
  assert.equal(seq.type, "sequence");
  assert.match(seq.errors[0].message, /state diagrams only/);
});

test("empty and whitespace-only text gives an empty sequence diagram", () => {
  for (const text of ["", "   \n\n", null, undefined]) {
    const d = parse(text);
    assert.equal(d.type, "sequence");
    assert.deepEqual(d.errors, []);
    assert.deepEqual(d.participants, []);
    assert.deepEqual(d.items, []);
  }
});

test("limits keep huge input from freezing the page", () => {
  const many = Array.from({ length: LIMITS.participants + 5 }, (_, i) => `P${i} -> P${i + 1}: x`).join("\n");
  const d = parse(many);
  assert.equal(d.participants.length, LIMITS.participants);
  assert.equal(d.errors.length, 1);
  assert.match(d.errors[0].message, /up to 40 participants/);

  const long = parse("A -> B: x\n".repeat(LIMITS.items + 10));
  assert.equal(long.errors.length, 1);
  assert.match(long.errors[0].message, /more than 800/);

  const huge = parse("x".repeat(LIMITS.chars + 1));
  assert.match(huge.errors[0].message, /characters long/);

  const deep = parse("loop a\n".repeat(LIMITS.depth + 1) + "A -> B: x\n" + "end\n".repeat(LIMITS.depth + 1));
  assert.ok(deep.errors.some((e) => /nested up to/.test(e.message)));
});

// ---------------------------------------------------------------------------
// State diagrams

test("state diagrams are recognised by header, [*], state lines or direction", () => {
  assert.equal(parse("state diagram\nA -> B").type, "state");
  assert.equal(parse("stateDiagram-v2\nA -> B").type, "state");
  assert.equal(parse("# comment\ntitle T\nState Diagram\nA -> B").type, "state");
  assert.equal(parse("A -> B\n[*] -> A").type, "state");
  assert.equal(parse("state Draft\nDraft -> Done").type, "state");
  assert.equal(parse("A -> B\n# [*] in a comment doesn't count").type, "sequence");
  assert.equal(parse("state machine -> Shop: hi").type, "sequence", "a participant may be called 'state machine'");
});

test("transitions, start and end dots", () => {
  const d = parse("[*] -> Draft\nDraft -> Submitted: submit\nSubmitted --> Draft: send back\nSubmitted -> [*]");
  assert.equal(d.type, "state");
  assert.deepEqual(d.errors, []);
  assert.equal(d.direction, "LR");
  assert.deepEqual(d.states.map((s) => s.label), ["Draft", "Submitted"]);
  assert.deepEqual(d.transitions.map((t) => [t.from, t.to, t.text, t.line]), [
    [START, "draft", "", 1],
    ["draft", "submitted", "submit", 2],
    ["submitted", "draft", "send back", 3],
    ["submitted", END, "", 4],
  ]);
});

test("state declarations, aliases and self-transitions", () => {
  const d = parse('state diagram\nstate "Waiting for approval" as Waiting\nstate Idle\n[*] -> waiting\nWaiting -> Waiting: reminder\nwaiting for approval -> [*]');
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.states.map((s) => [s.id, s.label]), [["waiting", "Waiting for approval"], ["idle", "Idle"]]);
  assert.deepEqual(d.transitions.map((t) => [t.from, t.to]), [[START, "waiting"], ["waiting", "waiting"], ["waiting", END]]);
});

test("direction values", () => {
  const values = { LR: "LR", "left to right": "LR", "left-to-right": "LR", TB: "TB", td: "TB", "Top to Bottom": "TB", "top-to-bottom": "TB", vertical: "TB" };
  for (const [v, want] of Object.entries(values)) assert.equal(parse(`state diagram\ndirection ${v}\nA -> B`).direction, want, v);
  const bad = parse("state diagram\ndirection sideways\nA -> B");
  assert.equal(bad.errors[0].line, 2);
  assert.match(bad.errors[0].message, /left-to-right.*top-to-bottom/);
});

test("state diagram mistakes are explained with line numbers", () => {
  const d = parse("state diagram\n[*] -> [*]\nnote over A: x\nalt maybe\nwhat is this\nstate [*]\nA -> B -> C");
  assert.deepEqual(d.errors.map((e) => e.line), [2, 3, 4, 5, 6, 7]);
  assert.match(d.errors[0].message, /Put a state between them/);
  assert.match(d.errors[1].message, /"note" works in sequence diagrams only/);
  assert.match(d.errors[2].message, /"alt" works in sequence diagrams only/);
  assert.match(d.errors[3].message, /A transition looks like/);
  assert.match(d.errors[4].message, /start or end dot/);
});

test("a sequence header after state content is an error", () => {
  const d = parse("[*] -> A\nsequence diagram");
  assert.equal(d.errors[0].line, 2);
});

test("state limits", () => {
  const many = Array.from({ length: LIMITS.states + 3 }, (_, i) => `S${i} -> S${i + 1}`).join("\n");
  const d = parse(`state diagram\n${many}`);
  assert.equal(d.states.length, LIMITS.states);
  assert.match(d.errors[0].message, /up to 120 states/);
  const transitions = parse(`state diagram\n${"A -> B: x\n".repeat(LIMITS.transitions + 2)}`);
  assert.equal(transitions.transitions.length, LIMITS.transitions);
  assert.equal(transitions.errors.length, 1);
});

test("parsing makes no network requests", () => {
  const original = global.fetch;
  global.fetch = () => {
    throw new Error("network used");
  };
  try {
    for (const s of SAMPLES) parse(s.text);
  } finally {
    global.fetch = original;
  }
});

// ---------------------------------------------------------------------------
// Text written for Mermaid and PlantUML

test("Mermaid's participant A as Alice is the id A, shown as Alice", () => {
  const d = parse("sequenceDiagram\nparticipant A as Alice\nactor B as Bob Smith\nA->>B: Hello\nB-->>A: Hi");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.participants.map((p) => [p.id, p.label, p.kind]), [["a", "Alice", "participant"], ["b", "Bob Smith", "actor"]]);
  assert.deepEqual(messages(d).map((m) => [m.from, m.to]), [["a", "b"], ["b", "a"]]);
  // Without the header too: an unquoted name after "as" is the one shown.
  assert.equal(parse("participant A as Alice\nA -> B: x").participants[0].label, "Alice");
});

test("quoted names keep working as before, whichever side of as they are on", () => {
  const d = parse('participant "Payment service" as Pay\nparticipant Q as "Quality desk"\nparticipant Warehouse team as WH\nPay -> Q: a\nQ -> WH: b');
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.participants.map((p) => [p.id, p.label]), [["pay", "Payment service"], ["q", "Quality desk"], ["wh", "Warehouse team"]]);
  const s = parse('state diagram\nstate "Waiting for approval" as Waiting\n[*] -> Waiting');
  assert.deepEqual(s.states.map((x) => [x.id, x.label]), [["waiting", "Waiting for approval"]]);
});

test("autonumber numbers the messages after it, and can start, step and stop", () => {
  const d = parse("A -> B: before\nautonumber\nA -> B: one\nB --> A\nautonumber 10 5\nA -> B: ten\nA -> B: fifteen\nautonumber off\nA -> B: after");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(messages(d).map((m) => [m.text, m.number]), [
    ["before", undefined], ["1. one", 1], ["2", 2], ["10. ten", 10], ["15. fifteen", 15], ["after", undefined],
  ]);
});

test("activate, deactivate and other styling lines are skipped and listed, and the rest is drawn", () => {
  const d = parse("sequenceDiagram\nA ->> +B: Hello\nactivate B\nB -->> -A: Hi\ndeactivate B\nskinparam monochrome true\n== Later ==\n...\nA -> B: bye");
  assert.deepEqual(d.errors, []);
  assert.equal(messages(d).length, 3);
  assert.deepEqual(messages(d).map((m) => [m.from, m.to]), [["a", "b"], ["b", "a"], ["a", "b"]], "the + and - of A->>+B are dropped");
  assert.deepEqual(d.skipped.map((s) => [s.line, s.word]), [[3, "activate"], [5, "deactivate"], [6, "skinparam"], [7, "=="], [8, "..."]]);
  assert.equal(d.skipped[0].text, "activate B");
});

test("par/and, critical/option and break are blocks with sections", () => {
  const d = parse([
    "par Payment", //          1
    "  A -> Bank: pay", //     2
    "and Packing", //          3
    "  A -> WH: pack", //      4
    "else Labels", //          5 (PlantUML writes else in par)
    "  A -> WH: label", //     6
    "end", //                  7
    "critical Connect", //     8
    "  A -> DB: open", //      9
    "option Timeout", //       10
    "  A -> A: log", //        11
    "end", //                  12
    "break when it fails", //  13
    "  A -> B: sorry", //      14
    "end", //                  15
  ].join("\n"));
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.items.map((b) => [b.type, b.sections.map((s) => [s.condition, s.line, s.items.length])]), [
    ["par", [["Payment", 1, 1], ["Packing", 3, 1], ["Labels", 5, 1]]],
    ["critical", [["Connect", 8, 1], ["Timeout", 10, 1]]],
    ["break", [["when it fails", 13, 1]]],
  ]);
});

test("section words outside their block are explained", () => {
  const d = parse("and nope\noption nope\nalt x\nA -> B: y\nand z\nend\nloop q\nA -> B: w\noption r\nend");
  assert.deepEqual(d.errors.map((e) => e.line), [1, 2, 5, 9]);
  assert.match(d.errors[0].message, /"and" has to be inside a "par" block/);
  assert.match(d.errors[1].message, /"option" has to be inside a "critical" block/);
  assert.match(d.errors[2].message, /"and" works inside "par" only, and this is inside "alt" from line 3/);
  assert.match(d.errors[3].message, /"option" works inside "critical" only/);
});

test("rect and box groups aren't drawn, but their contents are, and their end closes them", () => {
  const d = parse("alt yes\nrect rgb(200, 220, 255)\nA -> B: inside\nend\nelse no\nA -> B: other\nend\nbox Aqua Team\nparticipant C\nend\nA -> C: hi");
  assert.deepEqual(d.errors, []);
  const alt = d.items[0];
  assert.equal(alt.type, "alt");
  assert.deepEqual(alt.sections.map((s) => s.items.map((i) => i.text)), [["inside"], ["other"]], "the message inside rect stays in the alt section");
  assert.equal(d.items[1].text, "hi");
  assert.deepEqual(d.skipped.map((s) => s.word), ["rect", "box"]);
  const open = parse("rect x\nA -> B: y");
  assert.equal(open.errors.length, 1);
  assert.match(open.errors[0].message, /This "rect" has no matching "end"/);
  assert.match(parse("rect x\nelse y\nend").errors[0].message, /can't go straight inside "rect"/);
});

test("Mermaid and PlantUML wrappers, %% comments, code fences and front matter don't stop the drawing", () => {
  const d = parse("---\ntitle: Ordering\nconfig:\n  theme: base\n---\n%% a comment\n%%{init: {}}%%\nsequenceDiagram\nA->>B: hi");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.skipped, []);
  assert.equal(d.title, "Ordering");
  assert.equal(messages(d).length, 1);
  const p = parse("@startuml\ntitle Plant\nAlice -> Bob: hi\n@enduml");
  assert.deepEqual(p.errors, []);
  assert.equal(p.title, "Plant");
  const fenced = parse("```mermaid\nstateDiagram-v2\n[*] --> Still\nStill --> Moving\n```");
  assert.equal(fenced.type, "state");
  assert.deepEqual(fenced.errors, []);
  assert.equal(fenced.transitions.length, 2);
  // A title line still wins over the front matter's title.
  assert.equal(parse("---\ntitle: Front\n---\ntitle Line\nA -> B").title, "Line");
});

test("Mermaid state diagram styling is skipped, and comments before the header don't hide it", () => {
  const d = parse("%% comment first\nstateDiagram-v2\nstate Idle\nIdle --> Busy\nclassDef hot fill:#f00\nclass Busy hot");
  assert.equal(d.type, "state");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.skipped.map((s) => s.word), ["classdef", "class"]);
  assert.match(parse("state diagram\nautonumber\nA -> B").errors[0].message, /works in sequence diagrams only/);
});

test("other kinds of diagram are named in the message", () => {
  const d = parse("graph LR\nA --> B");
  assert.equal(d.errors[0].line, 1);
  assert.match(d.errors[0].message, /can't draw "graph"/);
  assert.match(d.errors[0].message, /flowchart/);
});

// ---------------------------------------------------------------------------
// Flowcharts

const edgesOf = (d) => d.edges.map((e) => `${e.from} -> ${e.to}${e.text ? ` [${e.text}]` : ""}`);

test("a flowchart: shapes join on to the one before, and branches carry labels", () => {
  const d = parse("flowchart\nlane Customer\nstart: Customer submits a return\nstep: Check the order date\ndecision: Within 30 days?\n  yes -> step: Print the label\n  no -> end: Explain the policy");
  assert.equal(d.type, "flowchart");
  assert.deepEqual(d.errors, []);
  assert.equal(d.direction, "TB");
  assert.deepEqual(d.lanes.map((l) => [l.id, l.label, l.line]), [["customer", "Customer", 2]]);
  assert.deepEqual(d.nodes.map((n) => [n.label, n.shape, n.lane, n.line]), [
    ["Customer submits a return", "start", "customer", 3],
    ["Check the order date", "step", "customer", 4],
    ["Within 30 days?", "decision", "customer", 5],
    ["Print the label", "step", "customer", 6],
    ["Explain the policy", "end", "customer", 7],
  ]);
  assert.deepEqual(edgesOf(d), [
    "customer submits a return -> check the order date",
    "check the order date -> within 30 days?",
    "within 30 days? -> print the label [yes]",
    "within 30 days? -> explain the policy [no]",
  ]);
});

test("after a decision, the next shape continues from every open branch", () => {
  const d = parse("flowchart\ndecision: In stock?\n  yes -> step: Pack it\n  no -> step: Order it\n  maybe -> end: Ask again later\nstep: Send it");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(edgesOf(d).slice(-2), ["pack it -> send it", "order it -> send it"], "the end branch stays an end");
});

test("loops back: a branch, a join or a repeated shape goes to the shape already written", () => {
  const d = parse("flowchart\nstep: Fill in the form\ndecision: Complete?\n  no -> Fill in the form\n  yes -> step: Accept it\nAccept it -> step: File it\nstep: Fill in the form");
  assert.deepEqual(d.errors, []);
  assert.equal(d.nodes.length, 4, "no shape is made twice");
  assert.deepEqual(edgesOf(d), [
    "fill in the form -> complete?",
    "complete? -> fill in the form [no]",
    "complete? -> accept it [yes]",
    "accept it -> file it",
    "file it -> fill in the form",
  ]);
});

test("a branch belongs to the nearest decision above it with less indent", () => {
  const d = parse([
    "flowchart",
    "decision: Within 30 days?",
    "  yes -> decision: Unused?",
    "    yes -> end: Refund",
    "    no -> end: Repair",
    "  no -> end: Decline",
  ].join("\n"));
  assert.deepEqual(d.errors, []);
  assert.deepEqual(edgesOf(d), [
    "within 30 days? -> unused? [yes]",
    "unused? -> refund [yes]",
    "unused? -> repair [no]",
    "within 30 days? -> decline [no]",
  ]);
  // Without indents, a branch goes to the last decision.
  const flat = parse("flowchart\ndecision: A?\nyes -> decision: B?\nyes -> end: C\nno -> end: D");
  assert.deepEqual(edgesOf(flat).slice(1), ["b? -> c [yes]", "b? -> d [no]"]);
});

test("plain words make a step; start and end on their own get a name", () => {
  const d = parse("flowchart\nstart\nCheck the basket\nend");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.nodes.map((n) => [n.label, n.shape]), [["Start", "start"], ["Check the basket", "step"], ["End", "end"]]);
  assert.equal(d.edges.length, 2);
});

test("a flowchart is found from its first line, a lane or a shape line, and directions are read", () => {
  assert.equal(parse("lane Sales\nstep: Quote").type, "flowchart");
  assert.equal(parse("start: Begin\nstep: Go").type, "flowchart");
  assert.equal(parse("title Hello\nflowchart\nstep: Go").type, "flowchart");
  assert.equal(parse("flowchart LR\nstep: Go").direction, "LR");
  assert.equal(parse("flowchart TD\nstep: Go").direction, "TB");
  assert.equal(parse("flowchart\ndirection left-to-right\nstep: Go").direction, "LR");
  assert.equal(parse("flowchart\ntitle Returns\nstep: Go").title, "Returns");
  // Sequence and state text is unchanged.
  assert.equal(parse("Customer -> Shop: Place order").type, "sequence");
  assert.equal(parse("[*] -> Draft").type, "state");
});

test("flowchart mistakes are listed with their lines", () => {
  const e = (text) => parse(text).errors;
  assert.match(e("flowchart\nyes -> step: Print")[0].message, /needs a decision above it/);
  assert.match(e("flowchart\nstep:")[0].message, /Add the text after "step:"/);
  assert.match(e("flowchart\nlane")[0].message, /Add the name of the lane/);
  assert.match(e("flowchart\nA[Start] --> B{Ok?}")[0].message, /Mermaid's flowchart text/);
  assert.match(e("flowchart\nstep: A\nA -> B -> C")[0].message, /one arrow on each line/);
  assert.match(e("flowchart\nflowchart")[0].message, /has to be the first line/);
  assert.match(e("flowchart sideways\nstep: A")[0].message, /top-to-bottom or left-to-right/);
  assert.equal(e("flowchart\nstep: A\nfoo -> bar")[0].line, 3);
});

test("flowchart limits and styling lines", () => {
  const many = ["flowchart", ...Array.from({ length: LIMITS.states + 1 }, (_, i) => `step: S${i}`)].join("\n");
  assert.match(parse(many).errors[0].message, /up to 120 shapes/);
  const d = parse("flowchart\nstep: A\nclassDef hot fill:#f00\nstyle A fill:#fff");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.skipped.map((s) => s.word), ["classdef", "style"]);
});
