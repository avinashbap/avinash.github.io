/*
 * The page: holds the chart being edited, draws the grid, reruns the checks
 * after every change and fills in the export. Everything on screen is built
 * with DOM methods and textContent, never innerHTML, because pasted rows are
 * untrusted text.
 *
 * The grid is rebuilt only after structural changes (a task or role added,
 * moved or removed, an import). Typing in a name and changing a cell update
 * the chart in place, so focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A sample (picked, linked with #sample=<id>, or shown on a first
 * visit) is never saved by itself. The first change to it makes it the
 * user's chart: the chart saved before is copied to a backup key first, and
 * Undo brings it back. Undo also brings back anything removed, replaced or
 * cleared while the tab is open.
 *
 * A template is a starting point, not an example: it loads as the user's
 * own chart, saved at once. Names handed over by another tool, such as
 * Stakeholder Map (../shared/handoff.js), join the saved chart as roles.
 *
 * Projects (../shared/workspace.js): the chart is saved under the page's
 * project, and the project bar above the tool switches projects, shares
 * the chart as a link and keeps comments on each task and role. A shared
 * link opens like a sample: shown, not saved, until it's changed.
 */
(function () {
  "use strict";

  const R = window.Raci;
  const W = window.AvinashWorkspace || null;
  const TOOL = "raci-chart";
  const $ = (id) => document.getElementById(id);
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "feature-release";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    damaged: "Your saved chart couldn't be read, so this is an empty chart. Anything you add is saved as usual.",
  };
  const ADOPTED = {
    edit: "This example is now your work. Your earlier work is kept: Undo brings it back.",
    shared: "This shared copy is now your work. Your earlier work is kept: Undo brings it back.",
    replace: "Your earlier work is kept: Undo brings it back.",
  };
  const WORD = { R: "Responsible", A: "Accountable", C: "Consulted", I: "Informed" };

  let chart = R.blankChart();
  let result = R.check(chart);
  let saveTimer = null;
  let statusTimer = null;
  let sampleShowing = false;   // a sample is on screen and hasn't been changed
  let sampleKind = "example";  // what that sample is: "example" or "shared" (a copy from a share link)
  let adoptedText = "";        // said with the next message, after a sample becomes the user's chart
  let editStart = null;        // the chart when focus entered a name field, for undoing typed edits
  const storage = R.openStorage(window);
  const undoStack = [];        // { label, json, sample, kind, key, saved }

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of R.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));
  $("sample").append(h("optgroup", { label: "Start from a template" },
    ...R.TEMPLATES.map((t) => h("option", { value: `template:${t.id}` }, t.label))));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // chart saved in this browser stays as it was until the sample is changed.
  // A template becomes the user's own chart at once.
  $("sample").addEventListener("change", (e) => {
    const value = e.target.value;
    e.target.value = "";
    const template = R.TEMPLATES.find((x) => `template:${x.id}` === value);
    if (template) return useTemplate(template);
    const s = R.SAMPLES.find((x) => x.id === value);
    if (!s) return;
    flushSave();
    const had = hasWork();
    if (had) pushUndo(`loading the ${s.label.toLowerCase()} sample`, JSON.stringify(chart), sampleShowing);
    load(s.chart);
    sampleShowing = true;
    sampleKind = "example";
    history.replaceState(null, "", `#sample=${s.id}`);
    showNote(NOTE.example);
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back what you had." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to an empty chart, saved at once, so a reload shows the empty
  // chart and not the example. Undo brings the old chart back.
  function startOver() {
    const had = hasWork();
    if (had) record("starting over");
    load(R.blankChart());
    changed(true);
    saveNow();
    const kept = adoptedText;
    adoptedText = "";
    say(`Started over with an empty chart of three roles.${kept ? ` ${kept}` : had ? " Undo brings back the old one." : ""}`);
    const first = document.querySelector(".task-input");
    if (first) first.focus();
  }

  // The template's roles and tasks, with no letters, as the user's own
  // chart, saved at once. Undo brings back what they had: the chart on
  // screen, or the saved chart under a sample (copied to the backup first).
  function useTemplate(t) {
    flushSave();
    const label = `starting from the ${t.label.toLowerCase()} template`;
    if (sampleShowing) {
      const raw = savedRaw();
      const earlier = R.backupSavedWork(storage);
      pushUndo(label, JSON.stringify(earlier || chart), !earlier, null, raw);
    } else pushUndo(label, JSON.stringify(chart), false);
    sampleShowing = false;
    load(t.chart);
    dropSampleLink();
    hideNote();
    saveNow();
    say(`Started from the template “${t.label}”: ${count(chart.roles.length, "role")} and ${count(chart.tasks.length, "task")}, with no letters yet. It's your chart now. Undo brings back what you had.`, "ok");
    const first = document.querySelector(".cell");
    if (first) first.focus();
  }

  // The chart saved in this browser, while a sample is showing on top of it.
  $("state-note-back").addEventListener("click", () => {
    const saved = savedWork();
    if (!saved) return updateBackButton();
    pushUndo("going back to your work", JSON.stringify(chart), true);
    load(saved);
    sampleShowing = false;
    dropSampleLink();
    hideNote();
    say(`Back to your work. Undo shows the ${sampleKind === "shared" ? "shared copy" : "example"} again.`);
    $("name").focus();
    refreshBar();
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    if (!last) return;
    // Save a change that's still waiting first, so it can't be written
    // over a sample that Undo brings back.
    flushSave();
    load(JSON.parse(last.json));
    dropSampleLink();
    if (last.sample) {
      // Back to a sample: what was saved under it before the step goes back
      // too, so a template taken out doesn't come back on the next visit.
      if (last.saved !== undefined) restoreSaved(last.saved);
      sampleShowing = true;
      sampleKind = last.kind === "shared" ? "shared" : "example";
      showNote(NOTE[sampleKind]);
    } else {
      sampleShowing = false;
      hideNote();
      changed();
    }
    $("undo").disabled = !undoStack.length;
    say(`Undid ${last.label}.`);
    refreshBar();
  });

  // Typing shouldn't add an undo step per key. The chart as it was when a
  // name field got focus becomes one step when the field's change is
  // committed (on leaving it, or Enter). Ctrl+Z in a field stays the
  // browser's own undo.
  const main = document.querySelector("main");
  main.addEventListener("focusin", (e) => {
    if (isNameField(e.target)) editStart = JSON.stringify(chart);
  });
  main.addEventListener("change", (e) => {
    if (!isNameField(e.target)) return;
    const now = JSON.stringify(chart);
    if (editStart !== null && now !== editStart) pushUndo("your last edit", editStart, false);
    editStart = now;
  });

  function isNameField(el) {
    return el.matches("#name, .role-input, .task-input");
  }

  $("paste-toggle").addEventListener("click", () => togglePaste(true));
  $("paste-cancel").addEventListener("click", () => togglePaste(false));

  // Escape closes the paste panel and puts focus back on its button.
  $("paste-panel").addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    togglePaste(false);
    $("paste-toggle").focus();
  });

  // A CSV file goes into the box, to check before importing. An Excel
  // workbook can't be read as text, so it gets a note instead.
  $("paste-open").addEventListener("click", () => $("paste-file").click());
  $("paste-file").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const Imp = window.AvinashImport;
    if (Imp && Imp.isExcelFile(file.name)) return say(Imp.EXCEL_MESSAGE, "warn");
    // A workbook renamed to .csv is caught by its first bytes.
    const head = new FileReader();
    head.onload = () => {
      if (Imp && Imp.isExcelFile(new Uint8Array(head.result))) return say(Imp.EXCEL_MESSAGE, "warn");
      const reader = new FileReader();
      reader.onload = () => {
        $("paste").value = String(reader.result || "").replace(/^\uFEFF/, "");
        $("paste").focus();
        say(`Opened ${file.name}. Check the rows, then press Import these rows.`, "ok");
      };
      reader.onerror = () => say(`Couldn't read ${file.name}.`, "warn");
      reader.readAsText(file);
    };
    head.onerror = () => say(`Couldn't read ${file.name}.`, "warn");
    head.readAsArrayBuffer(file.slice(0, 8));
  });

  function togglePaste(open) {
    $("paste-panel").hidden = !open;
    $("paste-toggle").setAttribute("aria-expanded", String(open));
    if (open) $("paste").focus();
    else $("paste-toggle").focus();
  }

  // The pasted rows replace the chart. Undo brings the old one back.
  $("paste-import").addEventListener("click", () => {
    const out = R.importChart($("paste").value);
    if (!out.chart) {
      showNotes(out.notes);
      say(out.notes[0] || "Nothing to import.", "warn");
      return;
    }
    const had = hasWork();
    if (had) record("importing rows");
    out.chart.name = chart.name;
    load(out.chart);
    showNotes(out.notes);
    changed(true);
    $("paste").value = "";
    togglePaste(false);
    say(`Imported ${count(out.chart.tasks.length, "task")} and ${count(out.chart.roles.length, "role")}.${had ? " Undo brings back the chart you had." : ""}`, "ok");
  });

  function showNotes(notes) {
    const list = $("import-notes");
    list.replaceChildren(...notes.slice(0, 20).map((n) => h("li", null, n)));
    if (notes.length > 20) list.append(h("li", null, `And ${notes.length - 20} more.`));
    list.hidden = notes.length === 0;
  }

  // ---------------------------------------------------------------------------
  // Grid

  $("name").addEventListener("input", (e) => {
    chart.name = e.target.value;
    edited();
  });

  $("add-task").addEventListener("click", () => {
    if (chart.tasks.length >= R.MAX_TASKS) return say(`A chart can have up to ${R.MAX_TASKS} tasks.`, "warn");
    record("adding a task");
    chart = R.addTask(chart);
    renderGrid();
    edited();
    const inputs = document.querySelectorAll(".task-input");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  $("add-role").addEventListener("click", () => {
    if (chart.roles.length >= R.MAX_ROLES) return say(`A chart can have up to ${R.MAX_ROLES} roles.`, "warn");
    record("adding a role");
    chart = R.addRole(chart);
    renderGrid();
    edited();
    const inputs = document.querySelectorAll(".role-input");
    if (inputs.length) {
      inputs[inputs.length - 1].focus();
      inputs[inputs.length - 1].select();
    }
  });

  function renderGrid() {
    const table = $("chart");
    const caption = table.querySelector("caption");
    const head = h("thead", null);
    const headRow = h("tr", null, h("th", { scope: "col", class: "task-col" }, "Task or decision"));
    chart.roles.forEach((role, ri) => {
      const id = `role-${ri}`;
      const input = h("input", { type: "text", id, class: "role-input", autocomplete: "off", "aria-label": `Role ${ri + 1} name` });
      input.value = role;
      input.addEventListener("input", () => {
        chart.roles[ri] = input.value;
        edited();
      });
      const label = (role || `Role ${ri + 1}`);
      const actions = h("div", { class: "row-actions" },
        button("←", { "aria-label": `← Move ${label} left`, title: "Move left", "data-act": "role-left", "data-i": ri }, ri === 0),
        button("→", { "aria-label": `→ Move ${label} right`, title: "Move right", "data-act": "role-right", "data-i": ri }, ri === chart.roles.length - 1),
        button("×", { "aria-label": `× Remove ${label}`, title: "Remove this role", class: "delete", "data-act": "role-del", "data-i": ri }));
      headRow.append(h("th", { scope: "col", class: "role-col" }, input, actions));
    });
    headRow.append(h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, "Row actions")));
    head.append(headRow);

    const body = h("tbody", null);
    chart.tasks.forEach((task, ti) => {
      const input = h("input", { type: "text", class: "task-input", id: `task-${ti}`, autocomplete: "off", "aria-label": `Task ${ti + 1} name`, placeholder: "Name this task" });
      input.value = task.name;
      input.addEventListener("input", () => {
        chart.tasks[ti].name = input.value;
        edited();
      });
      const row = h("tr", { "data-task": ti }, h("th", { scope: "row" }, input, h("div", { class: "flags", id: `flags-${ti}` })));
      task.cells.forEach((value, ri) => {
        const b = h("button", { type: "button", class: "cell", "data-t": ti, "data-r": ri, tabindex: ti === 0 && ri === 0 ? "0" : "-1" });
        paintCell(b, value);
        row.append(h("td", { class: "cell-td" }, b));
      });
      const label = task.name || `Task ${ti + 1}`;
      row.append(h("td", null, h("div", { class: "row-actions" },
        button("↑", { "aria-label": `↑ Move ${label} up`, title: "Move up", "data-act": "task-up", "data-i": ti }, ti === 0),
        button("↓", { "aria-label": `↓ Move ${label} down`, title: "Move down", "data-act": "task-down", "data-i": ti }, ti === chart.tasks.length - 1),
        button("×", { "aria-label": `× Remove ${label}`, title: "Remove this task", class: "delete", "data-act": "task-del", "data-i": ti }))));
      body.append(row);
    });
    table.replaceChildren(caption, head, body);
    refresh();
  }

  function paintCell(b, value) {
    const t = Number(b.dataset.t);
    const r = Number(b.dataset.r);
    b.textContent = value || "·";
    b.className = `cell${value ? ` cell--${value}` : " cell--blank"}`;
    const task = chart.tasks[t].name || `Task ${t + 1}`;
    const role = chart.roles[r] || `Role ${r + 1}`;
    b.setAttribute("aria-label", `${value || "· Blank"}: ${role} for ${task}${value ? `, ${WORD[value]}` : ""}`);
  }

  $("chart").addEventListener("click", (e) => {
    const cell = e.target.closest(".cell");
    if (cell) return setFromCell(cell, R.cycle(chart.tasks[cell.dataset.t].cells[cell.dataset.r], e.shiftKey));
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const ops = {
      "role-left": () => R.moveRole(chart, i, -1),
      "role-right": () => R.moveRole(chart, i, 1),
      "role-del": () => R.removeRole(chart, i),
      "task-up": () => R.moveTask(chart, i, -1),
      "task-down": () => R.moveTask(chart, i, 1),
      "task-del": () => R.removeTask(chart, i),
    };
    const isRole = act.dataset.act.startsWith("role");
    const name = isRole ? R.roleLabel(chart, i) : R.taskLabel(chart, i);
    const verb = { "role-left": "moving %s left", "role-right": "moving %s right", "task-up": "moving %s up", "task-down": "moving %s down" }[act.dataset.act];
    record((verb || "removing %s").replace("%s", () => name));
    chart = ops[act.dataset.act]();
    renderGrid();
    edited();
    if (act.dataset.act.endsWith("del")) {
      // Keep focus nearby: the same button on the next row or column.
      const left = isRole ? chart.roles.length : chart.tasks.length;
      const next = left ? document.querySelector(`button[data-act="${act.dataset.act}"][data-i="${Math.min(i, left - 1)}"]`) : null;
      (next || $(isRole ? "add-role" : "add-task")).focus();
      say(`Removed ${name}${isRole ? " and its column" : ""}. Undo brings it back.`);
    } else {
      const again = document.querySelector(`button[data-act="${act.dataset.act}"][data-i="${i + (/left|up/.test(act.dataset.act) ? -1 : 1)}"]`);
      if (again && !again.disabled) again.focus();
    }
  });

  // Arrow keys move between cells (one tab stop for the whole grid).
  // R, A, C or I sets a cell, Space or Enter goes to the next letter,
  // Delete or Backspace clears it.
  $("chart").addEventListener("keydown", (e) => {
    const cell = e.target.closest(".cell");
    if (!cell || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = Number(cell.dataset.t);
    const r = Number(cell.dataset.r);
    const key = e.key;
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[key]) {
      e.preventDefault();
      focusCell(t + moves[key][0], r + moves[key][1]);
    } else if (/^[raciRACI]$/.test(key)) {
      e.preventDefault();
      setFromCell(cell, key.toUpperCase());
    } else if (key === "Delete" || key === "Backspace") {
      e.preventDefault();
      setFromCell(cell, "");
    } else if (key === "Home" || key === "End") {
      e.preventDefault();
      focusCell(t, key === "Home" ? 0 : chart.roles.length - 1);
    }
  });

  function focusCell(t, r) {
    const target = document.querySelector(`.cell[data-t="${t}"][data-r="${r}"]`);
    if (!target) return;
    document.querySelectorAll(".cell[tabindex='0']").forEach((c) => c.setAttribute("tabindex", "-1"));
    target.setAttribute("tabindex", "0");
    target.focus();
  }

  // Going through the letters of one cell is one undo step, so a few clicks
  // to reach C don't need a few Undos.
  function setFromCell(cell, value) {
    const t = Number(cell.dataset.t);
    const r = Number(cell.dataset.r);
    // Focus first, so a name being typed is committed as its own undo step.
    focusCell(t, r);
    if (chart.tasks[t].cells[r] === R.letter(value)) return;
    const key = `cell-${t}-${r}`;
    const top = undoStack[undoStack.length - 1];
    if (!top || top.key !== key) record(`changing ${R.roleLabel(chart, r)} for ${R.taskLabel(chart, t)}`, key);
    chart = R.setCell(chart, t, r, value);
    paintCell(cell, chart.tasks[t].cells[r]);
    edited();
  }

  // ---------------------------------------------------------------------------
  // Checks, summary, export

  function refresh() {
    result = R.check(chart);
    // Cell labels include the names, which may have changed.
    document.querySelectorAll(".cell").forEach((c) => paintCell(c, chart.tasks[c.dataset.t].cells[c.dataset.r]));
    renderFlags();
    renderChecks();
    renderSummary();
    renderExport();
    const line = R.summaryLine(result);
    const status = $("check-status");
    status.textContent = line;
    status.className = `check-status${result.counted ? (result.issues.some((x) => x.level !== "info") ? " check-status--warn" : " check-status--ok") : ""}`;
  }

  function renderFlags() {
    result.byTask.forEach((issues, ti) => {
      const box = $(`flags-${ti}`);
      if (!box) return;
      box.replaceChildren(...issues.map((x) => h("span", { class: `flag flag--${x.level}` }, shortFlag(x))));
      const row = box.closest("tr");
      row.classList.toggle("has-error", issues.some((x) => x.level === "error"));
      row.classList.toggle("has-warning", !issues.some((x) => x.level === "error") && issues.some((x) => x.level === "warning"));
    });
  }

  function shortFlag(x) {
    return { "no-a": "No A", "many-a": "More than one A", "no-r": "No R", "many-c": "Many C's", "no-name": "No name" }[x.kind] || LEVEL[x.level];
  }

  function renderChecks() {
    const box = $("checks");
    if (!result.counted) return box.replaceChildren(h("p", { class: "empty" }, "Add a task to check the chart."));
    if (!result.issues.length) return box.replaceChildren(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Every task has one A and at least one R, and no role looks overloaded."));
    box.replaceChildren(h("ul", { class: "issues" }, ...result.issues.map(issueItem)));
  }

  // Each issue about one task or role has a button that goes to the field
  // to change.
  function issueItem(x) {
    const item = h("li", { class: `issue issue--${x.level}` },
      h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.title),
      h("p", { class: "issue__text" }, x.text));
    const target = R.issueTarget(chart, x);
    if (target) {
      const name = target.field === "role" ? R.roleLabel(chart, target.role) : R.taskLabel(chart, target.task);
      const go = h("button", { type: "button", class: "link", "data-go": JSON.stringify(target) }, `Go to ${name}`);
      item.append(h("p", { class: "issue__actions" }, go));
    }
    return item;
  }

  $("checks").addEventListener("click", (e) => {
    const go = e.target.closest("button[data-go]");
    if (go) goTo(JSON.parse(go.dataset.go));
  });

  function goTo(target) {
    let el = null;
    if (target.field === "role") el = $(`role-${target.role}`);
    else if (target.field === "task") el = $(`task-${target.task}`);
    else el = document.querySelector(`.cell[data-t="${target.task}"][data-r="${target.role}"]`) || $(`task-${target.task}`);
    spotlight(el, target.field === "role");
  }

  // Scrolls to a field, flashes its row (or its role's column head) and
  // focuses it.
  function spotlight(el, isRole) {
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    const flash = isRole ? el.closest("th") : el.closest("tr");
    if (flash) {
      flash.classList.remove("flash");
      void flash.offsetWidth;
      flash.classList.add("flash");
      setTimeout(() => flash.classList.remove("flash"), 1600);
    }
    if (el.classList.contains("cell")) {
      document.querySelectorAll(".cell[tabindex='0']").forEach((c) => c.setAttribute("tabindex", "-1"));
      el.setAttribute("tabindex", "0");
    }
    el.focus({ preventScroll: true });
  }

  function renderSummary() {
    const rows = R.roleSummary(chart);
    const table = h("table", { class: "summary-table" },
      h("caption", { class: "visually-hidden" }, "Letters per role"),
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Role"),
        ...["R", "A", "C", "I"].map((l) => h("th", { scope: "col", class: "num" }, h("abbr", { title: WORD[l] }, l))),
        h("th", { scope: "col", class: "num" }, "Total"))),
      h("tbody", null, ...rows.map((s) => h("tr", null, h("th", { scope: "row" }, s.role),
        ...["R", "A", "C", "I"].map((l) => h("td", { class: `num${l === "A" && s.A > R.DEFAULTS.maxAccountable ? " too-many" : ""}` }, String(s[l]))),
        h("td", { class: "num" }, String(s.total))))));
    $("summary").replaceChildren(h("div", { class: "table-wrap" }, table));
  }

  function renderExport() {
    $("export").value = $("format").value === "md" ? R.toMarkdown(chart) : R.toCSV(chart);
  }

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", (e) => {
    const b = e.currentTarget;
    copyText($("export").value, () => {
      copied(b);
      say("Copied.", "ok");
    });
  });

  // HTML for Word, Outlook, Confluence, Jira and Teams, with the letters in
  // their colours, and tab-separated text so a paste into Excel fills the
  // columns.
  $("copy-formatted").addEventListener("click", (e) => {
    const b = e.currentTarget;
    const plain = R.toTSV(chart);
    const plainOnly = () => copyText(plain, () => {
      copied(b);
      say("Copied as plain text; your browser can't copy formatting.", "warn");
    });
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard || !navigator.clipboard.write) return plainOnly();
    let item;
    try {
      item = new ClipboardItem({
        "text/html": new Blob([R.toHTML(chart)], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      });
    } catch (err) {
      return plainOnly();
    }
    navigator.clipboard.write([item]).then(() => {
      copied(b);
      say("Copied the chart with its colours. Paste it into Word, Outlook, Confluence, Jira or Teams, or into Excel to get columns.", "ok");
    }, plainOnly);
  });

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  function fallbackCopy(text, done) {
    const back = document.activeElement;
    const area = h("textarea", { class: "visually-hidden", "aria-hidden": "true" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    if (back && back.focus) back.focus();
    done();
  }

  // Shows "Copied" on the button itself for 2 seconds.
  function copied(b) {
    if (!b.dataset.label) b.dataset.label = b.textContent;
    b.textContent = "Copied";
    clearTimeout(Number(b.dataset.timer));
    b.dataset.timer = String(setTimeout(() => {
      b.textContent = b.dataset.label;
      delete b.dataset.label;
    }, 2000));
  }

  $("download").addEventListener("click", () => {
    const md = $("format").value === "md";
    // A byte order mark tells Excel the CSV is UTF-8, so characters such as
    // "é" or "€" open correctly.
    const body = md ? $("export").value : `﻿${$("export").value}`;
    const blob = new Blob([body], { type: md ? "text/markdown;charset=utf-8" : "text/csv;charset=utf-8" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(chart.name) || "raci-chart"}.${md ? "md" : "csv"}` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("Downloaded.", "ok");
  });

  // A picture of the chart for slides, drawn from the model rather than the
  // editable grid, so it holds just the table and the key.
  $("download-png").addEventListener("click", async () => {
    const Img = window.AvinashImage;
    if (!Img) return say("The picture maker didn't load. Reload the page and try again.", "warn");
    try {
      const blob = await Img.toPng(R.chartSvg(chart), { scale: 2 });
      Img.download(blob, Img.fileName(chart.name || "raci-chart"));
      say("Downloaded the chart as a PNG picture.", "ok");
    } catch (e) {
      say("Couldn't make the picture in this browser. Copy formatted or Print still work.", "warn");
    }
  });

  $("print").addEventListener("click", () => window.print());

  // ---------------------------------------------------------------------------
  // State

  function load(next) {
    chart = R.normalize(next);
    $("name").value = chart.name;
    showNotes([]);
    renderGrid();
  }

  // A small change: rerun the checks and save shortly.
  function edited() {
    refresh();
    changed();
  }

  // The chart has been changed by the user: a sample on screen becomes
  // their chart, the note goes, a sample link leaves the address (it would
  // win over the saved chart on reload) and the chart is saved shortly.
  // replaced is true when the change replaced the whole chart.
  function changed(replaced) {
    adoptSample(replaced);
    hideNote();
    dropSampleLink();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  // The first change to a sample, just before it's saved over the user's
  // own chart: that chart is copied to a backup key, and Undo brings it back.
  function adoptSample(replaced) {
    if (!sampleShowing) return;
    sampleShowing = false;
    // A typed edit to the sample isn't its own undo step: the first Undo
    // brings back the earlier work.
    editStart = null;
    const earlier = R.backupSavedWork(storage);
    if (!earlier) return;
    const shared = sampleKind === "shared";
    pushUndo(replaced ? "replacing your earlier work" : `making the ${shared ? "shared copy" : "example"} your work`, JSON.stringify(earlier), false);
    adoptedText = replaced ? ADOPTED.replace : shared ? ADOPTED.shared : ADOPTED.edit;
    say("");
    // The action's own message, said straight after, keeps the note.
    setTimeout(() => (adoptedText = ""), 0);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (sampleShowing) return;
    if (R.saveWork(storage, chart)) noteSaved();
  }

  // Tells the project what was saved: the chart's name and a few counts,
  // for My workspace.
  function noteSaved() {
    if (!W || typeof W.saved !== "function") return;
    try {
      W.saved(TOOL, { title: chart.name, summary: R.summary(chart) });
    } catch (e) {
      // The chart itself is saved; only the note on My workspace is late.
    }
  }

  // Saves a change that's still waiting, and nothing otherwise, so an
  // untouched sample is never saved.
  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  window.addEventListener("pagehide", flushSave);

  function dropSampleLink() {
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
  }

  // The saved chart, or null when there's none or it's empty.
  function savedWork() {
    const saved = R.loadWork(storage);
    return saved && !R.isBlankWork(saved) ? saved : null;
  }

  function hasWork() {
    return !R.isBlankWork(chart);
  }

  // Called just before a change made with a button, so Undo can go back to
  // the chart as it is now.
  function record(label, key) {
    pushUndo(label, JSON.stringify(chart), sampleShowing, key);
  }

  function pushUndo(label, json, sample, key, saved) {
    undoStack.push({ label, json, sample: Boolean(sample), kind: sampleKind, key: key || null, saved });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  function savedRaw() {
    try {
      return storage ? storage.getItem(R.STORAGE_KEY) : null;
    } catch (e) {
      return null;
    }
  }

  function restoreSaved(raw) {
    try {
      if (!storage) return;
      if (raw === null) storage.removeItem(R.STORAGE_KEY);
      else storage.setItem(R.STORAGE_KEY, raw);
    } catch (e) {
      // Storage is blocked: nothing was saved to take back.
    }
  }

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note").hidden = false;
    updateBackButton();
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  // "Back to my work" shows while a sample is on screen and there is saved
  // work to go back to.
  function updateBackButton() {
    $("state-note-back").hidden = !(sampleShowing && savedWork());
  }

  function say(message, tone) {
    const status = $("status");
    let text = message;
    // After a sample became the user's chart, the first Undo brings back
    // their earlier chart, so that's what the message says.
    if (adoptedText) text = `${message.replace(/\s*Undo [^.]*\.$/, "")} ${adoptedText}`.trim();
    status.className = `status${tone === "warn" ? " status--warn" : tone === "ok" || adoptedText ? " status--ok" : ""}`;
    status.textContent = text;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status.textContent = ""), tone === "warn" || adoptedText ? 15000 : 8000);
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  function button(text, attrs, disabled) {
    const b = h("button", { type: "button", ...attrs }, text);
    b.disabled = Boolean(disabled);
    return b;
  }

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
  // The project bar (../shared/workspace.js): comments can be about each
  // task in use and each role. It works without the bar too.

  let bar = null;
  if (W && typeof W.register === "function") {
    try {
      bar = W.register(TOOL, {
        items: () => R.commentItems(chart).map(({ id, label }) => ({ id, label })),
        focusItem(id) {
          const item = R.commentItems(chart).find((x) => x.id === id);
          if (item) spotlight($(item.target), item.target.startsWith("role-"));
        },
        isSample: () => sampleShowing,
        flush: flushSave,
      });
    } catch (e) {
      bar = null;
    }
  }

  // The bar looks again after clicks and edits; this is for changes made
  // without one, such as at start-up.
  function refreshBar() {
    if (bar && typeof bar.refresh === "function") bar.refresh();
  }

  // ---------------------------------------------------------------------------
  // Start. The note starts visible in the page; hide it first, then show it
  // again when there's something to say. Nothing is painted in between.
  // A sample, linked or shown on a first visit, isn't saved until changed.
  //
  // In order: a share link (#share=), shown like a sample; names handed
  // over by another tool (#from=<tool>), which join the saved chart as
  // roles, or, with no saved chart, become the roles of a new one; a sample
  // link (#sample=); the saved chart; the example.
  hideNote();
  start().then(refreshBar, refreshBar);

  async function start() {
    if (W && typeof W.hasShare === "function" && W.hasShare()) {
      let shared = null;
      try {
        shared = await W.receiveShare(TOOL);
      } catch (e) {
        shared = null;
      }
      const sharedChart = shared ? R.readShared(shared.data) : null;
      if (sharedChart) return openShared(sharedChart);
      if (shared) say("The shared link doesn't hold a RACI chart this page can open, so your own work is shown instead.", "warn");
    }
    const incoming = window.AvinashHandoff ? window.AvinashHandoff.receive("raci-chart") : null;
    // Read before anything else looks at the saved chart, so a damaged one
    // is noticed (reading it takes it out of storage).
    const begin = R.startingPoint(location.hash, storage, R.SAMPLES, DEFAULT_SAMPLE);
    const savedBefore = begin.from === "saved" ? begin.chart : null;
    const received = incoming ? R.receiveHandoff(incoming, savedBefore) : null;
    if (received && received.added.length) {
      load(received.chart);
      sampleShowing = false;
      pushUndo(`bringing in the roles from ${toolName(incoming.from)}`, JSON.stringify(savedBefore || R.blankChart()), false);
      saveNow();
      const parts = [`Brought in ${count(received.added.length, "role")} from ${toolName(incoming.from)}: ${R.joinList(received.added)}. Undo takes them out again.`];
      if (received.already.length) parts.push(`${R.joinList(received.already)} ${received.already.length === 1 ? "was" : "were"} already on the chart.`);
      if (received.full) parts.push(`${count(received.full, "name")} didn't fit: a chart holds up to ${R.MAX_ROLES} roles.`);
      say(parts.join(" "), "ok");
      const first = document.querySelector(".cell");
      if (first) first.scrollIntoView({ block: "nearest" });
    } else {
      load(begin.chart);
      sampleShowing = begin.from === "link" || begin.from === "example";
      sampleKind = "example";
      if (sampleShowing) showNote(NOTE.example);
      else if (begin.from === "saved") showNote(NOTE.saved);
      else if (begin.from === "damaged") showNote(NOTE.damaged);
      if (received) say(`Everyone from ${toolName(incoming.from)} is already a role on your chart: ${R.joinList(received.already)}.`, "ok");
      else if (incoming) say(`Nothing came in from ${toolName(incoming.from)}: there were no names to add.`, "warn");
    }
  }

  // A chart from a share link: shown like a sample, not saved until it's
  // changed. The bar offers to save it as a new project or in this one.
  function openShared(next) {
    load(next);
    sampleShowing = true;
    sampleKind = "shared";
    showNote(NOTE.shared);
  }

  function toolName(id) {
    const names = (window.AvinashHandoff && window.AvinashHandoff.TOOL_NAMES) || {};
    return names[id] || "another tool";
  }
})();
