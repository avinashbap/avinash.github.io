/*
 * Risk Register: the model, scoring, heat map counts, checks, exports and
 * saving in this browser. Pure functions with no DOM, so Node can test them.
 *
 * A register is { name, risks: [...] }. Each risk has a title, a cause,
 * likelihood and impact from 1 to 5, an owner, a response (avoid, reduce,
 * transfer or accept), an action, a due date (YYYY-MM-DD or empty) and a
 * status (open or closed). Score = likelihood x impact.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Risk = Object.assign(root.Risk || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STORAGE_KEY = "avinashba.risk-register.v1";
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

  function rating(v) {
    const n = Math.round(Number(v));
    return n >= 1 && n <= 5 ? n : 3;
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
    return rating(risk.likelihood) * rating(risk.impact);
  }

  function band(s) {
    return BANDS.find((b) => s >= b.min && s <= b.max) || BANDS[0];
  }

  function riskBand(risk) {
    return band(score(risk));
  }

  function isSerious(risk) {
    return score(risk) >= 10;
  }

  function filterRisks(risks, status) {
    const list = Array.isArray(risks) ? risks : [];
    return status === "open" || status === "closed" ? list.filter((r) => r.status === status) : list.slice();
  }

  // grid[l-1][i-1] = number of risks with that likelihood and impact.
  function heatCounts(risks) {
    const grid = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
    for (const r of risks) grid[rating(r.likelihood) - 1][rating(r.impact) - 1] += 1;
    return grid;
  }

  function bandCounts(risks) {
    const out = { low: 0, medium: 0, high: 0, critical: 0 };
    for (const r of risks) out[riskBand(r).id] += 1;
    return out;
  }

  // Highest score first; ties by impact, then by earlier due date, then by
  // their order in the register. Each entry keeps its index.
  function ranked(risks) {
    return risks
      .map((risk, index) => ({ risk, index, score: score(risk), band: riskBand(risk) }))
      .sort((a, b) =>
        b.score - a.score ||
        b.risk.impact - a.risk.impact ||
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
  // Exports. Both list the risks in ranked order.

  const COLUMNS = ["Rank", "Risk", "Cause", "Likelihood", "Impact", "Score", "Band", "Owner", "Response", "Action", "Due", "Status"];

  function rows(reg, status) {
    const r = normalize(reg);
    return ranked(filterRisks(r.risks, status)).map((x, n) => [
      String(n + 1), label(x.risk, x.index), x.risk.cause, String(x.risk.likelihood), String(x.risk.impact),
      String(x.score), x.band.label, x.risk.owner, RESPONSE_LABEL[x.risk.response], x.risk.action, x.risk.due, STATUS_LABEL[x.risk.status],
    ]);
  }

  function toCSV(reg, status) {
    return [COLUMNS, ...rows(reg, status)].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function toMarkdown(reg, status, today) {
    const r = normalize(reg);
    const list = filterRisks(r.risks, status);
    const out = [`# ${mdText(r.name) || "Risk register"}`, ""];
    const bc = bandCounts(list);
    out.push(`${plural(list.length, "risk")}${status === "open" || status === "closed" ? ` (${status} only)` : ""}: ${bc.critical} critical, ${bc.high} high, ${bc.medium} medium, ${bc.low} low.`, "");
    out.push("| " + COLUMNS.map(mdCell).join(" | ") + " |");
    out.push("|" + COLUMNS.map((c) => (["Rank", "Likelihood", "Impact", "Score"].includes(c) ? " ---: " : " --- ")).join("|") + "|");
    for (const row of rows(r, status)) out.push("| " + row.map(mdCell).join(" | ") + " |");
    const res = check(r, today);
    const shown = res.issues.filter((x) => x.level !== "info" && list.includes(r.risks[x.index]));
    if (shown.length) {
      out.push("", "## Checks", "");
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
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.register)) return null;
    if (!Array.isArray(data.register.risks)) return null;
    return normalize(data.register);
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

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", register: normalize(sample.register), sampleId: sample.id };
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", register: saved, sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", register: normalize(example.register), sampleId: example.id };
    return { from: "empty", register: blankRegister(), sampleId: null };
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
    STORAGE_KEY, MAX_RISKS, RESPONSES, RESPONSE_LABEL, STATUSES, STATUS_LABEL, BANDS, LIKELIHOOD_WORDS, IMPACT_WORDS, COLUMNS,
    blankRisk, blankRegister, normalize, normalizeRisk, addRisk, removeRisk, moveRisk, updateRisk,
    score, band, riskBand, isSerious, filterRisks, heatCounts, bandCounts, ranked,
    check, summaryLine, toCSV, toMarkdown, csvCell,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, startingPoint,
    label, validDate, todayString, formatDate, plural,
  };
});
