/*
 * The logic of Acceptance Criteria Generator. Pure functions, no DOM.
 * It is rule-based: it reads the story and each plain-language rule with
 * simple patterns and writes Given/When/Then scenarios from them. Nothing is
 * sent anywhere and nothing is guessed by AI.
 *
 * A work object looks like:
 *   { story: { asA, iWant, soThat }, rules: "one rule per line",
 *     scenarios: [{ title, kind, steps: "Given …\nWhen …\nThen …" }] }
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
 *   vagueReport(work)              vague words in the story, rules and scenarios
 *   checkSteps(steps)              problems with one scenario's steps
 *   featureName(story)             a title for the feature
 *   toMarkdown(work), toGherkin(work), toCSV(work)
 *
 * Runs in the browser (window.AcGen) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AcGen = Object.assign(root.AcGen || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const KINDS = ["happy", "rule", "boundary", "negative", "edge", "question"];
  const KIND_LABEL = { happy: "Happy path", rule: "Rule", boundary: "Boundary", negative: "Negative", edge: "Edge case", question: "Check with the team" };
  const KEYWORDS = ["Given", "When", "Then", "And", "But"];

  function blankWork() {
    return { story: { asA: "", iWant: "", soThat: "" }, rules: "", scenarios: [] };
  }

  function clean(s) {
    return String(s === null || s === undefined ? "" : s).replace(/\s+/g, " ").trim();
  }

  function normalize(work) {
    const w = isObject(work) ? work : {};
    const st = isObject(w.story) ? w.story : {};
    const list = Array.isArray(w.scenarios) ? w.scenarios : [];
    return {
      story: { asA: clean(st.asA), iWant: clean(st.iWant), soThat: clean(st.soThat) },
      rules: typeof w.rules === "string" ? w.rules.replace(/\r\n?/g, "\n") : "",
      scenarios: list.filter(isObject).map((s) => ({
        title: clean(s.title),
        kind: KINDS.includes(s.kind) ? s.kind : "rule",
        steps: typeof s.steps === "string" ? s.steps.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).join("\n") : "",
      })),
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
  const MODAL_TAIL = /\s+(must be|should be|has to be|have to be|needs to be|need to be|can be|cannot be|can't be|is|are|of|must have|should have|must contain|should contain|has|have|with|is limited to|are limited to|limited to|allows?|allowed)$/i;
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
    rest = clean(rest).replace(/^,\s*/, "");
    if (OUTCOME_START.test(rest)) outcome = rest.replace(/^then\s+/i, "");
    else if (rest && !/^(per|each|a|an|in|of|for|on|at|from|to)\b/i.test(rest) && /^\w/.test(rest)) outcome = rest;
    const tail = outcome ? "" : rest;
    const h = subject.match(HAPPENS);
    if (h) {
      happens = h[1];
      subject = clean(subject.slice(0, h.index));
    }
    subject = subject.replace(MODAL_TAIL, "");
    return { subject, op, value, step, currency: currency || "", unit, outcome, happens, tail };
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
    if (limit.happens && TIME_UNITS.test(limit.unit)) return `${shown} ${v === 1 ? "has" : "have"} passed`;
    if (thing) {
      if (limit.currency) return `${thing} amount is ${shown}`;
      if (limit.unit && !TIME_UNITS.test(limit.unit) && /^(characters?|chars?|letters?|digits?|words?)$/i.test(limit.unit)) return `${thing} is ${shown} long`;
      if (limit.unit && !TIME_UNITS.test(limit.unit)) return `${thing} has ${shown}`;
      if (limit.unit && TIME_UNITS.test(limit.unit)) return `${thing} is ${shown}`;
      return `${thing} is ${shown}`;
    }
    return `there ${v === 1 ? "is" : "are"} ${shown}${limit.tail ? ` ${limit.tail}` : ""}`;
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
    const a = /^[aeiou]/i.test(role) ? "an" : "a";
    const rules = parseRules(rulesText);
    const out = [];
    const add = (title, kind, given, when, then) => out.push({ title, kind, steps: lines(given, when, then) });

    const happyThen = [`${who} can ${action}`];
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
        add(`${cap(r.field)} is ${good}`, "rule", [`${a} ${role}`, `${r.field} is ${good}`], [`${who} tries to ${action}`], [r.isError ? "it is accepted" : "the rule does not apply"]);
        add(`${cap(r.field)} is today`, "question", [`${a} ${role}`, `${r.field} is today`], [`${who} tries to ${action}`], ["confirm with the team whether today is allowed"]);
      } else if (r.type === "limit") {
        const l = r.limit;
        const noun = thingName(l.subject) || "the value";
        for (const b of boundaryValues(l)) {
          const shown = formatValue(l, b.value);
          let then;
          if (l.happens) then = b.applies ? [`${noun} ${l.happens.replace(/^(expire|lock|close|end)$/i, "$1s")}`] : [`${noun} still works`];
          else if (l.outcome) then = b.applies ? (r.isError ? [lowerFirst(l.outcome), "nothing is saved"] : [resultLine(noun, l.outcome)]) : [r.isError ? "it is accepted" : `this rule does not apply (no “${l.outcome}”)`];
          else then = b.applies ? ["it is accepted"] : ["an error message explains the limit", "nothing is saved"];
          const kind = b.atLimit ? "boundary" : b.applies ? "rule" : (l.outcome || l.happens) && !r.isError ? "rule" : "negative";
          add(`${thingName(l.subject) ? `${cap(noun.replace(/^the /, ""))} at ${shown}` : `${shown}${l.tail ? ` ${l.tail}` : ""}`}${b.atLimit ? " (the limit)" : b.value < l.value ? " (just under)" : " (just over)"}`, kind, [givenFor(l, b.value)], [`${who} tries to ${action}`], then);
        }
      } else if (r.type === "condition") {
        add(cap(r.text), r.isError ? "negative" : "rule", [`${a} ${role}`, lowerFirst(r.condition)], [`${who} tries to ${action}`], r.isError ? [lowerFirst(r.outcome), "nothing is saved"] : [lowerFirst(r.outcome)]);
        add(`Not: ${lowerFirst(r.condition)}`, "rule", [`${a} ${role}`, `it is not true that ${lowerFirst(r.condition)}`], [`${who} tries to ${action}`], [r.isError ? "it is accepted" : `this rule does not apply (no “${lowerFirst(r.outcome)}”)`]);
      } else {
        add(cap(r.text), r.isError ? "negative" : "rule", [`${a} ${role}`, "a case this rule covers"], [`${who} tries to ${action}`], [`the result follows the rule: ${lowerFirst(r.text)}`]);
      }
    }

    if (!hasRequired) add("Required details are missing", "edge", [`${a} ${role}`, "a required detail is left empty"], [`${who} tries to ${action}`], ["an error message says what is missing", "nothing is saved"]);
    add("Details are not valid", "edge", [`${a} ${role}`, "a detail has the wrong format, such as letters in a number field"], [`${who} tries to ${action}`], ["an error message says what to fix", "what was entered is kept, so it can be corrected"]);
    add("Sent twice by mistake", "edge", [`${a} ${role}`, `${who} has just tried to ${action}`], [`${who} tries again straight away, for example with a double click`], ["it happens only once"]);
    return out;
  }

  // "the order" + "need approval" -> "the order needs approval"
  function resultLine(noun, outcome) {
    const o = lowerFirst(outcome);
    const m = o.match(/^(need|require|get|qualify|go|trigger|become|have)\b(.*)$/i);
    if (!m) return /^(is|are|will|can|must|should|may|cannot|can't|needs|requires|gets|qualifies|goes|triggers|becomes|has)\b/i.test(o) ? `${noun} ${o}` : o;
    const verb = { qualify: "qualifies", go: "goes", have: "has" }[m[1].toLowerCase()] || `${m[1].toLowerCase()}s`;
    return `${noun} ${verb}${m[2]}`;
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

  function vagueReport(work) {
    const w = normalize(work);
    const report = [];
    const push = (where, text) => {
      for (const v of findVague(text)) report.push({ where, word: v.word, suggestion: v.suggestion });
    };
    push("the story", [w.story.asA, w.story.iWant, w.story.soThat].join(" \n "));
    parseRules(w.rules).forEach((r, i) => push(`rule ${i + 1}`, r));
    w.scenarios.forEach((s, i) => push(`scenario ${i + 1}`, `${s.title}\n${s.steps}`));
    return report;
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
    return /^(an?|the)\s/i.test(role) ? role : `${/^[aeiou]/i.test(role) ? "an" : "a"} ${role}`;
  }

  function stepLines(steps) {
    return String(steps || "").split("\n").map((l) => l.trim()).filter(Boolean);
  }

  function toMarkdown(work) {
    const w = normalize(work);
    const out = [`# ${featureName(w.story)}`, ""];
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

  function toGherkin(work) {
    const w = normalize(work);
    const out = [`Feature: ${featureName(w.story)}`];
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
    blankWork, normalize, parseRules, roleOf, actionOf, featureName,
    readNumberRule, readRule, boundaryValues, formatValue, generate,
    findVague, vagueReport, checkSteps, toMarkdown, toGherkin, toCSV, csvCell,
  };
});
