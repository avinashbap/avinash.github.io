/*
 * The logic of Acceptance Criteria Generator. Pure functions, no DOM.
 * It is rule-based: it reads the story and each plain-language rule with
 * simple patterns and writes Given/When/Then scenarios from them. Nothing is
 * sent anywhere and nothing is guessed by AI.
 *
 * A work object looks like:
 *   { id, story: { asA, iWant, soThat }, rules: "one rule per line",
 *     scenarios: [{ title, kind, steps: "Given …\nWhen …\nThen …" }],
 *     backlog: "jira" | "azure-devops" }
 * backlog is the tool the backlog CSV is for; on its own it isn't work.
 * id is the story's ID, such as "S-1" from Notes to Stories or an issue key
 * from Story Checker, or "". It's shown with the feature name in the
 * exports and sent back to Story Checker with the story.
 *
 * API
 *   blankWork()                    the empty work Start over leaves
 *   normalize(work)                a clean copy of any work-like object
 *   parseRules(text)               the rules, one per non-empty line
 *   readNumberRule(rule)           a rule with a limit in it, or null
 *   readRule(rule)                 { type, ... } how a rule was understood
 *   generate(story, rulesText)     the scenarios for a story and its rules
 *   boundaryValues(limit)          the values to test around a limit
 *   findVague(text)                vague words, with a suggestion for each
 *   vagueReport(work)              vague words in the story, rules and scenarios,
 *                                  each with the field to fix
 *   checkSteps(steps)              problems with one scenario's steps
 *   featureName(story)             a title for the feature
 *   storyTitle(work)               the feature name with the story's ID in front: "S-1 Start a return"
 *   article(word)                  "a" or "an" for how the word sounds
 *   parseStoryText(text)           a pasted "As a …, I want … so that …" story, or null;
 *                                  an issue key in front ("S-1: As a …") comes back as id
 *   ruleLineRanges(text), wordRange(text, word, from, to), badStepRange(steps)
 *                                  offsets, for selecting what a check is about
 *   toMarkdown(work), toGherkin(work), toCSV(work)
 *   toHTML(work), toPlainText(work) the two halves of "Copy formatted"
 *
 * Hand-offs to other tools (../shared/handoff.js) and the backlog CSV
 * (../shared/backlog.js):
 *   storySentence(story)           "As a …, I want …, so that …."
 *   storyCheckerText(work), storyCheckerPayload(work)
 *                                  the story and its scenarios for Story Checker
 *   workFromStory(text, backlog, data)  { work, scenarios, generated }: a story
 *                                  sent by another tool, its criteria as rules and
 *                                  its Given/When/Then as scenarios; scenarios
 *                                  are generated when none came with it. The ID
 *                                  is data.id, or an issue key in front of the
 *                                  sentence or its title line
 *   backlogItem(work), toBacklogCSV(work, target)
 *                                  one story with every scenario as a criterion,
 *                                  and its ID as a label (a tag in Azure DevOps)
 *
 * Projects, sharing and comments (../shared/workspace.js):
 *   summaryText(work)              "5 scenarios, 3 rules", for the list of projects
 *   commentItems(work)             what a comment can be about: each rule
 *                                  ("rule-1" …) and scenario ("AC-1" …), [{ id, label }]
 *   packMarkdown(work)             the work as a project pack's Markdown
 *
 * Runs in the browser (window.AcGen) and in Node (require).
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
  } else root.AcGen = Object.assign(root.AcGen || {}, factory(root.AvinashBacklog || null));
})(typeof self !== "undefined" ? self : this, function (B) {
  "use strict";

  const KINDS = ["happy", "rule", "boundary", "negative", "edge", "question"];
  const KIND_LABEL = { happy: "Happy path", rule: "Rule", boundary: "Boundary", negative: "Negative", edge: "Edge case", question: "Check with the team" };
  const KEYWORDS = ["Given", "When", "Then", "And", "But"];

  const TARGETS = ["jira", "azure-devops"];

  function blankWork() {
    return { id: "", story: { asA: "", iWant: "", soThat: "" }, rules: "", scenarios: [], backlog: "jira" };
  }

  function clean(s) {
    return String(s === null || s === undefined ? "" : s).replace(/\s+/g, " ").trim();
  }

  function normalize(work) {
    const w = isObject(work) ? work : {};
    const st = isObject(w.story) ? w.story : {};
    const list = Array.isArray(w.scenarios) ? w.scenarios : [];
    return {
      id: clean(w.id).slice(0, 40),
      story: { asA: clean(st.asA), iWant: clean(st.iWant), soThat: clean(st.soThat) },
      rules: typeof w.rules === "string" ? w.rules.replace(/\r\n?/g, "\n") : "",
      scenarios: list.filter(isObject).map((s) => ({
        title: clean(s.title),
        kind: KINDS.includes(s.kind) ? s.kind : "rule",
        steps: typeof s.steps === "string" ? s.steps.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).join("\n") : "",
      })),
      backlog: TARGETS.includes(w.backlog) ? w.backlog : "jira",
    };
  }

  function parseRules(text) {
    return String(text || "")
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim().replace(/[.;]+$/, ""))
      .filter(Boolean);
  }

  // ---------------------------------------------------------------------------
  // Reading the story

  // "As a customer" or "customer" -> "customer"
  function roleOf(story) {
    const r = clean(story && story.asA).replace(/^as\s+(an?|the)?\s*/i, "").replace(/^(an?|the)\s+/i, "");
    return r || "user";
  }

  // "I want to place an order" -> "place an order"
  function actionOf(story) {
    let a = clean(story && story.iWant).replace(/^i\s+want\s+/i, "").replace(/^(to|be able to)\s+/i, "").replace(/^(be able to)\s+/i, "");
    a = a.replace(/[.!]+$/, "").replace(/\bmy\b/gi, "their").replace(/\bme\b/gi, "them").replace(/\bmyself\b/gi, "themselves");
    return a || "complete the task";
  }

  function benefitOf(story) {
    return clean(story && story.soThat).replace(/^so\s+that\s+/i, "").replace(/[.!]+$/, "");
  }

  function featureName(story) {
    const a = clean(story && story.iWant).replace(/^i\s+want\s+/i, "").replace(/^(to|be able to)\s+/i, "").replace(/[.!]+$/, "");
    return a ? cap(a) : "New feature";
  }

  // "S-1 Start a return", or just the feature name when there's no ID.
  function storyTitle(work) {
    const w = isObject(work) ? work : {};
    const id = clean(w.id).slice(0, 40);
    const name = featureName(w.story);
    return id ? `${id} ${name}` : name;
  }

  // ---------------------------------------------------------------------------
  // Reading a rule with a number in it

  const COMPARATORS = [
    [/^(?:more than|greater than|over|above|exceeds?|exceeding|longer than|after|>)$/i, "gt"],
    [/^(?:at least|minimum of|minimum|min|no less than|no fewer than|>=)$/i, "gte"],
    [/^(?:less than|fewer than|under|below|shorter than|before|<)$/i, "lt"],
    [/^(?:at most|up to|no more than|maximum of|maximum|max|within|<=)$/i, "lte"],
  ];
  const COMP_WORDS = "more than|greater than|over|above|exceeds|exceed|exceeding|longer than|after|at least|minimum of|minimum|min|no less than|no fewer than|less than|fewer than|under|below|shorter than|before|at most|up to|no more than|maximum of|maximum|max|within|>=|<=|>|<";
  const UNITS = /^(characters?|chars?|letters?|digits?|numbers?|days?|hours?|minutes?|seconds?|weeks?|months?|years?|items?|units?|times?|attempts?|tries|people|persons?|guests?|seats?|lines?|files?|pages?|words?|kg|lbs?|mb|gb|kb|percent|%)$/i;
  const TIME_UNITS = /^(days?|hours?|minutes?|seconds?|weeks?|months?|years?)$/i;
  const OUTCOME_START = /^(?:,\s*)?(?:then\s+)?(needs?|requires?|require|must|should|shall|gets?|get|are|is|will|can|cannot|can't|may|go|goes|trigger|triggers|show|shows|send|sends|be|become|becomes|qualif(?:y|ies)|have|has|need)\b/i;
  const HAPPENS = /\b(expires?|times? out|locks?|is locked|closes?|ends?|is cancelled|is canceled|is archived|is deleted)$/i;
  // Words after the number that say when, not what happens: "2 days in advance".
  const TAIL_START = /^(per|each|a|an|in|of|for|on|at|from|to|ahead|before|after|beforehand|early|earlier|prior|since|ago|later)\b/i;
  // Words at the end of the subject that only join it to the number:
  // "Refunds are allowed", "The new password must be", "Orders of".
  const JOINING = new Set(["must", "should", "shall", "will", "would", "could", "can", "cannot", "can't", "may", "might",
    "is", "are", "be", "been", "being", "has", "have", "had", "to", "need", "needs", "of", "with", "only", "still",
    "also", "limited", "contain", "contains", "allow", "allows", "who", "that", "which"]);
  const ALLOWED = /^(allowed|permitted)$/i;
  const AUX = /\b(is|are|was|were|be|been|must|should|shall|can|cannot|can't|will|may|could|would)\b/i;
  // Verbs a rule or story often starts with, and the word for "done":
  // "Attach up to 5 files" -> "6 files are attached".
  const VERBS = {
    accept: "accepted", add: "added", apply: "applied", approve: "approved", assign: "assigned", attach: "attached",
    audit: "audited", authorise: "authorised", authorize: "authorized", book: "booked", borrow: "borrowed",
    buy: "bought", cancel: "cancelled", change: "changed", check: "checked", choose: "chosen", claim: "claimed",
    collect: "collected", complete: "completed", confirm: "confirmed", create: "created", decline: "declined",
    delete: "deleted", deliver: "delivered", download: "downloaded", edit: "edited", enrol: "enrolled",
    enroll: "enrolled", enter: "entered", export: "exported", extend: "extended", import: "imported",
    inspect: "inspected", invite: "invited", issue: "issued", join: "joined", make: "made", order: "ordered",
    pay: "paid", pick: "picked", place: "placed", post: "posted", print: "printed", publish: "published",
    raise: "raised", redeem: "redeemed", refund: "refunded", register: "registered", reject: "rejected",
    remove: "removed", renew: "renewed", rent: "rented", request: "requested", reserve: "reserved", reset: "reset",
    return: "returned", review: "reviewed", save: "saved", schedule: "scheduled", select: "selected", sell: "sold",
    send: "sent", share: "shared", ship: "shipped", sign: "signed", spend: "spent", store: "stored",
    submit: "submitted", transfer: "transferred", update: "updated", upload: "uploaded", validate: "validated",
    verify: "verified", withdraw: "withdrawn",
  };
  const DONE = new Set(Object.values(VERBS));
  // Verbs that make "Managers approve requests over 5 days" a rule about who
  // has to act, not a limit on what can be entered.
  const ACTOR_VERBS = /^(approve|review|check|verify|confirm|authori[sz]e|sign|inspect|audit|validate)$/i;
  const NUMBER_RE = new RegExp(
    `^(.*?)(${COMP_WORDS})\\s*([$£€])?\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*(%|[A-Za-z]+)?(.*)$`,
    "i"
  );
  const OR_MORE_RE = /^(.*?)([$£€])?\s*(\d[\d,]*(?:\.\d+)?)\s*(%|[A-Za-z]+)?\s+or\s+(more|greater|above|less|fewer|under|below)\b(.*)$/i;

  function compFor(word) {
    for (const [re, op] of COMPARATORS) if (re.test(word.trim())) return op;
    return null;
  }

  function readNumberRule(rule) {
    const text = clean(rule);
    let m = text.match(OR_MORE_RE);
    let before, currency, num, unit, rest, op;
    if (m) {
      [, before, currency, num, unit, , rest] = m;
      op = /more|greater|above/i.test(m[5]) ? "gte" : "lte";
    } else {
      m = text.match(NUMBER_RE);
      if (!m) return null;
      [, before, , currency, num, unit, rest] = m;
      op = compFor(m[2]);
      // "over" etc. must be a whole word, not the end of another word.
      if (/[a-z]$/i.test(before) && /^[a-z]/i.test(m[2])) return null;
    }
    if (!op) return null;
    unit = unit || "";
    rest = rest || "";
    if (unit && unit !== "%" && !UNITS.test(unit)) {
      rest = `${unit}${rest}`;
      unit = "";
    }
    const value = Number(num.replace(/,/g, ""));
    if (!isFinite(value)) return null;
    const decimals = (num.split(".")[1] || "").length;
    const step = currency || decimals ? Math.pow(10, -Math.max(decimals, currency ? 2 : 0)) : 1;
    let subject = clean(before).replace(/^(if|when|for|all|any|every)\s+/i, "").replace(/[,:]$/, "");
    let outcome = "";
    let happens = "";
    let tail = "";
    rest = clean(rest).replace(/^,\s*/, "");
    if (OUTCOME_START.test(rest)) outcome = rest.replace(/^then\s+/i, "");
    else if (rest && !TAIL_START.test(rest) && /^\w/.test(rest)) outcome = rest;
    else tail = rest;
    const h = subject.match(HAPPENS);
    if (h) {
      happens = h[1];
      subject = clean(subject.slice(0, h.index));
    }
    const read = readSubject(subject, outcome, happens);
    if (read.allowedTail !== undefined) {
      outcome = "";
      tail = read.allowedTail;
    }
    return {
      subject: read.subject, op, value, step, currency: currency || "", unit, outcome: read.outcome !== undefined ? read.outcome : outcome,
      happens, tail, verb: read.verb || "", modal: read.modal || "", imperative: Boolean(read.imperative),
      relative: read.relative || "", vague: Boolean(read.vague),
    };
  }

  // Works out what a rule's subject is about. Strips the words that only join
  // it to the number, one at a time ("Leave requests must be submitted" ->
  // "Leave requests", submitted, must), and spots subjects that are really a
  // sentence of their own ("Managers approve requests", "Attach").
  function readSubject(text, outcome, happens) {
    const out = {};
    let subject = text;

    // "Customers who spend" -> the customer spends $500.01
    const rel = subject.match(/^(.+?)\s+(?:who|that|which)\s+([a-z]+)(?:\s+(.*))?$/i);
    if (rel && !AUX.test(rel[2])) {
      out.subject = rel[1];
      out.relative = clean(`${rel[2]} ${rel[3] || ""}`);
      return out;
    }

    for (;;) {
      const m = subject.match(/^(.*\S)\s+(\S+)$|^(\S+)$/);
      if (!m) break;
      const word = (m[2] || m[3]).toLowerCase();
      const before = m[1] || "";
      if (ALLOWED.test(word) && !out.modal) {
        out.modal = "allowed";
      } else if (JOINING.has(word)) {
        if (!out.modal && /^(can|may)$/.test(word)) out.modal = "can";
        if (!out.modal && /^(cannot|can't)$/.test(word)) out.modal = "cannot";
        if (!out.modal && /^(must|should|shall|has|have|need|needs|will)$/.test(word)) out.modal = "must";
      } else if (!out.verb && !out.modal && before && /\b(be|been|is|are|get|gets)$/i.test(before) && (DONE.has(word) || /[a-z]{2,}ed$/.test(word))) {
        out.verb = word;
      } else break;
      subject = before;
    }
    if (out.modal === "must" && !out.verb) delete out.modal;
    out.subject = clean(subject);

    // "Up to 5 files can be attached", "Up to 3 guests are allowed per room"
    if (!out.subject && outcome) {
      const can = outcome.match(/^can be ([a-z]+)$/i);
      if (can) return Object.assign(out, { modal: "can", verb: can[1].toLowerCase(), outcome: "" });
      const allowed = outcome.match(/^(?:is|are)\s+(?:allowed|permitted)\b\s*(.*)$/i);
      if (allowed) return Object.assign(out, { modal: "allowed", allowedTail: clean(allowed[1]) });
    }
    if (happens || outcome || out.modal || out.verb) return out;

    const words = out.subject.split(" ").filter(Boolean);
    // "Attach up to 5 files": an instruction, not a thing to measure.
    if (words.length === 1 && VERBS[words[0].toLowerCase()] && text === words[0]) {
      return Object.assign(out, { subject: "", verb: VERBS[words[0].toLowerCase()], imperative: true });
    }
    // "Managers approve requests over 5 days": who has to act on what.
    const w = words[0] && /^(the|a|an)$/i.test(words[0]) ? words.slice(1) : words;
    if (w.length >= 3) {
      const verb = w[1].toLowerCase();
      const base = verb.replace(/s$/, "");
      const plural = /s$/i.test(w[0]);
      const agrees = plural ? Boolean(VERBS[verb]) : verb !== base && Boolean(VERBS[base]);
      if (agrees) {
        const object = w.slice(2).join(" ");
        const actor = singular(w[0].toLowerCase());
        const v = plural ? verb : base;
        if (ACTOR_VERBS.test(v) && w.length <= 5 && !/\b(on|in|for|to|from|with|by|of|at)\b/i.test(object)) {
          return Object.assign(out, { subject: object, outcome: `need ${article(actor)} ${actor} to ${v} it` });
        }
        return Object.assign(out, { subject: "", outcome: lowerFirst(out.subject), vague: true });
      }
    }
    if (AUX.test(out.subject)) return Object.assign(out, { subject: "", outcome: lowerFirst(out.subject), vague: true });
    return out;
  }

  // The values just inside and just outside a limit, and whether the rule
  // applies at each one.
  function boundaryValues(limit) {
    const { op, value, step } = limit;
    const round = (n) => Math.round(n / step) * step;
    const below = round(value - step);
    const above = round(value + step);
    const applies = { gt: (v) => v > value, gte: (v) => v >= value, lt: (v) => v < value, lte: (v) => v <= value }[op];
    return [below, value, above].filter((v) => v >= 0 || value < 0).map((v) => ({ value: v, applies: applies(v), atLimit: v === value }));
  }

  function formatValue(limit, v) {
    const n = limit.step < 1 ? v.toFixed(Math.round(-Math.log10(limit.step))) : String(v);
    const [int, dec] = n.split(".");
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    const shown = dec ? `${grouped}.${dec}` : grouped;
    if (limit.currency) return `${limit.currency}${shown}`;
    if (limit.unit === "%" || /^percent$/i.test(limit.unit)) return `${shown}%`;
    if (!limit.unit) return shown;
    return `${shown} ${v === 1 ? singular(limit.unit) : plural(limit.unit)}`;
  }

  function singular(word) {
    if (/ies$/i.test(word)) return word.replace(/ies$/i, "y");
    if (/(ss|us)$/i.test(word) || !/s$/i.test(word)) return word;
    return word.replace(/s$/i, "");
  }

  function plural(word) {
    if (/s$/i.test(word) || /^(kg|lbs?|mb|gb|kb|people)$/i.test(word)) return word;
    if (/[^aeiou]y$/i.test(word)) return word.replace(/y$/i, "ies");
    return `${word}s`;
  }

  // "orders" -> "the order"; "the new password" stays as it is.
  function thingName(subject) {
    const s = clean(subject);
    if (!s) return "";
    if (/^(the|a|an|my|your|their|its|this|that)\b/i.test(s)) return lowerFirst(s);
    const words = s.split(" ");
    words[words.length - 1] = singular(words[words.length - 1]);
    return `the ${lowerFirst(words.join(" "))}`;
  }

  function givenFor(limit, v) {
    const shown = formatValue(limit, v);
    const thing = thingName(limit.subject);
    const time = TIME_UNITS.test(limit.unit);
    const tail = limit.tail ? ` ${limit.tail}` : "";
    const passed = () => {
      const since = limit.tail.match(/^(?:of|from|after)\s+(.+)$/i);
      return `${shown} ${v === 1 ? "has" : "have"} passed${since ? ` since ${since[1]}` : tail}`;
    };
    if (limit.happens && time) return `${shown} ${v === 1 ? "has" : "have"} passed`;
    if (limit.vague) return limit.currency ? `the amount is ${shown}` : time ? passed() : `the value is ${shown}`;
    if (limit.imperative) {
      if (time) return `it is ${limit.verb} ${shown}${tail}`;
      return `${shown} ${v === 1 || limit.currency || !limit.unit ? "is" : "are"} ${limit.verb}${tail}`;
    }
    if (limit.relative) return `${thing} ${thirdPerson(limit.relative)} ${shown}${tail}`;
    if (time && (limit.verb || limit.modal)) {
      // "the leave request is submitted 1 day in advance", or else
      // "29 days have passed since delivery"
      if (limit.verb && thing && limit.tail && !/^(of|from)\b/i.test(limit.tail) && !/^(can|cannot|allowed)$/.test(limit.modal)) {
        return `${thing} is ${limit.verb} ${shown}${tail}`;
      }
      return passed();
    }
    if (thing) {
      if (limit.currency) return `${thing} amount is ${shown}`;
      if (limit.unit && !time && /^(characters?|chars?|letters?|digits?|words?)$/i.test(limit.unit)) return `${thing} is ${shown} long`;
      if (limit.unit && !time) return `${thing} has ${shown}${tail}`;
      if (time) return `${thing} is ${shown} long`;
      return `${thing} is ${shown}`;
    }
    return `there ${v === 1 ? "is" : "are"} ${shown}${tail}`;
  }

  // "spend" -> "spends", "have 3 children" -> "has 3 children"
  function thirdPerson(phrase) {
    const [first, ...more] = phrase.split(" ");
    let v = first.toLowerCase();
    if (v === "have") v = "has";
    else if (/[^s]s$/.test(v)) {
      // already "spends", after a singular "A customer who spends"
    } else if (/[^aeiou]y$/.test(v)) v = v.replace(/y$/, "ies");
    else if (/(s|sh|ch|x|z|o)$/.test(v)) v = `${v}es`;
    else v = `${v}s`;
    return [v, ...more].join(" ");
  }

  // "a" or "an" for the sound of the word: "a user", "a unit", "a one-off",
  // "a European", "an hour", "an HR manager", "an admin".
  function article(word) {
    const w = String(word || "").trim();
    const acronym = w.match(/^([A-Z])[A-Z0-9]+\b/);
    if (acronym) return /[AEFHILMNORSX]/.test(acronym[1]) ? "an" : "a";
    const lower = w.toLowerCase();
    if (/^(one\b|one-|once\b|uni|eu|ewe|u[bcdfgjklmnpqrstvwxz][aeiou])/.test(lower) && !/^un[aeiou]/.test(lower) || /^uni/.test(lower)) return "a";
    if (/^(hour|honest|honou?r|heir)/.test(lower)) return "an";
    return /^[aeiou]/.test(lower) ? "an" : "a";
  }

  // ---------------------------------------------------------------------------
  // Understanding a rule

  const ERROR_WORDS = /\b(error|errors|reject|rejects|rejected|block|blocks|blocked|warn|warning|stop|stops|prevent|prevents|deny|denies|refuse|refuses|not allowed|disallow|cannot|can't|must not|should not|isn't allowed|is not allowed|fail|fails)\b/i;
  const REQUIRED_RE = /^(?:the\s+)?(.+?)\s+(?:is|are)\s+(?:required|mandatory|compulsory)$|^(?:the\s+)?(.+?)\s+(?:must not|cannot|can't|should not)\s+be\s+(?:empty|blank|left empty|left blank)$|^(?:the\s+)?(?:user|they|customer|you)?\s*must\s+(?:enter|provide|fill in|give|add|choose|select|pick)\s+(.+)$|^(?:a|an|the)?\s*(.+?)\s+must be (?:entered|provided|filled in|given|selected|chosen)$/i;
  const DATE_RE = /\b(date|day|time|deadline|appointment|booking)\b.*\b(in the past|in the future|before today|after today|earlier than today|later than today|past|future)\b/i;

  function readRule(rule) {
    const text = clean(rule);
    const req = text.match(REQUIRED_RE);
    if (req) {
      const field = clean(req[1] || req[2] || req[3] || req[4]);
      return { type: "required", text, field: field.replace(/^(the|a|an)\s+/i, "") };
    }
    const split = splitCondition(text);
    const condition = split ? split.condition : text;
    const outcome = split ? split.outcome : "";
    const date = condition.match(DATE_RE) || (!split && text.match(DATE_RE));
    if (date) {
      const past = /past|before today|earlier than today/i.test(date[2]);
      const field = thingName(clean(condition.replace(DATE_RE, "$1")).replace(/^(if|when)\s+/i, "").replace(/\s+(is|are)$/i, "")) || `the ${date[1].toLowerCase()}`;
      const isError = ERROR_WORDS.test(outcome || text);
      return { type: "date", text, field, past, outcome: outcome || (isError ? "show an error" : ""), isError };
    }
    const limit = readNumberRule(split ? split.condition : text);
    if (limit) {
      if (split && !limit.outcome) limit.outcome = split.outcome;
      return { type: "limit", text, limit, isError: ERROR_WORDS.test(limit.outcome) };
    }
    if (split) return { type: "condition", text, condition: split.condition, outcome: split.outcome, isError: ERROR_WORDS.test(split.outcome) };
    return { type: "other", text, isError: ERROR_WORDS.test(text) };
  }

  function splitCondition(text) {
    let m = text.match(/^(?:if|when|whenever)\s+(.+?)(?:,\s*|\s+then\s+)(.+)$/i);
    if (m) return { condition: clean(m[1]), outcome: clean(m[2].replace(/^then\s+/i, "")) };
    m = text.match(/^(.+?)\s+(?:if|when|whenever|unless)\s+(.+)$/i);
    if (m && !/^(?:if|when)\b/i.test(m[1])) {
      const unless = /\sunless\s/i.test(text);
      return { condition: clean(unless ? `not (${m[2]})` : m[2]), outcome: clean(m[1]) };
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Writing scenarios

  function generate(story, rulesText) {
    const role = roleOf(story);
    const action = actionOf(story);
    const benefit = benefitOf(story);
    const who = `the ${role}`;
    const a = article(role);
    const rules = parseRules(rulesText);
    const out = [];
    const add = (title, kind, given, when, then) => out.push({ title, kind, steps: lines(given, when, then) });
    const accepted = (noun) => `${noun && noun !== "the value" ? noun : "it"} is accepted and no error message is shown`;

    // "place an order" -> "the order is placed", something anyone can check.
    const done = doneLine(action);
    const happyThen = done ? [done, "a confirmation is shown"] : [`${who} can ${action}`];
    if (benefit) happyThen.push(`the goal is met: ${benefit}`);
    add(`${cap(action)} with valid details`, "happy", [`${a} ${role}`, "every rule below is met"], [`${who} tries to ${action}`], happyThen);

    let hasRequired = false;
    for (const rule of rules) {
      const r = readRule(rule);
      if (r.type === "required") {
        hasRequired = true;
        const f = thingName(r.field);
        add(`${cap(r.field)} is missing`, "negative", [`${a} ${role}`, `${f} is left empty`], [`${who} tries to ${action}`], [`an error message asks for ${f}`, "nothing is saved"]);
        add(`${cap(r.field)} has only spaces`, "edge", [`${a} ${role}`, `${f} has only spaces in it`], [`${who} tries to ${action}`], [`it is treated as empty and an error message asks for ${f}`]);
      } else if (r.type === "date") {
        const bad = r.past ? "yesterday" : "tomorrow";
        const good = r.past ? "tomorrow" : "yesterday";
        const result = r.isError ? "an error message explains the date isn't allowed" : cap(r.outcome || "the rule applies");
        add(`${cap(r.field)} is ${r.past ? "in the past" : "in the future"}`, r.isError ? "negative" : "rule", [`${a} ${role}`, `${r.field} is ${bad}`], [`${who} tries to ${action}`], r.isError ? [result, "nothing is saved"] : [result]);
        add(`${cap(r.field)} is ${good}`, "rule", [`${a} ${role}`, `${r.field} is ${good}`], [`${who} tries to ${action}`], [r.isError ? accepted(r.field) : "the rule does not apply"]);
        add(`${cap(r.field)} is today`, "question", [`${a} ${role}`, `${r.field} is today`], [`${who} tries to ${action}`], ["confirm with the team whether today is allowed"]);
      } else if (r.type === "limit") {
        const l = r.limit;
        const noun = thingName(l.subject) || "the value";
        // What the Then lines talk about: "the refund", "the files", or "it"
        const thing = thingName(l.subject);
        const counted = l.unit && !l.currency && !TIME_UNITS.test(l.unit) && !/^(%|percent)$/i.test(l.unit);
        for (const b of boundaryValues(l)) {
          const shown = formatValue(l, b.value);
          const [named, is] = thing ? [thing, "is"] : !counted ? ["it", "is"] : b.value === 1 ? [`the ${singular(l.unit)}`, "is"] : [`the ${plural(l.unit)}`, "are"];
          let then;
          if (l.happens) then = b.applies ? [`${noun} ${l.happens.replace(/^(expire|lock|close|end)$/i, "$1s")}`] : [`${noun} can still be used`];
          else if (l.outcome) then = b.applies ? (r.isError ? [lowerFirst(l.outcome), "nothing is saved"] : [resultLine(noun, l.outcome)]) : [r.isError ? accepted(noun) : notResultLine(noun, l.outcome)];
          else if (l.modal === "allowed") then = [`${named} ${is} ${b.applies ? "" : "not "}allowed`];
          else if (l.modal === "can" && l.verb) then = [`${named} ${b.applies ? "can" : "cannot"} be ${l.verb}`];
          else if (l.modal === "cannot" && l.verb) then = [`${named} ${b.applies ? "cannot" : "can"} be ${l.verb}`];
          else if (l.verb) then = b.applies ? [`${named} ${is} ${l.verb} and no error message is shown`] : ["an error message explains the limit", `${named} ${is} not ${l.verb}`];
          else then = b.applies ? [accepted(noun)] : ["an error message explains the limit", "nothing is saved"];
          // For "cannot be returned after 30 days" the side where the rule
          // applies is the one that's refused.
          const refused = l.modal === "cannot" ? b.applies : !b.applies;
          const kind = b.atLimit ? "boundary" : !refused ? "rule" : (l.outcome || l.happens) && !r.isError ? "rule" : "negative";
          add(`${limitTitle(l, shown)}${b.atLimit ? " (the limit)" : b.value < l.value ? " (just under)" : " (just over)"}`, kind, [givenFor(l, b.value)], [`${who} tries to ${action}`], then);
        }
      } else if (r.type === "condition") {
        add(cap(r.text), r.isError ? "negative" : "rule", [`${a} ${role}`, lowerFirst(r.condition)], [`${who} tries to ${action}`], r.isError ? [lowerFirst(r.outcome), "nothing is saved"] : [lowerFirst(r.outcome)]);
        add(`Not: ${lowerFirst(r.condition)}`, "rule", [`${a} ${role}`, `it is not true that ${lowerFirst(r.condition)}`], [`${who} tries to ${action}`], [r.isError ? accepted("") : notOutcome(r.outcome)]);
      } else {
        add(cap(r.text), r.isError ? "negative" : "rule", [`${a} ${role}`, "a case this rule covers"], [`${who} tries to ${action}`], [`the result follows the rule: ${lowerFirst(r.text)}`]);
      }
    }

    if (!hasRequired) add("Required details are missing", "edge", [`${a} ${role}`, "a required detail is left empty"], [`${who} tries to ${action}`], ["an error message says what is missing", "nothing is saved"]);
    add("Details are not valid", "edge", [`${a} ${role}`, "a detail has the wrong format, such as letters in a number field"], [`${who} tries to ${action}`], ["an error message says what to fix", "what was entered is kept, so it can be corrected"]);
    add("Sent twice by mistake", "edge", [`${a} ${role}`, `${who} has just tried to ${action}`], [`${who} tries again straight away, for example with a double click`], ["it is saved only once and no duplicate is created"]);
    return out;
  }

  // "place an order" -> "the order is placed"; "" when the verb isn't one
  // that leaves something to check, such as "see their orders".
  function doneLine(action) {
    const m = String(action || "").match(/^([a-z]+)\s+(.+)$/i);
    if (!m || !VERBS[m[1].toLowerCase()]) return "";
    let object = m[2].trim();
    if (/\d|\b(and|or)\b/i.test(object) || /^(for|to|in|on|at|with|from|up|out|off|back|down|into|onto|by|about|over)\b/i.test(object) || object.split(" ").length > 6) return "";
    object = /^(their|his|her|its|our|your)\b/i.test(object) ? object : `the ${object.replace(/^(an?|the|some)\s+/i, "")}`;
    const head = object.split(" ").pop();
    const plural = /[^su]s$/i.test(head) && !/(ss|us|is)$/i.test(head);
    return `${object} ${plural ? "are" : "is"} ${VERBS[m[1].toLowerCase()]}`;
  }

  // A title for one limit test, without the "(just under)" part.
  function limitTitle(l, shown) {
    const thing = thingName(l.subject);
    const time = TIME_UNITS.test(l.unit);
    const tail = l.tail ? ` ${l.tail}` : "";
    if (l.vague) return shown;
    if (l.imperative) {
      const verb = Object.keys(VERBS).find((k) => VERBS[k] === l.verb) || "";
      return cap(`${verb} ${shown}${tail}`.trim());
    }
    if (!thing) return `${shown}${tail}`;
    const name = cap(thing.replace(/^the /, ""));
    if (time && (l.verb || l.modal)) return l.verb && l.tail && !/^(of|from)\b/i.test(l.tail) ? `${name} ${l.verb} ${shown}${tail}` : `${name} after ${shown}`;
    if (time && !l.happens) return `${name} of ${shown}`;
    return `${name} at ${shown}`;
  }

  // "the order" + "need approval" -> "the order needs approval"
  function resultLine(noun, outcome) {
    const o = lowerFirst(outcome);
    const m = o.match(/^(need|require|get|qualify|go|trigger|become|have)\b(.*)$/i);
    if (!m) return /^(is|are|will|can|must|should|may|cannot|can't|needs|requires|gets|qualifies|goes|triggers|becomes|has)\b/i.test(o) ? `${noun} ${o}` : o;
    const verb = { qualify: "qualifies", go: "goes", have: "has" }[m[1].toLowerCase()] || `${m[1].toLowerCase()}s`;
    return `${noun} ${verb}${m[2]}`;
  }

  // The other side of a rule: "the order" + "need approval" -> "the order
  // does not need approval". Falls back to naming the rule when the outcome
  // doesn't start with a verb we can turn round.
  function notResultLine(noun, outcome) {
    const o = lowerFirst(outcome);
    const turned = negateVerb(o);
    return turned ? `${noun} ${turned}` : `this rule does not apply (no “${o}”)`;
  }

  // The same for a whole outcome: "they get free shipping" -> "they do not
  // get free shipping", "a fee is charged" -> "a fee is not charged".
  function notOutcome(outcome) {
    const o = lowerFirst(outcome);
    const words = o.split(" ");
    // The subject is a pronoun, or "the"/"a" and one or two more words.
    const sizes = /^(they|we|you|it|he|she|i)$/i.test(words[0]) ? [1] : /^(the|a|an|their|his|her|its|our|your)$/i.test(words[0]) ? [2, 3] : [];
    for (const n of sizes) {
      const subject = words.slice(0, n).join(" ");
      const head = words[n - 1];
      const plural = /^(they|we|you|i)$/i.test(head) || (/[^s]s$/i.test(head) && !/(ss|us|is)$/i.test(head));
      const turned = words.length > n && negateVerb(words.slice(n).join(" "), plural);
      if (turned) return `${subject} ${turned}`;
    }
    return `this rule does not apply (no “${o}”)`;
  }

  // "needs approval" or "need approval" -> "does not need approval";
  // "is charged" -> "is not charged"; "" when the verb isn't one of these.
  function negateVerb(text, plural) {
    const BASE = { needs: "need", requires: "require", gets: "get", qualifies: "qualify", goes: "go", triggers: "trigger", becomes: "become", has: "have", receives: "receive", pays: "pay" };
    let m = text.match(/^(needs?|requires?|gets?|qualif(?:y|ies)|go(?:es)?|triggers?|becomes?|has|have|receives?|pays?)\b(.*)$/i);
    if (m) {
      const verb = m[1].toLowerCase();
      return `${plural ? "do" : "does"} not ${BASE[verb] || verb}${m[2]}`;
    }
    m = text.match(/^(is|are|will|should|may|must)\s+(?!not\b)(.+)$/i);
    if (m) return `${m[1].toLowerCase()} not ${m[2]}`;
    m = text.match(/^can\s+(?!not\b)(.+)$/i);
    return m ? `cannot ${m[1]}` : "";
  }

  function lines(given, when, then) {
    const part = (word, list) => list.map((s, i) => `${i === 0 ? word : "And"} ${s}`);
    return [...part("Given", given), ...part("When", when), ...part("Then", then)].join("\n");
  }

  // ---------------------------------------------------------------------------
  // Vague words

  const VAGUE = [
    ["fast", "Say how fast, for example within 2 seconds."],
    ["quick", "Say how quick, for example within 2 seconds."],
    ["quickly", "Say how quickly, for example within 2 seconds."],
    ["slow", "Say what counts as slow, in seconds."],
    ["easy", "Say what makes it easy, for example done in 3 steps or fewer."],
    ["easily", "Say what makes it easy, for example done in 3 steps or fewer."],
    ["simple", "Say what simple means here, for example one screen."],
    ["user-friendly", "Name the thing that should be easy and how you'll check it."],
    ["intuitive", "Say what a new user should manage without help."],
    ["efficient", "Say what should take less time or effort, and how much."],
    ["flexible", "List the options it must support."],
    ["robust", "Say which failures it must handle."],
    ["seamless", "Say which steps should need no extra action."],
    ["secure", "Name the protection, for example who may see the data."],
    ["reliable", "Say how often it may fail, or how it recovers."],
    ["scalable", "Give the numbers it must handle."],
    ["appropriate", "Say what the appropriate value or message is."],
    ["appropriately", "Say exactly what should happen."],
    ["properly", "Say exactly what should happen."],
    ["correctly", "Say what the correct result is."],
    ["etc", "List every case instead of etc."],
    ["and so on", "List every case."],
    ["some", "Give the exact number or list."],
    ["several", "Give the exact number."],
    ["many", "Give the exact number."],
    ["few", "Give the exact number."],
    ["large", "Give the size or number."],
    ["small", "Give the size or number."],
    ["often", "Say how often."],
    ["usually", "Say when it doesn't, too."],
    ["normally", "Say what happens in the other cases."],
    ["soon", "Give the time limit."],
    ["asap", "Give the time limit."],
    ["as needed", "Say who decides and when."],
    ["if possible", "Say what happens when it isn't possible."],
    ["better", "Better than what? Give a measure."],
    ["improved", "Improved by how much? Give a measure."],
    ["optimal", "Say what you'll measure."],
    ["nice", "Say what it should look or do."],
    ["clean", "Say what it should look like."],
    ["modern", "Say what it should look like or do."],
    ["minimal", "Give a number or a limit."],
    ["reasonable", "Give the number or limit."],
    ["relevant", "Say what counts as relevant."],
    ["handle", "Say what should happen, not just that it is handled."],
    ["support", "Say what should happen, step by step."],
  ];

  function findVague(text) {
    const found = [];
    const s = String(text || "");
    for (const [word, suggestion] of VAGUE) {
      const re = new RegExp(`(^|[^A-Za-z-])(${word.replace(/[-]/g, "\\-").replace(/ /g, "\\s+")})(?![A-Za-z-])`, "i");
      if (re.test(s)) found.push({ word, suggestion });
    }
    return found;
  }

  // Each entry has a target, the field to fix:
  //   { story: "asA" | "iWant" | "soThat" }, { rule: index }, or
  //   { scenario: index, part: "title" | "steps" }
  function vagueReport(work) {
    const w = normalize(work);
    const report = [];
    const push = (where, parts) => {
      const seen = new Set();
      for (const [text, target] of parts) {
        for (const v of findVague(text)) {
          if (seen.has(v.word)) continue;
          seen.add(v.word);
          report.push({ where, word: v.word, suggestion: v.suggestion, target });
        }
      }
    };
    push("the story", ["asA", "iWant", "soThat"].map((k) => [w.story[k], { story: k }]));
    parseRules(w.rules).forEach((r, i) => push(`rule ${i + 1}`, [[r, { rule: i }]]));
    w.scenarios.forEach((s, i) => push(`scenario ${i + 1}`, [[s.title, { scenario: i, part: "title" }], [s.steps, { scenario: i, part: "steps" }]]));
    return report;
  }

  // Where each rule's line is in the rules box, as { start, end } offsets, in
  // the same order as parseRules, so "rule 3" can be selected.
  function ruleLineRanges(text) {
    const s = String(text || "");
    const out = [];
    let start = 0;
    for (const line of s.split("\n")) {
      if (parseRules(line).length) out.push({ start, end: start + line.replace(/\r$/, "").length });
      start += line.length + 1;
    }
    return out;
  }

  // Where a vague word is in some text, between from and to, or null.
  function wordRange(text, word, from, to) {
    const s = String(text || "");
    const a = from || 0;
    const part = s.slice(a, to === undefined ? s.length : to);
    const re = new RegExp(`(^|[^A-Za-z-])(${String(word).replace(/[-]/g, "\\-").replace(/ /g, "\\s+")})(?![A-Za-z-])`, "i");
    const m = part.match(re);
    return m ? { start: a + m.index + m[1].length, end: a + m.index + m[1].length + m[2].length } : null;
  }

  // The first line of a scenario's steps that doesn't start with Given, When,
  // Then, And or But, as { start, end } offsets, or null.
  function badStepRange(steps) {
    const s = String(steps || "");
    let start = 0;
    for (const line of s.split("\n")) {
      const t = line.trim();
      const first = (t.match(/^(\w+)/) || [, ""])[1].toLowerCase();
      if (t && !KEYWORDS.some((k) => k.toLowerCase() === first)) return { start: start + line.indexOf(t), end: start + line.indexOf(t) + t.length };
      start += line.length + 1;
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // A whole story pasted into one field

  const STORY_RE = /^(?:([A-Z][A-Z0-9]*-\d+)\s*[:.\-–—]?\s*)?(?:(?:user\s+)?story\s*[:.\-–—]\s*)?as\s+(?:an?\s+|the\s+)?(.+?),?\s+I\s+(?:want|need|would like|wish)\s+(.+?)(?:,?\s+so\s+(?:that\s+)?(.+?))?\s*[.!]?$/i;
  // An issue key at the start of a title line: "RET-12 Start a return".
  const TITLE_KEY = /^([A-Z][A-Z0-9]*-\d+)\s*[:.\-–—]?\s+\S/;

  // "As a customer, I want to … so that …" -> { id, asA, iWant, soThat, rest },
  // or null when the text isn't shaped like a story. The story is the first
  // paragraph; any lines after it (criteria, notes) come back in rest. An
  // issue key in front of it ("S-1: As a …") comes back as id, else id is "".
  function parseStoryText(text) {
    const lines = String(text || "").replace(/\r\n?/g, "\n").trim().split("\n");
    let end = 1;
    while (end < lines.length && lines[end].trim() && !/^\s*(?:[-*•]|\d+[.)]|given\b|acceptance criteria\b|rules\b|notes\b)/i.test(lines[end])) end++;
    const m = clean(lines.slice(0, end).join(" ")).match(STORY_RE);
    if (!m) return null;
    const want = clean(m[3]).replace(/[,.;]+$/, "");
    const rest = lines.slice(end).map((l) => l.trim())
      .filter((l) => l && !/^(?:acceptance criteria|business rules|rules|notes)\s*:?$/i.test(l))
      .join("\n");
    return { id: m[1] ? m[1].toUpperCase() : "", asA: clean(m[2]), iWant: want, soThat: clean(m[4] || "").replace(/[.!]+$/, ""), rest };
  }

  // ---------------------------------------------------------------------------
  // Checking one scenario's steps

  function checkSteps(steps) {
    const ls = String(steps || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const problems = [];
    if (!ls.length) return ["It has no steps yet."];
    const first = ls.map((l) => (l.match(/^(\w+)/) || [, ""])[1]);
    const bad = ls.filter((l, i) => !KEYWORDS.some((k) => k.toLowerCase() === first[i].toLowerCase()));
    if (bad.length) problems.push(`Start every line with Given, When, Then, And or But. Check: “${bad[0]}”.`);
    const has = (k) => first.some((w) => w.toLowerCase() === k);
    if (!has("given")) problems.push("Add a Given line: the starting situation.");
    if (!has("when")) problems.push("Add a When line: what the person does.");
    if (!has("then")) problems.push("Add a Then line: what should happen.");
    const order = first.map((w) => w.toLowerCase()).filter((w) => ["given", "when", "then"].includes(w));
    if (order.join(" ") !== [...order].sort((x, y) => ["given", "when", "then"].indexOf(x) - ["given", "when", "then"].indexOf(y)).join(" ")) problems.push("Put the lines in the order Given, When, Then.");
    if (first.filter((w) => w.toLowerCase() === "when").length > 1) problems.push("It has more than one When. Think about splitting it into two scenarios.");
    return problems;
  }

  // ---------------------------------------------------------------------------
  // Exports

  function storyLines(story) {
    const out = [];
    if (story.asA) out.push(`As ${/^as\s/i.test(story.asA) ? story.asA.replace(/^as\s+/i, "") : withArticle(story.asA)}`);
    if (story.iWant) out.push(`I want ${story.iWant.replace(/^i\s+want\s+/i, "")}`);
    if (story.soThat) out.push(`So that ${story.soThat.replace(/^so\s+that\s+/i, "")}`);
    return out;
  }

  function withArticle(role) {
    return /^(an?|the)\s/i.test(role) ? role : `${article(role)} ${role}`;
  }

  function stepLines(steps) {
    return String(steps || "").split("\n").map((l) => l.trim()).filter(Boolean);
  }

  function toMarkdown(work) {
    const w = normalize(work);
    const out = [`# ${storyTitle(w)}`, ""];
    const sl = storyLines(w.story);
    if (sl.length) out.push(...sl.map((l) => `${l}  `), "");
    out.push("## Acceptance criteria", "");
    w.scenarios.forEach((s, i) => {
      out.push(`### AC-${i + 1}: ${s.title || "Untitled scenario"}`, "");
      for (const l of stepLines(s.steps)) {
        const m = l.match(/^(\w+)\s+(.*)$/);
        out.push(m && KEYWORDS.includes(cap(m[1].toLowerCase())) ? `- **${cap(m[1].toLowerCase())}** ${m[2]}` : `- ${l}`);
      }
      out.push("");
    });
    return out.join("\n").replace(/\n+$/, "\n");
  }

  // The story's ID is a tag on the feature: "@S-1".
  function toGherkin(work) {
    const w = normalize(work);
    const out = w.id ? [`@${w.id.replace(/\s+/g, "-")}`] : [];
    out.push(`Feature: ${featureName(w.story)}`);
    for (const l of storyLines(w.story)) out.push(`  ${l}`);
    w.scenarios.forEach((s, i) => {
      out.push("", `  Scenario: AC-${i + 1} ${s.title || "Untitled scenario"}`);
      for (const l of stepLines(s.steps)) out.push(`    ${l}`);
    });
    return `${out.join("\n")}\n`;
  }

  function toCSV(work) {
    const w = normalize(work);
    const rows = [["ID", "Scenario", "Type", "Given", "When", "Then"]];
    w.scenarios.forEach((s, i) => {
      const parts = { given: [], when: [], then: [] };
      let current = "given";
      for (const l of stepLines(s.steps)) {
        const m = l.match(/^(\w+)\s+(.*)$/);
        const k = m ? m[1].toLowerCase() : "";
        if (k === "given" || k === "when" || k === "then") current = k;
        parts[current].push(m && KEYWORDS.some((x) => x.toLowerCase() === k) ? (k === "and" || k === "but" ? `${cap(k)} ${m[2]}` : m[2]) : l);
      }
      rows.push([`AC-${i + 1}`, s.title, KIND_LABEL[s.kind], parts.given.join("\n"), parts.when.join("\n"), parts.then.join("\n")]);
    });
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v === null || v === undefined ? "" : v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // For "Copy formatted": a small HTML fragment that pastes into Word,
  // Outlook, Confluence, Jira or Teams as headings and lists with bold
  // Given/When/Then. Every piece of text is escaped, so nothing typed can
  // become markup.
  function toHTML(work) {
    const w = normalize(work);
    const out = [`<h2>${escapeHtml(storyTitle(w))}</h2>`];
    const sl = storyLines(w.story);
    if (sl.length) out.push(`<p>${sl.map(escapeHtml).join("<br>")}</p>`);
    out.push("<h3>Acceptance criteria</h3>");
    w.scenarios.forEach((s, i) => {
      out.push(`<h4>AC-${i + 1}: ${escapeHtml(s.title || "Untitled scenario")}</h4>`, "<ul>");
      for (const l of stepLines(s.steps)) {
        const m = l.match(/^(\w+)\s+(.*)$/);
        const kw = m && cap(m[1].toLowerCase());
        out.push(m && KEYWORDS.includes(kw) ? `<li><strong>${kw}</strong> ${escapeHtml(m[2])}</li>` : `<li>${escapeHtml(l)}</li>`);
      }
      out.push("</ul>");
    });
    return out.join("\n");
  }

  // The plain text that goes with it, for places that can't take formatting.
  function toPlainText(work) {
    const w = normalize(work);
    const out = [storyTitle(w)];
    const sl = storyLines(w.story);
    if (sl.length) out.push("", ...sl);
    out.push("", "Acceptance criteria");
    w.scenarios.forEach((s, i) => {
      out.push("", `AC-${i + 1}: ${s.title || "Untitled scenario"}`, ...stepLines(s.steps));
    });
    return `${out.join("\n")}\n`;
  }

  // ---------------------------------------------------------------------------
  // Hand-offs to and from other tools

  const TOOL_ID = "acceptance-criteria-generator";

  // The story as one sentence, or "" when there's no "I want" yet. A missing
  // role shows as [role], so Story Checker points it out.
  function storySentence(story) {
    const s = story || {};
    const want = clean(s.iWant).replace(/^i\s+want\s+/i, "").replace(/[.!]+$/, "");
    if (!want) return "";
    const role = clean(s.asA).replace(/^as\s+/i, "").replace(/[,.]+$/, "");
    const so = clean(s.soThat).replace(/^so\s+that\s+/i, "").replace(/[.!]+$/, "");
    return `As ${role ? withArticle(role) : "a [role]"}, I want ${want}${so ? `, so that ${so}` : ""}.`;
  }

  // For Story Checker: the feature name as the title, with the story's ID in
  // front ("S-1 Start a return", which Story Checker reads as its key), the
  // story sentence, then every scenario as in the Markdown export
  // ("### AC-1: …" and "- **Given** …"), so each one is read as a named
  // scenario of this story.
  function storyCheckerText(work) {
    const w = normalize(work);
    const sentence = storySentence(w.story);
    if (!sentence) return "";
    const out = [storyTitle(w), sentence];
    if (w.scenarios.length) out.push("", "Acceptance criteria:");
    w.scenarios.forEach((s, i) => {
      out.push("", `### AC-${i + 1}: ${s.title || "Untitled scenario"}`);
      for (const l of stepLines(s.steps)) {
        const m = l.match(/^(\w+)\s+(.*)$/);
        out.push(m && KEYWORDS.includes(cap(m[1].toLowerCase())) ? `- **${cap(m[1].toLowerCase())}** ${m[2]}` : `- ${l}`);
      }
    });
    return out.join("\n");
  }

  function storyCheckerPayload(work) {
    const text = storyCheckerText(work);
    if (!text) return null;
    const w = normalize(work);
    return { from: TOOL_ID, to: "story-checker", label: storyTitle(w), format: "stories", text, data: { title: featureName(w.story) } };
  }

  const STEP_RE = /^(?:[-*•]\s*)?(?:\*\*)?(given|when|then|and|but)(?:\*\*)?\s+(.+)$/i;
  const SCENARIO_RE = /^(?:scenario(?:\s+outline)?\s*:|#+\s*(?:scenario\s*:|ac-?\d+\s*[:.\-–—]))\s*(.*)$/i;
  const HEADING_RE = /^(?:#+\s*)?(?:acceptance criteria|business rules|rules|notes)\s*:?$/i;

  // A story sent by another tool, such as a card in Story Checker or a kept
  // story in Story Splitter: the sentence first, then its criteria. Plain
  // criteria become rules; Given/When/Then steps become scenarios, named by
  // a "Scenario:" or "### AC-1:" line above them. When no scenarios came
  // with the story, they're generated from it and the rules. Returns null
  // when there's nothing in it.
  function workFromStory(text, backlog, data) {
    const raw = String(text == null ? "" : text).replace(/\r\n?/g, "\n").trim();
    if (!raw) return null;
    const lines = raw.split("\n");
    // A short title line above the sentence is left out: there's no field
    // for it. An issue key at its start is the story's ID.
    let parsed = parseStoryText(raw);
    let titleKey = "";
    if (!parsed && lines.length > 1 && /^\s*(?:[A-Z][A-Z0-9]*-\d+\s*[:.\-–—]?\s*)?as\s/i.test(lines[1])) {
      parsed = parseStoryText(lines.slice(1).join("\n"));
      const k = parsed ? TITLE_KEY.exec(clean(lines[0])) : null;
      if (k) titleKey = k[1];
    }
    const d = isObject(data) ? data : {};
    const id = clean(d.id) || (parsed && parsed.id) || titleKey;
    const story = parsed ? { asA: parsed.asA, iWant: parsed.iWant, soThat: parsed.soThat } : { asA: "", iWant: clean(lines[0]), soThat: "" };
    const rest = parsed ? parsed.rest : lines.slice(1).join("\n");
    const rules = [];
    const scenarios = [];
    let current = null;
    for (const line of rest.split("\n")) {
      const l = clean(line);
      if (!l || HEADING_RE.test(l)) continue;
      const named = l.match(SCENARIO_RE);
      if (named) {
        current = { title: clean(named[1]), steps: [] };
        scenarios.push(current);
        continue;
      }
      const step = l.match(STEP_RE);
      if (step) {
        const kw = cap(step[1].toLowerCase());
        if (!current || (kw === "Given" && current.steps.some((x) => /^(?:When|Then)\b/.test(x)))) {
          current = { title: "", steps: [] };
          scenarios.push(current);
        }
        current.steps.push(`${kw} ${clean(step[2])}`);
        continue;
      }
      current = null;
      const rule = l.replace(/^(?:[-*•]|\d+[.)]|\[[ x]\])\s*/i, "").replace(/^ac-?\d+\s*[:.)\-–—]\s*/i, "").trim();
      if (rule) rules.push(rule);
    }
    const given = scenarios.filter((x) => x.steps.length).map((x, i) => ({ title: x.title || `Scenario ${i + 1}`, kind: "rule", steps: x.steps.join("\n") }));
    const work = normalize({ id, story, rules: rules.join("\n"), scenarios: given, backlog });
    const generated = !given.length;
    if (generated) work.scenarios = normalize({ scenarios: generate(work.story, work.rules) }).scenarios;
    return { work, scenarios: work.scenarios.length, generated };
  }

  // ---------------------------------------------------------------------------
  // Backlog CSV for Jira or Azure DevOps: one story, with every scenario as a
  // criterion on one line ("Title: Given … When … Then …").

  function backlogItem(work) {
    const w = normalize(work);
    return {
      title: featureName(w.story),
      story: storySentence(w.story),
      description: "",
      criteria: w.scenarios.map((s, i) => `${s.title || `AC-${i + 1}`}: ${stepLines(s.steps).join(" ")}`),
      type: "story",
      parent: "",
      priority: "",
      labels: w.id ? [w.id] : [],
    };
  }

  function toBacklogCSV(work, target) {
    return B ? B.toCSV([backlogItem(work)], target) : "";
  }

  // ---------------------------------------------------------------------------
  // Projects: what the list of projects says, what a comment can be about,
  // and the project pack

  function summaryText(work) {
    const w = normalize(work);
    const parts = [];
    if (w.scenarios.length) parts.push(countOf(w.scenarios.length, "scenario"));
    const rules = parseRules(w.rules).length;
    if (rules) parts.push(countOf(rules, "rule"));
    if (!parts.length && storySentence(w.story)) parts.push("A story, no scenarios yet");
    return parts.join(", ");
  }

  function countOf(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  // Each rule ("rule-1" …) and each scenario ("AC-1" …), numbered as on the page.
  function commentItems(work) {
    const w = normalize(work);
    const out = parseRules(w.rules).map((r, i) => ({ id: `rule-${i + 1}`, label: clip(`Rule ${i + 1}: ${r}`, 200) }));
    w.scenarios.forEach((s, i) => out.push({ id: `AC-${i + 1}`, label: clip(`AC-${i + 1}: ${s.title || "Untitled scenario"}`, 200) }));
    return out;
  }

  // What a comment id points at: { rule: index } or { scenario: index }, or null.
  function itemTarget(work, id) {
    const w = normalize(work);
    const m = /^(rule|AC)-(\d+)$/.exec(String(id || ""));
    if (!m) return null;
    const i = Number(m[2]) - 1;
    if (m[1] === "rule") return i < parseRules(w.rules).length ? { rule: i } : null;
    return i < w.scenarios.length ? { scenario: i } : null;
  }

  // The project pack: ### and #### headings, paragraphs and lists, with
  // typed text escaped so it can't add markup or links. The pack shows the
  // story's name and ID above it (storyTitle), so they aren't repeated here.
  function packMarkdown(work) {
    const w = normalize(work);
    const out = ["### Story", ""];
    const sentence = storySentence(w.story);
    out.push(sentence ? packText(sentence) : "_No story yet._", "");
    const rules = parseRules(w.rules);
    if (rules.length) out.push("#### Rules", "", ...rules.map((r) => `- ${packText(r)}`), "");
    out.push("### Acceptance criteria", "");
    if (!w.scenarios.length) out.push("_No scenarios yet._", "");
    w.scenarios.forEach((s, i) => {
      out.push(`#### AC-${i + 1}: ${packText(s.title || "Untitled scenario")}`, "");
      const ls = stepLines(s.steps);
      if (!ls.length) out.push("_No steps yet._");
      for (const l of ls) {
        const m = l.match(/^(\w+)\s+(.*)$/);
        const kw = m && cap(m[1].toLowerCase());
        out.push(m && KEYWORDS.includes(kw) ? `- **${kw}** ${packText(m[2])}` : `- ${packText(l)}`);
      }
      out.push("");
    });
    return out.join("\n").replace(/\n+$/, "\n");
  }

  function packText(s) {
    return clean(s).replace(/([\\`*_|<>[\]#])/g, "\\$1").replace(/^([+-]|\d+[.)])/, "\\$1");
  }

  function clip(s, n) {
    const t = clean(s);
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  }

  function escapeHtml(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  // ---------------------------------------------------------------------------

  function cap(s) {
    s = String(s || "");
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function lowerFirst(s) {
    s = String(s || "");
    return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  return {
    KINDS, KIND_LABEL, VAGUE,
    blankWork, normalize, parseRules, roleOf, actionOf, featureName, storyTitle,
    readNumberRule, readRule, boundaryValues, formatValue, generate,
    findVague, vagueReport, checkSteps, toMarkdown, toGherkin, toCSV, csvCell,
    article, parseStoryText, ruleLineRanges, wordRange, badStepRange, toHTML, toPlainText, escapeHtml,
    storySentence, storyCheckerText, storyCheckerPayload, workFromStory, backlogItem, toBacklogCSV,
    summaryText, commentItems, itemTarget, packMarkdown,
    hasBacklog: Boolean(B),
  };
});
