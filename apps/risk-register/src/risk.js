/*
 * Risk Register: the model, scoring, heat map counts, checks, exports and
 * saving in this browser. Pure functions with no DOM, so Node can test them.
 *
 * A register is { name, risks: [...] }. Each risk has a title, a cause,
 * likelihood and impact from 1 to 5 (or null: not rated yet), an owner, a
 * response (avoid, reduce, transfer or accept), an action, a due date
 * (YYYY-MM-DD or empty) and a status (open or closed).
 * Score = likelihood x impact, or null while either isn't rated.
 *
 * It also reads rows brought in through the import panel
 * (../shared/import.js): IMPORT_FIELDS, importRisks and mergeImport.
 *
 * Projects (see ../shared/workspace.js): the register is saved under the
 * page's project, workInfo(reg) is its title and summary for My workspace,
 * commentItems(reg) the risks a comment can be about, and pack(saved) the
 * register for the project pack.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Risk = Object.assign(root.Risk || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const TOOL_ID = "risk-register";
  // On a tool page the key belongs to the page's project (../shared/workspace.js
  // loads first); "My work" and Node use the key the tool has always used.
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" && AvinashWorkspace && typeof AvinashWorkspace.key === "function"
    ? AvinashWorkspace.key(TOOL_ID) : "avinashba.risk-register.v1";
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  const STORAGE_VERSION = 1;
  const MAX_RISKS = 200;
  const RESPONSES = ["avoid", "reduce", "transfer", "accept"];
  const RESPONSE_LABEL = { avoid: "Avoid", reduce: "Reduce", transfer: "Transfer", accept: "Accept", "": "Not chosen" };
  const STATUSES = ["open", "closed"];
  const STATUS_LABEL = { open: "Open", closed: "Closed" };
  const BANDS = [
    { id: "low", label: "Low", min: 1, max: 4 },
    { id: "medium", label: "Medium", min: 5, max: 9 },
    { id: "high", label: "High", min: 10, max: 16 },
    { id: "critical", label: "Critical", min: 20, max: 25 },
  ];
  // A risk without a likelihood or an impact yet, as a template leaves it.
  const UNRATED = { id: "unrated", label: "Not rated", min: null, max: null };
  const LIKELIHOOD_WORDS = ["", "Rare", "Unlikely", "Possible", "Likely", "Almost certain"];
  const IMPACT_WORDS = ["", "Minor", "Moderate", "Significant", "Major", "Severe"];

  // ---------------------------------------------------------------------------
  // Model

  function blankRisk() {
    return { title: "", cause: "", likelihood: 3, impact: 3, owner: "", response: "", action: "", due: "", status: "open" };
  }

  function blankRegister() {
    return { name: "", risks: [blankRisk()] };
  }

  // 1 to 5. Blank (null or "") means not rated yet; anything else that
  // isn't 1 to 5 falls back to 3.
  function rating(v) {
    if (v === null || v === "") return null;
    const n = Math.round(Number(v));
    return n >= 1 && n <= 5 ? n : 3;
  }

  function isRated(risk) {
    return rating(risk.likelihood) !== null && rating(risk.impact) !== null;
  }

  function normalizeRisk(r) {
    const x = isObject(r) ? r : {};
    const response = String(x.response || "").toLowerCase().trim();
    const status = String(x.status || "").toLowerCase().trim();
    return {
      title: text(x.title),
      cause: longText(x.cause),
      likelihood: rating(x.likelihood),
      impact: rating(x.impact),
      owner: text(x.owner),
      response: RESPONSES.includes(response) ? response : "",
      action: longText(x.action),
      due: validDate(x.due) ? String(x.due) : "",
      status: STATUSES.includes(status) ? status : "open",
    };
  }

  function normalize(reg) {
    const x = isObject(reg) ? reg : {};
    const risks = Array.isArray(x.risks) ? x.risks.slice(0, MAX_RISKS).map(normalizeRisk) : [];
    return { name: text(x.name), risks };
  }

  function addRisk(reg) {
    const r = normalize(reg);
    if (r.risks.length < MAX_RISKS) r.risks.push(blankRisk());
    return r;
  }

  function removeRisk(reg, i) {
    const r = normalize(reg);
    r.risks.splice(i, 1);
    return r;
  }

  function moveRisk(reg, i, dir) {
    const r = normalize(reg);
    const j = i + dir;
    if (i < 0 || j < 0 || i >= r.risks.length || j >= r.risks.length) return r;
    [r.risks[i], r.risks[j]] = [r.risks[j], r.risks[i]];
    return r;
  }

  function updateRisk(reg, i, field, value) {
    const r = normalize(reg);
    if (!r.risks[i]) return r;
    r.risks[i] = normalizeRisk({ ...r.risks[i], [field]: value });
    return r;
  }

  // ---------------------------------------------------------------------------
  // Scoring

  function score(risk) {
    const l = rating(risk.likelihood);
    const i = rating(risk.impact);
    return l === null || i === null ? null : l * i;
  }

  function band(s) {
    if (s === null || s === undefined) return UNRATED;
    return BANDS.find((b) => s >= b.min && s <= b.max) || BANDS[0];
  }

  function riskBand(risk) {
    return band(score(risk));
  }

  function isSerious(risk) {
    const s = score(risk);
    return s !== null && s >= 10;
  }

  function filterRisks(risks, status) {
    const list = Array.isArray(risks) ? risks : [];
    return status === "open" || status === "closed" ? list.filter((r) => r.status === status) : list.slice();
  }

  // grid[l-1][i-1] = number of risks with that likelihood and impact.
  // Risks that aren't rated yet aren't on the grid.
  function heatCounts(risks) {
    const grid = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
    for (const r of risks) if (isRated(r)) grid[rating(r.likelihood) - 1][rating(r.impact) - 1] += 1;
    return grid;
  }

  function bandCounts(risks) {
    const out = { low: 0, medium: 0, high: 0, critical: 0 };
    for (const r of risks) if (isRated(r)) out[riskBand(r).id] += 1;
    return out;
  }

  function unratedCount(risks) {
    return (Array.isArray(risks) ? risks : []).filter((r) => !isRated(r)).length;
  }

  // "3 risks: 1 critical, 0 high, 1 medium, 0 low, 1 not rated"
  function bandSummary(risks) {
    const bc = bandCounts(risks);
    const n = unratedCount(risks);
    return `${bc.critical} critical, ${bc.high} high, ${bc.medium} medium, ${bc.low} low${n ? `, ${n} not rated` : ""}`;
  }

  // Highest score first; ties by impact, then by earlier due date, then by
  // their order in the register. Risks that aren't rated come last. Each
  // entry keeps its index.
  function ranked(risks) {
    const n = (v) => (v === null || v === undefined ? -1 : v);
    return risks
      .map((risk, index) => ({ risk, index, score: score(risk), band: riskBand(risk) }))
      .sort((a, b) =>
        n(b.score) - n(a.score) ||
        n(rating(b.risk.impact)) - n(rating(a.risk.impact)) ||
        dueOrder(a.risk.due) - dueOrder(b.risk.due) ||
        a.index - b.index);
  }

  function dueOrder(d) {
    return validDate(d) ? Date.parse(d) : Infinity;
  }

  // ---------------------------------------------------------------------------
  // Checks. Only open risks are checked: a closed risk needs nothing more.

  function check(reg, today) {
    const r = normalize(reg);
    const now = validDate(today) ? today : "";
    const issues = [];
    const byRisk = r.risks.map(() => []);
    const add = (i, issue) => {
      issues.push({ ...issue, index: i });
      byRisk[i].push(issue);
    };
    r.risks.forEach((risk, i) => {
      const name = label(risk, i);
      if (!risk.title) add(i, { level: "info", kind: "no-title", title: `Risk ${i + 1} has no title`, text: "Give it a short title so it's easy to find in the list and the exports." });
      if (risk.status !== "open") return;
      if (!isRated(risk)) {
        const missing = [rating(risk.likelihood) === null && "likelihood", rating(risk.impact) === null && "impact"].filter(Boolean);
        add(i, { level: "warning", kind: "not-rated", title: `${name} isn't rated yet`, text: `Choose its ${missing.join(" and ")}, so it gets a score and a place on the heat map.` });
      }
      const b = riskBand(risk);
      if (isSerious(risk)) {
        const missing = [!risk.owner && "owner", !risk.action && "action"].filter(Boolean);
        if (missing.length) add(i, { level: "error", kind: "no-owner-action", title: `${name} is ${b.label.toLowerCase()} but has no ${missing.join(" or ")}`, text: `A ${b.label.toLowerCase()} risk (score ${score(risk)}) needs ${missing.map((m) => `an ${m}`).join(" and ")}, so someone is clearly looking after it.` });
        if (risk.response === "accept") add(i, { level: "warning", kind: "accepted-high", title: `${name} is ${b.label.toLowerCase()} and accepted`, text: `Accepting a risk that scores ${score(risk)} means living with it. Check that the right person has agreed, or choose to avoid, reduce or transfer it.` });
      }
      if (now && risk.due && risk.due < now) add(i, { level: "warning", kind: "overdue", title: `${name}: the action is overdue`, text: `It was due on ${formatDate(risk.due)}, ${days(risk.due, now)} ago. Finish it, set a new date, or close the risk if it has passed.` });
      if (risk.action && !risk.due) add(i, { level: "info", kind: "no-due", title: `${name}: the action has no due date`, text: "A date makes it easy to see when the action is late." });
      if (!risk.response) add(i, { level: "info", kind: "no-response", title: `${name}: no response chosen`, text: "Choose whether to avoid, reduce, transfer or accept it." });
    });
    const order = { error: 0, warning: 1, info: 2 };
    issues.sort((a, b) => order[a.level] - order[b.level] || a.index - b.index);
    return { issues, byRisk, counted: r.risks.length };
  }

  // The field that fixes a check, so "Go to" can put the cursor there.
  const FIX_FIELD = { "no-title": "title", "accepted-high": "response", "no-response": "response", overdue: "due", "no-due": "due" };
  const FIELD_NAME = { title: "the title", owner: "the owner", action: "the action", due: "the due date", response: "the response", likelihood: "the likelihood", impact: "the impact" };

  function fixField(issue, risk) {
    if (!issue) return "title";
    if (issue.kind === "no-owner-action") return risk && !text(risk.owner) ? "owner" : "action";
    if (issue.kind === "not-rated") return risk && rating(risk.likelihood) !== null ? "impact" : "likelihood";
    return FIX_FIELD[issue.kind] || "title";
  }

  function summaryLine(result) {
    if (!result.counted) return "No risks yet";
    const n = (level) => result.issues.filter((x) => x.level === level).length;
    const e = n("error");
    const w = n("warning");
    if (!e && !w) return `${plural(result.counted, "risk")}, no problems found`;
    return [e && plural(e, "problem"), w && plural(w, "warning")].filter(Boolean).join(" and ") + " to look at";
  }

  function days(from, to) {
    const n = Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
    return plural(n, "day");
  }

  // ---------------------------------------------------------------------------
  // Exports. They list the risks in ranked order. The CSV also has each
  // risk's number in the register (Risk no.), so it reads back in, through
  // the import panel, in the register's own order.

  const COLUMNS = ["Rank", "Risk", "Cause", "Likelihood", "Impact", "Score", "Band", "Owner", "Response", "Action", "Due", "Status"];
  const CSV_COLUMNS = [...COLUMNS, "Risk no."];

  // Each row ends with the risk's number in the whole register, which only
  // the CSV shows.
  function rows(reg, status) {
    const r = normalize(reg);
    const num = (v) => (v === null ? "" : String(v));
    return ranked(filterRisks(r.risks, status)).map((x, n) => {
      const at = r.risks.indexOf(x.risk);
      return [
        String(n + 1), label(x.risk, at), x.risk.cause, num(x.risk.likelihood), num(x.risk.impact),
        num(x.score), x.band.label, x.risk.owner, RESPONSE_LABEL[x.risk.response], x.risk.action, x.risk.due, STATUS_LABEL[x.risk.status],
        String(at + 1),
      ];
    });
  }

  function tableRows(reg, status) {
    return rows(reg, status).map((row) => row.slice(0, COLUMNS.length));
  }

  function toCSV(reg, status) {
    return [CSV_COLUMNS, ...rows(reg, status)].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  // Which risks the export includes, said in words.
  function includeNote(reg, status) {
    const r = normalize(reg);
    const open = filterRisks(r.risks, "open").length;
    const closed = filterRisks(r.risks, "closed").length;
    if (status === "open") return `The export includes the open risks only: ${plural(open, "risk")}${closed ? `, leaving out ${plural(closed, "closed risk")}` : ""}.`;
    if (status === "closed") return `The export includes the closed risks only: ${plural(closed, "risk")}${open ? `, leaving out ${plural(open, "open risk")}` : ""}.`;
    return `The export includes every risk: ${plural(open, "open risk")} and ${plural(closed, "closed risk")}.`;
  }

  // "Copy formatted": the ranked risks as a table that keeps its borders,
  // header row and band colours in Word, Outlook, Confluence, Jira and
  // Teams, and as tab-separated rows that paste into Excel columns.
  const BAND_STYLE = { low: "#EAF5EE;color:#1F6E43", medium: "#FFF6DC;color:#7A5300", high: "#FDE2CF;color:#8A3B00", critical: "#FCEDEB;color:#9B2C24", unrated: "#EEF1F5;color:#596173" };
  const CELL = "border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top";

  function toHTMLTable(reg, status) {
    const r = normalize(reg);
    const list = filterRisks(r.risks, status);
    const out = [`<h2>${esc(r.name || "Risk register")}</h2>`,
      `<p>${esc(`${plural(list.length, "risk")}${status === "open" || status === "closed" ? ` (${status} only)` : ""}: ${bandSummary(list)}.`)}</p>`,
      '<table style="border-collapse:collapse">',
      `<thead><tr>${COLUMNS.map((c) => `<th style="${CELL};background:#eef2f7">${esc(c)}</th>`).join("")}</tr></thead>`, "<tbody>"];
    const bands = ranked(list).map((x) => x.band.id);
    tableRows(r, status).forEach((row, n) => {
      const colour = `;background:${BAND_STYLE[bands[n]]}`;
      out.push(`<tr>${row.map((v, i) => `<td style="${CELL}${i === 5 || i === 6 ? colour : ""}">${esc(v).replace(/\n/g, "<br>")}</td>`).join("")}</tr>`);
    });
    out.push("</tbody>", "</table>");
    return out.join("\n") + "\n";
  }

  function toTSV(reg, status) {
    return [COLUMNS, ...tableRows(reg, status)].map((r) => r.map(tsvCell).join("\t")).join("\r\n") + "\r\n";
  }

  function tsvCell(v) {
    const s = String(v == null ? "" : v).replace(/[\t\r\n]+/g, " ").trim();
    return /^[=+\-@]/.test(s) ? `'${s}` : s;
  }

  // What the Download button saves. The CSV starts with a byte order mark
  // so Excel reads accents and dashes as UTF-8; the copy in the box doesn't.
  function exportFile(reg, format, status, today) {
    const r = normalize(reg);
    const name = String(r.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "risk-register";
    if (format === "md") return { text: toMarkdown(r, status, today), type: "text/markdown;charset=utf-8", name: `${name}.md` };
    return { text: `\uFEFF${toCSV(r, status)}`, type: "text/csv;charset=utf-8", name: `${name}.csv` };
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function csvCell(v) {
    let s = String(v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // level is the heading level of the register's name (1 by default); the
  // checks are one level below it. The project pack passes 3 and leaves the
  // name out (noTitle), because the pack shows it above the table.
  function toMarkdown(reg, status, today, level, noTitle) {
    const r = normalize(reg);
    const list = filterRisks(r.risks, status);
    const top = "#".repeat(level >= 1 && level <= 5 ? Math.round(level) : 1);
    const out = noTitle ? [] : [`${top} ${mdText(r.name) || "Risk register"}`, ""];
    out.push(`${plural(list.length, "risk")}${status === "open" || status === "closed" ? ` (${status} only)` : ""}: ${bandSummary(list)}.`, "");
    out.push("| " + COLUMNS.map(mdCell).join(" | ") + " |");
    out.push("|" + COLUMNS.map((c) => (["Rank", "Likelihood", "Impact", "Score"].includes(c) ? " ---: " : " --- ")).join("|") + "|");
    for (const row of tableRows(r, status)) out.push("| " + row.map(mdCell).join(" | ") + " |");
    const res = check(r, today);
    const shown = res.issues.filter((x) => x.level !== "info" && list.includes(r.risks[x.index]));
    if (shown.length) {
      out.push("", `${noTitle ? top : `${top}#`} Checks`, "");
      for (const x of shown) out.push(`- ${x.level === "error" ? "Problem" : "Warning"}: ${mdText(x.title)}`);
    }
    return out.join("\n") + "\n";
  }

  function mdCell(v) {
    return mdText(v).replace(/\|/g, "\\|") || " ";
  }

  function mdText(v) {
    return String(v == null ? "" : v).replace(/\s*\n\s*/g, " ").replace(/([\\`*_[\]<>#])/g, "\\$1").trim();
  }

  // ---------------------------------------------------------------------------
  // Import: rows pasted from a spreadsheet, Jira or Azure DevOps, or this
  // tool's own CSV, read by the import panel in ../shared/import.js. The
  // panel matches columns to these fields; importRisks turns its records
  // into risks; mergeImport adds them to the register or replaces it.

  const IMPORT_FIELDS = [
    { key: "title", label: "Risk", aliases: ["risk", "risk title", "risk name", "title", "summary"], required: true },
    { key: "description", label: "Cause or description", aliases: ["cause", "description", "risk cause", "details", "trigger"] },
    { key: "likelihood", label: "Likelihood", aliases: ["likelihood", "probability", "chance", "likelihood rating", "probability rating"] },
    { key: "impact", label: "Impact", aliases: ["impact", "severity", "consequence", "impact rating", "priority"] },
    { key: "owner", label: "Owner", aliases: ["owner", "risk owner", "action owner"] },
    { key: "response", label: "Response", aliases: ["response", "strategy", "response strategy", "risk response", "treatment", "approach"] },
    { key: "action", label: "Action", aliases: ["action", "actions", "mitigation", "mitigation plan", "mitigation action", "action plan", "contingency plan", "plan"] },
    { key: "due", label: "Due date", aliases: ["due", "due date", "action due", "target date", "review date", "deadline"] },
    { key: "status", label: "Status", aliases: ["status", "state"] },
    { key: "order", label: "Risk no.", aliases: ["risk no.", "risk no", "risk number"] },
  ];

  // Words for a response, by how they start: "Mitigate" is reduce, "Share"
  // is transfer, "Tolerate" is accept. Anything else is left to choose.
  const RESPONSE_WORDS = [
    ["avoid", /^(avoid|eliminat|terminat|prevent|remove the cause)/],
    ["reduce", /^(reduc|mitigat|control|treat|lessen|minimi[sz]|lower)/],
    ["transfer", /^(transfer|shar|insur|outsourc|contract out)/],
    ["accept", /^(accept|tolerat|retain|retention|live with|monitor|watch)/],
  ];

  function readResponse(v) {
    const s = String(v == null ? "" : v).trim().toLowerCase();
    if (!s) return "";
    const hit = RESPONSE_WORDS.find(([, re]) => re.test(s));
    return hit ? hit[0] : "";
  }

  // Closed, done, resolved and the like close a risk; anything else
  // (Open, Active, In progress, To do) leaves it open.
  function readStatus(v) {
    const s = String(v == null ? "" : v).trim().toLowerCase();
    return /^(closed?|done|resolved|complete|completed|finished|mitigated|retired|cancell?ed|removed|expired|inactive|no longer)/.test(s) ? "closed" : "open";
  }

  // A due date as Excel, Jira or Azure DevOps writes it: 2027-01-15,
  // 15 Jan 2027, Jan 15, 2027, 15/Jan/27 3:00 PM (Jira), 1/15/2027 12:00:00 AM
  // (Azure DevOps). A slash date is month/day/year unless the first number is
  // over 12. Returns YYYY-MM-DD, or "" when it can't be read.
  const MONTHS_SHORT = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

  function readDate(v) {
    const s = String(v == null ? "" : v).trim().replace(/[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:[AaPp][Mm])?(?:Z|[+-]\d{2}:?\d{2})?$/, "").trim();
    if (!s) return "";
    const ymd = (y, m, d) => {
      const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      return validDate(iso) ? iso : "";
    };
    const year = (y) => (String(y).length === 2 ? 2000 + Number(y) : Number(y));
    const month = (name) => MONTHS_SHORT.indexOf(String(name).slice(0, 3).toLowerCase()) + 1;
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) return ymd(m[1], m[2], m[3]);
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      return a > 12 ? ymd(year(m[3]), b, a) : ymd(year(m[3]), a, b);
    }
    m = s.match(/^(\d{1,2})[\s/.-]+([A-Za-z]{3,9})\.?,?[\s/.-]+(\d{2}|\d{4})$/);
    if (m && month(m[2])) return ymd(year(m[3]), month(m[2]), m[1]);
    m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
    if (m && month(m[1])) return ymd(m[3], month(m[1]), m[2]);
    return "";
  }

  // A likelihood or an impact from 1 to 5, read by readLevel from
  // ../shared/import.js (numbers, High/Medium/Low, percentages). A bare
  // number from 6 to 100 is a percentage, as Azure DevOps writes a risk's
  // probability. Returns null when there's nothing to read.
  function readRating(v, readLevel) {
    const s = String(v == null ? "" : v).trim();
    if (!s) return null;
    const level = typeof readLevel === "function" ? readLevel : null;
    let n = level ? level(s, 5) : null;
    if (n === null && /^\d+(?:\.\d+)?$/.test(s) && Number(s) > 5 && Number(s) <= 100 && level) n = level(`${s}%`, 5);
    if (n === null && /^[1-5]$/.test(s)) n = Number(s);
    return n;
  }

  // A leading apostrophe was added on export to stop a spreadsheet running
  // the cell as a formula; it comes off again here.
  function cell(v) {
    return String(v == null ? "" : v).replace(/^'(?=[=+\-@])/, "");
  }

  // Records (from the panel's toRecords) to risks. Rows with a Risk no.
  // are put in that order, so this tool's own CSV comes back in register
  // order rather than ranked. Returns the risks and what couldn't be read.
  function importRisks(records, readLevel) {
    const list = (Array.isArray(records) ? records : []).map((rec, k) => {
      const n = Number(String((rec && rec.order) || "").replace(/[^\d.]/g, ""));
      return { rec: rec || {}, k, order: n > 0 ? n : Infinity };
    });
    if (list.some((x) => x.order !== Infinity)) list.sort((a, b) => a.order - b.order || a.k - b.k);
    let unrated = 0;
    let badDates = 0;
    const risks = list.map(({ rec }) => {
      const due = readDate(cell(rec.due));
      if (String(rec.due || "").trim() && !due) badDates++;
      const risk = normalizeRisk({
        title: cell(rec.title),
        cause: cell(rec.description),
        likelihood: readRating(rec.likelihood, readLevel),
        impact: readRating(rec.impact, readLevel),
        // Azure DevOps writes people as "Sam Lee <sam@example.com>".
        owner: cell(rec.owner).replace(/\s*<[^<>]*>\s*$/, ""),
        response: readResponse(rec.response),
        action: cell(rec.action),
        due,
        status: readStatus(rec.status),
      });
      if (!isRated(risk)) unrated++;
      return risk;
    });
    return { risks, unrated, badDates };
  }

  function isBlankRisk(r) {
    return JSON.stringify(normalizeRisk(r)) === JSON.stringify(blankRisk());
  }

  // "add" puts the risks after the ones there are (a register with nothing
  // filled in yet is replaced); "replace" swaps them in. The name stays.
  // Stops at MAX_RISKS and says how many were left out.
  function mergeImport(reg, risks, mode) {
    const r = normalize(reg);
    const incoming = (Array.isArray(risks) ? risks : []).map(normalizeRisk);
    const keep = mode === "replace" || r.risks.every(isBlankRisk) ? [] : r.risks;
    const room = Math.max(0, MAX_RISKS - keep.length);
    const added = Math.min(room, incoming.length);
    return { register: { name: r.name, risks: keep.concat(incoming.slice(0, added)) }, added, over: incoming.length - added };
  }

  // What the panel says after an import.
  function importMessage(res, mode, skipped) {
    const what = plural(res.added, "risk");
    const parts = [mode === "replace" ? `Replaced your register with ${what}. Undo brings back what you had.` : `Added ${what}. Undo takes them out again.`];
    if (res.over) parts.push(`${plural(res.over, "risk")} didn't fit: a register can have up to ${MAX_RISKS}.`);
    if (res.unrated) parts.push(`${res.unrated === 1 ? "1 isn't" : `${res.unrated} aren't`} rated yet: choose a likelihood and an impact.`);
    if (res.badDates) parts.push(`${plural(res.badDates, "due date")} couldn't be read and ${res.badDates === 1 ? "was" : "were"} left blank.`);
    if (skipped) parts.push(`${plural(skipped, "row")} without a risk ${skipped === 1 ? "was" : "were"} skipped.`);
    return parts.join(" ");
  }

  // A template's register: the user's own work from the start, so it has no
  // dates to set. Its likelihoods and impacts are left blank to be rated.
  function templateRegister(template) {
    const reg = isObject(template) && isObject(template.register) ? template.register : {};
    return normalize(reg);
  }

  // ---------------------------------------------------------------------------
  // Saving in this browser. Every call is wrapped in try/catch: storage can
  // be missing, full or blocked.

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(reg) {
    return JSON.stringify({ version: STORAGE_VERSION, register: normalize(reg) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    return workFrom(data);
  }

  // The register in a value as it's stored ({ version, register }), already
  // parsed: from storage, a project file or a share link, so untrusted.
  // Returns the register, or null when it isn't one this version can read.
  function workFrom(data) {
    try {
      if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.register)) return null;
      if (!Array.isArray(data.register.risks)) return null;
      return normalize(data.register);
    } catch (e) {
      return null;
    }
  }

  // What's saved under the key, as text, or null when nothing is.
  function rawWork(storage) {
    if (!storage) return null;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      return typeof raw === "string" ? raw : null;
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
    const reg = parseWork(raw);
    if (!reg) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return reg;
  }

  function saveWork(storage, reg) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(reg));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(reg) {
    return JSON.stringify(normalize(reg)) === JSON.stringify(normalize(blankRegister()));
  }

  // The saved register, when there is one that isn't blank.
  function savedWork(storage) {
    const saved = loadWork(storage);
    return saved && !isBlankWork(saved) ? saved : null;
  }

  // Before a changed sample is saved over it, the saved register is copied
  // to BACKUP_KEY. Returns it, or null when there was nothing to keep.
  function backupWork(storage) {
    const saved = savedWork(storage);
    if (!saved) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(saved));
    } catch (e) {
      // The register is still on the Undo list in the page.
    }
    return saved;
  }

  // A sample's register with real due dates. Samples give each due date as
  // a number of days from today (dueIn), so the same actions are overdue
  // and the same are still to come whenever the sample is opened.
  function sampleRegister(sample, today) {
    const now = validDate(today) ? today : todayString();
    const reg = isObject(sample) && isObject(sample.register) ? sample.register : {};
    const risks = (Array.isArray(reg.risks) ? reg.risks : []).map((x) => {
      const r = isObject(x) ? { ...x } : {};
      if (typeof r.dueIn === "number") r.due = addDays(now, r.dueIn);
      return r;
    });
    return normalize({ ...reg, risks });
  }

  // A register from a #share= link (the value it carries, as stored) wins;
  // then a #sample=<id> link; then saved work; then the default sample as a
  // worked example. A saved register that can't be read opens as an empty
  // one ("damaged"), so the page can say so, not as the example. Nothing is
  // saved here.
  function startingPoint(hash, storage, samples, defaultId, today, shared) {
    const fromLink = shared === undefined || shared === null ? null : workFrom(shared);
    if (fromLink) return { from: "shared", register: fromLink, sampleId: null };
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", register: sampleRegister(sample, today), sampleId: sample.id };
    const raw = rawWork(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", register: saved, sampleId: null };
    if (raw !== null && raw.trim() !== "") return { from: "damaged", register: blankRegister(), sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", register: sampleRegister(example, today), sampleId: example.id };
    return { from: "empty", register: blankRegister(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Projects, sharing and comments (see ../shared/workspace.js)

  // The register's name and a short count for My workspace:
  // "6 risks, 1 critical, 2 high, 1 closed". Critical, high and not rated
  // count open risks only; risks with nothing filled in aren't counted.
  function workInfo(reg) {
    const r = normalize(reg);
    const risks = r.risks.filter((x) => !isBlankRisk(x));
    if (!risks.length) return { title: r.name, summary: "No risks yet" };
    const open = risks.filter((x) => x.status === "open");
    const bc = bandCounts(open);
    const unrated = unratedCount(open);
    const closed = risks.length - open.length;
    const parts = [plural(risks.length, "risk"), bc.critical && `${bc.critical} critical`, bc.high && `${bc.high} high`,
      unrated && `${unrated} not rated`, closed && `${closed} closed`];
    const summary = parts.filter(Boolean).join(", ");
    return { title: r.name, summary: summary.length > 60 ? `${summary.slice(0, 59)}…` : summary };
  }

  // What a comment can be about: each risk, in register order. A risk's id
  // comes from its title (its number while it has none), so a comment stays
  // with its risk when risks are moved. index is where the risk is now.
  function commentItems(reg) {
    const r = normalize(reg);
    const seen = new Map();
    return r.risks.map((risk, i) => {
      let id = (risk.title ? `risk:${risk.title.toLowerCase()}` : `risk-no:${i + 1}`).slice(0, 190);
      const n = (seen.get(id) || 0) + 1;
      seen.set(id, n);
      if (n > 1) id = `${id}~${n}`;
      return { id, label: label(risk, i), index: i };
    });
  }

  // The register for the project pack: every risk, ranked, as a table, with
  // the checks (overdue actions are worked out from today). saved is the
  // value stored for this tool (untrusted). Returns { title, markdown }, or
  // null when there are no risks. Never throws.
  function pack(saved, today) {
    try {
      const r = workFrom(saved);
      if (!r || r.risks.every(isBlankRisk)) return null;
      const day = today instanceof Date ? todayString(today) : validDate(today) ? today : todayString();
      return { title: r.name, markdown: toMarkdown(r, "all", day, 3, true) };
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function label(risk, i) {
    return risk.title || `Risk ${i + 1}`;
  }

  function validDate(v) {
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(v + "T00:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0, 10) === v;
  }

  function addDays(v, n) {
    if (!validDate(v)) return "";
    return new Date(Date.parse(`${v}T00:00:00Z`) + Math.round(Number(n) || 0) * 86400000).toISOString().slice(0, 10);
  }

  function todayString(d) {
    const x = d instanceof Date ? d : new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
  }

  function formatDate(v) {
    if (!validDate(v)) return "";
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const [y, m, d] = v.split("-").map(Number);
    return `${d} ${months[m - 1]} ${y}`;
  }

  function text(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 200);
  }

  function longText(v) {
    return String(v == null ? "" : v).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1000);
  }

  function plural(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  return {
    TOOL_ID, STORAGE_KEY, BACKUP_KEY, FIELD_NAME, MAX_RISKS, RESPONSES, RESPONSE_LABEL, STATUSES, STATUS_LABEL, BANDS, UNRATED, LIKELIHOOD_WORDS, IMPACT_WORDS, COLUMNS, CSV_COLUMNS,
    blankRisk, blankRegister, normalize, normalizeRisk, addRisk, removeRisk, moveRisk, updateRisk,
    score, band, riskBand, isRated, isSerious, filterRisks, heatCounts, bandCounts, unratedCount, bandSummary, ranked,
    check, fixField, summaryLine, toCSV, toMarkdown, csvCell, includeNote, toHTMLTable, toTSV, exportFile,
    IMPORT_FIELDS, readResponse, readStatus, readDate, readRating, importRisks, mergeImport, importMessage, isBlankRisk, templateRegister,
    openStorage, serializeWork, parseWork, workFrom, rawWork, loadWork, saveWork, isBlankWork, savedWork, backupWork, sampleRegister, startingPoint,
    workInfo, commentItems, pack,
    label, validDate, addDays, todayString, formatDate, plural,
  };
});
