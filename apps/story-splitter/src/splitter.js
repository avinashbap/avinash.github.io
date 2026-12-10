/*
 * Story Splitter: finds ways to split a big user story into smaller ones,
 * using well-known splitting patterns. Rule-based, with no AI and no network.
 * Pure functions with no DOM.
 *
 * The work being edited is:
 *   { input: { title, id, story, criteria, notes },
 *     edits: { "<proposal id>": { text?: "...", keep?: false } },
 *     custom: [{ id: "c1", text: "...", keep: true }],
 *     backlog: "jira" | "azure-devops" }
 * backlog is the tool the backlog CSV is for; on its own it isn't work.
 * id is the original story's ID, such as "S-1" from Notes to Stories or an
 * issue key from Story Checker; "" when it has none. It names the parent of
 * the smaller stories in the backlog CSV and in User Story Map.
 *
 * Proposals are worked out again from the input after every change. Each one
 * has a stable id made from its pattern and what it was found from, so the
 * person's edits to it survive while they keep typing. An edit also notes
 * the proposal's position within its pattern ("pos"), so it can still be
 * found when the original story changes and the id with it.
 *
 * Hand-offs to other tools (../shared/handoff.js) and the backlog CSV
 * (../shared/backlog.js):
 *   workFromStory(text, data, backlog)  a story sent by another tool as work:
 *                                  the sentence, its criteria, title and notes
 *   criteriaPayload(work, id)      one kept story for Acceptance Criteria
 *                                  Generator, or null
 *   storyMapCSV(work), storyMapPayload(work)  the kept stories for User Story Map
 *   backlogItems(work), toBacklogCSV(work, target)  the kept stories as a
 *                                  CSV Jira or Azure DevOps can import
 *   parentName(work)               the original story as the parent: "S-1 Start a return"
 *
 * Projects, sharing and comments (../shared/workspace.js):
 *   STORAGE_KEY                    this page's project's key when the workspace
 *                                  is on the page, the original key otherwise
 *   summary(work)                  { title, summary } for the list of projects
 *   commentItems(work)             what a comment can be about: the original
 *                                  story and each smaller story, [{ id, label }]
 *   sharedWork(data)               the work in a share link, or null
 *   isUnreadable(storage)          true when something is saved but can't be read
 *   pack(saved)                    { title, markdown } for a project pack, or null
 *
 * Runs in the browser (window.Splitter) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    let backlog = null;
    try {
      backlog = require("../../shared/backlog.js");
    } catch (e) {
      // A copy of this folder on its own has no backlog CSV.
    }
    module.exports = factory(backlog);
  } else root.Splitter = Object.assign(root.Splitter || {}, factory(root.AvinashBacklog || null));
})(typeof self !== "undefined" ? self : this, function (B) {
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

  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" ? AvinashWorkspace.key("story-splitter") : "avinashba.story-splitter.v1";
  // Saved work is copied here before a sample becomes the person's work.
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  const STORAGE_VERSION = 1;
  const KEPT_NOTE = "Kept your edited version. The suggestion it came from changed when the story changed, so it's now one of your own stories.";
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

  // "I get a confirmation by email and by text message" says how a message
  // reaches the person, not where the feature runs. Channel words right after
  // a notice word (confirmation, notification, receipt, reminder, alert,
  // message), or just before one ("an email receipt"), are left out when
  // looking for interface variations. "A text message" on its own is still a
  // channel.
  const NOTICE_WORD = "(?:confirmations?|notifications?|receipts?|reminders?|alerts?|(?<!\\btext\\s)(?<!\\be-?mail\\s)messages?)";
  const NOTICE_CHANNEL = "(?:e-?mails?|sms|text\\s+messages?|texts?|push(?:\\s+notifications?)?|web\\s?sites?|web|browser|desktop|mobile|smartphones?|tablets?|ios|android|phone\\s+apps?|apps?|api|post|paper|print(?:ed)?)";
  const NOTICE_GROUP = `(?:(?:(?:is|are|gets?|will\\s+be)\\s+)?(?:(?:sent|delivered|also)\\s+)?(?:by|via|through|over|as|in|on|to)\\s+(?:(?:an?|the|my|your|their)\\s+)?)?${NOTICE_CHANNEL}\\b`;
  const NOTICE_SEP = "(?:\\s*,\\s*(?:and\\s+|or\\s+)?|\\s+(?:and|or)(?:\\s+also)?\\s+|\\s*\\/\\s*)";
  const NOTICE_RUN = new RegExp(`\\b${NOTICE_WORD}\\b((?:\\s+|\\s*,\\s*)${NOTICE_GROUP}(?:${NOTICE_SEP}${NOTICE_GROUP})*)`, "gi");
  const CHANNEL_BEFORE_NOTICE = new RegExp(`\\b(?:e-?mail|sms|text(?:\\s+message)?|push)\\s+(?=${NOTICE_WORD}\\b)`, "gi");

  function withoutNoticeChannels(text) {
    return String(text == null ? "" : text)
      .replace(CHANNEL_BEFORE_NOTICE, "")
      .replace(NOTICE_RUN, (m, run) => m.slice(0, m.length - run.length));
  }

  function detectInterface(ctx) {
    const scan = ctx.scan.map((l) => ({ line: l, text: withoutNoticeChannels(l) }));
    const found = CHANNELS.map((c) => ({ ...c, line: (scan.find((l) => c.re.test(l.text)) || {}).line })).filter((c) => c.line);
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
        // Where it sits among the proposals of its pattern: 0, 1, 2 …
        proposals.push({ ...x, pos: proposals.filter((y) => y.pattern === x.pattern).length });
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
    return { title: "", id: "", story: "", criteria: "", notes: "" };
  }

  const TARGETS = ["jira", "azure-devops"];

  function blankWork() {
    return { input: blankInput(), edits: {}, custom: [], backlog: "jira" };
  }

  function normalizeInput(i) {
    const x = isObject(i) ? i : {};
    return {
      title: line(x.title).slice(0, 120),
      id: line(x.id).slice(0, 40),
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
        if (!Object.keys(v).length) continue;
        if (Number.isInteger(e.pos) && e.pos >= 0 && e.pos < 1000) v.pos = e.pos;
        edits[id.slice(0, 200)] = v;
      }
    }
    const custom = (Array.isArray(w.custom) ? w.custom : []).filter(isObject).slice(0, MAX_CUSTOM).map((c, i) => ({
      id: typeof c.id === "string" && /^c\d+$/.test(c.id) ? c.id : `c${i + 1}`,
      text: long(c.text),
      keep: c.keep !== false,
    }));
    return { input: normalizeInput(w.input), edits, custom, backlog: TARGETS.includes(w.backlog) ? w.backlog : "jira" };
  }

  // Which saved edit belongs to each proposal. An edit is found by the
  // proposal's id first. An id is made from the text the proposal was found
  // in, so it changes when that text is changed; an edit whose id has gone
  // is then matched to the proposal in the same place: the same pattern, at
  // the same position. An edit that still has no proposal is an orphan.
  // Nothing is changed here, so an edit comes back to its proposal if the
  // text is changed back.
  function matchEdits(edits, proposals) {
    const byProposal = new Map();
    const claimed = new Set();
    for (const p of proposals) {
      if (edits[p.id]) {
        byProposal.set(p.id, p.id);
        claimed.add(p.id);
      }
    }
    const orphans = [];
    for (const [id, e] of Object.entries(edits)) {
      if (claimed.has(id)) continue;
      const pattern = id.split(":")[0];
      const p = typeof e.pos === "number" ? proposals.find((x) => x.pattern === pattern && x.pos === e.pos && !byProposal.has(x.id)) : null;
      if (p) byProposal.set(p.id, id);
      else orphans.push(id);
    }
    return { byProposal, orphans };
  }

  // The list the person sees and exports: proposals with their edits, then
  // edited text whose proposal has gone (kept as the person's own story),
  // then their own stories. Each item has text, keep, edited and warning.
  function resolve(work) {
    const w = normalize(work);
    const { proposals, found, ctx } = suggest(w.input);
    const { byProposal, orphans } = matchEdits(w.edits, proposals);
    const items = proposals.map((p) => {
      const e = w.edits[byProposal.get(p.id)] || {};
      const text = typeof e.text === "string" ? e.text : p.text;
      return { ...p, suggested: p.text, text, keep: e.keep !== false, edited: typeof e.text === "string" && e.text !== p.text, custom: false, warning: valueWarning(text) };
    });
    const shown = new Set(items.map((x) => clean(x.text).toLowerCase()));
    for (const id of orphans) {
      const e = w.edits[id];
      const key = clean(e.text).toLowerCase();
      if (typeof e.text !== "string" || !key || shown.has(key)) continue;
      shown.add(key);
      items.push({ id, pattern: "custom", text: e.text, suggested: "", why: KEPT_NOTE, source: "", keep: e.keep !== false, edited: false, custom: true, keptEdit: true, warning: valueWarning(e.text) });
    }
    for (const c of w.custom) {
      items.push({ id: c.id, pattern: "custom", text: c.text, suggested: "", why: PATTERNS.custom.hint, source: "", keep: c.keep, edited: false, custom: true, warning: valueWarning(c.text) });
    }
    return { items, found, ctx };
  }

  // Before an edit to a proposal is saved, an edit that was found for it by
  // position is moved onto the proposal's own id, so it is found by id from
  // now on. Returns the proposal, or null for an orphaned edit.
  function claim(w, id) {
    const { proposals } = suggest(w.input);
    const p = proposals.find((x) => x.id === id) || null;
    if (p && !w.edits[id]) {
      const from = matchEdits(w.edits, proposals).byProposal.get(id);
      if (from && from !== id) {
        w.edits[id] = w.edits[from];
        delete w.edits[from];
      }
    }
    return p;
  }

  // An edit is kept only while it changes something: text, or a drop.
  function putEdit(w, id, e) {
    if (typeof e.text === "string" || e.keep === false) w.edits[id] = e;
    else delete w.edits[id];
  }

  function editText(work, id, text) {
    const w = normalize(work);
    const c = w.custom.find((x) => x.id === id);
    if (c) {
      c.text = long(text);
      return w;
    }
    const p = claim(w, id);
    const e = { ...(w.edits[id] || {}) };
    const t = long(text);
    // Typing the suggestion back in is the same as no edit.
    if (p && t === p.text) delete e.text;
    else e.text = t;
    if (p) e.pos = p.pos;
    putEdit(w, id, e);
    return w;
  }

  function setKeep(work, id, keep) {
    const w = normalize(work);
    const c = w.custom.find((x) => x.id === id);
    if (c) {
      c.keep = Boolean(keep);
      return w;
    }
    const p = claim(w, id);
    const e = { ...(w.edits[id] || {}) };
    if (keep) delete e.keep;
    else e.keep = false;
    if (p) e.pos = p.pos;
    putEdit(w, id, e);
    return w;
  }

  function resetEdit(work, id) {
    const w = normalize(work);
    claim(w, id);
    if (w.edits[id]) {
      const e = { ...w.edits[id] };
      delete e.text;
      putEdit(w, id, e);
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

  // Removes one of the person's own stories, including edited text kept
  // after its suggestion went away.
  function removeCustom(work, id) {
    const w = normalize(work);
    w.custom = w.custom.filter((c) => c.id !== id);
    if (!/^c\d+$/.test(id)) delete w.edits[id];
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
    if (w.input.id) out.push(`Story ID: ${mdText(w.input.id)}`, "");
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

  // "Copy formatted": the kept stories as a table, as HTML for Word, Outlook,
  // Confluence, Jira and Teams, and as tab-separated rows, so a paste into
  // Excel fills columns. The Warning column is there only when a kept story
  // has a warning.
  function keptRows(work) {
    const kept = resolve(work).items.filter((x) => x.keep);
    const warn = kept.some((x) => x.warning);
    const head = ["#", "Story", "Pattern", "Why"].concat(warn ? ["Warning"] : []);
    const rows = kept.map((x, i) => [String(i + 1), clean(x.text), PATTERNS[x.pattern].name, x.why].concat(warn ? [x.warning || ""] : []));
    return { head, rows };
  }

  const CELL_STYLE = "border:1px solid #8A909C;padding:4px 8px;text-align:left;vertical-align:top";

  function toHTML(work) {
    const w = normalize(work);
    const { head, rows } = keptRows(w);
    const out = [`<h2>${htmlEscape(w.input.title || "Story split")}</h2>`];
    if (clean(w.input.story)) out.push(`<p><strong>Original story${w.input.id ? ` ${htmlEscape(w.input.id)}` : ""}:</strong> ${htmlEscape(clean(w.input.story))}</p>`);
    if (!rows.length) {
      out.push("<p>No smaller stories kept.</p>");
      return out.join("\n");
    }
    out.push('<table style="border-collapse:collapse">');
    out.push(`<thead><tr>${head.map((c) => `<th style="${CELL_STYLE};background:#E8EDF4">${htmlEscape(c)}</th>`).join("")}</tr></thead>`);
    out.push("<tbody>");
    for (const r of rows) out.push(`<tr>${r.map((c) => `<td style="${CELL_STYLE}">${htmlEscape(c)}</td>`).join("")}</tr>`);
    out.push("</tbody>", "</table>");
    return out.join("\n");
  }

  function toTSV(work) {
    const { head, rows } = keptRows(work);
    return [head, ...rows].map((r) => r.map(tsvCell).join("\t")).join("\r\n") + "\r\n";
  }

  // Tabs and line breaks would start a new cell or row, so they become spaces.
  function tsvCell(v) {
    const s = clean(v);
    return /^[=+\-@]/.test(s) ? `'${s}` : s;
  }

  function htmlEscape(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function mdText(s) {
    return String(s).replace(/([\\`*_[\]<>|])/g, "\\$1");
  }

  // ---------------------------------------------------------------------------
  // Hand-offs to and from other tools

  const TOOL_ID = "story-splitter";

  // The "I want" part of a story as a short card name: "Pay by card". Text
  // that isn't a story is used as it is.
  function wantTitle(text) {
    const want = clean(parseStory(text).want).replace(/^to\s+/i, "");
    return clip(want ? want.charAt(0).toUpperCase() + want.slice(1) : "", 100);
  }

  // What the original story is called: its title, or the start of its
  // "I want" part, up to the first comma or step.
  function storyName(work) {
    const w = normalize(work);
    if (w.input.title) return w.input.title;
    const want = clean(parseStory(w.input.story).want).replace(/^to\s+/i, "").split(/,|\s+(?:and then|then)\s+/i)[0];
    return want ? clip(want.charAt(0).toUpperCase() + want.slice(1), 60) : "Story split";
  }

  // The original story as the parent of the smaller ones: its ID, then its
  // name. "S-1 Start a return", or just the name when it has no ID.
  function parentName(work) {
    const w = normalize(work);
    const name = storyName(w);
    if (!w.input.id) return name;
    if (!w.input.title && !clean(parseStory(w.input.story).want)) return w.input.id;
    return name === w.input.id || name.startsWith(`${w.input.id} `) ? name : `${w.input.id} ${name}`;
  }

  function kept(work) {
    return resolve(work).items.filter((x) => x.keep && clean(x.text));
  }

  // A criterion, a scenario or its heading: where the story sentence ends.
  const CRITERION_START = /^(?:[-*•]\s|\d+[.)]\s|\[[ x]\]|scenario\b|given\b|when\b|then\b|and\b|but\b|#+\s|ac-?\d+\b|acceptance criteria\b)/i;

  // An issue key at the start of a line: "S-1: As a …", "RET-12 Start a return".
  const LEAD_KEY = /^([A-Z][A-Z0-9]*-\d+)\s*[:.\-–—]?\s+(?=\S)/;

  // A story sent by another tool, such as a card in Story Checker: the
  // sentence first, then one line per criterion. A short line above an
  // "As a" sentence is its title. data.title and data.notes fill the title
  // and notes, and data.id the story's ID; without data.id, an issue key at
  // the start of the title or the sentence is the ID. Returns null when
  // there's no story in it.
  function workFromStory(text, data, backlog) {
    const d = isObject(data) ? data : {};
    const lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n");
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    const head = [];
    for (; i < lines.length; i++) {
      const l = clean(lines[i]);
      if (!l || CRITERION_START.test(l)) break;
      head.push(l);
    }
    let id = line(d.id);
    // "S-1: As a …": the key is the ID, and not part of the sentence.
    const lead = head.length ? LEAD_KEY.exec(head[0]) : null;
    if (lead && /^as\s/i.test(head[0].slice(lead[0].length))) {
      head[0] = head[0].slice(lead[0].length);
      if (!id) id = lead[1];
    }
    let title = "";
    if (head.length > 1 && !/^as\s/i.test(head[0]) && head.slice(1).some((l) => /^as\s/i.test(l))) title = head.shift();
    // "RET-12 Start a return" above the sentence: the key is the ID.
    const titleKey = title ? LEAD_KEY.exec(title) : null;
    if (titleKey && (!id || id === titleKey[1])) {
      id = titleKey[1];
      title = title.slice(titleKey[0].length);
    }
    const story = head.join(" ");
    const criteria = lines.slice(i)
      .map((l) => clean(l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/\*\*(given|when|then|and|but)\*\*/i, "$1")))
      .filter((l) => l && !/^acceptance criteria:?$/i.test(l));
    if (!story && !criteria.length) return null;
    return normalize({
      input: { title: line(d.title) || title, id, story, criteria: criteria.join("\n"), notes: typeof d.notes === "string" ? d.notes : "" },
      edits: {},
      custom: [],
      backlog,
    });
  }

  // One kept story, for Acceptance Criteria Generator to write criteria for.
  function criteriaPayload(work, id) {
    const x = resolve(work).items.find((i) => i.id === id);
    if (!x || !x.keep || !clean(x.text)) return null;
    const name = wantTitle(x.text);
    return {
      from: TOOL_ID,
      to: "acceptance-criteria-generator",
      label: name,
      format: "story",
      text: clean(x.text),
      data: { title: name },
    };
  }

  // User Story Map: the original story is the activity (with its ID when it
  // has one: "S-1 Start a return"), the pattern that found each smaller
  // story is the step, and each kept story's "I want" part is a card. The
  // release is left for the person to choose.
  function storyMapCSV(work) {
    const name = parentName(work);
    const rows = [["Activity", "Step", "Story", "Release"], ...kept(work).map((x) => [name, PATTERNS[x.pattern].name, wantTitle(x.text), ""])];
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function storyMapPayload(work) {
    const n = kept(work).length;
    if (!n) return null;
    const name = parentName(work);
    return {
      from: TOOL_ID,
      to: "story-map",
      label: `${count(n, "smaller story", "smaller stories")} from ${name}`,
      format: "csv",
      text: storyMapCSV(work),
      data: { title: name },
    };
  }

  // ---------------------------------------------------------------------------
  // Backlog CSV for Jira or Azure DevOps: a story per kept story, with the
  // original story as its parent, named by its ID when it has one.

  function backlogItems(work) {
    const parent = parentName(work);
    return kept(work).map((x) => ({
      title: wantTitle(x.text), story: clean(x.text), description: "", criteria: [], type: "story", parent, priority: "", labels: [],
    }));
  }

  function toBacklogCSV(work, target) {
    return B ? B.toCSV(backlogItems(work), target) : "";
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
      return sharedWork(JSON.parse(raw));
    } catch (e) {
      return null;
    }
  }

  // The saved shape, { version, work }, already read from JSON: what a share
  // link carries. Returns the work, or null when it isn't that shape.
  function sharedWork(data) {
    try {
      if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.work) || !isObject(data.work.input)) return null;
      return normalize(data.work);
    } catch (e) {
      return null;
    }
  }

  // Something other than blank text is saved under the key.
  function hasSaved(storage) {
    if (!storage) return false;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      return typeof raw === "string" && raw.trim() !== "";
    } catch (e) {
      return false;
    }
  }

  // Something is saved under the key, but it can't be read. Read before
  // anything loads the work, since loading removes a value it can't read.
  function isUnreadable(storage) {
    if (!hasSaved(storage)) return false;
    try {
      return parseWork(storage.getItem(STORAGE_KEY)) === null;
    } catch (e) {
      return false;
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
    const editedText = Object.values(w.edits).some((e) => clean(e.text));
    return !w.input.title && !w.input.id && !w.input.story && !w.input.criteria && !w.input.notes && !w.custom.length && !editedText;
  }

  // The work saved in this browser, when it has anything in it.
  function loadOwnWork(storage) {
    const w = loadWork(storage);
    return w && !isBlankWork(w) ? w : null;
  }

  // A sample is never saved by itself. When the person first changes one, it
  // becomes their work and is saved over what was there, so that work is
  // copied to BACKUP_KEY first. Returns the copied work, or null when there
  // was nothing worth keeping. Never throws.
  function backupWork(storage) {
    const w = loadOwnWork(storage);
    if (!w) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(w));
    } catch (e) {
      /* the page's Undo still holds it */
    }
    return w;
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example. Saved work that can't be read gives
  // an empty story ("unreadable"), not the example, so the page can say so.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", work: normalize(sample.work), sampleId: sample.id };
    const there = hasSaved(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", work: saved, sampleId: null };
    if (there) return { from: "unreadable", work: blankWork(), sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", work: normalize(example.work), sampleId: example.id };
    return { from: "empty", work: blankWork(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Projects: what the list of projects says, what a comment can be about,
  // and the project pack.

  // { title, summary }: the title is the story's own name ("S-1 Start a
  // return"), or "" when it has none; the summary counts the smaller
  // stories in plain words.
  function summary(work) {
    const w = normalize(work);
    const title = [w.input.id, w.input.title].filter(Boolean).join(" ");
    return { title, summary: summaryText(w) };
  }

  function summaryText(work) {
    const w = normalize(work);
    const { items } = resolve(w);
    if (!items.length) return clean(w.input.story) ? "1 story, no splits found yet" : "";
    const keptCount = items.filter((x) => x.keep).length;
    return `${count(items.length, "smaller story", "smaller stories")}, ${keptCount} kept`;
  }

  // The original story ("original") and each smaller story, by its id, so
  // a comment stays with its story when the list changes around it.
  function commentItems(work) {
    const w = normalize(work);
    const out = [];
    if (clean(w.input.story) || w.input.title || w.input.id) out.push({ id: "original", label: clip(`Original story: ${parentName(w)}`, 200) });
    resolve(w).items.forEach((x, i) => {
      out.push({ id: x.id.slice(0, 200), label: clip(`Story ${i + 1}: ${clean(x.text) || "(empty)"}${x.keep ? "" : " (dropped)"}`, 200) });
    });
    return out;
  }

  // The position (1, 2, …) of the smaller story a comment id points at, 0
  // for the original story, or -1 when it's gone.
  function itemPosition(work, id) {
    if (id === "original") return 0;
    const at = resolve(work).items.findIndex((x) => x.id === id);
    return at < 0 ? -1 : at + 1;
  }

  // The project pack: the saved value (untrusted) as Markdown with ### and
  // #### headings, paragraphs and lists. Never throws.
  function pack(saved) {
    try {
      const data = typeof saved === "string" ? JSON.parse(saved) : saved;
      const w = sharedWork(data);
      if (!w || isBlankWork(w)) return null;
      return { title: summary(w).title, markdown: packMarkdown(w) };
    } catch (e) {
      return null;
    }
  }

  // The pack shows the story's ID and name above it (summary().title), so
  // they aren't repeated here.
  function packMarkdown(w) {
    const { items } = resolve(w);
    const out = ["### Original story", ""];
    out.push(clean(w.input.story) ? packText(w.input.story) : "_No story yet._", "");
    const crit = splitLines(w.input.criteria);
    if (crit.length) out.push("#### Acceptance criteria", "", ...crit.map((c) => `- ${packText(c)}`), "");
    if (clean(w.input.notes)) out.push("#### Notes", "", packText(w.input.notes), "");
    const keptItems = items.filter((x) => x.keep);
    const dropped = items.filter((x) => !x.keep);
    out.push(`### Smaller stories (${keptItems.length})`, "");
    if (!keptItems.length) out.push("_None kept._", "");
    else {
      keptItems.forEach((x, i) => out.push(`${i + 1}. ${packText(x.text) || "_(empty)_"} _(${PATTERNS[x.pattern].name})_`));
      out.push("");
    }
    if (dropped.length) {
      out.push(`#### Dropped (${dropped.length})`, "");
      dropped.forEach((x) => out.push(`- ${packText(x.text) || "_(empty)_"} _(${PATTERNS[x.pattern].name})_`));
      out.push("");
    }
    return out.join("\n").replace(/\n+$/, "\n");
  }

  // Pasted text on one line, with the characters that would start
  // formatting escaped, and nothing at its start that reads as a heading or list.
  function packText(s) {
    return mdText(clean(s)).replace(/^([#+-]|\d+[.)])/, "\\$1");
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
    PATTERNS, ORDER, STORAGE_KEY, BACKUP_KEY, STORAGE_VERSION, MAX_CUSTOM, KEPT_NOTE,
    parseStory, splitLines, isGherkin, context, story, article,
    detectWorkflow, detectRules, detectData, detectCrud, detectInterface, detectSimple, detectPerformance, withoutNoticeChannels,
    suggest, valueWarning,
    blankWork, normalize, matchEdits, resolve, editText, setKeep, resetEdit, addCustom, removeCustom, summaryLine,
    toMarkdown, toCSV, csvCell, toHTML, toTSV, htmlEscape,
    wantTitle, storyName, parentName, workFromStory, criteriaPayload, storyMapCSV, storyMapPayload, backlogItems, toBacklogCSV,
    hasBacklog: Boolean(B),
    openStorage, serializeWork, parseWork, sharedWork, isUnreadable, loadWork, saveWork, isBlankWork, loadOwnWork, backupWork, startingPoint,
    summary, summaryText, commentItems, itemPosition, pack,
    clean, count,
  };
});
