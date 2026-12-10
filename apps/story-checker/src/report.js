/*
 * The reports behind "Copy report", "Copy formatted" and "Download report".
 *
 * toMarkdown(checked, options) returns the report as Markdown.
 * toHtml(checked, options) returns the same report as a small HTML fragment,
 *   for pasting into Word, Outlook, Confluence, Jira or Teams. Every piece of
 *   pasted text in it is escaped, never inserted as HTML.
 * toPlainText(checked, options) returns it as plain text with no Markdown
 *   punctuation, which goes on the clipboard next to the HTML.
 *   checked        the result of checkText() in check.js
 *   options.date   a Date to print in the report. Leave it out and the report
 *                  is the same every time for the same text, which the tests
 *                  rely on.
 *
 * Markdown is plain text with a little punctuation for headings and lists, so
 * the report pastes cleanly into a wiki, a ticket or a chat message.
 */
(function (root, factory) {
  const deps = typeof module === "object" && module.exports ? require("./check.js") : root.StoryChecker;
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StoryChecker = Object.assign(root.StoryChecker || {}, api);
})(typeof self !== "undefined" ? self : this, function (S) {
  "use strict";

  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const SECTIONS = [["problem", "Problems"], ["look", "Worth a look"], ["good", "Good"]];

  function toMarkdown(checked, options) {
    const date = dateText(options);
    const out = ["# Story check", ""];
    if (!checked.stories.length) {
      out.push("No stories to check.");
      return out.join("\n") + "\n";
    }
    out.push(`Checked${date} with Story Checker. ${S.summaryLine(checked.summary)}`, "");
    out.push("These checks are rules, not AI. Treat them as prompts for the refinement conversation, not as a grade.", "");

    for (const r of checked.stories) {
      const s = r.story;
      out.push(`## Story ${s.number}: ${S.displayTitle(s)}`, "", `**${r.verdict.label}**`, "");
      if (s.narrative.text) out.push(`> ${s.narrative.text}`, "");

      if (s.criteria.length) {
        out.push("**Acceptance criteria**", "");
        for (const c of s.criteria) {
          // A scenario keeps its Given/When/Then lines as a nested list.
          out.push(`${c.number}. ${c.lines[0].text}`);
          for (const l of c.lines.slice(1)) out.push(`   - ${l.text}`);
        }
        out.push("");
      }
      if (s.notes.length) {
        out.push("**Notes**", "");
        for (const n of s.notes) out.push(`- ${n.heading ? `${n.heading}: ` : ""}${n.text}`);
        out.push("");
      }

      for (const [severity, heading] of SECTIONS) {
        const list = r.findings.filter((f) => f.severity === severity);
        if (!list.length) continue;
        out.push(`### ${heading}`, "");
        for (const f of list) {
          const where = f.where.length ? ` (${f.where.join(", ")})` : "";
          const tryThis = f.suggestion ? ` Try this: ${f.suggestion}` : "";
          out.push(`- **${f.title}**${where}. ${f.reason}${tryThis}`);
        }
        out.push("");
      }

      out.push("### INVEST", "", "| Quality | Looks | Why |", "| --- | --- | --- |");
      for (const q of r.invest) out.push(`| ${q.name} | ${q.ok ? "Looks fine" : "Worth a look"} | ${cell(q.reason)} |`);
      out.push("");
    }

    out.push("---", "", "Made with Story Checker, a free tool by Avinash Palakurthy: https://avinashba.com/");
    return out.join("\n") + "\n";
  }

  // Table cells can't contain a pipe or a line break.
  function cell(text) {
    return String(text).replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
  }

  // ---------------------------------------------------------------------------
  // Formatted copy

  // Borders and a shaded header row, so the tables read as tables wherever
  // they're pasted. Nothing else needs a style.
  const TABLE = ' style="border-collapse:collapse"';
  const TH = ' style="border:1px solid #999;padding:4px 8px;text-align:left;background:#f2f2f2"';
  const TD = ' style="border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top"';

  function toHtml(checked, options) {
    const out = ["<div>", "<h1>Story check</h1>"];
    if (!checked.stories.length) {
      out.push("<p>No stories to check.</p>", "</div>");
      return out.join("\n");
    }
    out.push(`<p>${esc(`Checked${dateText(options)} with Story Checker. ${S.summaryLine(checked.summary)}`)}</p>`);
    out.push("<p>These checks are rules, not AI. Treat them as prompts for the refinement conversation, not as a grade.</p>");
    out.push(`<table${TABLE}>`, `<tr><th${TH}>Story</th><th${TH}>Verdict</th><th${TH}>Problems</th><th${TH}>Worth a look</th></tr>`);
    for (const r of checked.stories) {
      out.push(`<tr><td${TD}>${esc(`${r.story.number}. ${S.displayTitle(r.story)}`)}</td><td${TD}>${esc(r.verdict.label)}</td><td${TD}>${r.counts.problem}</td><td${TD}>${r.counts.look}</td></tr>`);
    }
    out.push("</table>");

    for (const r of checked.stories) {
      const s = r.story;
      out.push(`<h2>${esc(`Story ${s.number}: ${S.displayTitle(s)}`)}</h2>`, `<p><strong>${esc(r.verdict.label)}</strong></p>`);
      if (s.narrative.text) out.push(`<blockquote>${esc(s.narrative.text)}</blockquote>`);
      if (s.criteria.length) {
        out.push("<p><strong>Acceptance criteria</strong></p>", "<ol>");
        for (const c of s.criteria) out.push(`<li>${c.lines.map(stepHtml).join("<br>")}</li>`);
        out.push("</ol>");
      }
      if (s.notes.length) {
        out.push("<p><strong>Notes</strong></p>", "<ul>");
        for (const n of s.notes) out.push(`<li>${esc(`${n.heading ? `${n.heading}: ` : ""}${n.text}`)}</li>`);
        out.push("</ul>");
      }
      for (const [severity, heading] of SECTIONS) {
        const list = r.findings.filter((f) => f.severity === severity);
        if (!list.length) continue;
        out.push(`<h3>${esc(heading)}</h3>`, "<ul>");
        for (const f of list) {
          const where = f.where.length ? ` (${f.where.join(", ")})` : "";
          const tryThis = f.suggestion ? ` <em>Try this:</em> ${esc(f.suggestion)}` : "";
          out.push(`<li><strong>${esc(f.title)}</strong>${esc(`${where}. ${f.reason}`)}${tryThis}</li>`);
        }
        out.push("</ul>");
      }
      out.push("<h3>INVEST</h3>", `<table${TABLE}>`, `<tr><th${TH}>Quality</th><th${TH}>Looks</th><th${TH}>Why</th></tr>`);
      for (const q of r.invest) out.push(`<tr><td${TD}>${esc(q.name)}</td><td${TD}>${q.ok ? "Looks fine" : "Worth a look"}</td><td${TD}>${esc(q.reason)}</td></tr>`);
      out.push("</table>");
    }
    out.push('<p>Made with Story Checker, a free tool by Avinash Palakurthy: <a href="https://avinashba.com/">https://avinashba.com/</a></p>', "</div>");
    return out.join("\n");
  }

  // One Given/When/Then line, with its keyword in bold.
  function stepHtml(line) {
    const k = line.keyword;
    if (k && line.text.startsWith(k)) return `<strong>${esc(k)}</strong>${esc(line.text.slice(k.length))}`;
    return esc(line.text);
  }

  function toPlainText(checked, options) {
    const out = ["Story check", ""];
    if (!checked.stories.length) {
      out.push("No stories to check.");
      return out.join("\n") + "\n";
    }
    out.push(`Checked${dateText(options)} with Story Checker. ${S.summaryLine(checked.summary)}`, "");
    out.push("These checks are rules, not AI. Treat them as prompts for the refinement conversation, not as a grade.", "");
    for (const r of checked.stories) {
      const s = r.story;
      out.push(`Story ${s.number}: ${S.displayTitle(s)}`, r.verdict.label, "");
      if (s.narrative.text) out.push(`"${s.narrative.text}"`, "");
      if (s.criteria.length) {
        out.push("Acceptance criteria:");
        for (const c of s.criteria) {
          out.push(`${c.number}. ${c.lines[0].text}`);
          for (const l of c.lines.slice(1)) out.push(`   ${l.text}`);
        }
        out.push("");
      }
      if (s.notes.length) {
        out.push("Notes:");
        for (const n of s.notes) out.push(`- ${n.heading ? `${n.heading}: ` : ""}${n.text}`);
        out.push("");
      }
      for (const [severity, heading] of SECTIONS) {
        const list = r.findings.filter((f) => f.severity === severity);
        if (!list.length) continue;
        out.push(`${heading}:`);
        for (const f of list) {
          const where = f.where.length ? ` (${f.where.join(", ")})` : "";
          const tryThis = f.suggestion ? ` Try this: ${f.suggestion}` : "";
          out.push(`- ${f.title}${where}. ${f.reason}${tryThis}`);
        }
        out.push("");
      }
      out.push("INVEST:");
      for (const q of r.invest) out.push(`- ${q.name}: ${q.ok ? "looks fine" : "worth a look"}. ${q.reason}`);
      out.push("");
    }
    out.push("Made with Story Checker, a free tool by Avinash Palakurthy: https://avinashba.com/");
    return out.join("\n") + "\n";
  }

  function dateText(options) {
    return options && options.date ? ` on ${MONTHS[options.date.getMonth()]} ${options.date.getDate()}, ${options.date.getFullYear()}` : "";
  }

  // Pasted text becomes text in the HTML, never markup.
  function esc(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  return { toMarkdown, toHtml, toPlainText, escapeHtml: esc };
});
