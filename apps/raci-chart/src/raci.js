/*
 * The RACI chart model, the checks, the per-role summary, the exports
 * (CSV, Markdown, and tab-separated text plus an HTML table for "Copy
 * formatted"), the paste import and saving in this browser. Pure functions
 * with no DOM.
 *
 * A chart is:
 *   { name: "", roles: ["Product owner", ...],
 *     tasks: [{ name: "Approve the release", cells: ["A", "R", "", ...] }] }
 * cells has one entry per role: "R", "A", "C", "I" or "".
 *
 * The import knows the column names Jira and Azure DevOps use, from
 * ../shared/import.js (loaded first in the page, required in Node).
 *
 * Projects (../shared/workspace.js, loaded first in the page): the chart is
 * saved under the page's project, and summary, commentItems, pack and
 * readShared give My workspace its summary, the comments their items, the
 * project pack its section and a share link its chart.
 *
 * Runs in the browser (window.Raci) and in Node (require).
 */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  // The workspace (../shared/workspace.js) says which project this page
  // saves to. In Node there's none, so the tests use the "My work" key.
  const api = factory(node ? need("../../shared/import.js") : root.AvinashImport || null, node ? null : root.AvinashWorkspace || null);
  if (node) module.exports = api;
  else root.Raci = Object.assign(root.Raci || {}, api);

  function need(path) {
    try {
      return require(path);
    } catch (e) {
      return null;
    }
  }
})(typeof self !== "undefined" ? self : this, function (Imp, W) {
  "use strict";

  const LETTERS = ["R", "A", "C", "I"];
  const CYCLE = ["", "R", "A", "C", "I"];
  const MEANING = {
    R: "Responsible: does the work",
    A: "Accountable: owns the result and signs it off",
    C: "Consulted: asked for input before it's done",
    I: "Informed: told once it's done",
  };
  const WORDS = { responsible: "R", accountable: "A", consulted: "C", informed: "I" };
  const DEFAULTS = { maxConsulted: 3, maxAccountable: 4 };
  const MAX_ROLES = 30;
  const MAX_TASKS = 300;

  // "My work" keeps the key the tool always used; another project adds its
  // id (avinashba.raci-chart.v1.<id>).
  const STORAGE_KEY = W && typeof W.key === "function" ? W.key("raci-chart") : "avinashba.raci-chart.v1";
  const STORAGE_VERSION = 1;
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;

  // ---------------------------------------------------------------------------
  // Model

  function blankChart() {
    return { name: "", roles: ["Role 1", "Role 2", "Role 3"], tasks: [{ name: "", cells: ["", "", ""] }] };
  }

  function letter(value) {
    const s = String(value == null ? "" : value).trim();
    if (!s) return "";
    const word = WORDS[s.toLowerCase()];
    if (word) return word;
    const up = s.toUpperCase();
    return LETTERS.includes(up) ? up : "";
  }

  // Reads a cell typed or pasted by a person. "A/R" or "RA" become the
  // first letter that counts most: A, then R, then C, then I.
  function readCell(value) {
    const s = String(value == null ? "" : value).trim();
    if (!s) return { value: "", note: null };
    const single = letter(s);
    if (single) return { value: single, note: null };
    const found = (s.toUpperCase().match(/[RACI]/g) || []).filter((x, i, a) => a.indexOf(x) === i);
    if (found.length && /^[RACI\s/,+&-]+$/i.test(s)) {
      const pick = LETTERS.slice().sort((a, b) => rank(a) - rank(b)).find((x) => found.includes(x));
      return { value: pick, note: found.length > 1 ? `“${s}” has more than one letter, so it was read as ${pick}.` : null };
    }
    return { value: "", note: `“${s}” isn't R, A, C or I, so the cell was left blank.` };
  }

  function rank(x) {
    return ["A", "R", "C", "I"].indexOf(x);
  }

  function cycle(value, back) {
    const i = CYCLE.indexOf(letter(value));
    const n = CYCLE.length;
    return CYCLE[(i + (back ? n - 1 : 1)) % n];
  }

  function normalize(chart) {
    const c = isObject(chart) ? chart : {};
    const roles = (Array.isArray(c.roles) ? c.roles : []).slice(0, MAX_ROLES).map((r) => text(r));
    const tasks = (Array.isArray(c.tasks) ? c.tasks : []).slice(0, MAX_TASKS).map((t) => {
      const task = isObject(t) ? t : {};
      const cells = Array.isArray(task.cells) ? task.cells : [];
      return { name: text(task.name), cells: roles.map((_, i) => letter(cells[i])) };
    });
    return { name: text(c.name), roles, tasks };
  }

  function addRole(chart, name) {
    const c = normalize(chart);
    if (c.roles.length >= MAX_ROLES) return c;
    c.roles.push(text(name) || `Role ${c.roles.length + 1}`);
    for (const t of c.tasks) t.cells.push("");
    return c;
  }

  function removeRole(chart, index) {
    const c = normalize(chart);
    if (index < 0 || index >= c.roles.length) return c;
    c.roles.splice(index, 1);
    for (const t of c.tasks) t.cells.splice(index, 1);
    return c;
  }

  function moveRole(chart, index, step) {
    const c = normalize(chart);
    const j = index + step;
    if (index < 0 || j < 0 || index >= c.roles.length || j >= c.roles.length) return c;
    swap(c.roles, index, j);
    for (const t of c.tasks) swap(t.cells, index, j);
    return c;
  }

  function addTask(chart, name) {
    const c = normalize(chart);
    if (c.tasks.length >= MAX_TASKS) return c;
    c.tasks.push({ name: text(name), cells: c.roles.map(() => "") });
    return c;
  }

  function removeTask(chart, index) {
    const c = normalize(chart);
    if (index >= 0 && index < c.tasks.length) c.tasks.splice(index, 1);
    return c;
  }

  function moveTask(chart, index, step) {
    const c = normalize(chart);
    const j = index + step;
    if (index < 0 || j < 0 || index >= c.tasks.length || j >= c.tasks.length) return c;
    swap(c.tasks, index, j);
    return c;
  }

  function setCell(chart, task, role, value) {
    const c = normalize(chart);
    if (c.tasks[task] && role >= 0 && role < c.roles.length) c.tasks[task].cells[role] = letter(value);
    return c;
  }

  // A task row counts once it has a name or at least one letter.
  function isUsed(task) {
    return Boolean(task.name) || task.cells.some(Boolean);
  }

  function taskLabel(chart, i) {
    return chart.tasks[i].name || `Task ${i + 1}`;
  }

  function roleLabel(chart, i) {
    return chart.roles[i] || `Role ${i + 1}`;
  }

  // ---------------------------------------------------------------------------
  // Checks

  // Returns { issues, byTask, ok, counted }. Each issue is
  //   { level: "error" | "warning" | "info", kind, task?, role?, title, text }
  // byTask[i] lists the issues of task i.
  function check(chart, options) {
    const c = normalize(chart);
    const o = Object.assign({}, DEFAULTS, options || {});
    const issues = [];
    const byTask = c.tasks.map(() => []);
    let counted = 0;

    c.tasks.forEach((t, i) => {
      if (!isUsed(t)) return;
      counted++;
      const label = taskLabel(c, i);
      const who = (L) => t.cells.map((x, r) => (x === L ? roleLabel(c, r) : null)).filter(Boolean);
      const a = who("A");
      const r = who("R");
      const cs = who("C");
      const add = (issue) => {
        const full = Object.assign({ task: i }, issue);
        issues.push(full);
        byTask[i].push(full);
      };
      if (!t.name) add({ level: "warning", kind: "no-name", title: `${label} has no name`, text: "Give it a short name, so people know what the letters are for." });
      if (a.length === 0) add({ level: "error", kind: "no-a", title: `${label}: nobody is accountable`, text: "Pick one role to own the result and sign it off. Mark it A." });
      if (a.length > 1) add({ level: "error", kind: "many-a", title: `${label}: ${a.length} roles are accountable`, text: `${joinList(a)} are all A. When everyone owns it, nobody does. Keep one A and make the others R or C.` });
      if (r.length === 0) add({ level: "error", kind: "no-r", title: `${label}: nobody does the work`, text: "Mark at least one role R. If the accountable role also does the work, that's fine, but say who does it." });
      if (cs.length > o.maxConsulted) add({ level: "warning", kind: "many-c", title: `${label}: ${cs.length} roles to consult`, text: `Asking ${joinList(cs)} before every step slows the decision down. Could some of them be I, told afterwards?` });
    });

    const summary = roleSummary(c);
    summary.forEach((s, ri) => {
      if (counted === 0) return;
      if (s.R + s.A === 0) issues.push({ level: "info", kind: "idle-role", role: ri, title: `${roleLabel(c, ri)} doesn't do or own anything`, text: s.C + s.I ? "This role is only consulted or informed. Check whether it belongs on the chart, or should do some of the work." : "This role has no letters at all. Remove it, or give it a part." });
      if (s.A > o.maxAccountable) issues.push({ level: "warning", kind: "busy-role", role: ri, title: `${roleLabel(c, ri)} is accountable for ${s.A} tasks`, text: `That's more than ${o.maxAccountable}, so this role may become a bottleneck. Could someone else own some of them?` });
    });

    const order = { error: 0, warning: 1, info: 2 };
    issues.sort((x, y) => order[x.level] - order[y.level]);
    return { issues, byTask, counted, ok: !issues.some((x) => x.level === "error") };
  }

  // Where to go to fix an issue: the field at fault.
  //   { field: "cell", task, role }  the cell to change: the first A for two
  //                                  A's, the first C for too many C's, and
  //                                  the task's first cell otherwise
  //   { field: "task", task }        the task's name (no name, or no roles)
  //   { field: "role", role }        the role's name, at the top of its column
  //   null                           the issue isn't about one place
  function issueTarget(chart, issue) {
    const c = normalize(chart);
    if (!issue) return null;
    if (Number.isInteger(issue.role) && c.roles[issue.role] !== undefined) return { field: "role", role: issue.role };
    const t = c.tasks[issue.task];
    if (!Number.isInteger(issue.task) || !t) return null;
    if (issue.kind === "no-name" || !c.roles.length) return { field: "task", task: issue.task };
    const first = (L) => t.cells.indexOf(L);
    const role = issue.kind === "many-a" ? first("A") : issue.kind === "many-c" ? first("C") : 0;
    return { field: "cell", task: issue.task, role: Math.max(role, 0) };
  }

  function roleSummary(chart) {
    const c = normalize(chart);
    return c.roles.map((name, ri) => {
      const s = { role: roleLabel(c, ri), R: 0, A: 0, C: 0, I: 0, total: 0 };
      for (const t of c.tasks) {
        const x = t.cells[ri];
        if (x) {
          s[x]++;
          s.total++;
        }
      }
      return s;
    });
  }

  function summaryLine(result) {
    if (!result.counted) return "Add a task to check the chart.";
    const e = result.issues.filter((x) => x.level === "error").length;
    const w = result.issues.filter((x) => x.level === "warning").length;
    if (!e && !w) return `All ${count(result.counted, "task")} have one A and at least one R.`;
    const parts = [];
    if (e) parts.push(count(e, "problem"));
    if (w) parts.push(count(w, "warning"));
    return `${joinList(parts)} in ${count(result.counted, "task")}.`;
  }

  // ---------------------------------------------------------------------------
  // Exports

  function usedTasks(c) {
    return c.tasks.map((t, i) => ({ t, i })).filter((x) => isUsed(x.t));
  }

  function toCSV(chart) {
    const c = normalize(chart);
    const rows = [["Task", ...c.roles.map((_, i) => roleLabel(c, i))]];
    for (const { t, i } of usedTasks(c)) rows.push([taskLabel(c, i), ...t.cells]);
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // Tab-separated rows for the clipboard, so a paste into Excel fills the
  // columns. Tabs and line breaks inside a cell would start a new cell or
  // row, so they become spaces.
  function toTSV(chart) {
    const c = normalize(chart);
    const rows = [["Task", ...c.roles.map((_, i) => roleLabel(c, i))]];
    for (const { t, i } of usedTasks(c)) rows.push([taskLabel(c, i), ...t.cells]);
    return rows.map((r) => r.map(tsvCell).join("\t")).join("\n") + "\n";
  }

  function tsvCell(v) {
    let s = String(v).replace(/[\t\r\n]+/g, " ");
    // A leading =, +, - or @ would run as a formula when pasted into a spreadsheet.
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return s;
  }

  // The colours of the letters on screen, so the meaning survives a paste
  // into Word, Outlook, Confluence, Jira or Teams.
  const HTML_COLOURS = {
    R: { bg: "#E3EEFB", fg: "#1B3F6E" },
    A: { bg: "#FCE3E0", fg: "#9B2C24" },
    C: { bg: "#FFF6DC", fg: "#7A5300" },
    I: { bg: "#EAF5EE", fg: "#1F6E43" },
  };

  // A small HTML fragment of the chart for "Copy formatted". Every piece of
  // text is escaped, and the styles are inline so they survive the paste.
  function toHTML(chart) {
    const c = normalize(chart);
    const box = "border:1px solid #8A94A6;padding:4px 8px;";
    const out = [];
    if (c.name) out.push(`<h3>${escapeHTML(c.name)}</h3>`);
    out.push('<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px;">');
    out.push(`<thead><tr><th style="${box}background:#F4F6F9;text-align:left;">Task</th>${c.roles.map((_, i) => `<th style="${box}background:#F4F6F9;text-align:center;">${escapeHTML(roleLabel(c, i))}</th>`).join("")}</tr></thead>`);
    out.push("<tbody>");
    for (const { t, i } of usedTasks(c)) {
      const cells = t.cells.map((x) => {
        const col = HTML_COLOURS[x];
        return col
          ? `<td style="${box}text-align:center;font-weight:bold;background:${col.bg};color:${col.fg};">${x}</td>`
          : `<td style="${box}"></td>`;
      });
      out.push(`<tr><td style="${box}">${escapeHTML(taskLabel(c, i))}</td>${cells.join("")}</tr>`);
    }
    out.push("</tbody></table>");
    out.push("<p>R = Responsible, A = Accountable, C = Consulted, I = Informed</p>");
    return out.join("");
  }

  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  }

  const KEY_LINE = "R = Responsible, A = Accountable, C = Consulted, I = Informed";

  function toMarkdown(chart) {
    const c = normalize(chart);
    const md = (s) => String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    const lines = [];
    if (c.name) lines.push(`## ${md(c.name)}`, "");
    lines.push(...chartTable(c, md, ":-:"));
    lines.push("", KEY_LINE);
    return lines.join("\n") + "\n";
  }

  // The chart as Markdown table lines: a Task column, then one per role.
  function chartTable(c, md, rule) {
    const lines = [`| Task | ${c.roles.map((_, i) => md(roleLabel(c, i))).join(" | ")} |`];
    lines.push(`| --- | ${c.roles.map(() => rule).join(" | ")} |`);
    for (const { t, i } of usedTasks(c)) lines.push(`| ${md(taskLabel(c, i))} | ${t.cells.join(" | ")} |`);
    return lines;
  }

  // ---------------------------------------------------------------------------
  // Picture: the chart as an SVG for "Download PNG"

  // Splits text into lines of at most `max` characters, breaking at spaces
  // and cutting words longer than a line.
  function wrapLines(value, max) {
    const width = Math.max(1, Math.floor(max) || 1);
    const words = String(value == null ? "" : value).replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    const lines = [];
    let line = "";
    for (let word of words) {
      while (word.length > width) {
        if (line) { lines.push(line); line = ""; }
        lines.push(word.slice(0, width));
        word = word.slice(width);
      }
      if (!word) continue;
      if (!line) line = word;
      else if (line.length + 1 + word.length <= width) line += ` ${word}`;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  }

  // The chart as a standalone SVG string: tasks down the side, roles across
  // the top, each letter in its colour, the chart's name above and the key
  // below. Every piece of text is escaped and long text wraps; the picture
  // grows with the number and length of tasks and roles.
  function chartSvg(chart) {
    const c = normalize(chart);
    const FONT = "Arial, Helvetica, sans-serif";
    const SIZE = 14;
    const LINE = 18;
    const CHAR = 7.4; // a generous average width of a 14px character
    const BOLD = 8.4; // the role names in the header are bold, so wider
    const PAD = 24;
    const CELL_PAD = 8;
    const longestWord = (s) => Math.max(1, ...String(s).split(/\s+/).map((w) => w.length));
    const roles = c.roles.map((_, i) => roleLabel(c, i));
    const tasks = usedTasks(c).map(({ t, i }) => ({ name: taskLabel(c, i), cells: t.cells }));
    const roleChars = roles.map((r) => Math.min(16, Math.max(6, longestWord(r))));
    const roleW = roleChars.map((n) => Math.round(n * BOLD + CELL_PAD * 2));
    const taskChars = Math.min(40, Math.max(22, ...tasks.map((t) => longestWord(t.name))));
    const taskW = Math.round(taskChars * CHAR + CELL_PAD * 2);
    const tableW = taskW + roleW.reduce((a, b) => a + b, 0);
    const width = Math.max(420, tableW + PAD * 2);
    const out = [];
    let y = PAD;
    if (c.name) {
      const lines = wrapLines(c.name, Math.floor((width - PAD * 2) / 10));
      for (const line of lines) {
        y += 22;
        out.push(`<text x="${PAD}" y="${y}" font-family="${FONT}" font-size="18" font-weight="bold" fill="#1D2433">${escapeHTML(line)}</text>`);
      }
      y += 14;
    }
    // Header row
    const headLines = roles.map((r, i) => wrapLines(r, roleChars[i]));
    const headH = Math.max(1, ...headLines.map((l) => l.length)) * LINE + CELL_PAD * 2;
    const rect = (x, ry, w, hgt, fill) => `<rect x="${x}" y="${ry}" width="${w}" height="${hgt}" fill="${fill}" stroke="#8A94A6" stroke-width="1"/>`;
    const textLines = (lines, x, top, anchor, weight, fill) => lines.map((line, k) =>
      `<text x="${x}" y="${top + CELL_PAD + 14 + k * LINE}" font-family="${FONT}" font-size="${SIZE}"${weight ? ` font-weight="${weight}"` : ""} text-anchor="${anchor}" fill="${fill}">${escapeHTML(line)}</text>`).join("");
    let x = PAD;
    out.push(rect(x, y, taskW, headH, "#F4F6F9"));
    out.push(textLines(["Task"], x + CELL_PAD, y, "start", "bold", "#1D2433"));
    x += taskW;
    roles.forEach((_, i) => {
      out.push(rect(x, y, roleW[i], headH, "#F4F6F9"));
      out.push(textLines(headLines[i], x + roleW[i] / 2, y, "middle", "bold", "#1D2433"));
      x += roleW[i];
    });
    y += headH;
    // Task rows
    for (const t of tasks) {
      const lines = wrapLines(t.name, taskChars);
      const rowH = lines.length * LINE + CELL_PAD * 2;
      x = PAD;
      out.push(rect(x, y, taskW, rowH, "#FFFFFF"));
      out.push(textLines(lines, x + CELL_PAD, y, "start", "", "#1D2433"));
      x += taskW;
      roles.forEach((_, i) => {
        const v = t.cells[i];
        const col = HTML_COLOURS[v];
        out.push(rect(x, y, roleW[i], rowH, col ? col.bg : "#FFFFFF"));
        if (col) out.push(`<text x="${x + roleW[i] / 2}" y="${y + rowH / 2 + 5}" font-family="${FONT}" font-size="${SIZE}" font-weight="bold" text-anchor="middle" fill="${col.fg}">${v}</text>`);
        x += roleW[i];
      });
      y += rowH;
    }
    if (!tasks.length) {
      y += 8;
      out.push(`<text x="${PAD}" y="${y + 14}" font-family="${FONT}" font-size="${SIZE}" fill="#596173">No tasks yet.</text>`);
      y += LINE;
    }
    // Key
    y += 12;
    for (const line of wrapLines(KEY_LINE, Math.floor((width - PAD * 2) / CHAR))) {
      y += LINE;
      out.push(`<text x="${PAD}" y="${y}" font-family="${FONT}" font-size="13" fill="#596173">${escapeHTML(line)}</text>`);
    }
    const height = Math.ceil(y + PAD);
    const label = c.name ? `RACI chart: ${c.name}` : "RACI chart";
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHTML(label)}">` +
      `<rect x="0" y="0" width="${width}" height="${height}" fill="#FFFFFF"/>` +
      `<g>${out.join("")}</g></svg>`;
  }

  // ---------------------------------------------------------------------------
  // Projects: the summary under the tool's name on My workspace, what a
  // comment can be about, and the tool's part of the project pack.

  // A few counts in plain words, such as "7 tasks, 5 roles, 3 with problems".
  function summary(chart) {
    const c = normalize(chart);
    const r = check(c);
    if (!r.counted) return c.roles.length ? `No tasks yet, ${count(c.roles.length, "role")}` : "No tasks yet";
    const parts = [count(r.counted, "task"), count(c.roles.length, "role")];
    const bad = r.byTask.filter((list) => list.some((x) => x.level === "error")).length;
    if (bad) parts.push(`${bad} with ${bad === 1 ? "a problem" : "problems"}`);
    return parts.join(", ");
  }

  // Each task in use and each role, as { id, label, target }. The id stays
  // the same when a task or role moves: it's made from the name (lower
  // case, spaces tidied), with "#2", "#3" for a repeated name, and from the
  // place only for a task or role with no name. target is the id of the
  // field src/app.js draws for it.
  function commentItems(chart) {
    const c = normalize(chart);
    const seen = new Map();
    const unique = (id) => {
      const n = (seen.get(id) || 0) + 1;
      seen.set(id, n);
      return n === 1 ? id : `${id}#${n}`;
    };
    const keyOf = (s) => s.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 120);
    const out = [];
    c.tasks.forEach((t, i) => {
      if (!isUsed(t)) return;
      out.push({ id: unique(`task:${keyOf(t.name) || `#${i + 1}`}`), label: `Task: ${taskLabel(c, i)}`, target: `task-${i}` });
    });
    c.roles.forEach((r, i) => {
      out.push({ id: unique(`role:${keyOf(r) || `#${i + 1}`}`), label: `Role: ${roleLabel(c, i)}`, target: `role-${i}` });
    });
    return out;
  }

  // Markdown for the project pack: the chart, the checks and the letters
  // per role. Headings start at ###, there are no links and no HTML, and
  // every name is escaped.
  function packMarkdown(c) {
    const md = (s) => String(s).replace(/\s+/g, " ").replace(/([\\`*_|[\]<>#])/g, "\\$1");
    const r = check(c);
    const out = [];
    out.push(r.counted ? md(summaryLine(r)) : "No tasks yet.", "");
    if (!r.counted && c.roles.length) out.push(`**Roles:** ${c.roles.map((_, i) => md(roleLabel(c, i))).join(", ")}`, "");
    if (r.counted) {
      out.push("### Chart", "", ...chartTable(c, md, "---"), "", KEY_LINE, "");
      out.push("### Checks", "");
      if (!r.issues.length) out.push("Every task has one A and at least one R, and no role looks overloaded.", "");
      else {
        const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
        for (const x of r.issues.slice(0, 50)) out.push(`- **${LEVEL[x.level]}:** ${md(x.title)}. ${md(x.text)}`);
        if (r.issues.length > 50) out.push(`- And ${r.issues.length - 50} more.`);
        out.push("");
      }
      out.push("### Letters per role", "", "| Role | R | A | C | I | Total |", "| --- | --- | --- | --- | --- | --- |");
      for (const s of roleSummary(c)) out.push(`| ${md(s.role)} | ${s.R} | ${s.A} | ${s.C} | ${s.I} | ${s.total} |`);
      out.push("");
    }
    return out.join("\n").replace(/\n+$/, "\n");
  }

  // The project pack: saved is what this tool saved, read back (untrusted).
  // Returns { title, markdown }, or null when there's nothing to show.
  // Never throws.
  function pack(saved) {
    try {
      const c = fromStored(saved);
      if (!c || isBlankWork(c)) return null;
      return { title: c.name, markdown: packMarkdown(c) };
    } catch (e) {
      return null;
    }
  }

  // The work in a share link (untrusted): the chart, or null when it isn't
  // one this tool can open.
  function readShared(data) {
    try {
      return fromStored(data);
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Import from a spreadsheet or CSV

  function parseDelimited(input) {
    const s = String(input == null ? "" : input).replace(/^﻿/, "");
    const first = s.split(/\r?\n/).find((l) => l.trim()) || "";
    const delim = first.includes("\t") ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",";
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && cell === "") quoted = true;
      else if (ch === delim) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim() !== ""));
  }

  // The column that names the tasks: the first column, unless it's called
  // something else (such as Issue key) and another column is called Task,
  // Summary or Title, as in an export from Jira or Azure DevOps.
  const TASK_HEADERS = ["task", "tasks", "task or decision", "decision", "decisions", "activity", "activities", "deliverable", "deliverables", "step", "steps", "work item", "work package"];
  // Columns that describe a task rather than a role: Issue key, Status,
  // Sprint, Due date and the like. One is left out unless it holds R, A, C
  // or I. Owner and Responsible aren't here: a chart may call a role that.
  const INFO_FIELDS = ["id", "type", "status", "priority", "points", "due", "start", "end", "parent", "release", "theme", "notes", "description", "criteria"];
  const INFO_EXTRA = ["assignee", "assigned to", "reporter", "created", "updated", "resolution", "labels", "tags", "issue id", "work item id"];

  function headerKey(cell) {
    return Imp ? Imp.headerKey(cell) : String(cell == null ? "" : cell).trim().toLowerCase();
  }

  function aliasesOf(keys) {
    const out = new Set();
    for (const k of keys) for (const a of (Imp && Imp.FIELD_ALIASES[k]) || []) out.add(a);
    return out;
  }

  const TASK_NAMES = new Set([...TASK_HEADERS, ...aliasesOf(["title"])]);
  const INFO_NAMES = new Set([...aliasesOf(INFO_FIELDS), ...INFO_EXTRA]);

  function taskColumn(header) {
    const keys = header.map(headerKey);
    if (!keys[0] || TASK_NAMES.has(keys[0])) return 0;
    const i = keys.findIndex((k) => TASK_NAMES.has(k));
    return i > 0 ? i : 0;
  }

  // Whether a column's filled cells are all R, A, C, I or their words.
  function holdsLetters(rows, col) {
    const filled = rows.map((r) => r[col] || "").filter(Boolean);
    return filled.length > 0 && filled.every((x) => readCell(x).value && !readCell(x).note);
  }

  // A spreadsheet runs a cell that starts with = + - or @ as a formula, so
  // toCSV puts an apostrophe in front. It comes off again here.
  function cleanCell(cell) {
    const s = String(cell == null ? "" : cell).trim();
    return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
  }

  // The first row names the roles; the task column is the first one, or the
  // one called Task, Summary or Title. Returns { chart, notes } or
  // { chart: null, notes } when nothing usable.
  function importChart(input) {
    const rows = parseDelimited(input).map((r) => r.map(cleanCell));
    const notes = [];
    if (rows.length < 1) return { chart: null, notes: ["There was nothing to import."] };
    const header = rows[0];
    const body = rows.slice(1);
    const taskCol = taskColumn(header);
    const left = [];
    let cols = [];
    header.forEach((h, i) => {
      if (i === taskCol) return;
      if (h && INFO_NAMES.has(headerKey(h)) && !holdsLetters(body, i)) left.push(i);
      else cols.push(i);
    });
    while (cols.length && !header[cols[cols.length - 1]]) cols.pop();
    if (!cols.length) return { chart: null, notes: ["The first row needs the roles, one per column after the task column."] };
    if (left.length) notes.push(`${joinList(left.map((i) => header[i]))} ${left.length === 1 ? "describes" : "describe"} the tasks rather than a role, so ${left.length === 1 ? "it was" : "they were"} left out.`);
    if (cols.length > MAX_ROLES) {
      notes.push(`Only the first ${MAX_ROLES} roles were kept.`);
      cols = cols.slice(0, MAX_ROLES);
    }
    const roles = cols.map((c, i) => header[c] || `Role ${i + 1}`);
    const used = new Set([taskCol, ...cols, ...left]);
    const tasks = [];
    for (const r of body) {
      if (tasks.length >= MAX_TASKS) {
        notes.push(`Only the first ${MAX_TASKS} tasks were kept.`);
        break;
      }
      const name = r[taskCol] || "";
      const cells = cols.map((c, i) => {
        const read = readCell(r[c]);
        if (read.note) notes.push(`${name || `Row ${tasks.length + 2}`}, ${roles[i]}: ${read.note}`);
        return read.value;
      });
      if (r.some((x, i) => x && !used.has(i))) notes.push(`${name || `Row ${tasks.length + 2}`} has more cells than there are roles. The extra cells were left out.`);
      tasks.push({ name, cells });
    }
    if (!tasks.length) notes.push("No task rows were found under the header row.");
    return { chart: normalize({ name: "", roles, tasks }), notes };
  }

  // ---------------------------------------------------------------------------
  // Roles handed over by another tool (../shared/handoff.js), such as the
  // named people in Stakeholder Map: format "lines", one name per line.

  // The names in the text, in order, each once (case doesn't matter).
  function namesFromLines(input) {
    const out = [];
    for (const line of String(input == null ? "" : input).split(/\r\n|\r|\n/)) {
      const name = text(line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ""));
      if (name && !out.some((x) => x.toLowerCase() === name.toLowerCase())) out.push(name);
    }
    return out;
  }

  // Adds each name as a role column unless a role of that name is already
  // there. Returns { chart, added, already, full }: the names added, the
  // names already there, and how many didn't fit under MAX_ROLES.
  function addRoles(chart, names) {
    let c = normalize(chart);
    const added = [];
    const already = [];
    let full = 0;
    for (const name of Array.isArray(names) ? names : []) {
      const n = text(name);
      if (!n) continue;
      const there = c.roles.find((r) => r.toLowerCase() === n.toLowerCase());
      if (there) {
        // Named as the chart has it, not as it came in.
        if (!already.includes(there)) already.push(there);
      } else if (c.roles.length >= MAX_ROLES) full++;
      else {
        c = addRole(c, n);
        added.push(n);
      }
    }
    return { chart: c, added, already, full };
  }

  // The hand-off: the names join the saved chart as roles, or, when there's
  // no saved chart or it's blank (a first visit would only show a sample),
  // they become the roles of a new chart with one empty task.
  // Returns { chart, added, already, full, merged } or null when nothing came in.
  function receiveHandoff(payload, saved) {
    if (!isObject(payload) || payload.format !== "lines") return null;
    const names = namesFromLines(payload.text);
    if (!names.length) return null;
    const base = saved && !isBlankWork(saved) ? normalize(saved) : null;
    const start = base || { name: "", roles: [], tasks: [{ name: "", cells: [] }] };
    return Object.assign(addRoles(start, names), { merged: Boolean(base) });
  }

  // ---------------------------------------------------------------------------
  // Saving in this browser. The storage object is passed in, and every call
  // is wrapped in try/catch: storage can be missing, full or blocked.

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(chart) {
    return JSON.stringify({ version: STORAGE_VERSION, chart: normalize(chart) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    return fromStored(data);
  }

  // The saved value once read: { version, chart } with roles and tasks
  // lists. Returns the chart, tidied and capped, or null.
  function fromStored(data) {
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.chart)) return null;
    if (!Array.isArray(data.chart.roles) || !Array.isArray(data.chart.tasks)) return null;
    return normalize(data.chart);
  }

  function readRaw(storage) {
    try {
      return storage ? storage.getItem(STORAGE_KEY) : null;
    } catch (e) {
      return null;
    }
  }

  function loadWork(storage) {
    if (!storage) return null;
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
    if (raw === null || raw === undefined) return null;
    const chart = parseWork(raw);
    if (!chart) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return chart;
  }

  function saveWork(storage, chart) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(chart));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(chart) {
    return JSON.stringify(normalize(chart)) === JSON.stringify(normalize(blankChart()));
  }

  // Called just before a sample the user has changed is saved over their
  // own chart: copies the saved chart, if it has anything in it, to
  // BACKUP_KEY and returns it (so Undo can bring it back). Returns null
  // when there's nothing worth keeping or storage can't be read.
  function backupSavedWork(storage) {
    if (!storage) return null;
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
    const chart = parseWork(raw);
    if (!chart || isBlankWork(chart)) return null;
    try {
      storage.setItem(BACKUP_KEY, raw);
    } catch (e) {
      // The copy in this tab, kept for Undo, still works.
    }
    return chart;
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example. Saved work that can't be read
  // (damaged, the wrong shape, or from a newer version) gives an empty
  // chart, from "damaged", so the page can say so instead of showing the
  // example as if nothing had been saved.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", chart: normalize(sample.chart), sampleId: sample.id };
    const raw = readRaw(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", chart: saved, sampleId: null };
    if (typeof raw === "string" && raw.trim()) return { from: "damaged", chart: blankChart(), sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", chart: normalize(example.chart), sampleId: example.id };
    return { from: "empty", chart: blankChart(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function text(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 200);
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  function swap(list, i, j) {
    [list[i], list[j]] = [list[j], list[i]];
  }

  function joinList(items) {
    return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  return {
    LETTERS, CYCLE, MEANING, DEFAULTS, MAX_ROLES, MAX_TASKS, STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY,
    blankChart, letter, readCell, cycle, normalize,
    addRole, removeRole, moveRole, addTask, removeTask, moveTask, setCell,
    isUsed, taskLabel, roleLabel, check, issueTarget, roleSummary, summaryLine,
    toCSV, toTSV, toHTML, escapeHTML, toMarkdown, wrapLines, chartSvg, parseDelimited, importChart, cleanCell,
    namesFromLines, addRoles, receiveHandoff,
    summary, commentItems, pack, readShared,
    openStorage, serializeWork, parseWork, fromStored, loadWork, saveWork, isBlankWork, backupSavedWork, startingPoint,
    joinList,
  };
});
