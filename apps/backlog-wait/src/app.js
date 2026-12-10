/*
 * The page: reads the form, works out the wait with queue.js, and shows the
 * answer, the projection charts and the what-if comparison. Everything is
 * built with DOM methods and textContent, never innerHTML, because the queue
 * name and the address can contain anything someone typed or sent.
 */
(function () {
  "use strict";

  const B = window.BacklogWait;
  const $ = (id) => document.getElementById(id);
  const SVG_NS = "http://www.w3.org/2000/svg";

  // Two line colours, checked for colour-blind separation and at least 3:1
  // contrast on white. The legend, end labels, tooltip and table carry the
  // same information, so colour is never the only signal.
  const SERIES = {
    today: { name: "At today's rates", color: "#23508A" },
    changed: { name: "With your what-if changes", color: "#C2571A" },
  };
  const FIELDS = ["name", "waiting", "finished", "period", "days", "arrivals", "finishMore", "fewerIn", "remove"];
  const LEVERS = ["finishMore", "fewerIn", "remove"];
  const MAIN = ["waiting", "finished", "days", "arrivals"];

  const inputs = Object.fromEntries(FIELDS.map((f) => [f, $(f)]));
  const sliders = Object.fromEntries(LEVERS.map((f) => [f, $(`${f}-range`)]));
  const NOTES = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    link: "These numbers come from a link. Your own saved numbers are kept until you change these.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    restored: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "Your saved numbers couldn't be read, so the form starts empty.",
  };
  // Field names for the "Go to" buttons, as the labels say them.
  const FIELD_NAMES = { waiting: "Items waiting now", finished: "Items finished", days: "Days in a period", arrivals: "New items arriving" };
  const ADOPT = {
    example: "This example is now your work. Your earlier work is kept: Undo brings it back.",
    link: "These numbers are now your work. Your earlier work is kept: Undo brings it back.",
    shared: "This shared copy is now your work. Your earlier work is kept: Undo brings it back.",
  };
  const TOOL = "backlog-wait";
  // Projects, share links and comments (../shared/workspace.js). The page
  // works without it.
  const W = window.AvinashWorkspace || null;
  const storage = getStorage();

  let timer = null;
  let liveTimer = null;
  let statusTimer = null;
  let saveTimer = null;
  let charts = [];
  let current = null; // the last good result, for "Copy summary"
  let periodNow = "week"; // the period the rates are in, so a change can convert them
  // An untouched sample, numbers from someone else's link, or a shared copy is
  // on screen. It isn't saved until it's changed. sampleKind picks the note:
  // "example", "link" or "shared".
  let showingSample = false;
  let sampleKind = "example";
  let holdStatus = false; // keeps the "This example is now your work" message for the rest of this event
  const undoStack = []; // { label, json, sample }; json holds { raw, hash, kind }

  // ---------------------------------------------------------------------------
  // Setup

  for (const s of B.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  for (const f of FIELDS) {
    if (f === "period") continue; // a new period converts the rates; see below
    inputs[f].addEventListener("input", () => {
      edited();
      schedule();
    });
  }

  // The rates are per period, so a new period would change their meaning:
  // 10 finished a week isn't 10 finished a sprint. They're converted to keep
  // it, and Undo brings back the numbers as they were.
  inputs.period.addEventListener("change", () => {
    const before = { ...readRaw(), period: periodNow };
    const change = B.convertPeriod(before, inputs.period.value);
    pushUndo("changing the period", snapshot(before), showingSample);
    writeRaw(change.raw);
    const adopted = edited();
    update(true);
    const sentence = B.periodChangeSentence(change);
    if (!sentence) return;
    holdStatus = false;
    say(`${sentence} ${adopted ? ADOPT[sampleKind] : "Undo brings back the old numbers."}`, 10000);
  });

  for (const f of LEVERS) {
    // Sliders update straight away so dragging feels connected to the numbers.
    sliders[f].addEventListener("input", () => {
      inputs[f].value = sliders[f].value;
      edited();
      update(true);
    });
  }

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // numbers saved in this browser stay as they were until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = B.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    if (saveTimer !== null) saveNow();
    const had = hasWork();
    if (had) record("loading a sample");
    writeRaw(s.raw);
    update(false);
    setHash(`#sample=${s.id}`);
    showSample("example");
    say(`Loaded the sample: ${s.label}. It's made up.${had ? " Undo brings back what you had." : ""}`);
  });

  $("reset").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Leaves the sample and opens the numbers saved in this browser.
  $("state-note-back").addEventListener("click", () => {
    const saved = storage ? B.loadSaved(storage) : null;
    if (!saved) return;
    showingSample = false;
    writeRaw(saved);
    update(false);
    setHash(location.pathname + location.search);
    hideNote();
    refreshBar();
    say("Back to your work.");
    inputs.waiting.focus();
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    $("undo").disabled = !undoStack.length;
    if (!last) return;
    const snap = JSON.parse(last.json);
    showingSample = false;
    writeRaw(snap.raw);
    if (last.sample) {
      // Back to an untouched sample or link: shown, not saved.
      clearTimeout(saveTimer);
      saveTimer = null;
      update(false);
      setHash(snap.hash || location.pathname + location.search);
      showSample(snap.kind);
    } else {
      edited();
      update(true);
    }
    refreshBar();
    say(`Undid ${last.label}.`);
  });

  // A change made just before the page closes is saved straight away.
  window.addEventListener("pagehide", () => {
    if (saveTimer !== null) saveNow();
  });

  $("copy-link").addEventListener("click", (e) => {
    setHash(B.toHash(readRaw()));
    copyText(location.href, "Link copied. It holds these numbers and nothing else.", e.currentTarget);
  });

  $("copy-summary").addEventListener("click", (e) => {
    if (!current) return say(notReady());
    setHash(B.toHash(readRaw()));
    copyText(B.summaryText({ ...current, link: location.href }), "Summary copied.", e.currentTarget);
  });

  // For Word, Outlook, Confluence, Jira and Teams: the summary and the
  // projection table as formatted HTML, and the table as tab-separated text.
  $("copy-formatted").addEventListener("click", (e) => {
    if (!current) return say(notReady());
    setHash(B.toHash(readRaw()));
    const details = { ...current, link: location.href };
    const text = current.cmp.assumed ? B.summaryText(details) : B.projectionTSV(current.cmp, current.p);
    copyFormatted(e.currentTarget, B.summaryHTML(details), text);
  });

  $("download-csv").addEventListener("click", () => {
    if (!current || current.cmp.assumed) return;
    // The byte-order mark tells Excel the file is UTF-8.
    const blob = new Blob([`﻿${B.projectionCSV(current.cmp, current.p)}`], { type: "text/csv;charset=utf-8" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(current.name) || "backlog-wait"}-projection.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("Downloaded the table as CSV.");
  });

  // "Go to" buttons in the answer move to the field the message is about.
  document.addEventListener("click", (e) => {
    const go = e.target.closest ? e.target.closest("button[data-goto]") : null;
    if (!go) return;
    const field = inputs[go.dataset.goto];
    field.scrollIntoView({ block: "center" });
    field.focus();
  });

  $("table-toggle").addEventListener("click", (e) => {
    const table = $("projection-table");
    table.hidden = !table.hidden;
    e.target.setAttribute("aria-expanded", String(!table.hidden));
    e.target.textContent = table.hidden ? "Show the numbers as a table" : "Hide the table";
  });

  // In-page links would replace the numbers in the address with "#how-private",
  // and a copied link would lose them. Scroll there without touching the hash.
  document.addEventListener("click", (e) => {
    const link = e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!link) return;
    const target = document.getElementById(link.getAttribute("href").slice(1));
    if (!target) return;
    e.preventDefault();
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.scrollIntoView();
    target.focus({ preventScroll: true });
  });

  // Someone may paste a new link into the same tab. What was on screen is
  // saved first if it was waiting to be, and Undo brings it back.
  window.addEventListener("hashchange", (e) => {
    // A share link pasted into this tab opens the way it would in a new one.
    if (W && W.hasShare()) {
      if (saveTimer !== null) saveNow();
      location.reload();
      return;
    }
    const link = B.fromHash(location.hash);
    if (!link || (link.sample !== undefined && !B.SAMPLES.some((s) => s.id === link.sample))) return;
    if (saveTimer !== null) saveNow();
    const before = readRaw();
    if (hasWork()) pushUndo("opening the link", snapshot(before, hashOf(e.oldURL)), showingSample);
    loadFromHash();
    update(false);
    if (link.sample !== undefined) showSample("example");
    else if (isSaved(readRaw())) {
      showingSample = false;
      hideNote();
    } else showSample("link");
  });

  if (typeof ResizeObserver === "function") {
    let frame = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => charts.forEach((c) => c.draw()));
    }).observe($("charts"));
  } else {
    window.addEventListener("resize", () => charts.forEach((c) => c.draw()));
  }

  // ---------------------------------------------------------------------------
  // Reading and checking the form

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => update(true), 150);
  }

  // ---------------------------------------------------------------------------
  // Saved work and the note above the form. Only changes people make are
  // saved, so the untouched example never is.

  // Every change people make goes through here. Returns true when it made a
  // sample their work, which also keeps their earlier work (see adoptSample).
  function edited() {
    const adopted = adoptSample();
    hideNote();
    // A sample link no longer describes what's on screen, and it would win
    // over the saved numbers on reload.
    if (/(^#|&)sample=/.test(location.hash)) setHash(B.toHash(readRaw()));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
    return adopted;
  }

  // The first change to a sample makes it the user's work. Numbers saved
  // before are copied to a backup key and put on the Undo list, on top.
  function adoptSample() {
    if (!showingSample) return false;
    showingSample = false;
    const earlier = storage ? B.backupWork(storage) : null;
    if (!earlier) return false;
    pushUndo({ link: "your changes to the linked numbers", shared: "your changes to the shared copy" }[sampleKind] || "your changes to the example", snapshot(earlier, ""), false);
    say(ADOPT[sampleKind], 10000);
    holdStatus = true;
    setTimeout(() => (holdStatus = false), 0);
    return true;
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (storage) saveRaw(readRaw());
  }

  // Saves the numbers and tells the workspace (for My workspace's summary).
  function saveRaw(raw) {
    if (B.save(storage, raw) && W) W.saved(TOOL, B.workInfo(raw));
  }

  // The project bar looks again after clicks and edits; this is for changes
  // made from code, such as a sample or shared copy going away.
  function refreshBar() {
    if (bar) bar.refresh();
  }

  // Back to a blank form. The blank form is saved too, so a refresh doesn't
  // bring the example back. Undo brings back what was there.
  function startOver() {
    const had = hasWork();
    if (had) record("starting over");
    adoptSample();
    clearTimeout(saveTimer);
    saveTimer = null;
    writeRaw(B.EMPTY);
    update(false);
    setHash(location.pathname + location.search);
    if (storage) saveRaw(B.EMPTY);
    hideNote();
    say(`Cleared. Enter your own numbers.${had ? " Undo brings back the old ones." : ""}`);
    inputs.waiting.focus();
  }

  // ---------------------------------------------------------------------------
  // Undo. Each step is the form (and the address) as it was before a change
  // made with a button, a sample or a new period. Typing isn't a step; the
  // browser's own Ctrl+Z still works inside a field.

  function snapshot(raw, hash) {
    return JSON.stringify({ raw: raw || readRaw(), hash: hash === undefined ? location.hash : hash, kind: sampleKind });
  }

  function pushUndo(label, json, sample) {
    undoStack.push({ label, json, sample: Boolean(sample) });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  // Called just before a change made with a button.
  function record(label) {
    pushUndo(label, snapshot(), showingSample);
  }

  // Something on screen worth bringing back: numbers, or a sample.
  function hasWork() {
    return showingSample || !B.isBlank(readRaw());
  }

  // The numbers are the ones saved in this browser.
  function isSaved(raw) {
    const saved = storage ? B.loadSaved(storage) : null;
    return Boolean(saved) && B.toHash(saved) === B.toHash(raw);
  }

  // Marks what's on screen as a sample (or someone's link) and shows the
  // note, with "Back to my work" when there are saved numbers to go back to.
  // A link with no saved numbers behind it needs no note.
  function showSample(kind) {
    showingSample = true;
    sampleKind = kind === "link" || kind === "shared" ? kind : "example";
    const saved = storage ? B.loadSaved(storage) : null;
    const mine = Boolean(saved) && !B.isBlank(saved);
    if (sampleKind === "link" && !mine) return hideNote();
    showNote(sampleKind);
    $("state-note-back").hidden = !mine;
  }

  function showNote(kind) {
    if (!NOTES[kind]) return;
    $("state-note-text").textContent = NOTES[kind];
    $("state-note-back").hidden = true;
    $("state-note").hidden = false;
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  // Reading localStorage itself can throw when the browser blocks it.
  function getStorage() {
    try {
      return window.localStorage || null;
    } catch (err) {
      return null;
    }
  }

  function readRaw() {
    return Object.fromEntries(FIELDS.map((f) => [f, inputs[f].value]));
  }

  function writeRaw(raw) {
    for (const f of FIELDS) inputs[f].value = raw[f] === undefined || raw[f] === null ? "" : String(raw[f]);
    if (!inputs.period.value) inputs.period.value = "week";
    periodNow = inputs.period.value;
  }

  function loadFromHash() {
    const state = B.fromHash(location.hash);
    if (state && state.sample) {
      const sample = B.SAMPLES.find((x) => x.id === state.sample);
      if (sample) writeRaw(sample.raw);
      return Boolean(sample);
    }
    if (state) writeRaw(state.raw);
    return Boolean(state);
  }

  // fromUser: only changes people make are written to the address, so simply
  // opening the page leaves it as it was.
  function update(fromUser) {
    clearTimeout(timer);
    const raw = readRaw();
    const v = B.validate(raw);
    $("days-field").hidden = raw.period !== "custom";
    for (const el of document.querySelectorAll(".js-each")) el.textContent = v.period.each;
    showErrors(v);
    syncSliders(v);
    $("print-inputs").textContent = B.inputsSummary(v);
    if (fromUser) setHash(B.toHash(raw));
    if (v.queue) render(v);
    else showProblem(v);
  }

  function showErrors(v) {
    for (const f of FIELDS) {
      const box = $(`${f}-error`);
      if (!box) continue;
      // A blank form isn't a mistake yet, so it gets a prompt instead of red text.
      const quiet = v.empty && (f === "waiting" || f === "finished");
      const message = quiet ? "" : v.errors[f] || "";
      box.textContent = message;
      box.hidden = !message;
      if (message) inputs[f].setAttribute("aria-invalid", "true");
      else inputs[f].removeAttribute("aria-invalid");
    }
  }

  function syncSliders(v) {
    const waiting = v.values.waiting;
    sliders.remove.max = String(waiting > 0 ? waiting : 0);
    sliders.remove.disabled = !(waiting > 0);
    for (const f of LEVERS) {
      const value = v.values[f];
      if (value !== null && document.activeElement !== sliders[f]) sliders[f].value = String(value);
      sliders[f].setAttribute("aria-valuetext", f === "remove" ? `${B.formatItems(value || 0)} items` : `${B.formatNumber(value || 0)} percent`);
    }
  }

  function showProblem(v) {
    current = null;
    $("queue-name").textContent = kicker(v.values.name);
    const field = v.empty ? "waiting" : MAIN.find((f) => v.errors[f]);
    const first = field ? v.errors[field] : "";
    $("headline").textContent = v.empty
      ? "Enter how many items are waiting and how many are finished to see the wait."
      : "Check the highlighted field to see the wait.";
    showGoTo($("headline-goto"), field);
    $("answer-body").hidden = true;
    $("projection").hidden = true;
    $("whatif-results").hidden = true;
    for (const f of LEVERS) $(`${f}-effect`).textContent = "";
    $("people").textContent = "";
    charts = [];
    announce(v.empty ? $("headline").textContent : first || "");
  }

  // ---------------------------------------------------------------------------
  // The answer

  function render(v) {
    const { queue, period: p, levers } = v;
    const cmp = B.compareLevers(queue, levers);
    const name = kicker(v.values.name);
    $("queue-name").textContent = name;
    $("headline").textContent = B.headline(queue, p);
    showGoTo($("headline-goto"), null);
    $("answer-body").hidden = false;
    $("formula").textContent = `${B.formula(queue, p)} It's an average, not a promise for any single item.`;
    renderStats(queue, p, cmp);
    renderProjection(p, cmp);
    renderWhatIf(v, cmp);
    current = { name, queue, p, cmp, levers };

    let spoken = B.headline(queue, p);
    if (cmp.changed) {
      spoken += ` With your changes, the wait would be ${B.waitWord(cmp.together.waitNow, p)} now and ${B.waitWord(cmp.together.waitLater, p)} after ${B.span(B.HORIZON, p)}.`;
    }
    announce(spoken);
  }

  function renderStats(queue, p, cmp) {
    const stats = $("stats");
    const note = $("trend-note");
    if (cmp.assumed) {
      stats.replaceChildren();
      stats.hidden = true;
      note.hidden = false;
      note.replaceChildren(`Add how many new items arrive ${p.each} to see whether the queue is growing or shrinking, when it would clear, and a chart of the next ${B.span(B.HORIZON, p)}. `, goTo("arrivals"));
      return;
    }
    note.hidden = true;
    stats.hidden = false;
    const direction = B.trend(queue).direction;
    // Arrows and words both carry the direction; colour only reinforces it.
    const tone = { growing: "bad", shrinking: "ok" }[direction] || "";
    const mark = { growing: "↑", shrinking: "↓", steady: "→" }[direction] || "";
    const later = B.laterPhrase(cmp.today, p);
    stats.replaceChildren(
      stat("Trend", B.trendPhrase(queue, p), B.trendDetail(queue, p), tone, mark),
      stat("Clears", B.clearPhrase(queue, p), B.clearDetail(queue), tone, ""),
      stat(later.label, later.value, later.detail, "", ""));
  }

  function stat(label, value, detail, tone, mark) {
    return h("li", { class: tone ? `stat stat--${tone}` : "stat" },
      h("span", { class: "stat__label" }, label),
      h("span", { class: "stat__value" }, mark ? h("span", { class: "stat__mark", "aria-hidden": "true" }, `${mark} `) : "", value),
      h("span", { class: "stat__detail" }, detail));
  }

  // ---------------------------------------------------------------------------
  // Projection charts

  function renderProjection(p, cmp) {
    const section = $("projection");
    // Without an arrival rate there's no trend to project.
    if (cmp.assumed) {
      section.hidden = true;
      charts = [];
      $("charts").replaceChildren();
      return;
    }
    section.hidden = false;
    const n = B.HORIZON;
    const changed = cmp.changed ? cmp.together : null;
    $("projection-title").textContent = `The next ${B.span(n, p)}`;
    $("projection-summary").textContent = B.projectionSummary(cmp.today, changed, p);

    const series = [{ ...SERIES.today, outlook: cmp.today }];
    if (changed) series.push({ ...SERIES.changed, outlook: changed });

    // A single line needs no legend: the chart title already says what it is.
    const legend = $("legend");
    legend.hidden = series.length < 2;
    legend.replaceChildren(...series.map((s) => h("li", null, lineKey(s.color), s.name)));

    const custom = p.id === "custom";
    const xLabels = cmp.today.points.map((pt) => (pt.period === 0 ? "Now" : custom ? B.formatNumber(pt.period * p.days) : String(pt.period)));
    const xTitle = custom ? "Days from now" : `${cap(p.many)} from now`;
    const tipTitles = cmp.today.points.map((pt) => (pt.period === 0 ? "Now" : `In ${B.span(pt.period, p)}`));
    // Custom periods plot the wait in days, which are easier to read than
    // "periods of 10 days".
    const waitScale = custom ? p.days : 1;

    charts = [
      lineChart({
        id: "chart-items",
        title: "Items waiting",
        xTitle,
        xLabels,
        tipTitles,
        wholeOnly: true,
        series: series.map((s) => ({ ...s, values: s.outlook.points.map((pt) => pt.waiting) })),
        tick: (value) => B.formatNumber(value, 0),
        end: (value) => B.formatItems(value),
        tip: (value) => `${B.formatItems(value)} waiting`,
      }),
      lineChart({
        id: "chart-wait",
        title: `Wait for a new item, in ${custom ? "days" : p.many}`,
        xTitle,
        xLabels,
        tipTitles,
        wholeOnly: false,
        series: series.map((s) => ({ ...s, values: s.outlook.points.map((pt) => pt.wait * waitScale) })),
        tick: (value) => B.formatNumber(value, 1),
        end: (value) => B.formatNumber(value, 1),
        tip: (value) => (value > 0 ? `${B.formatDuration((value / waitScale) * p.days)} wait` : "No wait"),
      }),
    ];
    $("charts").replaceChildren(...charts.map((c) => c.el));
    charts.forEach((c) => c.draw());

    $("projection-table").replaceChildren(projectionTable(cmp, p));
  }

  // The same rows as the CSV download and "Copy formatted".
  function projectionTable(cmp, p) {
    const t = B.projectionRows(cmp, p);
    const rows = t.rows.map(([label, ...cells]) => h("tr", null, h("th", { scope: "row" }, label),
      ...cells.map((text, i) => h("td", { class: i % 2 === 0 ? "num" : "nowrap" }, text))));
    return h("table", null,
      h("caption", null, t.caption),
      h("thead", null, h("tr", null, ...t.head.map((text, i) => h("th", { scope: "col", class: i % 2 === 1 ? "num" : null }, text)))),
      h("tbody", null, ...rows));
  }

  // A line chart drawn with SVG DOM methods. Returns { el, draw }; draw()
  // measures the container and redraws, so the chart fits any width without
  // shrinking its text.
  function lineChart({ id, title, xTitle, xLabels, tipTitles, series, wholeOnly, tick, end, tip: tipText }) {
    const titleId = `${id}-title`;
    const plot = h("div", { class: "chart__plot" });
    const el = h("figure", { class: "chart" }, h("figcaption", { class: "chart__title", id: titleId }, title), plot);
    const count = xLabels.length;

    function draw() {
      const width = Math.max(220, Math.floor(plot.clientWidth));
      const height = 230;
      const max = Math.max(0, ...series.flatMap((s) => s.values));
      const ticks = B.niceTicks(max, 4, wholeOnly);
      const top = ticks[ticks.length - 1];
      const tickText = ticks.map(tick);
      const ends = series.map((s) => end(s.values[count - 1]));
      // Roughly 7px per character at 12px: enough room without measuring text.
      const padL = 12 + longest(tickText) * 7;
      const padR = 16 + longest(ends) * 7;
      const padT = 12;
      const padB = 48;
      const plotW = width - padL - padR;
      const plotH = height - padT - padB;
      const x = (i) => padL + (i / (count - 1)) * plotW;
      const y = (value) => padT + (1 - value / top) * plotH;

      const svg = svgEl("svg", {
        width, height, viewBox: `0 0 ${width} ${height}`, class: "chart__svg", role: "img", tabindex: "0",
        "aria-labelledby": titleId, "aria-describedby": "projection-summary chart-help",
      });

      ticks.forEach((t, i) => {
        svg.append(svgEl("line", { class: i === 0 ? "chart__axis" : "chart__grid", x1: padL, x2: width - padR, y1: y(t), y2: y(t) }));
        svg.append(svgText(tickText[i], { class: "chart__tick", x: padL - 6, y: y(t) + 4, "text-anchor": "end" }));
      });

      // Thin the x labels when they'd crowd. 12 divides by all of these, so
      // the first and last labels always show.
      const step = plotW / (count - 1);
      const every = [1, 2, 3, 4, 6, 12].find((e) => step * e >= longest(xLabels) * 7 + 10) || count - 1;
      xLabels.forEach((label, i) => {
        if (i % every === 0) svg.append(svgText(label, { class: "chart__tick", x: x(i), y: padT + plotH + 18, "text-anchor": "middle" }));
      });
      svg.append(svgText(xTitle, { class: "chart__axis-title", x: padL + plotW / 2, y: height - 8, "text-anchor": "middle" }));

      let labelY = null;
      series.forEach((s, si) => {
        const d = s.values.map((value, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
        svg.append(svgEl("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
        const endY = y(s.values[count - 1]);
        svg.append(svgEl("circle", { cx: x(count - 1), cy: endY, r: 4, fill: s.color, stroke: "#FFFFFF", "stroke-width": 2 }));
        // End labels that would overlap are left off rather than nudged away
        // from their lines; the tooltip and the table still have the value.
        if (labelY === null || Math.abs(endY - labelY) >= 14) {
          svg.append(svgText(ends[si], { class: "chart__end", x: x(count - 1) + 9, y: endY + 4 }));
          if (labelY === null) labelY = endY;
        }
      });

      // Hover and keyboard layer: a crosshair that snaps to the nearest period.
      const cross = svgEl("line", { class: "chart__cross", x1: 0, x2: 0, y1: padT, y2: padT + plotH, visibility: "hidden" });
      const dots = series.map((s) => svgEl("circle", { r: 5, fill: s.color, stroke: "#FFFFFF", "stroke-width": 2, visibility: "hidden" }));
      const hit = svgEl("rect", { x: Math.max(0, padL - step / 2), y: 0, width: plotW + step, height: padT + plotH + 24, fill: "transparent", "pointer-events": "all" });
      svg.append(cross, ...dots, hit);

      const tip = h("div", { class: "chart__tip", "aria-hidden": "true" });
      tip.hidden = true;
      let active = null;

      const show = (i) => {
        active = Math.max(0, Math.min(count - 1, i));
        for (const [k, v] of [["x1", x(active)], ["x2", x(active)], ["visibility", "visible"]]) cross.setAttribute(k, v);
        dots.forEach((dot, si) => {
          dot.setAttribute("cx", x(active));
          dot.setAttribute("cy", y(series[si].values[active]));
          dot.setAttribute("visibility", "visible");
        });
        tip.replaceChildren(
          h("p", { class: "chart__tip-title" }, tipTitles[active]),
          ...series.map((s) => h("p", { class: "chart__tip-row" }, lineKey(s.color), h("strong", null, tipText(s.values[active])), series.length > 1 ? h("span", { class: "chart__tip-name" }, ` ${s.name}`) : "")));
        tip.hidden = false;
        // Keep the tooltip inside the chart: flip it to the left near the end.
        let left = x(active) + 12;
        if (left + tip.offsetWidth > width) left = x(active) - 12 - tip.offsetWidth;
        tip.style.left = `${Math.max(0, left)}px`;
        tip.style.top = `${padT}px`;
      };
      const hide = () => {
        active = null;
        cross.setAttribute("visibility", "hidden");
        dots.forEach((dot) => dot.setAttribute("visibility", "hidden"));
        tip.hidden = true;
      };

      svg.addEventListener("pointermove", (e) => {
        const box = svg.getBoundingClientRect();
        show(Math.round(((e.clientX - box.left - padL) / plotW) * (count - 1)));
      });
      svg.addEventListener("pointerleave", () => {
        if (document.activeElement !== svg) hide();
      });
      svg.addEventListener("focus", () => show(active === null ? count - 1 : active));
      svg.addEventListener("blur", hide);
      svg.addEventListener("keydown", (e) => {
        const moves = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
        const from = active === null ? count - 1 : active;
        if (e.key in moves) show(from + moves[e.key]);
        else if (e.key === "Home") show(0);
        else if (e.key === "End") show(count - 1);
        else if (e.key === "Escape") hide();
        else return;
        e.preventDefault();
      });

      plot.replaceChildren(svg, tip);
    }

    return { el, draw };
  }

  // ---------------------------------------------------------------------------
  // What-if

  function renderWhatIf(v, cmp) {
    const p = v.period;
    $("whatif-results").hidden = false;
    for (const f of LEVERS) $(`${f}-effect`).textContent = v.errors[f] ? "" : B.leverEffect(f, v.levers[f], cmp, p);

    const assumption = $("assumption");
    assumption.hidden = !cmp.assumed;
    if (cmp.assumed) assumption.replaceChildren(`You haven't said how many new items arrive, so these figures assume as many arrive as are finished: ${B.formatRate(v.queue.finished)} ${p.every}. `, goTo("arrivals"));
    else assumption.replaceChildren();

    const later = B.span(B.HORIZON, p);
    const wait = (periods) => cap(B.formatDuration(periods * p.days, { about: false }));
    const { today, together } = cmp;
    // The third value marks rows that shouldn't wrap: short durations and counts.
    const rows = [
      ["Wait for a new item now", wait(today.waitNow), wait(together.waitNow), true],
      [`Wait for a new item in ${later}`, wait(today.waitLater), wait(together.waitLater), true],
      [`Items waiting in ${later}`, B.formatItems(today.waitingLater), B.formatItems(together.waitingLater), true],
      ["The queue is", B.trendPhrase(today.queue, p), B.trendPhrase(together.queue, p), false],
      ["It clears", B.clearPhrase(today.queue, p), B.clearPhrase(together.queue, p), false],
    ];
    $("compare").replaceChildren(
      h("caption", null, "Today's rates compared with your changes. Waits are averages."),
      h("thead", null, h("tr", null, h("td"), h("th", { scope: "col" }, "Today's rates"), h("th", { scope: "col" }, "With your changes"))),
      h("tbody", null, ...rows.map(([label, a, b, short]) => h("tr", null,
        h("th", { scope: "row" }, label),
        h("td", short ? { class: "nowrap" } : null, a),
        h("td", { class: [short ? "nowrap" : "", cmp.changed ? "changed" : ""].join(" ").trim() || null }, b)))));

    const wrap = $("levers-wrap");
    wrap.hidden = !cmp.changed;
    if (cmp.changed) {
      $("levers-table").replaceChildren(
        h("caption", null, "Each change on its own"),
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "Change"), h("th", { scope: "col" }, "Wait now"), h("th", { scope: "col" }, `Wait in ${later}`))),
        h("tbody", null, ...cmp.single.map((s) => {
          const best = s.id === cmp.best;
          return h("tr", best ? { class: "best-row" } : null,
            h("th", { scope: "row" }, B.leverLabel(s.id, s.amount, p), best ? h("span", { class: "badge" }, "Helps most") : ""),
            h("td", { class: "nowrap" }, wait(s.waitNow)),
            h("td", { class: "nowrap" }, wait(s.waitLater)));
        })));
    }
    $("best").textContent = B.bestSentence(cmp, p);
    $("people").textContent = B.peopleSentence(v.queue, p, v.levers.finishMore > 0 ? v.levers.finishMore : 20);
  }

  // ---------------------------------------------------------------------------
  // Small helpers

  function setHash(url) {
    // Some browsers refuse history changes for pages opened from disk. The
    // calculator still works; links just won't carry the numbers.
    try {
      history.replaceState(null, "", url);
    } catch (err) {
      /* ignore */
    }
  }

  function announce(text) {
    clearTimeout(liveTimer);
    // Wait until typing or dragging pauses, so screen readers hear the final
    // answer rather than every step on the way.
    liveTimer = setTimeout(() => {
      $("live").textContent = text;
    }, 800);
  }

  // ms: how long the message stays. Messages that mention Undo stay longer.
  function say(text, ms) {
    if (holdStatus) return;
    clearTimeout(statusTimer);
    $("toolbar-status").textContent = text;
    statusTimer = setTimeout(() => {
      $("toolbar-status").textContent = "";
    }, ms || (/Undo/.test(text) ? 10000 : 5000));
  }

  // Why there's nothing to copy yet. A blank form isn't highlighted, so it
  // gets its own message.
  function notReady() {
    return B.validate(readRaw()).empty ? "Enter the items waiting and the items finished first." : "Fix the highlighted fields first.";
  }

  // A "Go to" button for a field, used inside messages about that field.
  function goTo(field) {
    return h("button", { type: "button", class: "goto", "data-goto": field }, `Go to ${FIELD_NAMES[field]}`);
  }

  function showGoTo(button, field) {
    button.hidden = !field;
    if (!field) return;
    button.dataset.goto = field;
    button.textContent = `Go to ${FIELD_NAMES[field]}`;
  }

  function copyText(text, message, btn) {
    const done = () => {
      if (btn) flash(btn);
      say(message);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  // Puts HTML and plain text on the clipboard, so Word, Outlook, Confluence,
  // Jira and Teams paste a formatted table and Excel pastes into columns.
  function copyFormatted(btn, html, text) {
    const plain = () => copyText(text, "Copied as plain text; your browser can't copy formatting.", btn);
    if (!(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write)) return plain();
    const item = new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) });
    navigator.clipboard.write([item]).then(() => {
      flash(btn);
      say("Copied with formatting. Paste it into Word, Outlook, Confluence, Jira or Teams.");
    }, plain);
  }

  // The button says "Copied" for 2 seconds.
  function flash(btn) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = "Copied";
    clearTimeout(Number(btn.dataset.timer));
    btn.dataset.timer = String(setTimeout(() => (btn.textContent = btn.dataset.label), 2000));
  }

  function hashOf(url) {
    const i = String(url || "").indexOf("#");
    return i === -1 ? "" : String(url).slice(i);
  }

  function slug(text) {
    return String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  function fallbackCopy(text, done) {
    const area = h("textarea", { class: "visually-hidden" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    done();
  }

  function kicker(name) {
    return name ? cap(name) : "Your queue";
  }

  function cap(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function longest(list) {
    return Math.max(0, ...list.map((s) => String(s).length));
  }

  function lineKey(color) {
    const key = h("span", { class: "line-key", "aria-hidden": "true" });
    key.style.backgroundColor = color;
    return key;
  }

  // Builds an element. Children may be strings (added as text) or nodes.
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, val] of Object.entries(attrs)) if (val !== null && val !== undefined) el.setAttribute(k, val);
    for (const c of children) {
      if (c === null || c === undefined || c === "") continue;
      el.append(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, String(val));
    return el;
  }

  function svgText(text, attrs) {
    const el = svgEl("text", attrs);
    el.textContent = text;
    return el;
  }

  // ---------------------------------------------------------------------------
  // Start. This runs last, so everything above is defined first.
  // A link can carry the numbers (#q=30&done=10&per=week&in=12) or name a
  // sample (#sample=sign-off), and wins over saved work. Without one, saved
  // work comes back, and a first visit opens with the example.
  // The note starts visible in the page, so showing it doesn't push the tool
  // down after the first paint. Hide it first; the lines below show it again
  // when there is something to say. Nothing is painted in between.
  // A sample, the example and someone else's link aren't saved until they're
  // changed; then the numbers saved before are kept (see adoptSample).
  //
  // A share link (#share=) from the project bar comes first: it opens as a
  // shared copy, shown like a sample.
  hideNote();
  const bar = W ? W.register(TOOL, {
    items: () => B.commentItems(readRaw()).map(({ id, label }) => ({ id, label })),
    focusItem(id) {
      const it = B.commentItems(readRaw()).find((x) => x.id === id);
      const el = it && (inputs[it.field] || $(it.field));
      if (!el) return;
      el.scrollIntoView({ block: "center" });
      el.focus({ preventScroll: true });
    },
    isSample: () => showingSample,
    flush() {
      if (saveTimer !== null) saveNow();
    },
  }) : null;
  if (W && W.hasShare()) openSharedLink();
  else begin();

  async function openSharedLink() {
    let shared = null;
    try {
      shared = await W.receiveShare(TOOL);
    } catch (err) {
      shared = null;
    }
    const raw = shared ? B.workFrom(shared.data) : null;
    if (!raw) {
      begin();
      if (shared) say("That link doesn't hold numbers this calculator can read, so your own work is showing.", 10000);
      return;
    }
    writeRaw(raw);
    update(false);
    showSample("shared");
    refreshBar();
  }

  function begin() {
    const start = B.startState(location.hash, storage, B.SAMPLES, { blankWhenDamaged: true });
    writeRaw(start.raw);
    update(false);
    if (start.source === "example" || start.source === "sample") showSample("example");
    else if (start.source === "link" && !isSaved(start.raw)) showSample("link");
    else showNote(start.note);
    refreshBar();
  }
})();
