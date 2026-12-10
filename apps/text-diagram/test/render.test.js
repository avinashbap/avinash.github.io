// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../src/parse.js");
const { layout } = require("../src/layout.js");
const { render, toSvgString, toDom, SVG_NS } = require("../src/render.js");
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
