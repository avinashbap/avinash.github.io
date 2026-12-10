/*
 * The maths behind AI Accuracy Explainer, and the plain-English sentence that
 * goes with every number. There is no DOM and no network here, so the same
 * file runs in the browser (window.AccuracyExplainer) and in Node (require)
 * for the tests.
 *
 * A yes/no AI feature is tested on past cases where the real answer is
 * known. The test results are four counts:
 *
 *   counts = { tp, fp, fn, tn }        whole numbers, 0 or more
 *     tp  flagged, and it really was a case     true positive
 *     fp  flagged, but it wasn't                false positive, a "false alarm"
 *     fn  not flagged, but it was               false negative, a "miss"
 *     tn  not flagged, and it wasn't            true negative
 *
 * The words that describe the feature are reused in every sentence:
 *
 *   words = { flags, action, one, many, real }
 *     flags   what the AI flags             "orders likely to ship late"
 *     action  what a flag leads to          "a planner reviews the order"
 *     one     one item                      "order"
 *     many    more than one item            "orders"
 *     real    what a real case turned out to be, read after "it was": "late"
 *
 * Rates are numbers from 0 to 1, or null when they can't be worked out
 * because there was nothing to count (a zero denominator). Null is shown as
 * "n/a" with a sentence saying why, never as 0%, because 0% would claim
 * something the test never measured.
 *
 * Reading input
 *   readCount(text)        -> { value, error }  one count box: a whole number, 0 or more
 *   readAmount(text)       -> { value, error }  a cost or target; decimals allowed; blank is null
 *   countPairs(text)       -> { counts, rows, header, problems: [{ line, text, message }] }
 *   cleanCounts(counts)    -> { tp, fp, fn, tn }, or throws RangeError for bad values
 *   cleanWords(raw)        -> words with spacing tidied and blanks filled in
 *
 * Numbers
 *   ratio(part, whole)     -> part / whole, or null when whole is 0
 *   metrics(counts)        -> { total, cases, nonCases, flagged, precision, recall, ... }
 *   likelyRange(hits, n)   -> { low, high }  95% Wilson interval, or null when n is 0
 *   perHundred(counts, only) -> [{ key, dots }]  the 100-dot picture; only = "all" | "cases"
 *
 * Sentences
 *   withArticle(noun)      -> "an order", "a ticket"
 *   inTen(rate)            -> { n, of, kind }  a rate as "n in 10", or "n in 100" near the ends
 *   percent(rate)          -> "80%", "99.6%", "under 0.1%", "n/a"
 *   outcomes(words)        -> plain and technical names for the four counts
 *   explain(counts, words) -> { facts, headline, items }  a sentence for every number
 *   describeDots(dots, words, only) -> text alternative for the 100-dot picture
 *   describeTable(counts, words)    -> the totals of the 2x2 table, in words
 *   accuracyTrap(counts, words)     -> { applies, accuracy, neverFlag, sentences }
 *
 * Copying the results
 *   report = { counts, words, explained, trap, costs, criterion }
 *     explained is explain()'s result, trap accuracyTrap()'s sentences, costs
 *     explainCosts()'s result or null, criterion criterion()'s result
 *   reportText(report)     -> the whole explanation as readable plain text
 *   reportHtml(report)     -> the same as a small HTML fragment with headings and
 *                             bordered tables, for pasting into Word, Outlook,
 *                             Confluence, Jira or Teams. All text is escaped.
 *   escapeHtml(text)
 *
 * Decisions
 *   costs(counts, falseAlarmCost, missCost) -> { rows, cheapest, range }
 *   explainCosts(counts, words, falseAlarmCost, missCost, unit) -> { rows, sentences }
 *   criterion(counts, words, targets)      -> { text, checks: [{ name, target, value, met, sure, low }], sentences }
 *
 * Trade-off explorer. This is an illustration built from made-up bell
 * curves, not from the user's data.
 *   normalCdf(z), upperTail(z), normalQuantile(p)
 *   means(separation)      -> { cases, nonCases }  centres of the two curves on a 0 to 100 score
 *   curve(mean)            -> [[score, height]]  bell curve with a peak height of 1
 *   simulate({ separation, threshold, prevalence }) -> { recall, falseAlarmRate, precision, flagged, accuracy }
 *   sweep(separation, prevalence, step) -> [{ threshold, precision, recall }]
 *   matchResults(recall, falseAlarmRate) -> { separation, threshold }, or null
 *   separationLabel(separation)          -> "fairly well"
 *   explainSimulation(sim, start, words) -> sentences
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AccuracyExplainer = Object.assign(root.AccuracyExplainer || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const KEYS = ["tp", "fp", "fn", "tn"];
  const MAX_COUNT = 999999999;

  // ---------------------------------------------------------------------------
  // Reading input

  function readCount(text) {
    let s = String(text === undefined || text === null ? "" : text).trim();
    if (s === "") return { value: 0, error: null };
    // Accept "1,200" but not "1,5", which could be a European decimal.
    if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, "");
    if (/^-/.test(s)) return { value: null, error: "Use 0 or more." };
    if (/^\d*[.,]\d+$/.test(s)) return { value: null, error: "Use a whole number. Counts can't have decimals." };
    if (!/^\d+$/.test(s)) return { value: null, error: "Use a whole number, for example 72." };
    const value = Number(s);
    if (value > MAX_COUNT) return { value: null, error: "That's too large. Use a number under 1 billion." };
    return { value, error: null };
  }

  function readAmount(text) {
    // People type "$200" or "1,000", so currency signs and thousands commas
    // are dropped. The unit itself lives in its own box.
    const s = String(text === undefined || text === null ? "" : text).trim().replace(/^[$£€¥]\s*/, "");
    if (s === "") return { value: null, error: null };
    const plain = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, "") : s;
    if (/^-/.test(plain)) return { value: null, error: "Use 0 or more." };
    if (!/^(\d+(\.\d*)?|\.\d+)$/.test(plain)) return { value: null, error: "Enter just the number, for example 10." };
    const value = Number(plain);
    if (!Number.isFinite(value) || value > 1e12) return { value: null, error: "That's too large." };
    return { value, error: null };
  }

  const YES = new Set(["yes", "y", "true", "t", "1"]);
  const NO = new Set(["no", "n", "false", "f", "0"]);

  function yesNo(cell) {
    const s = cell.trim().replace(/^["']|["']$/g, "").trim().toLowerCase();
    if (YES.has(s)) return true;
    if (NO.has(s)) return false;
    return null;
  }

  // Counts rows of "actual, predicted" yes/no pairs, as pasted from a
  // spreadsheet (tabs), a CSV (commas or semicolons) or typed with spaces.
  function countPairs(text) {
    const counts = { tp: 0, fp: 0, fn: 0, tn: 0 };
    const problems = [];
    let rows = 0;
    let header = false;
    let seenFirst = false;
    String(text === undefined || text === null ? "" : text).split(/\r\n|\r|\n/).forEach((line, i) => {
      if (!line.trim()) return;
      const first = !seenFirst;
      seenFirst = true;
      const sep = line.includes("\t") ? /\t/ : /[,;]/.test(line) ? /[,;]/ : /\s+/;
      const cells = line.trim().split(sep).map((c) => c.trim());
      if (cells.length !== 2) {
        if (first && cells.every((c) => yesNo(c) === null)) { header = true; return; }
        problems.push({ line: i + 1, text: line, message: `has ${cells.length} values; it needs exactly 2 (actual, then predicted).` });
        return;
      }
      const actual = yesNo(cells[0]);
      const predicted = yesNo(cells[1]);
      if (actual === null && predicted === null && first) { header = true; return; }
      if (actual === null || predicted === null) {
        const bad = actual === null ? cells[0] : cells[1];
        problems.push({ line: i + 1, text: line, message: `"${bad}" isn't yes or no.` });
        return;
      }
      rows++;
      counts[predicted ? (actual ? "tp" : "fp") : actual ? "fn" : "tn"]++;
    });
    return { counts, rows, header, problems };
  }

  function cleanCounts(raw) {
    const out = {};
    for (const k of KEYS) {
      const v = raw ? Number(raw[k]) : NaN;
      if (!Number.isInteger(v) || v < 0) throw new RangeError(`${k} must be a whole number of 0 or more, not ${raw ? raw[k] : raw}.`);
      out[k] = v;
    }
    return out;
  }

  const WORD_DEFAULTS = { flags: "", action: "someone follows up", one: "item", many: "items", real: "a real case" };

  function cleanWords(raw) {
    const w = {};
    for (const k of Object.keys(WORD_DEFAULTS)) {
      // A trailing full stop would end up in the middle of our sentences.
      const v = String((raw && raw[k]) || "").replace(/\s+/g, " ").trim().replace(/[.]+$/, "").slice(0, 80);
      w[k] = v || WORD_DEFAULTS[k];
    }
    if (!w.flags) w.flags = `${w.many} that need attention`;
    return w;
  }

  // ---------------------------------------------------------------------------
  // Numbers

  function ratio(part, whole) {
    return whole > 0 ? part / whole : null;
  }

  function metrics(raw) {
    const { tp, fp, fn, tn } = cleanCounts(raw);
    const total = tp + fp + fn + tn;
    const cases = tp + fn;
    const nonCases = fp + tn;
    const flagged = tp + fp;
    return {
      total, cases, nonCases, flagged, notFlagged: fn + tn,
      prevalence: ratio(cases, total),
      flagRate: ratio(flagged, total),
      precision: ratio(tp, flagged),
      recall: ratio(tp, cases),
      missRate: ratio(fn, cases),
      falseAlarmRate: ratio(fp, nonCases),
      specificity: ratio(tn, nonCases),
      accuracy: ratio(tp + tn, total),
      // F1 written with counts rather than 2PR/(P+R), so it is defined
      // whenever there is anything to score and needs no special case for
      // precision being null.
      f1: ratio(2 * tp, 2 * tp + fp + fn),
      neverFlagAccuracy: ratio(nonCases, total),
    };
  }

  // A 95% Wilson score interval: the range that the true rate is likely to be
  // in, given how many cases the test had. Wilson stays sensible at 0% and
  // 100% and for small tests, where the textbook formula gives nonsense.
  function likelyRange(hits, tries) {
    if (!(tries > 0)) return null;
    const z = 1.959964;
    const p = hits / tries;
    const z2 = z * z;
    const centre = (p + z2 / (2 * tries)) / (1 + z2 / tries);
    const half = (z * Math.sqrt((p * (1 - p)) / tries + z2 / (4 * tries * tries))) / (1 + z2 / tries);
    // At 0% or 100% one end of the range is exact; set it so floating point
    // can't turn 100% into 99.99999%.
    return { low: hits <= 0 ? 0 : Math.max(0, centre - half), high: hits >= tries ? 1 : Math.min(1, centre + half) };
  }

  // Shares out 100 dots by the largest remainder method, so the dots always
  // add up to exactly 100 and no group is off by more than one dot.
  function perHundred(raw, only) {
    const c = cleanCounts(raw);
    const keys = only === "cases" ? ["tp", "fn"] : ["tp", "fn", "fp", "tn"];
    const total = keys.reduce((n, k) => n + c[k], 0);
    if (!total) return keys.map((key) => ({ key, dots: 0 }));
    const shares = keys.map((key, i) => {
      const exact = (c[key] * 100) / total;
      return { key, i, dots: Math.floor(exact), rest: exact - Math.floor(exact) };
    });
    let left = 100 - shares.reduce((n, s) => n + s.dots, 0);
    for (const s of [...shares].sort((a, b) => b.rest - a.rest || a.i - b.i)) {
      if (left <= 0) break;
      s.dots++;
      left--;
    }
    return shares.map(({ key, dots }) => ({ key, dots }));
  }

  // ---------------------------------------------------------------------------
  // Sentences

  const fmt = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

  function withArticle(noun) {
    if (/^(a|an|the|one|each|every)\s/i.test(noun)) return noun;
    const s = noun.toLowerCase();
    // English picks "an" by sound, not spelling. These cover the common
    // exceptions: "a user", "a unit", "a one-off", but "an hour".
    const vowelSound = /^[aeiou]/.test(s) ? !/^(uni|use|usa|usu|uti|ure|eu|one|once)/.test(s) : /^(hour|honest|honou?r|heir)/.test(s);
    return `${vowelSound ? "an" : "a"} ${noun}`;
  }

  // Turns a rate into a natural frequency. "8 in 10" is easier to picture
  // than 80%. Near the ends a tenth is too coarse (5% is not "1 in 10"), so
  // rates that round to under 10% or over 94% are given per 100 instead.
  function inTen(rate) {
    if (rate === null || rate === undefined || !Number.isFinite(rate)) return null;
    if (rate <= 0) return { n: 0, of: 10, kind: "none" };
    if (rate >= 1) return { n: 10, of: 10, kind: "all" };
    const p = Math.round(rate * 100);
    if (p === 0) return { n: 1, of: 100, kind: "under" };
    if (p === 100) return { n: 99, of: 100, kind: "over" };
    if (p >= 10 && p <= 94) return { n: Math.round(rate * 10), of: 10, kind: "about" };
    return { n: p, of: 100, kind: "about" };
  }

  // "8 of every 10", "fewer than 1 in 100", "all", "none"
  function ofEvery(t) {
    if (t.kind === "under") return "fewer than 1 in 100";
    if (t.kind === "over") return "more than 99 in 100";
    if (t.kind === "all") return "all";
    if (t.kind === "none") return "none";
    return `${t.n} of every ${t.of}`;
  }

  function percent(rate) {
    if (rate === null || rate === undefined || !Number.isFinite(rate)) return "n/a";
    if (rate <= 0) return "0%";
    if (rate >= 1) return "100%";
    const p = rate * 100;
    const whole = Math.round(p);
    // Never round a real result to 0% or 100%: those would claim "never" or
    // "always", which the test didn't show.
    if (whole === 0) return p < 0.1 ? "under 0.1%" : `${p.toFixed(1)}%`;
    if (whole === 100) return p > 99.9 ? "over 99.9%" : `${p.toFixed(1)}%`;
    return `${whole}%`;
  }

  // Two significant figures: 0.25, 7.5, 13, 120
  function times(x) {
    return fmt(Number(x.toPrecision(2)));
  }

  function outcomes(words) {
    const w = cleanWords(words);
    return {
      tp: { label: `Flagged, and it really was ${w.real}`, short: "Caught", technical: "True positive" },
      fp: { label: `Flagged, but it wasn't ${w.real}`, short: "False alarm", technical: "False positive" },
      fn: { label: `Not flagged, but it was ${w.real}`, short: "Missed", technical: "False negative" },
      tn: { label: `Not flagged, and it wasn't ${w.real}`, short: "Rightly left alone", technical: "True negative" },
    };
  }

  function rangeSentence(hits, tries, what) {
    const r = likelyRange(hits, tries);
    if (!r) return "";
    const base = `Because the test had ${what}, the true figure is likely between ${percent(r.low)} and ${percent(r.high)}.`;
    return tries < 30 ? `${base} That's a small test, so treat this as a rough guide.` : base;
  }

  function precisionSentence(rate, w) {
    const a = withArticle(w.one);
    const t = inTen(rate);
    if (!t) return `It didn't flag any ${w.many} in the test, so there's no way to tell how often its flags are right.`;
    if (t.kind === "all") return `When it flags ${a}, it's right every time.`;
    if (t.kind === "none") return `When it flags ${a}, it's never right: none of the ${w.many} it flagged were ${w.real}.`;
    if (t.kind === "under") return `When it flags ${a}, it's right less than once in 100 times.`;
    if (t.kind === "over") return `When it flags ${a}, it's right more than 99 times in 100.`;
    const wrong = t.of - t.n;
    const rest = wrong === 1 ? " The other time, it's a false alarm." : ` The other ${wrong} are false alarms.`;
    return `When it flags ${a}, it's right ${t.n} ${t.n === 1 ? "time" : "times"} in ${t.of}.${rest}`;
  }

  function recallSentence(rate, w) {
    const t = inTen(rate);
    const real = `${w.many} that were ${w.real}`;
    if (!t) return `None of the ${w.many} in the test were ${w.real}, so there was nothing to catch. Test it on ${w.many} that include some that were ${w.real}.`;
    if (t.kind === "all") return `It catches every ${w.one} that was ${w.real}; it misses none.`;
    if (t.kind === "none") return `It catches none of the ${real}; it misses them all.`;
    if (t.kind === "under") return `It catches fewer than 1 in 100 ${real}; it misses almost all of them.`;
    if (t.kind === "over") return `It catches more than 99 in 100 ${real}; it misses very few.`;
    return `It catches ${t.n} of every ${t.of} ${real}; it misses ${t.of - t.n}.`;
  }

  function falseAlarmSentence(rate, w) {
    const t = inTen(rate);
    const not = `${w.many} that weren't ${w.real}`;
    if (!t) return `Every ${w.one} in the test was ${w.real}, so there was no chance of a false alarm.`;
    if (t.kind === "none") return `It never flags ${withArticle(w.one)} that wasn't ${w.real}.`;
    if (t.kind === "all") return `It flags every ${w.one} that wasn't ${w.real}, too.`;
    if (t.kind === "under") return `It flags fewer than 1 in 100 ${not} by mistake.`;
    if (t.kind === "over") return `It flags more than 99 in 100 ${not} by mistake.`;
    return `Of every ${t.of} ${not}, it flags ${t.n} by mistake.`;
  }

  function accuracySentence(rate, w) {
    const t = inTen(rate);
    if (!t) return "There was nothing in the test to score.";
    if (t.kind === "all") return `It makes the right call on every ${w.one}.`;
    if (t.kind === "none") return `It makes the wrong call on every ${w.one}.`;
    return `It makes the right call on ${ofEvery(t)} ${w.many}, counting both the ones it flags and the ones it leaves alone.`;
  }

  function explain(raw, words) {
    const c = cleanCounts(raw);
    const w = cleanWords(words);
    const m = metrics(c);
    const trap = accuracyTrap(c, w);

    const facts = m.total
      ? `The test covered ${plural(m.total, w.one, w.many)}. ${fmt(m.cases)} of them (${percent(m.prevalence)}) ${m.cases === 1 ? "was" : "were"} ${w.real}, and the AI flagged ${fmt(m.flagged)}.`
      : `There are no ${w.many} in the test yet.`;

    const items = [
      {
        key: "precision",
        title: "When it flags, is it right?",
        technical: "Precision: true positives ÷ everything flagged",
        value: m.precision,
        shown: percent(m.precision),
        sentence: precisionSentence(m.precision, w),
        detail: m.flagged ? `It flagged ${plural(m.flagged, w.one, w.many)}, and ${fmt(c.tp)} of them really ${c.tp === 1 ? "was" : "were"} ${w.real}.` : "",
        range: rangeSentence(c.tp, m.flagged, plural(m.flagged, "flag", "flags")),
      },
      {
        key: "recall",
        title: "Does it catch the real cases?",
        technical: "Recall, also called sensitivity: true positives ÷ all real cases",
        value: m.recall,
        shown: percent(m.recall),
        sentence: recallSentence(m.recall, w),
        detail: m.cases ? `Of the ${plural(m.cases, w.one, w.many)} that ${m.cases === 1 ? "was" : "were"} ${w.real}, it flagged ${fmt(c.tp)} and missed ${fmt(c.fn)}.` : "",
        range: rangeSentence(c.tp, m.cases, `${plural(m.cases, w.one, w.many)} that ${m.cases === 1 ? "was" : "were"} ${w.real}`),
      },
      {
        key: "falseAlarmRate",
        title: "How often does it flag by mistake?",
        technical: "False alarm rate, also called false positive rate: false positives ÷ all non-cases",
        value: m.falseAlarmRate,
        shown: percent(m.falseAlarmRate),
        sentence: falseAlarmSentence(m.falseAlarmRate, w),
        detail: m.nonCases
          ? `${fmt(c.fp)} of the ${plural(m.nonCases, w.one, w.many)} that ${m.nonCases === 1 ? "wasn't" : "weren't"} ${w.real} ${c.fp === 1 ? "was" : "were"} flagged.${c.fp ? ` Each one is a false alarm: ${w.action}, but it wasn't needed.` : ""}`
          : "",
      },
      {
        key: "accuracy",
        title: "How often is it right overall?",
        technical: "Accuracy: (true positives + true negatives) ÷ everything",
        value: m.accuracy,
        shown: percent(m.accuracy),
        sentence: accuracySentence(m.accuracy, w),
        detail: m.total ? `${fmt(c.tp + c.tn)} of the ${plural(m.total, w.one, w.many)} were called correctly.` : "",
        note: trap && trap.applies
          ? "On its own this number can mislead here. See the accuracy trap below."
          : trap ? `For comparison, never flagging anything would score ${percent(trap.neverFlag)}.` : "",
      },
      {
        key: "f1",
        title: "One blended score",
        technical: "F1 score: the harmonic mean of precision and recall",
        value: m.f1,
        shown: m.f1 === null ? "n/a" : m.f1.toFixed(2),
        sentence: m.f1 === null
          ? `F1 can't be worked out: the AI flagged nothing and nothing was ${w.real}.`
          : `F1 is ${m.f1.toFixed(2)} on a scale from 0 to 1. It blends precision and recall into one number, which is handy for comparing two versions of a model.`,
        note: `Less useful for business decisions: it treats a false alarm and a miss as equally bad, and it ignores the ${w.many} the AI rightly leaves alone. Use precision, recall and the cost of mistakes instead.`,
        lessUseful: true,
      },
    ];

    return { facts, headline: [items[0].sentence, items[1].sentence], items, metrics: m };
  }

  function describeDots(dots, words, only) {
    const w = cleanWords(words);
    const d = Object.fromEntries(dots.map((x) => [x.key, x.dots]));
    const n = (k) => fmt(d[k] || 0);
    const was = (k) => (d[k] === 1 ? "was" : "were");
    const wasnt = (k) => (d[k] === 1 ? "wasn't" : "weren't");
    if (only === "cases") {
      return `Out of every 100 ${w.many} that were ${w.real}, the AI flags ${n("tp")} (caught) and doesn't flag ${n("fn")} (missed). Rounded to whole dots.`;
    }
    return `Out of every 100 ${w.many}: ${n("tp")} ${was("tp")} ${w.real} and flagged (caught), ${n("fn")} ${was("fn")} ${w.real} but not flagged (missed), ` +
      `${n("fp")} ${was("fp")} flagged but ${wasnt("fp")} ${w.real} (false alarms), and ${n("tn")} ${wasnt("tn")} ${w.real} and ${wasnt("tn")} flagged (rightly left alone). Rounded to whole dots.`;
  }

  // The totals of the 2x2 table, in words.
  function describeTable(raw, words) {
    const c = cleanCounts(raw);
    const w = cleanWords(words);
    const m = metrics(c);
    return `${cap(plural(m.cases, w.one, w.many))} ${m.cases === 1 ? "was" : "were"} ${w.real} and ${fmt(m.nonCases)} ${m.nonCases === 1 ? "wasn't" : "weren't"}. ` +
      `The AI flagged ${fmt(m.flagged)} and left ${fmt(m.notFlagged)} alone. ` +
      `Its mistakes are the ${plural(c.fp, "false alarm", "false alarms")} and the ${plural(c.fn, "miss", "misses")}.`;
  }

  // Accuracy counts every correct "no" as a success. When real cases are
  // rare, a rule that never flags anything is right almost every time, so a
  // high accuracy can hide an AI that catches little. This works out how
  // that do-nothing rule would score.
  function accuracyTrap(raw, words) {
    const c = cleanCounts(raw);
    const w = cleanWords(words);
    const m = metrics(c);
    if (!m.total) return null;
    const rare = m.prevalence <= 0.2;
    const beaten = m.neverFlagAccuracy >= m.accuracy;
    const applies = m.cases > 0 && (rare || beaten);
    const sentences = [];
    if (m.cases === 0) {
      sentences.push(`None of the ${w.many} were ${w.real}, so never flagging anything would score 100%. Test on ${w.many} that include real cases.`);
    } else if (applies) {
      sentences.push(`Only ${fmt(m.cases)} of the ${plural(m.total, w.one, w.many)} (${percent(m.prevalence)}) ${m.cases === 1 ? "was" : "were"} ${w.real}.`);
      sentences.push(`An AI that never flagged anything would be right ${percent(m.neverFlagAccuracy)} of the time, without catching a single ${w.one} that was ${w.real}.`);
      if (!beaten) sentences.push(`This AI scores ${percent(m.accuracy)}, only ${points(m.accuracy - m.neverFlagAccuracy)} better.`);
      else sentences.push(`That's ${m.neverFlagAccuracy > m.accuracy ? "higher than" : "the same as"} this AI's accuracy of ${percent(m.accuracy)}, even though this AI catches ${fmt(c.tp)} of the ${fmt(m.cases)}.`);
      sentences.push(`So when real cases are rare, accuracy alone says little. Look at precision and recall instead: they only count the flags and the ${w.many} that were ${w.real}.`);
    } else {
      sentences.push(`Not a big risk here: ${percent(m.prevalence)} of the ${w.many} were ${w.real}, so never flagging anything would score ${percent(m.neverFlagAccuracy)}, against this AI's ${percent(m.accuracy)}.`);
      sentences.push(`It matters when real cases are rare. If only 2 in 100 ${w.many} were ${w.real}, never flagging would score 98% and still catch nothing.`);
    }
    return { applies, rare, beaten, accuracy: m.accuracy, neverFlag: m.neverFlagAccuracy, prevalence: m.prevalence, sentences };
  }

  function points(diff) {
    const p = Math.round(diff * 1000) / 10;
    return `${fmt(p)} percentage ${p === 1 ? "point" : "points"}`;
  }

  // ---------------------------------------------------------------------------
  // Cost of mistakes

  // Correct calls cost nothing here. Reviewing a real case is work you'd
  // want done anyway, so only false alarms and misses are counted. Flagging
  // everything is the "review everything" rule; flagging nothing is the
  // "review nothing" rule.
  function costs(raw, falseAlarmCost, missCost) {
    const c = cleanCounts(raw);
    const m = metrics(c);
    const a = Number(falseAlarmCost);
    const b = Number(missCost);
    if (!(a >= 0) || !(b >= 0)) throw new RangeError("Costs must be numbers of 0 or more.");
    const rows = [
      { key: "ai", falseAlarms: c.fp, misses: c.fn, total: c.fp * a + c.fn * b },
      { key: "all", falseAlarms: m.nonCases, misses: 0, total: m.nonCases * a },
      { key: "none", falseAlarms: 0, misses: m.cases, total: m.cases * b },
    ];
    const least = Math.min(...rows.map((r) => r.total));
    // Compare with a tolerance so 0.1 + 0.2 style rounding can't break a tie.
    const cheapest = rows.filter((r) => Math.abs(r.total - least) <= 1e-9 * Math.max(1, least)).map((r) => r.key);
    // The AI beats flagging nothing when fp*a < tp*b, and beats flagging
    // everything when fn*b < tn*a. So it is cheapest when the ratio b/a
    // (what a miss costs, in false alarms) is between fp/tp and tn/fn.
    const range = { low: c.tp ? c.fp / c.tp : Infinity, high: c.fn ? c.tn / c.fn : Infinity };
    return { rows, cheapest, range };
  }

  function explainCosts(raw, words, falseAlarmCost, missCost, unit) {
    const c = cleanCounts(raw);
    const w = cleanWords(words);
    const u = String(unit || "").trim() || "units";
    const money = (x) => `${fmt(Math.round(x * 100) / 100)} ${u}`;
    const r = costs(c, falseAlarmCost, missCost);
    const byKey = Object.fromEntries(r.rows.map((x) => [x.key, x]));
    const names = { ai: "The AI as tested", all: `Flag every ${w.one}`, none: `Flag no ${w.many}` };
    const notes = {
      ai: `${plural(c.fp, "false alarm", "false alarms")} and ${plural(c.fn, "miss", "misses")}, as in the test.`,
      all: `Like reviewing everything: ${w.action}, every time. No misses, but every ${w.one} that wasn't ${w.real} is a false alarm.`,
      none: `Like reviewing nothing. No false alarms, but every ${w.one} that was ${w.real} is missed.`,
    };
    const rows = r.rows.map((x) => ({ ...x, name: names[x.key], note: notes[x.key], shown: money(x.total), cheapest: r.cheapest.includes(x.key) }));

    const sentences = [];
    const a = Number(falseAlarmCost);
    const b = Number(missCost);
    if (a === 0 && b === 0) {
      sentences.push("With both costs at zero, every choice costs nothing. Enter what a false alarm and a miss really cost.");
      return { rows, sentences, range: r.range };
    }
    if (r.cheapest.length > 1) {
      const tied = r.cheapest.map((k) => (k === "ai" ? "the AI" : k === "all" ? `flagging every ${w.one}` : `flagging no ${w.many}`));
      sentences.push(`${cap(tied.join(" and "))} tie as the cheapest, at ${money(byKey[r.cheapest[0]].total)} each.`);
    } else if (r.cheapest[0] === "ai") {
      sentences.push(`The AI is the cheapest of the three. Its mistakes cost ${money(byKey.ai.total)}, against ${money(byKey.all.total)} for flagging every ${w.one} and ${money(byKey.none.total)} for flagging none.`);
    } else if (r.cheapest[0] === "all") {
      sentences.push(`Flagging every ${w.one} is cheapest at these costs: ${money(byKey.all.total)}, against ${money(byKey.ai.total)} for the AI. Misses cost so much that the AI's ${plural(c.fn, "miss", "misses")} outweigh the false alarms it saves. Flagging more, with a lower threshold, may change that.`);
    } else {
      sentences.push(`Flagging no ${w.many} is cheapest at these costs: ${money(byKey.none.total)}, against ${money(byKey.ai.total)} for the AI. False alarms cost so much that the AI's ${plural(c.fp, "false alarm", "false alarms")} outweigh the misses it prevents. Flagging fewer, with a higher threshold, may change that.`);
    }

    const { low, high } = r.range;
    if (!c.tp) {
      sentences.push(`The AI didn't catch any ${w.many} that were ${w.real}, so it can never beat flagging none.`);
    } else if (low >= high) {
      sentences.push("With these test results the AI is never the cheapest choice, whatever the costs: it does no better than flagging at random.");
    } else if (high === Infinity) {
      sentences.push(`The AI is the cheapest choice whenever a miss costs more than ${times(low)} times as much as a false alarm.`);
    } else {
      sentences.push(`The AI is the cheapest choice when a miss costs between ${times(low)} and ${times(high)} times as much as a false alarm.`);
    }
    if (a > 0) sentences.push(`With your numbers, a miss costs ${times(b / a)} times as much.`);
    else sentences.push("With your numbers, a false alarm costs nothing, so flagging everything can't be beaten.");
    return { rows, sentences, range: r.range };
  }

  // ---------------------------------------------------------------------------
  // Acceptance criteria

  // targets: { precision, recall } in percent (0 to 100), either may be null.
  function criterion(raw, words, targets) {
    const c = cleanCounts(raw);
    const w = cleanWords(words);
    const m = metrics(c);
    const t = targets || {};
    const clauses = [];
    const checks = [];
    const add = (target, value, hits, tries, clause, name) => {
      if (target === null || target === undefined || target === "") return;
      const goal = Number(target);
      clauses.push(clause(fmt(goal)));
      const range = likelyRange(hits, tries);
      // A tiny tolerance so 72 / 90 counts as meeting 80%.
      const met = value !== null && value * 100 >= goal - 1e-9;
      checks.push({
        name, target: goal, value, met,
        low: range ? range.low : null,
        // "Sure" means even the low end of the likely range meets the target.
        sure: met && range !== null && range.low * 100 >= goal - 1e-9,
      });
    };
    add(t.precision, m.precision, c.tp, m.flagged, (g) => `at least ${g}% of flags are correct`, "precision");
    add(t.recall, m.recall, c.tp, m.cases, (g) => `at least ${g}% of ${w.many} that were ${w.real} are flagged`, "recall");
    if (!clauses.length) return { text: "", checks, sentences: ["Enter at least one target to draft a criterion."] };

    const text = `Given the evaluation set of ${fmt(m.total)} past ${m.total === 1 ? w.one : w.many}, when the model flags ${w.flags}, then ${clauses.join(" and ")}.`;
    const today = {
      precision: (v) => `Today ${percent(v)} of flags are correct`,
      recall: (v) => `Today ${percent(v)} of ${w.many} that were ${w.real} are flagged`,
    };
    const sentences = checks.map((k) => {
      if (k.value === null) return `There isn't enough in the test to check the ${k.name} target.`;
      const now = `${today[k.name](k.value)}, against a target of ${fmt(k.target)}%.`;
      if (!k.met) return `${now} Not met yet.`;
      if (k.low !== null && k.low * 100 < k.target) {
        return `${now} Met on this test, but not for certain: with a test this size the true figure could be as low as ${percent(k.low)}. A bigger test set would make it safer to sign off.`;
      }
      return `${now} Met. Even the low end of the likely range, ${percent(k.low)}, clears the target.`;
    });
    return { text, checks, sentences };
  }

  // ---------------------------------------------------------------------------
  // Trade-off explorer: made-up bell curves, not the user's data.
  //
  // Most models give each case a score and flag the ones at or above a
  // threshold. Here the scores of real cases and non-cases are two bell
  // curves on a 0 to 100 scale, both 10 points wide (one standard
  // deviation). "Separation" is how many standard deviations apart their
  // centres are: 0 means the model can't tell them apart at all.

  const SD = 10;

  // erfc from Numerical Recipes (Chebyshev fit). Its error is tiny relative
  // to the result even far out in the tails, which matters because precision
  // at a high threshold divides one tiny tail by another.
  function erfc(x) {
    const z = Math.abs(x);
    const t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
      t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  }

  function normalCdf(z) {
    return 0.5 * erfc(-z / Math.SQRT2);
  }

  function upperTail(z) {
    return 0.5 * erfc(z / Math.SQRT2);
  }

  // Inverse of normalCdf by bisection. Slower than a clever formula, but
  // easy to check, and it only runs when the explorer is matched to results.
  function normalQuantile(p) {
    if (!(p > 0 && p < 1)) throw new RangeError("p must be between 0 and 1.");
    let lo = -10;
    let hi = 10;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (normalCdf(mid) < p) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  function means(separation) {
    return { nonCases: 50 - (separation * SD) / 2, cases: 50 + (separation * SD) / 2 };
  }

  function curve(mean) {
    const points = [];
    for (let x = 0; x <= 100; x++) points.push([x, Math.exp(-0.5 * ((x - mean) / SD) ** 2)]);
    return points;
  }

  function simulate({ separation, threshold, prevalence }) {
    const mu = means(separation);
    const recall = upperTail((threshold - mu.cases) / SD);
    const falseAlarmRate = upperTail((threshold - mu.nonCases) / SD);
    const flagged = prevalence * recall + (1 - prevalence) * falseAlarmRate;
    return {
      recall, falseAlarmRate, flagged,
      precision: flagged > 0 ? (prevalence * recall) / flagged : null,
      accuracy: prevalence * recall + (1 - prevalence) * (1 - falseAlarmRate),
    };
  }

  function sweep(separation, prevalence, step = 1) {
    const out = [];
    for (let threshold = 0; threshold <= 100; threshold += step) {
      const s = simulate({ separation, threshold, prevalence });
      out.push({ threshold, precision: s.precision, recall: s.recall });
    }
    return out;
  }

  // Finds the separation and threshold whose bell curves give the same
  // recall and false alarm rate as the test. This is the classic d-prime
  // from signal detection: the gap between the two z-scores.
  function matchResults(recall, falseAlarmRate) {
    if (recall === null || falseAlarmRate === null || recall === undefined || falseAlarmRate === undefined) return null;
    const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
    const zr = normalQuantile(clamp(recall, 0.005, 0.995));
    const zf = normalQuantile(clamp(falseAlarmRate, 0.005, 0.995));
    const separation = Math.round(clamp(zr - zf, 0, 4) * 10) / 10;
    const threshold = Math.round(clamp(means(separation).nonCases - zf * SD, 0, 100));
    return { separation, threshold };
  }

  function separationLabel(d) {
    if (d < 0.5) return "hardly at all";
    if (d < 1.2) return "a little";
    if (d < 2) return "fairly well";
    if (d < 3) return "well";
    return "very well";
  }

  function explainSimulation(sim, start, words) {
    const w = cleanWords(words);
    const f = inTen(sim.flagged);
    const out = [
      !f || f.kind === "none" ? `It would flag no ${w.many}.` : f.kind === "all" ? `It would flag every ${w.one}.` : `It would flag ${ofEvery(f)} ${w.many}.`,
      precisionSentence(sim.precision, w),
      recallSentence(sim.recall, w),
    ];
    if (start) {
      const dp = Math.round((sim.precision - start.precision) * 100);
      const dr = Math.round((sim.recall - start.recall) * 100);
      const move = (d, name) => (d === 0 ? `${name} is about the same` : `${name} is ${Math.abs(d)} ${Math.abs(d) === 1 ? "point" : "points"} ${d > 0 ? "higher" : "lower"}`);
      if (Number.isFinite(dp) && Number.isFinite(dr) && (dp || dr)) {
        out.push(`Compared with the starting point, ${move(dp, "precision")} and ${move(dr, "recall")}.`);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Copying the results

  function reportText(r) {
    const w = cleanWords(r.words);
    const e = r.explained;
    const lines = [`AI Accuracy Explainer: ${w.flags}`, "", e.facts, "", ...e.headline, ""];
    for (const i of e.items) {
      lines.push(`${i.title} ${i.shown}`, i.sentence);
      for (const extra of [i.detail, i.range, i.note]) if (extra) lines.push(extra);
      lines.push("");
    }
    lines.push("The accuracy trap", ...r.trap, "");
    const costLines = r.costs ? r.costs.sentences : [];
    if (costLines.length) lines.push("The cost of mistakes", ...costLines, "");
    const crit = r.criterion;
    if (crit && crit.text) lines.push("Draft acceptance criterion", crit.text, ...crit.sentences);
    return lines.join("\n").trim();
  }

  // Inline styles only, because the fragment is pasted into other apps that
  // don't have this page's stylesheet. The four outcomes get the same light
  // tints as on the page, so the table reads the same.
  const CELL = "border:1px solid #BFC6D1;padding:4px 8px;text-align:left;vertical-align:top";
  const HEAD = `${CELL};background:#F3F6FA`;
  const TINT = { tp: "#E3ECF8", fp: "#FFF1D6", fn: "#FBE4E1", tn: "#EEF0F3" };

  function reportHtml(r) {
    const w = cleanWords(r.words);
    const e = r.explained;
    const c = cleanCounts(r.counts);
    const m = metrics(c);
    const out = outcomes(w);
    const x = escapeHtml;
    const table = (head, rows) => `<table style="border-collapse:collapse">` +
      `<thead><tr>${head.map((t) => `<th style="${HEAD}">${x(t)}</th>`).join("")}</tr></thead>` +
      `<tbody>${rows.join("")}</tbody></table>`;
    const para = (t) => (t ? `<p>${x(t)}</p>` : "");
    const parts = [`<h2>AI Accuracy Explainer: ${x(w.flags)}</h2>`, para(e.facts)];
    parts.push(`<p><strong>${x(e.headline[0] || "")}</strong>${e.headline[1] ? ` ${x(e.headline[1])}` : ""}</p>`);

    parts.push("<h3>Every number, explained</h3>", table(["Question", "Result", "What it means"], e.items.map((i) =>
      `<tr><td style="${CELL}"><strong>${x(i.title)}</strong><br><span style="color:#596173">${x(i.technical)}</span></td>` +
      `<td style="${CELL}">${x(i.shown)}</td>` +
      `<td style="${CELL}">${[i.sentence, i.detail, i.range, i.note].filter(Boolean).map(x).join("<br>")}</td></tr>`)));

    const cell = (k) => `<td style="${CELL};background:${TINT[k]}">${x(fmt(c[k]))} ${x(out[k].short.toLowerCase())}</td>`;
    const num = (n) => `<td style="${CELL}">${x(fmt(n))}</td>`;
    parts.push("<h3>The test results</h3>", table(["", `Was ${w.real}`, `Wasn't ${w.real}`, "Total"], [
      `<tr><th style="${HEAD}">Flagged</th>${cell("tp")}${cell("fp")}${num(m.flagged)}</tr>`,
      `<tr><th style="${HEAD}">Not flagged</th>${cell("fn")}${cell("tn")}${num(m.notFlagged)}</tr>`,
      `<tr><th style="${HEAD}">Total</th>${num(m.cases)}${num(m.nonCases)}${num(m.total)}</tr>`,
    ]));

    parts.push("<h3>The accuracy trap</h3>", ...r.trap.map(para));
    if (r.costs && r.costs.sentences.length) {
      parts.push("<h3>The cost of mistakes</h3>", table(["Rule", "Total cost", "What it means"], r.costs.rows.map((row) =>
        `<tr><td style="${CELL}">${row.cheapest ? `<strong>${x(row.name)}</strong> (cheapest)` : x(row.name)}</td>` +
        `<td style="${CELL}">${x(row.shown)}</td><td style="${CELL}">${x(row.note)}</td></tr>`)), ...r.costs.sentences.map(para));
    }
    const crit = r.criterion;
    if (crit && crit.text) {
      parts.push("<h3>Draft acceptance criterion</h3>", `<p><strong>${x(crit.text)}</strong></p>`);
      if (crit.sentences.length) parts.push(`<ul>${crit.sentences.map((t) => `<li>${x(t)}</li>`).join("")}</ul>`);
    }
    return parts.filter(Boolean).join("\n");
  }

  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  }

  return {
    reportText, reportHtml, escapeHtml,
    readCount, readAmount, countPairs, cleanCounts, cleanWords,
    ratio, metrics, likelyRange, perHundred,
    withArticle, inTen, percent, outcomes, explain, describeDots, describeTable, accuracyTrap,
    costs, explainCosts, criterion,
    normalCdf, upperTail, normalQuantile, means, curve, simulate, sweep, matchResults, separationLabel, explainSimulation,
  };
});
