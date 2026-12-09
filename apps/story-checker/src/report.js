/*
 * The Markdown report behind "Copy report" and "Download report".
 *
 * toMarkdown(checked, options) returns the report as a string.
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
    const date = options && options.date ? ` on ${MONTHS[options.date.getMonth()]} ${options.date.getDate()}, ${options.date.getFullYear()}` : "";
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

  return { toMarkdown };
});
