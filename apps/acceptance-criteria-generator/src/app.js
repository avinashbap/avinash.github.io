/*
 * The page: holds the work being edited, draws the scenario list, the vague
 * words and the export. Everything on screen is built with DOM methods and
 * textContent, never innerHTML, because what people type is untrusted text.
 *
 * Scenario inputs are rebuilt only after structural changes (generate, add,
 * move, delete), so typing never loses focus. Every change is saved in this
 * browser's own storage shortly after it's made (src/storage.js). A first
 * visit opens a sample as a worked example, which isn't saved until changed.
 *
 * A sample never takes the place of saved work by itself. While one is
 * showing, the note offers "Back to my work". The first change to it copies
 * the saved work to a backup key and puts it on the Undo list, then saves.
 *
 * Projects (../shared/workspace.js): the work is saved in this page's
 * project, the project bar is shown, comments can be about a rule or a
 * scenario, and a share link opens as a copy that behaves like a sample
 * until it's changed. A story's ID (S-1 from Notes to Stories, or an issue
 * key from Story Checker) is kept in Story ID and sent back with the story.
 */
(function () {
  "use strict";

  const C = window.AcGen;
  // Shared with the other tools (../shared/). A copy of this folder on its
  // own works without it: there's just no Next step box.
  const H = window.AvinashHandoff || null;
  const W = window.AvinashWorkspace || null;
  const TOOL = "acceptance-criteria-generator";
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "online-order";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    unreadable: "The work saved here couldn't be read, so Acceptance Criteria Generator starts empty. It may be damaged, or from a newer version of this page.",
  };
  const ADOPTED = "This example is now your work. Your earlier work is kept: Undo brings it back.";
  const ADOPTED_SHARED = "This shared copy is now your work. Your earlier work is kept: Undo brings it back.";
  const FORMATS = {
    md: { ext: "md", type: "text/markdown", make: C.toMarkdown },
    feature: { ext: "feature", type: "text/plain", make: C.toGherkin },
    // Excel reads a CSV as UTF-8 only when it starts with a byte order mark.
    csv: { ext: "csv", type: "text/csv", make: C.toCSV, bom: "\uFEFF" },
    backlog: { ext: "csv", type: "text/csv", make: (w) => C.toBacklogCSV(w, w.backlog), bom: "\uFEFF" },
  };
  const FIELD_LABEL = { asA: "As a", iWant: "I want", soThat: "So that" };

  let work = C.blankWork();
  let generatedJson = "[]";   // the scenarios as last generated, to warn before replacing edits
  let saveTimer = null;
  let statusTimer = null;
  let sampleShowing = false;  // true while an unchanged sample is on screen, not saved
  let sharedShowing = false;  // that sample is a shared copy from a link
  let editStart = null;       // the work when focus entered a field, for undoing typed edits
  const storage = C.openStorage(window);
  const undoStack = [];       // { label, json, sample, shared }
  const copyTimers = new Map();
  // The project bar: null when there's no workspace or storage is blocked.
  const bar = W ? W.register(TOOL, { items: () => C.commentItems(work), focusItem, isSample: () => sampleShowing, flush: flushSave }) : null;

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of C.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));
  if (!C.hasBacklog) $("format").querySelector('option[value="backlog"]').remove();
  $("next-step").hidden = !H;

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // work saved in this browser stays as it was until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = C.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    const had = hasWork();
    flushSave();
    if (had) pushUndo(`loading the ${s.label.toLowerCase()} sample`);
    load(C.sampleWork(s));
    showSample(false);
    history.replaceState(null, "", `#sample=${s.id}`);
    const kept = C.savedWork(storage) ? " Your own work is still saved: Back to my work brings it back." : had ? " Undo brings back what you had." : "";
    say(`Loaded the sample “${s.label}”. It's made up.${kept}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to the empty work, saved at once, so a reload shows it and not the
  // example. Undo brings back what was there, and when an example was
  // showing, Undo brings back the work saved before it.
  function startOver() {
    const had = hasWork();
    let kept = false;
    if (sampleShowing) {
      sampleShowing = false;
      const earlier = C.keepBackup(storage);
      if (earlier) {
        pushUndo("starting over", JSON.stringify(earlier), false);
        kept = true;
      } else if (had) pushUndo("starting over", JSON.stringify(work), true);
    } else if (had) pushUndo("starting over");
    sharedShowing = false;
    load(C.blankWork());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(`Started over.${kept ? " Your earlier work is kept: Undo brings it back." : had ? " Undo brings back your old work." : ""}`);
    $("as-a").focus();
  }

  // Leaves the example and opens the work saved in this browser.
  $("state-note-back").addEventListener("click", () => {
    const saved = C.savedWork(storage);
    if (!saved) return;
    sampleShowing = false;
    sharedShowing = false;
    load(saved);
    hideNote();
    history.replaceState(null, "", location.pathname + location.search);
    say("Back to your work.", "ok");
    $("as-a").focus();
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    if (!last) return;
    flushSave();
    load(JSON.parse(last.json));
    $("undo").disabled = undoStack.length === 0;
    if (last.sample) {
      // It was an example that hadn't been changed, so it still isn't saved.
      showSample(last.shared);
      say(`Undid ${last.label}. This is the ${last.shared ? "shared copy" : "example"} again, and it isn't saved.`);
    } else {
      sampleShowing = false;
      changed();
      say(`Undid ${last.label}.`);
    }
  });

  // Typing shouldn't add an undo step per key. The work as it was when a
  // field got focus becomes one step when the field's change is committed.
  // Ctrl+Z inside a field is left to the browser.
  const main = document.querySelector("main");
  main.addEventListener("focusin", (e) => {
    if (isWorkField(e.target)) editStart = JSON.stringify(work);
  });
  main.addEventListener("change", (e) => {
    if (!isWorkField(e.target) || editStart === null) return;
    const now = JSON.stringify(work);
    if (now !== editStart) pushUndo("your last edit", editStart, false);
    editStart = now;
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
  $("story-id").addEventListener("input", (e) => {
    work.id = e.target.value;
    afterTyping();
  });

  // A whole "As a …, I want …, so that …" story pasted into one of the three
  // fields is split across all three. Lines after it go into the rules.
  for (const [id] of storyFields) {
    $(id).addEventListener("paste", (e) => {
      const story = C.parseStoryText(e.clipboardData ? e.clipboardData.getData("text") : "");
      if (!story) return;
      e.preventDefault();
      pushUndo("pasting the story");
      work.story = { asA: story.asA, iWant: story.iWant, soThat: story.soThat };
      if (story.rest) work.rules = work.rules.trim() ? `${work.rules.replace(/\s+$/, "")}\n${story.rest}` : story.rest;
      // "S-1: As a …": the key goes into Story ID, unless there's one already.
      if (story.id && !work.id.trim()) work.id = story.id;
      $("story-id").value = work.id;
      for (const [fid, key] of storyFields) $(fid).value = work.story[key];
      $("rules").value = work.rules;
      refresh();
      changed();
      editStart = JSON.stringify(work);
      say(`Filled in As a, I want and So that from the pasted story.${story.rest ? " The lines after it went into the rules." : ""} Undo puts things back as they were.`, "ok");
    });
  }

  $("generate").addEventListener("click", () => {
    const edited = work.scenarios.length > 0 && JSON.stringify(work.scenarios) !== generatedJson;
    if (edited && !window.confirm("Generating again replaces the scenarios below, including your edits. Undo can bring them back. Go ahead?")) return;
    const replaced = work.scenarios.length > 0;
    if (replaced) pushUndo("generating the scenarios again");
    const fresh = C.normalize({ scenarios: C.generate(work.story, work.rules) }).scenarios;
    work.scenarios = fresh;
    generatedJson = JSON.stringify(fresh);
    renderScenarios();
    refresh();
    changed();
    say(`Generated ${count(fresh.length, "scenario")}. Read them through and fix the wording.${replaced ? " Undo brings back the ones you had." : ""}`, "ok");
  });

  // ---------------------------------------------------------------------------
  // Scenarios

  $("add-scenario").addEventListener("click", () => {
    pushUndo("adding a scenario");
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
    pushUndo(act === "delete" ? `deleting AC-${i + 1}` : `moving AC-${i + 1}`);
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
    // Step problems for each scenario. A line that doesn't start with a
    // keyword gets a button that selects it.
    work.scenarios.forEach((s, i) => {
      const ul = $(`sc-check-${i}`);
      if (!ul) return;
      ul.replaceChildren(...C.checkSteps(s.steps).map((p) => {
        const li = h("li", null, p);
        if (/^Start every line/.test(p)) {
          const go = h("button", { type: "button", class: "link" }, `Go to the line in AC-${i + 1}`);
          go.addEventListener("click", () => select($(`sc-steps-${i}`), C.badStepRange($(`sc-steps-${i}`).value)));
          li.append(" ", go);
        }
        return li;
      }));
    });
    const n = work.scenarios.length;
    $("scenario-count").textContent = n ? count(n, "scenario") : "";

    // Vague words
    const report = C.vagueReport(work);
    const box = $("vague");
    if (!report.length) {
      box.replaceChildren(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " No vague words found."));
    } else {
      box.replaceChildren(h("ul", { class: "issues" }, ...report.map((v) => {
        const go = h("button", { type: "button", class: "link" }, goLabel(v.target));
        go.addEventListener("click", () => goTo(v));
        return h("li", { class: "issue issue--warning" },
          h("p", { class: "issue__title" }, `“${v.word}” in ${v.where}`),
          h("p", { class: "issue__text" }, v.suggestion),
          h("p", { class: "issue__actions" }, go));
      })));
    }

    $("generate-note").textContent = C.parseRules(work.rules).length ? `${count(C.parseRules(work.rules).length, "rule")} found.` : "";
    updateExport();
  }

  function goLabel(t) {
    if (t.story) return `Go to ${FIELD_LABEL[t.story]}`;
    if (t.rule !== undefined) return `Go to rule ${t.rule + 1}`;
    return `Go to AC-${t.scenario + 1}`;
  }

  // Focuses the field a vague word is in and selects the word.
  function goTo(v) {
    const t = v.target;
    if (t.story) {
      const el = $(storyFields.find(([, key]) => key === t.story)[0]);
      select(el, C.wordRange(el.value, v.word));
    } else if (t.rule !== undefined) {
      const el = $("rules");
      const line = C.ruleLineRanges(el.value)[t.rule];
      select(el, line && (C.wordRange(el.value, v.word, line.start, line.end) || line));
    } else {
      const el = $(`sc-${t.part}-${t.scenario}`);
      if (el) select(el, C.wordRange(el.value, v.word));
    }
  }

  // A comment's Go to: the rule's line, or the scenario's title.
  function focusItem(itemId) {
    const t = C.itemTarget(work, itemId);
    if (!t) return;
    if (t.rule !== undefined) {
      const el = $("rules");
      el.scrollIntoView({ block: "center" });
      select(el, C.ruleLineRanges(el.value)[t.rule]);
    } else {
      const el = $(`sc-title-${t.scenario}`);
      if (!el) return;
      el.scrollIntoView({ block: "center" });
      el.focus({ preventScroll: true });
    }
  }

  function select(el, range) {
    el.focus();
    if (range) el.setSelectionRange(range.start, range.end);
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
    $("backlog-for").hidden = $("format").value !== "backlog";
    renderNext();
  }

  // The backlog CSV's target is remembered with the work. On an example
  // it's only saved once the example becomes your work.
  $("backlog-target").addEventListener("change", () => {
    work.backlog = $("backlog-target").value;
    updateExport();
    if (!sampleShowing) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveNow, SAVE_DELAY);
    }
  });

  // Next step: the story and its scenarios go to Story Checker. It needs at
  // least the I want part.
  function renderNext() {
    const ready = Boolean(C.storySentence(work.story));
    $("send-story-checker").disabled = !ready;
    $("next-step-hint").textContent = ready
      ? `Sends the story with ${count(work.scenarios.length, "scenario")}. Story Checker adds it after the stories it already has.`
      : "There's no story to send yet. Fill in I want first.";
  }

  $("send-story-checker").addEventListener("click", () => {
    const payload = C.storyCheckerPayload(work);
    if (!payload) return;
    flushSave();
    if (!H.send(payload)) say("Story Checker couldn't be opened from here: this browser is blocking the storage a hand-off needs. Copy the Markdown instead.", "warn");
  });

  $("copy").addEventListener("click", () => {
    const text = $("export").value;
    if (!text) return say("Nothing to copy yet. Generate some scenarios first.", "warn");
    copyText(text, () => {
      say("Copied.", "ok");
      showCopied($("copy"));
    });
  });

  // Headings, lists and bold Given/When/Then for Word, Outlook, Confluence,
  // Jira or Teams, with plain text alongside for places that can't take it.
  $("copy-formatted").addEventListener("click", () => {
    if (!work.scenarios.length) return say("Nothing to copy yet. Generate some scenarios first.", "warn");
    const btn = $("copy-formatted");
    const html = C.toHTML(work);
    const plain = C.toPlainText(work);
    const plainOnly = () => copyText(plain, () => {
      say("Copied as plain text; your browser can't copy formatting.", "warn");
      showCopied(btn);
    });
    if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) return plainOnly();
    let item;
    try {
      item = new window.ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([plain], { type: "text/plain" }) });
    } catch (e) {
      return plainOnly();
    }
    navigator.clipboard.write([item]).then(() => {
      say("Copied with formatting. Paste it into Word, Outlook, Confluence, Jira or Teams.", "ok");
      showCopied(btn);
    }, plainOnly);
  });

  // The button itself says "Copied" for 2 seconds.
  function showCopied(btn) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = "Copied";
    clearTimeout(copyTimers.get(btn));
    copyTimers.set(btn, setTimeout(() => (btn.textContent = btn.dataset.label), 2000));
  }

  $("download").addEventListener("click", () => {
    const text = $("export").value;
    if (!text) return say("Nothing to download yet. Generate some scenarios first.", "warn");
    const f = FORMATS[$("format").value];
    const base = slug(C.featureName(work.story)) || "acceptance-criteria";
    const name = `${$("format").value === "backlog" ? `${base}-${work.backlog}` : base}.${f.ext}`;
    const url = URL.createObjectURL(new Blob([(f.bom || "") + text], { type: `${f.type};charset=utf-8` }));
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
    $("story-id").value = work.id;
    for (const [id, key] of storyFields) $(id).value = work.story[key];
    $("rules").value = work.rules;
    $("backlog-target").value = work.backlog;
    renderScenarios();
    refresh();
  }

  // The work has been changed by the user: an example becomes their work,
  // the note goes, a sample link leaves the address (it would win over the
  // saved work on reload) and the work is saved shortly.
  function changed() {
    if (sampleShowing) adoptSample();
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  // The first change to an example. The work saved before it is copied to
  // the backup key and put on the Undo list before the example is saved.
  function adoptSample() {
    const wasShared = sharedShowing;
    sampleShowing = false;
    sharedShowing = false;
    const earlier = C.keepBackup(storage);
    if (!earlier) return;
    pushUndo(`making the ${wasShared ? "shared copy" : "example"} your work`, JSON.stringify(earlier), false);
    editStart = null;
    // After the message of whatever made the change, so this one is seen.
    setTimeout(() => say(wasShared ? ADOPTED_SHARED : ADOPTED), 0);
  }

  // Saved, and the project list told what's in it.
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (C.saveWork(storage, work) && W) W.saved(TOOL, C.summary(work));
  }

  // Saves a change that's still waiting, and nothing otherwise, so an
  // unchanged example is never saved.
  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  window.addEventListener("pagehide", () => {
    if (saveTimer !== null) saveNow();
  });

  function hasWork() {
    return !C.isBlankWork(work);
  }

  // Called just before a change, so Undo can go back to the work as it is
  // now. `sample` marks an unchanged example, which Undo shows again
  // without saving it.
  function pushUndo(label, json, sample) {
    const isSample = sample === undefined ? sampleShowing : sample;
    undoStack.push({ label, json: json || JSON.stringify(work), sample: isSample, shared: Boolean(isSample && sharedShowing) });
    if (undoStack.length > 50) undoStack.shift();
    $("undo").disabled = false;
  }

  // An unchanged sample, or a shared copy from a link, is on screen.
  function showSample(shared) {
    sampleShowing = true;
    sharedShowing = Boolean(shared);
    showNote(shared ? NOTE.shared : NOTE.example);
  }

  // "Back to my work" shows only over an example, when there is saved work.
  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = !(sampleShowing && C.savedWork(storage));
    $("state-note").hidden = false;
    if (bar) bar.refresh();
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  // Fields that edit the work. The sample picker and the export controls
  // change it in other ways, with their own undo steps.
  function isWorkField(el) {
    return el.matches("input, textarea") && !el.closest(".top-tools, .export-tools") && el.id !== "export";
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
  // What opens: a share link (#share=…), then a story sent from another tool
  // (#from=…), then a sample link, then saved work, then the example.
  start();

  async function start() {
    // A share link shows the shared work as a copy, like a sample: it's saved
    // only once it's changed. The project bar offers to save it as a new
    // project. A damaged link leaves the bar's message and opens as usual.
    if (W && W.hasShare()) {
      const shared = await W.receiveShare(TOOL);
      const sharedWork = shared ? C.sharedWork(shared.data) : null;
      if (sharedWork) {
        load(sharedWork);
        showSample(true);
        return;
      }
      if (shared) say("That link doesn't hold a story this page can open.", "warn");
    }
    // A story sent from another tool takes the place of the story here.
    // Saved work with anything in it is copied to the backup key first, and
    // Undo brings it back. It's read once, so a reload doesn't bring it in
    // again. Its ID, when it has one, goes into Story ID.
    // Damaged saved work is noted first: reading it removes it.
    const unreadable = C.isUnreadable(storage);
    const incoming = H ? H.receive("acceptance-criteria-generator") : null;
    const story = incoming && incoming.format === "story" ? incoming : null;
    const saved = story ? C.loadWork(storage) || C.blankWork() : null;
    const received = story ? C.workFromStory(story.text, saved.backlog, story.data) : null;
    if (received) {
      const from = H.TOOL_NAMES[incoming.from] || "another tool";
      const own = C.keepBackup(storage);
      pushUndo(`bringing in a story from ${from}`, JSON.stringify(own || saved), false);
      load(received.work);
      saveNow();
      const what = received.generated ? `and generated ${count(received.scenarios, "scenario")} from it` : `with ${count(received.scenarios, "scenario")}`;
      say(`Brought in a story from ${from} ${what}. ${own ? "Undo brings back what you had." : "Undo takes it out again."}`, "ok");
      if (unreadable) showNote(NOTE.unreadable);
    } else {
      let begin = C.startingPoint(location.hash, storage, C.SAMPLES, DEFAULT_SAMPLE);
      if (unreadable && begin.from === "example") begin = { from: "unreadable", work: C.blankWork(), sampleId: null };
      load(begin.work);
      if (begin.from === "example" || begin.from === "link") showSample(false);
      else if (begin.from === "saved") showNote(NOTE.saved);
      else if (begin.from === "unreadable") showNote(NOTE.unreadable);
    }
    if (bar) bar.refresh();
  }
})();
