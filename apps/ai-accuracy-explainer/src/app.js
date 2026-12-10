/*
 * The page: reads the feature description and the four counts, then shows
 * every number with a sentence, the 100-dot picture, the 2x2 table, the
 * accuracy trap, the cost comparison, the trade-off explorer and a draft
 * acceptance criterion. All the maths and wording live in src/metrics.js.
 *
 * Everything typed is untrusted text, so all output is built with DOM
 * methods and textContent. No HTML strings are ever parsed.
 *
 * The project bar (../shared/workspace.js) does the sharing and comments:
 * this page tells it when the work is saved, which figures can be commented
 * on, and whether an example or a shared copy is on screen.
 */
(function () {
  "use strict";

  const A = window.AccuracyExplainer;
  const W = window.AvinashWorkspace || null;
  const TOOL = "ai-accuracy-explainer";
  const $ = (id) => document.getElementById(id);
  const KEYS = ["tp", "fp", "fn", "tn"];
  const WORD_FIELDS = ["flags", "action", "one", "many", "real"];
  // Where each part of the saved state lives on the page (see src/state.js).
  const COST_BOXES = { unit: "unit", falseAlarm: "cost-fa", miss: "cost-miss" };
  const TARGET_BOXES = { precision: "target-precision", recall: "target-recall" };
  const SAVE_DELAY = 400;
  // Same colours as the glyphs in styles.css. They are checked for colour
  // blindness and contrast, and every one also has its own shape.
  const COLOR = { tp: "#1B64BE", fp: "#C47F00", fn: "#B42318", tn: "#7C8594", ink: "#1D2433", muted: "#596173", line: "#E1E5EB" };
  // Taken from an <svg> the HTML parser made, so this file holds no URLs.
  const SVG_NS = $("dots-svg").namespaceURI;

  const output = $("output");
  const status = $("status");
  const COPIED_FOR = 2000; // how long a copy button says "Copied"
  const MESSAGE_FOR = 8000; // how long an action's message stays in the status line
  let timer = null;
  let saveTimer = null;
  let report = null; // what the copy buttons copy: see reportText in src/metrics.js
  // What the page shows when it isn't the user's own saved work yet: an
  // example ("example"), results from an older link ("link") or a shared
  // copy from the project bar's Share ("shared"). Nothing is saved until the
  // first change, which makes it their work.
  let showing = null;
  // The project bar, or null when storage is blocked or the shared script
  // isn't there. The tool works the same either way.
  let wsBar = null;
  // Undo steps for changes made with buttons: { label, state, showing, done }.
  // Typing has the browser's own undo (Ctrl+Z) inside each box.
  const undoStack = [];
  let messageUntil = 0;
  const copiedTimers = new Map();

  // The explorer starts matched to the test results. It is only re-matched
  // when the counts change, so moving a slider and then editing a cost
  // doesn't throw the slider back.
  let explorer = { key: "", start: { separation: 2, threshold: 50 }, prevalence: 0.2, matched: false, words: null };

  // ---------------------------------------------------------------------------
  // Setup

  for (const s of A.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  // A sample is for looking at: it isn't saved until it's changed, so the
  // work saved in this browser stays as it was.
  $("sample").addEventListener("change", (e) => {
    const s = A.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    const had = record(`loading the sample “${s.label}”`);
    loadSample(s);
    history.replaceState(null, "", `#sample=${s.id}`);
    showing = "example";
    showNote("example");
    notice(`Loaded the sample “${s.label}”. It's made up, and it isn't saved until you change something.${had ? " Undo brings back what you had." : ""}`, "ok");
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);
  $("state-note-back").addEventListener("click", backToWork);
  $("undo").addEventListener("click", undo);

  // Typing anywhere in the form recalculates, after a short pause so a
  // screen reader isn't told about every keystroke.
  for (const id of [...WORD_FIELDS, ...KEYS, "unit", "cost-fa", "cost-miss", "target-precision", "target-recall"]) {
    $(id).addEventListener("input", () => {
      schedule();
      edited();
    });
  }
  $("pairs").addEventListener("input", edited);

  $("count-pairs").addEventListener("click", countPairs);

  for (const radio of document.querySelectorAll('input[name="dots-scope"]')) {
    radio.addEventListener("change", () => {
      const read = readCounts();
      if (read.counts) renderDots(read.counts, readWords());
      edited();
    });
  }

  for (const id of ["threshold", "separation"]) {
    $(id).addEventListener("input", () => {
      drawExplorer();
      edited();
    });
  }
  $("match").addEventListener("click", () => {
    $("threshold").value = explorer.start.threshold;
    $("separation").value = explorer.start.separation;
    drawExplorer();
    edited();
  });

  // A change waiting to be saved is saved before the page goes away.
  window.addEventListener("pagehide", () => {
    if (saveTimer) saveNow();
  });

  $("copy-all").addEventListener("click", (e) => copy(report ? A.reportText(report) : "", e.currentTarget, "Copied the explanation as text."));
  $("copy-formatted").addEventListener("click", (e) => {
    if (!report) return;
    copyRich(A.reportHtml(report), A.reportText(report), e.currentTarget, "Copied with its headings and tables. Paste it into Word, Outlook, Confluence, Jira or Teams.");
  });
  $("copy-criterion").addEventListener("click", (e) => copy($("criterion").textContent, e.currentTarget, "Copied the criterion."));

  // ---------------------------------------------------------------------------

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(update, 150);
  }

  function loadSample(s) {
    for (const k of WORD_FIELDS) $(k).value = s.words[k];
    for (const k of KEYS) $(k).value = String(s.counts[k]);
    $("unit").value = s.costs.unit;
    $("cost-fa").value = String(s.costs.falseAlarm);
    $("cost-miss").value = String(s.costs.miss);
    $("target-precision").value = String(s.targets.precision);
    $("target-recall").value = String(s.targets.recall);
    $("pairs").value = "";
    $("pairs-status").textContent = "";
    explorer.key = "";
    update();
  }

  // ---------------------------------------------------------------------------
  // Saving the user's work in this browser. The rules and the checks on
  // saved data live in src/state.js; this part reads and fills the page.

  // Some browsers throw just for looking at localStorage when it's blocked.
  function storage() {
    try {
      return window.localStorage || null;
    } catch (e) {
      return null;
    }
  }

  // Called after every change the user makes.
  function edited() {
    if (showing) adopt();
    hideNote();
    // A #sample= or #data= link no longer describes what's on the page, and
    // reloading it would throw the user's changes away.
    if (/^#(sample|data)=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    saveSoon();
  }

  // The first change to an example or to results from a link makes them the
  // user's work, saved in place of what was saved before. That earlier work
  // is copied aside first (src/state.js), and Undo brings it back.
  function adopt() {
    const kind = showing;
    showing = null;
    const earlier = A.backupSaved(storage());
    if (!earlier) return;
    pushUndo("your change", earlier, null, "Your earlier work is back.");
    const what = { link: "These results are", shared: "This shared copy is" }[kind] || "This example is";
    notice(`${what} now your work. Your earlier work is kept: Undo brings it back.`, "ok");
  }

  function flushSave() {
    if (saveTimer) saveNow();
  }

  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  // Every save also updates the project's note on this tool: what the AI
  // flags and the headline numbers, shown on My workspace.
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    const state = readState();
    if (A.saveState(storage(), state) && W) W.saved(TOOL, A.describeWork(state));
  }

  function readState() {
    const pick = (boxes) => Object.fromEntries(Object.entries(boxes).map(([k, id]) => [k, $(id).value]));
    const sameIds = (names) => Object.fromEntries(names.map((k) => [k, k]));
    return {
      version: A.STATE_VERSION,
      words: pick(sameIds(WORD_FIELDS)),
      counts: pick(sameIds(KEYS)),
      costs: pick(COST_BOXES),
      targets: pick(TARGET_BOXES),
      pairs: $("pairs").value,
      scope: document.querySelector('input[name="dots-scope"]:checked').value,
      explorer: { threshold: Number($("threshold").value), separation: Number($("separation").value) },
    };
  }

  function applyState(state) {
    for (const k of WORD_FIELDS) $(k).value = state.words[k];
    for (const k of KEYS) $(k).value = state.counts[k];
    for (const [k, id] of Object.entries(COST_BOXES)) $(id).value = state.costs[k];
    for (const [k, id] of Object.entries(TARGET_BOXES)) $(id).value = state.targets[k];
    $("pairs").value = state.pairs;
    if (state.pairs.trim()) document.querySelector(".paste").open = true;
    $("pairs-status").textContent = "";
    document.querySelector(`input[name="dots-scope"][value="${state.scope}"]`).checked = true;
    explorer.key = "";
    update();
    // The sliders start matched to the counts; then they go back to where
    // the user left them.
    if (state.explorer) {
      $("threshold").value = state.explorer.threshold;
      $("separation").value = state.explorer.separation;
      drawExplorer();
    }
  }

  // Back to the empty tool, with the words blank too, so nothing from an
  // example carries over into someone's own model. Saved straight away, so a
  // reload shows the empty tool, not the example. Undo brings back what was
  // there: the saved work, when an example was showing over it.
  function startOver() {
    let had = false;
    if (showing) {
      const earlier = A.backupSaved(storage());
      if (earlier) {
        pushUndo("starting over", earlier, null, "Your earlier work is back.");
        had = true;
      } else {
        had = record("starting over");
      }
    } else {
      flushSave();
      had = record("starting over");
    }
    showing = null;
    applyState(A.emptyState());
    document.querySelector(".paste").open = false;
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    $("flags").focus();
    notice(`Started over with an empty page.${had ? " Undo brings back what you had." : ""}`, "ok");
  }

  // Shown on an example or a link when work is saved in this browser.
  function backToWork() {
    const saved = A.readSaved(storage());
    if (!saved) return hideNote();
    const kind = showing;
    const had = record("going back to your work");
    applyState(saved);
    showing = null;
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    $("flags").focus();
    const what = { link: "results from the link", shared: "shared copy" }[kind] || "example";
    notice(`Your work is back.${had ? ` Undo shows the ${what} again.` : ""}`, "ok");
  }

  // Keeps the page as it is now as an Undo step, unless it's the empty tool.
  function record(label) {
    const state = readState();
    if (!A.hasWork(state)) return false;
    pushUndo(label, state, showing);
    return true;
  }

  function pushUndo(label, state, shown, done) {
    undoStack.push({ label, state, showing: shown || null, done: done || "" });
    if (undoStack.length > 50) undoStack.shift();
    $("undo").disabled = false;
  }

  // An example or a link comes back as it was, shown but not saved; the
  // user's own work comes back and is saved again.
  function undo() {
    const last = undoStack.pop();
    $("undo").disabled = !undoStack.length;
    if (!last) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    applyState(last.state);
    document.querySelector(".paste").open = Boolean(last.state.pairs.trim());
    showing = last.showing;
    history.replaceState(null, "", location.pathname + location.search);
    if (showing) showNote(showing);
    else {
      hideNote();
      saveNow();
    }
    notice(last.done || `Undid ${last.label}.`, "ok");
  }

  function showNote(kind) {
    $("state-note-text").textContent = A.NOTE_TEXT[kind];
    // "Back to my work" only when there is saved work to go back to.
    $("state-note-back").hidden = kind === "restored" || !A.hasWork(A.readSaved(storage()));
    $("state-note").hidden = false;
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function readWords() {
    const raw = {};
    for (const k of WORD_FIELDS) raw[k] = $(k).value;
    return A.cleanWords(raw);
  }

  function readCounts() {
    const counts = {};
    let bad = 0;
    let blank = 0;
    let first = null;
    for (const k of KEYS) {
      const r = A.readCount($(k).value);
      showError(k, r.error);
      if (r.error) {
        bad++;
        first = first || k;
      } else counts[k] = r.value;
      if (!$(k).value.trim()) blank++;
    }
    return { counts: bad ? null : counts, bad, blank, first };
  }

  function showError(id, message) {
    $(`${id}-error`).textContent = message || "";
    if (message) $(id).setAttribute("aria-invalid", "true");
    else $(id).removeAttribute("aria-invalid");
  }

  // The status line says what the results show. After a button is pressed,
  // its message stays for a while instead, so it can be read. A count that
  // needs fixing always shows, with a button that goes to it.
  function setStatus(text, kind, fix) {
    if (kind !== "warn" && Date.now() < messageUntil) return;
    if (kind === "warn") messageUntil = 0;
    showStatus(text, kind, fix);
  }

  function notice(text, kind) {
    messageUntil = Date.now() + MESSAGE_FOR;
    showStatus(text, kind);
  }

  function showStatus(text, kind, fix) {
    status.className = `status status--main${kind ? ` status--${kind}` : ""}`;
    status.replaceChildren(text, fix ? " " : "", fix || "");
  }

  function update() {
    const w = readWords();
    relabel(w);
    $("print-title").textContent = `What the AI flags: ${w.flags}. What a flag leads to: ${w.action}.`;
    const { counts, bad, blank, first } = readCounts();
    if (bad) {
      output.hidden = true;
      report = null;
      setStatus(bad === 1 ? "One count needs fixing. The message is under the box." : `${bad} counts need fixing. The messages are under the boxes.`, "warn",
        goTo(bad === 1 ? "Go to the count" : "Go to the first one", first));
      return;
    }
    const m = A.metrics(counts);
    if (!m.total) {
      output.hidden = true;
      report = null;
      setStatus(blank === 4 ? "Enter the four counts from your test, or try a sample." : `All four counts are 0. Enter how many ${w.many} fell into each box.`);
      return;
    }
    output.hidden = false;
    setStatus(`${plural(m.total, w.one, w.many)} tested: ${fmt(m.cases)} ${m.cases === 1 ? "was" : "were"} ${w.real} and the AI flagged ${fmt(m.flagged)}. The results are below.`, "ok");

    const e = A.explain(counts, w);
    $("headline-1").textContent = e.headline[0];
    $("headline-2").textContent = e.headline[1];
    $("facts").textContent = e.facts;
    renderMetrics(e.items);
    renderDots(counts, w);
    renderMatrix(counts, w);
    const trap = renderTrap(counts, w);
    const costs = renderCosts(counts, w);
    renderExplorer(counts, w, m);
    const crit = renderCriterion(counts, w);
    report = { counts, words: w, explained: e, trap, costs, criterion: crit };
  }

  // A button that takes the user to the box a message is about.
  function goTo(label, id) {
    const b = h("button", { type: "button", class: "go-to" }, label);
    b.addEventListener("click", () => {
      const el = $(id);
      el.focus();
      if (el.select) el.select();
    });
    return b;
  }

  // The words appear in labels as well as in results, so labels follow them.
  function relabel(w) {
    const out = A.outcomes(w);
    for (const el of document.querySelectorAll("[data-outcome]")) el.textContent = out[el.dataset.outcome].label;
    $("real-hint").textContent = `For a real case, finish the sentence "The ${w.one} was …". For example: late.`;
    $("counts-hint").textContent = `Count what the AI did on past ${w.many} where you already know the real answer.`;
    $("pairs-label").textContent = `One row per ${w.one}: first, was it ${w.real}? Then, did the AI flag it?`;
    $("dots-title").textContent = `What happens to 100 ${w.many}`;
    $("scope-all").textContent = `All ${w.many}`;
    $("scope-cases").textContent = `Only ${w.many} that were ${w.real}`;
    $("cost-fa-hint").textContent = `What one wrong flag costs, for example the time it takes when ${w.action}.`;
    $("cost-miss-hint").textContent = `When ${A.withArticle(w.one)} that was ${w.real} isn't flagged. For example, a refund or an unhappy customer.`;
    $("target-recall-label").textContent = `${cap(w.many)} that were ${w.real} that must be flagged (recall), in %`;
    $("explorer-intro").textContent =
      `Most AI models give each ${w.one} a score and flag the ones that score at or above a cut-off, called the threshold. ` +
      `Raise the threshold and it flags fewer: its flags are right more often (higher precision), but more ${w.many} that were ${w.real} slip through (lower recall). Lower it and the opposite happens.`;
  }

  // ---------------------------------------------------------------------------
  // Every number, explained

  function renderMetrics(items) {
    // Each card has an id and can take focus, for a comment's Go to.
    $("metrics").replaceChildren(...items.map((i) =>
      h("li", { class: `metric${i.lessUseful ? " metric--less" : ""}`, id: `metric-${i.key}`, tabindex: "-1" },
        h("p", { class: "metric__value" }, i.shown),
        h("div", { class: "metric__body" },
          h("h4", { class: "metric__title" }, i.title, i.lessUseful ? h("span", { class: "tag" }, "Less useful for business decisions") : ""),
          h("p", { class: "metric__sentence" }, i.sentence),
          i.detail ? h("p", { class: "metric__detail" }, i.detail) : "",
          i.range ? h("p", { class: "metric__detail" }, i.range) : "",
          i.note ? h("p", { class: "metric__detail" }, i.note) : "",
          h("p", { class: "technical" }, i.technical)))));
  }

  // ---------------------------------------------------------------------------
  // The 100-dot picture. Dots are grouped by outcome, and each outcome has
  // its own shape as well as its own colour.

  function renderDots(counts, w) {
    const only = document.querySelector('input[name="dots-scope"]:checked').value;
    const svg = $("dots-svg");
    const out = A.outcomes(w);
    const m = A.metrics(counts);
    if (only === "cases" && !m.cases) {
      svg.replaceChildren();
      svg.hidden = true;
      $("dots-legend").replaceChildren();
      $("dots-text").textContent = `None of the ${w.many} were ${w.real}, so there's nothing to picture. Choose "All ${w.many}".`;
      return;
    }
    svg.hidden = false;
    const dots = A.perHundred(counts, only);
    const marks = [];
    let i = 0;
    for (const { key, dots: n } of dots) {
      for (let j = 0; j < n; j++, i++) marks.push(dotShape(key, 15 + (i % 10) * 30, 15 + Math.floor(i / 10) * 30));
    }
    svg.replaceChildren(...marks);
    $("dots-legend").replaceChildren(...dots.map(({ key, dots: n }) =>
      h("li", null, h("span", { class: `glyph glyph--${key}`, "aria-hidden": "true" }), ` ${out[key].short}: ${n}`)));
    $("dots-text").textContent = A.describeDots(dots, w, only);
  }

  function dotShape(key, x, y) {
    if (key === "tp") return s("circle", { cx: x, cy: y, r: 11, fill: COLOR.tp });
    if (key === "fp") return s("polygon", { points: `${x},${y - 12} ${x + 12},${y} ${x},${y + 12} ${x - 12},${y}`, fill: COLOR.fp });
    if (key === "fn") return s("circle", { cx: x, cy: y, r: 9.5, fill: "none", stroke: COLOR.fn, "stroke-width": 3 });
    return s("circle", { cx: x, cy: y, r: 5.5, fill: COLOR.tn });
  }

  // ---------------------------------------------------------------------------
  // The 2x2 table

  function renderMatrix(c, w) {
    const out = A.outcomes(w);
    const m = A.metrics(c);
    const cell = (k) => h("td", { class: "cell" },
      h("span", { class: "cell__count" }, fmt(c[k])),
      h("span", { class: "cell__name" }, h("span", { class: `glyph glyph--${k}`, "aria-hidden": "true" }), ` ${out[k].short}`),
      h("span", { class: "technical" }, out[k].technical));
    const num = (n) => h("td", { class: "num" }, fmt(n));
    $("matrix-text").textContent = A.describeTable(c, w);
    $("matrix").replaceChildren(h("table", { class: "matrix" },
      h("caption", { class: "visually-hidden" }, "Test results by what the AI did and what really happened"),
      h("thead", null, h("tr", null,
        h("td", null, ""),
        h("th", { scope: "col" }, `Was ${w.real}`),
        h("th", { scope: "col" }, `Wasn't ${w.real}`),
        h("th", { scope: "col", class: "num" }, "Total"))),
      h("tbody", null,
        h("tr", null, h("th", { scope: "row" }, "Flagged"), cell("tp"), cell("fp"), num(m.flagged)),
        h("tr", null, h("th", { scope: "row" }, "Not flagged"), cell("fn"), cell("tn"), num(m.notFlagged))),
      h("tfoot", null, h("tr", null, h("th", { scope: "row" }, "Total"), h("td", null, fmt(m.cases)), h("td", null, fmt(m.nonCases)), num(m.total)))));
  }

  // ---------------------------------------------------------------------------
  // The accuracy trap

  function renderTrap(c, w) {
    const t = A.accuracyTrap(c, w);
    $("trap-card").classList.toggle("card--warn", t.applies);
    const parts = [];
    if (t.applies) parts.push(h("p", { class: "flag-line" }, h("span", { class: "flag-line__mark", "aria-hidden": "true" }, "!"), " Watch out: accuracy flatters this AI."));
    parts.push(...t.sentences.map((x) => h("p", null, x)));
    parts.push(h("div", { class: "bars", role: "list", "aria-label": "Accuracy compared" },
      bar("This AI", t.accuracy, "bar__fill--ai"),
      bar("Never flag anything", t.neverFlag, "bar__fill--none")));
    $("trap").replaceChildren(...parts);
    return t.sentences;
  }

  function bar(label, rate, fillClass) {
    const fill = h("span", { class: `bar__fill ${fillClass}` });
    fill.style.width = `${Math.max(0, Math.min(1, rate || 0)) * 100}%`;
    return h("div", { class: "bar", role: "listitem" },
      h("span", { class: "bar__label" }, label),
      h("span", { class: "bar__track" }, fill),
      h("span", { class: "bar__value" }, A.percent(rate)));
  }

  // ---------------------------------------------------------------------------
  // The cost of mistakes

  function renderCosts(c, w) {
    const fa = A.readAmount($("cost-fa").value);
    const miss = A.readAmount($("cost-miss").value);
    showError("cost-fa", fa.error);
    showError("cost-miss", miss.error);
    const box = $("cost-result");
    if (fa.error || miss.error) {
      box.replaceChildren(h("p", { class: "empty" }, "Fix the cost above to see the comparison. ", goTo("Go to the cost", fa.error ? "cost-fa" : "cost-miss")));
      return null;
    }
    if (fa.value === null || miss.value === null) {
      box.replaceChildren(h("p", { class: "empty" }, `Enter both costs to compare the AI with two simple rules: flag every ${w.one}, or flag none. `,
        goTo("Go to the costs", fa.value === null ? "cost-fa" : "cost-miss")));
      return null;
    }
    const r = A.explainCosts(c, w, fa.value, miss.value, $("unit").value);
    const most = Math.max(...r.rows.map((x) => x.total), 0);
    box.replaceChildren(
      h("div", { class: "costs", role: "list" }, ...r.rows.map((row) => {
        const fill = h("span", { class: `bar__fill ${row.key === "ai" ? "bar__fill--ai" : "bar__fill--none"}` });
        fill.style.width = most ? `${(row.total / most) * 100}%` : "0%";
        return h("div", { class: `cost${row.cheapest ? " cost--best" : ""}`, role: "listitem" },
          h("p", { class: "cost__name" }, row.name, row.cheapest ? h("span", { class: "tag tag--ok" }, "Cheapest") : ""),
          h("p", { class: "cost__note" }, row.note),
          h("div", { class: "bar" }, h("span", { class: "bar__track" }, fill), h("span", { class: "bar__value" }, row.shown)));
      })),
      ...r.sentences.map((x, i) => h("p", i === 0 ? { class: "verdict" } : null, x)));
    return r;
  }

  // ---------------------------------------------------------------------------
  // Trade-off explorer: made-up bell curves, not the user's data

  function renderExplorer(c, w, m) {
    const key = KEYS.map((k) => c[k]).join(",");
    explorer.words = w;
    explorer.prevalence = m.prevalence > 0 && m.prevalence < 1 ? m.prevalence : 0.2;
    if (key !== explorer.key) {
      explorer.key = key;
      const matched = A.matchResults(m.recall, m.falseAlarmRate);
      explorer.matched = Boolean(matched);
      explorer.start = matched || { separation: 2, threshold: 50 };
      $("threshold").value = explorer.start.threshold;
      $("separation").value = explorer.start.separation;
    }
    $("explorer-note").textContent = explorer.matched
      ? `It starts matched to your recall and false alarm rate, so the numbers begin close to your test, and it assumes ${A.percent(explorer.prevalence)} of ${w.many} are ${w.real}, as in your test. The curves themselves are made up.`
      : `Your test doesn't include both ${w.many} that were ${w.real} and ${w.many} that weren't, so this starts from a typical example with ${A.percent(explorer.prevalence)} real cases.`;
    drawExplorer();
  }

  function drawExplorer() {
    const w = explorer.words;
    if (!w) return;
    const d = Number($("separation").value);
    const t = Number($("threshold").value);
    const p = explorer.prevalence;
    const sim = A.simulate({ separation: d, threshold: t, prevalence: p });
    const start = A.simulate({ ...explorer.start, prevalence: p });

    $("threshold-value").textContent = String(t);
    $("threshold").setAttribute("aria-valuetext", `${t} out of 100`);
    $("separation-value").textContent = A.separationLabel(d);
    $("separation").setAttribute("aria-valuetext", A.separationLabel(d));

    $("readout").replaceChildren(
      stat("Precision", A.percent(sim.precision)),
      stat("Recall", A.percent(sim.recall)),
      stat(`${cap(w.many)} flagged`, A.percent(sim.flagged)));
    $("explorer-text").replaceChildren(...A.explainSimulation(sim, start, w).map((x) => h("p", null, x)));
    drawCurves(d, t, w);
    drawLines(d, t, p);
  }

  function stat(label, value) {
    return h("p", { class: "stat" }, h("span", { class: "stat__value" }, value), h("span", { class: "stat__label" }, label));
  }

  // Two bell curves, each split at the threshold into the four outcomes, so
  // the shaded areas match the colours of the dots and the table.
  function drawCurves(d, t, w) {
    const x = (score) => 20 + score * 5.6;
    const base = 200;
    const y = (height) => base - height * 145;
    const mu = A.means(d);
    const non = A.curve(mu.nonCases);
    const cases = A.curve(mu.cases);
    const area = (points, from, to, fill, opacity) => {
      const part = points.filter(([score]) => score >= from && score <= to);
      if (part.length < 2) return null;
      const path = `M${x(part[0][0])},${base} ` + part.map(([score, hgt]) => `L${x(score).toFixed(1)},${y(hgt).toFixed(1)}`).join(" ") + ` L${x(part[part.length - 1][0])},${base} Z`;
      return s("path", { d: path, fill, "fill-opacity": opacity });
    };
    const outline = (points, attrs) => s("path", { d: points.map(([score, hgt], i) => `${i ? "L" : "M"}${x(score).toFixed(1)},${y(hgt).toFixed(1)}`).join(" "), fill: "none", "stroke-width": 2, ...attrs });
    const label = (text, px, py, anchor, extra) => s("text", { x: px, y: py, "text-anchor": anchor, "font-size": 15, fill: COLOR.ink, stroke: "#FFFFFF", "stroke-width": 4, "paint-order": "stroke", ...extra }, text);
    const tx = x(t);
    const marks = [
      // The two kinds of mistake are drawn last, on top, so the overlap
      // between the curves never hides a false alarm or a miss.
      area(non, 0, t, COLOR.tn, 0.28),
      area(cases, t, 100, COLOR.tp, 0.4),
      area(cases, 0, t, COLOR.fn, 0.45),
      area(non, t, 100, COLOR.fp, 0.7),
      outline(non, { stroke: COLOR.muted, "stroke-dasharray": "6 4" }),
      outline(cases, { stroke: COLOR.ink }),
      s("line", { x1: x(0), x2: x(100), y1: base, y2: base, stroke: COLOR.muted, "stroke-width": 1 }),
      ...[0, 25, 50, 75, 100].map((v) => label(String(v), x(v), base + 20, v === 0 ? "start" : v === 100 ? "end" : "middle", { fill: COLOR.muted, "font-size": 14 })),
      label("AI score", x(50), base + 44, "middle", { fill: COLOR.muted, "font-size": 14 }),
      s("line", { x1: tx, x2: tx, y1: 28, y2: base, stroke: COLOR.ink, "stroke-width": 2 }),
      label(`Weren't ${w.real}`, x(mu.nonCases) - 6, y(1) - 8, "end"),
      label(`Were ${w.real}`, x(mu.cases) + 6, y(1) - 8, "start"),
    ];
    // Side labels only where they fit inside the chart.
    if (tx > 125) marks.push(label("← Not flagged", tx - 8, 20, "end", { "font-weight": 600 }));
    if (tx < 495) marks.push(label("Flagged →", tx + 8, 20, "start", { "font-weight": 600 }));
    $("curves").replaceChildren(...marks.filter(Boolean));
    $("curves-caption").textContent =
      `Scores for ${w.many} that were ${w.real} (solid line) and ${w.many} that weren't (dashed line). The AI flags everything at or above the threshold of ${t}. ` +
      "Both curves are drawn the same height, whatever their real numbers.";
    const out = A.outcomes(w);
    $("curves-legend").replaceChildren(...KEYS.map((k) => h("li", null, h("span", { class: `swatch swatch--${k}`, "aria-hidden": "true" }), ` ${out[k].short}`)));
  }

  function drawLines(d, t, p) {
    const x = (score) => 48 + score * 5.2;
    const y = (rate) => 180 - rate * 160;
    const points = A.sweep(d, p, 1);
    const path = (key) => points.filter((pt) => pt[key] !== null).map((pt, i) => `${i ? "L" : "M"}${x(pt.threshold).toFixed(1)},${y(pt[key]).toFixed(1)}`).join(" ");
    const text = (str, px, py, anchor, extra) => s("text", { x: px, y: py, "text-anchor": anchor, "font-size": 14, fill: COLOR.muted, ...extra }, str);
    const now = A.simulate({ separation: d, threshold: t, prevalence: p });
    const last = points[points.length - 1];
    const marks = [
      ...[0, 0.5, 1].flatMap((v) => [
        s("line", { x1: x(0), x2: x(100), y1: y(v), y2: y(v), stroke: COLOR.line, "stroke-width": 1 }),
        text(`${v * 100}%`, x(0) - 8, y(v) + 5, "end"),
      ]),
      ...[0, 25, 50, 75, 100].map((v) => text(String(v), x(v), 200, "middle")),
      text("Threshold", x(50), 222, "middle"),
      s("line", { x1: x(t), x2: x(t), y1: y(1) - 6, y2: y(0), stroke: COLOR.muted, "stroke-width": 1.5 }),
      s("path", { d: path("precision"), fill: "none", stroke: COLOR.tp, "stroke-width": 2.5 }),
      s("path", { d: path("recall"), fill: "none", stroke: COLOR.fn, "stroke-width": 2.5, "stroke-dasharray": "7 5" }),
      text("Precision", x(100), y(last.precision === null ? 1 : last.precision) - 8, "end", { fill: COLOR.ink, "font-weight": 600 }),
      text("Recall", x(100), y(last.recall) - 8, "end", { fill: COLOR.ink, "font-weight": 600 }),
    ];
    if (now.precision !== null) marks.push(s("circle", { cx: x(t), cy: y(now.precision), r: 5.5, fill: COLOR.tp, stroke: "#FFFFFF", "stroke-width": 2 }));
    marks.push(s("circle", { cx: x(t), cy: y(now.recall), r: 5.5, fill: COLOR.fn, stroke: "#FFFFFF", "stroke-width": 2 }));
    $("lines").replaceChildren(...marks);
  }

  // ---------------------------------------------------------------------------
  // Acceptance criterion

  function renderCriterion(c, w) {
    const read = (id) => {
      const r = A.readAmount($(id).value);
      const error = r.error || (r.value !== null && r.value > 100 ? "Use a number from 0 to 100." : null);
      showError(id, error);
      return error ? null : r.value;
    };
    const result = A.criterion(c, w, { precision: read("target-precision"), recall: read("target-recall") });
    $("criterion").textContent = result.text;
    $("criterion").hidden = !result.text;
    $("copy-criterion").hidden = !result.text;
    $("criterion-checks").replaceChildren(...result.sentences.map((text, i) => {
      const check = result.checks[i];
      if (!check) return h("li", { class: "check check--info" }, text, " ", goTo("Go to the targets", "target-precision"));
      // Met but not certain gets its own amber style; the sentence says why.
      const kind = !check.met ? "bad" : check.sure ? "ok" : "warn";
      return h("li", { class: `check check--${kind}` },
        h("span", { class: "check__mark", "aria-hidden": "true" }, check.met ? "✓" : "!"), " ", text, " ",
        goTo(`Go to the ${check.name} target`, `target-${check.name}`));
    }));
    return result;
  }

  // ---------------------------------------------------------------------------
  // Pasted yes/no columns

  function countPairs() {
    const r = A.countPairs($("pairs").value);
    const box = $("pairs-status");
    if (!r.rows) {
      box.className = "status status--warn";
      if (r.problems.length) {
        const p = r.problems[0];
        box.replaceChildren(`No rows could be counted. Line ${p.line} ${p.message} `, goToPairsLine(p.line));
      } else box.textContent = "Paste some rows first: two yes/no values on each line.";
      return;
    }
    // The counts are replaced, so the ones there before are an Undo step.
    const had = record("counting the pasted rows");
    for (const k of KEYS) $(k).value = String(r.counts[k]);
    const lines = [`Counted ${plural(r.rows, "row", "rows")}${r.header ? ", skipping the header row" : ""}. The four boxes above are filled in.${had ? " Undo brings back the counts you had." : ""}`];
    if (r.problems.length) {
      const shown = r.problems.slice(0, 3).map((p) => `line ${p.line} ${p.message}`).join(" ");
      lines.push(`${plural(r.problems.length, "row was", "rows were")} skipped: ${shown}${r.problems.length > 3 ? ` And ${r.problems.length - 3} more.` : ""}`);
    }
    box.className = r.problems.length ? "status status--warn" : "status status--ok";
    box.replaceChildren(lines.join(" "), ...(r.problems.length ? [" ", goToPairsLine(r.problems[0].line)] : []));
    explorer.key = "";
    update();
    edited();
  }

  // Puts the cursor on a line of the pasted rows, for a row that was skipped.
  function goToPairsLine(n) {
    const b = h("button", { type: "button", class: "go-to" }, `Go to line ${n}`);
    b.addEventListener("click", () => {
      const box = $("pairs");
      const lines = box.value.split("\n");
      const start = lines.slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0);
      box.focus();
      box.setSelectionRange(start, start + (lines[n - 1] || "").length);
      const lineHeight = parseFloat(getComputedStyle(box).lineHeight) || 20;
      box.scrollTop = Math.max(0, (n - 3) * lineHeight);
    });
    return b;
  }

  // ---------------------------------------------------------------------------
  // Copying. The text and the formatted copy are built in src/metrics.js.

  function copy(text, button, message) {
    const done = () => {
      copied(button);
      notice(message, "ok");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  // HTML and plain text together, so Word, Outlook, Confluence, Jira and
  // Teams paste headings and tables, and plain-text boxes get plain text.
  function copyRich(html, text, button, message) {
    const plain = () => copy(text, button, "Copied as plain text; your browser can't copy formatting.");
    if (typeof ClipboardItem !== "function" || !navigator.clipboard || !navigator.clipboard.write) return plain();
    let item;
    try {
      item = new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) });
    } catch (e) {
      return plain();
    }
    navigator.clipboard.write([item]).then(() => {
      copied(button);
      notice(message, "ok");
    }, plain);
  }

  // The button itself says "Copied" for a moment, where the eye already is.
  function copied(button) {
    if (!copiedTimers.has(button)) button.dataset.label = button.textContent;
    clearTimeout(copiedTimers.get(button));
    button.textContent = "Copied";
    copiedTimers.set(button, setTimeout(() => {
      button.textContent = button.dataset.label;
      copiedTimers.delete(button);
    }, COPIED_FOR));
  }

  // Pages opened straight from disk can't always use the clipboard API.
  function fallbackCopy(text, done) {
    const area = h("textarea", { class: "visually-hidden" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    done();
  }

  // ---------------------------------------------------------------------------

  function fmt(n) {
    return Number(n).toLocaleString("en-US");
  }

  function plural(n, one, many) {
    return `${fmt(n)} ${n === 1 ? one : many}`;
  }

  function cap(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  // Builds an element. Children may be strings (added as text) or nodes.
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, val);
    for (const c of children) {
      if (c === null || c === undefined || c === "") continue;
      el.append(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }

  // The same for SVG elements, which need their namespace.
  function s(tag, attrs, ...children) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, val] of Object.entries(attrs || {})) el.setAttribute(k, String(val));
    for (const c of children) el.append(typeof c === "string" ? document.createTextNode(c) : c);
    return el;
  }

  // ---------------------------------------------------------------------------
  // The project bar

  // The figures a comment can be about, from what's on the page now.
  function items() {
    return A.figureItems(readState());
  }

  // "Go to" in a comment: the count or target box, or the card that
  // explains precision or recall.
  function focusItem(id) {
    const box = id.startsWith("count-") ? id.slice(6) : id.startsWith("target-") ? id : null;
    const el = box ? $(box) : $(`metric-${id}`);
    if (!el || el.closest("[hidden]")) return;
    el.scrollIntoView({ block: "center" });
    el.focus();
    if (el.select) el.select();
  }

  function refreshBar() {
    if (wsBar) wsBar.refresh();
  }

  // A #share= link: the project bar reads it and takes it out of the
  // address. Its results show like an example, unsaved, with the note; the
  // bar offers to save them as a new project. Resolves true when they showed.
  // A link pasted into this tab later only changes the #: the project bar
  // reloads the page for it, so this runs only when the page opens.
  async function openShareLink() {
    if (!W) {
      history.replaceState(null, "", location.pathname + location.search);
      notice("This link can't be opened here. Open it on avinashba.com, or ask for the numbers.", "warn");
      return false;
    }
    const shared = await W.receiveShare(TOOL);
    const state = shared ? A.readShared(shared.data) : null;
    if (!state) {
      if (shared) notice("This link doesn't hold results this tool can read. Ask for the link again.", "warn");
      refreshBar();
      return false;
    }
    // The saved work stays saved: Back to my work, or Undo, brings it back.
    const saved = A.readSaved(storage());
    if (A.hasWork(saved)) pushUndo("opening the link", saved, null, "Your work is back.");
    applyState(state);
    showing = "shared";
    showNote("shared");
    refreshBar();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Start. This runs last, so everything above is defined first.
  // A shared copy from the project bar's Share (#share=...) wins, then an
  // older link with results (#data=..., from the Copy link button this page
  // used to have), then a sample link, for example from a guide:
  // #sample=late-orders. Otherwise the user's saved work comes back, and a
  // first visit shows a worked example. Neither a link nor the example is
  // saved until the user changes something.
  // The note starts visible in the page, so showing it doesn't push the tool
  // down after the first paint. Hide it first; the lines below show it again
  // when there is something to say. Nothing is painted in between.
  hideNote();
  wsBar = W ? W.register(TOOL, { items, focusItem, isSample: () => showing !== null, flush: flushSave }) : null;
  (async function begin() {
    const ids = A.SAMPLES.map((x) => x.id);
    let start = A.decideStart({ hash: location.hash, storage: storage(), sampleIds: ids });
    if (start.kind === "share") {
      if (await openShareLink()) return;
      // The link couldn't be opened (the bar says why) and is out of the
      // address now: carry on as if there had been none.
      start = A.decideStart({ hash: "", storage: storage(), sampleIds: ids });
    }
    if (start.kind === "link") {
      // Results from a link win, but only when the page opens. The saved work
      // stays saved: Back to my work, or Undo, brings it back.
      const saved = A.readSaved(storage());
      applyState(start.state);
      showing = "link";
      if (A.hasWork(saved)) pushUndo("opening the link", saved, null, "Your work is back.");
      showNote("link");
    } else if (start.kind === "restored") {
      applyState(start.state);
      // Saved work that is just the empty tool comes back without a note.
      if (A.hasWork(start.state)) showNote("restored");
    } else if (start.kind === "unreadable") {
      // What was saved couldn't be read: the empty tool, and a note saying so.
      applyState(A.emptyState());
      showNote("unreadable");
    } else {
      loadSample(A.SAMPLES.find((x) => x.id === start.id));
      showing = "example";
      showNote("example");
    }
    if (start.linkError) notice(start.linkError, "warn");
    refreshBar();
  })();
})();
