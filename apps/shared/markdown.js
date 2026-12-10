/*
 * Markdown to HTML for the small Markdown the tools write: the project pack
 * on My workspace shows each tool's summary through it.
 *
 * What it reads:
 *   ### and #### headings (# and ## are read as ###, because the page around
 *   the text has its own first two levels; ##### and ###### stay as they are),
 *   paragraphs, "- " (or "* ", "+ ") and "1. " lists, nested by indenting,
 *   | tables | with a header row (the |---| line sets the alignment),
 *   **bold**, __bold__, _italic_, *italic*, `code`, ``` fences, "> " quotes,
 *   --- rules, a backslash before punctuation for the character itself, and a
 *   line ending in two spaces or a backslash for a line break.
 *
 * What it doesn't: raw HTML and links. Everything is escaped, so <b> shows as
 * "<b>" and [text](address) shows as typed; no attribute ever holds the
 * text. The only attributes it writes are start on a numbered list and align
 * on table cells, both from fixed values.
 *
 * toHtml never throws: input that isn't a string gives "". Very long input
 * is cut at MAX_INPUT characters.
 *
 * Runs in the browser (window.AvinashMarkdown) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AvinashMarkdown = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_INPUT = 2 * 1024 * 1024;
  const MAX_LIST_DEPTH = 8;
  const MAX_QUOTE_DEPTH = 4;
  const MAX_INLINE_DEPTH = 4;

  const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
  const HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
  const RULE_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  const QUOTE_RE = /^ {0,3}>[ \t]?(.*)$/;
  const ITEM_RE = /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
  const TABLE_RE = /^ {0,3}\|/;
  const SEPARATOR_CELL_RE = /^:?-+:?$/;
  const PUNCT = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toHtml(markdown) {
    if (typeof markdown !== "string" || !markdown) return "";
    try {
      const text = markdown
        .slice(0, MAX_INPUT)
        .replace(/\r\n?/g, "\n")
        .replace(/\t/g, "    ")
        // Control characters other than the line break have no business here.
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "");
      return blocks(text.split("\n"), 0).join("\n");
    } catch (e) {
      return `<p>${escapeHtml(markdown.slice(0, MAX_INPUT))}</p>`;
    }
  }

  // ---------------------------------------------------------------------------
  // Blocks

  function blocks(lines, quoteDepth) {
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        i++;
        continue;
      }

      const fence = FENCE_RE.exec(line);
      if (fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
        const mark = fence[1];
        const code = [];
        i++;
        while (i < lines.length) {
          const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[i]);
          if (close && close[1][0] === mark[0] && close[1].length >= mark.length) {
            i++;
            break;
          }
          code.push(lines[i]);
          i++;
        }
        out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
        continue;
      }

      const heading = HEADING_RE.exec(line);
      if (heading) {
        const level = Math.max(3, heading[1].length);
        out.push(`<h${level}>${inline(heading[2] || "")}</h${level}>`);
        i++;
        continue;
      }

      if (RULE_RE.test(line)) {
        out.push("<hr>");
        i++;
        continue;
      }

      if (TABLE_RE.test(line)) {
        const rows = [];
        while (i < lines.length && TABLE_RE.test(lines[i])) rows.push(lines[i++]);
        out.push(table(rows));
        continue;
      }

      if (QUOTE_RE.test(line)) {
        const inner = [];
        while (i < lines.length && lines[i].trim()) {
          const q = QUOTE_RE.exec(lines[i]);
          // A line without ">" right after a quoted line carries on the quote.
          if (!q && (startsBlock(lines[i]) || !inner.length)) break;
          inner.push(q ? q[1] : lines[i]);
          i++;
        }
        if (quoteDepth >= MAX_QUOTE_DEPTH) out.push(`<blockquote><p>${paragraph(inner)}</p></blockquote>`);
        else out.push(`<blockquote>\n${blocks(inner, quoteDepth + 1).join("\n")}\n</blockquote>`);
        continue;
      }

      if (ITEM_RE.test(line)) {
        const block = [];
        while (i < lines.length) {
          const l = lines[i];
          if (l.trim()) {
            // Another kind of block ends the list, unless it's indented
            // under an item.
            if (!ITEM_RE.test(l) && !/^ {2,}/.test(l) && startsBlock(l)) break;
            block.push(l);
            i++;
            continue;
          }
          // A blank line: the list goes on if an item or an indented line
          // comes next.
          let j = i;
          while (j < lines.length && !lines[j].trim()) j++;
          if (j < lines.length && (ITEM_RE.test(lines[j]) || /^ {2,}\S/.test(lines[j])) && !startsOtherBlock(lines[j])) {
            block.push("");
            i = j;
          } else {
            break;
          }
        }
        out.push(...lists(block));
        continue;
      }

      const para = [];
      while (i < lines.length && lines[i].trim() && (!para.length || !interrupts(lines[i]))) para.push(lines[i++]);
      out.push(`<p>${paragraph(para)}</p>`);
    }
    return out;
  }

  // Whether a line starts a block other than a paragraph.
  function startsBlock(line) {
    return FENCE_RE.test(line) || HEADING_RE.test(line) || RULE_RE.test(line) || TABLE_RE.test(line) || QUOTE_RE.test(line) || ITEM_RE.test(line);
  }

  function startsOtherBlock(line) {
    return FENCE_RE.test(line) || HEADING_RE.test(line) || TABLE_RE.test(line) || QUOTE_RE.test(line);
  }

  // A line that ends a paragraph above it. A numbered line only does when it
  // starts at 1, so "2026. A year…" inside a paragraph stays text.
  function interrupts(line) {
    if (FENCE_RE.test(line) || HEADING_RE.test(line) || RULE_RE.test(line) || TABLE_RE.test(line) || QUOTE_RE.test(line)) return true;
    const item = ITEM_RE.exec(line);
    if (!item || !item[3]) return false;
    return /^[-*+]$/.test(item[2]) || /^1[.)]$/.test(item[2]);
  }

  // Lines of a paragraph: joined, with a break where a line ends in two
  // spaces or a backslash.
  function paragraph(lines) {
    return lines.map((l, n) => {
      const last = n === lines.length - 1;
      const text = l.replace(/^ +/, "");
      if (!last && / {2,}$/.test(text)) return `${inline(text.replace(/ +$/, ""))}<br>`;
      if (!last && /(^|[^\\])(\\\\)*\\$/.test(text)) return `${inline(text.slice(0, -1).replace(/ +$/, ""))}<br>`;
      return inline(text.replace(/ +$/, ""));
    }).join("\n");
  }

  // ---------------------------------------------------------------------------
  // Lists: each item line opens an item at its indent; a deeper indent opens
  // a list inside the item above; other lines carry on the item above.

  function lists(lines) {
    const roots = [];
    const stack = [];
    let lastItem = null;
    for (const raw of lines) {
      if (!raw.trim()) {
        if (lastItem) lastItem.text.push("");
        continue;
      }
      const m = ITEM_RE.exec(raw);
      if (!m) {
        if (lastItem) lastItem.text.push(raw.trim());
        continue;
      }
      const indent = m[1].length;
      const ordered = !/^[-*+]$/.test(m[2]);
      const start = ordered ? parseInt(m[2], 10) : 1;
      const item = { text: [m[3] || ""], children: [] };
      while (stack.length && stack[stack.length - 1].indent > indent) stack.pop();
      let top = stack[stack.length - 1];
      if (top && top.indent < indent && top.items.length && stack.length < MAX_LIST_DEPTH) {
        // Deeper than the list above: a list inside its last item.
        const list = { ordered, start, indent, items: [item] };
        top.items[top.items.length - 1].children.push(list);
        stack.push(list);
      } else if (top && top.ordered === ordered) {
        top.items.push(item);
      } else {
        // A new list, or a different kind of list at the same depth.
        const list = { ordered, start, indent: top ? Math.min(top.indent, indent) : indent, items: [item] };
        if (stack.length > 1) {
          stack.pop();
          const parent = stack[stack.length - 1];
          parent.items[parent.items.length - 1].children.push(list);
        } else {
          stack.length = 0;
          roots.push(list);
        }
        stack.push(list);
      }
      lastItem = item;
    }
    return roots.map(renderList);
  }

  function renderList(list) {
    const tag = list.ordered ? "ol" : "ul";
    const start = list.ordered && list.start !== 1 ? ` start="${list.start}"` : "";
    const items = list.items.map((item) => {
      const text = item.text.join("\n").replace(/\n{2,}/g, "\n\n").trim();
      const body = text ? text.split("\n\n").map((part) => paragraph(part.split("\n"))).join("<br><br>") : "";
      const kids = item.children.map(renderList).join("\n");
      return `<li>${body}${kids ? `\n${kids}\n` : ""}</li>`;
    });
    return `<${tag}${start}>\n${items.join("\n")}\n</${tag}>`;
  }

  // ---------------------------------------------------------------------------
  // Tables: the first row is the header. A |---| row under it sets each
  // column's alignment (:-- left, :-: centre, --: right).

  function table(rows) {
    const cells = rows.map(splitRow);
    let aligns = [];
    let body = cells.slice(1);
    if (cells.length > 1 && cells[1].length && cells[1].every((c) => SEPARATOR_CELL_RE.test(c.trim()))) {
      aligns = cells[1].map((c) => {
        const t = c.trim();
        if (t.startsWith(":") && t.endsWith(":")) return "center";
        if (t.endsWith(":")) return "right";
        if (t.startsWith(":")) return "left";
        return "";
      });
      body = cells.slice(2);
    }
    const width = Math.max(1, ...cells.filter((r, n) => !(aligns.length && n === 1)).map((r) => r.length));
    const row = (r, tag) => {
      const out = [];
      for (let c = 0; c < width; c++) {
        const align = aligns[c] ? ` align="${aligns[c]}"` : "";
        out.push(`<${tag}${align}>${inline((r[c] || "").trim())}</${tag}>`);
      }
      return `<tr>${out.join("")}</tr>`;
    };
    const head = `<thead>\n${row(cells[0], "th")}\n</thead>`;
    const tbody = body.length ? `\n<tbody>\n${body.map((r) => row(r, "td")).join("\n")}\n</tbody>` : "";
    return `<table>\n${head}${tbody}\n</table>`;
  }

  // Splits "| a | b \| c |" into ["a", "b \| c"]: a backslash keeps a pipe in
  // its cell (inline() turns "\|" into "|" later).
  function splitRow(line) {
    let s = line.trim();
    if (s.startsWith("|")) s = s.slice(1);
    const cells = [];
    let cell = "";
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === "\\" && i + 1 < s.length) {
        cell += ch + s[i + 1];
        i++;
      } else if (ch === "|") {
        cells.push(cell);
        cell = "";
      } else {
        cell += ch;
      }
    }
    if (cell.trim() || !cells.length) cells.push(cell);
    return cells;
  }

  // ---------------------------------------------------------------------------
  // Inline: escapes, code, bold and italic. Everything else is text.

  function inline(text, depth) {
    const d = depth || 0;
    const out = [];
    const failed = Object.create(null); // delimiter -> first position a search for it failed from
    let i = 0;
    while (i < text.length) {
      const ch = text[i];

      if (ch === "\\" && i + 1 < text.length && PUNCT.includes(text[i + 1])) {
        out.push(escapeHtml(text[i + 1]));
        i += 2;
        continue;
      }

      if (ch === "`") {
        const run = runLength(text, i, "`");
        const close = findBackticks(text, i + run, run);
        if (close >= 0) {
          let code = text.slice(i + run, close).replace(/\n/g, " ");
          if (code.length > 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim()) code = code.slice(1, -1);
          out.push(`<code>${escapeHtml(code)}</code>`);
          i = close + run;
        } else {
          out.push(escapeHtml(text.slice(i, i + run)));
          i += run;
        }
        continue;
      }

      if ((ch === "*" || ch === "_") && d < MAX_INLINE_DEPTH) {
        const run = runLength(text, i, ch);
        const size = run >= 2 ? 2 : 1;
        const delim = ch.repeat(size);
        const after = text[i + size];
        const before = i > 0 ? text[i - 1] : "";
        const canOpen = after !== undefined && !/\s/.test(after) && !(ch === "_" && isWordChar(before));
        if (canOpen) {
          const from = i + size;
          const close = from >= (failed[delim] ?? Infinity) ? -1 : findClose(text, from, ch, size);
          if (close < 0) {
            failed[delim] = Math.min(failed[delim] ?? Infinity, from);
          } else {
            const tag = size === 2 ? "strong" : "em";
            out.push(`<${tag}>${inline(text.slice(from, close), d + 1)}</${tag}>`);
            i = close + size;
            continue;
          }
        }
        out.push(escapeHtml(text.slice(i, i + run)));
        i += run;
        continue;
      }

      // Plain text up to the next character that might mean something.
      let j = i + 1;
      while (j < text.length && !"\\`*_".includes(text[j])) j++;
      out.push(escapeHtml(text.slice(i, j)));
      i = j;
    }
    return out.join("");
  }

  function isWordChar(c) {
    return Boolean(c) && /[\p{L}\p{N}]/u.test(c);
  }

  function runLength(text, i, ch) {
    let n = 0;
    while (text[i + n] === ch) n++;
    return n;
  }

  function findBackticks(text, from, run) {
    let i = from;
    while (i < text.length) {
      const at = text.indexOf("`", i);
      if (at < 0) return -1;
      const n = runLength(text, at, "`");
      if (n === run) return at;
      i = at + n;
    }
    return -1;
  }

  // The closing delimiter for one that opened just before `from`: a run of
  // the same character, at least `size` long, after something that isn't
  // white space. The last `size` characters of the run close it, so
  // "**a *b***" reads as bold around "a *b*". Escapes and code are skipped.
  function findClose(text, from, ch, size) {
    let i = from;
    while (i < text.length) {
      const c = text[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === "`") {
        const run = runLength(text, i, "`");
        const close = findBackticks(text, i + run, run);
        i = close >= 0 ? close + run : i + run;
        continue;
      }
      if (c === ch) {
        const run = runLength(text, i, ch);
        const end = i + run;
        const prev = text[i - 1];
        const next = text[end];
        const okBefore = i > from && prev !== undefined && !/\s/.test(prev);
        const okAfter = ch !== "_" || !isWordChar(next);
        if (okBefore && okAfter && (run === size || run >= 3)) return end - size;
        i = end;
        continue;
      }
      i++;
    }
    return -1;
  }

  return { toHtml, escapeHtml, MAX_INPUT };
});
