// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../markdown.js");

const ALLOWED_TAGS = new Set(["h3", "h4", "h5", "h6", "p", "br", "hr", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "strong", "em", "code", "pre", "blockquote"]);

// Every tag in the output is one of ours, and the only attributes are start
// on a list and align on a cell, with fixed values.
function assertSafe(html) {
  for (const m of html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
    assert.ok(ALLOWED_TAGS.has(m[1]), `unexpected tag <${m[1]}> in ${html}`);
    const attrs = m[2].trim();
    if (attrs) assert.match(attrs, /^(start="\d+"|align="(left|right|center)")$/, `unexpected attributes "${attrs}"`);
  }
  // Nothing that could start a tag or an entity is left unescaped in text.
  const text = html.replace(/<\/?[a-z0-9]+(?: (?:start="\d+"|align="(?:left|right|center)"))?>/g, "");
  assert.doesNotMatch(text, /[<>"']/, `unescaped character in ${text}`);
  assert.doesNotMatch(text, /&(?!(amp|lt|gt|quot|#39);)/, `bare ampersand in ${text}`);
}

function html(md) {
  const out = M.toHtml(md);
  assertSafe(out);
  return out;
}

// ---------------------------------------------------------------------------
// Blocks

test("headings: ### and #### as they are, # and ## read as ###", () => {
  assert.equal(html("### Risks"), "<h3>Risks</h3>");
  assert.equal(html("#### High"), "<h4>High</h4>");
  assert.equal(html("# Title"), "<h3>Title</h3>");
  assert.equal(html("## Section"), "<h3>Section</h3>");
  assert.equal(html("###### Small"), "<h6>Small</h6>");
  assert.equal(html("### Closed ###"), "<h3>Closed</h3>");
  assert.equal(html("### C# notes"), "<h3>C# notes</h3>");
  assert.equal(html("#hashtag"), "<p>#hashtag</p>");
  assert.equal(html("####### seven"), "<p>####### seven</p>");
  assert.equal(html("\\### not a heading"), "<p>### not a heading</p>");
});

test("paragraphs join their lines and split at blank lines", () => {
  assert.equal(html("One\ntwo\n\nThree"), "<p>One\ntwo</p>\n<p>Three</p>");
  assert.equal(html("Line one  \nLine two"), "<p>Line one<br>\nLine two</p>");
  assert.equal(html("Line one\\\nLine two"), "<p>Line one<br>\nLine two</p>");
  assert.equal(html("\n\n  Indented text  \n\n"), "<p>Indented text</p>");
  assert.equal(html("Windows\r\nline\rends"), "<p>Windows\nline\nends</p>");
});

test("bullet lists, numbered lists and where they start", () => {
  assert.equal(html("- one\n- two"), "<ul>\n<li>one</li>\n<li>two</li>\n</ul>");
  assert.equal(html("* one\n+ two"), "<ul>\n<li>one</li>\n<li>two</li>\n</ul>");
  assert.equal(html("1. first\n2. second"), "<ol>\n<li>first</li>\n<li>second</li>\n</ol>");
  assert.equal(html("3. third\n4. fourth"), '<ol start="3">\n<li>third</li>\n<li>fourth</li>\n</ol>');
  assert.equal(html("1) first"), "<ol>\n<li>first</li>\n</ol>");
});

test("nested lists by indent, and back out again", () => {
  assert.equal(html("- Checkout\n  - Pay by card\n  - Pay later\n- Returns"),
    "<ul>\n<li>Checkout\n<ul>\n<li>Pay by card</li>\n<li>Pay later</li>\n</ul>\n</li>\n<li>Returns</li>\n</ul>");
  assert.equal(html("1. Plan\n   - scope\n2. Build"),
    "<ol>\n<li>Plan\n<ul>\n<li>scope</li>\n</ul>\n</li>\n<li>Build</li>\n</ol>");
});

test("a list switches kind, carries on lines and survives blank lines between items", () => {
  assert.equal(html("- a\n1. b"), "<ul>\n<li>a</li>\n</ul>\n<ol>\n<li>b</li>\n</ol>");
  assert.equal(html("- a long item\n  that wraps"), "<ul>\n<li>a long item\nthat wraps</li>\n</ul>");
  assert.equal(html("- a\n\n- b"), "<ul>\n<li>a</li>\n<li>b</li>\n</ul>");
  assert.equal(html("- a\n\nAfter"), "<ul>\n<li>a</li>\n</ul>\n<p>After</p>");
  assert.equal(html("- a\n### Next"), "<ul>\n<li>a</li>\n</ul>\n<h3>Next</h3>");
});

test("numbers and stars in text don't start lists", () => {
  assert.equal(html("Sales grew in\n2026. A good year."), "<p>Sales grew in\n2026. A good year.</p>");
  assert.equal(html("1.5 million"), "<p>1.5 million</p>");
  assert.equal(html("**Bold** start"), "<p><strong>Bold</strong> start</p>");
  assert.equal(html("Text\n- now a list"), "<p>Text</p>\n<ul>\n<li>now a list</li>\n</ul>");
});

test("tables: header row, alignment, escaped pipes and formatting in cells", () => {
  assert.equal(html("| Risk | Score |\n| --- | ---: |\n| Late supplier | 12 |\n| Key person leaves | 6 |"),
    '<table>\n<thead>\n<tr><th>Risk</th><th align="right">Score</th></tr>\n</thead>\n<tbody>\n' +
    '<tr><td>Late supplier</td><td align="right">12</td></tr>\n<tr><td>Key person leaves</td><td align="right">6</td></tr>\n</tbody>\n</table>');
  assert.equal(html("|:-|:-:|\n"), '<table>\n<thead>\n<tr><th>:-</th><th>:-:</th></tr>\n</thead>\n</table>');
  const t = html("| A | B |\n|:--|:-:|\n| a \\| b | **bold** and `x|y` |");
  assert.match(t, /<th align="left">A<\/th><th align="center">B<\/th>/);
  assert.match(t, /<td align="left">a \| b<\/td>/);
  assert.match(t, /<strong>bold<\/strong>/);
});

test("tables: ragged rows are padded, a table with no rule line still has a header", () => {
  const t = html("| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |");
  assert.equal(t, "<table>\n<thead>\n<tr><th>a</th><th>b</th><th></th></tr>\n</thead>\n<tbody>\n" +
    "<tr><td>1</td><td></td><td></td></tr>\n<tr><td>1</td><td>2</td><td>3</td></tr>\n</tbody>\n</table>");
  assert.equal(html("| x | y |\n| 1 | 2 |"), "<table>\n<thead>\n<tr><th>x</th><th>y</th></tr>\n</thead>\n<tbody>\n<tr><td>1</td><td>2</td></tr>\n</tbody>\n</table>");
  assert.equal(html("| empty | |\n|---|---|\n| a | |"), "<table>\n<thead>\n<tr><th>empty</th><th></th></tr>\n</thead>\n<tbody>\n<tr><td>a</td><td></td></tr>\n</tbody>\n</table>");
});

test("code fences keep their text exactly, escaped", () => {
  assert.equal(html("```\nA --> B\n  **not bold**\n```"), "<pre><code>A --&gt; B\n  **not bold**</code></pre>");
  assert.equal(html("```text\n<b>x</b>\n```\nAfter"), "<pre><code>&lt;b&gt;x&lt;/b&gt;</code></pre>\n<p>After</p>");
  assert.equal(html("~~~\ncode\n~~~"), "<pre><code>code</code></pre>");
  assert.equal(html("```\nnever closed\n# still code"), "<pre><code>never closed\n# still code</code></pre>");
  assert.equal(html("````\n```\n````"), "<pre><code>```</code></pre>");
});

test("quotes and rules", () => {
  assert.equal(html("> Missing from MVP: Checkout."), "<blockquote>\n<p>Missing from MVP: Checkout.</p>\n</blockquote>");
  assert.equal(html("> - a\n> - b"), "<blockquote>\n<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n</blockquote>");
  assert.equal(html("> one\nlazy"), "<blockquote>\n<p>one\nlazy</p>\n</blockquote>");
  assert.equal(html("---"), "<hr>");
  assert.equal(html("* * *"), "<hr>");
  assert.equal(html(">>>>>>>>>> deep"), "<blockquote>\n<blockquote>\n<blockquote>\n<blockquote>\n<blockquote><p>&gt;&gt;&gt;&gt;&gt; deep</p></blockquote>\n</blockquote>\n</blockquote>\n</blockquote>\n</blockquote>");
});

// ---------------------------------------------------------------------------
// Inline

test("bold, italic and code", () => {
  assert.equal(html("**bold** and __bold__"), "<p><strong>bold</strong> and <strong>bold</strong></p>");
  assert.equal(html("_italic_ and *italic*"), "<p><em>italic</em> and <em>italic</em></p>");
  assert.equal(html("`a * b`"), "<p><code>a * b</code></p>");
  assert.equal(html("``a ` b``"), "<p><code>a ` b</code></p>");
  assert.equal(html("**bold _and italic_**"), "<p><strong>bold <em>and italic</em></strong></p>");
  assert.equal(html("*a **b** c*"), "<p><em>a <strong>b</strong> c</em></p>");
  assert.equal(html("***both***"), "<p><strong><em>both</em></strong></p>");
  assert.equal(html("**a *b***"), "<p><strong>a <em>b</em></strong></p>");
});

test("stars and underscores that aren't formatting stay as typed", () => {
  assert.equal(html("snake_case_name"), "<p>snake_case_name</p>");
  assert.equal(html("_snake_case_ word"), "<p><em>snake_case</em> word</p>");
  assert.equal(html("2 * 3 * 4"), "<p>2 * 3 * 4</p>");
  assert.equal(html("**not closed"), "<p>**not closed</p>");
  assert.equal(html("a ** b"), "<p>a ** b</p>");
  assert.equal(html("`not closed"), "<p>`not closed</p>");
  assert.equal(html("* not italic*"), "<ul>\n<li>not italic*</li>\n</ul>");
});

test("a backslash before punctuation gives the character itself", () => {
  assert.equal(html("\\*not italic\\*"), "<p>*not italic*</p>");
  assert.equal(html("a\\_b \\` \\| \\# \\[x\\] \\\\"), "<p>a_b ` | # [x] \\</p>");
  assert.equal(html("C:\\Users\\me"), "<p>C:\\Users\\me</p>");
  assert.equal(html("`\\*`"), "<p><code>\\*</code></p>");
});

test("the tools' own escapes come out as the characters, in text and in table cells", () => {
  // What the tools' pack() writes for user text: \* \_ \` \[ \] \| \< \> \# and \\.
  assert.equal(html("\\*a\\* \\_b\\_ \\`c\\` \\[d\\] \\| \\<e\\> \\# \\\\"), "<p>*a* _b_ `c` [d] | &lt;e&gt; # \\</p>");
  assert.equal(html("### Risk \\#1: \\<b\\>late\\</b\\>"), "<h3>Risk #1: &lt;b&gt;late&lt;/b&gt;</h3>");
  assert.equal(html("- \\*not bold\\* and a\\_b"), "<ul>\n<li>*not bold* and a_b</li>\n</ul>");
  const t = html("| Story | Notes |\n| --- | --- |\n| S-1 \\| S-2 | a\\\\ \\*x\\* \\<y\\> \\[z\\] |");
  assert.equal(t, "<table>\n<thead>\n<tr><th>Story</th><th>Notes</th></tr>\n</thead>\n<tbody>\n" +
    "<tr><td>S-1 | S-2</td><td>a\\ *x* &lt;y&gt; [z]</td></tr>\n</tbody>\n</table>");
  // A doubled backslash before a pipe is a backslash, and the pipe still splits.
  assert.equal(html("| a \\\\| b |\n|---|---|"), "<table>\n<thead>\n<tr><th>a \\</th><th>b</th></tr>\n</thead>\n</table>");
});

test("table rule rows set each column's alignment: ---, :---, ---: and :---:", () => {
  const t = html("| None | Left | Right | Centre |\n| --- | :--- | ---: | :---: |\n| a | b | c | d |");
  assert.equal(t, '<table>\n<thead>\n<tr><th>None</th><th align="left">Left</th><th align="right">Right</th><th align="center">Centre</th></tr>\n</thead>\n' +
    '<tbody>\n<tr><td>a</td><td align="left">b</td><td align="right">c</td><td align="center">d</td></tr>\n</tbody>\n</table>');
  // Without spaces or outer pipes on the rule row, and with a single dash.
  assert.match(html("| x | y |\n|:-|-:|\n| 1 | 2 |"), /<td align="left">1<\/td><td align="right">2<\/td>/);
});

// ---------------------------------------------------------------------------
// Escaping and injection

test("raw HTML is shown as text, never as tags", () => {
  assert.equal(html("<script>alert(1)</script>"), "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  assert.equal(html('<img src=x onerror="alert(1)">'), "<p>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>");
  assert.equal(html("<svg onload=alert(1)>"), "<p>&lt;svg onload=alert(1)&gt;</p>");
  assert.equal(html("### <b>Bold?</b>"), "<h3>&lt;b&gt;Bold?&lt;/b&gt;</h3>");
  assert.equal(html("- <iframe src=//x>"), "<ul>\n<li>&lt;iframe src=//x&gt;</li>\n</ul>");
  assert.equal(html("| <a href=x>x</a> |\n|---|"), "<table>\n<thead>\n<tr><th>&lt;a href=x&gt;x&lt;/a&gt;</th></tr>\n</thead>\n</table>");
  assert.equal(html("**<i>x</i>**"), "<p><strong>&lt;i&gt;x&lt;/i&gt;</strong></p>");
  assert.equal(html("<!-- comment -->"), "<p>&lt;!-- comment --&gt;</p>");
});

test("links and images aren't made: they show as typed", () => {
  assert.equal(html("[click](javascript:alert(1))"), "<p>[click](javascript:alert(1))</p>");
  assert.equal(html("![x](data:image/svg+xml,<svg onload=alert(1)>)"), "<p>![x](data:image/svg+xml,&lt;svg onload=alert(1)&gt;)</p>");
  assert.equal(html("<https://example.com>"), "<p>&lt;https://example.com&gt;</p>");
  assert.equal(html("https://example.com"), "<p>https://example.com</p>");
});

test("quotes, ampersands and entities are escaped, not decoded", () => {
  assert.equal(html(`He said "yes" & 'no'`), "<p>He said &quot;yes&quot; &amp; &#39;no&#39;</p>");
  assert.equal(html("&lt;script&gt; &amp; &#60;"), "<p>&amp;lt;script&amp;gt; &amp;amp; &amp;#60;</p>");
  assert.equal(html('`" onmouseover="alert(1)`'), "<p><code>&quot; onmouseover=&quot;alert(1)</code></p>");
  assert.equal(html("| a\" align=\"x |\n|---|"), "<table>\n<thead>\n<tr><th>a&quot; align=&quot;x</th></tr>\n</thead>\n</table>");
});

test("an ordered list's start is a number from the text, never anything else", () => {
  assert.equal(html("007. agent"), '<ol start="7">\n<li>agent</li>\n</ol>');
  assert.equal(html("1234567890. too long"), "<p>1234567890. too long</p>");
});

test("control characters are dropped", () => {
  assert.equal(html("a\u0000b\u0007c\u001bd"), "<p>abcd</p>");
});

// ---------------------------------------------------------------------------
// Bad input

test("anything that isn't text gives an empty string", () => {
  for (const v of [undefined, null, 0, 42, true, {}, [], () => "x", Symbol("s")]) assert.equal(M.toHtml(v), "");
  assert.equal(M.toHtml(""), "");
  assert.equal(M.toHtml("   \n\n  "), "");
});

test("very long input is cut, and pathological input finishes quickly", () => {
  const long = "word ".repeat(600000);
  const out = M.toHtml(long);
  assert.ok(out.length < M.MAX_INPUT + 100);
  const cases = [
    "*".repeat(100000),
    "*a ".repeat(30000),
    "**a ".repeat(30000),
    "_a ".repeat(30000),
    "`".repeat(50000),
    "` ".repeat(30000),
    "\\".repeat(100000),
    "- a\n".repeat(20000),
    "  ".repeat(5000) + "- deep",
    Array.from({ length: 200 }, (_, n) => `${" ".repeat(n * 2)}- level ${n}`).join("\n"),
    "|".repeat(50000),
    "| a ".repeat(20000) + "|\n|---|\n",
    ">".repeat(10000) + " x",
    "[".repeat(50000),
  ];
  for (const c of cases) {
    const started = Date.now();
    const out2 = M.toHtml(c);
    assertSafe(out2);
    assert.ok(Date.now() - started < 3000, `took too long on ${JSON.stringify(c.slice(0, 20))}…`);
  }
});

test("random input never throws and always comes out safe", () => {
  const pieces = ["*", "**", "_", "__", "`", "```", "\n", "\n\n", "|", "| a |", "|---|", "- ", "1. ", "  ", "> ", "#", "### ", "<", ">", "&", '"', "'", "\\", "x", "word", "<script>", "[a](b)", "\t", "~~~", "---"];
  let seed = 7;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  for (let n = 0; n < 2000; n++) {
    let s = "";
    const len = 1 + rand(40);
    for (let k = 0; k < len; k++) s += pieces[rand(pieces.length)];
    assertSafe(M.toHtml(s));
  }
});

test("escapeHtml escapes the five characters", () => {
  assert.equal(M.escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(M.escapeHtml(5), "5");
});

test("a whole tool summary reads as expected", () => {
  const md = [
    "### Customer returns",
    "",
    "**Backbone:** Start a return (Choose items) → Send it back",
    "",
    "#### MVP (2 stories)",
    "",
    "- **Choose items:** As a shopper, I want to pick what to return",
    "- **Print label:** Print a label at home",
    "",
    "> Missing from this release: Get the money back.",
    "",
    "| Risk | Score |",
    "| --- | ---: |",
    "| Courier \\| late | 12 |",
  ].join("\n");
  const out = html(md);
  assert.match(out, /^<h3>Customer returns<\/h3>/);
  assert.match(out, /<p><strong>Backbone:<\/strong> Start a return \(Choose items\) → Send it back<\/p>/);
  assert.match(out, /<h4>MVP \(2 stories\)<\/h4>/);
  assert.match(out, /<li><strong>Choose items:<\/strong> As a shopper, I want to pick what to return<\/li>/);
  assert.match(out, /<blockquote>\n<p>Missing from this release: Get the money back.<\/p>\n<\/blockquote>/);
  assert.match(out, /<td>Courier \| late<\/td><td align="right">12<\/td>/);
});
