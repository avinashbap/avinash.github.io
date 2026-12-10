/*
 * Story Splitter: finds ways to split a big user story into smaller ones,
 * using well-known splitting patterns. Rule-based, with no AI and no network.
 * Pure functions with no DOM.
 *
 * The work being edited is:
 *   { input: { title, story, criteria, notes },
 *     edits: { "<proposal id>": { text?: "...", keep?: false } },
 *     custom: [{ id: "c1", text: "...", keep: true }] }
 *
 * Proposals are worked out again from the input after every change. Each one
 * has a stable id made from its pattern and what it was found from, so the
 * person's edits to it survive while they keep typing.
 *
 * Runs in the browser (window.Splitter) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Splitter = Object.assign(root.Splitter || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const PATTERNS = {
    workflow: { name: "Workflow steps", hint: "Build the steps of a process one at a time, in order." },
    rules: { name: "Business rule variations", hint: "Start with the plainest rule, then add each special case or customer type." },
    data: { name: "Data variations", hint: "Support one type, channel or format first, then add the others." },
    crud: { name: "Operations (create, view, change, remove)", hint: "Split “manage” into the separate things a person does." },
    interface: { name: "Interface variations", hint: "Deliver on one channel or device first." },
    simple: { name: "Simple case first", hint: "Ship the happy path first, then the errors and edge cases." },
    performance: { name: "Defer performance", hint: "Make it work first, then make it fast." },
    custom: { name: "Your own", hint: "A story you added yourself." },
  };
  const ORDER = ["workflow", "rules", "data", "crud", "interface", "simple", "performance", "custom"];

  const STORAGE_KEY = "avinashba.story-splitter.v1";
  const STORAGE_VERSION = 1;
  const MAX_TEXT = 4000;
  const MAX_CUSTOM = 50;

  // ---------------------------------------------------------------------------
  // Reading the input

  function parseStory(text) {
    const s = clean(text);
    const m = s.match(/^as\s+(?:an?\s+|the\s+)?(.+?),?\s+I\s+(?:want|need|would like|wish)\s+(.+?)(?:,?\s+so\s+(?:that\s+)?(.+?))?\.?$/i);
    if (!m) return { ok: false, role: "user", want: stripEnd(s), soThat: "" };
    return { ok: true, role: m[1].trim(), want: stripEnd(m[2]), soThat: stripEnd(m[3] || "") };
  }

  // One line per acceptance criterion; bullets and numbers are removed.
  function splitLines(text) {
    return String(text == null ? "" : text)
      .split(/\r?\n/)
      .map((l) => clean(l.replace(/^\s*(?:[-*•]|\d+[.)]|\[[ x]\])\s*/i, "")))
      .filter(Boolean);
  }

  function sentences(text) {
    return splitLines(text).flatMap((l) => l.split(/(?<=[.!?])\s+(?=[A-Z])/)).map(clean).filter(Boolean);
  }

  function isGherkin(lines) {
    return lines.some((l) => /^given\b/i.test(l)) && lines.some((l) => /^then\b/i.test(l));
  }

  function context(input) {
    const i = normalizeInput(input);
    const parsed = parseStory(i.story);
    const lines = splitLines(i.criteria);
    const notes = sentences(i.notes);
    const topic = clean(i.title) || shortTopic(parsed.want);
    return {
      input: i,
      parsed,
      role: parsed.role || "user",
      want: parsed.want,
      soThat: parsed.soThat,
      topic,
      lines,
      notes,
      gherkin: isGherkin(lines),
      // Everything except the "so that", which says why, not what.
      scan: [parsed.want, ...lines, ...notes],
    };
  }

  function shortTopic(want) {
    const words = String(want || "").replace(/^to\s+/i, "").split(/\s+/).filter(Boolean);
    if (!words.length) return "this feature";
    return words.slice(0, 5).join(" ");
  }

  // ---------------------------------------------------------------------------
  // Building story text

  function article(word) {
    return /^[aeiou]/i.test(word) && !/^(uni|use|one|eu)/i.test(word) ? "an" : "a";
  }

  function story(role, wantPart, soThat) {
    const r = clean(role) || "user";
    const so = clean(soThat);
    return `As ${article(r)} ${r}, I want ${clean(wantPart)}${so ? `, so that ${so}` : ""}.`;
  }

  function wantTo(ctx, rest) {
    return /^to\s/i.test(ctx.want) || !ctx.want ? `to ${rest}` : rest;
  }

  function topicLc(ctx) {
    const t = ctx.topic;
    return /^[A-Z][a-z]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t;
  }

  function proposal(pattern, key, text, why, source) {
    return { id: `${pattern}:${slug(key)}`, pattern, text, why, source: source || "" };
  }

  // ---------------------------------------------------------------------------
  // The detectors. Each takes the context and returns proposals.

  const STEP_SPLIT = /\s*,?\s*\b(?:and then|then|after that|afterwards|next|finally|followed by)\b\s*,?\s*/i;

  function detectWorkflow(ctx) {
    const parts = ctx.want.split(STEP_SPLIT).map((p) => p.replace(/^(?:and|to|first|firstly|,)\s+/i, "").replace(/^first,?\s+/i, "").replace(/[\s,]*\b(?:and|or)$/i, "").trim()).filter(Boolean);
    let steps = parts;
    // "after I pay, I get an email" is two steps, the first one first.
    if (steps.length === 1) {
      const m = ctx.want.match(/^(?:to\s+)?(?:after|once)\s+(.+?),\s*(.+)$/i);
      if (m) steps = [m[1], m[2]];
    }
    if (steps.length < 2) return [];
    return steps.map((step, i) => proposal("workflow", `${i}-${step}`,
      story(ctx.role, wantTo(ctx, step.replace(/^to\s+/i, "")), ctx.soThat),
      i === 0
        ? `Step 1 of ${steps.length}. The story describes steps done in order. Build the first one first, so there is something to show and test early.`
        : `Step ${i + 1} of ${steps.length}. It can follow as its own story once the step before it works.`,
      step));
  }

  const TYPE_RE = /\b(guest|new|returning|first[- ]time|existing|regular|business|personal|corporate|premium|vip|trade|wholesale|retail|international|domestic|logged[- ]in|anonymous|registered)\s+(customers?|shoppers?|users?|accounts?|members?|buyers?|clients?|visitors?|patients?)\b/gi;
  const PERSON_ROLE = /\b(customer|shopper|user|buyer|member|visitor|client|patient)s?$/i;
  const RULE_RE = /\b(if|when|whenever|unless|only if|only when|except|otherwise)\b/i;

  function detectRules(ctx) {
    const out = [];
    const seenTypes = new Set();
    const sources = ctx.gherkin ? ctx.notes : [...ctx.lines, ...ctx.notes];
    for (const line of sources) {
      const types = [...line.matchAll(TYPE_RE)];
      for (const m of types) {
        const type = `${m[1].toLowerCase()} ${singular(m[2].toLowerCase())}`;
        if (seenTypes.has(type)) continue;
        seenTypes.add(type);
        const isPerson = !/^accounts?$/i.test(m[2]) && PERSON_ROLE.test(ctx.role);
        const text = isPerson
          ? story(type, shortWant(ctx), ctx.soThat)
          : story(ctx.role, `${topicLc(ctx)} to work for ${pluralPhrase(type)}`, ctx.soThat);
        out.push(proposal("rules", `type-${type}`, text,
          `Different kinds of ${isPerson ? "people" : "records"} are mentioned (“${m[0]}”). Each one can follow the same flow with its own rules, as a separate story.`, line));
      }
      if (types.length) continue;
      if (RULE_RE.test(line) && !isPerformance(line) && !ERROR_RE.test(line)) {
        out.push(proposal("rules", `rule-${line}`, story(ctx.role, `${topicLc(ctx)} to handle this case: ${lcFirst(stripEnd(line))}`, ""),
          "This is a business rule that applies only in some cases. The main story can work without it first, and the rule can be added as its own story.", line));
      }
    }
    return out;
  }

  function shortWant(ctx) {
    const words = ctx.want.split(/\s+/);
    if (words.length <= 12) return ctx.want || `to use ${topicLc(ctx)}`;
    return `to use ${topicLc(ctx)}`;
  }

  const CRUD = [
    { op: "create", re: /\b(create|add|register|set up|open)\b/i, verb: "add" },
    { op: "view", re: /\b(view|see|list|search|find|look up|browse)\b/i, verb: "find and view" },
    { op: "update", re: /\b(edit|update|change|modify|amend)\b/i, verb: "change" },
    { op: "delete", re: /\b(delete|remove|close|cancel|archive|deactivate)\b/i, verb: "remove or close" },
  ];
  const MANAGE_RE = /\b(?:manage|maintain|administer|administrate)\s+(?:the\s+|my\s+|our\s+)?([a-z][a-z' -]{0,40}?)(?=\s*[,.;]|\s+so\s+that|\s+and\b|\s+for\b|\s+in\b|$)/i;

  function detectCrud(ctx) {
    const manage = ctx.want.match(MANAGE_RE) || ctx.scan.join(" . ").match(MANAGE_RE);
    const found = CRUD.map((c) => ({ ...c, line: ctx.scan.find((l) => c.re.test(l) && !isPerformance(l)) })).filter((c) => c.line);
    if (!manage && found.length < 2) return [];
    const object = manage ? manage[1].trim() : topicLc(ctx);
    const ops = manage ? CRUD.map((c) => found.find((f) => f.op === c.op) || c) : found;
    return ops.map((c) => proposal("crud", c.op, story(ctx.role, wantTo(ctx, `${c.verb} ${object}`), ctx.soThat),
      c.line
        ? `“${clip(c.line)}” is one operation. It can be built and released on its own.`
        : `“Manage” hides several operations. This one can be its own story.`
      , c.line || (manage ? manage[0] : "")));
  }

  const STOP_LEAD = /^(?:by|with|via|using|in|on|for|to|the|a|an|my|your|our|their|its|of|from|as|add|edit|change|update|search|view|see|pay|choose|select|enter|accept|support|send|get|use)\s+/i;
  const ITEM = "[A-Za-z][\\w'-]*(?:\\s(?!(?:works?|is|are|was|were|can|must|should|will|and|or|to|then|so|with|for|in|on)\\b)[A-Za-z][\\w'-]*)?";
  const LIST_RE = new RegExp(`(${ITEM}(?:,\\s*${ITEM})+,?\\s+(?:or|and)\\s+${ITEM})|(${ITEM}\\s+or\\s+${ITEM})`, "g");

  function detectData(ctx) {
    const out = [];
    const seen = new Set();
    for (const line of ctx.scan) {
      for (const m of line.matchAll(LIST_RE)) {
        const items = m[0].split(/\s*,\s*|\s+(?:or|and)\s+/).map((x) => x.replace(STOP_LEAD, "").replace(STOP_LEAD, "").trim()).filter(Boolean);
        const uniq = items.filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
        if (uniq.length < 2) continue;
        if (uniq.every((x) => channelOf(x))) continue;
        if (uniq.some((x) => /^(i|you|we|it|they|not|then|now)$/i.test(x))) continue;
        const key = uniq.map((x) => x.toLowerCase()).join("|");
        if (seen.has(key)) continue;
        seen.add(key);
        uniq.forEach((item, i) => out.push(proposal("data", `${key}-${item}`,
          i === 0
            ? story(ctx.role, `${topicLc(ctx)} with ${item} only, to start with`, ctx.soThat)
            : story(ctx.role, `${topicLc(ctx)} to also support ${item}`, ctx.soThat),
          i === 0
            ? `“${clip(m[0])}” lists ${uniq.length} options. Deliver the most used one first.`
            : `Option ${i + 1} of ${uniq.length} from “${clip(m[0])}”. Add it once the first one works.`,
          line)));
      }
    }
    return out;
  }

  const CHANNELS = [
    { id: "web", re: /\b(web|website|web site|browser|desktop)\b/i, phrase: "on the website" },
    { id: "mobile", re: /\b(mobile|smartphone|tablet|ios|android|phone app)\b/i, phrase: "on a phone or tablet" },
    { id: "email", re: /\be-?mails?\b/i, phrase: "by email" },
    { id: "text", re: /\b(sms|text messages?|texts)\b/i, phrase: "by text message" },
    { id: "api", re: /\bapi\b/i, phrase: "through the API" },
    { id: "print", re: /\b(print|printed|paper)\b/i, phrase: "on paper" },
  ];

  function channelOf(s) {
    return CHANNELS.find((c) => c.re.test(s)) || null;
  }

  function detectInterface(ctx) {
    const found = CHANNELS.map((c) => ({ ...c, line: ctx.scan.find((l) => c.re.test(l)) })).filter((c) => c.line);
    if (found.length < 2) return [];
    return found.map((c, i) => proposal("interface", c.id, story(ctx.role, `${topicLc(ctx)} ${c.phrase}`, ctx.soThat),
      i === 0
        ? `The story mentions ${found.length} channels. Start with one, so the first release is smaller.`
        : `Channel ${i + 1} of ${found.length}. Add it once the first channel works.`,
      c.line));
  }

  const ERROR_RE = /\b(fail(?:s|ed|ure)?|errors?|invalid|wrong|declined?|retry|try again|time[sd]? ?out|missing|duplicates?|exceptions?|edge cases?|cancel(?:s|led)?)\b/i;

  function detectSimple(ctx) {
    const errors = [...ctx.lines, ...ctx.notes].filter((l) => ERROR_RE.test(l));
    const many = ctx.lines.length >= 6;
    if (!errors.length && !many) return [];
    const out = [proposal("simple", "happy-path",
      story(ctx.role, `${topicLc(ctx)} to work for the most common case, with nothing going wrong`, ctx.soThat),
      errors.length
        ? "Build the happy path first. The errors and special cases below can come in their own stories."
        : `There are ${ctx.lines.length} acceptance criteria. Pick the few the most common case needs and start there.`)];
    errors.forEach((line) => out.push(proposal("simple", `error-${line}`,
      story(ctx.role, `${topicLc(ctx)} to cope when something goes wrong: ${lcFirst(stripEnd(line))}`, ""),
      "This is an error or edge case. It matters, but the happy path can be released and tested without it.", line)));
    return out;
  }

  const PERF_RE = /\b(fast|faster|quick|quickly|instant(?:ly)?|at scale|scalable|scale|thousands|millions|high volumes?|real[- ]time|performance|peak|heavy load|under load|within \d+\s*(?:ms|milliseconds?|seconds?|secs?|s)\b|\d+\s*(?:concurrent|simultaneous) users)/i;

  function isPerformance(line) {
    return PERF_RE.test(line);
  }

  function detectPerformance(ctx) {
    const lines = ctx.scan.filter(isPerformance);
    if (!lines.length) return [];
    return [proposal("performance", "later",
      story(ctx.role, `${topicLc(ctx)} to stay fast under real load: ${lines.map((l) => lcFirst(stripEnd(l))).join("; ")}`, ""),
      "Speed and scale targets can come later, once a working version can be measured. Take them out of the first story.",
      lines.join(" "))];
  }

  const DETECTORS = { workflow: detectWorkflow, rules: detectRules, data: detectData, crud: detectCrud, interface: detectInterface, simple: detectSimple, performance: detectPerformance };

  // All proposals for the input, in pattern order, with duplicates removed.
  function suggest(input) {
    const ctx = context(input);
    if (!clean(ctx.input.story)) return { ctx, proposals: [], found: [] };
    const proposals = [];
    const ids = new Set();
    const texts = new Set();
    for (const p of ORDER) {
      if (!DETECTORS[p]) continue;
      for (const x of DETECTORS[p](ctx)) {
        const t = x.text.toLowerCase();
        if (ids.has(x.id) || texts.has(t)) continue;
        ids.add(x.id);
        texts.add(t);
        proposals.push(x);
      }
    }
    const found = ORDER.filter((p) => proposals.some((x) => x.pattern === p));
    return { ctx, proposals, found };
  }

  // ---------------------------------------------------------------------------
  // Value warnings: a split that a user couldn't see or try on its own.

  const TECH_RE = /\b(database|db|tables?|schema|back[- ]?end|front[- ]?end|endpoints?|servers?|infrastructure|migrations?|refactor(?:ing)?|framework|stored procedures?|data model|ui layer|service layer|ci\/cd|pipeline)\b/i;
  const ACTIVITY_RE = /^\s*(?:design|test|testing|research|analy[sz]e|document|investigate|spike|plan|write tests)\b/i;

  function valueWarning(text) {
    const s = clean(text);
    if (!s) return "This story is empty. Write it or drop it.";
    const words = s.split(/\s+/).length;
    const hasRole = /^as\s+an?\s+/i.test(s) || /^as\s+/i.test(s);
    if (ACTIVITY_RE.test(s)) return "This is an activity, not a slice of the product. Make it part of a story that delivers something a user can try.";
    if (TECH_RE.test(s) && !/\bso\s+that\b/i.test(s)) return "This sounds like one technical layer. On its own a user can't see or use it. Combine it with the user-facing part.";
    if (words < 5) return "This is too short to say what the user gets. Add who it's for and what they can do.";
    if (!hasRole && !/\bso\s+that\b/i.test(s)) return "It doesn't say who it's for or why. On its own it may not give anyone value.";
    return null;
  }

  // ---------------------------------------------------------------------------
  // Work: input, edits and the person's own stories

  function blankInput() {
    return { title: "", story: "", criteria: "", notes: "" };
  }

  function blankWork() {
    return { input: blankInput(), edits: {}, custom: [] };
  }

  function normalizeInput(i) {
    const x = isObject(i) ? i : {};
    return {
      title: line(x.title).slice(0, 120),
      story: long(x.story),
      criteria: long(x.criteria),
      notes: long(x.notes),
    };
  }

  function normalize(work) {
    const w = isObject(work) ? work : {};
    const edits = {};
    if (isObject(w.edits)) {
      for (const [id, e] of Object.entries(w.edits).slice(0, 300)) {
        if (!isObject(e) || typeof id !== "string") continue;
        const v = {};
        if (typeof e.text === "string") v.text = long(e.text);
        if (e.keep === false) v.keep = false;
        if (Object.keys(v).length) edits[id.slice(0, 200)] = v;
      }
    }
    const custom = (Array.isArray(w.custom) ? w.custom : []).filter(isObject).slice(0, MAX_CUSTOM).map((c, i) => ({
      id: typeof c.id === "string" && /^c\d+$/.test(c.id) ? c.id : `c${i + 1}`,
      text: long(c.text),
      keep: c.keep !== false,
    }));
    return { input: normalizeInput(w.input), edits, custom };
  }

  // The list the person sees and exports: proposals with their edits, then
  // their own stories. Each item has text, keep, edited and warning.
  function resolve(work) {
    const w = normalize(work);
    const { proposals, found, ctx } = suggest(w.input);
    const items = proposals.map((p) => {
      const e = w.edits[p.id] || {};
      const text = typeof e.text === "string" ? e.text : p.text;
      return { ...p, suggested: p.text, text, keep: e.keep !== false, edited: typeof e.text === "string" && e.text !== p.text, custom: false, warning: valueWarning(text) };
    });
    for (const c of w.custom) {
      items.push({ id: c.id, pattern: "custom", text: c.text, suggested: "", why: PATTERNS.custom.hint, source: "", keep: c.keep, edited: false, custom: true, warning: valueWarning(c.text) });
    }
    return { items, found, ctx };
  }

  function editText(work, id, text) {
    const w = normalize(work);
    const c = w.custom.find((x) => x.id === id);
    if (c) c.text = long(text);
    else w.edits[id] = { ...(w.edits[id] || {}), text: long(text) };
    return w;
  }

  function setKeep(work, id, keep) {
    const w = normalize(work);
    const c = w.custom.find((x) => x.id === id);
    if (c) c.keep = Boolean(keep);
    else {
      const e = { ...(w.edits[id] || {}) };
      if (keep) delete e.keep;
      else e.keep = false;
      if (Object.keys(e).length) w.edits[id] = e;
      else delete w.edits[id];
    }
    return w;
  }

  function resetEdit(work, id) {
    const w = normalize(work);
    if (w.edits[id]) {
      delete w.edits[id].text;
      if (!Object.keys(w.edits[id]).length) delete w.edits[id];
    }
    return w;
  }

  function addCustom(work, text) {
    const w = normalize(work);
    if (w.custom.length >= MAX_CUSTOM) return w;
    const n = w.custom.reduce((m, c) => Math.max(m, Number(c.id.slice(1)) || 0), 0) + 1;
    w.custom.push({ id: `c${n}`, text: long(text || ""), keep: true });
    return w;
  }

  function removeCustom(work, id) {
    const w = normalize(work);
    w.custom = w.custom.filter((c) => c.id !== id);
    return w;
  }

  function summaryLine(resolved) {
    const { items, found } = resolved;
    if (!items.length) return "";
    const kept = items.filter((x) => x.keep);
    const warn = kept.filter((x) => x.warning).length;
    const pats = found.filter((p) => p !== "custom").length;
    return `${count(items.length, "story")} from ${count(pats, "pattern")}. Keeping ${kept.length}.${warn ? ` ${count(warn, "kept story", "kept stories")} may not give value alone.` : ""}`;
  }

  // ---------------------------------------------------------------------------
  // Exports

  function toMarkdown(work) {
    const w = normalize(work);
    const { items } = resolve(w);
    const title = w.input.title || "Story split";
    const out = [`# ${mdText(title)}`, "", "## Original story", ""];
    out.push(w.input.story ? `> ${mdText(clean(w.input.story))}` : "_No story yet._");
    const crit = splitLines(w.input.criteria);
    if (crit.length) out.push("", "### Acceptance criteria", "", ...crit.map((c) => `- ${mdText(c)}`));
    if (clean(w.input.notes)) out.push("", "### Notes", "", mdText(clean(w.input.notes)));
    const kept = items.filter((x) => x.keep);
    const dropped = items.filter((x) => !x.keep);
    out.push("", `## Smaller stories (${kept.length})`, "");
    if (!kept.length) out.push("_None kept._");
    kept.forEach((x, i) => {
      out.push(`${i + 1}. ${mdText(clean(x.text))}`);
      out.push(`   - Pattern: ${PATTERNS[x.pattern].name}. ${mdText(x.why)}`);
      if (x.warning) out.push(`   - Warning: ${mdText(x.warning)}`);
    });
    if (dropped.length) {
      out.push("", `## Dropped (${dropped.length})`, "");
      dropped.forEach((x) => out.push(`- ${mdText(clean(x.text))} (${PATTERNS[x.pattern].name})`));
    }
    return out.join("\n") + "\n";
  }

  function toCSV(work) {
    const { items } = resolve(work);
    const rows = [["Order", "Story", "Pattern", "Why", "Kept", "Warning"]];
    let n = 0;
    for (const x of items) rows.push([x.keep ? String(++n) : "", clean(x.text), PATTERNS[x.pattern].name, x.why, x.keep ? "Yes" : "No", x.warning || ""]);
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v == null ? "" : v);
    // Stop spreadsheets from running text that looks like a formula.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function mdText(s) {
    return String(s).replace(/([\\`*_[\]<>|])/g, "\\$1");
  }

  // ---------------------------------------------------------------------------
  // Saving in this browser. The storage object is passed in, and every call
  // is wrapped in try/catch: storage can be missing, full or blocked.

  function openStorage(win) {
    try {
      return win && win.localStorage ? win.localStorage : null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(work) {
    return JSON.stringify({ version: STORAGE_VERSION, work: normalize(work) });
  }

  function parseWork(raw) {
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.work) || !isObject(data.work.input)) return null;
      return normalize(data.work);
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
    const work = parseWork(raw);
    if (raw && !work) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        /* ignore */
      }
    }
    return work;
  }

  function saveWork(storage, work) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(work));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(work) {
    const w = normalize(work);
    return !w.input.title && !w.input.story && !w.input.criteria && !w.input.notes && !w.custom.length;
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", work: normalize(sample.work), sampleId: sample.id };
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", work: saved, sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", work: normalize(example.work), sampleId: example.id };
    return { from: "empty", work: blankWork(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function clean(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  }

  function line(v) {
    return clean(v);
  }

  function long(v) {
    return String(v == null ? "" : v).replace(/\r\n?/g, "\n").slice(0, MAX_TEXT);
  }

  function stripEnd(s) {
    return clean(s).replace(/[.;:!]+$/, "").trim();
  }

  function lcFirst(s) {
    return /^[A-Z][a-z]/.test(s) || /^I\s/.test(s) === false && /^[A-Z]\s/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
  }

  function singular(w) {
    return w.replace(/s$/, "");
  }

  function pluralPhrase(type) {
    return `${type}s`;
  }

  function clip(s, n) {
    const t = clean(s);
    const max = n || 90;
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "x";
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  function count(n, word, plural) {
    return `${n} ${n === 1 ? word : plural || (word.endsWith("y") ? `${word.slice(0, -1)}ies` : `${word}s`)}`;
  }

  return {
    PATTERNS, ORDER, STORAGE_KEY, STORAGE_VERSION, MAX_CUSTOM,
    parseStory, splitLines, isGherkin, context, story, article,
    detectWorkflow, detectRules, detectData, detectCrud, detectInterface, detectSimple, detectPerformance,
    suggest, valueWarning,
    blankWork, normalize, resolve, editText, setKeep, resetEdit, addCustom, removeCustom, summaryLine,
    toMarkdown, toCSV, csvCell,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, startingPoint,
    clean, count,
  };
});
