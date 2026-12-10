/*
 * Decision table logic: combinations, matching, checks, simplify, exports and
 * CSV import. Pure functions only: no DOM, no network, no shared state.
 *
 * A table looks like this:
 *   {
 *     name: "Expedite late orders",        what the table decides (optional)
 *     conditions: [                          the columns on the left
 *       { name: "Days late", values: ["Less than 2", "2 or more"], phrase: "" }
 *     ],
 *     outcome: "What happens",               the outcome column's name
 *     outcomePhrase: "",                     wording for acceptance criteria (optional)
 *     useHandledBy: true,                    whether rules say who handles them
 *     hitPolicy: "unique" | "first",
 *     rules: [
 *       { when: ["Less than 2"], outcome: "No action", handledBy: "Rule", notes: "" }
 *     ]
 *   }
 *
 * rule.when has one entry per condition: one of that condition's values, or
 * ANY ("Any") when the condition doesn't matter. A combination (the page also
 * says "case") is an array with one value per condition. A rule matches a
 * combination when each of its entries is ANY or equal to the combination's.
 *
 * API
 *   ANY, HANDLED_BY, HIT_POLICIES, MAX_GENERATE, MAX_CHECK
 *   blankTable()                     a new table with two Yes/No conditions
 *   normalize(input)                 a clean copy of anything table-shaped
 *   newRule(when)                    an empty rule
 *   parseValues(text)                "Less than 2, 2 or more" -> ["Less than 2", "2 or more"]
 *   formatValues(values)             the reverse
 *   renamedValues(before, after)     Map of values edited in place, old -> new
 *   countCombinations(conditions)
 *   forEachCombination(conditions, fn)   calls fn(combo); return false to stop
 *   matches(rule, combo)
 *   generateRules(conditions, limit) { rules, total, capped }: one rule per combination
 *   analyze(table)                   the checks, see below
 *   summaryLine(analysis, table)     one plain-English sentence for the status line
 *   gapRules(table, analysis)        new rules that cover exactly the gaps
 *   simplify(table)                  { table, steps }: merges that change no decision
 *   handledBySummary(table)          { rows: [{ label, count, share }], total }
 *   toCSV(table), toMarkdown(table)
 *   toTSV(table)                     the CSV's rows, tab-separated, for pasting into Excel
 *   toHTML(table)                    the rules as an HTML table, for pasting into
 *                                    Word, Outlook, Confluence, Jira or Teams
 *   toAcceptanceCriteria(table, style)   style "gherkin" (default) or "sentences"
 *   toAcceptanceCriteriaHTML(table, style)  the same, as HTML with the keywords in bold
 *   packMarkdown(table)              the table's section of the project pack: counts,
 *                                    conditions, rules and checks, headings from ###
 *   summary(table)                   plain counts, such as "8 rules, 3 conditions, 4 outcomes"
 *   commentItems(table)              [{ id, label, target, kind, index }]: each condition,
 *                                    the outcome and each rule, for comments
 *   decidedCases(table)             per rule, the rows of cases it actually decides
 *   escapeHTML(text)
 *   defaultPhrase(condition)         how a condition reads when it has no phrase
 *   parseDelimited(text, delimiter)  CSV, semicolon or tab-separated text -> rows of cells
 *   importTable(text, current)       { table, notes } or { error }
 *
 * analyze(table) returns
 *   {
 *     total,     how many combinations the conditions make
 *     checked,   false when there are none, or more than MAX_CHECK
 *     covered,   how many combinations at least one rule matches
 *     gaps,      [combo] that no rule matches
 *     findings:  [ { level, kind, title, message, rules: [index], cases: [combo],
 *                    conditions: [index], field } ]
 *     flags:     one array per rule of { level, text }, short labels for its row
 *     counts:    { error, warning, info }
 *   }
 * level is "error", "warning" or "info". kind is one of: condition, value,
 * outcome, limit, gap, conflict, redundant, shadowed, exception, never.
 * Rule and condition indexes are zero-based; messages count from 1, like the
 * page. field says which box is at fault, so the page can go straight to it:
 * "name" or "values" of the conditions listed, "when" (a rule's value for the
 * condition listed), "outcome", or "" for the rule's row as a whole.
 *
 * Runs in the browser (window.DecisionTable) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DecisionTable = Object.assign(root.DecisionTable || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const ANY = "Any";
  const HANDLED_BY = ["Rule", "AI recommends, person decides", "Person decides"];
  const HIT_POLICIES = {
    unique: { name: "Unique", label: "Only one rule may match" },
    first: { name: "First", label: "First match wins" },
  };
  // A table with more rows than this stops being readable, and 256 is
  // already eight Yes/No conditions.
  const MAX_GENERATE = 256;
  // The checks visit every combination. This keeps them well under a second.
  const MAX_CHECK = 50000;
  const NO_MATCH = "\u0000no match";

  // ---------------------------------------------------------------------------
  // Building and cleaning tables

  function blankTable() {
    return {
      name: "",
      conditions: [
        { name: "Condition 1", values: ["Yes", "No"], phrase: "" },
        { name: "Condition 2", values: ["Yes", "No"], phrase: "" },
      ],
      outcome: "Outcome",
      outcomePhrase: "",
      useHandledBy: true,
      hitPolicy: "unique",
      rules: [],
    };
  }

  // Imports and samples go through here, so the rest of the code can trust
  // the shape: every rule has one `when` entry per condition, strings are
  // trimmed, and values match their condition's spelling.
  function normalize(input) {
    const src = input && typeof input === "object" ? input : {};
    const conditions = list(src.conditions).map((c) => ({
      name: str(c && c.name),
      values: uniqueValues(list(c && c.values)),
      phrase: str(c && c.phrase),
    }));
    return {
      name: str(src.name),
      conditions,
      outcome: str(src.outcome) || "Outcome",
      outcomePhrase: str(src.outcomePhrase),
      useHandledBy: src.useHandledBy !== false,
      hitPolicy: src.hitPolicy === "first" ? "first" : "unique",
      rules: list(src.rules).map((r) => {
        const when = list(r && r.when);
        return {
          when: conditions.map((c, i) => canonicalValue(c, when[i])),
          outcome: oneLine(r && r.outcome),
          handledBy: handledByFrom(r && r.handledBy) || "",
          notes: oneLine(r && r.notes),
        };
      }),
    };
  }

  function newRule(when) {
    return { when: list(when).slice(), outcome: "", handledBy: "", notes: "" };
  }

  function canonicalValue(condition, value) {
    if (isAnyText(value)) return ANY;
    const s = str(value);
    return condition.values.find((v) => v.toLowerCase() === s.toLowerCase()) || s;
  }

  function uniqueValues(values) {
    const seen = new Set();
    const out = [];
    for (const v of values.map(str)) {
      if (isAnyText(v) || seen.has(v.toLowerCase())) continue;
      seen.add(v.toLowerCase());
      out.push(v);
    }
    return out;
  }

  // Blank cells, "-" and "*" all mean "doesn't matter" in hand-made tables.
  function isAnyText(value) {
    return /^(any|-|–|\*|)$/i.test(str(value));
  }

  function handledByFrom(value) {
    const s = str(value).toLowerCase().replace(/\s+/g, " ");
    if (!s) return "";
    const exact = HANDLED_BY.find((h) => h.toLowerCase() === s);
    if (exact) return exact;
    if (/^(rules|auto|automatic|system)$/.test(s)) return HANDLED_BY[0];
    if (/^ai\b/.test(s)) return HANDLED_BY[1];
    if (/^(person|human|people|manual|human decides|manager decides)$/.test(s)) return HANDLED_BY[2];
    return null;
  }

  // Commas separate values, except a comma between digits, so that
  // "$1,000 or more" stays one value.
  function parseValues(text) {
    return uniqueValues(str(text).split(/(?<!\d),|,(?!\d)|[;\n]/));
  }

  function formatValues(values) {
    return list(values).join(", ");
  }

  // When someone edits "Key" to "Key account" in the values box, rules that
  // used "Key" should follow. A value counts as renamed when its position
  // now holds a new value and the old one is gone. Reordering renames nothing.
  function renamedValues(before, after) {
    const renames = new Map();
    for (let i = 0; i < Math.min(before.length, after.length); i++) {
      if (before[i] !== after[i] && !after.includes(before[i]) && !before.includes(after[i])) renames.set(before[i], after[i]);
    }
    return renames;
  }

  // ---------------------------------------------------------------------------
  // Combinations and matching

  function countCombinations(conditions) {
    if (!conditions.length) return 0;
    return conditions.reduce((n, c) => n * c.values.length, 1);
  }

  // Visits combinations in table order: the last condition changes fastest,
  // like a truth table. Nothing is stored, so large tables don't use memory.
  function forEachCombination(conditions, fn) {
    const total = countCombinations(conditions);
    const index = conditions.map(() => 0);
    for (let k = 0; k < total; k++) {
      if (fn(index.map((j, i) => conditions[i].values[j])) === false) return;
      for (let i = conditions.length - 1; i >= 0; i--) {
        if (++index[i] < conditions[i].values.length) break;
        index[i] = 0;
      }
    }
  }

  function matches(rule, combo) {
    for (let i = 0; i < combo.length; i++) {
      const v = rule.when[i];
      if (v !== ANY && v !== combo[i]) return false;
    }
    return true;
  }

  function generateRules(conditions, limit = MAX_GENERATE) {
    const rules = [];
    forEachCombination(conditions, (combo) => {
      if (rules.length >= limit) return false;
      rules.push(newRule(combo));
    });
    const total = countCombinations(conditions);
    return { rules, total, capped: total > limit };
  }

  // Two rules give "the same result" when the outcome matches, ignoring case
  // and spacing, and so does Handled by (when the table uses it).
  function resultKey(table, rule) {
    const outcome = rule.outcome.trim().toLowerCase().replace(/\s+/g, " ");
    return table.useHandledBy ? `${outcome}\u0000${rule.handledBy}` : outcome;
  }

  // True when every combination `inner` matches is also matched by `outer`.
  function covers(outer, inner) {
    return outer.when.every((v, i) => v === ANY || v === inner.when[i]);
  }

  // What the table decides for one combination. With first match wins it's
  // the first matching rule's result; with unique it's the set of results of
  // every matching rule, so overlaps are part of the answer.
  function decide(table, rules, combo) {
    const keys = [];
    for (const rule of rules) {
      if (!matches(rule, combo)) continue;
      keys.push(resultKey(table, rule));
      if (table.hitPolicy === "first") break;
    }
    return keys.length ? [...new Set(keys)].sort().join("\u0001") : NO_MATCH;
  }

  // ---------------------------------------------------------------------------
  // Checks

  function analyze(table) {
    const { conditions, rules } = table;
    const total = countCombinations(conditions);
    const findings = [];
    const flags = rules.map(() => []);
    const add = (level, kind, title, message, ruleIndexes = [], cases = [], at = {}) =>
      findings.push({ level, kind, title, message, rules: ruleIndexes, cases, conditions: at.conditions || [], field: at.field || "" });
    const flag = (i, level, text) => {
      if (!flags[i].some((f) => f.text === text)) flags[i].push({ level, text });
    };

    checkConditions(conditions, add);

    // A value can be left behind when it's removed from a condition's list.
    rules.forEach((rule, i) => {
      rule.when.forEach((v, c) => {
        const cond = conditions[c];
        if (!cond || v === ANY || cond.values.includes(v)) return;
        const name = conditionName(cond, c);
        add("error", "value", `Rule ${i + 1} uses a value that isn't listed`,
          `"${v}" isn't one of the values of ${name}, so rule ${i + 1} never matches. Pick a value from the list, or add "${v}" to ${name}.`, [i], [],
          { conditions: [c], field: "when" });
        flag(i, "error", "Unknown value");
      });
    });

    const missing = rules.map((r, i) => (r.outcome ? -1 : i)).filter((i) => i >= 0);
    if (missing.length) {
      add("error", "outcome", `${ruleList(missing)} ${missing.length === 1 ? "has" : "have"} no outcome`,
        `Fill in what happens${missing.length === 1 ? "" : " for each"}. If a person has to decide, say so, for example "Manager decides".`, missing, [],
        { field: "outcome" });
      missing.forEach((i) => flag(i, "error", "No outcome"));
    }

    const result = { total, checked: false, covered: 0, gaps: [], findings, flags, counts: null };
    if (total > MAX_CHECK) {
      add("warning", "limit", "Too many combinations to check",
        `These conditions make ${fmt(total)} combinations. The checks stop at ${fmt(MAX_CHECK)}, so gaps and overlaps aren't checked. Use fewer conditions or fewer values.`);
    } else if (total > 0) {
      checkCombinations(table, result, add, flag);
    }

    result.counts = { error: 0, warning: 0, info: 0 };
    for (const f of findings) result.counts[f.level]++;
    return result;
  }

  function checkConditions(conditions, add) {
    if (!conditions.length) {
      add("error", "condition", "There are no conditions",
        "Add at least one condition, such as Order value or Customer, so the rules have something to depend on.");
      return;
    }
    const seen = new Map();
    conditions.forEach((c, i) => {
      const name = conditionName(c, i);
      const at = (field) => ({ conditions: [i], field });
      if (!c.name) {
        add("warning", "condition", `Condition ${i + 1} has no name`, "Give it a short name, such as Order value. The name becomes the column header.", [], [], at("name"));
      } else if (seen.has(c.name.toLowerCase())) {
        add("warning", "condition", `Two conditions are called ${c.name}`,
          `Conditions ${seen.get(c.name.toLowerCase()) + 1} and ${i + 1} have the same name. Rename one so the columns can be told apart.`, [], [], at("name"));
      } else {
        seen.set(c.name.toLowerCase(), i);
      }
      if (!c.values.length) {
        add("error", "condition", `${name} has no values`,
          `List its possible values, separated by commas, for example "Yes, No". Until every condition has values, there's nothing to check.`, [], [], at("values"));
      } else if (c.values.length === 1) {
        add("warning", "condition", `${name} has only one value`,
          `With a single value ("${c.values[0]}") this condition can't change the outcome. Add its other values, or remove it.`, [], [], at("values"));
      }
    });
  }

  function checkCombinations(table, result, add, flag) {
    const { rules } = table;
    const first = table.hitPolicy === "first";
    const pairs = new Map();
    const hits = rules.map(() => 0);
    const wins = rules.map(() => 0);
    result.checked = true;

    forEachCombination(table.conditions, (combo) => {
      const matched = [];
      for (let i = 0; i < rules.length; i++) if (matches(rules[i], combo)) matched.push(i);
      if (!matched.length) {
        result.gaps.push(combo);
        return;
      }
      result.covered++;
      wins[matched[0]]++;
      for (const i of matched) hits[i]++;
      // With first match wins only the winner matters: later rules never see
      // this combination, so only pairs with the winner are reported. With
      // unique, every pair of matching rules is an overlap.
      for (let a = 0; a < (first ? 1 : matched.length); a++) {
        for (let b = a + 1; b < matched.length; b++) {
          const key = `${matched[a]},${matched[b]}`;
          if (!pairs.has(key)) pairs.set(key, { a: matched[a], b: matched[b], cases: [] });
          pairs.get(key).cases.push(combo);
        }
      }
    });

    const gaps = result.gaps.length;
    if (gaps && !rules.length) {
      add("info", "gap", "No rules yet",
        `So all ${count(gaps, "combination")} are gaps. Add rules, or use "Generate all combinations" to start with one row per combination.`, [], result.gaps);
    } else if (gaps) {
      add("error", "gap", count(gaps, "gap"),
        `No rule covers ${these(gaps)}, so the table doesn't say what happens. Add a rule for ${gaps === 1 ? "it" : "each"}, or change an existing rule to Any where it should cover ${gaps === 1 ? "it" : "them"}.`, [], result.gaps);
    }

    const hiddenBy = rules.map(() => new Set());
    const sorted = [...pairs.values()].sort((x, y) => x.a - y.a || x.b - y.b);
    for (const p of sorted) {
      const A = rules[p.a];
      const B = rules[p.b];
      const a = p.a + 1;
      const b = p.b + 1;
      const n = p.cases.length;
      const same = resultKey(table, A) === resultKey(table, B);
      const differ = difference(table, A, B, a, b);
      if (first) {
        hiddenBy[p.b].add(p.a);
        // A rule hidden everywhere is reported once, below, not pair by pair.
        if (!wins[p.b]) continue;
        if (same) {
          add("info", "redundant", `Rules ${a} and ${b} overlap but agree`,
            `Both match ${count(n, "combination")} and give the same result, ${quote(A)}. Rule ${a} comes first, so rule ${b} isn't needed for ${n === 1 ? "it" : "them"}. This does no harm.`, [p.a, p.b], p.cases);
        } else if (covers(B, A)) {
          add("info", "exception", `Rule ${a} is an exception to rule ${b}`,
            `Rule ${a} comes first and is narrower, so it decides ${these(n)}: ${differ}. That's the usual way to write an exception when the first match wins.`, [p.a, p.b], p.cases);
        } else {
          add("warning", "shadowed", `Rule ${a} hides part of rule ${b}`,
            `Both match ${count(n, "combination")}, and they disagree: ${differ}. Rule ${a} comes first, so rule ${b} never applies to ${n === 1 ? "it" : "them"}. If that's what you meant, there's nothing to change. If rule ${b} should win, move it above rule ${a}.`, [p.a, p.b], p.cases);
          flag(p.a, "warning", `Hides part of rule ${b}`);
          flag(p.b, "warning", `Partly hidden by rule ${a}`);
        }
      } else if (same) {
        add("warning", "redundant", `Rules ${a} and ${b} overlap`,
          `Both match ${count(n, "combination")} and give the same result, ${quote(A)}, so they don't contradict each other. But only one rule may match, so narrow one of them until they no longer overlap.`, [p.a, p.b], p.cases);
        flag(p.a, "warning", `Overlaps rule ${b}`);
        flag(p.b, "warning", `Overlaps rule ${a}`);
      } else {
        add("error", "conflict", `Rules ${a} and ${b} conflict`,
          `Both match ${count(n, "combination")}, but ${differ}. Only one rule may match, so the table has to give a single answer. Change the rules so they no longer overlap, or switch to "First match wins" if the order of the rules should decide.`, [p.a, p.b], p.cases);
        flag(p.a, "error", `Conflicts with rule ${b}`);
        flag(p.b, "error", `Conflicts with rule ${a}`);
      }
    }

    if (first) {
      rules.forEach((rule, i) => {
        // hits === 0 means an unknown value, which is reported already.
        if (wins[i] || !hits[i]) return;
        const by = [...hiddenBy[i]].sort((x, y) => x - y);
        add("error", "never", `Rule ${i + 1} never applies`,
          `Every combination it matches is caught first by ${ruleList(by).toLowerCase()}, so its outcome is never used. Move it higher, narrow the earlier ${by.length === 1 ? "rule" : "rules"}, or delete it.`, [i, ...by]);
        flag(i, "error", "Never applies");
      });
    }
  }

  function difference(table, A, B, a, b) {
    if (A.outcome.trim().toLowerCase() === B.outcome.trim().toLowerCase() && table.useHandledBy) {
      return `both say ${quote(A)}, but rule ${a} is handled by "${A.handledBy || "not set"}" and rule ${b} by "${B.handledBy || "not set"}"`;
    }
    const says = (rule, n) => (rule.outcome ? `rule ${n} says "${rule.outcome}"` : `rule ${n} has no outcome`);
    return `${says(A, a)} and ${says(B, b)}`;
  }

  function summaryLine(analysis, table) {
    const of = (kind) => analysis.findings.filter((f) => f.kind === kind);
    const parts = [];
    let lead;
    if (analysis.checked) {
      lead = `Checked ${count(analysis.total, "combination")}`;
      if (!table.rules.length) parts.push("no rules yet");
      else parts.push(analysis.gaps.length ? count(analysis.gaps.length, "gap") : "no gaps");
      const conflicts = of("conflict").length;
      const overlaps = of("redundant").filter((f) => f.level !== "info").length;
      const hidden = of("shadowed").length;
      if (conflicts) parts.push(count(conflicts, "conflict"));
      if (overlaps) parts.push(count(overlaps, "overlap"));
      if (hidden) parts.push(count(hidden, "partly hidden rule"));
      if (table.rules.length && !conflicts && !overlaps && !hidden) parts.push(table.hitPolicy === "first" ? "no hidden rules" : "no overlaps");
    } else if (of("limit").length) {
      lead = "Too many combinations to check";
    } else {
      lead = table.conditions.length ? "Not checked yet (every condition needs values)" : "Not checked yet (add a condition)";
    }
    const never = of("never").length;
    const missing = of("outcome").reduce((n, f) => n + f.rules.length, 0);
    const values = of("value").length;
    const conditionProblems = of("condition").length;
    if (never) parts.push(`${count(never, "rule")} that never ${never === 1 ? "applies" : "apply"}`);
    if (missing) parts.push(`${count(missing, "rule")} with no outcome`);
    if (values) parts.push(count(values, "unknown value"));
    if (conditionProblems) parts.push(count(conditionProblems, "problem") + " with the conditions");
    return parts.length ? `${lead}: ${joinList(parts)}.` : `${lead}.`;
  }

  // ---------------------------------------------------------------------------
  // Filling gaps and simplifying

  // Rules that cover the gaps and nothing else, merged with Any where a set of
  // gaps covers every value of a condition. Because they only match gaps,
  // they never overlap an existing rule, wherever they go.
  function gapRules(table, analysis) {
    const a = analysis || analyze(table);
    return mergeCases(table.conditions, a.gaps).map(newRule);
  }

  function mergeCases(conditions, cases) {
    let cubes = cases.map((c) => c.slice());
    let changed = true;
    while (changed) {
      changed = false;
      conditions.forEach((cond, ci) => {
        if (cond.values.length < 2) return;
        const groups = new Map();
        cubes.forEach((cube, k) => {
          if (cube[ci] === ANY) return;
          const key = cube.map((v, i) => (i === ci ? "" : v)).join("\u0000");
          if (!groups.has(key)) groups.set(key, new Map());
          if (!groups.get(key).has(cube[ci])) groups.get(key).set(cube[ci], k);
        });
        const replace = new Map();
        const drop = new Set();
        for (const byValue of groups.values()) {
          if (!cond.values.every((v) => byValue.has(v))) continue;
          const ks = cond.values.map((v) => byValue.get(v));
          const keep = Math.min(...ks);
          const merged = cubes[keep].slice();
          merged[ci] = ANY;
          replace.set(keep, merged);
          ks.forEach((k) => k !== keep && drop.add(k));
        }
        if (replace.size) {
          cubes = cubes.map((c, k) => replace.get(k) || c).filter((_, k) => !drop.has(k));
          changed = true;
        }
      });
    }
    return cubes;
  }

  // Merges rules only when no decision changes. Two kinds of merge:
  //   - exact duplicates (same conditions, same result) become one rule
  //   - rules with the same result that differ in one condition, and between
  //     them cover all of its values, become one rule with Any there
  // Each candidate is checked by comparing the decision for every
  // combination it touches, before and after. That matters for first match
  // wins, where moving a rule's cases earlier can change who wins.
  function simplify(table) {
    let rules = table.rules.map((r, i) => ({ ...r, when: r.when.slice(), from: [i + 1] }));
    const steps = [];
    // Each merge removes at least one rule, so this always ends; the cap is
    // only a guard.
    for (let guard = 0; guard <= table.rules.length; guard++) {
      const step = findDuplicate(table, rules) || findMerge(table, rules);
      if (!step) break;
      rules = step.rules;
      steps.push(step.info);
    }
    return { table: { ...table, rules: rules.map(({ from, ...rule }) => rule) }, steps };
  }

  function findDuplicate(table, rules) {
    for (let i = 0; i < rules.length; i++) {
      for (let j = i + 1; j < rules.length; j++) {
        if (rules[i].when.join("\u0000") !== rules[j].when.join("\u0000")) continue;
        if (resultKey(table, rules[i]) !== resultKey(table, rules[j])) continue;
        const merged = { ...rules[i], notes: joinNotes([rules[i], rules[j]]), from: [...rules[i].from, ...rules[j].from].sort((x, y) => x - y) };
        const next = rules.filter((_, k) => k !== j).map((r) => (r === rules[i] ? merged : r));
        const numbers = merged.from;
        return { rules: next, info: { kind: "duplicate", rules: numbers, message: `${ruleList(numbers.map((n) => n - 1))} are identical, so they become one rule.` } };
      }
    }
    return null;
  }

  function findMerge(table, rules) {
    const { conditions } = table;
    const valid = (r) => r.when.every((v, i) => v === ANY || conditions[i].values.includes(v));
    for (let ci = 0; ci < conditions.length; ci++) {
      const values = conditions[ci].values;
      if (values.length < 2) continue;
      const groups = new Map();
      rules.forEach((r, k) => {
        if (r.when[ci] === ANY || !valid(r)) return;
        const key = r.when.map((v, i) => (i === ci ? "" : v)).join("\u0000") + "\u0001" + resultKey(table, r);
        if (!groups.has(key)) groups.set(key, new Map());
        if (!groups.get(key).has(r.when[ci])) groups.get(key).set(r.when[ci], k);
      });
      for (const byValue of groups.values()) {
        if (!values.every((v) => byValue.has(v))) continue;
        const ks = values.map((v) => byValue.get(v)).sort((x, y) => x - y);
        const keep = ks[0];
        const merged = {
          ...rules[keep],
          when: rules[keep].when.slice(),
          notes: joinNotes(ks.map((k) => rules[k])),
          from: ks.flatMap((k) => rules[k].from).sort((x, y) => x - y),
        };
        merged.when[ci] = ANY;
        const next = rules.map((r, k) => (k === keep ? merged : r)).filter((_, k) => k === keep || !ks.includes(k));
        if (!sameDecisions(table, rules, next, merged)) continue;
        const name = conditionName(conditions[ci], ci);
        return {
          rules: next,
          info: {
            kind: "merge",
            rules: merged.from,
            condition: name,
            message: `${ruleList(merged.from.map((n) => n - 1))} give the same result and differ only in ${name}, and together they cover all its values. They become one rule with ${name} set to Any.`,
          },
        };
      }
    }
    return null;
  }

  // Only combinations the merged rule matches can change: everywhere else the
  // same rules match, in the same order.
  function sameDecisions(table, before, after, merged) {
    const scope = table.conditions.map((c, i) => ({ values: merged.when[i] === ANY ? c.values : [merged.when[i]] }));
    if (countCombinations(scope) > MAX_CHECK) return false;
    let same = true;
    forEachCombination(scope, (combo) => {
      if (decide(table, before, combo) !== decide(table, after, combo)) same = false;
      return same;
    });
    return same;
  }

  function joinNotes(rules) {
    return [...new Set(rules.map((r) => r.notes).filter(Boolean))].join("; ");
  }

  // ---------------------------------------------------------------------------
  // Summary

  function handledBySummary(table) {
    const rows = HANDLED_BY.map((label) => ({ label, count: 0, share: 0 }));
    let notSet = 0;
    for (const rule of table.rules) {
      const row = rows.find((r) => r.label === rule.handledBy);
      if (row) row.count++;
      else notSet++;
    }
    if (notSet) rows.push({ label: "Not set", count: notSet, share: 0 });
    const total = table.rules.length;
    for (const row of rows) row.share = total ? row.count / total : 0;
    return { rows, total };
  }

  // ---------------------------------------------------------------------------
  // Exports

  function policyText(table) {
    const p = HIT_POLICIES[table.hitPolicy] || HIT_POLICIES.unique;
    return `Hit policy: ${p.name} (${p.label.toLowerCase()})`;
  }

  // The columns of the template's Example sheet: Rule, the conditions, the
  // outcome, Handled by and Notes (only when a rule has notes, if `notes` is
  // "used"), with the hit policy on a line underneath.
  function sheetRows(table, notes) {
    const withNotes = notes !== "used" || table.rules.some((r) => r.notes);
    const header = ["Rule", ...table.conditions.map((c, i) => conditionName(c, i)), table.outcome || "Outcome"];
    if (table.useHandledBy) header.push("Handled by");
    if (withNotes) header.push("Notes");
    const rows = table.rules.map((r, i) => {
      const row = [String(i + 1), ...r.when, r.outcome];
      if (table.useHandledBy) row.push(r.handledBy);
      if (withNotes) row.push(r.notes);
      return row;
    });
    return { header, rows };
  }

  function toCSV(table) {
    const { header, rows } = sheetRows(table);
    const all = [header, ...rows, [], [policyText(table)]];
    return all.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  // The same rows as the CSV, with tabs between the cells. Excel splits text
  // pasted this way into columns, which it doesn't do for commas.
  function toTSV(table) {
    const { header, rows } = sheetRows(table);
    const all = [header, ...rows, [], [policyText(table)]];
    return all.map((row) => row.map(tsvCell).join("\t")).join("\n") + "\n";
  }

  function tsvCell(value) {
    return str(value).replace(/[\t\r\n]+/g, " ");
  }

  // A small, self-contained HTML table for the clipboard. Word, Outlook,
  // Confluence, Jira and Teams keep its borders and header row. Every piece
  // of text is escaped, and the inline styles are only borders and spacing.
  const CELL = "border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top";

  // Inline styles are the only way to keep borders and spacing in pasted
  // HTML. This HTML goes to the clipboard and never onto the page, so the
  // page's rule against inline styles still holds.
  function css(rules) {
    return ` style="${rules}"`;
  }

  function toHTML(table) {
    const { header, rows } = sheetRows(table, "used");
    const conds = table.conditions.length;
    const out = [];
    if (table.name) out.push(`<h3>${escapeHTML(oneLine(table.name))}</h3>`);
    out.push(
      `<table${css("border-collapse:collapse")}>`,
      `<thead><tr>${header.map((c) => `<th${css(`${CELL};background:#f2f2f2`)}>${escapeHTML(c)}</th>`).join("")}</tr></thead>`,
      "<tbody>",
      // "Any" is grey, as on the page, so the values that matter stand out.
      ...rows.map((row) => `<tr>${row.map((c, k) => `<td${css(`${CELL}${k >= 1 && k <= conds && c === ANY ? ";color:#666" : ""}`)}>${escapeHTML(c)}</td>`).join("")}</tr>`),
      "</tbody>",
      "</table>",
      `<p>${escapeHTML(policyText(table))}.</p>`);
    return out.join("\n");
  }

  function escapeHTML(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // A spreadsheet runs a cell that starts with = + - or @ as a formula, which
  // an attacker can use to run commands or leak data. A leading apostrophe
  // makes it plain text. importTable removes it again.
  function csvCell(value) {
    let s = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function toMarkdown(table) {
    const lines = [];
    if (table.name) lines.push(`## ${oneLine(table.name)}`, "");
    lines.push(...rulesMarkdown(table, mdCell));
    return lines.join("\n") + "\n";
  }

  // The rules as a Markdown table with the hit policy under it. cell escapes
  // one cell's text: toMarkdown keeps its own light escaping, the project
  // pack escapes every Markdown mark.
  function rulesMarkdown(table, cell) {
    const notes = table.rules.some((r) => r.notes);
    const header = ["Rule", ...table.conditions.map((c, i) => conditionName(c, i)), table.outcome || "Outcome"];
    if (table.useHandledBy) header.push("Handled by");
    if (notes) header.push("Notes");
    const row = (cells) => `| ${cells.map(cell).join(" | ")} |`;
    const lines = [row(header), row(header.map(() => "---"))];
    table.rules.forEach((r, i) => {
      const cells = [String(i + 1), ...r.when, r.outcome];
      if (table.useHandledBy) cells.push(r.handledBy);
      if (notes) cells.push(r.notes);
      lines.push(row(cells));
    });
    lines.push("", `${policyText(table)}.`);
    return lines;
  }

  function mdCell(c) {
    return oneLine(c).replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
  }

  // Text for the project pack's Markdown: every mark it could read as
  // formatting is escaped with a backslash.
  function mdText(c) {
    return oneLine(c).replace(/([\\`*_[\]#<>|~])/g, "\\$1");
  }

  // The project pack's section for this table (../workspace/): headings start
  // at ###, because the pack gives the tool and the table's name its own
  // heading, and there's no HTML and no links.
  function packMarkdown(table) {
    const t = normalize(table);
    const lines = [`**${mdText(summary(t))}.**`, ""];
    lines.push("### Conditions", "");
    if (t.conditions.length) {
      t.conditions.forEach((c, i) => lines.push(`- **${mdText(conditionName(c, i))}:** ${c.values.length ? c.values.map(mdText).join(", ") : "_no values yet_"}`));
    } else {
      lines.push("No conditions yet.");
    }
    lines.push("", "### Rules", "");
    if (t.rules.length) lines.push(...rulesMarkdown(t, mdText));
    else lines.push("No rules yet.", "", `${policyText(t)}.`);
    let checks = "";
    try {
      checks = summaryLine(analyze(t), t);
    } catch (e) {
      checks = "";
    }
    if (checks) lines.push("", "### Checks", "", mdText(checks));
    return lines.join("\n") + "\n";
  }

  // Plain counts for the project's notes, such as "8 rules, 3 conditions,
  // 4 outcomes". Outcomes are the different outcomes the rules give.
  function summary(table) {
    const t = normalize(table);
    const conditions = count(t.conditions.length, "condition");
    if (!t.rules.length) return t.conditions.length ? `No rules yet, ${conditions}` : "No rules yet";
    const outcomes = new Set(t.rules.map((r) => r.outcome.toLowerCase()).filter(Boolean)).size;
    return `${count(t.rules.length, "rule")}, ${conditions}, ${count(outcomes, "outcome")}`;
  }

  // What a comment can be about: each condition, the outcome column and each
  // rule. target is the id of the box src/app.js focuses.
  // Ids stay the same when things move. A condition is known by its name
  // (by its number only while it has none). A rule has no name, and its
  // number changes when rules move, so it's known by what it covers: its
  // condition values, by condition name, leaving out Any. Adding a condition
  // (Any in every rule), reordering conditions or rules, or changing an
  // outcome keeps every id; a repeat gets "#2", "#3".
  function commentItems(table) {
    const t = normalize(table);
    const out = [];
    const seen = new Map();
    const unique = (id) => {
      const n = (seen.get(id) || 0) + 1;
      seen.set(id, n);
      return n === 1 ? id : `${id}#${n}`;
    };
    t.conditions.forEach((c, i) => {
      out.push({
        id: unique(c.name ? `condition:${idText(c.name)}` : `condition:#${i + 1}`),
        label: short(`Condition: ${conditionName(c, i)}`),
        target: `cond-name-${i}`,
        kind: "condition",
        index: i,
      });
    });
    out.push({ id: "outcome", label: short(`Outcome: ${t.outcome || "Outcome"}`), target: "outcome", kind: "outcome", index: 0 });
    t.rules.forEach((r, i) => {
      const pairs = t.conditions
        .map((c, k) => ({ name: conditionName(c, k), value: r.when[k] }))
        .filter((p) => p.value !== ANY);
      const key = pairs.map((p) => `${idText(p.name)}=${idText(p.value)}`).sort().join(";") || "any";
      const covers = pairs.map((p) => `${p.name} ${p.value}`).join(", ") || "any case";
      out.push({
        id: unique(`rule:${key.slice(0, 180)}`),
        label: short(`Rule ${i + 1}: ${covers} → ${r.outcome || "no outcome yet"}`),
        target: `rule-${i}`,
        kind: "rule",
        index: i,
      });
    });
    return out;
  }

  function idText(s) {
    return oneLine(s).toLowerCase().replace(/\s+/g, " ").slice(0, 120);
  }

  function short(s) {
    const text = oneLine(s);
    return text.length > 160 ? `${text.slice(0, 159)}…` : text;
  }

  // The cases each rule really decides, one array of rows (shaped like
  // rule.when) per rule. With "only one rule may match" that's the rule as
  // written. With first match wins, earlier rules take some cases first, so
  // a scenario written from the rule alone would be wrong for those: in the
  // leave-requests sample, rule 4 (Sick, Any, Any) only decides sick leave
  // when there's enough leave left, because rule 1 rejects the rest. Then
  // the rows are the cases left over, merged with Any where they can be:
  // one row when that's a simple block, several when it isn't, and none when
  // the rule never applies. A rule that matches no case (an unknown value)
  // and a table too big to check keep their own conditions.
  function decidedCases(table) {
    const { conditions, rules } = table;
    const asWritten = rules.map((r) => [r.when.slice()]);
    const total = countCombinations(conditions);
    if (table.hitPolicy !== "first" || !rules.length || !total || total > MAX_CHECK) return asWritten;
    const won = rules.map(() => []);
    const hit = rules.map(() => false);
    forEachCombination(conditions, (combo) => {
      let winner = -1;
      for (let i = 0; i < rules.length; i++) {
        if (!matches(rules[i], combo)) continue;
        hit[i] = true;
        if (winner < 0) winner = i;
      }
      if (winner >= 0) won[winner].push(combo);
    });
    return rules.map((rule, i) => {
      if (!hit[i]) return asWritten[i];
      // A condition with a single value can't be merged to Any, so put back
      // the rule's own Any there rather than add a clause that says nothing.
      return mergeCases(conditions, won[i]).map((row) =>
        row.map((v, c) => (rule.when[c] === ANY && conditions[c].values.length < 2 ? ANY : v)));
    });
  }

  // The acceptance criteria as a list of pieces, so the text and the HTML
  // say exactly the same thing. One scenario per rule, or per block of cases
  // when earlier rules split it. Conditions set to Any are left out, because
  // they don't matter for that rule.
  function acceptanceCriteria(table) {
    const cases = decidedCases(table);
    const scenarios = [];
    let narrowed = false;
    table.rules.forEach((rule, i) => {
      const rows = cases[i];
      const n = i + 1;
      if (!rows.length) {
        scenarios.push({ never: true, rule, n });
        narrowed = true;
        return;
      }
      rows.forEach((when, k) => {
        if (when.some((v, c) => v !== rule.when[c])) narrowed = true;
        scenarios.push({
          rule, n,
          label: rows.length > 1 ? `Rule ${n}, case ${k + 1} of ${rows.length}` : `Rule ${n}`,
          given: givenClauses(table, when),
          then: thenClause(table, rule),
          handledBy: table.useHandledBy ? rule.handledBy : "",
        });
      });
    });
    return {
      title: oneLine(table.name) || "Decision table",
      policy: `${policyText(table)}.`,
      // Says why a scenario can list a condition its rule doesn't.
      note: narrowed ? "Earlier rules win, so a scenario lists only the cases its rule decides." : "",
      scenarios,
    };
  }

  function neverText(s) {
    return `Rule ${s.n} never applies: earlier rules decide every case it matches.`;
  }

  function toAcceptanceCriteria(table, style) {
    const ac = acceptanceCriteria(table);
    const lines = [];
    if (style === "sentences") {
      lines.push(ac.title, ac.policy);
      if (ac.note) lines.push(ac.note);
      lines.push("");
      for (const s of ac.scenarios) {
        if (s.never) {
          lines.push(neverText(s));
          continue;
        }
        let text = `${s.label}. Given ${s.given.length ? s.given.join(", and ") : "any case"}, then ${s.then}.`;
        if (s.handledBy) text += ` Handled by: ${s.handledBy}.`;
        if (s.rule.notes) text += ` Note: ${withStop(s.rule.notes)}`;
        lines.push(text);
      }
    } else {
      lines.push(`Feature: ${ac.title}`, `  ${ac.policy}`);
      if (ac.note) lines.push(`  ${ac.note}`);
      for (const s of ac.scenarios) {
        lines.push("");
        if (s.never) {
          lines.push(`  # ${neverText(s)}`);
          continue;
        }
        lines.push(`  Scenario: ${s.label}: ${s.rule.outcome || "No outcome yet"}`);
        if (s.rule.notes) lines.push(`    # ${s.rule.notes}`);
        for (const [keyword, text] of steps(s)) lines.push(`    ${keyword} ${text}`);
      }
    }
    return lines.join("\n") + "\n";
  }

  // The same criteria for pasting into Word, Outlook, Confluence, Jira or
  // Teams: a heading, then each scenario with Given, When, Then and And in
  // bold. Every piece of text is escaped.
  function toAcceptanceCriteriaHTML(table, style) {
    const ac = acceptanceCriteria(table);
    const b = (word) => `<strong>${word}</strong>`;
    const out = [];
    if (style === "sentences") {
      out.push(`<h3>${escapeHTML(ac.title)}</h3>`, `<p>${escapeHTML(ac.policy)}${ac.note ? ` ${escapeHTML(ac.note)}` : ""}</p>`);
      for (const s of ac.scenarios) {
        if (s.never) {
          out.push(`<p><em>${escapeHTML(neverText(s))}</em></p>`);
          continue;
        }
        let text = `${b(`${escapeHTML(s.label)}.`)} ${b("Given")} ${escapeHTML(s.given.length ? s.given.join(", and ") : "any case")}, ${b("then")} ${escapeHTML(s.then)}.`;
        if (s.handledBy) text += ` Handled by: ${escapeHTML(s.handledBy)}.`;
        if (s.rule.notes) text += ` <em>Note: ${escapeHTML(withStop(s.rule.notes))}</em>`;
        out.push(`<p>${text}</p>`);
      }
    } else {
      out.push(`<h3>Feature: ${escapeHTML(ac.title)}</h3>`, `<p>${escapeHTML(ac.policy)}${ac.note ? ` ${escapeHTML(ac.note)}` : ""}</p>`);
      for (const s of ac.scenarios) {
        if (s.never) {
          out.push(`<p><em>${escapeHTML(neverText(s))}</em></p>`);
          continue;
        }
        out.push(`<p${css("margin:12px 0 4px")}>${b("Scenario:")} ${escapeHTML(`${s.label}: ${s.rule.outcome || "No outcome yet"}`)}</p>`);
        const lines = steps(s).map(([keyword, text]) => `${b(keyword)} ${escapeHTML(text)}`);
        if (s.rule.notes) lines.unshift(`<em>${escapeHTML(s.rule.notes)}</em>`);
        out.push(`<p${css("margin:0 0 0 24px")}>${lines.join("<br>")}</p>`);
      }
    }
    return out.join("\n");
  }

  function steps(s) {
    const out = (s.given.length ? s.given : ["any case"]).map((g, k) => [k ? "And" : "Given", g]);
    out.push(["When", "the decision is made"], ["Then", s.then]);
    if (s.handledBy) out.push(["And", `it is handled by: ${s.handledBy}`]);
    return out;
  }

  function givenClauses(table, when) {
    const clauses = [];
    table.conditions.forEach((c, i) => {
      const v = when[i];
      if (v !== ANY) clauses.push(fillPhrase(c.phrase || defaultPhrase(c), inlineValue(v)));
    });
    return clauses;
  }

  function thenClause(table, rule) {
    if (!rule.outcome) return "the outcome is still to be decided";
    const v = lowerFirst(rule.outcome);
    return table.outcomePhrase ? fillPhrase(table.outcomePhrase, v) : v;
  }

  function defaultPhrase(condition) {
    const name = condition.name || "the condition";
    const v = condition.values.map((x) => x.toLowerCase()).sort().join();
    // "the member is Yes" reads badly, so Yes/No conditions get a label.
    if (v === "no,yes") return `${name}: {value}`;
    return `the ${lowerFirst(name)} is {value}`;
  }

  function fillPhrase(phrase, value) {
    return phrase.includes("{value}") ? phrase.split("{value}").join(value) : `${phrase} ${value}`;
  }

  // Comparisons read naturally in lower case mid-sentence ("is under $500"),
  // while category names keep their capitals ("is Standard").
  function inlineValue(v) {
    return /^(under|over|less|more|fewer|at|up|above|below|between|from|not|no|within|before|after|exactly|only)\s/i.test(v)
      ? v[0].toLowerCase() + v.slice(1)
      : v;
  }

  // Lower-cases a leading capitalised word but leaves acronyms ("AI") alone.
  function lowerFirst(s) {
    return /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
  }

  function withStop(s) {
    return /[.!?]$/.test(s) ? s : `${s}.`;
  }

  // ---------------------------------------------------------------------------
  // Import

  function detectDelimiter(text) {
    const line = text.split(/\r\n|\n|\r/).find((l) => l.trim()) || "";
    if (line.includes("\t")) return "\t";
    // Excel saves CSV with semicolons in many European locales.
    const semicolons = (line.match(/;/g) || []).length;
    const commas = (line.match(/,/g) || []).length;
    return semicolons > commas ? ";" : ",";
  }

  // RFC 4180 style: quoted cells may hold the delimiter, line breaks and
  // doubled quotes. Excel uses the same quoting when it copies cells as text.
  function parseDelimited(text, delimiter) {
    const s = String(text === null || text === undefined ? "" : text).replace(/^﻿/, "");
    const d = delimiter || detectDelimiter(s);
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch !== '"') cell += ch;
        else if (s[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else if (ch === '"' && cell === "") {
        quoted = true;
      } else if (ch === d) {
        row.push(cell);
        cell = "";
      } else if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
    if (cell !== "" || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  // Column names, including the ones Jira and Azure DevOps use for the same
  // things (see FIELD_ALIASES in ../shared/import.js): an ID or Issue key
  // column numbers the rules, Comments or Remarks are notes, and Assignee
  // or Assigned To is an owner, which a decision table doesn't use.
  const RULE_HEADER = /^(rule|rule ?#|rule no\.?|rule number|rule id|#|id|ref|reference|key|issue key|work item id)$/i;
  const NOTES_HEADER = /^(notes?|comments?|remarks?)$/i;
  const OWNER_HEADER = /^(owner|assignee|assigned to|responsible)$/i;
  const KNOWN_HEADER = /^(handled by|outcome|what happens|notes?|comments?|remarks?|owner|assignee|assigned to|condition ?\d+)$/i;
  const OUTCOME_HEADER = /^(outcome|outcomes|what happens|result|action|decision|then)$/i;

  // Reads a CSV file or rows copied from Excel. The header row names the
  // columns; without one, the columns are matched to `current` (the table on
  // screen) when they fit. Condition values are read from the rows, merged
  // with the current table's values for conditions of the same name.
  function importTable(text, current) {
    const notes = [];
    let hitPolicy = null;
    let rows = parseDelimited(text).map((r) => r.map(cleanCell)).filter((r) => r.some((c) => c !== ""));
    // The template puts "Hit policy: Unique (...)" on its own line under the table.
    rows = rows.filter((r) => {
      const filled = r.filter((c) => c !== "");
      if (filled.length !== 1 || !/^hit policy\b/i.test(filled[0])) return true;
      if (/\bfirst\b/i.test(filled[0])) hitPolicy = "first";
      else if (/\b(unique|only one|exactly one)\b/i.test(filled[0])) hitPolicy = "unique";
      return false;
    });
    if (!rows.length) return { error: "There's nothing to import. Paste rows copied from Excel, or open a CSV file." };
    let width = Math.max(...rows.map((r) => r.length));
    rows = rows.map((r) => r.concat(Array(width - r.length).fill("")));
    // A selection in Excel often takes in an empty column or two at the end.
    while (width > 1 && rows.every((r) => r[width - 1] === "")) width--;
    rows = rows.map((r) => r.slice(0, width));

    let header;
    if (looksLikeHeader(rows[0])) {
      header = rows.shift();
    } else {
      const guess = guessHeader(rows, width, current);
      header = guess.header;
      notes.push(guess.note);
    }

    const cols = classify(header);
    if (cols.error) return { error: cols.error };
    // The template's Template sheet starts with a grey example row.
    const isExample = (r) => cols.rule >= 0 && /^example$/i.test(r[cols.rule]);
    const skippedExample = rows.some(isExample);
    rows = rows.filter((r) => !isExample(r));
    // The template has four condition columns; drop the ones left unused.
    const condCols = cols.conds.filter((i) => rows.some((r) => r[i] !== "") || (header[i] && !/^condition ?\d+$/i.test(header[i])));
    if (!condCols.length) return { error: "No condition columns were found. The first row should name the conditions, then the outcome, then Handled by." };

    const conditions = condCols.map((col, k) => ({ name: header[col] || `Condition ${k + 1}`, values: [], phrase: "" }));
    const rules = [];
    const unknownHandledBy = new Set();
    for (const r of rows) {
      const cells = condCols.map((col) => r[col]);
      const outcome = r[cols.out];
      const hb = cols.hb >= 0 ? r[cols.hb] : "";
      const note = cols.notes >= 0 ? r[cols.notes] : "";
      // Numbered but empty template rows, and notes typed under the table.
      if (cells.every((c) => c === "") && !outcome && !hb && !note) continue;
      const when = cells.map((c, k) => {
        if (isAnyText(c)) return ANY;
        const cond = conditions[k];
        const known = cond.values.find((v) => v.toLowerCase() === c.toLowerCase());
        if (known) return known;
        cond.values.push(c);
        return c;
      });
      let handledBy = handledByFrom(hb);
      if (handledBy === null) {
        unknownHandledBy.add(hb);
        handledBy = "";
      }
      rules.push({ when, outcome, handledBy, notes: note });
    }

    let merged = 0;
    conditions.forEach((cond) => {
      // Yes/No is a complete list even when the rows only use one of them.
      if (cond.values.length && cond.values.every((v) => /^(yes|no)$/i.test(v))) {
        const yes = cond.values.find((v) => /^yes$/i.test(v)) || "Yes";
        const no = cond.values.find((v) => /^no$/i.test(v)) || "No";
        cond.values = [yes, no];
      }
      const same = current && current.conditions.find((c) => c.name.toLowerCase() === cond.name.toLowerCase());
      if (same) {
        merged++;
        cond.values = uniqueValues([...same.values, ...cond.values]);
        cond.phrase = same.phrase;
      }
      if (cond.values.length === 0) notes.push(`${cond.name} is Any in every row. Add its values under Conditions so the checks can use it.`);
      else if (cond.values.length === 1) notes.push(`${cond.name} has only one value in these rows (${cond.values[0]}). Add its other values under Conditions so the checks can find gaps.`);
    });
    if (merged < conditions.length) {
      notes.push("Each condition's values were read from the rows. If a value appears in no row, add it under Conditions so the gap check can see it.");
    }
    if (skippedExample) notes.push("Skipped the example row from the template.");
    if (unknownHandledBy.size) {
      notes.push(`${joinList([...unknownHandledBy].map((v) => `"${v}"`))} ${unknownHandledBy.size === 1 ? "isn't one of the Handled by choices, so it was" : "aren't Handled by choices, so they were"} left blank.`);
    }
    const ignored = [cols.owner, ...cols.extra].filter((i) => i >= 0 && rows.some((r) => r[i] !== ""));
    if (ignored.length) {
      notes.push(`${joinList(ignored.map((i) => header[i] || `Column ${i + 1}`))} ${ignored.length === 1 ? "isn't" : "aren't"} part of a decision table here, so ${ignored.length === 1 ? "it was" : "they were"} left out.`);
    }

    const outcomeName = header[cols.out] || "Outcome";
    const keepWording = current && current.outcome.toLowerCase() === outcomeName.toLowerCase();
    const table = normalize({
      name: current && merged ? current.name : "",
      conditions,
      outcome: outcomeName,
      outcomePhrase: keepWording ? current.outcomePhrase : "",
      useHandledBy: cols.hb >= 0,
      hitPolicy: hitPolicy || (current ? current.hitPolicy : "unique"),
      rules,
    });
    return { table, notes };
  }

  function cleanCell(cell) {
    const s = String(cell).replace(/ /g, " ").trim();
    // Undo the formula guard toCSV adds.
    return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
  }

  // A header names its columns. Without a known name, the first row is still
  // taken as a header unless it looks like a rule: a rule number, "Any", or a
  // Handled by choice.
  function looksLikeHeader(row) {
    if (RULE_HEADER.test(row[0]) || row.some((c) => KNOWN_HEADER.test(c))) return true;
    return !(/^\d+$/.test(row[0]) || row.some((c) => (c !== "" && isAnyText(c)) || handledByFrom(c)));
  }

  // Rows pasted without their header: work out which column is which from
  // the values, and borrow names from the table on screen when they fit.
  function guessHeader(rows, width, current) {
    const ruleCol = width > 2 && rows.every((r) => /^\d*$/.test(r[0]));
    const start = ruleCol ? 1 : 0;
    // Handled by is the last column whose filled cells are all Handled by choices.
    let hb = -1;
    for (let i = width - 1; i > start && hb < 0; i--) {
      const filled = rows.map((r) => r[i]).filter(Boolean);
      if (filled.length && filled.every((c) => handledByFrom(c))) hb = i;
    }
    const n = current ? current.conditions.length : -1;
    let out;
    if (hb > start) out = hb - 1;
    else if (n > 0 && width - start > n) out = start + n;
    else out = width - 1;
    const fits = n > 0 && out - start === n;
    const header = Array(width).fill("");
    if (ruleCol) header[0] = "Rule";
    for (let i = start; i < out; i++) header[i] = fits ? current.conditions[i - start].name : `Condition ${i - start + 1}`;
    header[out] = fits ? current.outcome : "Outcome";
    // An all-blank Handled by column can't be recognised by its values.
    if (hb < 0 && fits && current.useHandledBy && out + 1 < width) hb = out + 1;
    if (hb >= 0) header[hb] = "Handled by";
    const notes = Math.max(out, hb) + 1;
    if (notes < width) header[notes] = "Notes";
    return {
      header,
      note: fits
        ? "There was no header row, so the columns were matched to your table's conditions in order."
        : "There was no header row, so the conditions are called Condition 1, Condition 2 and so on. Rename them under Conditions, or copy the header row too.",
    };
  }

  function classify(header) {
    const h = header.map((x) => x.toLowerCase().replace(/\s+/g, " ").trim());
    const rule = RULE_HEADER.test(h[0]) ? 0 : -1;
    const find = (re) => h.findIndex((x, i) => i !== rule && re.test(x));
    const hb = find(/^handled by$/);
    const notes = find(NOTES_HEADER);
    const owner = find(OWNER_HEADER);
    const skip = new Set([rule, hb, notes, owner].filter((i) => i >= 0));
    let out = hb > 0 && !skip.has(hb - 1) ? hb - 1 : h.findIndex((x, i) => !skip.has(i) && OUTCOME_HEADER.test(x));
    if (out < 0) for (let i = h.length - 1; i >= 0 && out < 0; i--) if (!skip.has(i)) out = i;
    if (out < 0) return { error: "No outcome column was found. The first row should name the conditions, then the outcome." };
    const all = h.map((_, i) => i).filter((i) => !skip.has(i));
    return {
      rule, hb, notes, owner, out,
      conds: all.filter((i) => i < out),
      extra: all.filter((i) => i > out),
    };
  }

  // ---------------------------------------------------------------------------
  // Small helpers

  function list(x) {
    return Array.isArray(x) ? x : [];
  }

  function str(v) {
    return v === null || v === undefined ? "" : String(v).replace(/ /g, " ").trim();
  }

  function oneLine(v) {
    return str(v).replace(/\s*[\r\n]+\s*/g, " ");
  }

  function conditionName(c, i) {
    return c && c.name ? c.name : `Condition ${i + 1}`;
  }

  function quote(rule) {
    return rule.outcome ? `"${rule.outcome}"` : "no outcome";
  }

  function fmt(n) {
    return n.toLocaleString("en-US");
  }

  function count(n, word) {
    return `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;
  }

  function these(n) {
    return n === 1 ? "this combination" : `these ${fmt(n)} combinations`;
  }

  function joinList(items) {
    if (items.length <= 1) return items.join("");
    return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  function ruleList(indexes) {
    const numbers = indexes.map((i) => String(i + 1));
    return `${numbers.length === 1 ? "Rule" : "Rules"} ${joinList(numbers)}`;
  }

  return {
    ANY, HANDLED_BY, HIT_POLICIES, MAX_GENERATE, MAX_CHECK,
    blankTable, normalize, newRule, parseValues, formatValues, renamedValues,
    countCombinations, forEachCombination, matches, generateRules,
    analyze, summaryLine, gapRules, simplify, handledBySummary,
    toCSV, toTSV, toHTML, toMarkdown, toAcceptanceCriteria, toAcceptanceCriteriaHTML,
    packMarkdown, summary, commentItems,
    decidedCases, escapeHTML, defaultPhrase,
    parseDelimited, importTable,
  };
});
