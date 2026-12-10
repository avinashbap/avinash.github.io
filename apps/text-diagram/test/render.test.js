// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../src/parse.js");
const { layout } = require("../src/layout.js");
const { render, toSvgString, toDom, toMermaid, SVG_NS } = require("../src/render.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");

const svgOf = (text, meta) => {
  const d = parse(text);
  assert.deepEqual(d.errors, []);
  const L = layout(d);
  return { L, tree: render(L, meta), svg: toSvgString(render(L, meta)) };
};

// After removing the tags, no markup characters may be left over, and every
// & must start an entity: a cheap check that the file is well formed.
function assertWellFormed(svg) {
  const text = svg.replace(/<\?xml[^>]*\?>/, "").replace(/<[^<>]+>/g, "");
  assert.ok(!/[<>]/.test(text), "stray < or > in text");
  assert.ok(!/&(?!(amp|lt|gt|quot|apos);)/.test(text), "bare &");
  const open = (svg.match(/<[a-z]+[^>]*[^/]>/g) || []).length;
  const close = (svg.match(/<\/[a-z]+>/g) || []).length;
  assert.equal(open, close, "every element is closed");
}

test("every sample and template renders a standalone SVG file", () => {
  for (const s of SAMPLES.concat(TEMPLATES)) {
    const { L, svg } = svgOf(s.text);
    assert.ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"'), s.id);
    assert.ok(svg.includes(`width="${L.width}" height="${L.height}" viewBox="0 0 ${L.width} ${L.height}"`), s.id);
    assert.match(svg, /font-family="'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif"/);
    assertWellFormed(svg);
    // Styles are attributes, so nothing depends on a stylesheet or the web.
    assert.ok(!/<style|style=|<script|\son[a-z]+=|href=/.test(svg), `${s.id} has no styles, scripts or links`);
    assert.deepEqual(svg.match(/https?:\/\/[^\s"]+/g), ["http://www.w3.org/2000/svg"], `${s.id} refers to nothing on the web`);
    assert.match(svg, /<rect x="0" y="0" width="\d+" height="\d+" fill="#FFFFFF"\/>/, "white background");
  }
});

test("user text is escaped, never turned into markup", () => {
  const evil = `<script>alert("x")</script> & 'co' <b>`;
  const { svg } = svgOf(`title ${evil}\nparticipant "${evil.replace(/"/g, "'")}" as A\nA -> B: ${evil}\nnote over B: ${evil}`);
  assert.ok(!svg.includes("<script"));
  assert.ok(!svg.includes("<b>"));
  assert.ok(svg.includes(`&lt;script&gt;alert("x")&lt;/script&gt; &amp; 'co'`));
  assertWellFormed(svg);
});

test("quotes in attribute values are escaped", () => {
  const svg = toSvgString({ tag: "text", attrs: { "data-x": `say "hi" & <go>` }, children: [] });
  assert.equal(svg, '<?xml version="1.0" encoding="UTF-8"?>\n<text data-x="say &quot;hi&quot; &amp; &lt;go&gt;"/>\n');
});

test("characters that XML forbids are dropped, emoji survive", () => {
  const svg = toSvgString({ tag: "text", attrs: { x: 1 }, children: ["a\u0001b\u000Bc\uD800d\uDC00e😀f￿"] });
  assert.ok(svg.includes("<text x=\"1\">abcde😀f</text>"));
});

test("the title element names the diagram", () => {
  assert.match(svgOf("A -> B: x").svg, /<title>Sequence diagram<\/title>/);
  assert.match(svgOf("[*] -> A").svg, /<title>State diagram<\/title>/);
  assert.match(svgOf("flowchart\nstep: A").svg, /<title>Flowchart<\/title>/);
  assert.match(svgOf("title Ordering\nA -> B: x").svg, /<title>Ordering<\/title>/);
  assert.match(svgOf("A -> B: x", { title: "Given name" }).svg, /<title>Given name<\/title>/);
});

test("calls are solid with filled heads, replies dashed with open heads", () => {
  const { svg } = svgOf("actor A\nA -> B: call\nB --> A: reply");
  const call = svg.match(/<g class="message">[\s\S]*?<\/g>/)[0];
  const reply = svg.match(/<g class="message reply">[\s\S]*?<\/g>/)[0];
  assert.ok(!call.includes("stroke-dasharray") && call.includes("<polygon"));
  assert.ok(reply.includes('stroke-dasharray="6 4"') && reply.includes("<polyline"));
  assert.match(svg, /<g class="participant actor">\n<circle/);
});

test("frames, notes and multi-line labels are drawn", () => {
  const { svg } = svgOf("A -> B: one\\ntwo\nalt yes\nA -> B: x\nelse no\nB -> A: y\nend\nnote over A: hello");
  assert.match(svg, /<g class="frame frame-alt">/);
  assert.match(svg, /stroke-dasharray="6 4"\/>/, "else line is dashed");
  assert.match(svg, /<tspan[^>]*>\[yes\]<\/tspan>/);
  assert.match(svg, /<g class="note">/);
  assert.match(svg, /<tspan[^>]*>one<\/tspan><tspan[^>]*>two<\/tspan>/);
});

test("state diagrams draw states, dots, arrows and labels on a white backing", () => {
  const { svg, L } = svgOf(SAMPLES.find((s) => s.id === "leave-request").text);
  assert.equal((svg.match(/<g class="state">/g) || []).length, L.states.length);
  assert.match(svg, /<circle class="start"/);
  assert.match(svg, /<g class="end">\n<circle[^>]*fill="#FFFFFF"[^>]*\/>\n<circle[^>]*fill="#1D2433"/);
  assert.equal((svg.match(/<g class="transition( back)?">/g) || []).length, L.transitions.length);
  assert.equal((svg.match(/<g class="transition back">/g) || []).length, 1);
  assert.equal((svg.match(/<g class="transition-label">/g) || []).length, L.transitions.filter((t) => t.label).length);
  // Labels come after every arrow, so they sit on top.
  const lastArrow = Math.max(svg.lastIndexOf('<g class="transition">'), svg.lastIndexOf('<g class="transition back">'));
  assert.ok(svg.indexOf('<g class="transition-label">') > lastArrow);
});

test("toDom builds SVG elements with text nodes only", () => {
  const made = [];
  const fakeDoc = {
    createElementNS(ns, tag) {
      const el = {
        ns,
        tag,
        attrs: {},
        kids: [],
        setAttribute(k, v) {
          el.attrs[k] = v;
        },
        append(c) {
          el.kids.push(c);
        },
      };
      Object.defineProperty(el, "innerHTML", { set() { throw new Error("innerHTML used"); } });
      made.push(el);
      return el;
    },
    createTextNode(text) {
      return { text };
    },
  };
  const { tree } = svgOf("title <b>bold</b>\nA -> B: x < y");
  const root = toDom(tree, fakeDoc);
  assert.equal(root.tag, "svg");
  assert.ok(made.every((el) => el.ns === SVG_NS));
  assert.equal(root.attrs.xmlns, undefined, "the namespace comes from createElementNS");
  assert.equal(root.attrs.role, "img");
  const texts = [];
  const walk = (n) => (n.text !== undefined ? texts.push(n.text) : n.kids.forEach(walk));
  walk(root);
  assert.ok(texts.includes("<b>bold</b>"));
  assert.ok(texts.includes("x < y"));
});

// ---------------------------------------------------------------------------
// Flowcharts

test("flowcharts draw lanes, pills, boxes, diamonds, arrows and labels on top", () => {
  const { svg, L } = svgOf(SAMPLES.find((s) => s.id === "return-request").text);
  assert.equal((svg.match(/<g class="lane">/g) || []).length, 3);
  assert.equal((svg.match(/<g class="node decision">/g) || []).length, 2);
  assert.equal((svg.match(/<g class="node step">/g) || []).length, L.nodes.filter((n) => n.shape === "step").length);
  assert.match(svg, /<g class="node start">\n<rect[^>]*rx="\d+(\.\d)?"/);
  // A diamond is a closed four-point path.
  assert.match(svg, /<g class="node decision">\n<path d="M[\d.]+ [\d.]+L[\d.]+ [\d.]+L[\d.]+ [\d.]+L[\d.]+ [\d.]+Z"/);
  assert.equal((svg.match(/<g class="edge( back)?">/g) || []).length, L.edges.length);
  assert.equal((svg.match(/<g class="edge-label">/g) || []).length, 4, "yes and no, twice");
  // Lanes are behind everything, labels on top of the arrows, shapes last.
  assert.ok(svg.lastIndexOf('<g class="lane">') < svg.indexOf('<g class="edge'));
  assert.ok(svg.indexOf('<g class="edge-label">') > svg.lastIndexOf('<g class="edge">'));
  assert.ok(svg.indexOf('<g class="node') > svg.lastIndexOf('<g class="edge-label">'));
  assertWellFormed(svg);
});

test("flowchart text is escaped in the SVG", () => {
  const { svg } = svgOf(`flowchart\nlane <Ops & "co">\ndecision: Is <b> ok?\n  yes & no -> step: <script>x</script>`);
  assert.ok(!svg.includes("<script") && !svg.includes("<b>"));
  assert.ok(svg.includes("&lt;Ops &amp; \"co\"&gt;"));
  assertWellFormed(svg);
});

// ---------------------------------------------------------------------------
// Copy as Mermaid

test("Mermaid for a sequence diagram: participants, actors, calls, replies, notes and blocks", () => {
  const d = parse("title Order\nactor Customer\nparticipant \"Web shop\" as Shop\nCustomer -> Shop: Place order\nShop --> Customer: Done\nnote over Customer, Shop: Both\nnote left of Shop: Left\nalt ok\n  Shop -> Shop: Pack\nelse not ok\n  Shop --> Customer: Sorry\nend\npar one\n  Shop -> Bank: Pay\nand two\n  Shop -> Store: Ship\nend");
  assert.equal(toMermaid(d), [
    "---",
    'title: "Order"',
    "---",
    "sequenceDiagram",
    "  actor P1 as Customer",
    "  participant P2 as Web shop",
    "  participant P3 as Bank",
    "  participant P4 as Store",
    "  P1->>P2: Place order",
    "  P2-->>P1: Done",
    "  Note over P1,P2: Both",
    "  Note left of P2: Left",
    "  alt ok",
    "    P2->>P2: Pack",
    "  else not ok",
    "    P2-->>P1: Sorry",
    "  end",
    "  par one",
    "    P2->>P3: Pay",
    "  and two",
    "    P2->>P4: Ship",
    "  end",
  ].join("\n"));
});

test("Mermaid for a state diagram: start and end dots, aliases, events and direction", () => {
  const d = parse("state diagram\ndirection top-to-bottom\nstate \"Waiting for approval\" as Waiting\n[*] -> Draft\nDraft -> Waiting: submit\nWaiting -> Draft: send back\nWaiting -> [*]");
  assert.equal(toMermaid(d), [
    "stateDiagram-v2",
    "  direction TB",
    '  state "Waiting for approval" as S1',
    '  state "Draft" as S2',
    "  [*] --> S2",
    "  S2 --> S1 : submit",
    "  S1 --> S2 : send back",
    "  S1 --> [*]",
  ].join("\n"));
});

test("Mermaid for a flowchart: shapes, branch labels, loops and lanes as subgraphs", () => {
  const plain = parse("flowchart left-to-right\nstart\nstep: Fill in the form\ndecision: Complete?\n  no -> Fill in the form\n  yes -> end: Accepted");
  assert.equal(toMermaid(plain), [
    "flowchart LR",
    '  N1(["Start"])',
    '  N2["Fill in the form"]',
    '  N3{"Complete?"}',
    '  N4(["Accepted"])',
    "  N1 --> N2",
    "  N2 --> N3",
    '  N3 -->|"no"| N2',
    '  N3 -->|"yes"| N4',
  ].join("\n"));
  const lanes = toMermaid(parse(SAMPLES.find((s) => s.id === "return-request").text));
  assert.match(lanes, /^---\ntitle: "Returning an item to Fernbrook Outdoor"\n---\nflowchart TD\n/);
  assert.equal((lanes.match(/^ {2}subgraph L\d\["[^"]+"\]$/gm) || []).length, 3);
  assert.equal((lanes.match(/^ {2}end$/gm) || []).length, 3);
  assert.match(lanes, /subgraph L2\["Support team"\]\n {4}N2\["Check the order date"\]\n {4}N3\{"Within 30 days\?"\}/);
});

test("Mermaid text escapes quotes, # and semicolons, and keeps line breaks", () => {
  const flow = toMermaid(parse('flowchart\nstep: Say "hi" #1\\nthen go\ndecision: A; B?\n  "yes" -> end'));
  assert.match(flow, /N1\["Say #quot;hi#quot; #35;1<br>then go"\]/);
  assert.match(flow, /N2\{"A; B\?"\}/);
  const seq = toMermaid(parse("A -> B: one; two #3"));
  assert.match(seq, /P1->>P2: one#59; two #35;3/);
  assert.equal(toMermaid(null), "");
});

test("every sample and template turns into Mermaid", () => {
  for (const s of SAMPLES.concat(TEMPLATES)) {
    const m = toMermaid(parse(s.text));
    assert.match(m, /^(---\ntitle: "[^"\n]*"\n---\n)?(sequenceDiagram|stateDiagram-v2|flowchart (TD|LR))\n/, s.id);
  }
});
