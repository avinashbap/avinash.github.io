/*
 * The page: holds the work being edited, draws the scenario list, the vague
 * words and the export. Everything on screen is built with DOM methods and
 * textContent, never innerHTML, because what people type is untrusted text.
 *
 * Scenario inputs are rebuilt only after structural changes (generate, add,
 * move, delete), so typing never loses focus. Every change is saved in this
 * browser's own storage shortly after it's made (src/storage.js). A first
 * visit opens a sample as a worked example, which isn't saved until changed.
 */
(function () {
  "use strict";

  const C = window.AcGen;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "online-order";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };
  const FORMATS = {
    md: { ext: "md", type: "text/markdown", make: C.toMarkdown },
    feature: { ext: "feature", type: "text/plain", make: C.toGherkin },
    csv: { ext: "csv", type: "text/csv", make: C.toCSV },
  };

  let work = C.blankWork();
  let generatedJson = "[]";   // the scenarios as last generated, to warn before replacing edits
  let saveTimer = null;
  let statusTimer = null;
  const storage = C.openStorage(window);
  const undoStack = [];

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of C.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = C.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    const had = hasWork();
    if (had) pushUndo();
    load(C.sampleWork(s));
    hideNote();
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back your work." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    const had = hasWork();
    if (had) pushUndo();
    load(C.blankWork());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(`Started over.${had ? " Undo brings back your old work." : ""}`);
    $("as-a").focus();
  }

  $("undo").addEventListener("click", () => {
    const json = undoStack.pop();
    if (!json) return;
    load(JSON.parse(json));
    $("undo").disabled = undoStack.length === 0;
    changed();
    say("Undone.");
  });

  // ---------------------------------------------------------------------------
  // Story and rules

  const storyFields = [["as-a", "asA"], ["i-want", "iWant"], ["so-that", "soThat"]];
  for (const [id, key] of storyFields) {
    $(id).addEventListener("input", (e) => {
      work.story[key] = e.target.value;
      afterTyping();
    });
  }
  $("rules").addEventListener("input", (e) => {
    work.rules = e.target.value;
    afterTyping();
  });

  $("generate").addEventListener("click", () => {
    const edited = work.scenarios.length > 0 && JSON.stringify(work.scenarios) !== generatedJson;
    if (edited && !window.confirm("Generating again replaces the scenarios below, including your edits. Undo can bring them back. Go ahead?")) return;
    if (work.scenarios.length) pushUndo();
    const fresh = C.normalize({ scenarios: C.generate(work.story, work.rules) }).scenarios;
    work.scenarios = fresh;
    generatedJson = JSON.stringify(fresh);
    renderScenarios();
    refresh();
    changed();
    say(`Generated ${count(fresh.length, "scenario")}. Read them through and fix the wording.`, "ok");
  });

  // ---------------------------------------------------------------------------
  // Scenarios

  $("add-scenario").addEventListener("click", () => {
    pushUndo();
    work.scenarios.push({ title: "", kind: "rule", steps: "Given \nWhen \nThen " });
    renderScenarios();
    refresh();
    changed();
    $(`sc-title-${work.scenarios.length - 1}`).focus();
  });

  function renderScenarios() {
    const list = $("scenarios");
    list.replaceChildren();
    const n = work.scenarios.length;
    work.scenarios.forEach((s, i) => {
      const num = `AC-${i + 1}`;
      const title = h("input", { type: "text", id: `sc-title-${i}`, autocomplete: "off", placeholder: "What this scenario checks" });
      title.value = s.title;
      title.addEventListener("input", () => {
        work.scenarios[i].title = title.value;
        afterTyping();
      });
      const steps = h("textarea", { id: `sc-steps-${i}`, class: "steps", spellcheck: "true", rows: String(Math.max(4, s.steps.split("\n").length + 1)), "aria-describedby": `sc-check-${i}` });
      steps.value = s.steps;
      steps.addEventListener("input", () => {
        work.scenarios[i].steps = steps.value;
        afterTyping();
      });
      const kind = h("span", { class: `kind kind--${s.kind}` }, C.KIND_LABEL[s.kind]);
      const actions = h("div", { class: "row-actions" },
        button("Move up", { "aria-label": `Move up ${num}`, "data-act": "up", "data-i": i }, i === 0),
        button("Move down", { "aria-label": `Move down ${num}`, "data-act": "down", "data-i": i }, i === n - 1),
        button("Delete", { "aria-label": `Delete ${num}`, "data-act": "delete", "data-i": i }));
      list.append(h("li", { class: "scenario" },
        h("div", { class: "scenario__head" },
          h("label", { for: `sc-title-${i}`, class: "scenario__num" }, `${num}`), kind, actions),
        title,
        h("label", { for: `sc-steps-${i}`, class: "visually-hidden" }, `Steps for ${num}`),
        steps,
        h("ul", { id: `sc-check-${i}`, class: "step-problems", "aria-live": "polite" })));
    });
    $("scenarios-empty").hidden = n > 0;
  }

  $("scenarios").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const i = Number(b.dataset.i);
    const act = b.dataset.act;
    pushUndo();
    if (act === "delete") work.scenarios.splice(i, 1);
    else {
      const j = act === "up" ? i - 1 : i + 1;
      [work.scenarios[i], work.scenarios[j]] = [work.scenarios[j], work.scenarios[i]];
    }
    renderScenarios();
    refresh();
    changed();
    if (act === "delete") {
      say(`Deleted AC-${i + 1}. Undo brings it back.`);
      const next = $(`sc-title-${Math.min(i, work.scenarios.length - 1)}`);
      (next || $("add-scenario")).focus();
    } else {
      const j = act === "up" ? i - 1 : i + 1;
      const same = $("scenarios").querySelector(`button[data-act="${act}"][data-i="${j}"]`);
      (same && !same.disabled ? same : $(`sc-title-${j}`)).focus();
    }
  });

  // ---------------------------------------------------------------------------
  // Everything that depends on the text

  function refresh() {
    // Step problems for each scenario
    work.scenarios.forEach((s, i) => {
      const ul = $(`sc-check-${i}`);
      if (!ul) return;
      ul.replaceChildren(...C.checkSteps(s.steps).map((p) => h("li", null, p)));
    });
    const n = work.scenarios.length;
    $("scenario-count").textContent = n ? count(n, "scenario") : "";

    // Vague words
    const report = C.vagueReport(work);
    const box = $("vague");
    if (!report.length) {
      box.replaceChildren(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " No vague words found."));
    } else {
      box.replaceChildren(h("ul", { class: "issues" }, ...report.map((v) =>
        h("li", { class: "issue issue--warning" },
          h("p", { class: "issue__title" }, `“${v.word}” in ${v.where}`),
          h("p", { class: "issue__text" }, v.suggestion)))));
    }

    $("generate-note").textContent = C.parseRules(work.rules).length ? `${count(C.parseRules(work.rules).length, "rule")} found.` : "";
    updateExport();
  }

  let refreshTimer = null;
  function afterTyping() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, 150);
    changed();
  }

  // ---------------------------------------------------------------------------
  // Export

  $("format").addEventListener("change", updateExport);

  function updateExport() {
    $("export").value = work.scenarios.length ? FORMATS[$("format").value].make(work) : "";
  }

  $("copy").addEventListener("click", () => {
    const text = $("export").value;
    if (!text) return say("Nothing to copy yet. Generate some scenarios first.", "warn");
    copyText(text, () => say("Copied.", "ok"));
  });

  $("download").addEventListener("click", () => {
    const text = $("export").value;
    if (!text) return say("Nothing to download yet. Generate some scenarios first.", "warn");
    const f = FORMATS[$("format").value];
    const name = `${slug(C.featureName(work.story)) || "acceptance-criteria"}.${f.ext}`;
    const url = URL.createObjectURL(new Blob([text], { type: `${f.type};charset=utf-8` }));
    const a = h("a", { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`Downloaded ${name}.`, "ok");
  });

  // ---------------------------------------------------------------------------
  // Loading and saving

  function load(w) {
    work = C.normalize(w);
    generatedJson = JSON.stringify(work.scenarios);
    for (const [id, key] of storyFields) $(id).value = work.story[key];
    $("rules").value = work.rules;
    renderScenarios();
    refresh();
  }

  function changed() {
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    C.saveWork(storage, work);
  }

  window.addEventListener("pagehide", () => {
    if (saveTimer !== null) saveNow();
  });

  function hasWork() {
    return !C.isBlankWork(work);
  }

  function pushUndo() {
    undoStack.push(JSON.stringify(work));
    if (undoStack.length > 50) undoStack.shift();
    $("undo").disabled = false;
  }

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note").hidden = false;
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function say(message, tone) {
    const status = $("status");
    status.className = `status${tone === "warn" ? " status--warn" : tone === "ok" ? " status--ok" : ""}`;
    status.textContent = message;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status.textContent = ""), tone === "warn" ? 15000 : 8000);
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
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

  function slug(s) {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  function button(text, attrs, disabled) {
    const b = h("button", { type: "button", ...attrs }, text);
    b.disabled = Boolean(disabled);
    return b;
  }

  // Builds an element. Children may be strings (added as text) or nodes.
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, val] of Object.entries(attrs)) if (val !== null && val !== undefined) el.setAttribute(k, val);
    for (const c of children) {
      if (c === null || c === undefined || c === "" || c === false) continue;
      el.append(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }

  // ---------------------------------------------------------------------------
  // Start. The note starts visible in the page so showing it doesn't push the
  // tool down after the first paint. Hide it first; the lines below show it
  // again when there is something to say.
  hideNote();
  const start = C.startingPoint(location.hash, storage, C.SAMPLES, DEFAULT_SAMPLE);
  load(start.work);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
