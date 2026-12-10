/*
 * The page: holds the table being edited, draws the editor, reruns the checks
 * after every change and fills in the export. Everything on screen is built
 * with DOM methods and textContent, never innerHTML, because imported files
 * and pasted rows are untrusted text.
 *
 * Rendering is split so typing never loses focus: renderConditions and
 * renderRules rebuild their inputs only after structural changes (a row
 * added, moved or deleted), while refresh() redraws everything that depends
 * on the checks and leaves the inputs alone.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made (src/storage.js), so a refresh doesn't lose the table. A first visit
 * opens a sample as a worked example, which isn't saved until it's changed.
 *
 * The table belongs to the project chosen in the project bar
 * (../shared/workspace.js), which also shares it as a link and keeps
 * comments about each condition, the outcome and each rule. A shared copy
 * opened from a link shows like a sample: not saved until it's changed.
 */
(function () {
  "use strict";

  const T = window.DecisionTable;
  const W = window.AvinashWorkspace || null;
  const TOOL_ID = "decision-table-builder";
  const $ = (id) => document.getElementById(id);
  const CASES_SHOWN = 20;
  const GAP_ROWS_SHOWN = 5;
  const GO_TO_SHOWN = 8;       // "Go to rule" links under one check, at most
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "late-orders";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    damaged: "The decision table saved in this browser couldn't be read, so this starts with an empty table.",
  };
  const ADOPTED = {
    example: "This example is now your work. Your earlier work is kept: Undo brings it back.",
    shared: "This shared copy is now your work. Your earlier work is kept: Undo brings it back.",
  };
  const KEPT = "Your earlier work is kept: Undo brings it back.";
  const SHARE_UNREADABLE = "That shared link didn't hold a decision table that could be opened.";

  let table = T.blankTable();
  let analysis = T.analyze(table);
  let savedJson = "";          // the table as last loaded or exported, to warn before leaving
  let editStart = null;        // the table when focus entered a field, for undoing typed edits
  let gapRulesShown = [];      // the gap rows drawn in the rules table
  let preview = null;          // { json, result } while a simplify preview is open
  let refreshTimer = null;
  let statusTimer = null;
  let saveTimer = null;        // set while a change waits to be saved
  let saveFailed = false;      // true when the last save didn't work
  let sampleShowing = false;   // true while an unchanged sample is on screen; it's never saved
  let sampleKind = "example";  // what that sample is: "example", or "shared" for a shared copy
  let adoptNotice = "";        // ADOPTED, added to messages until the next undo step
  let projectBar = null;       // the project bar, when ../shared/workspace.js could show it
  const storage = T.openStorage(window);
  const undoStack = [];
  const copyTimers = new Map();

  // ---------------------------------------------------------------------------
  // Toolbar: samples, start over, import, undo

  for (const s of T.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // work saved in this browser stays as it was until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = T.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    const had = hasWork();
    flushSave();
    if (had) pushUndo(`loading the ${s.label.toLowerCase()} sample`, JSON.stringify(table));
    load(s.table);
    sampleShowing = true;
    sampleKind = "example";
    showExampleNote();
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back your table." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to the empty table, saved at once, so a reload shows the empty
  // table and not the example. Like every other change, Undo brings the old
  // table back while the tab is open.
  function startOver() {
    const had = hasWork();
    if (had) record("starting over");
    load(T.blankTable());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    // Started over from a sample: the first Undo brings back the work saved
    // before it, so say that rather than "the old one".
    const kept = Boolean(adoptNotice);
    if (kept) adoptNotice = KEPT;
    say(`Started over with a new table of two Yes/No conditions.${had && !kept ? " Undo brings back the old one." : ""}`);
    $("cond-name-0").focus();
    $("cond-name-0").select();
  }

  // While a sample is showing, the work saved in this browser is still
  // there, untouched. This puts it back on screen without saving anything.
  $("state-note-back").addEventListener("click", () => {
    const saved = T.loadWork(storage);
    if (!saved || T.isBlankWork(saved)) {
      $("state-note-back").hidden = true;
      return;
    }
    pushUndo("going back to your work", JSON.stringify(table));
    load(saved);
    sampleShowing = false;
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    refreshBar();
    $("rules-title").focus();
    say(`Back to your work. Undo shows the ${sampleKind === "shared" ? "shared copy" : "example"} again.`);
  });

  $("file").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) readFile(file);
  });

  $("paste-toggle").addEventListener("click", () => togglePaste($("paste-panel").hidden));
  $("paste-cancel").addEventListener("click", () => {
    togglePaste(false);
    $("paste-toggle").focus();
  });

  // Escape closes the paste panel and puts focus back on its button.
  $("paste-panel").addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    togglePaste(false);
    $("paste-toggle").focus();
  });
  $("paste-import").addEventListener("click", () => {
    if (!importText($("paste").value, null)) return;
    $("paste").value = "";
    togglePaste(false);
  });

  const pasteBox = $("paste");
  pasteBox.addEventListener("dragover", (e) => {
    e.preventDefault();
    pasteBox.classList.add("dragging");
  });
  pasteBox.addEventListener("dragleave", () => pasteBox.classList.remove("dragging"));
  pasteBox.addEventListener("drop", (e) => {
    e.preventDefault();
    pasteBox.classList.remove("dragging");
    if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]);
  });

  // A step taken while a sample was showing brings the sample back as a
  // sample: on screen, not saved. Any other step is saved again.
  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    if (!last) return;
    adoptNotice = "";
    flushSave();
    table = JSON.parse(last.json);
    sampleShowing = false;
    closePreview();
    renderAll();
    if (last.sample) {
      sampleShowing = true;
      sampleKind = last.kind || "example";
      showExampleNote();
    } else {
      changed();
    }
    refreshBar();
    say(`Undid ${last.label}.`);
  });

  // Typing shouldn't add an undo step per key. The table as it was when a
  // field got focus becomes one step when the field's change is committed.
  // Field handlers below run first, because they sit deeper in the page.
  const main = document.querySelector("main");
  main.addEventListener("focusin", (e) => {
    if (isTableField(e.target)) editStart = JSON.stringify(table);
  });
  main.addEventListener("change", (e) => {
    if (!isTableField(e.target) || editStart === null) return;
    const now = JSON.stringify(table);
    if (now !== editStart) pushUndo("your last edit", editStart);
    editStart = now;
  });

  // Every typed edit is saved. These run after the field handlers, so the
  // table already holds the edit.
  main.addEventListener("input", (e) => {
    if (isTableField(e.target)) changed();
  });
  main.addEventListener("change", (e) => {
    if (isTableField(e.target)) changed();
  });

  // The table is saved in this browser, so leaving only needs a warning when
  // saving failed and there are changes that weren't exported.
  window.addEventListener("pagehide", flushSave);
  window.addEventListener("beforeunload", (e) => {
    flushSave();
    if (saveFailed && table.rules.length && JSON.stringify(table) !== savedJson) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  // ---------------------------------------------------------------------------
  // Conditions and outcome

  // A loaded table opens with this section folded to one line, so the rules
  // and their checks are the first thing on screen.
  $("setup-toggle").addEventListener("click", () => setSetupOpen($("setup-body").hidden));

  $("name").addEventListener("input", (e) => {
    table.name = e.target.value;
    scheduleRefresh();
  });

  $("outcome").addEventListener("input", (e) => {
    table.outcome = e.target.value;
    renderRules();
    renderWording();
    scheduleRefresh();
  });

  $("use-handled-by").addEventListener("change", (e) => {
    table.useHandledBy = e.target.checked;
    renderRules();
    refresh();
  });

  for (const radio of document.querySelectorAll('input[name="policy"]')) {
    radio.addEventListener("change", () => {
      table.hitPolicy = radio.value;
      refresh();
      say(radio.value === "first"
        ? "First match wins. The checks now look for rules that earlier rules hide."
        : "Only one rule may match. The checks now treat overlapping rules as problems.");
    });
  }

  const conditionsBox = $("conditions");
  conditionsBox.addEventListener("input", (e) => {
    if (e.target.dataset.field !== "name") return;
    table.conditions[Number(e.target.dataset.cond)].name = e.target.value;
    renderRules();
    renderWording();
    scheduleRefresh();
  });
  conditionsBox.addEventListener("change", (e) => {
    const i = Number(e.target.dataset.cond);
    if (e.target.dataset.field === "values") commitValues(i, e.target);
    if (e.target.dataset.field === "name") {
      e.target.value = table.conditions[i].name = e.target.value.trim();
      renderRules();
      renderWording();
      refresh();
    }
  });
  conditionsBox.addEventListener("click", (e) => {
    const button = e.target.closest("button[data-cond-action]");
    if (button) conditionAction(button.dataset.condAction, Number(button.dataset.cond));
  });

  $("add-condition").addEventListener("click", () => {
    record("adding a condition");
    const n = table.conditions.length + 1;
    table.conditions.push({ name: `Condition ${n}`, values: ["Yes", "No"], phrase: "" });
    for (const rule of table.rules) rule.when.push(T.ANY);
    renderAll();
    $(`cond-name-${n - 1}`).focus();
    $(`cond-name-${n - 1}`).select();
    say(`Added condition ${n} with the values Yes and No.${table.rules.length ? " The rules say Any for it." : ""}`);
  });

  // Values are applied when the box loses focus or Enter is pressed, not on
  // every key, so half-typed values don't flash up as problems in the rules.
  function commitValues(i, input) {
    const typed = input.value;
    const cond = table.conditions[i];
    const after = T.parseValues(typed);
    const renames = T.renamedValues(cond.values, after);
    cond.values = after;
    for (const rule of table.rules) {
      if (renames.has(rule.when[i])) rule.when[i] = renames.get(rule.when[i]);
    }
    input.value = T.formatValues(after);
    renderRules();
    renderWording();
    refresh();

    const notes = [];
    if (/(^|[,;])\s*any\s*([,;]|$)/i.test(typed)) notes.push("“Any” is always available in the rules, so it isn't a value.");
    if (renames.size) notes.push(`Renamed ${[...renames].map(([a, b]) => `“${a}” to “${b}”`).join(" and ")} in the rules.`);
    const orphans = table.rules.filter((r) => r.when[i] !== T.ANY && !after.includes(r.when[i])).length;
    if (orphans) notes.push(`${count(orphans, "rule")} still ${orphans === 1 ? "uses a value" : "use values"} that ${orphans === 1 ? "is" : "are"}n't in the list. ${orphans === 1 ? "It's" : "They're"} marked “Unknown value”.`);
    if (notes.length) say(notes.join(" "), orphans ? "warn" : "");
  }

  function conditionAction(action, i) {
    const name = conditionName(i);
    if (action === "up" || action === "down") {
      const j = action === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= table.conditions.length) return;
      record(`moving ${name} ${action}`);
      swap(table.conditions, i, j);
      for (const rule of table.rules) swap(rule.when, i, j);
      renderAll();
      focusInRow(`cond-row-${j}`, `[data-cond-action="${action}"]`, `[data-cond-action="${action === "up" ? "down" : "up"}"]`);
      say(`Moved ${name} ${action}. It's now condition ${j + 1}.`);
    } else if (action === "remove") {
      record(`removing ${name}`);
      table.conditions.splice(i, 1);
      for (const rule of table.rules) rule.when.splice(i, 1);
      renderAll();
      const next = Math.min(i, table.conditions.length - 1);
      if (next >= 0) focusInRow(`cond-row-${next}`, '[data-cond-action="remove"]');
      else $("add-condition").focus();
      say(`Removed ${name}. Undo brings it back.`);
    }
  }

  // ---------------------------------------------------------------------------
  // Rules

  const rulesTable = $("rules");
  rulesTable.addEventListener("input", (e) => {
    const field = e.target.dataset.field;
    if (field !== "outcome" && field !== "notes") return;
    table.rules[Number(e.target.dataset.rule)][field] = e.target.value;
    scheduleRefresh();
  });
  rulesTable.addEventListener("change", (e) => {
    const t = e.target;
    const rule = table.rules[Number(t.dataset.rule)];
    if (!rule) return;
    if (t.dataset.field === "when") {
      rule.when[Number(t.dataset.cond)] = t.value;
      t.classList.toggle("is-any", t.value === T.ANY);
    } else if (t.dataset.field === "handledBy") {
      rule.handledBy = t.value;
    } else if (t.dataset.field === "outcome" || t.dataset.field === "notes") {
      t.value = rule[t.dataset.field] = t.value.trim();
    }
    refresh();
  });
  rulesTable.addEventListener("click", (e) => {
    const button = e.target.closest("button[data-action]");
    if (button) ruleAction(button.dataset.action, Number(button.dataset.index));
  });

  $("add-rule").addEventListener("click", () => {
    record("adding a rule");
    table.rules.push(T.newRule(table.conditions.map(() => T.ANY)));
    renderRules();
    refresh();
    focusInRow(`rule-${table.rules.length - 1}`, "select, input");
    say(`Added rule ${table.rules.length}. Choose its values and outcome.`);
  });

  $("generate").addEventListener("click", () => {
    if (table.rules.length) {
      say("Generate makes one row for every combination, so it only works on a table with no rules yet. To add rows for just the missing combinations, use “Add rules for the gaps” under Checks.", "warn");
      return;
    }
    if (!T.countCombinations(table.conditions)) {
      say("Give every condition at least one value first.", "warn");
      return;
    }
    const result = T.generateRules(table.conditions);
    record("generating all combinations");
    table.rules = result.rules;
    renderRules();
    refresh();
    if (result.capped) {
      say(`These conditions make ${fmt(result.total)} combinations. Only the first ${T.MAX_GENERATE} were added, because a longer table is hard to read and review. Use Any or fewer values to cover the rest: the checks list them as gaps.`, "warn");
    } else {
      say(`Added ${count(result.rules.length, "rule")}, one for each combination. Fill in the outcomes, then use Simplify to merge rows.`, "ok");
    }
  });

  function ruleAction(action, i) {
    const rules = table.rules;
    const n = i + 1;
    if (action === "add-gap") {
      addGapRules([gapRulesShown[i]], "adding a rule for a gap");
    } else if (action === "up" || action === "down") {
      const j = action === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= rules.length) return;
      record(`moving rule ${n} ${action}`);
      swap(rules, i, j);
      renderRules();
      refresh();
      focusInRow(`rule-${j}`, `[data-action="${action}"]`, `[data-action="${action === "up" ? "down" : "up"}"]`);
      say(`Moved rule ${n} ${action}. It's now rule ${j + 1}.`);
    } else if (action === "duplicate") {
      record(`duplicating rule ${n}`);
      rules.splice(i + 1, 0, JSON.parse(JSON.stringify(rules[i])));
      renderRules();
      refresh();
      focusInRow(`rule-${i + 1}`, "select, input");
      say(`Duplicated rule ${n} as a new rule ${n + 1} below it. Change what differs.`);
    } else if (action === "delete") {
      record(`deleting rule ${n}`);
      rules.splice(i, 1);
      renderRules();
      refresh();
      if (rules.length) focusInRow(`rule-${Math.min(i, rules.length - 1)}`, '[data-action="delete"]');
      else $("add-rule").focus();
      say(`Deleted rule ${n}. Undo brings it back.`);
    }
  }

  function addGapRules(newRules, label) {
    if (!newRules.length || !newRules[0]) return;
    const added = newRules.slice(0, T.MAX_GENERATE);
    record(label);
    const first = table.rules.length;
    table.rules.push(...added.map((r) => T.newRule(r.when)));
    renderRules();
    refresh();
    const outcome = $(`r${first}-outcome`);
    if (outcome) outcome.focus();
    const more = newRules.length - added.length;
    say(`Added ${count(added.length, "rule")} at the end of the table${more ? `, and left ${fmt(more)} more` : ""}. Fill in ${added.length === 1 ? "its" : "their"} outcome.`, "ok");
  }

  // ---------------------------------------------------------------------------
  // Simplify

  $("simplify").addEventListener("click", () => {
    const result = T.simplify(table);
    const box = $("simplify-preview");
    box.replaceChildren();
    preview = { json: JSON.stringify(table), result };
    if (!result.steps.length) {
      box.append(h("p", { class: "preview__none" }, "Nothing to merge. No two rules give the same result while differing in only one condition and covering all of its values."));
      box.hidden = false;
      say("Nothing to merge.");
      return;
    }
    const before = table.rules.length;
    const after = result.table.rules.length;
    const title = h("h4", { class: "preview__title", tabindex: "-1" }, `Preview: ${count(before, "rule")} would become ${after}`);
    const apply = h("button", { type: "button", class: "primary" }, "Apply these merges");
    const cancel = h("button", { type: "button" }, "Cancel");
    apply.addEventListener("click", () => {
      record("simplifying");
      table = JSON.parse(JSON.stringify(result.table));
      closePreview();
      renderAll();
      $("simplify").focus();
      say(`Merged rules: ${before} became ${after}. Every decision is the same. Undo brings back the old rows.`, "ok");
    });
    cancel.addEventListener("click", () => {
      closePreview();
      $("simplify").focus();
    });
    box.append(
      title,
      h("p", null, "Every decision stays the same. Rule numbers below are the ones in your table now."),
      h("ul", { class: "preview__steps" }, ...result.steps.map((s) => h("li", null, s.message))),
      h("p", { class: "preview__label" }, "The rules after merging:"),
      staticRulesTable(result.table),
      h("div", { class: "toolbar" }, apply, cancel));
    box.hidden = false;
    title.focus();
  });

  function closePreview() {
    preview = null;
    $("simplify-preview").hidden = true;
    $("simplify-preview").replaceChildren();
  }

  // ---------------------------------------------------------------------------
  // Export

  $("format").addEventListener("change", renderExport);
  $("ac-style").addEventListener("change", renderExport);
  // Commas don't split pasted text into Excel's columns, but tabs do, so the
  // CSV format copies tab-separated rows. Download still gives the CSV file.
  $("copy").addEventListener("click", () => {
    const csv = $("format").value === "csv";
    copyText(csv ? T.toTSV(table) : $("export").value, () => {
      savedJson = JSON.stringify(table);
      flashCopied($("copy"));
      say(csv ? "Copied the rules as tab-separated rows, so they paste into separate columns in Excel. Download gives you the CSV file." : "Copied to the clipboard.", "ok");
    });
  });

  // Formatted text for Word, Outlook, Confluence, Jira and Teams: the rules
  // as a table, or the acceptance criteria with their keywords in bold. Plain
  // text goes with it, for apps that only take text.
  $("copy-formatted").addEventListener("click", () => {
    const ac = $("format").value === "ac";
    const style = $("ac-style").value;
    const html = ac ? T.toAcceptanceCriteriaHTML(table, style) : T.toHTML(table);
    const text = ac ? T.toAcceptanceCriteria(table, style) : T.toTSV(table);
    copyFormatted(html, text, (formatted) => {
      savedJson = JSON.stringify(table);
      flashCopied($("copy-formatted"));
      if (formatted) say(`Copied the ${ac ? "acceptance criteria" : "rules"} with formatting. Paste into Word, Outlook, Confluence, Jira or Teams${ac ? "" : ", or into Excel"}.`, "ok");
      else say("Copied as plain text; your browser can't copy formatting.");
    });
  });
  $("download").addEventListener("click", download);

  $("wording-fields").addEventListener("input", (e) => {
    const which = e.target.dataset.phrase;
    if (which === undefined) return;
    if (which === "outcome") table.outcomePhrase = e.target.value;
    else table.conditions[Number(which)].phrase = e.target.value;
    renderExport();
  });

  function download() {
    const format = $("format").value;
    const base = slug(table.name) || "decision-table";
    const [name, type] = {
      csv: [`${base}.csv`, "text/csv"],
      md: [`${base}.md`, "text/markdown"],
      ac: [`${base}-acceptance-criteria.txt`, "text/plain"],
    }[format];
    // A byte order mark tells Excel the CSV is UTF-8, so characters such as
    // "é" or "€" open correctly.
    const body = format === "csv" ? `\uFEFF${$("export").value}` : $("export").value;
    const url = URL.createObjectURL(new Blob([body], { type: `${type};charset=utf-8` }));
    const link = h("a", { href: url, download: name, class: "visually-hidden" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    savedJson = JSON.stringify(table);
    say(`Downloaded ${name}.`, "ok");
  }

  // ---------------------------------------------------------------------------
  // Drawing

  function renderAll() {
    $("name").value = table.name;
    $("outcome").value = table.outcome;
    $("use-handled-by").checked = table.useHandledBy;
    for (const radio of document.querySelectorAll('input[name="policy"]')) radio.checked = radio.value === table.hitPolicy;
    renderConditions();
    renderRules();
    renderWording();
    refresh();
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, 200);
  }

  function refresh() {
    clearTimeout(refreshTimer);
    analysis = T.analyze(table);
    renderFlags();
    renderGapRows();
    renderCheckStatus();
    renderChecks();
    renderSummary();
    renderExport();
    renderSetupSummary();
    $("policy-hint").textContent = table.hitPolicy === "first"
      ? "Rules are read from the top, and the first one that fits decides, so their order matters. DMN, the standard for decision tables, calls this “First”."
      : "Every case should fit exactly one rule, so any overlap is a mistake. DMN, the standard for decision tables, calls this “Unique”.";
    if (preview && preview.json !== JSON.stringify(table)) closePreview();
    $("undo").disabled = !undoStack.length;
    $("rules-empty").hidden = table.rules.length > 0;
  }

  function renderSetupSummary() {
    const names = table.conditions.map((c, i) => conditionName(i));
    const total = T.countCombinations(table.conditions);
    $("setup-summary").textContent = names.length
      ? `${count(names.length, "condition")}: ${joinList(names)}, making ${count(total, "combination")}. Outcome column: ${table.outcome || "Outcome"}${table.useHandledBy ? ", with Handled by" : ""}.`
      : "No conditions yet.";
  }

  function setSetupOpen(open) {
    $("setup-body").hidden = !open;
    $("setup-summary").hidden = open;
    $("setup-toggle").setAttribute("aria-expanded", String(open));
    $("setup-toggle").textContent = open ? "Hide" : "Show and edit";
  }

  function renderConditions() {
    const box = $("conditions");
    box.replaceChildren();
    if (!table.conditions.length) {
      box.append(h("p", { class: "empty" }, "No conditions yet. Add one to start."));
      return;
    }
    box.append(h("div", { class: "cond-head", "aria-hidden": "true" },
      h("span", null, "Condition"), h("span", null, "Values, separated by commas"), h("span")));
    const last = table.conditions.length - 1;
    table.conditions.forEach((c, i) => {
      const n = i + 1;
      const name = h("input", { type: "text", id: `cond-name-${i}`, autocomplete: "off", "data-cond": i, "data-field": "name" });
      name.value = c.name;
      const values = h("input", { type: "text", id: `cond-values-${i}`, autocomplete: "off", spellcheck: "false", "data-cond": i, "data-field": "values" });
      values.value = T.formatValues(c.values);
      box.append(h("div", { class: "cond-row", id: `cond-row-${i}` },
        h("div", { class: "cond-cell" }, h("label", { for: name.id, class: "cond-label" }, `Condition ${n} name`), name),
        h("div", { class: "cond-cell" }, h("label", { for: values.id, class: "cond-label" }, `Condition ${n} values, separated by commas`), values),
        h("div", { class: "row-actions" },
          button("↑", { "aria-label": `Move condition ${n} up`, title: "Move up", "data-cond-action": "up", "data-cond": i }, i === 0),
          button("↓", { "aria-label": `Move condition ${n} down`, title: "Move down", "data-cond-action": "down", "data-cond": i }, i === last),
          button("Remove", { "aria-label": `Remove condition ${n}`, "data-cond-action": "remove", "data-cond": i }))));
    });
  }

  function renderRules() {
    const caption = rulesTable.querySelector("caption");
    rulesTable.replaceChildren(caption);
    const conds = table.conditions;
    rulesTable.append(
      h("thead", null, h("tr", null,
        h("th", { scope: "col", class: "col-num" }, "Rule"),
        ...conds.map((c, i) => h("th", { scope: "col" }, c.name || `Condition ${i + 1}`)),
        h("th", { scope: "col" }, table.outcome || "Outcome"),
        table.useHandledBy ? h("th", { scope: "col" }, "Handled by") : null,
        h("th", { scope: "col" }, "Notes"),
        h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, "Move, duplicate or delete")))),
      h("tbody", null, ...table.rules.map(ruleRow)),
      h("tbody", { id: "gap-rows", class: "gap-rows" }));
    rulesTable.parentElement.hidden = !table.rules.length;
  }

  function ruleRow(rule, i) {
    const n = i + 1;
    const cells = [h("th", { scope: "row", class: "col-num" }, h("span", { class: "rule-no" }, String(n)), h("span", { class: "flags", id: `flags-${i}` }))];
    table.conditions.forEach((c, ci) => {
      const id = `r${i}-c${ci}`;
      const select = h("select", { id, "data-rule": i, "data-field": "when", "data-cond": ci });
      const value = rule.when[ci];
      select.append(h("option", { value: T.ANY }, "Any"), ...c.values.map((v) => h("option", { value: v }, v)));
      // Keep a value that's no longer listed visible, so it can be seen and changed.
      if (value !== T.ANY && !c.values.includes(value)) select.append(h("option", { value }, `${value} (not listed)`));
      select.value = value;
      select.classList.toggle("is-any", value === T.ANY);
      cells.push(h("td", null, h("label", { for: id, class: "visually-hidden" }, `Rule ${n}, ${c.name || `condition ${ci + 1}`}`), select));
    });

    const outcome = h("input", { type: "text", id: `r${i}-outcome`, class: "outcome-input", autocomplete: "off", "data-rule": i, "data-field": "outcome" });
    outcome.value = rule.outcome;
    cells.push(h("td", null, h("label", { for: outcome.id, class: "visually-hidden" }, `Rule ${n}, ${table.outcome || "outcome"}`), outcome));

    if (table.useHandledBy) {
      const select = h("select", { id: `r${i}-hb`, "data-rule": i, "data-field": "handledBy" },
        h("option", { value: "" }, "Choose…"), ...T.HANDLED_BY.map((x) => h("option", { value: x }, x)));
      select.value = rule.handledBy;
      cells.push(h("td", null, h("label", { for: select.id, class: "visually-hidden" }, `Rule ${n}, handled by`), select));
    }

    const notes = h("input", { type: "text", id: `r${i}-notes`, class: "notes-input", autocomplete: "off", "data-rule": i, "data-field": "notes" });
    notes.value = rule.notes;
    cells.push(h("td", null, h("label", { for: notes.id, class: "visually-hidden" }, `Rule ${n}, notes`), notes));

    const last = table.rules.length - 1;
    cells.push(h("td", null, h("div", { class: "row-actions" },
      button("↑", { "aria-label": `Move rule ${n} up`, title: "Move up", "data-action": "up", "data-index": i }, i === 0),
      button("↓", { "aria-label": `Move rule ${n} down`, title: "Move down", "data-action": "down", "data-index": i }, i === last),
      button("Duplicate", { "aria-label": `Duplicate rule ${n}`, title: "Duplicate this rule as a new row below", "data-action": "duplicate", "data-index": i }),
      button("✕", { "aria-label": `Delete rule ${n}`, title: "Delete", class: "delete", "data-action": "delete", "data-index": i }))));
    return h("tr", { id: `rule-${i}` }, ...cells);
  }

  function renderFlags() {
    analysis.flags.forEach((flags, i) => {
      const box = $(`flags-${i}`);
      if (!box) return;
      box.replaceChildren(...flags.map((f) => h("span", { class: `flag flag--${f.level}` }, f.text)));
      const row = $(`rule-${i}`);
      row.classList.toggle("has-error", flags.some((f) => f.level === "error"));
      row.classList.toggle("has-warning", !flags.some((f) => f.level === "error") && flags.length > 0);
    });
  }

  // Gaps also show up inside the table, as dashed rows under the rules, so
  // they're seen where they'd be fixed.
  function renderGapRows() {
    const body = $("gap-rows");
    if (!body) return;
    body.replaceChildren();
    gapRulesShown = table.rules.length && analysis.gaps.length ? T.gapRules(table, analysis) : [];
    gapRulesShown.slice(0, GAP_ROWS_SHOWN).forEach((rule, k) => {
      const cases = table.conditions.reduce((n, c, i) => n * (rule.when[i] === T.ANY ? c.values.length : 1), 1);
      const described = rule.when.map((v, i) => `${conditionName(i)} ${v}`).join(", ");
      body.append(h("tr", { class: "gap-row" },
        h("th", { scope: "row", class: "col-num" }, h("span", { class: "flag flag--gap" }, "Gap")),
        ...rule.when.map((v) => h("td", null, h("span", { class: v === T.ANY ? "gap-value is-any" : "gap-value" }, v))),
        h("td", { colspan: String(table.useHandledBy ? 3 : 2), class: "gap-text" },
          cases === 1 ? "No rule covers this case." : `No rule covers these ${fmt(cases)} cases.`),
        h("td", null, h("div", { class: "row-actions" },
          // The spoken name starts with the visible words, so "click Add rule"
          // in voice control finds the button.
          button("Add rule", { "aria-label": `Add rule for the gap: ${described}`, "data-action": "add-gap", "data-index": k })))));
    });
    const more = gapRulesShown.length - GAP_ROWS_SHOWN;
    if (more > 0) {
      const columns = table.conditions.length + (table.useHandledBy ? 5 : 4);
      body.append(h("tr", { class: "gap-row" }, h("td", { colspan: String(columns), class: "gap-text" },
        `…and ${count(more, "more gap")}. The checks list every one.`)));
    }
  }

  function renderCheckStatus() {
    const el = $("check-status");
    const text = T.summaryLine(analysis, table);
    // Only touch the live region when the words change, so screen readers
    // don't repeat it after every key.
    if (el.textContent !== text) el.textContent = text;
    const serious = analysis.counts.error + analysis.counts.warning;
    el.className = `check-status${serious ? " check-status--warn" : analysis.checked && table.rules.length ? " check-status--ok" : ""}`;
  }

  function renderChecks() {
    const box = $("checks");
    box.replaceChildren();
    const ready = analysis.checked && table.rules.length > 0;
    $("checks-intro").textContent = analysis.checked
      ? `The checks test all ${count(analysis.total, "combination")} of condition values against every rule.`
      : "";
    const groups = [
      { title: "Gaps", kinds: ["gap"], ok: ready && "No gaps. Every combination is covered by at least one rule." },
      { title: "Overlaps", kinds: ["conflict", "redundant", "shadowed", "exception"],
        ok: ready && (table.hitPolicy === "first" ? "No rule is hidden by an earlier one." : "No overlaps. No combination matches more than one rule.") },
      { title: "Rules", kinds: ["outcome", "value", "never"], ok: table.rules.length > 0 && "Every rule has an outcome and can apply." },
      { title: "Conditions", kinds: ["condition", "limit"], ok: false },
    ];
    for (const g of groups) {
      const items = analysis.findings.filter((f) => g.kinds.includes(f.kind));
      if (!items.length && !g.ok) continue;
      const section = h("div", { class: "check-group" }, h("h3", { class: "section-title" }, g.title));
      if (g.ok && !items.some((f) => f.level !== "info")) {
        section.append(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " ", g.ok));
      }
      if (items.length) section.append(h("ul", { class: "issues" }, ...items.map(findingItem)));
      box.append(section);
    }
  }

  function findingItem(f) {
    const item = h("li", { class: `issue issue--${f.level}` },
      h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[f.level]}:`), " ", f.title),
      h("p", { class: "issue__text" }, f.message));
    if (f.cases.length) item.append(casesTable(f.cases));
    const actions = [];
    if (f.kind === "gap" && table.rules.length) {
      const add = h("button", { type: "button" }, f.cases.length === 1 ? "Add a rule for this gap" : "Add rules for the gaps");
      add.addEventListener("click", () => addGapRules(T.gapRules(table, analysis), "adding rules for the gaps"));
      actions.push(add);
    }
    // Each link goes to the box at fault: a missing outcome, the value that
    // isn't listed, or the rule's first value for overlaps and hidden rules.
    const ruleIndexes = [...new Set(f.rules)];
    for (const i of ruleIndexes.slice(0, GO_TO_SHOWN)) {
      const go = h("button", { type: "button", class: "link" }, `Go to rule ${i + 1}`);
      go.addEventListener("click", () => goToRule(i, f.field === "outcome" ? `r${i}-outcome` : f.field === "when" ? `r${i}-c${f.conditions[0]}` : ""));
      actions.push(go);
    }
    if (ruleIndexes.length > GO_TO_SHOWN) actions.push(h("span", null, `…and ${count(ruleIndexes.length - GO_TO_SHOWN, "more rule")}`));
    if (!ruleIndexes.length) {
      for (const c of f.conditions) {
        const go = h("button", { type: "button", class: "link" }, `Go to ${f.field === "values" ? "the values of " : ""}${conditionName(c)}`);
        go.addEventListener("click", () => goToCondition(c, f.field));
        actions.push(go);
      }
    }
    if (actions.length) item.append(h("p", { class: "issue__actions" }, ...actions));
    return item;
  }

  function casesTable(cases) {
    const shown = cases.slice(0, CASES_SHOWN);
    const wrap = h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": "Combinations, scrolls sideways" }, h("table", { class: "cases" },
      h("caption", { class: "visually-hidden" }, cases.length === 1 ? "The combination" : "The combinations"),
      h("thead", null, h("tr", null, ...table.conditions.map((c, i) => h("th", { scope: "col" }, conditionName(i))))),
      h("tbody", null, ...shown.map((combo) => h("tr", null, ...combo.map((v) => h("td", null, v)))))));
    if (cases.length > shown.length) wrap.append(h("p", { class: "small" }, `…and ${fmt(cases.length - shown.length)} more.`));
    return wrap;
  }

  function staticRulesTable(t) {
    return h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": "Rules after merging, scrolls sideways" }, h("table", { class: "cases" },
      h("caption", { class: "visually-hidden" }, "Rules after merging"),
      h("thead", null, h("tr", null,
        h("th", { scope: "col" }, "Rule"),
        ...t.conditions.map((c, i) => h("th", { scope: "col" }, conditionName(i))),
        h("th", { scope: "col" }, t.outcome || "Outcome"),
        t.useHandledBy ? h("th", { scope: "col" }, "Handled by") : null)),
      h("tbody", null, ...t.rules.map((r, i) => h("tr", null,
        h("td", null, String(i + 1)),
        ...r.when.map((v) => h("td", { class: v === T.ANY ? "muted" : null }, v)),
        h("td", null, r.outcome),
        t.useHandledBy ? h("td", null, r.handledBy) : null)))));
  }

  function renderSummary() {
    const box = $("summary");
    box.replaceChildren();
    if (!table.useHandledBy) {
      box.append(h("p", { class: "empty" }, "The Handled by column is off. Turn it on under Conditions and outcome to see which rules need a person."));
      return;
    }
    if (!table.rules.length) {
      box.append(h("p", { class: "empty" }, "No rules yet."));
      return;
    }
    const s = T.handledBySummary(table);
    const [rule, ai, person, notSet] = [0, 1, 2, 3].map((k) => (s.rows[k] ? s.rows[k].count : 0));
    const parts = [`${rule} of ${count(s.total, "rule")} can run on ${rule === 1 ? "its" : "their"} own.`];
    if (ai + person) parts.push(`${ai + person} ${ai + person === 1 ? "needs" : "need"} a person to decide${ai ? `, with an AI recommendation in ${ai}` : ""}.`);
    if (notSet) parts.push(`${notSet} ${notSet === 1 ? "doesn't" : "don't"} say yet.`);
    box.append(h("p", { class: "summary-line" }, parts.join(" ")));
    box.append(h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": "Rules by how they're handled, scrolls sideways" }, h("table", { class: "summary-table" },
      h("caption", { class: "visually-hidden" }, "Rules by how they're handled"),
      h("thead", null, h("tr", null,
        h("th", { scope: "col" }, "Handled by"), h("th", { scope: "col", class: "num" }, "Rules"), h("th", { scope: "col" }, "Share"))),
      h("tbody", null, ...s.rows.map((r) => h("tr", null,
        h("th", { scope: "row" }, r.label),
        h("td", { class: "num" }, String(r.count)),
        h("td", null, bar(r.share), h("span", { class: "share" }, percent(r.share)))))),
      h("tfoot", null, h("tr", null,
        h("th", { scope: "row" }, "Total"), h("td", { class: "num" }, String(s.total)), h("td", null, "100%"))))));
  }

  function bar(share) {
    const fill = h("span", { class: "bar__fill" });
    // Setting a style property from script is allowed by the page's policy;
    // a style attribute in the HTML would not be.
    fill.style.width = `${Math.round(share * 100)}%`;
    return h("span", { class: "bar", "aria-hidden": "true" }, fill);
  }

  function renderWording() {
    const box = $("wording-fields");
    box.replaceChildren();
    table.conditions.forEach((c, i) => {
      const input = h("input", { type: "text", id: `phrase-${i}`, autocomplete: "off", "data-phrase": i, placeholder: T.defaultPhrase(c) });
      input.value = c.phrase;
      box.append(h("div", { class: "field" }, h("label", { for: input.id }, conditionName(i)), input));
    });
    const outcome = h("input", { type: "text", id: "phrase-outcome", autocomplete: "off", "data-phrase": "outcome", placeholder: "{value}" });
    outcome.value = table.outcomePhrase;
    box.append(h("div", { class: "field" }, h("label", { for: outcome.id }, `${table.outcome || "Outcome"}, after “then”`), outcome));
  }

  function renderExport() {
    const format = $("format").value;
    $("style-field").hidden = format !== "ac";
    $("wording").hidden = format !== "ac";
    $("export").value = format === "csv" ? T.toCSV(table)
      : format === "md" ? T.toMarkdown(table)
      : T.toAcceptanceCriteria(table, $("ac-style").value);
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function load(t) {
    table = T.normalize(JSON.parse(JSON.stringify(t)));
    savedJson = JSON.stringify(table);
    showNotes([]);
    closePreview();
    setSetupOpen(!table.rules.length);
    renderAll();
  }

  // An Excel workbook can't be read as text, so it gets a note instead:
  // by its name, or by its first bytes when it was renamed to .csv.
  function readFile(file) {
    const Imp = window.AvinashImport;
    if (Imp && Imp.isExcelFile(file.name)) return say(Imp.EXCEL_MESSAGE, "warn");
    const head = new FileReader();
    head.onload = () => {
      if (Imp && Imp.isExcelFile(new Uint8Array(head.result))) return say(Imp.EXCEL_MESSAGE, "warn");
      const reader = new FileReader();
      reader.onload = () => importText(String(reader.result), file.name);
      reader.onerror = () => say("That file couldn't be read.", "warn");
      reader.readAsText(file);
    };
    head.onerror = () => say("That file couldn't be read.", "warn");
    head.readAsArrayBuffer(file.slice(0, 8));
  }

  function importText(text, fileName) {
    const result = T.importTable(text, table);
    if (result.error) {
      say(result.error, "warn");
      return false;
    }
    const had = hasWork();
    if (had) record(fileName ? `opening ${fileName}` : "importing rows");
    if (fileName && !result.table.name) result.table.name = fileName.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
    load(result.table);
    changed();
    showNotes(result.notes);
    const kept = Boolean(adoptNotice);
    if (kept) adoptNotice = KEPT;
    say(`Imported ${count(table.rules.length, "rule")} with ${count(table.conditions.length, "condition")}.${had && !kept ? " Undo brings back the table you had." : ""}`, "ok");
    return true;
  }

  function showNotes(notes) {
    const box = $("import-notes");
    box.replaceChildren(...notes.map((n) => h("li", null, n)));
    box.hidden = !notes.length;
  }

  function togglePaste(open) {
    $("paste-panel").hidden = !open;
    $("paste-toggle").setAttribute("aria-expanded", String(open));
    if (open) $("paste").focus();
  }

  // Scrolls to a rule's row and puts focus in the box named by id, or in its
  // first box.
  function goToRule(i, fieldId) {
    const row = $(`rule-${i}`);
    if (!row) return;
    row.scrollIntoView({ block: "center" });
    row.classList.add("flash");
    setTimeout(() => row.classList.remove("flash"), 1600);
    const field = (fieldId && $(fieldId)) || row.querySelector("select, input");
    if (field) field.focus({ preventScroll: true });
  }

  // The conditions section may be folded away, so it's opened first.
  function goToCondition(i, field) {
    setSetupOpen(true);
    const input = $(field === "values" ? `cond-values-${i}` : `cond-name-${i}`);
    if (!input) return;
    const row = $(`cond-row-${i}`);
    input.scrollIntoView({ block: "center" });
    row.classList.add("flash");
    setTimeout(() => row.classList.remove("flash"), 1600);
    input.focus({ preventScroll: true });
  }

  // Puts focus back in a row after it was rebuilt: the first selector that
  // finds an enabled control wins.
  function focusInRow(rowId, ...selectors) {
    const row = $(rowId);
    if (!row) return;
    for (const sel of [...selectors, "select, input, button:not([disabled])"]) {
      const el = [...row.querySelectorAll(sel)].find((x) => !x.disabled);
      if (el) return el.focus();
    }
  }

  // Called just before a change made with a button, so Undo can go back to
  // the table as it is now. The change itself happens straight after, before
  // the save runs.
  function record(label) {
    pushUndo(label, JSON.stringify(table));
    changed();
  }

  // ---------------------------------------------------------------------------
  // Saving in this browser

  // The table has been changed by the user: hide the note, drop a sample
  // link from the address (it no longer describes what's on screen, and it
  // would win over the saved table on reload) and save shortly.
  function changed() {
    adoptSample();
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    adoptSample();
    clearTimeout(saveTimer);
    saveTimer = null;
    saveFailed = !T.saveWork(storage, table);
    // The project's notes: when it was saved, the table's name and counts.
    if (!saveFailed && W && typeof W.saved === "function") W.saved(TOOL_ID, { title: table.name, summary: T.summary(table) });
  }

  // The first change to a sample makes it the user's work, which is saved
  // over the work saved before. That earlier work is copied aside first
  // (src/storage.js) and becomes an undo step, so nothing is lost.
  function adoptSample() {
    if (!sampleShowing) return;
    sampleShowing = false;
    const earlier = T.backupSavedWork(storage);
    if (!earlier) return;
    const shared = sampleKind === "shared";
    pushUndo(shared ? "making the shared copy your work" : "making the example your work", JSON.stringify(earlier), false);
    // A typed edit then adds no step of its own, so the first Undo brings
    // the earlier work straight back.
    editStart = null;
    // Added to the message of the change that caused this, and to any other
    // message until the next undo step, so a later message (such as the one
    // when values are applied) can't hide it. A typed edit has no message of
    // its own, so it's shown alone then.
    adoptNotice = shared ? ADOPTED.shared : ADOPTED.example;
    setTimeout(() => {
      if (adoptNotice && !$("status").textContent.includes(adoptNotice)) say("");
    }, 0);
  }

  // Saves a change that's still waiting, and nothing otherwise, so the
  // untouched example is never saved.
  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = true;
    $("state-note").hidden = false;
  }

  // "Back to my work" is offered only when there is saved work to go back to.
  // A shared copy gets its own words; it works like an example otherwise.
  function showExampleNote() {
    showNote(sampleKind === "shared" ? NOTE.shared : NOTE.example);
    const saved = T.loadWork(storage);
    $("state-note-back").hidden = !saved || T.isBlankWork(saved);
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  // `sample` says the table was an unchanged sample, so Undo shows it again
  // as one instead of saving it.
  function pushUndo(label, json, sample = sampleShowing) {
    adoptNotice = "";
    undoStack.push({ label, json, sample, kind: sampleKind });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  function hasWork() {
    return table.rules.length > 0 || JSON.stringify(table) !== savedJson;
  }

  // Fields that edit the table. The sample picker, import and export
  // controls change it in other ways, with their own undo steps.
  function isTableField(el) {
    return el.matches("input, select, textarea") && !el.closest(".top-tools, #paste-panel, .export-tools, #export");
  }

  function say(message, tone) {
    if (adoptNotice) {
      // The first Undo now brings back the earlier work, so the change's own
      // "Undo brings it back" would point at the wrong thing.
      const own = message.replace(/\s*Undo brings [^.]*\./g, "");
      message = own ? `${own} ${adoptNotice}` : adoptNotice;
    }
    const status = $("status");
    status.className = `status${tone === "warn" ? " status--warn" : tone === "ok" ? " status--ok" : ""}`;
    status.textContent = message;
    clearTimeout(statusTimer);
    // The message floats over the page, so it clears itself after a while.
    statusTimer = setTimeout(() => {
      status.textContent = "";
      adoptNotice = "";
    }, tone === "warn" ? 15000 : 8000);
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  // Puts HTML and plain text on the clipboard together. done(true) when the
  // formatting went too, done(false) when only the plain text could.
  function copyFormatted(html, text, done) {
    const plain = () => copyText(text, () => done(false));
    if (!navigator.clipboard || !navigator.clipboard.write || typeof window.ClipboardItem !== "function") return plain();
    let item;
    try {
      item = new window.ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      });
    } catch (e) {
      return plain();
    }
    navigator.clipboard.write([item]).then(() => done(true), plain);
  }

  // The button itself says "Copied" for two seconds, where the eye already is.
  function flashCopied(btn) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = "Copied";
    clearTimeout(copyTimers.get(btn));
    copyTimers.set(btn, setTimeout(() => (btn.textContent = btn.dataset.label), 2000));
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

  function conditionName(i) {
    const c = table.conditions[i];
    return c && c.name ? c.name : `Condition ${i + 1}`;
  }

  function swap(list, i, j) {
    [list[i], list[j]] = [list[j], list[i]];
  }

  function slug(s) {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  function joinList(items) {
    return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  function percent(share) {
    return `${Math.round(share * 100)}%`;
  }

  function fmt(n) {
    return n.toLocaleString("en-US");
  }

  function count(n, word) {
    return `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;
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
  // Start. This runs last, so everything above is defined first.
  // A sample can be linked to, for example from a guide: #sample=late-orders.
  // Otherwise the page opens with the work saved in this browser, or, on a
  // first visit, with the default sample as a worked example.
  // The note starts visible in the page, so showing it doesn't push the tool
  // down after the first paint. Hide it first; the lines below show it again
  // when there is something to say. Nothing is painted in between.
  // A sample, from a link or as the first-visit example, isn't saved until
  // it's changed.
  //
  // A share link (#share=…) comes first: its table shows as a shared copy,
  // like a sample. Saved work that can't be read opens the empty table with
  // a note. The project bar goes up first, so it can say what it found.
  hideNote();
  if (W && typeof W.register === "function") {
    projectBar = W.register(TOOL_ID, {
      items: () => T.commentItems(table).map(({ id, label }) => ({ id, label })),
      focusItem,
      isSample: () => sampleShowing,
      flush: flushSave,
    });
  }
  start().finally(refreshBar);

  async function start() {
    let unreadable = false;
    if (W && typeof W.hasShare === "function" && W.hasShare()) {
      let shared = null;
      try {
        shared = await W.receiveShare(TOOL_ID);
      } catch (e) {
        shared = null;
      }
      const t = shared ? T.readShared(shared.data) : null;
      if (t) {
        load(t);
        sampleShowing = true;
        sampleKind = "shared";
        showExampleNote();
        return;
      }
      // A link that was damaged or for another tool is explained in the bar.
      unreadable = Boolean(shared);
    }
    const begin = T.openingPoint(location.hash, storage, T.SAMPLES, DEFAULT_SAMPLE);
    load(begin.table);
    if (begin.from === "example" || begin.from === "link") {
      sampleShowing = true;
      sampleKind = "example";
      showExampleNote();
    } else if (begin.from === "saved") {
      showNote(NOTE.saved);
    } else if (begin.from === "damaged") {
      showNote(NOTE.damaged);
    }
    if (unreadable) say(SHARE_UNREADABLE, "warn");
  }

  // A comment's "Go to": the condition's name, the outcome column's name, or
  // the rule's row. Conditions and the outcome may be folded away.
  function focusItem(id) {
    const item = T.commentItems(table).find((x) => x.id === id);
    if (!item) return;
    if (item.kind === "rule") return goToRule(item.index);
    if (item.kind === "condition") return goToCondition(item.index, "name");
    setSetupOpen(true);
    const input = $(item.target);
    if (!input) return;
    input.scrollIntoView({ block: "center" });
    input.focus({ preventScroll: true });
  }

  function refreshBar() {
    if (projectBar && typeof projectBar.refresh === "function") projectBar.refresh();
  }
})();
